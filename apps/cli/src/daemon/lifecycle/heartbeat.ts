import { isPidPresent } from '@happier-dev/cli-common/process';
import type { ApiMachineClient } from '@/api/apiMachine';
import type { DaemonLocallyPersistedState, StoredCredentials } from '@/persistence';
import { logger } from '@/ui/logger';
import { gcExecutionRunMarkers } from '@/daemon/executionRunRegistry';
import { findHappyProcessByPid } from '@/daemon/doctor';
import { processGenerationProvesReuse, readProcessIdentitiesByPid, readProcessIdentityByPid } from '@/daemon/processIdentity';
import { createInstalledCliVersionReader } from '@/daemon/resolveComparableCliVersion';
import { readDaemonRestartVerifyPollMs, readDaemonRestartVerifyTimeoutMs } from '@/daemon/startupWaitDefaults';
import { configuration } from '@/configuration';
import { recoverSessionHandoffPrepareTargetJobsAfterRestart } from '@/session/handoff/prepare/sessionHandoffPrepareTargetJobStore';

import type { TrackedSession } from '../types';
import { cleanupSessionResources, type SessionAttachCleanupByKey, type SpawnResourceCleanupByKey } from '../sessions/cleanupSessionResources';
import { createOnChildExited, type ChildExit } from '../sessions/onChildExited';
import { classifyTrackedSessionProcessPresence } from '../sessions/isSessionRunnerActive';
import { readProcessRunState } from '../processRunState';
import { requestDaemonSelfRestart } from './requestDaemonSelfRestart';
import type { ManagedActivityInventory } from './managedActivity';
import { isCurrentTrackedSession, trackedSessionsForProcess, type SessionTrackingKey, type TrackedSessionMap } from '@/daemon/sessions/sessionTrackingKey';

type RequestDaemonSelfRestart = typeof requestDaemonSelfRestart;

export {
  DEFAULT_DAEMON_RESTART_VERIFY_POLL_MS,
  DEFAULT_DAEMON_RESTART_VERIFY_TIMEOUT_MS,
} from '@/daemon/startupWaitDefaults';

/** Allocator release cadence: at most one trim, and one idle confirmation while not idle, per interval. */
const ALLOCATOR_MAINTENANCE_INTERVAL_MS = 10 * 60_000;

function parsePositiveInt(rawValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeInt(rawValue: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(rawValue ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export type RetireRunnerOwnedState = (reason?: 'expired_ephemeral_runs') => Promise<void>;

function readRunTerminalTtlMs(): number {
  return parseNonNegativeInt(process.env.HAPPIER_DAEMON_EXECUTION_RUN_TERMINAL_TTL_MS, 6 * 60 * 60 * 1000);
}

/** "Which run failed?" is asked days later too. */
const KEPT_RUN_MARKER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Run visibility retirement at daemon startup, runner exit and terminal expiry. */
export async function collectEndedExecutionRunMarkers(
  trackedSessionsByKey: TrackedSessionMap,
  reason?: Parameters<RetireRunnerOwnedState>[0],
  sessionRequestCredentials?: StoredCredentials,
): Promise<void> {
  await gcExecutionRunMarkers({
    nowMs: Date.now(),
    terminalTtlMs: readRunTerminalTtlMs(),
    keptRunMarkerTtlMs: KEPT_RUN_MARKER_TTL_MS,
    expiredEphemeralRunsOnly: reason === 'expired_ephemeral_runs',
    sessionRequestCredentials,
    isPidAlive: isPidPresent,
    isPidSafeHappyProcess: async (pid) => {
      if (trackedSessionsForProcess(trackedSessionsByKey, pid).length > 0) return true;
      return Boolean(await findHappyProcessByPid(pid));
    },
  });
}

export function startDaemonHeartbeatLoop(params: Readonly<{
  trackedSessionsByKey: TrackedSessionMap;
  spawnResourceCleanupByKey: SpawnResourceCleanupByKey;
  sessionAttachCleanupByKey: SessionAttachCleanupByKey;
  getApiMachineForSessions: () => ApiMachineClient | null;
  onChildExited?: (
    pid: number,
    exit: ChildExit,
  ) => void | Promise<void>;
  onTrackedSessionHealthy?: (tracked: TrackedSession) => Promise<void>;
  /** Terminal-started foreground owners are not daemon children; their crash is observed here. */
  releaseExitedForegroundOwners?: () => Promise<void>;
  /** Refresh demanded mount and power facts that lack portable change events. */
  observePlatformFacts?: () => Promise<void>;
  /** Carries out this Machine's automatic maintenance choices inside their window. */
  runMachineMaintenance?: () => Promise<void>;
  /**
   * Retires state owned by runners that ended (managed-service projections, execution-run markers).
   * The daemon runs it on every runner exit edge; the heartbeat runs it once at startup for runners
   * that ended while no daemon was watching. The visibility pass handles
   * terminal ephemeral Runs while a reused runner stays alive.
   */
  retireEndedRunnerOwnedState?: RetireRunnerOwnedState;
  allocatorMaintenance?: Readonly<{
    activity: Pick<ManagedActivityInventory, 'readDecision' | 'getCurrentDecision'>;
    trim: () => Promise<boolean>;
  }>;
  pidSafetyDependencies?: Readonly<{
    readProcessIdentityByPidFn?: typeof readProcessIdentityByPid;
    readProcessRunStateFn?: typeof readProcessRunState;
  }>;
  fileState: DaemonLocallyPersistedState;
  currentCliVersion: string;
  isShuttingDown?: () => boolean;
  renewCredentials?: () => Promise<boolean>;
  /** A Session is starting here. Its start depends on this daemon, so a replacement waits for the next tick. */
  isSessionStarting?: () => boolean;
  /** Lets an owner that knows a replacement is due, such as a received Account key, ask for it before the next tick. */
  onReplacementCheckReady?: (check: () => Promise<void>) => void;
  requestSelfRestart?: RequestDaemonSelfRestart;
}>): NodeJS.Timeout {
  const {
    trackedSessionsByKey,
    spawnResourceCleanupByKey,
    sessionAttachCleanupByKey,
    getApiMachineForSessions,
    onChildExited,
    pidSafetyDependencies,
    fileState,
    currentCliVersion,
    isShuttingDown,
    requestSelfRestart = requestDaemonSelfRestart,
  } = params;

  const onChildExitedForPrune =
    onChildExited ??
    createOnChildExited({
      trackedSessionsByKey,
      spawnResourceCleanupByKey,
      sessionAttachCleanupByKey,
      getApiMachineForSessions,
    });

  /** Finishes a Session the host reported as ended; its first attempt can fail, for example while the Home is away. */
  const replayHostedEnd = async (tracked: TrackedSession, hosted: NonNullable<TrackedSession['hostedSession']>): Promise<void> => {
    const { pid } = tracked;
    const exit = hosted.readReportedExit();
    if (!exit) return;
    // The first observation can leave resource custody to retry. Join it,
    // then replay the same Session's evidence while it still owns cleanup.
    await hosted.observed;
    if (isShuttingDown?.() !== true && tracked.pid === pid && isCurrentTrackedSession(trackedSessionsByKey, tracked)) {
      await onChildExitedForPrune(pid, exit);
    }
  };

  const observeMissing = async (tracked: TrackedSession): Promise<void> => {
    const { pid, hostedSession: hosted } = tracked;
    if (hosted) {
      hosted.reportHostMissing();
      await replayHostedEnd(tracked, hosted);
      return;
    }
    await onChildExitedForPrune(pid, { reason: 'process-missing', code: null, signal: null });
  };

  const observeHealthySession = async (tracked: TrackedSession): Promise<void> => {
    // A Session in the shared host ends without its process, which is still healthy.
    if (tracked.hostedSession?.hasReportedCommandEnd()) {
      await replayHostedEnd(tracked, tracked.hostedSession);
      return;
    }
    if (isCurrentTrackedSession(trackedSessionsByKey, tracked)
      && isShuttingDown?.() !== true
      && typeof tracked.stopRequestedAtMs !== 'number'
      && tracked.reportMarkerCustody?.retiring !== true) {
      await params.onTrackedSessionHealthy?.(tracked);
    }
  };

  // Periodically: observe runners whose exit the daemon cannot see, and restart onto a newer installed
  // CLI. Daemon state is published on real changes by its owners, never re-written per tick.
  const heartbeatIntervalMs = parsePositiveInt(process.env.HAPPIER_DAEMON_HEARTBEAT_INTERVAL, 30_000);
  const readInstalledCliVersion = createInstalledCliVersionReader({ fallbackVersion: currentCliVersion });
  const restartVerifyTimeoutMs = readDaemonRestartVerifyTimeoutMs();
  const restartVerifyPollMs = readDaemonRestartVerifyPollMs();
  const runTerminalTtlMs = readRunTerminalTtlMs();
  let nextRunExpirySweepAtMs = Date.now() + runTerminalTtlMs;
  let heartbeatRunning = false;
  let lastAllocatorTrimAt: number | null = null;
  let lastAllocatorIdleConfirmationAt: number | null = null;
  let sessionHandoffPrepareTargetRecoveryPromise: Promise<void> | null = null;

  const ensureSessionHandoffPrepareTargetRecovery = (): Promise<void> => {
    if (sessionHandoffPrepareTargetRecoveryPromise) {
      return sessionHandoffPrepareTargetRecoveryPromise;
    }
    sessionHandoffPrepareTargetRecoveryPromise = (async () => {
      let retryDeferredRecovery = false;
      try {
        const recovery = await recoverSessionHandoffPrepareTargetJobsAfterRestart({
          activeServerDir: configuration.activeServerDir,
          nowMs: Date.now(),
        });
        retryDeferredRecovery = recovery.deferredByLiveRunnerLease;
      } catch (error) {
        retryDeferredRecovery = true;
        logger.debug('[DAEMON RUN] Failed to recover session-handoff prepare-target jobs', error);
      } finally {
        if (retryDeferredRecovery) {
          // A replacement daemon can overlap the old runner briefly. Reuse the
          // existing heartbeat cadence only until startup recovery is no longer
          // blocked; terminal and explicitly resumable jobs remain passive.
          sessionHandoffPrepareTargetRecoveryPromise = null;
        }
      }
    })();
    return sessionHandoffPrepareTargetRecoveryPromise;
  };

  // Retired workspace-replication state is owned by the workspace-sync
  // production composition, which inspects it once per installation startup
  // and fails its entry points closed with the typed legacy-state code.
  // Do not put this maintenance back into the generic heartbeat.
  void ensureSessionHandoffPrepareTargetRecovery();
  // Startup edge: runners that ended while no daemon was watching. Later exits retire their own state.
  void params.retireEndedRunnerOwnedState?.().catch(error => {
    logger.warn('[DAEMON RUN] Ended-runner state retirement at startup failed; the next runner exit retries it', { error });
  });

  const replaceDaemonIfDue = async (): Promise<void> => {
    const projectVersion = readInstalledCliVersion();
    if (isShuttingDown?.() === true) return;
    const credentialRenewed = await params.renewCredentials?.() ?? false;
    // Nothing awaits between this decision and the restart owner closing Session admission.
    if (isShuttingDown?.() === true || params.isSessionStarting?.() === true) return;
    if (!credentialRenewed && (!projectVersion || projectVersion === currentCliVersion)) return;
    logger.debug(credentialRenewed
      ? '[DAEMON RUN] Account credential renewed, handing over to a fresh daemon connection'
      : '[DAEMON RUN] Daemon is outdated, triggering self-restart with latest version');

    await requestSelfRestart({
      runtimeId: fileState.runtimeId,
      expectedCliVersion: projectVersion ?? currentCliVersion,
      ownPid: process.pid,
      timeoutMs: restartVerifyTimeoutMs,
      pollMs: restartVerifyPollMs,
      takeover: true,
    });
  };
  params.onReplacementCheckReady?.(replaceDaemonIfDue);

  const intervalHandle = setInterval(async () => {
    // During shutdown we must not mutate local daemon state (especially daemon.state.json),
    // otherwise "stop via HTTP" can race and recreate state files after cleanup.
    if (isShuttingDown?.() === true) {
      return;
    }
    // Independent of the tick's other steps, so none of them (or an overlapping tick) delays it.
    void params.releaseExitedForegroundOwners?.().catch(error => {
      logger.warn("[DAEMON RUN] Cleanup of an exited foreground owner's admission failed", { error });
    });
    void params.observePlatformFacts?.().catch(error => {
      logger.warn('[DAEMON RUN] Platform fact observation failed', { error });
    });
    void params.runMachineMaintenance?.().catch(error => {
      logger.warn('[DAEMON RUN] Machine maintenance failed', { error });
    });
    if (heartbeatRunning) {
      return;
    }
    heartbeatRunning = true;
    try {
      if (process.env.DEBUG) {
        logger.debug(`[DAEMON RUN] Health check started at ${new Date().toLocaleString()}`);
      }

      await ensureSessionHandoffPrepareTargetRecovery();
      if (isShuttingDown?.() === true) {
        return;
      }

      // One process-table sample serves this tick's tracked runner observations.
      // Node child handles remain authoritative and require no census.
      const observedPids = [...trackedSessionsByKey.values()].flatMap(tracked => {
        const child = tracked.childProcess;
        if (!tracked.windowsTerminalLaunchCustody && tracked.startedBy === 'daemon'
          && child?.pid === tracked.pid && child.exitCode === null && child.signalCode === null) return [];
        return [tracked.pid, ...(child?.pid ? [child.pid] : []),
          ...(tracked.runnerProcessIdentity ? [tracked.runnerProcessIdentity.pid] : [])];
      });
      // Stored command hashes can distinguish stopped runners. Other enrichment belongs to inventory.
      const observations = await readProcessIdentitiesByPid(observedPids, { fields: ['argv'] });
      const readIdentity: typeof readProcessIdentityByPid = pidSafetyDependencies?.readProcessIdentityByPidFn
        ?? (async pid => observations.get(pid) ?? null);
      const readRunState: typeof readProcessRunState = pidSafetyDependencies?.readProcessRunStateFn
        ?? (async pid => readProcessRunState(pid, { observedProcess: observations.get(pid) ?? null }));
      // Prune stale sessions
      for (const tracked of trackedSessionsByKey.values()) {
        const pid = tracked.pid;
        // The child handle remains authoritative until Node reports its exit.
        // A process-table observation can race that notification.
        if (tracked.windowsTerminalLaunchCustody) {
          const presence = await classifyTrackedSessionProcessPresence({
            tracked,
            readProcessRunState: readRunState,
            readProcessIdentityByPid: readIdentity,
          });
          if (isShuttingDown?.() === true) return;
          if (!isCurrentTrackedSession(trackedSessionsByKey, tracked)) continue;
          if (presence === 'absent') {
            await observeMissing(tracked);
          } else if (presence === 'present') {
            await observeHealthySession(tracked);
          } else {
            logger.infoFile('[DAEMON RUN] Pending Windows runner presence unresolved; retaining startup custody', { pid });
          }
          continue;
        }
        const childProcess = tracked.childProcess;
        if (
          tracked.startedBy === 'daemon'
          && childProcess?.pid === pid
          && childProcess.exitCode === null
          && childProcess.signalCode === null
        ) {
          await observeHealthySession(tracked);
          continue;
        }
        const runState = await readRunState(pid).catch(() => null);
        if (isShuttingDown?.() === true) return;
        if (!isCurrentTrackedSession(trackedSessionsByKey, tracked)) continue;
        if (runState === 'dead' || runState === 'zombie') {
          logger.debug(`[DAEMON RUN] Removing stale session with PID ${pid} (run state: ${runState})`);
          await observeMissing(tracked);
          continue;
        }
        if (runState === null && !isPidPresent(pid)) {
          if (isShuttingDown?.() === true) {
            return;
          }
          logger.debug(`[DAEMON RUN] Removing stale session with PID ${pid} (process no longer exists)`);
          await observeMissing(tracked);
          continue;
        }
        const expectedProcessStartTimeMs = tracked.processStartTimeMs;
        if (expectedProcessStartTimeMs === undefined) {
          await observeHealthySession(tracked);
          continue;
        }
        const processIdentity = await readIdentity(pid).catch(() => null);
        const currentTracked = trackedSessionsByKey.get(tracked.trackingKey);
        if (
          currentTracked !== tracked
          || currentTracked.processStartTimeMs !== expectedProcessStartTimeMs
        ) {
          continue;
        }
        if (!processGenerationProvesReuse(expectedProcessStartTimeMs, processIdentity?.processStartTimeMs)) {
          await observeHealthySession(tracked);
          continue;
        }
        logger.debug(
          `[DAEMON RUN] Removing stale session with PID ${pid} (process identity no longer matches)`,
        );
        if (isShuttingDown?.() === true) {
          return;
        }
        await observeMissing(tracked);
      }

      // Cleanup any spawn resources for Sessions no longer tracked.
      const cleanupKeyMapIfUntracked = async (map: ReadonlyMap<SessionTrackingKey, unknown>) => {
        for (const trackingKey of [...map.keys()]) {
          if (trackedSessionsByKey.has(trackingKey)) continue;
          await cleanupSessionResources({
            trackingKey,
            spawnResourceCleanupByKey,
            sessionAttachCleanupByKey,
          });
        }
      };

      await cleanupKeyMapIfUntracked(spawnResourceCleanupByKey);
      await cleanupKeyMapIfUntracked(sessionAttachCleanupByKey);

      if (params.retireEndedRunnerOwnedState && Date.now() >= nextRunExpirySweepAtMs) {
        nextRunExpirySweepAtMs = Date.now() + runTerminalTtlMs;
        await params.retireEndedRunnerOwnedState('expired_ephemeral_runs').catch(error => {
          logger.warn('[DAEMON RUN] Expired ephemeral Run retirement failed', { error });
        });
      }

      await replaceDaemonIfDue();

      // The idle glibc probe retained ~455 MB of its 513 MB release at +10m;
      // only another ~27 MB regrew by +20m. Reuse heartbeat instead of adding
      // a timer or paying for a trim on every 30-second maintenance tick.
      const allocatorMaintenance = params.allocatorMaintenance;
      // An idle confirmation reads every live owner (one RPC per running Session). The inventory's
      // pushed projection already follows every owner edge, so while it is not idle nothing can
      // have become idle: confirm only when it says idle, or once per maintenance interval for an
      // owner that stays unknown without a later edge.
      if (allocatorMaintenance && isShuttingDown?.() !== true
        && (lastAllocatorTrimAt === null || Date.now() - lastAllocatorTrimAt >= ALLOCATOR_MAINTENANCE_INTERVAL_MS)
        && (allocatorMaintenance.activity.getCurrentDecision().kind === 'idle'
          || lastAllocatorIdleConfirmationAt === null
          || Date.now() - lastAllocatorIdleConfirmationAt >= ALLOCATOR_MAINTENANCE_INTERVAL_MS)) {
        try {
          lastAllocatorIdleConfirmationAt = Date.now();
          if ((await allocatorMaintenance.activity.readDecision()).kind === 'idle'
            && isShuttingDown?.() !== true) {
            lastAllocatorTrimAt = Date.now();
            const startedAt = performance.now();
            const released = await allocatorMaintenance.trim();
            logger.debug('[DAEMON RUN] Allocator maintenance completed', {
              released, durationMs: performance.now() - startedAt,
            });
          }
        } catch (error) {
          logger.debug('[DAEMON RUN] Allocator maintenance failed', error);
        }
      }
    } catch (error) {
      // This is defensive: any unexpected error in the async interval callback should not permanently stop the loop.
      logger.debug('[DAEMON RUN] Heartbeat loop tick failed', error);
    } finally {
      heartbeatRunning = false;
    }
  }, heartbeatIntervalMs);

  return intervalHandle;
}
