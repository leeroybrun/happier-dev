import { spawn } from 'node:child_process';
import { observeProcessLaunch } from '@/processes/launchNotification';
import { classifySpawnFailure, spawnFailureMessage, type SpawnFailure, type SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';

import { resolveWindowsCommandOnPath } from '@happier-dev/cli-common/process';

import { parsePowerShellStartProcessPid } from './visibleConsoleSpawn';
import {
  buildPowerShellStartWindowsTerminalInvocation,
  WINDOWS_TERMINAL_ACCESS_FAILURE,
  WINDOWS_TERMINAL_CANNOT_ACCESS_FILE,
} from './windowsTerminalSpawn';

export async function startHappySessionInWindowsTerminal(params: {
  filePath: string;
  args: string[];
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
  windowId: string;
  title: string;
  readSpawnFailureLimits?: SpawnFailureLimitsReader;
  onDispatcherSpawned?: (
    pid: number,
    stopDispatcher: () => void,
  ) => void;
}): Promise<
  | { ok: true; pid: number; custodyPid: number }
  | {
      ok: false;
      dispatch: 'not_started';
      errorMessage: string;
      spawnFailure?: SpawnFailure;
    }
  | {
      ok: false;
      dispatch: 'uncertain';
      custodyPid: number;
      errorMessage: string;
      spawnFailure?: SpawnFailure;
    }
> {
  // Resolve the Terminal executable HERE, against the exact environment the PowerShell child is
  // about to receive, instead of letting that child search its own `PATH` for a bare `wt.exe`.
  // A bare name survives only when this probe finds nothing, in which case the child's search is
  // the sole remaining chance to launch and refusing here would remove a working capability.
  const invocation = buildPowerShellStartWindowsTerminalInvocation({
    ...params,
    terminalExecutablePath: resolveWindowsCommandOnPath('wt.exe', params.env) ?? 'wt.exe',
  });

  return await new Promise((resolve) => {
    let settled = false;
    const safeResolve = (result:
      | { ok: true; pid: number; custodyPid: number }
      | {
          ok: false;
          dispatch: 'not_started';
          errorMessage: string;
          spawnFailure?: SpawnFailure;
        }
      | {
          ok: false;
          dispatch: 'uncertain';
          custodyPid: number;
          errorMessage: string;
          spawnFailure?: SpawnFailure;
        }
    ) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try { child = spawn(invocation.command, invocation.args, {
      cwd: params.workingDirectory,
      env: params.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }); } catch (error) {
      const spawnFailure = classifySpawnFailure(error, { syscall: 'spawn', limits: params.readSpawnFailureLimits?.() });
      safeResolve({ ok: false, dispatch: 'not_started', spawnFailure,
        errorMessage: spawnFailureMessage(spawnFailure, 'Windows Terminal dispatcher could not be started') });
      return;
    }
    observeProcessLaunch(child);
    const custodyPid =
      Number.isInteger(child.pid) && (child.pid ?? 0) > 0
        ? child.pid!
        : null;
    if (custodyPid !== null) {
      params.onDispatcherSpawned?.(
        custodyPid,
        () => {
          if (!child.killed) child.kill();
        },
      );
    }

    let stdout = '';
    const appendBoundedOutput = (
      current: string,
      data: unknown,
    ): string =>
      (
        current
        + (Buffer.isBuffer(data)
          ? data.toString('utf8')
          : String(data))
      ).slice(-16_384);

    child.stdout?.on('data', (data) => {
      stdout = appendBoundedOutput(stdout, data);
    });
    child.stderr?.on('data', (data) => {
      // Drain the pipe, but never retain child argv or diagnostics from it.
      void data;
    });

    child.once('error', (error) => {
      const spawnFailure = classifySpawnFailure(error, { syscall: 'spawn', limits: params.readSpawnFailureLimits?.() });
      safeResolve(
        custodyPid === null
          ? {
              ok: false,
              dispatch: 'not_started',
              spawnFailure,
              errorMessage: spawnFailureMessage(spawnFailure,
                'Windows Terminal dispatcher could not be started'),
            }
          : {
              ok: false,
              dispatch: 'uncertain',
              custodyPid,
              spawnFailure,
              errorMessage: spawnFailureMessage(spawnFailure,
                'Windows Terminal dispatcher failed after launch may have committed'),
            },
      );
    });

    child.once('close', (code) => {
      if (custodyPid === null) {
        safeResolve({
          ok: false,
          dispatch: 'not_started',
          errorMessage:
            'Windows Terminal dispatcher could not be started',
        });
        return;
      }
      if (code === 1 && stdout.trim() === WINDOWS_TERMINAL_CANNOT_ACCESS_FILE) {
        safeResolve({
          ok: false,
          dispatch: 'not_started',
          ...WINDOWS_TERMINAL_ACCESS_FAILURE,
        });
        return;
      }
      if (code !== 0) {
        safeResolve({
          ok: false,
          dispatch: 'uncertain',
          custodyPid,
          errorMessage:
            `Windows Terminal dispatcher exited with code ${
              typeof code === 'number' ? code : 'unknown'
            } after launch may have committed`,
        });
        return;
      }

      const pid = parsePowerShellStartProcessPid(stdout);
      if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
        safeResolve({
          ok: false,
          dispatch: 'uncertain',
          custodyPid,
          errorMessage:
            'Windows Terminal dispatch completed without a usable dispatcher PID',
        });
        return;
      }
      safeResolve({ ok: true, pid, custodyPid });
    });
  });
}
