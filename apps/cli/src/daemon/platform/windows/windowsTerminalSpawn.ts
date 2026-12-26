import { windowsSystemToolCommand } from '@happier-dev/cli-common/process';

import { serializeWindowsCommandLine } from './windowsCommandLine';

export const WINDOWS_TERMINAL_CANNOT_ACCESS_FILE = 'HAPPIER_WT_CANNOT_ACCESS_FILE';
export const WINDOWS_TERMINAL_ACCESS_FAILURE = {
  spawnFailure: { reason: 'other', errno: 'ERROR_CANT_ACCESS_FILE', nativeErrno: 1920 },
  errorMessage: 'Windows could not start Windows Terminal: the file cannot be accessed by the system.',
} as const;

type PowerShellInvocation = {
  command: string;
  args: string[];
};

function escapePowerShellSingleQuoted(value: string): string {
  return value.replaceAll("'", "''");
}

function toPowerShellStringLiteral(value: string): string {
  return `'${escapePowerShellSingleQuoted(value)}'`;
}

function escapeWindowsTerminalCommandSeparator(
  value: string,
): string {
  return value.replaceAll(';', '\\;');
}

export function buildWindowsTerminalArgumentLine(params: {
  filePath: string;
  args: string[];
  workingDirectory: string;
  windowId: string;
  title: string;
}): string {
  const argsArray = [
    '-w',
    params.windowId,
    'new-tab',
    '--title',
    params.title,
    '--startingDirectory',
    params.workingDirectory,
    params.filePath,
    ...params.args,
  ].map(escapeWindowsTerminalCommandSeparator);
  return serializeWindowsCommandLine(argsArray);
}

/**
 * The dispatcher runs `wt.exe` in a PowerShell child, so without an exact path the executable is
 * chosen by that child's `PATH` — a different search from the one the daemon used to decide
 * Windows Terminal was available, and a different one again from the `PATH` the later inventory
 * and cancellation steps see. `terminalExecutablePath` carries the executable the launch owner
 * already resolved so all four steps name one binary.
 */
export function buildPowerShellStartWindowsTerminalInvocation(params: {
  filePath: string;
  args: string[];
  workingDirectory: string;
  windowId: string;
  title: string;
  terminalExecutablePath: string;
  env?: NodeJS.ProcessEnv;
}): PowerShellInvocation {
  const argumentLine =
    buildWindowsTerminalArgumentLine(params);
  const script = [
    '$ErrorActionPreference = "Stop";',
    '$start = [System.Diagnostics.ProcessStartInfo]::new();',
    `$start.FileName = ${toPowerShellStringLiteral(params.terminalExecutablePath)};`,
    `$start.Arguments = ${toPowerShellStringLiteral(argumentLine)};`,
    `$start.WorkingDirectory = ${toPowerShellStringLiteral(params.workingDirectory)};`,
    '$start.UseShellExecute = $true;',
    'try { $p = [System.Diagnostics.Process]::Start($start); }',
    'catch [System.ComponentModel.Win32Exception] {',
    // Read the native code: Start-Process wraps it and also reports errors after shell dispatch.
    // 1920 (ERROR_CANT_ACCESS_FILE) is the shell refusal seen for the Terminal alias under SSH.
    `if ($_.Exception.GetBaseException().NativeErrorCode -eq ${WINDOWS_TERMINAL_ACCESS_FAILURE.spawnFailure.nativeErrno}) { Write-Output '${WINDOWS_TERMINAL_CANNOT_ACCESS_FILE}'; exit 1; }`,
    'throw;',
    '}',
    'if ($null -ne $p) { Write-Output $p.Id; }',
  ].join(' ');

  return {
    command: windowsSystemToolCommand('powershell.exe', params.env),
    args: ['-NoProfile', '-NonInteractive', '-Command', script],
  };
}
