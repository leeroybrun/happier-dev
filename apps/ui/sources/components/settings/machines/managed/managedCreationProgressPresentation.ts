import { MANAGED_AGENT_START_PHASE_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import {
  describeActionOperationStatusLabel,
  resolveActionOperationStatus,
} from '@/components/inbox/actionOperations/actionOperationPresentation';
import { resolveAgentCatalogProjection } from '@/agents/backendCatalog/agentCatalogProjection';
import { describeInlineMachineAgentStartRefusal, isMachineAgentStartRefusalCode, readMachineAgentInstallFailureCode } from '@/components/machines/agents/presentMachineAgentStartRefusal';
import { describeManagedLifecycleState } from '@/components/settings/machines/managed/managedLifecyclePresentation';
import { describeManagedCreationFailureCode, describeManagedInstallationFailure } from './managedCreationPresentation';
import { describeManagedActionFailureDiagnostic } from './managedNativeFailurePresentation';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';

import type { ManagedMachineCreationProgress } from './managedMachineCreation';
import type { SetupStepState } from '@/components/ui/setupBlocks/SetupSteps';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import type { DeploymentStepV1 } from '@happier-dev/protocol/deployments/deploymentStateV1';
import type { QualifiedActionOperation } from '@/sync/domains/actionOperations/qualifiedActionOperation';
import type { ActionOperationObservation } from '@/sync/domains/actionOperations/actionOperationStore';

export type ManagedCreationProgressStep = Readonly<{
  id: 'create' | 'install' | 'copy' | 'setup' | 'ready';
  state: Extract<SetupStepState, 'done' | 'running' | 'upcoming' | 'failed'>;
  startedAt?: number;
  settledAt?: number;
}>;

function creationStageId(phase: string | undefined): ManagedCreationProgressStep['id'] | null {
  return phase === 'setup' ? 'setup'
    : phase === 'project_files_copy' ? 'copy'
    : phase === MANAGED_AGENT_START_PHASE_V1 ? 'ready'
    : phase === 'ssh.installCli' || phase?.startsWith('ssh.installCli.') ? 'install'
    : phase === 'machines.managed.acquire' || phase === 'native.readiness.wait'
      || phase === 'ssh.readiness.wait' || phase === 'ssh.trust' ? 'create' : null;
}

/** Why the operation failed. An Agent that needs setup or sign-in is worded by that refusal's owner. */
function describeCreationOperationFailure(machineName: string, operation: ActionOperationSnapshotV1): string | null {
  const { error } = operation;
  const details = error?.details;
  return error && isMachineAgentStartRefusalCode(error.errorCode)
    && details && 'kind' in details && details.kind === 'managedAgentStart'
    ? describeInlineMachineAgentStartRefusal({ code: error.errorCode, machineName,
      installFailureCode: readMachineAgentInstallFailureCode(details.failure),
      agentTitle: resolveAgentCatalogProjection(details.agentId, { enabledAgentIds: [] }).title })
    : describeManagedInstallationFailure(error, operation.progress);
}

/**
 * How one managed creation reads right now, from the creation owner's progress and its observed
 * operation only (no inferred stage journal). The Session composer badge and a Script row's
 * creation notice both read it, so a creation says the same thing wherever it is waited on.
 */
export function describeManagedCreationProgress(
  machineName: string,
  progress: ManagedMachineCreationProgress,
  /** The Session gets its folder's files: "Copying project files" takes its place before Setup (lab F6). */
  options?: Readonly<{ projectFiles?: boolean }>,
) {
  const setup =
    progress.kind === 'setup_pending' || progress.kind === 'failed'
      ? progress.machineSetup
      : undefined;
  const operation =
    progress.kind === 'acquiring' || progress.kind === 'failed' || progress.kind === 'session_starting'
      ? progress.operation
      : progress.kind === 'setup_pending' &&
          progress.operation?.scope.machineId === progress.machineId
        ? progress.operation
        : undefined;
  const observedStatus = operation
    ? resolveActionOperationStatus(
        operation,
        (progress.kind === 'acquiring' || progress.kind === 'failed' || progress.kind === 'session_starting'
          ? progress.operationObservation
          : undefined) ?? 'available',
      )
    : null;
  // Work that ended because the person stops it is no failure: the stop goes on until they answered or it is gone.
  const stopping = progress.kind === 'acquiring' && progress.stopping === true;
  const failed = progress.kind === 'failed' || !stopping && (operation?.state === 'failed' || operation?.state === 'cancelled');
  const failureMessage = progress.kind === 'failed' && progress.startsWithoutAccountKey
    ? t('managedMachines.creation.fullAccessAfterCreation')
    : operation?.error && (progress.kind !== 'failed' || progress.code === operation.error.errorCode)
    ? describeCreationOperationFailure(machineName, operation)
    : progress.kind === 'failed'
      ? resolveActionExecutionErrorMessage({ code: progress.code, failureCause: progress.failureCause },
        describeManagedCreationFailureCode({ code: progress.code }) ?? '') || null
      : null;
  const phaseProgress = operation?.progress?.kind === 'phase' ? operation.progress : null;
  const stageState: ManagedCreationProgressStep['state'] = operation?.state === 'succeeded' ? 'done'
    : failed ? 'failed' : observedStatus?.tone === 'active' ? 'running' : 'upcoming';
  const operationStage = phaseProgress ? { id: phaseProgress.phase, label: phaseProgress.label, state: stageState } : null;
  const steps: ManagedCreationProgressStep[] = [];
  if (progress.kind === 'session_starting') {
    const phase = operationStage?.id;
    // Setup needs the files, so the copy comes first; its step is reserved before it starts, so nothing moves.
    const ids: readonly ManagedCreationProgressStep['id'][] = options?.projectFiles || phase === 'project_files_copy'
      || operation?.progress?.steps?.some(step => creationStageId(step.id) === 'copy')
      ? ['create', 'install', 'copy', 'setup', 'ready'] : ['create', 'install', 'setup', 'ready'];
    const currentId = creationStageId(phase);
    const current = currentId ? ids.indexOf(currentId) : -1;
    // Only the observed phase is claimed: earlier effects may have been skipped or prepared.
    // Session success completes Ready; its receiver owns settling the required bound Setup.
    if (current >= 0 || operation?.state === 'succeeded' || operation?.progress?.steps?.some(step => creationStageId(step.id))) {
      for (const [index, id] of ids.entries()) {
        const recorded = operation?.progress?.steps?.filter(step => creationStageId(step.id) === id) ?? [];
        const last = recorded.at(-1);
        const startedAt = recorded.find(step => step.startedAt !== undefined)?.startedAt;
        const settledAt = last?.settledAt;
        steps.push({ id, state: last ? last.state === 'succeeded' ? 'done'
          : last.state === 'failed' || last.state === 'cancelled' ? 'failed'
            : last.state === 'running' ? 'running' : 'upcoming'
          : index === current ? stageState
            : id === 'ready' && operation?.state === 'succeeded' ? 'done' : 'upcoming',
          ...(startedAt !== undefined ? { startedAt } : {}),
          ...(settledAt !== undefined ? { settledAt } : {}),
        });
      }
    }
  }
  let label: string;
  if (progress.kind === 'failed') {
    const failedLabel = t('inbox.actionOperations.status.failed');
    label = setup ? `${t('managedMachines.creation.setup')} · ${failedLabel}` : failedLabel;
  } else if (observedStatus) {
    label = describeActionOperationStatusLabel(observedStatus.label);
  } else if (setup) {
    label = t('managedMachines.creation.setup');
  } else if (progress.kind === 'approval') {
    label = t('managedMachines.creation.approval', { name: machineName });
  } else {
    label = describeManagedLifecycleState(progress.kind === 'enrollment_pending'
      ? { kind: 'resourceReady' }
      : { kind: 'creationWaiting', name: machineName }).line;
  }
  const tone: 'warning' | 'neutral' | 'active' = failed
    ? 'warning'
    : setup?.state === 'pending' ||
        (observedStatus && observedStatus.tone !== 'active')
      ? 'neutral'
      : 'active';
  return { setup, operation, observedStatus, failed, stopping, failureMessage, label, tone, steps, operationStage };
}

/** Each creation stage's title (lab machine-pick-1204: "Create machine · Install Happier · Copying project files · Set up · Ready"). */
const CREATION_STAGE_TITLE: Readonly<Record<ManagedCreationProgressStep['id'], () => string>> = {
  create: () => t('managedMachines.creation.create'),
  install: () => t('managedMachines.creation.install'),
  copy: () => t('managedMachines.creation.copy'),
  setup: () => t('managedMachines.creation.setup'),
  ready: () => t('managedMachines.add.status.ready'),
};

const RUN_STEP_STATE: Readonly<Record<ManagedCreationProgressStep['state'], DeploymentStepV1['state']>> = {
  done: 'succeeded', running: 'running', upcoming: 'pending', failed: 'failed',
};

const DRAFT_CREATION_STAGES = ['create', 'install', 'setup', 'ready'] as const;

/**
 * A one-off creation the draft still holds (no Session yet: owner ruling 2026-12-05): Create machine, Install Happier,
 * Set up, Ready from the creation owner's own facts. Acquisition is one sequential operation, so reaching a stage means
 * the earlier ones finished; a pending enrollment has its resource, and a setup row exists only on a joined machine.
 * `localStages` are the retained row's recorded stages while this device runs the Account recipe with no operation.
 */
function draftCreationSteps(
  progress: ManagedMachineCreationProgress,
  described: ReturnType<typeof describeManagedCreationProgress>,
  localStages?: Readonly<{ create: ManagedCreationProgressStep['state']; install: ManagedCreationProgressStep['state'] }>,
): ManagedCreationProgressStep[] {
  if (progress.kind === 'idle' || progress.kind === 'session_starting') return [];
  if (progress.kind === 'ready') return DRAFT_CREATION_STAGES.map(id => ({ id, state: 'done' }));
  if (progress.kind === 'approval') return DRAFT_CREATION_STAGES.map(id => ({ id, state: 'upcoming' }));
  const { setup, operation, failed } = described;
  const phaseStage = creationStageId(operation?.progress?.kind === 'phase' ? operation.progress.phase : undefined);
  const setupState: ManagedCreationProgressStep['state'] | null = !setup ? null
    : progress.kind === 'failed' || setup.state === 'failed' ? 'failed'
      : setup.state === 'succeeded' || setup.state === 'skipped' ? 'done'
        : setup.state === 'running' ? 'running' : 'upcoming';
  const current: ManagedCreationProgressStep['id'] = setup ? 'setup'
    : progress.kind === 'enrollment_pending' ? progress.joined ? 'setup' : 'install'
      : phaseStage === 'install' || phaseStage === 'setup' || phaseStage === 'ready' ? phaseStage
        // A phase no stage names, on a computer that exists, is its installation.
        : progress.kind === 'failed' && progress.retryInstallationAvailable
          || phaseStage === null && operation?.domainRef?.kind === 'managedMachine' && operation.domainRef.resource ? 'install'
          : localStages && localStages.create === 'done' ? 'install' : 'create';
  const currentState: ManagedCreationProgressStep['state'] = progress.kind === 'failed' && (progress.stateUnread || progress.stoppedByPerson || progress.removalFailed) ? 'upcoming' : setupState
    ?? (failed ? 'failed' : progress.kind === 'enrollment_pending' ? 'running'
      : localStages ? localStages[current === 'install' ? 'install' : 'create']
        : described.observedStatus && described.observedStatus.tone !== 'active' ? 'upcoming' : 'running');
  const currentIndex = DRAFT_CREATION_STAGES.indexOf(current as (typeof DRAFT_CREATION_STAGES)[number]);
  return DRAFT_CREATION_STAGES.map((id, index) => {
    const recorded = operation?.progress?.steps?.filter(step => creationStageId(step.id) === id) ?? [];
    const last = recorded.at(-1);
    const startedAt = recorded.find(step => step.startedAt !== undefined)?.startedAt;
    const state: ManagedCreationProgressStep['state'] = index < currentIndex ? 'done'
      : index === currentIndex ? currentState
        : id === 'ready' && setupState === 'done' ? 'done' : 'upcoming';
    return { id, state, ...(startedAt !== undefined ? { startedAt } : {}),
      ...(last?.settledAt !== undefined && (state === 'done' || state === 'failed') ? { settledAt: last.settledAt } : {}) };
  });
}

/**
 * The same creation as the run surface and the composer's one short line read it (machine-pick-1204 group G): its
 * title, its observed stages in the shared step-strip shape, the typed cause once it failed (a sentence; its code is the
 * technical detail, so it is said once), and "Starting {name} · 2 of 4". A failed setup on a joined machine says so: the
 * machine did start, and no Session exists yet. A Session's start reads its spawn operation; a one-off the draft still holds reads the
 * acquisition (`draftCreationSteps`). Null when there is nothing running or failed to show.
 */
export function presentManagedCreationRun(
  machineName: string,
  progress: ManagedMachineCreationProgress,
  options?: Readonly<{
    projectFiles?: boolean;
    localStages?: Parameters<typeof draftCreationSteps>[2];
  }>,
) {
  const described = describeManagedCreationProgress(machineName, progress, options);
  const runSteps = progress.kind === 'session_starting' ? described.steps
    : draftCreationSteps(progress, described, options?.localStages);
  if (runSteps.length === 0) return null;
  const steps: DeploymentStepV1[] = runSteps.map(step => ({
    id: step.id, label: CREATION_STAGE_TITLE[step.id](), state: RUN_STEP_STATE[step.state],
    ...(step.startedAt !== undefined && step.settledAt !== undefined
      ? { durationMs: step.settledAt - step.startedAt } : {}),
  }));
  const currentIndex = runSteps.findIndex(step => step.state === 'running' || step.state === 'failed');
  const code = progress.kind === 'failed' ? progress.code : described.operation?.error?.errorCode;
  const diagnostic = code && describeManagedActionFailureDiagnostic(code, described.operation?.error?.details);
  const setupFailed = described.failed && described.setup !== undefined;
  // None is a failure of the start: its state could not be read, the person stopped it, or its Delete failed.
  const settled = progress.kind !== 'failed' ? null
    : progress.stateUnread ? { title: t('managedMachines.creation.unreadTitle', { name: machineName }), cause: t('managedMachines.creation.unreadCause') }
      : progress.stoppedByPerson ? { title: t('managedMachines.creation.stoppedTitle', { name: machineName }), cause: t('managedMachines.creation.stoppedCause') }
        : progress.removalFailed ? { title: t('managedMachines.creation.removalFailedTitle', { name: machineName }),
          cause: described.failureMessage ?? t('managedMachines.creation.stoppedCause') }
        : null;
  const cause = settled ? settled.cause : setupFailed ? t('managedMachines.creation.setupFailedCause')
    : described.failureMessage ?? (described.failed ? t(code ? 'approvals.failureUnworded' : 'newSession.failedToStart') : null);
  return {
    title: settled ? settled.title : setupFailed ? t('managedMachines.creation.setupFailedTitle', { name: machineName })
      : described.failed ? t('managedMachines.creation.startFailed', { name: machineName })
      : described.stopping ? t('runs.stop.stoppingLabel')
      : progress.kind === 'approval' ? t('managedMachines.creation.approval', { name: machineName })
      : t('managedMachines.creation.starting', { name: machineName }),
    steps,
    activeStepStartedAtMs: runSteps.find(step => step.state === 'running')?.startedAt ?? null,
    failure: described.failed && cause ? { cause, ...(diagnostic && !(progress.kind === 'failed' && progress.stoppedByPerson) ? { details: diagnostic } : {}) } : null,
    line: settled ? settled.title : described.failed ? t('managedMachines.creation.startFailedQueued')
      : described.stopping ? t('runs.stop.stoppingLabel')
      : currentIndex >= 0 ? t('managedMachines.creation.startingStep', { name: machineName, current: currentIndex + 1, total: steps.length })
      : t('managedMachines.creation.starting', { name: machineName }),
  };
}

/** The destination Session consumes the same retained creation record as the New Session surface. */
export function presentSessionManagedCreation(
  machineName: string,
  operation: QualifiedActionOperation & Readonly<{ observation?: ActionOperationObservation }>,
) {
  const { snapshot, serverId } = operation;
  const domainRef = snapshot.domainRef;
  if (domainRef?.kind !== 'spawnAttempt' || !domainRef.destinationSessionId) return null;
  const phases = [snapshot.progress?.kind === 'phase' ? snapshot.progress.phase : undefined,
    ...(snapshot.progress?.steps?.map(step => step.id) ?? [])];
  // Ordinary Session setup is not machine creation. The creation owner's recorded work establishes it.
  if (!phases.some(phase => {
    const stage = creationStageId(phase);
    return stage === 'create' || stage === 'install' || stage === 'copy';
  })) return null;
  const presentation = presentManagedCreationRun(machineName, {
    kind: 'session_starting', operation: snapshot, operationObservation: operation.observation,
    operationAddress: { serverId, machineId: snapshot.scope.machineId, operationId: snapshot.operationId },
  });
  if (!presentation) return null;
  const ready = snapshot.state === 'succeeded' && domainRef.firstTurnLocalId
    && snapshot.startedAt !== undefined && snapshot.settledAt !== undefined
    ? { operationId: snapshot.operationId, firstTurnLocalId: domainRef.firstTurnLocalId,
      machineName, durationMs: snapshot.settledAt - snapshot.startedAt } : null;
  return { operation, presentation, ready };
}
