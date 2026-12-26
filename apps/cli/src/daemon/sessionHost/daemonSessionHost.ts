import { raceWithAbort } from '@happier-dev/cli-common/plugins/http';
import { publishLocalSessionHostHomeFeatures } from '@/session/transport/rpc/localSessionRpcChannel';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';

import { isPidPresent } from '@happier-dev/cli-common/process';
import { resolveSessionAutoResumeAdmissionV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';

import type { SpawnFailureLimitsReader } from '@/processes/spawnFailure/classifySpawnFailure';
import { SPAWN_SESSION_ERROR_CODES, type SpawnSessionResult } from '@/session/shared/spawnSessionContract';
import {
  LOCAL_SESSION_PEER_REFUSED,
  SESSION_HOST_READY_LINE,
  addLocalSessionHostSession,
  endLocalSessionHostSession,
  hasLocalSessionHostEndpoint,
  handOverLocalSessionHost,
  holdLocalSessionHost,
  listLocalSessionHostPids,
  publishLocalSessionHostAccountCurrentness,
  readIdleLocalSessionHost,
  readLocalSessionHostLiveWork,
  removeExitedSessionHostDescriptor,
  stopIdleLocalSessionHost,
  watchLocalSessionHostSession,
  type LocalSessionHostEndResult,
  type LocalSessionHostSession,
  type SessionHostCommandEnd,
  type SessionHostAddRequest,
} from '@/session/transport/rpc/localSessionRpcChannel';
import { configuration } from '@/configuration';
import { terminateProcessTree } from '@/processes/terminate/terminateProcessTree';
import { logger } from '@/ui/logger';
import type { HappyCliSubprocessLaunchOptions } from '@/utils/spawnHappyCLI';

import { buildDaemonOwnedSpawnChildEnv } from '../spawn/daemonOwnedSpawnChildEnvironment';
import { launchDetachedHappierProcess } from '../spawn/launchDetachedHappierProcess';
import { buildChildExitBeforeWebhookFailure } from '../spawn/childStderrDiagnostic';
import type { ChildExit } from '../sessions/onChildExited';
import { waitForTrackedRunnerProcessesExit } from '../sessions/waitForTrackedRunnerProcessesExit';
import type { TrackedSession } from '../types';
import { SessionInputLiveWorkSchema } from '@/agent/runtime/session/input/sessionInputLiveWorkSchema';
import type { SessionInputLiveWork } from '@/agent/runtime/session/input/_types';

const SESSION_HOST_COMMAND = 'session-host';
const SESSION_HOST_READY_PATTERN = new RegExp(`^${SESSION_HOST_READY_LINE} (\\d+)$`);

/** Whether a process command line is this daemon's session host (`happier session-host`). */
export function isSessionHostProcessCommand(command: string | undefined): boolean {
  return typeof command === 'string' && command.trim().split(/\s+/).includes(SESSION_HOST_COMMAND);
}

/** One Session running in the daemon's session host. */
export type HostedSessionHandle = Readonly<{
  hostPid: number;
  /**
   * This Session's end, re-observed by key after an interrupted connection. A crashed host
   * ends each of its Sessions with its exit code or signal (`hostLost`).
   */
  ended: Promise<HostedSessionEnd>;
  /** False if Stop lost its observer. The Session itself may still be running. */
  waitForCommandEnd(): Promise<boolean>;
  /** The exact Session command's end was reported over its host connection, or its Stop ended a host nobody can reach. */
  hasReportedCommandEnd(): boolean;
  /** Physical host absence observed by the daemon's process census. */
  reportHostMissing(): void;
  /** Signal only this command. A request is not an observed exit. */
  end(lifecycleStateReason?: SessionLifecycleStateReason, stoppedByPerson?: true): Promise<LocalSessionHostEndResult>;
}>;

export type HostedSessionEnd = Readonly<{ exitCode: number | null; signal: NodeJS.Signals | null; hostLost: boolean; failureCause?: SessionHostCommandEnd['failureCause'] }>;

export type NotifyInFlightHostLaunchCancellation = (result: Extract<SpawnSessionResult, { type: 'error' }>) => void;

export type DaemonSessionHost = Readonly<{
  /** Whether a session host process is already live and accepting Sessions without launching a new process. */
  isRunning?(): boolean;
  /** A current host can receive late reports even when it has no tracked Sessions. */
  isCurrentHostProcess?(pid: number): boolean;
  /**
   * Ensure the session host process exists (launched through the daemon's runner launch owner),
   * then add this Session to it. No process is started when the host already runs.
   * After dispatch, cancellation ends the caller's wait while Add keeps its true admission outcome.
   */
  addSession(
    request: SessionHostAddRequest,
    source?: SessionHostAccountCurrentnessSource,
    signal?: AbortSignal,
    notifyInFlightCancellation?: NotifyInFlightHostLaunchCancellation,
  ): Promise<
    | Readonly<{ status: 'added'; session: HostedSessionHandle }>
    | Readonly<{ status: 'failed' | 'refused' | 'cancelled'; result: SpawnSessionResult }>
  >;
  /**
   * A Session is about to be created on this Machine (New Session intent): ensure the host (the same
   * single launch as an add; nothing starts when one runs) and hold it. An intent may preload the
   * runner. An admitted Spawn holds only the host so runner preload cannot get ahead of its Add.
   * Resolves when `signal` aborts or the host is gone.
   */
  prestart(signal: AbortSignal, options?: Readonly<{ preloadRunner: false }>): Promise<void>;
  /** After daemon readiness, keep one unused host with its runner modules loaded. */
  setIdleWarmth(enabled: boolean, canAllocate?: () => boolean): Promise<void>;
  /** Read the current host through its own admission owner for automatic memory reclaim. */
  readIdleHost(signal: AbortSignal): Promise<Readonly<{ pid: number; stop(signal: AbortSignal): Promise<boolean> }> | undefined>;
  /** Daemon shutdown retires an idle host. Live Sessions keep their host for reattachment. */
  stopIdleHost(): Promise<void>;
  /**
   * Daemon restart: the reattached Sessions whose process is a live session host (marker pid,
   * birth and command identity) are hosted Sessions again — Stop goes through the host and each
   * Session's end is observed for that Session only — and that host takes new Sessions.
   * Also reconciles host descriptors that have no live Session to re-observe.
   * Returns how many Sessions were adopted.
   */
  adoptReattachedSessions(input: Readonly<{
    trackedSessions: Iterable<TrackedSession>;
    observeExit: (pid: number, exit: ChildExit) => void | Promise<void>;
    readPersistedLifecycle: (sessionId: string, tracked: TrackedSession) => Promise<Readonly<{
      metadata: Record<string, unknown> | null;
      archivedAt: unknown;
    }>>;
    stopReattachedSession: (sessionId: string, tracked: TrackedSession) => Promise<void>;
    /** The re-adopted Session's current live work, read once from its host (a restarted daemon holds no push). */
    observeLiveWork?: (tracked: TrackedSession, liveWork: SessionInputLiveWork) => void;
    /**
     * Whether a live host still serves this daemon's Sessions as a new one would. A host from before a CLI
     * update or before the Account key arrived hands its Sessions over to a current host and exits (see the handover).
     */
    isCurrentHost?: (tracked: TrackedSession) => boolean;
  }>): number;
}>;

export type SessionHostAccountCurrentnessSource = Omit<Parameters<typeof publishLocalSessionHostAccountCurrentness>[0], 'hostPid'>;

export type SessionHostHomeFeaturesSource = Omit<Parameters<typeof publishLocalSessionHostHomeFeatures>[0], 'hostPid'>;

type ReadAccountCurrentnessSource = (
  account: NonNullable<NonNullable<SessionHostAddRequest['launch']>['account']>,
) => SessionHostAccountCurrentnessSource | undefined;

type HostExit = Readonly<{ code: number | null; signal: NodeJS.Signals | null }>;
type HostLaunchResult = RunningHost | Extract<SpawnSessionResult, { type: 'error' }>;
type HostLaunch = { outcome: Promise<HostLaunchResult>; host: RunningHost | null; shutdown?: AbortController };
type RunningHost = Readonly<{
  pid: number;
  /** The process birth of an adopted host, from its Sessions' markers. */
  processStartTimeMs?: number;
  isRunning(): boolean;
  /** The owned launch's process exit; adopted hosts have no child to reap. */
  exited: Promise<HostExit> | null;
  subscribeExit(listener: (exit: HostExit | null) => void): () => void;
  reportMissing(): void;
}>;

function createRunningHost(pid: number, launch?: Readonly<{ pid: number; exited: Promise<HostExit> }>,
  processStartTimeMs?: number): RunningHost {
  let awaitingChild = launch !== undefined;
  let observedMissing = false;
  let hostExit: HostExit | null | undefined;
  const exitListeners = new Set<(exit: HostExit | null) => void>();
  const finish = (exit: HostExit | null) => {
    if (hostExit !== undefined) return;
    hostExit = exit;
    for (const listener of exitListeners) listener(exit);
    exitListeners.clear();
  };
  if (launch) void launch.exited.then(exit => {
    awaitingChild = false;
    // A separate supervisor relays the target's exit as a numeric status.
    // Its own signal supplies no signal evidence about the READY process.
    if (launch.pid === pid || exit.signal === null) finish(exit);
    else if (observedMissing || !isPidPresent(pid)) finish(null);
  });
  return {
    pid,
    ...(processStartTimeMs === undefined ? {} : { processStartTimeMs }),
    exited: launch?.exited ?? null,
    isRunning: () => hostExit === undefined && (awaitingChild || isPidPresent(pid)),
    reportMissing: () => {
      if (awaitingChild) {
        observedMissing = true;
        return;
      }
      finish(null);
    },
    subscribeExit: (listener) => {
      if (hostExit === undefined) exitListeners.add(listener);
      else listener(hostExit);
      return () => { exitListeners.delete(listener); };
    },
  };
}

/** Wait for the host's exit as long as a Stop waits for a runner's. */
function waitForHostExit(host: RunningHost): Promise<boolean> {
  return waitForTrackedRunnerProcessesExit({
    runners: [{ pid: host.pid }],
    timeoutMs: configuration.daemonStopSessionWaitForExitMs,
    pollIntervalMs: configuration.daemonStopSessionWaitForExitPollIntervalMs,
  });
}

/**
 * A host gives up its endpoint only to exit. One that stays behind (its hand-over hangs) can't be reached by anybody:
 * it is ended by its exact process, like a crash, so its Sessions respawn and adopt the Agents their holders kept.
 * True once the host is gone.
 */
async function endHostWithoutEndpoint(host: RunningHost): Promise<boolean> {
  if (host.processStartTimeMs === undefined || !host.isRunning() || hasLocalSessionHostEndpoint(host.pid)) return false;
  if (!await waitForHostExit(host)) {
    logger.warn('[DAEMON RUN] Session host stayed behind after it gave up its endpoint; ending its process', { hostPid: host.pid });
    // No first signal it could answer: that would end the Agents of its other Sessions.
    const result = await terminateProcessTree({
      targets: [{ pid: host.pid, start: { startTimeMs: host.processStartTimeMs } }], tree: false, policy: 'kill',
    });
    if (result.outcomes.some(({ outcome }) => outcome === 'refused' || outcome === 'survived')) return false;
  }
  host.reportMissing();
  return true;
}

/** One Session's handle on its host, whatever daemon launched the host. */
function createHostedSessionHandle(host: RunningHost, trackingKey: string, session: LocalSessionHostSession) {
  type Observation = { stream: LocalSessionHostSession; completion: Promise<boolean> };
  const end = Promise.withResolvers<HostedSessionEnd>();
  let hostExit: HostExit | null | undefined;
  let reportedCommandEnd = false;
  let active: Observation | undefined;
  const watch = () => watchLocalSessionHostSession({ hostPid: host.pid, trackingKey });
  const settleHostLoss = (): boolean => {
    if (hostExit === undefined) return false;
    end.resolve({ exitCode: hostExit?.code ?? null, signal: hostExit?.signal ?? null, hostLost: true });
    return true;
  };

  function observe(stream: LocalSessionHostSession): Observation {
    const observation = { stream, completion: observeEnd() };
    async function observeEnd(): Promise<boolean> {
      let result = await stream.ended;
      // A disconnected response does not imply a dead command. Rejoin it once by key,
      // never replay Add or spin when the replacement stream also breaks.
      if (result.exitCode === null && !result.notHosted && await stream.admitted && host.isRunning()) {
        observation.stream = watch();
        result = await observation.stream.ended;
      }
      const { exitCode, failureCause, notHosted } = result;
      if (exitCode !== null || notHosted) {
        reportedCommandEnd = exitCode !== null;
        end.resolve({ exitCode, signal: null, hostLost: false, ...(failureCause ? { failureCause } : {}) });
        return true;
      }
      if (hostExit === undefined && !host.isRunning()) host.reportMissing();
      if (settleHostLoss()) return true;
      // The host may still be serving this Session. Release a pending Stop, retaining
      // custody until the next explicit request or a proven process exit.
      active = undefined;
      logger.warn('[DAEMON RUN] Hosted Session observation unavailable; retaining custody', { trackingKey });
      return false;
    }
    return observation;
  }

  active = observe(session);
  const unsubscribe = host.subscribeExit(exit => {
    hostExit = exit;
    // The peer's socket drains on exit. Give its active response a chance to
    // deliver the command's exact end before falling back to physical loss.
    if (!active) settleHostLoss();
  });
  void end.promise.then(unsubscribe);
  return {
    hostPid: host.pid,
    hasReportedCommandEnd: () => reportedCommandEnd,
    ended: end.promise,
    reportHostMissing: host.reportMissing,
    waitForCommandEnd: () => active?.completion ?? Promise.resolve(hostExit !== undefined),
    end: async (lifecycleStateReason?: SessionLifecycleStateReason, stoppedByPerson?: true): Promise<LocalSessionHostEndResult> => {
      if (!active && !host.isRunning()) return { status: 'host_unavailable' };
      if (await endHostWithoutEndpoint(host)) {
        reportedCommandEnd = true;
        return { status: 'termination_requested' };
      }
      const { stream } = active ??= observe(watch());
      if (!await stream.admitted) {
        const refusal = await stream.ended;
        if (refusal.admissionFailure?.code === LOCAL_SESSION_PEER_REFUSED) return { status: 'peer_refused' };
        return { status: refusal.notHosted ? 'not_hosted' : 'termination_unavailable' };
      }
      const result = await endLocalSessionHostSession({ hostPid: host.pid, trackingKey,
        ...(lifecycleStateReason ? { lifecycleStateReason } : {}), ...(stoppedByPerson ? { stoppedByPerson } : {}) });
      if (result.status !== 'termination_requested') {
        logger.warn('[DAEMON STOP] Hosted Session end refused', { hostPid: host.pid, trackingKey, status: result.status });
      }
      return result;
    },
  };
}

/**
 * The owned launch resolves on READY, child exit, or daemon shutdown. Only READY names the host
 * pid: the spawned process may be a launch supervisor (Linux scope exec).
 */
function waitForHostReady(child: ChildProcess, exited: Promise<HostExit>, shutdown: AbortSignal): Promise<number | null | 'shutdown'> {
  if (shutdown.aborted) return Promise.resolve('shutdown');
  return new Promise((resolve) => {
    let settled = false;
    let rl: ReturnType<typeof createInterface> | null = null;
    const onShutdown = () => finish('shutdown');
    const finish = (ready: number | null | 'shutdown') => {
      if (settled) return;
      settled = true;
      shutdown.removeEventListener('abort', onShutdown);
      rl?.close();
      rl = null;
      if (typeof ready === 'number') child.stdout?.resume();
      resolve(ready);
    };
    shutdown.addEventListener('abort', onShutdown, { once: true });
    if (child.stdout) {
      rl = createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        const match = SESSION_HOST_READY_PATTERN.exec(line);
        if (match) finish(Number(match[1]));
      });
    }
    void exited.then(() => finish(null));
  });
}

/**
 * The daemon's one session host: at most one host process runs at a time; Sessions are added to it
 * over its owner-only local endpoint. A host that exited or was retired
 * is replaced by a new one on the next add.
 */
export function createDaemonSessionHost(params: Readonly<{
  processEnv: NodeJS.ProcessEnv;
  directory: string;
  runnerLaunchOptions?: HappyCliSubprocessLaunchOptions;
  readSpawnFailureLimits?: SpawnFailureLimitsReader;
  readAccountCurrentnessSource?: ReadAccountCurrentnessSource;
  homeFeaturesSource?: SessionHostHomeFeaturesSource;
  logDebug: (message: string, payload?: unknown) => void;
}>): DaemonSessionHost {
  let currentHost: HostLaunch | null = null;
  const usedHosts = new WeakSet<RunningHost>();
  const homeFeaturesStreams = new WeakMap<RunningHost, ReturnType<typeof publishLocalSessionHostHomeFeatures>>();
  type CurrentnessStream = SessionHostAccountCurrentnessSource & {
    connection: ReturnType<typeof publishLocalSessionHostAccountCurrentness>;
    activeSessions: number;
  };
  const currentnessStreams = new WeakMap<RunningHost, Map<string, CurrentnessStream>>();
  let standby: RunningHost | null = null;
  let warmEnabled = false;
  let canAllocateWarmHost = () => true;
  let warmthWork = Promise.resolve();
  let releaseWarmHold: (() => void) | null = null;
  let descriptorReconciliation = Promise.resolve();

  const launchHost = async (shutdown: AbortSignal): Promise<HostLaunchResult> => {
    const launched = await launchDetachedHappierProcess({
      args: ['session-host'],
      directory: params.directory,
      processEnv: params.processEnv,
      // The host serves the daemon's Home and server; ambient session-control keys are stripped.
      extraEnv: buildDaemonOwnedSpawnChildEnv(),
      ...(params.runnerLaunchOptions ? { runnerLaunchOptions: params.runnerLaunchOptions } : {}),
      ...(params.readSpawnFailureLimits ? { readSpawnFailureLimits: params.readSpawnFailureLimits } : {}),
      logDebug: params.logDebug,
    });
    if (launched.status !== 'launched') {
      return launched.result.type === 'error' ? launched.result : {
        type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED, errorMessage: 'Session host launch failed',
      };
    }
    const { child, pid: launchedPid } = launched.launch;
    // The detached launch owner has already handled an OS spawn failure. Once
    // there is a PID, the child exit ends readiness and the host's Sessions.
    const exited = new Promise<HostExit>((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    const ready = await waitForHostReady(child, exited, shutdown);
    const pid = typeof ready === 'number' ? ready : null;
    params.logDebug('[DAEMON RUN] Session host launched', { launchedPid, pid });
    if (pid === null) {
      if (ready === 'shutdown' && child.exitCode == null && child.signalCode == null) {
        if (launched.launch.linuxLaunchUnit) {
          // The detached Linux launch creates its own group. systemd-run execs
          // scope-exec in that group, and scope-exec's target inherits it. Signal
          // both even if the target is forked while shutdown reaches the wrapper.
          const closed = Promise.withResolvers<void>();
          const onClose = () => closed.resolve();
          child.once('close', onClose);
          try {
            process.kill(-launchedPid, 'SIGKILL');
            // Both the wrapper and its host inherit the launch pipes.
            await closed.promise;
          } catch (error) {
            if (!(error instanceof Error) || !('code' in error) || error.code !== 'ESRCH') throw error;
          } finally {
            child.off('close', onClose);
          }
        } else if (!child.kill('SIGKILL') && isPidPresent(launchedPid)) {
          throw new Error('Unready Session host could not be terminated');
        }
      }
      const exit = await exited;
      launched.launch.flushDiagnostics();
      const stderr = launched.launch.readStderr();
      return buildChildExitBeforeWebhookFailure({ pid: launchedPid, ...exit,
        stderrHead: stderr.head, failureCause: stderr.failureCause });
    }
    const host = createRunningHost(pid, { pid: launchedPid, exited });
    host.subscribeExit(exit => {
      // Census can prove the old host exited by finding a reused PID.
      if (exit === null) return;
      void removeExitedSessionHostDescriptor(pid).catch((error: unknown) => {
        params.logDebug('[DAEMON RUN] Exited session host descriptor not removed', { pid, error });
      });
    });
    return host;
  };

  const ensureHost = async (): Promise<HostLaunchResult> => {
    const pending = currentHost;
    if (pending) {
      const existing = await pending.outcome;
      if ('type' in existing) return existing;
      if (currentHost !== pending) return await ensureHost();
      if (existing.isRunning()) return existing;
    }
    // Adds, intents and warmth share this launch and its readiness outcome.
    const shutdown = new AbortController();
    const launched: HostLaunch = { outcome: launchHost(shutdown.signal), host: null, shutdown };
    currentHost = launched;
    try {
      const outcome = await launched.outcome;
      if (!('type' in outcome)) launched.host = outcome;
      return outcome;
    } finally {
      // Existing waiters keep this launch's outcome. The next Add may start a host.
      if (!launched.host && currentHost === launched) currentHost = null;
    }
  };

  const retireIdleHost = async (host: RunningHost): Promise<boolean> => {
    if (currentHost?.host !== host || !host.isRunning()) return false;
    const stop = await stopIdleLocalSessionHost(host.pid);
    // This daemon's replacement took over while the host was starting: the host refuses this daemon, and the new one
    // doesn't know it. No Session was ever given to it, so the daemon that launched it ends its process.
    if (stop === LOCAL_SESSION_PEER_REFUSED && host.exited && !usedHosts.has(host)) {
      await terminateProcessTree({ targets: [{ pid: host.pid }], tree: false, policy: 'kill' });
    } else if (stop !== 'stopping') return false;
    await host.exited;
    if (currentHost?.host === host) currentHost = null;
    if (standby === host) standby = null;
    return true;
  };

  const reconcileIdleWarmth = async (): Promise<void> => {
    await descriptorReconciliation;
    const existing = await currentHost?.outcome;
    if (existing && !('type' in existing) && existing.isRunning()) {
      if (existing === standby) {
        if (warmEnabled && !usedHosts.has(existing)) return;
        // A used standby can hold Account credentials. Retire it when its
        // last Session and hold end, even if warming was turned off.
        if (!await retireIdleHost(existing)) return;
      } else if (usedHosts.has(existing)) {
        if (!warmEnabled || !canAllocateWarmHost() || !await retireIdleHost(existing)) return;
      }
    }
    if (!warmEnabled || !canAllocateWarmHost()) return;
    const host = await ensureHost();
    if ('type' in host) {
      logger.warnLocalFile('[DAEMON RUN] Idle Session host launch failed', { errorCode: host.errorCode });
      return;
    }
    if (usedHosts.has(host)) return;
    standby = host;
    if (!warmEnabled) {
      await retireIdleHost(host);
      return;
    }
    // The hold starts the credential-free preload and is released as soon as
    // the host acknowledges it.
    const hold = holdLocalSessionHost({ hostPid: host.pid, kind: 'warmth' });
    releaseWarmHold = hold.release;
    const held = await hold.held;
    releaseWarmHold = null;
    hold.release();
    await hold.closed;
    if (warmEnabled && !held) {
      logger.warnLocalFile('[DAEMON RUN] Idle Session host preload was not admitted', { pid: host.pid });
      await retireIdleHost(host);
    }
  };

  const requestWarmth = (): Promise<void> => {
    warmthWork = warmthWork.then(reconcileIdleWarmth).catch((error: unknown) => {
      logger.warnLocalFile('[DAEMON RUN] Idle Session host reconciliation failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    return warmthWork;
  };
  const hostUseEnded = (host: RunningHost): void => {
    if (currentHost?.host === host && (warmEnabled || standby === host)) void requestWarmth();
  };

  type AddResult = Awaited<ReturnType<DaemonSessionHost['addSession']>>
    | Readonly<{ status: 'closing'; result: SpawnSessionResult }>;
  const cancelled = {
    status: 'cancelled', result: { type: 'error', errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
      errorMessage: 'Session launch cancelled before admission to the daemon Session host' },
  } as const;
  const addToHost = async (request: SessionHostAddRequest, protectedSource: SessionHostAccountCurrentnessSource | undefined,
    signal: AbortSignal | undefined, onAddSent: () => void): Promise<AddResult> => {
    if (signal?.aborted) return cancelled;
    const host = await ensureHost();
    if ('type' in host) return { status: 'failed', result: host };
    if (signal?.aborted) return cancelled;
    const pendingAdmissions: Promise<unknown>[] = [];
    const features = params.homeFeaturesSource;
    if (features) {
      let stream = homeFeaturesStreams.get(host);
      if (!stream) {
        const opened = publishLocalSessionHostHomeFeatures({ ...features, hostPid: host.pid });
        homeFeaturesStreams.set(host, opened);
        void opened.closed.then(() => {
          if (homeFeaturesStreams.get(host) === opened) homeFeaturesStreams.delete(host);
        });
        stream = opened;
      }
      pendingAdmissions.push(stream.admitted);
    }
    let releaseProtectedCurrentness: (() => void) | null = null;
    const source = protectedSource ?? (request.launch?.account ? params.readAccountCurrentnessSource?.(request.launch.account) : undefined);
    let currentnessStream: CurrentnessStream | undefined;
    let currentnessStreamsForHost: Map<string, CurrentnessStream> | undefined;
    let currentnessKey: string | undefined;
    let isPerSessionScope = false;
    if (source) {
      let streams = currentnessStreams.get(host);
      if (!streams) {
        streams = new Map();
        currentnessStreams.set(host, streams);
      }
      currentnessStreamsForHost = streams;
      const key = 'requester' in source.scope ? 'session:' + source.scope.requester.sessionId : 'installed';
      isPerSessionScope = 'requester' in source.scope;
      currentnessKey = key;
      const previous = streams.get(key);
      if (previous?.subscribe === source.subscribe && JSON.stringify(previous.scope) === JSON.stringify(source.scope)) {
        currentnessStream = previous;
        pendingAdmissions.push(previous.connection.admitted);
      } else {
        previous?.connection.release();
        const opened: CurrentnessStream = {
          ...source,
          connection: publishLocalSessionHostAccountCurrentness({ ...source, hostPid: host.pid }),
          activeSessions: 0,
        };
        streams.set(key, opened);
        void opened.connection.closed.then(() => {
          if (streams.get(key) === opened) streams.delete(key);
        });
        currentnessStream = opened;
        pendingAdmissions.push(opened.connection.admitted);
      }
    }
    if (currentnessStream && currentnessStreamsForHost && currentnessKey && isPerSessionScope) {
      const stream = currentnessStream;
      const streams = currentnessStreamsForHost;
      const key = currentnessKey;
      stream.activeSessions += 1;
      let released = false;
      releaseProtectedCurrentness = () => {
        if (released) return;
        released = true;
        stream.activeSessions = Math.max(0, stream.activeSessions - 1);
        if (stream.activeSessions === 0) {
          if (streams.get(key) === stream) streams.delete(key);
          stream.connection.release();
        }
      };
    }
    if (pendingAdmissions.length === 1) await pendingAdmissions[0];
    else if (pendingAdmissions.length > 1) await Promise.all(pendingAdmissions);
    if (signal?.aborted) {
      releaseProtectedCurrentness?.();
      return cancelled;
    }
    usedHosts.add(host);
    const session = addLocalSessionHostSession({ hostPid: host.pid, request });
    onAddSent();
    if (await session.admitted) {
      const handle = createHostedSessionHandle(host, request.trackingKey, session);
      void handle.ended.then(() => {
        releaseProtectedCurrentness?.();
        hostUseEnded(host);
      });
      return { status: 'added' as const, session: handle };
    }
    releaseProtectedCurrentness?.();
    const { closing, admissionFailure } = await session.ended;
    if (!closing) hostUseEnded(host);
    if (closing) {
      // Only forget the host that refused this Add. A concurrent Add may
      // already have started its replacement.
      if (currentHost?.host === host) currentHost = null;
    }
    const httpStatus = admissionFailure?.failureCause?.httpStatus;
    const refused = httpStatus != null && httpStatus >= 400 && httpStatus < 500;
    const status = closing ? 'closing' : refused ? 'refused' : 'failed';
    return { status, result: {
      type: 'error' as const, errorCode: SPAWN_SESSION_ERROR_CODES.SPAWN_FAILED,
      errorMessage: `Session host PID ${host.pid} did not admit the Session${admissionFailure ? ` (${admissionFailure.code})` : ''}`,
      ...(admissionFailure ? { errorDetail: admissionFailure } : {}),
    } };
  };

  const admitSession = async (request: SessionHostAddRequest, source: SessionHostAccountCurrentnessSource | undefined,
    signal: AbortSignal | undefined, onAddSent: () => void): Promise<Awaited<ReturnType<DaemonSessionHost['addSession']>>> => {
    const first = await addToHost(request, source, signal, onAddSent);
    if (first.status !== 'closing') return first;
    // The retiring host did not admit the Session. Use the current host or launch one.
    const second = await addToHost(request, source, signal, onAddSent);
    return second.status === 'closing' ? { status: 'refused', result: second.result } : second;
  };

  return {
    isRunning: () => currentHost?.host?.isRunning() === true,
    isCurrentHostProcess: (pid) => {
      const host = currentHost?.host;
      return host?.pid === pid && host.isRunning();
    },
    prestart: async (signal, options) => {
      if (signal.aborted) return;
      const host = await raceWithAbort(ensureHost(), signal).catch((error: unknown) => {
        if (!signal.aborted || !(error instanceof Error) || error.name !== 'AbortError') throw error;
        return undefined;
      });
      if (!host || 'type' in host || signal.aborted) return;
      const hold = holdLocalSessionHost({ hostPid: host.pid, kind: options?.preloadRunner === false ? 'spawn' : 'intent' });
      const release = () => hold.release();
      signal.addEventListener('abort', release, { once: true });
      await hold.closed;
      signal.removeEventListener('abort', release);
      if (usedHosts.has(host)) hostUseEnded(host);
    },
    setIdleWarmth: (enabled, canAllocate = () => true) => {
      warmEnabled = enabled;
      canAllocateWarmHost = canAllocate;
      if (!enabled) releaseWarmHold?.();
      return enabled || standby ? requestWarmth() : warmthWork;
    },
    readIdleHost: async (signal) => {
      const host = currentHost?.host;
      if (!host?.isRunning()) return;
      const stop = await readIdleLocalSessionHost(host.pid, signal);
      if (!stop || currentHost?.host !== host || !host.isRunning()) return;
      return { pid: host.pid, stop: async stopSignal => {
        if (stopSignal.aborted || currentHost?.host !== host || !host.isRunning()) return false;
        const stopping = await stop(stopSignal);
        logger.infoFile('[DAEMON RUN] Guard requested idle Session host retirement', { pid: host.pid, stopping });
        return stopping;
      } };
    },
    stopIdleHost: async () => {
      warmEnabled = false;
      releaseWarmHold?.();
      const launch = currentHost;
      // Warmth can itself be waiting on READY, so interrupt that wait before joining it.
      launch?.shutdown?.abort();
      const [, host] = await Promise.all([warmthWork, launch?.outcome]);
      if (host && !('type' in host)) await retireIdleHost(host);
    },
    addSession: async (request, source, signal, notifyInFlightCancellation) => {
      let addSent = false;
      const admission = admitSession(request, source, signal, () => { addSent = true; });
      try {
        return await raceWithAbort(admission, signal);
      } catch (error) {
        if (!signal?.aborted || !(error instanceof Error) || error.name !== 'AbortError') throw error;
        if (!addSent) return cancelled;
        notifyInFlightCancellation?.({ ...cancelled.result,
          errorMessage: 'Session launch cancelled while awaiting admission to the daemon Session host' });
        return await admission;
      }
    },
    adoptReattachedSessions: ({ trackedSessions, observeExit, readPersistedLifecycle, stopReattachedSession, observeLiveWork, isCurrentHost }) => {
      type AdoptedHost = Readonly<{ host: RunningHost; current: boolean; reconciled: Array<Promise<boolean>> }>;
      const adoptedHosts = new Map<number, AdoptedHost>();
      const adoptHost = (tracked: TrackedSession): AdoptedHost => {
        const { pid, processStartTimeMs } = tracked;
        const known = adoptedHosts.get(pid);
        if (known) return known;
        // A direct-source replacement runs from the same mutable checkout path as the old host.
        // Reattach its existing Sessions, but use the normal handover and admit new Sessions separately.
        const current = !params.processEnv.HAPPIER_SOURCE_RUNTIME_LOADED_FILES && (isCurrentHost?.(tracked) ?? true);
        const host = createRunningHost(pid, undefined, processStartTimeMs);
        usedHosts.add(host);
        const adoptedHost = { host, current, reconciled: [] };
        adoptedHosts.set(pid, adoptedHost);
        // A live current host takes new Sessions (no second host is started).
        if (current) currentHost ??= { outcome: Promise.resolve(host), host };
        return adoptedHost;
      };
      let adopted = 0;
      for (const tracked of trackedSessions) {
        if (!tracked.reattachedFromDiskMarker || tracked.hostedSession || !isSessionHostProcessCommand(tracked.processCommand)) continue;
        const { host, reconciled } = adoptHost(tracked);
        const watched = watchLocalSessionHostSession({ hostPid: host.pid, trackingKey: tracked.trackingKey });
        const handle = createHostedSessionHandle(host, tracked.trackingKey, watched);
        let resolveObserved!: () => void;
        const observed = new Promise<void>((resolve) => { resolveObserved = resolve; });
        let observedExit: ChildExit | undefined;
        tracked.hostedSession = { end: handle.end, hasReportedCommandEnd: handle.hasReportedCommandEnd,
          waitForCommandEnd: handle.waitForCommandEnd, observed,
          readReportedExit: () => observedExit, reportHostMissing: handle.reportHostMissing };
        adopted += 1;
        const sessionId = tracked.happySessionId;
        reconciled.push(watched.admitted.then(async (admitted) => {
          if (!admitted || !sessionId) return admitted;
          const liveWorkPromise = observeLiveWork
            ? readLocalSessionHostLiveWork({ hostPid: host.pid, trackingKey: tracked.trackingKey })
            : undefined;
          const persistedLifecyclePromise = readPersistedLifecycle(sessionId, tracked).then(
            (state) => ({ ok: true as const, state }),
            () => ({ ok: false as const }),
          );
          const [rawLiveWork, lifecycleResult] = await Promise.all([
            liveWorkPromise,
            persistedLifecyclePromise,
          ]);
          if (observeLiveWork) {
            const liveWork = SessionInputLiveWorkSchema.safeParse(rawLiveWork);
            if (liveWork.success) observeLiveWork(tracked, liveWork.data);
          }
          if (!lifecycleResult.ok) {
            logger.warn('[DAEMON RUN] Could not apply recorded lifecycle to a reattached hosted Session', {
              trackingKey: tracked.trackingKey,
            });
            return true;
          }
          try {
            const admission = resolveSessionAutoResumeAdmissionV1({
              ...lifecycleResult.state, machineAvailable: true, authorityAvailable: lifecycleResult.state.metadata !== null,
            });
            if (admission === 'archived' || admission === 'held_by_person') {
              await stopReattachedSession(sessionId, tracked);
            }
          } catch {
            logger.warn('[DAEMON RUN] Could not apply recorded lifecycle to a reattached hosted Session', {
              trackingKey: tracked.trackingKey,
            });
          }
          return true;
        }));
        void (async () => {
          const trackingKey = tracked.trackingKey;
          const end = await handle.ended;
          observedExit = {
            reason: end.hostLost ? 'process-missing' : 'process-exited',
            code: end.exitCode, signal: end.signal, trackingKey,
            ...(end.failureCause ? { failureCause: end.failureCause } : {}),
          };
          await observeExit(host.pid, observedExit);
        })().catch((error: unknown) => {
          logger.warn('[DAEMON RUN] Reattached hosted Session exit observation failed', {
            trackingKey: tracked.trackingKey, error: error instanceof Error ? error.message : String(error),
          });
        }).finally(() => {
          resolveObserved();
          hostUseEnded(host);
        });
      }
      for (const { host, current, reconciled } of adoptedHosts.values()) {
        void Promise.all(reconciled).then(async (admitted) => {
          if (!admitted.some(Boolean)) {
            await stopIdleLocalSessionHost(host.pid);
            // A hand-over this daemon did not ask for may hang.
            await endHostWithoutEndpoint(host);
            return;
          }
          if (current) return;
          // After applying recorded lifecycle changes, hand watched Sessions over through the
          // existing crash recovery path so the current host can adopt their held Agents.
          const handingOver = await handOverLocalSessionHost({ hostPid: host.pid });
          logger.debug('[DAEMON RUN] Session host that is no longer current asked to hand over', { hostPid: host.pid, handingOver });
          // A host with running answers goes on and keeps its endpoint. One from before that rule ends at once, or hangs.
          if (!await waitForHostExit(host)) await endHostWithoutEndpoint(host);
        }).catch((error: unknown) => {
          logger.warn('[DAEMON RUN] Session host reconciliation failed', {
            hostPid: host.pid, error: error instanceof Error ? error.message : String(error),
          });
        });
      }
      // A detached host publishes its own descriptor before any Session can write its marker.
      descriptorReconciliation = listLocalSessionHostPids().then(async (pids) => {
        await Promise.all(pids.filter(pid => !adoptedHosts.has(pid) && pid !== currentHost?.host?.pid).map(stopIdleLocalSessionHost));
      }).catch((error: unknown) => {
        logger.warn('[DAEMON RUN] Session host descriptor reconciliation failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      return adopted;
    },
  };
}

/**
 * The spawn placement decision: headless daemon-started Sessions run in the daemon's session host
 * across supported platforms. A host that is already running when the daemon starts (its Sessions
 * reattached from markers) is adopted so its Sessions can be stopped and observed through it.
 */
export function createSessionHostPlacement(params: Readonly<{
  processEnv: NodeJS.ProcessEnv;
  readAccountCurrentnessSource?: ReadAccountCurrentnessSource;
  homeFeaturesSource?: SessionHostHomeFeaturesSource;
  logDebug: (message: string, payload?: unknown) => void;
}>): Readonly<{
  place: () => DaemonSessionHost;
  isCurrentHostProcess: (pid: number) => boolean;
  /** New Session intent: prestart the host where Sessions are hosted (see `DaemonSessionHost.prestart`). */
  prestart: (signal: AbortSignal) => Promise<void>;
  adoptReattachedSessions: DaemonSessionHost['adoptReattachedSessions'];
  setIdleWarmth: DaemonSessionHost['setIdleWarmth'];
  readIdleHost: DaemonSessionHost['readIdleHost'];
  stopIdleHost: DaemonSessionHost['stopIdleHost'];
}> {
  let host: DaemonSessionHost | null = null;
  const place = (): DaemonSessionHost =>
    host ??= createDaemonSessionHost({ ...params, directory: process.cwd() });
  return {
    place,
    isCurrentHostProcess: pid => host?.isCurrentHostProcess?.(pid) === true,
    prestart: async (signal) => { await place().prestart(signal); },
    adoptReattachedSessions: (input) => place().adoptReattachedSessions(input),
    setIdleWarmth: async (enabled, canAllocate) => {
      if (enabled) await place().setIdleWarmth(true, canAllocate);
      else await host?.setIdleWarmth(false);
    },
    readIdleHost: async signal => await host?.readIdleHost(signal),
    stopIdleHost: async () => { await host?.stopIdleHost(); },
  };
}
