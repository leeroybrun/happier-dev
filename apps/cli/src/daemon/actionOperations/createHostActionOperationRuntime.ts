import { ACTION_INVOKE_ACTION_ID_V1, ActionIdSchema, isProjectCheckoutRemovalActionIdV1, isSessionSpawnNewActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { PROJECT_FINITE_ACTION_RPC_METHODS_V1 } from '@happier-dev/protocol/actions/projectActionIdsV1';
import { MACHINE_ADMIN_ACCESS_SET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/adminAccessActionIdsV1';
import { ManagedMachineActionInputSchemasV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MACHINE_PRESET_PREPARE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/machinePresetActionIdsV1';
import { MANAGED_EXEC_ACTION_ID_V1, isMachineSetupOperationActionIdV1, isOrdinaryMachineSetupNativeActionIdV1, MACHINE_SETUP_PLAN_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import type { ActionExecuteResult, ActionExecutorContext, ActionExecutorDeps, ActionOperationDomainRefV1, ActionOperationSnapshotV1, ActionOperationDeclarationV1 } from '@happier-dev/protocol/actions';
import { buildActionExecutorContextForRpc, type RpcActionExecutorContext } from '@/rpc/handlers/_actionDispatchAdapter';
import { deriveActionActorV1, readActionWorkflowOriginRunIdV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { logger } from '@/ui/logger';
import { readRequesterAccountActionContext } from "@/daemon/sessionEncryption/requesterAccountActionContext";
import { retainRequesterTokenAccountProjection } from "@/daemon/sessionEncryption/requesterAccountActionProjection";

import { createActionOperationRpcHandlers, resolveActionOperationScope, type ActionOperationRpcContext, type ActionOperationRpcHandlers } from './actionOperationRpcHandlers';
import { createActionOperationRunner, type ActionOperationRunner } from './actionOperationRunner';
import { createActionOperationStore, type ActionOperationStore, type DeploymentBackupOperation, type DeploymentBackupOperationTarget } from './actionOperationStore';
import { isManagedCreationAcquisition, readManagedCreationContinuationResultPort, type ManagedCreationContinuationResultPort } from '@/machines/managed/creationContinuation';
import { isReviewedManagedExecWake } from '@/machines/managed/managedExecWake';
import { isDeploymentTokenWorkActionId, readDeploymentTokenOperationOrigin } from './deploymentTokenOrigin';
import type { ActionOperationCancellation, ActionOperationDomainOwner, ActionOperationProgressUpdate, ActionOperationQueryScope, HostActionOperationExecute } from './actionOperationTypes';
import { RequesterWorkAttributionV1Schema, type RequesterWorkAttributionV1 } from '@/daemon/lifecycle/requesterWorkAttribution';
import { RpcError, RPC_ERROR_CODES, RPC_ERROR_MESSAGES } from '@happier-dev/protocol/rpcErrors';
import type { LiveWorkProducerV1 } from '@/daemon/lifecycle/managedActivity';
import { isServerProfileHomeIdentity } from '@/server/serverProfiles';
import { SessionSpawnNewActionResultV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { isDeepStrictEqual } from 'node:util';
import { readDeploymentArchiveOperationIdentityForHost } from '@/deployments/targets/ownServer/archiveFilesystemAdmission';
import type { ManagedNativeOperationSettlement, ManagedMachineOperationSettlementContext } from '@/machines/managed/managedIntentReconciler';
import { DeploymentActionInputSchemasV1, DeploymentReceiptResultV1Schema, DeploymentDeployInputV1Schema,
  readDeploymentActionOperationRequestIdV1, isDeploymentPreviewActionOperationBypassV1,
  type DeploymentDeployInputV1, type DeploymentDeployIntentInputV1,
  type DeploymentPendingAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isDeploymentActionIdV1, isDeploymentChildEffectActionIdV1, isDeploymentDomainChildActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { DeploymentDomainFailureDetailsV1Schema } from '@happier-dev/protocol/deployments/deploymentDomainV1';
import { deploymentEnvironmentNeedsOwnerV1, projectDeploymentDomainFailureStorageDetailsV1, projectDeploymentFailureRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { isRecord } from '@happier-dev/protocol/common/records';
import { computeCanonicalDomainSeparatedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import { isDeploymentTargetLinkActionIdV1, DEPLOYMENT_DEPLOY_ACTION_ID_V1, DEPLOYMENT_TEARDOWN_ACTION_ID_V1, DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { MachineServiceAdoptInputV1Schema } from '@happier-dev/protocol/local/services/adoptionV1';
import { ProjectOpenReceiptPersistenceError, type ProjectOpenReceiptPersistence } from './projectOpenReceiptPersistence';
import { OpenProjectInputV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { carriesNativeConfirmation, type ConfirmationContext } from './nativeConfirmation';


export type PendingDeploymentObservationRequest = Readonly<{
  input: DeploymentDeployIntentInputV1;
  admission: DeploymentPendingAdmissionV1;
  pendingDeploy: import('@happier-dev/protocol').DeploymentPendingDeployV1;
  context: import('@happier-dev/protocol').ActionExecutorContext;
  /** Same domain validator, not a consumer-owned candidate parser. */
  validateOriginalInput(input: DeploymentDeployInputV1,
    context: import('@happier-dev/protocol').ActionExecutorContext): Promise<void>;
}>;

/** A native receipt intent survives transport retries. Its exact input remains
 * the runner's conflict authority; the tuple fits the existing request-id bound. */
function readDeploymentOperationRequestId(actionId: string, input: unknown): string | undefined {
  if (actionId === 'machines.services.adopt') {
    const parsed = MachineServiceAdoptInputV1Schema.safeParse(input);
    if (!parsed.success || parsed.data.mode !== 'apply') return undefined;
    return computeCanonicalDomainSeparatedDigest('happier-deployment-operation-request-v1', [
      'adopt', parsed.data.serverId, parsed.data.machineId, parsed.data.serviceId, parsed.data.requestKey,
    ]);
  }
  return readDeploymentActionOperationRequestIdV1(actionId, input);
}

function readRequestId(actionId: string, input: unknown): string | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const record = input as Readonly<Record<string, unknown>>;
  const candidate = actionId === 'session.spawn_new'
    ? record.creationKey
    : actionId === 'session.handoff'
      ? record.actionRequestId ?? record.requestId
      : record.requestId;
  if (typeof candidate !== 'string') return undefined;
  const normalized = candidate.trim();
  return normalized.length > 0 && normalized.length <= 2_000 ? normalized : undefined;
}

function readInitialDomainRef(
  actionId: string,
  input: unknown,
  requestId: string | undefined,
): ActionOperationDomainRefV1 | undefined {
  if (actionId === 'projects.open') {
    const parsed = OpenProjectInputV1Schema.safeParse(input);
    return parsed.success && parsed.data.source.kind === 'source'
      ? { kind: 'projectOpen', sourceId: parsed.data.source.id } : undefined;
  }
  if (actionId === 'machines.managed.power.set' || actionId === 'machines.managed.delete' || actionId === 'machines.managed.rebuild'
    || actionId === MANAGED_EXEC_ACTION_ID_V1) {
    // The Home-scoped operation concerns this guest even when controller admission
    // fails before the native owner can publish its admitted/enriched reference.
    const parsed = ManagedMachineActionInputSchemasV1[actionId].safeParse(input);
    if (!parsed.success) return undefined;
    return { kind: 'managedMachine', id: 'managedMachineId' in parsed.data ? parsed.data.managedMachineId : parsed.data.managedId };
  }
  if (isDeploymentTargetLinkActionIdV1(actionId)) {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    return parsed.success ? { kind: 'deploymentTargetLink', serverId: parsed.data.serverId,
      environmentId: parsed.data.environmentId, requestKey: parsed.data.requestKey, purpose: 'providerCreate' in parsed.data ? 'create' : 'associate' } : undefined;
  }
  if (!requestId) return undefined;
  if (actionId === 'session.spawn_new') return { kind: 'spawnAttempt' as const, id: requestId };
  if (actionId !== 'session.fork') return undefined;
  const record = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Readonly<Record<string, unknown>>
    : null;
  const strategy = record?.strategy;
  return {
    kind: 'forkRequest' as const,
    id: requestId,
    ...(strategy === 'native' || strategy === 'replay' ? { strategy } : {}),
  };
}

function observeUntilCallerAbort<T>(result: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return result;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    void result.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value); },
      error => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

type HostActionExecutionRequest = Readonly<{
  actionId: string;
  input: unknown;
  semanticInput?: unknown;
  /** Receiving-host metadata for a typed operation arm, never public input. */
  operation?: ActionOperationDeclarationV1;
  response?: Parameters<ActionOperationRunner['observe']>[0]['response'];
  joinEarlierActive?: Parameters<ActionOperationRunner['observe']>[0]['joinEarlierActive'];
  creationContinuationResult?: ManagedCreationContinuationResultPort;
  actionRequestId?: import('@happier-dev/protocol').ActionExecutorContext['actionRequestId'];
  sessionId?: string;
  /** Already admitted receiving-host context, never a public Action input. */
  rpcContext?: ActionOperationRpcContext & ConfirmationContext;
  actionContext?: ActionExecutorContext;
  /** Existing domain owner opens and validates the exact candidate before returning correspondence. */
  recoverPendingDeployment?: () => Promise<import('@happier-dev/protocol/deployments/deploymentActionsV1').DeploymentPendingAdmissionV1 | undefined>;
  existingDeploymentOperationId?: string;
  onOperation?: (operation: ActionOperationSnapshotV1) => void;
  resumeRetained?: true;
  resume?: HostActionOperationExecute;
  execute: HostActionOperationExecute;
}>;

type HostPluginActionExecutionRequest = Readonly<{
  actionId: string;
  title: string;
  operation: ActionOperationDeclarationV1;
  input: unknown;
  response?: 'admission' | 'terminal';
  failureResult?: Parameters<ActionOperationRunner['observe']>[0]['failureResult'];
  requestId?: string;
  sessionId?: string;
  rpcContext?: ActionOperationRpcContext & Pick<RpcActionExecutorContext, 'externalActionExecutionAuthorization'>;
  actionContext?: ActionExecutorContext;
  execute: (context: Readonly<{
    signal: AbortSignal;
    operationProgress: Readonly<{ update: (update: ActionOperationProgressUpdate) => void }>;
    operationAcceptance?: import('@happier-dev/protocol').ActionExecutorContext['operationAcceptance'];
    operationOwnerUpdate?: import('@happier-dev/protocol').ActionExecutorContext['operationOwnerUpdate'];
  }>) => Promise<ActionExecuteResult>;
}>;

type HostActionOperationRequest = Parameters<NonNullable<ActionExecutorDeps['runActionOperation']>>[0]
  & Readonly<{ recoverPendingDeployment?: () => Promise<import('@happier-dev/protocol/deployments/deploymentActionsV1').DeploymentPendingAdmissionV1 | undefined> }>;

export type HostActionOperationRuntime = Readonly<{
  store: ActionOperationStore;
  runner: ActionOperationRunner;
  handlers: ActionOperationRpcHandlers;
  observeExecution: (request: HostActionExecutionRequest) => Promise<ActionExecuteResult>;
  runActionOperation: (request: HostActionOperationRequest) => Promise<ActionExecuteResult>;
  observePluginExecution: (request: HostPluginActionExecutionRequest) => Promise<ActionExecuteResult>;
  attachOwner: (owner: ActionOperationDomainOwner) => () => void;
  activity: LiveWorkProducerV1;
  preparePendingDeploymentObservation(
    request: PendingDeploymentObservationRequest,
  ): Promise<((context: ActionExecutorContext) => Promise<ActionExecuteResult>) | undefined>;
  readRestorePreparation(request: Readonly<{
    operationId: string; context?: ActionOperationRpcContext;
  }>): Promise<ActionOperationSnapshotV1 | null>;
  readDeploymentBackupOperations(request: Readonly<{
    target: DeploymentBackupOperationTarget; context?: ActionOperationRpcContext;
  }>): Promise<readonly DeploymentBackupOperation[]>;
  publishCurrentSnapshot(scope: ActionOperationQueryScope, operationId: string): Promise<void>;
  decideSetupReview: ActionOperationRunner['decideSetupReview'];
  retireProjectFiniteOperations: ActionOperationRunner['retireProjectFiniteOperations'];
  waitForProjectTerminalAttachment: ActionOperationRunner['waitForProjectTerminalAttachment'];
}>;

export function createHostActionOperationRuntime(deps: Readonly<{
  runtimeId?: string;
  /** Exact configured Home binding, shared with the incumbent Session launch owner. */
  serverId?: string;
  machineId: string;
  /** Captured by the actual installed Machine client, never an Action input. */
  custodyBinding?: Readonly<{ serverId: string; installationId: string }>;
  resolveAccountId: () => Promise<string | null>;
  generateOperationId?: () => string;
  onBackupOutcome?: NonNullable<Parameters<typeof createActionOperationStore>[0]>['onBackupOutcome'];
  onInstalledBackupOutcome?: NonNullable<Parameters<typeof createActionOperationStore>[0]>['onInstalledBackupOutcome'];
  publishSnapshot?: (snapshot: ActionOperationSnapshotV1) => void | Promise<void>;
  projectOpenReceiptPersistence?: ProjectOpenReceiptPersistence | null;
  onInspection?: (operation: ActionOperationSnapshotV1) => void;
  supportsCoreCancellation?: (
    actionId: 'session.fork' | 'session.spawn_new' | 'session.handoff' | 'projects.service.relocate',
    input: unknown,
  ) => boolean;
}>): HostActionOperationRuntime {
  const store = createActionOperationStore({
    ...(deps.runtimeId !== undefined ? { runtimeId: deps.runtimeId } : {}),
    ...(deps.onBackupOutcome ? { onBackupOutcome: deps.onBackupOutcome } : {}),
    ...(deps.onInstalledBackupOutcome ? { onInstalledBackupOutcome: deps.onInstalledBackupOutcome } : {}),
    ...(deps.publishSnapshot ? { onSnapshot: deps.publishSnapshot } : {}),
    ...(deps.projectOpenReceiptPersistence !== undefined ? { projectOpenReceiptPersistence: deps.projectOpenReceiptPersistence } : {}),
  });
  const runner = createActionOperationRunner({
    store,
    resolveAction: (rawActionId) => {
      const parsed = ActionIdSchema.safeParse(rawActionId);
      const spec = parsed.success ? getActionSpec(parsed.data) : null;
      return spec?.operation
        ? { actionId: spec.id, title: spec.title, operation: spec.operation,
            ...(spec.operationReentry ? { operationReentry: spec.operationReentry } : {}) }
        : null;
    },
    ...(deps.generateOperationId ? { generateOperationId: deps.generateOperationId } : {}),
  });
  let owner: ActionOperationDomainOwner | null = null;
  const attachedOwners = new Set<ActionOperationDomainOwner>();
  const rebuildOwner = () => {
    const attached = [...attachedOwners];
    if (attached.length === 0) { owner = null; return; }
    const candidates = (scope: Parameters<ActionOperationDomainOwner['get']>[0], id: string) => {
      const retained = store.get(scope, id);
      return retained ? attached.filter(item => item.actionIds.includes(retained.actionId)) : attached;
    };
    const find = async (scope: Parameters<ActionOperationDomainOwner['get']>[0], id: string) => {
      for (const item of candidates(scope, id)) {
        const snapshot = await item.get(scope, id);
        if (owner !== composite) return null;
        if (snapshot) return { item, snapshot };
      }
      return null;
    };
    // An immutable attachment view preserves the existing stale-reader guard.
    const composite: ActionOperationDomainOwner = {
      actionIds: [...new Set(attached.flatMap(item => item.actionIds))],
      async list(scope) { return (await Promise.all(attached.map(item => item.list(scope)))).flat(); },
      async get(scope, id) { return (await find(scope, id))?.snapshot ?? null; },
      async cancel(scope, id, context) {
        const found = await find(scope, id);
        await context?.assertCurrent();
        if (owner !== composite) return null;
        return found?.item.cancel(scope, id, context) ?? null;
      },
      async refreshSetupReview(scope, id) { await (await find(scope, id))?.item.refreshSetupReview?.(scope, id); },
      async decideSetupReview(scope, id, workspace, phase, decision) {
        return (await find(scope, id))?.item.decideSetupReview?.(scope, id, workspace, phase, decision) ?? null;
      },
      async waitForTerminal(scope, id, signal, options) {
        const found = await find(scope, id);
        return found?.item.waitForTerminal ? await found.item.waitForTerminal(scope, id, signal, options) : found?.snapshot ?? null;
      },
      subscribe(input) {
        const unsubscribe = attached.map(item => item.subscribe(input));
        return () => { for (const detach of unsubscribe) detach(); };
      },
    };
    owner = composite;
  };
  const acceptedAttribution = (scope: Readonly<{ accountId: string; machineId: string }>, context?: ActionOperationRpcContext) =>
    !context?.machineAdmission && context?.requesterSessionBootstrap
      ? RequesterWorkAttributionV1Schema.parse(context.requesterSessionBootstrap.attribution)
      : (deps.custodyBinding?.serverId ?? deps.serverId) && context?.machineAdmission
      ? RequesterWorkAttributionV1Schema.parse({ serverId: deps.custodyBinding?.serverId ?? deps.serverId, accountId: scope.accountId,
        machineId: scope.machineId, installationId: context.machineAdmission.installationId })
      : undefined;
  const handlers = createActionOperationRpcHandlers({
    owner: () => owner,
    store,
    runner,
    machineId: deps.machineId,
    resolveAccountId: deps.resolveAccountId,
    ...(deps.custodyBinding ? { onMissingCancellation: async (scope, operationId, context) => {
      if (context.callerInputAuthorization?.binding.actionId !== 'action.operations.cancel') return null;
      const { cancelPendingDeploymentForHost } = await import('@/deployments/pendingDeploy');
      return cancelPendingDeploymentForHost({ scope, operationId, context, custody: deps.custodyBinding! });
    } } : {}),
    ...(deps.onInspection ? { onInspection: deps.onInspection } : {}),
  });

  const resolveObservedScope = async (context?: ActionOperationRpcContext, sessionId?: string) => {
    const admission = context?.machineAdmission;
    const session = !admission ? context?.requesterSessionBootstrap : undefined;
    if (session && (!deps.custodyBinding || session.attribution.installationId !== deps.custodyBinding.installationId
      || !await isServerProfileHomeIdentity(deps.custodyBinding.serverId, session.attribution.serverId))) {
      throw new RpcError(RPC_ERROR_MESSAGES.FORBIDDEN, RPC_ERROR_CODES.FORBIDDEN);
    }
    if (admission && ((!deps.custodyBinding && admission.actorAccountId !== admission.custodianAccountId)
      || (deps.custodyBinding && admission.installationId !== deps.custodyBinding.installationId))) {
      throw new RpcError(RPC_ERROR_MESSAGES.FORBIDDEN, RPC_ERROR_CODES.FORBIDDEN);
    }
    return await resolveActionOperationScope(deps, context, sessionId);
  };

  const observeExecution = async (request: HostActionExecutionRequest): Promise<ActionExecuteResult> => {
    const scope = await resolveObservedScope(request.rpcContext, request.sessionId);
    const deploymentChildIdentity = await readDeploymentArchiveOperationIdentityForHost(request.rpcContext, request.actionId);
    const settleManagedNativeOperation = scope
      && (request.actionId === 'machines.managed.inspect' || request.actionId === 'machines.managed.delete')
      ? (settlement: ManagedNativeOperationSettlement) => {
        if (settlement.controller && (settlement.controller.machineId !== deps.machineId
          || deps.custodyBinding && settlement.controller.installationId !== deps.custodyBinding.installationId)) return;
        // Confirmed native absence ends setup for this same managed Machine.
        // Reuse each admitted invocation's local cancellation owner, including
        // early acquisition phases that have not yet acquired a resource.
        const acquisitionScope = { accountId: scope.accountId, machineId: scope.machineId };
        for (const candidate of settlement.intent === 'delete'
          ? store.list({ ...acquisitionScope, states: ['accepted', 'running'] }).items : []) {
          const acquiring = candidate.domainRef;
          if ((candidate.actionId === 'machines.managed.acquire' || candidate.actionId === 'machines.managed.bootstrap.retry')
            && acquiring?.kind === 'managedMachine' && acquiring.id === settlement.managedId
            && (!acquiring.controller || isDeepStrictEqual(acquiring.controller, settlement.controller))
            && (!acquiring.resource || isDeepStrictEqual(acquiring.resource, settlement.resource))) {
            runner.cancel(acquisitionScope, candidate.operationId);
          }
        }
        const operation = store.findByRequestIdentity(scope,
          settlement.intent === 'delete' ? 'machines.managed.delete' : 'machines.managed.power.set', settlement.requestId);
        const target = operation?.domainRef;
        // Only the retained uncertain invocation is retired. A running native
        // handler, another resource/controller, or terminal history is untouched.
        if (!operation || operation.state !== 'running' || operation.observation?.kind !== 'outcome_uncertain'
          || operation.observation.code !== 'action_outcome_unknown' || target?.kind !== 'managedMachine'
          || target.id !== settlement.managedId || !isDeepStrictEqual(target.controller, settlement.controller)
          || !isDeepStrictEqual(target.resource, settlement.resource)) return;
        if (settlement.succeeded) store.succeed(operation.operationId, { kind: 'accepted', managedId: settlement.managedId,
          intentRevision: settlement.intentRevision, operation: { operationId: operation.operationId } });
        else store.fail(operation.operationId, { errorCode: 'native_intent_unconfirmed', error: 'native_intent_unconfirmed' });
      } : undefined;
    const actionId = ActionIdSchema.safeParse(request.actionId);
    const spec = actionId.success ? getActionSpec(actionId.data) : null;
    if (!scope || !spec || !(request.operation ?? spec.operation)
      || isDeploymentPreviewActionOperationBypassV1(request.actionId, request.input)) {
      // Actions without a host operation consume their carried review in the action executor.
      if (!scope && (request.operation ?? spec?.operation)
        && carriesNativeConfirmation(request.actionId, request.rpcContext)) return { ok: false,
        errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      return await request.execute({
        signal: new AbortController().signal,
        operationProgress: { update: () => undefined },
        operationOwnerUpdate: { update: () => undefined },
        ...(settleManagedNativeOperation ? { settleManagedNativeOperation } : {}),
      });
    }
    const attribution = acceptedAttribution(scope, request.rpcContext);
    let deploymentTokenOrigin: ReturnType<typeof readDeploymentTokenOperationOrigin>;
    if (isDeploymentTokenWorkActionId(request.actionId)) {
      const work = DeploymentActionInputSchemasV1[request.actionId].safeParse(request.input);
      deploymentTokenOrigin = readDeploymentTokenOperationOrigin({ actionId: request.actionId, scope, context: request.rpcContext,
        environmentId: work.success ? work.data.environmentId : undefined });
    }
    const cancellableActionId = request.actionId === 'session.fork'
      || request.actionId === 'session.spawn_new'
      || request.actionId === 'session.handoff'
      || request.actionId === 'projects.service.relocate'
      ? request.actionId
      : null;
    const deploymentRequestId = readDeploymentOperationRequestId(request.actionId, request.input);
    const requestId = deploymentRequestId || request.actionRequestId?.trim()
      || readRequestId(request.actionId, request.input);
    const retainedOperation = request.actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && requestId
      ? store.findByRequestIdentity(scope, request.actionId, requestId) : null;
    const retainedTeardown = retainedOperation ? store.readRetainedTeardownExecution(scope, retainedOperation.operationId) : undefined;
    if (request.resumeRetained && !retainedTeardown) {
      if (retainedOperation?.domainRef?.kind === 'deployment') return { ok: false,
        errorCode: 'action_operation_unavailable', error: 'action_operation_unavailable' };
      return request.execute({ signal: new AbortController().signal, operationProgress: { update() {} },
        operationOwnerUpdate: { update() {} } });
    }
    let restoredDeploymentOperationId: string | undefined;
    if (request.actionId === 'deployments.deploy' && requestId && request.recoverPendingDeployment && deps.custodyBinding
      && !store.findByRequestIdentity(scope, request.actionId, requestId)) {
      const restored = await request.recoverPendingDeployment();
      if (restored) {
        if (restored.requesterAccountId !== scope.accountId || restored.controller.machineId !== scope.machineId
          || restored.controller.installationId !== deps.custodyBinding.installationId
          || !await isServerProfileHomeIdentity(deps.custodyBinding.serverId, restored.serverId)) {
          throw new RpcError(RPC_ERROR_MESSAGES.FORBIDDEN, RPC_ERROR_CODES.FORBIDDEN);
        }
        restoredDeploymentOperationId = restored.actionOperationId;
      }
      // A reader may have yielded while another ordinary request was admitted;
      // the incumbent runner remains the sole conflict/rejoin authority.
    }
    const domainRef = readInitialDomainRef(request.actionId, request.input, requestId);
    const teardown = request.actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1
      ? DeploymentActionInputSchemasV1['deployments.teardown'].safeParse(request.input) : null;
    let operationInput = request.input;
    if (request.resumeRetained && teardown?.success && retainedOperation && !('contentArtifactId' in teardown.data)) {
      const original = store.readDeploymentInvocationInput(scope, retainedOperation.operationId);
      if (!original || typeof original !== 'object' || Array.isArray(original)) return { ok: false,
        errorCode: 'action_operation_unavailable', error: 'action_operation_unavailable' };
      operationInput = { ...original, ...teardown.data };
    }
    const operationContext = request.actionContext ?? buildActionExecutorContextForRpc({ ...request.rpcContext, actionId: spec.id });
    const originRunId = readActionWorkflowOriginRunIdV1(operationContext);
    const serverId = deps.custodyBinding?.serverId ?? deps.serverId;
    let observedOperationId: string | undefined;
    const execution = runner.observe({
      actionId: request.actionId,
      ...(request.creationContinuationResult ? { readCreationContinuationResult: request.creationContinuationResult.read } : {}),
      ...(request.response ? { response: request.response } : {}),
      ...(request.joinEarlierActive ? { joinEarlierActive: request.joinEarlierActive } : {}),
      ...(request.operation || request.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1 || request.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 ? { action: { actionId: spec.id,
        title: spec.title, operation: request.operation ?? spec.operation,
        ...(request.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 ? {
          operationReentry: (snapshot: ActionOperationSnapshotV1, input?: unknown) => {
            if (snapshot.observation?.kind !== 'review_required' || snapshot.observation.code !== 'restore_snapshot_not_confirmed')
              return 'replay' as const;
            const prior = DeploymentActionInputSchemasV1[DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1].safeParse(
              store.readDeploymentInvocationInput(scope, snapshot.operationId));
            const next = DeploymentActionInputSchemasV1[DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1].safeParse(input);
            if (!prior.success || prior.data.mode !== 'confirm' || !next.success || next.data.mode !== 'confirm'
              || prior.data.snapshot === false || next.data.snapshot !== false) return 'replay' as const;
            const { snapshot: _priorChoice, ...priorIntent } = prior.data;
            const { snapshot: _nextChoice, ...nextIntent } = next.data;
            return isDeepStrictEqual(priorIntent, nextIntent) ? 'resume' as const : 'replay' as const;
          },
        } : {}),
        ...(request.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1 ? {
          operationReentry: () => 'freshEquivalentInput' as const,
        } : {}),
      } } : {}),
      scope,
      actor: deriveActionActorV1(operationContext, spec.id),
      ...(originRunId !== undefined ? { originRunId } : {}),
      ...(restoredDeploymentOperationId ? { restoredDeploymentOperationId } : {}),
      ...(request.existingDeploymentOperationId ? { existingDeploymentOperationId: request.existingDeploymentOperationId } : {}),
      ...(attribution ? { requesterWorkAttributionV1: attribution } : {}),
      ...(request.rpcContext?.externalActionExecutionAuthorization
        ? { requesterOperationAuthorization: request.rpcContext.externalActionExecutionAuthorization } : {}),
      ...(requestId ? { requestId } : {}),
      ...(carriesNativeConfirmation(request.actionId, request.rpcContext) ? { rejoinPendingApproval: true as const } : {}),
      ...(request.rpcContext?.approvedActionReplay ? { approvedActionReplay: request.rpcContext.approvedActionReplay } : {}),
      input: operationInput,
      semanticInput: request.resumeRetained ? request.input : request.semanticInput,
      ...(request.resumeRetained ? { resumeRetained: true as const } : {}),
      ...(deploymentChildIdentity ? { deploymentChildIdentity } : {}),
      ...(deploymentTokenOrigin ? { deploymentTokenOrigin } : {}),
      onOperation: operation => {
        observedOperationId = operation.operationId;
        if (teardown?.success && 'contentArtifactId' in teardown.data) store.retainTeardownExecution(scope, operation.operationId,
          { execute: request.execute, ...(request.resume ? { resume: request.resume } : {}) });
        request.onOperation?.(operation);
      },
      ...(domainRef ? { domainRef } : {}),
      cancellation: request.actionId === 'workspace.files.replace'
        || isProjectCheckoutRemovalActionIdV1(request.actionId)
        || request.actionId === 'projects.script.run' || request.actionId === 'projects.compute.exec' || request.actionId === 'projects.prepare'
        || request.actionId === 'machines.managed.power.set' || request.actionId === 'machines.managed.delete'
        || request.actionId === MANAGED_EXEC_ACTION_ID_V1
        || request.actionId === 'machines.managed.acquire' || request.actionId === 'machines.managed.bootstrap.retry'
        || request.actionId === MACHINE_PRESET_PREPARE_ACTION_ID_V1
        || (isOrdinaryMachineSetupNativeActionIdV1(request.actionId) && request.actionId !== MACHINE_SETUP_PLAN_ACTION_ID_V1)
        || request.actionId === 'machines.setup.adminAccess.set' || request.actionId === 'machines.reboot'
        || request.actionId === 'machines.services.exec'
        || request.actionId === 'deployments.backups.restore'
        || (request.rpcContext?.externalActionExecutionAuthorization
          ? request.rpcContext.externalActionExecutionAuthorization.binding.deploymentChildRoot === true
          : isDeploymentChildEffectActionIdV1(request.actionId))
        || request.operation?.cancellation === 'supported'
        || (cancellableActionId && deps.supportsCoreCancellation?.(cancellableActionId, request.input) === true)
        ? 'supported'
        : 'unsupported',
      execute: async ({ actionRequestId, resumeActionRequest, signal, retainRequesterOperation, earlierActiveResult, updateProgress, publishOwnerUpdate, operationAcceptance, onCancellationRequested, requesterWorkAttributionV1, operationReview, restartUserServices }) => {
        // The admitted Environment is available before review, native work, or a receipt.
        // A retained invocation already owns its subject, including any exact receipt.
        if (serverId && observedOperationId && isDeploymentActionIdV1(request.actionId)
          && !store.get(scope, observedOperationId)?.domainRef) {
          const parsed = DeploymentActionInputSchemasV1[request.actionId].safeParse(operationInput);
          if (parsed.success && 'environmentId' in parsed.data && parsed.data.environmentId) {
            publishOwnerUpdate({ domainRef: { kind: 'deploymentEnvironment', serverId, environmentId: parsed.data.environmentId } });
          }
        }
        const execute = resumeActionRequest && retainedTeardown
          ? retainedTeardown.resume ?? retainedTeardown.execute : request.execute;
        const result = await execute({
          ...(requesterWorkAttributionV1 ? { requesterWorkAttributionV1 } : {}),
          // Receipt correspondence is not a replacement for original-root correlation.
          ...(deploymentRequestId ? !retainedTeardown && request.actionRequestId ? { actionRequestId: request.actionRequestId } : {}
            : actionRequestId ? { actionRequestId } : {}),
          ...(resumeActionRequest ? { resumeActionRequest } : {}),
          signal,
          ...(retainRequesterOperation ? { retainRequesterOperation } : {}),
          ...(earlierActiveResult ? { earlierActiveResult } : {}),
          operationProgress: { update: updateProgress },
          operationOwnerUpdate: { update: publishOwnerUpdate },
          operationCancellation: { onRequest: onCancellationRequested },
          operationReview,
          ...(restartUserServices ? { restartUserServices } : {}),
          ...(settleManagedNativeOperation ? { settleManagedNativeOperation } : {}),
          ...(operationAcceptance ? { operationAcceptance } : {}),
        });
        if (isDeploymentDomainChildActionIdV1(request.actionId) && !result.ok && serverId && observedOperationId) {
          const input = DeploymentActionInputSchemasV1[request.actionId].safeParse(request.input);
          if (input.success) {
            // A DNS preview verify names no Domain yet; its failure keeps the Environment-only recovery facts.
            const domainId = 'domainId' in input.data ? input.data.domainId : undefined;
            const address = { environmentId: input.data.environmentId, domainId };
            const native = { ...address, step: 'native_execution' as const };
            const storedDetails = projectDeploymentDomainFailureStorageDetailsV1(result.errorCode, result.details);
            const authored = isRecord(storedDetails) ? storedDetails : {};
            // Keep the owner's closed refusal arm before supplying a step for legacy native facts.
            const details = DeploymentDomainFailureDetailsV1Schema.safeParse({ ...address, ...authored }).data
              ?? DeploymentDomainFailureDetailsV1Schema.safeParse({ ...native, ...authored }).data;
            const diagnostic = details?.environmentId === address.environmentId && details.domainId === domainId ? details
              : authored.requiredFact === deploymentEnvironmentNeedsOwnerV1.requiredFact ? { ...native, requiredFact: authored.requiredFact } : native;
            const recovery = { ...projectDeploymentFailureRecoveryV1(diagnostic, result.errorCode), ...diagnostic };
            const withOperation = { ...recovery, operation: { serverId, machineId: scope.machineId, operationId: observedOperationId } };
            // A closed refusal need not duplicate the address of the operation that retains it.
            return { ...result, details: domainId === undefined ? withOperation
              : DeploymentDomainFailureDetailsV1Schema.safeParse(withOperation).data ?? recovery };
          }
        }
        return result;
      },
    }).catch((error: unknown): ActionExecuteResult => {
      if (!(error instanceof ProjectOpenReceiptPersistenceError)) throw error;
      return error.failure;
    });
    // The keyed Session startup remains daemon-owned after its caller leaves.
    // Detach only this transport waiter; a retry can rejoin the same execution.
    const result = await (request.actionId === 'session.spawn_new'
      ? observeUntilCallerAbort(execution, request.rpcContext?.signal)
      : execution);
    if (request.creationContinuationResult && observedOperationId) {
      const retained = store.readCreationContinuationResult(scope, observedOperationId);
      if (retained) request.creationContinuationResult.restore(retained);
    }
    if (request.actionId === 'session.spawn_new' && result.ok && serverId && observedOperationId) {
      const pending = SessionSpawnNewActionResultV1Schema.safeParse(result.result);
      if (pending.success && pending.data.type === 'pending') {
        return { ...result, result: { ...pending.data,
          operation: { serverId, machineId: scope.machineId, operationId: observedOperationId } } };
      }
    }
    if (request.actionId === 'deployments.deploy' && result.ok && serverId && observedOperationId) {
      const pending = DeploymentReceiptResultV1Schema.safeParse(result.result);
      if (pending.success && pending.data.ok && 'kind' in pending.data && pending.data.kind === 'pending'
        && pending.data.actionOperationId === observedOperationId) {
        return { ...result, result: { ...pending.data,
          operation: { serverId, machineId: scope.machineId, operationId: observedOperationId } } };
      }
    }
    return result;
  };

  const runActionOperation = async (request: HostActionOperationRequest) => {
    return runHostActionOperation(observeExecution, request);
  };

  /** Prepares observation, not execution or a new request identity. The original
   * prepared input never leaves the private runtime/domain validator corridor. */
  const preparePendingDeploymentObservation = async (request: PendingDeploymentObservationRequest) => {
    const context: RpcActionExecutorContext = request.context;
    const scope = await resolveObservedScope(context, context.defaultSessionId ?? undefined);
    const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
    const binding = context.externalActionExecutionAuthorization?.binding;
    const admission = request.admission;
    if (!scope || !binding || !requester || !await requester.isCurrent() || context.signal?.aborted
      || binding.actionId !== 'deployments.deploy' || !deps.custodyBinding
      || binding.accountId !== scope.accountId || admission.requesterAccountId !== scope.accountId
      || binding.machineId !== scope.machineId || admission.controller.machineId !== scope.machineId
      || binding.installationId !== deps.custodyBinding.installationId
      || admission.controller.installationId !== deps.custodyBinding.installationId
      || admission.serverId !== binding.serverIdentityId
      || !await isServerProfileHomeIdentity(deps.custodyBinding.serverId, binding.serverIdentityId)
      || admission.requestKey !== request.input.requestKey) throw new RpcError('action_forbidden', 'action_forbidden');
    const requestId = readDeploymentOperationRequestId('deployments.deploy', request.input);
    const existing = requestId ? store.findByRequestIdentity(scope, 'deployments.deploy', requestId) : null;
    if (!existing) return undefined;
    if (existing.operationId !== admission.actionOperationId) throw new RpcError('deployment_conflict', 'deployment_conflict');
    const childIdentity = await readDeploymentArchiveOperationIdentityForHost(context, 'deployments.deploy');
    const tokenOrigin = readDeploymentTokenOperationOrigin({ actionId: 'deployments.deploy', scope, context,
      environmentId: request.input.environmentId });
    if (!store.hasMatchingDeploymentChildIdentity(existing.operationId, childIdentity)
      || !store.hasMatchingDeploymentTokenOrigin(existing.operationId, tokenOrigin)) {
      throw new RpcError('action_request_input_conflict', 'action_request_input_conflict');
    }
    const original = DeploymentDeployInputV1Schema.safeParse(store.readDeploymentInvocationInput(scope, existing.operationId));
    if (!original.success || original.data.serverId !== request.input.serverId
      || original.data.environmentId !== request.input.environmentId || original.data.requestKey !== request.input.requestKey
      || request.input.targetLinkId !== undefined && original.data.targetLinkId !== request.input.targetLinkId
      || original.data.pendingDeploy && !isDeepStrictEqual(original.data.pendingDeploy, request.pendingDeploy)) {
      throw new RpcError('deployment_conflict', 'deployment_conflict');
    }
    await request.validateOriginalInput(original.data, context);
    return async (currentContext: import('@happier-dev/protocol').ActionExecutorContext): Promise<ActionExecuteResult> => {
      await request.validateOriginalInput(original.data, currentContext);
      return observeExecution({ actionId: 'deployments.deploy', input: original.data,
        rpcContext: currentContext, existingDeploymentOperationId: existing.operationId,
        ...(currentContext.actionRequestId ? { actionRequestId: currentContext.actionRequestId } : {}),
        ...(currentContext.defaultSessionId ? { sessionId: currentContext.defaultSessionId } : {}),
        execute: async () => ({ ok: false, errorCode: 'action_operation_unavailable', error: 'action_operation_unavailable' }),
      });
    };
  };

  const observePluginExecution = async (request: HostPluginActionExecutionRequest): Promise<ActionExecuteResult> => {
    const scope = await resolveObservedScope(request.rpcContext, request.sessionId);
    if (!scope) {
      return await request.execute({
        signal: new AbortController().signal,
        operationProgress: { update: () => undefined },
      });
    }
    const attribution = acceptedAttribution(scope, request.rpcContext);
    const operationContext = request.actionContext ?? buildActionExecutorContextForRpc({ ...request.rpcContext, actionId: 'action.invoke' });
    const originRunId = readActionWorkflowOriginRunIdV1(operationContext);
    const authorization = operationContext.externalActionExecutionAuthorization;
    return await runner.observe({
      actionId: request.actionId,
      ...(authorization ? { requesterOperationAuthorization: authorization } : {}),
      ...(request.response ? { response: request.response } : {}),
      cancellation: request.operation.cancellation,
      action: {
        actionId: request.actionId,
        title: request.title,
        operation: request.operation,
      },
      scope,
      actor: deriveActionActorV1(operationContext, 'action.invoke'),
      ...(originRunId !== undefined ? { originRunId } : {}),
      ...(attribution ? { requesterWorkAttributionV1: attribution } : {}),
      ...(request.requestId ? { requestId: request.requestId } : {}),
      input: request.input,
      ...(request.failureResult ? { failureResult: request.failureResult } : {}),
      execute: async ({ signal, updateProgress, operationAcceptance, publishOwnerUpdate }) => await request.execute({
        signal,
        operationProgress: { update: updateProgress },
        operationAcceptance,
        operationOwnerUpdate: { update: update => {
          publishOwnerUpdate(update);
          if (update.progress) operationContext.operationOwnerUpdate?.update({ progress: update.progress });
        } },
      }),
    });
  };

  const attachOwner = (next: ActionOperationDomainOwner): (() => void) => {
    if (attachedOwners.has(next)) throw new Error('action_operation_domain_owner_already_attached');
    attachedOwners.add(next);
    rebuildOwner();
    const published = new Set<string>();
    const unsubscribe = next.subscribe({
      resolveScope: async () => {
        const accountId = await deps.resolveAccountId();
        return accountId ? { accountId, machineId: deps.machineId } : null;
      },
      publishSnapshot: snapshot => {
        if (!attachedOwners.has(next)) return;
        published.add(snapshot.operationId);
        store.project(snapshot);
      },
    });
    return () => {
      unsubscribe();
      if (attachedOwners.delete(next)) {
        rebuildOwner();
        // The App hears that an operation ended and then reads how; the owner may have left by then.
        store.releaseSettledOwnerProjections(published);
        store.removeOwnerProjections(next.actionIds.filter(id => !owner?.actionIds.includes(id)));
      }
    };
  };
  const decideSetupReview: typeof runner.decideSetupReview = async (scope, id, workspace, phase, decision) => {
    const current = owner;
    const retained = store.get(scope, id);
    if (current && (!retained || current.actionIds.includes(retained.actionId))) {
      const projected = await current.get(scope, id);
      if (current !== owner) return null;
      if (projected) {
        const result = await current.decideSetupReview?.(scope, id, workspace, phase, decision) ?? null;
        if (current !== owner) return null;
        if (result) store.project(result);
        return result;
      }
    }
    return await runner.decideSetupReview(scope, id, workspace, phase, decision);
  };
  const activity: LiveWorkProducerV1 = Object.freeze({ read: store.readLiveWork, subscribe: store.subscribe });
  return Object.freeze({ store, runner, handlers, observeExecution, runActionOperation, observePluginExecution, attachOwner, activity,
    preparePendingDeploymentObservation,
    /** Restore evidence stays under the same requester/Machine custody as its
     * existing Action operation; another Account cannot select it by ID. */
    async readRestorePreparation(request: Readonly<{ operationId: string; context?: ActionOperationRpcContext }>) {
      const scope = await resolveObservedScope(request.context);
      return scope ? store.get(scope, request.operationId) : null;
    },
    async readDeploymentBackupOperations(request: Readonly<{
      target: DeploymentBackupOperationTarget; context?: ActionOperationRpcContext;
    }>) {
      const scope = await resolveObservedScope(request.context);
      return scope ? store.readDeploymentBackupOperations(scope, request.target) : [];
    },
    /** Await the incumbent Account-mode publisher before an irreversible
     * boundary can destroy this daemon's only copy of the admitted snapshot. */
    async publishCurrentSnapshot(scope: Parameters<typeof store.get>[0], operationId: string): Promise<void> {
      const snapshot = store.get(scope, operationId);
      if (snapshot) await deps.publishSnapshot?.(snapshot);
    },
    decideSetupReview,
    retireProjectFiniteOperations: runner.retireProjectFiniteOperations,
    waitForProjectTerminalAttachment: runner.waitForProjectTerminalAttachment });
}

/** All receiving hosts adapt admitted effects to the same runner and requester lifetime. */
export async function runHostActionOperation(
  observeExecution: HostActionOperationRuntime['observeExecution'],
  request: HostActionOperationRequest,
  rpcContext?: ActionOperationRpcContext,
): Promise<ActionExecuteResult> {
  const context: RpcActionExecutorContext = request.context;
  // The contributed receiver owns the operation. Keep the caller's progress
  // and lifetime attached until that receiver creates it.
  if (request.actionId === ACTION_INVOKE_ACTION_ID_V1) return request.execute(context);
  // The finite Project owner reviews placement before creating its operation.
  // Wrapping it here accepts refused work and loses its retained setup review.
  if (Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, request.actionId)) return request.execute(context);
  // Ordinary Open relays still observe at the native receiver. Installed
  // carried confirmation observes here before policy; the receiver consumes
  // that same private acceptance rather than joining its own invocation.
  if ((request.actionId === 'projects.open' || request.actionId === 'localServices.launcher.start')
    && !carriesNativeConfirmation(request.actionId, context)) return request.execute(context);
  if (context.operationAcceptance?.actionId === request.actionId) return request.execute(context);
  const resume = request.resume;
  const workflowCaller = context.actionCaller?.kind === 'workflowRun'
    || Boolean(context.externalActionExecutionAuthorization?.binding.workflowActionOrigin);
  const workflowOperationReceipt = isMachineSetupOperationActionIdV1(request.actionId);
  // Spawn's declared receipt carries the child or the owner's refusal. The
  // runner already handles terminal and committed-Session observation for it.
  const toolOperationReceipt = (context.surface === 'agent' || context.surface === 'mcp')
    && !workflowCaller && !isSessionSpawnNewActionIdV1(request.actionId) && !isManagedCreationAcquisition(context);
  const creationContinuationResult = readManagedCreationContinuationResultPort(context);
  const observesExecWake = isReviewedManagedExecWake(request.actionId, request.input, context);
  const binding = context.externalActionExecutionAuthorization?.binding;
  // Enrollment consumes the guest's administrator policy result on the same call.
  const observesEnrollmentAdmin = request.actionId === MACHINE_ADMIN_ACCESS_SET_ACTION_ID_V1
    && binding?.actionId === MACHINE_ADMIN_ACCESS_SET_ACTION_ID_V1 && binding.managedContinuation !== undefined;
  return observeExecution({ actionId: request.actionId, input: request.input, semanticInput: request.semanticInput,
    rpcContext: rpcContext ?? context, actionContext: context,
    ...(creationContinuationResult ? { creationContinuationResult } : {}),
    ...(observesExecWake || observesEnrollmentAdmin ? { response: 'terminal' as const }
      // Setup completion retains this host receipt before observing terminal
      // output, regardless of whether the Workflow originated from UI, Agent,
      // MCP, or PAT (`api`). Other Workflow Actions retain their own declared
      // result shape.
      : ((workflowCaller && workflowOperationReceipt) || toolOperationReceipt)
        && !context.approvedActionReplay
      ? { response: 'admission' as const } : {}),
    ...(request.resumeRetained ? { resumeRetained: true as const } : {}),
    ...(resume ? { resume: (operation: Parameters<HostActionOperationExecute>[0]) => resume({ ...context, ...operation }) } : {}),
    ...(request.recoverPendingDeployment ? { recoverPendingDeployment: request.recoverPendingDeployment } : {}),
    ...(context.actionRequestId ? { actionRequestId: context.actionRequestId } : {}),
    ...(context.defaultSessionId ? { sessionId: context.defaultSessionId } : {}),
    execute: async operation => {
      // The effect owns its lifetime after admission, including the private
      // requester ports needed to publish its real terminal fact.
      const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
      const retained = await requester?.retainForOperation?.(operation.signal);
      const release = retained ? () => retained.dispose()
        : requester?.retain() ?? retainRequesterTokenAccountProjection(context.externalActionExecutionAuthorization);
      const authorization = retained?.authorization ?? context.externalActionExecutionAuthorization;
      if (release && authorization && operation.retainRequesterOperation) {
        operation.retainRequesterOperation(authorization, release);
      }
      // Observation attributes every operation, including a person's click.
      // That stored attribution is not new Agent provenance for the invocation.
      // Preserve only attribution already carried by its admitted Action context.
      const { requesterWorkAttributionV1: _observedAttribution, retainRequesterOperation: _retainedRequester, ...operationContext } = operation;
      try { return await request.execute({ ...context, ...operationContext,
        ...(retained ? { externalActionExecutionAuthorization: retained.authorization } : {}) }); }
      finally {
        if (!operation.retainRequesterOperation) {
          try { await release?.(); }
          catch (error) { logger.warn('Action invocation requester cleanup failed', error); }
        }
      }
    },
  });
}
