import { printDaemonServiceHelp } from './help';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { basename, isAbsolute, join, win32 } from 'node:path';
import { spawnBackgroundSync } from '@happier-dev/cli-common/process';
import { spawnSync } from 'node:child_process';

import { happierHomeDirsMatch } from '@/daemon/ownership/happierHomeDirComparableKey';
import { configuration, reloadConfiguration } from '@/configuration';
import { readSettings, readStoredCredentials } from '@/persistence';
import { getActiveServerProfile, upsertServerProfileByUrl } from '@/server/serverProfiles';
import { resolveCurrentCliHomeTarget } from '@/server/homeTarget';
import { isBun } from '@/utils/runtime';
import { buildMissingLocalRelayError, resolveLocalRelay } from '@/utils/localRelay';
import { resolveJavaScriptRuntimeExecutable } from '@/packagedRuntime/js/resolveJavaScriptRuntimeExecutable';
import { readPositiveIntEnv } from '@/utils/readPositiveIntEnv';
import { defaultNameFromUrl, defaultWebappUrlFromServerUrl } from '@/cli/commands/server/commandUtilities';
import { isServerIdFilesystemSafe } from '@/server/serverId';
import { applyDaemonServiceInstallPlan, assertDaemonServiceCommandsAvailable, runDaemonServiceCommands, runDaemonServiceStopCommands } from './apply';
import {
  buildReadWindowsScheduledTaskStatusPowerShellCommand,
  buildServiceCommandEnv,
  isWindowsScheduledTaskLauncherActionExpected,
  parseWindowsScheduledTaskStatusPowerShellJson,
  splitQualifiedWindowsScheduledTaskName,
  runWindowsScheduledTaskQuery,
  validateWindowsServiceLauncherPe,
} from '@happier-dev/cli-common/service';
import { describeBackgroundServiceTargetMode } from '@happier-dev/cli-common/happierRuntime';

import { resolveCliVersionFromBinary } from './resolveCliVersionFromBinary';
import {
  DAEMON_SERVICE_MANAGED_BY_ENV_KEY,
  parseDaemonServiceManagedBy,
  DAEMON_SERVICE_BUNDLE_ID_ENV_KEY,
  parseDaemonServiceBundleId,
  parseDaemonServiceAutostartMode,
  type DaemonServiceAutostartMode,
  resolveDaemonServiceLaunchdLabel,
  planDaemonServiceInstall,
  planDaemonServiceLifecycle,
  planDaemonServiceUninstall,
  resolveWindowsDaemonServiceLogPaths,
  resolveWindowsDaemonTaskName,
  type DaemonServiceMode,
  type DaemonServicePlannedCommand,
  type DaemonServiceTargetMode,
} from './plan';
import {
  resolveDaemonServicePaths,
  type DaemonServiceCliRuntime,
  type DaemonServiceInstallationSnapshot,
  type DaemonServiceInventoryEntry,
  type DaemonServiceListEntry,
  type SupportedPlatform,
} from './paths';
import { collectWindowsServiceLaunchDiagnostics } from './collectWindowsServiceLaunchDiagnostics';
import { commandExistsInPath } from './commandExistsInPath';
import { DaemonServiceError, readDaemonServiceFailureFacts, type ServiceOwnershipFailureReason } from './failure';
import { resolveDaemonServiceRuntimeTarget } from './runtimeTarget';
import { resolveDaemonServiceInstallRuntimeTarget } from './resolveDaemonServiceInstallRuntimeTarget';
import { resolveLinuxSystemUserPaths } from './resolveLinuxSystemUserPaths';
import { getReleaseRingCatalogEntry, getReleaseRingPublicLabel, normalizePublicReleaseRingId, type PublicReleaseRingId } from '@happier-dev/release-runtime/releaseRings';
import { resolveDaemonServiceNamespace } from '@happier-dev/cli-common/service';
import { expandHomeDirPath } from '@/utils/path/expandHomeDirPath';
import {
  DAEMON_SERVICE_MANAGED_CLI_RELEASE_CHANNEL_ENV_KEYS,
  resolveManagedCliReleaseChannelSync,
  resolveFirstPartyComponentPublicReleaseVariant,
  doesCliLauncherUseInstallation,
  validateDesktopBundleId, readDesktopResourceOwnership, recordDesktopResourceUse, releaseDesktopResourceUse, withDesktopResourceOwnership,
} from '@happier-dev/cli-common/firstPartyRuntime';
import { resolveInvokerName } from '@/cli/runtime/resolveInvokerName';
import { writeJsonStdout } from '@/cli/output/jsonEnvelope';
import { readGuestServiceErrorCode } from '@happier-dev/protocol/ssh/commandFailure';

import { discoverInstalledDaemonServiceEntries } from './discoverInstalledDaemonServiceEntries';
import { isInstalledDaemonServiceForHappierHome, isValidInstalledDaemonServiceFile, readInstalledDaemonServiceLauncher, resolveInstalledDaemonServiceDefinitionPath } from './discoverInstalledDaemonServiceEntries';
import { readInstalledDaemonServiceAutostartMode, readInstalledDaemonServiceInstallOptions, readInstalledDaemonServiceManagedBy } from './discoverInstalledDaemonServiceEntries';
import { readBackgroundServiceStartupFailure, readBackgroundServiceAutostartMode, readBackgroundServiceHealth } from './readBackgroundServiceHealth';
import { resolveDaemonServiceDiscoveryTargets } from './resolveDaemonServiceDiscoveryTargets';
import type { DaemonServiceInstallStrategy } from './daemonInstallConflict';
import { assertDaemonServiceModeSupported } from './assertDaemonServiceModeSupported';
import type { DaemonOwnerEvaluation } from '@/daemon/ownership/evaluateCurrentDaemonOwner';
import { doesInstalledDaemonServiceDefinitionMatchExpected } from './doesInstalledDaemonServiceDefinitionMatchExpected';
import {
  renderDaemonServiceInventory,
  renderDefaultFollowingServiceStandingBy,
  resolveDefaultFollowingStandBy,
  resolveInstalledDaemonServiceInventoryForCurrentRelay,
} from '@/daemon/ownership/daemonServiceInventory';
import {
  evaluateDaemonServiceLifecycleOwnership,
  renderDaemonServiceStopOwnershipNote,
  renderDaemonServiceLifecycleOwnershipConflict,
} from '@/daemon/ownership/evaluateServiceLifecycleOwnership';
import { waitForDaemonRunningWithinBudget } from '@/daemon/waitForDaemonRunningWithinBudget';
import {
  buildDaemonServiceTakeoverHint,
  buildDaemonServiceTakeoverNotice,
  resolveDaemonServiceTakeoverDecision,
} from './resolveDaemonServiceTakeoverDecision';
import {
  isRunningDaemonOwnedByService,
  isRunningServiceDaemonStale,
  resolveDaemonServiceLifecycleAction,
} from './resolveDaemonServiceLifecycleAction';
import { resolveDarwinServiceStartMode } from './darwinStartMode';
import { resolveDaemonServiceIrohRelayConfig } from './resolveDaemonServiceIrohRelayConfig';
import { resolveDaemonServiceHomeCarrierPolicy } from './resolveDaemonServiceHomeCarrierPolicy';

async function evaluateCurrentDaemonOwner(expectedReleaseRing?: PublicReleaseRingId): Promise<DaemonOwnerEvaluation> {
  const ownership = await import('@/daemon/ownership/evaluateCurrentDaemonOwner');
  return ownership.evaluateCurrentDaemonOwner(expectedReleaseRing);
}

export { resolveDaemonServicePaths } from './paths';
export type {
  DaemonServiceCliRuntime,
  DaemonServiceInstallationSnapshot,
  DaemonServiceInventoryEntry,
  DaemonServiceListEntry,
  SupportedPlatform,
} from './paths';

export type DaemonServiceCliAction =
  | 'list'
  | 'paths'
  | 'install'
  | 'uninstall'
  | 'start'
  | 'stop'
  | 'restart'
  | 'status'
  | 'logs'
  | 'tail';

function describeCurrentRelayOwner(serviceManaged: boolean | null): string {
  if (serviceManaged === true) {
    return 'background service';
  }
  if (serviceManaged === false) {
    return 'manual daemon start';
  }
  return 'unknown';
}

function refreshDarwinLaunchAgentDefinitionForBootstrap(installedPath: string): void {
  const path = String(installedPath ?? '').trim();
  if (!path) {
    return;
  }

  const currentMtimeMs = (() => {
    try {
      return fs.statSync(path).mtimeMs;
    } catch {
      return 0;
    }
  })();
  const refreshTime = new Date(Math.max(Date.now(), currentMtimeMs + 1000));
  fs.utimesSync(path, refreshTime, refreshTime);
}

function resolveSupportedPlatform(p: string): SupportedPlatform | null {
  const normalized = (p ?? '').toString().trim().toLowerCase();
  if (normalized === 'darwin' || normalized === 'mac' || normalized === 'macos' || normalized === 'osx') return 'darwin';
  if (normalized === 'linux') return 'linux';
  if (normalized === 'win32' || normalized === 'windows' || normalized === 'win') return 'win32';
  return null;
}

function resolvePlatformFromProcess(): SupportedPlatform | null {
  if (process.platform === 'darwin') return 'darwin';
  if (process.platform === 'linux') return 'linux';
  if (process.platform === 'win32') return 'win32';
  return null;
}

function parseCliFlags(argv: readonly string[]): Readonly<{ json: boolean; dryRun: boolean; help: boolean }> {
  const flags = new Set(argv.filter((a) => a.startsWith('-')));
  return {
    json: flags.has('--json'),
    dryRun: flags.has('--dry-run') || flags.has('--plan'),
    help: flags.has('--help') || flags.has('-h'),
  };
}

function resolveModeFromText(raw: string, source: string): DaemonServiceMode {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'user' || value === 'system') return value;
  throw new Error(`Invalid ${source} value "${String(raw ?? '').trim()}" (expected user|system)`);
}

function resolveOptionalModeFromText(raw: string, source: string): DaemonServiceMode | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  return resolveModeFromText(value, source);
}

function parseDaemonServiceCliInvocation(argv: readonly string[]): Readonly<{
  argvFiltered: string[];
  flags: Readonly<{
    json: boolean;
    dryRun: boolean;
    help: boolean;
    yes: boolean;
    takeover: boolean;
    keepDisabled: boolean;
    autostart: DaemonServiceAutostartMode | null;
    replaceExisting: 'ring' | 'all' | null;
    ring: PublicReleaseRingId | null;
    instanceId: string | null;
    waitTimeoutMs: number | null;
    installRoot: string | null;
    desktopBundleId: string | null;
    preserveDesktopOwnership: boolean;
  }>;
  action: DaemonServiceCliAction;
  mode: DaemonServiceMode;
  modeExplicit: boolean;
  systemUser: string;
}> {
  const filtered: string[] = [];
  let modeFromArgs: DaemonServiceMode | null = null;
  let modeExplicit = false;
  let systemUserFromArgs: string | null = null;
  let yes = false;
  let takeover = false;
  let keepDisabled = false;
  let autostart: DaemonServiceAutostartMode | null = null;
  let replaceExisting: 'ring' | 'all' | null = null;
  let ring: PublicReleaseRingId | null = null;
  let instanceId: string | null = null;
  let waitTimeoutMs: number | null = null;
  let installRoot: string | null = null;
  let desktopBundleId: string | null = null;
  let preserveDesktopOwnership = false;

  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i] ?? '');

    if (a === '--desktop-bundle-id' || a.startsWith('--desktop-bundle-id=')) {
      const raw = a === '--desktop-bundle-id' ? String(argv[++i] ?? '') : a.slice('--desktop-bundle-id='.length);
      desktopBundleId = validateDesktopBundleId(raw);
      continue;
    }
    if (a === '--preserve-desktop-ownership') { preserveDesktopOwnership = true; continue; }

    if (a === '--install-root' || a.startsWith('--install-root=')) {
      const raw = a === '--install-root' ? String(argv[++i] ?? '') : a.slice('--install-root='.length);
      if (!raw || raw.startsWith('-')) throw new Error('Missing value for --install-root');
      installRoot = expandHomeDirPath(raw.trim());
      if (!isAbsolute(installRoot) && !win32.isAbsolute(installRoot)) throw new Error('--install-root requires an absolute path');
      continue;
    }

    if (a === '--wait-timeout-ms') {
      const value = Number(argv[++i]);
      if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid --wait-timeout-ms value.');
      waitTimeoutMs = value;
      continue;
    }

    if (a === '--mode') {
      const next = String(argv[i + 1] ?? '');
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --mode (expected user|system)');
      }
      modeFromArgs = resolveModeFromText(next, '--mode');
      modeExplicit = true;
      i += 1;
      continue;
    }
    if (a.startsWith('--mode=')) {
      modeFromArgs = resolveModeFromText(a.slice('--mode='.length), '--mode');
      modeExplicit = true;
      continue;
    }
    if (a === '--system') {
      modeFromArgs = 'system';
      modeExplicit = true;
      continue;
    }
    if (a === '--user') {
      modeFromArgs = 'user';
      modeExplicit = true;
      continue;
    }
    if (a === '--yes' || a === '-y' || a === '--allow-multiple') {
      yes = true;
      continue;
    }
    if (a === '--keep-disabled') {
      keepDisabled = true;
      continue;
    }
    if (a === '--autostart' || a.startsWith('--autostart=')) {
      const raw = a === '--autostart' ? String(argv[++i] ?? '') : a.slice('--autostart='.length);
      autostart = parseDaemonServiceAutostartMode(raw);
      if (!autostart) throw new Error('Missing value for --autostart (expected at-login|on-demand)');
      continue;
    }
    if (a === '--takeover') {
      takeover = true;
      continue;
    }
    if (a === '--ring') {
      const next = String(argv[i + 1] ?? '').trim().toLowerCase();
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --ring (expected stable|preview|dev|alpha)');
      }
      ring = normalizePublicReleaseRingId(next) || null;
      if (!ring) throw new Error(`Invalid --ring value "${next}" (expected stable|preview|dev|alpha)`);
      i += 1;
      continue;
    }
    if (a.startsWith('--ring=')) {
      const value = a.slice('--ring='.length).trim().toLowerCase();
      ring = normalizePublicReleaseRingId(value) || null;
      if (!ring) throw new Error(`Invalid --ring value "${value}" (expected stable|preview|dev|alpha)`);
      continue;
    }
    if (a === '--instance') {
      const next = String(argv[i + 1] ?? '').trim();
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --instance');
      }
      instanceId = next;
      i += 1;
      continue;
    }
    if (a.startsWith('--instance=')) {
      instanceId = a.slice('--instance='.length).trim() || null;
      continue;
    }
    if (a === '--replace-existing') {
      const next = String(argv[i + 1] ?? '').trim().toLowerCase();
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --replace-existing (expected ring|all)');
      }
      if (next !== 'ring' && next !== 'all') {
        throw new Error(`Invalid --replace-existing value "${next}" (expected ring|all)`);
      }
      replaceExisting = next;
      i += 1;
      continue;
    }
    if (a.startsWith('--replace-existing=')) {
      const value = a.slice('--replace-existing='.length).trim().toLowerCase();
      if (value !== 'ring' && value !== 'all') {
        throw new Error(`Invalid --replace-existing value "${value}" (expected ring|all)`);
      }
      replaceExisting = value;
      continue;
    }

    if (a === '--system-user') {
      const next = String(argv[i + 1] ?? '');
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --system-user');
      }
      systemUserFromArgs = next.trim();
      i += 1;
      continue;
    }
    if (a.startsWith('--system-user=')) {
      systemUserFromArgs = a.slice('--system-user='.length).trim();
      continue;
    }

    filtered.push(a);
  }

  const flags = parseCliFlags(filtered);
  if (replaceExisting && !yes) {
    throw new Error('--replace-existing requires --yes');
  }
  const action = resolveAction(filtered);
  if (desktopBundleId && action !== 'install' && action !== 'status' && !(action === 'uninstall' && filtered.includes('--all'))) throw new Error('--desktop-bundle-id requires service install, status, or uninstall --all');
  if (preserveDesktopOwnership && action !== 'install') throw new Error('--preserve-desktop-ownership requires service install');
  if (installRoot && (action !== 'uninstall' || !filtered.includes('--all'))) {
    throw new Error('--install-root requires service uninstall --all');
  }
  if (autostart && action !== 'install' && !flags.help) throw new Error('--autostart is only supported by service install');
  const mode = modeFromArgs ?? resolveOptionalModeFromText(process.env.HAPPIER_DAEMON_SERVICE_MODE ?? '', 'HAPPIER_DAEMON_SERVICE_MODE') ?? 'user';
  const systemUser = systemUserFromArgs ?? String(process.env.HAPPIER_DAEMON_SERVICE_SYSTEM_USER ?? '').trim();

  return {
    argvFiltered: filtered,
    flags: {
      ...flags,
      yes,
      autostart,
      takeover,
      keepDisabled,
      replaceExisting,
      ring,
      instanceId,
      waitTimeoutMs,
      installRoot,
      desktopBundleId,
      preserveDesktopOwnership,
    },
    action,
    mode,
    modeExplicit,
    systemUser,
  };
}

function resolveAction(argv: readonly string[]): DaemonServiceCliAction {
  const positionals = argv.filter((a) => a && a !== '--' && !a.startsWith('-'));
  const action = (positionals[0] ?? 'status').toString().trim();
  if (!action) return 'status';
  if (action === 'help') return 'status';
  return action as DaemonServiceCliAction;
}

async function printJson(data: unknown): Promise<void> {
  await writeJsonStdout(data);
}

type DaemonServiceCliFailure = Readonly<{
  json: Readonly<{ ok: false; error: string; message?: string } & Record<string, unknown>>;
  humanLines: readonly string[];
}>;

async function reportDaemonServiceCliFailure(
  failure: DaemonServiceCliFailure,
  json: boolean,
): Promise<void> {
  if (json) {
    const preflightFailure = failure.json.error === 'not_installed'
      || failure.json.error === 'owner_conflict'
      || failure.json.error === 'daemon_service_conflict';
    await printJson({ ...failure.json,
      ...(preflightFailure ? { serviceStep: 'preflight', serviceStepStatus: 'failed' } : {}),
    });
  } else {
    for (const line of failure.humanLines) process.stderr.write(`${line}\n`);
  }
  process.exitCode = typeof process.exitCode === 'number' && process.exitCode > 1 ? process.exitCode : 1;
}

function shouldStopCurrentWindowsServiceOwnerBeforeLifecycleAction(params: Readonly<{
  platform: SupportedPlatform;
  ownership: DaemonOwnerEvaluation;
  expectedServiceLabel: string;
  action: 'install' | 'start' | 'stop' | 'restart';
}>): boolean {
  if (params.platform !== 'win32') {
    return false;
  }

  if (params.action === 'start') {
    return isRunningServiceDaemonStale(params);
  }

  return isRunningDaemonOwnedByService(params);
}

async function stopCurrentWindowsServiceOwnerIfNeeded(params: Readonly<{
  platform: SupportedPlatform;
  ownership: DaemonOwnerEvaluation;
  expectedServiceLabel: string;
  action: 'install' | 'start' | 'stop' | 'restart';
}>): Promise<void> {
  if (!shouldStopCurrentWindowsServiceOwnerBeforeLifecycleAction(params)) {
    return;
  }

  const control = await import('@/daemon/controlClient');
  try {
    await control.stopDaemon();
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to stop the current background service owner before ${params.action}ing the background service.\n${detail}`,
      { cause: error },
    );
  }
}

function runCommandCaptureBestEffort(command: Readonly<{ cmd: string; args: readonly string[] }>, deadlineMs?: number): { ok: boolean; out: string | null } {
  const timeout = deadlineMs === undefined ? undefined : deadlineMs - Date.now();
  if (timeout !== undefined && timeout <= 0) return { ok: false, out: null };
  try {
    const res = command.cmd === 'schtasks' && command.args[0]?.toLowerCase() === '/query'
      ? runWindowsScheduledTaskQuery(command.cmd, command.args, deadlineMs)
      : spawnBackgroundSync(command.cmd, [...command.args], {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: buildServiceCommandEnv({ cmd: command.cmd, args: command.args, env: process.env }),
          ...(timeout === undefined ? {} : { timeout }),
        });
    const ok = (res.status ?? 1) === 0;
    const out = (res.stdout ? String(res.stdout) : '') + (res.stderr ? String(res.stderr) : '');
    return { ok, out: out.trim() ? out : null };
  } catch {
    return { ok: false, out: null };
  }
}

function resolveDaemonServiceStatusCommand(params: Readonly<{
  runtime: DaemonServiceCliRuntime;
  mode: DaemonServiceMode;
}>): Readonly<{ cmd: string; args: readonly string[] }> | null {
  const plan = planDaemonServiceLifecycle({
    platform: params.runtime.platform,
    action: 'status',
    mode: params.mode,
    channel: params.runtime.channel,
    targetMode: params.runtime.targetMode,
    instanceId: params.runtime.instanceId,
    userHomeDir: params.runtime.userHomeDir,
    happierHomeDir: params.runtime.happierHomeDir,
    uid: params.runtime.uid ?? undefined,
  });
  return plan.commands[0] ?? null;
}

function resolveDaemonServiceOwnershipHealthCommand(params: Readonly<{
  runtime: DaemonServiceCliRuntime;
  mode: DaemonServiceMode;
}>): Readonly<{ cmd: string; args: readonly string[] }> | null {
  const statusCommand = resolveDaemonServiceStatusCommand(params);
  if (!statusCommand || params.runtime.platform !== 'linux') {
    return statusCommand;
  }

  const args = [...statusCommand.args];
  const statusIndex = args.indexOf('status');
  if (statusIndex >= 0) {
    args[statusIndex] = 'is-active';
  }
  return {
    cmd: statusCommand.cmd,
    args: args.filter((arg) => arg !== '--no-pager'),
  };
}

function resolveDaemonServiceDiscoveryModes(params: Readonly<{
  platform: SupportedPlatform;
  mode?: DaemonServiceMode;
  includeAllModes?: boolean;
}>): readonly DaemonServiceMode[] {
  if (params.platform !== 'linux') {
    return ['user'];
  }
  if (params.includeAllModes === true) {
    return ['user', 'system'];
  }
  return [params.mode === 'system' ? 'system' : 'user'];
}

async function isExpectedDaemonServiceWaitingForInitialAuth(params: Readonly<{
  platform: SupportedPlatform;
  deadlineMs?: number;
  expectedInstalledServiceContents?: string | null;
  installedServicePath?: string | null;
  healthCommand?: Readonly<{ cmd: string; args: readonly string[] }> | null;
}>): Promise<boolean> {
  const credentials = await readStoredCredentials().catch(() => null);
  if (credentials) {
    return false;
  }

  if (params.healthCommand && !runCommandCaptureBestEffort(params.healthCommand, params.deadlineMs).ok) {
    return false;
  }

  if (params.platform === 'darwin' && params.expectedInstalledServiceContents && params.installedServicePath) {
    return doesInstalledDaemonServiceDefinitionMatchExpected({
      installedPath: params.installedServicePath,
      expectedContents: params.expectedInstalledServiceContents,
    });
  }

  return true;
}

async function shouldRestartRunningDefaultFollowingServiceForSelectedRelay(params: Readonly<{
  action: 'start' | 'stop' | 'restart';
  deadlineMs?: number;
  runtime: DaemonServiceCliRuntime;
  ownership: DaemonOwnerEvaluation;
  healthCommand?: Readonly<{ cmd: string; args: readonly string[] }> | null;
}>): Promise<boolean> {
  if (
    params.action !== 'start'
    || params.runtime.targetMode !== 'default-following'
    || params.ownership.kind !== 'none'
    || !params.healthCommand
  ) {
    return false;
  }

  const credentials = await readStoredCredentials().catch(() => null);
  if (!credentials) {
    return false;
  }

  return runCommandCaptureBestEffort(params.healthCommand, params.deadlineMs).ok;
}

type WindowsLaunchDiagnostics = Readonly<{
  taskName: string;
  stdoutPath: string;
  stderrPath: string;
  launcherPath: string;
  launcherDiagnosticLogPath: string;
}>;

function doesExpectedWindowsLauncherActionMatch(params: WindowsLaunchDiagnostics & Readonly<{
  definitionPath: string;
  deadlineMs?: number;
}>): boolean {
  try {
    validateWindowsServiceLauncherPe(fs.readFileSync(params.launcherPath), params.launcherPath);
  } catch {
    return false;
  }
  const { taskName, taskPath } = splitQualifiedWindowsScheduledTaskName(params.taskName);
  const result = runWindowsScheduledTaskQuery('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    buildReadWindowsScheduledTaskStatusPowerShellCommand({ taskName, taskPath }),
  ], params.deadlineMs);
  if (result.error || result.status !== 0) return false;
  const status = parseWindowsScheduledTaskStatusPowerShellJson(String(result.stdout ?? ''));
  return Boolean(status?.exists && isWindowsScheduledTaskLauncherActionExpected({
    taskToRun: status.taskToRun,
    launcherPath: params.launcherPath,
    definitionPath: params.definitionPath,
    diagnosticLogPath: params.launcherDiagnosticLogPath,
  }));
}

type ServiceStartupObservation = Omit<Parameters<typeof readBackgroundServiceStartupFailure>[0], 'platform' | 'deadlineMs'>;

async function waitForExpectedDaemonServiceOwnership(params: Readonly<{
  platform: SupportedPlatform;
  expectedServiceLabel: string;
  expectedServiceRing: PublicReleaseRingId;
  timeoutMs: number;
  pollMs: number;
  stableMs: number;
  /** A containing operation's finite deadline, rather than a startup checkpoint. */
  deadlineMs?: number;
  startupObservation?: ServiceStartupObservation;
  expectedInstalledServiceContents?: string | null;
  installedServicePath?: string | null;
  healthCommand?: Readonly<{ cmd: string; args: readonly string[] }> | null;
  windowsLaunchDiagnostics?: WindowsLaunchDiagnostics | null;
}>): Promise<Readonly<{ observed: boolean; failureReason: ServiceOwnershipFailureReason }>> {
  if (params.deadlineMs !== undefined && Date.now() >= params.deadlineMs) {
    return { observed: false, failureReason: 'deadline_elapsed' };
  }
  if (params.platform === 'win32' && params.windowsLaunchDiagnostics && params.installedServicePath
    && !doesExpectedWindowsLauncherActionMatch({ ...params.windowsLaunchDiagnostics, definitionPath: params.installedServicePath, deadlineMs: params.deadlineMs })) {
    return { observed: false, failureReason: params.deadlineMs !== undefined && Date.now() >= params.deadlineMs ? 'deadline_elapsed' : 'launcher_action_mismatch' };
  }
  let stableSince: number | null = null;
  let terminalFailure = false;
  let failureReason: ServiceOwnershipFailureReason = 'deadline_elapsed';
  const observed = await waitForDaemonRunningWithinBudget({
    timeoutMs: params.timeoutMs,
    pollMs: params.pollMs,
    // Linux is-active proves live service startup before local ownership appears.
    // Native print/query commands only prove a loaded job/task, not a running one.
    // Reuse the daemon owner's checkpoint only with active evidence; a conflicting
    // owner or stopped service ends this wait, and the command owns cancellation.
    shouldAbort: () => terminalFailure || (params.deadlineMs !== undefined && Date.now() >= params.deadlineMs),
    isStillStarting: async () => Boolean(params.deadlineMs === undefined && params.platform === 'linux'
      && params.healthCommand
      && runCommandCaptureBestEffort(params.healthCommand).ok
      && (await evaluateCurrentDaemonOwner(params.expectedServiceRing)).kind === 'none'),
    isRunning: async () => {
      if (params.deadlineMs !== undefined) {
        if (Date.now() >= params.deadlineMs) return false;
        // A stopped/crashed service or a different owner is terminal evidence,
        // whereas an active service without a published owner is still starting.
        const startupFailure = params.startupObservation && readBackgroundServiceStartupFailure({
          platform: params.platform, ...params.startupObservation, deadlineMs: params.deadlineMs,
        });
        if (startupFailure) {
          terminalFailure = true;
          failureReason = startupFailure;
          return false;
        }
      }
      const ownership = await evaluateCurrentDaemonOwner(params.expectedServiceRing);
      if (ownership.kind === 'none') {
        const waitingForInitialAuth = await isExpectedDaemonServiceWaitingForInitialAuth({
          platform: params.platform,
          deadlineMs: params.deadlineMs,
          expectedInstalledServiceContents: params.expectedInstalledServiceContents,
          installedServicePath: params.installedServicePath,
          healthCommand: params.healthCommand,
        });
        if (!waitingForInitialAuth) {
          stableSince = null;
          return false;
        }

        const now = Date.now();
        if (stableSince === null) {
          stableSince = now;
        }
        return now - stableSince >= params.stableMs
          && (params.deadlineMs === undefined || now < params.deadlineMs);
      }

      if (ownership.kind !== 'compatible') {
        // A stateless process has unknown version and service metadata. It is
        // discoverable during imports, before the daemon writes its ownership
        // file. Keep waiting; it cannot establish success or a definite conflict.
        terminalFailure = params.deadlineMs !== undefined && ownership.owner.source === 'state';
        if (terminalFailure) failureReason = 'owner_conflict';
        stableSince = null;
        return false;
      }

      if (ownership.owner.serviceManaged !== true) {
        terminalFailure = params.deadlineMs !== undefined;
        if (terminalFailure) failureReason = 'owner_not_service_managed';
        stableSince = null;
        return false;
      }

      if (ownership.owner.state.serviceLabel !== params.expectedServiceLabel) {
        terminalFailure = params.deadlineMs !== undefined;
        if (terminalFailure) failureReason = 'owner_service_label_mismatch';
        stableSince = null;
        return false;
      }

      if (params.healthCommand && !runCommandCaptureBestEffort(params.healthCommand, params.deadlineMs).ok) {
        stableSince = null;
        return false;
      }

      if (params.platform === 'darwin' && params.expectedInstalledServiceContents && params.installedServicePath) {
        const installedDefinitionMatches = doesInstalledDaemonServiceDefinitionMatchExpected({
          installedPath: params.installedServicePath,
          expectedContents: params.expectedInstalledServiceContents,
        });
        if (!installedDefinitionMatches) {
          stableSince = null;
          return false;
        }
      }

      const ownershipMatches = evaluateDaemonServiceLifecycleOwnership({
        ownership,
        expectedServiceLabel: params.expectedServiceLabel,
      }).kind === 'ok';
      if (!ownershipMatches) {
        stableSince = null;
        return false;
      }

      const now = Date.now();
      if (stableSince === null) {
        stableSince = now;
      }

      return now - stableSince >= params.stableMs
        && (params.deadlineMs === undefined || now < params.deadlineMs);
    },
  });
  return { observed, failureReason };
}

function buildStandingByJson(
  serverId: string,
  services: readonly DaemonServiceListEntry[],
): Readonly<{ standingBy?: Readonly<{ serverId: string; servedByPinnedService: string }> }> {
  const pinned = services[0];
  return pinned ? { standingBy: { serverId, servedByPinnedService: pinned.label } } : {};
}

function writeStandingByLines(serverId: string, services: readonly DaemonServiceListEntry[]): void {
  if (services.length === 0) return;
  const message = renderDefaultFollowingServiceStandingBy({ serverId, services });
  process.stdout.write(`${message.title}\n`);
  for (const line of message.lines) process.stdout.write(`${line}\n`);
}

async function assertExpectedDaemonServiceOwnership(params: Readonly<{
  action: 'install' | 'start' | 'restart';
  platform: SupportedPlatform;
  commandPath: string;
  expectedServiceLabel: string;
  expectedServiceRing: PublicReleaseRingId;
  deadlineMs?: number;
  startupObservation?: ServiceStartupObservation;
  expectedInstalledServiceContents?: string | null;
  installedServicePath?: string | null;
  healthCommand?: Readonly<{ cmd: string; args: readonly string[] }> | null;
  /**
   * Windows-only post-mortem hooks. When the wait times out on Windows we
   * query scheduled-task launch metadata and tail the wrapper's stdout/stderr
   * logs so the resulting error tells the user *why* the daemon never claimed
   * ownership instead of just "180000ms".
   */
  windowsLaunchDiagnostics?: WindowsLaunchDiagnostics | null;
}>): Promise<void> {
  const waitTimeoutOverrideRaw = String(process.env.HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS ?? '').trim();
  const defaultTimeoutMs = params.platform === 'win32' ? 120_000 : 15_000;
  const timeoutMs = params.deadlineMs === undefined
    ? readPositiveIntEnv('HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_TIMEOUT_MS', defaultTimeoutMs)
    : Math.max(0, params.deadlineMs - Date.now());
  // Task Scheduler can return before the wrapper actually relaunches the managed runtime on Windows.
  // Give Windows an extra default grace window, while still letting explicit env overrides take precedence.
  const defaultActiveGraceTimeoutMs = waitTimeoutOverrideRaw
    ? timeoutMs
    : params.platform === 'win32'
      ? 60_000
      : timeoutMs;
  const activeGraceTimeoutMs = params.deadlineMs === undefined ? readPositiveIntEnv(
    'HAPPIER_DAEMON_SERVICE_OWNERSHIP_ACTIVE_GRACE_TIMEOUT_MS',
    defaultActiveGraceTimeoutMs,
  ) : 0;
  const pollMs = readPositiveIntEnv('HAPPIER_DAEMON_SERVICE_OWNERSHIP_WAIT_POLL_MS', 100);
  const stableMs = readPositiveIntEnv('HAPPIER_DAEMON_SERVICE_OWNERSHIP_STABLE_MS', 1000);
  // Start/restart retain the legacy task action until an explicit install upgrades it.
  const launcherActionToVerify = params.action === 'install' ? params.windowsLaunchDiagnostics : null;
  const waitStartedAt = performance.now();
  const expectedOwnerObserved = timeoutMs > 0 ? await waitForExpectedDaemonServiceOwnership({
    platform: params.platform,
    expectedServiceLabel: params.expectedServiceLabel,
    expectedServiceRing: params.expectedServiceRing,
    timeoutMs,
    deadlineMs: params.deadlineMs,
    startupObservation: params.startupObservation,
    pollMs,
    stableMs,
    expectedInstalledServiceContents: params.expectedInstalledServiceContents,
    installedServicePath: params.installedServicePath,
    healthCommand: params.healthCommand,
    windowsLaunchDiagnostics: launcherActionToVerify,
  }) : { observed: false, failureReason: 'deadline_elapsed' as const };
  if (expectedOwnerObserved.observed) {
    return;
  }

  const serviceHealthyButStillConverging = activeGraceTimeoutMs > 0
    && params.healthCommand
    && runCommandCaptureBestEffort(params.healthCommand).ok;

  if (serviceHealthyButStillConverging) {
    const expectedOwnerObservedDuringGrace = await waitForExpectedDaemonServiceOwnership({
      platform: params.platform,
      expectedServiceLabel: params.expectedServiceLabel,
      expectedServiceRing: params.expectedServiceRing,
      timeoutMs: activeGraceTimeoutMs,
      pollMs,
      stableMs,
      expectedInstalledServiceContents: params.expectedInstalledServiceContents,
      installedServicePath: params.installedServicePath,
      healthCommand: params.healthCommand,
      windowsLaunchDiagnostics: launcherActionToVerify,
    });
    if (expectedOwnerObservedDuringGrace.observed) {
      return;
    }
  }

  const effectiveTimeoutMs = serviceHealthyButStillConverging ? timeoutMs + activeGraceTimeoutMs : timeoutMs;

  let message =
    `Background service ${params.action} completed, but the expected background service did not become the active daemon for the selected Home ` +
    (params.deadlineMs === undefined
      ? `within ${effectiveTimeoutMs}ms. `
      : `after ${Math.max(0, Math.round(performance.now() - waitStartedAt))}ms of ownership waiting ` +
        `(budget: ${timeoutMs}ms; reason: ${expectedOwnerObserved.failureReason}). `) +
    `Run \`${params.commandPath} status\` to inspect the active owner and system service state.`;

  if (params.platform === 'win32' && params.windowsLaunchDiagnostics) {
    const diagnostics = collectWindowsServiceLaunchDiagnostics({
      deadlineMs: params.deadlineMs,
      taskName: params.windowsLaunchDiagnostics.taskName,
      stdoutPath: params.windowsLaunchDiagnostics.stdoutPath,
      stderrPath: params.windowsLaunchDiagnostics.stderrPath,
      launcherPath: params.windowsLaunchDiagnostics.launcherPath,
      launcherDiagnosticLogPath: params.windowsLaunchDiagnostics.launcherDiagnosticLogPath,
    });
    if (diagnostics) {
      message += `\n\n${diagnostics}`;
    }
  }

  throw new DaemonServiceError(message, {
    error: 'service_ownership_failed', serviceStep: 'wait',
    serviceStepStatus: expectedOwnerObserved.failureReason === 'deadline_elapsed' ? 'deadline_elapsed' : 'failed',
    reason: expectedOwnerObserved.failureReason,
  });
}

async function withManualRelayTakeoverRecovery<T>(params: Readonly<{
  shouldTakeOverManualOwner: boolean;
  action: 'install' | 'start' | 'restart';
  run: (beforeApply: () => Promise<void>) => Promise<T> | T;
}>): Promise<T> {
  let stoppedManualOwner = false;
  try {
    return await params.run(async () => {
      if (!params.shouldTakeOverManualOwner) return;
      await (await import('@/daemon/controlClient')).stopDaemon();
      stoppedManualOwner = true;
    });
  } catch (error) {
    // Preflight errors must preserve both the owner and their typed public error.
    if (!stoppedManualOwner) throw error;
    const { restartDaemonAndWait } = await import('@/daemon/restartDaemonAndWait');
    const restored = await restartDaemonAndWait({ takeover: true }).catch(() => ({ ok: false }));
    const restoredOk = typeof restored === 'boolean' ? restored : restored.ok;
    const originalMessage = error instanceof Error ? error.message : String(error);
    if (restoredOk) {
      throw new Error(
        `Failed to ${params.action} the background service after stopping the current manually started daemon. ` +
        `The previous manual daemon was restored.\n${originalMessage}`, { cause: error },
      );
    }
    throw new Error(
      `Failed to ${params.action} the background service after stopping the current manually started daemon, ` +
      `and restoring the previous manual daemon also failed.\n${originalMessage}`, { cause: error },
    );
  }
}

function resolveDaemonServiceTargetModeFromText(raw: string | null | undefined): DaemonServiceTargetMode {
  return String(raw ?? '').trim().toLowerCase() === 'default-following' ? 'default-following' : 'pinned';
}

function resolveDaemonServiceServerTargets(processEnv: NodeJS.ProcessEnv): Readonly<{
  serverUrl: string;
  publicServerUrl: string;
  webappUrl: string;
}> {
  const explicitServerUrl = String(processEnv.HAPPIER_SERVER_URL ?? '').trim();
  const explicitLocalServerUrl = String(processEnv.HAPPIER_LOCAL_SERVER_URL ?? '').trim();
  const explicitPublicServerUrl = String(processEnv.HAPPIER_PUBLIC_SERVER_URL ?? '').trim();
  const explicitWebappUrl = String(processEnv.HAPPIER_WEBAPP_URL ?? '').trim();

  if (explicitPublicServerUrl || explicitServerUrl) {
    const publicServerUrl = explicitPublicServerUrl || explicitServerUrl;
    const serverUrl = explicitLocalServerUrl || (explicitPublicServerUrl ? explicitServerUrl : '') || publicServerUrl;
    return {
      serverUrl,
      publicServerUrl,
      webappUrl: explicitWebappUrl || configuration.webappUrl,
    };
  }

  return {
    serverUrl: configuration.apiServerUrl,
    publicServerUrl: configuration.serverUrl,
    webappUrl: configuration.webappUrl,
  };
}

export function resolveDaemonServiceCliRuntimeFromEnv(options: Readonly<{
  mode?: DaemonServiceMode;
  systemUser?: string;
  channel?: PublicReleaseRingId | null;
  targetMode?: DaemonServiceTargetMode | null;
  instanceId?: string | null;
  activeServerId?: string | null;
  processEnv?: NodeJS.ProcessEnv;
  deadlineMs?: number;
}> = {}): DaemonServiceCliRuntime {
  const processEnv = options.processEnv ?? process.env;
  const platform =
    resolveSupportedPlatform(processEnv.HAPPIER_DAEMON_SERVICE_PLATFORM ?? '') ??
    resolvePlatformFromProcess();
  if (!platform) {
    throw new Error('Daemon service is currently only supported on macOS, Linux, and Windows');
  }

  const uidEnvRaw = (processEnv.HAPPIER_DAEMON_SERVICE_UID ?? '').trim();
  const uidEnv = uidEnvRaw ? Number(uidEnvRaw) : null;
  const uidFromProc = process.getuid ? process.getuid() : null;
  const uid = uidEnv !== null && Number.isFinite(uidEnv) && uidEnv >= 0 ? uidEnv : uidFromProc;

  const explicitUserHomeDir = expandHomeDirPath((processEnv.HAPPIER_DAEMON_SERVICE_USER_HOME_DIR ?? '').trim(), processEnv);
  const explicitHappierHomeDir = expandHomeDirPath((processEnv.HAPPIER_DAEMON_SERVICE_HAPPIER_HOME_DIR ?? '').trim(), processEnv);
  const systemUserPaths =
    platform === 'linux' && options.mode === 'system' && String(options.systemUser ?? '').trim()
      ? resolveLinuxSystemUserPaths({
          systemUser: String(options.systemUser ?? '').trim(),
          userHomeDirOverride: explicitUserHomeDir,
          happierHomeDirOverride: explicitHappierHomeDir,
          deadlineMs: options.deadlineMs,
        })
      : null;
  const sudoInvokerUserPaths =
    platform === 'linux'
      && options.mode !== 'system'
      && !explicitUserHomeDir
      && uid === 0
      && String(processEnv.SUDO_USER ?? '').trim()
      ? (() => {
          try {
            return resolveLinuxSystemUserPaths({
              systemUser: String(processEnv.SUDO_USER ?? '').trim(),
              deadlineMs: options.deadlineMs,
            });
          } catch {
            return null;
          }
        })()
      : null;

  let resolvedRealHomeDir = '';
  try {
    resolvedRealHomeDir = String(os.userInfo()?.homedir ?? '').trim();
  } catch {
    resolvedRealHomeDir = '';
  }
  const userHomeDir = systemUserPaths?.userHomeDir
    || explicitUserHomeDir
    || sudoInvokerUserPaths?.userHomeDir
    || resolvedRealHomeDir
    || os.homedir();
  const shouldPreferSudoInvokerHappierHomeDir =
    platform === 'linux'
    && options.mode !== 'system'
    && uid === 0
    && Boolean(sudoInvokerUserPaths?.happierHomeDir)
    && !explicitHappierHomeDir
    && !String(processEnv.HAPPIER_HOME_DIR ?? '').trim();
  const targetMode = options.targetMode ?? resolveDaemonServiceTargetModeFromText(processEnv.HAPPIER_DAEMON_SERVICE_TARGET_MODE || 'default-following');
  const activeServerIdRaw = String(options.activeServerId ?? '').trim()
    || String(processEnv.HAPPIER_ACTIVE_SERVER_ID ?? '').trim()
    || configuration.activeServerId;
  const activeServerId = isServerIdFilesystemSafe(activeServerIdRaw)
    ? activeServerIdRaw
    : configuration.activeServerId;
  const instanceId = String(options.instanceId ?? '').trim() || (processEnv.HAPPIER_DAEMON_SERVICE_INSTANCE_ID ?? '').trim() || activeServerId;
  const resolvedServerTargets = resolveDaemonServiceServerTargets(processEnv);
  const serverUrl = (processEnv.HAPPIER_DAEMON_SERVICE_SERVER_URL ?? '').trim() || resolvedServerTargets.serverUrl;
  const webappUrl = (processEnv.HAPPIER_DAEMON_SERVICE_WEBAPP_URL ?? '').trim() || resolvedServerTargets.webappUrl;
  const publicServerUrl = (processEnv.HAPPIER_DAEMON_SERVICE_PUBLIC_SERVER_URL ?? '').trim() || resolvedServerTargets.publicServerUrl;
  const explicitNodePath = (processEnv.HAPPIER_DAEMON_SERVICE_NODE_PATH ?? '').trim();
  const explicitEntryPath = (processEnv.HAPPIER_DAEMON_SERVICE_ENTRY_PATH ?? '').trim();
  const runtimeTarget = resolveDaemonServiceRuntimeTarget({
    currentExecPath: process.execPath,
    runtimeExecutable: explicitNodePath
      ? null
      : resolveJavaScriptRuntimeExecutable({
          isBunRuntime: isBun(),
          processEnv,
        }),
    explicitNodePath,
    explicitEntryPath,
  });
  const channel = options.channel ||
    resolveManagedCliReleaseChannelSync({
      processEnv,
      argv: process.argv,
      envKeys: DAEMON_SERVICE_MANAGED_CLI_RELEASE_CHANNEL_ENV_KEYS,
      additionalCandidates: [
        explicitEntryPath,
        runtimeTarget.entryPath,
        runtimeTarget.nodePath,
      ],
    }).ringId;
  const happierHomeDir = channel === 'alpha'
    ? explicitHappierHomeDir || (processEnv.HAPPIER_HOME_DIR?.trim()
      ? expandHomeDirPath(processEnv.HAPPIER_HOME_DIR, processEnv)
      : join(userHomeDir, getReleaseRingCatalogEntry(channel).defaultHomeDirName ?? '.happier'))
    : systemUserPaths?.happierHomeDir
      || explicitHappierHomeDir
      || (shouldPreferSudoInvokerHappierHomeDir ? sudoInvokerUserPaths?.happierHomeDir : null)
      || configuration.happyHomeDir;

  return {
    platform,
    channel,
    targetMode,
    instanceId,
    activeServerId,
    uid,
    userHomeDir,
    happierHomeDir,
    serverUrl,
    webappUrl,
    publicServerUrl,
    nodePath: runtimeTarget.nodePath,
    entryPath: runtimeTarget.entryPath,
  };
}

export function resolveDaemonServiceInstallationSnapshotFromEnv(options: Readonly<{
  mode?: DaemonServiceMode;
  systemUser?: string;
  processEnv?: NodeJS.ProcessEnv;
}> = {}): DaemonServiceInstallationSnapshot {
  const runtime = resolveDaemonServiceCliRuntimeFromEnv(options);
  const paths = resolveDaemonServicePaths(runtime, { mode: options.mode });
  const installedPath = resolveInstalledDaemonServiceDefinitionPath({ platform: runtime.platform, path: paths.installedPath, taskName: paths.taskName });
  const installed = isInstalledDaemonServiceForHappierHome({ platform: runtime.platform, path: installedPath, expectedLabel: paths.label, happierHomeDir: runtime.happierHomeDir });
  return {
    platform: runtime.platform,
    installed,
    autostart: installed ? readBackgroundServiceAutostartMode({
      platform: runtime.platform, uid: runtime.uid, mode: options.mode,
      label: paths.serviceManagerName,
      installedMode: readInstalledDaemonServiceAutostartMode({ platform: runtime.platform, path: installedPath }),
    }) : null,
    installedPath: paths.installedPath,
    label: paths.label,
  };
}

function assertInstalledDaemonServiceHome(
  runtime: DaemonServiceCliRuntime,
  paths: ReturnType<typeof resolveDaemonServicePaths>,
  action: 'start' | 'stop' | 'restart' | 'uninstall',
  deadlineMs?: number,
): string {
  const installedPath = resolveInstalledDaemonServiceDefinitionPath({ platform: runtime.platform, path: paths.installedPath, taskName: paths.taskName, deadlineMs });
  const definition = { platform: runtime.platform, path: installedPath, expectedLabel: paths.label };
  if ((isValidInstalledDaemonServiceFile(definition)
      || (runtime.platform === 'win32' && installedPath !== paths.installedPath))
    && !isInstalledDaemonServiceForHappierHome({ ...definition, happierHomeDir: runtime.happierHomeDir })) {
    throw Object.assign(new Error(`foreign_home_service: Background service ${paths.label} belongs to another or unknown Happier home; refusing to ${action} it.`), { code: 'foreign_home_service' });
  }
  return installedPath;
}

/** Desktop status records an actual consumer, independent of Login Items attribution. */
export async function recordDesktopDaemonServiceUse(bundleId: string): Promise<void> {
  const validatedBundleId = validateDesktopBundleId(bundleId);
  const runtime = resolveDaemonServiceCliRuntimeFromEnv();
  const paths = resolveDaemonServicePaths(runtime);
  const installedPath = resolveInstalledDaemonServiceDefinitionPath({ platform: runtime.platform, path: paths.installedPath, taskName: paths.taskName });
  if (isInstalledDaemonServiceForHappierHome({ platform: runtime.platform, path: installedPath, expectedLabel: paths.label, happierHomeDir: runtime.happierHomeDir })) {
    await recordDesktopResourceUse({ resourcePath: installedPath, bundleId: validatedBundleId, created: false });
  }
}

async function resolveExpectedDaemonServiceRuntimeTarget(runtime: DaemonServiceCliRuntime) {
  return await resolveDaemonServiceInstallRuntimeTarget({
    allowBootstrap: false,
    currentExecPath: runtime.nodePath,
    explicitNodePath: process.env.HAPPIER_DAEMON_SERVICE_NODE_PATH,
    explicitEntryPath: process.env.HAPPIER_DAEMON_SERVICE_ENTRY_PATH,
    targetMode: runtime.targetMode,
    channel: runtime.channel,
    processEnv: {
      ...process.env,
      HAPPIER_HOME_DIR: runtime.happierHomeDir,
    },
  }).catch(() => ({ nodePath: runtime.nodePath, entryPath: runtime.entryPath }));
}

export async function resolveDaemonServiceListEntries(
  runtime: DaemonServiceCliRuntime,
  options: Readonly<{ mode?: DaemonServiceMode; includeAllModes?: boolean; systemUser?: string; deadlineMs?: number }> = {},
): Promise<readonly DaemonServiceListEntry[]> {
  const settings = await readSettings();
  const allowedModes = new Set(resolveDaemonServiceDiscoveryModes({
    platform: runtime.platform,
    mode: options.mode,
    includeAllModes: options.includeAllModes,
  }));
  const entries = await Promise.all(
    resolveDaemonServiceDiscoveryTargets({
      platform: runtime.platform,
      mode: options.mode,
      userHomeDir: runtime.userHomeDir,
      happierHomeDir: runtime.happierHomeDir,
      deadlineMs: options.deadlineMs,
    })
      .filter((target) => allowedModes.has(target.mode))
      .map(async (target) => await discoverInstalledDaemonServiceEntries({
        platform: runtime.platform,
        userHomeDir: target.userHomeDir,
        happierHomeDir: target.happierHomeDir,
        mode: target.mode,
        serversById: (settings.servers ?? {}) as Readonly<Record<string, unknown>>,
        deadlineMs: options.deadlineMs,
      })),
  );

  const resolvedEntries = entries
    .flat()
    .filter((entry, index, allEntries) => allEntries.findIndex((candidate) => candidate.path === entry.path) === index);

  if (!options.mode) {
    return resolvedEntries;
  }
  if (runtime.platform === 'linux' && options.mode === 'system' && !String(options.systemUser ?? '').trim()) {
    return resolvedEntries;
  }

  const expectedDefaultRuntimeTarget = await resolveExpectedDaemonServiceRuntimeTarget({
    ...runtime,
    targetMode: 'default-following',
  });
  const installedDefaultTarget = resolvedEntries.find((entry) => (
    entry.targetMode === 'default-following'
    && entry.releaseChannel === runtime.channel
  ));

  const expectedDefaultPlan = planDaemonServiceInstall({
    platform: runtime.platform,
    mode: options.mode,
    systemUser: options.mode === 'system' ? String(options.systemUser ?? '').trim() : undefined,
    channel: runtime.channel,
    targetMode: 'default-following',
    instanceId: runtime.instanceId,
    activeServerId: runtime.activeServerId,
    uid: runtime.uid ?? undefined,
    userHomeDir: runtime.userHomeDir,
    happierHomeDir: runtime.happierHomeDir,
    serverUrl: runtime.serverUrl,
    webappUrl: runtime.webappUrl,
    publicServerUrl: runtime.publicServerUrl,
    nodePath: expectedDefaultRuntimeTarget.nodePath,
    entryPath: expectedDefaultRuntimeTarget.entryPath,
    ...readInstalledDaemonServiceInstallOptions({ platform: runtime.platform, path: installedDefaultTarget?.path ?? '', processEnv: process.env }),
    irohRelayConfig: resolveDaemonServiceIrohRelayConfig({
      processEnv: process.env,
      ...(installedDefaultTarget
        ? { installedService: { platform: runtime.platform, path: installedDefaultTarget.path } }
        : {}),
    }),
    homeCarrierEligibility: resolveDaemonServiceHomeCarrierPolicy({
      processEnv: process.env,
      ...(installedDefaultTarget
        ? { installedService: { platform: runtime.platform, path: installedDefaultTarget.path } }
        : {}),
    }),
    managedBy: installedDefaultTarget
      ? readInstalledDaemonServiceManagedBy({ platform: runtime.platform, path: installedDefaultTarget.path })
      : null,
  });
  const expectedDefaultFile = expectedDefaultPlan.files[0] ?? null;
  if (!expectedDefaultFile) {
    return resolvedEntries;
  }

  return resolvedEntries.map((entry) => {
    if (
      entry.targetMode !== 'default-following'
      || entry.releaseChannel !== runtime.channel
    ) {
      return entry;
    }

    return {
      ...entry,
      installedDefinitionMatchesExpected: entry.path === expectedDefaultFile.path
        && entry.windowsLauncherUpgradeNeeded !== true
        && doesInstalledDaemonServiceDefinitionMatchExpected({
          installedPath: entry.path,
          expectedContents: expectedDefaultFile.content,
        }),
    };
  });
}

function mapDaemonServiceListEntriesToInventory(
    entries: readonly DaemonServiceListEntry[],
    options: Readonly<{
      activeServiceLabel?: string | null;
      activeOwnerCliVersion?: string | null;
      deadlineMs?: number;
  }> = {},
): readonly DaemonServiceInventoryEntry[] {
  const activeServiceLabel = String(options.activeServiceLabel ?? '').trim();
  const activeOwnerCliVersion = String(options.activeOwnerCliVersion ?? '').trim() || null;
  const configuredCliVersionByBinaryPathCache = new Map<string, string | null>();
  const runningStateTimeoutMs = readPositiveIntEnv('HAPPIER_DAEMON_SERVICE_LIST_IS_ACTIVE_TIMEOUT_MS', 2000);

  const resolveInventoryLabelForEntry = (entry: DaemonServiceListEntry): string => {
    const explicitLabel = String(entry.label ?? '').trim();
    if (explicitLabel) {
      return explicitLabel;
    }
    return resolveDaemonServiceLaunchdLabel(entry.serverId, entry.releaseChannel, entry.targetMode);
  };

  const resolveOwnerComparableLabelsForEntry = (entry: DaemonServiceListEntry): readonly string[] => {
    const labels = new Set<string>();
    const explicitLabel = String(entry.label ?? '').trim();
    if (explicitLabel) {
      labels.add(explicitLabel);
    }
    labels.add(resolveDaemonServiceLaunchdLabel(entry.serverId, entry.releaseChannel, entry.targetMode));
    return [...labels];
  };

  const isEntryCurrentActiveOwner = (entry: DaemonServiceListEntry): boolean => {
    if (activeServiceLabel.length === 0) {
      return false;
    }
    return resolveOwnerComparableLabelsForEntry(entry).includes(activeServiceLabel);
  };

  const resolveConfiguredCliVersionForEntry = (entry: DaemonServiceListEntry): string | null => {
    const installedPath = String(entry.path ?? '').trim();
    const derivedHappierHomeDir = (() => {
      if (!installedPath) {
        return '';
      }
      if (entry.platform === 'linux' && (entry.mode ?? 'user') === 'user') {
        const marker = `${String.raw`/.config/systemd/user/`}`;
        const index = installedPath.indexOf(marker);
        if (index > 0) {
          return join(installedPath.slice(0, index), '.happier');
        }
      }
      if (entry.platform === 'darwin') {
        const marker = `${String.raw`/Library/LaunchAgents/`}`;
        const index = installedPath.indexOf(marker);
        if (index > 0) {
          return join(installedPath.slice(0, index), '.happier');
        }
      }
      if (entry.platform === 'win32') {
        const normalizedPath = installedPath.replaceAll('/', '\\');
        const marker = '\\services\\';
        const lowerPath = normalizedPath.toLowerCase();
        const index = lowerPath.lastIndexOf(marker.toLowerCase());
        if (index > 0) {
          return normalizedPath.slice(0, index);
        }
      }
      return '';
    })();
    const happierHomeDir = String(entry.happierHomeDir ?? '').trim() || derivedHappierHomeDir;
    if (!happierHomeDir) {
      return null;
    }

    const { installRootName: installRoot } = resolveFirstPartyComponentPublicReleaseVariant({
      componentId: 'happier-cli',
      channel: entry.releaseChannel,
    });
    const binaryName = entry.platform === 'win32' ? 'happier.exe' : 'happier';
    const binaryPath = join(happierHomeDir, installRoot, 'current', binaryName);

    if (configuredCliVersionByBinaryPathCache.has(binaryPath)) {
      return configuredCliVersionByBinaryPathCache.get(binaryPath) ?? null;
    }
    const versionTimeoutMs = readPositiveIntEnv('HAPPIER_DAEMON_SERVICE_VERSION_TIMEOUT_MS', 2000);
    const version = resolveCliVersionFromBinary({
      binaryPath,
      platform: entry.platform,
      timeoutMs: versionTimeoutMs,
      deadlineMs: options.deadlineMs,
    });
    configuredCliVersionByBinaryPathCache.set(binaryPath, version);
    return version;
  };

  const resolveRunningStateForEntry = (entry: DaemonServiceListEntry): boolean => {
    if (isEntryCurrentActiveOwner(entry)) {
      return true;
    }

    if (!entry.installed) {
      return false;
    }
    const timeout = options.deadlineMs === undefined ? runningStateTimeoutMs : Math.min(runningStateTimeoutMs, options.deadlineMs - Date.now());
    if (timeout <= 0) return false;

    if (entry.platform === 'linux') {
      const unitName = basename(String(entry.path ?? '').trim());
      if (!unitName || unitName === '.' || unitName === '..') {
        return false;
      }

      const args = (entry.mode ?? 'user') === 'system'
        ? ['is-active', unitName]
        : ['--user', 'is-active', unitName];

      try {
        const res = spawnBackgroundSync('systemctl', args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout,
          env: buildServiceCommandEnv({ cmd: 'systemctl', args, env: process.env }),
        });

        const out = `${res.stdout ? String(res.stdout) : ''}${res.stderr ? String(res.stderr) : ''}`
          .trim()
          .toLowerCase();
        if (!out) return false;

        const state = out.split(/\s+/)[0] ?? '';
        return state === 'active' || state === 'activating' || state === 'reloading';
      } catch {
        return false;
      }
    }

    if (entry.platform === 'darwin') {
      const uid = process.getuid?.();
      if (typeof uid !== 'number' || uid < 0) {
        return false;
      }
      const label = resolveInventoryLabelForEntry(entry);
      if (!label) {
        return false;
      }
      const args = ['print', `gui/${uid}/${label}`];
      try {
        const res = spawnBackgroundSync('launchctl', args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout,
          env: buildServiceCommandEnv({ cmd: 'launchctl', args, env: process.env }),
        });
        if ((res.status ?? 1) !== 0) {
          return false;
        }
        const out = `${res.stdout ? String(res.stdout) : ''}${res.stderr ? String(res.stderr) : ''}`
          .trim()
          .toLowerCase();
        return /(^|\n)\s*state\s*=\s*running(\r?\n|$)/u.test(out);
      } catch {
        return false;
      }
    }

    if (entry.platform === 'win32') {
      const taskName = resolveWindowsDaemonTaskName({
        instanceId: entry.serverId,
        channel: entry.releaseChannel,
        targetMode: entry.targetMode,
      });
      const args = ['/Query', '/TN', taskName, '/FO', 'LIST', '/V'];
      try {
        const res = spawnBackgroundSync('schtasks', args, {
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout,
          env: buildServiceCommandEnv({ cmd: 'schtasks', args, env: process.env }),
        });
        const out = `${res.stdout ? String(res.stdout) : ''}${res.stderr ? String(res.stderr) : ''}`
          .trim()
          .toLowerCase();
        if ((res.status ?? 1) !== 0 || !out) {
          return false;
        }
        return /(^|\n)\s*status:\s*running(\r?\n|$)/u.test(out);
      } catch {
        return false;
      }
    }

    return false;
  };

  return entries.map((entry) => ({
    serviceType: 'daemon',
    platform: entry.platform,
    serverId: entry.serverId,
    name: entry.name,
    relayUrl: entry.relayUrl ?? null,
    path: entry.path,
    mode: entry.mode,
    label: entry.label,
    ring: entry.releaseChannel,
    targetMode: entry.targetMode,
    installed: entry.installed,
    verification: entry.verification,
    running: resolveRunningStateForEntry(entry),
    configuredCliVersion: resolveConfiguredCliVersionForEntry(entry),
    runningCliVersion: (() => {
      if (!activeOwnerCliVersion || activeServiceLabel.length === 0) {
        return null;
      }
      if (isEntryCurrentActiveOwner(entry)) {
        return activeOwnerCliVersion;
      }
      return null;
    })(),
  }));
}

export async function resolveDaemonServiceInventoryEntries(params: Readonly<{
  runtime: DaemonServiceCliRuntime;
  mode?: DaemonServiceMode;
  includeAllModes?: boolean;
  systemUser?: string;
  deadlineMs?: number;
}>): Promise<readonly DaemonServiceInventoryEntry[]> {
  const entries = await resolveDaemonServiceListEntries(params.runtime, {
    mode: params.mode,
    systemUser: params.systemUser,
    includeAllModes: params.includeAllModes,
    deadlineMs: params.deadlineMs,
  });
  const ownership = await evaluateCurrentDaemonOwner();
  return mapDaemonServiceListEntriesToInventory(entries, {
    deadlineMs: params.deadlineMs,
    activeServiceLabel: ownership.kind !== 'none' && ownership.owner.serviceManaged === true
      ? ownership.owner.state.serviceLabel
      : null,
    activeOwnerCliVersion: ownership.kind !== 'none' && ownership.owner.serviceManaged === true
      ? ownership.owner.state.startedWithCliVersion
      : null,
  });
}

/**
 * When `--local-relay` is passed to `service install`, resolve the current
 * channel's local relay URL and ensure it's the active server profile before
 * the install runs (install uses the active profile to bake `HAPPIER_ACTIVE_SERVER_ID`
 * for pinned services, or as the default-follow target for default-following).
 *
 * Returns the argv with `--local-relay` stripped.
 */
async function handleLocalRelayFlag(params: Readonly<{
  argv: readonly string[];
  json: boolean;
}>): Promise<void> {
  if (!params.argv.includes('--local-relay')) {
    return;
  }
  const match = await resolveLocalRelay();
  if (!match) {
    throw new Error(await buildMissingLocalRelayError(null));
  }
  if (!params.json) {
    console.log(`  (local relay on ${match.channel} channel: ${match.url})`);
  }
  const activeBefore = await getActiveServerProfile({ required: false });
  const needsActivate = !activeBefore || activeBefore.id === 'cloud'
    || (activeBefore.serverUrl !== match.url && activeBefore.localServerUrl !== match.url);
  if (needsActivate) {
    await upsertServerProfileByUrl({
      name: defaultNameFromUrl(match.url),
      serverUrl: match.url,
      webappUrl: defaultWebappUrlFromServerUrl(match.url),
      use: true,
    });
    reloadConfiguration();
  }
}

export async function runDaemonServiceCliCommand(params: Readonly<{
  argv: readonly string[];
  commandPath?: string;
}>): Promise<void> {
  let failurePhase: 'arguments' | 'preflight' | 'command' = 'arguments';
  let failurePlatform: SupportedPlatform | undefined;
  try {
  const parsed = parseDaemonServiceCliInvocation(params.argv);
  failurePhase = 'preflight';
  const flags = parsed.flags;
  // Start charging before preflight, OS installation and launch; ownership does
  // not receive a new budget when those phases finish.
  const serviceCommandStartedAtMs = Date.now();
  const ownershipDeadlineMs = flags.waitTimeoutMs === null ? undefined : serviceCommandStartedAtMs + flags.waitTimeoutMs;
  const mode = parsed.mode;
  const systemUser = parsed.systemUser;
  const targetMode: DaemonServiceTargetMode =
    flags.ring || flags.instanceId
      ? 'pinned'
      : resolveDaemonServiceTargetModeFromText(process.env.HAPPIER_DAEMON_SERVICE_TARGET_MODE || 'default-following');
  const runtime = resolveDaemonServiceCliRuntimeFromEnv({
    deadlineMs: ownershipDeadlineMs,
    mode,
    systemUser,
    channel: flags.ring,
    targetMode,
    instanceId: flags.instanceId,
  });
  failurePlatform = runtime.platform;
  if (!flags.help) {
    assertDaemonServiceModeSupported(runtime.platform, mode);
  }
  const paths = resolveDaemonServicePaths(runtime, { mode });
  const action = parsed.action;
  const commandPath = params.commandPath ?? `${resolveInvokerName() ?? 'happier'} service`;

  if (action === 'install' && params.argv.includes('--local-relay')) {
    await handleLocalRelayFlag({
      argv: params.argv,
      json: flags.json,
    });
  }

  if (
    !flags.help
    && action !== 'list'
    && action !== 'paths'
    && !(action === 'install' && params.argv.includes('--local-relay'))
  ) {
    const homeTarget = await resolveCurrentCliHomeTarget();
    if (homeTarget.profileId && homeTarget.profileId !== runtime.activeServerId) {
      throw new Error(
        `Daemon service target profile ${runtime.activeServerId} does not match resolved Home profile ${homeTarget.profileId}`,
      );
    }
  }

  if (action !== 'install' && action !== 'uninstall' && action !== 'start' && action !== 'restart' && action !== 'stop') {
    failurePhase = 'command';
  }
if (flags.help) { await printDaemonServiceHelp(flags.json); return; }

  if (action === 'list') {
    const includeAllModes = runtime.platform === 'linux' && parsed.modeExplicit !== true;
    const entries = await resolveDaemonServiceListEntries(runtime, {
      deadlineMs: ownershipDeadlineMs,
      mode,
      systemUser,
      includeAllModes,
    });
    if (flags.json) {
      await printJson({
        entries,
        services: await resolveDaemonServiceInventoryEntries({
          deadlineMs: ownershipDeadlineMs,
          runtime,
          mode,
          systemUser,
          includeAllModes,
        }),
      });
      return;
    }

    if (entries.length === 0) {
      process.stdout.write('(no background services installed)\n');
      return;
    }

    for (const entry of entries) {
      const modeSuffix = entry.mode ? `, ${entry.mode}` : '';
      process.stdout.write(`${entry.name} (${entry.serverId}, ${entry.releaseChannel}${modeSuffix})\n`);
      process.stdout.write(`  ${entry.installed ? 'installed' : 'not installed'}: ${entry.path}\n`);
    }
    return;
  }

  if (action === 'paths') {
    if (flags.json) {
      await printJson({
        ok: true,
        platform: runtime.platform,
        targetMode: runtime.targetMode,
        paths: runtime.platform === 'darwin'
          ? { plistPath: paths.plistPath, label: paths.label, stdoutPath: paths.stdoutPath, stderrPath: paths.stderrPath }
          : runtime.platform === 'win32'
            ? { taskName: paths.taskName, wrapperPath: paths.wrapperPath, stdoutPath: paths.stdoutPath, stderrPath: paths.stderrPath }
            : { unitPath: paths.unitPath, unitName: paths.unitName, stdoutPath: paths.stdoutPath, stderrPath: paths.stderrPath },
      });
      return;
    }

    process.stdout.write(`target: ${describeBackgroundServiceTargetMode(runtime.targetMode)}\n`);
    process.stdout.write(
      runtime.platform === 'darwin'
        ? `LaunchAgent: ${paths.plistPath}\nLabel: ${paths.label}\n`
        : runtime.platform === 'win32'
          ? `Scheduled Task: ${paths.taskName}\nWrapper: ${paths.wrapperPath}\n`
          : `systemd unit: ${paths.unitPath}\nUnit name: ${paths.unitName}\n`,
    );
    process.stdout.write(`stdout: ${paths.stdoutPath}\nstderr: ${paths.stderrPath}\n`);
    return;
  }

  if (action === 'install') {
    // Only `install` honors the desktop's marker request; every other rewrite keeps the installed one.
    const requestedManagedBy = parseDaemonServiceManagedBy(process.env[DAEMON_SERVICE_MANAGED_BY_ENV_KEY]) ?? undefined;
    const requestedBundleId = parseDaemonServiceBundleId(process.env[DAEMON_SERVICE_BUNDLE_ID_ENV_KEY]) ?? undefined;
    if (runtime.platform === 'linux' && mode === 'system') {
      if (typeof process.getuid === 'function' && process.getuid() !== 0) {
        throw new Error('Root privileges are required for system mode service install');
      }
      if (!systemUser) {
        throw new Error('Missing --system-user (required for system mode)');
      }
    }

    const installRuntimeTarget = await resolveDaemonServiceInstallRuntimeTarget({
      currentExecPath: process.execPath,
      explicitNodePath: process.env.HAPPIER_DAEMON_SERVICE_NODE_PATH ?? '',
      explicitEntryPath: process.env.HAPPIER_DAEMON_SERVICE_ENTRY_PATH ?? '',
      targetMode: runtime.targetMode,
      channel: runtime.channel,
      processEnv: process.env,
    });
    const installRuntime = {
      ...runtime,
      nodePath: installRuntimeTarget.nodePath,
      entryPath: installRuntimeTarget.entryPath,
    };
    const ownership = await evaluateCurrentDaemonOwner(installRuntime.channel);
    // RV3-C1: a default-following service whose selected Home has its own running pinned service
    // stands by (its daemon yields at startup), so that Home's lock owner is no conflict and its
    // daemon never becomes this service's; the lifecycle reports the stand-by instead.
    const standingByFor = await resolveDefaultFollowingStandBy(installRuntime, ownershipDeadlineMs);
    const lifecycleOwnership = evaluateDaemonServiceLifecycleOwnership({
      ownership,
      expectedServiceLabel: paths.label,
    });
    const takeoverDecision = resolveDaemonServiceTakeoverDecision({
      lifecycleOwnership,
      takeoverRequested: flags.takeover,
    });
    const takeoverNotice = takeoverDecision.kind === 'manual-owner-takeover' && standingByFor.length === 0
      ? buildDaemonServiceTakeoverNotice({ action: 'install' })
      : null;
    if (takeoverDecision.kind === 'conflict' && standingByFor.length === 0) {
      const message = renderDaemonServiceLifecycleOwnershipConflict({
        action: 'install',
        conflict: takeoverDecision.conflict,
      });
      const lines = takeoverDecision.conflict.kind === 'manual-owner-conflict'
        ? [...message.lines, buildDaemonServiceTakeoverHint({ commandPath: 'happier service', action: 'install' })]
        : [...message.lines];
      await reportDaemonServiceCliFailure({
        json: {
          ok: false,
          error: 'owner_conflict',
          message: `${message.title} ${lines.join(' ')}`.trim(),
          platform: installRuntime.platform,
        },
        humanLines: [message.title, ...lines.map((line) => `  ${line}`)],
      }, flags.json);
      return;
    }

    // R12 convergence: a service the person turned off at login is rewritten, never turned on.
    const enablement = flags.keepDisabled ? 'disabled' as const : undefined;
    const preserveRunningWhenDisabled = isRunningDaemonOwnedByService({ ownership, expectedServiceLabel: paths.label })
      || (enablement === 'disabled' && (await resolveDaemonServiceInventoryEntries({
        runtime: installRuntime,
        deadlineMs: ownershipDeadlineMs,
        mode,
        systemUser,
      })).some((entry) => entry.path === paths.installedPath && entry.running));
    const plan = planDaemonServiceInstall({
      platform: installRuntime.platform,
      mode,
      systemUser,
      channel: installRuntime.channel,
      targetMode: installRuntime.targetMode,
      enablement,
      preserveRunningWhenDisabled,
      instanceId: installRuntime.instanceId,
      activeServerId: installRuntime.activeServerId,
      uid: installRuntime.uid ?? undefined,
      userHomeDir: installRuntime.userHomeDir,
      happierHomeDir: installRuntime.happierHomeDir,
      serverUrl: installRuntime.serverUrl,
      webappUrl: installRuntime.webappUrl,
      publicServerUrl: installRuntime.publicServerUrl,
      nodePath: installRuntime.nodePath,
      entryPath: installRuntime.entryPath,
      ...readInstalledDaemonServiceInstallOptions({ platform: installRuntime.platform, path: paths.installedPath, processEnv: process.env }),
      ...(flags.autostart ? { autostart: flags.autostart } : {}),
      ...(requestedBundleId ? { bundleId: requestedBundleId } : {}),
      irohRelayConfig: resolveDaemonServiceIrohRelayConfig({
        processEnv: process.env,
        installedService: { platform: installRuntime.platform, path: paths.installedPath },
      }),
      homeCarrierEligibility: resolveDaemonServiceHomeCarrierPolicy({
        processEnv: process.env,
        installedService: { platform: installRuntime.platform, path: paths.installedPath },
      }),
      managedBy: requestedManagedBy ?? readInstalledDaemonServiceManagedBy({ platform: installRuntime.platform, path: paths.installedPath }),
    });
    const shouldKickstartCurrentDarwinInstall = resolveDarwinServiceStartMode({
      platform: installRuntime.platform,
      uid: installRuntime.uid,
      label: paths.label,
      ownership,
      deadlineMs: ownershipDeadlineMs,
    }) === 'kickstart';
    const shouldStopWindowsOwner = shouldStopCurrentWindowsServiceOwnerBeforeLifecycleAction({
      platform: installRuntime.platform,
      ownership,
      expectedServiceLabel: paths.label,
      action: 'install',
    });
    const restartRunningDaemon = shouldStopWindowsOwner || isRunningServiceDaemonStale({
      ownership,
      expectedServiceLabel: paths.label,
    });

    const strategy: DaemonServiceInstallStrategy | undefined =
      flags.replaceExisting === 'ring' ? 'replace-ring'
      : flags.replaceExisting === 'all' ? 'replace-all'
      : flags.yes ? 'add'
      : undefined;

    const { describeDaemonServiceInstallConflict, installDaemonService, previewDaemonServiceInstall } = await import('./installer');
    if (flags.dryRun) {
      const preview = await previewDaemonServiceInstall({
        deadlineMs: ownershipDeadlineMs,
        managedBy: requestedManagedBy,
        autostart: flags.autostart ?? undefined,
        bundleId: requestedBundleId,
        platform: installRuntime.platform,
        uid: installRuntime.uid ?? undefined,
        userHomeDir: installRuntime.userHomeDir,
        happierHomeDir: installRuntime.happierHomeDir,
        mode,
        systemUser,
        channel: installRuntime.channel,
        targetMode: installRuntime.targetMode,
        darwinInstallMode: shouldKickstartCurrentDarwinInstall ? 'kickstart' : undefined,
        restartRunningDaemon,
        enablement,
        preserveRunningWhenDisabled,
        instanceId: installRuntime.instanceId,
        activeServerId: installRuntime.activeServerId,
        strategy,
        serverUrl: installRuntime.serverUrl,
        webappUrl: installRuntime.webappUrl,
        publicServerUrl: installRuntime.publicServerUrl,
        nodePath: installRuntime.nodePath,
        entryPath: installRuntime.entryPath,
      });
      const installConflict = describeDaemonServiceInstallConflict({
        exactTargetExists: preview.exactTargetExists,
        strategy: preview.strategy,
        conflictPlan: preview.conflictPlan,
      });
      if (flags.json) {
        await printJson({
          ok: true,
          platform: installRuntime.platform,
          plan: preview.plan,
          installConflict: installConflict ? {
            blocking: installConflict.blocking,
            message: installConflict.message,
            exactTargetExists: preview.exactTargetExists,
            competingServices: preview.conflictPlan.competingServices,
            servicesToRemove: preview.conflictPlan.servicesToRemove,
          } : undefined,
          takeover: takeoverNotice ? `${takeoverNotice.title} ${takeoverNotice.lines.join(' ')}`.trim() : undefined,
        });
        return;
      }
      process.stdout.write(`[dry-run] would write: ${preview.plan.files.map((f) => f.path).join(', ')}\n`);
      for (const c of preview.plan.commands) process.stdout.write(`[dry-run] would run: ${c.cmd} ${c.args.join(' ')}\n`);
      if (installConflict) {
        process.stdout.write(`${installConflict.message}\n`);
      }
      if (takeoverNotice) {
        process.stdout.write(`${takeoverNotice.title}\n`);
        for (const line of takeoverNotice.lines) {
          process.stdout.write(`  ${line}\n`);
        }
      }
      return;
    }

    try {
      await withManualRelayTakeoverRecovery({
        shouldTakeOverManualOwner: takeoverNotice !== null,
        action: 'install',
        run: async (beforeApply) => {
          let priorLaunchdRuns: number | null = null;
          await installDaemonService({
            desktopBundleId: flags.desktopBundleId ?? undefined,
            preserveDesktopOwnership: flags.preserveDesktopOwnership,
            deadlineMs: ownershipDeadlineMs,
            managedBy: requestedManagedBy,
            autostart: flags.autostart ?? undefined,
            bundleId: requestedBundleId,
            beforeApply: async () => {
              failurePhase = 'command';
              await beforeApply();
              if (ownershipDeadlineMs !== undefined && installRuntime.platform === 'darwin') {
                priorLaunchdRuns = shouldKickstartCurrentDarwinInstall
                  ? readBackgroundServiceHealth({ platform: installRuntime.platform, uid: installRuntime.uid,
                    label: paths.label, mode, errLogPath: null, deadlineMs: ownershipDeadlineMs }).runs : 0;
              }
              await stopCurrentWindowsServiceOwnerIfNeeded({
                platform: installRuntime.platform,
                ownership,
                expectedServiceLabel: paths.label,
                action: 'install',
              });
            },
            platform: installRuntime.platform,
            uid: installRuntime.uid ?? undefined,
            userHomeDir: installRuntime.userHomeDir,
            happierHomeDir: installRuntime.happierHomeDir,
            mode,
            systemUser,
            channel: installRuntime.channel,
            targetMode: installRuntime.targetMode,
            darwinInstallMode: shouldKickstartCurrentDarwinInstall ? 'kickstart' : undefined,
            restartRunningDaemon,
            enablement,
            preserveRunningWhenDisabled,
            instanceId: installRuntime.instanceId,
            activeServerId: installRuntime.activeServerId,
            serverUrl: installRuntime.serverUrl,
            webappUrl: installRuntime.webappUrl,
            publicServerUrl: installRuntime.publicServerUrl,
            nodePath: installRuntime.nodePath,
            entryPath: installRuntime.entryPath,
            strategy,
            runCommands: true,
            commandFailureMode: 'strict',
          });
          // A stopped disabled service is not started, so no daemon of it is waited for.
          if (standingByFor.length > 0 || (enablement === 'disabled' && !preserveRunningWhenDisabled)) return;
          await assertExpectedDaemonServiceOwnership({
            action: 'install',
            deadlineMs: ownershipDeadlineMs,
            startupObservation: { label: paths.serviceManagerName, uid: installRuntime.uid, mode, startedAtMs: serviceCommandStartedAtMs, priorLaunchdRuns },
            platform: installRuntime.platform,
            commandPath,
            expectedServiceLabel: paths.label,
            expectedServiceRing: installRuntime.channel,
            expectedInstalledServiceContents: plan.files[0]?.content ?? null,
            installedServicePath: paths.installedPath,
            healthCommand: resolveDaemonServiceOwnershipHealthCommand({
              runtime: installRuntime,
              mode,
            }),
            windowsLaunchDiagnostics: installRuntime.platform === 'win32'
              ? {
                  taskName: paths.taskName,
                  ...resolveWindowsDaemonServiceLogPaths({
                    happierHomeDir: installRuntime.happierHomeDir,
                    instanceId: installRuntime.instanceId,
                    channel: installRuntime.channel,
                    targetMode: installRuntime.targetMode,
                  }),
                  launcherPath: paths.launcherPath,
                  launcherDiagnosticLogPath: paths.launcherDiagnosticLogPath,
                }
              : null,
          });
        },
      });
    } catch (error) {
      const conflict = error as Error & { code?: string; conflicts?: Array<{ label?: string }> };
      if (flags.json && conflict.code === 'daemon_service_conflict') {
        await reportDaemonServiceCliFailure({
          json: {
            ok: false,
            error: conflict.code,
            message: conflict.message,
            conflicts: conflict.conflicts ?? [],
            platform: installRuntime.platform,
          },
          humanLines: [conflict.message],
        }, true);
        return;
      }
      throw error;
    }

    if (flags.json) {
      await printJson({
        ok: true,
        platform: installRuntime.platform,
        takeover: takeoverNotice ? `${takeoverNotice.title} ${takeoverNotice.lines.join(' ')}`.trim() : undefined,
        ...buildStandingByJson(installRuntime.activeServerId, standingByFor),
      });
      return;
    }
    process.stdout.write('Background service installed.\n');
    writeStandingByLines(installRuntime.activeServerId, standingByFor);
    if (takeoverNotice) {
      process.stdout.write(`${takeoverNotice.title}\n`);
      for (const line of takeoverNotice.lines) {
        process.stdout.write(`  ${line}\n`);
      }
    }
    return;
  }

  if (action === 'uninstall') {
    if (runtime.platform === 'linux' && mode === 'system') {
      if (typeof process.getuid === 'function' && process.getuid() !== 0) {
        throw new Error('Root privileges are required for system mode service uninstall');
      }
    }

    const wantsAll = parsed.argvFiltered.includes('--all');
    const confirmed = flags.yes;
    if (wantsAll) {
      const discoveredEntries = await resolveDaemonServiceListEntries(runtime, {
        deadlineMs: ownershipDeadlineMs,
        mode,
        systemUser,
        includeAllModes: runtime.platform === 'linux' && (mode === 'system' || flags.installRoot !== null || flags.desktopBundleId !== null),
      });
      const installationEntries = flags.installRoot
        ? discoveredEntries.filter((entry) => {
          const launcher = readInstalledDaemonServiceLauncher({ platform: runtime.platform, path: entry.path });
          if (!launcher) throw new Error(`Cannot identify the CLI used by service: ${entry.path}`);
          return doesCliLauncherUseInstallation({ launcher, installationRoots: [flags.installRoot!] });
        })
        : discoveredEntries;
      const namespace = resolveDaemonServiceNamespace(getReleaseRingPublicLabel(runtime.channel));
      const entries: DaemonServiceListEntry[] = [];
      const lastConsumerPaths = new Set<string>();
      for (const entry of installationEntries) {
        if (resolveDaemonServiceNamespace(getReleaseRingPublicLabel(entry.releaseChannel)) !== namespace) continue;
        if (flags.desktopBundleId) {
          if (entry.verification !== 'verified') throw new Error(`Cannot verify background service ownership: ${entry.path}`);
          if (!entry.happierHomeDir || !happierHomeDirsMatch(entry.happierHomeDir, runtime.happierHomeDir, runtime.platform)) continue;
          const ownership = await readDesktopResourceOwnership(entry.path);
          if (!ownership?.consumers.includes(flags.desktopBundleId)) continue;
          if (ownership.consumers.length === 1) lastConsumerPaths.add(entry.path);
        }
        entries.push(entry);
      }
      const discoveryTargetByMode = new Map(
        resolveDaemonServiceDiscoveryTargets({
          deadlineMs: ownershipDeadlineMs,
          platform: runtime.platform,
          mode,
          userHomeDir: runtime.userHomeDir,
          happierHomeDir: runtime.happierHomeDir,
        }).map((target) => [target.mode, target] as const),
      );
      const plans = entries.filter((entry) => !flags.desktopBundleId || lastConsumerPaths.has(entry.path)).map((entry) => {
        const entryMode = entry.mode ?? mode;
        const discoveryTarget = discoveryTargetByMode.get(entryMode) ?? {
          mode: entryMode,
          userHomeDir: runtime.userHomeDir,
          happierHomeDir: runtime.happierHomeDir,
        };
        return planDaemonServiceUninstall({
          platform: runtime.platform,
          mode: entryMode,
          channel: entry.releaseChannel,
          targetMode: entry.targetMode,
          instanceId: entry.serverId,
          uid: runtime.uid ?? undefined,
          userHomeDir: discoveryTarget.userHomeDir,
          happierHomeDir: discoveryTarget.happierHomeDir,
          installedPath: entry.path,
        });
      });

      const readRemainingServiceLaunchers = async (): Promise<readonly (readonly string[])[] | undefined> => {
        if (!flags.desktopBundleId) return undefined;
        return (await resolveDaemonServiceListEntries(runtime, { deadlineMs: ownershipDeadlineMs, mode, systemUser, includeAllModes: runtime.platform === 'linux' }))
          .map((entry) => {
            if (entry.verification !== 'verified') throw new Error(`Cannot verify background service ownership: ${entry.path}`);
            const launcher = readInstalledDaemonServiceLauncher({ platform: runtime.platform, path: entry.path });
            if (!launcher) throw new Error(`Cannot identify the CLI used by service: ${entry.path}`);
            return launcher;
          });
      };

      if (flags.dryRun || !confirmed) {
        if (flags.json) {
          const remainingServiceLaunchers = await readRemainingServiceLaunchers();
          await printJson({ ok: true, platform: runtime.platform, removed: plans.length, plans, ...(remainingServiceLaunchers ? { remainingServiceLaunchers } : {}) });
          return;
        }
        for (const plan of plans) {
          process.stdout.write(`[dry-run] would remove: ${plan.filesToRemove.join(', ')}\n`);
          for (const c of plan.commands) process.stdout.write(`[dry-run] would run: ${c.cmd} ${c.args.join(' ')}\n`);
        }
        return;
      }

      let removed = 0;
      for (const entry of entries) {
        const entryMode = entry.mode ?? mode;
        const discoveryTarget = discoveryTargetByMode.get(entryMode) ?? {
          mode: entryMode,
          userHomeDir: runtime.userHomeDir,
          happierHomeDir: runtime.happierHomeDir,
        };
        const remove = async () => {
          failurePhase = 'command';
          await (await import('./installer')).uninstallDaemonService({
            deadlineMs: ownershipDeadlineMs,
            platform: runtime.platform,
            uid: runtime.uid ?? undefined,
            userHomeDir: discoveryTarget.userHomeDir,
            happierHomeDir: discoveryTarget.happierHomeDir,
            mode: entryMode,
            channel: entry.releaseChannel,
            targetMode: entry.targetMode,
            instanceId: entry.serverId,
            installedPath: entry.path,
            runCommands: true,
          });
          removed += 1;
        };
        if (flags.desktopBundleId) await releaseDesktopResourceUse({ resourcePath: entry.path, bundleId: flags.desktopBundleId, remove });
        else await remove();
      }

      if (flags.json) {
        const remainingServiceLaunchers = await readRemainingServiceLaunchers();
        await printJson({ ok: true, platform: runtime.platform, removed, ...(remainingServiceLaunchers ? { remainingServiceLaunchers } : {}) });
        return;
      }
      process.stdout.write(`Removed ${removed} background services.\n`);
      return;
    }

    assertInstalledDaemonServiceHome(runtime, paths, 'uninstall', ownershipDeadlineMs);
    const plan = planDaemonServiceUninstall({
      platform: runtime.platform,
      mode,
      channel: runtime.channel,
      targetMode: runtime.targetMode,
      instanceId: runtime.instanceId,
      uid: runtime.uid ?? undefined,
      userHomeDir: runtime.userHomeDir,
      happierHomeDir: runtime.happierHomeDir,
    });

    if (flags.dryRun) {
      if (flags.json) {
        await printJson({ ok: true, platform: runtime.platform, plan });
        return;
      }
      process.stdout.write(`[dry-run] would remove: ${plan.filesToRemove.join(', ')}\n`);
      for (const c of plan.commands) process.stdout.write(`[dry-run] would run: ${c.cmd} ${c.args.join(' ')}\n`);
      return;
    }

    failurePhase = 'command';
    await (await import('./installer')).uninstallDaemonService({
      deadlineMs: ownershipDeadlineMs,
      platform: runtime.platform,
      uid: runtime.uid ?? undefined,
      userHomeDir: runtime.userHomeDir,
      happierHomeDir: runtime.happierHomeDir,
      mode,
      channel: runtime.channel,
      targetMode: runtime.targetMode,
      instanceId: runtime.instanceId,
      runCommands: true,
    });

    if (flags.json) {
      await printJson({ ok: true, platform: runtime.platform });
      return;
    }
    process.stdout.write('Background service uninstalled.\n');
    return;
  }

  if (action === 'start' || action === 'stop' || action === 'restart') {
    if (runtime.platform === 'linux' && mode === 'system') {
      if (typeof process.getuid === 'function' && process.getuid() !== 0) {
        throw new Error('Root privileges are required for system mode service lifecycle actions');
      }
    }

    const installedDefinitionPath = assertInstalledDaemonServiceHome(runtime, paths, action, ownershipDeadlineMs);
    if (!isValidInstalledDaemonServiceFile({
      platform: runtime.platform,
      path: installedDefinitionPath,
      expectedLabel: paths.label,
    })) {
      const msg = `Background service is not installed (${paths.installedPath}). Run: happier service install`;
      await reportDaemonServiceCliFailure({
        json: { ok: false, error: 'not_installed', message: msg, platform: runtime.platform },
        humanLines: [msg],
      }, flags.json);
      return;
    }

    const ownership = await evaluateCurrentDaemonOwner(runtime.channel);
    const stopOwnershipNote = action === 'stop'
      ? renderDaemonServiceStopOwnershipNote({
        ownership,
        expectedServiceLabel: paths.label,
      })
      : null;

    const shouldKickstartCurrentDarwinService = action !== 'stop' && resolveDarwinServiceStartMode({
      platform: runtime.platform,
      uid: runtime.uid,
      label: paths.label,
      ownership,
      deadlineMs: ownershipDeadlineMs,
    }) === 'kickstart';

    // Auto-refresh drifted plist: an installed plist written by an older CLI
    // may not reflect current defaults (e.g. missing the `--takeover` arg).
    // launchctl bootout → bootstrap re-reads whatever's on disk, so if we
    // don't rewrite the file before the lifecycle commands, the daemon will
    // spawn with stale args. Only triggered for start/restart; stop doesn't
    // care about content drift.
    let refreshedInstalledServiceDefinition = false;
    let serviceDefinitionReloadCommands: DaemonServicePlannedCommand[] = [];
    if (action === 'start' || action === 'restart') {
      const irohRelayConfig = resolveDaemonServiceIrohRelayConfig({
        processEnv: process.env,
        installedService: { platform: runtime.platform, path: installedDefinitionPath },
      });
      try {
        const expectedRuntimeTarget = await resolveExpectedDaemonServiceRuntimeTarget(runtime);
        const expectedPlan = planDaemonServiceInstall({
          platform: runtime.platform,
          mode,
          systemUser: mode === 'system' ? systemUser : undefined,
          channel: runtime.channel,
          targetMode: runtime.targetMode,
          instanceId: runtime.instanceId,
          activeServerId: runtime.activeServerId,
          uid: runtime.uid ?? undefined,
          userHomeDir: runtime.userHomeDir,
          happierHomeDir: runtime.happierHomeDir,
          serverUrl: runtime.serverUrl,
          webappUrl: runtime.webappUrl,
          publicServerUrl: runtime.publicServerUrl,
          ...expectedRuntimeTarget,
          ...readInstalledDaemonServiceInstallOptions({ platform: runtime.platform, path: paths.installedPath, processEnv: process.env }),
          irohRelayConfig,
          homeCarrierEligibility: resolveDaemonServiceHomeCarrierPolicy({
            processEnv: process.env,
            installedService: { platform: runtime.platform, path: paths.installedPath },
          }),
          // …and so does its management marker (never requested by a start/restart).
          managedBy: readInstalledDaemonServiceManagedBy({ platform: runtime.platform, path: paths.installedPath }),
        });
        const expectedFile = expectedPlan.files[0];
        if (expectedFile) {
          const matches = doesInstalledDaemonServiceDefinitionMatchExpected({
            installedPath: paths.installedPath,
            expectedContents: expectedFile.content,
          });
          if (!matches) {
            assertDaemonServiceCommandsAvailable(expectedPlan.commands);
            process.stderr.write('Refreshing background service definition (drifted from current template).\n');
            failurePhase = 'command';
            await withDesktopResourceOwnership({ resourcePath: installedDefinitionPath, preserve: true, operation: async () => {
              await applyDaemonServiceInstallPlan(expectedPlan, { runCommands: false });
              return { value: undefined, created: false };
            } });
            refreshedInstalledServiceDefinition = true;
            serviceDefinitionReloadCommands = expectedPlan.commands.filter((command) => (
              command.cmd === 'systemctl' && command.args.includes('daemon-reload')
            ));
          }
        }
      } catch (err) {
        // Drift-refresh is best-effort; never block the lifecycle command on it.
        process.stderr.write(`Drift check skipped: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }

    const ownershipHealthCommand = resolveDaemonServiceOwnershipHealthCommand({
      runtime,
      mode,
    });
    const runningDefaultFollowingServiceNeedsRelayRestart =
      await shouldRestartRunningDefaultFollowingServiceForSelectedRelay({
        action,
        deadlineMs: ownershipDeadlineMs,
        runtime,
        ownership,
        healthCommand: ownershipHealthCommand,
      });
    const lifecycleAction = resolveDaemonServiceLifecycleAction({
      action,
      ownership,
      expectedServiceLabel: paths.label,
      refreshedInstalledServiceDefinition,
      runningDefaultFollowingServiceNeedsRelayRestart,
    });
    const lifecyclePlan = planDaemonServiceLifecycle({
      platform: runtime.platform,
      action: lifecycleAction,
      mode,
      channel: runtime.channel,
      targetMode: runtime.targetMode,
      instanceId: runtime.instanceId,
      userHomeDir: runtime.userHomeDir,
      happierHomeDir: runtime.happierHomeDir,
      uid: runtime.uid ?? undefined,
      darwinStartMode: lifecycleAction === 'start' && shouldKickstartCurrentDarwinService
        ? 'kickstart'
        : undefined,
      darwinRestartMode: lifecycleAction === 'restart' && shouldKickstartCurrentDarwinService && !refreshedInstalledServiceDefinition
        ? 'kickstart'
        : undefined,
    });
    const plan = serviceDefinitionReloadCommands.length > 0
      ? { ...lifecyclePlan, commands: [...serviceDefinitionReloadCommands, ...lifecyclePlan.commands] }
      : lifecyclePlan;

    if (action === 'start' || action === 'restart') {
      // RV3-C1: see the install path — a standing-by default-following service is started or
      // restarted (so it stops serving the relay the terminal left) and reported as standing by.
      const standingByFor = await resolveDefaultFollowingStandBy(runtime, ownershipDeadlineMs);
      const lifecycleOwnership = evaluateDaemonServiceLifecycleOwnership({
        ownership,
        expectedServiceLabel: paths.label,
      });
      const takeoverDecision = resolveDaemonServiceTakeoverDecision({
        lifecycleOwnership,
        takeoverRequested: flags.takeover,
      });
      const takeoverNotice = takeoverDecision.kind === 'manual-owner-takeover' && standingByFor.length === 0
        ? buildDaemonServiceTakeoverNotice({ action })
        : null;
      if (takeoverDecision.kind === 'conflict' && standingByFor.length === 0) {
        const message = renderDaemonServiceLifecycleOwnershipConflict({
          action,
          conflict: takeoverDecision.conflict,
        });
        const lines = takeoverDecision.conflict.kind === 'manual-owner-conflict'
          ? [...message.lines, buildDaemonServiceTakeoverHint({ commandPath: 'happier service', action })]
          : [...message.lines];
        await reportDaemonServiceCliFailure({
          json: {
            ok: false,
            error: 'owner_conflict',
            message: `${message.title} ${lines.join(' ')}`.trim(),
            platform: runtime.platform,
          },
          humanLines: [message.title, ...lines.map((line) => `  ${line}`)],
        }, flags.json);
        return;
      }
      const warningText = [takeoverNotice ? `${takeoverNotice.title} ${takeoverNotice.lines.join(' ')}`.trim() : undefined, stopOwnershipNote
        ? `${stopOwnershipNote.title} ${stopOwnershipNote.lines.join(' ')}`.trim()
        : undefined].filter(Boolean).join(' ') || undefined;

      if (flags.dryRun) {
        if (flags.json) {
          await printJson({
            ok: true,
            platform: runtime.platform,
            plan,
            warning: warningText,
          });
          return;
        }
        for (const c of plan.commands) process.stdout.write(`[dry-run] would run: ${c.cmd} ${c.args.join(' ')}\n`);
        if (takeoverNotice) {
          process.stdout.write(`${takeoverNotice.title}\n`);
          for (const line of takeoverNotice.lines) {
            process.stdout.write(`  ${line}\n`);
          }
        }
        if (stopOwnershipNote) {
          process.stdout.write(`${stopOwnershipNote.title}\n`);
          for (const line of stopOwnershipNote.lines) {
            process.stdout.write(`  ${line}\n`);
          }
        }
        return;
      }

      await withManualRelayTakeoverRecovery({
        shouldTakeOverManualOwner: takeoverNotice !== null,
        action,
        run: async (beforeApply) => {
          assertDaemonServiceCommandsAvailable(plan.commands);
          failurePhase = 'command';
          await beforeApply();
          await stopCurrentWindowsServiceOwnerIfNeeded({
            platform: runtime.platform,
            ownership,
            expectedServiceLabel: paths.label,
            action,
          });
          if (
            runtime.platform === 'darwin'
            && plan.commands.some((command) => command.cmd === 'launchctl' && command.args[0] === 'bootstrap')
          ) {
            refreshDarwinLaunchAgentDefinitionForBootstrap(paths.installedPath);
          }
          const priorLaunchdRuns = ownershipDeadlineMs !== undefined && runtime.platform === 'darwin'
            ? plan.commands.some((command) => command.cmd === 'launchctl' && command.args[0] === 'bootstrap')
              ? 0
              : readBackgroundServiceHealth({ platform: runtime.platform, uid: runtime.uid,
                label: paths.label, mode, errLogPath: null, deadlineMs: ownershipDeadlineMs }).runs
            : null;
          runDaemonServiceCommands(plan.commands, { failureMode: 'strict', deadlineMs: ownershipDeadlineMs });
          if (standingByFor.length > 0) return;
          await assertExpectedDaemonServiceOwnership({
            action,
            deadlineMs: ownershipDeadlineMs,
            startupObservation: { label: paths.serviceManagerName, uid: runtime.uid, mode, startedAtMs: serviceCommandStartedAtMs, priorLaunchdRuns },
            platform: runtime.platform,
            commandPath,
            expectedServiceLabel: paths.label,
            expectedServiceRing: runtime.channel,
            healthCommand: ownershipHealthCommand,
            windowsLaunchDiagnostics: runtime.platform === 'win32'
              ? {
                  taskName: paths.taskName,
                  ...resolveWindowsDaemonServiceLogPaths({
                    happierHomeDir: runtime.happierHomeDir,
                    instanceId: runtime.instanceId,
                    channel: runtime.channel,
                    targetMode: runtime.targetMode,
                  }),
                  launcherPath: paths.launcherPath,
                  launcherDiagnosticLogPath: paths.launcherDiagnosticLogPath,
                }
              : null,
          });
        },
      });

      if (flags.json) {
        await printJson({
          ok: true,
          platform: runtime.platform,
          warning: warningText,
          ...buildStandingByJson(runtime.activeServerId, standingByFor),
        });
        return;
      }
      // By this point the ownership wait has succeeded (see
      // assertExpectedDaemonServiceOwnership above) — the service IS the
      // active daemon, or it stands by for the selected Home's pinned service.
      // Use past-tense so users see the real outcome, not a vague "requested"
      // that implies async completion.
      const pastTense = action === 'start' ? 'started' : action === 'restart' ? 'restarted' : `${action}ed`;
      process.stdout.write(`✓ Background service ${pastTense}.\n`);
      writeStandingByLines(runtime.activeServerId, standingByFor);
      if (takeoverNotice) {
        process.stdout.write(`${takeoverNotice.title}\n`);
        for (const line of takeoverNotice.lines) {
          process.stdout.write(`  ${line}\n`);
        }
      }
      if (stopOwnershipNote) {
        process.stdout.write(`${stopOwnershipNote.title}\n`);
        for (const line of stopOwnershipNote.lines) {
          process.stdout.write(`  ${line}\n`);
        }
      }
      return;
    }

    if (flags.dryRun) {
      if (flags.json) {
        await printJson({
          ok: true,
          platform: runtime.platform,
          plan,
          warning: stopOwnershipNote
            ? `${stopOwnershipNote.title} ${stopOwnershipNote.lines.join(' ')}`.trim()
            : undefined,
        });
        return;
      }
      for (const c of plan.commands) process.stdout.write(`[dry-run] would run: ${c.cmd} ${c.args.join(' ')}\n`);
      if (stopOwnershipNote) {
        process.stdout.write(`${stopOwnershipNote.title}\n`);
        for (const line of stopOwnershipNote.lines) {
          process.stdout.write(`  ${line}\n`);
        }
      }
      return;
    }

    failurePhase = 'command';
    await stopCurrentWindowsServiceOwnerIfNeeded({
      platform: runtime.platform,
      ownership,
      expectedServiceLabel: paths.label,
      action: 'stop',
    });
    await runDaemonServiceStopCommands(plan.commands, ownershipDeadlineMs);

    if (flags.json) {
      await printJson({
        ok: true,
        platform: runtime.platform,
        warning: stopOwnershipNote
          ? `${stopOwnershipNote.title} ${stopOwnershipNote.lines.join(' ')}`.trim()
          : undefined,
      });
      return;
    }
    const pastTense = action === 'stop' ? 'stopped' : action === 'start' ? 'started' : action === 'restart' ? 'restarted' : `${action}ed`;
    process.stdout.write(`✓ Background service ${pastTense}.\n`);
    if (stopOwnershipNote) {
      process.stdout.write(`${stopOwnershipNote.title}\n`);
      for (const line of stopOwnershipNote.lines) {
        process.stdout.write(`  ${line}\n`);
      }
    }
    return;
  }

  if (action === 'status') {
    const installedDefinitionPath = resolveInstalledDaemonServiceDefinitionPath({ platform: runtime.platform, path: paths.installedPath, taskName: paths.taskName, deadlineMs: ownershipDeadlineMs });
    const installed = isInstalledDaemonServiceForHappierHome({
      platform: runtime.platform,
      path: installedDefinitionPath,
      expectedLabel: paths.label,
      happierHomeDir: runtime.happierHomeDir,
    });
    if (installed && flags.desktopBundleId && !flags.dryRun) await recordDesktopResourceUse({ resourcePath: installedDefinitionPath, bundleId: flags.desktopBundleId, created: false });
    const ownership = await evaluateCurrentDaemonOwner();
    const services = await resolveInstalledDaemonServiceInventoryForCurrentRelay(runtime, ownershipDeadlineMs);

    const currentOwner = ownership.kind === 'none' ? null : ownership.owner;
    const state = currentOwner?.source === 'state' ? currentOwner.state : null;
    const pid = currentOwner?.state.pid ?? null;
    const running = currentOwner?.status === 'running';

    const systemPlan = planDaemonServiceLifecycle({
      platform: runtime.platform,
      action: 'status',
      mode,
      channel: runtime.channel,
      targetMode: runtime.targetMode,
      instanceId: runtime.instanceId,
      userHomeDir: runtime.userHomeDir,
      happierHomeDir: runtime.happierHomeDir,
      uid: runtime.uid ?? undefined,
    });

    const systemStatus = installed && !flags.dryRun && systemPlan.commands.length
      ? runCommandCaptureBestEffort(systemPlan.commands[0]!, ownershipDeadlineMs)
      : { ok: false, out: null };
    const owner = currentOwner && state ? {
      running,
      startedAt: state.startedAt ?? null,
      // Canonical protocol ownership names (`readMachineDaemonOwnershipMetadataFromSocketAuth`).
      cliVersion: state.startedWithCliVersion ?? null,
      publicReleaseChannel: state.startedWithPublicReleaseChannel ?? null,
      startupSource: state.startupSource ?? null,
      serviceManaged: currentOwner.serviceManaged,
      serviceLabel: state.serviceLabel ?? null,
      currentInvocationMatches: ownership.kind === 'compatible',
    } : null;

    if (flags.json) {
      await printJson({
        ok: true,
        platform: runtime.platform,
        installed,
        installedPath: paths.installedPath,
        services: mapDaemonServiceListEntriesToInventory(services, {
          activeServiceLabel: ownership.kind !== 'none' && ownership.owner.serviceManaged === true
            ? ownership.owner.state.serviceLabel
            : null,
          activeOwnerCliVersion: ownership.kind !== 'none' && ownership.owner.serviceManaged === true
            ? ownership.owner.state.startedWithCliVersion
            : null,
        }),
        daemon: { pid, running, startedAt: state?.startedAt ?? null },
        owner,
        system: { ok: systemStatus.ok, output: systemStatus.out },
      });
      return;
    }

    process.stdout.write(installed ? 'Background service: installed\n' : 'Background service: not installed\n');
    if (currentOwner) {
      process.stdout.write(`Daemon: ${currentOwner.status} (pid ${pid})\n`);
    } else {
      process.stdout.write('Daemon: not running\n');
    }
    const inventory = renderDaemonServiceInventory(services);
    process.stdout.write(`${inventory.title}\n`);
    for (const line of inventory.lines) {
      process.stdout.write(`${line}\n`);
    }
    if (owner) {
      process.stdout.write(`Started by: ${describeCurrentRelayOwner(owner.serviceManaged)}\n`);
      if (owner.serviceLabel) {
        process.stdout.write(`Background service label: ${owner.serviceLabel}\n`);
      }
      if (owner.publicReleaseChannel || owner.cliVersion) {
        process.stdout.write(`Running CLI: ${owner.publicReleaseChannel ?? 'unknown'} • ${owner.cliVersion ?? 'unknown'}\n`);
      }
      if (owner.currentInvocationMatches === false) {
        process.stdout.write(owner.serviceManaged === true
          ? 'Warning: Current CLI differs from the running daemon. Use `happier doctor repair` if you want automatic startup to switch to this installation.\n'
          : owner.serviceManaged === false
            ? 'Warning: Current CLI differs from the running daemon. Use `happier daemon restart` if you want the manually started daemon to switch to this installation.\n'
            : 'Warning: Current CLI differs from the running daemon. Restart the current daemon before trying to switch this installation.\n');
      }
    }
    if (systemStatus.out) process.stdout.write(`\n${systemStatus.out}\n`);
    return;
  }

  if (action === 'logs') {
    if (flags.json) {
      await printJson({ ok: true, platform: runtime.platform, logs: { stdoutPath: paths.stdoutPath, stderrPath: paths.stderrPath } });
      return;
    }
    process.stdout.write(`${paths.stdoutPath}\n${paths.stderrPath}\n`);
    return;
  }

  if (action === 'tail') {
    if (flags.json) {
      await reportDaemonServiceCliFailure({
        json: { ok: false, error: 'not_supported', message: 'tail is interactive; omit --json', platform: runtime.platform },
        humanLines: ['tail is interactive; omit --json'],
      }, true);
      return;
    }
    if (runtime.platform === 'win32') {
      await reportDaemonServiceCliFailure({
        json: { ok: false, error: 'not_supported', message: 'tail is not supported on Windows yet. Use: happier service logs', platform: runtime.platform },
        humanLines: ['tail is not supported on Windows yet. Use: happier service logs'],
      }, false);
      return;
    }
    // Best-effort: follow both stdout + stderr if tail exists.
    if (!commandExistsInPath({ cmd: 'tail', envPath: process.env.PATH, platform: process.platform, pathext: process.env.PATHEXT })) {
      await reportDaemonServiceCliFailure({
        json: { ok: false, error: 'tail_not_found', message: 'tail not found on PATH', platform: runtime.platform },
        humanLines: ['tail not found on PATH'],
      }, false);
      return;
    }
    const tailResult = spawnSync('tail', ['-n', '200', '-f', paths.stdoutPath, paths.stderrPath], { stdio: 'inherit', env: process.env });
    if (tailResult.error || tailResult.status !== 0) {
      const message = tailResult.error
        ? `tail failed: ${tailResult.error.message}`
        : tailResult.signal
          ? `tail exited after signal ${tailResult.signal}`
          : `tail exited with status ${tailResult.status ?? 'unknown'}`;
      await reportDaemonServiceCliFailure({
        json: { ok: false, error: 'tail_failed', message, platform: runtime.platform },
        humanLines: [message],
      }, false);
    }
    return;
  }

  const msg = `Unknown background service subcommand: ${action}`;
  await reportDaemonServiceCliFailure({
    json: { ok: false, error: 'invalid_subcommand', message: msg },
    humanLines: [msg],
  }, flags.json);
  } catch (error) {
    if (params.argv.includes('--json')) {
      const knownCode = error instanceof Error && 'code' in error ? readGuestServiceErrorCode(error.code) : undefined;
      const facts = readDaemonServiceFailureFacts(error) ?? {
        error: knownCode ?? (failurePhase === 'arguments' ? 'service_invalid_arguments'
          : failurePhase === 'preflight' ? 'service_preflight_failed' : 'service_command_failed'),
        serviceStep: failurePhase === 'command' ? 'command' : 'preflight',
        serviceStepStatus: 'failed',
      };
      await reportDaemonServiceCliFailure({
        json: { ok: false, ...facts,
          ...(facts.error === 'service_manager_unavailable' && error instanceof Error
            ? { message: error.message, platform: failurePlatform } : {}),
        },
        humanLines: [error instanceof Error ? error.message : String(error)],
      }, true);
      return;
    }
    throw error;
  }
}
