import {
  isDirectSourceRuntimeMode, prepareDirectSourceDaemonLaunch, resolveDirectSourceRuntimeLaunch,
} from './runtime/launch/directSourceRuntime.mjs';
import { assertStackTestLifecycleScope } from './utils/stack/test_lifecycle_scope.mjs';
import { killProcessTree, spawnProc, run, runCapture, runCaptureResult } from './utils/proc/proc.mjs';
import { resolveAuthSeedFromEnv, resolveAutoCopyFromMainEnabled } from './utils/stack/startup.mjs';
import { coerceHappyMonorepoRootFromPath, getStacksStorageRoot } from './utils/paths/paths.mjs';
import { readLastLines } from './utils/fs/tail.mjs';
import { ensureCliBuilt, isCliDistBuildLockActive } from './utils/proc/pm.mjs';
import { resolveJavaScriptRuntimeCommand } from '@happier-dev/cli-common/agents/managedJavaScriptRuntime';
import { IROH_RELAY_POLICY_ENV_KEY, IROH_RELAY_URLS_ENV_KEY, readIrohRelayConfigFromEnv } from '@happier-dev/iroh-native/node';
import { parseDaemonLockSnapshot } from '@happier-dev/cli-common/process';
import { resolveSourceRevisionCliRuntimeFlags } from '../../../packages/cli-common/sourceRuntimeDependencies.mjs';
import { readCliNodeWorkspaceRuntimeIdentityAsync } from '@happier-dev/cli-common/componentArtifacts/copyCliNodeRuntimePayload';
import {
  findAnyCredentialPathInCliHome,
  findExistingStackCredentialPath,
  resolvePreferredStackDaemonStatePaths,
  resolveStackDaemonStatePaths,
  applyStackCredentialScopeEnv,
  resolveStackCredentialPaths,
} from './utils/auth/credentials_paths.mjs';
import { ensureActiveAccessKeyValid } from './utils/auth/ensure_active_access_key_valid.mjs';
import { fetchHappierHealth } from './utils/server/server.mjs';
import { decodeJwtPayloadUnsafe } from './utils/auth/decode_jwt_payload_unsafe.mjs';
import { formatDaemonAuthScopeDiagnostic, formatDaemonCredentialsTokenSubChangedWarning } from './utils/auth/format_daemon_auth_scope_diagnostic.mjs';
import { applyStackActiveServerScopeEnv, applyStackDaemonLifecycleScopeEnv } from './utils/auth/stable_scope_id.mjs';
import { resolveReusableAuthSeedCandidates, resolveReusableAuthSeedSource } from './utils/auth/sources.mjs';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { appendFile, chmod, copyFile, mkdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { getComponentDir, getRepoDir, getRootDir, resolveStackBaseDir, resolveStackEnvPath } from './utils/paths/paths.mjs';
import { parseEnvToObject } from './utils/env/dotenv.mjs';
import { ensureEnvFileUpdated } from './utils/env/env_file.mjs';
import { getCliHomeDirFromEnvOrDefault } from './utils/stack/dirs.mjs';
import { configureStackCliIdentityCompileCache } from './utils/stack/cli_identities.mjs';
import {
  isCliDirectExecutableCommand,
  probeCliDistRuntimeImport,
  readCliDistBuildManifest,
  readCliDistIntegrity,
  resolveCliDistEntrypointFromBin,
} from './utils/cli/cliDistIntegrity.mjs';
import { withStackDaemonLifecycleLock } from './utils/stack/daemon_lifecycle_lock.mjs';
import {
  assertStackServerProfileReconciled,
  buildStackServerProfileSetArgs,
  classifyStackServerProfileFailure,
  proveStackHomeIdentityTransition,
} from './utils/stack/server_profile_reconciliation.mjs';
import {
  resolveCliDistBuildLockPath,
  withCliDistBuildLock,
} from './utils/proc/cliDistBuildLock.mjs';
import { readStackRuntimeDaemonDesiredState, readStackRuntimeDaemonPidsForCliHome, recordStackRuntimeDaemonPid, syncStackRuntimeDaemonPidFromDaemonState } from './utils/stack/runtime_daemon_state.mjs';
import {
  getStackRuntimeProcessEntries,
  getStackRuntimeProcessInstanceFingerprint,
  mutateStackRuntimeDaemonMembership,
  readStackRuntimeStateFile,
  recordStackRuntimeUpdate,
} from './utils/stack/runtime_state.mjs';
import { applyCliRuntimeLaunchProvenanceEnv, resolveCliRuntimeLaunchSpec } from './runtime/launch/resolveCliRuntimeLaunchSpec.mjs';
import { sourceDaemonCommandEnv } from './runtime/launch/sourceDaemonCommandEnv.mjs';
import { omitServerOnlyEnv } from '@happier-dev/cli-common/daemonEnvironment';
import { recordSourceReloadRecovery } from './runtime/shared/source_reload_refusal.mjs';
import { isRecordedStackProcessRetired, killPidOwnedByStack, listPidsWithEnvNeedles } from './utils/proc/ownership.mjs';
import { isPidAlive, observePidLiveness } from './utils/proc/pids.mjs';
import { readProcessInstanceFingerprintSync } from '@happier-dev/cli-common/processInstance';
import { createServerUrlComparableKey } from '@happier-dev/protocol/server/urls/serverUrlComparableKey';
import {
  pingDaemon,
  readDaemonControlState,
  daemonControlPost,
  restartDaemonViaControlServer,
  DEFAULT_RESTART_CONFIRM_TIMEOUT_MS as DEFAULT_STACK_DAEMON_START_VERIFY_TIMEOUT_MS,
} from './utils/stack/daemonControlClient.mjs';

/**
 * Daemon lifecycle helpers for hstack.
 *
 * Centralizes:
 * - stopping old daemons (stack-scoped)
 * - cleaning stale lock/state
 * - starting daemon and handling first-time auth
 * - printing actionable diagnostics
 */

const STACK_DAEMON_MACHINE_TRANSFER_ENV_KEYS = [
  'HAPPIER_FEATURE_MACHINES_TRANSFER_SERVER_ROUTED__MAX_BYTES',
  'HAPPIER_FEATURE_MACHINES_TRANSFER_DIRECT_PEER__ENABLED',
  'HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_SERVER_ENABLED',
  'HAPPIER_MACHINE_TRANSFER_DIRECT_PEER_BIND_PORT',
];

function resolveServerUrlFromOptions(options) {
  if (typeof options === 'string') {
    return options.trim();
  }
  return String(options?.serverUrl ?? '').trim();
}

function resolveEnvFromOptions(options) {
  if (options && typeof options === 'object' && options.env && typeof options.env === 'object') {
    return options.env;
  }
  return process.env;
}

async function readSourceCliWorkspaceRuntimeReadiness({
  distEntrypoint,
  repoRoot,
  readCliWorkspaceRuntimeIdentityImpl = readCliNodeWorkspaceRuntimeIdentityAsync,
}) {
  if (!repoRoot) return {
    current: true,
    available: true,
    actualFingerprint: null,
    reason: 'not-source-monorepo',
  };
  const distClosure = readCliDistBuildManifest(distEntrypoint);
  const expectedFingerprint = String(
    distClosure.manifest?.workspaceRuntimeIdentity ?? '',
  ).trim().toLowerCase();
  if (!expectedFingerprint) return {
    current: true,
    available: true,
    actualFingerprint: null,
    reason: 'no-workspace-runtime',
  };
  if (!/^[a-f0-9]{64}$/.test(expectedFingerprint)) {
    return {
      current: false,
      available: false,
      actualFingerprint: null,
      reason: 'workspace_runtime_unavailable',
    };
  }
  try {
    const actualFingerprint = String(
      (await readCliWorkspaceRuntimeIdentityImpl({ repoRoot }))?.fingerprint ?? '',
    ).trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(actualFingerprint)) {
      return {
        current: false,
        available: false,
        actualFingerprint: null,
        reason: 'workspace_runtime_unavailable',
      };
    }
    return {
      current: actualFingerprint === expectedFingerprint,
      available: true,
      actualFingerprint,
      reason: actualFingerprint === expectedFingerprint
        ? 'workspace-runtime-current'
        : 'workspace-runtime-newer-than-cli-code',
    };
  } catch {
    return {
      current: false,
      available: false,
      actualFingerprint: null,
      reason: 'workspace_runtime_unavailable',
    };
  }
}

async function assertSourceCliWorkspaceRuntimeStillCurrent({
  cliBin,
  distEntrypoint,
  admittedWorkspaceRuntimeIdentity = null,
}) {
  const workspaceRuntimeReadiness = await readSourceCliWorkspaceRuntimeReadiness({
    distEntrypoint,
    repoRoot: coerceHappyMonorepoRootFromPath(
      resolveCliDistOwnerDirForDaemonLaunch({ cliBin, distEntrypoint }),
    ),
  });
  if (
    workspaceRuntimeReadiness.available
    && (
      !admittedWorkspaceRuntimeIdentity
      || workspaceRuntimeReadiness.actualFingerprint === admittedWorkspaceRuntimeIdentity
    )
  ) return;
  const error = new Error(
    '[local] happier-cli workspace runtime closure changed after source generation admission; refusing to launch a different generation.',
  );
  error.code = 'ECLIDISTSTALECOLDSTART';
  throw error;
}

export function applyDaemonDistClosureRuntimeEnv(env, {
  runtimeStatePath = '',
  distEntrypoint = '',
  distClosureFingerprint = null,
  runtimeBacked = false,
} = {}) {
  const fingerprint = String(distClosureFingerprint ?? '').trim();
  const entrypoint = String(distEntrypoint ?? '').trim();
  const statePath = String(runtimeStatePath ?? '').trim();
  if (!fingerprint || !entrypoint || !statePath) {
    delete env.HAPPIER_CLI_SUBPROCESS_STACK_RUNTIME_STATE_PATH;
    delete env.HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT;
    delete env.HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT;
    delete env.HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED;
    return env;
  }
  env.HAPPIER_CLI_SUBPROCESS_STACK_RUNTIME_STATE_PATH = statePath;
  env.HAPPIER_CLI_SUBPROCESS_DIST_ENTRYPOINT = entrypoint;
  env.HAPPIER_CLI_SUBPROCESS_DAEMON_DIST_CLOSURE_FINGERPRINT = fingerprint;
  if (runtimeBacked === true) {
    env.HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED = '1';
  } else {
    delete env.HAPPIER_CLI_SUBPROCESS_RUNTIME_BACKED;
  }
  return env;
}

export function isGuardedSourceCliDistEntrypoint({ cliBin, cliEntrypoint = '', cliNodeEntrypoint = '', cliCommand = '', distEntrypoint = '', activeCliDir = null }) {
  if (String(cliCommand ?? '').trim()) return false;
  if (String(cliEntrypoint ?? '').trim()) return false;
  if (String(cliNodeEntrypoint ?? '').trim()) return false;
  if (isCliDirectExecutableCommand(cliBin)) return false;
  const entrypoint = String(distEntrypoint ?? '').trim();
  if (!entrypoint) return false;
  const entrypointPath = resolve(entrypoint);
  const cliBinDistPath = resolve(join(dirname(cliBin), '..', 'dist', 'index.mjs'));
  const activeDistPath = activeCliDir ? resolve(resolveActiveCliDistEntrypoint(activeCliDir)) : '';
  if (entrypointPath !== cliBinDistPath && (!activeDistPath || entrypointPath !== activeDistPath)) return false;
  return resolveGuardedLocalCliDistEntrypoint({ cliBin, distEntrypoint: entrypoint, activeCliDir }).ok;
}

function canonicalizePathForContainment(pathLike) {
  const resolvedPath = resolve(String(pathLike ?? ''));
  if (!resolvedPath) return '';

  let existingAncestor = resolvedPath;
  const missingSegments = [];
  while (true) {
    try {
      return resolve(realpathSync.native(existingAncestor), ...missingSegments.reverse());
    } catch {
      const parent = dirname(existingAncestor);
      if (parent === existingAncestor) return resolvedPath;
      missingSegments.push(basename(existingAncestor));
      existingAncestor = parent;
    }
  }
}

function isPathInsideDir(pathLike, dirLike) {
  const target = canonicalizePathForContainment(pathLike);
  const dir = canonicalizePathForContainment(dirLike);
  if (!target || !dir) return false;
  const rel = relative(dir, target);
  return isContainedRelativePath(rel);
}

function isPathLexicallyInsideDir(pathLike, dirLike) {
  const target = resolve(String(pathLike ?? ''));
  const dir = resolve(String(dirLike ?? ''));
  if (!target || !dir) return false;
  const rel = relative(dir, target);
  return isContainedRelativePath(rel);
}

function isContainedRelativePath(rel) {
  const driveRooted = /^[a-zA-Z]:[\\/]/.test(rel);
  return rel === '' || Boolean(rel && !rel.startsWith('..') && !isAbsolute(rel) && !driveRooted && !rel.startsWith('/') && !rel.startsWith('\\'));
}

function resolveActiveCliDirForDaemonLaunch(env = process.env) {
  const repoDir = String(env?.HAPPIER_STACK_REPO_DIR ?? '').trim();
  const cliRootDir = String(env?.HAPPIER_STACK_CLI_ROOT_DIR ?? '').trim();
  if (!repoDir && !cliRootDir) return null;
  try {
    const rootDir = getRootDir(import.meta.url);
    if (repoDir) return getComponentDir(rootDir, 'happier-cli', env);
    const monorepoRoot = coerceHappyMonorepoRootFromPath(cliRootDir);
    if (!monorepoRoot) return null;
    return getComponentDir(rootDir, 'happier-cli', {
      ...env,
      HAPPIER_STACK_REPO_DIR: monorepoRoot,
    });
  } catch {
    return null;
  }
}

export function resolveGuardedLocalCliDistEntrypoint({
  cliBin,
  distEntrypoint = null,
  activeCliDir = null,
} = {}) {
  const resolvedDistEntrypoint = String(distEntrypoint ?? resolveCliDistEntrypointFromBin(cliBin) ?? '').trim();
  if (!resolvedDistEntrypoint) {
    return { ok: false, distEntrypoint: null, reason: 'unknown_cli_bin' };
  }

  const activeDir = String(activeCliDir ?? '').trim();
  if (activeDir && !isPathInsideDir(resolvedDistEntrypoint, activeDir)) {
    return {
      ok: false,
      distEntrypoint: resolvedDistEntrypoint,
      reason: `outside_active_cli_dir:${resolvedDistEntrypoint}:${activeDir}`,
    };
  }

  return { ok: true, distEntrypoint: resolvedDistEntrypoint, reason: 'active_cli_dist' };
}

function resolveActiveCliDistEntrypoint(activeCliDir) {
  const activeDir = String(activeCliDir ?? '').trim();
  if (!activeDir) return null;
  return join(activeDir, 'dist', 'index.mjs');
}

export function resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir = null } = {}) {
  const guardedDist = resolveGuardedLocalCliDistEntrypoint({ cliBin, activeCliDir });
  const activeDist = resolveGuardedLocalCliDistEntrypoint({
    distEntrypoint: resolveActiveCliDistEntrypoint(activeCliDir),
    activeCliDir,
  });
  if (
    guardedDist.ok &&
    activeCliDir &&
    !isPathLexicallyInsideDir(guardedDist.distEntrypoint, activeCliDir) &&
    activeDist.ok
  ) {
    return {
      guardedDist,
      activeDist,
      resolvedDist: activeDist,
    };
  }
  return {
    guardedDist,
    activeDist: guardedDist.ok ? null : activeDist,
    resolvedDist: guardedDist.ok ? guardedDist : activeDist,
  };
}

function resolveCliDistOwnerDirForDaemonLaunch({ cliBin, distEntrypoint = '' } = {}) {
  const resolvedDistEntrypoint = String(distEntrypoint ?? '').trim();
  return resolvedDistEntrypoint
    ? dirname(dirname(resolvedDistEntrypoint))
    : join(dirname(cliBin), '..');
}

function formatCliDistUnavailableForDaemonStart({ distEntrypoint, reason = '' }) {
  const normalizedReason = String(reason ?? '').trim();
  const missingModule = normalizedReason.startsWith('incomplete:')
    ? normalizedReason.slice('incomplete:'.length)
    : '';
  const detail = missingModule
    ? `[local] Missing module referenced by dist entrypoint: ${missingModule}\n`
    : '';
  return (
    `[local] happier-cli dist entrypoint is missing or incomplete (${distEntrypoint}).\n` +
    `[local] Refusing to start/restart daemon because it would crash with MODULE_NOT_FOUND.\n` +
    detail +
    (normalizedReason.startsWith('outside_active_cli_dir:')
      ? `[local] The resolved dist entrypoint is outside the active stack repo/worktree.\n`
      : '') +
    `[local] Fix: rebuild happier-cli in the active checkout/worktree.\n` +
    (normalizedReason ? `[local] Detail: ${normalizedReason}\n` : '')
  );
}

async function waitForConcurrentCliDistBuild({
  cliDir,
  readIntegrity,
  timeoutMs = 30_000,
  pollIntervalMs = 100,
}) {
  const repoRoot = coerceHappyMonorepoRootFromPath(cliDir);
  const lockPath = repoRoot
    ? resolveCliDistBuildLockPath(repoRoot)
    : join(cliDir, '.dist.hstack-build.lock');
  if (!isCliDistBuildLockActive(lockPath)) {
    return null;
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt <= timeoutMs) {
    const integrity = readIntegrity();
    if (integrity.ok) {
      return integrity;
    }
    if (!isCliDistBuildLockActive(lockPath)) {
      break;
    }
    await delay(pollIntervalMs);
  }

  const finalIntegrity = readIntegrity();
  return finalIntegrity.ok ? finalIntegrity : null;
}

function hasExplicitServerContext({ serverUrl = '', env = process.env }) {
  return String(serverUrl ?? '').trim() !== '' || String(env?.HAPPIER_ACTIVE_SERVER_ID ?? '').trim() !== '';
}

async function persistStackDaemonMachineTransferEnv({ stackName, env = process.env } = {}) {
  const name = String(stackName ?? '').trim();
  if (!name) return { ok: false, changed: false, reason: 'missing_stack_name' };

  const { envPath } = resolveStackEnvPath(name, env);
  let existing = {};
  try {
    if (existsSync(envPath)) {
      existing = parseEnvToObject(readFileSync(envPath, 'utf-8'));
    }
  } catch {
    existing = {};
  }

  const updates = [];
  for (const key of STACK_DAEMON_MACHINE_TRANSFER_ENV_KEYS) {
    const rawValue = env?.[key];
    if (rawValue == null) continue;
    const value = String(rawValue).trim();
    if (!value) continue;
    if (String(existing?.[key] ?? '').trim() === value) continue;
    updates.push({ key, value });
  }

  if (!updates.length) {
    return { ok: true, changed: false, envPath, updatedKeys: [] };
  }

  await ensureEnvFileUpdated({ envPath, updates });
  return { ok: true, changed: true, envPath, updatedKeys: updates.map(({ key }) => key) };
}

export function checkDaemonState(cliHomeDir, options = {}) {
  const serverUrl = resolveServerUrlFromOptions(options);
  const env = resolveEnvFromOptions(options);
  const { statePath, lockPath } = resolvePreferredStackDaemonStatePaths({ cliHomeDir, serverUrl, env });
  const allowAnyRunningFallback = !hasExplicitServerContext({ serverUrl, env });

  const alive = isPidAlive;

  if (existsSync(statePath)) {
    try {
      const state = JSON.parse(readFileSync(statePath, 'utf-8'));
      const pid = Number(state?.pid);
      if (Number.isFinite(pid) && pid > 0) {
        if (alive(pid)) {
          return { status: 'running', pid };
        }
        const fallback = resolveFallbackRunningDaemon(cliHomeDir, allowAnyRunningFallback, alive);
        return fallback ?? { status: 'stale_state', pid };
      }
      return { status: 'bad_state', pid: null };
    } catch {
      return { status: 'bad_state', pid: null };
    }
  }

  if (existsSync(lockPath)) {
    try {
      const pid = parseDaemonLockSnapshot(readFileSync(lockPath, 'utf-8')).pid;
      if (Number.isFinite(pid) && pid > 0) {
        if (alive(pid)) {
          return { status: 'starting', pid };
        }
        const fallback = resolveFallbackRunningDaemon(cliHomeDir, allowAnyRunningFallback, alive);
        return fallback ?? { status: 'stale_lock', pid };
      }
      return { status: 'bad_lock', pid: null };
    } catch {
      return { status: 'bad_lock', pid: null };
    }
  }

  const fallback = resolveFallbackRunningDaemon(cliHomeDir, allowAnyRunningFallback, alive);
  if (fallback) {
    return fallback;
  }

  return { status: 'stopped', pid: null };
}

export async function checkDaemonStatePingAware(cliHomeDir, options = {}) {
  const state = checkDaemonState(cliHomeDir, options);
  if (state.status !== 'running') return state;

  const serverUrl = resolveServerUrlFromOptions(options);
  const env = resolveEnvFromOptions(options);
  const ping = await pingDaemon({
    cliHomeDir,
    serverUrl,
    env,
    stackName: options?.stackName ?? null,
    ...(options.pingTimeoutMs != null ? { timeoutMs: options.pingTimeoutMs } : {}),
  });
  if (ping.ok === true) {
    return {
      status: 'running',
      pid: Number(ping.pid) || state.pid,
      processInstanceFingerprint: ping.processInstanceFingerprint ?? null,
      distClosureFingerprint: ping.distClosureFingerprint ?? null,
      runtimeEntrypoint: ping.state?.startedWithRuntimeEntrypoint ?? null,
      sourceRuntimeReloadRequired: ping.state?.sourceRuntimeReloadRequired ?? null,
      startupSource: ping.state?.startupSource ?? null,
      workObserved: ping.workObserved,
    };
  }
  return {
    status: 'unreachable',
    pid: Number(ping.pid) || state.pid,
    reason: String(ping.reason ?? 'ping_failed'),
  };
}

function resolveFallbackRunningDaemon(cliHomeDir, allowAnyRunningFallback, alive) {
  if (!allowAnyRunningFallback) {
    return null;
  }
  return findRunningDaemonStateInHome(cliHomeDir, alive);
}

export function resolveDaemonDistRestartReason({
  distEntrypoint = '',
  distClosure = null,
  runtimeStatePath = '',
  observedDaemonDistFingerprint = undefined,
  runtimeBacked = false,
  cliHomeDir,
  serverUrl = '',
  env = process.env,
}) {
  const entrypoint = String(distEntrypoint ?? '').trim();
  if (!entrypoint || !distClosure?.ok || !distClosure?.fingerprint) {
    return null;
  }
  const admittedFingerprint = String(distClosure.fingerprint).trim().toLowerCase();
  const observedFingerprint = String(observedDaemonDistFingerprint ?? '').trim().toLowerCase();
  if (runtimeBacked === true) {
    if (!/^[a-f0-9]{16}$/.test(observedFingerprint)) {
      return `runtime-backed daemon is missing a valid authenticated dist closure fingerprint (${entrypoint})`;
    }
    return observedFingerprint === admittedFingerprint
      ? null
      : `runtime-backed daemon reports a different authenticated dist closure fingerprint (${entrypoint})`;
  }
  try {
    const runtimeState = JSON.parse(readFileSync(runtimeStatePath, 'utf-8'));
    const recordedFingerprint = String(runtimeState?.daemon?.distClosureFingerprint ?? '').trim();
    if (recordedFingerprint && recordedFingerprint !== distClosure.fingerprint) {
      return `source dist closure fingerprint changed after daemon start (${entrypoint})`;
    }
  } catch {
    // Older runtime state files do not record a dist fingerprint.
  }
  return null;
}

export function assertFinalSourceDaemonDistAdmission({
  admittedDistClosureFingerprint = null,
  finalFingerprint = null,
} = {}) {
  const explicitFingerprint = String(admittedDistClosureFingerprint ?? '').trim().toLowerCase();
  const observedFinalFingerprint = String(finalFingerprint ?? '').trim().toLowerCase();
  if (
    explicitFingerprint
    && (
      !/^[a-f0-9]{16}$/.test(explicitFingerprint)
      || observedFinalFingerprint !== explicitFingerprint
    )
  ) {
    const error = new Error(
      '[local] happier-cli dist changed after source generation admission; refusing to launch a different generation.',
    );
    error.code = 'ECLIDISTSTALECOLDSTART';
    throw error;
  }
  return /^[a-f0-9]{16}$/.test(observedFinalFingerprint)
    ? observedFinalFingerprint
    : null;
}

function findRunningDaemonStateInHome(cliHomeDir, alive) {
  try {
    const serversDir = join(cliHomeDir, 'servers');
    const entries = readdirSync(serversDir, { withFileTypes: true }).filter((ent) => ent.isDirectory());
    const matches = [];
    for (const entry of entries) {
      const statePath = join(serversDir, entry.name, 'daemon.state.json');
      if (!existsSync(statePath)) continue;
      let state;
      try {
        state = JSON.parse(readFileSync(statePath, 'utf-8'));
      } catch {
        continue;
      }
      const pid = Number(state?.pid);
      if (!Number.isFinite(pid) || pid <= 0) continue;
      if (!alive(pid)) continue;
      matches.push({ status: 'running', pid });
    }
    if (matches.length === 1) return matches[0];
    if (matches.length > 1 && process.env.DEBUG) {
      const pids = matches.map((m) => m.pid).join(', ');
      console.warn(`[daemon] multiple running daemons detected for ${cliHomeDir} (pids: ${pids}); reporting stopped`);
    }
    return null;
  } catch {
    return null;
  }
}

export function isDaemonRunning(cliHomeDir, options = {}) {
  const s = checkDaemonState(cliHomeDir, options);
  return s.status === 'running' || s.status === 'starting';
}

const parseNonNegativeInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};

export { DEFAULT_STACK_DAEMON_START_VERIFY_TIMEOUT_MS };

export function resolveStackDaemonStartVerifyTimeoutMs(env = process.env) {
  return parseNonNegativeInt(
    env?.HAPPIER_STACK_DAEMON_START_VERIFY_TIMEOUT_MS,
    DEFAULT_STACK_DAEMON_START_VERIFY_TIMEOUT_MS,
  );
}

// A live PID, a live startup lock, or a live PID whose control endpoint does not answer.
const LIVE_DAEMON_STATUSES = new Set(['running', 'starting', 'unreachable']);

export function shouldContinueDaemonStartVerification({ state, startWrapperAlive = false } = {}) {
  return startWrapperAlive || LIVE_DAEMON_STATUSES.has(state?.status);
}

export function resolveAttendedStartupTimeoutMs({ isTui, timeoutMs } = {}) {
  return isTui === true ? Number.POSITIVE_INFINITY : timeoutMs;
}

async function readDaemonPsEnv(pid) {
  const n = Number(pid);
  if (!Number.isFinite(n) || n <= 1) return null;
  if (process.platform === 'win32') return null;
  try {
    const out = await runCapture('ps', ['eww', '-p', String(n)]);
    const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
    // Usually: header + one line.
    return lines.length >= 2 ? lines[1] : lines[0] ?? null;
  } catch {
    return null;
  }
}

export function matchDaemonEnvLine({ line, cliHomeDir, internalServerUrl, publicServerUrl }) {
  const raw = String(line ?? '');
  if (!raw) return null;
  const home = String(cliHomeDir ?? '').trim();
  const server = String(internalServerUrl ?? '').trim();
  const web = String(publicServerUrl ?? '').trim();
  const backgroundServiceOwned = raw.includes('HAPPIER_DAEMON_STARTUP_SOURCE=background-service');
  const readEnvValue = (key) => {
    const prefix = `${key}=`;
    const token = raw.split(/\s+/u).find((part) => part.startsWith(prefix));
    return token ? token.slice(prefix.length) : null;
  };
  const daemonServerUrl = readEnvValue('HAPPIER_SERVER_URL');
  const daemonWebappUrl = readEnvValue('HAPPIER_WEBAPP_URL');
  const urlsHaveSameIdentity = (actual, expected) => {
    try {
      return createServerUrlComparableKey(actual) === createServerUrlComparableKey(expected);
    } catch {
      return false;
    }
  };

  // Must be for the same stack home dir.
  if (home && !raw.includes(`HAPPIER_HOME_DIR=${home}`)) {
    return { matches: false, reason: 'home', key: 'HAPPIER_HOME_DIR', expected: home };
  }
  // If we have a desired server URL, require it (prevents ephemeral port mismatches).
  if (
    server
    && (!backgroundServiceOwned || daemonServerUrl !== null)
    && (daemonServerUrl === null || !urlsHaveSameIdentity(daemonServerUrl, server))
  ) {
    return { matches: false, reason: 'server', key: 'HAPPIER_SERVER_URL', expected: server };
  }
  // Public URL mismatch is less fatal, but prefer it stable too when provided.
  if (
    web
    && (!backgroundServiceOwned || daemonWebappUrl !== null)
    && (daemonWebappUrl === null || !urlsHaveSameIdentity(daemonWebappUrl, web))
  ) {
    return { matches: false, reason: 'webapp', key: 'HAPPIER_WEBAPP_URL', expected: web };
  }
  return { matches: true };
}

async function readDaemonEnvMatch({ pid, cliHomeDir, internalServerUrl, publicServerUrl }) {
  const line = await readDaemonPsEnv(pid);
  if (!line) return null; // unknown
  return matchDaemonEnvLine({ line, cliHomeDir, internalServerUrl, publicServerUrl });
}

async function daemonEnvMatches({ pid, cliHomeDir, internalServerUrl, publicServerUrl }) {
  const match = await readDaemonEnvMatch({ pid, cliHomeDir, internalServerUrl, publicServerUrl });
  return match ? match.matches === true : null;
}

async function prepareDaemonStartAttemptLog(cliHomeDir) {
  const path = join(cliHomeDir, 'logs', `${Date.now()}-pid-${process.pid}-daemon-start-attempt.log`);
  await mkdir(dirname(path), { recursive: true }).catch(() => {});
  return path;
}

function listDaemonLogPaths(homeDir) {
  try {
    const logsDir = join(homeDir, 'logs');
    return readdirSync(logsDir)
      .filter((file) => file.endsWith('-daemon.log'))
      .sort()
      .map((file) => join(logsDir, file));
  } catch {
    return [];
  }
}

function getLatestDaemonLogPath(homeDir, excludedLogPaths = new Set()) {
  const currentAttemptLogPaths = listDaemonLogPaths(homeDir)
    .filter((logPath) => !excludedLogPaths.has(logPath));
  return currentAttemptLogPaths[currentAttemptLogPaths.length - 1] ?? null;
}

function resolveJavaScriptRuntimeForStackDaemon({ env = process.env } = {}) {
  const runtimeName = String(process.release?.name ?? '').trim().toLowerCase();
  return resolveJavaScriptRuntimeCommand({
    isBunRuntime: runtimeName === 'bun',
    processEnv: env,
    currentExecPath: process.execPath,
  });
}

function isJavaScriptEntrypoint(command) {
  return /\.(?:cjs|js|mjs)$/i.test(String(command ?? '').trim());
}

function looksLikeFilesystemCommandPath(command) {
  const value = String(command ?? '').trim();
  if (!value) return false;
  return value.includes('/') || value.includes('\\') || value.startsWith('.');
}

function resolveExplicitRuntimeLaunchValidation({ cliEntrypoint = '', cliNodeEntrypoint = '', cliCommand = '' }) {
  const explicitCommand = String(cliCommand ?? '').trim();
  if (explicitCommand) {
    if (!looksLikeFilesystemCommandPath(explicitCommand) || existsSync(explicitCommand)) {
      return { ok: true, source: 'command', path: explicitCommand };
    }
    return {
      ok: false,
      source: 'command',
      path: explicitCommand,
      reason: `missing_runtime_launch_path:${explicitCommand}`,
    };
  }
  const explicitNodeEntrypoint = String(cliNodeEntrypoint ?? '').trim();
  if (explicitNodeEntrypoint && existsSync(explicitNodeEntrypoint)) {
    return { ok: true, source: 'node-entrypoint', path: explicitNodeEntrypoint };
  }

  const explicitEntrypoint = String(cliEntrypoint ?? '').trim();
  if (explicitEntrypoint && existsSync(explicitEntrypoint)) {
    return { ok: true, source: 'entrypoint', path: explicitEntrypoint };
  }

  const missingPath =
    explicitNodeEntrypoint
    || explicitEntrypoint
    || '';

  if (!missingPath) {
    return { ok: true, source: null, path: '' };
  }

  return {
    ok: false,
    source:
      explicitNodeEntrypoint
        ? 'node-entrypoint'
        : 'entrypoint',
    path: missingPath,
    reason: `missing_runtime_launch_path:${missingPath}`,
  };
}

export function resolveDaemonCommandSpec({
  cliBin,
  cliEntrypoint = '',
  cliNodeEntrypoint = '',
  cliCommand = '',
  cliCommandArgs = [],
  env = process.env,
  activeCliDir = resolveActiveCliDirForDaemonLaunch(env),
}) {
  const javaScriptRuntime = resolveJavaScriptRuntimeForStackDaemon({ env });
  // The admitted command owns execution. A runtime snapshot's separate Node
  // entrypoint supplies dist-closure inspection, not a replacement launcher.
  const explicitCommand = String(cliCommand ?? '').trim();
  const explicitEntrypoint = String(cliEntrypoint ?? '').trim();
  if (explicitCommand) {
    if (isJavaScriptEntrypoint(explicitCommand) && javaScriptRuntime) {
      return {
        command: javaScriptRuntime,
        argsPrefix: ['--no-warnings', '--no-deprecation', explicitCommand, ...Array.isArray(cliCommandArgs) ? cliCommandArgs.map((value) => String(value)) : []],
        entrypoint: explicitCommand,
      };
    }
    return {
      command: explicitCommand,
      argsPrefix: Array.isArray(cliCommandArgs) ? cliCommandArgs.map((value) => String(value)) : [],
      entrypoint: explicitCommand === process.execPath ? explicitEntrypoint : explicitCommand,
    };
  }
  const explicitNodeEntrypoint = String(cliNodeEntrypoint ?? '').trim();
  if (explicitNodeEntrypoint && javaScriptRuntime && existsSync(explicitNodeEntrypoint)) {
    return {
      command: javaScriptRuntime,
      // Source entries (revision trees, direct checkouts) load only through their source loader.
      argsPrefix: ['--no-warnings', '--no-deprecation', ...resolveSourceRevisionCliRuntimeFlags(explicitNodeEntrypoint),
        explicitNodeEntrypoint],
      entrypoint: explicitNodeEntrypoint,
    };
  }
  if (explicitEntrypoint && javaScriptRuntime) {
    return {
      command: javaScriptRuntime,
      argsPrefix: ['--no-warnings', '--no-deprecation', ...resolveSourceRevisionCliRuntimeFlags(explicitEntrypoint),
        explicitEntrypoint],
      entrypoint: explicitEntrypoint,
    };
  }
  if (isCliDirectExecutableCommand(cliBin)) {
    return {
      command: cliBin,
      argsPrefix: [],
      entrypoint: cliBin,
    };
  }
  const { guardedDist, activeDist, resolvedDist } = resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir });
  const distEntrypoint = resolvedDist?.ok ? resolvedDist.distEntrypoint : null;
  if (distEntrypoint && existsSync(distEntrypoint) && javaScriptRuntime) {
    // Prefer launching the daemon via dist entrypoint directly.
    // This avoids coupling stack daemon lifecycle to the dev-only bin wrapper (which may perform
    // extra preflight checks or rely on package.json subpath resolution).
    return {
      command: javaScriptRuntime,
      argsPrefix: ['--no-warnings', '--no-deprecation', distEntrypoint],
      entrypoint: distEntrypoint,
    };
  }
  if (!guardedDist.ok && activeCliDir) {
    const reason = activeDist?.reason?.startsWith('outside_active_cli_dir:')
      ? activeDist.reason
      : guardedDist.reason;
    throw new Error(formatCliDistUnavailableForDaemonStart({
      distEntrypoint: activeDist?.distEntrypoint ?? guardedDist.distEntrypoint,
      reason,
    }));
  }
  return {
    command: process.execPath,
    argsPrefix: [cliBin],
    entrypoint: cliBin,
  };
}

export async function ensureHappierCliDistExists(
  {
    cliBin,
    cliEntrypoint = '',
    cliNodeEntrypoint = '',
    cliCommand = '',
    admittedDistClosureFingerprint = null,
    env = process.env,
  },
  {
    ensureCliBuiltImpl = ensureCliBuilt,
    probeCliDistRuntimeImportImpl = probeCliDistRuntimeImport,
    readCliWorkspaceRuntimeIdentityImpl = readCliNodeWorkspaceRuntimeIdentityAsync,
  } = {},
) {
  const explicitRuntimeLaunch = resolveExplicitRuntimeLaunchValidation({ cliEntrypoint, cliNodeEntrypoint, cliCommand });
  if (!explicitRuntimeLaunch.ok) {
    return { ok: false, distEntrypoint: explicitRuntimeLaunch.path, built: false, reason: explicitRuntimeLaunch.reason };
  }
  if (String(cliCommand ?? '').trim()) {
    return { ok: true, distEntrypoint: cliCommand, built: false, reason: 'runtime-command' };
  }
  if (String(cliEntrypoint ?? '').trim()) {
    return { ok: true, distEntrypoint: cliEntrypoint, built: false, reason: 'runtime-entrypoint' };
  }
  if (isCliDirectExecutableCommand(cliBin)) {
    return { ok: true, distEntrypoint: cliBin, built: false, reason: 'direct-cli-command' };
  }
  const activeCliDir = resolveActiveCliDirForDaemonLaunch(env);
  const { guardedDist, activeDist, resolvedDist } = resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir });
  if (!resolvedDist?.ok) {
    const reason = activeDist?.reason?.startsWith('outside_active_cli_dir:')
      ? activeDist.reason
      : guardedDist.reason;
    return {
      ok: false,
      distEntrypoint: activeDist?.distEntrypoint ?? guardedDist.distEntrypoint,
      built: false,
      reason,
    };
  }
  const distEntrypoint = resolvedDist.distEntrypoint;
  const cliDir = resolveCliDistOwnerDirForDaemonLaunch({ cliBin, distEntrypoint });
  const sourceRepoRoot = coerceHappyMonorepoRootFromPath(cliDir);
  const buildCli =
    (env.HAPPIER_STACK_CLI_BUILD ?? process.env.HAPPIER_STACK_CLI_BUILD ?? '1').toString().trim() !== '0';

  const readIntegrity = () => readCliDistIntegrity(distEntrypoint);
  const readWorkspaceRuntimeReadiness = () => readSourceCliWorkspaceRuntimeReadiness({
    distEntrypoint,
    repoRoot: sourceRepoRoot,
    readCliWorkspaceRuntimeIdentityImpl,
  });

  if (activeCliDir) {
    const admittedFingerprint = String(admittedDistClosureFingerprint ?? '').trim().toLowerCase();
    if (admittedFingerprint) {
      const integrity = readIntegrity();
      const exactAdmission =
        /^[a-f0-9]{16}$/.test(admittedFingerprint)
        && integrity.ok === true
        && integrity.fingerprint === admittedFingerprint;
      return {
        ok: integrity.ok,
        current: exactAdmission,
        generationAdmissionRequired: true,
        distEntrypoint,
        built: false,
        reason: exactAdmission
          ? 'admitted-dist-closure'
          : `admitted_dist_mismatch:${integrity.reason ?? 'unknown'}`,
      };
    }
    const priorIntegrity = readIntegrity();
    const priorReleaseBackupIntegrity = priorIntegrity.ok
      ? null
      : readCliDistIntegrity(join(cliDir, '.dist.hstack-backup', 'index.mjs'));
    const priorFallbackIntegrity = priorIntegrity.ok
      ? priorIntegrity
      : priorReleaseBackupIntegrity;
    let buildResult = null;
    let buildError = null;
    try {
      buildResult = await ensureCliBuiltImpl(cliDir, { buildCli, env });
    } catch (error) {
      buildError = error;
    }
    let integrity = readIntegrity();
    if (!buildCli && !integrity.ok) {
      try {
        buildResult = await ensureCliBuiltImpl(cliDir, { buildCli: true, env });
        buildError = null;
      } catch (error) {
        buildError = error;
      }
      integrity = readIntegrity();
    }
    const workspaceRuntimeReadiness = await readWorkspaceRuntimeReadiness();
    const workspaceRuntimeCurrent = workspaceRuntimeReadiness.current === true;
    const current = buildResult?.current === true && workspaceRuntimeCurrent;
    const reason = buildError
      ? `build_failed:${String(buildError?.message ?? buildError)}`
      : workspaceRuntimeCurrent
        ? String(buildResult?.reason ?? integrity.reason ?? 'unknown')
        : workspaceRuntimeReadiness.reason;
    let degraded = false;
    let fallbackFingerprint = null;
    let fallbackRejectedReason = null;
    if (buildError) {
      if (!workspaceRuntimeCurrent) {
        fallbackRejectedReason = workspaceRuntimeReadiness.reason;
      } else if (priorFallbackIntegrity?.ok !== true) {
        fallbackRejectedReason = 'no_usable_prior_dist';
      } else if (integrity.ok !== true) {
        fallbackRejectedReason = 'dist_invalid_after_failed_build';
      } else if (integrity.fingerprint !== priorFallbackIntegrity.fingerprint) {
        fallbackRejectedReason = 'dist_identity_changed_during_failed_build';
      } else {
        try {
          await probeCliDistRuntimeImportImpl(distEntrypoint, {
            cwd: cliDir,
            env,
            timeoutMs: resolveStackDaemonStartVerifyTimeoutMs(env),
          });
          degraded = true;
          fallbackFingerprint = integrity.fingerprint;
        } catch (error) {
          fallbackRejectedReason = `runtime_probe_failed:${String(error?.message ?? error)}`;
        }
      }
    } else if (!current && integrity.ok === true && workspaceRuntimeCurrent) {
      if (buildResult?.built === true) {
        // ensureCliBuilt only reports a successful build after validating the atomically
        // published daemon command closure. Later edits affect freshness, not runnability.
        degraded = true;
        fallbackFingerprint = integrity.fingerprint;
      } else {
        try {
          await probeCliDistRuntimeImportImpl(distEntrypoint, {
            cwd: cliDir,
            env,
            timeoutMs: resolveStackDaemonStartVerifyTimeoutMs(env),
          });
          degraded = true;
          fallbackFingerprint = integrity.fingerprint;
        } catch (error) {
          fallbackRejectedReason = `runtime_probe_failed:${String(error?.message ?? error)}`;
        }
      }
    }
    return {
      ok: integrity.ok && workspaceRuntimeCurrent,
      current: integrity.ok && current,
      degraded,
      fallbackFingerprint,
      fallbackRejectedReason,
      generationAdmissionRequired: true,
      distEntrypoint,
      built: Boolean(buildResult?.built),
      reason,
    };
  }

  // Fast path: if dist exists and import graph is complete, never trigger rebuild here.
  // Rebuilding inside daemon restart can race with live restarts and transiently remove dist/.
  const before = readIntegrity();
  if (before.ok) {
    return { ok: true, current: true, distEntrypoint, built: false, reason: before.reason };
  }

  const concurrentBuildReady = await waitForConcurrentCliDistBuild({
    cliDir,
    readIntegrity,
  });
  if (concurrentBuildReady?.ok) {
    return {
      ok: true,
      current: true,
      distEntrypoint,
      built: false,
      reason: concurrentBuildReady.reason,
    };
  }

  // Try to recover automatically: missing dist is a common first-run worktree issue.
  // Build in-place using the checkout that owns the resolved dist entrypoint.
  if (!buildCli) {
    return { ok: false, distEntrypoint, built: false, reason: before.reason };
  }

  let buildRes = null;
  try {
    // In auto mode, ensureCliBuilt() is a fast no-op when nothing changed.
    buildRes = await ensureCliBuiltImpl(cliDir, { buildCli: true, env });
    if (buildRes?.built) {
      // eslint-disable-next-line no-console
      console.warn(`[local] happier-cli: rebuilt (${cliDir})`);
    }
  } catch (e) {
    return { ok: false, distEntrypoint, built: false, reason: String(e?.message ?? e) };
  }

  const after = readIntegrity();
  if (after.ok) {
    return {
      ok: true,
      current: true,
      distEntrypoint,
      built: Boolean(buildRes?.built),
      reason: buildRes?.built ? (buildRes.reason ?? 'rebuilt') : 'exists',
    };
  }
  return {
    ok: false,
    distEntrypoint,
    built: Boolean(buildRes?.built),
    reason: after.reason,
  };
}

function excerptIndicatesMissingAuth(excerpt) {
  if (!excerpt) return false;
  return (
    excerpt.includes('[AUTH] No credentials found') ||
    excerpt.includes('No credentials found, starting authentication flow')
  );
}

function excerptIndicatesInvalidAuth(excerpt) {
  if (!excerpt) return false;
  return (
    excerpt.includes('Auth failed - invalid token') ||
    excerpt.includes('Request failed with status code 401') ||
    excerpt.includes('"status":401') ||
    excerpt.includes('[DAEMON RUN][FATAL]') && excerpt.includes('status code 401')
  );
}

function excerptIndicatesInstalledServiceConflict(excerpt) {
  if (!excerpt) return false;
  return (
    excerpt.includes('A background service is already installed for this relay.') ||
    excerpt.includes('The current relay owner is managed by a background service.') ||
    excerpt.includes('Use `happier service start` to start the installed background service instead of starting a new relay runtime.') ||
    excerpt.includes('Use `happier service stop` instead of `happier daemon stop`.') ||
    excerpt.includes('If you want to start a manual relay runtime')
  );
}

function extractFirstDaemonStartNoticeLine(excerpt) {
  const lines = String(excerpt ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[daemon\]\s*/, '').trim())
    .filter(Boolean);
  return lines[0] ?? null;
}

function extractInstalledServiceConflictGuidance(excerpt) {
  if (!excerptIndicatesInstalledServiceConflict(excerpt)) {
    return null;
  }

  const guidanceLines = String(excerpt ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[daemon\]\s*/, '').trim())
    .filter((line) =>
      line === 'A background service is already installed for this relay.' ||
      line === 'The current relay owner is managed by a background service.' ||
      line === 'Use `happier service start` to start the installed background service instead of starting a new relay runtime.' ||
      line === 'Use `happier service stop` instead of `happier daemon stop`.' ||
      line === 'If you want to start a manual relay runtime, stop or replace the installed background service first.'
    );

  if (guidanceLines.length === 0) {
    return null;
  }

  return guidanceLines.join('\n');
}

function parseInstalledServiceConflictOwner(excerpt) {
  const candidateLine = String(excerpt ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\[daemon\]\s*/, '').trim())
    .find((line) => line.includes(' — ') && line.includes('(') && line.includes(')'));

  if (!candidateLine) {
    return null;
  }

  const match = candidateLine.match(/^(.+?)\s+\((.+?)\)\s+—\s+(.+)$/);
  if (!match) {
    return null;
  }

  return {
    label: match[1]?.trim() || '',
    descriptor: match[2]?.trim() || '',
    definitionPath: match[3]?.trim() || '',
  };
}

function resolveInstalledServiceConflictRepairHint(excerpt) {
  const owner = parseInstalledServiceConflictOwner(excerpt);
  const definitionPath = owner?.definitionPath?.trim();
  if (!definitionPath || existsSync(definitionPath)) {
    return null;
  }

  const definitionKind = process.platform === 'darwin'
    ? 'LaunchAgent plist'
    : process.platform === 'linux'
      ? 'systemd user unit'
      : 'service definition';

  return (
    `Installed background service ${definitionKind} is missing at ${definitionPath}.\n` +
    'Run `hstack service repair --yes` to restore it before retrying source-dev startup.'
  );
}

async function resolveInstalledServiceConflictMaterializationHint(excerpt, { env = process.env } = {}) {
  const owner = parseInstalledServiceConflictOwner(excerpt);
  const label = owner?.label?.trim();
  const definitionPath = owner?.definitionPath?.trim();
  if (!label || !definitionPath || !existsSync(definitionPath)) {
    return null;
  }

  if (process.platform === 'darwin') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (uid == null) {
      return null;
    }

    const launchctlTarget = `gui/${uid}/${label}`;
    try {
      await runCapture('launchctl', ['print', launchctlTarget], { env });
      return null;
    } catch (error) {
      const out = String(error?.out ?? '');
      const err = String(error?.err ?? '');
      const combined = `${out}\n${err}`.trim();
      if (!/could not find service/i.test(combined)) {
        return null;
      }

      return (
        `Installed background service LaunchAgent plist exists on disk at ${definitionPath}, ` +
        `but launchd does not currently know label ${label}.\n` +
        'This points to external launchd/service state rather than a new source-dev code regression.\n' +
        'Minimal external next step: run `hstack service repair --yes` (or re-bootstrap the LaunchAgent) before retrying source-dev startup.'
      );
    }
  }

  return null;
}

async function tryStartInstalledBackgroundServiceFromConflict({
  excerpt,
  env = process.env,
}) {
  const owner = parseInstalledServiceConflictOwner(excerpt);
  if (!owner?.label) {
    return false;
  }

  if (process.platform === 'darwin') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (uid == null) {
      return false;
    }
    const launchctlDomain = `gui/${uid}`;

    try {
      await run('launchctl', ['kickstart', '-k', `${launchctlDomain}/${owner.label}`], { env });
      return true;
    } catch {
      try {
        await run('launchctl', ['start', owner.label], { env });
        return true;
      } catch {
        return false;
      }
    }
  }

  if (process.platform === 'linux') {
    const unitName = owner.definitionPath ? owner.definitionPath.split('/').pop() : '';
    if (!unitName) {
      return false;
    }
    try {
      await run('systemctl', ['--user', 'start', unitName], { env });
      return true;
    } catch {
      return false;
    }
  }

  if (process.platform === 'win32') {
    try {
      await run('schtasks', ['/Run', '/TN', `Happier\\${owner.label}`], { env });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

function allowDaemonWaitForAuthWithoutTty() {
  const raw = (process.env.HAPPIER_STACK_DAEMON_WAIT_FOR_AUTH ?? '').toString().trim().toLowerCase();
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'y';
}

function authLoginHint({ stackName, cliIdentity }) {
  const id = (cliIdentity ?? '').toString().trim();
  const suffix = id && id !== 'default' ? ` --identity=${id} --no-open` : '';
  return stackName === 'main' ? `hstack auth login${suffix}` : `hstack stack auth ${stackName} login${suffix}`;
}

function authCopyFromSeedHint({ stackName, cliIdentity, env = process.env }) {
  if (stackName === 'main') return null;
  // For multi-identity daemons, copying credentials defeats the purpose (multiple accounts).
  const id = (cliIdentity ?? '').toString().trim();
  if (id && id !== 'default') return null;
  const requestedSeed = resolveAuthSeedFromEnv(env);
  const { seed } = resolveReusableAuthSeedSource({
    env,
    requestedSeed,
    excludeStackNames: [stackName],
  });
  if (!seed) return null;
  return `hstack stack auth ${stackName} copy-from ${seed}`;
}

export function resolveDevTargetControllerReauthHint({
  stackName,
  cliIdentity,
  cliHomeDir,
  internalServerUrl,
  env = process.env,
}) {
  if (String(env.HAPPIER_DEV_TARGET_EXECUTION ?? '').trim() !== '1') return null;
  const identity = String(cliIdentity ?? '').trim();
  if (identity && identity !== 'default') return null;

  const requestedSeed = resolveAuthSeedFromEnv(env);
  const { seed } = resolveReusableAuthSeedSource({
    env,
    requestedSeed,
    excludeStackNames: [stackName],
  });
  if (!seed) return null;

  const seedCliHomeDir = resolveStackCliHomeDirFromStackEnv({ stackName: seed, env });
  const seedScopedEnv = applyStackActiveServerScopeEnv({
    env: { ...env },
    stackName: seed,
    cliIdentity: 'default',
  });
  const seedCredentialPath =
    findExistingStackCredentialPath({
      cliHomeDir: seedCliHomeDir,
      serverUrl: internalServerUrl,
      env: seedScopedEnv,
    }) ?? findAnyCredentialPathInCliHome({ cliHomeDir: seedCliHomeDir });
  const targetCredentialPath =
    findExistingStackCredentialPath({ cliHomeDir, serverUrl: internalServerUrl, env }) ??
    findAnyCredentialPathInCliHome({ cliHomeDir });
  const seedToken = readAuthTokenFromCredentialFile(seedCredentialPath);
  const targetToken = readAuthTokenFromCredentialFile(targetCredentialPath);
  if (!seedToken || seedToken !== targetToken) return null;

  return `${authLoginHint({ stackName: seed, cliIdentity: 'default' })} --force`;
}

function logInvalidDaemonCredentialsGuidance({
  stackName,
  cliIdentity,
  cliHomeDir,
  internalServerUrl,
  env = process.env,
  skippedReason = null,
  staleSeed = null,
}) {
  const controllerReauthHint = resolveDevTargetControllerReauthHint({
    stackName,
    cliIdentity,
    cliHomeDir,
    internalServerUrl,
    env,
  });
  if (controllerReauthHint) {
    console.error(
      `[local] daemon credentials were rejected by the server (401).\n` +
        `[local] This derived dev-target already has the controller stack's credential, so copying it again cannot recover authentication.\n` +
        `[local] On the controller, re-authenticate the source stack:\n` +
        `- ${controllerReauthHint}`
    );
    return;
  }
  const copyHint = authCopyFromSeedHint({ stackName, cliIdentity, env });
  if (staleSeed) {
    console.error(
      `[local] auth re-seed source "${staleSeed}" appears stale (still 401).\n` +
        `[local] Auto fallback to another auth source is disabled.\n` +
        `[local] Fix:\n` +
        (copyHint ? `- ${copyHint} --force\n` : '') +
        `- ${authLoginHint({ stackName, cliIdentity })}`
    );
    return;
  }

  if (!skippedReason) {
    console.error(
      `[local] daemon credentials were rejected by the server (401).\n` +
        `[local] Fix:\n` +
        (copyHint ? `- ${copyHint}\n` : '') +
        `- ${authLoginHint({ stackName, cliIdentity })}`
    );
    return;
  }

  const guardedSkip =
    skippedReason === 'different-account' || skippedReason === 'different-token';
  console.error(
    `[local] daemon credentials were rejected by the server (401).\n` +
      (guardedSkip
        ? `[local] Auto re-seed was skipped to avoid overwriting credentials that do not match the configured seed (${skippedReason}).\n`
        : `[local] Auto re-seed was skipped (${skippedReason}).\n`) +
      `[local] Fix:\n` +
      (guardedSkip ? '' : copyHint ? `- ${copyHint} --force\n` : '') +
      (guardedSkip && copyHint ? `- ${copyHint} --force  # only if you explicitly want to replace this stack auth\n` : '') +
      `- ${authLoginHint({ stackName, cliIdentity })}`
  );
}

async function maybeAutoReseedInvalidAuth({
  stackName,
  cliHomeDir,
  internalServerUrl,
  env = process.env,
  quiet = false,
}) {
  if (stackName === 'main') return { ok: false, skipped: true, reason: 'main' };
  const isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const enabled = resolveAutoCopyFromMainEnabled({ env, stackName, isInteractive });
  if (!enabled) return { ok: false, skipped: true, reason: 'disabled' };

  const requestedSeed = resolveAuthSeedFromEnv(env);
  const seedResolution = resolveReusableAuthSeedSource({
    env,
    requestedSeed,
    excludeStackNames: [stackName],
  });
  const seedCandidates = resolveReusableAuthSeedCandidates({
    env,
    requestedSeed,
    excludeStackNames: [stackName],
  });
  if (!seedCandidates.length) {
    return { ok: false, skipped: true, reason: seedResolution.reason, seed: requestedSeed || null };
  }
  const allowAccountSwitch =
    (env.HAPPIER_STACK_AUTO_AUTH_RESEED_ALLOW_ACCOUNT_SWITCH ?? '').toString().trim() === '1';
  let lastReason = seedResolution.reason;

  for (const seed of seedCandidates) {
    const guard = shouldSkipAutoReseedForDifferentAccount({
      stackName,
      seed,
      cliHomeDir,
      internalServerUrl,
      env,
    });
    if (guard.skip && !allowAccountSwitch) {
      lastReason = guard.reason;
      continue;
    }

    const seedCliHomeDir = resolveStackCliHomeDirFromStackEnv({ stackName: seed, env });
    const seedScopedEnv = applyStackActiveServerScopeEnv({
      env: { ...env },
      stackName: seed,
      cliIdentity: 'default',
    });
    const seedCredentialPath =
      findExistingStackCredentialPath({ cliHomeDir: seedCliHomeDir, serverUrl: internalServerUrl, env: seedScopedEnv }) ??
      findAnyCredentialPathInCliHome({ cliHomeDir: seedCliHomeDir });
    const seedToken = seedCredentialPath ? readAuthTokenFromCredentialFile(seedCredentialPath) : null;
    const seedValidation = await validateBearerTokenAgainstServer({ internalServerUrl, token: seedToken });
    if (!seedValidation.checked || seedValidation.valid !== true) {
      lastReason = seedValidation.code;
      continue;
    }

    if (!quiet) {
      console.log(`[local] auth: invalid token detected; re-seeding ${stackName} from ${seed}...`);
    }
    const rootDir = getRootDir(import.meta.url);

    // Use stack-scoped auth copy so env/database resolution is correct for the target stack.
    await run(
      process.execPath,
      [join(rootDir, 'scripts', 'stack.mjs'), 'auth', stackName, '--', 'copy-from', seed, '--force', '--offline-ok', '--no-secret'],
      {
        cwd: rootDir,
        env,
      }
    );
    return { ok: true, skipped: false, seed };
  }

  return { ok: false, skipped: true, reason: lastReason ?? seedResolution.reason, seed: seedCandidates[0] ?? (requestedSeed || null) };
}

function readAuthTokenFromCredentialFile(path) {
  const p = String(path ?? '').trim();
  if (!p || !existsSync(p)) return null;
  try {
    const raw = readFileSync(p, 'utf-8').trim();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.token === 'string' && parsed.token.trim()) return parsed.token.trim();
    } catch {
      // fall back below
    }
    // Legacy fallback: treat plain file content as token.
    return raw;
  } catch {
    return null;
  }
}

async function validateBearerTokenAgainstServer({ internalServerUrl, token }) {
  const baseUrl = String(internalServerUrl ?? '').trim().replace(/\/+$/, '');
  if (!baseUrl) return { checked: false, valid: null, status: null, code: 'missing-server-url', error: null };

  const t = String(token ?? '').trim();
  if (!t) return { checked: false, valid: null, status: null, code: 'missing-token', error: null };

  try {
    const res = await fetch(`${baseUrl}/v1/account/profile`, {
      method: 'GET',
      headers: { authorization: `Bearer ${t}` },
    });
    if (res.status === 200) return { checked: true, valid: true, status: 200, code: 'ok', error: null };
    if (res.status === 401) return { checked: true, valid: false, status: 401, code: 'invalid-token', error: null };
    return { checked: true, valid: false, status: res.status, code: 'unexpected-status', error: null };
  } catch (e) {
    return {
      checked: false,
      valid: null,
      status: null,
      code: 'server-unreachable',
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

function resolveStackCliHomeDirFromStackEnv({ stackName, env = process.env }) {
  const { baseDir, envPath } = resolveStackEnvPath(stackName, env);
  let stackEnv = {};
  try {
    if (existsSync(envPath)) {
      stackEnv = parseEnvToObject(readFileSync(envPath, 'utf-8'));
    }
  } catch {
    stackEnv = {};
  }
  return getCliHomeDirFromEnvOrDefault({ stackBaseDir: baseDir, env: stackEnv });
}

function shouldSkipAutoReseedForDifferentAccount({
  stackName,
  seed,
  cliHomeDir,
  internalServerUrl,
  env = process.env,
}) {
  const targetCredentialPath =
    findExistingStackCredentialPath({ cliHomeDir, serverUrl: internalServerUrl, env }) ??
    findAnyCredentialPathInCliHome({ cliHomeDir });
  if (!targetCredentialPath) return { skip: false, reason: null };

  const sourceCliHomeDir = resolveStackCliHomeDirFromStackEnv({ stackName: seed, env });
  const sourceScopedEnv = applyStackActiveServerScopeEnv({
    env: { ...env },
    stackName: seed,
    cliIdentity: 'default',
  });
  const sourceCredentialPath =
    findExistingStackCredentialPath({
      cliHomeDir: sourceCliHomeDir,
      serverUrl: internalServerUrl,
      env: sourceScopedEnv,
    }) ??
    findAnyCredentialPathInCliHome({ cliHomeDir: sourceCliHomeDir });
  if (!sourceCredentialPath) return { skip: false, reason: null };

  const targetToken = readAuthTokenFromCredentialFile(targetCredentialPath);
  const sourceToken = readAuthTokenFromCredentialFile(sourceCredentialPath);
  if (!targetToken || !sourceToken) return { skip: false, reason: null };

  const targetPayload = decodeJwtPayloadUnsafe(targetToken);
  const sourcePayload = decodeJwtPayloadUnsafe(sourceToken);

  if (
    targetPayload?.sub &&
    sourcePayload?.sub &&
    String(targetPayload.sub) !== String(sourcePayload.sub)
  ) {
    return { skip: true, reason: 'different-account' };
  }

  // Conservative guard for non-JWT/opaque tokens: if values differ, avoid silently overwriting
  // potentially manual credentials.
  if (!targetPayload?.sub && !sourcePayload?.sub && targetToken !== sourceToken) {
    return { skip: true, reason: 'different-token' };
  }

  return { skip: false, reason: null };
}

async function seedCredentialsIfMissing({ cliHomeDir, internalServerUrl, env = process.env }) {
  const stacksRoot = getStacksStorageRoot(env);

  const sources = [
    // New layout: main stack credentials (preferred).
    { stackName: 'main', cliHomeDir: join(stacksRoot, 'main', 'cli') },
  ];

  const copyIfMissing = async ({ relPath, mode, label }) => {
    const target = join(cliHomeDir, relPath);
    if (existsSync(target)) {
      return { copied: false, source: null, target };
    }
    const source = sources
      .map(({ cliHomeDir: sourceCliHomeDir }) => join(sourceCliHomeDir, relPath))
      .find((candidate) => existsSync(candidate));
    if (!source) {
      return { copied: false, source: null, target };
    }
    await mkdir(cliHomeDir, { recursive: true });
    await copyFile(source, target);
    await chmod(target, mode).catch(() => {});
    console.log(`[local] migrated ${label}: ${source} -> ${target}`);
    return { copied: true, source, target };
  };

  const copyCredentialIfMissing = async () => {
    const target = join(cliHomeDir, 'access.key');
    if (existsSync(target)) {
      return { copied: false, source: null, target };
    }
    const existingCredentialForServer = findExistingStackCredentialPath({
      cliHomeDir,
      serverUrl: internalServerUrl,
      env,
    });
    if (existingCredentialForServer) {
      return { copied: false, source: null, target };
    }
    const source = sources
      .map(({ stackName, cliHomeDir: sourceCliHomeDir }) => {
        const sourceScopedEnv = applyStackActiveServerScopeEnv({
          env: { ...env },
          stackName,
          cliIdentity: 'default',
        });
        return findExistingStackCredentialPath({
          cliHomeDir: sourceCliHomeDir,
          serverUrl: internalServerUrl,
          env: sourceScopedEnv,
        }) ?? findAnyCredentialPathInCliHome({ cliHomeDir: sourceCliHomeDir });
      })
      .find(Boolean);
    if (!source) {
      return { copied: false, source: null, target };
    }
    await mkdir(cliHomeDir, { recursive: true });
    await copyFile(source, target);
    await chmod(target, 0o600).catch(() => {});
    console.log(`[local] migrated CLI credentials (access.key): ${source} -> ${target}`);
    return { copied: true, source, target };
  };

  // access.key holds the auth token + encryption material (keep tight permissions)
  const access = await copyCredentialIfMissing().catch((err) => {
    console.warn(`[local] failed to migrate CLI credentials into ${cliHomeDir}:`, err);
    return { copied: false, source: null, target: join(cliHomeDir, 'access.key') };
  });

  // settings.json holds machineId and other client state; migrate to keep your machine identity stable.
  const settings = await copyIfMissing({ relPath: 'settings.json', mode: 0o600, label: 'CLI settings (settings.json)' })
    .catch((err) => {
      console.warn(`[local] failed to migrate CLI settings into ${cliHomeDir}:`, err);
      return { copied: false, source: null, target: join(cliHomeDir, 'settings.json') };
    });

  return { ok: true, copied: access.copied || settings.copied, access, settings };
}

async function ensureServerScopedCredentialsFromLegacy({ cliHomeDir, internalServerUrl, env = process.env }) {
  const resolved = resolveStackCredentialPaths({ cliHomeDir, serverUrl: internalServerUrl, env });
  if (existsSync(resolved.serverScopedPath) || !existsSync(resolved.legacyPath)) {
    return { copied: false, source: null, target: resolved.serverScopedPath, paths: resolved.paths };
  }
  try {
    await mkdir(dirname(resolved.serverScopedPath), { recursive: true });
    await copyFile(resolved.legacyPath, resolved.serverScopedPath);
    await chmod(resolved.serverScopedPath, 0o600).catch(() => {});
    return { copied: true, source: resolved.legacyPath, target: resolved.serverScopedPath, paths: resolved.paths };
  } catch {
    return { copied: false, source: null, target: resolved.serverScopedPath, paths: resolved.paths };
  }
}

async function killDaemonPidSafely({
  pid,
  cliHomeDir,
  serverUrl = '',
  env = process.env,
  sources,
  cliIdentity,
  sourceLabel = 'state file',
  processInstanceFingerprint = null,
}) {
  if (!Number.isFinite(pid) || pid <= 0) {
    return false;
  }
  const terminated = await killPidOwnedByStack(pid, {
    stackName: String(env?.HAPPIER_STACK_STACK ?? '').trim(),
    // The shared env file proves stack ownership, never this identity's home.
    cliHomeDir,
    label: `daemon from ${sourceLabel}`,
    json: true,
    signal: 'SIGTERM',
    graceMs: 500,
    processInstanceFingerprint,
  });
  if (terminated.owned === false) {
    console.log(`[local] skipped pid ${pid} (sources=${sources.join(',')}; identity=${cliIdentity}; home=${cliHomeDir}; reason=${terminated.reason})`);
    return false;
  }
  if (!terminated.killed) {
    throw Object.assign(new Error(
      `[local] refusing to kill pid ${pid} from ${sourceLabel} (sources=${sources.join(',')}; identity=${cliIdentity}; ${terminated.reason ?? 'ownership or termination was not proven'})`,
    ), { code: 'daemon_stop_incomplete', reason: terminated.reason ?? 'process_identity_unverified' });
  }
  if (terminated.reason === 'already_exited') return false;
  console.log(`[local] killed stuck daemon pid ${pid} (sources=${sources.join(',')}; identity=${cliIdentity}; home=${cliHomeDir})`);
  return true;
}

async function waitForCredentialsFiles({ paths, timeoutMs, isShuttingDown }) {
  const uniquePaths = Array.from(new Set((paths ?? []).map((p) => String(p ?? '').trim()).filter(Boolean)));
  const deadline = Date.now() + timeoutMs;
  while (!isShuttingDown() && Date.now() < deadline) {
    for (const path of uniquePaths) {
      try {
        if (existsSync(path)) {
          const raw = readFileSync(path, 'utf-8').trim();
          if (raw.length > 0) {
            return true;
          }
        }
      } catch {
        // ignore
      }
    }
    await delay(500);
  }
  return false;
}

/** The Stack's environment for one daemon's home and Server. Launch the daemon CLI with `omitServerOnlyEnv` of it. */
export async function getDaemonEnv({
  baseEnv,
  cliHomeDir,
  internalServerUrl,
  publicServerUrl,
  stackName = null,
  cliIdentity = null,
  cliLaunchSpec = null,
}) {
  const scopedEnv = applyStackDaemonLifecycleScopeEnv({
    env: applyStackActiveServerScopeEnv({
      env: baseEnv,
      stackName,
      cliIdentity,
    }),
    stackName,
    cliIdentity,
  });
  const explicitStartupSource = String(baseEnv?.HAPPIER_DAEMON_STARTUP_SOURCE ?? '').trim();
  const explicitServiceLabel = String(baseEnv?.HAPPIER_DAEMON_SERVICE_LABEL ?? '').trim();
  const startupSource =
    explicitStartupSource ||
    (String(baseEnv?.HAPPIER_STACK_SERVICE_MODE ?? '').trim() === '1' ? 'background-service' : 'manual');
  const stackNameForOwnership =
    String(stackName ?? '').trim() ||
    String(scopedEnv.HAPPIER_STACK_STACK ?? '').trim();
  if (stackNameForOwnership) {
    scopedEnv.HAPPIER_STACK_STACK = stackNameForOwnership;
  }
  const hasStackOwnershipContext =
    Boolean(stackNameForOwnership) ||
    Boolean(String(scopedEnv.HAPPIER_STACK_ENV_FILE ?? '').trim()) ||
    Boolean(String(scopedEnv.HAPPIER_STACK_REPO_DIR ?? '').trim());
  if (hasStackOwnershipContext) {
    scopedEnv.HAPPIER_STACK_PROCESS_KIND = 'daemon';
  }
  // localSourceRuntimeBootstrap.mjs adds itself for the tooling's own children. A daemon hands its
  // environment to every successor and would still name that folder after it is cleaned up.
  if (scopedEnv.NODE_OPTIONS) {
    scopedEnv.NODE_OPTIONS = scopedEnv.NODE_OPTIONS
      .replace(/--import="[^"]*localSourceRuntimeBootstrap\.mjs"\s*/gu, '').trim();
  }
  if (!String(scopedEnv.HAPPIER_DAEMON_RESTART_VERIFY_TIMEOUT_MS ?? '').trim()) {
    scopedEnv.HAPPIER_DAEMON_RESTART_VERIFY_TIMEOUT_MS = String(
      resolveStackDaemonStartVerifyTimeoutMs(scopedEnv),
    );
  }
  configureStackCliIdentityCompileCache({ env: scopedEnv, cliHomeDir, cliIdentity: cliIdentity ?? scopedEnv.HAPPIER_STACK_CLI_IDENTITY });
  return await sourceDaemonCommandEnv({ cliHomeDir, cliLaunchSpec, env: {
    ...applyStackCredentialScopeEnv({ serverUrl: internalServerUrl, env: scopedEnv }),
    HAPPIER_SERVER_URL: internalServerUrl,
    HAPPIER_WEBAPP_URL: String(scopedEnv.HAPPIER_WEBAPP_URL ?? '').trim() || publicServerUrl,
    HAPPIER_HOME_DIR: cliHomeDir,
    HAPPIER_DAEMON_STARTUP_SOURCE: startupSource,
    HAPPIER_DAEMON_SERVICE_LABEL: explicitServiceLabel,
  } });
}

export async function stopLocalDaemon({
  cliBin,
  cliEntrypoint = '',
  cliNodeEntrypoint = '',
  cliCommand = '',
  cliCommandArgs = [],
  internalServerUrl,
  cliHomeDir,
  publicServerUrl = '',
  runtimeStatePath = null,
  env = process.env,
  stackName = null,
  cliIdentity = null,
  expectedPid = null,
  runtimeArgv = [],
}) {
  assertStackTestLifecycleScope(env, { cliHomeDir, runtimeStatePath });
  const runtimeState = runtimeStatePath ? await readStackRuntimeStateFile(runtimeStatePath) : null;
  // Retirement uses its retained launch under the lifecycle lock, including
  // when the Stack's source CLI can no longer be loaded.
  const { resolveStackRuntimeLaunchContext } = await import('./runtime/launch/resolveStackRuntimeLaunchContext.mjs');
  const { cliLaunchSpec, sourceRuntime, sourceRuntimeError } = await resolveStackRuntimeLaunchContext({
    argv: runtimeArgv,
    env: stackName ? { ...env, HAPPIER_STACK_STACK: stackName } : env,
    activeRuntimeState: runtimeState,
    purpose: 'stop',
  });
  let stopError = sourceRuntimeError;
  if (cliLaunchSpec) {
    cliEntrypoint = cliLaunchSpec.entrypoint;
    cliNodeEntrypoint = cliLaunchSpec.nodeEntrypoint;
    cliCommand = cliLaunchSpec.command;
    cliCommandArgs = cliLaunchSpec.args;
    env = applyCliRuntimeLaunchProvenanceEnv({ env, cliLaunchSpec });
  } else if (sourceRuntime) {
    cliEntrypoint = '';
    cliNodeEntrypoint = '';
    cliCommand = '';
    cliCommandArgs = [];
  }
  const daemonEnv = await getDaemonEnv({
    baseEnv: env,
    cliHomeDir,
    internalServerUrl,
    publicServerUrl: publicServerUrl || internalServerUrl,
    stackName,
    cliIdentity,
  });
  const scopedDaemonState = checkDaemonState(cliHomeDir, {
    serverUrl: internalServerUrl,
    env: daemonEnv,
  });

  // When we're shutting down due to a service manager restart (launchd/systemd),
  // a previous `hstack start` instance can race the new instance and accidentally stop the
  // newly-started daemon. Guard against that by only stopping when the caller believes it owns
  // the currently-running daemon PID.
  if (expectedPid != null) {
    const expected = Number(expectedPid);
    if (Number.isFinite(expected) && expected > 0) {
      const current = typeof scopedDaemonState?.pid === 'number' ? scopedDaemonState.pid : null;
      if (!current || current !== expected) {
        return;
      }
    }
  }

  // A CLI stop can remove/replace its state publication. Capture every retained
  // daemon before invoking it so disappearance never becomes proof of death.
  const { lockPath, statePath } = resolvePreferredStackDaemonStatePaths({ cliHomeDir, serverUrl: internalServerUrl, env: daemonEnv });
  let retainedLock = null;
  let retainedState = null;
  try { retainedLock = parseDaemonLockSnapshot(readFileSync(lockPath, 'utf-8')); } catch {}
  try { retainedState = JSON.parse(readFileSync(statePath, 'utf-8')); } catch {}
  // Starting daemons and their launch wrappers can be live before publishing
  // state or a lock. Discover by exact stack/home/kind, never by bundle path,
  // server port or an inferred PID. Guarded shutdown must not sweep a successor.
  const scopedStackName = String(daemonEnv.HAPPIER_STACK_STACK ?? '').trim();
  const unpublishedPids = expectedPid == null && scopedStackName && cliHomeDir
    ? await listPidsWithEnvNeedles([`HAPPIER_STACK_STACK=${scopedStackName}`,
      `HAPPIER_HOME_DIR=${cliHomeDir}`, 'HAPPIER_STACK_PROCESS_KIND=daemon']) : [];
  const unpublishedFingerprints = new Map(unpublishedPids.map(pid => [pid, readProcessInstanceFingerprintSync(pid)]));
  const retainedPidSources = new Map();
  for (const [source, pids] of [
    ['state', [scopedDaemonState.pid]],
    ['lock', [retainedLock?.pid]],
    ['env-discovery', unpublishedPids],
    ['runtime-membership', await readStackRuntimeDaemonPidsForCliHome(runtimeState, { cliHomeDir, stackName: scopedStackName })],
  ]) {
    for (const pid of pids.filter((pid) => Number.isSafeInteger(pid) && pid > 1)) {
      if (!retainedPidSources.has(pid)) retainedPidSources.set(pid, []);
      retainedPidSources.get(pid).push(source);
    }
  }
  const retainedPids = [...retainedPidSources.keys()];

  const explicitCommand = String(cliCommand ?? '').trim();
  const explicitEntrypoint = String(cliEntrypoint ?? '').trim();
  const activeCliDir = resolveActiveCliDirForDaemonLaunch(daemonEnv);
  const { resolvedDist } = resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir });
  const distEntrypoint =
    explicitCommand || sourceRuntime
      ? ''
      : explicitEntrypoint || resolvedDist?.distEntrypoint || resolveCliDistEntrypointFromBin(cliBin);
  const explicitRuntimeLaunch = resolveExplicitRuntimeLaunchValidation({ cliEntrypoint, cliNodeEntrypoint, cliCommand });
  const distIntegrity = explicitCommand
    ? explicitRuntimeLaunch.ok
      ? { ok: true, reason: 'runtime-command' }
      : { ok: false, reason: explicitRuntimeLaunch.reason }
    : explicitEntrypoint
      ? explicitRuntimeLaunch.ok
        ? { ok: true, reason: 'runtime-entrypoint' }
        : { ok: false, reason: explicitRuntimeLaunch.reason }
      : distEntrypoint
        ? readCliDistIntegrity(distEntrypoint)
        : { ok: false, reason: 'unknown_cli_bin' };
  if (!stopError && distIntegrity.ok && (scopedDaemonState.status !== 'stopped'
    || retainedPids.some(isPidAlive)
    || (!runtimeState?.sourceRuntimeLaunch && (explicitCommand || explicitEntrypoint)))) {
    try {
      const daemonCommand = resolveDaemonCommandSpec({ cliBin, cliEntrypoint, cliNodeEntrypoint, cliCommand, cliCommandArgs, env: daemonEnv });
      await new Promise((resolve, reject) => {
        const proc = spawnProc('daemon', daemonCommand.command, [...daemonCommand.argsPrefix, 'daemon', 'stop'], omitServerOnlyEnv(daemonEnv), {
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        proc.on('exit', (code, signal) => code === 0
          ? resolve()
          : reject(new Error(`[local] daemon stop failed (code=${code}, signal=${signal ?? 'none'}).`)));
        proc.once('error', reject);
      });
    } catch (error) {
      stopError = error;
    }
  }

  for (const pid of retainedPids) {
    const recordedIdentity = {
      processInstanceFingerprint: getStackRuntimeProcessInstanceFingerprint(runtimeState, 'daemonPid', pid)
        ?? getStackRuntimeProcessInstanceFingerprint(runtimeState, 'daemonPids', pid)
        ?? (retainedLock?.pid === pid ? retainedLock.record?.processInstanceFingerprint : null)
        ?? unpublishedFingerprints.get(pid),
      recordedStartedAt: Number(retainedState?.pid) === pid ? retainedState.startedAt
        : getStackRuntimeProcessEntries(runtimeState).some(entry => entry.pid === pid
          && (entry.key === 'daemonPid' || entry.key === 'daemonPids')) ? runtimeState?.startedAt : null,
    };
    if (isRecordedStackProcessRetired(pid, recordedIdentity)) continue;
    const liveness = observePidLiveness(pid);
    if (liveness.status === 'dead') continue;
    if (liveness.status === 'alive') {
      const killed = await killDaemonPidSafely({ pid, cliHomeDir, serverUrl: internalServerUrl, env: daemonEnv,
        sources: retainedPidSources.get(pid),
        cliIdentity: String(cliIdentity ?? '').trim() || String(daemonEnv.HAPPIER_STACK_CLI_IDENTITY ?? '').trim() || 'default',
        sourceLabel: 'retained daemon owner',
        processInstanceFingerprint: recordedIdentity.processInstanceFingerprint });
      if (!killed) continue;
    }
    if (!isRecordedStackProcessRetired(pid, recordedIdentity)) {
      const error = new Error(`[local] daemon retirement is incomplete (pid=${pid}); refusing to replace the retained daemon.`);
      error.code = 'daemon_stop_incomplete';
      error.reason = liveness.status === 'alive' ? 'daemon_retirement_unconfirmed' : 'daemon_liveness_inconclusive';
      throw error;
    }
  }
  // An unloadable retained bundle cannot veto proven process retirement.
  // A malformed publication still leaves its daemon identity unknown.
  if (stopError && runtimeState?.sourceRuntimeLaunch
    && ['bad_state', 'bad_lock'].includes(scopedDaemonState.status)) throw stopError;
  await syncStackRuntimeDaemonPidFromDaemonState(
    {
      runtimeStatePath,
      cliHomeDir,
      internalServerUrl,
      env: daemonEnv,
    },
    { checkDaemonStateImpl: checkDaemonStatePingAware },
  ).catch(() => {});
}

/** The Stack's selected source launch and daemon identity slot describe its
 * default daemon. A named identity launches its own selection without
 * replacing them, so it cannot break the default daemon's in-flight attestation. */
export function stackDaemonSourceSelectionPatch({ cliIdentity, launch, identity }) {
  if (cliIdentity !== 'default') return null;
  return { sourceRuntimeLaunch: launch, sourceRuntimeIdentities: { daemon: { selected: identity, loaded: null } } };
}

export async function startLocalDaemonWithAuth({
  cliBin,
  cliEntrypoint = '',
  cliNodeEntrypoint = '',
  cliCommand = '',
  cliCommandArgs = [],
  cliHomeDir,
  internalServerUrl,
  publicServerUrl,
  runtimeStatePath = null,
  isShuttingDown,
  forceRestart = false,
  ensureRunningOnly = false,
  preserveExistingRunning = false,
  includeStatus = false,
  env = process.env,
  stackName = null,
  cliIdentity = 'default',
  runtimeBacked = false,
  admittedDistClosureFingerprint = null,
  sourceRuntimeLaunchUpdate = null,
  preserveSessionsOnRestart = false,
  refreshSelectedSource = false,
  allowSignInRequired = false,
  progressToStderr = false,
  // Set when this runner's server readiness already proved the live server publishes this stack's
  // own recorded Home identity; otherwise profile reconciliation proves it for this CLI identity.
  homeIdentityRecordPath = null,
}) {
  assertStackTestLifecycleScope(env, { cliHomeDir, runtimeStatePath });
  const logProgress = progressToStderr ? console.error : console.log;
  const runtimeState = runtimeStatePath ? await readStackRuntimeStateFile(runtimeStatePath) : null;
  if (readStackRuntimeDaemonDesiredState(runtimeState, { cliIdentity }) === 'stopped') {
    return { ok: true, started: false, reason: 'daemon-stopped-by-owner' };
  }
  // A direct recovery must use the current checkout even if the previous
  // generation was a source bundle and its launch record is still present.
  const directRecovery = !runtimeBacked && !sourceRuntimeLaunchUpdate && isDirectSourceRuntimeMode(env)
    ? { repoDir: getRepoDir(getRootDir(import.meta.url), env),
      stackBaseDir: runtimeStatePath ? dirname(runtimeStatePath) : resolveStackBaseDir(stackName, env).baseDir,
      env }
    : null;
  if (directRecovery && !ensureRunningOnly) {
    sourceRuntimeLaunchUpdate = await prepareDirectSourceDaemonLaunch(directRecovery);
  }
  let selectedSource = sourceRuntimeLaunchUpdate?.launch ?? (directRecovery
    ? resolveDirectSourceRuntimeLaunch({ repoDir: directRecovery.repoDir, component: 'daemon' }).launch
    : runtimeState?.sourceRuntimeLaunch);
  const sourceActiveCliDir = resolveActiveCliDirForDaemonLaunch(env);
  const sourceDistSelection = resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir: sourceActiveCliDir }).resolvedDist;
  if (!selectedSource && !runtimeBacked && isGuardedSourceCliDistEntrypoint({
    cliBin, cliEntrypoint, cliNodeEntrypoint, cliCommand,
    distEntrypoint: sourceDistSelection?.distEntrypoint,
    activeCliDir: sourceActiveCliDir,
  })) {
    const sourceCliDir = resolveCliDistOwnerDirForDaemonLaunch({ cliBin, distEntrypoint: sourceDistSelection?.distEntrypoint });
    const sourceRepoDir = coerceHappyMonorepoRootFromPath(sourceCliDir);
    if (sourceRepoDir) {
      // Source startup uses the same immutable producer and selection as dev
      // reload/recovery. No shared package-dist reader spans daemon readiness.
      sourceRuntimeLaunchUpdate = await (await import('./utils/dev/daemon.mjs')).prepareDevDaemonSourceRuntime({
        sourceRuntimeOptions: { repoDir: sourceRepoDir,
          stackBaseDir: runtimeStatePath ? dirname(runtimeStatePath)
            : resolveStackBaseDir(stackName, env).baseDir },
        env, reuseSelected: 'if-available',
      });
      selectedSource = sourceRuntimeLaunchUpdate.launch;
    }
  }
  let cliLaunchSpec = null;
  if (selectedSource) {
    const launch = await resolveCliRuntimeLaunchSpec({ sourceRuntimeLaunch: selectedSource });
    cliLaunchSpec = launch;
    cliBin = join(launch.cliDir, 'bin', 'happier.mjs');
    cliEntrypoint = launch.entrypoint;
    cliNodeEntrypoint = launch.nodeEntrypoint;
    cliCommand = launch.command;
    cliCommandArgs = launch.args;
    env = applyCliRuntimeLaunchProvenanceEnv({ env, cliLaunchSpec: launch });
  }
  const resolvedStackName =
    (stackName ?? '').toString().trim() ||
    (env.HAPPIER_STACK_STACK ?? '').toString().trim() ||
    'main';
  const resolvedCliIdentity =
    (cliIdentity ?? '').toString().trim() ||
    (env.HAPPIER_STACK_CLI_IDENTITY ?? '').toString().trim() ||
    'default';
  // The stack's daemon identity slot describes its default daemon. Named
  // participants expose their loaded code through their own daemon observations.
  const recordsDefaultSourceIdentity = resolvedCliIdentity === 'default';
  const baseEnv = { ...env };
  await persistStackDaemonMachineTransferEnv({
    stackName: resolvedStackName,
    env: baseEnv,
  }).catch(() => {});
  const daemonEnv = await getDaemonEnv({
    baseEnv,
    cliHomeDir,
    internalServerUrl,
    publicServerUrl,
    stackName: resolvedStackName,
    cliIdentity: resolvedCliIdentity,
    cliLaunchSpec,
  });
  function recordRelayEnvInSourceLaunch() {
    if (!sourceRuntimeLaunchUpdate) return;
    // Every daemon of the Stack reads this record on self-restart, so it holds
    // nothing of one daemon's own home, such as its command path.
    const relay = readIrohRelayConfigFromEnv(daemonEnv);
    sourceRuntimeLaunchUpdate = { ...sourceRuntimeLaunchUpdate, launch: {
      ...sourceRuntimeLaunchUpdate.launch,
      env: { ...sourceRuntimeLaunchUpdate.launch.env,
        // Empty values withdraw the incumbent's previous relay configuration.
        [IROH_RELAY_POLICY_ENV_KEY]: relay.explicitlyConfigured ? relay.relayPolicy : '',
        [IROH_RELAY_URLS_ENV_KEY]: relay.relayUrls.join(','),
      },
    } };
  }
  const isTui = (baseEnv.HAPPIER_STACK_TUI ?? '').toString().trim() === '1';
  const syncRuntimeDaemonState = async ({ runtimeDaemonPid = null, daemonDistFingerprint = undefined } = {}) => {
    await syncStackRuntimeDaemonPidFromDaemonState(
      {
        runtimeStatePath,
        cliHomeDir,
        internalServerUrl,
        runtimeDaemonPid,
        daemonDistFingerprint,
        env: daemonEnv,
      },
      { checkDaemonStateImpl: checkDaemonStatePingAware },
    ).catch(() => {});
  };
  const explicitCommand = String(cliCommand ?? '').trim();
  const explicitEntrypoint = String(cliEntrypoint ?? '').trim();
  const initialDistEntrypoint = explicitCommand ? '' : explicitEntrypoint || resolveCliDistEntrypointFromBin(cliBin);
  const distCheck = await ensureHappierCliDistExists({
    cliBin,
    cliEntrypoint,
    cliNodeEntrypoint,
    cliCommand,
    admittedDistClosureFingerprint,
    env: baseEnv,
  });
  const distEntrypoint =
    explicitCommand
      ? ''
      : explicitEntrypoint || distCheck.distEntrypoint || initialDistEntrypoint;
  if (!distCheck.ok) {
    const reason = String(distCheck.reason ?? '').trim();
    if (reason.startsWith('missing_runtime_launch_path:')) {
      const missingPath = reason.slice('missing_runtime_launch_path:'.length);
      throw new Error(
        `[local] runtime launch path is missing (${missingPath}).\n` +
          `[local] Refusing to start/restart daemon because the active runtime snapshot is incomplete.\n` +
        `[local] Fix: rebuild or reactivate the stack runtime snapshot before starting the daemon.\n`,
      );
    }
    const error = new Error(formatCliDistUnavailableForDaemonStart({ distEntrypoint, reason: distCheck.reason }));
    if (distCheck.generationAdmissionRequired === true) {
      error.code = 'ECLIDISTSTALECOLDSTART';
    }
    throw error;
  }
  const guardSourceCliDistRestart = isGuardedSourceCliDistEntrypoint({
    cliBin,
    cliEntrypoint,
    cliNodeEntrypoint,
    cliCommand,
    distEntrypoint,
    activeCliDir: resolveActiveCliDirForDaemonLaunch(baseEnv),
  });
  const sourceCliDir = resolveCliDistOwnerDirForDaemonLaunch({ cliBin, distEntrypoint });
  const sourceRepoRoot = coerceHappyMonorepoRootFromPath(sourceCliDir);
  const admittedSourceWorkspaceRuntimeIdentity = guardSourceCliDistRestart
    ? (await readSourceCliWorkspaceRuntimeReadiness({
        distEntrypoint,
        repoRoot: sourceRepoRoot,
      })).actualFingerprint
    : null;
  const sourcePublicationLockPath = sourceRepoRoot
    ? resolveCliDistBuildLockPath(sourceRepoRoot)
    : join(sourceCliDir, '.dist.hstack-build.lock');
  const withSourcePublicationLease = async (callback) => {
    if (!guardSourceCliDistRestart) return await callback();
    return await withCliDistBuildLock(
      async ({ heldLockValue }) => {
        const previousHeldLockValue = daemonEnv.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD;
        daemonEnv.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD = heldLockValue;
        try {
          return await callback();
        } finally {
          if (previousHeldLockValue === undefined) {
            delete daemonEnv.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD;
          } else {
            daemonEnv.HAPPIER_WORKSPACE_DIST_BUILD_LOCK_HELD = previousHeldLockValue;
          }
        }
      },
      {
        lockPath: sourcePublicationLockPath,
        env: baseEnv,
      },
    );
  };

  const runDaemonLifecycleWithResolvedCommand = async () => {
  const assertSourcePublicationCurrent = async () => {
    const guardedDistIntegrity = readCliDistIntegrity(distEntrypoint);
    if (!guardedDistIntegrity.ok) {
      throw new Error(formatCliDistUnavailableForDaemonStart({
        distEntrypoint,
        reason: guardedDistIntegrity.reason,
      }));
    }
    assertFinalSourceDaemonDistAdmission({
      admittedDistClosureFingerprint,
      finalFingerprint: guardedDistIntegrity.fingerprint,
    });
    await assertSourceCliWorkspaceRuntimeStillCurrent({
      cliBin,
      distEntrypoint,
      admittedWorkspaceRuntimeIdentity: admittedSourceWorkspaceRuntimeIdentity,
    });
    return guardedDistIntegrity;
  };
  const runnerDistEntrypoint = runtimeBacked === true
    ? String(cliNodeEntrypoint ?? '').trim()
    : distEntrypoint;
  let currentDistClosure = runnerDistEntrypoint
    ? readCliDistBuildManifest(runnerDistEntrypoint)
    : null;
  const admittedFingerprint = String(admittedDistClosureFingerprint ?? '').trim().toLowerCase();
  if (
    runtimeBacked === true
    && (
      !/^[a-f0-9]{16}$/.test(admittedFingerprint)
      || currentDistClosure?.ok !== true
      || currentDistClosure.fingerprint !== admittedFingerprint
    )
  ) {
    const error = new Error('[runtime] admitted daemon dist closure fingerprint does not match the immutable runtime entrypoint.');
    error.code = 'EIMMUTABLERUNTIMEDAEMONCLOSURE';
    throw error;
  }
  let currentDistFingerprint = currentDistClosure?.ok ? currentDistClosure.fingerprint : null;
  const resolveDaemonCommandForClosure = (distClosure) => {
    currentDistFingerprint = distClosure?.ok ? distClosure.fingerprint : null;
    applyDaemonDistClosureRuntimeEnv(daemonEnv, {
      runtimeStatePath,
      distEntrypoint: runnerDistEntrypoint,
      distClosureFingerprint: currentDistFingerprint,
      runtimeBacked,
    });
    return resolveDaemonCommandSpec({
      cliBin,
      cliEntrypoint,
      cliNodeEntrypoint,
      cliCommand,
      cliCommandArgs,
      env: daemonEnv,
    });
  };
  let daemonCommand = resolveDaemonCommandForClosure(currentDistClosure);
  // Daemon startup can outlive the CLI's short foreground "still starting" window: source
  // daemons reattach sessions and hydrate local state, and packaged daemons may warm runtime state.
  const startVerifyTimeoutMs = resolveStackDaemonStartVerifyTimeoutMs(baseEnv);
  const startVerifyPollMs = parseNonNegativeInt(baseEnv.HAPPIER_STACK_DAEMON_START_VERIFY_POLL_MS, 125);
  const startVerifyStableMs = parseNonNegativeInt(baseEnv.HAPPIER_STACK_DAEMON_START_VERIFY_STABLE_MS, 750);
  // Share Stack's readiness checkpoint with the nested foreground wait. The CLI can return
  // "starting" while its detached daemon continues; a checkpoint alone is not terminal evidence
  // while that daemon or its owned start wrapper remains live.
  daemonEnv.HAPPIER_DAEMON_START_WAIT_TIMEOUT_MS = String(Math.max(1, startVerifyTimeoutMs));
  const daemonLifecycleLockTimeoutMs = resolveAttendedStartupTimeoutMs({
    isTui,
    timeoutMs: parseNonNegativeInt(baseEnv.HAPPIER_STACK_DAEMON_LIFECYCLE_LOCK_TIMEOUT_MS, 180_000),
  });
  const daemonLifecycleLockPollMs = parseNonNegativeInt(baseEnv.HAPPIER_STACK_DAEMON_LIFECYCLE_LOCK_POLL_MS, 125);

  const startResult = await withStackDaemonLifecycleLock(
    { cliHomeDir, internalServerUrl, stackName: resolvedStackName },
    async () => {
  // An explicit stop can arrive while preparation or lock admission is pending.
  if (runtimeStatePath && readStackRuntimeDaemonDesiredState(
    await readStackRuntimeStateFile(runtimeStatePath), { cliIdentity },
  ) === 'stopped') return { ok: true, started: false, reason: 'daemon-stopped-by-owner' };
  // Passthrough is only an availability request. A live PID or startup lock is
  // enough to keep the incumbent, even if its control endpoint cannot answer.
  const preflightState = ensureRunningOnly
    ? checkDaemonState(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv })
    : null;
  const preflightAttemptLog = preflightState ? await prepareDaemonStartAttemptLog(cliHomeDir) : null;
  if (preflightState) {
    const { status } = preflightState;
    const keep = status === 'running' || status === 'starting';
    const decision = keep ? 'keep reason=live-daemon' : 'start reason=no-live-daemon';
    await appendFile(preflightAttemptLog, `[daemon] caller=stack-happier-preflight status=${status} decision=${decision}\n`)
      .catch(error => console.warn(`[local] failed to retain daemon preflight decision (${error.code ?? 'write-failed'})`));
    if (keep) return { started: false };
  }
  if (directRecovery && ensureRunningOnly) {
    sourceRuntimeLaunchUpdate = await prepareDirectSourceDaemonLaunch(directRecovery);
    Object.assign(daemonEnv, sourceRuntimeLaunchUpdate.launch.env);
  }
  recordRelayEnvInSourceLaunch();
  if (!ensureRunningOnly && preserveSessionsOnRestart) {
    if (!forceRestart || !sourceRuntimeLaunchUpdate || !runtimeStatePath) {
      throw new Error('[stack] session-preserving source restart requires a prepared source daemon launch and runtime state.');
    }
    const { launch, identity } = sourceRuntimeLaunchUpdate;
    // A participant may have loaded this source while waiting for the lifecycle lock.
    if (refreshSelectedSource) {
      const daemon = await checkDaemonStatePingAware(cliHomeDir, {
        serverUrl: internalServerUrl, env: daemonEnv, stackName: resolvedStackName,
      });
      if (daemon.status === 'running'
        && daemon.runtimeEntrypoint === launch.entrypoint
        && !daemon.sourceRuntimeReloadRequired
        && await daemonEnvMatches({ pid: daemon.pid, cliHomeDir, internalServerUrl, publicServerUrl }) !== false) {
        return { ok: true, started: false, reason: 'already_selected' };
      }
    }
    const selection = stackDaemonSourceSelectionPatch({ cliIdentity: resolvedCliIdentity, launch, identity });
    if (selection) await recordStackRuntimeUpdate(runtimeStatePath, selection);
    const replacement = await restartDaemonViaControlServer({
      cliHomeDir, internalServerUrl, serverUrl: internalServerUrl,
      stackName: resolvedStackName, env: daemonEnv,
      successorServerUrls: {
        serverUrl: daemonEnv.HAPPIER_SERVER_URL,
        webappUrl: daemonEnv.HAPPIER_WEBAPP_URL,
      },
    });
    if (replacement) {
      const fingerprint = readProcessInstanceFingerprintSync(replacement.pid);
      let selectedEntrypointLoaded = false;
      if (process.platform === 'linux') {
        const argv = readFileSync(`/proc/${replacement.pid}/cmdline`, 'utf8').split('\0').filter(Boolean);
        // A revision-tree launch puts the preloader's value before the CLI script.
        const expected = [...resolveSourceRevisionCliRuntimeFlags(launch.entrypoint), launch.entrypoint, 'daemon', 'start-sync'];
        const launchOffset = argv.length - expected.length;
        selectedEntrypointLoaded = launchOffset > 0
          && argv.slice(1, launchOffset).every(arg => arg.startsWith('-'))
          && expected.every((arg, index) => argv[launchOffset + index] === arg);
      } else {
        const command = process.platform === 'win32'
          ? await runCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            `(Get-CimInstance Win32_Process -Filter "ProcessId = ${replacement.pid}").CommandLine`])
          : await runCapture('ps', ['-p', String(replacement.pid), '-o', 'command=']);
        selectedEntrypointLoaded = [launch.entrypoint, `"${launch.entrypoint}"`, `'${launch.entrypoint}'`]
          .some(entrypoint => command.trim().endsWith(`${entrypoint} daemon start-sync`));
      }
      if (!fingerprint || !selectedEntrypointLoaded
        || readProcessInstanceFingerprintSync(replacement.pid, { expectedFingerprint: fingerprint }) !== fingerprint) {
        throw new Error('[stack] selected source daemon is not loaded after /restart; the incumbent may need one initial load of the source-selection launch owner. Sessions were not stopped.');
      }
      if (recordsDefaultSourceIdentity) {
        const attestation = await mutateStackRuntimeDaemonMembership(runtimeStatePath, current => {
          if (current.sourceRuntimeLaunch?.entrypoint !== launch.entrypoint
            || current.sourceRuntimeIdentities?.daemon?.selected !== identity) return null;
          return { patch: { sourceRuntimeIdentities: { daemon: { loaded: identity } } }, result: { loaded: true } };
        });
        if (!attestation.loaded) throw new Error('[stack] selected source daemon changed before its loaded identity could be confirmed.');
      }
      await recordStackRuntimeDaemonPid(runtimeStatePath, replacement.pid, {
        daemonDistFingerprint: null, daemonProcessInstanceFingerprint: fingerprint,
      });
      await recordSourceReloadRecovery({ stackBaseDir: dirname(runtimeStatePath), component: 'daemon', env: baseEnv });
      return { ok: true, started: true, ...replacement };
    }
  }
  const reconcileServerProfile = async () => {
    if (existsSync(join(cliHomeDir, 'settings.json'))) {
      const serverId = daemonEnv.HAPPIER_DAEMON_LIFECYCLE_SCOPE_ID;
      if (serverId) {
        const profileSetTimeoutMs = Math.max(1, startVerifyTimeoutMs);
        const profileSetArgs = [
          ...daemonCommand.argsPrefix,
          ...buildStackServerProfileSetArgs({ serverId, internalServerUrl, publicServerUrl,
            homeIdentityRecordPath: homeIdentityRecordPath ?? await proveStackHomeIdentityTransition({
              env: daemonEnv, cliHomeDir, serverId, serverUrl: internalServerUrl, timeoutMs: profileSetTimeoutMs }) }),
        ];
        try {
          // Profile reconciliation is part of daemon startup preflight. Its child-process budget
          // must share the lifecycle-owned readiness deadline so a guessed shorter timeout cannot
          // fail a valid startup before the daemon's own readiness signal is observable.
          await run(daemonCommand.command, profileSetArgs, {
            env: omitServerOnlyEnv(daemonEnv),
            stdio: 'ignore',
            timeoutMs: profileSetTimeoutMs,
            captureFailureDiagnostic: { env: daemonEnv },
          });
        } catch (error) {
          const refusal = classifyStackServerProfileFailure(error);
          // A signed-out profile is the daemon's sign-in state, not a lifecycle failure:
          // the caller's server keeps serving and the typed cause stays visible.
          if (refusal?.code === 'not_authenticated' && allowSignInRequired) return refusal;
          if (refusal) throw refusal;
          if (error?.code === 'ETIMEDOUT') {
            const timeoutError = new Error(
              `[local] daemon startup preflight timed out during server profile reconciliation ` +
                `after ${profileSetTimeoutMs}ms (command=${daemonCommand.command})`,
              { cause: error },
            );
            timeoutError.code = 'ETIMEDOUT';
            timeoutError.timeoutMs = profileSetTimeoutMs;
            timeoutError.command = daemonCommand.command;
            throw timeoutError;
          }
          throw error;
        }
        assertStackServerProfileReconciled({
          homeDir: cliHomeDir,
          serverId,
          internalServerUrl,
          publicServerUrl,
        });
      }
    }
    return null;
    };

  // Join source publication before any CLI child, including profile
  // reconciliation. A build can remove dist while this lifecycle waits for
  // admission; preserve the live daemon without invoking the missing runner.
  // Release this lease before shutdown; the existing final start lease still
  // prevents another generation from reaching the new child.
  let profileSignInRefusal = null;
  if (guardSourceCliDistRestart) {
    let profileAdmissionComplete = false;
    try {
      await withSourcePublicationLease(async () => {
        await assertSourcePublicationCurrent();
        profileAdmissionComplete = true;
        profileSignInRefusal = await reconcileServerProfile();
      });
    } catch (error) {
      // Profile failures are not source admission failures; keep them observable.
      if (profileAdmissionComplete) throw error;
      const existing = await checkDaemonStatePingAware(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv });
      if (existing.status === 'running' || existing.status === 'starting') {
        console.warn(
          `${error instanceof Error ? error.message : String(error)}\n` +
            `[local] Keeping the existing daemon running to avoid downtime.`
        );
        await syncRuntimeDaemonState({ runtimeDaemonPid: existing.pid });
        return { started: false };
      }
      throw error;
    }
  } else {
    profileSignInRefusal = await reconcileServerProfile();
  }
  if (profileSignInRefusal) {
    console.warn(`${profileSignInRefusal.message}\n[local] daemon: sign-in required; it was not started.`);
    return { ok: false, started: false, reason: 'sign-in-required', cause: profileSignInRefusal };
  }

  if (distCheck.generationAdmissionRequired && distCheck.current !== true) {
    const existingAtAdmission = await checkDaemonStatePingAware(cliHomeDir, {
      serverUrl: internalServerUrl,
      env: daemonEnv,
      stackName: resolvedStackName,
    });
    const hasLiveDaemon = LIVE_DAEMON_STATUSES.has(existingAtAdmission.status);
    const hasHealthyDaemon = existingAtAdmission.status === 'running';
    if (distCheck.degraded === true && hasHealthyDaemon) {
      console.warn(
        `[local] WARNING: happier-cli current build failed (${distCheck.reason ?? 'unknown'}); ` +
          'preserving the healthy daemon already running from the last usable dist ' +
          `(fingerprint=${distCheck.fallbackFingerprint ?? 'unknown'}). Source changes are not active.`
      );
      await syncRuntimeDaemonState({ runtimeDaemonPid: existingAtAdmission.pid });
      return { started: false };
    }
    if (!forceRestart && hasLiveDaemon) {
      console.warn(
        `[local] happier-cli current build is unavailable (${distCheck.reason ?? 'unknown'}); ` +
          'preserving the already-live daemon without launching stale output.'
      );
      await syncRuntimeDaemonState({ runtimeDaemonPid: existingAtAdmission.pid });
      return { started: false };
    }
    if (distCheck.degraded === true) {
      console.warn(
        `[local] WARNING: happier-cli current build failed (${distCheck.reason ?? 'unknown'}); ` +
          `starting the daemon from the last usable dist at ${distEntrypoint} ` +
          `(fingerprint=${distCheck.fallbackFingerprint ?? 'unknown'}). Source changes are not active.`
      );
    } else {
      const error = new Error(
        `[local] happier-cli dist is not proven current (${distCheck.reason ?? 'unknown'}); ` +
        `refusing to cold-start or restart the daemon from stale or invalid build output at ${distEntrypoint}.` +
        (distCheck.fallbackRejectedReason ? ` Fallback rejected: ${distCheck.fallbackRejectedReason}.` : '')
      );
      error.code = 'ECLIDISTSTALECOLDSTART';
      throw error;
    }
  }

  // Source replacement readiness belongs to the existing startup wait. Catalog
  // introspection reports bound runtime contributions, not installed manifests.
  const sourceReloadReadiness = sourceRuntimeLaunchUpdate !== null;
  let authenticatedReloadReadiness;
  const readLoadedAgentCount = async () => {
    const control = await readDaemonControlState({ cliHomeDir, serverUrl: internalServerUrl, env: daemonEnv });
    if (!control.ok) throw new Error('loaded Agent catalog unavailable');
    const catalog = await daemonControlPost({ ...control, path: '/plugins/catalog/read', timeoutMs: startVerifyTimeoutMs });
    if (catalog?.kind !== 'available' || !Array.isArray(catalog.plugins)) {
      throw new Error('loaded Agent catalog unavailable');
    }
    // Agents stay dormant through cold start and bind on first demand, so a
    // fresh daemon is compared by the Agents it declares, not the ones bound.
    return catalog.plugins.reduce((count, plugin) => count + (plugin.contributionIntrospection?.contributions ?? [])
      .filter(row => row.contribution.family === 'agents').length, 0);
  };
  let incumbentAgentCount = 0;
  const waitForRunningStable = async ({
    shouldStop = () => isShuttingDown?.() === true,
    shouldFail = null,
    isStartWrapperAlive = null,
    onFailure = null,
    readReloadReadiness = null,
  } = {}) => {
    const stopIfCancelled = () => {
      if (typeof shouldStop !== 'function' || !shouldStop()) return false;
      onFailure?.('Failed to start daemon: startup was cancelled before readiness.');
      return true;
    };
    let readinessReason = null;
    let checkpointDeadline = Date.now() + startVerifyTimeoutMs;
    while (true) {
      if (stopIfCancelled()) return false;
      const stateNow = await checkDaemonStatePingAware(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv });
      readinessReason = stateNow.status === 'running' && readReloadReadiness ? await readReloadReadiness() : null;
      if (stateNow.status === 'running' && !readinessReason) {
        if (startVerifyStableMs <= 0) return true;
        await delay(startVerifyStableMs);
        const stableState = await checkDaemonStatePingAware(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv });
        readinessReason = stableState.status === 'running' && readReloadReadiness ? await readReloadReadiness() : null;
        if (stableState.status === 'running' && !readinessReason) return true;
      }
      if (typeof shouldFail === 'function' && shouldFail(stateNow)) return false;
      if (Date.now() >= checkpointDeadline) {
        if (readinessReason) {
          onFailure?.(`NOT_READY after cutover: ${readinessReason}. Re-adopt the previous green capture.`);
          return false;
        }
        if (!shouldContinueDaemonStartVerification({
          state: stateNow,
          startWrapperAlive: isStartWrapperAlive?.() === true,
        })) {
          onFailure?.(`Failed to start daemon: readiness deadline reached after ${startVerifyTimeoutMs}ms without a live startup (state=${stateNow.status}).`);
          return false;
        }
        console.warn(
          `[local] daemon is still starting (pid=${stateNow.pid ?? 'unknown'}); continuing to wait for the live startup...`,
        );
        checkpointDeadline = Date.now() + startVerifyTimeoutMs;
      }
      if (stopIfCancelled()) return false;
      await delay(startVerifyPollMs);
    }
  };

  // If this is a migrated/new stack home dir, seed credentials from the user's existing login (best-effort)
  // to avoid requiring an interactive auth flow under launchd.
  const migrateCreds = (baseEnv.HAPPIER_STACK_MIGRATE_CREDENTIALS ?? '1').trim() !== '0';
  if (migrateCreds) {
    await seedCredentialsIfMissing({ cliHomeDir, internalServerUrl, env: daemonEnv });
  }
  const credentialPaths = resolveStackCredentialPaths({ cliHomeDir, serverUrl: internalServerUrl, env: daemonEnv });
  const mirrored = await ensureServerScopedCredentialsFromLegacy({ cliHomeDir, internalServerUrl, env: daemonEnv });
  if (mirrored.copied) {
    logProgress(`[local] migrated daemon credentials to server profile: ${mirrored.source} -> ${mirrored.target}`);
  }
  // Repair: if the active server-scoped access key is stale/unauthorized (common when switching server scope ids),
  // copy a valid fallback credential (url-hash scoped or legacy) into the active server scope before daemon start.
  let tokenSubBeforeRepair = null;
  try {
    const tokenBefore = readAuthTokenFromCredentialFile(credentialPaths.serverScopedPath);
    tokenSubBeforeRepair = tokenBefore ? decodeJwtPayloadUnsafe(tokenBefore)?.sub ?? null : null;
  } catch {
    // best-effort only
  }
  const readActiveValidation = async () => {
    const result = await withSourcePublicationLease(async () => {
      if (guardSourceCliDistRestart) await assertSourcePublicationCurrent();
      return await runCaptureResult(daemonCommand.command, [...daemonCommand.argsPrefix, 'auth', 'status', '--json'], {
        env: omitServerOnlyEnv(daemonEnv),
        timeoutMs: Math.max(1, startVerifyTimeoutMs),
      });
    });
    for (const line of result.out.split(/\r?\n/)) {
      let envelope;
      try { envelope = JSON.parse(line); } catch { continue; }
      if (envelope?.v !== 1 || envelope.kind !== 'auth_status') continue;
      if (result.ok && envelope.ok && envelope.data?.authenticated === true) return { ok: true };
      if (result.exitCode === 1 && envelope.ok === false && envelope.error?.code === 'not_authenticated') {
        return { ok: false, cause: envelope.error };
      }
    }
    return { ok: false };
  };
  let credentialRepair = null;
  const credentialValidateTimeoutMs = parseNonNegativeInt(baseEnv.HAPPIER_STACK_CREDENTIAL_VALIDATE_TIMEOUT_MS, 2_500);
  try {
    credentialRepair = await ensureActiveAccessKeyValid({
      cliHomeDir,
      serverUrl: internalServerUrl,
      env: daemonEnv,
      readActiveValidation,
      timeoutMs: credentialValidateTimeoutMs,
    });
    if (credentialRepair.kind === 'repaired') {
      logProgress(`[local] repaired daemon credentials: ${credentialRepair.sourcePath} -> ${credentialRepair.activePath}`);
    }
  } catch {
    // best-effort only; daemon start can still proceed and surface auth errors if any remain.
  }
  if (credentialRepair?.kind === 'unresolved' && credentialRepair.cause?.code === 'not_authenticated') {
    let reseedResult = null;
    try {
      reseedResult = await maybeAutoReseedInvalidAuth({
        stackName: resolvedStackName,
        cliHomeDir,
        internalServerUrl,
        env: daemonEnv,
        quiet: true,
      });
    } catch (error) {
      logInvalidDaemonCredentialsGuidance({
        stackName: resolvedStackName,
        cliIdentity: resolvedCliIdentity,
        cliHomeDir,
        internalServerUrl,
        env: daemonEnv,
      });
      throw error;
    }

    if (!reseedResult?.ok || reseedResult?.skipped) {
      logInvalidDaemonCredentialsGuidance({
        stackName: resolvedStackName,
        cliIdentity: resolvedCliIdentity,
        cliHomeDir,
        internalServerUrl,
        env: daemonEnv,
        skippedReason: reseedResult?.reason ?? 'unknown',
      });
      if (allowSignInRequired) return { ok: false, started: false, reason: 'sign-in-required', cause: credentialRepair.cause };
      throw new Error(`Failed to auto re-seed daemon credentials (${reseedResult?.reason ?? 'unknown'})`);
    }

    logProgress(`[local] auth re-seeded from ${reseedResult.seed} before daemon start...`);
    credentialRepair = await ensureActiveAccessKeyValid({
      cliHomeDir,
      serverUrl: internalServerUrl,
      env: daemonEnv,
      readActiveValidation,
      timeoutMs: credentialValidateTimeoutMs,
    });
    if (credentialRepair.kind === 'repaired') {
      logProgress(`[local] repaired daemon credentials: ${credentialRepair.sourcePath} -> ${credentialRepair.activePath}`);
    }
    if (credentialRepair.kind === 'unresolved' && credentialRepair.cause?.code === 'not_authenticated') {
      logInvalidDaemonCredentialsGuidance({
        stackName: resolvedStackName,
        cliIdentity: resolvedCliIdentity,
        cliHomeDir,
        internalServerUrl,
        env: daemonEnv,
        staleSeed: reseedResult.seed,
      });
      if (allowSignInRequired) return { ok: false, started: false, reason: 'sign-in-required', cause: credentialRepair.cause };
      throw new Error('Failed to start daemon (after auth re-seed)');
    }
  }
  try {
    const token = readAuthTokenFromCredentialFile(credentialPaths.serverScopedPath);
    const tokenSub = token ? decodeJwtPayloadUnsafe(token)?.sub ?? null : null;
    const repairedFromSub =
      credentialRepair?.kind === 'repaired'
        ? (decodeJwtPayloadUnsafe(readAuthTokenFromCredentialFile(credentialRepair.sourcePath) ?? '')?.sub ?? null)
        : null;
    logProgress(
      formatDaemonAuthScopeDiagnostic({
        activeServerId: daemonEnv.HAPPIER_ACTIVE_SERVER_ID,
        activeCredentialPath: credentialPaths.serverScopedPath,
        tokenSub: tokenSub ? String(tokenSub) : null,
        tokenSubBeforeRepair: tokenSubBeforeRepair ? String(tokenSubBeforeRepair) : null,
        repairedFromPath: credentialRepair?.kind === 'repaired' ? credentialRepair.sourcePath : null,
        repairedFromSub: repairedFromSub ? String(repairedFromSub) : null,
      })
    );
    if (
      tokenSub &&
      tokenSubBeforeRepair &&
      String(tokenSubBeforeRepair) !== String(tokenSub)
    ) {
      const warn = formatDaemonCredentialsTokenSubChangedWarning({ tokenSubBeforeRepair, tokenSub });
      if (warn) console.warn(warn);
    }
  } catch {
    // best-effort only
  }

  const existing = preflightState ?? await checkDaemonStatePingAware(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv });
  // Recovery and cold-start launches only fill an absent daemon. A live daemon that
  // did not answer its ping is present to the lifecycle reconciler; stopping it here
  // would replace it with the same retained generation.
  if (
    preserveExistingRunning &&
    !forceRestart &&
    runtimeBacked !== true &&
    LIVE_DAEMON_STATUSES.has(existing.status)
  ) {
    const pid = existing.pid;
    console.warn(
      `[local] daemon is ${existing.status} during dev reload fallback` +
        (pid ? ` (pid=${pid})` : '') +
        '; keeping existing daemon running to avoid downtime.'
    );
    await syncRuntimeDaemonState({ runtimeDaemonPid: pid, daemonDistFingerprint: currentDistFingerprint });
    return { started: false };
  }
  // Auth/profile work is asynchronous and releases source publication admission.
  // Recheck the same authority immediately before retiring the retained daemon.
  if (guardSourceCliDistRestart) {
    try {
      await withSourcePublicationLease(assertSourcePublicationCurrent);
    } catch (error) {
      if (existing.status === 'running' || existing.status === 'starting') {
        console.warn(
          `${error instanceof Error ? error.message : String(error)}\n` +
            `[local] Keeping the existing daemon running to avoid downtime.`
        );
        await syncRuntimeDaemonState({ runtimeDaemonPid: existing.pid });
        return { started: false };
      }
      throw error;
    }
  } else if (
    runnerDistEntrypoint &&
    !existsSync(runnerDistEntrypoint) &&
    (existing.status === 'running' || existing.status === 'starting')
  ) {
    console.warn(
      `[local] happier-cli dist entrypoint is missing (${runnerDistEntrypoint}).\n` +
        `[local] Refusing to restart daemon to avoid downtime. Rebuild happier-cli first.`
    );
    await syncRuntimeDaemonState({ runtimeDaemonPid: existing.pid });
    return { started: false };
  }

  if (!forceRestart && existing.status === 'running') {
    const pid = existing.pid;
    // getDaemonEnv owns the effective web-app origin. It may preserve an
    // explicitly selected borrowed UI instead of the server's API origin.
    const envMatch = await readDaemonEnvMatch({
      pid,
      cliHomeDir,
      internalServerUrl,
      publicServerUrl: daemonEnv.HAPPIER_WEBAPP_URL,
    });
    const matches = envMatch ? envMatch.matches === true : null;
    const distRestartReason = resolveDaemonDistRestartReason({
      distEntrypoint: runnerDistEntrypoint,
      distClosure: currentDistClosure,
      runtimeStatePath,
      observedDaemonDistFingerprint: existing.distClosureFingerprint,
      runtimeBacked,
      cliHomeDir,
      serverUrl: internalServerUrl,
      env: daemonEnv,
    });
    if (runtimeBacked === true && distRestartReason) {
      console.warn(`[local] daemon is running with stale runtime; restarting (pid=${pid}).\n[local] ${distRestartReason}`);
    } else if (matches === true) {
      if (distRestartReason) {
        console.warn(`[local] daemon is running with stale runtime; restarting (pid=${pid}).\n[local] ${distRestartReason}`);
      } else {
        // eslint-disable-next-line no-console
        logProgress(`[local] daemon already running for stack home (pid=${pid})`);
        if (isTui) {
        // Emit a daemon-labeled line so `hstack tui` can route it to the daemon pane.
        // (The daemon itself logs to cliHomeDir/logs/*-daemon.log.)
        // eslint-disable-next-line no-console
          logProgress(`[daemon] already running (pid=${pid})`);
        }
        await syncRuntimeDaemonState({ runtimeDaemonPid: pid, daemonDistFingerprint: currentDistFingerprint });
        return { started: false };
      }
    } else if (matches === false) {
      const mismatchLabel = envMatch?.key ? `${envMatch.key} mismatch` : 'environment mismatch';
      const expectedLine = envMatch?.expected
        ? `[local] expected ${envMatch.key}: ${envMatch.expected}\n`
        : `[local] expected server URL: ${internalServerUrl}\n`;
      const error = new Error(
        `[local] daemon is running with a different stack ${mismatchLabel} (pid=${pid}).\n` +
          expectedLine +
          `[local] Refusing to replace a live daemon from this command. ` +
          `Run "hstack stack daemon ${resolvedStackName} restart" to restart it explicitly.`
      );
      error.name = 'StackDaemonEnvironmentMismatchError';
      error.code = 'ESTACKDAEMONENVIRONMENTMISMATCH';
      throw error;
    } else {
      // unknown: best-effort keep running to avoid killing an unrelated process
      // eslint-disable-next-line no-console
      console.warn(`[local] daemon status is running but could not verify env; not restarting (pid=${pid})`);
      await syncRuntimeDaemonState({ runtimeDaemonPid: pid, daemonDistFingerprint: currentDistFingerprint });
      return { started: false };
    }
  }
  if (!forceRestart && existing.status === 'starting') {
    // A lock file without a stable daemon.state.json usually means the daemon never finished starting
    // (common when auth is required but daemon start is non-interactive). Attempt a safe restart.
    // eslint-disable-next-line no-console
    console.warn(`[local] daemon appears stuck starting for stack home (pid=${existing.pid}); restarting...`);
  }

  if (sourceReloadReadiness && existing.status === 'running') {
    try { incumbentAgentCount = await readLoadedAgentCount(); }
    catch { throw new Error('NOT_READY before cutover: incumbent loaded Agent catalog unavailable'); }
  }

  // The same retirement owner serves explicit stop and replacement admission.
  // Never clear retained PID custody or spawn new code before it confirms stop.
  if (!ensureRunningOnly) {
    await stopLocalDaemon({ cliBin, cliCommand: daemonCommand.command, cliCommandArgs: daemonCommand.argsPrefix,
      cliHomeDir, internalServerUrl, publicServerUrl, runtimeStatePath, env: daemonEnv, stackName, cliIdentity });
  }

  if (sourceRuntimeLaunchUpdate && runtimeStatePath) {
    // Retirement above still consumes the incumbent's retained launch. Only
    // then select the prepared successor; the existing launch attestation
    // below publishes its loaded identity after actual daemon readiness.
    const selection = stackDaemonSourceSelectionPatch({ cliIdentity: resolvedCliIdentity, ...sourceRuntimeLaunchUpdate });
    if (selection) await recordStackRuntimeUpdate(runtimeStatePath, selection);
  }

  await recordStackRuntimeDaemonPid(runtimeStatePath, null, { daemonDistFingerprint: null }).catch(() => {});

  const runStartOnce = async (attemptLog) => {
    let resolvedExitCode = null;
    let failureReason = null;
    let startOutput = '';
    const startOutputTeePath = attemptLog ?? await prepareDaemonStartAttemptLog(cliHomeDir);
    const daemonLogsBeforeStart = new Set(listDaemonLogPaths(cliHomeDir));
    const appendStartOutput = (chunk) => {
      if (!chunk) return;
      startOutput += chunk.toString();
      if (startOutput.length > 16_000) {
        startOutput = startOutput.slice(-16_000);
      }
    };
    if (guardSourceCliDistRestart) {
      const guardedDistIntegrity = await assertSourcePublicationCurrent();
      // The source publisher lease makes this the single current generation that can reach the
      // spawned child. Re-read every launch-derived value after admission rather than carrying
      // the pre-stop A generation into a B publication that completed while stop was running.
      currentDistClosure = readCliDistBuildManifest(runnerDistEntrypoint);
      if (
        currentDistClosure?.ok !== true
        || currentDistClosure.fingerprint !== guardedDistIntegrity.fingerprint
      ) {
        throw new Error(formatCliDistUnavailableForDaemonStart({
          distEntrypoint,
          reason: currentDistClosure?.reason ?? 'changed_after_final_admission',
        }));
      }
      daemonCommand = resolveDaemonCommandForClosure(currentDistClosure);
    }
    const launchedEntrypoint = daemonCommand.entrypoint;
    const sourceRuntime = runtimeStatePath ? await readStackRuntimeStateFile(runtimeStatePath) : null;
    const launchedSourceIdentity = recordsDefaultSourceIdentity && launchedEntrypoint
      && sourceRuntime?.sourceRuntimeLaunch?.entrypoint === launchedEntrypoint
      ? sourceRuntime.sourceRuntimeIdentities?.daemon?.selected : null;
    const proc = spawnProc('daemon', daemonCommand.command, [...daemonCommand.argsPrefix, 'daemon', 'start'], omitServerOnlyEnv(daemonEnv), {
      stdio: ['ignore', 'pipe', 'pipe'],
      // In TUI mode, stream the daemon-start output so it routes to the daemon pane.
      // (The background daemon itself still logs to files.)
      silent: !isTui,
      teeFile: startOutputTeePath,
      teeLabel: 'daemon',
    });
    proc.stdout?.on('data', appendStartOutput);
    proc.stderr?.on('data', appendStartOutput);
    proc.on('exit', (code, signal) => {
      resolvedExitCode = code ?? (signal ? 1 : 0);
    });
    const startWrapperFailed = () => {
      if (resolvedExitCode !== null) return resolvedExitCode !== 0;
      if (proc.exitCode !== null && proc.exitCode !== undefined) return proc.exitCode !== 0;
      return Boolean(proc.signalCode);
    };
    const outputDrainedPromise = proc.completion;

    // Some launch paths keep the start command itself alive after the daemon is already
    // healthy (for example synchronous start-sync mode). Success must be keyed off stable
    // daemon state, not only the wrapper process exiting.
    const runningStable = await waitForRunningStable({
      readReloadReadiness: sourceReloadReadiness ? async () => {
        const logPath = getLatestDaemonLogPath(cliHomeDir, daemonLogsBeforeStart);
        let log = '';
        try { if (logPath) log = readFileSync(logPath, 'utf8'); } catch {}
        // The daemon retries a registration the Home could not take yet; the later line decides.
        if (log.lastIndexOf('registration unavailable') > log.lastIndexOf('Machine registered')) return 'Machine registration unavailable';
        if (!log.includes('Machine registered')) return 'Machine registered has not appeared in the replacement daemon log';
        try {
          const count = await readLoadedAgentCount();
          if (count < incumbentAgentCount) return `declared Agent count dropped from ${incumbentAgentCount} to ${count}`;
        } catch { return 'loaded Agent catalog unavailable'; }
        // One read per replacement, using the same server-scoped identity as
        // this daemon. Preserve its failure through the existing readiness wait.
        authenticatedReloadReadiness ??= (async () => {
          const token = readAuthTokenFromCredentialFile(credentialPaths.serverScopedPath);
          const route = '/v2/sessions';
          if (!token) return `authenticated read ${route} failed: missing stack credentials`;
          const observation = await fetchHappierHealth(internalServerUrl, {
            path: route, headers: { Authorization: `Bearer ${token}` },
          });
          return observation.status >= 200 && observation.status < 300 ? null
            : `authenticated read ${route} failed: status=${observation.status ?? 'unavailable'}`;
        })();
        return await authenticatedReloadReadiness;
      } : null,
      shouldStop: () => isShuttingDown?.() === true || excerptIndicatesInstalledServiceConflict(startOutput),
      shouldFail: (state) => startWrapperFailed() && state.status === 'stopped',
      isStartWrapperAlive: () => resolvedExitCode === null && proc.exitCode === null && proc.signalCode === null,
      onFailure: (reason) => {
        // Service conflicts already carry actionable ownership guidance in the
        // start output; cancellation must not replace that originating reason.
        if (!excerptIndicatesInstalledServiceConflict(startOutput)) failureReason = reason;
      },
    });
    if (runningStable) {
      // Only this successful launch can attest its retained source identity.
      // Adopted healthy daemons never reach here, and a changed selection must
      // not be credited with the child launched from the previous entrypoint.
      if (launchedSourceIdentity) {
        const attestation = await mutateStackRuntimeDaemonMembership(runtimeStatePath, (current) => {
          if (current.sourceRuntimeLaunch?.entrypoint !== launchedEntrypoint
            || current.sourceRuntimeIdentities?.daemon?.selected !== launchedSourceIdentity) return null;
          return { patch: { sourceRuntimeIdentities: { daemon: { loaded: launchedSourceIdentity } } }, result: { loaded: true } };
        });
        if (attestation.loaded) {
          await recordSourceReloadRecovery({ stackBaseDir: dirname(runtimeStatePath), component: 'daemon', env: baseEnv });
        }
      }
      return { ok: true, exitCode: resolvedExitCode, excerpt: null, logPath: null };
    }

    // A readiness checkpoint alone cannot terminate a live startup. On terminal failure or
    // cancellation, cancel and join the owned start wrapper before releasing the Stack lifecycle
    // lock; otherwise a later reconciliation can launch a second wrapper while this one is still
    // retrying its internal daemon lifecycle path.
    if (resolvedExitCode === null && proc.exitCode === null && proc.signalCode === null) {
      await killProcessTree(proc, 'SIGTERM');
    }
    await outputDrainedPromise;

    const logPath = getLatestDaemonLogPath(cliHomeDir, daemonLogsBeforeStart);
    const excerpt = logPath ? await readLastLines(logPath, 120) : null;
    const teeExcerpt = existsSync(startOutputTeePath) ? await readLastLines(startOutputTeePath, 120).catch(() => null) : null;
    return {
      ok: false,
      reason: failureReason,
      exitCode: resolvedExitCode,
      excerpt,
      logPath,
      startOutput: startOutput.trim() || teeExcerpt || null,
    };
  };

  const startOnce = async (attemptLog) => await withSourcePublicationLease(() => runStartOnce(attemptLog));

  const first = await startOnce(preflightAttemptLog);
  if (!first.ok) {
    if (first.reason?.startsWith('NOT_READY')) {
      console.error(`[local] ${first.reason}`);
      throw Object.assign(new Error(first.reason), { code: 'ESOURCERELOADNOTREADY' });
    }
    if (first.reason) console.error(`[local] ${first.reason}`);
    if (first.excerpt) {
      console.error(`[local] daemon failed to start; last daemon log (${first.logPath}):\n${first.excerpt}`);
    } else {
      console.error('[local] daemon failed to start; no daemon log found');
    }

    if (baseEnv.HAPPIER_STACK_PREPARED_SOURCE_RELOAD === '1') {
      throw Object.assign(new Error(`NOT_READY: Failed to start daemon after source reload (${first.reason ?? 'daemon_not_running'})`),
        { code: 'ESOURCERELOADNOTREADY' });
    }

    if (isTui) {
      if (excerptIndicatesInstalledServiceConflict(first.startOutput) || excerptIndicatesInstalledServiceConflict(first.excerpt)) {
        // Keep the TUI alive so the daemon pane can continue showing the ownership guidance
        // that the start command already streamed.
        logProgress('[daemon] installed background service conflict detected; keeping TUI running.');
      } else {
        const noticeLine = extractFirstDaemonStartNoticeLine(first.startOutput);
        if (noticeLine) {
          logProgress(`[daemon] ${noticeLine}`);
        }
        logProgress('[daemon] daemon start failed before the relay came up; keeping TUI running.');
      }
      return first;
    }

    if (excerptIndicatesMissingAuth(first.excerpt)) {
      const isInteractive = Boolean(process.stdin.isTTY && process.stdout.isTTY) || allowDaemonWaitForAuthWithoutTty();
      const copyHint = authCopyFromSeedHint({ stackName: resolvedStackName, cliIdentity: resolvedCliIdentity, env: baseEnv });
      const hint =
        `[local] daemon is not authenticated yet (expected on first run).\n` +
        `[local] In another terminal, run:\n` +
        `${authLoginHint({ stackName: resolvedStackName, cliIdentity: resolvedCliIdentity })}\n` +
        (copyHint ? `[local] Or (recommended if main is already logged in):\n${copyHint}\n` : '');
      if (!isInteractive) {
        throw new Error(`${hint}[local] Non-interactive mode: refusing to wait for credentials.`);
      }

      console.error(
        `${hint}[local] Keeping the server running so you can login.\n` +
          `[local] Waiting for credentials at one of:\n` +
          `${credentialPaths.paths.map((p) => `[local] - ${p}`).join('\n')}`
      );

      const ok = await waitForCredentialsFiles({
        paths: credentialPaths.paths,
        timeoutMs: resolveAttendedStartupTimeoutMs({ isTui, timeoutMs: 10 * 60_000 }),
        isShuttingDown,
      });
      if (!ok) {
        throw new Error('Timed out waiting for daemon credentials (auth login not completed)');
      }
      await ensureServerScopedCredentialsFromLegacy({ cliHomeDir, internalServerUrl });

      // If a daemon start attempt was already in-flight (or a previous daemon is already running),
      // avoid a second concurrent start and treat it as success.
      await delay(500);
      const stateAfterCreds = await checkDaemonStatePingAware(cliHomeDir, { serverUrl: internalServerUrl, env: daemonEnv });
      if (stateAfterCreds.status === 'running' || stateAfterCreds.status === 'starting') {
        await syncRuntimeDaemonState({ runtimeDaemonPid: stateAfterCreds.pid, daemonDistFingerprint: currentDistFingerprint });
        return { started: false };
      }

      logProgress('[local] credentials detected, retrying daemon start...');
      const second = await startOnce();
      if (!second.ok) {
        if (second.excerpt) {
          console.error(`[local] daemon still failed to start; last daemon log (${second.logPath}):\n${second.excerpt}`);
        }
        throw new Error('Failed to start daemon (after credentials were created)');
      }
    } else if (excerptIndicatesInvalidAuth(first.excerpt)) {
      // Credentials exist but are rejected by this server (common when a stack's env/DB was reset,
      // or credentials were copied from a different stack identity).
      let reseedResult = null;
      try {
        reseedResult = await maybeAutoReseedInvalidAuth({
          stackName: resolvedStackName,
          cliHomeDir,
          internalServerUrl,
          env: baseEnv,
        });
      } catch (e) {
        logInvalidDaemonCredentialsGuidance({
          stackName: resolvedStackName,
          cliIdentity: resolvedCliIdentity,
          cliHomeDir,
          internalServerUrl,
          env: baseEnv,
        });
        throw e;
      }
      if (!reseedResult?.ok || reseedResult?.skipped) {
        const skippedReason = reseedResult?.reason ?? 'unknown';
        logInvalidDaemonCredentialsGuidance({
          stackName: resolvedStackName,
          cliIdentity: resolvedCliIdentity,
          cliHomeDir,
          internalServerUrl,
          env: baseEnv,
          skippedReason,
        });
        if (allowSignInRequired) return { ok: false, started: false, reason: 'sign-in-required' };
        throw new Error(`Failed to auto re-seed daemon credentials (${skippedReason})`);
      }

      logProgress(`[local] auth re-seeded from ${reseedResult.seed}, retrying daemon start...`);
      const second = await startOnce();
      if (!second.ok) {
        if (excerptIndicatesInvalidAuth(second.excerpt)) {
          logInvalidDaemonCredentialsGuidance({
            stackName: resolvedStackName,
            cliIdentity: resolvedCliIdentity,
            cliHomeDir,
            internalServerUrl,
            env: baseEnv,
            staleSeed: reseedResult.seed,
          });
          if (allowSignInRequired) return { ok: false, started: false, reason: 'sign-in-required' };
        }

        if (second.excerpt) {
          console.error(`[local] daemon still failed to start; last daemon log (${second.logPath}):\n${second.excerpt}`);
        }
        throw new Error('Failed to start daemon (after auth re-seed)');
      }
    } else if (excerptIndicatesInstalledServiceConflict(first.startOutput) || excerptIndicatesInstalledServiceConflict(first.excerpt)) {
      const recovered = await tryStartInstalledBackgroundServiceFromConflict({
        excerpt: first.startOutput || first.excerpt || '',
        env: daemonEnv,
      });
      if (recovered && await waitForRunningStable()) {
        await syncRuntimeDaemonState({ daemonDistFingerprint: currentDistFingerprint });
        return { started: false };
      }

      const conflictExcerpt = first.startOutput || first.excerpt || '';
      const conflictGuidance = extractInstalledServiceConflictGuidance(first.startOutput)
        ?? extractInstalledServiceConflictGuidance(first.excerpt);
      const repairHint = resolveInstalledServiceConflictRepairHint(conflictExcerpt);
      const materializationHint = await resolveInstalledServiceConflictMaterializationHint(conflictExcerpt, { env: daemonEnv });
      if (conflictGuidance || repairHint || materializationHint) {
        const detailLines = [conflictGuidance, repairHint, materializationHint].filter(Boolean);
        throw new Error(
          `Failed to start daemon due to an installed background service conflict.\n${detailLines.join('\n')}`
        );
      }

      throw new Error(first.reason ?? 'Failed to start daemon');
    } else {
      const copyHint = authCopyFromSeedHint({ stackName: resolvedStackName, cliIdentity: resolvedCliIdentity, env: baseEnv });
      console.error(
        `[local] daemon failed to start (server returned an error).\n` +
          `[local] Try:\n` +
          `- hstack doctor\n` +
          (copyHint ? `- ${copyHint}\n` : '') +
          `- ${authLoginHint({ stackName: resolvedStackName, cliIdentity: resolvedCliIdentity })}`
      );
      throw new Error(first.reason ?? 'Failed to start daemon');
    }
  }

  // Callers requesting a summary capture it once after releasing the lifecycle lock.
  try {
    await syncRuntimeDaemonState({ daemonDistFingerprint: currentDistFingerprint });
    if (!includeStatus) {
      await run(daemonCommand.command, [...daemonCommand.argsPrefix, 'daemon', 'status'], { env: omitServerOnlyEnv(daemonEnv), stdio: 'ignore' });
    }
  } catch {
    // ignore
  }
  return { started: true };
    },
    {
      timeoutMs: daemonLifecycleLockTimeoutMs,
      pollIntervalMs: daemonLifecycleLockPollMs,
    },
  );
  if (includeStatus && startResult.ok !== false) {
    const status = await runCapture(daemonCommand.command, [...daemonCommand.argsPrefix, 'daemon', 'status'], { env: omitServerOnlyEnv(daemonEnv) });
    return { ...startResult, status };
  }
  return startResult;
  };

  return await runDaemonLifecycleWithResolvedCommand();
}

export async function daemonStatusSummary({
  cliBin,
  cliEntrypoint = '',
  cliNodeEntrypoint = '',
  cliCommand = '',
  cliCommandArgs = [],
  cliHomeDir,
  internalServerUrl,
  publicServerUrl,
  env = process.env,
  stackName = null,
  cliIdentity = null,
  sourceRuntimeUnavailable = false,
}) {
  const daemonEnv = await getDaemonEnv({
    baseEnv: env,
    cliHomeDir,
    internalServerUrl,
    publicServerUrl,
    stackName,
    cliIdentity,
  });
  if (sourceRuntimeUnavailable) {
    return buildDistMissingStatusFallback({ cliHomeDir, internalServerUrl, env: daemonEnv,
      sourceRuntimeUnavailable });
  }
  const distEntrypoint = resolveDaemonStatusLoadTarget({ cliBin, cliEntrypoint, cliNodeEntrypoint, cliCommand });
  const explicitRuntimeLaunch = resolveExplicitRuntimeLaunchValidation({ cliEntrypoint, cliNodeEntrypoint, cliCommand });
  if (!explicitRuntimeLaunch.ok) {
    return buildRuntimeMissingStatusFallback({
      cliHomeDir,
      internalServerUrl,
      env: daemonEnv,
      missingPath: explicitRuntimeLaunch.path,
    });
  }
  const activeCliDir = resolveActiveCliDirForDaemonLaunch(daemonEnv);
  const { resolvedDist } = resolveGuardedLocalCliDistSelection({ cliBin, activeCliDir });
  const activeSourceDist =
    activeCliDir &&
    !String(cliEntrypoint ?? '').trim() &&
    !String(cliNodeEntrypoint ?? '').trim() &&
    !String(cliCommand ?? '').trim() &&
    !isCliDirectExecutableCommand(cliBin) &&
    resolvedDist?.ok
      ? resolvedDist.distEntrypoint
      : null;
  if (activeSourceDist && !existsSync(activeSourceDist)) {
    return buildDistMissingStatusFallback({
      cliHomeDir,
      internalServerUrl,
      env: daemonEnv,
      distEntrypoint: activeSourceDist,
    });
  }
  const daemonCommand = resolveDaemonCommandSpec({ cliBin, cliEntrypoint, cliNodeEntrypoint, cliCommand, cliCommandArgs, env: daemonEnv });
  try {
    return await runCapture(daemonCommand.command, [...daemonCommand.argsPrefix, 'daemon', 'status'], { env: omitServerOnlyEnv(daemonEnv) });
  } catch (error) {
    if (isMissingDistStatusError({ error, distEntrypoint })) {
      return buildDistMissingStatusFallback({
        cliHomeDir,
        internalServerUrl,
        env: daemonEnv,
        distEntrypoint,
      });
    }
    throw error;
  }
}

function resolveDaemonStatusLoadTarget({ cliBin, cliEntrypoint = '', cliNodeEntrypoint = '', cliCommand = '' }) {
  const explicitNodeEntrypoint = String(cliNodeEntrypoint ?? '').trim();
  if (explicitNodeEntrypoint) return explicitNodeEntrypoint;

  const explicitEntrypoint = String(cliEntrypoint ?? '').trim();
  if (explicitEntrypoint) return explicitEntrypoint;

  const distEntrypoint = resolveCliDistEntrypointFromBin(cliBin);
  if (distEntrypoint) return distEntrypoint;

  return String(cliCommand ?? '').trim();
}

function isMissingDistStatusError({ error, distEntrypoint }) {
  const text = [String(error?.message ?? error ?? ''), String(error?.err ?? ''), String(error?.out ?? '')]
    .filter(Boolean)
    .join('\n');
  const loadFailureMarkers = [
    'MODULE_NOT_FOUND',
    'ERR_MODULE_NOT_FOUND',
    'does not provide an export named',
    'Cannot find module',
  ];
  if (!loadFailureMarkers.some((marker) => text.includes(marker))) return false;
  if (distEntrypoint && text.includes(distEntrypoint)) return true;
  return text.includes('/dist/index.mjs') || text.includes('/package-dist/index.mjs');
}

function buildDistMissingStatusFallback({ cliHomeDir, internalServerUrl, env, distEntrypoint, sourceRuntimeUnavailable }) {
  const state = checkDaemonState(cliHomeDir, { serverUrl: internalServerUrl, env });
  const { statePath } = resolvePreferredStackDaemonStatePaths({ cliHomeDir, serverUrl: internalServerUrl, env });

  let stateData = null;
  try {
    if (existsSync(statePath)) {
      stateData = JSON.parse(readFileSync(statePath, 'utf-8'));
    }
  } catch {
    stateData = null;
  }

  const statusLine =
    state.status === 'running'
      ? '✓ Daemon is running'
      : state.status === 'starting'
        ? '⚠ Daemon is starting'
        : '❌ Daemon is not running';

  const redactedState =
    stateData && typeof stateData === 'object'
      ? {
          ...stateData,
          ...(Object.prototype.hasOwnProperty.call(stateData, 'controlToken') ? { controlToken: '<redacted>' } : {}),
        }
      : null;

  const lines = [
    '🩺 Happier CLI Doctor',
    '',
    '',
    '🤖 Daemon Status',
    statusLine,
  ];

  const pid = Number(stateData?.pid ?? state?.pid);
  if (Number.isFinite(pid) && pid > 0) {
    lines.push(`  PID: ${pid}`);
  }
  const startedAtRaw = stateData?.startedAt;
  const startedAtNum =
    typeof startedAtRaw === 'string'
      ? (() => {
          const trimmed = startedAtRaw.trim();
          const asNumber = Number(trimmed);
          if (Number.isFinite(asNumber)) return asNumber;
          return Date.parse(trimmed);
        })()
      : Number(startedAtRaw);
  if (Number.isFinite(startedAtNum) && startedAtNum > 0) {
    lines.push(`  Started: ${new Date(startedAtNum).toLocaleString()}`);
  }
  if (typeof stateData?.startedWithCliVersion === 'string' && stateData.startedWithCliVersion.trim()) {
    lines.push(`  CLI Version: ${stateData.startedWithCliVersion}`);
  }
  const httpPort = Number(stateData?.httpPort);
  if (Number.isFinite(httpPort) && httpPort > 0) {
    lines.push(`  HTTP Port: ${httpPort}`);
  }

  lines.push('');
  lines.push('📄 Daemon State:');
  lines.push(`Location: ${statePath}`);
  lines.push(redactedState ? JSON.stringify(redactedState, null, 2) : '(missing or unreadable)');
  lines.push('');
  lines.push(sourceRuntimeUnavailable
    ? 'ℹ️ Status read from daemon state because the retained source CLI is unavailable. Restart the daemon to prepare current source.'
    : `ℹ️ Fallback status used because CLI dist entrypoint is missing: ${distEntrypoint ?? 'unknown'}`);
  lines.push('');
  lines.push('✅ Doctor diagnosis complete!');
  return lines.join('\n');
}

function buildRuntimeMissingStatusFallback({ cliHomeDir, internalServerUrl, env, missingPath }) {
  const fallback = buildDistMissingStatusFallback({
    cliHomeDir,
    internalServerUrl,
    env,
    distEntrypoint: missingPath,
  });
  return `${fallback}\n[runtime] active runtime launch path is missing: ${missingPath}`;
}
