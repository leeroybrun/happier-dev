import { spawn } from 'node:child_process';

import { resolveWindowsCommandInvocation } from './windows/resolveWindowsCommandInvocation.js';
import { DEFAULT_COMMAND_CAPTURE_MAX_BYTES } from './commandCaptureBudget.js';

function appendTail(current: string, chunk: string, maxBytes: number): string {
  const combined = current + chunk;
  if (Buffer.byteLength(combined, 'utf8') <= maxBytes) {
    return combined;
  }

  let trimmed = combined;
  while (Buffer.byteLength(trimmed, 'utf8') > maxBytes) {
    trimmed = trimmed.slice(Math.max(1, Math.floor(trimmed.length / 8)));
  }
  return trimmed;
}

function formatTail(label: string, value: string): string {
  const trimmed = value.trim();
  return trimmed ? `\n${label}:\n${trimmed}` : '';
}

export async function runCommandStreaming(params: Readonly<{
  cmd: string;
  args: string[];
  cwd?: string;
  env?: Readonly<Record<string, string | undefined>>;
  context?: string;
  maxCapturedBytes?: number;
  onStderrChunk?: (chunk: string) => void;
}>): Promise<void> {
  const cmd = String(params.cmd ?? '').trim();
  if (!cmd) {
    throw new Error('command is required');
  }

  const maxCapturedBytes = Math.max(4 * 1024, Number(params.maxCapturedBytes ?? DEFAULT_COMMAND_CAPTURE_MAX_BYTES));

  await new Promise<void>((resolve, reject) => {
    const invocation = resolveWindowsCommandInvocation({
      command: cmd,
      args: params.args,
      env: params.env,
    });
    const child = spawn(invocation.command, [...invocation.args], {
      cwd: params.cwd,
      // OS environments may be sparse even when a consumer augments ProcessEnv with required fields.
      env: params.env as NodeJS.ProcessEnv | undefined,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    });

    let stdoutTail = '';
    let stderrTail = '';

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdoutTail = appendTail(stdoutTail, chunk, maxCapturedBytes);
    });
    child.stderr?.on('data', (chunk: string) => {
      stderrTail = appendTail(stderrTail, chunk, maxCapturedBytes);
      params.onStderrChunk?.(chunk);
    });

    child.once('error', (error) => {
      const context = params.context ? `[${params.context}] ` : '';
      reject(new Error(`${context}failed to start ${cmd}: ${String(error.message || error)}`));
    });

    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve();
        return;
      }

      const context = params.context ? `[${params.context}] ` : '';
      const signalSuffix = signal ? ` (signal ${signal})` : '';
      reject(new Error(
        `${context}${cmd} exited with status ${code ?? 'unknown'}${signalSuffix}`
        + formatTail('stderr', stderrTail)
        + formatTail('stdout', stdoutTail),
      ));
    });
  });
}
