import { randomUUID } from 'node:crypto';

import { buildHappyCliSubprocessLaunchSpec, type HappyCliSubprocessLaunchOptions, type HappyCliSubprocessLaunchSpec } from '@/utils/spawnHappyCLI';
import { configuration } from '@/configuration';
import { parseHappierLinuxScopeName, resolveProcessOwnerScopeKey } from '@/processes/ownerTag';
import { resolveProcessCustodySupportExecutable } from '@/subprocess/supervision/processCustody';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { readUnifiedProcessCgroupRelativePath } from './readUnifiedProcessCgroupRelativePath';
import {
  buildSystemdUserScopedLaunchSpec,
  isInSystemdJobsSlice,
  prepareSystemdUserScopeLaunch,
  type SystemdUserScopeLaunch,
  type SystemdUserResourceGovernorExecFile,
  sessionScopeExitEvidencePath, type SessionScopeExitCapture,
} from './systemdUserResourceGovernor';

export type ExecutableLaunchSpec = Readonly<{
  filePath: string;
  args: string[];
  env?: Record<string, string>;
  /** Exact physical scope basename selected by this launch composer. */
  linuxLaunchUnit?: string;
}>;

export type LinuxProcessLaunchScope = SystemdUserScopeLaunch;

export async function readCurrentLinuxDaemonScopeUnit(): Promise<string | undefined> {
  const cgroup = await readUnifiedProcessCgroupRelativePath(process.pid, '/proc');
  const unit = cgroup?.split('/').at(-1);
  const tag = unit && parseHappierLinuxScopeName(unit);
  if (tag && tag.owner.kind === 'happier' && tag.ownerId === 'daemon'
    && tag.daemonScopeKey === resolveProcessOwnerScopeKey(configuration.happyHomeDir, 'linux')) return unit;
  return undefined;
}

export async function prepareCgroupProcessLaunchScope(params: Readonly<{
  environment?: NodeJS.ProcessEnv;
  memoryHighBytes?: number | null;
  systemdUserResourceGovernorExecFile?: SystemdUserResourceGovernorExecFile;
}> = {}): Promise<LinuxProcessLaunchScope | null> {
  const scope = await prepareSystemdUserScopeLaunch({
    environment: params.environment ?? process.env,
    execFile: params.systemdUserResourceGovernorExecFile,
  });
  if (scope) return scope;
  if (params.memoryHighBytes !== undefined && params.memoryHighBytes !== null) {
    throw Object.assign(new Error('The configured Session memory ceiling cannot be enforced: no usable Linux process scope is available.'),
      { code: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED });
  }
  return null;
}

/** The prepared OS context also serves synchronous PTY/native spawn boundaries. */
export function buildCgroupProcessLaunchSpec(params: Readonly<{
  launchSpec: ExecutableLaunchSpec;
  purpose?: 'session';
  unit?: string;
  bindsToUnit?: string;
  scope: LinuxProcessLaunchScope;
  memoryHighBytes?: number | null;
  sessionExitCapture?: SessionScopeExitCapture;
}>): ExecutableLaunchSpec {
  const baseLaunchSpec = params.launchSpec;
  const targetEnvironment = baseLaunchSpec.env ?? {};
  const launchEnvironment = { ...targetEnvironment, ...params.scope.transportEnvironment };
  const restoreTargetEnvironment: string[] = [];
  for (const [key, value] of Object.entries(params.scope.transportEnvironment)) {
    if (targetEnvironment[key] === value) continue;
    if (targetEnvironment[key] === undefined) restoreTargetEnvironment.push(`unset ${key};`);
    else {
      // Keep target values in the environment, never in the helper's argv.
      const targetKey = `HAPPIER_DAEMON_SCOPE_TARGET_${key}`;
      launchEnvironment[targetKey] = targetEnvironment[key]!;
      restoreTargetEnvironment.push(`${key}="$${targetKey}"; export ${key}; unset ${targetKey};`);
    }
  }
  const scoped = buildSystemdUserScopedLaunchSpec({
    purpose: params.purpose,
    unit: params.unit,
    sessionExitCapture: params.sessionExitCapture,
    supportsScopeOomPolicy: params.scope.supportsScopeOomPolicy,
    properties: [
      ...(params.bindsToUnit ? [`BindsTo=${params.bindsToUnit}`, `After=${params.bindsToUnit}`] : []),
      ...(params.memoryHighBytes === undefined || params.memoryHighBytes === null
        ? [] : ['MemoryAccounting=yes', `MemoryHigh=${params.memoryHighBytes}`]),
    ],
    ...(params.scope.supportsEnvironmentExpansionOption ? { expandEnvironment: false } : {}),
    launchSpec: {
      ...baseLaunchSpec,
      ...(restoreTargetEnvironment.length ? {
        filePath: '/bin/sh',
        args: ['-c', `${restoreTargetEnvironment.join(' ')} exec "$@"`, 'sh', baseLaunchSpec.filePath, ...baseLaunchSpec.args],
      } : {}),
      env: launchEnvironment,
    },
  });
  return { ...scoped, filePath: params.scope.systemdRunPath,
    ...(params.unit ? { linuxLaunchUnit: params.unit } : {}),
  };
}

export async function buildSystemdScopedHappyCliLaunchSpec(params: Readonly<{
  environment?: NodeJS.ProcessEnv;
  systemdUserResourceGovernorExecFile?: SystemdUserResourceGovernorExecFile;
  unit?: string;
  memoryHighBytes?: number | null;
} & (
  | { args: string[]; launchOptions?: HappyCliSubprocessLaunchOptions; launchSpec?: never }
  | { launchSpec: HappyCliSubprocessLaunchSpec; args?: never; launchOptions?: never }
)>): Promise<ExecutableLaunchSpec | null> {
  const baseLaunchSpec = params.launchSpec ?? buildHappyCliSubprocessLaunchSpec(params.args, params.launchOptions);
  const scope = await prepareCgroupProcessLaunchScope(params);
  if (!scope) {
    if (await isInSystemdJobsSlice()) {
      throw Object.assign(new Error('Cannot start a Session inside the jobs slice without a usable systemd user scope.'),
        { code: SPAWN_SESSION_ERROR_CODES.SPAWN_VALIDATION_FAILED });
    }
    return null;
  }
  const unit = params.unit ?? `happier-session-${randomUUID().replaceAll('-', '')}.scope`;
  const executable = process.platform === 'linux' ? resolveProcessCustodySupportExecutable('linux') : null;
  if (process.platform === 'linux' && !executable) {
    const code = 'session_scope_exit_helper_unavailable';
    throw createActionExecuteFailureError({
      ok: false,
      errorCode: code,
      error: 'Session scope exit helper unavailable',
      effectAttempted: false,
      failureCause: {
        phase: 'session_spawn.scope_readiness', errorClass: 'Error',
        errorCode: code, httpStatus: null,
      },
    });
  }
  return buildCgroupProcessLaunchSpec({ launchSpec: baseLaunchSpec, unit, scope, purpose: 'session', memoryHighBytes: params.memoryHighBytes,
    ...(executable ? { sessionExitCapture: { executable, evidencePath: sessionScopeExitEvidencePath(configuration.activeServerDir, unit) } } : {}),
  });
}
