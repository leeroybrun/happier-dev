import { isNormalizedStrictPluginJsonObject } from '../plugins/contributions/strictJsonValue.js';
import { resolveWorkflowApprovalProfileSelectionV1, workflowApprovalProfileReachesStepV1,
  workflowStepWritesIntoExistingSessionV1 } from '../actions/approvalProfiles.js';
import { sealWorkflowTriggerEventValuesV1, type WorkflowTriggerEventOccurrenceV1 } from './workflowTriggerEventReferenceV1.js';
import { buildBackendTargetKeyV2, parseBackendTargetKeyV2, readBackendTargetKeyV2 } from '../backends/targets/backendTargetRefV2.js';
import type { AgentExecutionTargetV1 } from '../agents/executionTargetV1.js';
import { capturePresetSecretBindingsV1, type AdmittedPresetSecretBindingsV1, type SecretReferenceOverlayV1 } from '../profiles/secretReferenceOverlayV1.js';
import type { AgentStartAdmissionV1, AgentStartRefusalV1, AgentStartRequestV1, MaterializedWorkflowLeafV1, Unresolved } from '../account/settings/admitAgentStartV1.js';
import { isAgentStartActionV1, projectActionWorkflowSelectionInputV1, projectAgentStartSelectionV1, resolveActionAgentStartRequestsV1 } from '../actions/executor/agentStartAdmission.js';
import { projectNativeJsonValueForTransport, sameStrictJsonValue, type JsonValue } from '../json/strictJsonValue.js';
import { createCanonicalJsonSigningInput } from '../crypto/canonicalJson.js';
import { WorkspaceAddressV1Schema } from '../workspaces/workspaceRefV1.js';
import type { ActionCaller } from '../actions/executor/types.js';
import { REVIEW_PREPARE_ROUND_ACTION_ID_V1 } from '../actions/actionIds.js';
import { WORKFLOW_TRIGGER_ADD_ACTION_ID } from '../actions/workflowTriggerActionIds.js';
import { describePluginJsonSchemaValueIssues } from '../plugins/actions/jsonSchemaValidation.js';
import { compileActionInputJsonSchema } from '../actions/actionInputJsonSchemaValidation.js';
import { getProfileDefaultBackendTarget } from '../profiles/profileCompatibility.js';
import { isLaunchProfileV2, type AiLaunchProfile } from '../profiles/read.js';
import type { ResolvedRoleV1 } from '../prompts/roles/rolesV1.js';
import { resolveRoleSelectionV1 } from '../prompts/roles/resolveRoleSelectionV1.js';
import { readRoleStartKindRefusalV1, roleEffortToSessionConfigOptionOverridesV1, roleEngineModelFieldsV1, type RoleEngineV1 } from '../prompts/roles/roleArtifactV1.js';
import { PROVIDER_REASONING_EFFORT_OPTION_ID, readProviderReasoningEffortSelection } from '../providers/catalog/reasoningEffort.js';
import { findAssignedProviderModelCredentialBinding, mergeSessionTeamCredentialBindingIntents, needsOwnStartTeamKeyV1, readAuthoredSessionModelSelection } from '../teams/credentials/sessionBindingIntentV1.js';
import { parseAgentPermissionIntentV1Alias, type AgentPermissionIntentV1 } from '../runtime/permissionIntentV1.js';
import { formatWorkflowDefinitionRefV1, parseWorkflowDefinitionRefV1, type WorkflowDefinitionRefV1 } from './workflowDefinitionRefV1.js';
import { WorkflowAcceptedSnapshotV1Schema, WorkflowMaterializedLeafV1Schema, WorkflowRoleOverridesV1Schema, WorkflowReplayAgentOverrideV1Schema, deriveWorkflowAcceptedPermissionCeilingV1,
  type WorkflowAcceptedAuthorizationV1, type WorkflowAcceptedSnapshotV1, type WorkflowDefinitionMetadataV1, type WorkflowDefinitionSavedByV1,
  type WorkflowMaterializedLeafV1, type WorkflowResolvedInputsV1, type WorkflowRoleOverridesV1,
  type WorkflowReplayAgentOverrideV1,
  type WorkflowRunExecutionTargetV1 } from './workflowDefinitionV1.js';
import { listWorkflowAcceptedLeafSelectionsV1, parseWorkflowLiteralEngineSelectionV1, readWorkflowEngineChoiceV1, resolveWorkflowAcceptedStepSelectionV1, resolveWorkflowEngineSelectionV1, resolveWorkflowStepSelectionV1, workflowActionSelectionOverridesEngineV1, WorkflowStepSelectionErrorV1, type ResolveWorkflowStepSelectionV1Input, type WorkflowResolvedStepSelectionV1, type WorkflowStepSelectionRefusalV1, type WorkflowRoleSelectionContextV1 } from './workflowStepSelectionV1.js';
import { validateWorkflowDefinition } from './workflowValidationV1.js';
import { WorkflowAcceptedStepExecutionSelectionV1Schema, WORKFLOW_AGENT_STEP_ONLY_SELECTION_FIELD_IDS, findWorkflowUnsupportedSelectionFieldV1, type WorkflowBlock, type WorkflowDefinitionV1,
  walkWorkflowBlocks, workflowChildLists, workflowDefinitionInvocationBlocksV1,
  type WorkflowIngressContextV1, type WorkflowLeafV1,
  type WorkflowActionValueReferenceV1, type WorkflowActionFieldBindingV1,
  type WorkflowValidationIssue } from './workflowV1.js';
import type { WorkflowAcceptedWorkspaceTargetV1 } from './workflowWorkspaceV1.js';
import { workflowRetryNeedsConsentV1, type WorkflowActionAdmissionContractV1 } from './workflowRetryV1.js';
import { readWorkflowValuePathV1 } from './workflowReferenceV1.js';
import { listWorkflowActionFieldReferencesV1, listWorkflowActionTextInputIndexesV1, readWorkflowActionFieldTextEncodingV1,
  renderWorkflowActionTextV1, type WorkflowActionTextEncodingV1 } from './workflowActionTextV1.js';
import { collectWorkflowLeavesV1 as leavesOf, deriveWorkflowDestinationsV1, readWorkflowLeafTargetSessionIdsV1 } from './workflowDestinationsV1.js';
import type { WorkflowSessionContentPlacementRefusalV1, WorkflowTargetUnavailableDetailsV1 } from './workflowProgressV1.js';
import type { ArmedWorkflowCopyV1 } from './armedWorkflowCopyV1.js';
import type { WorkflowArtifactRevisionV1 } from './workflowIdsV1.js';
import { readWorkflowContextConsumerV1, readWorkflowSessionContentPlacementRefusalV1, type WorkflowSessionContentPlacementV1 } from './workflowSessionContentPlacementV1.js';
import { normalizeAuthoredExecutableParticipantSelectionV1, type AuthoredAgentParticipantSelectionV1 } from '../discussions/executableParticipants.js';
import { mergeSessionStartAutomationsV1, prepareSessionStartV1, projectSessionStartPresetV1, type SessionStartRoutingV1 } from '../sessions/creation/resolveSessionStartV1.js';
import type { SessionStartConnectedServiceRefusalV1 } from '../sessions/creation/sessionStartConnectedServicesV1.js';
import type { ManagedSessionDefaultsContext } from '../teams/managedDefaults.js';
import { SessionSpawnNewSelectionV2Schema, type SessionSpawnNewSelectionV2 } from '../sessions/creation/sessionSpawnNewSelectionV2.js';
import { SessionSpawnNewMachineActionInputV2Schema } from '../sessions/creation/sessionSpawnNewInputV2.js';
import { prepareSessionSpawnStartV1, readSessionStartSetupConnectedAccountsV1 } from '../sessions/creation/projectSessionSpawnStartV1.js';
import { workflowStepAcceptsExistingSessionV1 } from './workflowInputSessionV1.js';
import { resolveWorkflowContextInputsV1, workflowInputErrorV1, WorkflowInputErrorV1, type ResolveWorkflowSessionTargetV1, type WorkflowResolvedSessionTargetV1 } from './workflowStartPreparationV1.js';
import { requiresReviewWorkflowCompositionV1, readReviewSessionScopeAddressesV1 } from '../reviews/reviewStart.js';
import { ReviewSessionInputV1Schema } from '../reviews/reviewRoundActionsV1.js';
import type { ReviewNewRoundScopeV1 } from '../reviews/reviewNewRoundScopeV1.js';
import type { AutomationRunCause } from '../automations/automationRunCause.js';
import { buildSessionConfigOptionOverridesFromServerStart } from '../sessions/metadata/metadataOverridesV1.js';
import { isKeepGoingTriggerTargetV1 } from './triggers/triggerTargetV1.js';

export type WorkflowMaterializationContextV1 = Readonly<{
  /** Host-stamped admitting caller; private input, never authored Workflow content. */
  actionCaller?: ActionCaller;
  source: WorkflowAcceptedSnapshotV1['source']; inputs: WorkflowResolvedInputsV1;
  subject?: WorkflowAcceptedSnapshotV1['subject'];
  /** The saved trigger target used when previewing a Run before it has a source. */
  triggerWorkflowRef?: string;
  machineId: string; executionTarget: WorkflowRunExecutionTargetV1; workspaceTarget: WorkflowAcceptedWorkspaceTargetV1;
  metadata?: WorkflowDefinitionMetadataV1;
  origin?: WorkflowAcceptedSnapshotV1['origin'];
  resultDelivery?: WorkflowAcceptedSnapshotV1['resultDelivery'];
  authorization: Omit<WorkflowAcceptedAuthorizationV1, 'admittedPermissionCeiling'>;
}>;

/** Admission and durable approval capture share this descriptive classification, never an authorization decision. */
export function resolveWorkflowRunStartedByForActionCallerV1(caller: ActionCaller): WorkflowAcceptedSnapshotV1['startedBy'] {
  switch (caller.kind) {
    case 'host': return 'user';
    case 'session':
    case 'workflowRun': return 'agent';
    case 'automationRun': return caller.cause.kind === 'manual' ? 'user' : 'trigger';
    case 'plugin': return caller.initiatingCaller
      ? resolveWorkflowRunStartedByForActionCallerV1(caller.initiatingCaller)
      : caller.startedBy ?? 'trigger';
  }
}
export type WorkflowMaterializationEffectsV1 = Readonly<{
  resolveSessionTarget?: ResolveWorkflowSessionTargetV1;
  /** Admission against the original caller's canonical Session corpus, not Account access. */
  admitSessionAuthority?: (target: WorkflowResolvedSessionTargetV1) => Promise<boolean>;
  readWorkflowDefinition?: (ref: WorkflowDefinitionRefV1) => Promise<Readonly<{ definition: unknown; sourceKey: string; version?: number | string;
    savedBy?: WorkflowDefinitionSavedByV1 | null }> | null>;
  readLaunchProfile?: (profileId: string) => Promise<AiLaunchProfile | null>;
  readDefaultSessionAgentTarget?: () => Promise<AgentExecutionTargetV1 | undefined>;
  readScheduledRoleManagedDefaults?: (project: WorkflowAcceptedWorkspaceTargetV1['project']) => Promise<ManagedSessionDefaultsContext>;
  readScheduledRoleAgentInventory?: () => Promise<readonly Readonly<{ target: AgentExecutionTargetV1; title: string }>[] | undefined>;
  readSetupConnectedServiceFacts?: (choices: import('../sessions/creation/sessionStartConnectedServicesV1.js').SessionSetupConnectedAccountsV1,
    agentTarget: import('../agents/executionTargetV1.js').AgentExecutionTargetV1,
    overrides: import('../sessions/creation/sessionStartConnectedServicesV1.js').SessionStartConnectedServiceOverridesV1)
    => Promise<import('../sessions/creation/sessionStartConnectedServicesV1.js').SessionStartConnectedServiceFactsV1>;
  /** Fresh ambient or named Role facts actually consumed by this admission. */
  readRoleSelection?: (roleId?: string) => Promise<NonNullable<MaterializeWorkflowAcceptedSnapshotV1Input['roleSelection']>>;
  resolveTargetAvailability: (leaf: Readonly<{
    blockId: string; selection: WorkflowResolvedStepSelectionV1;
    executionTarget: WorkflowRunExecutionTargetV1; actionId?: string; kind?: WorkflowMaterializedLeafV1['kind'];
    participant?: WorkflowMaterializedLeafV1['participant'];
  }>, context: Readonly<{ sessionIds: readonly string[] }>) => Promise<boolean | WorkflowTargetUnavailableDetailsV1>;
  readActionContract?: (actionId: string) => Promise<WorkflowActionAdmissionContractV1 | null>;
}>;
type WorkflowStartAdmissionV1 = AgentStartAdmissionV1
  | Readonly<{ ok: false; refusal: WorkflowTargetUnavailableDetailsV1 }>;

type WorkflowChildrenSavedByV1 = NonNullable<WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy']>;

export type WorkflowMaterializationAdmissionV1 =
  | Readonly<{ kind: 'user' }>
  | Readonly<{ kind: 'agent'; admitRun?: (facts: Readonly<{ permissionCeiling: AgentPermissionIntentV1; frozenChildrenSavedBy: WorkflowChildrenSavedByV1 }>) => Promise<WorkflowStartAdmissionV1>; admitLeaf: (leaf: MaterializedWorkflowLeafV1,
    facts: Readonly<{ permissionCeiling: AgentPermissionIntentV1; role?: ResolvedRoleV1; frozenChildrenSavedBy: WorkflowChildrenSavedByV1 }>) => Promise<WorkflowStartAdmissionV1> }>
  | Readonly<{ kind: 'trigger'; eventOccurrence?: WorkflowTriggerEventOccurrenceV1; workDepth: number; admitLeaf: (leaf: MaterializedWorkflowLeafV1,
    facts: Readonly<{ permissionCeiling: AgentPermissionIntentV1; role?: ResolvedRoleV1 }>) => Promise<WorkflowStartAdmissionV1> }>;
export type MaterializeWorkflowAcceptedSnapshotV1Input = Readonly<{
  definition: unknown; context: WorkflowMaterializationContextV1; ingressContext?: WorkflowIngressContextV1;
  /** Host validation of this unchanged root with the same ingress context; never authored Action input. */
  definitionValidation?: ReturnType<typeof validateWorkflowDefinition>;
  roleOverrides?: WorkflowRoleOverridesV1;
  /** Host-opened immutable source, never an authored/client-supplied snapshot. */
  replay?: Readonly<{ snapshot: WorkflowAcceptedSnapshotV1; agentOverride?: WorkflowReplayAgentOverrideV1;
    reviewScope?: ReviewNewRoundScopeV1; anotherRound?: boolean }>;
  roleSelection?: Omit<WorkflowRoleSelectionContextV1, 'workflowRoles' | 'runOverrides'>;
  /** Host fact: this executor lacks access to Session content on its Machine. */
  sessionContentPlacement?: WorkflowSessionContentPlacementV1;
  /** Trigger writes preview the same target decision as a scheduled claim. */
  useScheduledRoleAgentDefaults?: boolean;
  admission: WorkflowMaterializationAdmissionV1; effects: WorkflowMaterializationEffectsV1;
}>;

export type WorkflowMaterializationErrorV1 = AgentStartRefusalV1 | WorkflowTargetUnavailableDetailsV1
  | WorkflowSessionContentPlacementRefusalV1 | (WorkflowStepSelectionRefusalV1 & Readonly<{ blockId: string }>)
  | (SessionStartConnectedServiceRefusalV1 & Readonly<{ blockId: string }>)
  | Readonly<{
  code: 'invalid_input' | 'source_unavailable' | 'target_unavailable'; blockId?: string; issues?: readonly WorkflowValidationIssue[];
}>;
export type WorkflowReadyAcceptedSnapshotV1 = WorkflowAcceptedSnapshotV1;
type WorkflowMaterializationFailure = Readonly<{ ok: false; error: WorkflowMaterializationErrorV1 }>;
export type MaterializeWorkflowAcceptedSnapshotV1Result =
  | Readonly<{ ok: true; snapshot: WorkflowReadyAcceptedSnapshotV1; agentStartLeaves: readonly MaterializedWorkflowLeafV1[] }>
  | WorkflowMaterializationFailure;
export type MaterializeWorkflowDefinitionAuthorityV1Result =
  | Readonly<{ ok: true; agentStartLeaves: readonly MaterializedWorkflowLeafV1[];
    permissionCeiling: AgentPermissionIntentV1;
    materializedLeaves: readonly WorkflowMaterializedLeafV1[] }>
  | WorkflowMaterializationFailure;

function invalidInput(blockId?: string, issues?: readonly WorkflowValidationIssue[]): WorkflowMaterializationFailure {
  return { ok: false, error: { code: 'invalid_input', ...(blockId === undefined ? {} : { blockId }), ...(issues === undefined ? {} : { issues }) } };
}

type RoleStepSelection = NonNullable<ResolveWorkflowStepSelectionV1Input['roleSelection']>;

/** Steps an If may skip. A Run keeps such a step when its Role has no Agent, and refuses it only when reached. */
export function collectConditionalStepIds(definition: WorkflowDefinitionV1): ReadonlySet<string> {
  const conditional = new Set<string>();
  const pending = [...workflowDefinitionInvocationBlocksV1(definition)];
  while (pending.length > 0) {
    const block = pending.pop()!;
    for (const { blocks, path } of workflowChildLists(block)) {
      if (block.kind === 'if' && (path[0] === 'then' || path[0] === 'otherwise')) {
        for (const child of walkWorkflowBlocks(blocks)) {
          if (child.kind === 'step') conditional.add(child.id);
        }
      } else {
        pending.push(...blocks);
      }
    }
  }
  return conditional;
}

function unavailable(blockId: string, details?: WorkflowTargetUnavailableDetailsV1): WorkflowMaterializationFailure {
  return { ok: false, error: { code: 'target_unavailable', reason: 'selection_unavailable', ...details, blockId } };
}
function mayAdmitSessionWithoutDedicatedAuthority(input: MaterializeWorkflowAcceptedSnapshotV1Input): boolean {
  return input.context.authorization.principal.kind === 'host'
    && (input.admission.kind === 'user' && (!input.context.actionCaller || input.context.actionCaller.kind === 'host')
      || input.admission.kind === 'trigger' && input.context.actionCaller?.kind === 'automationRun');
}
function invalidDefinition(issues: readonly WorkflowValidationIssue[], blockId?: string): WorkflowMaterializationFailure {
  const targetIssue = issues.find((issue) => issue.code === 'target_unavailable' && issue.blockId !== undefined);
  if (targetIssue && !issues.some((issue) => issue.severity === 'error' && issue.code !== 'target_unavailable')) {
    return unavailable(targetIssue.blockId!);
  }
  return invalidInput(blockId ?? issues.find((entry) => entry.blockId !== undefined)?.blockId, issues);
}

function readWorkflowStartRouting(key: string): SessionStartRoutingV1 | undefined {
  const canonical = readBackendTargetKeyV2(key);
  if (!canonical) return undefined;
  const target = parseBackendTargetKeyV2(canonical);
  return target.kind === 'agent' ? { target, key: canonical } : undefined;
}

function profileAllowsWorkflowExecutionTarget(profile: AiLaunchProfile, target: WorkflowRunExecutionTargetV1): boolean {
  if (target.kind !== 'detached_run') return true;
  return isLaunchProfileV2(profile)
    ? profile.extraEnvironmentVariables.length === 0 && (profile.envVarRequirements?.length ?? 0) === 0
      && profile.placement === undefined && profile.checkout === undefined
    : profile.environmentVariables.length === 0 && profile.envVarRequirements.length === 0 && profile.authMode === undefined
      && profile.requiresMachineLogin === undefined && profile.requiresMachineLoginTargetKey === undefined;
}

function agentLeaf(snapshot: Pick<WorkflowAcceptedSnapshotV1, 'machineId' | 'workspaceTarget'>,
  leaf: WorkflowMaterializedLeafV1): MaterializedWorkflowLeafV1 | null {
  if (leaf.kind !== 'step' || !leaf.selection.agentTarget) return null;
  const selection = leaf.selection;
  const launch = leaf.participant?.kind === 'model' ? leaf.participant.launch : undefined;
  if (launch) {
    const requested = resolveActionAgentStartRequestsV1({ actionId: 'session.spawn_new', input: launch,
      context: { executionRunTargetMachineId: snapshot.machineId },
      baseline: { machineId: snapshot.machineId, directory: snapshot.workspaceTarget.project.directory } });
    const start = requested.ok ? requested.requests.find(request => request.kind === 'spawn_new') : undefined;
    if (!start || start.kind !== 'spawn_new') throw new WorkflowMaterializationFailureV1({ code: 'invalid_input', blockId: leaf.blockId });
    return { sourceKey: leaf.sourceKey, blockId: leaf.blockId, kind: 'session',
      ...(launch.roleId ? { roleId: launch.roleId } : {}),
      engine: { agentTargetKey: buildBackendTargetKeyV2(launch.agentTarget),
        ...roleEngineModelFieldsV1(readAuthoredSessionModelSelection(launch)?.ref) },
      runsAs: { kind: 'session' },
      workspaceWrites: launch.configuration?.workspaceWrites === 'deny' ? 'deny' : leaf.role?.workspaceWrites ?? 'allow',
      facts: start.facts };
  }
  const agentTargetKey = buildBackendTargetKeyV2(selection.agentTarget!);
  const effort = readProviderReasoningEffortSelection(selection.sessionConfigOptionOverrides?.overrides);
  const modelSelection = readAuthoredSessionModelSelection(selection);
  return {
    sourceKey: leaf.sourceKey, blockId: leaf.blockId, kind: leaf.executionTarget.kind,
    ...(leaf.role ? { roleId: leaf.role.roleId } : {}),
    engine: { agentTargetKey, ...roleEngineModelFieldsV1(modelSelection?.ref),
      ...(effort !== undefined ? { effort } : {}) },
    runsAs: leaf.executionTarget.kind === 'session' ? { kind: 'session' }
      : { kind: 'background_run', intent: leaf.role?.runsAs.kind === 'background_run' ? leaf.role.runsAs.intent : 'delegate' },
    workspaceWrites: selection.workspaceWrites ?? leaf.role?.workspaceWrites ?? 'allow',
    facts: {
      machineId: snapshot.machineId,
      directory: (selection.conversation?.kind === 'fresh' ? selection.conversation.directory : undefined)
        ?? snapshot.workspaceTarget.project.directory,
      agentTarget: selection.agentTarget!, ...(modelSelection !== undefined ? { modelSelection } : {}),
      permissionMode: parseAgentPermissionIntentV1Alias(selection.permissionMode ?? 'default') ?? { kind: 'unresolved' },
      ...(selection.acpSessionModeId === undefined ? {} : { agentModeId: selection.acpSessionModeId }),
      ...(selection.profileId === undefined ? {} : { profileId: selection.profileId }),
      // Same fact Session spawn admission derives from the same `environmentVariables` field.
      ...(selection.environmentVariables === undefined ? {} : { hasEnvironmentVariables: true }),
      ...(selection.connectedServices !== undefined ? { connectedServices: selection.connectedServices } : {}),
      ...(selection.capabilitySelection !== undefined ? { capabilitySelection: selection.capabilitySelection } : {}),
      ...(selection.transcriptStorage ? { transcriptStorage: selection.transcriptStorage } : {}),
      ...(selection.sessionConfigOptionOverrides !== undefined ? { configOptions: selection.sessionConfigOptionOverrides === null ? null
        : Object.fromEntries(Object.entries(selection.sessionConfigOptionOverrides.overrides)
          .map(([name, option]) => [name, { value: option.value, updatedAtMs: option.updatedAt }])) } : {}),
    },
  };
}

function startsAgentInWorkflow(actionId: string, actionInput: WorkflowMaterializedLeafV1['actionInput']): boolean {
  return isAgentStartActionV1(actionId)
    && (actionId !== 'review.start' || !requiresReviewWorkflowCompositionV1(actionInput ?? {}));
}

/** Whether a step starts an Agent instead of continuing one, for any of the engines or people it may run with. */
export function workflowStepStartsAgentV1(leaf: WorkflowMaterializedLeafV1): boolean {
  return leaf.kind === 'step' && listWorkflowAcceptedLeafSelectionsV1(leaf).some(({ selection: { conversation } }) =>
    conversation?.kind !== 'existing_session' && conversation?.kind !== 'origin_session' && conversation?.kind !== 'from_step');
}

/** A parent-turn Keep going Run continues its Session. Its detached checks have their own budget. */
export function workflowRequiresMachineStartCapacityV1(
  leaves: readonly WorkflowMaterializedLeafV1[],
  run?: Pick<WorkflowAcceptedSnapshotV1, 'source' | 'origin' | 'requiresMachineStartCapacity'>,
  cause?: AutomationRunCause,
): boolean {
  if (cause?.kind === 'trigger' && cause.triggerKind === 'sessionLifecycle'
    && cause.evidence.event === 'parentTurnCompleted'
    && run?.origin?.originSessionId === cause.evidence.sourceSessionId && run.source.kind === 'catalog'
    && isKeepGoingTriggerTargetV1({ kind: 'workflow', ref: run.source.ref })) return false;
  return run?.requiresMachineStartCapacity ?? leaves.some(leaf => workflowStepStartsAgentV1(leaf)
    || leaf.kind === 'action' && listWorkflowAcceptedLeafSelectionsV1(leaf).some(({ actionId, actionInput }) =>
      actionId !== undefined && startsAgentInWorkflow(actionId, actionInput)));
}

export class WorkflowMaterializationFailureV1 extends Error {
  readonly code: WorkflowMaterializationErrorV1['code'];
  constructor(readonly error: WorkflowMaterializationErrorV1) { super(error.code); this.code = error.code; }
}

/** The accepted Machine supplies only a default; authored choices keep their own admission path. */
export function projectWorkflowFiniteActionInputV1(input: Readonly<{
  machineId: string; actionId: string; input: Record<string, JsonValue>;
}>): Record<string, JsonValue> {
  if ((input.actionId !== 'projects.script.run' && input.actionId !== 'projects.compute.exec')
    || Object.hasOwn(input.input, 'choice')) return input.input;
  const workspace = WorkspaceAddressV1Schema.safeParse(input.input.workspace);
  // Deferred bindings resolve at invocation. Do not invent their primary/worker classification.
  if (!workspace.success) return input.input;
  return {
    ...input.input,
    choice: workspace.data.machineId === input.machineId
      ? { kind: 'primary' }
      : { kind: 'workers', destination: { kind: 'machine', machineId: input.machineId } },
  };
}

function projectActionStart(snapshot: Pick<WorkflowAcceptedSnapshotV1, 'machineId' | 'workspaceTarget'>, leaf: WorkflowMaterializedLeafV1,
  overrideEngine = leaf.role !== undefined, deferAuthorityErrors = hasUnresolvedValue(leaf.actionInput)): Readonly<{
  leaves: readonly MaterializedWorkflowLeafV1[]; effectiveInput?: WorkflowMaterializedLeafV1['actionInput'];
}> {
  if (leaf.actionId === 'projects.script.run' || leaf.actionId === 'projects.compute.exec') {
    return { leaves: [], effectiveInput: projectWorkflowFiniteActionInputV1({
      machineId: snapshot.machineId, actionId: leaf.actionId, input: leaf.actionInput ?? {},
    }) };
  }
  if (!leaf.actionId || !startsAgentInWorkflow(leaf.actionId, leaf.actionInput)) return { leaves: [] };
  const selection = leaf.selection;
  const baseline = { machineId: snapshot.machineId, directory: snapshot.workspaceTarget.project.directory };
  const actionInput = { ...leaf.actionInput };
  const requested = resolveActionAgentStartRequestsV1({ actionId: leaf.actionId, input: actionInput,
    context: { executionRunTargetMachineId: snapshot.machineId }, baseline,
    effectiveSelection: { selection, overrideEngine } });
  const projectRequest = (request: AgentStartRequestV1): MaterializedWorkflowLeafV1[] => {
    if (request.kind !== 'spawn_new' && request.kind !== 'execution_run') return [];
    const facts = { ...request.facts,
      machineId: request.facts.machineId ?? baseline.machineId, directory: request.facts.directory ?? baseline.directory,
      permissionMode: request.facts.permissionMode ?? 'default',
    };
    const target = facts.agentTarget;
    if ((!target || target.kind === 'unresolved') && !deferAuthorityErrors) throw new WorkflowMaterializationFailureV1({ code: 'target_unavailable', reason: 'selection_unavailable', blockId: leaf.blockId });
    const model = facts.modelSelection;
    const modelRef = model && !('kind' in model) ? ('ref' in model ? model.ref : model) : undefined;
    return [{ sourceKey: leaf.sourceKey, blockId: leaf.blockId, kind: 'action', actionId: leaf.actionId,
      ...(leaf.role ? { roleId: leaf.role.roleId } : request.roleId ? { roleId: request.roleId } : {}),
      ...(target && target.kind !== 'unresolved' ? { engine: { agentTargetKey: buildBackendTargetKeyV2(target), ...roleEngineModelFieldsV1(modelRef) } } : {}),
      runsAs: request.kind === 'spawn_new' ? { kind: 'session' } : { kind: 'background_run', intent: request.intent },
      workspaceWrites: leaf.role?.workspaceWrites ?? 'allow', facts,
    }];
  };
  if (!requested.ok) {
    if (deferAuthorityErrors && requested.errorCode === 'target_unavailable') return { leaves: [
      ...(requested.knownRequests ?? []).flatMap(projectRequest),
      { sourceKey: leaf.sourceKey, blockId: leaf.blockId, kind: 'action', actionId: leaf.actionId,
        ...(leaf.role ? { roleId: leaf.role.roleId, engine: leaf.role.engine } : {}),
        runsAs: { kind: 'background_run', intent: 'delegate' }, workspaceWrites: leaf.role?.workspaceWrites ?? 'allow',
        facts: { ...requested.knownFacts, permissionMode: requested.knownFacts?.permissionMode ?? 'default', agentTarget: { kind: 'unresolved' } },
      },
    ] };
    throw new WorkflowMaterializationFailureV1({
      code: requested.errorCode === 'invalid_parameters' ? 'invalid_input' : requested.errorCode, blockId: leaf.blockId,
    });
  }
  const effectiveInput = WorkflowMaterializedLeafV1Schema.shape.actionInput.safeParse(requested.effectiveInput);
  if (!effectiveInput.success || effectiveInput.data === undefined) throw new WorkflowMaterializationFailureV1({ code: 'invalid_input', blockId: leaf.blockId });
  return { leaves: requested.requests.flatMap(projectRequest), effectiveInput: effectiveInput.data };
}

type WorkflowBoundItem = Readonly<{ value: JsonValue; index: number; position: number; count: number }>;
type WorkflowBindingContext = Pick<WorkflowMaterializationContextV1, 'inputs' | 'origin'>;

/** Enumerate only items already frozen in Run inputs, never future result choices. */
function actionItemContexts(definition: WorkflowDefinitionV1, blockId: string, context: WorkflowBindingContext): readonly (WorkflowBoundItem | undefined)[] | null {
  const pending: { blocks: readonly WorkflowBlock[]; items: readonly (WorkflowBoundItem | undefined)[] | null }[] = [
    { blocks: workflowDefinitionInvocationBlocksV1(definition), items: [undefined] },
  ];
  while (pending.length > 0) {
    const { blocks, items } = pending.pop()!;
    for (const block of blocks) {
      if (block.id === blockId) return items;
      if (block.kind === 'loop') {
        let bodyItems = items;
        if (block.repetition.kind === 'items') {
          const expanded: WorkflowBoundItem[] = [];
          bodyItems = expanded;
          if (items === null) bodyItems = null;
          else for (const item of items) {
            const source = block.repetition.items;
            if (source.kind === 'input' && !Object.hasOwn(context.inputs, source.name)
              && definition.inputs.some(field => field.name === source.name && !field.required)) continue;
            const values = boundValue(source, context, block.id, 'run', item);
            if (!Array.isArray(values)) { bodyItems = null; break; }
            values.forEach((value, index) => expanded.push({ value, index, position: index + 1, count: values.length }));
          }
        }
        pending.push({ blocks: block.body, items: bodyItems });
        if (block.repetition.kind === 'evaluate') pending.push({ blocks: [block.repetition.evaluator], items });
      } else for (const { blocks: children } of workflowChildLists(block)) pending.push({ blocks: children, items });
    }
  }
  return null;
}

export async function readWorkflowAcceptedAgentStartLeavesV1(snapshot: Pick<WorkflowAcceptedSnapshotV1,
  'machineId' | 'workspaceTarget' | 'materializedLeaves' | 'authoredDefinition' | 'frozenChildren' | 'inputs' | 'origin'>): Promise<readonly MaterializedWorkflowLeafV1[]> {
  const result: MaterializedWorkflowLeafV1[] = [];
  const authoredLeavesBySourceKey = new Map<string, ReadonlyMap<string, WorkflowLeafV1>>();
  const getAuthoredLeaf = (sourceKey: string, definition: WorkflowDefinitionV1 | undefined, blockId: string): WorkflowLeafV1 | undefined => {
    if (!definition) return undefined;
    let byId = authoredLeavesBySourceKey.get(sourceKey);
    if (!byId) {
      byId = new Map(leavesOf(definition).map((block) => [block.id, block] as const));
      authoredLeavesBySourceKey.set(sourceKey, byId);
    }
    return byId.get(blockId);
  };
  for (const leaf of snapshot.materializedLeaves) {
    for (const selected of listWorkflowAcceptedLeafSelectionsV1(leaf)) {
      const agent = agentLeaf(snapshot, selected);
      if (agent) result.push(agent);
    }
    const definition = leaf.sourceKey === '$root' ? snapshot.authoredDefinition : snapshot.frozenChildren[leaf.sourceKey];
    const authored = getAuthoredLeaf(leaf.sourceKey, definition, leaf.blockId);
    const context = { inputs: leaf.sourceKey === '$root' ? snapshot.inputs : {}, origin: snapshot.origin };
    const items = definition !== undefined && leaf.kind === 'action' && authored?.kind === 'action' && hasUnresolvedValue(leaf.actionInput)
      ? actionItemContexts(definition, leaf.blockId, context) : null;
    if (items === null || authored?.kind !== 'action') {
      result.push(...projectActionStart(snapshot, leaf).leaves);
      continue;
    }
    for (const item of items) {
      const actionInput = { ...leaf.actionInput };
      for (const [field, binding] of Object.entries(authored.input)) {
        if (!hasUnresolvedValue(actionInput[field])
          || !listWorkflowActionFieldReferencesV1(binding).some((reference) => reference.kind === 'item')) continue;
        actionInput[field] = bindWorkflowActionFieldV1(binding, context, leaf.blockId, 'run', item);
      }
      result.push(...projectActionStart(snapshot, { ...leaf, actionInput }).leaves);
    }
  }
  return result;
}

/** Concrete Action selections already passed admission; deferred authority binds at invocation. */
export function readWorkflowAcceptedActionStartDepthV1(snapshot: Pick<WorkflowAcceptedSnapshotV1,
  'machineId' | 'workspaceTarget' | 'workDepth'>, leaf: WorkflowMaterializedLeafV1): number | undefined {
  const starts = projectActionStart(snapshot, leaf).leaves;
  return starts.length > 0 && starts.every(start => !hasUnresolvedValue(start.facts)) ? snapshot.workDepth : undefined;
}

function boundValue(reference: WorkflowActionValueReferenceV1, context: WorkflowBindingContext, blockId: string, purpose: 'run' | 'definition', item?: WorkflowBoundItem): JsonValue | Unresolved {
  if (reference.kind === 'literal') return reference.value;
  if (reference.kind === 'input') {
    const value = Object.hasOwn(context.inputs, reference.name)
      ? readWorkflowValuePathV1(context.inputs[reference.name]!, reference.path ?? []) : undefined;
    return value === undefined ? { kind: 'unresolved' } : value;
  }
  if (reference.kind === 'origin_session_id') {
    if (purpose === 'definition' && !context.origin?.originSessionId) return { kind: 'unresolved' };
    if (!context.origin?.originSessionId) throw new WorkflowMaterializationFailureV1({ code: 'invalid_input', blockId });
    return context.origin.originSessionId;
  }
  if (reference.kind === 'item' && item) {
    const selected = readWorkflowValuePathV1(item[reference.field], reference.path ?? []);
    return selected === undefined ? { kind: 'unresolved' } : selected;
  }
  return { kind: 'unresolved' };
}

/**
 * Execution and read projections bind authored Action operands through the same value owner.
 * Text with deferred references resolves at run time. The admitted Session scope can also
 * bind text whose values and frozen field encoding are already known.
 */
export function bindWorkflowActionFieldV1(binding: WorkflowActionFieldBindingV1,
  context: WorkflowBindingContext, blockId: string, purpose: 'run' | 'definition', item?: WorkflowBoundItem,
  textEncoding?: WorkflowActionTextEncodingV1) {
  if (binding.kind === 'text') {
    const unresolved = { kind: 'unresolved' } satisfies Unresolved;
    if (textEncoding === undefined) return unresolved;
    const values = new Map<number, JsonValue>();
    for (const index of listWorkflowActionTextInputIndexesV1(binding.document)) {
      const reference = binding.input[index];
      if (reference === undefined) return unresolved;
      const value = boundValue(reference, context, blockId, purpose, item);
      if (hasUnresolvedValue(value)) return unresolved;
      values.set(index, value);
    }
    const rendered = renderWorkflowActionTextV1(binding.document, textEncoding, index => values.get(index));
    return rendered.ok ? rendered.value : unresolved;
  }
  if (binding.kind === 'object') return Object.fromEntries(Object.entries(binding.fields)
    .map(([field, reference]) => [field, boundValue(reference, context, blockId, purpose, item)]));
  return binding.kind === 'list' ? binding.items.map(reference => boundValue(reference, context, blockId, purpose, item))
    : boundValue(binding, context, blockId, purpose, item);
}

/** The person left out this part of a Workflow input whose value is known, so its field is absent rather than pending. */
function isUnsetInputPart(binding: WorkflowActionFieldBindingV1, context: WorkflowBindingContext): boolean {
  if (binding.kind !== 'input' || !Object.hasOwn(context.inputs, binding.name)) return false;
  const value = context.inputs[binding.name]!;
  return !hasUnresolvedValue(value) && readWorkflowValuePathV1(value, binding.path ?? []) === undefined;
}

export function bindWorkflowActionInputV1(bindings: Readonly<Record<string, WorkflowActionFieldBindingV1>>,
  context: WorkflowBindingContext, blockId: string, purpose: 'run' | 'definition', item?: WorkflowBoundItem, inputSchema?: unknown) {
  return Object.fromEntries(Object.entries(bindings)
    .filter(([, binding]) => purpose !== 'run' || !isUnsetInputPart(binding, context)).map(([field, binding]) => [field,
    bindWorkflowActionFieldV1(binding, context, blockId, purpose, item,
      inputSchema !== undefined && binding.kind === 'text' ? readWorkflowActionFieldTextEncodingV1(inputSchema, field) : undefined)]));
}

/** Read projections share execution's enumeration of already-bound loop items. */
export function bindWorkflowLeafInputsV1(definition: WorkflowDefinitionV1,
  leaf: Readonly<{ id: string; input: Readonly<Record<string, WorkflowActionFieldBindingV1>> }>,
  context: WorkflowBindingContext, purpose: 'run' | 'definition', inputSchema?: unknown) {
  return (actionItemContexts(definition, leaf.id, context) ?? [undefined])
    .map(item => bindWorkflowActionInputV1(leaf.input, context, leaf.id, purpose, item, inputSchema));
}

function hasUnresolvedValue(value: unknown): boolean {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current !== null && typeof current === 'object') {
      if ('kind' in current && current.kind === 'unresolved') return true;
      pending.push(...Object.values(current));
    }
  }
  return false;
}
export { hasUnresolvedValue as hasUnresolvedWorkflowValueV1 };

/** Whether an Action step may send a Session accepted findings to fix. A choice that is not known yet counts as one. */
function mayFixReviewFindings(definition: WorkflowDefinitionV1, leaf: Readonly<{ id: string; actionId: string; input: Readonly<Record<string, WorkflowActionFieldBindingV1>> }>,
  frames: readonly WorkflowResolvedInputsV1[], origin: WorkflowBindingContext['origin'], purpose: 'run' | 'definition'): boolean {
  if (leaf.actionId === 'review.apply') return !Object.hasOwn(leaf.input, 'destination');
  const then = leaf.actionId === 'review.start' ? leaf.input.then : undefined;
  if (!then) return false;
  const defaults = Object.fromEntries(definition.inputs.flatMap(field => field.default === undefined ? [] : [[field.name, field.default]]));
  return frames.some(frame => {
    const inputs = { ...defaults, ...frame };
    // An optional input the person left out is a known absence once the Run starts.
    if (purpose === 'run' && then.kind === 'input' && !Object.hasOwn(inputs, then.name)) return false;
    return bindWorkflowLeafInputsV1(definition, { id: leaf.id, input: { then } }, { inputs, origin }, purpose)
      .some(bound => bound.then === 'fix' || hasUnresolvedValue(bound.then));
  });
}

/** Host-only Run admission; unresolved Action choices finish admission at invocation. */
export function readWorkflowRunLeafStartRequestV1(leaf: MaterializedWorkflowLeafV1): Extract<AgentStartRequestV1, { kind: 'workflow_run_leaf' }> {
  if (leaf.kind === 'action' && Object.values(leaf.facts).some(value =>
    value !== null && typeof value === 'object' && 'kind' in value && value.kind === 'unresolved')) {
    return { kind: 'workflow_run_leaf', leaf, selection: 'deferred' };
  }
  return { kind: 'workflow_run_leaf', leaf };
}

/** Freezes a frame's declared round bounds before its first leaf can admit input. */
export function freezeWorkflowLoopLimitsV1(
  authored: WorkflowDefinitionV1,
  inputs: WorkflowResolvedInputsV1,
): WorkflowDefinitionV1 | null {
  const definition = structuredClone(authored);
  const declaredInputsByName = new Map(authored.inputs.map((input) => [input.name, input] as const));
  for (const block of walkWorkflowBlocks(workflowDefinitionInvocationBlocksV1(definition))) {
    if (block.kind === 'loop') {
      const repetition = block.repetition;
      if ((repetition.kind === 'until' || repetition.kind === 'evaluate') && typeof repetition.maxIterations !== 'number') {
        const name = repetition.maxIterations.name;
        const declared = declaredInputsByName.get(name);
        const value = Object.prototype.hasOwnProperty.call(inputs, name) ? inputs[name] : declared?.default;
        if (declared?.valueType !== 'number' || typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return null;
        Object.assign(block, { repetition: { ...repetition, maxIterations: value } });
      }
    }
  }
  return definition;
}

type WorkflowDefinitionForestInput = Readonly<{
  root: WorkflowDefinitionV1;
  sourceRef?: string;
  ingressContext?: MaterializeWorkflowAcceptedSnapshotV1Input['ingressContext'];
  readChild?: (ref: WorkflowDefinitionRefV1) => Promise<Readonly<{ definition: unknown; savedBy?: WorkflowDefinitionSavedByV1 | null }> | null>;
}>;

/**
 * The copy of a Workflow and every Workflow inside it that a trigger's sealed start carries. Reads the same source graph as the
 * start itself, so a child the device can't open is named by the step that uses it.
 */
export async function readArmedWorkflowCopyV1(input: Readonly<{
  definition: WorkflowDefinitionV1;
  target?: Omit<NonNullable<ArmedWorkflowCopyV1['target']>, 'definition'>;
  readChild: (ref: WorkflowDefinitionRefV1) => Promise<Readonly<Omit<ArmedWorkflowCopyV1['children'][string], 'definition'> & { definition: unknown }> | null>;
}>): Promise<Readonly<{ ok: true; copy: ArmedWorkflowCopyV1 }> | WorkflowMaterializationFailure> {
  const revisions = new Map<string, WorkflowArtifactRevisionV1 | undefined>();
  const forest = await readWorkflowDefinitionForest({ root: input.definition, sourceRef: input.target?.ref,
    readChild: async ref => {
      const child = await input.readChild(ref);
      revisions.set(formatWorkflowDefinitionRefV1(ref), child?.revision);
      return child;
    } });
  if (!forest.ok) return forest;
  const children: ArmedWorkflowCopyV1['children'] = {};
  for (const [ref, definition] of forest.definitions) {
    if (ref === '$root') continue;
    const revision = revisions.get(ref);
    children[ref] = { definition, ...(revision ? { revision, savedBy: forest.childSavedBy.get(ref) ?? null } : {}) };
  }
  return { ok: true, copy: { ...(input.target ? { target: { ...input.target, definition: input.definition } } : {}), children } };
}

async function readWorkflowDefinitionForest({ root, sourceRef, ingressContext, readChild }: WorkflowDefinitionForestInput):
  Promise<Readonly<{ ok: true; definitions: ReadonlyMap<string, WorkflowDefinitionV1>;
    /** Who saved each child that anyone with write access can change, null when unknown. Builtin and plugin children have none. */
    childSavedBy: ReadonlyMap<string, WorkflowDefinitionSavedByV1 | null> }> | WorkflowMaterializationFailure> {
  const definitions = new Map<string, WorkflowDefinitionV1>([['$root', root]]);
  const childSavedBy = new Map<string, WorkflowDefinitionSavedByV1 | null>();
  const visiting = new Set<string>(sourceRef === undefined ? [] : [sourceRef]);
  type ResolveTask = { kind: 'enter'; leaf: Extract<WorkflowLeafV1, { kind: 'workflow' }> }
    | { kind: 'exit'; ref: string };
  const pending: ResolveTask[] = leavesOf(root).filter((leaf) => leaf.kind === 'workflow')
    .reverse().map((leaf) => ({ kind: 'enter', leaf }));
  while (pending.length > 0) {
    const task = pending.pop()!;
    if (task.kind === 'exit') { visiting.delete(task.ref); continue; }
    const ref = parseWorkflowDefinitionRefV1(task.leaf.workflowRef);
    if (!ref) return invalidInput(task.leaf.id);
    const key = formatWorkflowDefinitionRefV1(ref);
    if (visiting.has(key)) return invalidInput(task.leaf.id, [{ code: 'invalid_input', blockId: task.leaf.id,
      path: `/blocks/${task.leaf.id}/workflowRef`, severity: 'error', message: 'Workflow composition cannot contain a cycle.' }]);
    if (definitions.has(key)) continue;
    const source = await readChild?.(ref);
    if (!source) return { ok: false, error: { code: 'source_unavailable', blockId: task.leaf.id } };
    const child = validateWorkflowDefinition(source.definition, { context: ingressContext });
    if (!child.valid || !child.normalizedDefinition) return invalidDefinition(child.issues, task.leaf.id);
    definitions.set(key, child.normalizedDefinition);
    if (ref.kind === 'artifact' || ref.kind === 'repo') childSavedBy.set(key, source.savedBy ?? null);
    visiting.add(key);
    pending.push({ kind: 'exit', ref: key });
    pending.push(...leavesOf(child.normalizedDefinition).filter((leaf) => leaf.kind === 'workflow')
      .reverse().map((leaf): ResolveTask => ({ kind: 'enter', leaf })));
  }

  return { ok: true, definitions, childSavedBy };
}

/** Trigger Save validates the same source graph before persisting a placement without Session access. */
export async function validateWorkflowSessionContentPlacementV1(input: WorkflowDefinitionForestInput, placement: WorkflowSessionContentPlacementV1):
  Promise<WorkflowMaterializationErrorV1 | undefined> {
  const forest = await readWorkflowDefinitionForest(input);
  return forest.ok ? readWorkflowSessionContentPlacementRefusalV1(forest.definitions.values(), placement) : forest.error;
}

/** The one pre-effect pass for direct, saved, inline and trigger admission. */
export async function materializeWorkflowAcceptedSnapshotV1(input: MaterializeWorkflowAcceptedSnapshotV1Input): Promise<MaterializeWorkflowAcceptedSnapshotV1Result> {
  return materializeWorkflowV1(input, 'run');
}

/** Definition authority resolves the same leaves, without binding future Run inputs. */
export async function materializeWorkflowDefinitionAuthorityV1(
  input: Omit<MaterializeWorkflowAcceptedSnapshotV1Input, 'admission'>,
): Promise<MaterializeWorkflowDefinitionAuthorityV1Result> {
  return materializeWorkflowV1({ ...input, admission: { kind: 'user' } }, 'definition');
}

function materializeWorkflowV1(input: MaterializeWorkflowAcceptedSnapshotV1Input, purpose: 'run'): Promise<MaterializeWorkflowAcceptedSnapshotV1Result>;
function materializeWorkflowV1(input: MaterializeWorkflowAcceptedSnapshotV1Input, purpose: 'definition'): Promise<MaterializeWorkflowDefinitionAuthorityV1Result>;
async function materializeWorkflowV1(input: MaterializeWorkflowAcceptedSnapshotV1Input, purpose: 'run' | 'definition'): Promise<MaterializeWorkflowAcceptedSnapshotV1Result | MaterializeWorkflowDefinitionAuthorityV1Result> {
  const replay = input.replay;
  if (replay) {
    if (purpose !== 'run') return invalidInput();
    const override = replay.agentOverride && WorkflowReplayAgentOverrideV1Schema.safeParse(replay.agentOverride);
    if (override && !override.success) return invalidInput();
    if (replay.agentOverride && !replay.snapshot.materializedLeaves.some(leaf => leaf.kind === 'step'
      && leaf.sourceKey === replay.agentOverride!.sourceKey && leaf.blockId === replay.agentOverride!.blockId)) return invalidInput();
    input = { ...input, definition: replay.snapshot.authoredDefinition, definitionValidation: undefined, roleOverrides: replay.snapshot.roleOverrides,
      context: { ...input.context, machineId: replay.snapshot.machineId,
        workspaceTarget: replay.snapshot.workspaceTarget, executionTarget: replay.snapshot.executionTarget,
        origin: replay.snapshot.origin } };
  }
  const overrides = WorkflowRoleOverridesV1Schema.safeParse(input.roleOverrides ?? []);
  if (!overrides.success) return invalidInput(undefined, overrides.error.issues.map((issue) => ({
    code: 'invalid_input', path: `/roleOverrides/${issue.path.map(String).join('/')}`, message: issue.message, severity: 'error',
  })));
  const normalized = input.definitionValidation ?? validateWorkflowDefinition(input.definition, { context: input.ingressContext });
  if (!normalized.valid || !normalized.normalizedDefinition) return invalidDefinition(normalized.issues);
  const root = normalized.normalizedDefinition;
  // One finite admission observes each consumed source once; a later operation
  // opens it afresh. Unchanged frozen replay never opens the mutable catalog.
  const roleSelections = new Map<string | undefined, Promise<NonNullable<MaterializeWorkflowAcceptedSnapshotV1Input['roleSelection']>>>();
  const readRoleSelection = async (roleId?: string): Promise<NonNullable<MaterializeWorkflowAcceptedSnapshotV1Input['roleSelection']>> => {
    let selected = roleSelections.get(roleId);
    if (!selected) {
      selected = input.effects.readRoleSelection?.(roleId) ?? Promise.resolve({});
      roleSelections.set(roleId, selected);
    }
    return { ...await selected, ...(roleId === undefined ? {} : await readRoleSelection()), ...input.roleSelection };
  };
  const resolveSessionTargetFn = input.effects.resolveSessionTarget;
  const sessionTargetPromises = new Map<string, Promise<WorkflowResolvedSessionTargetV1 | null | undefined>>();
  const resolveSessionTarget = resolveSessionTargetFn
    ? async (value: JsonValue): Promise<WorkflowResolvedSessionTargetV1 | null> => {
        const key = createCanonicalJsonSigningInput(value);
        let pending = sessionTargetPromises.get(key);
        if (!pending) {
          pending = resolveSessionTargetFn(value);
          sessionTargetPromises.set(key, pending);
        }
        return (await pending) ?? null;
      }
    : undefined;
  if (purpose === 'run') {
    try {
      input = { ...input, context: { ...input.context, inputs: await resolveWorkflowContextInputsV1({ definition: root,
        inputs: input.context.inputs, originSessionId: input.context.origin?.originSessionId,
        resolveSessionTarget }) } };
    } catch (error) {
      if (error instanceof WorkflowInputErrorV1) return invalidInput(error.issues[0]?.blockId, error.issues);
      throw error;
    }
  }
  const runtimeRoot = replay?.reviewScope === 'new_commits'
    ? (await import('./builtins/reviewAndConverge.js')).bindReviewWorkflowPreparedScopeV1(root)
    : root;
  const frozenRoot = purpose === 'definition' ? structuredClone(root) : freezeWorkflowLoopLimitsV1(runtimeRoot, input.context.inputs);
  if (!frozenRoot) return invalidInput();
  const sourceRef = input.context.source.kind === 'saved' ? input.context.source.definitionId
    : input.context.source.kind === 'catalog' ? input.context.source.ref
      : input.context.source.kind === 'repo' ? input.context.source.workflow
      : input.context.source.kind === 'automation' ? input.context.source.definitionId : undefined;
  const forest = await readWorkflowDefinitionForest({ root, sourceRef, ingressContext: input.ingressContext,
    readChild: replay ? async ref => {
      const key = formatWorkflowDefinitionRefV1(ref);
      const definition = replay.snapshot.frozenChildren[key];
      return definition ? { definition, savedBy: replay.snapshot.frozenChildrenSavedBy?.[key] } : null;
    } : input.effects.readWorkflowDefinition,
  });
  if (!forest.ok) return forest;
  const { definitions } = forest;
  if (!replay && input.sessionContentPlacement) {
    const refusal = readWorkflowSessionContentPlacementRefusalV1(definitions.values(), input.sessionContentPlacement);
    if (refusal) return { ok: false, error: refusal };
  }

  // Session and originless admissions cannot substitute for a Discussion context owner.
  if (purpose === 'run' && !input.context.origin?.discussion) {
    for (const definition of definitions.values()) {
      if (readWorkflowContextConsumerV1(definition, 'discussion')) return invalidInput();
    }
  }
  // Context belongs to the Run's frozen origin even across nested Workflow frames.
  if (purpose === 'run' && !input.context.origin?.originSessionId) {
    for (const definition of definitions.values()) {
      if (readWorkflowContextConsumerV1(definition, 'session')) return invalidInput();
    }
  }

  const concrete = new Map<string, WorkflowDefinitionV1>();
  // Reused child definitions may bind different immutable inputs at each parent use.
  // Enumerate those admitted values, while invocation identity stays with its ordinary frame.
  const sourceInputs = new Map<string, WorkflowResolvedInputsV1[]>([['$root', [input.context.inputs]]]);
  const inputFrames = [{ sourceKey: '$root', inputs: input.context.inputs }];
  while (inputFrames.length > 0) {
    const frame = inputFrames.pop()!;
    const authored = definitions.get(frame.sourceKey)!;
    for (const leaf of leavesOf(authored)) {
      if (leaf.kind !== 'workflow') continue;
      const child = definitions.get(leaf.workflowRef);
      if (!child) continue;
      const context = { inputs: frame.inputs, origin: input.context.origin };
      for (const item of actionItemContexts(authored, leaf.id, context) ?? [undefined]) {
        const inputs: WorkflowResolvedInputsV1 = Object.fromEntries(child.inputs.filter(input => input.default !== undefined)
          .map(input => [input.name, input.default!]));
        for (const [name, reference] of Object.entries(leaf.input)) inputs[name] = boundValue(reference, context, leaf.id, purpose, item);
        if (purpose === 'run') {
          try {
            // Ordinary data may still depend on a prior invocation. Only
            // Session context defaults must be concrete at parent admission.
            const contextFields = child.inputs.filter(field => field.defaultFrom
              || field.inputType && 'hostType' in field.inputType && field.inputType.hostType === 'agentParticipant');
            Object.assign(inputs, await resolveWorkflowContextInputsV1({ definition: { ...child, inputs: contextFields },
              inputs: Object.fromEntries(contextFields.filter(field => Object.hasOwn(inputs, field.name)).map(field => [field.name, inputs[field.name]!])),
              originSessionId: input.context.origin?.originSessionId, resolveSessionTarget }));
          } catch (error) {
            if (error instanceof WorkflowInputErrorV1) return invalidInput(leaf.id, error.issues);
            throw error;
          }
        }
        const previous = sourceInputs.get(leaf.workflowRef) ?? [];
        if (previous.some(candidate => sameStrictJsonValue(candidate, inputs))) continue;
        sourceInputs.set(leaf.workflowRef, [...previous, inputs]);
        inputFrames.push({ sourceKey: leaf.workflowRef, inputs });
      }
    }
  }
  const materializedLeaves: WorkflowMaterializedLeafV1[] = [];
  const fixPermissions: AgentPermissionIntentV1[] = [];
  const materializedLeafByKey = new Map<string, WorkflowMaterializedLeafV1>();
  /** Steps that write into a Session that existed before the Run, directly or through the step they continue. */
  const existingSessionStepKeys = new Set<string>();
  const frozenLeafByKey = replay
    ? new Map<string, WorkflowMaterializedLeafV1>(replay.snapshot.materializedLeaves.map((entry) => [`${entry.sourceKey}\u0000${entry.blockId}`, entry]))
    : undefined;
  const profiles = new Map<string, AiLaunchProfile | null>();
  const readPreset = async (profileId: string): Promise<AiLaunchProfile | undefined> => {
    if (!profiles.has(profileId)) profiles.set(profileId, await input.effects.readLaunchProfile?.(profileId) ?? null);
    return profiles.get(profileId) ?? undefined;
  };
  let defaultSessionAgent: Promise<SessionStartRoutingV1 | undefined> | undefined;
  const readDefaultSessionAgent = () => defaultSessionAgent ??=
    Promise.resolve(input.effects.readDefaultSessionAgentTarget?.()).then(target =>
      target && { target, key: buildBackendTargetKeyV2(target) });
  const triggerCaller = input.context.actionCaller;
  const scheduledClaim = input.admission.kind === 'trigger' && triggerCaller?.kind === 'automationRun'
    && triggerCaller.cause.kind === 'trigger' && triggerCaller.cause.triggerKind === 'schedule';
  const useScheduledRoleAgentDefaults = !replay && (scheduledClaim || input.useScheduledRoleAgentDefaults === true);
  let scheduledRoleAgent: Promise<Readonly<{ engine?: RoleEngineV1; installedAgents?: string[] }>> | undefined;
  const readScheduledRoleAgent = () => scheduledRoleAgent ??= (async () => {
    const managed = await input.effects.readScheduledRoleManagedDefaults?.(input.context.workspaceTarget.project) ?? {};
    const start = prepareSessionStartV1({ composer: {}, account: {}, managed, deferredRouting: true, routingFor: () => undefined });
    if (!start.ok) return {};
    const inventory = start.agentTarget ? undefined : await input.effects.readScheduledRoleAgentInventory?.();
    const completed = start.complete(start.agentTarget
      ? { selectedTarget: { target: start.agentTarget, key: buildBackendTargetKeyV2(start.agentTarget) } }
      : { installedAgentTargets: inventory?.map(({ target }) => target) ?? [] });
    return completed.ok ? { engine: { agentTargetKey: buildBackendTargetKeyV2(completed.fields.agentTarget),
      ...roleEngineModelFieldsV1(completed.fields.modelSelection?.ref) } } : { installedAgents: inventory?.map(({ title }) => title) };
  })();
  const readRoleStepSelection = async (roleId: string, step: Pick<RoleStepSelection, 'workflowRoles' | 'runOverrides'> = {},
    scheduledFreshStart = false, profileId?: string | null): Promise<RoleStepSelection> => {
    const roleSelection = { ...await readRoleSelection(roleId), ...step };
    const preset = profileId ? await readPreset(profileId) : undefined;
    const presetTarget = preset && getProfileDefaultBackendTarget(preset);
    const presetEngine = presetTarget?.kind === 'agent' ? { agentTargetKey: buildBackendTargetKeyV2(presetTarget) } : undefined;
    if (scheduledFreshStart) {
      const { defaultEngine: _origin, availableAgentTargetKeys: _originInventory, ...authored } = roleSelection;
      const role = resolveRoleSelectionV1({ ...authored, roleId });
      if (!role.ok || role.selection.engine) return roleSelection;
      const fallback = presetEngine ? { engine: presetEngine, installedAgents: undefined } : await readScheduledRoleAgent();
      if (!fallback.engine) throw new WorkflowStepSelectionErrorV1({ code: 'target_unavailable', reason: 'engine_unavailable',
        roleId, roleName: role.selection.name,
        ...(fallback.installedAgents === undefined ? {} : { installedAgents: fallback.installedAgents }) });
      return { ...authored, defaultEngine: fallback.engine };
    }
    // A Role without its own Agent uses the Preset's Agent before the ambient default.
    if (presetEngine) return { ...roleSelection, defaultEngine: presetEngine };
    if (roleSelection.defaultEngine) return roleSelection;
    const role = resolveRoleSelectionV1({ ...roleSelection, roleId });
    const fallback = role.ok && !role.selection.engine ? await readDefaultSessionAgent() : undefined;
    return fallback ? { ...roleSelection, defaultEngine: { agentTargetKey: fallback.key } } : roleSelection;
  };
  /** Opens the Preset a step names, once per admission, with the Role it starts as. */
  const openPreset = async (profileId: string | undefined, target: WorkflowRunExecutionTargetV1, blockId: string,
    workflowRoles: WorkflowDefinitionV1['roles'], existingRole?: ResolvedRoleV1, secretReferenceOverlay?: SecretReferenceOverlayV1,
  ): Promise<WorkflowMaterializationFailure | { ok: true; profile?: AiLaunchProfile; role?: ResolvedRoleV1;
    admittedPresetSecretBindingsV1?: AdmittedPresetSecretBindingsV1 }> => {
    const profile = profileId === undefined ? undefined : await readPreset(profileId);
    if (profileId !== undefined && !profile) return unavailable(blockId, { code: 'target_unavailable', reason: 'profile_unavailable' });
    if (profile && !profileAllowsWorkflowExecutionTarget(profile, target)) return unavailable(blockId);
    const captured = profile && target.kind === 'session' ? capturePresetSecretBindingsV1({
      requirements: profile.envVarRequirements, bindings: profile.secretBindings, overlay: secretReferenceOverlay,
      savedStorage: profile.defaultPersistenceModeByTargetKey,
    }) : undefined;
    if (captured?.ok === false) return invalidInput(blockId);
    let role = existingRole;
    const startsAs = profile && projectSessionStartPresetV1(profile).startsAs;
    // A fixed Workflow leaf can select one agent. An explicit Role pin still wins.
    if (!role && startsAs?.kind === 'crew') return unavailable(blockId, { code: 'target_unavailable', reason: 'profile_unavailable' });
    if (!role && startsAs?.kind === 'role') {
      const roleId = startsAs.roleId;
      const result = resolveRoleSelectionV1({
        ...await readRoleSelection(roleId), roleId, workflowRoles, runOverrides: overrides.data,
      });
      if (!result.ok) return { ok: false, error: { ...result.refusal, blockId } };
      role = result.selection;
    }
    const kindRefusal = role && readRoleStartKindRefusalV1(role, target.kind === 'session' ? 'session' : 'background_run');
    if (kindRefusal) return { ok: false, error: { ...kindRefusal, blockId } };
    return { ok: true, profile, role, admittedPresetSecretBindingsV1: captured?.admitted };
  };
  /** Completes a Session start Action with the Preset its own input names, as a direct start does. */
  const completeActionPreset = async (actionInput: Record<string, unknown>, blockId: string,
    workflowRoles: WorkflowDefinitionV1['roles'], selectedRole?: ResolvedRoleV1,
  ): Promise<WorkflowMaterializationFailure | { ok: true; input: Record<string, unknown>; modelSelection?: SessionSpawnNewSelectionV2['modelSelection'];
    admittedPresetSecretBindingsV1?: AdmittedPresetSecretBindingsV1 }> => {
    // What an earlier step decides stays open, and the Preset completes the rest around it.
    const deferred = Object.fromEntries(Object.entries(actionInput).filter(([, value]) => hasUnresolvedValue(value)));
    const known = SessionSpawnNewMachineActionInputV2Schema.safeParse(
      Object.fromEntries(Object.entries(actionInput).filter(([field]) => !Object.hasOwn(deferred, field))));
    if (!known.success) return invalidInput(blockId);
    const start = known.data;
    let role = selectedRole;
    if (!role && start.roleId) {
      const result = resolveRoleSelectionV1({ ...await readRoleSelection(start.roleId), roleId: start.roleId, workflowRoles,
        runOverrides: overrides.data,
        ...(start.agentTarget ? { availableAgentTargetKeys: undefined, defaultEngine: { agentTargetKey: buildBackendTargetKeyV2(start.agentTarget) } } : {}) });
      if (!result.ok) return { ok: false, error: { ...result.refusal, blockId } };
      role = result.selection;
    }
    const opened = await openPreset(start.profileId ?? undefined, { kind: 'session' }, blockId, workflowRoles, role, start.secretReferenceOverlay);
    if (!opened.ok) return opened;
    const documents = { preset: opened.profile, role: opened.role };
    const prepared = prepareSessionSpawnStartV1(start, { documents, routingFor: readWorkflowStartRouting, managed: {} });
    if (!prepared.ok) return { ok: false, error: { ...prepared.refusal, blockId } };
    const choices = readSessionStartSetupConnectedAccountsV1(start, documents);
    if (choices !== undefined && (!prepared.agentTarget || !input.effects.readSetupConnectedServiceFacts)) return unavailable(blockId);
    const completed = prepared.complete({ setupConnectedServiceFacts: choices === undefined || !prepared.agentTarget ? undefined
      : await input.effects.readSetupConnectedServiceFacts!(choices, prepared.agentTarget, start) });
    if (!completed.ok) return { ok: false, error: { ...completed.refusal, blockId } };
    return { ok: true, admittedPresetSecretBindingsV1: opened.admittedPresetSecretBindingsV1, modelSelection: completed.input.modelSelection,
      input: { ...completed.input, ...(start.modelSelection === null ? { modelSelection: null } : {}), ...deferred } };
  };
  const resolveProfileSelection = async (profileId: string | undefined, selection: WorkflowResolvedStepSelectionV1,
    target: WorkflowRunExecutionTargetV1, blockId: string, workflowRoles: WorkflowDefinitionV1['roles'],
    existingRole?: ResolvedRoleV1, options?: {
      roleSuppliedEngine?: boolean; completeParticipant?: boolean; agentStep?: boolean; suppressInheritedAutomations?: boolean;
      secretReferenceOverlay?: SecretReferenceOverlayV1;
      presetEngineFallback?: AuthoredAgentParticipantSelectionV1['presetEngineFallback'];
    },
  ): Promise<WorkflowMaterializationFailure | { ok: true; selection: WorkflowResolvedStepSelectionV1; role?: ResolvedRoleV1;
    configuration?: SessionSpawnNewSelectionV2['configuration'];
    admittedPresetSecretBindingsV1?: AdmittedPresetSecretBindingsV1; initialTriggers?: WorkflowMaterializedLeafV1['initialTriggers'] }> => {
    const opened = await openPreset(profileId, target, blockId, workflowRoles, existingRole, options?.secretReferenceOverlay);
    if (!opened.ok) return opened;
    const { role, admittedPresetSecretBindingsV1 } = opened;
    const preset = opened.profile && projectSessionStartPresetV1(opened.profile);
    const routing = selection.agentTarget ? readWorkflowStartRouting(buildBackendTargetKeyV2(selection.agentTarget)) : undefined;
    const authoredModel = options?.roleSuppliedEngine ? undefined : readAuthoredSessionModelSelection(selection);
    const needsSessionDefault = options?.completeParticipant && !routing
      && !(preset && getProfileDefaultBackendTarget(preset)) && !role?.engine;
    const fallback = options?.presetEngineFallback;
    const fallbackEngine = fallback ?? (needsSessionDefault ? (await readRoleSelection()).defaultEngine : undefined);
    const fallbackTarget = fallbackEngine && readWorkflowStartRouting(fallbackEngine.agentTargetKey);
    if (fallback && !fallbackTarget) return unavailable(blockId);
    const fallbackConfiguration = fallback?.configuration;
    const unset = { value: null, updatedAtMs: fallbackConfiguration?.mode.updatedAtMs ?? 0 };
    const parent = fallbackTarget ? {
      target: fallbackTarget,
      modelSelection: fallback?.modelSelection,
      configuration: fallbackConfiguration && { ...fallbackConfiguration, model: unset, permissionIntent: unset },
    } : undefined;
    const start = prepareSessionStartV1({
      composer: {
        target: options?.roleSuppliedEngine ? undefined : routing,
        modelSelection: authoredModel,
        approvalProfileId: selection.approvalProfileId,
        permissionMode: parseAgentPermissionIntentV1Alias(selection.permissionMode ?? '') ?? undefined,
        capabilitySelection: selection.capabilitySelection,
        transcriptStorage: selection.transcriptStorage ?? undefined,
      },
      preset,
      role: role && { ok: true, selection: role },
      managed: {},
      account: needsSessionDefault && !parent?.target ? { target: await readDefaultSessionAgent() } : {},
      parent,
      routingFor: readWorkflowStartRouting,
      connectedServiceOverrides: selection,
      useSetupConnectedServices: selection.connectedServices !== null && preset?.connectedAccounts !== undefined,
      suppressInheritedAutomations: options?.suppressInheritedAutomations,
      requireExactParticipantCompatibility: options?.completeParticipant,
    });
    if (!start.ok) return { ok: false, error: { ...start.refusal, blockId } };
    const workspaceLimit = start.workspaceWrites && options?.agentStep ? { workspaceWrites: start.workspaceWrites } : {};
    if (preset && !options?.completeParticipant && !routing && !getProfileDefaultBackendTarget(preset) && !role?.engine) {
      return { ok: true, selection: { ...selection, ...workspaceLimit }, role, admittedPresetSecretBindingsV1,
        initialTriggers: mergeSessionStartAutomationsV1(undefined, preset.automations, role?.automations) };
    }
    const choices = selection.connectedServices === null ? undefined : preset?.connectedAccounts;
    if (choices !== undefined && (!start.agentTarget || !input.effects.readSetupConnectedServiceFacts)) return unavailable(blockId);
    const facts = choices === undefined || !start.agentTarget ? undefined
      : await input.effects.readSetupConnectedServiceFacts!(choices, start.agentTarget, selection);
    const decision = start.complete({ setupConnectedServiceFacts: facts });
    if (!decision.ok) return { ok: false, error: { ...decision.refusal, blockId } };
    const fields = decision.fields;
    const targetKey = buildBackendTargetKeyV2(fields.agentTarget);
    const roleEffort = role?.engine && readWorkflowStartRouting(role.engine.agentTargetKey)?.key === targetKey
      ? roleEffortToSessionConfigOptionOverridesV1(role.engine.effort) : null;
    const { modelSelection: authoredModelField, sessionConfigOptionOverrides: config, ...remaining } = selection;
    const model = fields.modelSelection === authoredModel && authoredModel !== authoredModelField
      ? authoredModelField : fields.modelSelection;
    const stepConfig = options?.roleSuppliedEngine && !roleEffort && config
      ? { ...config, overrides: (({ [PROVIDER_REASONING_EFFORT_OPTION_ID]: _roleEffort, ...other }) => other)(config.overrides) }
      : config;
    // A participant's launch carries the Preset's configuration whole; a step takes from it what it leaves open.
    const setUp = options?.completeParticipant ? undefined : fields.configuration;
    const presetConfig = setUp && options?.agentStep ? buildSessionConfigOptionOverridesFromServerStart(setUp) : null;
    const selectedConfig = presetConfig ? { ...presetConfig, ...stepConfig,
      overrides: { ...presetConfig.overrides, ...stepConfig?.overrides } } : stepConfig;
    const permissionMode = fields.permissionMode ?? setUp?.permissionIntent.value ?? undefined;
    const namesTools = selection.allowedTools !== undefined || selection.unlistedTools !== undefined;
    return { ok: true, role, admittedPresetSecretBindingsV1, initialTriggers: fields.initialTriggers,
      configuration: fields.configuration ?? undefined, selection: {
      ...remaining,
      ...workspaceLimit,
      ...(decision.connected.bindings ? { connectedServices: decision.connected.bindings } : {}),
      ...(decision.connected.intents.length ? { teamCredentialBindings: mergeSessionTeamCredentialBindingIntents({
        explicit: selection.teamCredentialBindings, admitted: decision.connected.intents,
      }) } : {}),
      agentTarget: fields.agentTarget,
      ...(model !== undefined ? { modelSelection: model } : {}),
      ...(permissionMode !== undefined ? { permissionMode } : {}),
      ...(!namesTools && setUp?.allowedTools ? { allowedTools: setUp.allowedTools } : {}),
      ...(!namesTools && setUp?.unlistedTools ? { unlistedTools: setUp.unlistedTools } : {}),
      ...(options?.agentStep && target.kind === 'session' && selection.acpSessionModeId === undefined && setUp?.mode.value
        ? { acpSessionModeId: setUp.mode.value } : {}),
      ...(fields.approvalProfileId !== undefined ? { approvalProfileId: fields.approvalProfileId } : {}),
      ...(fields.capabilitySelection != null ? { capabilitySelection: fields.capabilitySelection } : {}),
      ...(target.kind === 'session' ? {
        ...(fields.transcriptStorage ? { transcriptStorage: fields.transcriptStorage } : {}),
        ...(fields.initialToolCalls !== undefined ? { initialToolCalls: fields.initialToolCalls } : {}),
      } : {}),
      codingPromptBehaviorOverrides: fields.codingPromptBehaviorOverrides ?? {},
      ...(roleEffort && !readProviderReasoningEffortSelection(selectedConfig?.overrides) ? { sessionConfigOptionOverrides: {
        ...roleEffort, updatedAt: selectedConfig?.updatedAt ?? roleEffort.updatedAt,
        overrides: { ...roleEffort.overrides, ...selectedConfig?.overrides },
      } } : selectedConfig !== undefined ? { sessionConfigOptionOverrides: selectedConfig } : {}),
    } };
  };
  for (const [sourceKey, authored] of definitions) {
    // Child inputs are bound at the inline frame's admission, not the parent's.
    let definition = sourceKey === '$root' ? frozenRoot : structuredClone(authored);
    // A nested frame's ordinary binder consumes literal defaults, so retain the
    // source Session as an exact admitted default in its executable definition.
    if (purpose === 'run' && sourceKey !== '$root' && input.context.origin?.originSessionId
      && definition.inputs.some(field => field.defaultFrom === 'origin_session')) {
      const defaults = await resolveWorkflowContextInputsV1({ definition: { inputs: definition.inputs.filter(field => field.defaultFrom) }, inputs: {},
        originSessionId: input.context.origin.originSessionId, resolveSessionTarget });
      definition = { ...definition, inputs: definition.inputs.map(field => {
        if (!field.defaultFrom) return field;
        const { defaultFrom: _defaultFrom, ...declared } = field;
        return { ...declared, required: false, default: defaults[field.name]! };
      }) };
    }
    const leaves = leavesOf(definition);
    const authorityBindings: Array<{ inputName: string; targets: NonNullable<WorkflowMaterializedLeafV1['sessionAuthorityBindings']>[number]['targets'] }> = [];
    if (purpose === 'run' || input.effects.admitSessionAuthority) {
      for (const field of authored.inputs.filter(field => field.valueType === 'json' && field.inputType
        && 'hostType' in field.inputType && field.inputType.hostType === 'session')) {
        const targets: NonNullable<WorkflowMaterializedLeafV1['sessionAuthorityBindings']>[number]['targets'] = [];
        for (const inputs of sourceInputs.get(sourceKey) ?? []) {
          const value = Object.hasOwn(inputs, field.name) ? inputs[field.name] : field.default;
          // Birth-trigger authoring admits explicit targets, while a future
          // Session's context defaults and deferred values stay unresolved.
          if (purpose === 'definition' && (value === undefined || hasUnresolvedValue(value))) continue;
          if (value === undefined && !field.required) continue;
          const target = value === undefined ? null : await resolveSessionTarget?.(value);
          if (!target || !sameStrictJsonValue(target.address, value) || !target.machineId.trim()) {
            return invalidInput(leaves[0]?.id, workflowInputErrorV1(field.name, 'invalid_input').issues);
          }
          // Check each concrete frame target before recording authority. The
          // declaration and ordinary Account access are not a Session grant.
          if (input.effects.admitSessionAuthority) {
            if (!await input.effects.admitSessionAuthority(target)) return { ok: false, error: { code: 'subtree_denied', blockId: leaves[0]?.id } };
          } else if (!mayAdmitSessionWithoutDedicatedAuthority(input)) {
            return { ok: false, error: { code: 'target_unavailable', reason: 'run_admission_unavailable', blockId: leaves[0]?.id } };
          }
          if (!targets.some(accepted => sameStrictJsonValue(accepted, target))) targets.push(structuredClone(target));
        }
        if (targets.length > 0) authorityBindings.push({ inputName: field.name, targets });
      }
    }
    const targetById = new Map<string, WorkflowRunExecutionTargetV1>();
    let conditionalStepIds: ReadonlySet<string> | undefined;
    const retainLeaf = (sidecar: WorkflowMaterializedLeafV1) => {
      targetById.set(sidecar.blockId, sidecar.executionTarget);
      materializedLeaves.push(sidecar);
      materializedLeafByKey.set(`${sourceKey}\u0000${sidecar.blockId}`, sidecar);
    };
    // Semantic validation already proves producer order and lexical visibility.
    for (const leaf of leaves) {
      const leafKey = `${sourceKey}\u0000${leaf.id}`;
      const writesIntoExistingSession = ({ conversation }: WorkflowMaterializedLeafV1['selection']) => leaf.kind === 'step'
        && workflowStepWritesIntoExistingSessionV1(conversation, (producer) => existingSessionStepKeys.has(`${sourceKey}\u0000${producer}`));
      const frozen = frozenLeafByKey?.get(leafKey);
      if (replay && (!frozen || frozen.kind !== leaf.kind)) return invalidInput(leaf.id);
      if (leaf.kind === 'step' && frozen?.unavailableEngine) {
        leaf.execution = structuredClone(frozen.selection);
        retainLeaf(structuredClone(frozen));
        continue;
      }
      if (leaf.kind === 'finish') {
        const executionTarget = frozen?.executionTarget ?? input.context.executionTarget;
        const sidecar: WorkflowMaterializedLeafV1 = {
          sourceKey,
          blockId: leaf.id,
          kind: 'finish',
          selection: frozen ? structuredClone(frozen.selection) : {},
          executionTarget,
          authoredWorkspace: frozen?.authoredWorkspace ?? { kind: 'inherit' },
        };
        retainLeaf(sidecar);
        continue;
      }
      if (!replay && (leaf.kind === 'step' || leaf.kind === 'code') && workflowRetryNeedsConsentV1(leaf.retry, false)) {
        return invalidInput(leaf.id);
      }
      const agentOverride = replay?.agentOverride?.sourceKey === sourceKey && replay.agentOverride.blockId === leaf.id
        ? replay.agentOverride : undefined;
      let resolved: ReturnType<typeof resolveWorkflowStepSelectionV1>;
      let boundEngines: WorkflowMaterializedLeafV1['engineBindings'];
      let boundSessions: WorkflowMaterializedLeafV1['sessionBindings'];
      let boundParticipants: WorkflowMaterializedLeafV1['participantBindings'];
      try {
        const participantBinding = leaf.execution?.participant ?? definition.defaults.participant ?? frozen?.participantBindings?.reference;
        const roleSelection = !participantBinding && leaf.kind === 'step' && (!frozen || agentOverride)
          ? await readRoleSelection() : input.roleSelection;
        const conversation = leaf.execution?.conversation ?? definition.defaults.conversation;
        const engine = readWorkflowEngineChoiceV1(definition.defaults, leaf.execution);
        const producer = conversation?.kind === 'from_step'
          ? materializedLeafByKey.get(`${sourceKey}\u0000${conversation.producer.blockId}`)
          : undefined;
        const binding = participantBinding ? undefined : engine && 'kind' in engine ? engine : producer?.engineBindings?.reference;
        const frameInputs = sourceInputs.get(sourceKey) ?? [];
        if (participantBinding && purpose === 'run') {
          // A chosen participant owns its existing Session setup or complete fresh launch;
          // ambient Workflow defaults are fallback choices, not launch overrides.
          if (leaf.kind !== 'step'
            || frozen && (!frozen.participantBindings
              || !sameStrictJsonValue(frozen.participantBindings.reference, participantBinding))
            || !frozen && (leaf.execution?.permissionMode !== undefined && leaf.execution.permissionMode !== 'read-only'
              || Object.keys(leaf.execution ?? {}).some(key => key !== 'participant' && key !== 'permissionMode' && key !== 'approvalProfileId'
              && key !== 'workspace'
              && !(key === 'executionTarget' && leaf.execution?.executionTarget?.kind === 'session')))) return invalidInput(leaf.id);
          boundParticipants = { reference: participantBinding, selections: [] };
          const reviewSession = leaf.input?.some(binding =>
            binding.kind === 'literal' && ReviewSessionInputV1Schema.safeParse(binding.value).success);
          for (const inputs of frameInputs) {
            const items = participantBinding.kind === 'item'
              ? participantBinding.roster !== undefined
                ? Array.isArray(inputs[participantBinding.roster])
                  ? (inputs[participantBinding.roster] as JsonValue[]).map((value, index, roster) => ({ value, index, position: index + 1, count: roster.length }))
                  : null
                : actionItemContexts(authored, leaf.id, { inputs, origin: input.context.origin }) : [undefined];
            if (items === null || participantBinding.kind === 'item' && items.some(item => item === undefined)) return invalidInput(leaf.id);
            for (const item of items) {
              const raw = participantBinding.kind === 'item' ? item!.value : inputs[participantBinding.name];
              if (raw === undefined && participantBinding.kind === 'input'
                && authored.inputs.some(field => field.name === participantBinding.name && !field.required)) continue;
              const selectedValue = raw === undefined ? undefined : readWorkflowValuePathV1(raw, participantBinding.path ?? []);
              const value = normalizeAuthoredExecutableParticipantSelectionV1(selectedValue);
              if (!value) return invalidInput(leaf.id);
              const accepted = frozen?.participantBindings?.selections.find(choice => sameStrictJsonValue(choice.value, value));
              if (frozen && !accepted) return invalidInput(leaf.id);
              if (boundParticipants.selections.some(choice => sameStrictJsonValue(choice.value, value))) continue;
              if (value.kind === 'session') {
                // Existing Sessions retain their authenticated cwd; fresh models
                // can instead be placed in the step's explicitly chosen workspace.
                if (!workflowStepAcceptsExistingSessionV1(leaf.execution)) return invalidInput(leaf.id);
                const target = await resolveSessionTarget?.(value.session);
                if (!target || !sameStrictJsonValue(target.address, value.session) || !target.machineId.trim()) return invalidInput(leaf.id);
                if (accepted && (accepted.participant.kind !== 'session' || accepted.participant.machineId !== target.machineId)) return invalidInput(leaf.id);
                if (input.effects.admitSessionAuthority && !await input.effects.admitSessionAuthority(target)) {
                  return { ok: false, error: { code: 'subtree_denied', blockId: leaf.id } };
                }
                if (!input.effects.admitSessionAuthority && !mayAdmitSessionWithoutDedicatedAuthority(input)) {
                  return { ok: false, error: { code: 'target_unavailable', reason: 'run_admission_unavailable', blockId: leaf.id } };
                }
                boundParticipants.selections.push({ value, participant: { kind: 'session', session: target.address, machineId: target.machineId },
                  selection: { conversation: { kind: 'existing_session', sessionId: target.address.sessionId, machineId: target.machineId } },
                  executionTarget: { kind: 'session' } });
              } else {
                // A saved choice without a folder of its own works in the step's workspace.
                const placement = value.kind !== 'agent' ? value.launch : value.placement.directory.kind === 'path' ? value.placement
                  : { ...value.placement, directory: { kind: 'path' as const, path: input.context.workspaceTarget.project.directory } };
                if (placement.executionTarget.machineId !== input.context.machineId || placement.directory.kind !== 'path'
                  || value.kind === 'model' && value.launch.checkoutCreationDraft != null) return unavailable(leaf.id);
                const chosenLaunch = value.kind === 'model' ? structuredClone(value.launch) : undefined;
                const authoredModel = chosenLaunch ? readAuthoredSessionModelSelection(chosenLaunch) : undefined;
                let role = accepted?.role;
                let admittedPresetSecretBindingsV1 = accepted?.admittedPresetSecretBindingsV1;
                let initialTriggers = accepted?.initialTriggers;
                if (accepted && chosenLaunch?.roleId && role?.roleId !== chosenLaunch.roleId) return invalidInput(leaf.id);
                if (!accepted && chosenLaunch?.roleId) {
                  const roleResult = resolveRoleSelectionV1({ ...await readRoleSelection(chosenLaunch.roleId), workflowRoles: definition.roles,
                    runOverrides: overrides.data, roleId: chosenLaunch.roleId,
                    defaultEngine: { agentTargetKey: buildBackendTargetKeyV2(chosenLaunch.agentTarget),
                      ...roleEngineModelFieldsV1(authoredModel?.ref) } });
                  if (!roleResult.ok) return { ok: false, error: { ...roleResult.refusal, blockId: leaf.id } };
                  role = roleResult.selection;
                  const authoredEffort = chosenLaunch.configuration?.options[PROVIDER_REASONING_EFFORT_OPTION_ID]?.value;
                  if (role.runsAs.kind !== 'session' || role.engine?.agentTargetKey !== buildBackendTargetKeyV2(chosenLaunch.agentTarget)
                    || authoredModel && role.engine.modelId !== authoredModel.ref.modelId
                    || chosenLaunch.configuration?.model.value && role.engine.modelId !== chosenLaunch.configuration.model.value
                    || authoredEffort && role.engine.effort !== authoredEffort) return unavailable(leaf.id);
                }
                let projected: unknown;
                if (accepted) {
                  if (accepted.participant.kind !== 'model') return invalidInput(leaf.id);
                  // A replay selects the host-opened effective launch, never a changed Profile catalog.
                  projected = accepted.participant.launch;
                } else if (value.kind === 'agent') {
                  const { choice } = value;
                  const profileId = choice.kind === 'preset' ? choice.presetId : undefined;
                  if (choice.kind === 'role') {
                    const roleResult = resolveRoleSelectionV1({ ...await readRoleSelection(choice.roleId), workflowRoles: definition.roles,
                      runOverrides: overrides.data, roleId: choice.roleId });
                    if (!roleResult.ok) return { ok: false, error: { ...roleResult.refusal, blockId: leaf.id } };
                    role = roleResult.selection;
                  }
                  const admitted = await resolveProfileSelection(profileId, {
                    ...(reviewSession ? { permissionMode: 'read-only' as const } : {}),
                  }, { kind: 'session' }, leaf.id, definition.roles, role, {
                    completeParticipant: true, suppressInheritedAutomations: reviewSession,
                    presetEngineFallback: value.presetEngineFallback,
                  });
                  if (!admitted.ok) return admitted;
                  role = admitted.role;
                  initialTriggers = admitted.initialTriggers;
                  admittedPresetSecretBindingsV1 = admitted.admittedPresetSecretBindingsV1;
                  const { agentTarget, modelSelection, teamCredentialBindings, connectedServices, approvalProfileId, permissionMode,
                    transcriptStorage, capabilitySelection, initialToolCalls, codingPromptBehaviorOverrides } = admitted.selection;
                  const effective = { ...placement, agentTarget, teamCredentialBindings, connectedServices, approvalProfileId,
                    permissionMode, transcriptStorage, capabilitySelection, initialToolCalls, codingPromptBehaviorOverrides,
                    configuration: admitted.configuration,
                    ...(modelSelection ? { modelSelection } : {}),
                    ...(profileId ? { profileId } : {}), ...(role ? { roleId: role.roleId } : {}) };
                  const effort = readProviderReasoningEffortSelection(admitted.selection.sessionConfigOptionOverrides?.overrides);
                  projected = effort && agentTarget ? projectAgentStartSelectionV1(effective, {
                    engine: { agentTargetKey: buildBackendTargetKeyV2(agentTarget), ...roleEngineModelFieldsV1(modelSelection?.ref), effort },
                  }, 'spawn_new', { machineId: placement.executionTarget.machineId, directory: placement.directory.path }, modelSelection)
                    : effective;
                } else if (chosenLaunch) {
                  projected = role ? projectAgentStartSelectionV1(chosenLaunch, { engine: role.engine! }, 'spawn_new',
                    { machineId: input.context.machineId, directory: input.context.workspaceTarget.project.directory },
                    authoredModel ?? undefined) : chosenLaunch;
                  const roleLaunch = SessionSpawnNewSelectionV2Schema.safeParse(projected);
                  if (!roleLaunch.success) return invalidInput(leaf.id);
                  const current = roleLaunch.data;
                  if (current.profileId) {
                    const portable = await resolveProfileSelection(current.profileId, { agentTarget: current.agentTarget,
                      modelSelection: current.modelSelection, teamCredentialBindings: current.teamCredentialBindings,
                      connectedServices: current.connectedServices, approvalProfileId: current.approvalProfileId,
                      permissionMode: parseAgentPermissionIntentV1Alias(current.permissionMode ?? current.configuration?.permissionIntent.value ?? '') ?? undefined,
                      transcriptStorage: current.transcriptStorage, capabilitySelection: current.capabilitySelection },
                    { kind: 'session' }, leaf.id, definition.roles, role, { completeParticipant: true, secretReferenceOverlay: current.secretReferenceOverlay });
                    if (!portable.ok) return portable;
                    role = portable.role;
                    admittedPresetSecretBindingsV1 = portable.admittedPresetSecretBindingsV1;
                    initialTriggers = portable.initialTriggers;
                    const effective = portable.selection;
                    // A launch that brings no configuration of its own takes the Preset's, before what its Role adds.
                    const setUp = chosenLaunch.configuration ? undefined : portable.configuration;
                    projected = { ...current,
                      ...(setUp ? { configuration: { ...current.configuration, ...setUp,
                        options: { ...current.configuration?.options, ...setUp.options } } }
                        : current.configuration && portable.configuration?.workspaceWrites === 'deny'
                          ? { configuration: { ...current.configuration, workspaceWrites: 'deny' } } : {}),
                      permissionMode: effective.permissionMode ?? 'default',
                      ...(effective.approvalProfileId !== undefined ? { approvalProfileId: effective.approvalProfileId } : {}),
                      ...(effective.connectedServices != null ? { connectedServices: effective.connectedServices } : {}),
                      ...(effective.teamCredentialBindings ? { teamCredentialBindings: effective.teamCredentialBindings } : {}),
                      ...(effective.initialToolCalls !== undefined ? { initialToolCalls: effective.initialToolCalls } : {}),
                      ...(effective.codingPromptBehaviorOverrides !== undefined
                        ? { codingPromptBehaviorOverrides: effective.codingPromptBehaviorOverrides } : {}),
                      ...(role ? { roleId: role.roleId } : {}),
                      ...(current.modelSelection === undefined && !current.configuration?.model.value && effective.modelSelection
                        ? { modelSelection: effective.modelSelection } : {}),
                      ...(current.transcriptStorage === undefined && effective.transcriptStorage
                        ? { transcriptStorage: effective.transcriptStorage } : {}),
                      ...(effective.capabilitySelection != null ? { capabilitySelection: effective.capabilitySelection } : {}) };
                  } else {
                    initialTriggers = mergeSessionStartAutomationsV1(undefined, undefined, role?.automations);
                  }
                }
                // A plaintext Account stores the snapshot as it is, so an unset choice leaves no undefined member.
                const effectiveLaunch = SessionSpawnNewSelectionV2Schema.safeParse(projectNativeJsonValueForTransport(projected));
                if (!effectiveLaunch.success) return invalidInput(leaf.id);
                const participant = { kind: 'model' as const, launch: effectiveLaunch.data };
                if (accepted && !sameStrictJsonValue(accepted.participant, participant)) return invalidInput(leaf.id);
                if (reviewSession) {
                  // The Review contract sets a workspace ceiling on a fresh Session. Its permission
                  // intent and any existing Session reviewer's runtime policy remain independent.
                  const configuration = participant.launch.configuration;
                  participant.launch = { ...participant.launch, configuration: {
                    mode: { value: null, updatedAtMs: 0 },
                    model: { value: null, updatedAtMs: 0 },
                    permissionIntent: { value: 'read-only', updatedAtMs: 0 },
                    options: {},
                    ...configuration,
                    ...(value.kind === 'agent' ? { permissionIntent: { value: 'read-only', updatedAtMs: 0 } } : {}),
                    workspaceWrites: 'deny',
                  } };
                }
                boundParticipants.selections.push({ value, participant,
                  selection: { agentTarget: effectiveLaunch.data.agentTarget,
                    ...(effectiveLaunch.data.approvalProfileId === undefined ? {} : { approvalProfileId: effectiveLaunch.data.approvalProfileId }),
                    ...(effectiveLaunch.data.modelSelection ? { modelSelection: effectiveLaunch.data.modelSelection } : {}),
                    ...(effectiveLaunch.data.teamCredentialBindings ? { teamCredentialBindings: effectiveLaunch.data.teamCredentialBindings } : {}),
                    ...(effectiveLaunch.data.permissionMode ? { permissionMode: effectiveLaunch.data.permissionMode } : {}),
                    ...(effectiveLaunch.data.connectedServices ? { connectedServices: effectiveLaunch.data.connectedServices } : {}),
                    ...(effectiveLaunch.data.capabilitySelection ? { capabilitySelection: effectiveLaunch.data.capabilitySelection } : {}),
                    ...(effectiveLaunch.data.initialToolCalls !== undefined ? { initialToolCalls: effectiveLaunch.data.initialToolCalls } : {}),
                    ...(effectiveLaunch.data.codingPromptBehaviorOverrides !== undefined
                      ? { codingPromptBehaviorOverrides: effectiveLaunch.data.codingPromptBehaviorOverrides } : {}),
                    conversation: { kind: 'fresh' } }, executionTarget: { kind: 'session' },
                  ...(role ? { role } : {}),
                  ...(initialTriggers?.length && !input.context.origin?.discussion ? { initialTriggers } : {}),
                  ...(admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1 } : {}) });
              }
            }
          }
          if (leaf.execution?.permissionMode === 'read-only') {
            boundParticipants.selections = boundParticipants.selections.map(choice => ({ ...choice,
              selection: { ...choice.selection, permissionMode: 'read-only' } }));
          }
        }
        if (frozen?.sessionBindings) {
          boundSessions = structuredClone(frozen.sessionBindings);
          const acceptedSessions = boundSessions;
          if (frameInputs.some(inputs => !acceptedSessions.targets.some(target => sameStrictJsonValue(target.address, inputs[acceptedSessions.inputName])))) {
            throw workflowInputErrorV1(acceptedSessions.inputName, 'invalid_input');
          }
        }
        else if (purpose === 'run' && !participantBinding && conversation?.kind === 'input') {
          const declaration = authored.inputs.find(field => field.name === conversation.name);
          if (!declaration?.inputType || !('hostType' in declaration.inputType) || declaration.inputType.hostType !== 'session') {
            throw workflowInputErrorV1(conversation.name, 'invalid_input');
          }
          boundSessions = { inputName: conversation.name, targets: [],
            ...(declaration.defaultFrom ? { defaultFrom: declaration.defaultFrom } : {}) };
          const sessionTargets = boundSessions.targets;
          for (const inputs of frameInputs) {
            const value = inputs[conversation.name];
            const target = value === undefined ? null : await resolveSessionTarget?.(value);
            if (!target || !sameStrictJsonValue(target.address, value) || !target.machineId.trim()) throw workflowInputErrorV1(conversation.name, 'invalid_input');
            if (!sessionTargets.some(candidate => sameStrictJsonValue(candidate.address, target.address))) sessionTargets.push(structuredClone(target));
          }
        }
        const sessionTargets = boundSessions;
        const resolveSelection = async (itemValue?: JsonValue, inputs = frameInputs[0] ?? {}) => {
          const selectionInput: ResolveWorkflowStepSelectionV1Input = {
            defaults: definition.defaults, step: sessionTargets ? { ...leaf.execution, conversation: (() => {
              const target = sessionTargets.targets.find(target => sameStrictJsonValue(target.address, inputs[sessionTargets.inputName]));
              if (!target) throw workflowInputErrorV1(sessionTargets.inputName, 'invalid_input');
              return { kind: 'existing_session' as const, sessionId: target.address.sessionId, machineId: target.machineId };
            })() } : leaf.execution,
            inputs,
            ...(itemValue === undefined ? {} : { itemValue }),
            runExecutionTarget: input.context.executionTarget,
            ...(conversation?.kind === 'from_step' ? { producerExecutionTarget: producer
              ? resolveWorkflowAcceptedStepSelectionV1(producer, itemValue, inputs).executionTarget
              : targetById.get(conversation.producer.blockId) } : {}),
            roleSelection: { ...roleSelection, workflowRoles: definition.roles, runOverrides: overrides.data },
          };
          const engine = resolveWorkflowEngineSelectionV1(selectionInput);
          if (!engine || !('role' in engine)) return resolveWorkflowStepSelectionV1(selectionInput);
          const startsAgent = leaf.kind === 'step'
            && !writesIntoExistingSession({ conversation: selectionInput.step?.conversation ?? definition.defaults.conversation });
          const profileId = startsAgent
            ? resolveWorkflowStepSelectionV1({ ...selectionInput, purpose: 'authoring' }).selection.profileId : undefined;
          return resolveWorkflowStepSelectionV1({ ...selectionInput, roleSelection: await readRoleStepSelection(engine.role,
            { workflowRoles: definition.roles, runOverrides: overrides.data }, useScheduledRoleAgentDefaults && startsAgent, profileId) });
        };
        if (frozen?.engineBindings && !agentOverride) boundEngines = structuredClone(frozen.engineBindings);
        else if (!frozen && binding && (binding.kind === 'item' || sourceKey !== '$root')) {
          boundEngines = { reference: binding, selections: [] };
          for (const inputs of frameInputs) {
            const items = binding.kind === 'item' ? actionItemContexts(authored, leaf.id, { inputs, origin: input.context.origin }) : [undefined];
            if (items === null || binding.kind === 'item' && items.some(item => item === undefined)) return invalidInput(leaf.id);
            for (const item of items) {
              const raw = binding.kind === 'item' ? item!.value : inputs[binding.name];
              const value = parseWorkflowLiteralEngineSelectionV1(raw === undefined ? undefined : readWorkflowValuePathV1(raw, binding.path ?? []));
              if (!value.success) return invalidInput(leaf.id);
              const selected = await resolveSelection(item?.value, inputs);
              boundEngines.selections.push({ value: value.data, selection: selected.selection,
                executionTarget: selected.executionTarget ?? input.context.executionTarget,
                ...(selected.role ? { role: selected.role } : {}) });
            }
          }
        }
        resolved = boundParticipants ? { selection: boundParticipants.selections[0]?.selection ?? {},
          executionTarget: { kind: 'session' }, role: boundParticipants.selections[0]?.role } : frozen ? { selection: agentOverride
          ? resolveWorkflowStepSelectionV1({ defaults: frozen.selection, step: (({ sourceKey: _sourceKey, blockId: _blockId, ...choice }) => choice)(agentOverride),
            roleSelection: agentOverride.roleId !== undefined ? await readRoleStepSelection(agentOverride.roleId) : roleSelection,
            ...(frozen.selection.conversation?.kind === 'from_step'
              ? { producerExecutionTarget: frozen.executionTarget } : {}) }).selection
          : structuredClone(frozen.selection), executionTarget: frozen.executionTarget, role: frozen.role }
          : boundEngines ? boundEngines.selections[0] ?? resolveWorkflowStepSelectionV1({ defaults: definition.defaults,
            step: leaf.execution, purpose: 'authoring' }) : await resolveSelection();
      } catch (error) {
        if (error instanceof WorkflowInputErrorV1) return invalidInput(leaf.id, error.issues);
        if (error instanceof WorkflowStepSelectionErrorV1) {
          const engine = readWorkflowEngineChoiceV1(definition.defaults, leaf.execution);
          const refusal = error.refusal;
          if ((purpose === 'run' || useScheduledRoleAgentDefaults) && !frozen && leaf.kind === 'step' && engine && 'roleId' in engine
            && refusal.code === 'target_unavailable' && 'reason' in refusal && refusal.reason === 'engine_unavailable'
            && (conditionalStepIds ??= collectConditionalStepIds(definition)).has(leaf.id)) {
            retainLeaf({ sourceKey, blockId: leaf.id, kind: 'step', selection: {},
              executionTarget: input.context.executionTarget,
              authoredWorkspace: leaf.execution?.workspace ?? { kind: 'inherit' },
              unavailableEngine: { ...refusal, code: refusal.code, reason: refusal.reason },
            });
            leaf.execution = {};
            continue;
          }
          return error.code === 'invalid_input' && engine && 'kind' in engine
            ? invalidInput(leaf.id, [{ code: 'invalid_input', blockId: leaf.id, path: `/blocks/${leaf.id}/execution/engine`,
              severity: 'error', message: 'The selection binding must resolve to a declared engine choice.' }])
            : { ok: false, error: { ...error.refusal, blockId: leaf.id } };
        }
        throw error;
      }
      const approvalPolicy = input.context.origin?.actionPolicy;
      const approvalFor = (selection: WorkflowMaterializedLeafV1['selection']) => {
        if (frozen) return undefined;
        const existing = writesIntoExistingSession(selection);
        const chosen = resolveWorkflowApprovalProfileSelectionV1({
          step: leaf.execution?.approvalProfileId,
          workflow: definition.defaults.approvalProfileId,
          admitted: { profileId: approvalPolicy?.approvalProfileId, from: approvalPolicy?.approvalProfileSource ?? 'none' },
          writesIntoExistingSession: existing,
        });
        return workflowApprovalProfileReachesStepV1(chosen.from, existing) ? chosen : undefined;
      };
      const boundChoices = [...boundEngines?.selections ?? [], ...boundParticipants?.selections ?? []];
      if ([resolved, ...boundChoices].some(choice => writesIntoExistingSession(choice.selection))) {
        existingSessionStepKeys.add(`${sourceKey}\u0000${leaf.id}`);
      }
      const approvalSelection = [resolved, ...boundChoices].map(choice => approvalFor(choice.selection)).find(chosen => chosen !== undefined);
      const withApproval = (selection: WorkflowMaterializedLeafV1['selection']) => {
        const approvalProfileId = approvalFor(selection)?.profileId;
        return approvalProfileId === undefined ? selection : { ...selection, approvalProfileId };
      };
      resolved = { ...resolved, selection: withApproval(resolved.selection) };
      for (const choice of boundChoices) choice.selection = withApproval(choice.selection);
      const executionTarget = resolved.executionTarget ?? input.context.executionTarget;
      if (leaf.kind === 'step' && leaf.imageInputs?.length
        && (boundEngines?.selections ?? [{ executionTarget }]).some(
          (choice: Readonly<{ executionTarget: WorkflowRunExecutionTargetV1 }>) => choice.executionTarget.kind !== 'detached_run',
        )) {
        return invalidInput(leaf.id, [{ code: 'invalid_input', blockId: leaf.id,
          path: `/blocks/${leaf.id}/imageInputs`, message: 'Image inputs require a detached Run step', severity: 'error' }]);
      }
      let selection = resolved.selection;
      let selectedRole = resolved.role;
      let admittedPresetSecretBindingsV1 = frozen?.admittedPresetSecretBindingsV1;
      let initialTriggers = frozen?.initialTriggers;
      const startsStandingSession = (selection: WorkflowResolvedStepSelectionV1, target: WorkflowRunExecutionTargetV1) =>
        leaf.kind === 'step' && target.kind === 'session' && !input.context.origin?.discussion
        && (!selection.conversation || selection.conversation.kind === 'fresh');
      if (leaf.kind !== 'step') {
        selection = { ...selection };
        for (const field of WORKFLOW_AGENT_STEP_ONLY_SELECTION_FIELD_IDS) delete selection[field];
        // The Preset an Action names in its own input replaces the Workflow's.
        if (!boundEngines && leaf.kind === 'action' && leaf.actionId === 'session.spawn_new' && Object.hasOwn(leaf.input, 'profileId')) delete selection.profileId;
        if (leaf.kind === 'action' && isAgentStartActionV1(leaf.actionId)) {
          const model = readAuthoredSessionModelSelection(resolved.selection);
          if (model?.v === 2 && model.ref.source === 'team_resource' && resolved.selection.modelSelection?.v !== 2) {
            if (leaf.actionId === 'session.spawn_new') {
              const binding = findAssignedProviderModelCredentialBinding(resolved.selection.teamCredentialBindings);
              if (binding) selection.teamCredentialBindings = [binding];
            } else selection.modelSelection = model;
          }
        }
      }
      // Choosing a role's engine does not also choose that role's profile.
      if (frozen && agentOverride && frozen.selection.profileId === undefined) delete selection.profileId;
      if (purpose === 'run' && selection.conversation?.kind === 'origin_session' && !input.context.origin?.originSessionId) return invalidInput(leaf.id);
      // An existing Session already applied its launch Profile at startup.
      if (boundEngines) {
        for (const bound of boundEngines.selections) {
          if (bound.selection.profileId && !frozen && !writesIntoExistingSession(bound.selection)) {
            const portable = await resolveProfileSelection(bound.selection.profileId, bound.selection, bound.executionTarget,
              leaf.id, definition.roles, bound.role, { roleSuppliedEngine: bound.role !== undefined, agentStep: leaf.kind === 'step' });
            if (!portable.ok) return portable;
            bound.selection = portable.selection;
            if (portable.role) bound.role = portable.role;
            if (portable.admittedPresetSecretBindingsV1) bound.admittedPresetSecretBindingsV1 = portable.admittedPresetSecretBindingsV1;
            if (startsStandingSession(bound.selection, bound.executionTarget) && portable.initialTriggers?.length) {
              bound.initialTriggers = portable.initialTriggers;
            }
          } else if (!frozen && startsStandingSession(bound.selection, bound.executionTarget)) {
            const roleAutomations = mergeSessionStartAutomationsV1(undefined, undefined, bound.role?.automations);
            if (roleAutomations?.length) bound.initialTriggers = roleAutomations;
          }
          const parsed = WorkflowAcceptedStepExecutionSelectionV1Schema.safeParse(bound.selection);
          if (!parsed.success) return invalidInput(leaf.id);
          bound.selection = parsed.data;
          if (findWorkflowUnsupportedSelectionFieldV1(bound.selection, bound.executionTarget) !== null) return unavailable(leaf.id);
        }
        selection = boundEngines.selections[0]?.selection ?? selection;
        selectedRole = boundEngines.selections[0]?.role ?? selectedRole;
        admittedPresetSecretBindingsV1 = boundEngines.selections[0]?.admittedPresetSecretBindingsV1;
        initialTriggers = boundEngines.selections[0]?.initialTriggers;
      } else if (!boundParticipants && !frozen && selection.profileId && !writesIntoExistingSession(selection)) {
        const portable = await resolveProfileSelection(selection.profileId, selection, executionTarget,
          leaf.id, definition.roles, selectedRole, { roleSuppliedEngine: selectedRole !== undefined, agentStep: leaf.kind === 'step' });
        if (!portable.ok) return portable;
        selection = portable.selection;
        selectedRole = portable.role;
        admittedPresetSecretBindingsV1 = portable.admittedPresetSecretBindingsV1;
        if (startsStandingSession(selection, executionTarget)) initialTriggers = portable.initialTriggers;
      } else if (!boundParticipants && !frozen && startsStandingSession(selection, executionTarget)) {
        initialTriggers = mergeSessionStartAutomationsV1(undefined, undefined, selectedRole?.automations);
      }
      if (boundParticipants) {
        admittedPresetSecretBindingsV1 = boundParticipants.selections[0]?.admittedPresetSecretBindingsV1;
        initialTriggers = boundParticipants.selections[0]?.initialTriggers;
      }
      const parsedSelection = WorkflowAcceptedStepExecutionSelectionV1Schema.safeParse(selection);
      if (!parsedSelection.success) return invalidInput(leaf.id);
      selection = parsedSelection.data;
      if (leaf.kind === 'step' && !boundEngines?.selections.length
        && findWorkflowUnsupportedSelectionFieldV1(selection, executionTarget) !== null) return unavailable(leaf.id);
      const approvalProfileSource = frozen?.approvalProfileSource
        ?? (approvalSelection?.from === 'none' ? undefined : approvalSelection?.from);
      const sidecar: WorkflowMaterializedLeafV1 = { sourceKey, blockId: leaf.id, kind: leaf.kind, selection, executionTarget,
        ...(approvalProfileSource === undefined ? {} : { approvalProfileSource }),
        ...(boundParticipants?.selections[0] ? { participant: boundParticipants.selections[0].participant } : frozen?.participant
          ? { participant: frozen.participant } : {}),
        authoredWorkspace: frozen?.authoredWorkspace ?? leaf.execution?.workspace ?? { kind: 'inherit' },
        ...(selectedRole === undefined ? {} : { role: structuredClone(selectedRole) }),
        ...(frozen?.inputRoles ? { inputRoles: structuredClone(frozen.inputRoles) } : {}),
        ...(admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1 } : {}),
        ...(initialTriggers?.length ? { initialTriggers } : {}),
        ...(leaf.kind === 'workflow' ? { childRef: frozen?.childRef ?? leaf.workflowRef } : {}),
      };
      if (authorityBindings.length > 0) {
        for (const binding of authorityBindings) {
          const previous = frozen?.sessionAuthorityBindings?.find(accepted => accepted.inputName === binding.inputName);
          if (replay && binding.targets.some(target => !previous?.targets.some(accepted => sameStrictJsonValue(accepted, target)))) {
            return invalidInput(leaf.id, workflowInputErrorV1(binding.inputName, 'invalid_input').issues);
          }
        }
        sidecar.sessionAuthorityBindings = structuredClone(authorityBindings);
      }
      if (boundSessions) sidecar.sessionBindings = boundSessions;
      if (boundParticipants) sidecar.participantBindings = boundParticipants;
      if (boundEngines) sidecar.engineBindings = boundEngines;
      if (leaf.kind === 'action') {
        // Today's code prepares another round, so it returns today's round, not what the first round's version returned.
        const preparesAnotherRound = replay?.anotherRound === true && leaf.actionId === REVIEW_PREPARE_ROUND_ACTION_ID_V1;
        const admissionContract: WorkflowActionAdmissionContractV1 | undefined | null = frozen && !preparesAnotherRound
          ? frozen.actionContract : await input.effects.readActionContract?.(leaf.actionId);
        if (!admissionContract) return unavailable(leaf.id);
        const { retrySafe, ...contract } = admissionContract;
        if (!replay && workflowRetryNeedsConsentV1(leaf.retry, retrySafe === true)) {
          return invalidInput(leaf.id);
        }
        sidecar.actionId = leaf.actionId;
        const reuseFrozenStrictJson = <T>(value: T): T =>
          value !== null && typeof value === 'object' && isNormalizedStrictPluginJsonObject(value)
            ? value
            : structuredClone(value);
        sidecar.actionContract = {
          ...contract,
          inputSchema: reuseFrozenStrictJson(contract.inputSchema),
          ...(contract.outputSchema !== undefined ? { outputSchema: reuseFrozenStrictJson(contract.outputSchema) } : {}),
          ...(contract.completion !== undefined ? { completion: reuseFrozenStrictJson(contract.completion) } : {}),
          ...(contract.secretInputPaths !== undefined ? { secretInputPaths: [...contract.secretInputPaths] } : {}),
        };
        const bindingContext = sourceKey === '$root' ? input.context : { ...input.context, inputs: {} };
        const hasDeferredBinding = Object.values(leaf.input).some((binding) => binding.kind === 'text'
          || listWorkflowActionFieldReferencesV1(binding).some((reference) =>
            reference.kind === 'origin_session_id'
              ? purpose === 'definition' && !bindingContext.origin?.originSessionId
              : reference.kind !== 'literal'
                && (reference.kind !== 'input' || !Object.hasOwn(bindingContext.inputs, reference.name))));
        try {
          // Child frame inputs bind at invocation. Keep its already-projected
          // Action engine rather than rebuilding it from the concrete carrier.
          sidecar.actionInput = frozen && sourceKey !== '$root' ? structuredClone(frozen.actionInput)
            : bindWorkflowActionInputV1(leaf.input, bindingContext, leaf.id, purpose);
          if (frozen?.actionInput && sourceKey === '$root' && leaf.actionId === 'session.spawn_new' && Object.hasOwn(leaf.input, 'profileId')) {
            // A replay keeps the input its Preset completed and only takes over what an edited Run input changed.
            const accepted = bindWorkflowActionInputV1(leaf.input, { ...bindingContext, inputs: replay!.snapshot.inputs }, leaf.id, purpose);
            const edited = Object.fromEntries(Object.entries(sidecar.actionInput ?? {}).filter(([field, value]) => !sameStrictJsonValue(accepted[field], value)));
            if (Object.hasOwn(edited, 'profileId')) return invalidInput(leaf.id);
            const { modelSelection, ...kept } = structuredClone(frozen.actionInput);
            // The accepted model came from the name the person now edited.
            sidecar.actionInput = { ...kept, ...(modelSelection === undefined || Object.hasOwn(edited, 'modelSelectionInput') ? {} : { modelSelection }), ...edited };
          }
          const workflow = input.context.source.kind === 'automation'
            ? input.context.source.definitionId : input.context.triggerWorkflowRef;
          if (sidecar.actionInput !== undefined && workflow !== undefined && sourceKey === '$root'
            && leaf.actionId === WORKFLOW_TRIGGER_ADD_ACTION_ID
            && !Object.hasOwn(leaf.input, 'workflow') && !Object.hasOwn(leaf.input, 'target')) {
            sidecar.actionInput.workflow = workflow;
          }
        } catch (error) {
          if (error instanceof WorkflowMaterializationFailureV1) return { ok: false, error: error.error };
          throw error;
        }
        try {
          // A Role, an engine binding or the step's own Agent replaces the Action's authored target;
          // a workflow default Agent only fills a target the Action leaves open.
          const overrideEngine = workflowActionSelectionOverridesEngineV1((sourceKey === '$root' ? root : authored).defaults,
            leaf.execution, frozen?.role !== undefined);
          if (!frozen && !boundEngines && leaf.actionId === 'session.spawn_new' && typeof sidecar.actionInput?.profileId === 'string'
            && !hasUnresolvedValue(sidecar.actionInput.roleId)) {
            // Without an Agent from the Action or the Workflow, the Preset or its Role names it.
            const chosen = sidecar.actionInput.agentTarget === undefined && !selection.agentTarget
              ? projectActionWorkflowSelectionInputV1(leaf.actionId, sidecar.actionInput, selection)
              : projectActionStart(input.context, sidecar, overrideEngine, true).effectiveInput ?? sidecar.actionInput;
            const completed = await completeActionPreset(chosen, leaf.id, definition.roles, selectedRole);
            if (!completed.ok) return completed;
            const completedInput = WorkflowMaterializedLeafV1Schema.shape.actionInput.safeParse(projectNativeJsonValueForTransport(completed.input));
            if (!completedInput.success) return invalidInput(leaf.id);
            sidecar.actionInput = completedInput.data;
            // The approval profile chosen for this step comes before the Preset's.
            if (chosen.approvalProfileId === undefined && selection.approvalProfileId !== undefined) completedInput.data!.approvalProfileId = selection.approvalProfileId;
            sidecar.admittedPresetSecretBindingsV1 = completed.admittedPresetSecretBindingsV1;
            // The step's own Agent decides the start again at dispatch, so it carries the model its Preset gave it.
            if (overrideEngine && completed.modelSelection) {
              selection = { ...selection, modelSelection: completed.modelSelection };
              sidecar.selection = selection;
            }
          }
          const projected = projectActionStart(input.context, sidecar, overrideEngine, hasDeferredBinding);
          if (projected.effectiveInput) sidecar.actionInput = projected.effectiveInput;
        } catch (error) {
          if (error instanceof WorkflowMaterializationFailureV1) return { ok: false, error: error.error };
          throw error;
        }
        if (contract.inputSchema === null || typeof contract.inputSchema !== 'object' || Array.isArray(contract.inputSchema)) return invalidInput(leaf.id);
        const validate = compileActionInputJsonSchema(contract.inputSchema);
        if (!hasDeferredBinding && !validate(sidecar.actionInput)) return invalidInput(leaf.id,
          describePluginJsonSchemaValueIssues(validate).map((issue) => ({
            code: issue.keyword === 'additionalProperties' ? 'unknown_field' : 'invalid_input', blockId: leaf.id,
            path: `/blocks/${leaf.id}/input${issue.pointer}`, message: issue.message, severity: 'error' })));
      }
      if (leaf.kind === 'action' && leaf.actionId === 'review.start' && (purpose === 'run' || input.effects.admitSessionAuthority)) {
        const targets: NonNullable<WorkflowMaterializedLeafV1['sessionAuthorityBindings']>[number]['targets'] = [];
        for (const inputs of sourceInputs.get(sourceKey) ?? []) {
          for (const bound of bindWorkflowLeafInputsV1(authored, leaf, { ...input.context, inputs }, purpose, sidecar.actionContract?.inputSchema)) {
            const fields = projectActionWorkflowSelectionInputV1(leaf.actionId, bound, undefined);
            // An unselected optional branch or deferred roster confers no authority.
            if (hasUnresolvedValue(fields.reviewers) || hasUnresolvedValue(fields.steps) || hasUnresolvedValue(fields.sourceSession)) continue;
            const addresses = readReviewSessionScopeAddressesV1(fields);
            if (!addresses) return invalidInput(leaf.id);
            for (const address of addresses) {
              const target = await resolveSessionTarget?.(address);
              if (!target || !sameStrictJsonValue(target.address, address) || !target.machineId.trim()) return invalidInput(leaf.id);
              const previous = frozen?.sessionAuthorityBindings?.find(binding => binding.inputName === undefined);
              const admittedInput = authorityBindings.some(binding => binding.targets.some(accepted => sameStrictJsonValue(accepted, target)));
              // Named witnesses already passed the unchanged frozen-input replay check above.
              if (replay && !admittedInput && !previous?.targets.some(accepted => sameStrictJsonValue(accepted, target))) return invalidInput(leaf.id);
              if (!admittedInput && !targets.some(accepted => sameStrictJsonValue(accepted, target))) {
                if (input.effects.admitSessionAuthority) {
                  if (!await input.effects.admitSessionAuthority(target)) return { ok: false, error: { code: 'subtree_denied', blockId: leaf.id } };
                } else if (!mayAdmitSessionWithoutDedicatedAuthority(input)) {
                  return { ok: false, error: { code: 'target_unavailable', reason: 'run_admission_unavailable', blockId: leaf.id } };
                }
              }
              if (!targets.some(accepted => sameStrictJsonValue(accepted, target))) targets.push(structuredClone(target));
            }
          }
        }
        if (targets.length) sidecar.sessionAuthorityBindings = [...sidecar.sessionAuthorityBindings ?? [], { targets }];
      }
      // The Session that fixes has to edit, so the Fix's message can't be read-only like the reviewers beside it.
      if (leaf.kind === 'action' && selection.permissionMode === undefined
        && mayFixReviewFindings(authored, leaf, sourceInputs.get(sourceKey) ?? [], input.context.origin, purpose)) fixPermissions.push('default');
      // Every executable leaf carries concrete authoring fields. Mutable roles
      // and profile catalogs cannot influence dispatch or recovery after this pass.
      const { workspaceWrites: _workspaceWrites, ...execution } = selection;
      if (leaf.kind === 'action' && execution.teamCredentialBindings !== undefined) {
        const { teamCredentialBindings: _bindings, ...actionSelection } = execution;
        leaf.execution = actionSelection;
      } else leaf.execution = execution;
      retainLeaf(sidecar);
    }
    const { engine: _engine, roleId: _roleId, participant: _participant, executionTarget: _target, ...defaults } = definition.defaults;
    concrete.set(sourceKey, { ...definition, defaults });
  }
  let agentStartLeaves: readonly MaterializedWorkflowLeafV1[];
  const frozenChildren = Object.fromEntries([...concrete].filter(([key]) => key !== '$root'));
  try { agentStartLeaves = await readWorkflowAcceptedAgentStartLeavesV1({
    machineId: input.context.machineId, workspaceTarget: input.context.workspaceTarget, materializedLeaves,
    authoredDefinition: root, frozenChildren, inputs: input.context.inputs, origin: input.context.origin,
  }); }
  catch (error) { if (error instanceof WorkflowMaterializationFailureV1) return { ok: false, error: error.error }; throw error; }
  // No step can start an Agent with a key its computer has to ask the provider for: say so before a computer is made.
  // One that continues a Session keeps that Session's own model.
  if (!replay) for (const { sourceKey, blockId, facts: { modelSelection } } of agentStartLeaves) {
    const step = materializedLeafByKey.get(`${sourceKey}\u0000${blockId}`);
    if (step && workflowStepStartsAgentV1(step) && modelSelection && 'v' in modelSelection && modelSelection.v === 2
      && modelSelection.ref.source === 'team_resource' && needsOwnStartTeamKeyV1(modelSelection.ref)) {
      return unavailable(blockId, { code: 'target_unavailable', reason: 'team_key_own_start_only' });
    }
  }
  // An Action can name a Role in its own input. Freeze that definition with the leaf, so dispatch and
  // approval replay use what was accepted. A replayed snapshot already carries its own.
  if (!replay) for (const start of agentStartLeaves) {
    const owner = start.kind === 'action' ? materializedLeafByKey.get(`${start.sourceKey}\u0000${start.blockId}`) : undefined;
    if (!owner || start.sourceKey === undefined || start.roleId === undefined || owner.role?.roleId === start.roleId || owner.inputRoles?.[start.roleId]) continue;
    // The Action names its own Agent, so the Role's engine need not be available.
    const resolved = resolveRoleSelectionV1({ ...await readRoleSelection(start.roleId), roleId: start.roleId,
      workflowRoles: concrete.get(start.sourceKey)?.roles,
      runOverrides: overrides.data, availableAgentTargetKeys: undefined, ...(start.engine ? { defaultEngine: start.engine } : {}) });
    if (!resolved.ok) return { ok: false, error: { ...resolved.refusal, blockId: start.blockId } };
    const kindRefusal = readRoleStartKindRefusalV1(resolved.selection, start.runsAs.kind);
    if (kindRefusal) return { ok: false, error: { ...kindRefusal, blockId: start.blockId } };
    owner.inputRoles = { ...owner.inputRoles, [start.roleId]: structuredClone(resolved.selection) };
  }
  if (purpose === 'run' && input.context.workspaceTarget.sessionPlacement?.kind === 'in_place') {
    const detached = agentStartLeaves.find(leaf => leaf.runsAs.kind === 'background_run');
    if (detached) return unavailable(detached.blockId, {
      code: 'target_unavailable', reason: 'detached_execution_unavailable', errorCode: 'workflow_in_place_not_available',
    });
  }
  const permissionCeiling = deriveWorkflowAcceptedPermissionCeilingV1(concrete.get('$root')!,
    [...concrete].filter(([key]) => key !== '$root').map(([, definition]) => definition),
    [...agentStartLeaves.flatMap((leaf) => {
      const intent = typeof leaf.facts.permissionMode === 'string' ? parseAgentPermissionIntentV1Alias(leaf.facts.permissionMode) : null;
      return intent === null ? [] : [intent];
    }), ...fixPermissions]);
  const frozenChildrenSavedBy = Object.fromEntries(forest.childSavedBy);
  let workDepth = input.admission.kind === 'trigger' ? input.admission.workDepth : 0;
  let machineDriveReach = input.context.authorization.machineDriveReach;
  let machineDriveReachCallerMachineId = input.context.authorization.machineDriveReachCallerMachineId;
  let callerLimits = input.context.authorization.callerLimits;
  if (input.admission.kind === 'agent' && agentStartLeaves.length === 0) {
    const admitted = await input.admission.admitRun?.({ permissionCeiling, frozenChildrenSavedBy });
    if (!admitted) return { ok: false, error: { code: 'target_unavailable', reason: 'run_admission_unavailable' } };
    if (!admitted.ok) return { ok: false, error: admitted.refusal };
    workDepth = admitted.stamped.workDepth;
    callerLimits = admitted.stamped.callerLimits;
    if (admitted.stamped.machineDriveReach) {
      machineDriveReach = admitted.stamped.machineDriveReach;
      machineDriveReachCallerMachineId = admitted.stamped.machineDriveReachCallerMachineId;
    }
  }
  if (input.admission.kind !== 'user') {
    for (const leaf of agentStartLeaves) {
      const owner = materializedLeafByKey.get(`${leaf.sourceKey}\u0000${leaf.blockId}`);
      const role = (owner ? listWorkflowAcceptedLeafSelectionsV1(owner) : []).find(selected => selected.role?.roleId === leaf.roleId)?.role
        ?? (leaf.roleId === undefined ? undefined : owner?.inputRoles?.[leaf.roleId]);
      const admitted = await input.admission.admitLeaf(leaf, { permissionCeiling, frozenChildrenSavedBy, ...(role ? { role } : {}) });
      // Known forbidden selections reject the definition too, including when
      // another leaf defers its engine choice. Keep the policy's cause intact.
      if (!admitted.ok) return { ok: false, error: admitted.refusal.code !== 'target_unavailable'
        && (input.admission.kind === 'agent'
          && (admitted.refusal.code === 'policy_denied_field' || admitted.refusal.code === 'permission_exceeds_ceiling')
          || leaf.kind === 'action' && hasUnresolvedValue(leaf.facts))
        ? { code: 'definition_exceeds_authority', blockId: leaf.blockId, cause: admitted.refusal }
        : { ...admitted.refusal, blockId: admitted.refusal.blockId ?? leaf.blockId } };
      if (input.admission.kind === 'agent') {
        workDepth = admitted.stamped.workDepth;
        callerLimits = admitted.stamped.callerLimits;
        if (admitted.stamped.machineDriveReach) {
          machineDriveReach = admitted.stamped.machineDriveReach;
          machineDriveReachCallerMachineId = admitted.stamped.machineDriveReachCallerMachineId;
        }
      }
    }
  }
  const originSessionId = purpose === 'run' ? input.context.origin?.originSessionId : undefined;
  const caller = input.context.actionCaller;
  const cause = input.admission.kind === 'trigger' && caller?.kind === 'automationRun' ? caller.cause : undefined;
  // Trigger host preparation already authorized the lifecycle source. Only an
  // explicit origin conversation makes that source a placement requirement.
  const implicitOriginSessionId = cause?.kind === 'trigger' && cause.triggerKind === 'sessionLifecycle'
    && cause.evidence.sourceSessionId === originSessionId ? undefined : originSessionId;
  const leafAvailabilityChecks: Array<Readonly<{
    blockId: string;
    selected: Parameters<WorkflowMaterializationEffectsV1['resolveTargetAvailability']>[0];
    sessionIds: readonly string[];
  }>> = [];
  for (const leaf of materializedLeaves) {
    for (const selected of listWorkflowAcceptedLeafSelectionsV1(leaf)) {
      const sessionIds = readWorkflowLeafTargetSessionIdsV1(selected.selection,
        selected.selection.conversation?.kind === 'origin_session' ? originSessionId : implicitOriginSessionId);
      if (leaf.kind === 'step' || leaf.kind === 'action' || sessionIds.length > 0) {
        leafAvailabilityChecks.push({ blockId: leaf.blockId, selected, sessionIds });
      }
    }
  }
  if (leafAvailabilityChecks.length > 0) {
    const leafAvailabilities = await Promise.all(
      leafAvailabilityChecks.map((check) => input.effects.resolveTargetAvailability(check.selected, { sessionIds: check.sessionIds })),
    );
    for (let index = 0; index < leafAvailabilityChecks.length; index += 1) {
      const availability = leafAvailabilities[index]!;
      if (availability !== true) return unavailable(leafAvailabilityChecks[index]!.blockId, availability === false ? undefined : availability);
    }
  }
  const actionStartAvailabilityChecks: Array<Readonly<{
    blockId: string;
    selected: Parameters<WorkflowMaterializationEffectsV1['resolveTargetAvailability']>[0];
  }>> = [];
  for (const leaf of agentStartLeaves) {
    if (leaf.kind !== 'action' || !leaf.facts.agentTarget || leaf.facts.agentTarget.kind === 'unresolved') continue;
    if (leaf.facts.agentTarget.kind !== 'agent') return unavailable(leaf.blockId);
    const selected = materializedLeafByKey.get(`${leaf.sourceKey}\u0000${leaf.blockId}`);
    if (!selected || selected.kind !== 'action') return unavailable(leaf.blockId);
    actionStartAvailabilityChecks.push({
      blockId: leaf.blockId,
      selected: {
        blockId: leaf.blockId,
        selection: { ...selected.selection, agentTarget: leaf.facts.agentTarget },
        executionTarget: leaf.runsAs.kind === 'session' ? { kind: 'session' } : { kind: 'detached_run' },
      },
    });
  }
  if (actionStartAvailabilityChecks.length > 0) {
    const actionStartAvailabilities = await Promise.all(
      actionStartAvailabilityChecks.map((check) => input.effects.resolveTargetAvailability(check.selected, { sessionIds: [] })),
    );
    for (let index = 0; index < actionStartAvailabilityChecks.length; index += 1) {
      const availability = actionStartAvailabilities[index]!;
      if (availability !== true) return unavailable(actionStartAvailabilityChecks[index]!.blockId, availability === false ? undefined : availability);
    }
  }
  if (purpose === 'definition') return { ok: true, agentStartLeaves, materializedLeaves, permissionCeiling };
  // A new Run accepts the program again; a prior parent's person approval is
  // not context metadata. Only freshly approved parent preparation can add it.
  const { origin, resultDelivery, actionCaller, approvedOperation: _priorApproval, ...sharedContext } = {
    ...input.context, approvedOperation: undefined,
  };
  const snapshot = WorkflowAcceptedSnapshotV1Schema.safeParse({
    ...sharedContext, ...(origin ? { origin } : input.context.source.kind === 'automation' ? {} : { origin: { kind: 'direct' } }),
    ...(resultDelivery ? { resultDelivery } : {}),
    triggerEventValues: replay ? replay.snapshot.triggerEventValues
      : sealWorkflowTriggerEventValuesV1(concrete.values(), input.admission.kind === 'trigger' ? input.admission.eventOccurrence : undefined),
    definition: concrete.get('$root'), authoredDefinition: root, materializedLeaves, frozenChildren, workDepth,
    ...(forest.childSavedBy.size > 0 ? { frozenChildrenSavedBy } : {}),
    requiresMachineStartCapacity: workflowRequiresMachineStartCapacityV1(materializedLeaves, input.context, cause),
    targetSessionIds: deriveWorkflowDestinationsV1({ definition: concrete.get('$root')!, materializedLeaves,
      originSessionId: input.context.origin?.originSessionId }).targetSessionIds,
    startedBy: actionCaller ? resolveWorkflowRunStartedByForActionCallerV1(actionCaller) : input.admission.kind,
    metadata: sharedContext.metadata ?? null,
    roleOverrides: overrides.data,
    authorization: { ...input.context.authorization, admittedPermissionCeiling: permissionCeiling,
      ...(machineDriveReach ? { machineDriveReach } : {}),
      ...(machineDriveReachCallerMachineId ? { machineDriveReachCallerMachineId } : {}),
      ...(callerLimits ? { callerLimits } : {}) },
  });
  if (!snapshot.success) return invalidInput();
  return { ok: true, snapshot: snapshot.data, agentStartLeaves };
}
