import { SessionHandoffPrepareTargetResponseSchema, SessionHandoffPrepareTargetResultGetSuccessResponseSchema, SessionHandoffAbortResponseSchema, SessionHandoffCommitResponseSchema, SessionHandoffStartResponseSchema } from '@happier-dev/protocol/sessions/control/handoff/handoffSchemas';
import { SessionHandoffStatusSchema } from '@happier-dev/protocol/sessions/control/handoff/handoffStatus';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { projectActionFailureCauseV1, readActionErrorCodeV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { HandoffWorkspaceOutcomeV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import type { ActionExecuteResult, HandoffWorkspaceOutcomeV1, WorkspaceSyncCleanupWarningV1, SessionHandoffPrepareTargetResponse, SessionHandoffStatus, SessionHandoffStorageMode, HandoffWorkspaceActionV1, HandoffTargetReplacementApprovalV1 } from '@happier-dev/protocol';

import type { ActionOperationOwnerUpdate } from './actionOperationTypes';
import type { RpcHandlerContext } from '@/api/rpc/types';
import type {
  PrepareWorkspaceSyncHandoffInput,
  WorkspaceSyncHandoffCommitted,
  WorkspaceSyncHandoffAdapter,
  WorkspaceSyncHandoffPrepared,
} from '@/workspaces/sync/workspaceSyncHandoffAdapter';

type Failure = Extract<ActionExecuteResult, { ok: false }>;
type RpcResult = unknown;

type HandoffInput = Readonly<{
  operationId?: string;
  sessionId: string;
  targetMachineId: string;
  targetPath?: string;
  targetDirectory?: Readonly<{ kind: 'managed' }>;
  targetSessionStorageMode?: SessionHandoffStorageMode;
  stateTransfer?: 'transfer' | 'existing';
  /** Canonical wire action. */
  workspaceAction?: HandoffWorkspaceActionV1;
  accountServerId?: string;
  targetReplacementApproval?: HandoffTargetReplacementApprovalV1;
  targetReplacementApprovalReceiptId?: string;
  targetReplacementApprovalActionInput?: unknown;
  workspaceSyncSourceRootPath?: string;
  workspaceSyncTargetRootPath?: string;
  workspaceSyncTargetSessionRelativeCwd?: string;
  workspaceSyncSourceWorkspaceRefId?: string;
  workspaceSyncTargetWorkspaceRefId?: string;
}>;

type SourceContext =
  | Readonly<{
      ok: true;
      sourceMachineId: string;
      sourceRootPath?: string;
      sessionStorageMode: SessionHandoffStorageMode;
    }>
  | Failure;

type CoordinatorInput = Readonly<{
  input: HandoffInput;
  signal: AbortSignal;
  start: () => Promise<ActionExecuteResult>;
  resolveSource: (sessionId: string, signal: AbortSignal) => Promise<SourceContext>;
  prepareTarget: (request: Readonly<Record<string, unknown>>, signal: AbortSignal) => Promise<RpcResult>;
  observePreparedTarget: (request: Readonly<{ handoffId: string; after?: SessionHandoffStatus }>,
    signal: AbortSignal, onStatus: (status: SessionHandoffStatus) => void) => Promise<RpcResult>;
  resumeTarget: (request: Readonly<{
    sessionId: string;
    targetMachineId: string;
    prepared: SessionHandoffPrepareTargetResponse;
  }>, signal: AbortSignal) => Promise<RpcResult>;
  confirmTarget: (request: Readonly<{
    sessionId: string;
    targetMachineId: string;
    handoffId: string;
  }>, signal: AbortSignal) => Promise<RpcResult>;
  commitTarget: (request: Readonly<{ machineId: string; handoffId: string; mode: 'target' }>, signal: AbortSignal) => Promise<RpcResult>;
  cleanupSource: (request: Readonly<{
    machineId: string;
    handoffId: string;
    mode: 'source_cleanup';
  }>, signal: AbortSignal) => Promise<RpcResult>;
  abort: (request: Readonly<{ machineId: string; handoffId: string; reason: string }>) => Promise<unknown>;
  publishOwnerUpdate: (update: ActionOperationOwnerUpdate) => void;
  workspaceSyncAdapter: WorkspaceSyncHandoffAdapter;
  /** The ingress-admitted requester; workspace preparation observes the other endpoint with its custody. */
  workspaceSyncContext?: RpcHandlerContext;
}>;

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function readFailure(value: unknown, fallback: string): Failure | null {
  const record = asRecord(value);
  if (record?.ok !== false) return null;
  const errorCode = typeof record.errorCode === 'string' && record.errorCode.trim()
    ? record.errorCode.trim()
    : fallback;
  const failure = readActionFailureEnvelope({ ...record, errorCode })!;
  return { ...failure,
    ...(failure.failureCause !== undefined || errorCode === 'target_unavailable'
      ? { failureCause: projectActionFailureCauseV1(failure, `session.handoff.${fallback}`) } : {}) };
}

function readThrownFailure(error: unknown, fallback: string): Failure {
  const failure = readActionFailureEnvelope(error);
  const errorCode = failure?.errorCode ?? readActionErrorCodeV1(error) ?? fallback;
  // The preparation owner can throw the same refusal after cleanup, keeping the typed RPC reply in Error.cause.
  const cause = !failure && error instanceof Error ? readActionFailureEnvelope(error.cause) : null;
  const carried = failure ?? (cause?.errorCode === errorCode ? cause : null);
  const phase = `session.handoff.${fallback}`;
  if (carried) {
    return carried.failureCause !== undefined || carried.errorCode !== 'target_unavailable' ? carried
      : { ...carried, failureCause: projectActionFailureCauseV1(error, phase) };
  }
  const record = asRecord(error);
  const message = error instanceof Error && error.message.trim()
    ? error.message.trim()
    : typeof record?.error === 'string' && record.error.trim()
      ? record.error.trim()
      : errorCode;
  return readActionFailureEnvelope({ ...record, ok: false, errorCode, error: message,
    ...(record?.failureCause !== undefined || errorCode === 'target_unavailable'
      ? { failureCause: projectActionFailureCauseV1(error, phase) } : {}) })!;
}

function cleanupFailureMessage(error: unknown): string {
  if (error instanceof AggregateError) {
    return error.errors.map((failure) => cleanupFailureMessage(failure)).join('; ');
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  const record = asRecord(error);
  return typeof record?.error === 'string' && record.error.trim()
    ? record.error.trim()
    : String(error);
}

function isPrepareObservationPending(errorCode: string): boolean {
  return errorCode === 'not_found' || errorCode === 'awaiting_user_resume';
}

function publishPhase(
  publishOwnerUpdate: CoordinatorInput['publishOwnerUpdate'],
  phase: string,
  label: string,
): void {
  publishOwnerUpdate({ progress: { phase, label } });
}

function publishTargetStatusProgress(
  publishOwnerUpdate: CoordinatorInput['publishOwnerUpdate'],
  value: unknown,
): boolean {
  const parsed = SessionHandoffStatusSchema.safeParse(asRecord(value)?.status ?? value);
  if (!parsed.success || !parsed.data.progress) return false;
  const progress = parsed.data.progress;
  const labels: Readonly<Record<typeof progress.checkpoint, string>> = {
    scan_source: 'Scanning source workspace',
    plan: 'Planning workspace transfer',
    transfer_blobs: 'Transferring workspace',
    stage_target: 'Staging target workspace',
    apply: 'Applying workspace changes',
    import_session: 'Importing session state',
    finalize: 'Finalizing handoff',
  };
  const isSessionTransfer = progress.checkpoint === 'import_session'
    && typeof progress.planned.totalBytes === 'number'
    && progress.planned.totalBytes > 0
    && typeof progress.transferred.bytes === 'number'
    && progress.transferred.bytes < progress.planned.totalBytes;
  const label = isSessionTransfer ? 'Transferring session data' : labels[progress.checkpoint];
  if (
    (progress.checkpoint === 'transfer_blobs' || isSessionTransfer)
    && typeof progress.planned.totalBytes === 'number'
    && progress.planned.totalBytes > 0
    && typeof progress.transferred.bytes === 'number'
  ) {
    const relativePath = progress.current?.relativePath?.trim();
    publishOwnerUpdate({ progress: {
      phase: isSessionTransfer ? 'session_transfer' : 'workspace_transfer_blobs',
      current: Math.min(progress.transferred.bytes, progress.planned.totalBytes),
      total: progress.planned.totalBytes,
      label: relativePath ? `${label} · ${relativePath}` : label,
    } });
    return true;
  }
  publishPhase(publishOwnerUpdate, `workspace_${progress.checkpoint}`, label);
  return true;
}

async function abortBoth(
  input: CoordinatorInput,
  sourceMachineId: string,
  handoffId: string,
  reason: string,
): Promise<boolean> {
  const machineIds = new Set([input.input.targetMachineId, sourceMachineId]);
  const responses = await Promise.allSettled([...machineIds].map((machineId) =>
    input.abort({ machineId, handoffId, reason }),
  ));
  return responses.every((response) => {
    if (response.status !== 'fulfilled') return false;
    const parsed = SessionHandoffAbortResponseSchema.safeParse(response.value);
    return parsed.success && parsed.data.status.status === 'aborted';
  });
}

/**
 * Projects the adapter's committed result onto the one strict terminal outcome
 * the Action result carries to the UI. Copy materialization, relationship
 * creation versus reuse, the engine status observed at commit, and post-commit
 * cleanup debt are all preserved here rather than being flattened into an
 * untyped bag or a second workspace store.
 */
function buildWorkspaceOutcome(
  committed: WorkspaceSyncHandoffCommitted | undefined,
  cleanupWarning: WorkspaceSyncCleanupWarningV1 | null,
): HandoffWorkspaceOutcomeV1 {
  if (!committed || committed.kind === 'none') return { kind: 'none' };
  const shared = {
    ...(committed.status === undefined ? {} : { status: committed.status }),
    ...(cleanupWarning ? { cleanupWarning } : {}),
  };
  if (committed.kind === 'copy_once') {
    return HandoffWorkspaceOutcomeV1Schema.parse({
      kind: 'copied',
      operationId: committed.operationId,
      ...shared,
    });
  }
  if (committed.kind === 'linked_workspace') {
    return HandoffWorkspaceOutcomeV1Schema.parse({
      kind: 'linked_workspace',
      traversed: committed.traversed,
      ...(cleanupWarning ? { cleanupWarning } : {}),
    });
  }
  if (!committed.relationshipId) return { kind: 'none' };
  return HandoffWorkspaceOutcomeV1Schema.parse({
    kind: 'relationship',
    relationshipId: committed.relationshipId,
    created: committed.relationshipCreated ?? committed.kind === 'create_relationship',
    ...shared,
  });
}

export async function coordinateTrackedSessionHandoff(
  input: CoordinatorInput,
): Promise<ActionExecuteResult> {
  let cancellationSourceMachineId: string | null = null;
  let cancellationHandoffId: string | null = null;
  let cancellationClosed = false;
  let preparedWorkspace: WorkspaceSyncHandoffPrepared | undefined;
  let finalizedWorkspace: WorkspaceSyncHandoffCommitted | undefined;
  let committedTarget: Readonly<{ handoffId: string; status: SessionHandoffStatus }> | null = null;
  let committedWorkspaceOutcome: HandoffWorkspaceOutcomeV1 | null = null;
  let workspaceAbortFailure: unknown;
  const workspaceOperationId = input.input.operationId?.trim() ?? '';
  const abortWorkspace = async (): Promise<void> => {
    if (!preparedWorkspace) return;
    const prepared = preparedWorkspace;
    preparedWorkspace = undefined;
    try {
      await input.workspaceSyncAdapter.abort({
        operationId: workspaceOperationId,
        prepared,
      });
    } catch (error) {
      workspaceAbortFailure = error;
    }
  };
  const withWorkspaceAbortFailure = <T extends Failure>(failure: T): T => workspaceAbortFailure === undefined
    ? failure
    : {
        ...failure,
        error: `${failure.error}; workspace cleanup failed: ${cleanupFailureMessage(workspaceAbortFailure)}`,
      };
  try {
  const source = await input.resolveSource(input.input.sessionId, input.signal);
  if (!source.ok) return source;
  cancellationSourceMachineId = source.sourceMachineId;

  // Normalize the wire action once at the coordinator boundary.  The adapter
  // receives this same canonical action; no legacy workspace-transfer shape is
  // interpreted or forwarded.
  const workspaceSyncAction = input.input.workspaceAction;

  if (input.input.stateTransfer === 'existing') {
    if (workspaceSyncAction && workspaceSyncAction.kind !== 'none') {
      return { ok: false, errorCode: 'invalid_input', error: 'Existing session state requires no workspace transfer.' };
    }
    if (input.input.targetDirectory?.kind === 'managed' || !(input.input.targetPath ?? source.sourceRootPath)) {
      return { ok: false, errorCode: 'existing_session_state_unavailable', error: 'The target session directory is unavailable. Turn session data transfer on.' };
    }
  }

  // Workspace preparation is intentionally before source stop (start()). The adapter owns
  // bootstrap/readiness and never falls back to the retired replication engine.
  if (
    workspaceSyncAction
    && workspaceSyncAction.kind !== 'none'
  ) {
    const sourceWorkspaceRefId = input.input.workspaceSyncSourceWorkspaceRefId?.trim();
    const targetWorkspaceRefId = input.input.workspaceSyncTargetWorkspaceRefId?.trim();
    if (!workspaceOperationId || (
      (workspaceSyncAction.kind === 'relationship' || workspaceSyncAction.kind === 'linked_workspace')
      && (!sourceWorkspaceRefId || !targetWorkspaceRefId)
    )) {
      return {
        ok: false,
        errorCode: 'workspace_ref_not_ready',
        error: 'workspace_ref_not_ready',
      };
    }
    const sourceRootPath = input.input.workspaceSyncSourceRootPath?.trim();
    const targetRootPath = input.input.workspaceSyncTargetRootPath?.trim();
    if (!sourceRootPath || !targetRootPath) {
      return {
        ok: false,
        errorCode: 'workspace_root_unsafe',
        error: 'workspace_root_unsafe',
      };
    }
    const workspaceInput: PrepareWorkspaceSyncHandoffInput = {
      operationId: workspaceOperationId,
      ...(input.input.accountServerId ? { accountServerId: input.input.accountServerId } : {}),
      ...(input.input.targetReplacementApproval ? { targetReplacementApproval: input.input.targetReplacementApproval } : {}),
      ...(input.input.targetReplacementApprovalReceiptId ? {
        targetReplacementApprovalReceiptId: input.input.targetReplacementApprovalReceiptId,
      } : {}),
      ...(input.input.targetReplacementApprovalActionInput ? {
        targetReplacementApprovalActionInput: input.input.targetReplacementApprovalActionInput,
      } : {}),
      action: workspaceSyncAction,
      sourceMachineId: source.sourceMachineId,
      sourceSessionId: input.input.sessionId,
      targetMachineId: input.input.targetMachineId,
      ...(sourceWorkspaceRefId ? { sourceWorkspaceRefId } : {}),
      ...(targetWorkspaceRefId ? { targetWorkspaceRefId } : {}),
      sourceRootPath,
      targetRootPath,
      signal: input.signal,
    };
    try {
      if (workspaceSyncAction.kind === 'linked_workspace') {
        publishPhase(input.publishOwnerUpdate, 'preparing_linked_workspace', 'Updating linked workspace');
      }
      preparedWorkspace = input.workspaceSyncContext
        ? await input.workspaceSyncAdapter.prepare(workspaceInput, undefined, input.workspaceSyncContext)
        : await input.workspaceSyncAdapter.prepare(workspaceInput);
    } catch (error) {
      // Stopped by the person: settled as cancelled below, whatever the interrupted call answered.
      input.signal.throwIfAborted();
      return readThrownFailure(error, 'workspace_sync_prepare_failed');
    }
  }

  publishPhase(input.publishOwnerUpdate, 'packaging_session_state', 'Preparing session state');
  const startedAction = await input.start();
  if (!startedAction.ok) {
    input.signal.throwIfAborted();
    await abortWorkspace();
    return withWorkspaceAbortFailure(startedAction);
  }
  const startedFailure = readFailure(startedAction.result, 'session_handoff_start_failed');
  if (startedFailure) {
    input.signal.throwIfAborted();
    await abortWorkspace();
    return withWorkspaceAbortFailure(startedFailure);
  }
  const started = SessionHandoffStartResponseSchema.safeParse(startedAction.result);
  if (!started.success) {
    await abortWorkspace();
    return withWorkspaceAbortFailure({ ok: false, errorCode: 'session_handoff_start_invalid', error: 'session_handoff_start_invalid' });
  }

  const handoffId = started.data.handoffId;
  cancellationHandoffId = handoffId;
  input.publishOwnerUpdate({
    domainRef: { kind: 'handoff', id: handoffId, targetMachineId: input.input.targetMachineId },
    progress: { phase: 'preparing_target', label: 'Preparing target' },
  });

  const sourceStopped = started.data.status.recoveryActions.includes('restart_on_source');
  const settleFailedCutover = async (failure: Failure): Promise<Failure> => {
    await abortWorkspace();
    const acknowledged = await abortBoth(input, source.sourceMachineId, handoffId, failure.errorCode);
    const settled = withWorkspaceAbortFailure(failure);
    // Once launch may have begun, a rejected or lost abort cannot establish
    // that it is safe to offer recovery while the target outcome is uncertain.
    if (sourceStopped && (!cancellationClosed || acknowledged)) {
      const withRecovery = {
        ...settled,
        details: { ...asRecord(settled.details), handoffRecovery: { kind: 'session_handoff_source_stopped' } },
      };
      input.publishOwnerUpdate({ outcome: withRecovery });
      if (settled.errorCode === SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING) return withRecovery;
    }
    return settled;
  };

  // `start()` has now quiesced the source session. Move the final workspace
  // delta before preparing or resuming the target so the target never observes
  // an empty/stale root. Finalize also durably publishes a newly-created
  // relationship; the post-target adapter commit only releases its fence.
  if (preparedWorkspace) {
    publishPhase(input.publishOwnerUpdate, 'finalizing_workspace', workspaceSyncAction?.kind === 'linked_workspace'
      ? 'Updating linked destination'
      : 'Finalizing workspace');
    try {
      finalizedWorkspace = await input.workspaceSyncAdapter.finalize({
        operationId: workspaceOperationId,
        prepared: preparedWorkspace,
        signal: input.signal,
      });
    } catch (error) {
      const failure = readThrownFailure(error, 'workspace_sync_finalize_failed');
      if (failure.errorCode === 'indeterminate') {
        // The settings mutation may have published the relationship. Preserve
        // the stable operation/transaction authority for an idempotent retry;
        // aborting here could terminate the only runtime behind a durable row.
        return failure;
      }
      return await settleFailedCutover(failure);
    }
  }

  // The target can't run the Session before the launch, so a lost answer settles like a refusal.
  const readLostAnswer = (error: unknown): Failure => {
    input.signal.throwIfAborted();
    return readThrownFailure(error, 'session_handoff_prepare_failed');
  };
  const preparedRaw = await input.prepareTarget({
    handoffId,
    ...(input.input.stateTransfer ? { stateTransfer: input.input.stateTransfer } : {}),
    sessionId: input.input.sessionId,
    sourceMachineId: source.sourceMachineId,
    targetMachineId: input.input.targetMachineId,
    ...(input.input.targetDirectory?.kind === 'managed'
      ? { targetDirectory: input.input.targetDirectory, operationId: input.input.operationId }
      : { targetPath: input.input.targetPath ?? started.data.targetPath }),
    ...(input.input.workspaceSyncTargetRootPath
      && input.input.workspaceSyncTargetSessionRelativeCwd !== undefined
      ? {
          workspaceRootPath: input.input.workspaceSyncTargetRootPath,
          workspaceSessionRelativeCwd: input.input.workspaceSyncTargetSessionRelativeCwd,
        }
      : {}),
    // V3 retains this wire field. The receiving daemon selects the carrier at prepare time.
    negotiatedTransportStrategy: 'direct_peer',
    sourceSessionStorageMode: source.sessionStorageMode,
    ...(input.input.targetSessionStorageMode
      ? { targetSessionStorageMode: input.input.targetSessionStorageMode }
      : {}),
    ...(started.data.handoffMetadataV2 ? { handoffMetadataV2: started.data.handoffMetadataV2 } : {}),
    ...(workspaceSyncAction ? { workspaceAction: workspaceSyncAction } : {}),
  }, input.signal).catch(readLostAnswer);
  publishTargetStatusProgress(input.publishOwnerUpdate, preparedRaw);
  const prepareFailure = readFailure(preparedRaw, 'session_handoff_prepare_failed');
  if (prepareFailure && !isPrepareObservationPending(prepareFailure.errorCode)) {
    return await settleFailedCutover(prepareFailure);
  }

  let prepared = SessionHandoffPrepareTargetResponseSchema.safeParse(preparedRaw);
  if (!prepared.success || prepared.data.status.status !== 'ready_for_cutover'
    || !prepared.data.resume || !prepared.data.remoteSessionId || !prepared.data.directSource) {
    input.signal.throwIfAborted();
    const resultRaw = await input.observePreparedTarget({
      handoffId, ...(prepared.success ? { after: prepared.data.status } : {}),
    }, input.signal, status => {
      if (!publishTargetStatusProgress(input.publishOwnerUpdate, status)) {
        input.publishOwnerUpdate({
          progress: status.status === 'awaiting_user_resume'
            ? { phase: 'awaiting_user_resume', label: 'Waiting for Resume' }
            : { phase: 'preparing_target', label: status.phase },
        });
      }
    }).catch(readLostAnswer);
    const resultFailure = readFailure(resultRaw, 'session_handoff_prepare_failed');
    if (resultFailure) return await settleFailedCutover(resultFailure);
    const result = SessionHandoffPrepareTargetResultGetSuccessResponseSchema.safeParse(resultRaw);
    prepared = SessionHandoffPrepareTargetResponseSchema.safeParse(result.success ? result.data : resultRaw);
  }
  if (!prepared.success || prepared.data.status.status !== 'ready_for_cutover'
    || !prepared.data.resume || !prepared.data.remoteSessionId || !prepared.data.directSource) {
    return await settleFailedCutover({ ok: false, errorCode: 'session_handoff_prepare_invalid', error: 'session_handoff_prepare_invalid' });
  }

  publishPhase(input.publishOwnerUpdate, 'resuming_target', 'Resuming target session');
  input.signal.throwIfAborted();
  // Resume publishes replacement runtime metadata during startup. There is no rollback
  // contract after binding begins, so late cancellation must finish custody and commit.
  cancellationClosed = true;
  const completionSignal = new AbortController().signal;
  const resumed = await input.resumeTarget({
    sessionId: input.input.sessionId,
    targetMachineId: input.input.targetMachineId,
    prepared: prepared.data,
  }, completionSignal);
  const resumeFailure = readFailure(resumed, 'session_handoff_resume_failed');
  if (resumeFailure || asRecord(resumed)?.ok !== true) {
    const failure = resumeFailure ?? {
      ok: false as const,
      errorCode: 'session_handoff_resume_failed',
      error: 'session_handoff_resume_failed',
    };
    return await settleFailedCutover(failure);
  }

  publishPhase(input.publishOwnerUpdate, 'confirming_target', 'Confirming target custody');
  const confirmed = await input.confirmTarget({
    sessionId: input.input.sessionId,
    targetMachineId: input.input.targetMachineId,
    handoffId,
  }, completionSignal);
  const confirmFailure = readFailure(confirmed, 'session_handoff_target_unconfirmed');
  if (confirmFailure || asRecord(confirmed)?.ok !== true) {
    const failure = confirmFailure ?? {
      ok: false as const,
      errorCode: 'session_handoff_target_unconfirmed',
      error: 'session_handoff_target_unconfirmed',
    };
    return await settleFailedCutover(failure);
  }

  publishPhase(input.publishOwnerUpdate, 'committing_target', 'Committing target');
  const committed = await input.commitTarget({
    machineId: input.input.targetMachineId,
    handoffId,
    mode: 'target',
  }, completionSignal);
  const commitFailure = readFailure(committed, 'session_handoff_commit_failed');
  const committedResponse = SessionHandoffCommitResponseSchema.safeParse(committed);
  if (commitFailure || !committedResponse.success) {
    const failure = commitFailure ?? {
      ok: false as const,
      errorCode: 'session_handoff_commit_invalid',
      error: 'session_handoff_commit_invalid',
    };
    return await settleFailedCutover(failure);
  }
  committedTarget = committedResponse.data;

  const commitWorkspace = async (): Promise<{
    committed: WorkspaceSyncHandoffCommitted | undefined;
    failure?: Failure;
  }> => {
    if (!preparedWorkspace) return { committed: undefined };
    try {
      const committed = await input.workspaceSyncAdapter.commit({
        operationId: workspaceOperationId,
        prepared: preparedWorkspace,
        signal: completionSignal,
      });
      return { committed };
    } catch (error) {
      // Durable relationship publication completed during finalize and target
      // custody is committed. Only fence release remains.
      return { committed: finalizedWorkspace, failure: readThrownFailure(error, 'workspace_sync_commit_failed') };
    } finally {
      preparedWorkspace = undefined;
    }
  };

  const cleanupSource = async (): Promise<Failure | null> => {
    try {
      publishPhase(input.publishOwnerUpdate, 'cleaning_source', 'Cleaning up source');
      const cleanup = await input.cleanupSource({
        machineId: source.sourceMachineId,
        handoffId,
        mode: 'source_cleanup',
      }, completionSignal);
      const cleanupFailure = readFailure(cleanup, 'session_handoff_source_cleanup_failed');
      const cleanupResponse = SessionHandoffCommitResponseSchema.safeParse(cleanup);
      return cleanupFailure ?? (!cleanupResponse.success
        ? {
            ok: false,
            errorCode: 'session_handoff_source_cleanup_invalid',
            error: 'session_handoff_source_cleanup_invalid',
          }
        : null);
    } catch (error) {
      // Source cleanup is an idempotent source-side commit. Its failure is
      // cleanup debt and never aborts the already committed target.
      return readThrownFailure(error, 'session_handoff_source_cleanup_failed');
    }
  };
  const [workspace, cleanupWarning] = await Promise.all([commitWorkspace(), cleanupSource()]);
  // Workspace cleanup debt belongs to the workspace outcome; the top-level
  // warning stays the source-cleanup owner so neither is reported as the other.
  committedWorkspaceOutcome = buildWorkspaceOutcome(
    workspace.committed,
    workspace.failure
      ? { code: workspace.failure.errorCode, message: workspace.failure.error }
      : null,
  );

  return {
    ok: true,
    result: {
      handoffId,
      status: committedResponse.data.status,
      workspace: committedWorkspaceOutcome,
      ...(cleanupWarning
        ? {
            warning: {
              code: 'source_cleanup_failed',
              message: cleanupWarning.error,
            },
          }
        : {}),
    },
  };
  } catch (error) {
    if (committedTarget) {
      // Target custody is irreversible at this point. Any later failure leaves
      // only idempotent source/fence cleanup debt; it must never re-enter the
      // pre-commit abort path and terminate the now-authoritative target.
      const cleanupFailure = readThrownFailure(error, 'session_handoff_source_cleanup_failed');
      return {
        ok: true,
        result: {
          handoffId: committedTarget.handoffId,
          status: committedTarget.status,
          ...(committedWorkspaceOutcome ? { workspace: committedWorkspaceOutcome } : {}),
          warning: {
            code: 'source_cleanup_failed',
            message: cleanupFailure.error,
          },
        },
      };
    }
    if (!input.signal.aborted || cancellationClosed) {
      await abortWorkspace();
      if (workspaceAbortFailure !== undefined) {
        throw Object.assign(
          new AggregateError([error, workspaceAbortFailure], 'Session handoff and workspace cleanup both failed'),
          { cause: error },
        );
      }
      throw error;
    }
    await abortWorkspace();
    if (!cancellationSourceMachineId || !cancellationHandoffId) {
      return withWorkspaceAbortFailure({ ok: false, errorCode: 'cancelled', error: 'cancelled' });
    }
    const acknowledged = await abortBoth(
      input,
      cancellationSourceMachineId,
      cancellationHandoffId,
      'action_operation_cancelled',
    );
    if (!acknowledged) {
      return {
        ok: false,
        errorCode: 'session_handoff_cancellation_unconfirmed',
        error: workspaceAbortFailure === undefined
          ? 'session_handoff_cancellation_unconfirmed'
          : `session_handoff_cancellation_unconfirmed; workspace cleanup failed: ${cleanupFailureMessage(workspaceAbortFailure)}`,
      };
    }
    return withWorkspaceAbortFailure({ ok: false, errorCode: 'cancelled', error: 'cancelled' });
  }
}
