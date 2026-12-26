import { projectTakeoverSpawnFailure } from './takeoverSpawnFailure';
import { ExternalSessionOperationCancelInputV1Schema, ExternalSessionOperationResumeInputV1Schema } from '@happier-dev/protocol/sessions/external/operationActionSchemasV1';
import { canCancelExternalSessionOperationV1, isRetryableExternalLinkedAdmissionAcknowledgementReconciliationV1, isRetryableExternalLinkedTakeoverFailureV1, projectExternalSessionOperationProgressV1 } from '@happier-dev/protocol/sessions/external/operationV1';
import { resolveExternalHistoryImportV1FromMetadata, readNonAuthoritativeLinkedExternalSessionV1FromMetadata, resolveLinkedExternalSessionMetadataV1 } from '@happier-dev/protocol/sessions/external/linked-metadata';
import { pluginSourceCustodyV1Equal } from '@happier-dev/protocol/plugins/runtime/sourceCustody';
import type { ExternalSessionOperationActionResponseV1, ExternalSessionOperationRecordV1, ExternalSessionDestructiveQuiescenceResultV1, ExternalSessionsAgentId } from '@happier-dev/protocol';
import { randomUUID } from 'node:crypto';

import type {
  createExternalSessionFollowLeaseManager,
} from '@/api/session/external/leases/createExternalSessionFollowLeaseManager';
import {
  resolveCurrentExternalSessionAgentRoutingId,
} from '@/api/session/external/linking/qualifiedLinkIdentityRegistry';
import {
  inspectExternalSessionDestructiveQuiescence,
  readExternalSessionTakeoverRefusal,
  type ExternalSessionAgentStatusReader,
  type ExternalSessionTakeoverRefusal,
} from '@/api/session/external/takeover/inspectExternalSessionDestructiveQuiescence';
import {
  resolveExternalTakeoverSpawnOptions,
  spawnResolvedExternalTakeoverSession,
  type ExternalTakeoverFencedSpawnResult,
  type ExternalTakeoverSpawnResolution,
} from '@/api/session/external/takeover/resolveExternalTakeoverSpawnOptions';
import {
  loadLinkedExternalSession,
  loadPersistedLinkedExternalSession,
  type LoadedLinkedExternalSession,
} from '@/api/session/external/takeover/loadLinkedExternalSession';
import { readStoredCredentials, type StoredCredentials } from '@/persistence';
import { fetchSessionById } from '@/session/transport/http/sessionsHttp';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import {
  tryDecryptSessionOwnerMetadataView,
} from '@/session/transport/encryption/sessionEncryptionContext';
import type { ExternalSessionOperationExclusion } from '@/session/external/operationExclusion';
import type {
  SpawnSessionOptions,
  SpawnSessionResult,
} from '@/session/shared/spawnSessionContract';
import {
  PERSISTED_TAKEOVER_ADMISSION_CANCELLED,
  type PersistedTakeoverAdmissionWaitRegistration,
  type PersistedTakeoverAdmissionWaiter,
  type PersistedTakeoverAdmissionContext,
} from '@/daemon/spawn/persistedTakeoverAdmission';
import type { SessionTrackingKey } from '@/daemon/sessions/sessionTrackingKey';
import type {
  ExternalSessionMaterializeActionExecutor,
  ExternalSessionPersistedTakeoverImportRecord,
  ExternalSessionPersistedTakeoverPreparation,
  ExternalSessionMaterializeSourceAdmission,
} from './materializeAction';
import {
  ExternalSessionPersistedTakeoverPreflightError,
  TAKEOVER_LAUNCH_REFUSAL_MESSAGE,
  externalSessionTakeoverRefusalError,
  projectTakeoverLaunchRefusal,
  readTakeoverSourceRefusal,
} from './persistedTakeoverPreflightError';
import {
  resolveOccurrenceBoundExternalSessionFollowSurface,
} from './providerOpsResolution';
import {
  assertExternalSessionExternalLinkedTakeoverSourceContinuity,
  assertExternalSessionPersistedTakeoverSourceContinuity,
  type ExternalSessionPersistedTakeoverContinuityRequirement,
} from './takeoverSourceContinuity';
import {
  ExternalSessionOperationRecordReadError,
  mutateExternalSessionOperationRecordAtRevision,
  readExternalSessionOperationRecord,
  captureExternalSessionOperationAccountAdmission,
  type ExternalSessionOperationAccountAdmission,
  resolveExternalSessionOperationRecordsDirectory,
  type ExternalSessionOperationAccountScope,
} from './operationRecordStore';
import {
  recoverExternalSessionTakeoverPrecommitAdmission,
} from './takeoverPrecommitAdmissionRecovery';
import {
  resolveExternalSessionSourceKeyOwner,
} from '@/session/external/resolveExternalSessionSourceKeyOwner';
import { acquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';

export {
  assertExternalSessionPersistedTakeoverSourceContinuity,
  type ExternalSessionPersistedTakeoverContinuityRequirement,
} from './takeoverSourceContinuity';

type PersistedTakeoverRequest = Extract<
  ExternalSessionOperationRecordV1['request'],
  { plan: 'takeover' }
> & Readonly<{ targetStorageMode: 'persisted' }>;

type TakeoverRequest = Extract<
  ExternalSessionOperationRecordV1['request'],
  { plan: 'takeover' }
>;

type CapturedTakeoverAdmission = PersistedTakeoverAdmissionContext & Readonly<{
  recordsDirectory: string;
}>;

type ExternalLinkedTakeoverRecord = ExternalSessionOperationRecordV1 & Readonly<{
  request: Extract<
    ExternalSessionOperationRecordV1['request'],
    { plan: 'takeover' }
  > & Readonly<{ targetStorageMode: 'external-linked' }>;
}>;

function isExternalLinkedTakeoverRecord(
  record: ExternalSessionOperationRecordV1 | null,
): record is ExternalLinkedTakeoverRecord {
  return record?.request.plan === 'takeover'
    && record.request.targetStorageMode === 'external-linked';
}

function isCommittedExternalLinkedRuntimeBindingCandidate(
  record: ExternalSessionOperationRecordV1 | null,
  input: Readonly<{
    sessionId: string;
    operationId: string;
    attemptId: string;
  }>,
): record is ExternalLinkedTakeoverRecord {
  return isExternalLinkedTakeoverRecord(record)
    && record.request.sessionId === input.sessionId
    && record.operationId === input.operationId
    && record.status === 'running'
    && record.phase === 'spawning'
    && record.bindings.targetRuntimeAttemptId === input.attemptId;
}

export type ExternalSessionPersistedTakeoverPhaseRunner = Readonly<{
  resume: ExternalSessionMaterializeActionExecutor['resumePersistedTakeover'];
}>;

export function createExternalSessionPersistedTakeoverPhaseRunner(input: Readonly<{
  importExecutor: Pick<
    ExternalSessionMaterializeActionExecutor,
    'resumePersistedTakeover'
  >;
}>): ExternalSessionPersistedTakeoverPhaseRunner {
  return Object.freeze({
    resume: async (resumeInput, context) =>
      await input.importExecutor.resumePersistedTakeover(resumeInput, context),
  });
}

export type PreparedExternalSessionExternalLinkedTakeoverSource = Readonly<{
  linked: LoadedLinkedExternalSession;
  occurrenceId: string;
  quiescenceIdentity: string;
  takeoverRefusal: ExternalSessionTakeoverRefusal | null;
}>;

type ExternalLinkedTakeoverPhaseRunnerDependencies = Readonly<{
  activeServerDir: string;
  operationExclusion: ExternalSessionOperationExclusion;
  loadCurrent(
    record: ExternalLinkedTakeoverRecord,
    admittedSource?: PreparedExternalSessionExternalLinkedTakeoverSource,
    credentials?: StoredCredentials,
  ): Promise<PreparedExternalSessionExternalLinkedTakeoverSource>;
  followLeaseManager: Pick<
    ReturnType<typeof createExternalSessionFollowLeaseManager>,
    'suspendSession' | 'resumeSession'
  >;
  resolveSpawn(input: Readonly<{
    credentials?: StoredCredentials;
    linked: LoadedLinkedExternalSession;
    sessionId: string;
    targetDirectory: string;
    transcriptStorage?: 'direct' | 'persisted';
    terminal?: SpawnSessionOptions['terminal'];
    signal?: AbortSignal;
  }>): Promise<ExternalTakeoverSpawnResolution>;
  spawnResolvedTakeoverSession(input: Readonly<{
    resolved: Extract<ExternalTakeoverSpawnResolution, { ok: true }>['value'];
    options: Pick<
      SpawnSessionOptions,
      'transcriptStorage' | 'persistedTakeoverAdmission'
    >;
    signal?: AbortSignal;
    spawnSession(options: SpawnSessionOptions): Promise<SpawnSessionResult>;
  }>): Promise<ExternalTakeoverFencedSpawnResult>;
  spawnSession(options: SpawnSessionOptions): Promise<SpawnSessionResult>;
  admissionWaiter?: Pick<PersistedTakeoverAdmissionWaiter, 'register'>;
  reconcileRuntimeBindingFailure(input: Readonly<{
    mode: 'external_linked';
    sessionId: string;
    operationId: string;
    attemptId: string;
    context?: PersistedTakeoverAdmissionContext;
  }>): Promise<ExternalSessionOperationRecordV1 | null>;
  publishProgress(input: Readonly<{
    sessionId: string;
    progress: ReturnType<typeof projectExternalSessionOperationProgressV1>;
    credentials?: StoredCredentials;
    accountScope?: ExternalSessionOperationAccountScope;
  }>): Promise<ExternalSessionOperationRecordV1 | void>;
  nowMs?: () => number;
  createAttemptId?: () => string;
}>;

const EXTERNAL_LINKED_ADMISSION_ACK_AMBIGUOUS =
  'external_linked_takeover_admission_ack_ambiguous';

export type ExternalSessionExternalLinkedTakeoverPhaseRunner = Readonly<{
  resume(input: unknown, admission?: ExternalSessionOperationAccountAdmission): Promise<ExternalSessionOperationActionResponseV1>;
  retry(input: unknown, admission?: ExternalSessionOperationAccountAdmission): Promise<ExternalSessionOperationActionResponseV1>;
  cancel(input: unknown, admission?: ExternalSessionOperationAccountAdmission): Promise<ExternalSessionOperationActionResponseV1>;
}>;

function operationFailure(
  code: Extract<
    ExternalSessionOperationActionResponseV1,
    { ok: false }
  >['error']['code'],
  message: string,
): ExternalSessionOperationActionResponseV1 {
  return { ok: false, error: { code, message } };
}

function operationSuccess(
  record: ExternalSessionOperationRecordV1,
): ExternalSessionOperationActionResponseV1 {
  return {
    ok: true,
    progress: projectExternalSessionOperationProgressV1(record),
  };
}

export async function loadCurrentExternalSessionExternalLinkedTakeoverSource(
  record: ExternalLinkedTakeoverRecord,
  admittedSource?: Pick<PreparedExternalSessionExternalLinkedTakeoverSource, 'linked'>,
  credentials?: StoredCredentials,
  provisionalTargetTrackingKey?: SessionTrackingKey,
  readAgentStatus?: ExternalSessionAgentStatusReader,
): Promise<PreparedExternalSessionExternalLinkedTakeoverSource> {
  const linked = admittedSource?.linked
    ?? await loadCurrentExternalSessionTakeoverTarget(record, credentials);
  const resolved = await resolveOccurrenceBoundExternalSessionFollowSurface(
    linked.agentId,
    record.request.source.linkGeneration,
  );
  if (
    !pluginSourceCustodyV1Equal(
      resolved.sourceCustody,
      record.request.source.sourceCustody,
    )
    || resolved.resource.retirementSignal?.aborted
  ) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_changed',
      'External-linked takeover contribution generation changed.',
    );
  }
  await assertExternalSessionExternalLinkedTakeoverSourceContinuity({
    record,
    providerOps: resolved.providerOps,
    source: linked.source,
  });
  const quiescence = await inspectExternalSessionDestructiveQuiescence({
    linked,
    linkedSessionId: record.request.sessionId,
    machineId: record.request.source.machineId,
    provisionalTargetTrackingKey,
    readAgentStatus: async () => (await readAgentStatus?.({ linked, sessionId: record.request.sessionId })) ?? null,
  });
  const { sourceIdentity } = quiescence;
  const currentLink = readNonAuthoritativeLinkedExternalSessionV1FromMetadata(linked.metadata);
  if (
    sourceIdentity
    && (
      !currentLink?.qualifiedIdentity
      || sourceIdentity.machineId !== record.request.source.machineId
      || sourceIdentity.linkedSessionId !== record.request.sessionId
      || sourceIdentity.remoteSessionId
        !== record.request.source.remoteSessionId
      || sourceIdentity.linkGeneration
        !== record.request.source.linkGeneration
      || sourceIdentity.sourceKey !== linked.canonicalResolvedSourceKey
      || !sameQualifiedIdentity(
        sourceIdentity.qualifiedIdentity,
        record.request.source.qualifiedIdentity,
      )
    )
  ) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_changed',
      'External-linked takeover quiescence no longer matches the linked source.',
    );
  }
  return {
    linked,
    occurrenceId: resolved.occurrenceId,
    quiescenceIdentity: JSON.stringify({
      status: quiescence.status,
      sourceIdentity,
      processIdentity: quiescence.protocolResult?.processIdentity ?? null,
    }),
    takeoverRefusal: readExternalSessionTakeoverRefusal(quiescence),
  };
}

export function createExternalSessionExternalLinkedTakeoverPhaseRunner(
  dependencies: ExternalLinkedTakeoverPhaseRunnerDependencies,
): ExternalSessionExternalLinkedTakeoverPhaseRunner {
  const nowMs = dependencies.nowMs ?? Date.now;
  const createAttemptId = dependencies.createAttemptId ?? randomUUID;

  const captureAdmission = async (operationId: string, captured?: ExternalSessionOperationAccountAdmission): Promise<CapturedTakeoverAdmission> => {
    const admission = captured ?? await captureExternalSessionOperationAccountAdmission(dependencies.activeServerDir);
    return {
      recordsDirectory: await resolveExternalSessionOperationRecordsDirectory(
        dependencies.activeServerDir, operationId, admission?.accountScope,
      ),
      ...admission,
    };
  };

  const publishBestEffort = async (
    record: ExternalSessionOperationRecordV1,
    admission?: CapturedTakeoverAdmission,
  ): Promise<ExternalSessionOperationRecordV1> => {
    try {
      return await dependencies.publishProgress({
        sessionId: record.request.sessionId,
        progress: projectExternalSessionOperationProgressV1(record),
        ...(admission?.credentials ? { credentials: admission.credentials } : {}),
        ...(admission?.accountScope ? { accountScope: admission.accountScope } : {}),
      }) ?? record;
    } catch {
      return record;
    }
  };

  const mutate = async (
    record: ExternalLinkedTakeoverRecord,
    update: (
      fresh: ExternalLinkedTakeoverRecord,
    ) => ExternalSessionOperationRecordV1,
    admission: CapturedTakeoverAdmission,
  ): Promise<ExternalLinkedTakeoverRecord | null> => {
    const result = await mutateExternalSessionOperationRecordAtRevision(
      admission.recordsDirectory,
      record.operationId,
      record.revision,
      (fresh) => update(fresh as ExternalLinkedTakeoverRecord),
    );
    if (!result.ok) return null;
    return await publishBestEffort(
      result.record, admission,
    ) as ExternalLinkedTakeoverRecord;
  };

  const failPreSpawn = async (
    record: ExternalLinkedTakeoverRecord,
    code:
      | 'source_unavailable'
      | 'source_changed'
      | 'read_failed'
      | 'required_items_failed'
      | 'admission_failed'
      | 'spawn_failed'
      | 'internal_error',
    message: string,
    phase: 'quiescing' | 'admitting' | 'spawning',
    admission: CapturedTakeoverAdmission,
    failureDetails?: Readonly<Partial<Pick<NonNullable<ExternalSessionOperationRecordV1['error']>,
      'retryable' | 'runtimeIssueV1' | 'failureCause'
    >>>,
  ): Promise<ExternalSessionOperationActionResponseV1> => {
    const failed = await mutate(record, (fresh) => {
      const {
        terminalResult: _terminalResult,
        cancellation: _cancellation,
        ...withoutTerminal
      } = fresh;
      return {
        ...withoutTerminal,
        revision: fresh.revision + 1,
        status: 'failed',
        phase,
        updatedAtMs: nowMs(),
        retryTargetPhase: phase,
        error: {
          code,
          message,
          retryable: true,
          ...failureDetails,
          occurredAtMs: nowMs(),
        },
      };
    }, admission);
    if (failed) return operationSuccess(failed);
    if (code === 'admission_failed') {
      // The admission owner commits refreshed authority evidence at
      // `revision + 1` before the Server command, so a definitive pre-commit
      // rejection always leaves this CAS stale. Recover at the canonical owner
      // instead of stranding a live operation at running/admitting.
      const recovery =
        await recoverExternalSessionTakeoverPrecommitAdmission({
          activeServerDir: admission.recordsDirectory,
          targetStorageMode: 'external-linked',
          sessionId: record.request.sessionId,
          operationId: record.operationId,
          attemptId: record.bindings.targetRuntimeAttemptId,
          operationClaimId: record.bindings.operationClaimId,
          message,
          ...(failureDetails?.failureCause ? { failureCause: failureDetails.failureCause } : {}),
          nowMs: nowMs(),
        });
      if (recovery.status === 'recovered') {
        return operationSuccess(await publishBestEffort(
          recovery.record as ExternalLinkedTakeoverRecord, admission,
        ));
      }
    }
    return operationFailure(
      'stale_revision',
      'External-linked takeover operation revision is stale.',
    );
  };

  const reconcileCommittedRuntimeBindingFailure = async (
    record: ExternalLinkedTakeoverRecord,
    attemptId: string,
    admission: CapturedTakeoverAdmission,
  ): Promise<ExternalSessionOperationActionResponseV1 | null> => {
    const latest = await readExternalSessionOperationRecord(
      admission.recordsDirectory,
      record.operationId,
    );
    if (!isCommittedExternalLinkedRuntimeBindingCandidate(latest, {
      sessionId: record.request.sessionId,
      operationId: record.operationId,
      attemptId,
    })) {
      return null;
    }
    const reconciled = await dependencies.reconcileRuntimeBindingFailure({
      mode: 'external_linked',
      sessionId: record.request.sessionId,
      operationId: record.operationId,
      attemptId,
      context: admission,
    });
    return reconciled ? operationSuccess(await publishBestEffort(reconciled, admission)) : null;
  };

  const phaseForAdmissionFailure = (
    record: ExternalLinkedTakeoverRecord,
  ): 'admitting' | 'spawning' =>
    record.phase === 'spawning' ? 'spawning' : 'admitting';

  const awaitAdmissionReconciliation = async (
    record: ExternalLinkedTakeoverRecord,
    attemptId: string,
    admission: CapturedTakeoverAdmission,
  ): Promise<ExternalSessionOperationActionResponseV1> => {
    const latest = await readExternalSessionOperationRecord(
      admission.recordsDirectory,
      record.operationId,
    );
    if (
      !latest
      || !isExternalLinkedTakeoverRecord(latest)
      || latest.request.sessionId !== record.request.sessionId
      || latest.status !== 'running'
      || latest.phase !== 'admitting'
      || latest.bindings.targetRuntimeAttemptId !== attemptId
    ) {
      return operationFailure(
        latest ? 'stale_revision' : 'operation_not_found',
        latest
          ? 'External-linked takeover operation revision is stale.'
          : 'External-linked takeover operation was not found.',
      );
    }
    const reconciled = await mutate(latest, (fresh) => {
      const {
        terminalResult: _terminalResult,
        cancellation: _cancellation,
        ...withoutTerminal
      } = fresh;
      return {
        ...withoutTerminal,
        revision: fresh.revision + 1,
        status: 'reconciliation_required',
        phase: 'admitting',
        updatedAtMs: nowMs(),
        retryTargetPhase: 'admitting',
        error: {
          code: 'reconciliation_required',
          message:
            'External-linked takeover admission acknowledgement remains ambiguous after bounded exact-attempt replay.',
          retryable: true,
          occurredAtMs: nowMs(),
        },
      };
    }, admission);
    return reconciled
      ? operationSuccess(reconciled)
      : operationFailure(
        'stale_revision',
        'External-linked takeover operation revision is stale.',
      );
  };

  const execute = async (
    raw: unknown,
    intent: 'resume' | 'retry',
    captured?: ExternalSessionOperationAccountAdmission,
  ): Promise<ExternalSessionOperationActionResponseV1> => {
    const parsed = ExternalSessionOperationResumeInputV1Schema.safeParse(raw);
    if (!parsed.success) {
      return operationFailure(
        'invalid_state',
        'Invalid external-linked takeover continuation request.',
      );
    }
    let current: ExternalSessionOperationRecordV1 | null;
    let admission: CapturedTakeoverAdmission;
    try {
      // Resolve the Account partition once at this natural continuation
      // boundary. Every admitted phase keeps that exact partition.
      admission = await captureAdmission(parsed.data.operationId, captured);
      current = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        parsed.data.operationId,
      );
    } catch (error) {
      if (error instanceof ExternalSessionOperationRecordReadError) {
        return operationFailure(
          'internal_error',
          'External-linked takeover operation could not be read safely.',
        );
      }
      throw error;
    }
    if (!current || current.request.sessionId !== parsed.data.sessionId) {
      return operationFailure(
        'operation_not_found',
        'External-linked takeover operation was not found.',
      );
    }
    if (current.revision !== parsed.data.revision) {
      return operationFailure(
        'stale_revision',
        'External-linked takeover operation revision is stale.',
      );
    }
    if (!isExternalLinkedTakeoverRecord(current)) {
      return operationFailure(
        'invalid_state',
        'Operation is not an external-linked takeover.',
      );
    }
    const record = current;
    const resumableRecovery = record.status === 'awaiting_user_resume'
      && record.retryTargetPhase === record.phase
      && (
        record.phase === 'validating'
        || record.phase === 'quiescing'
        || record.phase === 'admitting'
        || record.phase === 'finalizing'
      );
    const retainedAdmissionAttemptId =
      typeof record.bindings.targetRuntimeAttemptId === 'string'
      && record.bindings.targetRuntimeAttemptId.length > 0
      && (
        (
          record.status === 'awaiting_user_resume'
          && record.phase === 'admitting'
          && record.retryTargetPhase === 'admitting'
        )
        // One rule, owned by the record contract itself, decides whether an
        // unresolved admission acknowledgement may be replayed under its exact
        // retained attempt. Restating it here could admit a replay the record
        // schema and the shared projection both refuse.
        || isRetryableExternalLinkedAdmissionAcknowledgementReconciliationV1(record)
      );
    const reusableAdmissionRecovery = retainedAdmissionAttemptId
      ? record.bindings.targetRuntimeAttemptId
      : null;
    const retryableRecovery = isRetryableExternalLinkedTakeoverFailureV1(record);
    if (
      (
        intent === 'resume'
        && !resumableRecovery
      )
      || (
        intent === 'retry'
        && !retryableRecovery
        && !reusableAdmissionRecovery
      )
    ) {
      return operationFailure(
        'invalid_state',
        `External-linked takeover cannot ${intent} from its current state.`,
      );
    }

    let prepared: PreparedExternalSessionExternalLinkedTakeoverSource;
    try {
      prepared = await dependencies.loadCurrent(record, undefined, admission.credentials);
    } catch (error) {
      if (error instanceof ExternalSessionPersistedTakeoverPreflightError) {
        return operationFailure(error.actionCode, error.message);
      }
      return operationFailure(
        'source_unavailable',
        'External-linked takeover source is unavailable.',
      );
    }
    if (record.phase === 'finalizing') {
      return operationFailure(
        'not_allowed',
        'External-linked takeover finalization is owned by the admitted child runtime.',
      );
    }
    if (prepared.takeoverRefusal) {
      const refusal = externalSessionTakeoverRefusalError(prepared.takeoverRefusal);
      return operationFailure(refusal.actionCode, refusal.message);
    }

    const acquired = await dependencies.operationExclusion.acquire({
      kind: 'takeover',
      sessionId: record.request.sessionId,
      requestId: record.request.idempotencyKey,
      sourceIdentity: JSON.stringify(
        record.request.source.qualifiedIdentity,
      ),
      sourceGeneration: record.request.source.sourceGeneration,
      plan: 'external-linked',
    }, admission.accountScope ? { accountSubject: admission.accountScope.accountSubject } : {});
    if (acquired.status !== 'acquired') {
      return operationFailure(
        'operation_conflict',
        'External-linked takeover is already active.',
      );
    }
    let active = record;
    let followSuspended = false;
    let retainFollowSuspension = false;
    let admissionWait: PersistedTakeoverAdmissionWaitRegistration | null = null;
    let admissionSpawnStarted = false;
    // The conversation became busy before anything was committed: the same
    // control stays available, and the next press starts a fresh attempt.
    const undoAttempt = async (
      attemptId: string,
      refusal: ExternalSessionPersistedTakeoverPreflightError,
    ): Promise<ExternalSessionOperationActionResponseV1> => {
      const latest = await readExternalSessionOperationRecord(admission.recordsDirectory, record.operationId);
      const undone = isExternalLinkedTakeoverRecord(latest)
        && latest.status === 'running'
        && latest.bindings.targetRuntimeAttemptId === attemptId
        ? await mutate(latest, (fresh) => ({
            ...fresh,
            revision: fresh.revision + 1,
            updatedAtMs: nowMs(),
            retryTargetPhase: fresh.phase,
            bindings: { ...fresh.bindings, targetRuntimeAttemptId: reusableAdmissionRecovery ?? undefined },
            canonicalOwnerEvidence: record.canonicalOwnerEvidence,
            ...(fresh.phase === 'spawning'
              ? { status: 'failed', error: record.error }
              : { status: 'awaiting_user_resume' }),
          }), admission)
        : null;
      return undone
        ? operationFailure(refusal.actionCode, refusal.message)
        : operationFailure('stale_revision', 'External-linked takeover operation revision is stale.');
    };
    try {
      const fenced = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        active.operationId,
      );
      if (!fenced || fenced.revision !== active.revision) {
        return operationFailure(
          fenced ? 'stale_revision' : 'operation_not_found',
          fenced
            ? 'External-linked takeover operation revision is stale.'
            : 'External-linked takeover operation was not found.',
        );
      }
      const attemptId = reusableAdmissionRecovery ?? createAttemptId();
      const running = await mutate(
        active,
        (fresh) => {
          const {
            retryTargetPhase: _retryTargetPhase,
            error: _error,
            terminalResult: _terminalResult,
            cancellation: _cancellation,
            ...withoutRecovery
          } = fresh;
          return {
            ...withoutRecovery,
            revision: fresh.revision + 1,
            status: 'running',
            phase: fresh.phase === 'validating'
              ? 'quiescing'
              : fresh.phase,
            updatedAtMs: nowMs(),
            bindings: {
              ...fresh.bindings,
              operationClaimId: acquired.claim.record.claimId,
              targetRuntimeAttemptId: attemptId,
            },
          };
        },
        admission,
      );
      if (!running) {
        return operationFailure(
          'stale_revision',
          'External-linked takeover operation revision is stale.',
        );
      }
      active = running;

      followSuspended = true;
      await dependencies.followLeaseManager.suspendSession({
        sessionId: active.request.sessionId,
        reason: 'takeover',
      });
      const afterSuspension = await dependencies.loadCurrent(active, prepared);
      if (afterSuspension.takeoverRefusal) {
        return await undoAttempt(attemptId, externalSessionTakeoverRefusalError(afterSuspension.takeoverRefusal));
      }
      const afterSuspensionSourceChanged = afterSuspension.occurrenceId !== prepared.occurrenceId
        || afterSuspension.quiescenceIdentity !== prepared.quiescenceIdentity;
      if (afterSuspensionSourceChanged) {
        return await failPreSpawn(
          active,
          'source_changed',
          'External-linked takeover source changed during follow suspension.',
          active.phase as 'quiescing' | 'admitting' | 'spawning',
          admission,
        );
      }
      const resolved = await dependencies.resolveSpawn({
        ...(admission.credentials ? { credentials: admission.credentials } : {}),
        linked: afterSuspension.linked,
        sessionId: active.request.sessionId,
        targetDirectory: active.request.targetDirectory,
        transcriptStorage: 'direct',
        ...(active.request.terminal ? { terminal: active.request.terminal } : {}),
      });
      if (!resolved.ok) {
        return await failPreSpawn(
          active,
          'admission_failed',
          TAKEOVER_LAUNCH_REFUSAL_MESSAGE,
          phaseForAdmissionFailure(active),
          admission,
          { failureCause: projectTakeoverLaunchRefusal(resolved.code) },
        );
      }
      if (
        resolved.value.origin.occurrenceId
          !== afterSuspension.occurrenceId
      ) {
        return await failPreSpawn(
          active,
          'source_changed',
          'External-linked takeover launch generation changed.',
          phaseForAdmissionFailure(active),
          admission,
        );
      }
      if (active.phase === 'quiescing') {
        const admitting = await mutate(
          active,
          (fresh) => ({
            ...fresh,
            revision: fresh.revision + 1,
            phase: 'admitting',
            updatedAtMs: nowMs(),
          }),
          admission,
        );
        if (!admitting) {
          return operationFailure(
            'stale_revision',
            'External-linked takeover operation revision is stale.',
          );
        }
        active = admitting;
      }
      const beforeSpawn = await dependencies.loadCurrent(active, afterSuspension);
      if (beforeSpawn.takeoverRefusal) {
        return await undoAttempt(attemptId, externalSessionTakeoverRefusalError(beforeSpawn.takeoverRefusal));
      }
      const beforeSpawnSourceChanged = beforeSpawn.occurrenceId !== afterSuspension.occurrenceId
        || beforeSpawn.quiescenceIdentity
          !== afterSuspension.quiescenceIdentity
        || resolved.value.origin.occurrenceId !== beforeSpawn.occurrenceId;
      if (beforeSpawnSourceChanged) {
        return await failPreSpawn(
          active,
          'source_changed',
          'External-linked takeover source changed before runtime launch.',
          phaseForAdmissionFailure(active),
          admission,
        );
      }
      const immediatelyCurrent = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        active.operationId,
      );
      if (
        !immediatelyCurrent
        || immediatelyCurrent.revision !== active.revision
        || immediatelyCurrent.status !== 'running'
        || (
          immediatelyCurrent.phase !== 'admitting'
          && immediatelyCurrent.phase !== 'spawning'
        )
        || immediatelyCurrent.bindings.targetRuntimeAttemptId !== attemptId
      ) {
        return operationFailure(
          immediatelyCurrent ? 'stale_revision' : 'operation_not_found',
          immediatelyCurrent
            ? 'External-linked takeover operation revision is stale.'
            : 'External-linked takeover operation was not found.',
        );
      }
      if (!dependencies.admissionWaiter) {
        return await failPreSpawn(
          active,
          'admission_failed',
          'External-linked takeover admission is unavailable.',
          phaseForAdmissionFailure(active),
          admission,
        );
      }
      admissionWait = dependencies.admissionWaiter.register({
        mode: 'external_linked',
        operationId: active.operationId,
        attemptId,
      }, { context: {
        ...(admission.credentials ? { credentials: admission.credentials } : {}),
        ...(admission.accountScope ? { accountScope: admission.accountScope } : {}),
        linked: beforeSpawn.linked,
      } });
      admissionSpawnStarted = true;
      const spawned = await dependencies.spawnResolvedTakeoverSession({
        resolved: resolved.value,
        options: {
          transcriptStorage: 'direct',
          persistedTakeoverAdmission: {
            mode: 'external_linked',
            operationId: active.operationId,
            attemptId,
          },
        },
        spawnSession: dependencies.spawnSession,
      });
      const runtimeStarted = spawned.ok && spawned.value.type === 'success';
      // Startup can fail because the exact admission waiter already settled.
      // Capture that outcome before cancelling an unfinished admission.
      const admissionOutcome = runtimeStarted
        ? await admissionWait.outcome
        : admissionWait.readOutcome();
      if (!runtimeStarted) admissionWait.cancel();
      admissionWait = null;
      const admittedRecord = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        active.operationId,
      );
      if (runtimeStarted && admissionOutcome?.status === 'committed' && admittedRecord) {
        return operationSuccess(await publishBestEffort(admittedRecord, admission));
      }
      if (
        admissionOutcome?.status === 'failed'
        && admissionOutcome.errorCode === EXTERNAL_LINKED_ADMISSION_ACK_AMBIGUOUS
      ) {
        const reconciliation = await awaitAdmissionReconciliation(active, attemptId, admission);
        if (reconciliation.ok) retainFollowSuspension = true;
        return reconciliation;
      }
      const reconciled = await reconcileCommittedRuntimeBindingFailure(
        active,
        attemptId,
        admission,
      );
      if (reconciled) return reconciled;
      if (admissionOutcome?.status === 'failed' && admissionOutcome.preflightRefusal) {
        return await undoAttempt(attemptId, admissionOutcome.preflightRefusal);
      }
      if (
        admittedRecord
        && admittedRecord.request.targetStorageMode === 'external-linked'
        && admittedRecord.bindings.targetRuntimeAttemptId === attemptId
        && admittedRecord.status === 'failed'
        && admittedRecord.phase === 'spawning'
        && admittedRecord.error?.code === 'spawn_failed'
      ) {
        return operationSuccess(await publishBestEffort(admittedRecord, admission));
      }
      if (
        !runtimeStarted
        && (admissionOutcome?.status !== 'failed'
          || admissionOutcome.errorCode === PERSISTED_TAKEOVER_ADMISSION_CANCELLED)
      ) {
        return await failPreSpawn(
          active,
          'spawn_failed',
          'External-linked takeover runtime did not start.',
          'spawning',
          admission,
          spawned.ok && spawned.value.type === 'error' ? projectTakeoverSpawnFailure(spawned.value, nowMs()) : undefined,
        );
      }
      return await failPreSpawn(
        active,
        'admission_failed',
        'External-linked takeover admission did not complete.',
        phaseForAdmissionFailure(active),
        admission,
      );
    } catch (error) {
      if (admissionSpawnStarted && active.status === 'running') {
        const latest = await readExternalSessionOperationRecord(
          admission.recordsDirectory,
          active.operationId,
        ).catch(() => null);
        if (
          latest
          && latest.request.targetStorageMode === 'external-linked'
          && latest.bindings.targetRuntimeAttemptId === active.bindings.targetRuntimeAttemptId
          && (
            latest.status === 'completed'
            || (
              latest.status === 'failed'
              && latest.phase === 'spawning'
              && latest.error?.code === 'spawn_failed'
            )
          )
        ) {
          return operationSuccess(await publishBestEffort(latest, admission));
        }
        const attemptId = active.bindings.targetRuntimeAttemptId;
        if (attemptId) {
          const reconciled = await reconcileCommittedRuntimeBindingFailure(
            active,
            attemptId,
            admission,
          );
          if (reconciled) return reconciled;
        }
        return await failPreSpawn(
          active,
          'admission_failed',
          error instanceof Error
            ? error.message
            : 'External-linked takeover admission failed.',
          phaseForAdmissionFailure(active),
          admission,
        );
      }
      if (!admissionSpawnStarted && active.status === 'running') {
        const sourceRefusal = readTakeoverSourceRefusal(error);
        return await failPreSpawn(
          active,
          sourceRefusal?.code ?? 'internal_error',
          sourceRefusal?.message ?? 'External-linked takeover continuation failed.',
          active.phase as 'quiescing' | 'admitting' | 'spawning',
          admission,
        );
      }
      return operationFailure(
        'internal_error',
        'External-linked takeover continuation failed.',
      );
    } finally {
      admissionWait?.cancel();
      if (followSuspended && !retainFollowSuspension) {
        await dependencies.followLeaseManager.resumeSession({
          sessionId: active.request.sessionId,
          reason: 'takeover',
        }).catch(() => undefined);
      }
      await acquired.claim.release().catch(() => undefined);
    }
  };

  const cancel = async (
    raw: unknown,
    captured?: ExternalSessionOperationAccountAdmission,
  ): Promise<ExternalSessionOperationActionResponseV1> => {
    const parsed = ExternalSessionOperationCancelInputV1Schema.safeParse(raw);
    if (!parsed.success) {
      return operationFailure(
        'invalid_state',
        'Invalid external-linked takeover cancellation request.',
      );
    }
    let current: ExternalSessionOperationRecordV1 | null;
    let admission: CapturedTakeoverAdmission;
    try {
      admission = await captureAdmission(parsed.data.operationId, captured);
      current = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        parsed.data.operationId,
      );
    } catch (error) {
      if (error instanceof ExternalSessionOperationRecordReadError) {
        return operationFailure(
          'internal_error',
          'External-linked takeover operation could not be read safely.',
        );
      }
      throw error;
    }
    if (!current || current.request.sessionId !== parsed.data.sessionId) {
      return operationFailure(
        'operation_not_found',
        'External-linked takeover operation was not found.',
      );
    }
    if (!isExternalLinkedTakeoverRecord(current)) {
      return operationFailure(
        'invalid_state',
        'Operation is not an external-linked takeover.',
      );
    }
    if (current.status === 'cancelled') return operationSuccess(current);
    let record = current;
    const acquired = await dependencies.operationExclusion.acquire({
      kind: 'takeover',
      sessionId: record.request.sessionId,
      requestId: record.request.idempotencyKey,
      sourceIdentity: JSON.stringify(
        record.request.source.qualifiedIdentity,
      ),
      sourceGeneration: record.request.source.sourceGeneration,
      plan: 'external-linked',
    }, admission.accountScope ? { accountSubject: admission.accountScope.accountSubject } : {});
    if (acquired.status !== 'acquired') {
      return operationFailure(
        'operation_conflict',
        'External-linked takeover is already active.',
      );
    }
    try {
      const fenced = await readExternalSessionOperationRecord(
        admission.recordsDirectory,
        record.operationId,
      );
      if (!isExternalLinkedTakeoverRecord(fenced) || fenced.request.sessionId !== parsed.data.sessionId) {
        return operationFailure(
          'operation_not_found',
          'External-linked takeover operation was not found.',
        );
      }
      record = fenced;
      if (record.status === 'cancelled') return operationSuccess(record);
      if (!canCancelExternalSessionOperationV1(record)) {
        return operationFailure(
          'not_allowed',
          'External-linked takeover cannot be cancelled after runtime launch begins.',
        );
      }
      let requested = record;
      if (record.status !== 'cancel_requested') {
        const requestedAtMs = nowMs();
        const next = await mutate(record, (fresh) => {
          const {
            retryTargetPhase: _retryTargetPhase,
            error: _error,
            terminalResult: _terminalResult,
            ...withoutRecovery
          } = fresh;
          return {
            ...withoutRecovery,
            revision: fresh.revision + 1,
            status: 'cancel_requested',
            updatedAtMs: requestedAtMs,
            cancellation: {
              requestedAtMs,
              requestedAtRevision: fresh.revision,
            },
            bindings: {
              ...fresh.bindings,
              operationClaimId: acquired.claim.record.claimId,
            },
          };
        }, admission);
        if (!next) {
          return operationFailure(
            'stale_revision',
            'External-linked takeover operation revision is stale.',
          );
        }
        requested = next;
      }
      const cancelled = await mutate(requested, (fresh) => ({
        ...fresh,
        revision: fresh.revision + 1,
        status: 'cancelled',
        updatedAtMs: nowMs(),
        terminalResult: { kind: 'cancelled' },
      }), admission);
      if (!cancelled) {
        return operationFailure(
          'stale_revision',
          'External-linked takeover operation revision is stale.',
        );
      }
      if (
        record.status === 'awaiting_user_resume'
        && record.phase === 'admitting'
      ) {
        await dependencies.followLeaseManager.resumeSession({
          sessionId: record.request.sessionId,
          reason: 'takeover',
        }).catch(() => undefined);
      }
      return operationSuccess(cancelled);
    } finally {
      await acquired.claim.release().catch(() => undefined);
    }
  };

  return Object.freeze({
    resume: async (raw, admission) => await execute(raw, 'resume', admission),
    retry: async (raw, admission) => await execute(raw, 'retry', admission),
    cancel,
  });
}

export type PreparedExternalSessionPersistedTakeoverSource = Readonly<{
  linked: LoadedLinkedExternalSession;
  occurrenceId: string;
  quiescenceIdentity: string;
  quiescence: ExternalSessionDestructiveQuiescenceResultV1 | null;
}>;

function sameQualifiedIdentity(
  left: TakeoverRequest['source']['qualifiedIdentity'],
  right: TakeoverRequest['source']['qualifiedIdentity'],
): boolean {
  return left.agent.pluginId === right.agent.pluginId
    && left.agent.localId === right.agent.localId
    && left.source.kind === right.source.kind
    && left.source.contractVersion === right.source.contractVersion;
}

function currentSourceMatchesRequest(
  linked: LoadedLinkedExternalSession,
  request: TakeoverRequest,
): boolean {
  const currentLink = readNonAuthoritativeLinkedExternalSessionV1FromMetadata(linked.metadata);
  return linked.machineId === request.source.machineId
    && linked.remoteSessionId === request.source.remoteSessionId
    && linked.linkGeneration === request.source.linkGeneration
    && currentLink?.qualifiedIdentity !== undefined
    && sameQualifiedIdentity(
      currentLink.qualifiedIdentity,
      request.source.qualifiedIdentity,
  );
}

async function attachCurrentExternalSessionSourceKey(
  linked: LoadedLinkedExternalSession,
): Promise<LoadedLinkedExternalSession> {
  const sourceKeyOwner = await resolveExternalSessionSourceKeyOwner(
    linked.agentId,
    linked.source,
  ).catch(() => null);
  let resolvedSourceKey: string | null = null;
  try {
    resolvedSourceKey = sourceKeyOwner?.resolveSourceKey(linked.source) ?? null;
  } catch {
    resolvedSourceKey = null;
  }
  if (
    !sourceKeyOwner
    || resolvedSourceKey !== sourceKeyOwner.sourceKey
    || (
      linked.canonicalResolvedSourceKey !== undefined
      && linked.canonicalResolvedSourceKey !== sourceKeyOwner.sourceKey
    )
  ) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_unavailable',
      'Persisted takeover source declaration changed.',
    );
  }
  return {
    ...linked,
    canonicalResolvedSourceKey: sourceKeyOwner.sourceKey,
  };
}

export async function loadCurrentExternalSessionTakeoverTarget(
  record: Readonly<{
    request: TakeoverRequest;
  }>,
  admittedCredentials?: StoredCredentials,
  admittedLinked?: LoadedLinkedExternalSession,
): Promise<LoadedLinkedExternalSession> {
  const request = record.request;
  const credentials = admittedCredentials ?? await readStoredCredentials();
  if (!credentials) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_unavailable',
      'Persisted takeover source credentials are unavailable.',
    );
  }
  const loaded = admittedLinked
    ? await loadPersistedLinkedExternalSession({
      credentials,
      sessionId: request.sessionId,
      machineId: request.source.machineId,
      expectedIdentity: admittedLinked,
    }).then((current) => current.ok ? {
      ok: true as const,
      session: {
        ...admittedLinked,
        rawSession: current.session.rawSession,
        metadata: current.session.metadata,
        agentId: current.session.agentId,
        machineId: current.session.machineId,
        remoteSessionId: current.session.remoteSessionId,
        linkGeneration: current.session.linkGeneration,
      },
    } : current).catch(() => null)
    : await loadLinkedExternalSession({
    credentials,
    sessionId: request.sessionId,
    machineId: request.source.machineId,
  }, {
    admitPersistedSourceBeforeCanonicalization: async (input) => {
      const lease = await acquireAuthoritativePluginRuntimeRegistryLease();
      try {
        const target = lease.registry.currentGlobalExternalSessionsTarget;
        await target?.activateConfiguredSources(input.agentId);
        const service = target?.resolveCurrent();
        return service
          ? await service.admitPersistedTakeoverSource({
              accountAdmission: { credentials },
              agentId: input.agentId,
              machineId: input.machineId,
              remoteSessionId: input.remoteSessionId,
              source: input.source,
            })
          : null;
      } finally {
        await lease.release();
      }
    },
  }).catch(() => null);
  if (!loaded) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_unavailable',
      'Persisted takeover source authority is unavailable.',
    );
  }
  if (!loaded.ok) {
    if (loaded.error === 'linked_session_reconciliation_required') {
      throw new ExternalSessionPersistedTakeoverPreflightError(
        'reconciliation_required',
        'Linked external session metadata requires reconciliation.',
      );
    }
    if (loaded.error === 'machine_mismatch') {
      throw new ExternalSessionPersistedTakeoverPreflightError(
        'source_changed',
        'Persisted takeover target moved to another Machine.',
      );
    }
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_unavailable',
      'Persisted takeover target could not be loaded.',
    );
  }
  if (!currentSourceMatchesRequest(loaded.session, request)) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_changed',
      'Persisted takeover target identity changed.',
    );
  }
  return await attachCurrentExternalSessionSourceKey(loaded.session);
}

export async function loadCurrentExternalSessionPersistedTakeoverTarget(
  record: ExternalSessionPersistedTakeoverImportRecord,
  context?: PersistedTakeoverAdmissionContext,
): Promise<LoadedLinkedExternalSession> {
  // Only the persisted-takeover admission owner calls this after commit. The
  // source-validation path below stays live-link-only so retired metadata
  // cannot restore follow, status, or loader authority.
  try {
    return await loadCurrentExternalSessionTakeoverTarget(record, context?.credentials, context?.linked);
  } catch (liveLinkError) {
    const credentials = context?.credentials ?? await readStoredCredentials();
    if (!credentials) throw liveLinkError;
    const [rawSession, accountEncryptionCurrentness] = await Promise.all([
      fetchSessionById({
        reason: 'session-action',
        token: credentials.token,
        sessionId: record.request.sessionId,
      }).catch(() => null),
      fetchAccountEncryptionCurrentness({ credentials: credentials, token: credentials.token }),
    ]);
    const metadata = rawSession
      ? tryDecryptSessionOwnerMetadataView({
          credentials,
          rawSession,
          accountEncryptionMode: accountEncryptionCurrentness.mode,
        })
      : null;
    // The retired tombstone names the Agent by its host routing id, while the
    // durable record carries the Agent's `{pluginId, localId}` identity. Only
    // the registry relates the two, so resolve it here and let the pure
    // reconstruction compare routing id to routing id.
    const expectedAgentRoutingId = rawSession && metadata
      ? await resolveCurrentExternalSessionAgentRoutingId(
          record.request.source.qualifiedIdentity.agent,
        ).catch(() => null)
      : null;
    const reconstructed = rawSession && metadata && expectedAgentRoutingId
      ? reconstructPersistedTakeoverTargetFromRetiredMetadata({
          record,
          rawSession,
          metadata,
          expectedAgentRoutingId,
        })
      : null;
    if (!reconstructed) throw liveLinkError;
    return await attachCurrentExternalSessionSourceKey(reconstructed);
  }
}

export function reconstructPersistedTakeoverTargetFromRetiredMetadata(
  input: Readonly<{
    record: ExternalSessionPersistedTakeoverImportRecord;
    rawSession: LoadedLinkedExternalSession['rawSession'];
    metadata: Record<string, unknown>;
    /**
     * The host routing id the record's durable Agent identity currently
     * resolves to. The tombstone persists a routing id, so the caller supplies
     * the registry's answer instead of this pure reader guessing a projection.
     */
    expectedAgentRoutingId: ExternalSessionsAgentId;
  }>,
): LoadedLinkedExternalSession | null {
  const historyImport = resolveExternalHistoryImportV1FromMetadata(
    input.metadata,
    'stored',
  );
  if (historyImport.state !== 'valid') return null;
  const imported = historyImport.historyImport;
  const source = input.record.request.source;
  const linkedSession = resolveLinkedExternalSessionMetadataV1(input.metadata, 'stored');
  if (
    input.rawSession.currentStorageState !== 'hosted'
    || linkedSession.ok
    || linkedSession.error !== 'linked_session_not_found'
    || imported.agentId !== input.expectedAgentRoutingId
    || imported.remoteSessionId !== source.remoteSessionId
    || imported.source.kind !== source.qualifiedIdentity.source.kind
  ) {
    return null;
  }
  const sessionPath = typeof input.metadata.path === 'string'
    && input.metadata.path.trim().length > 0
    ? input.metadata.path.trim()
    : null;
  return {
    rawSession: input.rawSession,
    metadata: input.metadata,
    sessionPath,
    agentId: imported.agentId,
    machineId: source.machineId,
    remoteSessionId: imported.remoteSessionId,
    linkGeneration: source.linkGeneration,
    source: imported.source,
    ...(imported.linkData === undefined
      ? {}
      : { linkData: imported.linkData }),
  };
}

export async function loadCurrentExternalSessionPersistedTakeoverSource(
  record: ExternalSessionPersistedTakeoverImportRecord,
  requirement: ExternalSessionPersistedTakeoverContinuityRequirement =
    'allow_advanced_for_catch_up',
  context?: PersistedTakeoverAdmissionContext,
  provisionalTargetTrackingKey?: SessionTrackingKey,
  readAgentStatus?: ExternalSessionAgentStatusReader,
): Promise<PreparedExternalSessionPersistedTakeoverSource> {
  const request = record.request;
  let linked = context?.linked;
  if (!linked) {
    linked = await loadCurrentExternalSessionTakeoverTarget(record, context?.credentials);
  } else if (linked.canonicalResolvedSourceKey === undefined) {
    linked = await attachCurrentExternalSessionSourceKey(linked);
  }
  const resolved = await resolveOccurrenceBoundExternalSessionFollowSurface(
    linked.agentId,
    request.source.linkGeneration,
  );
  if (
    !pluginSourceCustodyV1Equal(
      resolved.sourceCustody,
      request.source.sourceCustody,
    )
    || resolved.resource.retirementSignal?.aborted
  ) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_changed',
      'Persisted takeover contribution generation changed.',
    );
  }
  await assertExternalSessionPersistedTakeoverSourceContinuity({
    record,
    providerOps: resolved.providerOps,
    source: linked.source,
    requirement,
  });
  const quiescence = await inspectExternalSessionDestructiveQuiescence({
    linked,
    linkedSessionId: request.sessionId,
    machineId: request.source.machineId,
    retainedQuiescence: record.canonicalOwnerEvidence.destructiveQuiescence,
    provisionalTargetTrackingKey,
    readAgentStatus: async () => (await readAgentStatus?.({ linked, sessionId: request.sessionId })) ?? null,
  });
  const refusal = readExternalSessionTakeoverRefusal(quiescence);
  if (refusal) throw externalSessionTakeoverRefusalError(refusal);
  const currentLink = readNonAuthoritativeLinkedExternalSessionV1FromMetadata(
    linked.metadata,
  );
  const { sourceIdentity } = quiescence;
  if (
    !currentLink?.qualifiedIdentity
    || !sourceIdentity
    || sourceIdentity.machineId !== request.source.machineId
    || sourceIdentity.linkedSessionId !== request.sessionId
    || sourceIdentity.remoteSessionId !== request.source.remoteSessionId
    || sourceIdentity.linkGeneration !== request.source.linkGeneration
    || sourceIdentity.sourceKey !== linked.canonicalResolvedSourceKey
    || !sameQualifiedIdentity(
      sourceIdentity.qualifiedIdentity,
      request.source.qualifiedIdentity,
    )
  ) {
    throw new ExternalSessionPersistedTakeoverPreflightError(
      'source_changed',
      'Persisted takeover quiescence no longer matches the linked source.',
    );
  }
  return {
    linked,
    occurrenceId: resolved.occurrenceId,
    quiescence: quiescence.protocolResult,
    quiescenceIdentity: JSON.stringify({
      sourceIdentity,
      processIdentity: quiescence.protocolResult?.processIdentity ?? null,
    }),
  };
}

export function createExternalSessionPersistedTakeoverPreparation(input: Readonly<{
  followLeaseManager: Pick<
    ReturnType<typeof createExternalSessionFollowLeaseManager>,
    'suspendSession' | 'resumeSession'
  >;
  readAgentStatus?: ExternalSessionAgentStatusReader;
  loadCurrent?: (
    record: ExternalSessionPersistedTakeoverImportRecord,
    admittedSource?: PreparedExternalSessionPersistedTakeoverSource,
    sourceAdmission?: ExternalSessionMaterializeSourceAdmission,
  ) => Promise<PreparedExternalSessionPersistedTakeoverSource>;
  resolveSpawn?: (input: Readonly<{
    credentials?: StoredCredentials;
    linked: LoadedLinkedExternalSession;
    sessionId: string;
    targetDirectory: string;
    transcriptStorage?: 'direct' | 'persisted';
    terminal?: SpawnSessionOptions['terminal'];
  }>) => Promise<ExternalTakeoverSpawnResolution>;
}>): ExternalSessionPersistedTakeoverPreparation {
  const loadCurrent = input.loadCurrent
    ?? ((record, admittedSource, sourceAdmission) => loadCurrentExternalSessionPersistedTakeoverSource(
      record, undefined, admittedSource ? { ...sourceAdmission, linked: admittedSource.linked } : sourceAdmission, undefined, input.readAgentStatus,
    ));
  const resolveSpawn = input.resolveSpawn
    ?? resolveExternalTakeoverSpawnOptions;

  return async (record, sourceAdmission) => {
    const request = record.request;
    const beforeSuspension = await loadCurrent(record, undefined, sourceAdmission);
    let suspended = false;
    try {
      await input.followLeaseManager.suspendSession({
        sessionId: request.sessionId,
        reason: 'takeover',
      });
      suspended = true;
      const afterSuspension = await loadCurrent(record, beforeSuspension, sourceAdmission);
      if (
        beforeSuspension.occurrenceId !== afterSuspension.occurrenceId
        || beforeSuspension.quiescenceIdentity
          !== afterSuspension.quiescenceIdentity
        || !currentSourceMatchesRequest(afterSuspension.linked, request)
      ) {
        throw new ExternalSessionPersistedTakeoverPreflightError(
          'source_changed',
          'Persisted takeover source changed during follow suspension.',
        );
      }
      const spawn = await resolveSpawn({
        ...(sourceAdmission ? { credentials: sourceAdmission.credentials } : {}),
        linked: afterSuspension.linked,
        sessionId: request.sessionId,
        targetDirectory: request.targetDirectory,
        transcriptStorage: 'persisted',
        ...(request.terminal ? { terminal: request.terminal } : {}),
      });
      if (!spawn.ok) {
        throw new ExternalSessionPersistedTakeoverPreflightError(
          spawn.code === 'invalid_request' || spawn.code === 'unsupported'
            ? 'not_allowed'
            : 'source_unavailable',
          `Persisted takeover launch resolution failed: ${spawn.code}.`,
        );
      }
      return {
        workingDirectory: spawn.value.options.directory,
        // The private Session retirement is the durable keyed evidence.
        // Only OS evidence can be replayed as a standalone process tuple.
        ...(afterSuspension.quiescence?.evidence.kind === 'operating_system_process_state'
          ? { destructiveQuiescence: afterSuspension.quiescence }
          : {}),
        resumeFollowOnFailure: async () => {
          if (!suspended) return;
          suspended = false;
          await input.followLeaseManager.resumeSession({
            sessionId: request.sessionId,
            reason: 'takeover',
          });
        },
      };
    } catch (error) {
      if (suspended) {
        await input.followLeaseManager.resumeSession({
          sessionId: request.sessionId,
          reason: 'takeover',
        }).catch(() => undefined);
      }
      throw error;
    }
  };
}
