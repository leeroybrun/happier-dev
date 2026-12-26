import { existsSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { PassThrough } from 'node:stream';

import { FIRST_PARTY_INSTALL_HOME_ENV_KEY } from '@happier-dev/cli-common/firstPartyRuntime';
import {
  buildApplyWindowsScheduledTaskServicePolicyPowerShellCommand,
  buildRegisterWindowsUserScheduledTaskPowerShellCommand,
  renderWindowsScheduledTaskWrapperPs1,
  runWindowsScheduledTaskQuery,
} from '@happier-dev/cli-common/service';
import { resolveSpawnDetachedNodeInvocation, type DetachedSpawnResult } from '@happier-dev/cli-common/update';

import { UPDATER_ADMISSION_PATH_ENV } from './updaterAdmission';

const WINDOWS_REMOTE_CLI_UPDATE_TASK = 'Happier\\happier-cli-remote-update';

export function renderWindowsRemoteUpdateRunner(params: Readonly<{
  programArgs: readonly string[];
  cwd: string;
  logPath: string;
  env: NodeJS.ProcessEnv;
}>): string {
  const wrapper = renderWindowsScheduledTaskWrapperPs1({
    programArgs: params.programArgs,
    workingDirectory: params.cwd,
    stdoutPath: params.logPath,
    stderrPath: params.logPath,
    env: {
      HAPPIER_CLI_UPDATE_CHECK: '0',
      [UPDATER_ADMISSION_PATH_ENV]: `${params.logPath}.admission.json`,
      ...(params.env.HAPPIER_HOME_DIR ? { HAPPIER_HOME_DIR: params.env.HAPPIER_HOME_DIR } : {}),
      ...(params.env[FIRST_PARTY_INSTALL_HOME_ENV_KEY]
        ? { [FIRST_PARTY_INSTALL_HOME_ENV_KEY]: params.env[FIRST_PARTY_INSTALL_HOME_ENV_KEY] }
        : {}),
    },
  });
  return [
    'try {',
    wrapper,
    '} finally {',
    '  $admission = [IO.Path]::ChangeExtension($PSCommandPath, "admission.json")',
    '  if (-not (Test-Path -LiteralPath $admission)) {',
    // End the file's admission stream even when the CLI exited before it could report.
    '    [IO.File]::WriteAllText($admission, "`n")',
    '  }',
    '}',
    '',
  ].join('\n');
}

export function renderWindowsRemoteUpdateRegistration(params: Readonly<{
  qualifiedTaskName: string;
  runnerPath: string;
}>): string {
  return [
    buildRegisterWindowsUserScheduledTaskPowerShellCommand({
      qualifiedTaskName: params.qualifiedTaskName,
      definitionPath: params.runnerPath,
      persistent: false,
    }),
    buildApplyWindowsScheduledTaskServicePolicyPowerShellCommand({
      qualifiedTaskName: params.qualifiedTaskName,
      restartPolicy: 'no',
      catchUpMissedStart: false,
    }),
    '$running = $folder.GetTask($taskName).Run($null)',
    'if ($null -eq $running -or -not $running.InstanceGuid -or [guid]$running.InstanceGuid -eq [guid]::Empty) { exit 1 }',
    // Run can return an instance GUID when nobody is signed in. Refresh throws if it never ran.
    '$running.Refresh()',
  ].join('; ');
}

function watchAdmissionFile(path: string, signal?: AbortSignal): PassThrough {
  const admission = new PassThrough();
  const readLine = () => {
    try {
      if (admission.writableEnded || !existsSync(path)) return;
      const line = readFileSync(path, 'utf8');
      if (line.includes('\n')) admission.end(line);
    } catch {
      admission.end();
    }
  };
  const watcher = watch(dirname(path), { persistent: false }, (_event, fileName) => {
    if (!fileName || fileName === basename(path)) readLine();
  });
  const abort = () => admission.end();
  watcher.on('error', abort);
  admission.once('finish', () => watcher.close());
  admission.once('close', () => {
    watcher.close();
    signal?.removeEventListener('abort', abort);
  });
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  else readLine();
  return admission;
}

/** Start the updater outside the daemon task's process tree. */
export function spawnWindowsRemoteCliUpdate(params: Readonly<{
  script: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  logPath: string;
  signal?: AbortSignal;
}>, runRegistration = runWindowsScheduledTaskQuery): DetachedSpawnResult {
  try {
    const runnerPath = `${params.logPath}.ps1`;
    const admissionPath = `${params.logPath}.admission.json`;
    const registrationPath = `${params.logPath}.register.ps1`;
    const resolved = resolveSpawnDetachedNodeInvocation({ execPath: process.execPath, script: params.script, args: params.args });
    mkdirSync(dirname(params.logPath), { recursive: true });
    rmSync(admissionPath, { force: true });
    // Windows PowerShell 5.1 needs a BOM to read Unicode script literals.
    writeFileSync(runnerPath, '\uFEFF' + renderWindowsRemoteUpdateRunner({
      programArgs: [resolved.file, ...resolved.args],
      cwd: resolved.isRuntime ? params.cwd : process.cwd(),
      logPath: params.logPath,
      env: params.env,
    }), 'utf8');
    writeFileSync(registrationPath, '\uFEFF' + renderWindowsRemoteUpdateRegistration({
      qualifiedTaskName: WINDOWS_REMOTE_CLI_UPDATE_TASK,
      runnerPath,
    }), 'utf8');
    const result = runRegistration('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', registrationPath]);
    // A very short run can already have reported as the scheduler returns.
    if (result.status !== 0 && !existsSync(admissionPath)) {
      return { started: false, admission: null };
    }
    return { started: true, admission: watchAdmissionFile(admissionPath, params.signal) };
  } catch {
    return { started: false, admission: null };
  }
}
