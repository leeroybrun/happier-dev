import { projectActionFailureCauseV1, type ActionExecuteResult, type ActionExecuteFailure, type ActionFailureCauseV1 } from '../actions/actionExecutionResult.js';
import type { ActionExecutorContext } from '../actions/executor/types.js';
import { ProjectDefinitionInspectOutputSchema } from '../actions/projectDefinitionActionFamily.js';
import { ProjectSetupConsentFailureDetailsV1Schema, type ProjectSetupConsentFailureDetailsV1 } from '../actions/projectSetupConsentFailure.js';
import { createCanonicalJsonSigningInput } from '../crypto/canonicalJson.js';
import { LocalServiceActionResultV1Schema, LocalServiceManagedServiceActionTargetV1Schema, type LocalServiceActionTargetV1, type ProjectServiceDeclarationRefV1 } from '../local/services/actions/v1.js';
import { DaemonLocalServiceLauncherStartResponseV1Schema, isLocalServiceStateRunningV1, LocalServiceLauncherSnapshotV1Schema, type DaemonLocalServiceLauncherStartResponseV1, type LocalServiceLaunchTargetV1 } from '../local/services/launcher/v1.js';
import type { WorkspaceSyncPrepareBetweenRequestV1, WorkspaceSyncPrepareBetweenResultV1 } from '../sessions/control/handoff/workspaceSyncSchemas.js';
import { ProjectServicePlacementMutationResultV1Schema, type ProjectServicePlacementMutationResultV1 } from './projectServicePlacementV1.js';
import { projectServiceMoveSnapshotInput, projectServiceMoveStartInput, projectServiceMoveStopInput, type ProjectServiceRelocateInputV1 } from './projectServiceRelocationV1.js';
import { isWorkspacePathWithinRootV1 } from './workspaceRefResolutionV1.js';
import { isManagedWorkspaceRefV2, type MachineWorkspaceRefV1, type WorkspaceRefV1 } from './workspaceRefV1.js';

async function projectFailure(error: unknown, fallback: string, phase?: string) {
  const { projectActionOperationFailure } = await import('../actions/operations/actionOperationFailure.js');
  return projectActionOperationFailure(error, fallback, phase);
}

type ServiceStopResult = Readonly<{ status: 'stopped' | 'detached' | 'accepted' | 'unsupported' | 'termination_incomplete' }>;
type RelocationProgress = Parameters<NonNullable<ActionExecutorContext['operationProgress']>['update']>[0];
type RelocationOwnerUpdate = Parameters<NonNullable<ActionExecutorContext['operationOwnerUpdate']>['update']>[0]
  & Readonly<{ preparedInput?: unknown }>;

type ManagedTarget = Extract<LocalServiceActionTargetV1, { kind: 'managed_service' }>;
type Refusal = Readonly<{ status: 'refused'; reasonCode: string; error?: string; failureCause?: ActionFailureCauseV1 }>;

/** Admitted native/Machine IO ports; no service custody or operation store lives here. */
export interface ProjectServiceRelocationPorts {
  readService(input: ProjectServiceRelocateInputV1, signal?: AbortSignal): Promise<Refusal | Readonly<{
    status: 'resolved'; execution: 'primary' | 'portable';
    currentTarget: ManagedTarget & Readonly<{ declaration: ProjectServiceDeclarationRefV1; cwd: string }> & Readonly<{ workspaceId: string }>;
    workspace: MachineWorkspaceRefV1;
    instanceId: string; snapshot: Readonly<{ state: LocalServiceLaunchTargetV1['serviceState'] }>;
  }>>;
  resolveDestination(input: ProjectServiceRelocateInputV1, signal?: AbortSignal): Promise<Refusal | Readonly<{
    status: 'resolved'; workspace: WorkspaceRefV1;
  }>>;
  saveDesiredPlacement(input: ProjectServiceRelocateInputV1['desiredPlacement'], signal?: AbortSignal): Promise<ProjectServicePlacementMutationResultV1>;
  stopService(target: ManagedTarget, signal?: AbortSignal): Promise<ServiceStopResult | ActionExecuteFailure>;
  reviewDestinationSetup(input: ProjectServiceRelocateInputV1, destination: WorkspaceRefV1, signal?: AbortSignal): Promise<Refusal | Readonly<{ status: 'admitted' }>>;
  /** Must be production handoffPrepareBetween: it routes to the real Sync controller. */
  handoffPrepareBetween(request: WorkspaceSyncPrepareBetweenRequestV1, signal?: AbortSignal): Promise<WorkspaceSyncPrepareBetweenResultV1>;
  startService(input: ProjectServiceRelocateInputV1 & Readonly<{
    currentTarget: ManagedTarget & Readonly<{ declaration: ProjectServiceDeclarationRefV1 }>;
  }>, destination: WorkspaceRefV1, signal?: AbortSignal): Promise<Readonly<
    Pick<DaemonLocalServiceLauncherStartResponseV1, 'status' | 'currentTarget' | 'reasonCode' | 'failureCause' | 'establishmentFailure'>
  >>;
}

export type ProjectServiceMoveChildActionId =
  | 'localServices.launcher.snapshot'
  | 'localServices.launcher.start'
  | 'localServices.actions.stopManaged'
  | 'projects.service.placement.set'
  | 'projects.worker.status'
  | 'projects.inspect';

export function refuseProjectServiceMove(reasonCode: string, error?: string, failureCause?: ActionFailureCauseV1): Refusal {
  return { status: 'refused', reasonCode, ...(error ? { error } : {}), ...(failureCause ? { failureCause } : {}) };
}

/** What a Move asks other computers and the Account, as the ordinary Actions that already exist for each step. */
export function createProjectServiceMoveChildPorts(request: ProjectServiceRelocateInputV1,
  execute: ((action: ProjectServiceMoveChildActionId, input: unknown) => Promise<ActionExecuteResult>) | undefined,
  host: Readonly<{
    readIncumbentWorkspace(signal?: AbortSignal): Promise<WorkspaceRefV1 | undefined>;
    readSetupInspectionInput(signal: AbortSignal | undefined, destination: WorkspaceRefV1): Promise<unknown>;
    reviewSetupConsent?(destination: WorkspaceRefV1, consent: ProjectSetupConsentFailureDetailsV1, signal?: AbortSignal): Promise<boolean>;
    onObservationFailure?(error: unknown): void;
  }>): Pick<ProjectServiceRelocationPorts, 'readService' | 'saveDesiredPlacement' | 'stopService' | 'reviewDestinationSetup' | 'startService'> {
  const refuse = refuseProjectServiceMove;
  return {
    async readService(_request, signal) {
      if (!execute) return refuse('unknown_managed_service');
      const target = request.currentTarget;
      try {
        const workspace = await host.readIncumbentWorkspace(signal);
        if (!workspace || isManagedWorkspaceRefV2(workspace)) return refuse('service_inputs_changed');
        const result = await execute('localServices.launcher.snapshot', projectServiceMoveSnapshotInput(request, workspace));
        if (!result.ok) return refuse(result.errorCode ?? 'service_observation_unavailable', result.error, result.failureCause);
        const snapshot = LocalServiceLauncherSnapshotV1Schema.parse(result.result);
        if (snapshot.machineId !== target.machineId) return refuse('service_inputs_changed');
        const observed = snapshot.targets.find(candidate => candidate.sourceClass?.kind === 'managed_service'
          && candidate.sourceClass.managedServiceId === target.managedServiceId);
        if (!observed) return refuse('unknown_managed_service');
        const currentTarget = { kind: 'managed_service' as const, managedServiceId: target.managedServiceId,
          machineId: observed.machineId, workspaceId: observed.workspaceId,
          cwd: observed.cwd, declaration: observed.declaration };
        if (!currentTarget.cwd || !currentTarget.declaration || !currentTarget.workspaceId
          || observed.sessionId !== undefined
          || createCanonicalJsonSigningInput(currentTarget) !== createCanonicalJsonSigningInput(target)) {
          return refuse('service_inputs_changed');
        }
        if (!observed.execution) return refuse('service_execution_unavailable');
        if (!observed.serviceState) return refuse('service_observation_unavailable');
        return { status: 'resolved', execution: observed.execution,
          currentTarget: { ...currentTarget, cwd: currentTarget.cwd, declaration: currentTarget.declaration,
            workspaceId: currentTarget.workspaceId },
          workspace, instanceId: target.managedServiceId, snapshot: { state: observed.serviceState } };
      } catch (error) {
        signal?.throwIfAborted();
        host.onObservationFailure?.(error);
        return refuse('service_observation_unavailable');
      }
    },
    async saveDesiredPlacement(placement, signal) {
      if (!execute) return { status: 'unavailable' };
      const result = await execute('projects.service.placement.set', placement);
      signal?.throwIfAborted();
      if (!result.ok) return { status: 'unavailable' };
      const parsed = ProjectServicePlacementMutationResultV1Schema.safeParse(result.result);
      return parsed.success ? parsed.data : { status: 'unavailable' };
    },
    async stopService() {
      if (!execute) return { ok: false, errorCode: 'unknown_managed_service', error: 'unknown_managed_service' };
      const stopInput = projectServiceMoveStopInput(request);
      const result = await execute('localServices.actions.stopManaged', stopInput);
      if (!result.ok) return result;
      const stopped = LocalServiceActionResultV1Schema.parse(result.result);
      if (stopped.requestId !== stopInput.requestId || stopped.action !== 'stop_managed') {
        return { ok: false, errorCode: 'service_inputs_changed', error: 'service_inputs_changed' };
      }
      if (stopped.status === 'succeeded') return { status: 'stopped' };
      const errorCode = stopped.reasonCode ?? 'stop_unconfirmed';
      return { ok: false, errorCode, error: errorCode };
    },
    async reviewDestinationSetup(_request, destination, signal) {
      if (!execute || !request.setupReview) return refuse('project_setup_review_unavailable');
      const inspectionInput = await host.readSetupInspectionInput(signal, destination);
      if (!inspectionInput) return refuse('project_setup_review_unavailable');
      const result = await execute('projects.inspect', inspectionInput);
      signal?.throwIfAborted();
      if (!result.ok) return refuse(result.errorCode ?? 'project_setup_review_unavailable', result.error, result.failureCause);
      const inspected = ProjectDefinitionInspectOutputSchema.safeParse(result.result);
      if (!inspected.success || !inspected.data.setupReview) return refuse('project_setup_review_unavailable');
      if (inspected.data.definition.document?.status === 'invalid') return refuse('invalid_manifest');
      if (inspected.data.setupReview.reviewedEffectDigest !== request.setupReview.reviewedEffectDigest) return refuse('project_setup_effect_changed');
      const consent = inspected.data.setupConsent;
      if (consent?.kind === 'admitted') return { status: 'admitted' };
      if (consent?.kind === 'required' && host.reviewSetupConsent) {
        const review = ProjectSetupConsentFailureDetailsV1Schema.safeParse({
          kind: 'pendingApproval', code: consent.code, ...inspected.data.setupReview,
        });
        if (review.success) {
          const accepted = await host.reviewSetupConsent(destination, review.data, signal);
          return accepted ? { status: 'admitted' } : refuse('cancelled');
        }
      }
      return refuse(consent?.code ?? 'project_setup_review_unavailable');
    },
    async startService(startRequest, destination, signal) {
      if (!execute) return { status: 'failed', reasonCode: 'launcher_start_unavailable' };
      const result = await execute('localServices.launcher.start', projectServiceMoveStartInput(startRequest, destination));
      signal?.throwIfAborted();
      if (!result.ok) {
        // The other computer says it didn't begin, or refuses this Start before establishment.
        // Already-claimed can describe an earlier admitted Start, so it
        // cannot establish native absence and retains the unknown path.
        const denied = result.effectAttempted === false
          || result.errorCode === 'service_move_start_authority_unavailable'
          || result.errorCode === 'service_move_not_starting'
          || result.errorCode === 'project_service_runtime_unavailable';
        return { status: denied ? 'denied' : 'failed', reasonCode: result.errorCode ?? 'launcher_start_failed',
          ...(result.failureCause ? { failureCause: result.failureCause } : {}) };
      }
      const parsed = DaemonLocalServiceLauncherStartResponseV1Schema.safeParse(result.result);
      return parsed.success ? {
        status: parsed.data.status,
        ...(parsed.data.reasonCode ? { reasonCode: parsed.data.reasonCode } : {}),
        ...(parsed.data.currentTarget ? { currentTarget: parsed.data.currentTarget } : {}),
        ...(parsed.data.failureCause ? { failureCause: parsed.data.failureCause } : {}),
        ...(parsed.data.establishmentFailure ? { establishmentFailure: parsed.data.establishmentFailure } : {}),
      } : { status: 'failed', reasonCode: 'launcher_start_result_unavailable' };
    },
  };
}

async function failure(errorCode: string, error?: string, failureCause?: ActionFailureCauseV1): Promise<ActionExecuteResult> {
  if (failureCause) return { ok: false, errorCode, error: error ?? errorCode, failureCause };
  if (error) return projectFailure(Object.assign(new Error(error), { code: errorCode }), errorCode);
  return { ok: false, errorCode, error: errorCode };
}

/** Establishment after dispatch stays unknown; the Start refusal's code is kept as its cause. */
function uncertainStart(cause: unknown): ActionExecuteResult {
  return { ok: false, errorCode: 'outcome_uncertain', error: 'outcome_uncertain',
    failureCause: projectActionFailureCauseV1(cause, 'dispatch', { allowUnknownErrorCode: true }) };
}

function isObservedWorkspaceTarget(target: ManagedTarget, workspace: WorkspaceRefV1, serverId: string): boolean {
  return workspace.serverId === serverId && workspace.machineId === target.machineId
    && workspace.id === target.workspaceId && target.sessionId === undefined
    && target.declaration?.workspaceRefId === workspace.id && typeof target.cwd === 'string' && target.cwd.length > 0
    && isWorkspacePathWithinRootV1(target.cwd, workspace.rootPath);
}

/** A single observed stop → clean preparation → exact native start. The source daemon hosts it; for services on
 * another person's computer the App does. */
export function createProjectServiceRelocation(ports: ProjectServiceRelocationPorts) {
  return async (input: ProjectServiceRelocateInputV1, context: Readonly<{
    signal?: AbortSignal;
    updateProgress?: (update: RelocationProgress) => void;
    publishOwnerUpdate?: (update: RelocationOwnerUpdate) => void;
  }> = {}): Promise<ActionExecuteResult> => {
    const { signal } = context;
    const progress = (phase: string, label: string) => context.updateProgress?.({ phase, label });
    try {
      if (signal?.aborted) return failure('cancelled');
      const current = await ports.readService(input, signal);
      if (current.status === 'refused') return failure(current.reasonCode, current.error, current.failureCause);
      if (current.execution === 'primary' && input.destination.kind === 'workers') return failure('primary_only');
      if (createCanonicalJsonSigningInput(current.currentTarget) !== createCanonicalJsonSigningInput(input.currentTarget)
        || current.instanceId !== input.currentTarget.managedServiceId
        || !isObservedWorkspaceTarget(current.currentTarget, current.workspace, input.workspace.serverId)) {
        return failure('service_inputs_changed');
      }
      if (current.snapshot.state === 'stopped') return failure('service_already_stopped');
      if (!isLocalServiceStateRunningV1(current.snapshot.state)) return failure('service_not_running');
      const destination = await ports.resolveDestination(input, signal);
      if (destination.status === 'refused') return failure(destination.reasonCode, destination.error, destination.failureCause);
      const selected = destination.workspace;
      if (selected.machineId !== input.selectedTarget.machineId) {
        return failure('selected_target_changed');
      }
      if (selected.serverId !== input.workspace.serverId) return failure('wrong_home');
      const sameTarget = selected.machineId === current.currentTarget.machineId && selected.id === current.currentTarget.workspaceId;
      const sourceWorkspace = input.workspace;
      const destinationWorkspace = { serverId: selected.serverId, machineId: selected.machineId, workspaceId: selected.id, rootPath: selected.rootPath };
      // The destination's Start claim re-derives this SOURCE-prepared operand, not the caller's intent.
      context.publishOwnerUpdate?.({ preparedInput: input, domainRef: { kind: 'projectService', purpose: 'relocation', sourceWorkspace, destinationWorkspace,
        workspace: { serverId: current.workspace.serverId, machineId: current.workspace.machineId,
          workspaceId: current.workspace.id, rootPath: current.workspace.rootPath },
        declaration: current.currentTarget.declaration, currentTarget: current.currentTarget } });
      if (!sameTarget) {
        const setup = await ports.reviewDestinationSetup(input, selected, signal);
        if (setup.status === 'refused') return failure(setup.reasonCode, setup.error, setup.failureCause);
        if (signal?.aborted) return failure('cancelled');
      }
      // This compound producer owns set+Move. The desired placement must settle before
      // any native Stop, and an unknown/conflicting write cannot lend effect authority.
      const placement = await ports.saveDesiredPlacement(input.desiredPlacement, signal);
      if (placement.status === 'conflict') return failure('placement_conflict');
      if (placement.status === 'outcomeUnknown') return failure('placement_outcome_unknown');
      if (placement.status === 'cancelled') return failure('cancelled');
      if (placement.status === 'locked' || placement.status === 'invalid' || placement.status === 'unavailable') {
        return failure(`placement_${placement.status}`);
      }
      if (sameTarget) {
        return { ok: true, result: { status: 'unchanged', currentTarget: current.currentTarget } };
      }
      if (signal?.aborted) return failure('cancelled');
      // Re-read after destination admission: an await cannot lend stale stop authority.
      const beforeStop = await ports.readService(input, signal);
      if (beforeStop.status === 'refused') return failure(beforeStop.reasonCode, beforeStop.error, beforeStop.failureCause);
      if (createCanonicalJsonSigningInput(beforeStop.currentTarget) !== createCanonicalJsonSigningInput(input.currentTarget)
        || beforeStop.instanceId !== current.instanceId
        || !isObservedWorkspaceTarget(beforeStop.currentTarget, beforeStop.workspace, input.workspace.serverId)
        || !isWorkspacePathWithinRootV1(beforeStop.workspace.rootPath, current.workspace.rootPath)
        || !isWorkspacePathWithinRootV1(current.workspace.rootPath, beforeStop.workspace.rootPath)) {
        return failure('service_inputs_changed');
      }
      if (beforeStop.snapshot.state === 'stopped') return failure('service_already_stopped');
      if (!isLocalServiceStateRunningV1(beforeStop.snapshot.state)) return failure('service_not_running');
      if (beforeStop.execution === 'primary' && input.destination.kind === 'workers') return failure('primary_only');
      if (signal?.aborted) return failure('cancelled');
      // This is an observed resource identity, not a claim that Stop has settled.
      context.publishOwnerUpdate?.({ domainRef: { kind: 'projectService', purpose: 'relocation', sourceWorkspace, destinationWorkspace,
        workspace: { serverId: beforeStop.workspace.serverId, machineId: beforeStop.workspace.machineId,
          workspaceId: beforeStop.workspace.id, rootPath: beforeStop.workspace.rootPath },
        declaration: beforeStop.currentTarget.declaration, currentTarget: beforeStop.currentTarget } });
      progress('stopping', 'Stopping service');
      let stopped: ServiceStopResult | ActionExecuteFailure;
      try {
        stopped = await ports.stopService(input.currentTarget, signal);
      } catch (error) {
        return projectFailure(error, 'stop_unconfirmed', 'local_service.move.stop');
      }
      if ('ok' in stopped) return stopped;
      if (stopped.status !== 'stopped') {
        return failure(stopped.status === 'unsupported' ? 'service_control_unsupported' : 'stop_unconfirmed');
      }
      // Retain the native Stop fact even if cancellation or changed operands prevent copy.
      progress('stopped', 'Service stopped');
      if (signal?.aborted) return failure('cancelled');
      progress('copying', 'Copying current files');
      try {
        const prepared = await ports.handoffPrepareBetween({ sourceWorkspaceRefId: input.workspace.refId,
          targetWorkspaceRefId: selected.id }, signal);
        if (!prepared.ok) return failure(prepared.errorCode);
      } catch (error) {
        return signal?.aborted ? failure('cancelled') : await projectFailure(error, 'service_preparation_failed');
      }
      if (signal?.aborted) return failure('cancelled');
      const selectedDeclaration = { workspaceRefId: selected.id, selection: current.currentTarget.declaration.selection };
      // Retain actual dispatch routing, not an invented native instance or running fact.
      context.publishOwnerUpdate?.({ domainRef: { kind: 'projectService', purpose: 'relocation', sourceWorkspace, destinationWorkspace,
        workspace: { serverId: selected.serverId, machineId: selected.machineId,
          workspaceId: selected.id, rootPath: selected.rootPath }, declaration: selectedDeclaration } });
      progress('starting', 'Starting service');
      try {
        const started = await ports.startService({ ...input, currentTarget: current.currentTarget }, selected, signal);
        // Launcher denial is a completed pre-establishment refusal. Failed or
        // lost establishment may retain native custody and must remain unknown.
        if (started.status !== 'succeeded') {
          if (started.status === 'denied') progress('stopped', 'Service stopped');
          const errorCode = started.status === 'denied' ? started.reasonCode ?? 'launcher_start_denied' : 'outcome_uncertain';
          const failureCause = started.failureCause ?? (started.status === 'failed' && started.reasonCode
            ? projectActionFailureCauseV1({ code: started.reasonCode }, 'dispatch', { allowUnknownErrorCode: true })
            : undefined);
          return {
            ok: false, errorCode, error: errorCode,
            ...(failureCause ? { failureCause } : {}),
            ...(started.establishmentFailure ? { details: { establishmentFailure: started.establishmentFailure } } : {}),
          };
        }
        if (!started.currentTarget) return failure('outcome_uncertain');
        const binding = LocalServiceManagedServiceActionTargetV1Schema.safeParse(started.currentTarget);
        if (!binding.success) return failure('outcome_uncertain');
        const target = binding.data;
        if (target.machineId !== selected.machineId || target.workspaceId !== selected.id
          || target.sessionId !== undefined || !target.cwd || !isWorkspacePathWithinRootV1(target.cwd, selected.rootPath)
          || !target.declaration || createCanonicalJsonSigningInput(target.declaration) !== createCanonicalJsonSigningInput(selectedDeclaration)
          || target.managedServiceId === current.currentTarget.managedServiceId) return failure('outcome_uncertain');
        context.publishOwnerUpdate?.({ domainRef: { kind: 'projectService', purpose: 'relocation', sourceWorkspace, destinationWorkspace,
          workspace: { serverId: selected.serverId, machineId: selected.machineId, workspaceId: selected.id, rootPath: selected.rootPath },
          declaration: selectedDeclaration, currentTarget: target } });
        return { ok: true, result: { status: 'moved', currentTarget: target } };
      } catch (error) {
        // Establishment may have taken effect, including cancellation after dispatch.
        return uncertainStart(error);
      }
    } catch (error) {
      return signal?.aborted ? failure('cancelled') : await projectFailure(error, 'service_relocation_failed');
    }
  };
}
