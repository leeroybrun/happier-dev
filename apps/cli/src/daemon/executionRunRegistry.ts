import { configuration } from '../configuration';
import { logger } from '../ui/logger';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, statSync, watch, type BigIntStats, type FSWatcher } from 'node:fs';
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { DaemonExecutionRunMarkerPersistenceReadSchema, DaemonExecutionRunMarkerOwnerWriteSchema, DaemonExecutionRunMarkerSchema } from '@happier-dev/protocol/daemon/executionRuns';
import type { DaemonExecutionRunMarker, DaemonExecutionRunMarkerPersistenceRead, DaemonExecutionRunMarkerOwnerWrite } from '@happier-dev/protocol';
import { WorkerUpdateV1Schema } from '@happier-dev/protocol/sessions/relations/workerUpdateV1';
import { FollowPolicyV1Schema } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { buildBackendTargetKeyV2, readBackendTargetRefV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import { ReviewRoundBindingV1Schema } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { readRetryableSavedReviewWorkCwd } from '@/agent/runtime/bridges/executionRun/reviewSavedWork';
import { z } from 'zod/mini';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { readOrCreateDeviceLocalSecretStorage, type DeviceLocalSecretStorage } from './deviceLocalSecretStorage';
import { resolveReleaseRingScopedBasename } from '../cli/runtime/publicReleaseChannel';
import {
  ensureProtectedLocalStateDirectory,
  publishProtectedLocalStateFileIfAbsent,
  readProtectedLocalStateFile,
  removeProtectedLocalStateFile,
  verifyProtectedLocalStatePath,
  writeProtectedLocalStateFileAtomic,
} from '../utils/fs/protectedLocalState';
import { isPidPresent } from '@happier-dev/cli-common/process';
import { processGenerationProvesReuse, readCurrentProcessStartTimeMs, readProcessIdentityByPid } from './processIdentity';
import {
  RetainedExecutionRunRecordSchema, projectRetainedExecutionRunState, projectExecutionRunHostLoss,
  type RetainedExecutionRunRecord,
} from '@/agent/runtime/bridges/executionRun/retainedState';
import type { ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import { isExecutionRunInRequesterAccountScope } from '@/agent/runtime/bridges/executionRun/requesterScope';
import { composeExecutionRunWorkerUpdate, deriveExecutionRunWorkerUpdateLocalId, shouldWakeParentForExecutionRunUpdate } from '@/agent/runtime/bridges/executionRun/executionRunWorkerUpdate';
import type { LiveWorkItemV1, LiveWorkProducerV1 } from './lifecycle/managedActivity';
import { resolveExecutionRunLifecycle } from '@/agent/runtime/bridges/executionRun/resolveExecutionRunLifecycle';
import { projectExecutionRunPublicState } from '@/agent/runtime/bridges/executionRun/publicState';
import { ActionRequestAttributionV1Schema } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { SessionInputCausalPermissionAuthorityV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { asHostProtocolZod } from '@/plugins/runtime/protocolComposableZodAdapter';
import { RequesterWorkAttributionV1Schema, type RequesterWorkAttributionV1 } from './lifecycle/requesterWorkAttribution';
import { areServerProfileIdentifiersEquivalent } from '@happier-dev/protocol/features/payload/capabilities/serverIdentityCapabilities';
import { notifyDaemonSessionActivityChanged } from './controlClient';
import { resolveExecutionRunFollowOccurrenceV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowInputV1';
import { EXECUTION_RUN_KIND_BY_INTENT } from '@happier-dev/protocol/execution/runs/startRequest';
import type { StoredCredentials } from '@/persistence';

const retainedStateEntryPattern = /^state-[a-f0-9]{64}\.sealed$/;
const workerUpdateEntryPattern = /^worker-update-[a-f0-9]{64}\.sealed$/;
let settledHostLossOccurrences = new Set<string>();

type RetainedExecutionRunExpiry = Pick<ExecutionRunState, 'runId' | 'status' | 'finishedAtMs' | 'retentionPolicy'>;
const retainedRunExpiryListeners = new Set<(run: RetainedExecutionRunExpiry) => void>();

export function subscribeToRetainedExecutionRunExpiry(listener: (run: RetainedExecutionRunExpiry) => void): () => void {
  retainedRunExpiryListeners.add(listener);
  return () => { retainedRunExpiryListeners.delete(listener); };
}

const liveWorkListeners = new Set<() => void>();
function notifyExecutionRunLiveWorkChanged(): void {
  for (const listener of liveWorkListeners) {
    try { listener(); } catch { /* Observation cannot alter retained execution custody. */ }
  }
}

/**
 * Reads the existing lifecycle records, visibility markers and retained delivery
 * custody. A demand-owned directory watcher also observes Session process writes.
 * Native watcher failure and incomplete parsing cannot establish inactivity.
 */
/** The markers as last read. Each read asks the file system whether a file changed before it takes one from here. */
const markerProjections = new Map<string, ExecutionRunMarkerProjection>();

export function createExecutionRunLiveWorkProducer(): LiveWorkProducerV1 {
  const listeners = new Set<() => void>();
  type RetainedWork = Readonly<{ runId: string; state: LiveWorkItemV1['state']; attribution?: RequesterWorkAttributionV1 }>;
  const retainedProjections = new Map<string, RetainedExecutionRunProjection<RetainedWork>>();
  let invalidated = true;
  let pending: Promise<Awaited<ReturnType<LiveWorkProducerV1['read']>>> | undefined;
  let watcher: FSWatcher | undefined;
  let watchedDirectory: string | undefined;
  let watchedIdentity: Readonly<{ dev: number; ino: number }> | undefined;
  let watcherFailed = false;
  let reportedWatchFailure: string | undefined;
  const notify = () => {
    invalidated = true;
    for (const listener of listeners) {
      try { listener(); } catch { /* Observation cannot alter execution custody. */ }
    }
  };
  const closeWatcher = () => {
    const current = watcher;
    watcher = undefined;
    watchedDirectory = undefined;
    watchedIdentity = undefined;
    retainedProjections.clear();
    current?.close();
  };
  const watchFailed = (error?: unknown) => {
    watcherFailed = true;
    const code = (error as NodeJS.ErrnoException | undefined)?.code ?? 'unknown';
    if (reportedWatchFailure === code) return;
    reportedWatchFailure = code;
    logger.warn('[executionRunRegistry] The Run directory cannot be watched; work stays unknown until a full read can watch it again', { code });
  };
  const armWatcher = () => {
    const directory = resolveExecutionRunMarkerDir();
    if (watcher && watchedDirectory !== directory) { closeWatcher(); watcherFailed = false; }
    if (!listeners.size || watcher || watcherFailed) return;
    try {
      mkdirSync(directory, { recursive: true });
      const identity = statSync(directory);
      const armed = watch(directory, { persistent: false }, (_event, filename) => {
        const entry = filename?.toString();
        if (entry && entry !== basename(directory) && !isCanonicalExecutionRunMarkerEntry(entry)
          && !retainedStateEntryPattern.test(entry)
          && !workerUpdateEntryPattern.test(entry)) return;
        notify();
      });
      watcher = armed;
      reportedWatchFailure = undefined;
      watchedDirectory = directory;
      watchedIdentity = { dev: identity.dev, ino: identity.ino };
      const unavailable = (error?: unknown) => {
        if (watcher !== armed) return;
        watchFailed(error);
        closeWatcher();
        notify();
      };
      armed.on('error', unavailable);
      armed.on('close', unavailable);
    } catch (error) {
      // Directory removal can race watcher installation. Other native failures
      // wait for the next full read.
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') watchFailed(error);
    }
  };
  const readSnapshot = async () => {
      armWatcher();
      const observedWatcher = watcher;
      const observedIdentity = watchedIdentity;
      let coverage: 'complete' | 'unknown' = observedWatcher ? 'complete' : 'unknown';
      const incomplete = () => { coverage = 'unknown'; };
      await Promise.all(retainedStateWrites.values());
      const directory = resolveExecutionRunMarkerDir();
      let sharedEntries: readonly string[] | undefined;
      let sharedDirStat: BigIntStats | null = null;
      let sharedReadError: unknown;
      try {
        [sharedEntries, sharedDirStat] = await Promise.all([
          readdir(directory).catch((error: unknown) => {
            if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [] as string[];
            throw error;
          }),
          lstat(directory, { bigint: true }).catch(() => null),
        ]);
      } catch (error) {
        sharedReadError = error;
      }
      const observations = sharedReadError !== undefined
        ? [
          { status: 'rejected' as const, reason: sharedReadError },
          { status: 'rejected' as const, reason: sharedReadError },
          { status: 'rejected' as const, reason: sharedReadError },
        ]
        : await Promise.allSettled([
          listExecutionRunMarkersRaw(incomplete, { entries: sharedEntries, dirStat: sharedDirStat, projections: markerProjections }),
          readRetainedExecutionRunProjections({
            onUnavailable: incomplete,
            entries: sharedEntries,
            dirStat: sharedDirStat,
            projections: retainedProjections,
            project: record => ({ runId: record.state.runId,
              state: record.state.status === 'running' || record.terminalEventId ? 'active' as const : 'settled' as const,
              attribution: record.requesterWorkAttributionV1 }),
          }),
          readPendingExecutionRunWorkerUpdates(incomplete, [], { entries: sharedEntries, dirStat: sharedDirStat }),
        ]);
      const items = new Map<string, LiveWorkItemV1>();
      const put = (runId: string, state: LiveWorkItemV1['state'], attribution?: RequesterWorkAttributionV1) => {
        const prior = items.get(runId);
        if (prior?.state === 'active' && state !== 'active') return;
        const compatible = !prior || prior.state !== 'active' || state !== 'active'
          || attribution && !('kind' in prior.attribution)
            && attribution.serverId === prior.attribution.serverId && attribution.accountId === prior.attribution.accountId
            && attribution.machineId === prior.attribution.machineId && attribution.installationId === prior.attribution.installationId;
        items.set(runId, { category: 'execution_run', ownerRef: runId,
          attribution: compatible && attribution ? attribution : { kind: 'unknown' }, state });
      };
      const [markers, retained, deliveries] = observations;
      if (markers.status === 'fulfilled') for (const marker of markers.value) {
        put(marker.runId, isRunningMarker(marker) || marker.executionRunConnectedServicesCleanupReceiptV1 ? 'active' : 'settled', marker.requesterWorkAttributionV1);
      }
      if (retained.status === 'fulfilled') for (const record of retained.value) {
        put(record.runId, record.state, record.attribution);
      }
      if (deliveries.status === 'fulfilled') for (const delivery of deliveries.value) put(delivery.update.workerId, 'active', delivery.requesterWorkAttributionV1);
      if (observedWatcher && watcher === observedWatcher) {
        try {
          const currentIdentity = await stat(resolveExecutionRunMarkerDir());
          if (currentIdentity.dev !== observedIdentity?.dev || currentIdentity.ino !== observedIdentity?.ino) {
            closeWatcher();
            armWatcher();
            notify();
          }
        } catch { closeWatcher(); notify(); }
      }
      if (observations.some(result => result.status === 'rejected') || !watcher || watcher !== observedWatcher) coverage = 'unknown';
      // Re-arm after a directory removal raced the initial watch. The
      // uncovered scan remains unknown until the aggregate reads it again.
      if (!observedWatcher && !watcherFailed && listeners.size) {
        armWatcher();
        if (watcher) notify();
      }
      return { items: [...items.values()], coverage };
  };
  return {
    name: 'executionRuns',
    read(scope) {
      // A full read tries a refused watch again. A passive refresh does not:
      // the failure itself causes one.
      if (scope !== 'changed') watcherFailed = false;
      if (pending) return pending;
      // Both pushed changes and explicit confirmations verify current file
      // identities. The latter need no watcher delivery to observe a change.
      const observation = (async () => {
        let snapshot: Awaited<ReturnType<typeof readSnapshot>>;
        do {
          invalidated = false;
          snapshot = await readSnapshot();
        } while (invalidated && snapshot.coverage === 'complete');
        return snapshot;
      })();
      const result = observation.finally(() => {
        if (pending !== result) return;
        pending = undefined;
        // Directory replacement leaves that observation unknown and pushes
        // one fresh covered observation.
        if (invalidated && listeners.size) notify();
      });
      pending = result;
      return result;
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        watcherFailed = false;
        liveWorkListeners.add(notify);
      }
      armWatcher();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          liveWorkListeners.delete(notify);
          closeWatcher();
        }
      };
    },
  };
}

function retainedStatePath(runId: string): string {
  return join(resolveExecutionRunMarkerDir(), `state-${digestEntryIdentity([runId])}.sealed`);
}

// Only failed observations are retained. File/key/permission changes retry the
// real reader; unchanged failures remain unknown without reopening/decrypting.
const unavailableRetainedEntries = new Map<string, Readonly<{ observation: string | null }>>();

function pruneUnavailableRetainedEntries(prefix: string, entries: readonly string[]): void {
  const directory = resolveExecutionRunMarkerDir();
  const present = new Set(entries.map(entry => join(resolveExecutionRunMarkerDir(), entry)));
  for (const path of unavailableRetainedEntries.keys()) {
    if (dirname(path) !== directory || basename(path).startsWith(prefix) && !present.has(path)) {
      unavailableRetainedEntries.delete(path);
    }
  }
}

function retainedEntryStatIdentity(value: BigIntStats): string {
  return [value.dev, value.ino, value.size, value.mtimeNs, value.ctimeNs, value.mode, value.uid].join(':');
}

function buildRetainedEntryObservation(
  entry: BigIntStats,
  key: BigIntStats,
  directory: BigIntStats,
  admittedKeyIdentity?: string,
): string | null {
  const keyIdentity = retainedEntryStatIdentity(key);
  if (admittedKeyIdentity !== undefined && (keyIdentity !== admittedKeyIdentity
    || entry.ino === 0n || key.ino === 0n || directory.ino === 0n)) return null;
  return `${retainedEntryStatIdentity(entry)}|${keyIdentity}|${directory.dev}:${directory.ino}:${directory.mode}:${directory.uid}`;
}

function buildMarkerEntryObservation(
  entry: BigIntStats,
  directory: BigIntStats,
): string | null {
  if (entry.ino === 0n || directory.ino === 0n) return null;
  return `${retainedEntryStatIdentity(entry)}|${directory.dev}:${directory.ino}:${directory.mode}:${directory.uid}`;
}

async function retainedEntryObservation(path: string, admittedKeyIdentity?: string): Promise<string | null> {
  try {
    const [entry, key, directory] = await Promise.all([
      lstat(path, { bigint: true }), lstat(configuration.deviceLocalSecretKeyFile, { bigint: true }),
      lstat(resolveExecutionRunMarkerDir(), { bigint: true }),
    ]);
    return buildRetainedEntryObservation(entry, key, directory, admittedKeyIdentity);
  } catch { return null; }
}

function reportUnavailableRetainedEntry(path: string, observation: string | null,
  diagnostic: Readonly<{ code: string; entry: string; reason?: string }>, message: string): void {
  const reported = unavailableRetainedEntries.has(path);
  // On Windows a repaired ACL or a program that let go of the file leaves its stat identity unchanged.
  const readAgain = process.platform === 'win32' && diagnostic.reason === 'read_failed';
  unavailableRetainedEntries.set(path, { observation: readAgain ? null : observation });
  if (!reported) logger.warn(message, diagnostic);
}

// Serialization belongs to this file's existing persistence owner, including
// provider-acceptance ACK writes. It does not decide Run/controller lifecycle.
const retainedStateWrites = new Map<string, Promise<void>>();
function serializeRetainedStateWrite<T>(runId: string, write: () => Promise<T>): Promise<T> {
  const path = retainedStatePath(runId);
  const previous = retainedStateWrites.get(path) ?? Promise.resolve();
  const next = previous.then(write, write);
  const tracked = next.then(() => {}, () => {}).finally(() => {
    if (retainedStateWrites.get(path) === tracked) retainedStateWrites.delete(path);
  });
  retainedStateWrites.set(path, tracked);
  return next;
}

// What this process last wrote for each of its working Runs. It answers a read only while the file is
// still that same write, so a write by another process is always read from disk.
const writtenRetainedRecords = new Map<string, Readonly<{ observation: string; contents: string }>>();

async function rememberWrittenRetainedRecord(path: string, record: RetainedExecutionRunRecord): Promise<void> {
  const observation = record.state.status === 'running' ? await retainedEntryObservation(path) : null;
  if (observation === null) writtenRetainedRecords.delete(path);
  else writtenRetainedRecords.set(path, { observation, contents: JSON.stringify(record) });
}

function readSealedRetainedRunState(path: string): Promise<string> {
  return readProtectedLocalStateFile(path, { atomicSnapshot: true });
}

async function readRetainedExecutionRunRecordWithStorage(
  runId: string,
  getStorage: () => Promise<DeviceLocalSecretStorage>,
): Promise<RetainedExecutionRunRecord | null> {
  const path = retainedStatePath(runId);
  const written = writtenRetainedRecords.get(path);
  if (written) {
    if (written.observation === await retainedEntryObservation(path)) {
      return createStoredReadSchema(RetainedExecutionRunRecordSchema).parse(JSON.parse(written.contents));
    }
    // The writer may have published a newer checkpoint while this read checked the file.
    if (writtenRetainedRecords.get(path) === written) writtenRetainedRecords.delete(path);
  }
  let ciphertext: string;
  try {
    ciphertext = await readSealedRetainedRunState(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw error;
  }
  const storage = await getStorage();
  const record = createStoredReadSchema(RetainedExecutionRunRecordSchema).parse(storage.openJson({
    purpose: 'execution_run_state', ciphertext,
  }));
  if (record.state.runId !== runId) throw new Error('Retained execution state identity mismatch');
  return record;
}

export async function readRetainedExecutionRunRecord(runId: string): Promise<RetainedExecutionRunRecord | null> {
  return await readRetainedExecutionRunRecordWithStorage(
    runId,
    () => readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile }),
  );
}

/** Whether this computer has read its Runs and holds none by this id. A missing folder or an unreadable record doesn't say so. */
export async function isExecutionRunRecordAbsent(runId: string): Promise<boolean> {
  try {
    return await readRetainedExecutionRunRecord(runId) === null && (await stat(resolveExecutionRunMarkerDir())).isDirectory();
  } catch { return false; }
}

/** Follow can expose a terminal occurrence once its selected parent report is readable or has been accepted. */
export async function readRetainedExecutionRunFollowState(runId: string): Promise<RetainedExecutionRunRecord['state'] | null> {
  const retained = await readRetainedExecutionRunRecord(runId);
  if (!retained?.terminalEventId) return retained?.state ?? null;
  if (await retainedExecutionRunWorkerUpdateExists(runId, deriveExecutionRunWorkerUpdateLocalId(retained.terminalEventId))) {
    return retained.state;
  }
  // The accepted ACK clears the marker before unlinking the report. An ENOENT
  // can therefore be either initial publication in progress or completed delivery.
  const current = await readRetainedExecutionRunRecord(runId);
  if (!current?.terminalEventId) return current?.state ?? null;
  return { ...current.state, status: 'running', terminalOccurrenceId: undefined, attention: undefined };
}

/** A hint compares only existing source revision identity; content is validated by its source reader. */
function retainedExecutionRunOutputRevision(state: Pick<ExecutionRunState, 'structuredMeta' | 'latestToolResult'>): string | null {
  const value = state.structuredMeta?.kind === EXECUTION_RUN_KIND_BY_INTENT.scm_diff_summary
    ? state.structuredMeta.payload : state.latestToolResult;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const output = value as Record<string, unknown>;
  const comparison = output.comparison;
  if (typeof output.resultId !== 'string' || typeof output.revision !== 'number' || !Number.isSafeInteger(output.revision)
    || !comparison || typeof comparison !== 'object' || !('id' in comparison) || typeof comparison.id !== 'string') return null;
  return JSON.stringify([comparison.id, output.resultId, output.revision]);
}

const TerminalRunTranscriptMappingSchema = z.strictObject({
  parentSessionId: z.string().check(z.minLength(1)),
  runId: z.string().check(z.minLength(1)),
  backend: z.string().check(z.minLength(1)),
  vendorSessionId: z.string().check(z.minLength(1)),
  completedAt: z.number().check(z.int(), z.nonnegative()),
  retained: z.boolean(),
});

type TerminalRunTranscriptMapping = z.infer<typeof TerminalRunTranscriptMappingSchema>;

async function publishTerminalRunTranscriptMapping(mapping: TerminalRunTranscriptMapping): Promise<void> {
  const identity = digestEntryIdentity([mapping.runId, mapping.backend, mapping.vendorSessionId]);
  const path = join(resolveExecutionRunMarkerDir(), 'transcript-map-v1', `${identity}.json`);
  await publishProtectedLocalStateFileIfAbsent(path, JSON.stringify(TerminalRunTranscriptMappingSchema.parse(mapping)), {
    authority: 'owned',
  });
}

async function retainTerminalRunTranscriptMapping(state: RetainedExecutionRunRecord['state']): Promise<void> {
  const { sessionId: parentSessionId, runId, backendId: backend, ownedVendorSessionId: vendorSessionId, finishedAtMs: completedAt } = state;
  if (state.status === 'running' || !parentSessionId || !vendorSessionId || completedAt === undefined) return;
  await publishTerminalRunTranscriptMapping({
    parentSessionId, runId, backend, vendorSessionId, completedAt,
    // Side Questions can still be promoted after settlement.
    retained: state.retentionPolicy !== 'ephemeral' || state.promoted === true || state.intent === 'side_question',
  }).catch(() => {
    logger.warn('[executionRunRegistry] Terminal Run transcript mapping unavailable', { code: 'execution_run_transcript_mapping_unavailable' });
  });
}

function notifyRetainedExecutionRunFollowChanged(record: RetainedExecutionRunRecord, includeOccurrence: boolean): void {
  const state = record.state;
  // A hint re-enters the retained original, current Follow and Pending owners.
  // Empty attention still lets the source range read withdraw its outstanding original.
  const occurrence = state.sessionId && includeOccurrence
    ? resolveExecutionRunFollowOccurrenceV1({ ...state, sessionId: state.sessionId, terminalEventId: state.terminalOccurrenceId ?? null }) : null;
  void notifyDaemonSessionActivityChanged(state.sessionId, occurrence ?? undefined, state.runId,
    undefined, undefined, { executionAuthorizationToken: record.executionAuthorizationToken })
    .catch(error => logger.debug('[executionRunRegistry] Follow occurrence remains in retained Run custody', error));
}

async function publishRetainedExecutionRunTerminal(
  record: RetainedExecutionRunRecord,
  update?: RetainedExecutionRunWorkerUpdate,
  storage?: DeviceLocalSecretStorage,
): Promise<void> {
  await retainTerminalRunTranscriptMapping(record.state);
  if (update) {
    await retainExecutionRunWorkerUpdateInternal({ ...update,
      ...(record.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: record.requesterWorkAttributionV1 } : {}),
    }, storage);
  }
  notifyRetainedExecutionRunFollowChanged(record, true);
}

async function writeRetainedExecutionRunRecord(record: RetainedExecutionRunRecord, attentionChanged = false,
  outputChanged = false, terminalChanged = false, terminalWorkerUpdate?: RetainedExecutionRunWorkerUpdate,
  storage?: DeviceLocalSecretStorage): Promise<void> {
  const resolvedStorage = storage ?? await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
  const path = retainedStatePath(record.state.runId);
  const value = RetainedExecutionRunRecordSchema.parse(record);
  await writeProtectedLocalStateFileAtomic(path, resolvedStorage.sealJson({
    purpose: 'execution_run_state', value,
  }), { authority: 'owned' });
  await rememberWrittenRetainedRecord(path, value);
  notifyExecutionRunLiveWorkChanged();
  // Keep the recovery marker durable before publishing the report. Follow sees
  // the terminal occurrence only after report custody is available to the parent.
  if (terminalChanged) await publishRetainedExecutionRunTerminal(record, terminalWorkerUpdate, resolvedStorage);
  else if (attentionChanged || outputChanged) notifyRetainedExecutionRunFollowChanged(record, attentionChanged);
}

async function acknowledgeRetainedRunTerminal(input: RetainedExecutionRunWorkerUpdate): Promise<void> {
  const record = await readRetainedExecutionRunRecord(input.update.workerId);
  if (!record) return;
  if (record.terminalEventId && input.localId === deriveExecutionRunWorkerUpdateLocalId(record.terminalEventId)) {
    const { terminalEventId: _accepted, ...accepted } = record;
    await writeRetainedExecutionRunRecord(accepted);
  }
}

/** The parent's own direct report for this terminal occurrence reached its provider: the Run selected the
 * direct route and that route's accepted ACK retired its pending marker. A Follow-only Run never selected it. */
export async function isExecutionRunTerminalDeliveredToParent(input: Readonly<{
  runId: string; sessionId: string; terminalEventId: string;
}>): Promise<boolean> {
  const record = await readRetainedExecutionRunRecord(input.runId);
  if (record === null || record.state.sessionId !== input.sessionId
    || record.state.terminalOccurrenceId !== input.terminalEventId || record.terminalEventId !== undefined) return false;
  const report = composeExecutionRunWorkerUpdate(record.state, input.terminalEventId);
  // Exact Run wake reports transfer custody to Pending before provider acceptance.
  return report !== null && !(report.parentRunId && report.wakeParent);
}

export async function retainExecutionRunState(state: ExecutionRunState, terminalWorkerUpdate?: RetainedExecutionRunWorkerUpdate,
  requesterWorkAttributionV1?: RequesterWorkAttributionV1): Promise<void> {
  await serializeRetainedStateWrite(state.runId, async () => {
    const ownerProcessStartTimeMs = await readCurrentProcessStartTimeMs();
    const current = await readRetainedExecutionRunRecord(state.runId);
    const attribution = requesterWorkAttributionV1 ?? state.requesterWorkAttributionV1 ?? current?.requesterWorkAttributionV1;
    const executionAuthorizationToken = state.executionAuthorization?.token ?? current?.executionAuthorizationToken;
    const pendingEventId = terminalWorkerUpdate ? state.terminalOccurrenceId : state.status !== 'running'
      && current?.state.finishedAtMs === state.finishedAtMs ? current?.terminalEventId : undefined;
    const record: RetainedExecutionRunRecord = {
      ownerPid: process.pid,
      ...(attribution ? { requesterWorkAttributionV1: RequesterWorkAttributionV1Schema.parse(attribution) } : {}),
      ...(executionAuthorizationToken ? { executionAuthorizationToken } : {}),
      ...(ownerProcessStartTimeMs !== undefined ? { ownerProcessStartTimeMs } : {}),
      state: projectRetainedExecutionRunState({
        ...state, ownedVendorSessionId: state.ownedVendorSessionId ?? current?.state.ownedVendorSessionId,
      }), ...(pendingEventId ? { terminalEventId: pendingEventId } : {}),
    };
    // Equal checkpoints neither rewrite the sealed file nor wake live-work readers.
    if (current && isDeepStrictEqual(JSON.parse(JSON.stringify(record)), current)) return;
    const outputRevision = retainedExecutionRunOutputRevision(state);
    // The input turn can settle before the profile publishes its reply. Wake
    // detached readers when the retained output they will read actually changes.
    const outputChanged = outputRevision !== (current ? retainedExecutionRunOutputRevision(current.state) : null)
      || (outputRevision === null && state.sessionId === null
        && !isDeepStrictEqual(record.state.latestToolResult, current?.state.latestToolResult));
    await writeRetainedExecutionRunRecord(record, JSON.stringify(current?.state.attention?.requests ?? []) !== JSON.stringify(state.attention?.requests ?? []),
      outputChanged, Boolean(state.terminalOccurrenceId && state.terminalOccurrenceId !== current?.state.terminalOccurrenceId),
      terminalWorkerUpdate);
  });
}

export async function readRetainedExecutionRunRecords(onUnavailable?: () => void): Promise<readonly RetainedExecutionRunRecord[]> {
  return await readRetainedExecutionRunProjections({ onUnavailable, project: record => record });
}

type RetainedExecutionRunProjection<T> = Readonly<{ runId: string; observation: string; value: T }>;
type ExecutionRunMarkerProjection = Readonly<{ observation: string; marker: ExecutionRunMarkerPersistenceRead }>;

/** Full readers and compact live-work readers share persistence admission. Only
 * the live producer retains its admitted projection between observations. */
async function readRetainedExecutionRunProjections<T>(input: Readonly<{
  onUnavailable?: () => void;
  entries?: readonly string[];
  dirStat?: BigIntStats | null;
  getStorage?: () => Promise<DeviceLocalSecretStorage>;
  project(record: RetainedExecutionRunRecord): T;
  projections?: Map<string, RetainedExecutionRunProjection<T>>;
}>): Promise<readonly T[]> {
  const { onUnavailable } = input;
  const dir = resolveExecutionRunMarkerDir();
  if (input.entries === undefined) await Promise.all(retainedStateWrites.values());
  let entries: string[];
  if (input.entries !== undefined) {
    entries = input.entries.filter((entry) => retainedStateEntryPattern.test(entry));
  } else {
    try { entries = (await readdir(dir)).filter((entry) => retainedStateEntryPattern.test(entry)); }
    catch (error) { if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') { pruneUnavailableRetainedEntries('state-', []); input.projections?.clear(); return []; } throw error; }
  }
  pruneUnavailableRetainedEntries('state-', entries);
  if (input.projections) {
    const present = new Set(entries.map(entry => join(dir, entry)));
    for (const path of input.projections.keys()) if (!present.has(path)) input.projections.delete(path);
  }
  if (!entries.length) return [];
  const keyPath = configuration.deviceLocalSecretKeyFile;
  // Bind projected facts to the key and directory revisions captured once for this pass.
  const [keyStat, dirStat] = await Promise.all([
    lstat(keyPath, { bigint: true }).catch(() => null),
    input.dirStat !== undefined ? Promise.resolve(input.dirStat) : lstat(dir, { bigint: true }).catch(() => null),
  ]);
  const keyIdentity = input.projections && keyStat ? retainedEntryStatIdentity(keyStat) : undefined;
  let storagePromise: Promise<DeviceLocalSecretStorage> | undefined;
  const getStorage = input.getStorage ?? (() => (storagePromise ??= readOrCreateDeviceLocalSecretStorage({ path: keyPath })));
  const records = new Map<string, T>();
  for (const entry of entries) {
    const path = join(dir, entry);
    const entryStat = await lstat(path, { bigint: true }).catch(() => null);
    const observation = entryStat && keyStat && dirStat
      ? buildRetainedEntryObservation(entryStat, keyStat, dirStat, keyIdentity)
      : null;
    const projected = input.projections?.get(path);
    try {
      if (keyIdentity !== undefined && observation !== null && projected?.observation === observation) {
        records.set(projected.runId, projected.value);
        continue;
      }
      input.projections?.delete(path);
      if (unavailableRetainedEntries.has(path) && unavailableRetainedEntries.get(path)?.observation === observation) {
        onUnavailable?.();
        continue;
      }
      const storage = await getStorage();
      const ciphertext = await readSealedRetainedRunState(path);
      const parsed = createStoredReadSchema(RetainedExecutionRunRecordSchema).safeParse(storage.openJson({
        purpose: 'execution_run_state', ciphertext,
      }));
      if (!parsed.success || retainedStatePath(parsed.data.state.runId) !== path) {
        onUnavailable?.();
        reportUnavailableRetainedEntry(path, observation, {
          code: 'execution_run_state_unavailable', entry,
          reason: parsed.success ? 'identity_mismatch' : 'invalid_record',
        }, '[executionRunRegistry] Retained execution state could not be opened');
        continue;
      }
      const record = parsed.data;
      unavailableRetainedEntries.delete(path);
      const value = input.project(record);
      records.set(record.state.runId, value);
      if (input.projections && keyIdentity !== undefined && observation !== null
        && observation === await retainedEntryObservation(path, keyIdentity)) {
        input.projections.set(path, { runId: record.state.runId, observation, value });
      }
    } catch (error) {
      input.projections?.delete(path);
      // Terminal GC can retire ephemeral state after the directory scan.
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') { unavailableRetainedEntries.delete(path); continue; }
      onUnavailable?.();
      reportUnavailableRetainedEntry(path, observation, {
        code: 'execution_run_state_unavailable', entry, reason: 'read_failed',
      }, '[executionRunRegistry] Retained execution state could not be opened');
    }
  }
  return [...records.values()];
}

/** Home retention consumes the same live custody and native-resume facts as Run lifecycle. */
async function readExecutionRunHomeRetention() {
  let complete = true;
  const [markers, records] = await Promise.all([
    listExecutionRunMarkersRaw(() => { complete = false; }),
    readRetainedExecutionRunRecords(() => { complete = false; }),
  ]);
  const keys = new Set(markers.filter(isRunningMarker).map(marker => marker.runId));
  for (const { state } of records) {
    if (state.status === 'running' || resolveExecutionRunLifecycle(state, null).projection.state !== 'unavailable') {
      keys.add(state.runId);
    }
  }
  return { keys, complete };
}

function refuseIncompleteExecutionRunHomeRetention(): never {
  throw Object.assign(new Error('Execution Run home retention is unavailable'), {
    code: 'execution_run_home_retention_unavailable',
  });
}

export async function readRetainedExecutionRunHomeKeys(): Promise<readonly string[]> {
  const { keys, complete } = await readExecutionRunHomeRetention();
  if (!complete) refuseIncompleteExecutionRunHomeRetention();
  return [...keys];
}

export async function isExecutionRunHomeRetained(runId: string): Promise<boolean> {
  const { keys, complete } = await readExecutionRunHomeRetention();
  // Positive custody proves retention even if an unrelated record is unreadable.
  // Only absence needs a complete census before a home may be removed.
  if (keys.has(runId)) return true;
  if (!complete) refuseIncompleteExecutionRunHomeRetention();
  return false;
}

type RetainedExecutionRunReconciliation = Readonly<{
  nowMs: number;
  isPidAlive?: (pid: number) => boolean | Promise<boolean>;
  isPidSafeHappyProcess?: (pid: number) => boolean | Promise<boolean>;
  onReconciled?: (record: RetainedExecutionRunRecord) => void;
}>;

function retainedRecordNeedsReconciliation(record: RetainedExecutionRunRecord): boolean {
  return record.state.status === 'running' || Boolean(record.terminalEventId);
}

async function reconcileRetainedExecutionRunRecordsInternal(
  params: RetainedExecutionRunReconciliation,
  onUnavailable?: () => void,
  options?: Readonly<{
    entries?: readonly string[];
    dirStat?: BigIntStats | null;
    getStorage?: () => Promise<DeviceLocalSecretStorage>;
    onDirectoryMutated?: () => void;
  }>,
): Promise<readonly RetainedExecutionRunRecord[]> {
  let storagePromise: Promise<DeviceLocalSecretStorage> | undefined;
  const getStorage = options?.getStorage ?? (() => (storagePromise ??= readOrCreateDeviceLocalSecretStorage({
    path: configuration.deviceLocalSecretKeyFile,
  })));
  const records = await readRetainedExecutionRunProjections({
    onUnavailable,
    entries: options?.entries,
    dirStat: options?.dirStat,
    getStorage,
    project: record => record,
  });
  const reconciled: RetainedExecutionRunRecord[] = [];
  for (const observed of records) {
    if (!params.onReconciled && !retainedRecordNeedsReconciliation(observed)) {
      reconciled.push(observed);
      continue;
    }
    const record = await reconcileRetainedExecutionRunRecordInternal(
      observed.state.runId,
      params,
      onUnavailable,
      getStorage,
      options?.onDirectoryMutated,
    );
    if (record && record !== 'unavailable') reconciled.push(record);
  }
  return reconciled;
}

/** Existing daemon process supervision feeds the lifecycle owner; transport loss never does. */
export async function reconcileRetainedExecutionRunRecords(
  params: RetainedExecutionRunReconciliation,
  onUnavailable?: () => void,
): Promise<readonly RetainedExecutionRunRecord[]> {
  return await reconcileRetainedExecutionRunRecordsInternal(params, onUnavailable);
}

async function reconcileRetainedExecutionRunRecordInternal(
  runId: string,
  params: RetainedExecutionRunReconciliation,
  onUnavailable?: () => void,
  getStorage: () => Promise<DeviceLocalSecretStorage> = () => readOrCreateDeviceLocalSecretStorage({
    path: configuration.deviceLocalSecretKeyFile,
  }),
  onDirectoryMutated?: () => void,
): Promise<RetainedExecutionRunRecord | null | 'unavailable'> {
  return await serializeRetainedStateWrite(runId, async () => {
    // A checkpoint or acceptance ACK may have advanced the last observed state.
    let record: RetainedExecutionRunRecord | null;
    try {
      record = await readRetainedExecutionRunRecordWithStorage(runId, getStorage);
    } catch {
      const path = retainedStatePath(runId);
      onUnavailable?.();
      reportUnavailableRetainedEntry(path, await retainedEntryObservation(path), {
        code: 'execution_run_state_unavailable', entry: basename(path), reason: 'read_failed',
      }, '[executionRunRegistry] Retained execution state could not be opened');
      return 'unavailable';
    }
    if (!record) return null;
    unavailableRetainedEntries.delete(retainedStatePath(runId));
    let next = record;
    if (record.state.status === 'running') {
      const alive = await (params.isPidAlive ?? isPidPresent)(record.ownerPid);
      // Process recognition can be inconclusive. Its visibility-only boolean
      // is not authority to settle a live owner's lifecycle or admit resume.
      const identity = alive && record.ownerProcessStartTimeMs !== undefined ? await readProcessIdentityByPid(record.ownerPid) : null;
      const reused = processGenerationProvesReuse(record.ownerProcessStartTimeMs, identity?.processStartTimeMs);
      if (!alive || reused) {
        const lost = projectExecutionRunHostLoss(record, params.nowMs);
        const { terminalEventId, ...settled } = lost;
        const update = terminalEventId ? composeExecutionRunWorkerUpdate(lost.state, terminalEventId) : null;
        next = update ? lost : settled;
        await writeRetainedExecutionRunRecord(next, false, false, true, update ?? undefined, await getStorage());
        const run = next.state;
        const { requestedConfiguration, resolvedSelection } = projectExecutionRunPublicState(run);
        await writeExecutionRunMarker({
          pid: record.ownerPid, happySessionId: run.sessionId, runId: run.runId, callId: run.callId,
          ...(next.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: next.requesterWorkAttributionV1 } : {}),
          sidechainId: run.sidechainId, intent: run.intent, backendTarget: readBackendTargetRefV2(run.backendTarget),
          permissionMode: run.permissionMode, approvalProfileId: run.approvalProfileId ?? null,
          retentionPolicy: run.retentionPolicy, runClass: run.runClass,
          ioMode: run.ioMode, status: run.status, startedAtMs: run.startedAtMs,
          ...(requestedConfiguration ? { requestedConfiguration } : {}),
          ...(resolvedSelection ? { resolvedSelection } : {}),
          updatedAtMs: params.nowMs, finishedAtMs: run.finishedAtMs ?? params.nowMs, ...(run.error ? { errorCode: run.error.code } : {}),
        });
        onDirectoryMutated?.();
      }
    }
    if (next === record && record.terminalEventId) {
      const update = composeExecutionRunWorkerUpdate(record.state, record.terminalEventId);
      if (!update) {
        const { terminalEventId: _notSelected, ...settled } = record;
        next = settled;
        await writeRetainedExecutionRunRecord(next, false, false, true, undefined, await getStorage());
      } else if (!await retainedExecutionRunWorkerUpdateExists(update.update.workerId, update.localId)) {
        // Existing custody, even if unreadable, owns the report. Recovery only
        // fills the interruption before initial publication.
        await publishRetainedExecutionRunTerminal(record, update, await getStorage());
        onDirectoryMutated?.();
      }
    }
    // Install local projections under the existing per-Run serialization so
    // a recovery finishing after the sweep cannot republish an expired Run.
    params.onReconciled?.(next);
    return next;
  });
}

export async function reconcileRetainedExecutionRunRecord(
  runId: string,
  params: RetainedExecutionRunReconciliation,
  onUnavailable?: () => void,
): Promise<RetainedExecutionRunRecord | null | 'unavailable'> {
  return await reconcileRetainedExecutionRunRecordInternal(runId, params, onUnavailable);
}

const ExecutionRunMarkerSchema = DaemonExecutionRunMarkerSchema;
const ExecutionRunMarkerOwnerWriteSchema = DaemonExecutionRunMarkerOwnerWriteSchema;
const ExecutionRunMarkerPersistenceReadSchema = createStoredReadSchema(DaemonExecutionRunMarkerPersistenceReadSchema);

export type ExecutionRunMarker = DaemonExecutionRunMarker;
type ExecutionRunMarkerPersistenceRead = DaemonExecutionRunMarkerPersistenceRead;

const RetainedWorkerUpdateSchema = z.strictObject({
  requesterWorkAttributionV1: z.optional(RequesterWorkAttributionV1Schema),
  sessionId: z.string().check(z.minLength(1)),
  localId: z.string().check(z.minLength(1)),
  update: WorkerUpdateV1Schema,
  parentRunId: z.optional(z.string().check(z.minLength(1))),
  wakeParent: z.optional(z.boolean()),
  runReportPolicy: z.optional(FollowPolicyV1Schema),
  actionRequestAttributionV1: z.optional(ActionRequestAttributionV1Schema),
  causalPermissionAuthority: z.optional(asHostProtocolZod(SessionInputCausalPermissionAuthorityV1Schema)),
});
export type RetainedExecutionRunWorkerUpdate = z.infer<typeof RetainedWorkerUpdateSchema>;

function resolveWorkerUpdateEntry(runId: string, localId: string): string {
  return `worker-update-${digestEntryIdentity([runId, localId])}.sealed`;
}

function retainedExecutionRunWorkerUpdatePath(runId: string, localId: string): string {
  return join(resolveExecutionRunMarkerDir(), resolveWorkerUpdateEntry(runId, localId));
}

async function retainedExecutionRunWorkerUpdateExists(runId: string, localId: string): Promise<boolean> {
  try {
    await lstat(retainedExecutionRunWorkerUpdatePath(runId, localId));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return false;
    throw error;
  }
}

function digestEntryIdentity(identity: readonly string[]): string {
  // Identity lives in the payload. Fixed ASCII basenames leave room for atomic
  // publication suffixes regardless of identity length or native separators.
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}

async function listWorkerUpdateEntries(): Promise<readonly string[]> {
  try {
    return (await readdir(resolveExecutionRunMarkerDir())).filter((entry) => workerUpdateEntryPattern.test(entry));
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
    throw error;
  }
}

async function retainExecutionRunWorkerUpdateInternal(
  input: RetainedExecutionRunWorkerUpdate,
  storage?: DeviceLocalSecretStorage,
): Promise<void> {
  const payload = RetainedWorkerUpdateSchema.parse(input);
  if (payload.update.workerKind !== 'execution_run') throw new Error('Expected an execution-run worker update');
  const resolvedStorage = storage ?? await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
  const path = retainedExecutionRunWorkerUpdatePath(payload.update.workerId, payload.localId);
  const published = await publishProtectedLocalStateFileIfAbsent(path, resolvedStorage.sealJson({
    purpose: 'execution_run_worker_update', value: payload,
  }), { authority: 'owned' });
  if (!published) {
    const retained = createStoredReadSchema(RetainedWorkerUpdateSchema).safeParse(resolvedStorage.openJson({
      purpose: 'execution_run_worker_update', ciphertext: await readProtectedLocalStateFile(path),
    }));
    if (!retained.success || JSON.stringify(retained.data) !== JSON.stringify(payload)) {
      throw new Error('Execution-run worker update custody conflicts with the terminal observation');
    }
  }
  if (published) notifyExecutionRunLiveWorkChanged();
}

/** Each terminal observation has immutable custody independent of the public run marker. */
export async function retainExecutionRunWorkerUpdate(input: RetainedExecutionRunWorkerUpdate): Promise<void> {
  await retainExecutionRunWorkerUpdateInternal(input);
}

async function readPendingExecutionRunWorkerUpdatesInternal(
  onUnavailable?: () => void,
  admittedUpdates: Iterable<RetainedExecutionRunWorkerUpdate> = [],
  options?: Readonly<{
    entries?: readonly string[];
    dirStat?: BigIntStats | null;
    getStorage?: () => Promise<DeviceLocalSecretStorage>;
  }>,
): Promise<readonly RetainedExecutionRunWorkerUpdate[]> {
  const dir = resolveExecutionRunMarkerDir();
  const entries = options?.entries !== undefined
    ? options.entries.filter((entry) => workerUpdateEntryPattern.test(entry))
    : await listWorkerUpdateEntries();
  pruneUnavailableRetainedEntries('worker-update-', entries);
  if (!entries.length) return [];
  // Completion custody is published once and only removed by acceptance. Reuse
  // the intake owner's admitted values; the directory still discovers writes
  // and ACKs from other processes, without reopening unchanged sealed content.
  const admittedByEntry = new Map([...admittedUpdates].map(update => [
    resolveWorkerUpdateEntry(update.update.workerId, update.localId), update,
  ]));
  const keyPath = configuration.deviceLocalSecretKeyFile;
  let sharedStatsPromise: Promise<readonly [BigIntStats | null, BigIntStats | null]> | undefined;
  const getSharedStats = () => (sharedStatsPromise ??= Promise.all([
    lstat(keyPath, { bigint: true }).catch(() => null),
    options?.dirStat !== undefined ? Promise.resolve(options.dirStat) : lstat(dir, { bigint: true }).catch(() => null),
  ]));
  let storagePromise: Promise<DeviceLocalSecretStorage> | undefined;
  const getStorage = options?.getStorage ?? (() => (storagePromise ??= readOrCreateDeviceLocalSecretStorage({ path: keyPath })));
  const result = new Map<string, RetainedExecutionRunWorkerUpdate>();
  for (const entry of entries) {
    const path = join(dir, entry);
    const admitted = admittedByEntry.get(entry);
    if (admitted) {
      result.set(path, admitted);
      continue;
    }
    const [[keyStat, dirStat], entryStat] = await Promise.all([
      getSharedStats(),
      lstat(path, { bigint: true }).catch(() => null),
    ]);
    const observation = entryStat && keyStat && dirStat
      ? buildRetainedEntryObservation(entryStat, keyStat, dirStat)
      : null;
    if (unavailableRetainedEntries.has(path) && unavailableRetainedEntries.get(path)?.observation === observation) {
      onUnavailable?.();
      continue;
    }
    try {
      const storage = await getStorage();
      const ciphertext = await readProtectedLocalStateFile(path);
      const parsed = createStoredReadSchema(RetainedWorkerUpdateSchema).safeParse(storage.openJson({
        purpose: 'execution_run_worker_update',
        ciphertext,
      }));
      if (!parsed.success || parsed.data.update.workerKind !== 'execution_run'
        || resolveWorkerUpdateEntry(parsed.data.update.workerId, parsed.data.localId) !== entry) {
        throw new Error('Retained terminal observation could not be opened');
      }
      unavailableRetainedEntries.delete(path);
      result.set(path, parsed.data);
    } catch (error) {
      // An exact acceptance ACK can remove an entry between the directory scan and read.
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') { unavailableRetainedEntries.delete(path); continue; }
      onUnavailable?.();
      reportUnavailableRetainedEntry(path, observation, {
        code: 'execution_run_worker_update_custody_unavailable', entry, reason: 'read_failed',
      }, '[executionRunRegistry] Retained worker update could not be opened');
    }
  }
  return [...result.values()];
}

export async function readPendingExecutionRunWorkerUpdates(
  onUnavailable?: () => void,
  admittedUpdates: Iterable<RetainedExecutionRunWorkerUpdate> = [],
  options?: Readonly<{ entries?: readonly string[]; dirStat?: BigIntStats | null }>,
): Promise<readonly RetainedExecutionRunWorkerUpdate[]> {
  return await readPendingExecutionRunWorkerUpdatesInternal(onUnavailable, admittedUpdates, options);
}

/** A finished Run's result this Session is to go on with, which no runner of it has handed over yet. */
export async function isExecutionRunResultWaitingForSession(sessionId: string): Promise<boolean> {
  return (await readPendingExecutionRunWorkerUpdates()).some(update => update.sessionId === sessionId
    && shouldWakeParentForExecutionRunUpdate(update));
}

/** Provider-acceptance ACK removes only the exact terminal observation it accepted. */
export async function acknowledgeExecutionRunWorkerUpdate(input: RetainedExecutionRunWorkerUpdate): Promise<boolean> {
  if (input.update.workerKind !== 'execution_run') return false;
  return serializeRetainedStateWrite(input.update.workerId, async () => {
    const path = retainedExecutionRunWorkerUpdatePath(input.update.workerId, input.localId);
    const storage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
    try {
      const parsed = createStoredReadSchema(RetainedWorkerUpdateSchema).safeParse(storage.openJson({
        purpose: 'execution_run_worker_update', ciphertext: await readProtectedLocalStateFile(path),
      }));
      if (!parsed.success || parsed.data.update.workerKind !== 'execution_run'
        || parsed.data.update.workerId !== input.update.workerId
        || parsed.data.localId !== input.localId || parsed.data.sessionId !== input.sessionId) return false;
      await acknowledgeRetainedRunTerminal(input);
      await removeProtectedLocalStateFile(path);
      notifyExecutionRunLiveWorkChanged();
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return true;
      throw error;
    }
  });
}

function resolveExecutionRunMarkerDir(): string {
  return join(
    configuration.happyHomeDir,
    'tmp',
    resolveReleaseRingScopedBasename('daemon-execution-runs', configuration.publicReleaseRing),
  );
}

function resolveExecutionRunMarkerPath(runId: string): string {
  return join(resolveExecutionRunMarkerDir(), `run-${digestEntryIdentity([runId])}.json`);
}

function isExecutionRunMarkerEntry(entry: string): boolean {
  if (!entry.startsWith('run-')) return false;
  return entry.endsWith('.json') || entry.includes('.json.tmp-');
}

function isCanonicalExecutionRunMarkerEntry(entry: string): boolean {
  return entry.startsWith('run-') && entry.endsWith('.json');
}

async function readExecutionRunMarkerFile(path: string): Promise<ExecutionRunMarkerPersistenceRead | null> {
  try {
    const raw = await readFile(path, 'utf8');
    const parsed = ExecutionRunMarkerPersistenceReadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    // Current markers are scoped by this owner-local directory and intentionally
    // contain no path. A predecessor marker may still carry its old path key;
    // reject it if it names a different owner directory.
    if (parsed.data.happyHomeDir !== undefined && parsed.data.happyHomeDir !== configuration.happyHomeDir) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function shouldReplaceRecoveredMarker(params: Readonly<{
  current: ExecutionRunMarker;
  currentIsCanonical: boolean;
  next: ExecutionRunMarker;
  nextIsCanonical: boolean;
}>): boolean {
  if (params.next.updatedAtMs !== params.current.updatedAtMs) {
    return params.next.updatedAtMs > params.current.updatedAtMs;
  }
  if (params.nextIsCanonical !== params.currentIsCanonical) {
    return params.nextIsCanonical;
  }
  return false;
}

function isTerminalMarker(marker: ExecutionRunMarker): boolean {
  if (marker.status !== 'running') return true;
  return typeof marker.finishedAtMs === 'number';
}

function isRunningMarker(marker: ExecutionRunMarker): boolean {
  return marker.status === 'running' && typeof marker.finishedAtMs !== 'number';
}

async function shouldSkipOverwriteForTerminalMarker(filePath: string, next: ExecutionRunMarker, allowTerminalToRunning = false): Promise<boolean> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = ExecutionRunMarkerPersistenceReadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return false;
    if (parsed.data.happyHomeDir !== undefined && parsed.data.happyHomeDir !== configuration.happyHomeDir) return false;
    if (isTerminalMarker(parsed.data) && isRunningMarker(next) && !allowTerminalToRunning) return true;
  } catch {
    // ignore read/parse issues
  }
  return false;
}

async function writeJsonAtomic(filePath: string, value: DaemonExecutionRunMarkerOwnerWrite, allowTerminalToRunning = false): Promise<void> {
  const tmpPath = `${filePath}.tmp-${randomUUID()}`;
  try {
    await writeFile(tmpPath, JSON.stringify(value, null, 2), 'utf-8');
    try {
      if (await shouldSkipOverwriteForTerminalMarker(filePath, value, allowTerminalToRunning)) {
        try {
          await unlink(tmpPath);
        } catch {
          // ignore
        }
        return;
      }
      await rename(tmpPath, filePath);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err?.code === 'EEXIST' || err?.code === 'EPERM') {
        if (await shouldSkipOverwriteForTerminalMarker(filePath, value, allowTerminalToRunning)) {
          try {
            await unlink(tmpPath);
          } catch {
            // ignore
          }
          return;
        }
        try {
          await unlink(filePath);
        } catch {
          // ignore
        }
        await rename(tmpPath, filePath);
        return;
      }
      throw e;
    }
  } catch (e) {
    try {
      await unlink(tmpPath);
    } catch {
      // ignore
    }
    throw e;
  }
}

export async function writeExecutionRunMarker(marker: DaemonExecutionRunMarkerOwnerWrite, options?: Readonly<{ allowTerminalToRunning?: boolean }>): Promise<void> {
  const dir = resolveExecutionRunMarkerDir();
  await ensureProtectedLocalStateDirectory(join(configuration.happyHomeDir, 'tmp'), { authority: 'owned' });
  await mkdir(dir, { recursive: true });

  const payload = ExecutionRunMarkerOwnerWriteSchema.parse(marker);
  await writeJsonAtomic(resolveExecutionRunMarkerPath(payload.runId), payload, options?.allowTerminalToRunning === true);
  notifyExecutionRunLiveWorkChanged();
}

async function unlinkExecutionRunMarkerIfPresent(path: string): Promise<void> {
  try { await unlink(path); }
  catch (error) { if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error; }
}

async function removeExecutionRunMarkerFiles(
  runId: string,
  options?: Readonly<{ entrySet: ReadonlySet<string>; tmpMarkerEntries: readonly string[] }>,
): Promise<void> {
  const dir = resolveExecutionRunMarkerDir();
  await unlinkExecutionRunMarkerIfPresent(resolveExecutionRunMarkerPath(runId));
  const currentEntry = `run-${digestEntryIdentity([runId])}.json`;
  const predecessorEntry = `run-${runId}.json`;
  if (options) {
    const candidates: string[] = [];
    if (predecessorEntry !== currentEntry && options.entrySet.has(predecessorEntry)) {
      candidates.push(predecessorEntry);
    }
    for (const entry of options.tmpMarkerEntries) {
      if (entry.startsWith(`${currentEntry}.tmp-`) || entry.startsWith(`${predecessorEntry}.tmp-`)) {
        candidates.push(entry);
      }
    }
    if (candidates.length === 0) return;
    await Promise.all(
      candidates.map(async (entry) => {
        const path = join(dir, entry);
        if (!entry.startsWith(`${currentEntry}.tmp-`)) {
          const marker = await readExecutionRunMarkerFile(path);
          if (marker?.runId !== runId) return;
        }
        await unlinkExecutionRunMarkerIfPresent(path);
      }),
    );
    return;
  }
  try {
    const entries = await readdir(dir);
    await Promise.all(
      entries
        .filter((entry) => entry === currentEntry || entry.startsWith(`${currentEntry}.tmp-`)
          || entry === predecessorEntry || entry.startsWith(`${predecessorEntry}.tmp-`))
        .map(async (entry) => {
          // The predecessor wrote raw Run ids. Its payload reader is still the
          // authority for cleanup, including those markers and orphan temps.
          const path = join(dir, entry);
          if (entry !== currentEntry && !entry.startsWith(`${currentEntry}.tmp-`)) {
            const marker = await readExecutionRunMarkerFile(path);
            if (marker?.runId !== runId) return;
          }
          await unlinkExecutionRunMarkerIfPresent(path);
        }),
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
  }
}

export async function removeExecutionRunMarker(runId: string): Promise<void> {
  try { await removeExecutionRunMarkerFiles(runId); }
  catch (error) {
    logger.debug('[executionRunRegistry] Failed to remove execution run marker', error);
  }
  notifyExecutionRunLiveWorkChanged();
}

/** The bridge admits deletion; this writer removes only Happier-owned history. */
export async function deleteRetainedExecutionRunHistory(runId: string): Promise<void> {
  await serializeRetainedStateWrite(runId, async () => {
    await rm(finiteReviewWorkRoot(runId), { recursive: true, force: true });
    await removeExecutionRunMarkerFiles(runId);
    try { await removeProtectedLocalStateFile(retainedStatePath(runId)); }
    catch (error) { if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error; }
    notifyExecutionRunLiveWorkChanged();
  });
}

function finiteReviewWorkRoot(runId: string): string {
  return join(resolveExecutionRunMarkerDir(), `review-work-${digestEntryIdentity([runId])}`);
}

async function findFiniteReviewRetrySource(run: ExecutionRunState, cwd: string,
  previousId: string): Promise<RetainedExecutionRunRecord | null> {
  const input = readRecord(run.intentInput);
  const attribution = run.requesterWorkAttributionV1;
  const round = ReviewRoundBindingV1Schema.safeParse(input.reviewRound);
  if (!attribution || !round.success || typeof input.reviewReviewerId !== 'string') return null;

  const previous = await readRetainedExecutionRunRecord(previousId);
  const previousAttribution = previous?.requesterWorkAttributionV1;
  if (!previous || !isDeepStrictEqual(previousAttribution, attribution)) return null;
  const prior = previous.state;
  const priorInput = readRecord(prior.intentInput);
  const priorRound = ReviewRoundBindingV1Schema.safeParse(priorInput.reviewRound);
  const priorProfileSource = prior.profileSourceCustody;
  const retryProfileSource = run.profileSourceCustody;
  const sameProfileSource = priorProfileSource && retryProfileSource
    ? pluginSourceCustodyV1Equal(priorProfileSource, retryProfileSource)
    : priorProfileSource === retryProfileSource;
  if (readRetryableSavedReviewWorkCwd(prior) !== cwd
    || prior.sessionId !== run.sessionId
    || !isDeepStrictEqual(prior.launch?.projectSourceRef, run.launch?.projectSourceRef)
    || prior.profileId !== run.profileId || !sameProfileSource
    || buildBackendTargetKeyV2(readBackendTargetRefV2(prior.backendTarget))
      !== buildBackendTargetKeyV2(readBackendTargetRefV2(run.backendTarget))
    || priorInput.scope !== input.scope || priorInput.reviewReviewerId !== input.reviewReviewerId
    || !priorRound.success || priorRound.data.reviewId !== round.data.reviewId
    || priorRound.data.roundOrdinal >= round.data.roundOrdinal) return null;

  return previous;
}

/** Storage and retry eligibility for the existing finite Review Run. Vendor state stays opaque. */
export async function openFiniteReviewWork(run: ExecutionRunState, cwd: string,
  retainPreparedCheckpoint: () => Promise<void>): Promise<Readonly<{
  directory: string;
  phase: 'prepare' | 'continue';
  markPrepared: () => Promise<void>;
}>> {
  const root = finiteReviewWorkRoot(run.runId);
  const directory = join(root, 'data');
  const fail = () => new PluginError({ code: 'review_work_unavailable',
    message: 'The Review Run could not open its saved work.' });
  const markPrepared = async () => {
    try { await retainPreparedCheckpoint(); }
    catch { throw fail(); }
  };
  try {
    const input = readRecord(run.intentInput);
    const previousId = input.reviewRetryFromRunId;
    const copied = typeof previousId === 'string' && previousId !== run.runId
      && await serializeRetainedStateWrite(previousId, async () => {
        const previous = await findFiniteReviewRetrySource(run, cwd, previousId);
        if (!previous) return false;
        const source = join(finiteReviewWorkRoot(previousId), 'data');
        await verifyProtectedLocalStatePath(source, 'directory');
        await ensureProtectedLocalStateDirectory(root);
        await cp(source, directory, { recursive: true, force: false, errorOnExist: true });
        await verifyProtectedLocalStatePath(directory, 'directory');
        await markPrepared();
        if (previous.state.retentionPolicy === 'ephemeral') {
          // The successor now owns a durable copy. Release the predecessor's saved-work hold.
          const { reviewWorkPreparedCwd: _consumed, ...state } = previous.state;
          await writeRetainedExecutionRunRecord({ ...previous, state }).catch(error => {
            logger.warn('[executionRunRegistry] Could not release consumed Review work', error);
          });
        }
        return true;
      });
    if (copied) return { directory, phase: 'continue', markPrepared };
    if (typeof previousId === 'string' && input.reviewRoundSettlement === 'execution') throw fail();
    // Marker publication can create this owned directory before the first Review Run.
    await ensureProtectedLocalStateDirectory(resolveExecutionRunMarkerDir(), { authority: 'owned' });
    await ensureProtectedLocalStateDirectory(root);
    await ensureProtectedLocalStateDirectory(directory);
    return { directory, phase: 'prepare', markPrepared };
  } catch {
    throw fail();
  }
}

export async function clearExecutionRunConnectedServicesCleanupReceipt(
  runId: string,
): Promise<void> {
  const filePath = resolveExecutionRunMarkerPath(runId);
  const current = await readExecutionRunMarkerFile(filePath);
  if (!current?.executionRunConnectedServicesCleanupReceiptV1) return;
  const {
    executionRunConnectedServicesCleanupReceiptV1: _cleanupReceipt,
    executionRunConnectedServicesLaunchV1: _legacyLaunch,
    happyHomeDir: _legacyHappyHomeDir,
    ...marker
  } = current;
  const parsed = ExecutionRunMarkerOwnerWriteSchema.safeParse(marker);
  if (!parsed.success) return;
  await writeJsonAtomic(filePath, parsed.data);
  notifyExecutionRunLiveWorkChanged();
}

async function listExecutionRunMarkersRaw(
  onUnavailable?: () => void,
  options?: Readonly<{
    entries?: readonly string[];
    dirStat?: BigIntStats | null;
    projections?: Map<string, ExecutionRunMarkerProjection>;
  }>,
): Promise<ExecutionRunMarkerPersistenceRead[]> {
  const dir = resolveExecutionRunMarkerDir();
  let entries: readonly string[];
  if (options?.entries !== undefined) {
    entries = options.entries;
  } else {
    await mkdir(dir, { recursive: true });
    entries = await readdir(dir);
  }
  const markerEntries = entries.filter(isExecutionRunMarkerEntry);
  if (options?.projections) {
    const present = new Set(markerEntries.map(entry => join(dir, entry)));
    for (const path of options.projections.keys()) if (!present.has(path)) options.projections.delete(path);
  }
  if (!markerEntries.length) return [];
  const dirStat = options?.projections
    ? (options.dirStat !== undefined ? options.dirStat : await lstat(dir, { bigint: true }).catch(() => null))
    : null;
  const recovered = new Map<string, Readonly<{
    marker: ExecutionRunMarkerPersistenceRead;
    isCanonical: boolean;
  }>>();
  for (const entry of markerEntries) {
    const path = join(dir, entry);
    const nextIsCanonical = isCanonicalExecutionRunMarkerEntry(entry);
    let marker: ExecutionRunMarkerPersistenceRead | null = null;
    if (options?.projections && nextIsCanonical) {
      const entryStat = await lstat(path, { bigint: true }).catch(() => null);
      const observation = entryStat && dirStat ? buildMarkerEntryObservation(entryStat, dirStat) : null;
      const projected = observation !== null ? options.projections.get(path) : undefined;
      if (projected && projected.observation === observation) {
        marker = projected.marker;
      } else {
        options.projections.delete(path);
        marker = await readExecutionRunMarkerFile(path);
        if (marker && observation !== null) {
          const [postEntryStat, postDirStat] = await Promise.all([
            lstat(path, { bigint: true }).catch(() => null),
            lstat(dir, { bigint: true }).catch(() => null),
          ]);
          const postObservation = postEntryStat && postDirStat ? buildMarkerEntryObservation(postEntryStat, postDirStat) : null;
          if (postObservation === observation) {
            options.projections.set(path, { observation, marker });
          }
        }
      }
    } else {
      marker = await readExecutionRunMarkerFile(path);
    }
    if (!marker) { onUnavailable?.(); continue; }

    const current = recovered.get(marker.runId);
    if (!current) {
      recovered.set(marker.runId, { marker, isCanonical: nextIsCanonical });
      continue;
    }
    if (
      shouldReplaceRecoveredMarker({
        current: current.marker,
        currentIsCanonical: current.isCanonical,
        next: marker,
        nextIsCanonical,
      })
    ) {
      recovered.set(marker.runId, { marker, isCanonical: nextIsCanonical });
    }
  }

  const out = Array.from(recovered.values(), (entry) => entry.marker);
  out.sort((a, b) => a.startedAtMs - b.startedAtMs);
  return out;
}

function projectExecutionRunMarkerForPublication(
  marker: ExecutionRunMarkerPersistenceRead,
): ExecutionRunMarker {
  // Launch registration is a rehydration-only compatibility fact. Public marker
  // consumers receive the bounded operational run state, never its launch config.
  const {
    executionRunConnectedServicesLaunchV1: _ownerLocalLaunch,
    executionRunConnectedServicesCleanupReceiptV1: _ownerLocalCleanupReceipt,
    ...publicMarker
  } = marker;
  return ExecutionRunMarkerSchema.parse(publicMarker);
}

export async function listExecutionRunMarkersForRehydration(): Promise<ExecutionRunMarkerPersistenceRead[]> {
  return await listExecutionRunMarkersRaw();
}

/**
 * Publication strips the requester attribution, so the scope is applied to the
 * stored marker. A daemon process reader names the requester's exact
 * installation; an attached Run reader names only its Account. An unattributed
 * marker belongs to no requester.
 */
export async function listExecutionRunMarkers(scope?: Readonly<
  | { requester: RequesterWorkAttributionV1; homeServerIdentityId: string | null }
  | { requesterAccountId: string }
>): Promise<ExecutionRunMarker[]> {
  const markers = await listExecutionRunMarkersRaw(undefined, { projections: markerProjections });
  const visibleMarkers = scope ? markers.filter(marker => {
    if ('requesterAccountId' in scope) return isExecutionRunInRequesterAccountScope(marker, scope.requesterAccountId);
    const requester = scope.requester;
    const attribution = marker.requesterWorkAttributionV1;
    return isExecutionRunInRequesterAccountScope(marker, requester.accountId) && attribution !== undefined
      && attribution.machineId === requester.machineId
      && attribution.installationId === requester.installationId
      && areServerProfileIdentifiersEquivalent(attribution.serverId, requester.serverId,
        identifier => identifier === requester.serverId || identifier === scope.homeServerIdentityId
          ? scope.homeServerIdentityId : null);
  }) : markers;
  return visibleMarkers.map(projectExecutionRunMarkerForPublication);
}

export async function readExecutionRunMarker(runId: string): Promise<ExecutionRunMarker | null> {
  const canonicalPath = resolveExecutionRunMarkerPath(runId);
  const isSafeLegacyBasename = !runId.includes('/') && !runId.includes('\\') && !runId.includes('..');
  const legacyPath = isSafeLegacyBasename ? join(resolveExecutionRunMarkerDir(), `run-${runId}.json`) : null;
  const [canonical, legacy] = await Promise.all([
    readExecutionRunMarkerFile(canonicalPath),
    legacyPath && legacyPath !== canonicalPath ? readExecutionRunMarkerFile(legacyPath) : Promise.resolve(null),
  ]);
  const candidates = [
    ...(canonical?.runId === runId ? [{ marker: canonical, isCanonical: true }] : []),
    ...(legacy?.runId === runId ? [{ marker: legacy, isCanonical: false }] : []),
  ];
  if (candidates.length === 0) return null;
  let best = candidates[0]!;
  for (const candidate of candidates.slice(1)) {
    if (shouldReplaceRecoveredMarker({
      current: best.marker,
      currentIsCanonical: best.isCanonical,
      next: candidate.marker,
      nextIsCanonical: candidate.isCanonical,
    })) {
      best = candidate;
    }
  }
  return projectExecutionRunMarkerForPublication(best.marker);
}

export async function gcExecutionRunMarkers(params: Readonly<{
  nowMs: number;
  /** How long an ended one-off Run stays: its marker, its record and the folder of a Review. */
  terminalTtlMs: number;
  /** How long the marker of an ended Run that is kept stays, so that lists still name it. Same as above when left out. */
  keptRunMarkerTtlMs?: number;
  expiredEphemeralRunsOnly?: boolean;
  sessionRequestCredentials?: StoredCredentials;
  isPidAlive: (pid: number) => boolean | Promise<boolean>;
  isPidSafeHappyProcess: (pid: number) => boolean | Promise<boolean>;
}>): Promise<{ removedRunIds: string[] }> {
  await Promise.all(retainedStateWrites.values());
  const dir = resolveExecutionRunMarkerDir();
  let entries: readonly string[];
  try {
    entries = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      pruneUnavailableRetainedEntries('state-', []);
      pruneUnavailableRetainedEntries('worker-update-', []);
      return { removedRunIds: [] };
    }
    throw error;
  }
  if (!entries.length) {
    pruneUnavailableRetainedEntries('state-', []);
    pruneUnavailableRetainedEntries('worker-update-', []);
    return { removedRunIds: [] };
  }
  let dirStat = await lstat(dir, { bigint: true }).catch(() => null);
  let storagePromise: Promise<DeviceLocalSecretStorage> | undefined;
  const getStorage = () => (storagePromise ??= readOrCreateDeviceLocalSecretStorage({
    path: configuration.deviceLocalSecretKeyFile,
  }));

  let retainedStateUnavailable = false;
  const markStateUnavailable = () => { retainedStateUnavailable = true; };
  let directoryMutated = false;
  const retainedRecords = params.expiredEphemeralRunsOnly
    ? await readRetainedExecutionRunProjections({
      onUnavailable: markStateUnavailable,
      entries,
      dirStat,
      getStorage,
      project: record => record,
    })
    : await reconcileRetainedExecutionRunRecordsInternal(params, markStateUnavailable, {
      entries,
      dirStat,
      getStorage,
      onDirectoryMutated: () => { directoryMutated = true; },
    });
  // A skipped record is not evidence that its Run/home custody can be collected.
  if (retainedStateUnavailable) return { removedRunIds: [] };

  if (directoryMutated) {
    entries = await readdir(dir).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return [] as string[];
      throw error;
    });
    dirStat = await lstat(dir, { bigint: true }).catch(() => null);
  }

  let markerUnavailable = false;
  const markers = await listExecutionRunMarkersRaw(() => { markerUnavailable = true; }, { entries, dirStat });
  // A visibility-only sweep has no exit observation to establish custody.
  if (params.expiredEphemeralRunsOnly && markerUnavailable) return { removedRunIds: [] };
  let pendingCustodyUnavailable = false;
  const pending = await readPendingExecutionRunWorkerUpdatesInternal(
    () => { pendingCustodyUnavailable = true; },
    [],
    { entries, dirStat, getStorage },
  );
  // A sealed payload owns its identity; an unreadable observation cannot prove
  // which Run is safe to collect. Preserve custody until it can be opened.
  if (pendingCustodyUnavailable) return { removedRunIds: [] };
  const pendingRunIds = new Set(pending.map((entry) => entry.update.workerId));
  const { sessionRequestCredentials } = params;
  const settledThisSweep = new Set<string>();
  const lostRunsBySession = new Map<string, { runId: string; terminalOccurrenceId: string }[]>();
  for (const record of retainedRecords) {
    const { runId, sessionId, status, error, terminalOccurrenceId, finishedAtMs, retentionPolicy } = record.state;
    if (record.terminalEventId) pendingRunIds.add(runId);
    if (!sessionRequestCredentials || !sessionId || status !== 'failed' || error?.code !== 'execution_run_host_lost'
      || !terminalOccurrenceId || finishedAtMs === undefined) continue;
    const ttlMs = retentionPolicy === 'resumable' ? params.keptRunMarkerTtlMs ?? params.terminalTtlMs : params.terminalTtlMs;
    if (params.nowMs - finishedAtMs > ttlMs) continue;
    if (settledHostLossOccurrences.has(terminalOccurrenceId)) {
      settledThisSweep.add(terminalOccurrenceId);
      continue;
    }
    const runs = lostRunsBySession.get(sessionId);
    const lost = { runId, terminalOccurrenceId };
    if (runs) runs.push(lost);
    else lostRunsBySession.set(sessionId, [lost]);
  }
  if (sessionRequestCredentials) {
    if (lostRunsBySession.size > 0) {
      const { settleRecoveredRunRequests } = await import('@/agent/permissions/settleRecoveredRunRequests');
      for (const [sessionId, runs] of lostRunsBySession) {
        const runIds = runs.map(({ runId }) => runId);
        try {
          await settleRecoveredRunRequests(sessionRequestCredentials, sessionId, runIds);
          for (const { terminalOccurrenceId } of runs) settledThisSweep.add(terminalOccurrenceId);
        } catch {
          logger.warn('[executionRunRegistry] Could not close requests for lost Runs', { sessionId, runIds });
        }
      }
    }
    settledHostLossOccurrences = settledThisSweep;
  }
  const markersWithCleanupReceipt = new Set<string>();
  for (const marker of markers) {
    if (marker.executionRunConnectedServicesCleanupReceiptV1) {
      markersWithCleanupReceipt.add(marker.runId);
    }
  }
  const entrySet = new Set(entries);
  const tmpMarkerEntries = entries.filter(entry => entry.startsWith('run-') && entry.includes('.json.tmp-'));
  const removedRunIds: string[] = [];
  let liveWorkChanged = false;

  const removeMarker = async (runId: string): Promise<void> => {
    try {
      await removeExecutionRunMarkerFiles(runId, { entrySet, tmpMarkerEntries });
    } catch (error) {
      logger.debug('[executionRunRegistry] Failed to remove execution run marker', error);
    }
    removedRunIds.push(runId);
    liveWorkChanged = true;
  };

  for (const marker of markers) {
    // Pending parent delivery is retained terminal state, independent of process liveness or visibility TTL.
    if (pendingRunIds.has(marker.runId)) continue;
    const isTerminal = typeof marker.finishedAtMs === 'number' || marker.status !== 'running';
    if (params.expiredEphemeralRunsOnly
      && (marker.retentionPolicy !== 'ephemeral' || typeof marker.finishedAtMs !== 'number')) continue;
    if (isTerminal && marker.executionRunConnectedServicesCleanupReceiptV1) {
      continue;
    }
    if (isTerminal && typeof marker.finishedAtMs === 'number') {
      const ttlMs = marker.retentionPolicy === 'resumable' ? params.keptRunMarkerTtlMs ?? params.terminalTtlMs : params.terminalTtlMs;
      if (params.nowMs - marker.finishedAtMs > ttlMs) {
        await removeMarker(marker.runId);
        continue;
      }
      // A settled lifecycle outcome is no longer governed by process liveness.
      continue;
    }

    const alive = await params.isPidAlive(marker.pid);
    if (!alive) {
      await removeMarker(marker.runId);
      continue;
    }

    const safe = await params.isPidSafeHappyProcess(marker.pid);
    if (!safe) {
      await removeMarker(marker.runId);
      continue;
    }
  }

  for (const record of retainedRecords) {
    const run = record.state;
    if (run.retentionPolicy !== 'ephemeral' || run.status === 'running'
      || run.finishedAtMs === undefined || params.nowMs - run.finishedAtMs <= params.terminalTtlMs
      || pendingRunIds.has(run.runId)
      || markersWithCleanupReceipt.has(run.runId)) continue;
    await serializeRetainedStateWrite(run.runId, async () => {
      const current = await readRetainedExecutionRunRecordWithStorage(run.runId, getStorage);
      if (!current?.terminalEventId && current?.state.retentionPolicy === 'ephemeral'
        && current.state.status === run.status && current.state.finishedAtMs === run.finishedAtMs
        && !readRetryableSavedReviewWorkCwd(current.state)) {
        if (current.state.intent === 'review' && current.state.runClass === 'bounded') {
          try {
            await rm(finiteReviewWorkRoot(run.runId), { recursive: true, force: true });
          } catch (error) {
            logger.debug('[executionRunRegistry] Failed to remove expired Review work', error);
            return; // Keep the record so the next sweep can retry the cleanup.
          }
        }
        await removeProtectedLocalStateFile(retainedStatePath(run.runId));
        for (const listener of retainedRunExpiryListeners) {
          try { listener(current.state); } catch { /* An observer cannot interrupt retention. */ }
        }
        liveWorkChanged = true;
      }
    });
  }

  if (liveWorkChanged) notifyExecutionRunLiveWorkChanged();

  return { removedRunIds };
}
