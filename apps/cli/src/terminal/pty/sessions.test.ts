import { Buffer } from 'node:buffer';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolveWindowsCommandInvocation } from '@happier-dev/cli-common/process';

import { describe, expect, it, vi } from 'vitest';

import {
  TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES,
  TerminalStreamReadResponseSchema,
  decodeTerminalStreamBytesFrame,
} from '@happier-dev/protocol/terminal/stream';

import { createTerminalPtySessionManager as createRealTerminalPtySessionManager, type TerminalPtySessionManagerConfig } from './sessions';
import { createTerminalProcessRegistry } from '@/daemon/local/services/inventory/terminalRegistry';
import { createManagedActivityInventory } from '@/daemon/lifecycle/managedActivity';
import { createDaemonAdmissionDrain } from '@/daemon/lifecycle/admissionDrain';
import { createProcessOwnershipRuntime } from '@/daemon/processes/ownership/processOwnershipRuntime';
import { createEndOwnerRemainder } from '@/daemon/processes/endOwnerRemainder';
import { createLeftBehindPass } from '@/daemon/processes/leftBehind/leftBehindPass';
import { listHappierProcessRoots, type HappierProcessRootSource } from '@/daemon/processes/roots/listHappierProcessRoots';
import type { ProcessCensusDependencies } from '@/processes/census/processCensus';
import { resolveProcessOwnerScopeKey } from '@/processes/ownerTag';
import { configuration } from '@/configuration';
import { terminateProcessCustodyByJob, waitForProcessCustodyHandshake } from '@/subprocess/supervision/processCustody';
import { authorizeResolvedProjectExecLaunchForHost } from '@/plugins/runtime/invocation/services/exec';
import type { Disposable, PtyExitEvent, PtyProcess, PtyProvider, PtySpawnParams } from './provider';
import { executeHostFiniteTerminalProcess } from './finiteProcess';
import { encodeAgentLaunchFrame } from '@/daemon/agentIsolation/agentLaunchFrame';
import { deriveAgentIsolationMemberIdentity } from '@/daemon/agentIsolation/provisioning';
import { createPythonPtyRelayProvider, resolvePythonPtyRelayExecutable } from './pythonRelay';
import { readDaemonTerminalPtyConfig } from './config';

// Supplemental OS evidence; ordinary owner regressions below need neither Bash nor Python.
describe.skipIf(process.platform === 'win32' || !existsSync('/bin/bash')
  || !resolvePythonPtyRelayExecutable({ env: process.env, platform: process.platform }))('finite PTY native stop observation', () => {
  it('records a requested stop separately from the real shell wait status', async () => {
    const native = createPythonPtyRelayProvider({ env: process.env, platform: process.platform });
    if (!native) throw new Error('POSIX PTY relay is unavailable');
    let markReady!: () => void;
    const ready = new Promise<void>(resolve => { markReady = resolve; });
    let output = '';
    const manager = createRealTerminalPtySessionManager({ config: defaultConfig(), ptyProvider: { spawn(input) {
      const pty = native.spawn(input);
      pty.onData(data => { output += data; if (output.includes('QA_HOLD_READY')) markReady(); });
      return pty;
    } } });
    try {
      const accepted = await manager.ensure({ terminalKey: 'stop-zero-native', cwd: process.cwd(), holdUntilExit: true,
        launchProcess: { file: '/bin/bash', args: ['-c', `printf "QA_HOLD_READY\\n"; sleep ${process.platform === 'darwin' ? '86400' : 'infinity'} & wait`], env: process.env } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      await ready;
      const exited = manager.waitForExit({ terminalId: accepted.terminalId });
      await manager.requestStop({ terminalId: accepted.terminalId });
      const observed = await exited;
      expect(observed).toMatchObject({ kind: 'exited', terminationCause: 'stop_requested' });
      // Only this fixture's native result is recorded; no application state or secrets.
      console.info('stop-zero-native', JSON.stringify(observed));
      expect(manager.readBytes({ terminalId: accepted.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 }))
        .toMatchObject({ ok: true, done: true });
    } finally { manager.dispose(); }
  });
});

describe('PTY spawn failures', () => {
  it('keeps the terminal error code and conveys the actual resource reason to the caller', async () => {
    const manager = createRealTerminalPtySessionManager({
      ptyProvider: { spawn: () => { throw Object.assign(new Error('private command'), { code: 'EAGAIN', syscall: 'forkpty' }); } },
      env: {}, platform: 'linux', config: defaultConfig(),
    });
    try {
      expect(await manager.ensure({ terminalKey: 'failure', cwd: '/fixture' })).toMatchObject({
        ok: false, errorCode: 'terminal_spawn_failed', spawnFailure: { reason: 'no_ptys', errno: 'EAGAIN' },
      });
    } finally { manager.dispose(); }
  });
});

// These fixtures replace the genuine OS PTY and group probe, not the manager.
// A plain fake process exit represents an absent owned group unless overridden.
function createTerminalPtySessionManager(params: Parameters<typeof createRealTerminalPtySessionManager>[0]) {
  return createRealTerminalPtySessionManager({ probeProcessGroup: () => 'absent', ...params });
}

function createFakeDisposable(): Disposable {
  return { dispose: () => { } };
}

class FakePty implements PtyProcess {
  public readonly pid: number;
  public ownedProcessGroupId: number | null;
  public readonly writes: string[] = [];
  public readonly resizes: Array<Readonly<{ cols: number; rows: number }>> = [];
  public killCount = 0;
  private readonly onDataListeners = new Set<(data: string | Buffer) => void>();
  private readonly onExitListeners = new Set<(e: PtyExitEvent) => void>();

  constructor(pid = 4321) {
    this.pid = pid;
    this.ownedProcessGroupId = pid;
  }

  write(data: string): void {
    this.writes.push(String(data));
  }

  resize(cols: number, rows: number): void {
    this.resizes.push({ cols, rows });
  }

  kill(): void {
    this.killCount += 1;
  }

  onData(listener: (data: string) => void): Disposable {
    this.onDataListeners.add(listener as (data: string | Buffer) => void);
    return createFakeDisposable();
  }

  onExit(listener: (e: PtyExitEvent) => void): Disposable {
    this.onExitListeners.add(listener);
    return createFakeDisposable();
  }

  emitData(data: string | Buffer): void {
    for (const listener of this.onDataListeners) {
      listener(data);
    }
  }

  emitExit(e: PtyExitEvent): void {
    for (const listener of this.onExitListeners) {
      listener(e);
    }
  }
}

class FakePtyProvider implements PtyProvider {
  public readonly spawned: Array<{ params: PtySpawnParams; pty: FakePty }> = [];

  spawn(params: PtySpawnParams): PtyProcess {
    const pty = new FakePty();
    this.spawned.push({ params, pty });
    return pty;
  }
}

class FakeByteHookPty extends FakePty {
  private readonly onDataBytesListeners = new Set<(data: string | Buffer) => void>();

  onDataBytes(listener: (data: string | Buffer) => void): Disposable {
    this.onDataBytesListeners.add(listener);
    return {
      dispose: () => {
        this.onDataBytesListeners.delete(listener);
      },
    };
  }

  emitByteHookData(data: string | Buffer): void {
    for (const listener of this.onDataBytesListeners) {
      listener(data);
    }
  }
}

class FakeByteHookProvider implements PtyProvider {
  public readonly spawned: Array<{ params: PtySpawnParams; pty: FakeByteHookPty }> = [];

  spawn(params: PtySpawnParams): PtyProcess {
    const pty = new FakeByteHookPty();
    this.spawned.push({ params, pty });
    return pty;
  }
}

class FakeResizeUnavailablePty extends FakePty {
  resize(): void {
    throw new Error('terminal_resize_unavailable');
  }
}

class FakeResizeUnavailableProvider implements PtyProvider {
  public readonly spawned: Array<{ params: PtySpawnParams; pty: FakeResizeUnavailablePty }> = [];

  spawn(params: PtySpawnParams): PtyProcess {
    const pty = new FakeResizeUnavailablePty();
    this.spawned.push({ params, pty });
    return pty;
  }
}

function defaultConfig(overrides?: Partial<TerminalPtySessionManagerConfig>): TerminalPtySessionManagerConfig {
  return {
    bufferMaxBytes: 1_000_000,
    bufferMaxEvents: 1000,
    urlParseBufferLimit: 32_768,
    maxWriteChunkBytes: 16_384,
    defaultCols: 80,
    defaultRows: 24,
    ...overrides,
  };
}

const BASH_ENV: NodeJS.ProcessEnv = { SHELL: '/bin/bash' };

describe('finite natural tree settlement', () => {
  it('replays the complete live Shell history after idle output resumes and a fresh renderer attaches', async () => {
    let clock = 0;
    const provider = new FakePtyProvider();
    const config = readDaemonTerminalPtyConfig({}).sessionManager;
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux', env: BASH_ENV,
      config, now: () => clock });
    try {
      const accepted = await manager.ensure({ terminalKey: 'reload-idle-history', cwd: '/fixture' });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      const history = Array.from({ length: 1600 }, (_, index) => `retained Shell history ${index} beyond the preview limit 世界\r\n`).join('');
      const tail = 'after idle prompt$ ';
      provider.spawned[0]!.pty.emitData(Buffer.from(history));
      clock += 40 * 60_000;
      provider.spawned[0]!.pty.emitData(Buffer.from(tail));
      const output: Uint8Array[] = [];
      let cursor = 0;
      let pages = 0;
      let gap = false;
      do {
        const response = TerminalStreamReadResponseSchema.parse(manager.readByteStream({ terminalId: accepted.terminalId,
          byteOffset: cursor, rendererId: 'fresh-page', surfaceEpoch: 0 }));
        if (!response.ok) throw new Error(response.code);
        gap ||= response.frames.some(frame => frame.t === 'gap');
        output.push(...response.frames.flatMap(frame => frame.t === 'bytes' ? [decodeTerminalStreamBytesFrame(frame)] : []));
        expect(response.nextByteOffset).toBeGreaterThan(cursor);
        cursor = response.nextByteOffset;
        pages += 1;
        if (cursor === response.availableByteOffset) break;
      } while (true);
      expect(Buffer.concat(output).byteLength).toBe(Buffer.byteLength(history + tail));
      expect(Buffer.concat(output).toString('utf8')).toBe(history + tail);
      expect(gap).toBe(false);
      expect(cursor).toBe(Buffer.byteLength(history + tail));
      expect(pages).toBe(Math.ceil(cursor / config.maxWriteChunkBytes));
    } finally { manager.dispose(); }
  });
  it('replays tiny output after a long idle hold and its later exit, through the strict stream consumer', async () => {
    let clock = 0;
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux', env: BASH_ENV,
      config: defaultConfig(), now: () => clock });
    try {
      const accepted = await manager.ensure({ terminalKey: 'finished-replay', cwd: '/fixture', holdUntilExit: true,
        launchProcess: { file: '/installed/echo', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      const text = 'QA_HOLD_READY 世界🚀\u0000\n';
      provider.spawned[0]!.pty.emitData(Buffer.from(text));
      for (const ended of [false, true]) {
        clock += 40 * 60_000;
        if (ended) {
          provider.spawned[0]!.pty.emitExit({ exitCode: 0 });
          clock += 40 * 60_000;
        }
        const output = TerminalStreamReadResponseSchema.parse(manager.readByteStream({ terminalId: accepted.terminalId, byteOffset: 0 }));
        if (!output.ok) throw new Error(output.code);
        expect(output.frames.some(frame => frame.t === 'gap')).toBe(false);
        expect(Buffer.concat(output.frames.flatMap(frame => frame.t === 'bytes' ? [decodeTerminalStreamBytesFrame(frame)] : [])).toString('utf8')).toBe(text);
        expect(output.done).toBe(ended);
        if (ended) expect(output.frames.at(-1)).toMatchObject({ t: 'exit', exitCode: 0 });
      }
    } finally { manager.dispose(); }
  });
  it('retains finite Windows custody when fresh census cannot verify Job absence', async () => {
    const custody = { executablePath: 'C:\\tools\\happier-process-custody.exe', jobName: 'Local\\finite-census-unavailable',
      handshakePath: 'C:\\tmp\\finite-census-unavailable.json' };
    const established = waitForProcessCustodyHandshake({ ...custody,
      readFile: async () => JSON.stringify({ v: 1, pid: 5002, job: custody.jobName }), removeFile: async () => {} });
    const pty = Object.assign(new FakePty(5001), { ownedProcessGroupId: null,
      windowsJobCustody: { ...custody, established } });
    // The native helper claims kill success, but its authoritative fresh census is unavailable.
    const execFile = async (_command: string, args: readonly string[]) => ({
      stdout: JSON.stringify({ v: 1, state: args[0] === 'query' ? 'live' : 'absent' }), stderr: '',
    });
    const manager = createTerminalPtySessionManager({ ptyProvider: { spawn: () => pty }, platform: 'win32',
      processCustodyExecFile: execFile,
      processTreeSystemBoundary: { platform: 'win32', censusDependencies: { platform: 'win32',
        helperExecutablePath: custody.executablePath, execFile: async () => { throw new Error('native census unavailable'); } } },
      config: defaultConfig(), env: BASH_ENV });
    try {
      const accepted = await manager.ensure({ terminalKey: 'windows-census-unavailable', cwd: 'C:\\project', holdUntilExit: true,
        launchProcess: { file: 'C:\\fake.exe', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      let settled = false;
      const uncertain = vi.fn();
      const observation = manager.waitForExit({ terminalId: accepted.terminalId, onOutcomeUncertain: uncertain })
        .then(value => { settled = true; return value; });
      pty.emitExit({ exitCode: 0 });
      await expect.poll(() => uncertain.mock.calls.length).toBe(1);
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'unconfirmed' });
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(settled).toBe(false);
      expect(await manager.ensure({ terminalKey: 'replacement', cwd: 'C:\\project' }))
        .toMatchObject({ ok: true });
      manager.dispose();
      expect(await observation).toEqual({ kind: 'unavailable' });
    } finally { manager.dispose(); }
  });

  it('settles a natural Windows finite exit only after established Job membership absence', async () => {
    const custody = { executablePath: 'C:\\tools\\happier-process-custody.exe', jobName: 'Local\\finite-natural', handshakePath: 'C:\\tmp\\finite-natural.json' };
    let publishHandshake!: (contents: string) => void;
    const handshake = new Promise<string>(resolve => { publishHandshake = resolve; });
    const established = waitForProcessCustodyHandshake({ ...custody,
      readFile: async () => handshake, removeFile: async () => {} });
    const pty = Object.assign(new FakePty(5001), { ownedProcessGroupId: null,
      windowsJobCustody: { ...custody, established } });
    // Only the external native-helper invocation is replaced. The real helper
    // parser, Job custody ports, PTY manager, and retained observer stay live.
    const execFile = vi.fn(async (_command: string, _args: readonly string[]) => ({ stdout: '{"v":1,"state":"absent"}', stderr: '' }));
    const options = { ptyProvider: { spawn: () => pty }, platform: 'win32' as const, processCustodyExecFile: execFile,
      config: defaultConfig(), env: BASH_ENV };
    const manager = createTerminalPtySessionManager(options);
    try {
      const accepted = await manager.ensure({ terminalKey: 'windows-natural', cwd: 'C:\\project', holdUntilExit: true,
        launchProcess: { file: 'C:\\fake.exe', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      const observation = manager.waitForExit({ terminalId: accepted.terminalId });
      pty.emitData('retained Windows output');
      pty.emitExit({ exitCode: 7 });
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(execFile).not.toHaveBeenCalled();
      publishHandshake(JSON.stringify({ v: 1, pid: 5002, job: custody.jobName }));
      await expect.poll(() => manager.isFiniteHeld(accepted.terminalId)).toBe(false);
      expect(await observation).toMatchObject({ kind: 'exited', exit: { exitCode: 7 } });
      expect(execFile).toHaveBeenCalledWith(custody.executablePath, ['query', `--job=${custody.jobName}`], expect.any(Object));
      const onOutput = vi.fn();
      const unobserve = manager.observeOutput({ terminalId: accepted.terminalId, maxLength: 1000, onOutput });
      expect(onOutput).toHaveBeenCalledWith('retained Windows output');
      unobserve();
      expect(manager.readByteStream({ terminalId: accepted.terminalId, byteOffset: 0 })).toMatchObject({
        ok: true, done: true, frames: [{ t: 'legacyOnly', provider: 'windows-conpty' }],
      });
    } finally { manager.dispose(); }
  });

  it('retains a live Windows Job and retries Stop through the same Job instead of the carrier PID', async () => {
    const custody = { executablePath: 'C:\\tools\\happier-process-custody.exe', jobName: 'Local\\finite-recovery', handshakePath: 'C:\\tmp\\finite-recovery.json' };
    const established = waitForProcessCustodyHandshake({ ...custody,
      readFile: async () => JSON.stringify({ v: 1, pid: 5002, job: custody.jobName }), removeFile: async () => {} });
    const pty = Object.assign(new FakePty(5001), { ownedProcessGroupId: null,
      windowsJobCustody: { ...custody, established } });
    let jobPresent = true;
    const execFile = vi.fn(async (_command: string, args: readonly string[]) => {
      if (args[0] === 'process-census') {
        const self = { pid: process.pid, ppid: 1, start: { startTimeMs: 10, native: 'win32:reader' },
          principal: { kind: 'sid', value: 'S-1-fixture' }, name: 'reader', memory: null, cpuTimeUs: null };
        return { stdout: JSON.stringify({ v: 1, capturedAtMs: Date.now(), logicalCpus: 1,
          rows: [self, ...(jobPresent ? [{ ...self, pid: 5002, ppid: process.pid,
            start: { startTimeMs: 20, native: 'win32:child' }, jobs: [custody.jobName] }] : [])],
          jobObservations: [{ name: custody.jobName, state: jobPresent ? 'live' : 'absent',
            pids: jobPresent ? [5002] : [] }] }), stderr: '' };
      }
      return { stdout: JSON.stringify({ v: 1, state: jobPresent ? args[0] === 'query' ? 'live' : 'members-remaining' : 'absent' }), stderr: '' };
    });
    const signaledPids: number[] = [];
    const options = { ptyProvider: { spawn: () => pty }, platform: 'win32' as const, processCustodyExecFile: execFile,
      processTreeSystemBoundary: { platform: 'win32' as const,
        censusDependencies: { platform: 'win32' as const, helperExecutablePath: custody.executablePath, execFile },
        terminateWindowsTree: async (input: { pid: number }) => { signaledPids.push(input.pid); },
        terminateWindowsJob: (input: { jobName: string; timeoutMs: number }) =>
          terminateProcessCustodyByJob({ ...input, executablePath: custody.executablePath, execFile }) },
      config: defaultConfig(), env: BASH_ENV };
    const manager = createTerminalPtySessionManager(options);
    const uncertain = vi.fn();
    try {
      const accepted = await manager.ensure({ terminalKey: 'windows-recovery', cwd: 'C:\\project', holdUntilExit: true,
        launchProcess: { file: 'C:\\fake.exe', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      let settled = false;
      const observation = manager.waitForExit({ terminalId: accepted.terminalId, onOutcomeUncertain: uncertain })
        .then(value => { settled = true; return value; });
      pty.emitExit({ exitCode: 0 });
      await expect.poll(() => execFile.mock.calls.length).toBe(1);
      expect(uncertain).toHaveBeenCalled();
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(settled).toBe(false);
      expect(await manager.ensure({ terminalKey: 'another-windows-process', cwd: 'C:\\project' }))
        .toMatchObject({ ok: true });
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'unconfirmed' });
      expect(settled).toBe(false);
      expect(execFile.mock.calls.find(([, args]) => args[0] === 'terminate')?.[1])
        .toEqual(['terminate', `--job=${custody.jobName}`, '--timeout-ms=5000']);
      jobPresent = false;
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'exited' });
      expect(await observation).toMatchObject({ kind: 'exited' });
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(false);
      expect(signaledPids.every(pid => pid === 5002)).toBe(true);
      expect(execFile.mock.calls.every(([command, args]) => command === custody.executablePath
        && args.includes(`--job=${custody.jobName}`))).toBe(true);
    } finally { manager.dispose(); }
  });

  it('does not interpret a missing Windows establishment witness as an absent launched tree', async () => {
    const custody = { executablePath: 'C:\\tools\\happier-process-custody.exe', jobName: 'Local\\finite-unknown', handshakePath: 'C:\\tmp\\finite-unknown.json' };
    const established = waitForProcessCustodyHandshake({ ...custody,
      readFile: async () => JSON.stringify({ v: 1, pid: 5002, job: 'another-job' }), removeFile: async () => {} });
    const pty = Object.assign(new FakePty(5001), { ownedProcessGroupId: null, windowsJobCustody: { ...custody, established } });
    const execFile = vi.fn(async (_command: string, _args: readonly string[]) => ({ stdout: '{"v":1,"state":"absent"}', stderr: '' }));
    const options = { ptyProvider: { spawn: () => pty }, platform: 'win32' as const, processCustodyExecFile: execFile,
      processTreeSystemBoundary: { platform: 'win32' as const,
        censusDependencies: { platform: 'win32' as const, helperExecutablePath: custody.executablePath,
          execFile: async () => ({ stdout: JSON.stringify({ v: 1, capturedAtMs: Date.now(), logicalCpus: 1,
            rows: [{ pid: process.pid, ppid: 1, start: { startTimeMs: 10 }, principal: { kind: 'sid', value: 'S-1-fixture' },
              name: 'reader', memory: null, cpuTimeUs: null }],
            jobObservations: [{ name: custody.jobName, state: 'absent', pids: [] }] }) }) } },
      config: defaultConfig(), env: BASH_ENV };
    const manager = createTerminalPtySessionManager(options);
    try {
      const accepted = await manager.ensure({ terminalKey: 'windows-unknown', cwd: 'C:\\project', holdUntilExit: true,
        launchProcess: { file: 'C:\\fake.exe', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      const uncertain = vi.fn();
      const observation = manager.waitForExit({ terminalId: accepted.terminalId, onOutcomeUncertain: uncertain });
      pty.emitExit({ exitCode: 0 });
      await expect.poll(() => uncertain.mock.calls.length).toBe(1);
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'unconfirmed' });
      manager.dispose();
      expect(await observation).toEqual({ kind: 'unavailable' });
    } finally { manager.dispose(); }
  });

  it('retains unknown tree custody and its original observer until explicit owned-group recovery', async () => {
    const pty = Object.assign(new FakePty(5001), { ownedProcessGroupId: 5002 });
    let groupState: 'alive' | 'absent' = 'alive';
    const stop = vi.fn(async () => { if (groupState === 'alive') throw new Error('OS termination not confirmed'); });
    const params = { ptyProvider: { spawn: () => pty }, config: defaultConfig(),
      probeProcessGroup: () => groupState, stopProcessTree: stop, env: BASH_ENV };
    const manager = createTerminalPtySessionManager(params);
    const uncertain: string[] = [];
    try {
      const accepted = await manager.ensure({ terminalKey: 'natural-tree', cwd: '/project', holdUntilExit: true,
        launchProcess: { file: '/fake/process', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      let settled = false;
      const observationInput = { terminalId: accepted.terminalId, onOutcomeUncertain: () => uncertain.push('unknown') };
      const observation = manager.waitForExit(observationInput).then(value => { settled = true; return value; });
      pty.emitExit({ exitCode: 0 });
      await Promise.resolve();
      expect(uncertain).toEqual(['unknown']);
      expect(settled).toBe(false);
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(manager.getLiveWorkProducer().read()).toMatchObject({ items: [{ state: 'unknown' }] });
      expect(await manager.ensure({ terminalKey: 'another-process', cwd: '/project' }))
        .toMatchObject({ ok: true });
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'unconfirmed' });
      expect(settled).toBe(false);
      groupState = 'absent';
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'exited' });
      expect(stop).toHaveBeenCalledOnce();
      expect(stop).toHaveBeenCalledWith({ pid: 5002, exitCode: 0 }, { ownedProcessGroup: true, endsWholeProcessGroup: true });
      expect(await observation).toMatchObject({ kind: 'exited', exit: { exitCode: 0 } });
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(false);
    } finally { manager.dispose(); }
  });

  it('does not treat a missing group witness as proven tree absence after root exit', async () => {
    const pty = Object.assign(new FakePty(), { ownedProcessGroupId: null });
    const stop = vi.fn(async () => {});
    const manager = createTerminalPtySessionManager({ ptyProvider: { spawn: () => pty },
      config: defaultConfig(), stopProcessTree: stop, env: BASH_ENV });
    try {
      const accepted = await manager.ensure({ terminalKey: 'unknown-tree', cwd: '/project', holdUntilExit: true,
        launchProcess: { file: '/fake/process', args: [] } });
      if (!accepted.ok) throw new Error(accepted.errorCode);
      pty.emitExit({ exitCode: 0 });
      expect(manager.isFiniteHeld(accepted.terminalId)).toBe(true);
      expect(await manager.requestStop({ terminalId: accepted.terminalId })).toEqual({ kind: 'unconfirmed' });
      expect(stop).not.toHaveBeenCalled();
    } finally { manager.dispose(); }
  });
});

it('settles an interactive holder terminal when its presenter exits during Stop', async () => {
  const fixturePty = new FakePty(5001);
  const pty = Object.assign(fixturePty, {
    terminateTree: async () => {
      fixturePty.emitExit({ exitCode: 0 });
    },
  });
  const manager = createTerminalPtySessionManager({ ptyProvider: { spawn: () => pty },
    platform: 'linux', config: defaultConfig(), env: BASH_ENV });
  try {
    const terminal = await manager.ensure({ terminalKey: 'provider-presentation', cwd: '/fixture' });
    if (!terminal.ok) throw new Error(terminal.errorCode);
    const exit = manager.waitForExit({ terminalId: terminal.terminalId });

    expect(await manager.requestStop({ terminalId: terminal.terminalId })).toEqual({ kind: 'exited' });
    await expect(exit).resolves.toMatchObject({ kind: 'exited', exit: { exitCode: 0 }, terminationCause: 'stop_requested' });
  } finally { manager.dispose(); }
});

type ByteReadResult =
  | Readonly<{
      ok: true;
      terminalId: string;
      mode: 'bytes';
      chunks: readonly Readonly<{ bytes: Buffer; byteOffset: number; byteLength: number }>[];
      nextByteOffset: number;
      availableByteOffset: number;
      droppedBeforeByteOffset: number;
      done: boolean;
    }>
  | Readonly<{
      ok: true;
      terminalId: string;
      mode: 'legacyOnly';
      provider: string;
      reason: string;
      done: boolean;
    }>
  | Readonly<{ ok: false; errorCode: string; error: string }>;

type ByteCapableSessionManager = ReturnType<typeof createTerminalPtySessionManager> & {
  readBytes?: (input: Readonly<{ terminalId: string; byteOffset: number; maxBytes: number; maxChunks: number }>) => ByteReadResult;
};

describe('TerminalPtySessionManager', () => {
  it.each(['linux', 'win32'] as const)('projects the retained latest line across chunk boundaries and releases its observer (%s)', async platform => {
    const provider = new FakeByteHookProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV, platform });
    const lines: string[] = [];
    try {
      const terminal = await manager.ensure({ terminalKey: 'output', cwd: '/project' });
      if (!terminal.ok) throw new Error(terminal.errorCode);
      const pty = provider.spawned[0]!.pty;
      const emit = (text: string) => platform === 'win32' ? pty.emitData(text) : pty.emitByteHookData(Buffer.from(text));
      emit('old\nchecking \u001b[');
      emit('32m世界🚀\u001b[0m\r\n');
      const unsubscribe = manager.observeOutput({ terminalId: terminal.terminalId, maxLength: 10, onOutput: line => lines.push(line) });
      expect(lines.at(-1)).toBe('cking 世界🚀');
      emit('first\rreplacement');
      expect(lines.at(-1)).toBe('eplacement');
      emit('\r\n\r\n');
      expect(lines.at(-1)).toBe('eplacement');
      unsubscribe();
      const observed = [...lines];
      emit('after unsubscribe');
      expect(lines).toEqual(observed);
    } finally { manager.dispose(); }
  });
  it('refuses fresh terminal starts and restarts during drain without disturbing attached terminal custody', async () => {
    const provider = new FakePtyProvider();
    const admissionDrain = createDaemonAdmissionDrain();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const input = { terminalKey: 'attached', cwd: '/project', admissionDrain };
    try {
      const opened = await manager.ensure(input);
      if (!opened.ok) throw new Error('Initial terminal must open');
      const retainedPty = provider.spawned[0]!.pty;
      admissionDrain.beginUnusedStopDrain();
      expect(await manager.ensure(input)).toEqual({ ok: true, terminalId: opened.terminalId, reused: true });
      expect(await manager.ensure({ ...input, terminalKey: 'fresh' })).toMatchObject({ ok: false, errorCode: 'terminal_busy' });
      expect(await manager.restart(input)).toMatchObject({ ok: false, errorCode: 'terminal_busy' });
      expect(provider.spawned).toHaveLength(1);
      expect(retainedPty.killCount).toBe(0);
      expect(await manager.input({ terminalId: opened.terminalId, data: 'existing-control' })).toEqual({ ok: true });
      retainedPty.emitData(Buffer.from('attached-output'));
      expect(manager.readBytes({ terminalId: opened.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 })).toMatchObject({ ok: true,
        chunks: [expect.objectContaining({ bytes: Buffer.from('attached-output') })] });
      admissionDrain.resumeUnusedStop();
      expect(await manager.restart(input)).toMatchObject({ ok: true, reused: false });
      expect(provider.spawned).toHaveLength(2);
    } finally { manager.dispose(); }
  });
  it('does not reuse a sibling Session terminal with the same logical key', async () => {
    const manager = createTerminalPtySessionManager({ ptyProvider: new FakePtyProvider(), config: defaultConfig(), env: BASH_ENV });
    try {
      const first = await manager.ensure({ terminalKey: 'shell', cwd: '/project', sessionId: 'session-one' });
      const second = await manager.ensure({ terminalKey: 'shell', cwd: '/project', sessionId: 'session-two' });
      expect(first).toMatchObject({ ok: true, reused: false });
      expect(second).toMatchObject({ ok: true, reused: false });
      expect(first.ok && second.ok && first.terminalId !== second.terminalId).toBe(true);
      expect(await manager.restart({ terminalKey: 'shell', cwd: '/project' })).toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
    } finally { manager.dispose(); }
  });

  it('publishes work summaries once per terminal transition and never per input or output chunk', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), now: () => clock, env: BASH_ENV });
    const producer = manager.getLiveWorkProducer();
    const activity = createManagedActivityInventory({ producers: [producer], now: () => clock });
    let publications = 0;
    let ownerNotifications = 0;
    const stopFacts = activity.subscribeFacts(() => { publications++; });
    const stopOwner = producer.subscribe(() => { ownerNotifications++; });
    try {
      await activity.read();
      publications = 0;
      const opened = await manager.ensure({ terminalKey: 'summary-cost', cwd: '/project' });
      if (!opened.ok) throw new Error('Terminal must open');
      await activity.read();
      expect(publications).toBe(1);
      expect(ownerNotifications).toBe(1);
      publications = 0;
      ownerNotifications = 0;
      for (let chunk = 0; chunk < 64; chunk++) {
        clock++;
        expect(await manager.input({ terminalId: opened.terminalId, data: 'x' })).toEqual({ ok: true });
        await activity.read();
        clock++;
        provider.spawned[0]!.pty.emitData('output');
        await activity.read();
      }
      expect(publications).toBe(0);
      expect(ownerNotifications).toBe(0);
      expect(manager.readGuardResources()[0]?.lastActivityAtMs).toBe(clock);
      clock++;
      provider.spawned[0]!.pty.emitExit({ exitCode: 0 });
      await activity.read();
      expect(publications).toBe(1);
      expect(ownerNotifications).toBe(1);
      expect((await producer.read()).items[0]).toMatchObject({ state: 'settled', settledAt: clock });
      manager.close({ terminalId: opened.terminalId });
      await activity.read();
      expect(publications).toBe(2);
      expect(ownerNotifications).toBe(2);
    } finally { stopFacts(); stopOwner(); activity.dispose(); manager.dispose(); }
  });

  it('projects retained terminals and observes lifecycle edges without using output recency', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), now: () => clock, env: BASH_ENV });
    const producer = manager.getLiveWorkProducer();
    const observations: unknown[] = [];
    const unsubscribe = producer.subscribe(() => observations.push(producer.read()));
    try {
      const custody = { serverId: 'home', homeServerIdentityId: 'srv_terminal_home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'checkout', projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
      const opened = await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody });
      if (!opened.ok) throw new Error('Terminal must open');
      clock = 86_400_000;
      expect(producer.read()).toEqual({ coverage: 'complete', items: [{
        category: 'terminal', ownerRef: opened.terminalId,
        attribution: { serverId: 'home', accountId: 'bob', machineId: 'machine', installationId: 'installation' }, state: 'active',
      }] });
      provider.spawned[0]!.pty.emitExit({ exitCode: 0 });
      expect(producer.read()).toMatchObject({ items: [{ ownerRef: opened.terminalId, state: 'settled' }] });
      manager.close({ terminalId: opened.terminalId });
      expect(observations.at(-1)).toEqual({ coverage: 'complete', items: [] });
      unsubscribe();
      await manager.ensure({ terminalKey: 'other', cwd: '/project' });
      expect(observations).toHaveLength(3);
    } finally { unsubscribe(); await manager.dispose(); }
    expect(producer.read()).toEqual({ coverage: 'unknown', items: [] });
  });

  it('keeps terminal activity uncertain after an unconfirmed stop even when the PTY reports exit', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV,
      stopProcessTree: async () => { throw new Error('Process tree could not be confirmed stopped'); },
    });
    try {
      const opened = await manager.ensure({ terminalKey: 'shell', cwd: '/project' });
      if (!opened.ok) throw new Error('Terminal must open');
      expect(await manager.requestStop({ terminalId: opened.terminalId })).toEqual({ kind: 'unconfirmed' });
      provider.spawned[0]!.pty.emitExit({ exitCode: 0 });
      expect(manager.getLiveWorkProducer().read()).toMatchObject({ coverage: 'complete', items: [{ ownerRef: opened.terminalId, state: 'unknown' }] });
    } finally { manager.dispose(); }
  });

  it('namespaces the same terminal key by authenticated requester and accepted checkout custody', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const custody = { serverId: 'home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted', projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
    try {
      const bob = await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody });
      const cara = await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody: { ...custody, requesterAccountId: 'cara' } });
      expect(bob).toMatchObject({ ok: true, reused: false });
      expect(cara).toMatchObject({ ok: true, reused: false });
      if (!bob.ok || !cara.ok) throw new Error('Both attributed terminals must open');
      expect(bob.terminalId).not.toBe(cara.terminalId);
      expect(await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody })).toEqual({ ok: true, terminalId: bob.terminalId, reused: true });
      expect(manager.getCustody(bob.terminalId)).toEqual(custody);
      expect(manager.list().map(terminal => terminal.terminalKey)).toEqual(['shell', 'shell']);
      expect(await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody: { ...custody, serverId: 'another-home' } })).toMatchObject({ ok: true, reused: false });
    } finally { manager.dispose(); }
  });

  it('preserves accepted root custody while a finite admitted invocation runs in its reviewed subdirectory', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const custody = { serverId: 'home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted', projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
    try {
      // Ordinary root shells cannot reinterpret their accepted checkout cwd.
      expect(await manager.ensure({ terminalKey: 'shell', cwd: '/project/packages/tool', custody }))
        .toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const invocation = { terminalKey: 'finite', cwd: '/project/packages/tool', custody,
        requesterAccountId: 'bob', launchProcess: { file: '/managed/tool', args: ['run'] }, holdUntilExit: true } as const;
      expect(await manager.ensure({ ...invocation, requesterAccountId: 'cara' }))
        .toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const admitted = await manager.ensure(invocation);
      expect(admitted).toMatchObject({ ok: true, reused: false });
      if (!admitted.ok) throw new Error('Reviewed finite invocation must launch');
      expect(manager.getCustody(admitted.terminalId)).toEqual(custody);
      expect(manager.list()).toMatchObject([{ terminalId: admitted.terminalId, cwd: invocation.cwd, ended: false }]);
      expect(provider.spawned[0]?.params.options.cwd).toBe(invocation.cwd);
    } finally { manager.dispose(); }
  });

  it('consumes a host-finalized interactive native tuple without rewriting its cwd or restoring removed environment values', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(),
      env: { ...BASH_ENV, OMITTED_BY_NATIVE_ENV: 'ambient' } });
    const custody = { serverId: 'home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted',
      projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
    const authorizedProjectLaunch = await authorizeResolvedProjectExecLaunchForHost({
      launch: { command: '/managed/native-wrapper', args: ['exec', '/bin/bash'], cwd: '/project/native-workdir', env: { PATH: '/native/bin' } },
      projectLaunch: { status: 'ready', reviewedEffectDigest: 'reviewed', toolchain: { selection: { kind: 'host' }, root: custody.rootPath,
        platform: 'linux', io: { resolveTool: async () => null, run: async () => { throw new Error('Host environment must not spawn native tooling'); } } } },
      signal: new AbortController().signal, assertCurrent() {},
    });
    const tuple = { terminalKey: 'shell', cwd: custody.rootPath, custody, authorizedProjectLaunch } as const;
    try {
      expect(await manager.ensure({ ...tuple, requesterAccountId: 'cara' })).toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const admitted = await manager.ensure(tuple);
      expect(admitted).toMatchObject({ ok: true, reused: false });
      if (!admitted.ok) throw new Error('Finalized interactive tuple must launch');
      expect(manager.getCustody(admitted.terminalId)).toEqual(custody);
      expect(manager.isFiniteHeld(admitted.terminalId)).toBe(false);
      expect(provider.spawned[0]!.params).toMatchObject({ file: authorizedProjectLaunch.command, args: authorizedProjectLaunch.args,
        options: { cwd: authorizedProjectLaunch.cwd, env: { PATH: '/native/bin' } } });
      expect(provider.spawned[0]!.params.options.env).not.toHaveProperty('OMITTED_BY_NATIVE_ENV');
      expect(manager.list()).toMatchObject([{ terminalId: admitted.terminalId, cwd: authorizedProjectLaunch.cwd }]);
      expect(await manager.ensure({ terminalKey: tuple.terminalKey, cwd: custody.rootPath, custody }))
        .toEqual({ ok: true, terminalId: admitted.terminalId, reused: true });
      expect(provider.spawned).toHaveLength(1);
    } finally { manager.dispose(); await authorizedProjectLaunch.release(); }
  });

  it('admits another shell without evicting foreign custody or a finite hold', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const custody = { serverId: 'home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted', projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
    try {
      const alice = await manager.ensure({ terminalKey: 'alice', cwd: '/project', custody: { ...custody, requesterAccountId: 'alice' } });
      const held = await manager.ensure({ terminalKey: 'finite', cwd: '/project', requesterAccountId: 'bob', launchProcess: { file: '/managed/tool', args: [] }, holdUntilExit: true });
      expect((await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody })).ok).toBe(true);
      expect(alice.ok && manager.list().some(terminal => terminal.terminalId === alice.terminalId)).toBe(true);
      expect(held.ok && manager.list().some(terminal => terminal.terminalId === held.terminalId)).toBe(true);
      expect(provider.spawned.map(entry => entry.pty.killCount)).toEqual([0, 0, 0]);
    } finally { manager.dispose(); }
  });

  it('does not reap or evict any requester cohort when another shell is admitted', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), now: () => clock, env: BASH_ENV });
    const custody = { serverId: 'home', machineId: 'machine', installationId: 'installation', workspaceRefId: 'accepted', projectKey: 'project', rootPath: '/project', requesterAccountId: 'bob' };
    try {
      // The Account id can have the same spelling on a different Home. It is
      // still a different requester and never an eligible candidate.
      const alice = await manager.ensure({ terminalKey: 'oldest', cwd: '/project', custody: { ...custody, serverId: 'alice-home' } });
      clock = 900;
      const bob = await manager.ensure({ terminalKey: 'shell', cwd: '/project', custody });
      if (!alice.ok || !bob.ok) throw new Error('Both actors must open');
      clock = 1100;
      expect(manager.readByteStream({ terminalId: bob.terminalId, byteOffset: 0 }).ok).toBe(true);
      expect(manager.list().some(terminal => terminal.terminalId === alice.terminalId)).toBe(true);
      const replacement = await manager.ensure({ terminalKey: 'second', cwd: '/project', custody });
      expect(replacement.ok).toBe(true);
      expect(manager.list().some(terminal => terminal.terminalId === alice.terminalId)).toBe(true);
      expect(manager.list().some(terminal => terminal.terminalId === bob.terminalId)).toBe(true);
      expect(provider.spawned.map(entry => entry.pty.killCount)).toEqual([0, 0, 0]);
    } finally { manager.dispose(); }
  });

  it('preserves final verbatim Windows argv at the actual ConPTY command-line boundary without escaping it twice', async () => {
    // Untyped third-party boundary fixture: execute node-pty 1.1.0's real codec,
    // but keep native ConPTY process creation behind the existing PtyProvider.
    const codec: { argsToCommandLine(file: string, args: string | string[]): string } =
      createRequire(import.meta.url)('node-pty/lib/windowsPtyAgent');
    const invocation = (() => {
      // The canonical renderer reads the OS, not a caller-supplied platform field.
      const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
      if (!descriptor) throw new Error('Expected the OS platform boundary to be configurable');
      try {
        Object.defineProperty(process, 'platform', { ...descriptor, value: 'win32' });
        return resolveWindowsCommandInvocation({
          command: 'C:\\native tools\\mise.cmd', args: ['exec', '--', 'C:\\installed agent\\agent.exe', 'literal "quote" \\', ''],
          env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
        });
      } finally { Object.defineProperty(process, 'platform', descriptor); }
    })();
    expect(invocation.windowsVerbatimArguments).toBe(true);
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(),
      platform: 'win32', env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' } });
    try {
      expect((await manager.ensure({ terminalKey: 'native-windows', cwd: 'C:\\native project root', holdUntilExit: true,
        launchProcess: { file: invocation.command, args: invocation.args, env: {}, windowsVerbatimArguments: true },
      })).ok).toBe(true);
      const actual = provider.spawned[0]!.params;
      expect(codec.argsToCommandLine(actual.file, actual.args)).toBe(
        `${codec.argsToCommandLine(invocation.command, [])} ${invocation.args.join(' ')}`,
      );
      expect(actual.options.cwd).toBe('C:\\native project root');
    } finally { manager.dispose(); }
  });
  it('retains a stop request beside a native clean exit without fabricating a signal', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV,
      stopProcessTree: async () => { provider.spawned[0]!.pty.emitExit({ exitCode: 0, signal: 0 }); },
    });
    try {
      const command = await manager.ensure({ terminalKey: 'stopped-zero', cwd: '/project', holdUntilExit: true,
        launchProcess: { file: '/bin/bash', args: ['-c', 'printf ready; sleep infinity & wait'], env: {} } });
      if (!command.ok) throw new Error(command.errorCode);
      const observed = manager.waitForExit({ terminalId: command.terminalId });
      expect(await manager.requestStop({ terminalId: command.terminalId })).toEqual({ kind: 'exited' });
      expect(await observed).toEqual({ kind: 'exited', exit: { exitCode: 0, signal: 0 }, terminationCause: 'stop_requested' });
      expect(await manager.waitForExit({ terminalId: command.terminalId })).toEqual(await observed);
      expect(manager.readBytes({ terminalId: command.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 }))
        .toMatchObject({ ok: true, exit: { exitCode: 0, signal: 0 } });
    } finally { manager.dispose(); }
  });

  it('settles the real finite-operation composition as cancelled after a manager stop with native zero/zero', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV,
      stopProcessTree: async () => { provider.spawned[0]!.pty.emitExit({ exitCode: 0, signal: 0 }); },
    });
    try {
      const running = executeHostFiniteTerminalProcess({ operation: { signal: new AbortController().signal },
        terminalSessions: manager, requesterAccountId: 'alice', terminalKey: 'stopped-composition',
        launch: { command: '/bin/bash', args: ['-c', 'printf ready; sleep infinity & wait'], cwd: '/project', env: {} },
        progress: { phase: 'running', label: 'Running command' }, failureCode: 'project_command_step_failed',
        attachment: ({ terminalId }) => ({ kind: 'projectCommand', purpose: 'script', serverId: 'home',
          machineId: 'machine', workspaceRefId: 'workspace', cwd: '/project', terminalId }),
      });
      await vi.waitFor(() => expect(provider.spawned).toHaveLength(1));
      const terminalId = manager.list()[0]!.terminalId;
      await manager.requestStop({ terminalId });
      expect(await running).toMatchObject({ kind: 'process_settled', terminalId,
        result: { ok: false, errorCode: 'cancelled' } });
    } finally { manager.dispose(); }
  });

  it('keeps a signalled finite Project command from reporting the PTY placeholder exit code', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const update = vi.fn();
    try {
      const running = executeHostFiniteTerminalProcess({
        operation: { signal: new AbortController().signal, operationOwnerUpdate: { update } },
        terminalSessions: manager, requesterAccountId: 'alice', terminalKey: 'signalled-project-setup',
        launch: { command: '/bin/bash', args: ['-c', 'exec sleep 120'], cwd: '/project', env: {} },
        progress: { phase: 'setup', label: 'Running project command' }, failureCode: 'project_command_step_failed',
        attachment: observation => ({ kind: 'projectCommand', purpose: 'setup', serverId: 'home',
          machineId: 'machine', workspaceRefId: 'workspace', cwd: '/project', ...observation }),
      });
      await vi.waitFor(() => expect(provider.spawned).toHaveLength(1));
      provider.spawned[0]!.pty.emitExit({ exitCode: 0, signal: 15 });
      expect(await running).toMatchObject({
        kind: 'process_settled',
        result: { ok: false, errorCode: 'project_command_step_failed', details: { exitCode: null, signal: 15 } },
      });
      expect(update.mock.lastCall?.[0]?.domainRef).toMatchObject({ kind: 'projectCommand', terminalId: expect.any(String) });
      expect(update.mock.lastCall?.[0]?.domainRef).not.toHaveProperty('exitCode');
    } finally { manager.dispose(); }
  });

  it('settles a configured nonzero exit code as success when successExitCodes opts in', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    try {
      const accepted = executeHostFiniteTerminalProcess({
        operation: { signal: new AbortController().signal },
        terminalSessions: manager,
        requesterAccountId: 'alice',
        terminalKey: 'nonzero-accepted',
        launch: { command: '/bin/bash', args: ['-c', 'exit 1'], cwd: '/project', env: {} },
        progress: { phase: 'script', label: 'Running check' },
        failureCode: 'project_command_step_failed',
        successExitCodes: [0, 1],
        attachment: ({ terminalId }) => ({ kind: 'projectCommand', purpose: 'script', serverId: 'home',
          machineId: 'machine', workspaceRefId: 'workspace', cwd: '/project', terminalId }),
      });
      await vi.waitFor(() => expect(provider.spawned).toHaveLength(1));
      provider.spawned[0]!.pty.emitExit({ exitCode: 1, signal: 0 });
      expect(await accepted).toMatchObject({
        kind: 'process_settled',
        result: { ok: true, result: { kind: 'success' } },
      });

      const rejected = executeHostFiniteTerminalProcess({
        operation: { signal: new AbortController().signal },
        terminalSessions: manager,
        requesterAccountId: 'alice',
        terminalKey: 'nonzero-rejected',
        launch: { command: '/bin/bash', args: ['-c', 'exit 2'], cwd: '/project', env: {} },
        progress: { phase: 'script', label: 'Running check' },
        failureCode: 'project_command_step_failed',
        successExitCodes: [0, 1],
        attachment: ({ terminalId }) => ({ kind: 'projectCommand', purpose: 'script', serverId: 'home',
          machineId: 'machine', workspaceRefId: 'workspace', cwd: '/project', terminalId }),
      });
      await vi.waitFor(() => expect(provider.spawned).toHaveLength(2));
      provider.spawned[1]!.pty.emitExit({ exitCode: 2, signal: 0 });
      expect(await rejected).toMatchObject({
        kind: 'process_settled',
        result: { ok: false, errorCode: 'project_command_step_failed', details: { exitCode: 2 } },
      });
    } finally { manager.dispose(); }
  });

  it('retains a finite direct process and its observer independently of another shell admission', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider, config: defaultConfig(),
      now: () => clock, env: { ...BASH_ENV, OMITTED_BY_NATIVE_ENV: 'ambient' },
    });
    try {
      const command = await manager.ensure({
        terminalKey: 'finite', cwd: '/project', requesterAccountId: 'alice', holdUntilExit: true,
        launchProcess: { file: '/tool', args: ['run', '--literal=$HOME'], env: { FINAL_NATIVE_ENV: 'selected' } },
      });
      if (!command.ok) throw new Error('expected finite terminal');
      expect(provider.spawned[0]!.params).toMatchObject({ file: '/tool', args: ['run', '--literal=$HOME'] });
      expect(provider.spawned[0]!.params.options.env).toMatchObject({ FINAL_NATIVE_ENV: 'selected' });
      expect(provider.spawned[0]!.params.options.env).not.toHaveProperty('OMITTED_BY_NATIVE_ENV');
      expect(provider.spawned[0]!.pty.writes).toEqual([]);
      const observed = manager.waitForExit({ terminalId: command.terminalId });
      let settled = false;
      void observed.then(() => { settled = true; });
      clock = 2000;
      expect((await manager.ensure({ terminalKey: 'other', cwd: '/project', requesterAccountId: 'alice' })).ok).toBe(true);
      expect(provider.spawned).toHaveLength(2);
      expect(provider.spawned[0]!.pty.killCount).toBe(0);
      await Promise.resolve();
      expect(settled).toBe(false);
      provider.spawned[0]!.pty.emitData(Buffer.from('failure output'));
      provider.spawned[0]!.pty.emitExit({ exitCode: 7 });
      expect(await observed).toEqual({ kind: 'exited', exit: { exitCode: 7, signal: null } });
      expect(manager.readBytes({ terminalId: command.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 }))
        .toMatchObject({ ok: true, done: true, chunks: [expect.objectContaining({ bytes: Buffer.from('failure output') })], exit: { exitCode: 7 } });
      expect((await manager.ensure({ terminalKey: 'other', cwd: '/project', requesterAccountId: 'alice' })).ok).toBe(true);
    } finally { manager.dispose(); }
  });

  it('retains the existing terminals when a requester opens another shell', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider, config: defaultConfig(),
      now: () => clock, env: BASH_ENV,
    });
    try {
      await manager.ensure({ terminalKey: 'foreign', cwd: '/foreign', requesterAccountId: 'bob' });
      clock = 1;
      await manager.ensure({ terminalKey: 'held', cwd: '/project', requesterAccountId: 'alice', holdUntilExit: true,
        launchProcess: { file: '/tool', args: [] } });
      clock = 2;
      await manager.ensure({ terminalKey: 'eligible', cwd: '/project', requesterAccountId: 'alice' });
      clock = 3;
      expect((await manager.ensure({ terminalKey: 'replacement', cwd: '/project', requesterAccountId: 'alice' })).ok).toBe(true);
      expect(provider.spawned.slice(0, 3).map(({ pty }) => pty.killCount)).toEqual([0, 0, 0]);
      expect(manager.list().map((terminal) => terminal.terminalKey)).toEqual(['foreign', 'held', 'eligible', 'replacement']);
      expect(await manager.ensure({ terminalKey: 'foreign', cwd: '/foreign', requesterAccountId: 'alice' }))
        .toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
    } finally { manager.dispose(); }
  });

  it('keeps unconfirmed descendant Stop and cancelled observation pending without dropping output custody', async () => {
    const provider = new FakePtyProvider();
    const stopProcessTree = vi.fn(async () => { throw new Error('plugin_exec_termination_incomplete'); });
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider, config: defaultConfig(), env: BASH_ENV, stopProcessTree,
    });
    try {
      const command = await manager.ensure({ terminalKey: 'finite', cwd: '/project', holdUntilExit: true,
        launchProcess: { file: '/tool', args: [] } });
      if (!command.ok) throw new Error('expected finite terminal');
      const controller = new AbortController();
      const observer = manager.waitForExit({ terminalId: command.terminalId, signal: controller.signal });
      controller.abort();
      expect(await observer).toEqual({ kind: 'unavailable' });
      expect(provider.spawned[0]!.pty.killCount).toBe(0);
      expect(await manager.requestStop({ terminalId: command.terminalId })).toEqual({ kind: 'unconfirmed' });
      expect(stopProcessTree).toHaveBeenCalledWith({ pid: provider.spawned[0]!.pty.pid }, { ownedProcessGroup: true, endsWholeProcessGroup: true });
      expect(manager.list()).toMatchObject([{ terminalId: command.terminalId, ended: false }]);
      expect((await manager.ensure({ terminalKey: 'next', cwd: '/project' })).ok).toBe(true);
      const exited = manager.waitForExit({ terminalId: command.terminalId });
      let settled = false;
      void exited.then(() => { settled = true; });
      provider.spawned[0]!.pty.emitExit({ exitCode: 143, signal: 15 });
      await Promise.resolve();
      expect(settled).toBe(false);
      expect(await manager.ensure({ terminalKey: 'finite', cwd: '/project', holdUntilExit: true,
        launchProcess: { file: '/tool', args: [] } })).toMatchObject({ ok: false, errorCode: 'terminal_busy' });
      expect((await manager.ensure({ terminalKey: 'next', cwd: '/project' })).ok).toBe(true);
      manager.dispose();
      expect(await exited).toEqual({ kind: 'unavailable' });
    } finally { manager.dispose(); }
  });

  it('lists the existing sessions and retained exits without spawning, reaping, or refreshing activity', async () => {
    const provider = new FakePtyProvider();
    let clock = 0;
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), now: () => clock, env: BASH_ENV });
    try {
      expect(manager.list()).toEqual([]);
      const first = await manager.ensure({ terminalKey: 'first', cwd: '/one', sessionId: 'session-one' });
      const second = await manager.ensure({ terminalKey: 'second', cwd: '/two', sessionId: 'session-two' });
      if (!first.ok || !second.ok) throw new Error('expected terminals');
      provider.spawned[1]!.pty.emitExit({ exitCode: 2, signal: 9 });
      clock = 59_000;
      expect(manager.list()).toEqual([
        { terminalId: first.terminalId, terminalKey: 'first', cwd: '/one', sessionId: 'session-one', ended: false, exit: null },
        { terminalId: second.terminalId, terminalKey: 'second', cwd: '/two', sessionId: 'session-two', ended: true, exit: { exitCode: 2, signal: 9 } },
      ]);
      expect(provider.spawned).toHaveLength(2);
      expect(provider.spawned.map(({ pty }) => ({ kills: pty.killCount, writes: pty.writes, resizes: pty.resizes })))
        .toEqual([{ kills: 0, writes: [], resizes: [] }, { kills: 0, writes: [], resizes: [] }]);
      expect(manager.close({ terminalId: second.terminalId })).toEqual({ ok: true });
      expect(manager.list().map((terminal) => terminal.terminalId)).toEqual([first.terminalId]);
      clock = 61_000;
      expect(manager.list()).toHaveLength(1);
      expect(provider.spawned[0]!.pty.killCount).toBe(0);
      await manager.ensure({ terminalKey: 'third', cwd: '/three' });
      expect(manager.list().map((terminal) => terminal.terminalKey)).toEqual(['first', 'third']);
    } finally {
      manager.dispose();
    }
  });
  it('applies daemon-resolved login input once, including when another presenter reuses the terminal', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV });
    const request = { terminalKey: 'login', cwd: '/tmp', launchProcess: { file: '/fake/claude', args: [], initialInput: '/login\n' } };
    expect((await manager.ensure(request)).ok).toBe(true);
    expect(await manager.ensure(request)).toMatchObject({ ok: true, reused: true });
    expect(provider.spawned[0]?.pty.writes).toEqual(['/login\n']);
    manager.dispose();
  });
  it('reuses sessions by terminalKey', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
    });

    const first = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp', cols: 80, rows: 24 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');

    const second = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp', cols: 81, rows: 25 });
    expect(second).toEqual({ ok: true, terminalId: first.terminalId, reused: true });
  });

  it('keeps terminal bytes and decoded content out of durable sinks and content-free metrics', async () => {
    const provider = new FakeByteHookProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
    });

    expect(manager.metrics()).toMatchObject({ activeTerminals: 0 });

    const first = await manager.ensure({ terminalKey: 'metrics-a', cwd: '/tmp' });
    const second = await manager.ensure({ terminalKey: 'metrics-b', cwd: '/tmp' });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) throw new Error('expected terminal sessions');

    const rawPrefix = Buffer.from('TERM-1-private-output-');
    const splitUtf8 = Buffer.from('€');
    provider.spawned[0]?.pty.emitByteHookData(Buffer.concat([rawPrefix, splitUtf8.subarray(0, 2)]));
    provider.spawned[0]?.pty.emitByteHookData(splitUtf8.subarray(2));
    const metrics = JSON.stringify(manager.metrics());
    expect(manager.metrics()).toMatchObject({ activeTerminals: 2 });
    expect(metrics).not.toContain(rawPrefix.toString('utf8'));
    expect(metrics).not.toContain(rawPrefix.toString('base64'));
    expect(metrics).not.toContain('€');

    const bytePathSource = [
      './sessions.ts',
      './byteRing.ts',
      './decode.ts',
      './metrics.ts',
    ].map((relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8')).join('\n');
    expect(bytePathSource).not.toMatch(/@\/ui\/logger|@\/persistence|node:fs|console\.(?:debug|info|log|warn|error)/);

    expect(manager.close({ terminalId: first.terminalId })).toEqual({ ok: true });
    expect(manager.metrics()).toMatchObject({ activeTerminals: 1 });
    expect(manager.close({ terminalId: second.terminalId })).toEqual({ ok: true });
    expect(manager.metrics()).toMatchObject({ activeTerminals: 0 });
  });

  it('releases every live PTY when the daemon-owned manager is disposed', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
    });

    const first = await manager.ensure({ terminalKey: 'dispose-a', cwd: '/tmp' });
    const second = await manager.ensure({ terminalKey: 'dispose-b', cwd: '/tmp' });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);

    await manager.dispose();

    expect(provider.spawned.map(({ pty }) => pty.killCount)).toEqual([1, 1]);
    if (!first.ok) throw new Error('expected first terminal');
    expect(manager.readBytes({ terminalId: first.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 })).toEqual({
      ok: false,
      errorCode: 'terminal_not_found',
      error: 'terminal_not_found',
    });
  });

  it('hangs up every terminal before a disposal settles, except managed work it is told to keep', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: BASH_ENV, platform: 'linux',
      ownerRemainder: { capture: async () => { await new Promise(resolve => setTimeout(resolve, 20)); return undefined; },
        captureTree: async () => undefined, end: async () => ({ status: 'complete', outcomes: [] }),
        observeEnd: async () => ({ status: 'complete', outcomes: [] }) } });
    expect(await manager.ensure({ terminalKey: 'person', cwd: '/tmp' })).toMatchObject({ ok: true });
    expect(await manager.ensure({ terminalKey: 'command', cwd: '/tmp', holdUntilExit: true,
      launchProcess: { file: '/bin/bash', args: [] } })).toMatchObject({ ok: true });

    await manager.dispose({ retainManagedWork: true });
    expect(provider.spawned.map(({ pty }) => pty.killCount)).toEqual([1, 0]);
    await manager.dispose();
    expect(provider.spawned.map(({ pty }) => pty.killCount)).toEqual([1, 1]);
  });

  it('reports resize-unavailable when a reused terminal cannot apply requested dimensions', async () => {
    const provider = new FakeResizeUnavailableProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
    });

    const first = await manager.ensure({ terminalKey: 'k-resize-reuse', cwd: '/tmp', cols: 80, rows: 24 });
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error('expected ok');

    expect(await manager.ensure({ terminalKey: 'k-resize-reuse', cwd: '/tmp', cols: 100, rows: 40 })).toEqual({
      ok: false,
      errorCode: 'terminal_resize_unavailable',
      error: 'terminal_resize_unavailable',
    });
    expect(provider.spawned).toHaveLength(1);
  });

  it('requests raw byte output on byte-capable platforms', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    expect(provider.spawned[0]?.params.options.encoding).toBeNull();
  });

  it('preserves invalid UTF-8 bytes in byte replay', async () => {
    const provider = new FakePtyProvider();
    const manager: ByteCapableSessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from([0x61, 0xff, 0x00, 0x62]));

    expect(typeof manager.readBytes).toBe('function');
    const read = manager.readBytes?.({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 });
    expect(read).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      mode: 'bytes',
      nextByteOffset: 4,
      availableByteOffset: 4,
      droppedBeforeByteOffset: 0,
    });
    if (!read?.ok || read.mode !== 'bytes') throw new Error('expected byte read');
    expect(Buffer.concat(read.chunks.map((chunk) => chunk.bytes))).toEqual(Buffer.from([0x61, 0xff, 0x00, 0x62]));

    const streamRead = manager.readByteStream({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxFrames: 10 });
    expect(streamRead).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      nextByteOffset: 4,
      availableByteOffset: 4,
      droppedBeforeByteOffset: 0,
      done: false,
    });
  });

  it('includes detected URL control frames in byte-stream reads', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-url', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('Open https://example.com/path\n', 'utf8'));

    const read = manager.readByteStream({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxFrames: 10 });
    expect(read).toMatchObject({ ok: true, terminalId: ensured.terminalId });
    if (!read.ok) throw new Error('expected ok');
    expect(read.frames).toEqual(expect.arrayContaining([
      expect.objectContaining({
        t: 'url',
        terminalId: ensured.terminalId,
        url: 'https://example.com/path',
        kind: 'generic',
      }),
    ]));
  });

  it('keeps URL control frames available to independent byte and control readers', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-url-readers', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('Open https://example.com/path\n', 'utf8'));

    const controlRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
      rendererId: 'control-reader',
      surfaceEpoch: 1,
    });
    expect(controlRead).toMatchObject({ ok: true, terminalId: ensured.terminalId });
    if (!controlRead.ok) throw new Error('expected ok');
    expect(controlRead.frames).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'url', url: 'https://example.com/path' }),
    ]));

    const byteRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      rendererId: 'byte-reader',
      surfaceEpoch: 1,
    });
    expect(byteRead).toMatchObject({ ok: true, terminalId: ensured.terminalId });
    if (!byteRead.ok) throw new Error('expected ok');
    expect(byteRead.frames).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'url', url: 'https://example.com/path' }),
    ]));

    const replayRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
      rendererId: 'replay-reader',
      surfaceEpoch: 1,
    });
    expect(replayRead).toMatchObject({ ok: true, terminalId: ensured.terminalId });
    if (!replayRead.ok) throw new Error('expected ok');
    expect(replayRead.frames).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'url', url: 'https://example.com/path' }),
    ]));
  });

  it('flushes an unterminated URL control frame at the final byte offset on PTY exit', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-url-exit', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    const output = 'Open https://example.com/final';
    pty.emitData(Buffer.from(output, 'utf8'));
    pty.emitExit({ exitCode: 0 });

    const read = manager.readByteStream({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxFrames: 10 });
    expect(read).toMatchObject({ ok: true, terminalId: ensured.terminalId, done: true });
    if (!read.ok) throw new Error('expected ok');
    expect(read.frames).toEqual(expect.arrayContaining([
      expect.objectContaining({
        t: 'url',
        terminalId: ensured.terminalId,
        byteOffset: Buffer.byteLength(output, 'utf8'),
        url: 'https://example.com/final',
        kind: 'generic',
      }),
    ]));
  });

  it('does not lose URL control frames when the first byte-stream read exhausts its frame budget', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-url-budget', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('Open https://example.com/path\n', 'utf8'));

    const firstRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      controlCursor: 0,
      maxBytes: 1024,
      maxFrames: 1,
    });
    expect(firstRead).toMatchObject({ ok: true, nextByteOffset: 30, nextControlCursor: 0 });
    if (!firstRead.ok) throw new Error('expected ok');
    expect(firstRead.frames.map((frame) => frame.t)).toEqual(['bytes']);

    const secondRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: firstRead.nextByteOffset,
      controlCursor: firstRead.nextControlCursor,
      maxBytes: 1024,
      maxFrames: 1,
    });
    expect(secondRead).toMatchObject({ ok: true, terminalId: ensured.terminalId, nextControlCursor: 1 });
    if (!secondRead.ok) throw new Error('expected ok');
    expect(secondRead.frames).toEqual([
      expect.objectContaining({
        t: 'url',
        terminalId: ensured.terminalId,
        url: 'https://example.com/path',
        kind: 'generic',
      }),
    ]);

    const thirdRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: secondRead.nextByteOffset,
      controlCursor: secondRead.nextControlCursor,
      maxBytes: 1024,
      maxFrames: 1,
    });
    expect(thirdRead).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      frames: [],
      nextControlCursor: 1,
    });
  });

  it('splits protocol-facing byte-stream frames at the decoded frame cap', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxBytes: 1024 * 1024, bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-large-frame', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    const payload = Buffer.alloc(TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES + 44 * 1024, 0x61);
    pty.emitData(payload);

    const read = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024 * 1024,
      maxFrames: 10,
    });

    const parsed = TerminalStreamReadResponseSchema.safeParse(read);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues));
    const byteFrames = parsed.data.ok ? parsed.data.frames.filter((frame) => frame.t === 'bytes') : [];
    expect(byteFrames.map((frame) => frame.byteLength)).toEqual([
      TERMINAL_STREAM_MAX_FRAME_DECODED_BYTES,
      44 * 1024,
    ]);
    expect(Buffer.concat(byteFrames.map((frame) => Buffer.from(decodeTerminalStreamBytesFrame(frame)))))
      .toEqual(payload);
  });

  it('limits byte-stream reads by renderer credit', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-credit', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('abcdef', 'utf8'));

    const noCredit = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
    });
    expect(noCredit).toMatchObject({
      ok: true,
      nextByteOffset: 0,
      availableByteOffset: 6,
    });
    if (!noCredit.ok) throw new Error('expected ok');
    expect(noCredit.frames.filter((frame) => frame.t === 'bytes')).toEqual([]);

    const read = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 2,
    });
    expect(read).toMatchObject({
      ok: true,
      nextByteOffset: 2,
      availableByteOffset: 6,
    });
    if (!read.ok) throw new Error('expected ok');
    expect(read.frames).toEqual([
      expect.objectContaining({ t: 'bytes', byteOffset: 0, byteLength: 2 }),
    ]);
  });

  it('does not renew the terminal I/O anchor through reads, acknowledgements, ensure or resize', async () => {
    let now = 0;
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => now,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-zero-credit-liveness', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('abcdef', 'utf8'));
    now = 50;
    expect(manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
    })).toMatchObject({ ok: true, nextByteOffset: 0 });

    now = 120;
    manager.readBytes({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 });
    manager.acknowledgeByteStream({ terminalId: ensured.terminalId, ackedByteOffset: 0 });
    manager.resize({ terminalId: ensured.terminalId, cols: 100, rows: 40 });
    await manager.ensure({ terminalKey: 'k-zero-credit-liveness', cwd: '/tmp' });
    expect(manager.readGuardResources()[0]?.lastActivityAtMs).toBe(0);
    expect(await manager.input({ terminalId: ensured.terminalId, data: 'still attached' })).toEqual({ ok: true });
    expect(pty.writes).toEqual(['still attached']);
    expect(manager.readGuardResources()[0]?.lastActivityAtMs).toBe(120);
    manager.dispose();
  });

  it('retains more than twenty silent terminals without a default reaper or capacity eviction', async () => {
    vi.useFakeTimers();
    try {
      let now = 0;
      const provider = new FakePtyProvider();
      const manager = createTerminalPtySessionManager({
        ptyProvider: provider,
        config: defaultConfig(),
        now: () => now,
        env: BASH_ENV,
        platform: 'linux',
      });

      for (let index = 0; index < 25; index += 1) {
        expect((await manager.ensure({ terminalKey: `idle-silent-${index}`, cwd: '/tmp' })).ok).toBe(true);
      }
      expect(manager.list()).toHaveLength(25);
      now = 24 * 60 * 60_000;
      vi.advanceTimersByTime(now);
      expect(manager.list()).toHaveLength(25);
      expect(provider.spawned.map(({ pty }) => pty.killCount)).toEqual(Array(25).fill(0));
      expect(vi.getTimerCount()).toBe(0);
      manager.dispose();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('delivers byte-stream URL control frames even when byte credit is exhausted', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-url-no-credit', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('Open https://example.com/path\n', 'utf8'));

    const read = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
    });

    expect(read).toMatchObject({
      ok: true,
      nextByteOffset: 0,
      availableByteOffset: 30,
    });
    if (!read.ok) throw new Error('expected ok');
    expect(read.frames).toEqual([
      expect.objectContaining({
        t: 'url',
        terminalId: ensured.terminalId,
        url: 'https://example.com/path',
        kind: 'generic',
      }),
    ]);
  });

  it('delivers byte-stream exit frames when caught up with no byte credit', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-exit-no-credit', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitExit({ exitCode: 7 });

    const read = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
    });

    expect(read).toMatchObject({
      ok: true,
      nextByteOffset: 0,
      availableByteOffset: 0,
      done: true,
    });
    if (!read.ok) throw new Error('expected ok');
    expect(read.frames).toEqual([{
      t: 'exit',
      terminalId: ensured.terminalId,
      byteOffset: 0,
      exitCode: 7,
      signal: null,
    }]);
  });

  it('keeps byte-stream reads open when the exit frame is deferred by the frame budget', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-exit-budget', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('a', 'utf8'));
    pty.emitExit({ exitCode: 9 });

    const firstRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 1,
    });
    expect(firstRead).toMatchObject({
      ok: true,
      nextByteOffset: 1,
      availableByteOffset: 1,
      done: false,
    });
    if (!firstRead.ok) throw new Error('expected ok');
    expect(firstRead.frames).toEqual([
      expect.objectContaining({ t: 'bytes', byteOffset: 0, byteLength: 1 }),
    ]);

    const secondRead = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: firstRead.nextByteOffset,
      maxBytes: 1024,
      maxFrames: 1,
    });
    expect(secondRead).toMatchObject({
      ok: true,
      nextByteOffset: 1,
      availableByteOffset: 1,
      done: true,
    });
    if (!secondRead.ok) throw new Error('expected ok');
    expect(secondRead.frames).toEqual([{
      t: 'exit',
      terminalId: ensured.terminalId,
      byteOffset: 1,
      exitCode: 9,
      signal: null,
    }]);
  });

  it('records renderer ACK lag metrics without moving ACK state backwards', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-ack', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('abcdef', 'utf8'));

    expect(manager.acknowledgeByteStream({
      terminalId: ensured.terminalId,
      rendererId: 'web',
      surfaceEpoch: 1,
      ackedByteOffset: 2,
    })).toEqual({ ok: true });
    expect(manager.metrics()).toMatchObject({
      acknowledgedByteOffsetHighWater: 2,
      rendererAckLagBytesHighWater: 4,
    });

    expect(manager.acknowledgeByteStream({
      terminalId: ensured.terminalId,
      rendererId: 'web',
      surfaceEpoch: 1,
      ackedByteOffset: 1,
    })).toEqual({ ok: true });
    expect(manager.metrics()).toMatchObject({
      acknowledgedByteOffsetHighWater: 2,
      rendererAckLagBytesHighWater: 4,
    });
  });

  it('bounds renderer ACK identity retention while keeping the most recently active identity', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxEvents: 2 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-ack-retention', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from('abcdefghijklmnopqrst', 'utf8'));

    expect(manager.acknowledgeByteStream({ terminalId: ensured.terminalId, rendererId: 'renderer-a', surfaceEpoch: 1, ackedByteOffset: 10 })).toEqual({ ok: true });
    expect(manager.acknowledgeByteStream({ terminalId: ensured.terminalId, rendererId: 'renderer-b', surfaceEpoch: 1, ackedByteOffset: 11 })).toEqual({ ok: true });
    expect(manager.acknowledgeByteStream({ terminalId: ensured.terminalId, rendererId: 'renderer-a', surfaceEpoch: 1, ackedByteOffset: 12 })).toEqual({ ok: true });
    expect(manager.acknowledgeByteStream({ terminalId: ensured.terminalId, rendererId: 'renderer-c', surfaceEpoch: 1, ackedByteOffset: 13 })).toEqual({ ok: true });

    expect(manager.acknowledgeByteStream({ terminalId: ensured.terminalId, rendererId: 'renderer-b', surfaceEpoch: 1, ackedByteOffset: 1 })).toEqual({ ok: true });
    expect(manager.metrics()).toMatchObject({
      acknowledgedByteOffsetHighWater: 13,
      rendererAckLagBytesHighWater: 19,
    });
  });

  it('reports byte gaps when the byte ring overflows', async () => {
    const provider = new FakePtyProvider();
    const manager: ByteCapableSessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig({ bufferMaxBytes: 4, bufferMaxEvents: 10 }),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp' });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitData(Buffer.from([0x01, 0x02, 0x03]));
    pty.emitData(Buffer.from([0x04, 0x05, 0x06]));

    expect(typeof manager.readBytes).toBe('function');
    const read = manager.readBytes?.({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 });
    expect(read).toMatchObject({
      ok: true,
      mode: 'bytes',
      availableByteOffset: 6,
      droppedBeforeByteOffset: 3,
    });
    if (!read?.ok || read.mode !== 'bytes') throw new Error('expected byte read');
    expect(Buffer.concat(read.chunks.map((chunk) => chunk.bytes))).toEqual(Buffer.from([0x04, 0x05, 0x06]));
  });

  it('exposes structured legacy-only byte status on Windows', async () => {
    const provider = new FakePtyProvider();
    const manager: ByteCapableSessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: 'powershell.exe' } as NodeJS.ProcessEnv,
      platform: 'win32',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: 'C:\\Users\\tester' });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');

    expect(provider.spawned[0]?.params.options.encoding).toBe('utf8');
    expect(typeof manager.readBytes).toBe('function');
    const read = manager.readBytes?.({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 });
    expect(read).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      mode: 'legacyOnly',
      provider: 'windows-conpty',
    });
  });

  it('preserves legacy-only byte-stream status even when the renderer has no byte credit', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: 'powershell.exe' } as NodeJS.ProcessEnv,
      platform: 'win32',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-legacy-stream', cwd: 'C:\\Users\\tester' });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');

    const read = manager.readByteStream({
      terminalId: ensured.terminalId,
      byteOffset: 0,
      maxBytes: 1024,
      maxFrames: 10,
      creditBytes: 0,
    });
    expect(read).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      frames: [
        expect.objectContaining({
          t: 'legacyOnly',
          terminalId: ensured.terminalId,
          provider: 'windows-conpty',
        }),
      ],
    });
  });

  it('fails closed when the PTY provider cannot resize the backing terminal', async () => {
    const provider = new FakeResizeUnavailableProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-resize', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');

    expect(manager.resize({ terminalId: ensured.terminalId, cols: 100, rows: 40 })).toEqual({
      ok: false,
      errorCode: 'terminal_resize_unavailable',
      error: 'terminal_resize_unavailable',
    });
  });

  it('applies renderer-neutral input events at the PTY boundary', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-input-event', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');
    const options = { signal: new AbortController().signal };

    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'text', text: 'ls' },
    }, options)).toEqual({ ok: true });
    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'paste', text: 'a\nb', bracketed: true },
    }, options)).toEqual({ ok: true });
    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'key', key: 'Enter', modifiers: [] },
    }, options)).toEqual({ ok: true });
    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'key', key: 'c', modifiers: ['ctrl'] },
    }, options)).toEqual({ ok: true });
    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'ime', phase: 'commit', text: 'あ' },
    }, options)).toEqual({ ok: true });
    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'resize', cols: 120, rows: 40 },
    }, options)).toEqual({ ok: true });

    expect(pty.writes).toEqual([
      'ls',
      '\u001b[200~a\rb\u001b[201~',
      '\r',
      '\u0003',
      'あ',
    ]);
    expect(pty.resizes).toEqual([{ cols: 120, rows: 40 }]);
  });

  it('sizes the terminal for the most recently active viewer and keeps the size when a viewer leaves', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, config: defaultConfig(), env: { SHELL: '/bin/sh' }, platform: 'linux' });
    try {
      const ensured = await manager.ensure({ terminalKey: 'viewers', cwd: '/tmp', cols: 80, rows: 24 });
      if (!ensured.ok) throw new Error('ensure failed');
      const pty = provider.spawned[0]!.pty;
      const terminalId = ensured.terminalId;
      expect(manager.resize({ terminalId, cols: 200, rows: 50, viewerId: 'wide' })).toEqual({ ok: true });
      expect(manager.resize({ terminalId, cols: 90, rows: 30, viewerId: 'narrow' })).toEqual({ ok: true });
      // The wide viewer types: the terminal takes its size again before its input.
      expect(await manager.inputEvent({ terminalId, event: { t: 'text', text: 'w' } }, { viewerId: 'wide' })).toEqual({ ok: true });
      // Input at the current size, and input without a viewer (the controller), change nothing.
      expect(await manager.input({ terminalId, data: 'x' }, { viewerId: 'wide' })).toEqual({ ok: true });
      expect(await manager.input({ terminalId, data: 'y' })).toEqual({ ok: true });
      expect(pty.resizes).toEqual([{ cols: 200, rows: 50 }, { cols: 90, rows: 30 }, { cols: 200, rows: 50 }]);
      expect(pty.writes).toEqual(['w', 'x', 'y']);
      // The wide viewer leaves: the size stays; the narrow viewer's next input restores its own.
      manager.forgetViewer({ terminalId, viewerId: 'wide' });
      expect(await manager.input({ terminalId, data: 'n' }, { viewerId: 'narrow' })).toEqual({ ok: true });
      expect(pty.resizes).toEqual([{ cols: 200, rows: 50 }, { cols: 90, rows: 30 }, { cols: 200, rows: 50 }, { cols: 90, rows: 30 }]);
      expect(await manager.input({ terminalId, data: 'g' }, { viewerId: 'wide' })).toEqual({ ok: true });
      expect(pty.resizes).toHaveLength(4);
    } finally { manager.dispose(); }
  });

  it('rejects semantic mouse input instead of writing unsafe escape sequences without renderer mode state', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k-mouse-event', cwd: '/tmp', cols: 80, rows: 24 });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    expect(await manager.inputEvent({
      terminalId: ensured.terminalId,
      event: { t: 'mouse', kind: 'down', button: 0, x: 1, y: 1, modifiers: [] },
    })).toEqual({
      ok: false,
      code: 'terminal_input_unsupported',
      message: 'terminal_input_unsupported',
    });
    expect(pty.writes).toEqual([]);
  });

  it('diagnoses decoded byte-hook output as legacy-only instead of treating it as byte-faithful', async () => {
    const provider = new FakeByteHookProvider();
    const manager: ByteCapableSessionManager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: { SHELL: '/bin/bash' } as NodeJS.ProcessEnv,
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp' });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitByteHookData('decoded output');

    const read = manager.readBytes?.({ terminalId: ensured.terminalId, byteOffset: 0, maxBytes: 1024, maxChunks: 10 });
    expect(read).toMatchObject({
      ok: true,
      terminalId: ensured.terminalId,
      mode: 'legacyOnly',
      provider: 'unknown',
    });
  });

  it('suppresses zsh prompt EOL markers in embedded terminal sessions by default', async () => {
    const provider = new FakePtyProvider();
    const env: NodeJS.ProcessEnv = { SHELL: '/bin/zsh' };
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env,
      platform: 'darwin',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp' });
    expect(ensured.ok).toBe(true);

    const spawnedEnv = provider.spawned[0]?.params.options.env;
    expect(provider.spawned[0]?.params.args).toEqual(['-l', '+o', 'prompt_sp']);
    expect(spawnedEnv).toMatchObject({
      SHELL: '/bin/zsh',
      PROMPT_EOL_MARK: '',
    });
    expect(env.PROMPT_EOL_MARK).toBeUndefined();
  });

  it('uses the configured zsh prompt EOL marker override when provided', async () => {
    const provider = new FakePtyProvider();
    const env: NodeJS.ProcessEnv = {
      SHELL: '/bin/zsh',
      HAPPIER_DAEMON_TERMINAL_PROMPT_EOL_MARK: 'marker',
    };
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env,
      platform: 'darwin',
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/tmp' });
    expect(ensured.ok).toBe(true);

    expect(provider.spawned[0]?.params.args).toEqual(['-l']);
    expect(provider.spawned[0]?.params.options.env).toMatchObject({
      SHELL: '/bin/zsh',
      HAPPIER_DAEMON_TERMINAL_PROMPT_EOL_MARK: 'marker',
      PROMPT_EOL_MARK: 'marker',
    });
  });

  it('keeps API Tokens and CLI continuation handoffs out of PTY shells', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: {
        SHELL: '/bin/bash',
        HAPPIER_TOKEN: 'hap_v1_ambient_token_secret',
        HAPPIER_CLI_API_TOKEN_HANDOFF_V1: 'hap_v1_handoff_token_secret',
      },
      platform: 'linux',
    });

    const ensured = await manager.ensure({ terminalKey: 'token-safe-shell', cwd: '/tmp' });
    expect(ensured.ok).toBe(true);
    expect(provider.spawned[0]?.params.options.env).not.toHaveProperty('HAPPIER_TOKEN');
    expect(provider.spawned[0]?.params.options.env).not.toHaveProperty('HAPPIER_CLI_API_TOKEN_HANDOFF_V1');
  });

});

describe('TerminalPtySessionManager terminal->port registration', () => {
  it.each(['close', 'exit', 'initial input', 'immediate input', 'immediate event', 'close before input', 'cancelled input'] as const)('retains the terminal owner Home identity across routing aliases and observes its surviving child after %s', async (ending) => {
    const scope = resolveProcessOwnerScopeKey(configuration.happyHomeDir);
    const rootPid = 4321;
    const childPid = 4322;
    let sampledAt = 1_000;
    let censusReads = 0;
    let unblock!: () => void;
    const censusGate = new Promise<void>((resolve) => { unblock = resolve; });
    const rows = new Map<number, { parent: number; ticks: number; tag: string }>([
      [process.pid, { parent: 1, ticks: 10, tag: '' }],
      [rootPid, { parent: process.pid, ticks: 100, tag: '' }],
      [childPid, { parent: rootPid, ticks: 110, tag: '' }],
    ]);
    const censusDependencies: ProcessCensusDependencies = { platform: 'linux', selfPid: process.pid, now: () => sampledAt,
      linuxBoundary: {
        async readdir() { censusReads++; await censusGate; return [...rows.keys()].map(String); },
        async readlink() { return '/fixture'; },
        async readFile(path) {
          const pid = Number(path.split('/')[2]);
          const row = rows.get(pid);
          if (!row) throw Object.assign(new Error('absent'), { code: 'ENOENT' });
          if (path.endsWith('/status')) return 'Uid:\t1000\n';
          if (path.endsWith('/stat')) return `${pid} (fixture) ${['S', String(row.parent), String(rootPid), '1', '0', '0', ...Array(13).fill('0'), String(row.ticks), '0', '0'].join(' ')}`;
          if (path.endsWith('/environ')) return row.tag ? `HAPPIER_PROCESS_OWNER=${row.tag}\0` : '';
          return '';
        },
      } };
    const registry = createTerminalProcessRegistry();
    const endedRoots: HappierProcessRootSource[] = [];
    let manager: ReturnType<typeof createTerminalPtySessionManager>;
    const runtime = createProcessOwnershipRuntime({ platform: 'linux', daemonScopeKey: scope, censusDependencies,
      listRoots: snapshot => listHappierProcessRoots({ snapshot, platform: 'linux', daemonScopeKey: scope,
        terminalRegistry: registry, endedRoots,
        terminalRequesterAttribution: terminalId => {
          const custody = manager.getCustody(terminalId);
          return custody ? { serverId: ending === 'immediate event' ? 'srv_foreign_terminal' : 'srv_terminal_home', machineId: custody.machineId,
            installationId: custody.installationId, accountId: custody.requesterAccountId } : undefined;
        } }) });
    const pass = createLeftBehindPass({ processOwnershipRuntime: runtime });
    const firstPassOwners: string[] = [];
    const remainder = createEndOwnerRemainder({ processOwnershipRuntime: runtime, platform: 'linux', daemonScopeKey: scope,
      retainEndedRoots: roots => { endedRoots.push(...roots); },
      firstPass: async owner => { firstPassOwners.push(owner.kind); await pass.firstPass(owner); } });
    class ExitingPty extends FakePty {
      override write(data: string) {
        // Input consumes the pending birth witness; it never starts a second census.
        expect(censusReads).toBe(1);
        super.write(data);
        if (ending === 'initial input' || ending === 'immediate input' || ending === 'immediate event') this.kill();
      }
      override kill() {
        super.kill();
        rows.delete(rootPid);
        rows.get(childPid)!.parent = 1;
        this.emitExit({ exitCode: 0 });
      }
    }
    const pty = new ExitingPty(rootPid);
    manager = createTerminalPtySessionManager({ config: defaultConfig(), platform: 'linux',
      env: BASH_ENV, terminalRegistry: registry, ownerRemainder: remainder,
      ptyProvider: { spawn(input) {
        // PTY creation is the genuine OS boundary; both native processes inherit the host tag.
        rows.get(rootPid)!.tag = input.options.env?.HAPPIER_PROCESS_OWNER ?? '';
        rows.get(childPid)!.tag = rows.get(rootPid)!.tag;
        return pty;
      } } });
    try {
      const opening = manager.ensure({ terminalKey: 'left-behind', cwd: '/fixture', custody: {
        kind: 'machine', serverId: 'daemon-profile-alias', homeServerIdentityId: 'srv_terminal_home',
        machineId: 'machine', installationId: 'installation',
        requesterAccountId: 'owner', rootPath: '/fixture',
      }, ...(ending === 'initial input' ? { launchProcess: { file: '/bin/bash', args: [], initialInput: 'nohup sleep 3600 & exit\n' } } : {}) });
      if (ending === 'initial input') unblock();
      const ensured = await opening;
      if (!ensured.ok) throw new Error(ensured.errorCode);
      if (ending === 'immediate input' || ending === 'immediate event' || ending === 'close before input'
        || ending === 'cancelled input') {
        // A person can submit a command as soon as open returns, before the
        // asynchronous first census has witnessed the terminal's native birth.
        const data = 'nohup sleep 3600 & exit\n';
        const controller = new AbortController();
        const sent = ending === 'immediate event'
          ? manager.inputEvent({ terminalId: ensured.terminalId, event: { t: 'text', text: data } })
          : manager.input({ terminalId: ensured.terminalId, data }, {
            signal: controller.signal,
          });
        if (ending === 'close before input') expect(manager.close({ terminalId: ensured.terminalId })).toEqual({ ok: true });
        if (ending === 'cancelled input') controller.abort();
        if (ending === 'cancelled input') {
          // Cancellation releases this caller without cancelling its owner's witness.
          await expect(sent).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
        }
        unblock();
        if (ending === 'close before input') {
          await expect(sent).resolves.toMatchObject({ ok: false, errorCode: 'terminal_not_found' });
          expect(pty.writes).toEqual([]);
        } else if (ending === 'cancelled input') {
          await expect(sent).resolves.toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
          expect(pty.writes).toEqual([]);
          expect(manager.close({ terminalId: ensured.terminalId })).toEqual({ ok: true });
        } else await expect(sent).resolves.toEqual({ ok: true });
      } else if (ending === 'initial input') {
        expect(pty.writes).toEqual(['nohup sleep 3600 & exit\n']);
      } else if (ending === 'close') {
        expect(manager.close({ terminalId: ensured.terminalId })).toEqual({ ok: true });
        expect(pty.killCount).toBe(0);
        expect(registry.lookupByPid(rootPid)).not.toBeNull();
        unblock();
      } else {
        unblock();
        expect((await runtime.readOwners({ freshness: 'fresh' })).status).toBe('ok');
        rows.delete(rootPid);
        rows.get(childPid)!.parent = 1;
        pty.emitExit({ exitCode: 0 });
      }
      await vi.waitFor(() => expect(firstPassOwners).toEqual(['terminal']));
      const observed = await runtime.readOwners({ freshness: 'fresh' });
      expect(observed.status === 'ok' && observed.rows.find(row => row.pid === childPid))
        .toMatchObject({ owner: { kind: 'terminal', terminalId: ensured.terminalId }, ownerEnded: true, level: 'left_behind' });
      expect(endedRoots).toContainEqual(expect.objectContaining({
        owner: { kind: 'terminal', terminalId: ensured.terminalId },
        requesterWorkAttributionV1: { serverId: ending === 'immediate event' ? 'srv_foreign_terminal' : 'srv_terminal_home',
          machineId: 'machine', installationId: 'installation', accountId: 'owner' },
      }));
      expect(rows.has(childPid)).toBe(true);
      expect(registry.lookupByPid(rootPid)).toBeNull();
      expect(await pass.readConfirmed()).toEqual({ status: 'ok', items: [] });
      sampledAt += 60_000;
      const confirmed = await pass.readConfirmed();
      expect(confirmed).toMatchObject({ status: 'ok', items: [{ pid: childPid,
        owner: { kind: 'terminal', terminalId: ensured.terminalId } }] });
      manager.close({ terminalId: ensured.terminalId });
      await Promise.resolve();
      expect(firstPassOwners).toEqual(['terminal']);
    } finally {
      unblock();
      manager.dispose();
      pass.dispose();
    }
  });

  it('registers spawned pids with workspace + session + terminal attribution', async () => {
    const provider = new FakePtyProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web', sessionId: 'session-a' });
    expect(ensured.ok).toBe(true);
    if (!ensured.ok) throw new Error('expected ok');

    expect(registry.lookupByPid(provider.spawned[0]!.pty.pid)).toEqual({
      workspacePath: '/repo/web',
      terminalId: ensured.terminalId,
      sessionId: 'session-a',
    });
  });

  it('omits sessionId from the registration when none is supplied', async () => {
    const provider = new FakePtyProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web' });

    expect(registry.lookupByPid(provider.spawned[0]!.pty.pid)).toMatchObject({ workspacePath: '/repo/web' });
    expect(registry.lookupByPid(provider.spawned[0]!.pty.pid)?.sessionId).toBeUndefined();
  });

  it('unregisters identity-checked on close', async () => {
    const provider = new FakePtyProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web', sessionId: 'session-a' });
    if (!ensured.ok) throw new Error('expected ok');
    manager.close({ terminalId: ensured.terminalId });

    expect(registry.lookupByPid(provider.spawned[0]!.pty.pid)).toBeNull();
  });

  it('unregisters identity-checked on self-exit', async () => {
    const provider = new FakePtyProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    const ensured = await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web', sessionId: 'session-a' });
    if (!ensured.ok) throw new Error('expected ok');
    const pty = provider.spawned[0]?.pty;
    if (!pty) throw new Error('missing fake pty');

    pty.emitExit({ exitCode: 0, signal: 0 });

    expect(registry.lookupByPid(pty.pid)).toBeNull();
  });

  it('re-registers with a new terminalId on restart (replace-by-key) and unregisters the old run', async () => {
    const provider = new FakePtyProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    const first = await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web', sessionId: 'session-a' });
    if (!first.ok) throw new Error('expected ok');
    const restarted = await manager.restart({ terminalKey: 'k1', cwd: '/repo/web' });
    if (!restarted.ok) throw new Error('expected ok');

    expect(restarted.terminalId).not.toBe(first.terminalId);
    expect(registry.lookupByPid(provider.spawned[1]!.pty.pid)).toMatchObject({ terminalId: restarted.terminalId, sessionId: 'session-a' });
    // A delayed older run cannot clear the newer scoped registration.
    provider.spawned[0]!.pty.emitExit({ exitCode: 0 });
    expect(registry.lookupByPid(provider.spawned[1]!.pty.pid)?.terminalId).toBe(restarted.terminalId);
    expect(manager.list()).toMatchObject([{ terminalId: restarted.terminalId, sessionId: 'session-a' }]);
  });

  it('skips registration when the backend cannot supply a pid', async () => {
    class PidlessPty extends FakePty {
      constructor() {
        super(0);
      }
    }
    class PidlessProvider extends FakePtyProvider {
      override spawn(params: PtySpawnParams): PtyProcess {
        const pty = new PidlessPty();
        this.spawned.push({ params, pty });
        return pty;
      }
    }
    const provider = new PidlessProvider();
    const registry = createTerminalProcessRegistry();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      config: defaultConfig(),
      now: () => 0,
      env: BASH_ENV,
      platform: 'linux',
      terminalRegistry: registry,
    });

    await manager.ensure({ terminalKey: 'k1', cwd: '/repo/web', sessionId: 'session-a' });

    expect(registry.lookupByPid(0)).toBeNull();
  });
});

describe('native requester PTY transport', () => {
  const AGENT_LAUNCH_TERMINAL_READY = '\x1b]777;happier-agent-launch-ready\x07';
  const AGENT_LAUNCH_TERMINAL_ACCEPTED = '\x1b]777;happier-agent-launch-accepted\x07';
  const member = { ...deriveAgentIsolationMemberIdentity({ homeServerIdentityId: 'stable-home', requester: { serverId: 'home', machineId: 'machine',
    installationId: 'installation', accountId: 'member' } }), agentUid: 41001, agentGid: 41001 };
  const custody = { kind: 'session' as const, serverId: 'home', requesterAccountId: 'member', machineId: 'machine',
    installationId: 'installation', sessionId: 'member-session', rootPath: '/fixture' };
  function nativeLaunch() {
    return { command: 'sudo', args: ['-n', '-u', member.username, '--', '/installed/happier', 'agent-launch'], env: {}, cwd: '/fixture',
      stdinPreamble: encodeAgentLaunchFrame({ v: 1, executable: '/bin/sh', args: [], cwd: '/fixture',
        runtimeHome: member.home + '/runtime/person', environment: {}, selectedMaterials: [],
        nativeIdentity: { username: member.username, agentUid: member.agentUid, agentGid: member.agentGid, home: member.home } }), release() {} };
  }
  it('waits for raw readiness and frame acceptance before input, keeps binary output/resize/exit, and never reuses another OS identity', async () => {
    const provider = new FakeByteHookProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux',
      env: { SHELL: '/bin/sh', PRIVATE_DAEMON_VALUE: 'must-not-forward', HAPPIER_HOME_DIR: '/private-daemon' }, config: defaultConfig() });
    const authorizedNativeLaunch = nativeLaunch();
    const input = { terminalKey: 'isolated', cwd: '/fixture', sessionId: 'member-session', custody,
      nativeExecutionIdentity: member, authorizedNativeLaunch, launchProcess: { file: '/bin/sh', args: [], initialInput: 'hello\n' } };
    try {
      let settled = false;
      const pending = manager.ensure(input).then(result => { settled = true; return result; });
      await Promise.resolve();
      const { pty, params } = provider.spawned[0]!;
      expect(pty.writes).toEqual([]);
      expect(params.options.env).not.toHaveProperty('PRIVATE_DAEMON_VALUE');
      for (const char of AGENT_LAUNCH_TERMINAL_READY) pty.emitByteHookData(Buffer.from(char));
      expect(pty.writes).toEqual([Buffer.from(authorizedNativeLaunch.stdinPreamble).toString('base64') + '\n']);
      await Promise.resolve(); expect(settled).toBe(false);
      pty.emitByteHookData(Buffer.from(AGENT_LAUNCH_TERMINAL_ACCEPTED));
      const opened = await pending;
      if (!opened.ok) throw new Error(opened.errorCode);
      expect(pty.writes.at(-1)).toBe('hello\n');
      const bytes = Buffer.from([0, 255, 240, 159, 154, 128, 10]);
      pty.emitByteHookData(bytes);
      const output = manager.readBytes({ terminalId: opened.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 });
      if (!output.ok || output.mode !== 'bytes') throw new Error('Expected native bytes');
      expect(Buffer.concat(output.chunks.map(chunk => chunk.bytes))).toEqual(bytes);
      expect(manager.resize({ terminalId: opened.terminalId, cols: 101, rows: 37 })).toEqual({ ok: true });
      expect(pty.resizes.at(-1)).toEqual({ cols: 101, rows: 37 });
      expect(await manager.ensure(input)).toMatchObject({ ok: true, reused: true, terminalId: opened.terminalId });
      expect(pty.writes).toHaveLength(2);
      expect(await manager.ensure({ ...input, nativeExecutionIdentity: { ...member, agentUid: member.agentUid + 1 } }))
        .toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      expect(await manager.ensure({ ...input, nativeExecutionIdentity: undefined, authorizedNativeLaunch: undefined }))
        .toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      const observed = manager.waitForExit({ terminalId: opened.terminalId });
      pty.emitExit({ exitCode: 17 });
      expect(await observed).toMatchObject({ kind: 'exited', exit: { exitCode: 17 } });
      expect(provider.spawned).toHaveLength(1);
    } finally { manager.dispose(); }
  });
  it('refuses a legacy own-Session adoption for a private member and preserves the owner terminal', async () => {
    const provider = new FakePtyProvider();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux', env: BASH_ENV, config: defaultConfig() });
    try {
      const owner = await manager.ensure({ terminalKey: 'legacy', cwd: '/fixture', sessionId: 'member-session' });
      expect(owner).toMatchObject({ ok: true, reused: false });
      const launch = manager.ensure({ terminalKey: 'legacy', cwd: '/fixture', sessionId: 'member-session', custody,
        nativeExecutionIdentity: member, authorizedNativeLaunch: nativeLaunch() });
      await Promise.resolve();
      expect(provider.spawned).toHaveLength(2);
      provider.spawned[1]!.pty.emitData(AGENT_LAUNCH_TERMINAL_READY + AGENT_LAUNCH_TERMINAL_ACCEPTED);
      const memberTerminal = await launch;
      expect(memberTerminal).toMatchObject({ ok: true, reused: false });
      if (owner.ok && memberTerminal.ok) expect(memberTerminal.terminalId).not.toBe(owner.terminalId);
      expect(manager.list()).toHaveLength(2);
    } finally { manager.dispose(); }
  });
  it('cancels before raw readiness without sending selected bytes and stops through the exact shim carrier', async () => {
    const provider = new FakeByteHookProvider();
    const controller = new AbortController();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux', env: BASH_ENV, config: defaultConfig() });
    try {
      const pending = manager.ensure({ terminalKey: 'cancel-native', cwd: '/fixture', sessionId: 'member-session', custody,
        nativeExecutionIdentity: member, authorizedNativeLaunch: nativeLaunch(), signal: controller.signal });
      await Promise.resolve();
      const pty = provider.spawned[0]!.pty;
      const signals: Array<string | undefined> = [];
      const terminalProcess: PtyProcess = pty;
      vi.spyOn(terminalProcess, 'kill').mockImplementation(signal => { signals.push(signal); pty.emitExit({ exitCode: 143 }); });
      controller.abort();
      expect(await pending).toMatchObject({ ok: false, errorCode: 'terminal_forbidden' });
      expect(pty.writes).toEqual([]);
      expect(signals[0]).toBe('SIGTERM');
      expect(manager.list()).toHaveLength(0);
    } finally { manager.dispose(); }
  });
  it('cancels a finite native launch before raw readiness without sending selected bytes', async () => {
    const provider = new FakeByteHookProvider();
    const controller = new AbortController();
    const manager = createTerminalPtySessionManager({ ptyProvider: provider, platform: 'linux', env: BASH_ENV, config: defaultConfig() });
    try {
      const launch = nativeLaunch();
      const pending = executeHostFiniteTerminalProcess({ operation: { signal: controller.signal }, terminalSessions: manager,
        requesterAccountId: 'member', terminalCustody: { serverId: 'home', requesterAccountId: 'member', machineId: 'machine',
          installationId: 'installation', rootPath: '/fixture', workspaceRefId: 'workspace', projectKey: 'workspace' }, terminalKey: 'cancel-finite-native',
        launch: { ...launch, cwd: '/fixture' }, authorizedNativeLaunch: launch, nativeExecutionIdentity: member,
        progress: { phase: 'command', label: 'Running command' }, failureCode: 'command_failed',
        attachment: ({ terminalId }) => ({ kind: 'projectCommand', purpose: 'script', serverId: 'home',
          machineId: 'machine', workspaceRefId: 'workspace', cwd: '/fixture', terminalId }),
      });
      await vi.waitFor(() => expect(provider.spawned).toHaveLength(1));
      const pty = provider.spawned[0]!.pty;
      const terminalProcess: PtyProcess = pty;
      vi.spyOn(terminalProcess, 'kill').mockImplementation(() => { pty.emitExit({ exitCode: 143 }); });
      controller.abort();
      expect(await pending).toMatchObject({ kind: 'no_launch', result: { ok: false, errorCode: 'terminal_forbidden' } });
      expect(pty.writes).toEqual([]);
      expect(manager.list()).toHaveLength(0);
    } finally { manager.dispose(); }
  });
  it('marks operation runtime self-retired only on explicit stripped marker and falls back on SIGKILL/137 or unmarked exit', async () => {
    const AGENT_LAUNCH_OPERATION_RUNTIME_RETIRED = '\x1b]777;happier-agent-launch-operation-runtime-retired\x07';
    const provider = new FakeByteHookProvider();
    const manager = createTerminalPtySessionManager({
      ptyProvider: provider,
      platform: 'linux',
      env: BASH_ENV,
      config: defaultConfig(),
      probeProcessGroup: () => 'absent',
    });
    try {
      // (a) Clean in-process retirement emits marker (even fragmented + synchronous exit), stripped from output.
      let selfRetiredCount = 0;
      const cleanLaunch = {
        ...nativeLaunch(),
        onOperationRuntimeSelfRetired: () => { selfRetiredCount += 1; },
      };
      const cleanPending = manager.ensure({
        terminalKey: 'self-retire-clean',
        cwd: '/fixture',
        sessionId: 'member-session',
        custody,
        holdUntilExit: true,
        nativeExecutionIdentity: member,
        authorizedNativeLaunch: cleanLaunch,
        launchProcess: { file: '/bin/sh', args: [] },
      });
      await Promise.resolve();
      const cleanPty = provider.spawned[0]!.pty;
      cleanPty.ownedProcessGroupId = 4242;
      cleanPty.emitByteHookData(Buffer.from(AGENT_LAUNCH_TERMINAL_READY));
      // Coalesced accepted + user bytes + fragmented retired marker + synchronous exit in same tick!
      cleanPty.emitByteHookData(Buffer.from(AGENT_LAUNCH_TERMINAL_ACCEPTED + 'hello' + AGENT_LAUNCH_OPERATION_RUNTIME_RETIRED.slice(0, 12)));
      cleanPty.emitByteHookData(Buffer.from(AGENT_LAUNCH_OPERATION_RUNTIME_RETIRED.slice(12)));
      cleanPty.emitExit({ exitCode: 0, signal: 0 });
      const cleanOpened = await cleanPending;
      if (!cleanOpened.ok) throw new Error(cleanOpened.errorCode);
      expect(selfRetiredCount).toBe(1);
      const cleanBytes = manager.readBytes({ terminalId: cleanOpened.terminalId, byteOffset: 0, maxBytes: 1000, maxChunks: 10 });
      if (!cleanBytes.ok || cleanBytes.mode !== 'bytes') throw new Error('Expected bytes');
      expect(Buffer.concat(cleanBytes.chunks.map(c => c.bytes)).toString('utf8')).toBe('hello');

      // (b) sudo SIGKILL/OOM (exitCode=137, signal=0) or cleanup throw (exitCode=1, signal=null) without marker MUST NOT self-retire.
      for (const [label, exit] of [
        ['sigkill-137', { exitCode: 137, signal: 0 }],
        ['cleanup-throw', { exitCode: 1, signal: null }],
      ] as const) {
        let unmarkedSelfRetired = 0;
        const unmarkedLaunch = {
          ...nativeLaunch(),
          onOperationRuntimeSelfRetired: () => { unmarkedSelfRetired += 1; },
        };
        const pending = manager.ensure({
          terminalKey: `self-retire-${label}`,
          cwd: '/fixture',
          sessionId: 'member-session',
          custody,
          holdUntilExit: true,
          nativeExecutionIdentity: member,
          authorizedNativeLaunch: unmarkedLaunch,
          launchProcess: { file: '/bin/sh', args: [] },
        });
        await Promise.resolve();
        const pty = provider.spawned.at(-1)!.pty;
        pty.ownedProcessGroupId = 4243;
        pty.emitByteHookData(Buffer.from(AGENT_LAUNCH_TERMINAL_READY + AGENT_LAUNCH_TERMINAL_ACCEPTED + 'partial'));
        const opened = await pending;
        if (!opened.ok) throw new Error(opened.errorCode);
        pty.emitExit({ exitCode: exit.exitCode, ...(exit.signal !== null ? { signal: exit.signal } : {}) });
        expect(unmarkedSelfRetired).toBe(0);
      }
    } finally { manager.dispose(); }
  });
});
