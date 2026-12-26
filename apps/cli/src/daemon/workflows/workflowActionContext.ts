import type { ActionExecutorContext, WorkflowAcceptedAuthorizationV1, WorkflowAcceptedOriginV1, WorkflowAcceptedSnapshotV1, WorkflowActionLeafV1, WorkflowProjectTargetV1 } from '@happier-dev/protocol';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { AutomationRunCause } from '@happier-dev/protocol/automations/run-cause';
import { materializeActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { ReviewRoundBindingV1Schema } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { resolveWorkflowInvocationStructureV1, type WorkflowInvocationBindingRowV1 } from '@happier-dev/protocol/workflows/workflowInvocationStructureV1';
import { resolveWorkflowAcceptedStepSelectionV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import type { RequesterWorkAttributionV1 } from '../lifecycle/requesterWorkAttribution';
import type { createCredentialedWorkflowMaterializationHostV1 } from '@/session/actions/workflowMaterializationHost';
import {
  getActiveAccountSettingsSnapshot,
  getActiveAccountSettingsSnapshotLifetimeToken,
} from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { isWorkflowStepOfOwner, type WorkflowActionAdmission } from './workflowActionAdmission';
import { readWorkflowRunRequesterStartV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import { admitAcceptedWorkflowRunAuthorization } from '@/daemon/sessionEncryption/acceptedWorkflowRunAuthorization';
import { projectExternalActionRequesterHttpAuthorization } from '@/api/externalActionExecutionAuthorization';

/** Says which of the starting Run's limits a step works under, so a missing tool is no riddle. */
export function describeWorkflowCallerLimits({ callerLimits }: Pick<WorkflowAcceptedAuthorizationV1, 'callerLimits'>): string | undefined {
  const { workspaceWrites, onlyTools } = callerLimits ?? {};
  const limits = [...(workspaceWrites ? ['may not change files'] : []),
    ...(onlyTools ? [onlyTools.length ? `may use only these tools: ${onlyTools.join(', ')}` : 'may not use tools'] : [])];
  return limits.length ? `The Run that started this Workflow ${limits.join(' and ')}. This step has the same limits.` : undefined;
}

/** Host-private context from an accepted Workflow execution, never Action input. */
export function buildWorkflowActionContext(execution: Readonly<{
  runId: string;
  source?: WorkflowAcceptedSnapshotV1['source'];
  /** Where the step stands: `$root`, or the Workflow inside this one that holds it. */
  sourceKey?: string;
  frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
  invocationRecordId?: string;
  workDepth?: number;
  authorization: WorkflowAcceptedAuthorizationV1;
  origin?: WorkflowAcceptedOriginV1;
  automationId?: string;
  automationCause?: AutomationRunCause;
  sessionStartup?: true;
  approvalProfileId?: string | null;
  workflowApprovalProfileSource?: ActionExecutorContext['workflowApprovalProfileSource'];
  workspace?: Readonly<{ machineId: string; workspaceRefId?: string }>;
  sessionAttentionProjectId?: string | null;
  signal?: AbortSignal;
}>, requesterWorkAttributionV1?: RequesterWorkAttributionV1): ActionExecutorContext {
  const original = readWorkflowRunRequesterStartV1(execution.authorization) ? undefined
    : admitAcceptedWorkflowRunAuthorization(execution.authorization.externalActionExecutionAuthorization, execution.runId);
  const binding = original?.binding;
  if (execution.authorization.principal.kind === 'api' && (!original || !binding || 'authentication' in binding)) {
    throw Object.assign(new Error('run_access_denied'), { code: 'run_access_denied' });
  }
  const starter = execution.origin?.authenticatedStarterV1;
  const starterSurface = execution.origin?.actionPolicy?.surface;
  const originSessionId = execution.origin?.originSessionId;
  const automationId = execution.automationId ?? (execution.source?.kind === 'automation' ? execution.source.automationId : undefined);
  const approvalProfileId = execution.approvalProfileId !== undefined
    ? execution.approvalProfileId : execution.origin?.actionPolicy?.approvalProfileId;
  const approvalProfileSource = execution.workflowApprovalProfileSource
    ?? (execution.approvalProfileId === undefined ? execution.origin?.actionPolicy?.approvalProfileSource : undefined);
  const approvalProfileTeamOrGroupDerived = execution.approvalProfileId === undefined
    && execution.origin?.actionPolicy?.approvalProfileTeamOrGroupDerived === true;
  // Automated starts retain the Account's attribution. Only Run Now carries the person's direction.
  const unattendedSessionStartup = execution.sessionStartup === true
    && execution.automationCause !== undefined && execution.automationCause.kind !== 'manual';
  const personStarted = starter !== undefined && !unattendedSessionStartup;
  const startApprovedBy = starter === undefined ? execution.origin?.startApprovedBy?.accountId : undefined;
  const ownerAccountId = starter?.requester.accountId ?? startApprovedBy;
  const { source, frozenChildrenSavedBy, origin } = execution;
  const savedByOwner = (by?: 'person') => ownerAccountId !== undefined && source !== undefined
    && isWorkflowStepOfOwner({ source, frozenChildrenSavedBy, origin }, execution.sourceKey, ownerAccountId, by);
  const stepSavedByOwner = savedByOwner();
  // The owner chose the profile when they saved it in the step or its Workflow. One their Agent saved is still a change.
  const approvalProfileChange = !personStarted && execution.approvalProfileId !== undefined
    && !((approvalProfileSource === 'step' || approvalProfileSource === 'workflow') && savedByOwner('person'))
    && (execution.approvalProfileId !== (origin?.actionPolicy?.approvalProfileId ?? null)
      || origin?.actionPolicy?.approvalProfileTeamOrGroupDerived === true);
  const attribution = execution.origin?.actionRequestAttributionV1 ?? (starter && originSessionId
    ? { ...starter, persona: { serverId: starter.requester.serverId, sessionId: originSessionId }, origin: null }
    : undefined);
  const causeSourceProjectId = execution.automationCause?.kind === 'trigger'
    && execution.automationCause.triggerKind === 'sessionLifecycle'
    && execution.automationCause.evidence.event === 'userActionRequired'
    && typeof execution.automationCause.evidence.sourceProjectId === 'string'
    && execution.automationCause.evidence.sourceProjectId.trim().length > 0
    ? execution.automationCause.evidence.sourceProjectId.trim()
    : undefined;
  const sessionAttentionProjectId = execution.sessionAttentionProjectId !== undefined
    ? execution.sessionAttentionProjectId
    : causeSourceProjectId;
  return {
    surface: 'agent' as const,
    authority: 'account_automation' as const,
    ...(original && binding ? {
      externalActionExecutionAuthorization: original,
      ...(!('authentication' in binding) ? { externalActionCredential: { accountId: binding.accountId, principalId: binding.principalId,
        credentialId: binding.credentialId, grant: binding.grant } } : {}),
      externalActionTarget: binding.target,
      runtimeAccountId: binding.accountId,
    } : {}),
    ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
    ...(approvalProfileSource ? { workflowApprovalProfileSource: approvalProfileSource } : {}),
    ...(approvalProfileId === undefined ? {} : { approvalProfileTeamOrGroupDerived }),
    ...(approvalProfileChange ? { approvalProfileChange: true } : {}),
    actionCaller: {
      kind: 'workflowRun' as const,
      runId: execution.runId,
      ...(automationId !== undefined && execution.automationCause ? {
        automation: { automationId, cause: execution.automationCause },
      } : {}),
      ...(execution.source && 'definitionId' in execution.source && execution.source.definitionId
        ? { workflowId: execution.source.definitionId } : {}),
      authorization: execution.authorization,
      ...(stepSavedByOwner ? { stepSavedByOwner: true as const } : {}),
      // A person's press or command can start the Run through a plugin's Action; only then does a plugin's start name a starter.
      ...(startApprovedBy || personStarted && starterSurface === 'plugin' ? { startApprovedByOwner: true as const } : {}),
      ...(execution.origin?.invokedByOwner ? { invokedByOwner: true as const } : {}),
      ...(starter && !execution.origin?.actionRequestAttributionV1 ? {
        authenticatedStarterV1: starter,
        ...(personStarted && (starterSurface === 'cli' || starterSurface === 'ui')
          ? { authenticatedStarterPolicySurface: starterSurface } : {}),
      } : {}),
    },
    executionRunWorkflowRunId: execution.runId,
    ...(execution.automationCause ? { workflowAutomationCause: execution.automationCause } : {}),
    ...(sessionAttentionProjectId !== undefined ? { sessionAttentionProjectId } : {}),
    ...(execution.invocationRecordId ? { workflowSessionInput: {
      purpose: 'invocation' as const, runId: execution.runId, invocationRecordId: execution.invocationRecordId,
      ...(execution.workDepth === undefined ? {} : { workDepth: execution.workDepth }),
    } } : {}),
    ...(attribution ? {
      actionRequestAttributionV1: materializeActionRequestAttributionV1(attribution),
    } : {}),
    ...(requesterWorkAttributionV1 ? { requesterWorkAttributionV1 } : {}),
    ...(execution.workspace ? { executionRunTargetMachineId: execution.workspace.machineId } : {}),
    callerPermissionMode: execution.authorization.admittedPermissionCeiling,
    ...(execution.authorization.machineDriveReach ? { machineDriveReach: execution.authorization.machineDriveReach } : {}),
    ...(execution.authorization.machineDriveReachCallerMachineId ? { machineDriveReachCallerMachineId: execution.authorization.machineDriveReachCallerMachineId } : {}),
    ...(execution.signal ? { signal: execution.signal } : {}),
  };
}

export type WorkflowActionPolicyContextFields = Pick<
  ActionExecutorContext,
  'actionCaller' | 'actionRequestAttributionV1' | 'approvalProfileId' | 'approvalProfileTeamOrGroupDerived'
  | 'workflowApprovalProfileSource'
  | 'approvalProfileChange' | 'callerPermissionMode' | 'workflowSessionInput' | 'workflowAutomationCause'
  | 'sessionAttentionProjectId' | 'agentStartContext' | 'reviewVerification' | 'machineDriveReach' | 'machineDriveReachCallerMachineId'
>;

export type WorkflowActionPolicyAdmissionContext = Readonly<{
  policy: WorkflowActionPolicyContextFields;
  actionInvocation: WorkflowInvocationBindingRowV1;
  structure: NonNullable<Awaited<ReturnType<typeof resolveWorkflowInvocationStructureV1>>>;
  ancestorRowsById: ReadonlyMap<string, WorkflowInvocationBindingRowV1 | undefined>;
}>;

/** A verification step binds its scope and its own round to one result, already resolved in the recorded input. */
function readAcceptedReviewVerification(leaf: WorkflowActionLeafV1, input: unknown): ActionExecutorContext['reviewVerification'] {
  if (!leaf.reviewVerification) return undefined;
  const round = sameStrictJsonValue(leaf.reviewVerification, leaf.input?.reviewRound)
    && typeof input === 'object' && input !== null && 'reviewRound' in input
    ? ReviewRoundBindingV1Schema.safeParse(input.reviewRound) : undefined;
  // Without the scope the verifier would run as an ordinary Review.
  if (!round?.success) throw createActionExecuteFailureError({ ok: false,
    errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable' });
  return { reviewId: round.data.reviewId, verify: true };
}

/** Restore caller, selected policy, and resolved step ancestry from the accepted invocation the coordinator used. */
export async function readWorkflowActionPolicyAdmissionContext(input: Readonly<{
  admission: WorkflowActionAdmission;
  context: ActionExecutorContext;
}> & (Readonly<{ actionId: string; input: unknown; phase?: 'dispatch' }>
  | Readonly<{ phase: 'approval_replay'; resolveContext: ReturnType<typeof createWorkflowActionContextResolver> }>)
): Promise<WorkflowActionPolicyAdmissionContext | null> {
  const { admission, context } = input;
  const invocation = await admission.readActionInvocation(input.phase ?? 'dispatch');
  const execution = invocation?.progress.execution;
  if (!invocation || execution?.kind !== 'action' || execution.actionRequestId !== context.actionRequestId
    || (input.phase !== 'approval_replay' && (execution.actionId !== input.actionId
      || !sameStrictJsonValue(execution.input, input.input)))) return null;
  const accepted = admission.accepted;
  const ancestorPromises = new Map<string, Promise<WorkflowInvocationBindingRowV1 | undefined>>();
  const ancestorRowsById = new Map<string, WorkflowInvocationBindingRowV1 | undefined>();
  const readInvocation = (id: string): Promise<WorkflowInvocationBindingRowV1 | undefined> => {
    let pending = ancestorPromises.get(id);
    if (!pending) {
      pending = admission.readInvocation(id).then(row => {
        ancestorRowsById.set(id, row);
        return row;
      });
      ancestorPromises.set(id, pending);
    }
    return pending;
  };
  const structure = await resolveWorkflowInvocationStructureV1({ definition: accepted.definition,
    frozenChildren: accepted.frozenChildren, inputs: accepted.inputs, invocation,
    readInvocation, keyOfInvocation: row => row.index.id });
  if (structure?.leaf.kind !== 'action' || structure.leaf.actionId !== execution.actionId) return null;
  const blockId = structure.leaf.id;
  const frozen = accepted.materializedLeaves.find(leaf => leaf.kind === 'action'
    && leaf.sourceKey === structure.sourceKey && leaf.blockId === blockId && leaf.actionId === execution.actionId);
  if (!frozen) return null;
  const selected = resolveWorkflowAcceptedStepSelectionV1(frozen, structure.frame.item?.value, structure.inputs);
  const executionContext = { runId: admission.run.id, source: accepted.source, sourceKey: structure.sourceKey,
    frozenChildrenSavedBy: accepted.frozenChildrenSavedBy, invocationRecordId: invocation.index.id,
    workDepth: accepted.workDepth, authorization: accepted.authorization,
    workspace: accepted.workspaceTarget.project,
    ...(admission.run.origin.kind === 'automation' && admission.run.origin.cause
      ? { automationId: admission.run.origin.automationId, automationCause: admission.run.origin.cause } : {}),
    ...(accepted.origin?.originSessionId ? { originSessionId: accepted.origin.originSessionId } : {}),
    ...(selected.role ? { role: selected.role } : {}),
    ...(selected.inputRoles ? { inputRoles: selected.inputRoles } : {}),
    ...(context.signal ? { signal: context.signal } : {}),
    ...(accepted.origin ? { origin: accepted.origin } : {}),
    ...(frozen.approvalProfileSource ? { workflowApprovalProfileSource: frozen.approvalProfileSource } : {}),
    ...(selected.selection.approvalProfileId === undefined ? {} : { approvalProfileId: selected.selection.approvalProfileId }) };
  const policy = input.phase === 'approval_replay'
    ? await input.resolveContext(executionContext) : buildWorkflowActionContext(executionContext);
  const reviewVerification = input.phase === 'approval_replay'
    ? readAcceptedReviewVerification(structure.leaf, execution.input) : undefined;
  return {
    policy: {
      actionCaller: policy.actionCaller,
      ...(reviewVerification ? { reviewVerification } : {}),
      actionRequestAttributionV1: policy.actionRequestAttributionV1,
      approvalProfileId: policy.approvalProfileId,
      workflowApprovalProfileSource: policy.workflowApprovalProfileSource,
      approvalProfileTeamOrGroupDerived: policy.approvalProfileTeamOrGroupDerived,
      approvalProfileChange: policy.approvalProfileChange,
      callerPermissionMode: policy.callerPermissionMode,
      workflowSessionInput: policy.workflowSessionInput,
      ...(policy.workflowAutomationCause ? { workflowAutomationCause: policy.workflowAutomationCause } : {}),
      ...(policy.sessionAttentionProjectId !== undefined ? { sessionAttentionProjectId: policy.sessionAttentionProjectId } : {}),
      ...(policy.agentStartContext ? { agentStartContext: policy.agentStartContext } : {}),
      ...(policy.machineDriveReach ? { machineDriveReach: policy.machineDriveReach } : {}),
      ...(policy.machineDriveReachCallerMachineId ? { machineDriveReachCallerMachineId: policy.machineDriveReachCallerMachineId } : {}),
    },
    actionInvocation: invocation,
    structure,
    ancestorRowsById,
  };
}

/** Restore caller and selected policy from the accepted invocation the coordinator used. */
export async function readWorkflowActionPolicyContext(input: Readonly<{
  admission: WorkflowActionAdmission;
  context: ActionExecutorContext;
}> & (Readonly<{ actionId: string; input: unknown; phase?: 'dispatch' }>
  | Readonly<{ phase: 'approval_replay'; resolveContext: ReturnType<typeof createWorkflowActionContextResolver> }>)
): Promise<WorkflowActionPolicyContextFields | null> {
  return (await readWorkflowActionPolicyAdmissionContext(input))?.policy ?? null;
}

/** Fresh host policy and accepted Run facts for new Workflow work, never Action operands. */
export function createWorkflowActionContextResolver(
  resolveMaterializer: ReturnType<typeof createCredentialedWorkflowMaterializationHostV1>,
  requesterWorkAttributionV1?: RequesterWorkAttributionV1,
  resolveRequesterContext?: () => Promise<Pick<ActionExecutorContext, 'machineAdmission' | 'verifyMachineAdmissionCurrent'> | null>,
  requesterHttpHost?: Pick<Parameters<typeof projectExternalActionRequesterHttpAuthorization>[0],
    'serverId' | 'serverIdentityId' | 'serverHttpBaseUrl' | 'installationId' | 'privateKey'>,
): (execution: Readonly<{
  runId: string;
  source?: WorkflowAcceptedSnapshotV1['source'];
  /** Where the step stands: `$root`, or the Workflow inside this one that holds it. */
  sourceKey?: string;
  frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
  invocationRecordId?: string;
  authorization: WorkflowAcceptedAuthorizationV1;
  workspace: WorkflowProjectTargetV1;
  workDepth: number;
  originSessionId?: string;
  origin?: WorkflowAcceptedOriginV1;
  automationCause?: AutomationRunCause;
  sessionStartup?: true;
  approvalProfileId?: string | null;
  workflowApprovalProfileSource?: ActionExecutorContext['workflowApprovalProfileSource'];
  role?: import('@happier-dev/protocol').WorkflowMaterializedLeafV1['role'];
  inputRoles?: import('@happier-dev/protocol').WorkflowMaterializedLeafV1['inputRoles'];
  minSettingsVersion?: number | null;
  signal?: AbortSignal;
}>) => Promise<ActionExecutorContext> {
  const materializerBySignal = new WeakMap<
    AbortSignal,
    Map<string, ReturnType<typeof resolveMaterializer>>
  >();
  return async execution => {
    const signal = execution.signal;
    const minSettingsVersion = execution.minSettingsVersion ?? undefined;
    const materializerKey = (token: number, settingsVersion: number | undefined) =>
      `${execution.runId}\0${execution.workspace.machineId}\0${execution.workspace.directory}\0${token}\0${settingsVersion ?? ''}\0${minSettingsVersion ?? ''}`;
    let materializationPromise: ReturnType<typeof resolveMaterializer>;
    if (signal && !signal.aborted) {
      let byKey = materializerBySignal.get(signal);
      if (!byKey) {
        byKey = new Map();
        materializerBySignal.set(signal, byKey);
        signal.addEventListener('abort', () => {
          materializerBySignal.delete(signal);
        }, { once: true });
      }
      const key = materializerKey(
        getActiveAccountSettingsSnapshotLifetimeToken(),
        getActiveAccountSettingsSnapshot()?.settingsVersion,
      );
      const existing = byKey.get(key);
      if (existing) {
        materializationPromise = existing;
      } else {
        const currentByKey = byKey;
        const created = resolveMaterializer({
          machineId: execution.workspace.machineId,
          directory: execution.workspace.directory,
          signal,
          ...(minSettingsVersion === undefined ? {} : { minSettingsVersion }),
        }).then(resolved => {
          const settledKey = materializerKey(
            getActiveAccountSettingsSnapshotLifetimeToken(),
            getActiveAccountSettingsSnapshot()?.settingsVersion,
          );
          if (settledKey !== key && currentByKey.get(key) === created && !signal.aborted) {
            currentByKey.set(settledKey, created);
          }
          return resolved;
        });
        currentByKey.set(key, created);
        created.catch(() => {
          if (currentByKey.get(key) === created) currentByKey.delete(key);
        });
        materializationPromise = created;
      }
    } else {
      if (signal) materializerBySignal.delete(signal);
      materializationPromise = resolveMaterializer({
        machineId: execution.workspace.machineId,
        directory: execution.workspace.directory,
        ...(minSettingsVersion === undefined ? {} : { minSettingsVersion }),
        ...(signal ? { signal } : {}),
      });
    }
    const requesterPromise = resolveRequesterContext?.();
    const [materialization, requester] = await Promise.all([
      materializationPromise,
      requesterPromise,
    ]);
    const current = materialization.agentStartPolicySnapshot;
    const context = buildWorkflowActionContext(execution, requesterWorkAttributionV1);
    const root = context.externalActionExecutionAuthorization;
    const requesterHttpAuthorization = root && requesterHttpHost && execution.authorization.principal.kind === 'api'
      ? await projectExternalActionRequesterHttpAuthorization({
        ...requesterHttpHost, authorization: root, target: root.binding.target, rootAdmitted: true, signal,
      }) : null;
    const { callerLimits } = execution.authorization;
    return { ...context, ...requester,
      ...(requesterHttpAuthorization ? { externalActionExecutionAuthorization: requesterHttpAuthorization } : {}),
      ...(requester?.machineAdmission && !context.runtimeAccountId
        ? { runtimeAccountId: requester.machineAdmission.actorAccountId } : {}),
      ...(requester?.machineAdmission && execution.authorization.principal.kind === 'host'
        ? { admittedHostWorkflowRequester: requester.machineAdmission } : {}),
      defaultSessionId: execution.originSessionId ?? null,
      workspaceWrites: callerLimits?.workspaceWrites ?? execution.role?.workspaceWrites ?? 'allow',
      externalActionTarget: context.externalActionTarget ?? { kind: 'machine' as const, machineId: execution.workspace.machineId,
        project: { machineId: execution.workspace.machineId, directory: execution.workspace.directory,
          ...(execution.workspace.workspaceRefId ? { workspaceRefId: execution.workspace.workspaceRefId } : {}) } },
      sessionAgentSpawnPolicyV1: current.policy,
      agentStartContext: { caller: { kind: 'originless' as const, runId: execution.runId, runDepth: execution.workDepth,
          ...(execution.originSessionId ? { runOriginSessionId: execution.originSessionId } : {}) },
        ...(callerLimits ? { callerLimits } : {}),
        baseline: { machineId: execution.workspace.machineId, directory: execution.workspace.directory },
        ...(execution.authorization.machineDriveReach ? { machineDriveReach: execution.authorization.machineDriveReach } : {}),
        ...(execution.authorization.machineDriveReachCallerMachineId ? { machineDriveReachCallerMachineId: execution.authorization.machineDriveReachCallerMachineId } : {}),
        ledSubtreeSessionIds: [], roles: { ...execution.inputRoles,
          ...(execution.role ? { [execution.role.roleId]: execution.role } : {}) },
        callerPermissionCeiling: execution.authorization.admittedPermissionCeiling,
        workDepthLimit: current.workDepthLimit, allowLists: current.allowLists } };
  };
}
