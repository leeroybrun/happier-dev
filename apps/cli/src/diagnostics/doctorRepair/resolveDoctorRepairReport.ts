import {
  getReleaseRingPublicLabel,
  normalizePublicReleaseRingLabel,
  resolveCliInvokerNameForPublicRing,
  type PublicReleaseRingId,
  type PublicReleaseRingLabel,
} from '@happier-dev/release-runtime/releaseRings';

import { basename, dirname, join } from 'node:path';

import { configuration } from '@/configuration';
import { resolveInvokerName } from '@/cli/runtime/resolveInvokerName';
import { resolveCliVersionFromBinary } from '@/daemon/service/resolveCliVersionFromBinary';
import type { BackgroundServiceRepairPlan } from '@/diagnostics/backgroundServiceRepair';
import { resolveBackgroundServiceRepairPlanForCurrentRuntime } from '@/diagnostics/backgroundServiceRepair/resolveBackgroundServiceRepairPlanForCurrentRuntime';
import type { DaemonServiceMode } from '@/daemon/service/plan';
import type { DaemonServiceInventoryEntry } from '@/daemon/service/cli';
import { resolveDaemonServiceCliRuntimeFromEnv, resolveDaemonServiceInventoryEntries } from '@/daemon/service/cli';
import { readDoctorRuntimeInventory, type DoctorRuntimeInventory } from '@/doctor/inv/runtime';
import {
  buildDoctorSnapshotFromInventory,
  type DoctorSnapshot,
} from '@/doctor/inv/snapshot';
import { resolveDoctorRepairAuthContext } from './resolveDoctorRepairAuthContext';
import { buildDoctorRepairReport } from './buildDoctorRepairReport';
import { readLatestRelayVersion } from './relayUpdateCheck';
import type {
  AutomaticStartupEntry,
  CurrentCliInfo,
  DoctorRepairReport,
  LocalRelayEntry,
  RunningDaemonEntry,
} from './types';

/**
 * Live-system adapter that gathers inventory from existing primitives and
 * produces a `DoctorRepairReport`. Pure `buildDoctorRepairReport` is tested
 * against fixtures; this adapter is exercised via the handler + e2e tests.
 */
export async function resolveDoctorRepairReport(params: Readonly<{
  preferredMode: DaemonServiceMode;
  systemUser: string;
  onMigration?: boolean;
  /**
   * When set (e.g. via `doctor repair --server <id>`), the report is built as
   * if this server profile were active — without mutating settings. Findings
   * are scoped to that server, including absence-findings:
   *   - `server_profile_missing` when no profile matches the id
   *   - `auth_*` / `machine_not_registered_for_profile` for that profile
   *   - `automatic_startup_*` filtered to entries managing that server
   *   - `running_daemon_*` filtered to daemons targeting that server
   * Stack-level / multi-stack findings are suppressed in scoped mode.
   */
  targetServerId?: string | null;
  inventory?: DoctorRuntimeInventory;
}>): Promise<Readonly<{
  report: DoctorRepairReport;
  plan: BackgroundServiceRepairPlan;
  snapshot: DoctorSnapshot | null;
  runtime: ReturnType<typeof resolveDaemonServiceCliRuntimeFromEnv>;
  serviceInventory: readonly DaemonServiceInventoryEntry[];
}>> {
  const runtimePreview = resolveDaemonServiceCliRuntimeFromEnv({
    mode: params.preferredMode,
    systemUser: params.systemUser,
  });

  const { runtime, plan } = await resolveBackgroundServiceRepairPlanForCurrentRuntime({
    preferredMode: params.preferredMode,
    includeAllModes: runtimePreview.platform === 'linux',
    systemUser: params.systemUser,
  });

  const inventory = params.inventory ?? await readDoctorRuntimeInventory().catch(() => null);
  const runtimeSnapshot = inventory
    ? buildDoctorSnapshotFromInventory({
        inventory,
        doctorRepairReport: null,
      })
    : null;
  const serviceInventory = await resolveDaemonServiceInventoryEntries({
    runtime,
    includeAllModes: runtime.platform === 'linux',
    systemUser: params.systemUser,
  }).catch(() => []);

  const targetServerId = params.targetServerId?.trim() || null;

  const currentCli = buildCurrentCliInfo(runtime, runtimeSnapshot, inventory?.daemonStatus);
  const automaticStartup = buildAutomaticStartupEntries({
    inventory: serviceInventory,
    currentHappierHomeDir: runtime.happierHomeDir,
    plan,
    overrideActiveServerId: targetServerId,
  });
  const currentlyRunning = buildCurrentlyRunningEntries({
    daemonStatus: inventory?.daemonStatus,
    currentCliReleaseChannel: currentCli.releaseChannel,
    currentCliVersion: currentCli.version,
  });
  const localRelays = buildLocalRelayEntries(runtimeSnapshot);

  // Doctor repair is the explicit "check everything now" moment — force a
  // live refresh for both CLI and relay latest-version lookups rather than
  // relying on whatever the background auto-update notice cached.
  // The relay call is skipped entirely when no local relay is installed.
  const latestRelayVersionForCurrentChannel = localRelays.length > 0
    ? await readLatestRelayVersion(currentCli.releaseChannel, { forceRefresh: true })
    : null;

  const { activeServerUrl, authSignals, hasAnyServerProfile, targetProfileExists } =
    await resolveDoctorRepairAuthContext({ targetServerId });

  // When `--server <id>` is set, the diagnostic operates against that
  // profile. `currentServerId` controls finding generation for things like
  // `automatic_startup_legacy_pinned_current_server` (legacy-pinned-to-active),
  // so we redirect it to the requested server even though `runtime.instanceId`
  // still reflects the actual configured active.
  const effectiveServerId = targetServerId ?? runtime.instanceId;

  const report = await buildDoctorRepairReport({
    currentCli,
    automaticStartup,
    currentlyRunning,
    localRelays,
    plan,
    currentServerId: effectiveServerId,
    preferredMode: params.preferredMode,
    latestRelayVersionForCurrentChannel,
    activeServerUrl,
    authSignals,
    hasAnyServerProfile,
    platform: runtime.platform,
    uid: runtime.uid ?? null,
    forceRefreshLatestCli: true,
    onMigration: params.onMigration,
    targetServerId,
    targetProfileExists,
  });

  const snapshot = inventory
    ? buildDoctorSnapshotFromInventory({
        inventory,
        doctorRepairReport: report,
      })
    : null;

  return { report, plan, snapshot, runtime, serviceInventory };
}

// ─────────────────────────────────────────────────────────────

function buildCurrentCliInfo(
  runtime: ReturnType<typeof resolveDaemonServiceCliRuntimeFromEnv>,
  snapshot: DoctorSnapshot | null,
  rawDaemonStatus?: DoctorRuntimeInventory['daemonStatus'],
): CurrentCliInfo {
  const ringId = (runtime.channel ?? configuration.publicReleaseRing ?? 'stable') as PublicReleaseRingId;
  const releaseChannel = getReleaseRingPublicLabel(ringId);
  // best-effort: pull binary path from snapshot if present
  const snapshotDaemon = snapshot?.daemonStatus?.daemon ?? null;
  const rawDaemon = rawDaemonStatus?.daemon ?? null;
  const binaryPath = runtime.entryPath
    || (rawDaemon as { binaryPath?: string } | null)?.binaryPath
    || (snapshotDaemon as { binaryPath?: string } | null)?.binaryPath
    || null;
  // Prefer the version from the INSTALLED CLI's package.json (the binary
  // launchd will actually run) over the bundled `configuration.currentCliVersion`.
  // When the user is invoking from a local-dev build, the two can disagree
  // (e.g. repo package.json = `0.2.5`, installed package.json = `0.2.5-dev.15.1`),
  // and the installed one is what matters for version-stale comparisons and
  // for the user's mental model of "what did I just install?".
  const installedVersion = readInstalledCliVersion(binaryPath, runtime.platform);
  const version = installedVersion
    ?? (String(configuration.currentCliVersion ?? '').trim() || '(unknown)');

  const shim = resolveCliInvokerNameForPublicRing(ringId);
  // Prefer the actual invocation name (matches the binary the user ran) so
  // repair copy can suggest commands the user can copy-paste verbatim.
  // Fall back to the channel-derived shim.
  const invoker = resolveInvokerName() ?? shim;
  return {
    releaseChannel,
    ringId,
    version,
    binaryPath,
    shim,
    invoker,
    pathWinnerShim: null,
    pathWinnerResolvesToThisBinary: null,
  };
}

/**
 * Resolve the version of the CLI actually installed at `entryPath` by
 * spawning the installed shim with `--version`. Uses the same helper that
 * fills `configuredCliVersion` on background-service inventory rows — one
 * code path for "ask the installed CLI which version it is", no parallel
 * package.json / symlink parsers to keep in sync.
 *
 * Why this matters: in local-dev invocations (`node apps/cli/bin/happier.mjs`),
 * `configuration.currentCliVersion` is the REPO package.json's version (e.g.
 * `0.2.5`), but the INSTALLED CLI at `~/.happier/cli-dev/current/...` can be
 * something like `0.2.5-dev.15.1`. For "did the user install a new CLI?" we
 * want the installed version, not the loaded-from-repo bundled constant.
 *
 * `entryPath` is the Node entrypoint path (`<installRoot>/current/package-dist/index.mjs`).
 * The shim we invoke sits two directories up: `<installRoot>/current/happier`
 * on unix, `<installRoot>\current\happier.exe` on Windows.
 */
function readInstalledCliVersion(entryPath: string | null, platform: NodeJS.Platform): string | null {
  const resolvedPath = String(entryPath ?? '').trim();
  if (!resolvedPath) return null;
  if (looksLikeCliBinaryPath(resolvedPath, platform)) {
    return resolveCliVersionFromBinary({ binaryPath: resolvedPath, platform });
  }
  const currentDir = dirname(dirname(resolvedPath));
  const shim = platform === 'win32' ? 'happier.exe' : 'happier';
  return resolveCliVersionFromBinary({ binaryPath: join(currentDir, shim), platform });
}

function looksLikeCliBinaryPath(path: string, platform: NodeJS.Platform): boolean {
  const base = basename(path).toLowerCase();
  if (platform === 'win32') {
    return base === 'happier.exe' || base === 'hprev.exe' || base === 'hdev.exe';
  }
  return base === 'happier' || base === 'hprev' || base === 'hdev';
}

function buildAutomaticStartupEntries(params: Readonly<{
  inventory: readonly DaemonServiceInventoryEntry[];
  currentHappierHomeDir: string | null | undefined;
  plan: BackgroundServiceRepairPlan;
  /**
   * When set, default-following entries' `managedServerIds` reflect this
   * override instead of `configuration.activeServerId`. Used by
   * `doctor repair --server <id>` to scope findings to a specific profile.
   */
  overrideActiveServerId?: string | null;
}>): readonly AutomaticStartupEntry[] {
  const normalizeHome = (value: string | null | undefined) => {
    const v = String(value ?? '').trim();
    return v || null;
  };
  const currentHome = normalizeHome(params.currentHappierHomeDir);

  // Build a lookup of "is legacy channel scoped" by path, by rerunning the
  // same detection used inside the plan builder (lean on a small signature).
  const legacyPaths = new Set(
    params.plan.existingServices
      .filter((s) => {
        const label = String(s.label ?? '').trim().toLowerCase();
        const filename = String(s.path ?? '').toLowerCase().split(/[\\/]+/).pop() ?? '';
        const canonicalLabels = new Set([
          'happier-daemon.default',
          'com.happier.cli.daemon.default',
          'happier\\happier-daemon.default',
        ]);
        const canonicalFiles = new Set([
          'happier-daemon.default.service',
          'com.happier.cli.daemon.default.plist',
          'com.happier.cli.daemon.default',
          'happier-daemon.default.ps1',
        ]);
        if (canonicalLabels.has(label) || canonicalFiles.has(filename)) return false;
        if (s.targetMode !== 'default-following') return false;
        if (label.endsWith('.default')) return true;
        if (filename.endsWith('.default.service') || filename.endsWith('.default.plist') || filename.endsWith('.default.ps1')) return true;
        return false;
      })
      .map((s) => s.path),
  );

  // `installedDefinitionMatchesExpected` lives on the plan's existingServices,
  // not on the inventory rows. Join on `path`.
  const matchesExpected = new Map<string, boolean | null>();
  for (const s of params.plan.existingServices) {
    matchesExpected.set(s.path, s.installedDefinitionMatchesExpected ?? null);
  }
  const happierHomeByPath = new Map<string, string | null>();
  for (const s of params.plan.existingServices) {
    happierHomeByPath.set(s.path, s.happierHomeDir ?? null);
  }

  // For default-following services, resolve `managedServerIds` and the
  // effective relay URL from the currently-active profile — the service's
  // own `serverId` field is a sentinel ('default') that doesn't reflect
  // reality, and `relayUrl` isn't stored in the plist for default-following.
  // `overrideActiveServerId` lets `doctor repair --server <id>` scope this
  // resolution to a specific profile without mutating settings.
  const activeServerId = String(params.overrideActiveServerId ?? configuration.activeServerId ?? '').trim() || null;
  const activeRelayUrl = String(configuration.serverUrl ?? '').trim() || null;

  return params.inventory.map((e): AutomaticStartupEntry => {
    const ringId = e.ring as PublicReleaseRingId;
    const releaseChannel = getReleaseRingPublicLabel(ringId);
    const home = normalizeHome(happierHomeByPath.get(e.path) ?? null);
    const isForeignHome = currentHome !== null && home !== null && currentHome !== home;
    const managedServerIds: readonly string[] = e.targetMode === 'default-following'
      ? (activeServerId ? [activeServerId] : [])
      : [e.serverId];
    const relayUrl = e.relayUrl
      ?? (e.targetMode === 'default-following' ? activeRelayUrl : null);
    return {
      serverId: e.serverId,
      name: e.name,
      releaseChannel,
      ringId,
      mode: (e.mode ?? 'user'),
      targetMode: e.targetMode,
      relayUrl,
      running: typeof e.running === 'boolean' ? e.running : null,
      configuredCliVersion: e.configuredCliVersion ?? null,
      runningCliVersion: e.runningCliVersion ?? null,
      path: e.path,
      happierHomeDir: home,
      isForeignHome,
      installedDefinitionMatchesExpected: matchesExpected.get(e.path) ?? null,
      isLegacyChannelScoped: legacyPaths.has(e.path),
      managedServerIds,
    };
  });
}

/**
 * Infer the public release channel from a version string when the daemon
 * didn't record `startedWithPublicReleaseChannel` explicitly. Looks at the
 * semver prerelease tag:
 *   0.2.1-preview.4227 → 'preview'
 *   0.2.5-dev.14.1     → 'dev'
 *   0.2.5              → 'stable'
 *   (empty)            → null
 */
function inferReleaseChannelFromVersion(version: string | null | undefined): PublicReleaseRingLabel | null {
  const v = String(version ?? '').trim().toLowerCase();
  if (!v) return null;
  if (/-(?:dev|publicdev|internaldev)(?:[.\-]|$)/.test(v)) return 'dev';
  if (/-(?:preview|internalpreview|canary)(?:[.\-]|$)/.test(v)) return 'preview';
  if (/^\d+\.\d+\.\d+(?:\+[\w.]+)?$/.test(v)) return 'stable';
  return null;
}

function buildCurrentlyRunningEntries(params: Readonly<{
  /** Recorded facts, not the wire snapshot: the wire has no alpha channel. */
  daemonStatus: DoctorRuntimeInventory['daemonStatus'];
  currentCliReleaseChannel: PublicReleaseRingLabel;
  currentCliVersion: string;
}>): readonly RunningDaemonEntry[] {
  const daemon = params.daemonStatus?.daemon ?? null;
  if (!daemon || daemon.running !== true) return [];
  const explicit = normalizePublicReleaseRingLabel(daemon.startedWithPublicReleaseChannel) || null;
  // If the daemon didn't record the channel, infer from its version string.
  const normalized = explicit ?? inferReleaseChannelFromVersion(daemon.startedWithCliVersion);
  const matches = normalized === params.currentCliReleaseChannel
    && daemon.startedWithCliVersion === params.currentCliVersion;
  const startedBy = daemon.serviceManaged === true
    ? 'automatic-startup'
    : daemon.serviceManaged === false
      ? 'manual'
      : 'unknown';
  const serverId = String((params.daemonStatus?.server as { activeServerId?: string })?.activeServerId ?? 'default').trim() || 'default';
  // Resolve the relay URL the daemon is connected to. If the daemon is on
  // the currently-active profile we can read the URL straight off
  // `configuration` (already loaded). Otherwise fall back to deriving it
  // from loopback-style serverIds (`127.0.0.1-<port>`) — the common shape
  // for local relay profiles.
  const relayUrl = serverId === configuration.activeServerId
    ? (configuration.serverUrl ?? null)
    : (relayUrlFromLoopbackServerId(serverId) ?? null);
  return [{
    serverId,
    pid: daemon.pid ?? 0,
    httpPort: (daemon as { httpPort?: number }).httpPort ?? null,
    startedBy,
    startedWithReleaseChannel: normalized,
    startedWithCliVersion: daemon.startedWithCliVersion ?? null,
    matchesCurrentCli: matches,
    staleStateFile: false,
    relayUrl,
  }];
}

function relayUrlFromLoopbackServerId(serverId: string): string | null {
  const match = String(serverId ?? '').match(/^(?:127\.0\.0\.1|localhost)-(\d+)(?:-\d+)?$/);
  if (!match) return null;
  return `http://127.0.0.1:${match[1]}`;
}

function buildLocalRelayEntries(snapshot: DoctorSnapshot | null): readonly LocalRelayEntry[] {
  const localRelays = snapshot?.localRelays?.relays ?? [];
  const legacyRelays = (snapshot as { relays?: { happier?: { relays?: readonly Readonly<{
    ring?: unknown;
    scope?: unknown;
    installed?: unknown;
    version?: unknown;
    serviceActive?: unknown;
    serviceEnabled?: unknown;
    healthy?: unknown;
    relayUrl?: unknown;
  }>[] } } } | null)?.relays?.happier?.relays ?? [];
  const out: LocalRelayEntry[] = [];
  for (const r of localRelays) {
    if (r.installed !== true) continue;
    const channel = r.releaseChannel as PublicReleaseRingLabel;
    if (channel !== 'stable' && channel !== 'preview' && channel !== 'dev') continue;
    const ringId: PublicReleaseRingId = channel === 'stable' ? 'stable' : channel === 'preview' ? 'preview' : 'publicdev';
    out.push({
      releaseChannel: channel,
      ringId,
      mode: r.id === `${channel}:system` ? 'system' : 'user',
      version: r.version ?? null,
      serviceActive: typeof r.running === 'boolean' ? r.running : null,
      serviceEnabled: typeof r.serviceEnabled === 'boolean' ? r.serviceEnabled : null,
      healthy: typeof r.healthy === 'boolean' ? r.healthy : null,
      relayUrl: r.relayUrl ?? null,
      port: typeof r.port === 'number' ? r.port : null,
      installRoot: r.installRoot ?? null,
    });
  }
  for (const r of legacyRelays) {
    if (r.installed !== true) continue;
    const channel = r.ring as PublicReleaseRingLabel;
    if (channel !== 'stable' && channel !== 'preview' && channel !== 'dev') continue;
    const ringId: PublicReleaseRingId = channel === 'stable' ? 'stable' : channel === 'preview' ? 'preview' : 'publicdev';
    out.push({
      releaseChannel: channel,
      ringId,
      mode: r.scope === 'system' ? 'system' : 'user',
      version: typeof r.version === 'string' ? r.version : null,
      serviceActive: typeof r.serviceActive === 'boolean' ? r.serviceActive : null,
      serviceEnabled: typeof r.serviceEnabled === 'boolean' ? r.serviceEnabled : null,
      healthy: typeof r.healthy === 'boolean' ? r.healthy : null,
      relayUrl: typeof r.relayUrl === 'string' ? r.relayUrl : null,
      port: null,
      installRoot: null,
    });
  }
  return out;
}
