import { isSetupUserServiceRestartAction } from './projectOpenReceiptPersistence';
import type { BackupOutcomeEventV1 } from '@happier-dev/protocol/plugins/events/machineServiceObservationV1';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { canAdvanceActionOperationSnapshotV1, canResumeDeploymentTeardownOperationV1, ActionOperationFailureV1ReadSchema,
  ActionOperationSnapshotV1Schema, projectActionOperationListSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type {
  ActionOperationDomainRefV1,
  ActionOperationFailureV1,
  ActionOperationProgressV1,
  ActionOperationSnapshotV1,
  ActionOperationStateV1,
} from '@happier-dev/protocol/actions';
import type { ActionOperationListV2Request } from '@happier-dev/protocol/actions/operations/v1';
import type { WorkflowRunSummaryV1 } from '@happier-dev/protocol/workflows';

import type { ActionOperationQueryScope, ActionOperationScope, DeploymentTokenOperationOrigin, ManagedCreationContinuationResult } from './actionOperationTypes';
import { MANAGED_ACQUIRE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { MachineSetupApplyResultV1Schema } from '@happier-dev/protocol/machines/setup/machineSetupOperationV1';
import { RequesterWorkAttributionV1Schema, type RequesterWorkAttributionV1 } from '@happier-dev/protocol/machines/requesterWorkAttributionV1';
import type { LiveWorkCategoryV1, LiveWorkItemV1, LiveWorkInventoryV1, LiveWorkListenerV1 } from '@/daemon/lifecycle/managedActivity';
import { isDeepStrictEqual } from 'node:util';
import { ActionOperationCredentialUseV1Schema, isActionOutcomeUnknownErrorCodeV1, type ActionOperationCredentialUseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DeploymentTargetLinkProvisionedResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentBackupActionInputSchemasV1, DeploymentBackupPruneResultV1Schema, DeploymentBackupRunReceiptSchema, DeploymentBackupVerifyReceiptSchema, type DeploymentBackupActionInputV1, type DeploymentBackupTargetV1 } from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import { DeploymentBackupRestoreInputV1Schema, DeploymentBackupRestoreResultV1Schema, DeploymentRestoreStepV1Schema, type DeploymentBackupRestoreInputV1 } from '@happier-dev/protocol/deployments/deploymentBackupRestoreV1';
import { DEPLOYMENT_DEPLOY_ACTION_ID_V1, DEPLOYMENT_TEARDOWN_ACTION_ID_V1, DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1, DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1, DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1, DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1, isDeploymentBackupActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { InstalledBackupOutcomeEventV1, InstalledBackupOutcomeSlotV1 } from '@happier-dev/protocol/deployments/installedBackupOutcomesV1';
import { ProjectOpenReceiptPersistenceError, resolveActionOperationReceiptKind,
  type ProjectOpenReceiptPersistence, type RetainedProjectOpenReceipt } from './projectOpenReceiptPersistence';
import { MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/reachability/actionIdsV1';
import { isDeploymentBackupEvidenceActionIdV1, isDeploymentTargetLinkActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { logger } from '@/ui/logger';

type RetainedTeardownExecution = Readonly<{
  execute: import('./actionOperationTypes').HostActionOperationExecute;
  resume?: import('./actionOperationTypes').HostActionOperationExecute;
}>;

export type DeploymentBackupOperationTarget = DeploymentBackupTargetV1;
export type DeploymentBackupOperation = Readonly<{
  snapshot: ActionOperationSnapshotV1;
  input: DeploymentBackupActionInputV1 | DeploymentBackupRestoreInputV1;
}>;

function backupTargetKey(scope: ActionOperationQueryScope, target: DeploymentBackupOperationTarget): string {
  // Retained backups belong to this Environment target across deployment generations.
  // The original generation remains in the authored input, never in the lookup scope.
  return JSON.stringify([scope.accountId, scope.machineId, target.serverId, target.environmentId,
    target.machineId, target.installationId, target.targetLinkId]);
}

export type RetainedInvocationInput = Readonly<{ inputIdentity: string; preparedInput?: string }>;

function readPreparedInput(input: RetainedInvocationInput): unknown {
  // Older retained records used one value for both comparison and execution.
  try { return JSON.parse(input.preparedInput ?? input.inputIdentity); }
  catch { return undefined; }
}

function readBackupInput(actionId: string, metadata: RetainedInvocationInput): DeploymentBackupOperation['input'] | undefined {
  if (!isDeploymentBackupActionIdV1(actionId) && actionId !== DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1) return undefined;
  const input = readPreparedInput(metadata);
  const parsed = actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1
    ? DeploymentBackupRestoreInputV1Schema.safeParse(input)
    : DeploymentBackupActionInputSchemasV1[actionId].safeParse(input);
  if (!parsed.success) return undefined;
  if ('retention' in parsed.data) Object.freeze(parsed.data.retention);
  return Object.freeze(parsed.data);
}

const SETTLED_RETENTION_LIMIT = 50;
const SETTLED_RETENTION_MS = 24 * 60 * 60 * 1_000;

const TERMINAL_STATES = new Set<ActionOperationStateV1>(['succeeded', 'failed', 'cancelled']);

function retainsReturnedRecoveryResult(actionId: string): boolean {
  return isDeploymentTargetLinkActionIdV1(actionId) || actionId === MACHINE_REACHABILITY_CONFIGURE_ACTION_ID_V1;
}

type CreateActionOperationInput = Readonly<{
  operationId: string;
  actionId: string;
  actor?: ActionOperationSnapshotV1['actor'];
  originRunId?: string;
  scope: ActionOperationScope;
  title: string;
  requestId?: string;
  cancellation: ActionOperationSnapshotV1['cancellation'];
  domainRef?: ActionOperationSnapshotV1['domainRef'];
  inputIdentity: string;
  preparedInput?: string;
  deploymentChildIdentity?: string;
  deploymentTokenOrigin?: DeploymentTokenOperationOrigin;
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  /** Existing admitted root, retained in host memory only for terminal publication. */
  requesterOperationAuthorization?: ExternalActionExecutionAuthorizationV1;
}>;

type ListActionOperationsInput = ActionOperationQueryScope & Readonly<{
  states?: readonly ActionOperationStateV1[];
  cursor?: string;
  requestIdentity?: ActionOperationListV2Request['requestIdentity'];
  actorAccountId?: ActionOperationListV2Request['actorAccountId'];
  createdAtFromMs?: ActionOperationListV2Request['createdAtFromMs'];
  createdAtToMs?: ActionOperationListV2Request['createdAtToMs'];
  /** Safe native projection; callers cannot manufacture outcomes from history. */
  machineOutcomes?: true;
}>;

function isTerminal(snapshot: ActionOperationSnapshotV1): boolean {
  return TERMINAL_STATES.has(snapshot.state);
}

const PASSIVE_MANAGED_INTENT_PHASES: ReadonlySet<string> = new Set([
  'managed.intent.waiting-idle', 'managed.intent.waiting-deadline', 'managed.intent.busy', 'managed.intent.activity-unknown',
]);

function materialCategory(snapshot: ActionOperationSnapshotV1): LiveWorkCategoryV1 | null {
  if (snapshot.domainRef?.kind === 'projectCommand') {
    return snapshot.domainRef.purpose === 'setup' || snapshot.domainRef.purpose === 'teardown' ? 'setup' : 'finite';
  }
  if (snapshot.domainRef?.kind === 'handoff' || snapshot.actionId.startsWith('session.handoff')) return 'handoff';
  if (snapshot.actionId.startsWith('workspace.sync.')) return 'sync';
  if (snapshot.actionId === 'daemon.filesystem.upload' || snapshot.actionId === 'daemon.filesystem.download') return 'transfer';
  if (snapshot.actionId === 'projects.script.run' || snapshot.actionId === 'projects.compute.exec') return 'finite';
  if (snapshot.actionId === 'machines.managed.power.set' || snapshot.actionId === 'machines.managed.delete') return 'finite';
  if (snapshot.actionId === 'projects.prepare' || snapshot.actionId === 'session.spawn_new' || snapshot.actionId === 'session.fork'
    || snapshot.actionId === 'machines.managed.acquire' || snapshot.domainRef?.kind === 'systemTask') return 'setup';
  if (snapshot.actionId === 'projects.service.relocate' || snapshot.actionId === 'localServices.launcher.start') return 'service';
  return null;
}

function inScope(snapshot: ActionOperationSnapshotV1, scope: ActionOperationQueryScope): boolean {
  return snapshot.scope.accountId === scope.accountId
    && snapshot.scope.machineId === scope.machineId
    && (scope.sessionId === undefined || snapshot.scope.sessionId === scope.sessionId);
}

function freezeSnapshot(snapshot: ActionOperationSnapshotV1): ActionOperationSnapshotV1 {
  return Object.freeze({
    ...snapshot,
    scope: Object.freeze({ ...snapshot.scope }),
    ...(snapshot.progress ? { progress: Object.freeze({ ...snapshot.progress }) } : {}),
    ...(snapshot.error ? { error: Object.freeze({ ...snapshot.error }) } : {}),
    ...(snapshot.domainRef ? { domainRef: Object.freeze({ ...snapshot.domainRef }) } : {}),
    ...(snapshot.observation ? { observation: Object.freeze({ ...snapshot.observation }) } : {}),
    ...(snapshot.setupReview ? { setupReview: Object.freeze({ ...snapshot.setupReview }) } : {}),
  });
}

export function createActionOperationStore(options?: Readonly<{
  runtimeId?: string;
  now?: () => number;
  settledRetentionLimit?: number;
  settledRetentionMs?: number;
  onSnapshot?: (snapshot: ActionOperationSnapshotV1) => void;
  onBackupOutcome?: (outcome: BackupOutcomeEventV1, scope: ActionOperationScope,
    authorization?: ExternalActionExecutionAuthorizationV1) => void;
  onInstalledBackupOutcome?: (outcome: InstalledBackupOutcomeEventV1,
    owner: Readonly<{ environmentOwnerAccountId: string }>, scope: ActionOperationScope) => void;
  /** Undefined is an in-memory host; null means the installed host could not open its receipts. */
  projectOpenReceiptPersistence?: ProjectOpenReceiptPersistence | null;
}>) {
  const now = options?.now ?? Date.now;
  // Wall-clock corrections cannot reverse the schema-ordered lifecycle facts.
  const lifecycleTime = (current: ActionOperationSnapshotV1): number =>
    Math.max(current.startedAt ?? current.createdAt, now());
  const settledRetentionLimit = options?.settledRetentionLimit ?? SETTLED_RETENTION_LIMIT;
  const settledRetentionMs = options?.settledRetentionMs ?? SETTLED_RETENTION_MS;
  const snapshots = new Map<string, ActionOperationSnapshotV1>();
  const projectOpenReceiptPersistence = options?.projectOpenReceiptPersistence;
  const assertReceiptHistoryReadable = (): void => {
    if (projectOpenReceiptPersistence === null) {
      throw new RpcError('Action operation receipt storage is unavailable on this Machine', 'action_operation_unavailable');
    }
  };
  const invocationMetadata = new Map<string, RetainedInvocationInput & Readonly<{ deploymentChildIdentity?: string;
    deploymentTokenOrigin?: DeploymentTokenOperationOrigin; requesterWorkAttributionV1?: RequesterWorkAttributionV1;
    backupInput?: DeploymentBackupOperation['input']; backupTargetKey?: string; retainedTeardown?: RetainedTeardownExecution;
    requesterOperationAuthorization?: ExternalActionExecutionAuthorizationV1;
    environmentOwnerAccountId?: string;
    creationContinuationResult?: ManagedCreationContinuationResult;
    setupRestartResult?: RetainedProjectOpenReceipt['setupRestartResult'];
    setupRestartRuntimeId?: string;
    setupRestartJournalAccess?: RetainedProjectOpenReceipt['setupRestartJournalAccess']; setupRunId?: string }>>();
  const recoveredSetupRestarts = new Set<string>();
  /** Settled operations whose domain owner has left: no owner knows them any more, so they stay under this store's own retention. */
  const releasedByOwner = new Set<string>();
  // Derived from this owner's authored invocation input; imported history cannot
  // manufacture backup or restore evidence. No separate persisted receipt ledger.
  const backupOperationIds = new Map<string, Set<string>>();
  const unindexBackup = (operationId: string): void => {
    const key = invocationMetadata.get(operationId)?.backupTargetKey;
    if (key === undefined) return;
    const ids = backupOperationIds.get(key);
    ids?.delete(operationId);
    if (ids?.size === 0) backupOperationIds.delete(key);
  };
  const removeSnapshot = (operationId: string): void => {
    const kind = resolveActionOperationReceiptKind(snapshots.get(operationId)?.actionId, invocationMetadata.get(operationId));
    if (kind) projectOpenReceiptPersistence?.remove(operationId, kind);
    recoveredSetupRestarts.delete(operationId);
    releasedByOwner.delete(operationId);
    unindexBackup(operationId);
    snapshots.delete(operationId);
    invocationMetadata.delete(operationId);
  };
  const retainInvocation = (snapshot: ActionOperationSnapshotV1,
    metadata: NonNullable<ReturnType<typeof invocationMetadata.get>>): void => {
    unindexBackup(snapshot.operationId);
    const backupInput = readBackupInput(snapshot.actionId, metadata);
    const key = backupInput ? backupTargetKey(snapshot.scope, backupInput) : undefined;
    invocationMetadata.set(snapshot.operationId, { ...metadata, backupInput, backupTargetKey: key });
    if (key !== undefined) {
      const ids = backupOperationIds.get(key) ?? new Set<string>();
      ids.add(snapshot.operationId);
      backupOperationIds.set(key, ids);
    }
  };
  const subscribers = new Set<LiveWorkListenerV1>();
  const projectLiveWork = (snapshot: ActionOperationSnapshotV1): LiveWorkItemV1 | null => {
    // Passive intent waits have no native custody until their owner advances phase. Waiting for this computer's
    // work to end is one of them: counted as work, a computer's own sleep timer would wait for itself.
    if ((snapshot.actionId === 'machines.managed.power.set' || snapshot.actionId === 'machines.managed.delete')
      && !isTerminal(snapshot) && !snapshot.observation && snapshot.progress?.kind === 'phase'
      && PASSIVE_MANAGED_INTENT_PHASES.has(snapshot.progress.phase)) return null;
    // Nothing runs while a change waits for a person's review; going on clears the observation first.
    if (snapshot.observation?.kind === 'review_required') return null;
    const category = materialCategory(snapshot);
    return {
      category: category ?? 'setup',
      ownerRef: snapshot.operationId,
      actionOperationId: snapshot.operationId,
      attribution: invocationMetadata.get(snapshot.operationId)?.requesterWorkAttributionV1 ?? { kind: 'unknown' },
      state: isTerminal(snapshot) ? 'settled' : snapshot.observation || category === null ? 'unknown' : 'active',
      ...(snapshot.domainRef?.kind === 'projectCommand' && snapshot.domainRef.terminalId
        ? { associatedTerminal: snapshot.domainRef.terminalId } : {}),
    };
  };
  const notifySubscribers = (change?: 'observation'): void => {
    for (const subscriber of subscribers) {
      try { subscriber(change); } catch { /* Observation cannot change execution custody. */ }
    }
  };

  const projectBackupOutcome = (snapshot: ActionOperationSnapshotV1): BackupOutcomeEventV1 | null => {
    const backup = invocationMetadata.get(snapshot.operationId)?.backupInput;
    if (snapshot.actionId !== DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 || !backup
      || snapshot.state !== 'succeeded' && snapshot.state !== 'failed' || snapshot.settledAt === undefined) return null;
    return { kind: 'backup', serverId: backup.serverId, machineId: snapshot.scope.machineId,
      environmentId: backup.environmentId, operationId: snapshot.operationId, state: snapshot.state,
      ...(snapshot.originRunId ? { originRunId: snapshot.originRunId } : {}),
      occurredAt: snapshot.settledAt, errorCode: snapshot.error?.errorCode ?? null };
  };

  const readSafeStep = (result: unknown): string | undefined => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return undefined;
    if ('step' in result && typeof result.step === 'string' && result.step.length > 0) return result.step;
    if ('steps' in result && Array.isArray(result.steps)) {
      for (let index = result.steps.length - 1; index >= 0; index -= 1) {
        const parsed = DeploymentRestoreStepV1Schema.safeParse(result.steps[index]);
        if (parsed.success && (parsed.data.status === 'failed' || parsed.data.status === 'running')) {
          return parsed.data.id;
        }
      }
    }
    return undefined;
  };

  const projectInstalledBackupOutcome = (snapshot: ActionOperationSnapshotV1): InstalledBackupOutcomeEventV1 | null => {
    const backup = invocationMetadata.get(snapshot.operationId)?.backupInput;
    if (!backup || !isTerminal(snapshot) || snapshot.settledAt === undefined) return null;
    const errorCode = snapshot.error?.errorCode;
    const step = readSafeStep(snapshot.result);
    const terminalStatus = (succeededStatus: InstalledBackupOutcomeSlotV1['status']): InstalledBackupOutcomeSlotV1['status'] => {
      if (snapshot.state === 'succeeded') return succeededStatus;
      if (snapshot.state === 'cancelled') return 'cancelled';
      return isActionOutcomeUnknownErrorCodeV1(errorCode) ? 'unknown' : 'failed';
    };

    if (snapshot.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 && 'configRevision' in backup) {
      const receipt = snapshot.state === 'succeeded' ? DeploymentBackupRunReceiptSchema.safeParse(snapshot.result) : null;
      const validReceipt = Boolean(receipt?.success && receipt.data.operationId === snapshot.operationId);
      return {
        serverId: backup.serverId,
        environmentId: backup.environmentId,
        slot: 'run',
        outcome: {
          operationId: snapshot.operationId,
          completedAt: snapshot.settledAt,
          status: terminalStatus(validReceipt ? 'succeeded' : 'unknown'),
          configRevision: backup.configRevision,
          ...(errorCode ? { code: errorCode } : {}),
          ...(step ? { step } : {}),
        },
      };
    }

    if (snapshot.actionId === DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1 && 'configRevision' in backup && 'level' in backup) {
      const receipt = snapshot.state === 'succeeded' ? DeploymentBackupVerifyReceiptSchema.safeParse(snapshot.result) : null;
      const validReceipt = Boolean(receipt?.success && receipt.data.verified === true
        && receipt.data.operationId === snapshot.operationId
        && receipt.data.configRevision === backup.configRevision);
      return {
        serverId: backup.serverId,
        environmentId: backup.environmentId,
        slot: 'verify',
        outcome: {
          operationId: snapshot.operationId,
          completedAt: snapshot.settledAt,
          status: terminalStatus(validReceipt ? 'succeeded' : 'unknown'),
          configRevision: backup.configRevision,
          level: backup.level,
          ...(errorCode ? { code: errorCode } : {}),
          ...(step ? { step } : {}),
        },
      };
    }

    if (snapshot.actionId === DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1 && 'configRevision' in backup) {
      const receipt = snapshot.state === 'succeeded' ? DeploymentBackupPruneResultV1Schema.safeParse(snapshot.result) : null;
      const validReceipt = Boolean(receipt?.success && receipt.data.environmentId === backup.environmentId
        && receipt.data.configRevision === backup.configRevision);
      return {
        serverId: backup.serverId,
        environmentId: backup.environmentId,
        slot: 'prune',
        outcome: {
          operationId: snapshot.operationId,
          completedAt: snapshot.settledAt,
          status: terminalStatus(validReceipt ? 'succeeded' : 'unknown'),
          configRevision: backup.configRevision,
          ...(errorCode ? { code: errorCode } : {}),
          ...(step ? { step } : {}),
        },
      };
    }

    if (snapshot.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 && 'mode' in backup) {
      if (backup.mode === 'prepare') return null;
      const receipt = snapshot.state === 'succeeded' ? DeploymentBackupRestoreResultV1Schema.safeParse(snapshot.result) : null;
      const restoreResult = receipt?.success ? receipt.data : undefined;
      if (restoreResult?.kind === 'prepared') return null;
      const status: InstalledBackupOutcomeSlotV1['status'] = snapshot.state === 'succeeded'
        ? restoreResult?.kind === 'restored' && restoreResult.verified === true
          ? 'succeeded'
          : !restoreResult || restoreResult.kind === 'outcome_unknown'
            ? 'unknown'
            : 'failed'
        : terminalStatus('failed');
      const restoreCode = errorCode
        ?? (restoreResult?.kind === 'restored' && restoreResult.verified === false ? restoreResult.integrity.reason : undefined);
      return {
        serverId: backup.serverId,
        environmentId: backup.environmentId,
        slot: 'restore',
        outcome: {
          operationId: snapshot.operationId,
          completedAt: snapshot.settledAt,
          status,
          expectedRevision: backup.expectedRevision,
          ...(restoreResult ? { restoreResultKind: restoreResult.kind, verified: restoreResult.verified } : {}),
          ...(restoreCode ? { code: restoreCode } : {}),
          ...(step ? { step } : {}),
        },
      };
    }

    return null;
  };

  const emitBackupOutcome = (snapshot: ActionOperationSnapshotV1, previous?: ActionOperationSnapshotV1): void => {
    if (!previous || isTerminal(previous)) return;
    const outcome = projectBackupOutcome(snapshot);
    if (outcome) {
      const metadata = invocationMetadata.get(snapshot.operationId);
      const authorization = metadata?.requesterOperationAuthorization;
      if (metadata && authorization) {
        const { requesterOperationAuthorization: _authorization, ...settledMetadata } = metadata;
        invocationMetadata.set(snapshot.operationId, settledMetadata);
      }
      try { options?.onBackupOutcome?.(outcome, snapshot.scope, authorization); }
      catch { /* Observation cannot change the retained backup result. */ }
    }
    const installedOutcome = projectInstalledBackupOutcome(snapshot);
    const environmentOwnerAccountId = invocationMetadata.get(snapshot.operationId)?.environmentOwnerAccountId;
    if (installedOutcome && environmentOwnerAccountId) {
      try { options?.onInstalledBackupOutcome?.(installedOutcome, { environmentOwnerAccountId }, snapshot.scope); }
      catch { /* Observation cannot change the retained backup result. */ }
    }
  };

  const settleLostOperation = (prior: ActionOperationSnapshotV1,
    message = 'The Machine restarted before the Action operation settled', setupRunId?: string): ActionOperationSnapshotV1 => {
    const { observation: _observation, setupReview: _review, result, ...remaining } = prior;
    const settledAt = lifecycleTime(prior);
    const setupOperation = setupRunId === undefined ? undefined : { operationId: prior.operationId, runId: setupRunId };
    return freezeSnapshot(ActionOperationSnapshotV1Schema.parse({
      ...remaining,
      // Returned resource and recovery facts remain useful after the coordinator is lost.
      ...(setupOperation ? { result: setupOperation }
        : retainsReturnedRecoveryResult(prior.actionId) && result !== undefined ? { result } : {}),
      revision: prior.revision + 1, state: 'failed', cancellation: 'unsupported',
      startedAt: prior.startedAt ?? settledAt, settledAt,
      error: { errorCode: 'action_outcome_unknown', error: message, effectAttempted: true,
        ...(prior.error?.failureCause ? { failureCause: prior.error.failureCause } : {}) },
    }));
  };

  const notify = (snapshot: ActionOperationSnapshotV1, previous?: ActionOperationSnapshotV1, recordSetupRunBinding = false): void => {
    const metadata = invocationMetadata.get(snapshot.operationId);
    // Recovery needs admission, returned resource facts and terminal settlement, not each progress revision.
    const transientProgressOnly = !isTerminal(snapshot) && (metadata?.setupRunId !== undefined
      ? !recordSetupRunBinding : previous !== undefined && (isDeploymentBackupEvidenceActionIdV1(snapshot.actionId)
        || retainsReturnedRecoveryResult(snapshot.actionId) && isDeepStrictEqual(snapshot.result, previous.result)));
    let persistenceError: ProjectOpenReceiptPersistenceError | undefined;
    if (!transientProgressOnly && metadata && projectOpenReceiptPersistence !== undefined
      && resolveActionOperationReceiptKind(snapshot.actionId, metadata)) {
      const refusePersistence = (phase: ProjectOpenReceiptPersistenceError['storagePhase']): void => {
        const effectAttempted = snapshot.state !== 'accepted' && previous?.state !== 'accepted';
        if (!effectAttempted) removeSnapshot(snapshot.operationId);
        const setupRunId = metadata.setupRunId;
        if (!effectAttempted || setupRunId === undefined) throw new ProjectOpenReceiptPersistenceError(phase, effectAttempted);
        persistenceError = new ProjectOpenReceiptPersistenceError(phase, true, { operationId: snapshot.operationId, runId: setupRunId });
        // Keep and publish the admitted identity even when the disk failed.
        // A replacement can still open the last successful pending write.
        snapshot = settleLostOperation(snapshot, persistenceError.message, setupRunId);
        snapshots.set(snapshot.operationId, snapshot);
      };
      if (projectOpenReceiptPersistence === null) refusePersistence('open');
      else try {
        projectOpenReceiptPersistence.save({ version: 1, snapshot, inputIdentity: metadata.inputIdentity,
          ...(metadata.preparedInput !== undefined ? { preparedInput: metadata.preparedInput } : {}),
          ...(metadata.setupRestartResult ? { setupRestartResult: metadata.setupRestartResult } : {}),
          ...(!isTerminal(snapshot) && metadata.setupRestartRuntimeId !== undefined
            ? { setupRestartRuntimeId: metadata.setupRestartRuntimeId } : {}),
          ...(metadata.setupRestartJournalAccess ? { setupRestartJournalAccess: metadata.setupRestartJournalAccess } : {}),
          ...(metadata.setupRunId !== undefined ? { setupRunId: metadata.setupRunId } : {}),
          ...(metadata.deploymentChildIdentity ? { deploymentChildIdentity: metadata.deploymentChildIdentity } : {}),
          ...(metadata.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: metadata.requesterWorkAttributionV1 } : {}) });
      } catch {
        refusePersistence('write');
      }
    }
    const before = previous ? projectLiveWork(previous) : null;
    const after = projectLiveWork(snapshot);
    const settled = (item: LiveWorkItemV1 | null) => item === null || item.state === 'settled';
    // Snapshot revisions and progress are not work edges. Still notify ordinary
    // observers, and let facts readers observe a changed settled receipt.
    const change = isDeepStrictEqual(before, after) || (settled(before) && settled(after)) ? 'observation' : undefined;
    try {
      if (!invocationMetadata.get(snapshot.operationId)?.deploymentChildIdentity) options?.onSnapshot?.(snapshot);
    } catch {
      // Push is a recoverable projection. It must never change the historical
      // Action result; connection-time list reconciliation repairs a miss.
    }
    emitBackupOutcome(snapshot, previous);
    notifySubscribers(change);
    if (persistenceError) {
      prune();
      throw persistenceError;
    }
  };

  // Native creation identity and backup recovery evidence cannot be reconstructed
  // from activity history after expiry: retain them across history pruning.
  const retainsRecoveryEvidence = (snapshot: ActionOperationSnapshotV1): boolean =>
    (snapshot.state === 'succeeded' && isDeploymentBackupEvidenceActionIdV1(snapshot.actionId)
      && invocationMetadata.get(snapshot.operationId)?.backupInput !== undefined)
    || (isDeploymentTargetLinkActionIdV1(snapshot.actionId) && snapshot.domainRef?.kind === 'deploymentTargetLink'
      && snapshot.domainRef.purpose === 'create'
      && (isActionOutcomeUnknownErrorCodeV1(snapshot.error?.errorCode)
        || DeploymentTargetLinkProvisionedResultV1Schema.safeParse(snapshot.result).success));

  const prune = (): void => {
    const cutoff = now() - settledRetentionMs;
    const retainedSettled = [...snapshots.values()]
      .filter(snapshot => isTerminal(snapshot) && !retainsRecoveryEvidence(snapshot))
      .sort((left, right) => (right.settledAt ?? 0) - (left.settledAt ?? 0));
    const retainedIds = new Set(
      retainedSettled
        .filter((snapshot) => (snapshot.settledAt ?? 0) >= cutoff)
        .slice(0, settledRetentionLimit)
        .map((snapshot) => snapshot.operationId),
    );
    let removed = false;
    for (const snapshot of retainedSettled) {
      if (!retainedIds.has(snapshot.operationId)) {
        removeSnapshot(snapshot.operationId);
        removed = true;
      }
    }
    if (removed) notifySubscribers('observation');
  };

  const findByRequestIdentity = (
    scope: ActionOperationQueryScope,
    actionId: string,
    requestId: string,
  ): ActionOperationSnapshotV1 | null => {
    // Explicit retryable creation attempts retain earlier terminal receipts.
    // Join or replay the newest receipt for that unchanged logical request.
    return [...snapshots.values()].reverse().find((snapshot) => (
      inScope(snapshot, scope)
      && snapshot.actionId === actionId
      && snapshot.requestId === requestId
    )) ?? null;
  };

  const mutate = (
    operationId: string,
    update: (current: ActionOperationSnapshotV1) => ActionOperationSnapshotV1,
    recordSetupRunBinding = false,
  ): ActionOperationSnapshotV1 | null => {
    const current = snapshots.get(operationId);
    if (!current) return null;
    if (isTerminal(current)) return current;
    const updated = update(current);
    if (updated === current) return current;
    const next = freezeSnapshot(updated);
    snapshots.set(operationId, next);
    try { notify(next, current, recordSetupRunBinding); }
    catch (error) {
      // A failed durable handoff cannot publish memory-only Setup success.
      if (invocationMetadata.get(operationId)?.setupRestartResult) snapshots.set(operationId, current);
      throw error;
    }
    if (isTerminal(next)) prune();
    return next;
  };

  // A coordinator cannot resume after host loss. Keep the exact settled
  // result, or settle its lost coordinator as typed uncertainty, never replay it.
  for (const receipt of projectOpenReceiptPersistence?.retained ?? []) {
    const prior = receipt.snapshot;
    const pendingSetupRestart = receipt.setupRestartResult !== undefined && !isTerminal(prior);
    const snapshot = isTerminal(prior) || pendingSetupRestart ? freezeSnapshot(prior)
      // The Run address is retained. The original requester's Home transport is process-local.
      : settleLostOperation(prior, undefined, receipt.setupRunId);
    snapshots.set(snapshot.operationId, snapshot);
    retainInvocation(snapshot, { inputIdentity: receipt.inputIdentity,
      ...(receipt.setupRestartResult ? { setupRestartResult: receipt.setupRestartResult } : {}),
      ...(pendingSetupRestart && receipt.setupRestartRuntimeId !== undefined
        ? { setupRestartRuntimeId: receipt.setupRestartRuntimeId } : {}),
      ...(receipt.setupRestartJournalAccess ? { setupRestartJournalAccess: receipt.setupRestartJournalAccess } : {}),
      ...(receipt.setupRunId !== undefined ? { setupRunId: receipt.setupRunId } : {}),
      ...(receipt.preparedInput !== undefined ? { preparedInput: receipt.preparedInput } : {}),
      ...(receipt.deploymentChildIdentity ? { deploymentChildIdentity: receipt.deploymentChildIdentity } : {}),
      ...(receipt.requesterWorkAttributionV1 ? { requesterWorkAttributionV1: receipt.requesterWorkAttributionV1 } : {}) });
    if (pendingSetupRestart) recoveredSetupRestarts.add(snapshot.operationId);
    else if (!isTerminal(prior)) {
      try {
        projectOpenReceiptPersistence?.save({ ...receipt, snapshot });
        emitBackupOutcome(snapshot, prior);
      }
      catch { logger.warn('Could not retain the restarted Action outcome; new recovery operations require a successful receipt write'); }
    }
  }
  prune();

  const store = {
    retainCombinedSetupRun(operationId: string, runId: string): void {
      const metadata = invocationMetadata.get(operationId);
      if (!metadata || metadata.setupRunId !== undefined) return;
      invocationMetadata.set(operationId, { ...metadata, setupRunId: runId });
      mutate(operationId, current => {
        const { observation: _observation, error: _error, ...running } = current;
        return { ...running, revision: current.revision + 1, result: { operationId, runId } };
      }, true);
    },

    settleCombinedSetupRun(run: Pick<WorkflowRunSummaryV1, 'id' | 'ownerAccountId' | 'machineId' | 'state' | 'errorCode'>): void {
      const error = run.state === 'failed' && run.errorCode
        ? { errorCode: run.errorCode, error: run.errorCode, effectAttempted: true } : undefined;
      const { machineId } = run;
      if (machineId === null || run.state !== 'succeeded' && !error) return;
      for (const [operationId, metadata] of invocationMetadata) {
        if (metadata.setupRunId !== run.id) continue;
        const current = snapshots.get(operationId);
        if (!current || !inScope(current, { accountId: run.ownerAccountId, machineId })
          || current.state !== 'failed' || current.error?.errorCode !== 'action_outcome_unknown') continue;
        store.project({
          ...current,
          revision: current.revision + 1,
          settledAt: lifecycleTime(current),
          state: error ? 'failed' : 'succeeded',
          error,
        });
      }
    },

    canRetainSetupRestart: projectOpenReceiptPersistence != null,
    retainSetupRestart(operationId: string, result: unknown, setupRestartJournalAccess?: RetainedProjectOpenReceipt['setupRestartJournalAccess']): void {
      const current = snapshots.get(operationId);
      const metadata = invocationMetadata.get(operationId);
      const setupRestartResult = MachineSetupApplyResultV1Schema.parse(result);
      if (!projectOpenReceiptPersistence || current?.state !== 'running' || !isSetupUserServiceRestartAction(current.actionId)
        || !metadata || setupRestartResult.operationId !== operationId) throw new Error('action_operation_unavailable');
      invocationMetadata.set(operationId, { ...metadata, setupRestartResult, setupRestartJournalAccess,
        ...(options?.runtimeId !== undefined ? { setupRestartRuntimeId: options.runtimeId } : {}) });
      try {
        mutate(operationId, snapshot => ({ ...snapshot, revision: snapshot.revision + 1, cancellation: 'unsupported' }));
      } catch (error) {
        invocationMetadata.set(operationId, metadata);
        throw error;
      }
    },
    isRecoveringSetupRestart: (operationId: string): boolean => recoveredSetupRestarts.has(operationId),
    hasRecoveredSetupRestarts: (): boolean => recoveredSetupRestarts.size > 0,
    hasRecoveredSetupJournalProof: (): boolean => [...recoveredSetupRestarts].some(operationId =>
      invocationMetadata.get(operationId)?.setupRestartJournalAccess !== undefined),
    settleRecoveredSetupRestarts(groupsRefreshed: boolean, journalAccess?: import('@happier-dev/cli-common/machineSetup').NativeJournalAccess): void {
      for (const operationId of recoveredSetupRestarts) {
        const metadata = invocationMetadata.get(operationId);
        const result = metadata?.setupRestartResult;
        if (groupsRefreshed && metadata?.setupRestartJournalAccess && metadata.setupRestartJournalAccess !== journalAccess) {
          store.fail(operationId, { errorCode: 'journal_access_unconfirmed', effectAttempted: true,
            error: 'The restarted Machine could not confirm the expected system journal access' });
        } else if (groupsRefreshed && result) store.succeed(operationId, result);
        else store.fail(operationId, { errorCode: 'action_outcome_unknown', effectAttempted: true,
          error: 'The restarted Machine could not confirm refreshed user service credentials' });
        recoveredSetupRestarts.delete(operationId);
      }
    },
    /** Private daemon read of this owner's real custody, independent of the public Account projection. */
    readLiveWork(): Omit<LiveWorkInventoryV1, 'idleSince'> {
      const items = [...snapshots.values()].flatMap(snapshot => {
        const item = projectLiveWork(snapshot);
        return item ? [item] : [];
      });
      return { items, coverage: 'complete' };
    },
    /** Host observers re-read through get(scope, id), preserving the canonical scope decision. */
    subscribe(listener: LiveWorkListenerV1): () => void {
      subscribers.add(listener);
      return () => { subscribers.delete(listener); };
    },
    project(input: ActionOperationSnapshotV1): void {
      const incoming = ActionOperationSnapshotV1Schema.parse(input);
      const current = snapshots.get(incoming.operationId);
      if (current && !canAdvanceActionOperationSnapshotV1(current, incoming)) return;
      const snapshot = freezeSnapshot(incoming);
      snapshots.set(snapshot.operationId, snapshot);
      prune();
      // Domain reads can include durable history beyond host retention. Do not
      // publish a receipt that was discarded here and will be read again next time.
      if (snapshots.get(snapshot.operationId) === snapshot) notify(snapshot, current);
    },

    /** An owner leaves: how its operations ended stays readable, and nothing live is held. */
    releaseSettledOwnerProjections(operationIds: Iterable<string>): void {
      for (const id of operationIds) {
        const snapshot = snapshots.get(id);
        if (snapshot && isTerminal(snapshot)) releasedByOwner.add(id);
      }
    },

    removeOwnerProjections(actionIds: readonly string[], scope?: ActionOperationQueryScope, operationId?: string): void {
      let removed = false;
      let removedWork = false;
      for (const snapshot of snapshots.values()) {
        if (actionIds.includes(snapshot.actionId) && !releasedByOwner.has(snapshot.operationId) && (!scope || inScope(snapshot, scope))
          && (operationId === undefined || snapshot.operationId === operationId)) {
          const work = projectLiveWork(snapshot);
          removedWork ||= work !== null && work.state !== 'settled';
          removeSnapshot(snapshot.operationId);
          removed = true;
        }
      }
      if (removed) notifySubscribers(removedWork ? undefined : 'observation');
    },

    reconcileOwner(scope: ActionOperationQueryScope, actionIds: readonly string[], incoming: readonly ActionOperationSnapshotV1[]): void {
      let removed = false;
      let removedWork = false;
      const retainedIds = new Set(incoming.map((snapshot) => snapshot.operationId));
      for (const snapshot of snapshots.values()) {
        if (inScope(snapshot, scope) && actionIds.includes(snapshot.actionId) && !retainedIds.has(snapshot.operationId)
          && !releasedByOwner.has(snapshot.operationId)) {
          const work = projectLiveWork(snapshot);
          removedWork ||= work !== null && work.state !== 'settled';
          removeSnapshot(snapshot.operationId);
          removed = true;
        }
      }
      if (removed) notifySubscribers(removedWork ? undefined : 'observation');
    },

    /** Host-private installed work facts, including preparation before a terminal exists. */
    readActiveProjectCommands(): readonly Extract<ActionOperationDomainRefV1, { kind: 'projectCommand' }>[] {
      return [...snapshots.values()].flatMap(snapshot => !isTerminal(snapshot) && snapshot.domainRef?.kind === 'projectCommand'
        ? [snapshot.domainRef] : []);
    },

    create(input: CreateActionOperationInput): ActionOperationSnapshotV1 {
      if (snapshots.has(input.operationId)) {
        throw new Error(`Duplicate action operation id: ${input.operationId}`);
      }
      const attribution = input.requesterWorkAttributionV1
        ? Object.freeze(RequesterWorkAttributionV1Schema.parse(input.requesterWorkAttributionV1)) : undefined;
      if (attribution && (attribution.accountId !== input.scope.accountId || attribution.machineId !== input.scope.machineId)) {
        throw new Error('action_operation_attribution_scope_mismatch');
      }
      const snapshot = freezeSnapshot({
        version: 1,
        operationId: input.operationId,
        revision: 1,
        actionId: input.actionId,
        ...(input.actor !== undefined ? { actor: input.actor } : {}),
        ...(input.originRunId !== undefined ? { originRunId: input.originRunId } : {}),
        state: 'accepted',
        scope: input.scope,
        title: input.title,
        ...(input.requestId ? { requestId: input.requestId } : {}),
        createdAt: now(),
        cancellation: input.cancellation,
        ...(input.domainRef ? { domainRef: input.domainRef } : {}),
      });
      const authorization = input.requesterOperationAuthorization;
      const authorizationMatchesInvocation = Boolean(authorization
        && authorization.binding.accountId === input.scope.accountId
        && authorization.binding.machineId === input.scope.machineId
        && authorization.binding.requestId === input.requestId);
      const publicationAuthorization = input.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 && authorizationMatchesInvocation
        ? authorization : undefined;
      const environmentOwnerAccountId = isDeploymentBackupEvidenceActionIdV1(input.actionId) && authorizationMatchesInvocation
        ? authorization?.binding.deploymentEnvironmentOwnerAccountId : undefined;
      snapshots.set(input.operationId, snapshot);
      retainInvocation(snapshot, { inputIdentity: input.inputIdentity,
        ...(input.preparedInput !== undefined ? { preparedInput: input.preparedInput } : {}),
        ...(publicationAuthorization ? { requesterOperationAuthorization: publicationAuthorization } : {}),
        ...(environmentOwnerAccountId ? { environmentOwnerAccountId } : {}),
        ...(input.deploymentChildIdentity ? { deploymentChildIdentity: input.deploymentChildIdentity } : {}),
        ...(input.deploymentTokenOrigin ? { deploymentTokenOrigin: Object.freeze({ ...input.deploymentTokenOrigin }) } : {}),
        ...(attribution ? { requesterWorkAttributionV1: attribution } : {}) });
      notify(snapshot);
      prune();
      return snapshot;
    },

    /** Only the canonical declared terminal re-entry may reopen the same operation. */
    reenter(operationId: string): ActionOperationSnapshotV1 | null {
      const current = snapshots.get(operationId);
      if (!current || !canResumeDeploymentTeardownOperationV1(current)) return current ?? null;
      const { settledAt: _settled, error: _error, result: _result, observation: _observation, ...retained } = current;
      const next = freezeSnapshot({ ...retained, state: 'running', revision: current.revision + 1,
        startedAt: current.startedAt ?? lifecycleTime(current) });
      snapshots.set(operationId, next);
      notify(next, current);
      return next;
    },

    retainTeardownExecution(scope: ActionOperationQueryScope, operationId: string, execution: RetainedTeardownExecution): void {
      const snapshot = snapshots.get(operationId), metadata = invocationMetadata.get(operationId);
      if (snapshot && inScope(snapshot, scope) && snapshot.actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1
        && metadata && !metadata.retainedTeardown) retainInvocation(snapshot, { ...metadata, retainedTeardown: execution });
    },
    retainCreationContinuationResult(scope: ActionOperationQueryScope, operationId: string, result: ManagedCreationContinuationResult): void {
      const snapshot = snapshots.get(operationId), metadata = invocationMetadata.get(operationId);
      if (snapshot && inScope(snapshot, scope) && snapshot.actionId === MANAGED_ACQUIRE_ACTION_ID_V1 && metadata) {
        retainInvocation(snapshot, { ...metadata, creationContinuationResult: result });
      }
    },
    readCreationContinuationResult(scope: ActionOperationQueryScope, operationId: string): ManagedCreationContinuationResult | undefined {
      const snapshot = snapshots.get(operationId);
      return snapshot && inScope(snapshot, scope) && snapshot.actionId === MANAGED_ACQUIRE_ACTION_ID_V1
        ? invocationMetadata.get(operationId)?.creationContinuationResult : undefined;
    },
    readRetainedTeardownExecution(scope: ActionOperationQueryScope, operationId: string): RetainedTeardownExecution | undefined {
      const snapshot = snapshots.get(operationId);
      return snapshot && inScope(snapshot, scope) && snapshot.actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1
        && snapshot.domainRef?.kind === 'deployment' ? invocationMetadata.get(operationId)?.retainedTeardown : undefined;
    },

    markRunning(operationId: string): ActionOperationSnapshotV1 | null {
      return mutate(operationId, (current) => current.state === 'running' ? current : ({
        ...current,
        revision: current.revision + 1,
        state: 'running',
        startedAt: current.startedAt ?? lifecycleTime(current),
      }));
    },

    hasMatchingDeploymentChildIdentity(operationId: string, identity: string | undefined): boolean {
      return invocationMetadata.get(operationId)?.deploymentChildIdentity === identity;
    },

    hasMatchingDeploymentTokenOrigin(operationId: string, origin: DeploymentTokenOperationOrigin | undefined): boolean {
      return isDeepStrictEqual(invocationMetadata.get(operationId)?.deploymentTokenOrigin, origin);
    },

    /** The running owner's prepared operand; the admitted intent identity is unchanged. */
    updateRequesterOperationAuthorization(operationId: string, authorization: ExternalActionExecutionAuthorizationV1): void {
      const metadata = invocationMetadata.get(operationId);
      // Creation already bound this private facet to the admitted backup invocation.
      // Operation retention changes its lifetime, never its signed identity.
      if (metadata?.requesterOperationAuthorization) invocationMetadata.set(operationId,
        { ...metadata, requesterOperationAuthorization: authorization });
    },
    retainPreparedInput(operationId: string, preparedInput: string): void {
      const current = snapshots.get(operationId), metadata = invocationMetadata.get(operationId);
      if (current && !isTerminal(current) && metadata) retainInvocation(current, { ...metadata, preparedInput });
    },

    /** Used only after the Action declaration admits a newly reviewed re-entry. */
    replaceInputIdentity(operationId: string, inputIdentity: string, preparedInput?: string): void {
      const current = snapshots.get(operationId), metadata = invocationMetadata.get(operationId);
      if (!current || isTerminal(current) || !metadata) throw new Error('action_operation_unavailable');
      retainInvocation(current, { ...metadata, inputIdentity, preparedInput });
    },

    updateProgress(operationId: string, progress: ActionOperationProgressV1): ActionOperationSnapshotV1 | null {
      return mutate(operationId, (current) => {
        // Approval/SSH overlays report their own phase without replacing the
        // execution owner's observed steps. An explicit array replaces them.
        const next = progress.steps === undefined && current.progress?.steps !== undefined
          ? { ...progress, steps: current.progress.steps } : progress;
        return isDeepStrictEqual(current.progress, next) ? current : {
          ...current, revision: current.revision + 1, progress: next,
        };
      });
    },

    updateSubject(operationId: string, update: Partial<Pick<ActionOperationSnapshotV1, 'domainRef' | 'title'>>): ActionOperationSnapshotV1 | null {
      const parsedTitle = update.title === undefined ? undefined : ActionOperationSnapshotV1Schema.shape.title.safeParse(update.title);
      return mutate(operationId, current => {
        const title = parsedTitle?.success ? parsedTitle.data : current.title;
        const subject = update.domainRef ?? current.domainRef;
        // A Session start that is running its Project setup is still the start of that Session.
        const startedSessionId = current.domainRef && 'destinationSessionId' in current.domainRef ? current.domainRef.destinationSessionId : undefined;
        const domainRef = subject?.kind === 'projectCommand' && startedSessionId ? { ...subject, destinationSessionId: startedSessionId } : subject;
        if (title === current.title && isDeepStrictEqual(current.domainRef, domainRef)) return current;
        return { ...current, revision: current.revision + 1, title, ...(domainRef ? { domainRef } : {}) };
      });
    },

    updateCancellation(operationId: string, cancellation: ActionOperationSnapshotV1['cancellation']): ActionOperationSnapshotV1 | null {
      return mutate(operationId, current => current.cancellation === cancellation ? current
        : { ...current, revision: current.revision + 1, cancellation });
    },

    updateObservation(operationId: string, observation: NonNullable<ActionOperationSnapshotV1['observation']> | null,
      result?: unknown, error?: ActionOperationFailureV1): ActionOperationSnapshotV1 | null {
      // Omission retains evidence; explicit undefined clears it on admitted resume.
      const replaceResult = arguments.length > 2;
      const replaceError = arguments.length > 3;
      return mutate(operationId, (current) => {
        const nextError = observation ? replaceError ? error : current.error : undefined;
        if (isDeepStrictEqual(current.observation, observation ?? undefined)
          && (!replaceResult || isDeepStrictEqual(current.result, result))
          && isDeepStrictEqual(current.error, nextError)) return current;
        const { observation: _observation, result: previousResult, error: _error, ...retained } = current;
        const nextResult = replaceResult ? result : previousResult;
        return { ...retained, revision: current.revision + 1, ...(observation ? { observation } : {}),
          ...(nextResult === undefined ? {} : { result: nextResult }), ...(nextError ? { error: nextError } : {}) };
      });
    },

    updateSetupReview(operationId: string, setupReview: ActionOperationSnapshotV1['setupReview']): ActionOperationSnapshotV1 | null {
      return mutate(operationId, current => {
        if (isDeepStrictEqual(current.setupReview, setupReview)) return current;
        const { setupReview: _review, ...live } = current;
        return { ...live, revision: current.revision + 1, ...(setupReview ? { setupReview } : {}) };
      });
    },

    /** Retain exact host result metadata before terminal or uncertain owner projection. */
    updateCredentialUses(operationId: string, uses: readonly ActionOperationCredentialUseV1[]): ActionOperationSnapshotV1 | null {
      const operationCredentialUses = uses.map(use => ActionOperationCredentialUseV1Schema.parse(use));
      return mutate(operationId, current => isDeepStrictEqual(current.operationCredentialUses, operationCredentialUses) ? current : ({
        ...current,
        revision: current.revision + 1,
        operationCredentialUses,
      }));
    },

    succeed(operationId: string, result: unknown, completedBirth?: Extract<ActionOperationDomainRefV1, { kind: 'spawnAttempt' | 'projectCommand' }>): ActionOperationSnapshotV1 | null {
      return mutate(operationId, (current) => {
        const settledAt = lifecycleTime(current);
        const { observation: _observation, setupReview: _review, error: _error, ...settled } = current;
        return {
          ...settled,
          ...(completedBirth ? { domainRef: completedBirth } : {}),
          revision: current.revision + 1,
          state: 'succeeded',
          startedAt: current.startedAt ?? settledAt,
          settledAt,
          result,
        };
      });
    },

    fail(operationId: string, error: ActionOperationFailureV1, result?: unknown): ActionOperationSnapshotV1 | null {
      return mutate(operationId, (current) => {
        const failure = ActionOperationFailureV1ReadSchema.parse(error);
        const settledAt = lifecycleTime(current);
        const { observation: _observation, setupReview: _review, ...settled } = current;
        return {
          ...settled,
          revision: current.revision + 1,
          state: 'failed',
          startedAt: current.startedAt ?? settledAt,
          settledAt,
          error: failure,
          ...(result === undefined ? {} : { result }),
        };
      });
    },

    interrupt(operationId: string): ActionOperationSnapshotV1 | null {
      return mutate(operationId, current => settleLostOperation(current));
    },

    cancel(operationId: string, result?: unknown): ActionOperationSnapshotV1 | null {
      return mutate(operationId, (current) => {
        const settledAt = lifecycleTime(current);
        const { observation: _observation, setupReview: _review, error: _error, ...settled } = current;
        return {
          ...settled,
          revision: current.revision + 1,
          state: 'cancelled',
          startedAt: current.startedAt ?? settledAt,
          settledAt,
          ...(result === undefined ? {} : { result }),
        };
      });
    },

    get(scope: ActionOperationQueryScope, operationId: string): ActionOperationSnapshotV1 | null {
      prune();
      const snapshot = snapshots.get(operationId);
      if (!snapshot) assertReceiptHistoryReadable();
      return snapshot && inScope(snapshot, scope) ? snapshot : null;
    },

    findByRequestIdentity(
      scope: ActionOperationQueryScope,
      actionId: string,
      requestId: string,
    ): ActionOperationSnapshotV1 | null {
      prune();
      return findByRequestIdentity(scope, actionId, requestId);
    },

    hasMatchingInputIdentity(operationId: string, inputIdentity: string, legacyInputIdentity = inputIdentity): boolean {
      const metadata = invocationMetadata.get(operationId);
      return metadata?.inputIdentity === (metadata?.preparedInput === undefined ? legacyInputIdentity : inputIdentity);
    },
    hasMatchingPreparedInputIdentity(operationId: string, inputIdentity: string): boolean {
      const metadata = invocationMetadata.get(operationId);
      return (metadata?.preparedInput ?? metadata?.inputIdentity) === inputIdentity;
    },
    /** Strict local acceptance order, independent of wall-clock ties/corrections.
     * Imported snapshots have no local invocation and cannot prove new admission.
     */
    wasInvocationAcceptedAfter(operationId: string, precedingOperationId: string): boolean {
      if (operationId === precedingOperationId || !invocationMetadata.has(operationId)
        || !invocationMetadata.has(precedingOperationId)) return false;
      let preceding = false;
      for (const id of invocationMetadata.keys()) {
        if (id === operationId) return preceding;
        if (id === precedingOperationId) preceding = true;
      }
      return false;
    },
    /** Host-only reconstruction of the exact input already held by this owner.
     * Never included in operation snapshots or RPC responses. */
    readDeploymentInvocationInput(scope: ActionOperationQueryScope, operationId: string): unknown {
      const snapshot = snapshots.get(operationId);
      const metadata = invocationMetadata.get(operationId);
      if (!snapshot || !inScope(snapshot, scope) || (snapshot.actionId !== DEPLOYMENT_DEPLOY_ACTION_ID_V1 && snapshot.actionId !== DEPLOYMENT_TEARDOWN_ACTION_ID_V1
        && snapshot.actionId !== DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1) || !metadata) return undefined;
      return readPreparedInput(metadata);
    },
    /** Exact host-only receipt read. Work is proportional to this target's
     * retained invocations, never the Machine's whole operation inventory. */
    readDeploymentBackupOperations(scope: ActionOperationQueryScope,
      target: DeploymentBackupOperationTarget): readonly DeploymentBackupOperation[] {
      assertReceiptHistoryReadable();
      const ids = backupOperationIds.get(backupTargetKey(scope, target));
      if (!ids) return [];
      const cutoff = now() - settledRetentionMs;
      const operations: DeploymentBackupOperation[] = [];
      let removed = false;
      for (const operationId of ids) {
        const snapshot = snapshots.get(operationId);
        if (!snapshot) continue;
        if (isTerminal(snapshot) && !retainsRecoveryEvidence(snapshot) && (snapshot.settledAt ?? 0) < cutoff) {
          removeSnapshot(operationId);
          removed = true;
          continue;
        }
        const input = invocationMetadata.get(operationId)?.backupInput;
        if (input && inScope(snapshot, scope)) operations.push({ snapshot, input });
      }
      if (removed) notifySubscribers('observation');
      return operations;
    },
    readRequesterWorkAttribution(operationId: string): RequesterWorkAttributionV1 | null {
      return invocationMetadata.get(operationId)?.requesterWorkAttributionV1 ?? null;
    },

    list(input: ListActionOperationsInput): Readonly<{
      items: readonly ActionOperationSnapshotV1[];
      nextCursor: string | null;
      machineOutcomes?: readonly BackupOutcomeEventV1[];
    }> {
      prune();
      assertReceiptHistoryReadable();
      const states = input.states ? new Set(input.states) : null;
      const requested = input.requestIdentity
        ? findByRequestIdentity(input, input.requestIdentity.actionId, input.requestIdentity.requestId) : null;
      const candidates = input.requestIdentity ? (requested ? [requested] : []) : [...snapshots.values()];
      const ordered = candidates
        .filter((snapshot) => inScope(snapshot, input))
        .filter((snapshot) => input.actorAccountId === undefined || snapshot.scope.accountId === input.actorAccountId)
        .filter((snapshot) => input.createdAtFromMs === undefined || snapshot.createdAt >= input.createdAtFromMs)
        .filter((snapshot) => input.createdAtToMs === undefined || snapshot.createdAt < input.createdAtToMs)
        .filter((snapshot) => !invocationMetadata.get(snapshot.operationId)?.deploymentChildIdentity)
        .filter((snapshot) => !states || states.has(snapshot.state))
        .sort((left, right) => {
          const terminalDifference = Number(isTerminal(left)) - Number(isTerminal(right));
          if (terminalDifference !== 0) return terminalDifference;
          return isTerminal(left)
            ? (right.settledAt ?? 0) - (left.settledAt ?? 0)
            : right.createdAt - left.createdAt;
        });
      const cursorIndex = input.cursor
        ? ordered.findIndex((snapshot) => snapshot.operationId === input.cursor)
        : -1;
      const page = cursorIndex >= 0 ? ordered.slice(cursorIndex + 1) : ordered;
      return {
        items: page.map((snapshot) => {
          const summary = projectActionOperationListSnapshotV1(snapshot);
          return summary === snapshot ? snapshot : freezeSnapshot(summary);
        }),
        nextCursor: null,
        ...(input.machineOutcomes ? { machineOutcomes: page.flatMap(snapshot => {
          const outcome = projectBackupOutcome(snapshot);
          return outcome ? [outcome] : [];
        }) } : {}),
      };
    },

  };
  return Object.freeze(store);
}

export type ActionOperationStore = ReturnType<typeof createActionOperationStore>;
