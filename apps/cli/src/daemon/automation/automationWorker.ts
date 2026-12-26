import { resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { createBackupFreshnessObserver } from '@/deployments/backups/freshnessObserver';
import { randomBytes } from 'node:crypto';
import { backfillAutomationManagedTargetsV1 } from '@happier-dev/protocol/actions/executor/workflowTriggerAccountHost';
import { listAutomationDefinitionDetails, updateAutomationDefinition } from '@/api/automations';
import { resolveAutomationWorkerAccountEncryption } from '@/plugins/runtime/automations/automationAccountCurrentness';
import { createAutomationAssignmentCache } from './automationAssignmentCache';
import { createAutomationRunLifecycleObservers } from './automationRunLifecycleObservers';
import {
  classifyAutomationWorkerError,
  nextAutomationRetryDelayMs,
  nextAutomationUnavailableRetryDelayMs,
} from './automationBackoffPolicy';
import {
  createAutomationClaimClient,
} from './automationClaimClient';
import { getAutomationWorkerFeatureDecision } from './automationFeatureGate';
import { executeClaimedRun, type ClaimableRunPayload } from './automationRunExecutor';
import { resolveAutomationPollingConfig } from './automationScheduler';
import { logAutomationInfo, logAutomationWarn } from './automationTelemetry';
import { logger } from '@/ui/logger';
import type {
  AutomationAssignmentChanges,
  AutomationClaimedRunPayload,
  AutomationClaimRunResponse,
} from './automationTypes';
import type { Update } from '@/api/types';
import { readStoredCredentials, sameStoredCredentials, type StoredCredentials } from '@/persistence';
import { DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE, isTerminalAutomationRunStateV3 } from '@happier-dev/protocol/automations/automationApiV3';
import type { SocketRpcMachineAdmissionContextV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import { bootstrapAccountSettingsContext } from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { getActiveAccountSettingsSnapshot } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createSnapshotActionSettingsProvider } from '@/settings/actionsSettingsProvider';
import { invalidateActiveAutomationRun } from './automationRunInvalidation';
import type { sendSessionMessage } from '@/session/services/sendSessionMessage';
import type { RetainedArmedWorkflowCustody } from '../workflows/retainedArmedWorkflow';
import { bindHeldRunKey } from '../workflows/restrictedWorkflowRunClaimPlaintext';
import type { createProductionWorkflowRunCoordinator } from '@/daemon/workflows/production';
import type { WorkflowStepActivity } from '@/daemon/workflows/worker';
import type { DaemonAdmissionDrain } from '../lifecycle/admissionDrain';
import type { LiveWorkItemV1, LiveWorkListenerV1, LiveWorkProducerV1 } from '../lifecycle/managedActivity';
import { RequesterWorkAttributionV1Schema, type RequesterWorkAttributionV1 } from '../lifecycle/requesterWorkAttribution';
import { createRequesterHealthCheckSchedule } from './requesterHealthChecks';
import { tryAcquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { armDeadlineTimer } from '@happier-dev/protocol/common/deadlineTimer';
import { configuration } from '@/configuration';
import { acquireWorkflowAutomationRequesterCredentials, acquireWorkflowRequesterCredentials, createWorkflowRequesterCustody,
  listWorkflowRequesterCredentialScopes, observeWorkflowRequesterCredentialCustody, readHeldWorkflowRun, reconcileWorkflowRequesterCredentialScope,
  retireWorkflowRequesterCredentials, settleWorkflowAutomationRequesterRetirement, settleWorkflowRequesterCredentialRetirement,
  waitForWorkflowRequesterCredentialWrites } from '../workflows/requesterCustody';

type RequesterScope = Readonly<{ kind: 'exact'; id: string }> | Readonly<{ kind: 'automation'; id: string; accountId: string }>;

type AutomationMachineAdmissionTransport = NonNullable<
  Parameters<typeof sendSessionMessage>[0]['machineAdmissionTransport']
>;

type WorkflowCoordinatorClaim = Parameters<ReturnType<typeof createProductionWorkflowRunCoordinator>>[0]
  & Readonly<{ machineAdmission?: SocketRpcMachineAdmissionContextV1 }>;
type WorkflowRecoveryRequester = Readonly<{ credentials: StoredCredentials; attribution: RequesterWorkAttributionV1;
  machineAdmission?: SocketRpcMachineAdmissionContextV1 }>;

export type AutomationRunCredentials = Readonly<{ kind: 'installed'; credentials: StoredCredentials }>
  | Readonly<{ kind: 'requester'; credentials: StoredCredentials; attribution: RequesterWorkAttributionV1;
    /** The schedule's own Workflow, sealed for this installation, when it can't open the person's Library. */
    armedWorkflow?: RetainedArmedWorkflowCustody }>;

export type AutomationWorkerHandle = Readonly<{
  liveWorkProducer: LiveWorkProducerV1;
  stop: () => void | Promise<void>;
  refreshAssignments: () => Promise<void>;
  /** Rejoin queued work after connection, or for Runs named by the durable feed. */
  catchUp: (changedRunIds?: readonly string[], changes?: AutomationAssignmentChanges) => Promise<void>;
  handleServerUpdate: (update: Update) => void;
  pause: () => void;
  resume: () => void | Promise<void>;
}>;

function toClaimableRunPayload(claimResult: AutomationClaimRunResponse): ClaimableRunPayload | null {
  if (claimResult.run === null) {
    return null;
  }
  return claimResult as AutomationClaimedRunPayload;
}

export function startAutomationWorker(params: {
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  admissionDrain?: DaemonAdmissionDrain;
  token: string;
  credentials: StoredCredentials;
  machineId: string;
  requesterHomeServerIdentityId?: string;
  machineAdmissionTransport?: AutomationMachineAdmissionTransport;
  env?: NodeJS.ProcessEnv;
  coordinateWorkflowRun?: (claim: WorkflowCoordinatorClaim, runCredentials: AutomationRunCredentials) =>
    ReturnType<ReturnType<typeof createProductionWorkflowRunCoordinator>>;
  finishOwnCreationSetup?: Parameters<typeof executeClaimedRun>[0]['finishOwnCreationSetup'];
  /** Existing custody reader, woken by control invalidation or release of a Workflow claim. */
  recoverWorkflowRuns?: (runId?: string, requester?: WorkflowRecoveryRequester, signal?: AbortSignal) => Promise<void>;
}): AutomationWorkerHandle {
  const env = params.env ?? process.env;
  const workerDecision = getAutomationWorkerFeatureDecision(env);
  const assignments = createAutomationAssignmentCache();
  if (workerDecision.state !== 'enabled') {
    logAutomationInfo('Automation worker disabled', {
      machineId: params.machineId,
      blockedBy: workerDecision.blockedBy,
      blockerCode: workerDecision.blockerCode,
    });
    return {
      liveWorkProducer: { read: () => ({ coverage: 'complete', items: [] }), subscribe: () => () => {} },
      stop: () => {
        logAutomationInfo('Automation worker stop called while disabled', {
          machineId: params.machineId,
          blockedBy: workerDecision.blockedBy,
          blockerCode: workerDecision.blockerCode,
        });
      },
      refreshAssignments: async () => {},
      catchUp: async () => {},
      handleServerUpdate: () => {},
      pause: () => {},
      resume: () => {},
    };
  }

  const scheduler = resolveAutomationPollingConfig(env);
  const attribution = params.requesterWorkAttributionV1
    ? Object.freeze(RequesterWorkAttributionV1Schema.parse(params.requesterWorkAttributionV1)) : { kind: 'unknown' as const };
  const claimClient = createAutomationClaimClient({ token: params.token });
  const requesterWakes = new Map<string, { key: string; nextClaimAt: number; failedClaims?: number; scope: RequesterScope; runId?: string;
    /** The first claim can still find the Run held: by a last renewal whose answer was lost, or by this computer's process that died. */
    mayStillBeHeld?: true }>();

  let stopped = false;
  let requesterCustodyObservation: ReturnType<typeof observeWorkflowRequesterCredentialCustody> | undefined;
  const observeRequesterCustody = () => {
    const host = params.requesterWorkAttributionV1;
    if (!host || !params.requesterHomeServerIdentityId) return;
    const healthChecks = createRequesterHealthCheckSchedule({ machineId: params.machineId,
      serverIdentityId: params.requesterHomeServerIdentityId, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
      acquire: async (scopeId, accountId) => await acquireRequester({ kind: 'exact', id: scopeId }, accountId),
      withdraw: accountId => {
        const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return;
        try { lease.registry.withdrawRequesterHealthResults?.(accountId); }
        finally { void lease.release().catch(error => logAutomationWarn('Plugin registry release failed', error, { machineId: params.machineId })); }
      },
      onError: error => logAutomationWarn('A pass over the saved checks of another person reported an error', error, { machineId: params.machineId }) });
    const custody = observeWorkflowRequesterCredentialCustody({ happyHomeDir: configuration.happyHomeDir,
      serverId: host.serverId, machineId: params.machineId, installationId: host.installationId,
      homeServerIdentityId: params.requesterHomeServerIdentityId, hostAccountId: host.accountId,
      serverHttpBaseUrl: resolveServerHttpBaseUrl(), onHealthChecks: healthChecks.update, onError: error =>
        logAutomationWarn('Workflow requester custody observation failed', error, { machineId: params.machineId }) });
    requesterCustodyObservation = { dispose: () => { healthChecks.dispose(); custody.dispose(); } };
  };
  const workerCancellation = new AbortController();
  const reportMissingRequesterCustody = async (runId: string) => {
    // An interrupted read supplies no evidence that the requester custody is missing.
    if (!workerCancellation.signal.aborted) await claimClient.reportRequesterCustodyUnavailable({ machineId: params.machineId, runId });
  };
  const managedTargetBackfillCancellation = new AbortController();
  // Until the first Machine connection resumes it. That one read covers every change from before.
  let paused = true;
  // These values govern only the one claim request loop. A per-Run executor
  // failure is already reflected in that Run's server-owned lifecycle and
  // must not race another claim's retry state.
  let claimReadFailed = false;
  let claimRetryAfter = 0;
  // This Account's failed claim, due again without a push. Another person's failed claim waits on their own wake.
  let installedClaimRetry: { nextClaimAt: number; failedClaims: number } | undefined;
  let pendingQueuedWake = false;
  const pendingKnownQueuedRunIds = new Set<string>();
  let hasUnknownQueueDepth = false;
  let assignmentReadFailed = false;
  let assignmentRetryAfter = 0;
  // The next read after an unavailable Home. Unlike a server deadline, a push or reconnect reads at once.
  let assignmentRetry: { at: number; failures: number } | undefined;
  const directRunClaimDeadlines = new Map<string, number>();
  let assignmentReadInFlight: Promise<void> | null = null;
  let assignmentReadCancellation: AbortController | null = null;
  let assignmentRefreshPending = false;
  const pendingAssignmentIds = new Set<string>();
  const pendingDefinitionIds = new Set<string>();

  let claimTimer: (() => void) | null = null;
  let claimTimerAt = 0;
  let claimInFlight: Promise<void> | null = null;
  // One map owns capacity and cancellation. Workflow claims open their private
  // accepted graph before reserving a slot; existing-Session writes reserve none.
  const activeExecutions = new Map<string, {
    runId: string;
    automationId: string | null;
    scopeSessionId?: string | null;
    consumesStartCapacity: boolean;
    attempt: number;
    controller: AbortController;
    refreshReviewHolds?: () => void;
    materialWorkReleased?: boolean;
    /** Present while the Run waits for a person: it counts nowhere until it goes on. */
    waitsForPerson?: Readonly<{ heldStartCapacity: boolean }>;
    coordinatorWork?: LiveWorkProducerV1;
    unsubscribeCoordinatorWork?: () => void;
  }>();
  // Unwind can still release custody after the claim stops owning capacity.
  const executionUnwinds = new Set<Promise<void>>();
  const activityListeners = new Set<LiveWorkListenerV1>();
  const publishActivity: LiveWorkListenerV1 = change => { for (const listener of activityListeners) listener(change); };
  const liveWorkProducer: LiveWorkProducerV1 = {
    read: async () => {
      // A claim is an observation until Home returns material custody. Join
      // its completion so an empty claim observation cannot reset aggregate idle,
      // and a drain cannot prove absence while a claim may still acquire work.
      if (claimInFlight) await claimInFlight;
      if (assignmentReadInFlight) await assignmentReadInFlight;
      const items: LiveWorkItemV1[] = [];
      const residency = assignments.readResidency();
      if (residency !== 'settled') {
        items.push({ category: 'automation_assignment', ownerRef: assignments, attribution, state: residency });
      }
      // An unreadable claim may have acquired a Run. The existing retry owner
      // clears this marker only after a valid authoritative claim response.
      let coverage: 'complete' | 'unknown' = claimReadFailed || assignmentReadFailed
        || installedClaimRetry || [...requesterWakes.values()].some(wake => wake.failedClaims) ? 'unknown' : 'complete';
      const activeEntries = [...activeExecutions.values()].filter(active => !active.materialWorkReleased);
      const results = await Promise.all(activeEntries.map(async (active) => {
        if (!active.coordinatorWork) {
          return {
            items: [{ category: 'workflow_run' as const, ownerRef: active.runId, attribution, state: 'active' as const }],
            unknownCoverage: false,
          };
        }
        try {
          const observation = await active.coordinatorWork.read();
          const entryItems = [...observation.items];
          // Registration/closure borders the coordinator's owned lifetime;
          // until the worker settles, preparation/commit custody still holds.
          if (entryItems.length === 0 && !active.materialWorkReleased) {
            entryItems.push({ category: 'workflow_run', ownerRef: active.runId, attribution, state: 'active' });
          }
          return { items: entryItems, unknownCoverage: observation.coverage === 'unknown' };
        } catch {
          return { items: [] as LiveWorkItemV1[], unknownCoverage: true };
        }
      }));
      for (const result of results) {
        items.push(...result.items);
        if (result.unknownCoverage) coverage = 'unknown';
      }
      return { items, coverage };
    },
    subscribe: listener => { activityListeners.add(listener); return () => { activityListeners.delete(listener); }; },
  };
  const capacityWaiters = new Set<() => void>();
  const wakeCapacityWaiters = () => { for (const wake of capacityWaiters) wake(); };
  const actionExecutorOptions = {
    machineId: params.machineId,
    isAutomationRunCurrent: (caller) => {
      const active = activeExecutions.get(caller.runId);
      return active?.runId === caller.runId && active.automationId === caller.automationId;
    },
    ...(params.machineAdmissionTransport ? { machineAdmissionTransport: params.machineAdmissionTransport } : {}),
  } satisfies Pick<Parameters<typeof createCliActionExecutorFromCredentials>[0],
    'machineId' | 'isAutomationRunCurrent' | 'machineAdmissionTransport'>;
  const actionExecutor = createCliActionExecutorFromCredentials({
    ...actionExecutorOptions,
    credentials: params.credentials,
    readCredentials: async () => await readStoredCredentials().catch(() => null),
    installedAccountActionSignal: workerCancellation.signal,
  });
  let maxActiveRunsPerMachine = DEFAULT_AUTOMATION_V3_MAX_ACTIVE_RUNS_PER_MACHINE;
  const freshnessHome = { serverId: configuration.activeServerId, serverHttpBaseUrl: resolveServerHttpBaseUrl() };
  const freshnessAccountScope = resolveAccountSettingsScopeKey(params.credentials);
  const backupFreshnessAutomationIds = new Set<string>();
  const knownFreshnessRecipeVersions = new Map<string, 2 | null | undefined>();
  const publishBackupFreshness = (automationIds: readonly string[]) => {
    const signal = workerCancellation.signal;
    if (!automationIds.length || signal.aborted) return;
    void runWithServerHttpBaseUrl(freshnessHome.serverHttpBaseUrl, async () => {
      const snapshot = getActiveAccountSettingsSnapshot();
      let credentials = params.credentials;
      let executor = actionExecutor;
      if (snapshot?.scopeKey !== freshnessAccountScope || snapshot.source !== 'network') {
        // Startup can observe assignments before the daemon has installed live Account policy.
        const stored = await readStoredCredentials();
        if (!stored || !sameStoredCredentials(params.credentials, stored) || signal.aborted) return;
        credentials = stored;
        const settings = await bootstrapAccountSettingsContext({ credentials, signal, mode: 'blocking', publication: 'invocation' });
        if (signal.aborted) return;
        executor = createCliActionExecutorFromCredentials({
          credentials,
          machineId: params.machineId,
          actionsSettingsProvider: createSnapshotActionSettingsProvider(() => settings),
          ...(params.machineAdmissionTransport ? { machineAdmissionTransport: params.machineAdmissionTransport } : {}),
        });
      }
      await Promise.all(automationIds.map(automationId => createBackupFreshnessObserver({
        ...freshnessHome,
        credentials,
        machineId: params.machineId,
        signal,
        onBackupTargetsObserved: (hasBackupTargets) => {
          if (hasBackupTargets) backupFreshnessAutomationIds.add(automationId);
          else backupFreshnessAutomationIds.delete(automationId);
        },
      }, executor)(automationId).catch(error => {
        if (!signal.aborted) logAutomationWarn('Backup freshness notice unavailable', error, { automationId });
      })));
    }).catch(error => {
      if (!signal.aborted) logAutomationWarn('Backup freshness settings unavailable', error);
    });
  };
  const sourceObservers = createAutomationRunLifecycleObservers({
    executor: actionExecutor,
    report: (occurrence, signal) => claimClient.reportRunLifecycle(params.machineId, occurrence, signal),
    onError: (error, source) => {
      requestAssignmentRecovery(error);
      logAutomationWarn('Run notification source observation failed; assignment recovery scheduled', error,
        { machineId: source.machineId, runId: source.runId });
    },
  });

  function clearClaimTimer() {
    if (claimTimer) {
      claimTimer();
      claimTimer = null;
      claimTimerAt = 0;
    }
  }

  function scheduleClaimAt(
    whenMs: number,
    reason: string,
    force = false,
    forceCapacityRefill = false,
  ) {
    if (stopped) return;
    if (paused) return;
    const at = Math.max(Date.now(), Math.floor(whenMs));
    if (params.admissionDrain?.isQuiescing()) return;
    if (!force && claimTimer && claimTimerAt > 0 && claimTimerAt <= at) {
      return;
    }
    clearClaimTimer();
    claimTimerAt = at;
    claimTimer = armDeadlineTimer(at, () => {
      claimTimer = null;
      claimTimerAt = 0;
      void runTick(reason, forceCapacityRefill);
    });
  }

  function scheduleClaimSoon(reason: string) {
    scheduleClaimAt(Date.now(), reason);
  }

  function scheduleCapacityRefill(reason: string) {
    // Yield through the existing claim timer. A synchronous mock or a very
    // fast terminal executor must not create an unbounded microtask chain
    // that starves cancellation, assignment refreshes, or the next timer.
    scheduleClaimAt(Date.now(), reason, true, true);
  }

  function scheduleAssignmentsRefreshSoon(reason: string) {
    if (stopped) return;
    if (paused) return;
    void refreshAssignments(reason, 'changed').catch((error) => {
        logAutomationWarn('Failed to refresh automation assignments (scheduled)', error, {
          machineId: params.machineId,
          reason,
        });
    });
  }

  function getNextClaimAtMs(futureOnly = false): number | null {
    const rows = assignments.getAll();
    let next: number | null = null;
    for (const row of rows) {
      const candidate = row.nextClaimAt;
      if (typeof candidate !== 'number' || !Number.isFinite(candidate)) continue;
      if (futureOnly && candidate <= Date.now()) continue;
      if (next === null || candidate < next) {
        next = candidate;
      }
    }
    for (const [runId, candidate] of directRunClaimDeadlines) {
      // A live executor owns its current lease. Retain the snapshot so a
      // failed dispatch's lease remains scheduled after execution releases it.
      if (activeExecutions.has(runId)) continue;
      if (futureOnly && candidate <= Date.now()) continue;
      if (next === null || candidate < next) next = candidate;
    }
    for (const wake of requesterWakes.values()) {
      if (futureOnly && wake.nextClaimAt <= Date.now()) continue;
      if (next === null || wake.nextClaimAt < next) next = wake.nextClaimAt;
    }
    // Another person's failed check may have taken this retry's turn, so a past one stays due; only an
    // unread assignment list holds it back.
    if (installedClaimRetry && !(assignmentReadFailed && installedClaimRetry.nextClaimAt <= Date.now())
      && (next === null || installedClaimRetry.nextClaimAt < next)) next = installedClaimRetry.nextClaimAt;
    return next;
  }

  function countActiveStartRuns(): number {
    let ordinaryActiveRuns = 0;
    for (const active of activeExecutions.values()) {
      if (active.consumesStartCapacity) ordinaryActiveRuns += 1;
    }
    return ordinaryActiveRuns;
  }

  function hasExecutionCapacity(): boolean {
    return countActiveStartRuns() < maxActiveRunsPerMachine;
  }

  function countUnreleasedExecutions(): number {
    let unreleased = 0;
    for (const active of activeExecutions.values()) {
      if (!active.materialWorkReleased && !active.waitsForPerson) unreleased += 1;
    }
    return unreleased;
  }

  function countNonStartCapacityExecutions(): number {
    let count = 0;
    for (const active of activeExecutions.values()) {
      if (!active.materialWorkReleased && !active.waitsForPerson && !active.consumesStartCapacity) count += 1;
    }
    return count;
  }

  function hasClaimCapacity(): boolean {
    if (hasExecutionCapacity()) {
      return countUnreleasedExecutions() < maxActiveRunsPerMachine;
    }
    // At full start capacity, allow at most one non-start-capacity execution
    // (an existing-Session write or one parked capacity waiter) so destination
    // writes remain admissive without claiming unbounded queued backlogs.
    return countNonStartCapacityExecutions() === 0;
  }

  function hasPendingQueuedWork(): boolean {
    const nextClaimAt = getNextClaimAtMs();
    return pendingQueuedWake
      || pendingKnownQueuedRunIds.size > 0
      || hasUnknownQueueDepth
      || (nextClaimAt !== null && nextClaimAt <= Date.now());
  }

  async function acquireMachineStartCapacity(runId: string, controller: AbortController, signal: AbortSignal | undefined,
    onFull: (() => Promise<void>) | undefined): Promise<void> {
    const logPhase = (status: 'started' | 'completed') => logger.infoFile('[WORKFLOW] Run phase', {
      event: 'workflow_run_phase', runId, phase: 'machine_start_capacity', status,
      activeRuns: countActiveStartRuns(), maxActiveRunsPerMachine, paused,
      draining: params.admissionDrain?.isQuiescing() ?? false, timestamp: new Date().toISOString(),
    });
    const readActive = () => {
      signal?.throwIfAborted();
      const active = activeExecutions.get(runId);
      if (!active || active.controller !== controller) throw new Error('automation_claim_not_current');
      return active;
    };
    if (readActive().consumesStartCapacity) return;
    logPhase('started');
    while (true) {
      const active = readActive();
      if (active.consumesStartCapacity) { logPhase('completed'); return; }
      if (!paused && !params.admissionDrain?.isQuiescing()) {
        if (hasExecutionCapacity()) {
          active.consumesStartCapacity = true;
          active.waitsForPerson = undefined;
          logPhase('completed');
          if (!stopped && !claimInFlight && hasPendingQueuedWork() && hasClaimCapacity()) {
            scheduleCapacityRefill('capacity-slot-acquired');
          }
          return;
        }
        if (onFull) {
          await onFull();
          onFull = undefined;
          // A slot may have opened during publication, before any wake listener was installed.
          continue;
        }
      }
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => { capacityWaiters.delete(wake); signal?.removeEventListener('abort', abort); };
        const wake = () => { cleanup(); resolve(); };
        const abort = () => { cleanup(); reject(signal?.reason ?? new Error('automation_claim_cancelled')); };
        capacityWaiters.add(wake);
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort();
      });
    }
  }

  /** Work that goes on by itself, as after an answered Session question, has its place again at once. */
  function observeStepActivity(runId: string, controller: AbortController, activity: WorkflowStepActivity) {
    const active = activeExecutions.get(runId);
    if (active?.controller !== controller || active.materialWorkReleased) return;
    if (activity === 'waits_for_person') {
      const wasAtCapacity = !hasClaimCapacity();
      active.waitsForPerson = { heldStartCapacity: active.consumesStartCapacity };
      active.consumesStartCapacity = false;
      wakeCapacityWaiters();
      continueClaiming(wasAtCapacity, 'run-waits-for-person');
      return;
    }
    if (activity === 'working' && active.waitsForPerson?.heldStartCapacity) active.consumesStartCapacity = true;
    active.waitsForPerson = undefined;
  }

  function continueClaiming(wasAtCapacity: boolean, reason: string) {
    if (stopped || paused || !hasClaimCapacity()) return;
    if (wasAtCapacity || pendingQueuedWake || pendingKnownQueuedRunIds.size > 0 || hasUnknownQueueDepth) {
      // This is the same bounded map's capacity continuation. The
      // server still chooses the next durable Run. A null claim backs
      // off only while an assignment remains due.
      scheduleCapacityRefill(`${reason}-capacity-available`);
    } else {
      rescheduleClaim(reason);
    }
  }

  function rescheduleClaim(reason: string, force = false, futureOnly = false) {
    if (stopped) return;
    const now = Date.now();
    const blockedUntil = Math.max(claimRetryAfter, assignmentRetryAfter);
    const claimBlocked = blockedUntil > now;
    const nextRunAt = getNextClaimAtMs(futureOnly || claimReadFailed || assignmentReadFailed);
    const candidates = [
      assignmentRetryAfter > now ? assignmentRetryAfter : assignmentRetry?.at ?? null,
      claimRetryAfter > now || claimBlocked ? blockedUntil : null,
      // A due assignment cannot bypass an authoritative server Retry-After.
      claimBlocked ? null : nextRunAt,
    ].filter((candidate): candidate is number => candidate !== null);
    if (candidates.length === 0) {
      clearClaimTimer();
      return;
    }
    scheduleClaimAt(Math.min(...candidates), `${reason}:scheduled`, force);
  }

  function requestAssignmentRecovery(error: unknown) {
    assignmentReadFailed = true;
    const retryAfterMs = nextAutomationRetryDelayMs({ error });
    if (retryAfterMs !== null) assignmentRetryAfter = Math.max(assignmentRetryAfter, Date.now() + retryAfterMs);
    const failures = (assignmentRetry?.failures ?? 0) + 1;
    const retryDelayMs = retryAfterMs === null ? nextAutomationUnavailableRetryDelayMs({ error, failures }) : null;
    assignmentRetry = retryDelayMs === null ? undefined : { at: Date.now() + retryDelayMs, failures };
    publishActivity('observation');
    if (!claimInFlight) rescheduleClaim('assignment-recovery', true);
  }

  const stopWorker = async (reason: 'manual') => {
    if (!stopped) {
      stopped = true;
      cancelAssignmentRead();
      workerCancellation.abort();
      managedTargetBackfillCancellation.abort();
      unsubscribeAdmission?.();
      sourceObservers.clear();
      requesterCustodyObservation?.dispose();
      for (const active of activeExecutions.values()) {
        active.controller.abort();
      }
      clearClaimTimer();
      logAutomationInfo('Automation worker stopped', {
        machineId: params.machineId,
        reason,
      });
    }
    await Promise.allSettled(executionUnwinds);
    await waitForWorkflowRequesterCredentialWrites();
  };

  const invalidateActiveExecution = (update: Update) => {
    for (const active of activeExecutions.values()) {
      invalidateActiveAutomationRun({
        update,
        active,
        machineId: params.machineId,
      });
    }
  };

  const acquireRequester = (scope: RequesterScope, accountId?: string) => {
    const host = params.requesterWorkAttributionV1;
    const homeServerIdentityId = params.requesterHomeServerIdentityId;
    if (!host || !homeServerIdentityId) return null;
    const binding = { happyHomeDir: configuration.happyHomeDir, serverId: host.serverId, machineId: params.machineId,
      installedCredentials: params.credentials,
      installationId: host.installationId, homeServerIdentityId, serverHttpBaseUrl: resolveServerHttpBaseUrl(), signal: workerCancellation.signal };
    return scope.kind === 'automation'
      ? acquireWorkflowAutomationRequesterCredentials({ ...binding, automationId: scope.id, accountId: scope.accountId })
      : acquireWorkflowRequesterCredentials({ ...binding, scopeId: scope.id, accountId });
  };

  const releaseRequester = async (release?: () => Promise<void>, runId?: string) => {
    try { await release?.(); }
    catch (error) {
      logAutomationWarn('Workflow requester custody release failed', error, { machineId: params.machineId, runId });
    }
  };

  const logCustodyRecoveryFailure = (error: unknown, runId: string) =>
    logAutomationWarn('Workflow custody recovery failed; pending custody retained', error, { machineId: params.machineId, runId });

  const recoverWorkflowCustody = (runId: string, scope?: RequesterScope) => {
    void (async () => {
      const retainedRun = scope ? await acquireRequester({ kind: 'exact', id: runId },
        scope.kind === 'automation' ? scope.accountId : undefined) : null;
      const requester = retainedRun ?? (scope && (scope.kind === 'automation' || scope.id !== runId)
        ? await acquireRequester(scope) : null);
      if (scope && !requester) {
        await reportMissingRequesterCustody(runId);
        return;
      }
      // The trigger record supplies credentials only. Recovery may use an
      // admission saved under this exact Run by its signed claim or Start.
      const retained = retainedRun?.machineAdmission;
      const machineAdmission = retained?.role && retained.encryptionMode && retainedRun ? {
        ...retained, role: retained.role, encryptionMode: retained.encryptionMode,
        machineId: retainedRun.attribution.machineId, installationId: retainedRun.attribution.installationId,
      } : undefined;
      try { await params.recoverWorkflowRuns?.(runId, requester ? { ...requester, machineAdmission } : undefined, workerCancellation.signal); }
      finally { await requester?.release(); }
    })().catch(error => logCustodyRecoveryFailure(error, runId));
  };

  let managedTargetBackfillDecided = false;
  // This retained-row migration belongs to this admitted startup, never to
  // subsequent assignment refreshes, socket catch-up or the worker's claim/retry loop.
  const assertBackfillAccountCurrent = async () => {
    managedTargetBackfillCancellation.signal.throwIfAborted();
    const current = await readStoredCredentials();
    managedTargetBackfillCancellation.signal.throwIfAborted();
    if (!sameStoredCredentials(params.credentials, current)) {
      managedTargetBackfillCancellation.abort();
      managedTargetBackfillCancellation.signal.throwIfAborted();
    }
  };
  const startManagedTargetBackfillOnce = () => {
    if (managedTargetBackfillDecided || stopped || managedTargetBackfillCancellation.signal.aborted) return;
    managedTargetBackfillDecided = true;
    void backfillAutomationManagedTargetsV1({
      signal: managedTargetBackfillCancellation.signal,
      isCurrent: () => !stopped,
      randomBytes,
      resolveEncryption: async () => {
        await assertBackfillAccountCurrent();
        const current = await resolveAutomationWorkerAccountEncryption({ token: params.token,
          credentials: params.credentials, signal: managedTargetBackfillCancellation.signal });
        await assertBackfillAccountCurrent();
        if (current.kind !== 'available') throw Object.assign(new Error('content_unavailable'), { code: 'content_unavailable' });
        return current;
      },
      automations: {
        listDetails: async input => { await assertBackfillAccountCurrent(); return await listAutomationDefinitionDetails({ ...input, token: params.token,
          signal: managedTargetBackfillCancellation.signal }); },
        patch: async (automationId, input, beforeWrite) => {
          await beforeWrite?.();
          await assertBackfillAccountCurrent();
          return await updateAutomationDefinition({ token: params.token, automationId, input,
            signal: managedTargetBackfillCancellation.signal });
        },
      },
    }).catch(error => {
      if (!managedTargetBackfillCancellation.signal.aborted) logAutomationWarn('Automation managed target startup backfill unavailable', error,
        { machineId: params.machineId });
    });
  };

  function cancelAssignmentRead() {
    assignmentReadCancellation?.abort();
    assignmentReadCancellation = null;
    assignmentReadInFlight = null;
    assignmentRefreshPending = false;
    pendingAssignmentIds.clear();
    pendingDefinitionIds.clear();
  }

  const refreshAssignments = async (
    wakeReason: string,
    demand: 'join' | 'changed' | 'supersede' | 'exact' = 'join',
  ) => {
    if (stopped || paused) return;
    if (assignmentRetryAfter > Date.now()) {
      rescheduleClaim('assignment-read-retry-after');
      return;
    }
    if (demand === 'supersede') cancelAssignmentRead();
    if (assignmentReadInFlight) {
      if (demand === 'changed' || (demand === 'join' && assignmentReadFailed)) assignmentRefreshPending = true;
    } else {
      const cancellation = new AbortController();
      assignmentReadCancellation = cancellation;
      assignmentReadInFlight = (async () => {
        const previousMaxActiveRunsPerMachine = maxActiveRunsPerMachine;
        const previousResidency = assignments.readResidency();
        try {
          let fullRead = demand !== 'exact' || assignmentReadFailed;
          do {
            assignmentRefreshPending = false;
            const automationIds = [...pendingAssignmentIds];
            const definitionIds = new Set(pendingDefinitionIds);
            pendingAssignmentIds.clear();
            pendingDefinitionIds.clear();
            if (!fullRead) {
              const [rows, sources] = await Promise.all([
                Promise.all(automationIds.map(id => claimClient.fetchAssignment(params.machineId, id, cancellation.signal))),
                definitionIds.size > 0 ? claimClient.fetchRunLifecycleSources(params.machineId, cancellation.signal) : undefined,
              ]);
              if (cancellation.signal.aborted || stopped || paused) return;
              const freshnessIds: string[] = [];
              for (const [index, id] of automationIds.entries()) {
                const row = rows[index];
                assignments.reconcile(id, row);
                if (!row) {
                  knownFreshnessRecipeVersions.delete(id);
                  backupFreshnessAutomationIds.delete(id);
                } else {
                  if (row.hasBackupFreshnessTrigger === false) {
                    backupFreshnessAutomationIds.delete(id);
                  } else if (definitionIds.has(id) || !knownFreshnessRecipeVersions.has(id)
                    || knownFreshnessRecipeVersions.get(id) !== row.executionRecipeVersion) {
                    freshnessIds.push(id);
                  }
                  knownFreshnessRecipeVersions.set(id, row.executionRecipeVersion);
                }
              }
              if (sources) sourceObservers.replace(sources);
              publishBackupFreshness(freshnessIds);
              fullRead = assignmentRefreshPending;
              continue;
            }
            const response = await claimClient.fetchAssignments(params.machineId, {
              signal: cancellation.signal,
              includeLegacyBackfillPending: !managedTargetBackfillDecided,
            });
            if (cancellation.signal.aborted || stopped || paused) return;
            if (!managedTargetBackfillDecided) {
              if (response.legacyBackfillPending === false) {
                managedTargetBackfillDecided = true;
              } else {
                startManagedTargetBackfillOnce();
              }
            }
            maxActiveRunsPerMachine = response.settings.maxActiveRunsPerMachine;
            wakeCapacityWaiters();
            assignments.replace(response.assignments, response.hasAdditionalAssignmentResidency);
            const forceAllFreshness = wakeReason === 'work-catch-up' || wakeReason === 'resumed';
            const nextKnownRecipeVersions = new Map<string, 2 | null | undefined>();
            const freshnessAutomationIds: string[] = [];
            for (const assignment of response.assignments) {
              const isNewAssignment = !knownFreshnessRecipeVersions.has(assignment.automationId);
              const previousRecipeVersion = knownFreshnessRecipeVersions.get(assignment.automationId);
              if (assignment.hasBackupFreshnessTrigger === false) {
                backupFreshnessAutomationIds.delete(assignment.automationId);
              } else {
                const changed = forceAllFreshness
                  || isNewAssignment
                  || previousRecipeVersion !== assignment.executionRecipeVersion
                  || definitionIds.has(assignment.automationId);
                if (changed && !nextKnownRecipeVersions.has(assignment.automationId)) {
                  freshnessAutomationIds.push(assignment.automationId);
                }
              }
              nextKnownRecipeVersions.set(assignment.automationId, assignment.executionRecipeVersion);
            }
            knownFreshnessRecipeVersions.clear();
            for (const [automationId, recipeVersion] of nextKnownRecipeVersions) {
              knownFreshnessRecipeVersions.set(automationId, recipeVersion);
            }
            publishBackupFreshness(freshnessAutomationIds);
            directRunClaimDeadlines.clear();
            // Omission never installs a fallback poll for an older server.
            for (const deadline of response.directRunClaimDeadlines ?? []) {
              directRunClaimDeadlines.set(deadline.runId, deadline.nextClaimAt);
            }
            sourceObservers.replace(response.runLifecycleSources ?? []);
            const recoveredAssignmentRead = assignmentReadFailed;
            assignmentReadFailed = false;
            assignmentRetryAfter = 0;
            assignmentRetry = undefined;
            if (recoveredAssignmentRead) publishActivity('observation');
            logAutomationInfo('Assignments refreshed', {
              machineId: params.machineId, count: response.assignments.length, wakeReason,
            });
            fullRead = assignmentRefreshPending;
          } while (fullRead || pendingAssignmentIds.size > 0);
          // The active claim loop consumes this snapshot and owns its next wake.
          if (claimInFlight) return;
          if (pendingQueuedWake) {
            scheduleClaimSoon('queued-wake-after-assignments-refresh');
          } else if (maxActiveRunsPerMachine > previousMaxActiveRunsPerMachine && assignments.size > 0) {
            scheduleCapacityRefill('assignment-settings-capacity-increased');
          } else {
            rescheduleClaim('assignments-refreshed', true);
          }
        } catch (error) {
          if (cancellation.signal.aborted) return;
          requestAssignmentRecovery(error);
          logAutomationWarn('Failed to refresh automation assignments', error, { machineId: params.machineId });
        } finally {
          if (assignmentReadCancellation === cancellation) {
            assignmentReadInFlight = null;
            assignmentReadCancellation = null;
            assignmentRefreshPending = false;
            if (previousResidency !== assignments.readResidency()) publishActivity();
          }
        }
      })();
    }
    // Existing waiters follow a superseding read, never its stale predecessor.
    while (assignmentReadInFlight) await assignmentReadInFlight;
  };

  const reconcileAssignments = async (
    automationIds: readonly string[], definitionIds: readonly string[] = [], residencyChanged = false,
  ) => {
    if (stopped || paused) return;
    for (const id of automationIds) pendingAssignmentIds.add(id);
    for (const id of definitionIds) pendingDefinitionIds.add(id);
    if (residencyChanged) {
      await refreshAssignments('assignment-residency-change', 'changed');
    } else if (pendingAssignmentIds.size > 0) {
      await refreshAssignments('exact-assignment-change', 'exact');
    }
  };

  const runTick = async (reason: string, forceCapacityRefill = false) => {
    if (stopped) return;
    if (paused) return;
    if (claimInFlight) return;

    let claimedRunStarted = false;
    let emptyClaim = false;
    let requester: Awaited<ReturnType<typeof acquireWorkflowRequesterCredentials>> = null;
    let executionOwnsRequester = false;
    const requesterWake = [...requesterWakes.values()].find(wake => wake.nextClaimAt <= Date.now());
    const consumeRequesterWake = (wake: NonNullable<typeof requesterWake>) => {
      // The async claim can only consume the wake it read. A later occurrence
      // on this scope starts from the new wake, even after an empty claim.
      if (requesterWakes.get(wake.key) === wake) requesterWakes.delete(wake.key);
    };
    let releaseClaim = () => {};
    // Preparation belongs to the same single-flight operation as dispatch.
    claimInFlight = new Promise<void>(resolve => { releaseClaim = resolve; });
    try {
      publishActivity('observation');
      if (assignmentRetryAfter > Date.now()) {
        rescheduleClaim('assignment-retry-after');
        return;
      }
      if (!requesterWake && (assignmentReadFailed || (pendingQueuedWake && assignmentReadInFlight))) {
        // Join startup/reconciliation already in flight. A queued push is
        // itself a claim wake even when this Machine has no current definitions.
        await refreshAssignments(reason);
        if (stopped || paused || assignmentReadFailed) return;
      }

      if (!requesterWake && !forceCapacityRefill && !pendingQueuedWake && !claimReadFailed) {
        const nextRunAt = getNextClaimAtMs();
        if (nextRunAt === null || nextRunAt > Date.now()) {
          rescheduleClaim('next-run-not-due');
          return;
        }
      }

      if (Date.now() < claimRetryAfter) {
        rescheduleClaim('retry-after');
        return;
      }
      if (!hasClaimCapacity()) {
        return;
      }
      if (stopped || paused || params.admissionDrain?.isQuiescing()) {
        if (!requesterWake) pendingQueuedWake = true;
        return;
      }
      if (requesterWake) {
        requester = await acquireRequester(requesterWake.scope);
        if (!requester) {
          consumeRequesterWake(requesterWake);
          if (requesterWake.runId) await reportMissingRequesterCustody(requesterWake.runId);
          return;
        }
      }
      const selectedCredentials = requester?.credentials ?? params.credentials;
      const selectedClaimClient = requester ? createAutomationClaimClient({ token: selectedCredentials.token }) : claimClient;
      if (!requesterWake) pendingQueuedWake = false;
      const claimResult = await selectedClaimClient.claimRun({
        machineId: params.machineId,
        leaseDurationMs: scheduler.leaseDurationMs,
        scope: requester ? 'workflow' : 'execution',
      });

      // A completed claim is authoritative progress for this loop, regardless
      // of whether the server had a Run ready for this machine.
      claimReadFailed = false;
      claimRetryAfter = 0;
      if (requesterWake) requesterWake.failedClaims = 0;
      else installedClaimRetry = undefined;

      const claimed = toClaimableRunPayload(claimResult);
      if (!claimed) {
        emptyClaim = !requesterWake;
        if (requesterWake) {
          // Home doesn't tell the installed Account how long another person's Run is held. A full lease later it is free.
          if (requesterWake.mayStillBeHeld) {
            requesterWake.mayStillBeHeld = undefined;
            requesterWake.nextClaimAt = Date.now() + scheduler.leaseDurationMs;
          } else consumeRequesterWake(requesterWake);
          return;
        }
        pendingKnownQueuedRunIds.clear();
        hasUnknownQueueDepth = false;
        // The request consumed its due wake. Refresh the server's next fact
        // once; only a future deadline or a new push may reopen an empty claim.
        const now = Date.now();
        if ([...directRunClaimDeadlines].some(([runId, at]) => at <= now && !activeExecutions.has(runId))) {
          await refreshAssignments('no-work-due-refresh');
        } else {
          const dueAssignmentIds: string[] = [];
          for (const row of assignments.getAll()) {
            if (row.nextClaimAt !== null && row.nextClaimAt <= now) dueAssignmentIds.push(row.automationId);
          }
          await reconcileAssignments(dueAssignmentIds);
        }
        return;
      }
      if (!requesterWake) {
        pendingKnownQueuedRunIds.delete(claimed.run.id);
        if (pendingKnownQueuedRunIds.size === 0 && !hasUnknownQueueDepth) pendingQueuedWake = false;
      }

      logger.infoFile('[WORKFLOW] Run phase', { event: 'workflow_run_phase', runId: claimed.run.id,
        phase: 'claim', timestamp: new Date().toISOString() });

      // The Account-scoped claim may return another admitted occurrence. Its
      // own private scope must be available before this executor reads content.
      const claimedScope: RequesterScope = requester && claimed.run.automationId && claimed.run.cause?.kind === 'manual'
        ? { kind: 'automation', id: claimed.run.automationId, accountId: requester.attribution.accountId }
        : { kind: 'exact', id: claimed.run.triggerId ?? claimed.run.id };
      if (requester && requesterWake && (claimedScope.kind !== requesterWake.scope.kind || claimedScope.id !== requesterWake.scope.id)) {
        const claimedRequester = await acquireRequester(claimedScope, requester.attribution.accountId);
        if (!claimedRequester) {
          await reportMissingRequesterCustody(claimed.run.id);
          return;
        }
        const previousRequester = requester;
        requester = claimedRequester;
        await releaseRequester(previousRequester.release, requesterWake.runId);
      }
      const runCredentials: AutomationRunCredentials = requester
        ? { kind: 'requester', credentials: requester.credentials, attribution: requester.attribution,
          ...(requester.armedWorkflow ? { armedWorkflow: requester.armedWorkflow } : {}) }
        : { kind: 'installed', credentials: params.credentials };
      if (stopped) return;
      const executionCredentials = runCredentials.credentials;
      const executionClaimClient = requester ? createAutomationClaimClient({ token: executionCredentials.token }) : selectedClaimClient;

      // The acquired executor now owns this lease. Its old wake fact is consumed.
      directRunClaimDeadlines.delete(claimed.run.id);
      const executionController = new AbortController();
      activeExecutions.set(claimed.run.id, {
        runId: claimed.run.id,
        automationId: claimed.run.automationId,
        scopeSessionId: claimed.automation?.scopeSessionId,
        consumesStartCapacity: false,
        attempt: claimed.run.attempt,
        controller: executionController,
      });
      publishActivity();
      claimedRunStarted = true;
      executionOwnsRequester = true;
      const admittedRequester = requester;
      const releaseClaimedScope = admittedRequester?.release;
      const selectedActionExecutor = claimed.run.automationId !== null && claimed.run.recipeKind === 'action-v1' ? createCliActionExecutorFromCredentials({
        ...actionExecutorOptions,
        credentials: executionCredentials,
        readCredentials: async () => executionCredentials,
        ...(runCredentials.kind === 'requester'
          ? { workflowRequesterCustody: createWorkflowRequesterCustody({
            credentials: executionCredentials, attribution: runCredentials.attribution, machineAdmission: claimed.run.machineAdmission,
            happyHomeDir: configuration.happyHomeDir, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
            homeServerIdentityId: params.requesterHomeServerIdentityId,
          }) }
          : { installedAccountActionSignal: workerCancellation.signal }),
      }) : undefined;

      const execution = (async () => {
        let custodySettled = false;
        let wasAtCapacity = false;
        let leaseExpiresAt = claimed.run.leaseExpiresAt;
        try {
          const executionResult = await executeClaimedRun({
            machineId: params.machineId,
            claimClient: executionClaimClient,
            actionExecutor: selectedActionExecutor,
            acquireMachineStartCapacity: (signal, onFull) => acquireMachineStartCapacity(claimed.run.id, executionController, signal, onFull),
            registerReviewHoldRefresh: (refresh) => {
              const active = activeExecutions.get(claimed.run.id);
              if (active?.controller !== executionController) return;
              active.refreshReviewHolds = () => { void refresh().catch((error) =>
                logAutomationWarn('Failed to refresh workflow review holds', error, { runId: claimed.run.id })); };
            },
            heartbeatMs: scheduler.heartbeatMs,
            leaseDurationMs: scheduler.leaseDurationMs,
            ...(params.coordinateWorkflowRun
              ? { coordinateWorkflowRun: (claim: Parameters<NonNullable<typeof params.coordinateWorkflowRun>>[0]) => params.coordinateWorkflowRun!({ ...claim,
                machineAdmission: claimed.run.machineAdmission,
                storageSignal: workerCancellation.signal,
                onStepActivity: activity => observeStepActivity(claimed.run.id, executionController, activity),
                registerLiveWorkProducer: producer => {
                  const active = activeExecutions.get(claimed.run.id);
                  if (active?.controller !== executionController) return () => {};
                  active.coordinatorWork = producer;
                  active.unsubscribeCoordinatorWork = producer.subscribe(publishActivity);
                  publishActivity();
                  return () => {
                    active.unsubscribeCoordinatorWork?.();
                    active.unsubscribeCoordinatorWork = undefined;
                    active.coordinatorWork = undefined;
                    publishActivity();
                  };
                },
              }, runCredentials) }
              : {}),
            resolveAutomationAccountEncryption: async (signal) => await resolveAutomationWorkerAccountEncryption({
              token: executionCredentials.token,
              credentials: executionCredentials,
              signal,
            }),
            requesterRun: runCredentials.kind === 'requester',
            ...(params.finishOwnCreationSetup ? { finishOwnCreationSetup: params.finishOwnCreationSetup } : {}),
            signal: executionController.signal,
            onLeaseRenewed: renewedUntil => { leaseExpiresAt = renewedUntil; },
            claimed,
          });
          custodySettled = executionResult.custodySettled;

          // A released/parked Run owns no material work during reconciliation.
          // The map remains the claim/capacity authority.
          const active = activeExecutions.get(claimed.run.id);
          if (active?.controller === executionController) {
            wasAtCapacity = wasAtCapacity || !hasClaimCapacity();
            active.materialWorkReleased = true;
            active.consumesStartCapacity = false;
            wakeCapacityWaiters();
            publishActivity();
          }

          if (admittedRequester && !custodySettled) {
            // The installed Account is never told about another person's Run. Its unsettled
            // lease wakes a claim with that person's own sign-in.
            requesterWakes.set(claimed.run.id, { key: claimed.run.id, scope: claimedScope, runId: claimed.run.id,
              nextClaimAt: leaseExpiresAt, mayStillBeHeld: true });
          }
          if (claimed.run.automationId !== null) {
            const { automationId, cause } = claimed.run;
            if (backupFreshnessAutomationIds.has(automationId)) publishBackupFreshness([automationId]);
            const assignment = assignments.get(automationId);
            // Schedule settlement can release its next occurrence. An unresolved
            // lease or a cached deadline also needs the server's next wake fact.
            if ((cause.kind === 'trigger' && cause.triggerKind === 'schedule')
              || !custodySettled || typeof assignment?.nextClaimAt === 'number') {
              await reconcileAssignments([automationId]);
            }
          } else if (!custodySettled && !admittedRequester) {
            // A direct Run has no assignment row to wake it, so its unsettled lease does.
            // An empty claim then reads the server's own deadline.
            directRunClaimDeadlines.set(claimed.run.id, leaseExpiresAt);
          }

        } catch (error) {
          const errorClass = classifyAutomationWorkerError(error);
          // A Run's terminal/retry facts are settled by its lifecycle owner.
          // Keep this diagnostic local to the Run; changing the shared claim
          // retry state here would let concurrently settling executions erase
          // or extend each other's claim backoff.
          logAutomationWarn('Automation worker execution failed', error, {
            machineId: params.machineId,
            errorClass,
            runId: claimed.run.id,
            automationId: claimed.run.automationId,
          });
        } finally {
          const active = activeExecutions.get(claimed.run.id);
          let releasedRequester = false;
          if (active?.controller === executionController) {
            wasAtCapacity = wasAtCapacity || !hasClaimCapacity();
            active.unsubscribeCoordinatorWork?.();
            activeExecutions.delete(claimed.run.id);
            publishActivity();
            wakeCapacityWaiters();
            // A Cancel hint delivered to this claim interrupts its observation;
            // startup itself may still be running. Transfer retained custody to
            // recovery so its existing operation-completion wait stays armed.
            // This also covers cancellation learned by the coordinator's read.
            const needsCustodyRecovery = !custodySettled || executionController.signal.aborted;
            if (needsCustodyRecovery && !stopped && (claimed.run.automationId === null || claimed.run.recipeKind === 'workflow-v2'
              || claimed.run.executionInputEnvelope !== null)) {
              if (admittedRequester) {
                // Preserve the admitted credential while recovery joins any
                // still-running Session start, including a disabled trigger.
                releasedRequester = true;
                try {
                  const { id: runId, machineAdmission } = claimed.run;
                  const { attribution, credentials } = admittedRequester;
                  // An encrypted schedule binds the key after claiming, under the exact Run.
                  const kept = machineAdmission?.encryptionMode === 'e2ee' && !credentials.heldWorkflowRun
                    ? await readHeldWorkflowRun({ ...attribution, happyHomeDir: configuration.happyHomeDir,
                      scopeId: runId, homeServerIdentityId: params.requesterHomeServerIdentityId })
                    : undefined;
                  await params.recoverWorkflowRuns?.(runId, {
                    attribution, machineAdmission, credentials: kept ? bindHeldRunKey(credentials, { runId, ...kept }) : credentials,
                  }, workerCancellation.signal);
                }
                // Recovery needs Home too. While it is away, the wake kept above still has to be scheduled below.
                catch (error) { logCustodyRecoveryFailure(error, claimed.run.id); }
                finally { await releaseRequester(releaseClaimedScope, claimed.run.id); }
              } else recoverWorkflowCustody(claimed.run.id);
            }
          }
          if (!releasedRequester) await releaseRequester(releaseClaimedScope, claimed.run.id);
          continueClaiming(wasAtCapacity, 'run-settled');
        }
      })();
      executionUnwinds.add(execution);
      void execution.finally(() => { executionUnwinds.delete(execution); }).catch(error => {
        logAutomationWarn('Automation worker unwind failed', error, { runId: claimed.run.id });
      });
    } catch (error) {
      const errorClass = classifyAutomationWorkerError(error);
      const retryAfterMs = nextAutomationRetryDelayMs({ error });
      const failedClaims = ((requesterWake ?? installedClaimRetry)?.failedClaims ?? 0) + 1;
      const retryDelayMs = retryAfterMs === null ? nextAutomationUnavailableRetryDelayMs({ error, failures: failedClaims }) : null;
      const retry = retryDelayMs === null ? undefined : { nextClaimAt: Date.now() + retryDelayMs, failedClaims };
      // One person's failed claim holds back neither this Account's claims nor another person's.
      if (requesterWake && retry) Object.assign(requesterWake, retry);
      else {
        claimReadFailed = true;
        claimRetryAfter = retryAfterMs === null ? 0 : Date.now() + retryAfterMs;
        if (!requesterWake) installedClaimRetry = retry;
        // A refused claim is not tried again; left due, it would take every later turn of the claim loop.
        else if (retryAfterMs === null) consumeRequesterWake(requesterWake);
      }
      logAutomationWarn('Automation worker tick failed', error, {
        machineId: params.machineId,
        errorClass,
        retryAfterMs,
        assignmentCount: assignments.size,
      });
    } finally {
      try {
        if (!executionOwnsRequester) await releaseRequester(requester?.release, requesterWake?.runId);
      } finally {
        claimInFlight = null;
        releaseClaim();
      }

      if (claimedRunStarted) {
        if (hasPendingQueuedWork() && hasClaimCapacity()) {
          // Refill through the same map and claim timer after releasing request
          // admission, bounded by local claim capacity so parked runs never
          // accumulate unbounded lease heartbeats.
          scheduleCapacityRefill('claimed-run-capacity-available');
        } else if (hasClaimCapacity()) {
          rescheduleClaim('claimed-run-complete');
        }
        return;
      }
      if (!hasClaimCapacity()) {
        return;
      }
      // An empty claim for this Account says nothing about a requester's Run that became due meanwhile.
      const requesterWakeDue = [...requesterWakes.values()].some(wake => wake.nextClaimAt <= Date.now());
      if (pendingQueuedWake || requesterWakeDue) {
        if (Math.max(claimRetryAfter, assignmentRetryAfter) > Date.now()) {
          rescheduleClaim('queued-wake-blocked');
        } else if (claimReadFailed || assignmentReadFailed) {
          rescheduleClaim('queued-wake-recovery');
        } else {
          scheduleClaimSoon('queued-wake-pending');
        }
        return;
      }
      rescheduleClaim('tick-complete', false, emptyClaim);
    }
  };

  const unsubscribeAdmission = params.admissionDrain?.subscribe(() => {
    wakeCapacityWaiters();
    if (params.admissionDrain?.isQuiescing()) { clearClaimTimer(); return; }
    if (pendingQueuedWake) scheduleClaimSoon('admission-reopened');
    else rescheduleClaim('admission-reopened', true);
  });

  const catchUp = async (
    changedRunIds?: readonly string[],
    changes?: AutomationAssignmentChanges,
    assignmentRead?: Promise<void>,
  ): Promise<void> => {
    if (stopped) return;
    if (changes) await reconcileAssignments(changes.automationIds, changes.definitionIds, changes.assignmentResidencyChanged);
    // Progress from work this worker still owns does not create a new claim.
    // Unknown or released Runs still need the ordinary recovery path.
    if (changedRunIds?.every(runId => {
      const active = activeExecutions.get(runId);
      return active && !active.materialWorkReleased && !active.controller.signal.aborted;
    })) return;
    // Installed assignment recovery must start even when requester Run custody is unavailable.
    // Resume already starts this read. Exact feed changes reconcile their own rows.
    const installedAssignments = assignmentRead ?? (!changes || assignmentReadFailed
      ? refreshAssignments('work-catch-up', 'supersede') : undefined);
    try {
      const host = params.requesterWorkAttributionV1;
      if (host) {
        type WorkflowRequesterScopeBinding = Extract<
          Awaited<ReturnType<typeof listWorkflowRequesterCredentialScopes>>,
          { status: 'ready' }
        >['bindings'][number];
        let foreignScopes: WorkflowRequesterScopeBinding[];
        if (changedRunIds === undefined) {
          const scopes = await listWorkflowRequesterCredentialScopes({ happyHomeDir: configuration.happyHomeDir,
            serverId: host.serverId, machineId: params.machineId, installationId: host.installationId });
          if (scopes.status === 'unavailable') throw new Error(scopes.reason);
          foreignScopes = scopes.bindings.filter(scope => scope.attribution.accountId !== host.accountId);
        } else {
          const changedRunIdSet = new Set(changedRunIds);
          const changedAutomationIdSet = new Set(changes?.automationIds ?? []);
          if (changedAutomationIdSet.size > 0) {
            const scopes = await listWorkflowRequesterCredentialScopes({ happyHomeDir: configuration.happyHomeDir,
              serverId: host.serverId, machineId: params.machineId, installationId: host.installationId });
            if (scopes.status === 'unavailable') throw new Error(scopes.reason);
            foreignScopes = scopes.bindings.filter(scope => scope.attribution.accountId !== host.accountId
              && (changedRunIdSet.has(scope.sessionId)
                || (scope.automationId !== undefined && changedAutomationIdSet.has(scope.automationId))));
          } else {
            const matchedById = new Map<string, WorkflowRequesterScopeBinding>();
            const exactReads = await Promise.all([...changedRunIdSet].map(async (runId) =>
              await listWorkflowRequesterCredentialScopes({ happyHomeDir: configuration.happyHomeDir,
                serverId: host.serverId, machineId: params.machineId, installationId: host.installationId, scopeId: runId })));
            for (const scopes of exactReads) {
              if (scopes.status === 'unavailable') throw new Error(scopes.reason);
              for (const scope of scopes.bindings) {
                if (scope.attribution.accountId !== host.accountId) matchedById.set(scope.sessionId, scope);
              }
            }
            foreignScopes = [...matchedById.values()];
          }
        }
        await Promise.all(foreignScopes.map(async (scope) => {
          await reconcileWorkflowRequesterCredentialScope({ happyHomeDir: configuration.happyHomeDir,
            serverId: host.serverId, machineId: params.machineId, installationId: host.installationId,
            scopeId: scope.sessionId, serverHttpBaseUrl: resolveServerHttpBaseUrl(), signal: workerCancellation.signal,
            ...(params.requesterHomeServerIdentityId ? { homeServerIdentityId: params.requesterHomeServerIdentityId } : {}) });
          requesterWakes.set(scope.sessionId, { key: scope.sessionId, scope: { kind: 'exact', id: scope.sessionId },
            nextClaimAt: Date.now(), mayStillBeHeld: true });
        }));
      }
      if (changedRunIds && changedRunIds.length > 0) {
        for (const runId of changedRunIds) pendingKnownQueuedRunIds.add(runId);
      } else {
        hasUnknownQueueDepth = true;
      }
      pendingQueuedWake = true;
    } finally {
      await installedAssignments;
    }
    if (assignmentReadFailed || assignmentRetryAfter > Date.now()) return;
    await runTick('work-catch-up');
  };

  logAutomationInfo('Automation worker started', {
    machineId: params.machineId,
    leaseDurationMs: scheduler.leaseDurationMs,
    heartbeatMs: scheduler.heartbeatMs,
  });

  return {
    liveWorkProducer,
    stop: () => stopWorker('manual'),
    refreshAssignments: async () => {
      await refreshAssignments('manual-refresh');
    },
    catchUp,
    pause: () => {
      if (stopped || paused) return;
      paused = true;
      cancelAssignmentRead();
      sourceObservers.clear();
      requesterCustodyObservation?.dispose();
      requesterCustodyObservation = undefined;
      clearClaimTimer();
    },
    resume: async () => {
      if (stopped || !paused) return;
      paused = false;
      observeRequesterCustody();
      wakeCapacityWaiters();
      // Assignment recovery can proceed even when requester custody is unavailable.
      const resumedAssignments = refreshAssignments('resumed', 'supersede');
      rescheduleClaim('resumed');
      await catchUp(undefined, undefined, resumedAssignments);
    },
    handleServerUpdate: (update: Update) => {
      if (stopped) return;
      const body = update?.body;
      if (!body || typeof body !== 'object') return;
      if (body.t === 'automation-run-updated'
        && body.automationId !== null
        && body.state === 'succeeded'
        && backupFreshnessAutomationIds.has(body.automationId)) {
        publishBackupFreshness([body.automationId]);
      }
      if (body.t === 'automation-upsert' || body.t === 'automation-delete') {
        void reconcileAssignments([body.automationId], [body.automationId]);
        return;
      }

      if (body.t === 'automation-assignment-updated' && body.machineId === params.machineId) {
        if (body.reconcile === 'automation') void reconcileAssignments([body.automationId], [body.automationId]);
        else scheduleAssignmentsRefreshSoon('socket-assignment-updated');
        return;
      }

      invalidateActiveExecution(update);
      let requesterScope: RequesterScope | undefined;
      if (body.t === 'automation-run-updated' && body.targetMachineId === params.machineId) {
        if (body.requesterScope?.kind === 'workflow_trigger' && typeof body.requesterScope.id === 'string') {
          requesterScope = { kind: 'exact', id: body.requesterScope.id };
        } else if (body.automationId && typeof body.workflowAutomationRequesterAccountId === 'string') {
          requesterScope = { kind: 'automation', id: body.automationId, accountId: body.workflowAutomationRequesterAccountId };
        }
      }
      if (body.t === 'automation-run-updated' && body.targetMachineId === params.machineId
        && isTerminalAutomationRunStateV3(body.state) && params.requesterWorkAttributionV1) {
        requesterWakes.delete(body.runId);
        const host = params.requesterWorkAttributionV1;
        const binding = { happyHomeDir: configuration.happyHomeDir, serverHttpBaseUrl: resolveServerHttpBaseUrl(),
          serverId: host.serverId, machineId: params.machineId, installationId: host.installationId,
          signal: workerCancellation.signal };
        const retire = body.automationId === null ? retireWorkflowRequesterCredentials : settleWorkflowRequesterCredentialRetirement;
        const retirement = requesterScope?.kind === 'automation'
          ? settleWorkflowAutomationRequesterRetirement({ ...binding, homeServerIdentityId: params.requesterHomeServerIdentityId,
            automationId: requesterScope.id, accountId: requesterScope.accountId })
          : retire({ ...binding, scopeId: requesterScope?.id ?? body.runId });
        void retirement.catch(error =>
          logAutomationWarn('Workflow requester custody retirement failed', error, { runId: body.runId }));
      }

      if (body.t === 'automation-run-updated' && body.targetMachineId === params.machineId
        && isTerminalAutomationRunStateV3(body.state)
        && !activeExecutions.has(body.runId)) {
        recoverWorkflowCustody(body.runId, requesterScope);
        return;
      }

      if (
        body.t === 'automation-run-updated'
        && body.targetMachineId === params.machineId
        && body.workflowControl === 'cancel_requested'
        && body.state !== 'queued'
        && !activeExecutions.has(body.runId)
      ) {
        recoverWorkflowCustody(body.runId, requesterScope);
        return;
      }

      if (body.t === 'automation-run-updated' && body.state === 'queued') {
        if (body.targetMachineId === params.machineId) {
          logger.infoFile('[WORKFLOW] Run phase', { event: 'workflow_run_phase', runId: body.runId,
            phase: 'daemon_receipt', timestamp: new Date().toISOString() });
        }
        if (requesterScope) {
          const key = requesterScope.kind === 'exact' ? requesterScope.id : body.runId;
          requesterWakes.set(key, { key, scope: requesterScope, runId: body.runId, nextClaimAt: Date.now() });
        } else {
          if (typeof body.runId === 'string' && body.runId.length > 0) pendingKnownQueuedRunIds.add(body.runId);
          else hasUnknownQueueDepth = true;
          pendingQueuedWake = true;
        }
        scheduleClaimSoon('socket-run-queued');
      }
    },
  };
}
