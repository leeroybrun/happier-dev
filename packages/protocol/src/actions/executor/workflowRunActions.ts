import {
  createWorkflowActionApprovalSigningInputV1,
  digestWorkflowActionApprovalInputV1,
  isWorkflowActionApprovalInvocationV1,
  isWorkflowAdmissionReviewInvocationV1,
  WorkflowActionApprovalDecisionV1Schema,
  WorkflowActionApprovalFactsV1Schema,
  workflowAdmissionReviewIdV1,
  WorkflowPrAdmissionReviewFactsV1Schema,
} from '../../workflows/workflowRunStorageV1.js';
import { ACTION_INVOKE_ACTION_ID_V1 } from '../actionIds.js';
import { projectTriageEntryAutomationSubjectV1 } from '../../automations/automationSubjectV1.js';
import type { TriageEntryRefV1 } from '../../tasks/entryRefV1.js';
import { PULL_REQUEST_REVIEW_TRIAGE_ACTION_IDS } from '../../workflows/workflowEffectActionIdsV1.js';
import { artifactSavedByFromActionContextV1 } from '../../artifacts/artifactBinaryV1.js';
import { isConfirmedActionWriteRefusal } from './actionFailureEnvelope.js';
import { readRecord } from '../../inputs/inputRecords.js';
import { encodeBase64 } from '../../crypto/base64.js';
import type { SessionInitialTriggerAdmissionV1 } from '../../sessions/creation/sessionInitialTriggerAdmissionV1.js';
import { readSessionPlacementProjectFilesV1 } from '../../sessions/creation/sessionPlacementSelectionV1.js';
import type { ActionAutomationWaitV1, ActionAutomationCancelV1, ActionAutomationRunObservationV1 } from './actionAutomationAdmission.js';
import { isTerminalAutomationRunStateV3 } from '../../automations/automationRunStateV3.js';
import type { KeptWorkflowStartV1, ReadKeptWorkflowSignInsV1 } from '../../automations/automationArmedWorkflowMaterialV1.js';
import { WorkflowApprovedOperationStepV1Schema } from '../approvedOperationV1.js';
export { DeploymentShaApprovalInputV1Schema, WorkflowApprovedOperationStepV1Schema,
  matchesApprovedOperationStepV1 } from '../approvedOperationV1.js';
import { projectWorkflowProducerResultApprovalStep } from './workflowTriggerConsent.js';
export { projectWorkflowTriggerConsentSteps } from './workflowTriggerConsent.js';
export { prepareApiTokenDeploymentAuthoring, type ApiTokenDeploymentAuthoringHost } from './apiTokenDeploymentAuthoring.js';
import { deriveBackupReceiverSetupRunIdV1, deriveWorkflowReplacementId } from '../../workflows/workflowInvocationIdentityV1.js';
import { isSharedRequesterActionV1, readAccountChangeRefusalV1, readActionPrincipalAccountIdV1, readAuthenticatedActionRequesterAccountIdV1 } from '../actionRequestAttributionV1.js';
import { readWorkflowRunDisplayMetadataV1, readWorkflowRunSourceSavedByV1 } from '../../workflows/workflowRunDisplayMetadataV1.js';
import { z as zodMiniCore0 } from '../../zodRuntimePolicy.js';

import { WorkflowAcceptedSnapshotV1Schema, WorkflowApprovedOperationV1Schema, type WorkflowApprovedOperationV1, type WorkflowRunExecutionSeedV1,
  type WorkflowAcceptedSnapshotListingV1, type WorkflowAcceptedSnapshotV1, type WorkflowRunAcceptedContentV1, type WorkflowDefinitionSavedByV1, type WorkflowRunDisplaySummaryV1, readWorkflowRunRequesterStartV1, workflowRunStepNameKeyV1 } from '../../workflows/workflowDefinitionV1.js';
import { deriveWorkflowDestinationsV1, WorkflowDiscussionOriginV1Schema, type WorkflowDiscussionOriginV1 } from '../../workflows/workflowDestinationsV1.js';
import { listWorkflowAcceptedLeafSelectionsV1 } from '../../workflows/workflowStepSelectionV1.js';
import { workflowBlockOrdinalV1 } from '../../workflows/workflowStepLabel.js';
import { walkWorkflowBlocks } from '../../workflows/workflowDefinitionEditV1.js';
import { workflowDefinitionInvocationBlocksV1, workflowWaitAsksForAnswerV1 } from '../../workflows/workflowV1.js';
import { AutomationRunPreExecutionFailureV1Schema, isAutomationRunPreExecutionFailureDetailCodeV1, openAutomationRunFailureDetailStoredEnvelopeV1,
  parseAutomationRunFailureDetailStoredEnvelopeV1 } from '../../automations/automationRunFailureDetailStoredContent.js';
import { createWorkflowRunUsageAccumulatorV1, WORKFLOW_INVOCATION_LIFECYCLES_V1, WorkflowCheckpointEnvelopeV1Schema, WorkflowProgressEnvelopeV1Schema, WorkflowRunInvocationIndexV1Schema, WorkflowRunSummaryV1Schema, type WorkflowAuthoredInputV1, type WorkflowInvocationLifecycleV1, type WorkflowProgressEnvelopeV1, type WorkflowTargetUnavailableDetailsV1, type WorkflowUsageV1, type WorkflowInvocationRecoveryAvailabilityV1, type WorkflowRunInvocationIndexV1, type WorkflowRunSummaryV1, classifyWorkflowHoldV1, readWorkflowOperationProblemCopyV1, isWorkflowDraftPublicationLifecycleV1, applyWorkflowInvocationFactV1 } from '../../workflows/workflowProgressV1.js';
import { WorkflowActionInputSchemasV1, WorkflowActionOutputSchemasV1, WorkflowRunWaitSnapshotV1Schema, WorkflowRunListRequestV1Schema, WorkflowRunListResultV1Schema,
  WorkflowRunAcceptedContextV1Schema, WorkflowRepositoryRunReviewCustodyV1Schema,
  type WorkflowRepositoryRunReviewCustodyV1, type WorkflowRepositoryTrustSnapshotV1,
  readWorkflowFullReplayRequestV1, type WorkflowRepositoryDefinitionGetResultV1, type WorkflowRunPrivateMetadataV1, type WorkflowRunAcceptedContextV1, type WorkflowRunStartRequestV1 } from '../../workflows/actionsV1.js';
import { materializeWorkflowAcceptedSnapshotV1, workflowStepStartsAgentV1, resolveWorkflowRunStartedByForActionCallerV1, readWorkflowAcceptedAgentStartLeavesV1, readWorkflowRunLeafStartRequestV1,
  hasUnresolvedWorkflowValueV1, bindWorkflowActionFieldV1 } from '../../workflows/materializeWorkflowAcceptedSnapshotV1.js';
import { workflowStoredContentReadErrorCodeV1, openWorkflowAcceptedSnapshotListingStoredEnvelopeV1, openWorkflowRunSealedTeamIdV1, openWorkflowRunAcceptedContentStoredEnvelopeV1, openWorkflowCheckpointStoredEnvelopeV1, openWorkflowFinalResultStoredEnvelopeV1, openWorkflowProgressStoredEnvelopeV1, openWorkflowProgressSnapshotV1, openWorkflowRunDisplaySummaryStoredEnvelopeV1, parseWorkflowStoredContentEnvelopeV1, sealWorkflowRunAcceptedEnvelopesV1, sealWorkflowCheckpointStoredEnvelopeV1, sealWorkflowProgressStoredEnvelopeV1, serializeWorkflowStoredContentEnvelopeV1 } from '../../workflows/workflowStoredContentV1.js';
import { validateWorkflowDefinition, matchesWorkflowAcceptedDefinitionV1 } from '../../workflows/workflowValidationV1.js';
import { readNamedSessionIdsV1 } from '../../workflows/workflowRunSourcesV1.js';
import { ActionIdSchema, REVIEW_START_ACTION_ID_V1, WORKFLOW_RUN_CANCEL_ACTION_ID_V1, type ActionId, type WorkflowActionIdV1 } from '../actionIds.js';
import { workflowReadsPreviousRoundOutcomes } from './workflowRoundContext.js';
import { getActionSpec } from '../actionSpecs.js';
import { isHomeAdmittedPresentUserHostInvocation, isPresentUserHostInvocation, resolveHostStampedAuthority } from '../invocationAuthority.js';
import { isHomeKeptRunStartV1 } from '../externalActionBindingAuthority.js';
import { isExternalRestrictedApprovalProfileIdV1 } from '../approvalProfiles.js';
import { readPersonsYesV1 } from '../actionApprovalPolicy.js';
import { computeActionInputApprovalDigestV1 } from '../decisionAuthority.js';
import { isHostAdmittedReviewedChildPolicyV1, readHostAdmittedReviewedChildHttpProofV1, readHostAdmittedReviewedChildV1,
  readHostAdmittedBackupReceiverSetupApplyV1, readHostReviewedChildOperationV1, readHostReviewedChildReceivingAdmissionV1, readHostReviewedChildRootV1 } from './deploymentRoleChild.js';
import { projectTargetActionApprovalInput } from '../actionApprovalPresentation.js';
import { workflowInputToFieldHint, type WorkflowBlock, type WorkflowDefinitionV1, type WorkflowIngressContextV1 } from '../../workflows/workflowV1.js';
import type { WorkflowAcceptedWorkspaceTargetPreparation, WorkflowWorkspaceProgressV1, WorkflowProjectTargetV1 } from '../../workflows/workflowWorkspaceV1.js';
import { WORKFLOW_ACTION_INVOCATION_DIRECTORY_V1, withoutUnchosenWorkflowCloneV1 } from '../../workflows/workflowWorkspaceV1.js';
import type { MachineSetupApplyInputV1, MachineSetupUpdatesRolloutInputV1 } from '../../machines/managed/actionsV1.js';
import { BACKUP_RECEIVER_SETUP_CHILDREN_V1, MACHINE_SETUP_APPLY_ACTION_ID_V1 } from '../../machines/managed/actionIdsV1.js';
import { formatWorkflowDefinitionRefV1 } from '../../workflows/workflowDefinitionRefV1.js';
import { AccountRecipientKeyUnavailableError } from '../../teams/resourceRecipientKeyPreparationV1.js';
import { deriveAccountXWingDraft11PublicKey } from '../../crypto/xWingDraft11.js';
import { resolveWorkflowDefinitionRefV1, type WorkflowResolvedRepositoryDefinitionV1 } from '../../workflows/workflowDefinitionResolverV1.js';
import { WorkflowRunAdmissionPreparationResultV1Schema, WorkflowRunRecipientCensusResponseV1Schema, WorkflowRunRecipientKeyEnvelopeCommitResponseV1Schema, type WorkflowRunRecipientCensusResponseV1, type WorkflowRunExecutionAdmissionV1 } from '../../workflows/workflowRunKeyV1.js';
import { confirmWorkflowRunTeamV1, prepareWorkflowRunDataKeyV1, resolveWorkflowRunDataKeyV1, runWorkflowRecipientKeyPreparationV1, withWorkflowRunOwnerKeyOpenerV1, type WorkflowRunAccountEncryptionV1, type WorkflowRunEncryptionV1, type WorkflowRunOwnerKeyOpenerV1, type WorkflowRunReadEncryptionV1 } from '../../workflows/workflowRunDataKeyV1.js';
import { compareWorkflowAuthoredOccurrenceOrderV1, compareWorkflowReplayOccurrenceV1, createWorkflowAuthoredOccurrenceLocatorV1,
  resolveWorkflowExecutionSeedTargetV1, resolveWorkflowInvocationStructureV1, resolveWorkflowRetainedConversationAttemptV1 } from '../../workflows/workflowInvocationStructureV1.js';
import { decodeExecutionRunResultObservation, validateExecutionRunProfileResult, type ExecutionRunProfileResultContract } from '../../execution/runs/resultContract.js';
import { PluginJsonSchemaV2Schema } from '../../plugins/contributions/jsonSchema.js';
import type { WorkflowTriggerActionsDependencies } from './workflowTriggerActions.js';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '../../plugins/actions/qualifiedActionId.js';
import { readWorkflowActionOutputSchemaV1 } from '../actionCatalog.js';
import { AgentPermissionIntentV1Schema } from '../../runtime/permissionIntentV1.js';
import { SessionInputCausalPermissionAuthorityV1Schema } from '../../sessions/messages/sessionInputAdmission.js';
import { EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES } from '../externalActionLimits.js';
import { assertNonEscalatingPermissionMode, resolveEffectivePermissionMode } from '../permissionPrivilege.js';
import { StrictJsonValueSchema, isJsonObject, sameStrictJsonValue, type JsonValue } from '../../json/strictJsonValue.js';
import { createRecoveredWorkflowInvocationProgress, normalizeWorkflowInvocationRecoveryInput } from './workflowInvocationRecoveryProgress.js';
import type { ActionExecutorContext, ActionExecutorDeps, HostReviewedChildrenPreparationV1, WorkflowActionExecuteArgs } from './types.js';
import { prepareWorkflowRunApprovalPreview } from './workflowRunApproval.js';
import { readActionAccountChangeRefusalV1 } from './accountChangeRefusal.js';
import { pluginActionDeclarationAlwaysNeedsAccountOwner } from '../../plugins/actions/readOnly.js';
import { materializeWorkflowTriggerActionDefinition } from './workflowTriggerConsent.js';
import type { WorkflowRunActionOwner } from './workflowAccountActions.js';
import { admitActionAgentStartV1, resolveActionAgentStartContextV1 } from './agentStartAdmission.js';
import { readWorkflowDiscussionRoundBindingV1 } from '../../workflows/builtins/catalog.js';
import { isApiTokenGrantRestrictedV1 } from '../../auth/apiTokenGrantSchemaV1.js';
import type { ApiTokenGrantDenialReasonV1 } from '../../auth/apiTokenGrantDenialReasonV1.js';
import type { WorkflowPluginSourceReaderV1 } from '../../workflows/workflowPluginSourceContractV1.js';
import { resolveInputTypeOptions, readInputFieldOptionsConstraint, validateInputFieldSchema, validateInputFieldValue } from '../../inputs/inputTypeRuntime.js';
import type { InputOption } from '../../inputs/inputFields.js';
import { usesAgentApprovalDefault } from '../actionApprovalPolicy.js';
import { ActionExecuteFailureSchema, createActionExecuteFailureError, parseActionExecuteFailure, readActionFailureCauseV1 } from '../actionExecutionResult.js';
import { WORKFLOW_RUN_MACHINE_START_CAPACITY_WAIT_V1,
  WorkflowOperationErrorCodeV1Schema, type WorkflowOperationErrorCodeV1,
  projectWorkflowFinalResultProducerV1 } from '../../workflows/workflowProgressV1.js';
import { actionStartTargetUnavailableV1, measureActionStartPhaseV1 } from './actionStartDiagnostics.js';
import { prepareWorkflowRunStartV1, resolveWorkflowContextInputsV1, resolveWorkflowRunStartInputsV1 as resolveInputs,
  supportsWorkflowAnotherRoundV1, WORKFLOW_PREVIOUS_ROUND_CONTEXT_INPUT_V1 } from '../../workflows/workflowStartPreparationV1.js';
import { readOtherPersonRecordRefusal, resolveActionCurrentSessionScopeFailure } from './sessionListAccess.js';
import { readActionCallerLedSubtreeSessionIds } from './sessionLedSubtree.js';
import { areServerProfileIdentifiersEquivalent } from '../../features/payload/capabilities/serverIdentityCapabilities.js';
import { FollowPolicyV1Schema, type FollowPolicyV1 } from '../../sessions/follow/sessionFollowPolicyV1.js';
import { isWorkflowVersionOfOwnerV1 } from '../../workflows/workflowVersionOwnerV1.js';
import { readWorkflowCurrentInvocationAncestryV1, readWorkflowInvocationMembersV1 } from '../../workflows/workflowInvocationMembersV1.js';

export type WorkflowAccountRunEncryption = WorkflowRunAccountEncryptionV1;

type RunActionId = Extract<WorkflowActionIdV1, `workflow.run.${string}`>;
type RunArgs = { [TActionId in RunActionId]: WorkflowActionExecuteArgs<TActionId> }[RunActionId];
type WorkflowMachineTarget = Extract<NonNullable<RunArgs['context']['externalActionTarget']>, { kind: 'machine' }>;
type WorkflowAcceptedAuthorizationCurrentness = (input: Readonly<{
  authorization: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['authorization'];
  signal?: AbortSignal;
  onCredentialNotCurrent?: () => void;
}>) => boolean | Promise<boolean>;

const EXACT_RECOVERY_ACTIVE_LIFECYCLES = new Set([
  'admitting', 'running', 'waiting_for_approval', 'needs_attention', 'cancel_requested', 'outcome_uncertain',
]);
const EXACT_RECOVERY_RETRY_LIFECYCLES = new Set(['failed', 'cancelled']);
const EXACT_RECOVERY_WORKSPACE_FAILURES = new Set([
  'conversation_workspace_mismatch', 'source_workspace_unavailable', 'committed_revision_unavailable',
  'workspace_unavailable', 'workspace_conflict', 'scm_unavailable',
]);

/** Native observation only: a stopped acknowledgement is not proof of inactivity. */
export type WorkflowInvocationRecoveryEvidence = Readonly<{
  activity: 'active' | 'not_active' | 'unknown';
  canReattach: boolean;
  canContinueConversation: boolean;
}>;
export type WorkflowInvocationRecoveryObservationInput = Readonly<{
  run: WorkflowRunSummaryV1;
  index: WorkflowRunInvocationIndexV1;
  progress: WorkflowProgressEnvelopeV1;
  signal?: AbortSignal;
}>;

const RECOVERY_CANDIDATE_LIFECYCLES: readonly WorkflowInvocationLifecycleV1[] = WORKFLOW_INVOCATION_LIFECYCLES_V1.filter(
  (lifecycle) => lifecycle !== 'completed' && lifecycle !== 'skipped' && lifecycle !== 'superseded',
);
const RECOVERY_CANDIDATE_LIFECYCLE_SET = new Set<string>(RECOVERY_CANDIDATE_LIFECYCLES);

function isInvocationNotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const recordError = error as {
    status?: unknown;
    code?: unknown;
    response?: { status?: unknown; data?: { error?: unknown } };
  };
  return recordError.status === 404
    || recordError.response?.status === 404
    || recordError.code === 'invocation_not_found'
    || recordError.response?.data?.error === 'invocation_not_found';
}

function isStructuralRecoveryFrame(kind: WorkflowProgressEnvelopeV1['blockKind']): boolean {
  switch (kind) {
    case 'root':
    case 'group':
    case 'parallel':
    case 'loop':
    case 'if':
    case 'workflow': return true;
    case 'step':
    case 'action':
    case 'wait':
    case 'code':
    case 'finish': return false;
  }
  // A new executable leaf must supply its own observation contract, not
  // inherit the absence of agent activity on the existing structural frames.
  const exhaustive: never = kind;
  return exhaustive;
}

function isPreExecutionWorkspaceFailure(progress: WorkflowProgressEnvelopeV1): boolean {
  return progress.reason?.code === 'workspace_unavailable' && progress.execution === undefined;
}

function isRetryableInvocationState(index: WorkflowRunInvocationIndexV1, progress: WorkflowProgressEnvelopeV1): boolean {
  return EXACT_RECOVERY_RETRY_LIFECYCLES.has(index.lifecycle)
    || (index.lifecycle === 'needs_attention'
      && (isStructuralRecoveryFrame(progress.blockKind) || isPreExecutionWorkspaceFailure(progress)
        || progress.reason?.runtimeIssueV1?.source === 'usage_limit'
        || progress.uncertainPriorEffects?.activity === 'stopped'));
}

function allowsInvocationRecovery(state: WorkflowRunSummaryV1['state']): boolean {
  return state === 'interrupted';
}

function deriveExactInvocationRecoveryAvailability(params: Readonly<{
  run: WorkflowRunSummaryV1;
  index: WorkflowRunInvocationIndexV1;
  progress: WorkflowProgressEnvelopeV1;
  evidence: WorkflowInvocationRecoveryEvidence;
  current?: boolean;
  retryCausalSet?: WorkflowInvocationRecoveryAvailabilityV1['retry'];
  restoreWorkspaces?: readonly WorkflowWorkspaceProgressV1[];
}>): WorkflowInvocationRecoveryAvailabilityV1 {
  const unavailable = (reason: Exclude<WorkflowInvocationRecoveryAvailabilityV1['retry'], { kind: 'available' }>['reason']) =>
    ({ kind: 'unavailable' as const, reason });
  const available = { kind: 'available' as const };
  if (!allowsInvocationRecovery(params.run.state)) {
    const state = unavailable('run_not_interrupted');
    return { reattach: state, retry: state, continueSameConversation: state, continueFreshAgent: state, restoreWorkspace: state };
  }
  if (params.current === false) {
    const state = unavailable('invocation_not_recoverable');
    return { reattach: state, retry: state, continueSameConversation: state, continueFreshAgent: state, restoreWorkspace: state };
  }
  const workspaceUnavailable = EXACT_RECOVERY_WORKSPACE_FAILURES.has(params.progress.reason?.code ?? '');
  const stopPending = params.index.lifecycle === 'cancel_requested';
  const reattach = workspaceUnavailable
    ? unavailable('workspace_unavailable')
    : params.progress.execution === undefined
      ? unavailable('execution_not_admitted')
      : EXACT_RECOVERY_ACTIVE_LIFECYCLES.has(params.index.lifecycle) && params.evidence.canReattach
        ? available
        : unavailable(stopPending ? 'stop_pending' : 'invocation_not_recoverable');
  const retryable = isRetryableInvocationState(params.index, params.progress)
    && params.evidence.activity === 'not_active';
  const retry = workspaceUnavailable
    ? unavailable('workspace_unavailable')
    : retryable
      ? params.retryCausalSet ?? { kind: 'available' as const, causalInvocationIds: [params.index.id] }
      : unavailable(stopPending ? 'stop_pending' : 'invocation_not_recoverable');
  const continuationUnavailable = workspaceUnavailable
    ? unavailable('workspace_unavailable')
    : stopPending
      ? unavailable('stop_pending')
      : unavailable('recovery_not_prepared');
  const recordedWorkspaces = params.restoreWorkspaces ?? [];
  const restorable = params.progress.reason?.code === 'workspace_unavailable'
    && recordedWorkspaces.length > 0
    && recordedWorkspaces.every(workspace => workspace.creationIntent !== undefined
      && workspace.descriptor?.machineId === params.run.machineId
      && workspace.descriptor.checkout?.kind === 'git_worktree');
  return {
    reattach,
    retry,
    continueSameConversation: params.progress.blockKind === 'step' && retry.kind === 'available' && params.evidence.canContinueConversation ? available : continuationUnavailable,
    continueFreshAgent: params.progress.blockKind === 'step' && retry.kind === 'available' ? available : continuationUnavailable,
    restoreWorkspace: restorable
      ? retryable && !stopPending ? available : unavailable(stopPending ? 'stop_pending' : 'invocation_not_recoverable')
      : unavailable('workspace_unavailable'),
  };
}

function workflowProjectTarget(context: RunArgs['context']): WorkflowMachineTarget['project'] {
  return context.workflowStartProject ?? (context.externalActionTarget?.kind === 'machine'
    ? context.externalActionTarget.project
    : undefined);
}

function normalizeProjectTargetForComparison(target: NonNullable<WorkflowMachineTarget['project']>, normalizeAbsolutePath: WorkflowAccountRunActionDeps['normalizeAbsolutePath']) {
  const resolved = normalizeAbsolutePath(target.directory);
  if (!resolved) return null;
  const workspaceRefId = target.workspaceRefId
    ?? (target.sessionPlacement?.kind === 'in_place' ? target.sessionPlacement.workspace.workspaceId : undefined);
  return {
    machineId: target.machineId,
    directory: resolved,
    ...(workspaceRefId ? { workspaceRefId } : {}),
  };
}

async function admitRunTriageSubject(input: NonNullable<WorkflowActionExecuteArgs<'workflow.run.start'>['input']['subject']>,
  context: ActionExecutorContext): Promise<TriageEntryRefV1> {
  const action = parseQualifiedPluginActionId(PULL_REQUEST_REVIEW_TRIAGE_ACTION_IDS.reobserve);
  if (!action || !context.executeOrdinaryChildAction) throw workflowError('source_unavailable');
  const observed = await context.executeOrdinaryChildAction(ACTION_INVOKE_ACTION_ID_V1, { action, input: { v: 1, ...input } });
  if (!observed.ok) throw createActionExecuteFailureError(observed);
  const result = record(observed.result);
  const outcome = result.kind === 'observed' && sameStrictJsonValue(result.entryRef, input.entryRef)
    ? record(record(result.observation).outcome) : {};
  if (outcome.kind === 'present') return input.entryRef;
  const sourceFailure = result.kind === 'unavailable' ? result.failure : outcome.kind === 'unresolved' ? outcome.failure : undefined;
  if (sourceFailure !== undefined) {
    const failure = record(sourceFailure);
    throw createActionExecuteFailureError({ ok: false, errorCode: 'source_unavailable', error: 'source_unavailable',
      failureCause: readActionFailureCauseV1({ phase: 'workflow.triage.admit', errorClass: 'Error',
        errorCode: 'source_unavailable', nativeErrorCode: failure.code, nativeErrorReason: failure.class, httpStatus: null }),
    });
  }
  throw workflowError('source_unavailable');
}

type Storage = Readonly<{
  /** Existing Account feed, including a current-facts invalidation on reconnect. */
  observeChanges?: (
    runId: string,
    onChange: () => void,
    onError: (error: unknown) => void,
    options?: Readonly<{ suppressProgressOnly?: boolean }>,
  ) => Readonly<{ dispose(): void | Promise<void> }>;
  execute: (operation: import('../../workflows/workflowRunStorageV1.js').WorkflowRunStorageOperation, options?: Readonly<{
    signal?: AbortSignal;
    /** Host-only witness emitted at delete or wait dispatch, never storage input. */
    onTransportIssued?: () => void;
    /** Exact daemon machine that is authorized to publish this operation. */
    publisherMachineId?: string;
  }>) => Promise<unknown>;
}>;

type WorkflowCheckpoint = ReturnType<typeof WorkflowCheckpointEnvelopeV1Schema.parse>;

type SavedDefinitionRead = Readonly<{ definitionId: string; signal?: AbortSignal; requireAccountAuthorship?: true }>;
type DefinitionReader = Readonly<{
  get: (input: SavedDefinitionRead) => Promise<Readonly<{
    definitionId: string;
    revision: Readonly<{ headerVersion: number; bodyVersion: number }>;
    definition: WorkflowDefinitionV1;
    metadata: ReturnType<typeof WorkflowRunAcceptedContextV1Schema.parse>['metadata'];
    savedBy?: WorkflowDefinitionSavedByV1;
  }>>;
  read?: (input: SavedDefinitionRead) => Promise<Readonly<{
    definitionId: string;
    revision: Readonly<{ headerVersion: number; bodyVersion: number }>;
    definition: WorkflowDefinitionV1;
    metadata: ReturnType<typeof WorkflowRunAcceptedContextV1Schema.parse>['metadata'];
    savedBy?: WorkflowDefinitionSavedByV1;
  }>>;
}>;

function record(value: unknown): Readonly<Record<string, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw workflowError('content_unavailable');
  return value as Readonly<Record<string, unknown>>;
}

function projectRunCallerAccess(census: Pick<WorkflowRunRecipientCensusResponseV1, 'access'>) {
  return { canEdit: census.access !== 'view' };
}

function workflowError(code: string, details?: unknown, message = code): Error & { code: string; details?: unknown } {
  return createActionExecuteFailureError({ ok: false, errorCode: code, error: message,
    ...(code === 'approval_stale' || code === 'workflow_requester_confirmation_required' ? { effectAttempted: false } : {}),
    ...(details === undefined ? {} : { details }) });
}



function isNotFound(error: unknown): boolean {
  return Boolean(error && typeof error === 'object'
    && ((error as { response?: { status?: unknown } }).response?.status === 404
      || (error as { code?: unknown }).code === 'run_not_found'));
}

function isIndeterminateWrite(error: unknown): boolean {
  return Boolean(error && typeof error === 'object'
    && !(error as { response?: unknown }).response
    // Fetch's Account transport carries HTTP status directly; a received
    // storage refusal is no more ambiguous than Axios's response wrapper.
    && typeof (error as { status?: unknown }).status !== 'number'
    && (error as { code?: unknown }).code !== 'ERR_CANCELED');
}

function openMode(encryption: WorkflowRunEncryptionV1) {
  return encryption.runCrypto;
}

function sealMode(encryption: WorkflowRunEncryptionV1, randomBytes: (length: number) => Uint8Array) {
  return encryption.runCrypto.mode === 'e2ee'
    ? { ...encryption.runCrypto, randomBytes }
    : encryption.runCrypto;
}

function parseSnapshot(value: unknown) {
  const parsed = record(value);
  return {
    managedCreationId: parsed.managedCreationId === undefined || parsed.managedCreationId === null ? null
      : typeof parsed.managedCreationId === 'string' && parsed.managedCreationId.length > 0 ? parsed.managedCreationId
      : (() => { throw workflowError('content_unavailable'); })(),
    run: WorkflowRunSummaryV1Schema.parse(parsed.run),
    acceptedEnvelope: typeof parsed.acceptedEnvelope === 'string' ? parsed.acceptedEnvelope : (() => { throw workflowError('content_unavailable'); })(),
    checkpointEnvelope: parsed.checkpointEnvelope === null || typeof parsed.checkpointEnvelope === 'string' ? parsed.checkpointEnvelope : (() => { throw workflowError('content_unavailable'); })(),
    resultEnvelope: parsed.resultEnvelope === null || typeof parsed.resultEnvelope === 'string' ? parsed.resultEnvelope : (() => { throw workflowError('content_unavailable'); })(),
    keyCensus: WorkflowRunRecipientCensusResponseV1Schema.parse(parsed.keyCensus),
    rootProgress: parsed.rootProgress,
    heldProgress: parsed.heldProgress,
  };
}

function readStoredAcceptedContent(runId: string, snapshot: ReturnType<typeof parseSnapshot>, enc: WorkflowRunEncryptionV1) {
  const envelope = parseWorkflowStoredContentEnvelopeV1(snapshot.acceptedEnvelope);
  if (!envelope) throw workflowError('content_unavailable');
  const opened = openWorkflowRunAcceptedContentStoredEnvelopeV1({
    ...openMode(enc), binding: { v: 1, purpose: 'accepted_snapshot', accountId: snapshot.keyCensus.ownerAccountId, runId }, envelope,
  });
  if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
  return opened.content;
}

/** A Run whose inputs name the Run itself (a Design panel's Board card) names the new Run once it is repeated. */
function renameRunInReplayInput(value: JsonValue, from: string, to: string): JsonValue {
  if (value === from) return to;
  if (Array.isArray(value)) return value.map((entry: JsonValue) => renameRunInReplayInput(entry, from, to));
  if (!isJsonObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, renameRunInReplayInput(entry, from, to)]));
}

function readWorkflowReplayInputsV1(
  replay: ReturnType<typeof readWorkflowFullReplayRequestV1>,
  acceptedInputs: WorkflowRunAcceptedContentV1['inputs'],
  requestedInputs: WorkflowRunStartRequestV1['inputs'],
  newRunId?: string,
) {
  const inputs = replay?.intent === 'another_round' ? acceptedInputs : requestedInputs ?? acceptedInputs;
  if (!replay || newRunId === undefined) return inputs;
  return Object.fromEntries(Object.entries(inputs)
    .map(([name, value]) => [name, renameRunInReplayInput(value, replay.runId, newRunId)]));
}

/** The owner's device prepares replay material from the Run it opens for that computer. */
export async function prepareOwnedWorkflowReplaySourceV1(params: Readonly<{
  accountId: string;
  runId: string;
  targetMachineId: string;
  request?: Pick<WorkflowRunStartRequestV1, 'source' | 'inputs'>;
  storage: WorkflowAccountRunActionDeps['storage'];
  encryption: WorkflowRunReadEncryptionV1;
  openOwnerKey?: WorkflowRunOwnerKeyOpenerV1;
  signal?: AbortSignal;
}>) {
  const { accountId, runId, targetMachineId, storage, encryption, openOwnerKey, signal } = params;
  let snapshot: ReturnType<typeof parseSnapshot>;
  try {
    snapshot = parseSnapshot(await storage.execute({ operation: 'get', runId }, signal ? { signal } : undefined));
  } catch (error) {
    if (isNotFound(error)) throw workflowError('run_not_found');
    translateStorageError(error);
  }
  const { keyCensus: census } = snapshot;
  if (snapshot.run.id !== runId || census.runId !== runId) throw workflowError('content_unavailable');
  if (census.access !== 'owner' || census.ownerAccountId !== accountId || census.encryptionMode !== 'e2ee') return undefined;
  const resolved = await resolveWorkflowRunDataKeyV1({ encryption, census, ...(openOwnerKey ? { openOwnerKey } : {}) });
  signal?.throwIfAborted();
  if (resolved.kind !== 'available') throw workflowError(resolved.reason);
  const enc = resolved.encryption;
  if (enc.runCrypto.mode !== 'e2ee') return undefined;
  const accepted = readStoredAcceptedContent(runId, snapshot, enc);
  if (accepted.machineId !== targetMachineId) return undefined;
  const { definition, frozenChildren } = accepted;
  const replay = params.request && readWorkflowFullReplayRequestV1(params.request.source);
  const inputs = readWorkflowReplayInputsV1(replay, accepted.inputs, params.request?.inputs);
  const reviewers = replay?.intent === 'another_round' ? replay.reviewers : undefined;
  let changedReview: ReturnType<typeof import('../../workflows/builtins/reviewAndConverge.js').changeReviewStepsWorkflowV1> = null;
  if (reviewers) {
    const { changeReviewStepsWorkflowV1 } = await import('../../workflows/builtins/reviewAndConverge.js');
    changedReview = changeReviewStepsWorkflowV1({ inputs, title: accepted.metadata?.title }, reviewers);
    if (!changedReview) throw workflowError('invalid_input');
  }
  const namedSessionIds = changedReview
    ? readNamedSessionIdsV1(changedReview.inputs, [changedReview.definition, changedReview.inputs])
    : readNamedSessionIdsV1(inputs, [definition, ...Object.values(frozenChildren), inputs]);
  return { key: { runId, runDataKey: encodeBase64(enc.runCrypto.runDataKey) }, namedSessionIds,
    startChoicesReceipt: 'startChoicesReceipt' in accepted ? accepted.startChoicesReceipt : undefined };
}

function principal(args: RunArgs) {
  if (args.context.actionCaller?.kind === 'workflowRun') return args.context.actionCaller.authorization.principal;
  if (args.context.externalActionCredential) {
    const { accountId, principalId, credentialId } = args.context.externalActionCredential;
    return { kind: 'api' as const, accountId, principalId, credentialId };
  }
  if (args.context.actionCaller?.kind === 'session') {
    return { kind: 'session' as const, sessionId: args.context.actionCaller.sessionId };
  }
  if (args.context.actionCaller?.kind === 'plugin') {
    const sourceCustody = args.context.actionCaller.sourceCustody;
    if (!sourceCustody) throw workflowError('run_access_denied');
    return {
    kind: 'plugin' as const,
    pluginId: args.context.actionCaller.pluginId,
    ...(args.context.actionCaller.contributionLocalId ? { contributionLocalId: args.context.actionCaller.contributionLocalId } : {}),
    sourceCustody,
  };
  }
  return { kind: 'host' as const };
}

function currentControllerAuthorization(args: RunArgs, retainCombinedAccountRoot = false) {
  const causalPresent = Object.prototype.hasOwnProperty.call(args.context, 'causalPermissionAuthority');
  const causal = causalPresent
    ? SessionInputCausalPermissionAuthorityV1Schema.safeParse(args.context.causalPermissionAuthority)
    : null;
  if (causal && !causal.success) throw workflowError('run_access_denied');
  const callerPermission = AgentPermissionIntentV1Schema.safeParse(args.context.callerPermissionMode);
  if (!callerPermission.success) throw workflowError('run_access_denied');
  const callerPermissionMode = callerPermission.data;
  const effective = causal?.success
    ? resolveEffectivePermissionMode({
        currentMode: callerPermissionMode,
        admittedPermissionCeiling: causal.data.admittedPermissionCeiling,
      })
    : { ok: true as const, effectiveMode: callerPermissionMode };
  if (!effective.ok) throw workflowError('run_access_denied');
  const accepted = args.context.actionCaller?.kind === 'workflowRun' ? args.context.actionCaller.authorization : undefined;
  // The start of another person's turn is no parent: it never replaces the root this start was admitted with.
  const original = (accepted && !readWorkflowRunRequesterStartV1(accepted) ? accepted.externalActionExecutionAuthorization : undefined) ?? (args.context.externalActionCredential || retainCombinedAccountRoot
    ? args.context.externalActionExecutionAuthorization : undefined);
  const reviewed = accepted?.reviewedChild ?? readHostAdmittedReviewedChildHttpProofV1(args.context);
  // Another person's turn keeps its signed start, so the Run's Asks can go to them.
  const requesterStart = isSharedRequesterActionV1({ ...args.context, runtimeAccountId: readActionPrincipalAccountIdV1(args.context) })
    ? readWorkflowRunRequesterStartV1(accepted ?? args.context) : undefined;
  return {
    effectivePermissionMode: effective.effectiveMode,
    principal: principal(args),
    ...(original && (!('authentication' in original.binding) || retainCombinedAccountRoot) ? {
      externalActionExecutionAuthorization: { v: original.v, token: original.token, binding: original.binding,
        ...(original.requesterAccountContext ? { requesterAccountContext: original.requesterAccountContext } : {}) },
      ...(reviewed ? { reviewedChild: reviewed } : {}),
    } : requesterStart ? {
      externalActionExecutionAuthorization: { v: requesterStart.v, token: requesterStart.token, binding: requesterStart.binding },
    } : {}),
    ...(args.context.actionCaller?.kind === 'workflowRun' && args.context.actionCaller.authorization.sourceAuthority
      ? { sourceAuthority: args.context.actionCaller.authorization.sourceAuthority } : {}),
    ...(causal?.success && causal.data.sourceAuthority ? {
      sourceAuthority: {
        mediatorPluginId: causal.data.sourceAuthority.mediatorPluginId,
        sourceRef: causal.data.sourceAuthority.sourceRef,
        sourceRevisionOrEpoch: causal.data.sourceAuthority.sourceRevisionOrEpoch,
        remoteApprovalMaxScope: causal.data.sourceAuthority.remoteApprovalMaxScope,
      },
    } : {}),
  };
}

/** Public routing metadata excludes the host-private accepted request cause. */
function projectAcceptedOrigin(
  origin: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['origin'],
  publicOrigin?: WorkflowRunSummaryV1['origin'],
) {
  if (publicOrigin?.kind === 'automation') return publicOrigin;
  return origin ? { kind: origin.kind, ...(origin.originSessionId ? { originSessionId: origin.originSessionId } : {}),
    ...(origin.discussion ? { discussion: origin.discussion } : {}) } : publicOrigin;
}

function projectAcceptedContext(accepted: WorkflowRunAcceptedContentV1) {
  const source = accepted.source;
  return WorkflowRunAcceptedContextV1Schema.parse('origin' in accepted
    ? {
        startedBy: accepted.startedBy,
        source,
        ...(accepted.metadata ? { metadata: accepted.metadata } : {}),
        inputs: accepted.inputs,
        machineId: accepted.machineId,
        executionTarget: accepted.executionTarget,
        workspaceTarget: accepted.workspaceTarget,
        ...(accepted.roleOverrides === undefined ? {} : { roleOverrides: accepted.roleOverrides }),
        materializedLeaves: accepted.materializedLeaves,
        frozenChildren: accepted.frozenChildren,
        origin: projectAcceptedOrigin(accepted.origin),
      }
    : {
        startedBy: accepted.startedBy,
        source,
        ...(accepted.metadata ? { metadata: accepted.metadata } : {}),
        inputs: accepted.inputs,
        machineId: accepted.machineId,
        executionTarget: accepted.executionTarget,
        workspaceTarget: accepted.workspaceTarget,
        ...(accepted.roleOverrides === undefined ? {} : { roleOverrides: accepted.roleOverrides }),
        materializedLeaves: accepted.materializedLeaves,
        frozenChildren: accepted.frozenChildren,
      });
}

function assertRunResourceRestriction(
  context: Pick<RunArgs['context'], 'externalActionTarget'>,
  resource: Readonly<{ machineId: string | null; project?: NonNullable<WorkflowMachineTarget['project']> }>,
  normalizeAbsolutePath: WorkflowAccountRunActionDeps['normalizeAbsolutePath'],
): void {
  const target = context.externalActionTarget;
  if (target === undefined) return;
  if (target.kind !== 'machine' || target.machineId !== resource.machineId) throw workflowError('target_unavailable',
    { code: 'target_unavailable', reason: 'target_binding_mismatch' });
  if (target.project) {
    const requestedProject = normalizeProjectTargetForComparison(target.project, normalizeAbsolutePath);
    const acceptedProject = resource.project && normalizeProjectTargetForComparison(resource.project, normalizeAbsolutePath);
    if (!requestedProject || !acceptedProject || !sameStrictJsonValue(requestedProject, acceptedProject)) {
      throw workflowError('target_unavailable', { code: 'target_unavailable', reason: 'target_binding_mismatch' });
    }
  }
}

export async function assertControllerDominates(
  args: RunArgs,
  accepted: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>,
  ingressContext: WorkflowIngressContextV1 | undefined,
  isAcceptedAuthorizationCurrent: WorkflowAcceptedAuthorizationCurrentness | undefined,
  host: Pick<WorkflowAccountRunActionDeps, 'normalizeAbsolutePath' | 'resolveAgentStartContext'>,
): Promise<void> {
  // Recompute the complete live caller authority, including causal Session
  // admission. This is a control gate: a narrower caller is rejected rather
  // than silently clamping the Run's immutable admitted ceiling.
  const current = currentControllerAuthorization(args);
  if (!assertNonEscalatingPermissionMode({
    requestedMode: accepted.authorization.admittedPermissionCeiling,
    callerMode: current.effectivePermissionMode,
  }).ok) {
    throw workflowError('run_access_denied');
  }

  if (args.context.authority !== 'present_user') {
    if (!sameStrictJsonValue(current.principal, accepted.authorization.principal)) {
      throw workflowError('run_access_denied');
    }
    if (accepted.authorization.sourceAuthority
      && JSON.stringify('sourceAuthority' in current ? current.sourceAuthority : undefined)
        !== JSON.stringify(accepted.authorization.sourceAuthority)) {
      throw workflowError('run_access_denied');
    }
  }

  assertRunResourceRestriction(args.context, { machineId: accepted.machineId, project: accepted.workspaceTarget.project }, host.normalizeAbsolutePath);

  if (args.context.surface === 'agent') {
    const leaves = await readWorkflowAcceptedAgentStartLeavesV1(accepted);
    const resolved = leaves.length > 0 ? await resolveActionAgentStartContextV1(host, args.context) : null;
    for (const leaf of leaves) {
      const owner = accepted.materializedLeaves.find((entry) => entry.sourceKey === leaf.sourceKey && entry.blockId === leaf.blockId);
      const role = leaf.roleId === undefined ? undefined
        : owner?.role?.roleId === leaf.roleId ? owner.role : owner?.inputRoles?.[leaf.roleId];
      const authority = resolved && !('ok' in resolved) && role ? { ...resolved, roles: { ...resolved.roles, [role.roleId]: role } } : resolved;
      const admitted = admitActionAgentStartV1(args.context, readWorkflowRunLeafStartRequestV1(leaf), authority,
        readWorkflowStepPlacement(args.context, accepted.source, accepted.frozenChildrenSavedBy));
      if (!admitted.ok) throw workflowError(admitted.error.errorCode ?? 'run_access_denied', admitted.error.details);
    }
  }

  await assertAcceptedAuthorizationCurrent(accepted.authorization, args.context.signal, isAcceptedAuthorizationCurrent);
}

/** Text, a result or a yes given to a Run speaks for the person the Run was accepted for. Another person's is refused. */
function assertRunTextFromItsPerson(context: ActionExecutorContext, accepted: WorkflowRunAcceptedContentV1): void {
  const refusal = readAccountChangeRefusalV1(context);
  if (!refusal) return;
  const origin = 'origin' in accepted ? accepted.origin : undefined;
  const person = (origin?.actionRequestAttributionV1 ?? origin?.authenticatedStarterV1)?.requester;
  if (person && person.accountId === context.actionRequestAttributionV1?.requester?.accountId) return;
  throw createActionExecuteFailureError({ ...refusal, effectAttempted: false });
}

/** Whoever starts it, the steps of a Workflow its owner saved, and of those inside it, go to the computers the owner wrote there. */
function readWorkflowStepPlacement(context: ActionExecutorContext, source: WorkflowAcceptedSnapshotV1['source'],
  frozenChildrenSavedBy: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'] = {}) {
  const owner = readActionPrincipalAccountIdV1(context);
  return { placedByOwner: source.kind === 'saved'
    && isWorkflowVersionOfOwnerV1([source.savedBy, ...Object.values(frozenChildrenSavedBy)], owner) };
}

async function assertAcceptedAuthorizationCurrent(
  authorization: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['authorization'],
  signal: AbortSignal | undefined,
  isAcceptedAuthorizationCurrent: WorkflowAcceptedAuthorizationCurrentness | undefined,
): Promise<void> {
  // Session attribution freezes the accepted principal and ceiling, not the
  // origin's lifetime. Independent Runs remain controllable after its deletion.
  const hasRevocableAuthority = (authorization.principal.kind !== 'host' && authorization.principal.kind !== 'session')
    || authorization.sourceAuthority !== undefined;
  let credentialNotCurrent = false;
  if ((isAcceptedAuthorizationCurrent && !(await isAcceptedAuthorizationCurrent({
    authorization, signal, onCredentialNotCurrent: () => { credentialNotCurrent = true; },
  }))) || (!isAcceptedAuthorizationCurrent && hasRevocableAuthority)) {
    const details = credentialNotCurrent ? { reason: 'credential_not_current' } : undefined;
    throw workflowError('run_access_denied', details,
      details && readWorkflowOperationProblemCopyV1('run_access_denied', details).text);
  }
}

/**
 * `unconfirmedWrite` names the code for a mutation whose reply was lost: the
 * write may have committed after the caller stopped waiting, so reporting it as
 * a storage failure would claim a refusal the owner never confirmed.
 */
function translateStorageError(error: unknown, options: Readonly<{ unconfirmedWrite?: WorkflowOperationErrorCodeV1 }> = {}): never {
  if (error instanceof AccountRecipientKeyUnavailableError) throw error;
  // Admission validation belongs to the Start failure owner; a malformed stored
  // projection retains the existing storage-read classification.
  if (error instanceof zodMiniCore0.core.$ZodError) {
    if (options.unconfirmedWrite === 'workflow_outcome_unresolved') throw error;
    throw workflowError('content_unavailable');
  }
  const code = (error as { code?: unknown })?.code;
  if (code === 'ERR_CANCELED' || (error instanceof Error && error.name === 'AbortError')) throw error;
  const response = (error as { response?: { status?: unknown; data?: { error?: unknown } } })?.response;
  const status = (error as { status?: unknown })?.status;
  const responseError = response?.data?.error;
  const typedCode = WorkflowOperationErrorCodeV1Schema.safeParse(responseError ?? code);
  if (typedCode.success && code === typedCode.data) {
    if (parseActionExecuteFailure(error)) throw error;
    throw Object.assign(workflowError(typedCode.data, error && typeof error === 'object' && 'details' in error ? error.details : undefined),
      { cause: error }, response === undefined ? {} : { response }, typeof status === 'number' ? { status } : {});
  }
  const httpStatus = response?.status ?? status;
  // Authentication middleware can refuse a signed storage phase with no JSON
  // error body. That is a permanent access refusal, not a storage outage.
  const accessDenied = httpStatus === 401 || httpStatus === 403;
  // A received HTTP response must stay distinguishable from a lost write
  // response; review/recovery use that fact to decide whether to rejoin.
  const unconfirmed = options.unconfirmedWrite !== undefined && !typedCode.success && isIndeterminateWrite(error);
  throw Object.assign(workflowError(typedCode.success ? typedCode.data : accessDenied ? 'run_access_denied'
    : unconfirmed ? options.unconfirmedWrite! : 'storage_unavailable'),
    { cause: error }, response === undefined ? {} : { response }, typeof status === 'number' ? { status } : {});
}

type WorkflowRepositoryRunSourceV1 = Readonly<{
  get: (workflow: string) => Promise<WorkflowRepositoryDefinitionGetResultV1>;
  captureTrust?: () => Promise<WorkflowRepositoryTrustSnapshotV1>;
}>;

/** Agents the Run's computer lacks and its host may install. A start reviews without them and installs once it is admitted. */
export type WorkflowMissingAgentsV1 = Readonly<{
  /** Why the start can't go on without an install; null when nothing is missing. */
  refusal: () => WorkflowTargetUnavailableDetailsV1 | null;
  /** Installs them and checks the computer again. Null when the Run can start. */
  install: (signal?: AbortSignal) => Promise<WorkflowTargetUnavailableDetailsV1 | null>;
}>;

export type WorkflowAccountRunActionDeps = Readonly<{
  readCombinedRunHost?: ReadCombinedRunHostV1;
  approveRepositoryReview?: (review: WorkflowRepositoryRunReviewCustodyV1, context: ActionExecutorContext) => Promise<void>;
  signWorkflowActionApproval?: (message: Uint8Array, signal?: AbortSignal) => Promise<string | null>;
  /** Private authenticated local ingress; never derived from Action input or Run ownership. */
  resolveLocalAuthenticatedStarter?: (context: ActionExecutorContext) => Promise<NonNullable<
    NonNullable<WorkflowAcceptedSnapshotV1['origin']>['authenticatedStarterV1']> | undefined>;
  /** Private host custody, settled before admission; never part of Action input or stored Run content. */
  workflowRequesterCustody?: Readonly<{
    retain: (input: Readonly<{ scopeId: string; machineId: string; automationId?: string; machineInstallationId?: string }>,
      options?: Readonly<{ signal?: AbortSignal;
        /** Present for a schedule. Read only for a computer that can't open the person's Library: it keeps this start. */
        readKeptWorkflow?: (computer: Readonly<{ accountId: string; installationId: string; installationXWingPublicKey: string }>,
          readSignIns: ReadKeptWorkflowSignInsV1,
          /** The key of a Session that is the person's own and runs on that computer, or `null` for every other. It is cleared here. */
          readSessionKey: (sessionId: string) => Promise<Uint8Array | null>) => Promise<KeptWorkflowStartV1>;
      }>) => Promise<void | (() => Promise<void>)>;
    /** Session birth supplies the already minted trigger identities before their rows are committed. */
    retainInitialTriggers?: (admissions: readonly SessionInitialTriggerAdmissionV1[]) => Promise<Readonly<{
      cleanupOnFailure: () => Promise<void>;
    }>>;
    /** The host defers retirement until already admitted Runs release this scope. */
    retire: (input: Readonly<{ scopeId: string; machineId: string; machineInstallationId?: string }>,
      options?: Readonly<{ signal?: AbortSignal }>) => Promise<void>;
  }>;
  acquireWorkflowPlacement?: ActionExecutorDeps['acquireWorkflowPlacement'];
  resolveAccountId: (signal?: AbortSignal) => Promise<string>;
  resolveSubjectServerId?: (signal?: AbortSignal) => Promise<string | null>;
  storage: Storage;
  definitions: DefinitionReader;
  /** What a contributed Action declares, read by the Machine that has the plugin. */
  listContributedActionDefinitions?: WorkflowTriggerActionsDependencies['listContributedActionDefinitions'];
  /** Whether this device knows that its Account or the Workflow's own sealed content shares the Workflow with this Team.
   * Without it, a start that names no Team opens for the person who started it. */
  isWorkflowSharedWithTeam?: (workflowId: string, teamId: string, signal?: AbortSignal) => Promise<boolean>;
  readPluginWorkflows?: WorkflowPluginSourceReaderV1;
  resolveEncryption: (signal?: AbortSignal) => Promise<WorkflowRunAccountEncryptionV1>;
  /** Server-admitted list sidecars need caller key material, never an exact Account cursor. */
  resolveReadEncryption?: (signal?: AbortSignal) => Promise<WorkflowRunReadEncryptionV1>;
  /** Read once for a new Run with origin reports; retries retain the accepted snapshot. */
  resolveRunReportPolicy?: (args: WorkflowActionExecuteArgs<'workflow.run.start'>) => Promise<FollowPolicyV1>;
  /** Canonical C3 authorized read supplies the immutable message sequence, never frontend input. */
  resolveDiscussionOrigin?: (input: Readonly<{
    origin: NonNullable<WorkflowActionExecuteArgs<'workflow.run.start'>['input']['origin']>;
    context: WorkflowActionExecuteArgs<'workflow.run.start'>['context'];
  }>) => Promise<WorkflowDiscussionOriginV1>;
  normalizeAbsolutePath: (directory: string) => string | null;
  resolveAgentStartContext?: ActionExecutorDeps['resolveAgentStartContext'];
  sessionList?: ActionExecutorDeps['sessionList'];
  sessionRead?: ActionExecutorDeps['sessionRead'];
  resolveServerProfileScopeId?: ActionExecutorDeps['resolveServerProfileScopeId'];
  inputTypeDeps?: Pick<ActionExecutorDeps, 'resolveInputType' | 'readInputTypeResource'>;
  resolveMaterializationContext?: (args: WorkflowActionExecuteArgs<'workflow.run.start'>, target: Readonly<{
    machineId: string;
    directory: string;
  }>, readAgentStartContext: () => ReturnType<typeof resolveActionAgentStartContextV1>) => Promise<
    Pick<Parameters<typeof materializeWorkflowAcceptedSnapshotV1>[0], 'roleSelection' | 'effects'> & Readonly<{ missingAgents?: WorkflowMissingAgentsV1 }>>;
  assertCurrent?: () => void;
  /** Resolve the exact requester checkout once, before repository source reads. */
  admitProjectWorkspace?: (input: Readonly<{
    projectTarget: WorkflowProjectTargetV1;
    /** The host made this directory for a start that named no folder. */
    withoutFolder?: boolean;
    executionTargetKind: WorkflowAcceptedSnapshotV1['executionTarget']['kind'];
    accountId: string;
    signal?: AbortSignal;
  }>) => Promise<Readonly<{
    ok: true;
    openRepository?: (ingress?: WorkflowIngressContextV1) => Promise<WorkflowRepositoryRunSourceV1>;
    prepareWorkspace: (definition: WorkflowDefinitionV1) => Promise<WorkflowAcceptedWorkspaceTargetPreparation>;
  }> | Extract<WorkflowAcceptedWorkspaceTargetPreparation, { ok: false }>>;
  prepareWorkspace?: (input: Readonly<{ projectTarget: NonNullable<WorkflowMachineTarget['project']>; definition: WorkflowDefinitionV1 }>) =>
    Promise<WorkflowAcceptedWorkspaceTargetPreparation>;
  restoreWorkspace?: (workspace: NonNullable<WorkflowProgressEnvelopeV1['workspace']>, accepted?: Readonly<{
    workspaceTarget: WorkflowAcceptedSnapshotV1['workspaceTarget'];
    executionTargetKind: WorkflowAcceptedSnapshotV1['executionTarget']['kind'];
    accountId: string;
    signal?: AbortSignal;
  }>) => Promise<
    Readonly<{ ok: true }> | Readonly<{ ok: false; code: 'workflow_workspace_restore_unavailable' | 'workflow_workspace_restore_failed' }>>;
  observeRecovery?: (input: WorkflowInvocationRecoveryObservationInput) => Promise<WorkflowInvocationRecoveryEvidence>;
  reattachInvocation?: (input: WorkflowInvocationRecoveryObservationInput) => Promise<void>;
  doesImmediateEligibleStepTargetSession?: (input: Readonly<{
    definition: WorkflowDefinitionV1;
    checkpoint: WorkflowCheckpoint | null;
    executionTarget: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['executionTarget'];
    materializedLeaves: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['materializedLeaves'];
    inputs: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse>['inputs'];
    sessionId: string;
  }>) => boolean;
  isAcceptedAuthorizationCurrent?: WorkflowAcceptedAuthorizationCurrentness;
  randomBytes: (length: number) => Uint8Array;
}>;

function hasDurableWorkflowApprovalInput(step: WorkflowApprovedOperationV1['steps'][number],
  materializedLeaves: Readonly<WorkflowAcceptedSnapshotV1['materializedLeaves']> = [],
  admittedStep: WorkflowApprovedOperationV1['steps'][number] = step): boolean {
  // Structured Event operands retain literals as well as references. They
  // belong to the same confidential-value scan as the fixed operands.
  const boundInput = step.binding?.kind === 'trigger_event'
    ? Object.fromEntries(Object.entries(step.binding.references).map(([field, binding]) =>
      [field, bindWorkflowActionFieldV1(binding, { inputs: {} }, field, 'definition')])) : undefined;
  const actionId = ActionIdSchema.safeParse(step.actionId);
  if (!actionId.success || actionId.data === 'action.invoke') {
    const envelope = actionId.success ? getActionSpec('action.invoke').inputSchema.safeParse(step.input) : null;
    if (envelope && (!envelope.success || !sameStrictJsonValue(envelope.data, step.input))) return false;
    const target = envelope?.success ? envelope.data.action : parseQualifiedPluginActionId(step.actionId);
    if (!target) return false;
    const admittedEnvelope = admittedStep.actionId === 'action.invoke'
      ? getActionSpec('action.invoke').inputSchema.safeParse(admittedStep.input) : null;
    if (admittedEnvelope && !admittedEnvelope.success) return false;
    const admittedInput = admittedEnvelope?.success ? admittedEnvelope.data.input ?? null : admittedStep.input;
    const references = admittedStep.binding && admittedStep.binding.kind !== 'deployment_sha' ? admittedStep.binding.references : undefined;
    const leaves = materializedLeaves.filter(leaf => {
      if (leaf.kind !== 'action' || leaf.actionId !== formatQualifiedPluginActionId(target)
        || leaf.actionInput === undefined) return false;
      const frozenInput = references
        ? Object.fromEntries(Object.entries(leaf.actionInput).filter(([field]) => !Object.hasOwn(references, field)))
        : leaf.actionInput;
      return sameStrictJsonValue(frozenInput, admittedInput);
    });
    if (leaves.length === 0) return false;
    const input = envelope?.success ? envelope.data.input ?? null : step.input;
    // Exact operands select their admitted occurrence. If indistinguishable
    // occurrences disagree, none may borrow a less confidential declaration.
    return leaves.every(leaf => {
      const contract = leaf.actionContract;
      // Older frozen schemas do not establish confidential operands.
      if (!contract || contract.secretInputPaths === undefined) return false;
      const schema = PluginJsonSchemaV2Schema.safeParse(contract.inputSchema);
      if (!schema.success || !step.binding
        && !validateExecutionRunProfileResult(input, { kind: 'json', schema: schema.data }).ok) return false;
      const projection = projectTargetActionApprovalInput(boundInput ? { ...readRecord(input), ...boundInput } : input, contract.secretInputPaths);
      return projection !== null && projection.confidentialPaths.length === 0;
    });
  }
  const spec = getActionSpec(actionId.data);
  if (spec.approvalInputCustody === 'live_only') return false;
  // Deferred operands cannot satisfy the concrete Action schema yet. The Run
  // owner resolves them before ordinary preparation validates the full input.
  if (step.binding?.kind === 'deployment_sha' || step.binding?.kind === 'trigger_event') {
    // The canonical binding schema retains fixed operands while the Run
    // supplies its admitted deployment or Event values.
    if (!WorkflowApprovedOperationStepV1Schema.safeParse(step).success || hasUnresolvedWorkflowValueV1(step.input)) return false;
  } else if (step.binding?.kind !== 'producer_result') {
    const parsed = spec.inputSchema.safeParse(step.input);
    if (!parsed.success || !sameStrictJsonValue(parsed.data, step.input)) return false;
  }
  const projection = projectTargetActionApprovalInput(boundInput ? { ...step.input, ...boundInput } : step.input,
    (spec.inputHints?.fields ?? []).filter(field => field.widget === 'secret').map(field => field.path));
  return projection !== null && projection.confidentialPaths.length === 0;
}

/** Captured native Account custody, supplied by the host and never Action JSON. */
export type WorkflowApprovedOperationNativeAccountV1 = Readonly<{
  accountId: string;
  serverId: string;
  isCurrent: () => Promise<boolean>;
}>;

/** The person who approved this Action, or the reviewed Action whose child it is. */
function readApprovingAccountId(context: ActionExecutorContext,
  parent: Readonly<{ actionId: ActionId; input: unknown }>,
  nativeAccount?: WorkflowApprovedOperationNativeAccountV1): string | null {
  const proof = context.presentUserApproval;
  if (proof && context.approvedActionReplay && context.approvedActionReplay.artifactId === proof.artifactId
    && proof.actionId === parent.actionId && proof.requestId === context.actionRequestId
    && proof.inputDigest === computeActionInputApprovalDigestV1(parent.actionId, parent.input)
    && proof.decidingAccountId) return proof.decidingAccountId;
  const child = readHostReviewedChildOperationV1(context, parent.actionId, parent.input);
  if (!child || !isHostAdmittedReviewedChildPolicyV1(child, parent.actionId, parent.input)) return null;
  // The issuer admits the exact child; durable authoring retains the person
  // who reviewed its original parent, not a fabricated child decision.
  if (proof?.decidingAccountId && proof.decidingAccountId === context.runtimeAccountId
    && (!nativeAccount || nativeAccount.accountId === proof.decidingAccountId && nativeAccount.serverId === context.serverId)
    && proof.actionId === child.parent.actionId
    && proof.inputDigest === computeActionInputApprovalDigestV1(proof.actionId, child.parent.input)) return proof.decidingAccountId;
  // A token's yes covers its own setup only, never what a step of it would save as the person's.
  return child.approvedBy && child.approvedBy.tokenId === undefined && child.approvedBy.accountId === context.runtimeAccountId
    && child.approvedRequestId !== undefined && child.approvedRequestId === context.actionRequestId ? child.approvedBy.accountId : null;
}

/** One person-consent producer for the Run, saved trigger and API token. */
export async function prepareWorkflowApprovedOperation(params: Readonly<{
  parent: Readonly<{ actionId: ActionId; input: WorkflowApprovedOperationV1['parent']['input'] }>;
  steps: readonly WorkflowApprovedOperationV1['steps'][number][];
  context: ActionExecutorContext;
  nativeAccount?: WorkflowApprovedOperationNativeAccountV1;
  /** The Run materializer's admitted declarations, never authored Action JSON. */
  materializedLeaves?: Readonly<WorkflowAcceptedSnapshotV1['materializedLeaves']>;
}>): Promise<WorkflowApprovedOperationV1> {
  const { context, parent } = params;
  let accountId = readApprovingAccountId(context, parent, params.nativeAccount);
  let tokenId: string | undefined;
  if (!accountId) {
    const authorization = context.externalActionExecutionAuthorization;
    const binding = authorization?.binding;
    const requesterAccountId = binding ? readAuthenticatedActionRequesterAccountIdV1(binding) : null;
    const projection = authorization?.requesterAccountProjection;
    const directParent = context.authority === 'present_user' && context.actionCaller?.kind === 'host'
      && (context.surface === 'ui' || context.surface === 'cli' || context.surface === 'voice')
      && !context.sessionInputSource && !context.causalPermissionAuthority && !context.rpcSessionAuthorization
      && binding?.actionId === parent.actionId && binding.requestId === context.actionRequestId
      && !binding.sessionActionOrigin && !binding.workflowActionOrigin;
    const backupSetup = !directParent
      ? readHostAdmittedBackupReceiverSetupApplyV1({ context, actionId: parent.actionId, input: parent.input })
      : null;
    const admittedBackupReceiverSetup = backupSetup !== null
      && params.steps.length === 1
      && params.steps.every(step => step.actionId === backupSetup.child.actionId && step.binding === undefined
        && sameStrictJsonValue(step.input, parent.input));
    if ((directParent || admittedBackupReceiverSetup)
      && requesterAccountId && projection?.accountId === requesterAccountId && await projection.isCurrent()) {
      accountId = requesterAccountId;
    }
    // A token that names the setup of a computer is its person's yes for that setup, whose steps are the same Action for one
    // computer each. What the token may set up was checked with the call. A trigger or Workflow it saves or starts keeps asking.
    const token = context.externalActionCredential;
    if (!accountId && token && parent.actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
      && params.steps.every(step => step.actionId === parent.actionId && step.binding === undefined)
      && readPersonsYesV1(context, parent.actionId, parent.input) === 'named_token'
      && binding?.accountId === token.accountId && projection?.accountId === token.accountId && await projection.isCurrent()) {
      accountId = token.accountId;
      tokenId = token.credentialId;
    }
  }
  const nativeAccount = params.nativeAccount;
  const savedBy = artifactSavedByFromActionContextV1(context);
  const triggerConsent = readRecord(parent.input.triggerConsent);
  const actorConsentDecision = parent.actionId === 'approval.request.decide' && parent.input.decision === 'approve'
    && triggerConsent.decision === 'allow';
  if (!accountId && nativeAccount
    && (parent.actionId === 'workflow.trigger.add' || parent.actionId === 'workflow.trigger.update'
      || parent.actionId === 'account.apiTokens.create' || parent.actionId === 'account.apiTokens.update' || actorConsentDecision)
    && isPresentUserHostInvocation(context)
    && typeof context.actionRequestId === 'string' && context.actionRequestId.length > 0
    && !context.sessionInputSource && !context.causalPermissionAuthority
    && !context.presentUserApproval && !context.approvedActionReplay
    && savedBy?.kind === 'person' && savedBy.accountId === nativeAccount.accountId
    && context.runtimeAccountId === nativeAccount.accountId && context.serverId === nativeAccount.serverId
    && await nativeAccount.isCurrent()) accountId = nativeAccount.accountId;
  if (!accountId || !hasDurableWorkflowApprovalInput(parent)
    || params.steps.some(step => !hasDurableWorkflowApprovalInput(step, params.materializedLeaves))) {
    throw workflowError('approval_required');
  }
  return structuredClone(WorkflowApprovedOperationV1Schema.parse({
    parent, approvedBy: { accountId, ...(tokenId ? { tokenId } : {}) }, steps: params.steps,
  }));
}

/** Bind already-owned persisted consent to its admitted concrete effect. */
export function bindWorkflowApprovedOperationSteps(params: Readonly<{
  operation: WorkflowApprovedOperationV1;
  steps: readonly WorkflowApprovedOperationV1['steps'][number][];
  materializedLeaves?: WorkflowAcceptedSnapshotV1['materializedLeaves'];
}>): WorkflowApprovedOperationV1 {
  const operation = WorkflowApprovedOperationV1Schema.parse(params.operation);
  if (params.steps.some(step => {
    const native = ActionIdSchema.safeParse(step.actionId);
    if (native.success && native.data !== 'action.invoke') return !hasDurableWorkflowApprovalInput(step);
    // Preparation may add defaults or resolve producer operands. Select the
    // original reviewed fixed operands before reading their frozen declaration.
    const admitted = operation.steps.filter(candidate => candidate.actionId === step.actionId
      && Object.entries(candidate.input).every(([field, value]) => sameStrictJsonValue(value, step.input[field])));
    return admitted.length === 0 || admitted.some(candidate =>
      !hasDurableWorkflowApprovalInput(step, params.materializedLeaves, candidate));
  })) throw workflowError('approval_required');
  return structuredClone(WorkflowApprovedOperationV1Schema.parse({ ...operation, steps: params.steps }));
}

/** Exact parent consent sealed by the existing Run owner, never frozen policy. */
export async function prepareWorkflowApprovedOperationSnapshot(params: Readonly<{
  snapshot: WorkflowAcceptedSnapshotV1;
  parent: Readonly<{ actionId: ActionId; input: WorkflowApprovedOperationV1['parent']['input'] }>;
  steps: readonly WorkflowApprovedOperationV1['steps'][number][];
  context: ActionExecutorContext;
  nativeAccount?: WorkflowApprovedOperationNativeAccountV1;
}>): Promise<WorkflowAcceptedSnapshotV1> {
  return { ...params.snapshot, approvedOperation: await prepareWorkflowApprovedOperation({ ...params,
    materializedLeaves: params.snapshot.materializedLeaves }) };
}

/** Preserve the materializer's fixed operands and the authored references it cannot resolve yet. */
function readWorkflowApprovedOperationSteps(snapshot: WorkflowAcceptedSnapshotV1): WorkflowApprovedOperationV1['steps'] {
  return readWorkflowApprovedOperationLeaves(snapshot).map(({ step }) => step);
}

function readWorkflowApprovedOperationLeaves(snapshot: Pick<WorkflowAcceptedSnapshotV1, 'definition' | 'frozenChildren'> & {
  materializedLeaves: readonly WorkflowAcceptedSnapshotV1['materializedLeaves'][number][];
}): {
  leaf: WorkflowAcceptedSnapshotV1['materializedLeaves'][number];
  step: WorkflowApprovedOperationV1['steps'][number];
}[] {
  const sources = new Map<string, WorkflowDefinitionV1>([['$root', snapshot.definition], ...Object.entries(snapshot.frozenChildren)]);
  const blocksBySource = new Map([...sources].map(([sourceKey, definition]) =>
    [sourceKey, new Map(walkWorkflowBlocks(workflowDefinitionInvocationBlocksV1(definition)).map(block => [block.id, block]))]));
  return snapshot.materializedLeaves.flatMap(leaf => {
    if (leaf.kind !== 'action' || !leaf.actionId || leaf.actionInput === undefined) return [];
    const concrete = { actionId: leaf.actionId, input: leaf.actionInput };
    const authored = blocksBySource.get(leaf.sourceKey)?.get(leaf.blockId);
    const deferred = authored?.kind === 'action' ? projectWorkflowProducerResultApprovalStep(authored, concrete) : undefined;
    return [{ leaf, step: deferred ?? concrete }];
  });
}

/** One Account run owner; hosts supply concrete storage, authority and machine effects. */
/** Host-only composition at the Run owner; never an Action input or consent carrier. */
export type WorkflowCombinedRunStartV1 = Readonly<{
  parent: Readonly<{ actionId: 'machines.setup.apply'; input: MachineSetupApplyInputV1 }
    | { actionId: 'machines.setup.updates.rollout'; input: MachineSetupUpdatesRolloutInputV1 }>;
  start: WorkflowActionExecuteArgs<'workflow.run.start'>['input'];
  context: ActionExecutorContext;
  orchestrationTarget: WorkflowProjectTargetV1;
}>;

export type ReadCombinedRunHostV1 = () => Promise<Readonly<{
  machineId: string;
  installationId: string;
  orchestrationDirectory: string;
}> | null>;

function combinedRunPlacementMismatch() {
  return workflowError('target_unavailable', { code: 'target_unavailable', reason: 'target_binding_mismatch' });
}

/** Resolve placement from the exact admitted Setup child or the ordinary root scope. */
export async function resolveWorkflowCombinedRunPlacementV1(
  request: WorkflowCombinedRunStartV1,
  runId: string | undefined,
  readHost: ReadCombinedRunHostV1 | undefined,
  normalizeAbsolutePath: WorkflowAccountRunActionDeps['normalizeAbsolutePath'],
): Promise<Readonly<{ project: WorkflowProjectTargetV1; receiverRunId?: string }>> {
  const { parent, context, orchestrationTarget } = request;
  const child = readHostAdmittedReviewedChildV1(context);
  const receiving = readHostReviewedChildReceivingAdmissionV1(context);
  const setup = BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply;
  if (!receiving && child?.role !== setup.role) return { project: orchestrationTarget };
  const binding = context.externalActionExecutionAuthorization?.binding;
  if (!child || !receiving || parent.actionId !== setup.action || child.actionId !== setup.action || child.role !== setup.role
    || !binding?.environmentId || child.environmentId !== binding.environmentId
    || !sameStrictJsonValue(child.input, parent.input) || parent.input.machineId !== receiving.machineId) {
    throw combinedRunPlacementMismatch();
  }
  const receiverRunId = deriveBackupReceiverSetupRunIdV1(binding, child);
  if (!receiverRunId || runId !== receiverRunId || request.start.runId !== receiverRunId) throw combinedRunPlacementMismatch();
  const host = await readHost?.();
  if (!host || receiving.machineId !== host.machineId || receiving.installationId !== host.installationId
    || orchestrationTarget.machineId !== host.machineId || orchestrationTarget.workspaceRefId !== undefined
    || orchestrationTarget.sessionPlacement !== undefined) throw combinedRunPlacementMismatch();
  const directory = normalizeAbsolutePath(host.orchestrationDirectory);
  if (!directory || directory !== normalizeAbsolutePath(orchestrationTarget.directory)) throw combinedRunPlacementMismatch();
  return { project: { machineId: host.machineId, directory }, receiverRunId };
}

/** Nested definitions own their local block ids. Branch scope preserves the authored lane. */
function authoredStepContext(
  { definition: root, frozenChildren }: WorkflowRunAcceptedContentV1,
  path: WorkflowProgressEnvelopeV1['invocationPath'],
) {
  let definition: WorkflowDefinitionV1 | undefined = root;
  let laneLabel: string | undefined;
  for (const scope of path.scope) {
    if (!definition) break;
    const block: WorkflowBlock | undefined = walkWorkflowBlocks(definition.blocks).find(block => block.id === scope.blockId);
    if (scope.kind === 'workflow') {
      definition = block?.kind === 'workflow' ? frozenChildren[block.workflowRef] : undefined;
    } else if (scope.kind === 'branch' && block?.kind === 'parallel') {
      laneLabel = block.branches.find(branch => branch.id === scope.branchId)?.name?.trim() || laneLabel;
    }
  }
  return { definition, laneLabel, block: definition ? walkWorkflowBlocks(definition.blocks).find(block => block.id === path.blockId) : undefined };
}

/** `authoredStepContext`'s answer from a display summary's step names (same keys as its writer). */
function summarizedStepContext(stepNames: WorkflowRunDisplaySummaryV1['stepNames'], path: WorkflowProgressEnvelopeV1['invocationPath']):
  Readonly<{ laneLabel?: string; block?: Readonly<{ kind: string; name?: string }> }> {
  const chain: string[] = [];
  let laneLabel: string | undefined;
  for (const scope of path.scope) {
    if (scope.kind === 'workflow') chain.push(scope.blockId);
    else if (scope.kind === 'branch') laneLabel = stepNames?.lanes[workflowRunStepNameKeyV1(chain, scope.blockId, scope.branchId)] || laneLabel;
  }
  return { ...(laneLabel ? { laneLabel } : {}), block: stepNames?.steps[workflowRunStepNameKeyV1(chain, path.blockId)] };
}

function projectHeldStep(
  raw: unknown,
  runId: string,
  accountId: string,
  enc: WorkflowRunEncryptionV1,
  resolveContext: (path: WorkflowProgressEnvelopeV1['invocationPath']) => ReturnType<typeof summarizedStepContext>,
): NonNullable<WorkflowRunSummaryV1['heldStep']> | null {
  for (const candidate of Array.isArray(raw) ? raw : [raw]) {
    const held = openHeldStep(candidate, runId, accountId, enc, resolveContext);
    if (held) return held;
  }
  return null;
}

function openHeldStep(
  raw: unknown,
  runId: string,
  accountId: string,
  enc: WorkflowRunEncryptionV1,
  resolveContext: (path: WorkflowProgressEnvelopeV1['invocationPath']) => ReturnType<typeof summarizedStepContext>,
): NonNullable<WorkflowRunSummaryV1['heldStep']> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const fact = record(raw);
  const parsed = WorkflowRunInvocationIndexV1Schema.safeParse(fact.index);
  if (!parsed.success || parsed.data.runId !== runId
    || (parsed.data.lifecycle !== 'waiting_for_review' && parsed.data.lifecycle !== 'waiting_for_approval')) return null;
  const index = parsed.data;
  const progress = openWorkflowProgressStoredEnvelopeV1({ ...openMode(enc),
    binding: { v: 1, purpose: 'invocation_progress', accountId, runId,
      recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
      memberOrdinal: index.memberOrdinal, attempt: index.attempt },
    envelope: typeof fact.contentEnvelope === 'string' ? parseWorkflowStoredContentEnvelopeV1(fact.contentEnvelope) : null });
  if (progress.kind !== 'available') return null;
  if (isWorkflowAdmissionReviewInvocationV1(index)) {
    const facts = WorkflowPrAdmissionReviewFactsV1Schema.safeParse(progress.content.input);
    return facts.success ? { invocationId: index.id, label: `Approve pull request #${facts.data.number}` } : null;
  }
  const execution = progress.content.execution;
  const permissionSessionId = index.lifecycle === 'waiting_for_approval'
    && progress.content.sessionPermissionPending === true && execution?.kind === 'session' ? execution.sessionId : null;
  if (index.lifecycle === 'waiting_for_approval' && permissionSessionId === null) return null;
  const authored = resolveContext(progress.content.invocationPath);
  const label = (authored.block?.kind === progress.content.blockKind ? authored.block.name?.trim() : undefined)
    || progress.content.blockKind;
  const step = { invocationId: index.id, label, ...(authored.laneLabel ? { laneLabel: authored.laneLabel } : {}) };
  return permissionSessionId === null ? step : { ...step, kind: 'child_session_permission', sessionId: permissionSessionId };
}

export function createWorkflowAccountRunActionOwner(deps: WorkflowAccountRunActionDeps): WorkflowRunActionOwner & Readonly<{
  waitAutomaticCheck: ActionAutomationWaitV1;
  cancelAutomaticCheck: ActionAutomationCancelV1;
  prepareStartApproval: (args: WorkflowActionExecuteArgs<'workflow.run.start'>, presentationDeps: Pick<ActionExecutorDeps, 'homeDomainAction'>,
    ingressContext?: WorkflowIngressContextV1) => Promise<HostReviewedChildrenPreparationV1>;
  startCombined: (request: WorkflowCombinedRunStartV1, ingressContext?: WorkflowIngressContextV1) => ReturnType<WorkflowRunActionOwner['execute']>;
  waitCombined: (request: WorkflowCombinedRunStartV1, ingressContext?: WorkflowIngressContextV1,
    runId?: string) => Promise<ReturnType<typeof WorkflowRunWaitSnapshotV1Schema.parse>>;
  readCombinedInvocations: (request: WorkflowCombinedRunStartV1, args: WorkflowActionExecuteArgs<'workflow.run.invocations.list'>,
    ingressContext?: WorkflowIngressContextV1) => ReturnType<WorkflowRunActionOwner['execute']>;
}> {
  const isSameHome = (context: RunArgs['context'], serverId: string) =>
    areServerProfileIdentifiersEquivalent(context.serverId, serverId, identifier =>
      context.serverIdentityId && (identifier === context.serverId || identifier === context.serverIdentityId)
        ? context.serverIdentityId : deps.resolveServerProfileScopeId?.(identifier));
  const readSubjectIndex = async (entry: TriageEntryRefV1 | undefined, context: ActionExecutorContext) => {
    if (!entry) return undefined;
    const serverId = context.externalActionExecutionAuthorization?.binding.serverIdentityId
      ?? context.serverIdentityId ?? await deps.resolveSubjectServerId?.(context.signal);
    if (!serverId) throw workflowError('source_unavailable');
    return projectTriageEntryAutomationSubjectV1(serverId, entry);
  };
  const storage = deps.storage;
  const prepareWorkspace = deps.prepareWorkspace;
  const restoreWorkspace = deps.restoreWorkspace;
  deps = {
    ...deps,
    storage: {
      ...storage,
      execute: async (operation, options) => {
        deps.assertCurrent?.();
        let result: unknown;
        try {
          result = await storage.execute(operation, options);
        } catch (error) {
          // Exact Run reads own their not-found projection; all other transport
          // failures are classified here before any private content is opened.
          if (isNotFound(error)) throw error;
          translateStorageError(error, operation.operation === 'admit' ? { unconfirmedWrite: 'workflow_outcome_unresolved' } : {});
        }
        deps.assertCurrent?.();
        return result;
      },
    },
    ...(prepareWorkspace ? { prepareWorkspace: async (input) => {
      deps.assertCurrent?.();
      const result = await prepareWorkspace(input);
      deps.assertCurrent?.();
      return result;
    } } : {}),
    ...(restoreWorkspace ? { restoreWorkspace: async (input, accepted) => {
      deps.assertCurrent?.();
      const result = await (accepted ? restoreWorkspace(input, accepted) : restoreWorkspace(input));
      deps.assertCurrent?.();
      return result;
    } } : {}),
  };
  const encryption = async (signal?: AbortSignal) => await deps.resolveEncryption(signal);
  const readEncryption = deps.resolveReadEncryption ?? encryption;
  const rethrowPreExecutionFailure = async (error: unknown, runId: string, signal?: AbortSignal) => {
    if (!error || typeof error !== 'object' || !('response' in error)) return;
    const response = error.response;
    if (!response || typeof response !== 'object' || !('status' in response) || response.status !== 422
      || !('data' in response) || !response.data || typeof response.data !== 'object' || Array.isArray(response.data)) return;
    const data = record(response.data);
    if (!isAutomationRunPreExecutionFailureDetailCodeV1(data.error)) return;
    const failure = AutomationRunPreExecutionFailureV1Schema.safeParse(data.preExecutionFailure);
    if (!failure.success || failure.data.envelope === null) return;
    const envelope = parseAutomationRunFailureDetailStoredEnvelopeV1(failure.data.envelope);
    if (envelope === null) return;
    const enc = await readEncryption(signal).catch(() => {
      signal?.throwIfAborted();
      return null;
    });
    if (enc === null) return;
    const opened = openAutomationRunFailureDetailStoredEnvelopeV1({ mode: enc.witness.mode, envelope,
      ...('material' in enc ? { material: enc.material.material } : {}) });
    if (opened.kind !== 'available' || opened.correspondence.runId !== runId
      || opened.correspondence.automationId !== failure.data.automationId
      || opened.failureCause?.errorCode !== data.error) return;
    const failureCause = opened.failureCause;
    if (data.error === 'invalid_input') {
      if (!('workflowInputReason' in failureCause) || failureCause.workflowInputReason === undefined) return;
      throw createActionExecuteFailureError({ ok: false, errorCode: data.error, error: data.error, failureCause });
    }
    if (!('diagnostic' in failureCause) || failureCause.diagnostic === undefined) return;
    throw createActionExecuteFailureError({ ok: false, errorCode: data.error, error: data.error,
      details: { code: data.error, ...failureCause.diagnostic }, failureCause });
  };
  const getSnapshot = async (
    runId: string,
    signal?: AbortSignal,
    publisherMachineId?: string,
    options?: Readonly<{ includeUsage?: boolean }>,
  ) => {
    try {
      return parseSnapshot(await deps.storage.execute(
        { operation: 'get', runId, ...(options?.includeUsage ? { includeUsage: true } : {}) },
        { ...(signal ? { signal } : {}), ...(publisherMachineId ? { publisherMachineId } : {}) },
      ));
    } catch (error) {
      if (isNotFound(error)) throw workflowError('run_not_found');
      await rethrowPreExecutionFailure(error, runId, signal);
      translateStorageError(error);
    }
  };
  const resolveCensusHome = async (
    census: WorkflowRunRecipientCensusResponseV1 | undefined,
    signal?: AbortSignal,
    readSubjectServerId?: () => Promise<string | undefined>,
  ) =>
    census?.recipients.some(recipient => recipient.recipientAccountId !== census.ownerAccountId
      && recipient.signedXWingRecipient)
      ? await (readSubjectServerId ? readSubjectServerId() : deps.resolveSubjectServerId?.(signal)) ?? undefined
      : undefined;
  const prepareRunRecipients = async (
    runId: string,
    enc: WorkflowRunEncryptionV1,
    census: WorkflowRunRecipientCensusResponseV1,
    readSealedTeamId: () => string | undefined | Promise<string | undefined>,
    signal?: AbortSignal,
    readSubjectServerId?: () => Promise<string | undefined>,
  ) =>
    await runWorkflowRecipientKeyPreparationV1({ runId, runCrypto: enc.runCrypto, readSealedTeamId,
      readActor: async () => ({ accountId: await deps.resolveAccountId(signal), readXWingPublicKey: async () => {
        const current = await readEncryption(signal);
        const contentRoot = 'material' in current ? current.material?.material.contentRoot : undefined;
        return contentRoot ? await deriveAccountXWingDraft11PublicKey(contentRoot) : null;
      } }),
      openedDataEncryptionKey: census.callerDataEncryptionKey, randomBytes: deps.randomBytes,
      homeId: await resolveCensusHome(census, signal, readSubjectServerId),
      // The authorized snapshot/page already carries this census. Re-reading it
      // serially for every row gates the whole list on N redundant round trips.
      // The commit rechecks live access, the owner key and recipient bindings.
      readCensus: async () => census,
      commit: async input => WorkflowRunRecipientKeyEnvelopeCommitResponseV1Schema.parse(await deps.storage.execute({ operation: 'run-key.commit', ...input }, signal ? { signal } : {})),
      ...(signal ? { signal } : {}),
    });
  /** For reads that carry a Run's key but not its accepted content. Only this key opens it, never a second answer's. */
  const readSealedTeamId = async (runId: string, enc: WorkflowRunEncryptionV1, accountId: string, signal?: AbortSignal) =>
    openWorkflowRunSealedTeamIdV1({ runCrypto: enc.runCrypto, accountId, runId,
      acceptedEnvelope: (await getSnapshot(runId, signal)).acceptedEnvelope });
  const readAcceptedContent = async (
    runId: string,
    signal?: AbortSignal,
    publisherMachineId?: string,
    suppliedSnapshot?: ReturnType<typeof parseSnapshot>,
    options?: Readonly<{ includeUsage?: boolean; projectionOnly?: true; accountMadeOnly?: true; readReplaySource?: true }>,
  ) => {
    const snapshot = suppliedSnapshot ?? await getSnapshot(runId, signal, publisherMachineId, options);
    const accountId = snapshot.keyCensus.ownerAccountId;
    const resolveCallerEncryption = options?.projectionOnly ? readEncryption : encryption;
    const resolved = await resolveWorkflowRunDataKeyV1({ encryption: await resolveCallerEncryption(signal), census: snapshot.keyCensus,
      ...(options?.accountMadeOnly ? { accountMadeOnly: true } : {}),
      ...(options?.readReplaySource ? { readReplaySource: true } : {}) });
    if (resolved.kind !== 'available') throw workflowError(resolved.reason);
    const enc = resolved.encryption;
    return { accountId, enc, snapshot, accepted: readStoredAcceptedContent(runId, snapshot, enc) };
  };
  const readAccepted = async (...args: Parameters<typeof readAcceptedContent>) => {
    const { accepted, ...opened } = await readAcceptedContent(...args);
    if (accepted.machineId === null) throw workflowError('target_unavailable');
    return { ...opened, accepted };
  };
  const openAccepted: typeof readAccepted = async (...args) => {
    const opened = await readAccepted(...args);
    await prepareRunRecipients(args[0], opened.enc, opened.snapshot.keyCensus, () => opened.accepted.visibleTeamId, args[1]);
    return opened;
  };

  // Read the worker's current root facts. Neither list nor detail recounts invocations or infers a wait.
  const openRootProgress = (runId: string, raw: unknown, enc: WorkflowRunEncryptionV1 | undefined, accountId: string) => {
    // A storage read may omit the root observation. Omission does
    // not revoke an already-opened count; an observed invalid/unreadable root
    // below still explicitly projects null and fails closed.
    if (raw === undefined || raw === null) return {
      stepProgress: undefined, stepProgressCurrentness: undefined, resultProvenance: undefined, startWaitReason: undefined, observedAgentTurns: undefined,
    };
    const root = record(raw ?? {});
    const parsed = WorkflowRunInvocationIndexV1Schema.safeParse(root.index);
    let stepProgress: WorkflowRunSummaryV1['stepProgress'] = null;
    let stepProgressCurrentness: WorkflowRunSummaryV1['stepProgressCurrentness'] = null;
    let resultProvenance: WorkflowProgressEnvelopeV1['resultProvenance'];
    let startWaitReason: WorkflowRunSummaryV1['startWaitReason'] = null;
    let observedAgentTurns: WorkflowRunSummaryV1['observedAgentTurns'];
    if (parsed.success) {
      const index = parsed.data;
      if (index.runId === runId && index.parentRecordId === null && index.sequence === '0'
        && index.memberOrdinal === '0' && index.attempt === '0') {
        stepProgressCurrentness = { recordId: index.id, attempt: index.attempt, contentRevision: index.contentRevision };
        if (!enc) return { stepProgress, stepProgressCurrentness, resultProvenance, startWaitReason, observedAgentTurns };
        const opened = openWorkflowProgressSnapshotV1({ ...openMode(enc),
          destinationEnvelopes: root.destinationEnvelopes,
          binding: { v: 1, purpose: 'invocation_progress', accountId, runId, recordId: index.id,
            sequence: index.sequence, parentRecordId: index.parentRecordId, memberOrdinal: index.memberOrdinal, attempt: index.attempt },
          envelope: typeof root.contentEnvelope === 'string' ? parseWorkflowStoredContentEnvelopeV1(root.contentEnvelope) : null });
        if (opened.kind === 'bindingMismatch' || opened.kind === 'modeMismatch'
          || (opened.kind === 'available' && opened.content.blockKind !== 'root')) stepProgressCurrentness = null;
        else if (opened.kind === 'available') {
          stepProgress = opened.content.stepProgress ?? null;
          resultProvenance = opened.content.resultProvenance;
          observedAgentTurns = opened.content.observedAgentTurns;
          if (index.lifecycle === 'running' && opened.content.reason?.code === WORKFLOW_RUN_MACHINE_START_CAPACITY_WAIT_V1) {
            startWaitReason = WORKFLOW_RUN_MACHINE_START_CAPACITY_WAIT_V1;
          }
        }
      }
    }
    return { stepProgress, stepProgressCurrentness, resultProvenance, startWaitReason, observedAgentTurns };
  };

  const assertWaitDoesNotOccupyTargetConversation = async (
    args: WorkflowActionExecuteArgs<'workflow.run.wait'>,
    preopened?: Awaited<ReturnType<typeof openAccepted>>,
    preopenedSnapshot?: ReturnType<typeof parseSnapshot>,
  ): Promise<Readonly<{ afterRevision: number | undefined; runRevision: number }> | undefined> => {
    const sessionId = args.context.defaultSessionId ?? undefined;
    if (!sessionId || (args.context.surface !== 'agent' && args.context.surface !== 'mcp')) return undefined;
    const opened = preopened ?? await openAccepted(args.input.runId, args.context.signal, undefined, preopenedSnapshot);
    const { enc, accountId } = opened;
    let cursor: string | undefined;
    do {
      const page = record(await deps.storage.execute({
        operation: 'invocations.list', runId: args.input.runId,
        lifecycles: ['pending', 'waiting_for_capacity', 'admitting', 'running', 'waiting_for_approval', 'needs_attention', 'cancel_requested'],
        progressEnvelopes: true,
        ...(cursor ? { cursor } : {}),
        pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
      }, args.context.signal ? { signal: args.context.signal } : {}));
      const rawInvocations = Array.isArray(page.invocations) ? page.invocations : [];
      const envelopes = rawInvocations.length > 0 ? record(page.progressEnvelopesByInvocationId) : {};
      for (const raw of rawInvocations) {
        const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
        const progress = openProgress(args.input.runId, index, envelopes[index.id], { accountId, enc });
        if (progress.execution?.kind === 'session' && progress.execution.sessionId === sessionId) {
          throw workflowError('workflow_wait_self_dependency', { runId: args.input.runId });
        }
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);
    if (deps.doesImmediateEligibleStepTargetSession) {
      const checkpoint = await openSnapshotCheckpoint({
        runId: args.input.runId,
        checkpointEnvelope: opened.snapshot.checkpointEnvelope,
        accountId: opened.accountId,
        enc: opened.enc,
        ...(args.context.signal ? { signal: args.context.signal } : {}),
      });
      if (deps.doesImmediateEligibleStepTargetSession({
        definition: opened.accepted.definition,
        checkpoint,
        executionTarget: opened.accepted.executionTarget,
        materializedLeaves: opened.accepted.materializedLeaves,
        inputs: opened.accepted.inputs,
        sessionId,
      })) {
        throw workflowError('workflow_wait_self_dependency', { runId: args.input.runId });
      }
      return { afterRevision: opened.snapshot.run.revision, runRevision: opened.snapshot.run.revision };
    }
    return { afterRevision: undefined, runRevision: opened.snapshot.run.revision };
  };

  type PreparedStart = Readonly<{ snapshot: WorkflowAcceptedSnapshotV1; repositoryReview?: WorkflowRepositoryRunReviewCustodyV1;
    execute: (context: ActionExecutorContext) => ReturnType<WorkflowRunActionOwner['execute']> }>;
  type CloudApproval = Readonly<{ cloudApproval: HostReviewedChildrenPreparationV1 }>;

  const readSavedDefinitionForStart = (definitionId: string, context: ActionExecutorContext) =>
    (deps.definitions.read ?? deps.definitions.get)({ definitionId,
      ...(context.signal ? { signal: context.signal } : {}),
      ...(resolveHostStampedAuthority(context) === 'account_automation' ? { requireAccountAuthorship: true } : {}) });

  const readStartDefinition = async (args: WorkflowActionExecuteArgs<'workflow.run.start'>,
    inputSource: WorkflowActionExecuteArgs<'workflow.run.start'>['input']['source'],
    ingressContext: WorkflowIngressContextV1 | undefined,
    replaySource: Awaited<ReturnType<typeof readAccepted>> | undefined,
    checkedInline: ReturnType<typeof validateWorkflowDefinition> | undefined,
    projectExisting?: () => Promise<PreparedStart>,
    readRepository?: (workflow: string) => Promise<WorkflowResolvedRepositoryDefinitionV1>) => {
    const input = args.input;
    const normalizedInline = checkedInline?.normalizedDefinition;
    let definition: WorkflowDefinitionV1;
    let definitionValidation = checkedInline;
    let metadata = replaySource ? replaySource.accepted.metadata ?? undefined : input.metadata;
    let source: Parameters<typeof materializeWorkflowAcceptedSnapshotV1>[0]['context']['source'];
    if (replaySource) {
      definition = replaySource.accepted.authoredDefinition;
      source = replaySource.accepted.source;
    } else if (inputSource.kind === 'inline') {
      definition = normalizedInline!;
      let sourceSavedBy: WorkflowDefinitionSavedByV1 | undefined;
      if (inputSource.sourceArtifactId !== undefined) {
        try {
          // The authorized Artifact read binds grants; the reviewed content remains authoritative for this Run.
          ({ savedBy: sourceSavedBy } = await (deps.definitions.read ?? deps.definitions.get)({ definitionId: inputSource.sourceArtifactId,
            ...(args.context.signal ? { signal: args.context.signal } : {}) }));
        } catch (sourceError) {
          args.context.signal?.throwIfAborted();
          try {
            if (!projectExisting) throw sourceError;
            return { kind: 'existing' as const, prepared: await projectExisting() };
          }
          catch (rejoinError) { if (!isNotFound(rejoinError)) throw rejoinError; throw sourceError; }
        }
      }
      source = { kind: 'inline', ...(inputSource.sourceArtifactId !== undefined
        ? { sourceArtifactId: inputSource.sourceArtifactId, sourceSavedBy: sourceSavedBy ?? null } : {}) };
    } else if (inputSource.kind === 'saved') {
      let saved: Awaited<ReturnType<DefinitionReader['get']>>;
      try {
        saved = await readSavedDefinitionForStart(inputSource.definitionId, args.context);
        if (!sameStrictJsonValue(saved.revision, inputSource.revision)) throw workflowError('currentness_conflict');
      } catch (sourceError) {
        args.context.signal?.throwIfAborted();
        // An admission may commit between the initial missing read and mutable
        // Artifact resolution. Rejoin that immutable effect before surfacing a
        // source edit/deletion failure.
        try {
          if (!projectExisting) throw sourceError;
          return { kind: 'existing' as const, prepared: await projectExisting() };
        } catch (rejoinError) {
          if (!isNotFound(rejoinError)) throw rejoinError;
          throw sourceError;
        }
      }
      const checkedSaved = validateWorkflowDefinition(
        saved.definition,
        ingressContext ? { context: ingressContext } : {},
      );
      if (!checkedSaved.valid || !checkedSaved.normalizedDefinition) throw workflowError('invalid_input');
      definition = checkedSaved.normalizedDefinition;
      definitionValidation = checkedSaved;
      metadata = saved.metadata;
      source = { kind: 'saved', definitionId: inputSource.definitionId, revision: inputSource.revision,
        savedBy: saved.savedBy ?? null };
    } else if (inputSource.kind === 'repo') {
      if (!readRepository) throw workflowError('source_unavailable');
      const resolved = await resolveWorkflowDefinitionRefV1(inputSource.workflow, { readRepository });
      if (!resolved || resolved.kind !== 'repo') throw workflowError('source_unavailable');
      definition = resolved.definition;
      definitionValidation = { valid: true, normalizedDefinition: definition, issues: [], targetValidation: 'not_requested' };
      metadata = resolved.metadata;
      source = { kind: 'repo', workflow: resolved.workflow, digest: resolved.digest };
    } else {
      const resolved = await resolveWorkflowDefinitionRefV1(inputSource.workflow, {
        readPluginWorkflows: deps.readPluginWorkflows,
        ...(args.context.signal ? { signal: args.context.signal } : {}),
      });
      if (!resolved || resolved.kind !== 'catalog') throw workflowError('source_unavailable');
      if (typeof resolved.version === 'string' && inputSource.pluginVersion !== undefined
        && inputSource.pluginVersion !== resolved.version) throw workflowError('currentness_conflict');
      const checked = validateWorkflowDefinition(resolved.definition, ingressContext ? { context: ingressContext } : {});
      if (!checked.valid || !checked.normalizedDefinition) throw workflowError('invalid_input', { issues: checked.issues });
      definition = checked.normalizedDefinition;
      definitionValidation = checked;
      metadata = resolved.metadata ?? metadata;
      source = { kind: 'catalog', ref: inputSource.workflow, version: resolved.version };
    }
    return { kind: 'source' as const, definition, definitionValidation, metadata, source };
  };

  function prepareStart(args: WorkflowActionExecuteArgs<'workflow.run.start'>, ingressContext: WorkflowIngressContextV1 | undefined,
    combined: WorkflowCombinedRunStartV1 | undefined, approvalOnly: true,
    approvalPresentationDeps: Pick<ActionExecutorDeps, 'homeDomainAction'>): Promise<PreparedStart | CloudApproval>;
  function prepareStart(args: WorkflowActionExecuteArgs<'workflow.run.start'>, ingressContext?: WorkflowIngressContextV1,
    combined?: WorkflowCombinedRunStartV1): Promise<PreparedStart>;
  async function prepareStart(args: WorkflowActionExecuteArgs<'workflow.run.start'>, ingressContext?: WorkflowIngressContextV1,
    combined?: WorkflowCombinedRunStartV1, approvalOnly = false,
    approvalPresentationDeps?: Pick<ActionExecutorDeps, 'homeDomainAction'>): Promise<PreparedStart | CloudApproval> {
    // A new Workflow admits its own leaves; the caller's leaf stamp belongs
    // only to dispatch of the original admitted Action.
    const { agentStartWorkDepth: _parentStartDepth, agentStartWorkspaceWrites: _parentWorkspaceWrites,
      reviewReviewerLaunchInputs: _parentReviewLaunchInputs, workflowStartProject: _workflowStartProject,
      prepareManagedWorkflowStartProject, workflowStartSessionScope, ...caller } = args.context;
    const combinedPlacement = combined && await resolveWorkflowCombinedRunPlacementV1(
      combined, args.input.runId, deps.readCombinedRunHost, deps.normalizeAbsolutePath);
    const requestedTarget = combinedPlacement?.project ?? workflowProjectTarget(args.context);
    args = { ...args, context: caller };
    if (combined && combinedPlacement && !combinedPlacement.receiverRunId) {
      const project = combinedPlacement.project;
      if (combined.parent.input.machineId !== project.machineId) throw workflowError('target_unavailable');
      assertRunResourceRestriction(args.context, { machineId: project.machineId, project }, deps.normalizeAbsolutePath);
    }
    const input = args.input;
    const managedWorkspace = input.managedCreation && prepareManagedWorkflowStartProject
      ? { homeId: input.managedCreation.homeId, prepare: prepareManagedWorkflowStartProject } : undefined;
    // The controller opens private preset content after the signed authored Run.
    // Only its exact host-issued continuation can add that runtime default.
    if (input.managedProjectFiles && readHostReviewedChildOperationV1(args.context,
      args.actionId, input)?.parent.actionId !== args.actionId) throw workflowError('run_access_denied');
    const rawSource = input.source;
    const replayRequest = rawSource.kind === 'inline' ? rawSource.replay : undefined;
    const occurrenceReplay = replayRequest?.intent === 'from_occurrence' ? replayRequest : undefined;
    const testStep = rawSource.kind === 'inline' ? rawSource.testStep : undefined;
    const fromOccurrencePath = occurrenceReplay?.fromOccurrencePath ?? testStep?.fromOccurrencePath;
    const seedAddress = occurrenceReplay && occurrenceReplay.sourceAttemptId
      ? { seededFromRunId: occurrenceReplay.runId, sourceAttemptId: occurrenceReplay.sourceAttemptId } : testStep?.seed;
    const executionAdmission: WorkflowRunExecutionAdmissionV1 | undefined = occurrenceReplay && seedAddress
      ? { kind: 'replay', ...seedAddress, ...(occurrenceReplay.targetRevision ? { targetRevision: occurrenceReplay.targetRevision } : {}) }
      : testStep ? { kind: 'test_step', ...(seedAddress ? { seed: seedAddress } : {}) } : undefined;
    if (replayRequest && input.subject !== undefined || replayRequest?.runId === input.runId || seedAddress?.seededFromRunId === input.runId
      || (occurrenceReplay && (!fromOccurrencePath || !seedAddress))
      || (executionAdmission && (input.origin || input.onComplete || input.subject))) throw workflowError('invalid_input');
    const inputSource = occurrenceReplay?.targetRevision && rawSource.kind === 'inline' && rawSource.sourceArtifactId
      ? { kind: 'saved' as const, definitionId: rawSource.sourceArtifactId, revision: occurrenceReplay.targetRevision } : rawSource;
    const fullReplay = readWorkflowFullReplayRequestV1(rawSource);
    const replaySource = fullReplay
      ? await readAccepted(fullReplay.runId, args.context.signal, undefined, undefined, { readReplaySource: true }) : undefined;
    const seededSource = seedAddress && fromOccurrencePath ? await readAccepted(seedAddress.seededFromRunId, args.context.signal) : undefined;
    if (seededSource && (rawSource.kind !== 'inline' || seededSource.snapshot.run.sourceArtifactId !== rawSource.sourceArtifactId)) {
      throw workflowError('invalid_input');
    }
    const previous = replaySource ?? seededSource;
    const previousOrigin = previous?.accepted.origin;
    const visibleTeamId = occurrenceReplay ? undefined : testStep ? null : replaySource ? replaySource.snapshot.keyCensus.visibleTeamId
      : inputSource.kind === 'saved' || inputSource.kind === 'inline' ? inputSource.visibleTeamId : undefined;
    if (replaySource && 'executionSeed' in replaySource.accepted && replaySource.accepted.executionSeed) {
      if (replaySource.accepted.executionSeed.kind === 'test_step') throw workflowError('invalid_input');
    }
    if (replaySource) {
      assertRunResourceRestriction(args.context, { machineId: replaySource.accepted.machineId,
        project: replaySource.accepted.workspaceTarget.project }, deps.normalizeAbsolutePath);
      if ((input.roleOverrides !== undefined && !sameStrictJsonValue(input.roleOverrides, replaySource.accepted.roleOverrides ?? []))
        || (input.executionTarget !== undefined && !sameStrictJsonValue(input.executionTarget, replaySource.accepted.executionTarget))
        || (input.metadata !== undefined && !sameStrictJsonValue(input.metadata, replaySource.accepted.metadata))) throw workflowError('invalid_input');
    }
    if (seededSource) {
      assertRunResourceRestriction(args.context, { machineId: seededSource.accepted.machineId,
        project: seededSource.accepted.workspaceTarget.project }, deps.normalizeAbsolutePath);
    }
    if (replaySource && replayRequest?.reviewerIds
      && !(await import('../../workflows/builtins/reviewAndConverge.js'))
        .supportsReviewReviewerRetryV1(replaySource.accepted.authoredDefinition, replayRequest.reviewerIds)) {
      throw workflowError('review_reviewer_retry_unavailable');
    }
    const replayInputs = replaySource
      ? readWorkflowReplayInputsV1(fullReplay, replaySource.accepted.inputs, input.inputs, input.runId)
      : undefined;
    let startInputs = replayInputs ?? input.inputs;
    if (replayRequest?.intent === 'another_round' && replaySource && replayInputs) {
      const { state } = replaySource.snapshot.run;
      // An interrupted Run executes nothing (a reviewer that hit its usage limit leaves one): a person may start anew.
      if (!(isTerminalAutomationRunStateV3(state) || state === 'interrupted')
        || replayRequest.agentOverride !== undefined
        || !supportsWorkflowAnotherRoundV1(replaySource.accepted.authoredDefinition)
        || (input.inputs !== undefined && !sameStrictJsonValue(input.inputs, replaySource.accepted.inputs))) {
        throw workflowError('invalid_input');
      }
      const previousInputs = replayInputs;
      // Existing authorized invocation readers own paging, encryption and exact attempts.
      // Only committed results are included; private held drafts and execution credentials never become context.
      const graph = workflowReadsPreviousRoundOutcomes([replaySource.accepted.definition,
        ...Object.values(replaySource.accepted.frozenChildren)])
        ? await readInvocationGraph(replayRequest.runId, replaySource, args.context.signal) : undefined;
      const outcomes = graph ? [...graph.values()]
        .filter(row => !isStructuralRecoveryFrame(row.progress.blockKind) && isCurrentInvocation(graph, row))
        .sort((a, b) => BigInt(a.index.sequence) < BigInt(b.index.sequence) ? -1 : BigInt(a.index.sequence) > BigInt(b.index.sequence) ? 1 : 0)
        .map(({ index, progress }) => ({ invocationRecordId: index.id, attempt: index.attempt,
          blockId: progress.invocationPath.blockId, lifecycle: index.lifecycle,
          ...(progress.result === undefined ? {} : { result: progress.result }),
          ...(progress.reason === undefined ? {} : { reason: progress.reason }),
        })) : [];
      startInputs = { ...previousInputs,
        [WORKFLOW_PREVIOUS_ROUND_CONTEXT_INPUT_V1]: StrictJsonValueSchema.parse({ runId: replayRequest.runId,
          state: replaySource.snapshot.run.state, outcomes, costConsent: replayRequest.costConsent === true,
          ...(replayRequest.scope === undefined ? {} : { scope: replayRequest.scope }),
          ...(replayRequest.reviewerIds ? { reviewerIds: replayRequest.reviewerIds } : {}) }) };
      if (replayRequest.reviewers) {
        // Another engine is a new choice: its program is admitted like any start, in the place of the round before.
        const { bindReviewWorkflowPreparedScopeV1, changeReviewStepsWorkflowV1 } = await import('../../workflows/builtins/reviewAndConverge.js');
        const { accepted } = replaySource;
        const changed = changeReviewStepsWorkflowV1({ inputs: previousInputs, title: accepted.metadata?.title }, replayRequest.reviewers);
        if (!changed) throw workflowError('invalid_input');
        const { replay: _replay, ...inlineSource } = rawSource.kind === 'inline' ? rawSource : { kind: 'inline' as const };
        const start = { ...args, context: { ...args.context,
          workflowStartProject: requestedTarget ?? { ...accepted.workspaceTarget.project, sessionPlacement: accepted.workspaceTarget.sessionPlacement },
          ...(accepted.origin?.originSessionId ? { defaultSessionId: accepted.origin.originSessionId } : {}),
        }, input: WorkflowActionInputSchemasV1['workflow.run.start'].parse({ ...input, executionTarget: accepted.executionTarget,
          source: { ...inlineSource, definition: replayRequest.scope === 'new_commits'
            ? bindReviewWorkflowPreparedScopeV1(changed.definition) : changed.definition },
          inputs: { ...changed.inputs, [WORKFLOW_PREVIOUS_ROUND_CONTEXT_INPUT_V1]: startInputs[WORKFLOW_PREVIOUS_ROUND_CONTEXT_INPUT_V1]! },
          ...(accepted.metadata ? { metadata: accepted.metadata } : {}),
          ...(accepted.roleOverrides ? { roleOverrides: accepted.roleOverrides } : {}),
        }) };
        return await (approvalOnly ? prepareStart(start, ingressContext, combined, true, approvalPresentationDeps!)
          : prepareStart(start, ingressContext, combined));
      }
    }
    const admittedTarget = requestedTarget ?? (replaySource ? {
      ...replaySource.accepted.workspaceTarget.project,
      sessionPlacement: replaySource.accepted.workspaceTarget.sessionPlacement,
    } : undefined);
    const replayDiscussion = replaySource?.accepted.origin?.discussion;
    const requestedDiscussion = input.origin ?? (replayDiscussion ? { kind: 'discussion' as const,
      discussion: replayDiscussion.discussion, addressingMessageId: replayDiscussion.messageId } : undefined);
    if (replaySource && input.origin && !sameStrictJsonValue(input.origin,
      replayDiscussion ? { kind: 'discussion', discussion: replayDiscussion.discussion, addressingMessageId: replayDiscussion.messageId } : undefined)) {
      throw workflowError('invalid_input');
    }
    const originSessionId = replaySource ? replaySource.accepted.origin?.originSessionId
      : requestedDiscussion ? undefined : args.context.defaultSessionId ?? undefined;
    // An event or a schedule started this Run without a Session, so a Session's Agent can repeat it like anybody else.
    if (originSessionId && replaySource && !replayDiscussion && args.context.defaultSessionId && args.context.defaultSessionId !== originSessionId) throw workflowError('invalid_input');
    const resultDelivery = executionAdmission ? undefined : input.onComplete ?? (replaySource?.accepted.resultDelivery
      ? { kind: replaySource.accepted.resultDelivery.kind } : undefined) ?? (args.context.surface === 'agent'
      && args.context.authority !== 'present_user' && args.context.actionCaller?.kind !== 'workflowRun' && originSessionId
      ? { kind: 'originating_session' as const }
      : undefined);
    if (resultDelivery?.kind === 'originating_session' && !originSessionId
      || resultDelivery?.kind === 'originating_discussion' && !requestedDiscussion) throw workflowError('invalid_input');
    const resolveDiscussion = async () => {
      if (!requestedDiscussion) return undefined;
      if (!args.context.serverId || !isSameHome(args.context, requestedDiscussion.discussion.serverId)
        || !deps.resolveDiscussionOrigin) throw workflowError('run_access_denied');
      const resolved = WorkflowDiscussionOriginV1Schema.parse(await deps.resolveDiscussionOrigin({ origin: requestedDiscussion, context: args.context }));
      if (!sameStrictJsonValue(resolved.discussion, requestedDiscussion.discussion)
        || resolved.messageId !== requestedDiscussion.addressingMessageId) throw workflowError('run_access_denied');
      return resolved;
    };
    const reviewCloudPlacement = approvalOnly && !input.managedCreation && admittedTarget?.sessionPlacement?.kind === 'preset';
    if (inputSource.kind === 'catalog' && !deps.resolveMaterializationContext && !reviewCloudPlacement) throw workflowError('source_unavailable');
    const executionTarget = replaySource?.accepted.executionTarget ?? input.executionTarget ?? { kind: 'session' as const };
    const checkedInline = inputSource.kind === 'inline' && !replaySource
      ? validateWorkflowDefinition(
          inputSource.definition,
          ingressContext ? { context: ingressContext } : {},
        )
      : undefined;
    const normalizedInline = checkedInline?.normalizedDefinition;
    if (inputSource.kind === 'inline' && !replaySource && (!checkedInline?.valid || !normalizedInline)) {
      throw workflowError('invalid_input');
    }
    if (reviewCloudPlacement) {
      const resolved = await readStartDefinition(args, inputSource, ingressContext, replaySource, checkedInline);
      if (resolved.kind === 'existing') throw workflowError('continuation_unavailable');
      const inputs = await resolveWorkflowContextInputsV1({ definition: resolved.definition,
        inputs: startInputs, originSessionId });
      const preview = await materializeWorkflowTriggerActionDefinition({ definition: resolved.definition, inputs,
        project: admittedTarget, executionTarget, deferTargetAvailability: true, resolveWorkflow: async ref => {
          const child = await resolveWorkflowDefinitionRefV1(ref, { readPluginWorkflows: deps.readPluginWorkflows,
            readArtifact: artifactId => readSavedDefinitionForStart(artifactId, args.context),
            ...(args.context.signal ? { signal: args.context.signal } : {}) });
          if (!child) throw workflowError('source_unavailable');
          return child.definition;
        } });
      if (!preview.materialized.ok) throw workflowError(preview.materialized.error.code, preview.materialized.error);
      const scope = { definition: preview.program.definition, frozenChildren: preview.program.children,
        materializedLeaves: preview.materialized.materializedLeaves };
      const children = readWorkflowApprovedOperationLeaves(scope).flatMap(({ leaf, step }) => {
        const action = ActionIdSchema.safeParse(step.actionId);
        return action.success && !step.binding && hasDurableWorkflowApprovalInput(step)
          ? [{ action: action.data, role: leaf.blockId, input: step.input }] : [];
      });
      const approvalPreview = await prepareWorkflowRunApprovalPreview(scope, approvalPresentationDeps ?? {}, args.context);
      return { cloudApproval: { children, newComputerRole: 'acquire-workflow-placement', ...(approvalPreview ? { approvalPreview } : {}), executeAdmittedAction: async request => {
        deps.assertCurrent?.();
        request.context.signal?.throwIfAborted();
        if (!deps.acquireWorkflowPlacement) throw workflowError('target_unavailable');
        try {
          return await deps.acquireWorkflowPlacement({ start: input, project: admittedTarget, context: request.context });
        } finally { deps.assertCurrent?.(); }
      } } };
    }
    const rootConfirmation = args.context.externalActionExecutionAuthorization?.binding.workflowRequesterConfirmation;
    const requesterConfirmation = rootConfirmation?.runId === input.runId ? rootConfirmation : undefined;
    let replayAccepted: ReturnType<typeof WorkflowAcceptedSnapshotV1Schema.parse> | undefined;
    const projectExisting = async (snapshot?: ReturnType<typeof parseSnapshot>) => {
      const existing = await readAccepted(
        input.runId,
        args.context.signal,
        admittedTarget?.machineId,
        snapshot,
      );
      const existingSeed = 'executionSeed' in existing.accepted ? existing.accepted.executionSeed : undefined;
      const sameSeed = existingSeed?.kind === executionAdmission?.kind
        && sameStrictJsonValue(existingSeed?.fromOccurrencePath, fromOccurrencePath)
        && existingSeed?.source?.seededFromRunId === seedAddress?.seededFromRunId
        && existingSeed?.source?.sourceAttemptId === seedAddress?.sourceAttemptId
        && sameStrictJsonValue(existingSeed?.kind === 'test_step' ? existingSeed.mockOutputs : undefined, testStep?.mockOutputs);
      const sameSource = replaySource
        ? replayAccepted !== undefined
          && sameStrictJsonValue(existing.accepted.source, replayAccepted.source)
          && sameStrictJsonValue(existing.accepted.authoredDefinition, replayAccepted.authoredDefinition)
          && sameStrictJsonValue(existing.accepted.definition, replayAccepted.definition)
          && sameStrictJsonValue(existing.accepted.frozenChildren, replayAccepted.frozenChildren)
          && sameStrictJsonValue(existing.accepted.materializedLeaves, replayAccepted.materializedLeaves)
          && sameStrictJsonValue(existing.accepted.workspaceTarget, replayAccepted.workspaceTarget)
        : inputSource.kind === 'inline'
        ? existing.accepted.source.kind === 'inline'
          && existing.accepted.source.sourceArtifactId === inputSource.sourceArtifactId
          && normalizedInline !== undefined
          && matchesWorkflowAcceptedDefinitionV1(existing.accepted.authoredDefinition, normalizedInline)
        : inputSource.kind === 'catalog'
          ? existing.accepted.source.kind === 'catalog' && existing.accepted.source.ref === inputSource.workflow
          : inputSource.kind === 'repo'
            ? existing.accepted.source.kind === 'repo' && existing.accepted.source.workflow === inputSource.workflow
          : existing.accepted.source.kind === 'saved'
          && existing.accepted.source.definitionId === inputSource.definitionId
          && sameStrictJsonValue(existing.accepted.source.revision, inputSource.revision);
      const expectedMetadata = inputSource.kind === 'inline' ? input.metadata : undefined;
      // The signed continuation binds this Run to its managed creation and guest.
      // A matching accepted Run owns its resolved checkout, even after guest edits.
      const expectedTarget = managedWorkspace && admittedTarget ? {
        ...existing.accepted.workspaceTarget.project, machineId: admittedTarget.machineId,
        sessionPlacement: { kind: 'machine' as const,
          target: { serverId: managedWorkspace.homeId, machineId: admittedTarget.machineId } },
      } : admittedTarget;
      // A start without a folder works where admission put it, which only the accepted Run knows.
      const unchosenTarget = !managedWorkspace && admittedTarget?.directory === WORKFLOW_ACTION_INVOCATION_DIRECTORY_V1 && !admittedTarget.workspaceRefId
        ? { ...withoutUnchosenWorkflowCloneV1(admittedTarget), directory: existing.accepted.workspaceTarget.project.directory } : undefined;
      const normalizedExpectedTarget = expectedTarget
        ? normalizeProjectTargetForComparison(unchosenTarget ?? expectedTarget, deps.normalizeAbsolutePath)
        : null;
      const acceptedPlacement = existing.accepted.workspaceTarget.sessionPlacement;
      const matchesPlacement = sameStrictJsonValue(acceptedPlacement, expectedTarget?.sessionPlacement)
        || (unchosenTarget !== undefined && sameStrictJsonValue(acceptedPlacement, unchosenTarget.sessionPlacement))
        || (expectedTarget?.sessionPlacement === undefined && acceptedPlacement?.kind === 'in_place'
          && expectedTarget?.workspaceRefId === acceptedPlacement.workspace.workspaceId);
      const acceptedProjectTarget = {
        machineId: existing.accepted.machineId,
        directory: existing.accepted.workspaceTarget.project.directory,
        ...(existing.accepted.workspaceTarget.project.workspaceRefId
          ? { workspaceRefId: existing.accepted.workspaceTarget.project.workspaceRefId }
          : {}),
      };
      // Lost-Start rejoin uses the admitted source-context value, never a new
      // metadata/default lookup. Omitting an explicit different target is not
      // equivalent to the original request.
      const expectedInputs = { ...(executionAdmission ? input.inputs ?? existing.accepted.inputs : startInputs) };
      for (const field of existing.accepted.authoredDefinition.inputs) {
        const value = existing.accepted.inputs[field.name];
        if (!Object.hasOwn(expectedInputs, field.name) && field.defaultFrom === 'origin_session'
          && value && typeof value === 'object' && 'sessionId' in value
          && value.sessionId === existing.accepted.origin?.originSessionId) expectedInputs[field.name] = value;
      }
      if (!sameSource || !sameSeed
        || !sameStrictJsonValue(existing.accepted.subject, replaySource ? replaySource.accepted.subject : input.subject?.entryRef)
        || (combined !== undefined && !sameStrictJsonValue(existing.accepted.approvedOperation?.parent, combined.parent))
        || existing.snapshot.managedCreationId !== (input.managedCreation?.managedId ?? null)
        || !matchesPlacement
        || (visibleTeamId !== undefined && visibleTeamId !== existing.snapshot.keyCensus.visibleTeamId)
        || !sameStrictJsonValue(existing.accepted.roleOverrides ?? [], replaySource?.accepted.roleOverrides ?? input.roleOverrides ?? [])
        || (expectedMetadata !== undefined && !sameStrictJsonValue(existing.accepted.metadata, expectedMetadata))
        || !sameStrictJsonValue(existing.accepted.inputs, resolveInputs(existing.accepted.definition, expectedInputs))
        || existing.accepted.executionTarget.kind !== executionTarget.kind
        || !('origin' in existing.accepted)
        || existing.accepted.origin === undefined
        || (!requestedDiscussion && args.context.defaultSessionId !== undefined && args.context.defaultSessionId !== null
          && existing.accepted.origin.originSessionId !== originSessionId)
        || !sameStrictJsonValue(existing.accepted.origin.discussion ? { kind: 'discussion',
          discussion: existing.accepted.origin.discussion.discussion, addressingMessageId: existing.accepted.origin.discussion.messageId } : undefined, requestedDiscussion)
        || existing.accepted.resultDelivery?.kind !== resultDelivery?.kind
        || !normalizedExpectedTarget
        || !sameStrictJsonValue(acceptedProjectTarget, normalizedExpectedTarget)) {
        throw workflowError('currentness_conflict');
      }
      if (requestedDiscussion && !sameStrictJsonValue(existing.accepted.origin.discussion, await resolveDiscussion())) {
        throw workflowError('currentness_conflict');
      }
      if (combined) {
        const witnessed = await prepareWorkflowApprovedOperationSnapshot({ snapshot: existing.accepted,
          parent: { actionId: combined.parent.actionId,
            input: WorkflowApprovedOperationV1Schema.shape.parent.shape.input.parse(combined.parent.input) },
          steps: existing.accepted.approvedOperation?.steps ?? [], context: args.context });
        if (!sameStrictJsonValue(witnessed.approvedOperation, existing.accepted.approvedOperation)) throw workflowError('run_access_denied');
      }
      await assertAcceptedAuthorizationCurrent(existing.accepted.authorization, args.context.signal, deps.isAcceptedAuthorizationCurrent);
      const result = WorkflowActionOutputSchemasV1['workflow.run.start'].parse({ run: { ...existing.snapshot.run,
        origin: projectAcceptedOrigin(existing.accepted.origin, existing.snapshot.run.origin) }, admission: 'existing' });
      return { snapshot: existing.accepted, execute: async (context: ActionExecutorContext) => {
        context.signal?.throwIfAborted();
        if (!executionAdmission) await prepareRunRecipients(input.runId, existing.enc, existing.snapshot.keyCensus,
          () => existing.accepted.visibleTeamId, context.signal);
        return result;
      } };
    };
    // Resolve the independent Account reads together and reuse this invocation's
    // mode witness for preparation, sealing and admission.
    const [enc, accountId] = await Promise.all([
      encryption(args.context.signal),
      deps.resolveAccountId(args.context.signal),
    ]);
    let admissionCensus: WorkflowRunRecipientCensusResponseV1 | undefined;
    if (!replaySource) {
      if (enc.witness.mode === 'e2ee' && (inputSource.kind === 'inline' || inputSource.kind === 'saved')) {
        // These sources already name the final audience. Return either the exact
        // accepted Run or its admission census without a second network round.
        let raw: unknown;
        try {
          raw = await deps.storage.execute({ operation: 'get', runId: input.runId,
            prepareAdmission: { sourceArtifactId: inputSource.kind === 'saved'
              ? inputSource.definitionId : inputSource.sourceArtifactId ?? null,
              ...(visibleTeamId !== undefined ? { visibleTeamId } : {}),
              ...(executionAdmission ? { executionAdmission } : {}) },
          }, { ...(args.context.signal ? { signal: args.context.signal } : {}),
            ...(admittedTarget?.machineId ? { publisherMachineId: admittedTarget.machineId } : {}) });
        } catch (error) { translateStorageError(error); }
        const preparation = WorkflowRunAdmissionPreparationResultV1Schema.safeParse(raw);
        if (preparation.success) admissionCensus = preparation.data.keyCensus;
        else return await projectExisting(parseSnapshot(raw));
      } else if (executionAdmission || enc.witness.mode !== 'plain'
        || readHostReviewedChildRootV1(args.context, args.actionId, input)?.actionId !== REVIEW_START_ACTION_ID_V1) {
        try { return await projectExisting(); }
        catch (error) { if (!isNotFound(error)) throw error; }
      }
    }
    let openedSeed: WorkflowRunExecutionSeedV1['source'];
    let revisionlessSavedReplaySource: WorkflowDefinitionV1 | undefined;
    if (seededSource && seedAddress && fromOccurrencePath) {
      const source = seededSource;
      if (occurrenceReplay) {
        if ('executionSeed' in source.accepted && source.accepted.executionSeed?.kind === 'test_step') throw workflowError('invalid_input');
        const sourceRevision = (source.accepted.source.kind === 'saved' || source.accepted.source.kind === 'automation')
          ? source.accepted.source.revision : undefined;
        const targetRevision = occurrenceReplay.targetRevision;
        if (targetRevision && sourceRevision && (targetRevision.headerVersion < sourceRevision.headerVersion
          || targetRevision.bodyVersion < sourceRevision.bodyVersion || sameStrictJsonValue(targetRevision, sourceRevision))) {
          throw workflowError('currentness_conflict');
        }
        if (!targetRevision && normalizedInline && matchesWorkflowAcceptedDefinitionV1(source.accepted.authoredDefinition, normalizedInline)) {
          throw workflowError('currentness_conflict');
        }
        if (targetRevision && !sourceRevision) revisionlessSavedReplaySource = source.accepted.authoredDefinition;
      }
      const locate = createWorkflowAuthoredOccurrenceLocatorV1(source.accepted.authoredDefinition, source.accepted.frozenChildren);
      const cut = locate(fromOccurrencePath);
      if (!cut) throw workflowError('invalid_input');
      const branchFrameDepths: boolean[] = [];
      if (occurrenceReplay) {
        let path = fromOccurrencePath;
        for (let location = cut; location; ) {
          const marker = path.scope.at(-1);
          branchFrameDepths.unshift(marker?.kind === 'branch' && path.blockId === marker.blockId);
          path = location.parent;
          const parent = locate(path);
          if (!parent) break;
          location = parent;
        }
        branchFrameDepths.unshift(false); // The physical root has no authored occurrence.
      }
      const graph = await readSeedInvocationGraph(seedAddress.seededFromRunId, seedAddress.sourceAttemptId,
        source, branchFrameDepths, args.context.signal);
      const exactAttempt = graph.get(seedAddress.sourceAttemptId);
      if (!exactAttempt || !sameStrictJsonValue(exactAttempt.progress.invocationPath, fromOccurrencePath)) throw workflowError('invalid_input');
      const lineage = new Set<string>();
      let ancestor: PriorInvocationRow | undefined = exactAttempt;
      while (ancestor) {
        if (lineage.has(ancestor.index.id)) throw workflowError('content_unavailable');
        lineage.add(ancestor.index.id);
        const parentId: string | null = ancestor.index.parentRecordId;
        if (parentId === null) break;
        ancestor = graph.get(parentId);
        if (!ancestor) throw workflowError('content_unavailable');
      }
      const pathKey = (path: { readonly blockId: string; readonly scope: readonly unknown[] }) => JSON.stringify(path);
      const inheritedSource = 'executionSeed' in source.accepted && source.accepted.executionSeed?.kind === 'replay'
        ? source.accepted.executionSeed.source : undefined;
      const completedBranches = new Set<string>();
      for (const { index, progress } of inheritedSource?.facts ?? []) {
        if (index.lifecycle === 'completed' && progress.frame?.source.kind === 'branch') {
          completedBranches.add(pathKey(progress.invocationPath));
        }
      }
      for (const row of graph.values()) {
        if (row.progress.frame?.source.kind !== 'branch' || !isCurrentInvocation(graph, row)) continue;
        const key = pathKey(row.progress.invocationPath);
        if (row.index.lifecycle === 'completed') completedBranches.add(key);
        else completedBranches.delete(key);
      }
      const positionOf = (path: typeof fromOccurrencePath, order: readonly number[]) => occurrenceReplay
        ? compareWorkflowReplayOccurrenceV1({ path, order, cut: fromOccurrencePath, cutOrder: cut.order,
          wasBranchCompleted: frame => completedBranches.has(pathKey(frame)) })
        : compareWorkflowAuthoredOccurrenceOrderV1(order, cut.order);
      const openSeedContainer = (
        container: NonNullable<WorkflowRunExecutionSeedV1['source']>['facts'][number]['progress']['container'],
        position: ReturnType<typeof compareWorkflowAuthoredOccurrenceOrderV1> | undefined,
      ) => {
        if (!container) return undefined;
        if (container.kind === 'body') {
          const { frameProjectWorkspace: _workspace, closing: _closing, ...body } = container;
          return body;
        }
        const { closing, ...open } = container;
        return open.kind === 'loop' && position === 'before' && closing?.outcome
          ? { ...open, closing: { code: closing.code, outcome: closing.outcome } }
          : open;
      };
      const facts: NonNullable<WorkflowRunExecutionSeedV1['source']>['facts'] = [];
      const factIdByPath = new Map<string, string>();
      for (const row of graph.values()) {
        const { index, progress } = row;
        const { blockKind, invocationPath, attempt, frame, container, result } = progress;
        const location = locate(invocationPath);
        const position = location ? positionOf(invocationPath, location.order) : undefined;
        const isCurrent = isCurrentInvocation(graph, row);
        const prior = isCurrent && (position === 'before' || position === 'enclosing');
        if (!prior && !lineage.has(index.id) && !(isCurrent && invocationPath.blockId === '$root')) continue;
        const openedContainer = prior ? openSeedContainer(container, position) : undefined;
        if (isCurrent) factIdByPath.set(pathKey(invocationPath), index.id);
        facts.push({
          index: lineage.has(index.id) ? index
            : { ...index, parentRecordId: graph.currentParents.get(index.id) ?? index.parentRecordId },
          progress: { blockKind, invocationPath, attempt,
            ...(frame === undefined ? {} : { frame }),
            ...(openedContainer === undefined ? {} : { container: openedContainer }),
            ...(position !== 'before' || !prior || index.lifecycle !== 'completed' || result === undefined ? {} : { result }) },
        });
      }
      if (inheritedSource) {
        const inheritedEntries: Array<{
          fact: NonNullable<WorkflowRunExecutionSeedV1['source']>['facts'][number];
          location: NonNullable<ReturnType<typeof locate>>;
          position: 'before' | 'enclosing';
        }> = [];
        for (const fact of inheritedSource.facts) {
          const { index, progress } = fact;
          if (index.lifecycle === 'superseded' || progress.invocationPath.blockId === '$root') continue;
          const key = pathKey(progress.invocationPath);
          if (factIdByPath.has(key)) continue;
          const location = locate(progress.invocationPath);
          if (!location) continue;
          const position = positionOf(progress.invocationPath, location.order);
          if (position !== 'before' && position !== 'enclosing') continue;
          factIdByPath.set(key, index.id);
          inheritedEntries.push({ fact, location, position });
        }
        for (const { fact: { index, progress }, location, position } of inheritedEntries) {
          const openedContainer = openSeedContainer(progress.container, position);
          facts.push({
            index: {
              ...index,
              runId: seedAddress.seededFromRunId,
              parentRecordId: factIdByPath.get(pathKey(location.parent)) ?? index.parentRecordId,
            },
            progress: {
              blockKind: progress.blockKind,
              invocationPath: progress.invocationPath,
              attempt: progress.attempt,
              ...(progress.frame === undefined ? {} : { frame: progress.frame }),
              ...(openedContainer === undefined ? {} : { container: openedContainer }),
              ...(position !== 'before' || index.lifecycle !== 'completed' || progress.result === undefined ? {} : { result: progress.result }),
            },
          });
        }
      }
      openedSeed = { ...seedAddress, definition: source.accepted.authoredDefinition, frozenChildren: source.accepted.frozenChildren,
        inputs: source.accepted.inputs, facts,
        ...(source.accepted.triggerEventValues === undefined ? {} : { triggerEventValues: source.accepted.triggerEventValues }) };
      startInputs = input.inputs ?? source.accepted.inputs;
    }
    const executionSeed: WorkflowRunExecutionSeedV1 | undefined = fromOccurrencePath
      ? occurrenceReplay && openedSeed ? { kind: 'replay', fromOccurrencePath, source: openedSeed }
        : testStep ? { kind: 'test_step', fromOccurrencePath, ...(openedSeed ? { source: openedSeed } : {}),
          ...(testStep.mockOutputs ? { mockOutputs: testStep.mockOutputs } : {}) } : undefined
      : undefined;
    const retainedReview = args.context.approvedActionReplay?.repositoryWorkflowReview;
    const reviewedSources = retainedReview === undefined ? undefined : WorkflowRepositoryRunReviewCustodyV1Schema.parse(retainedReview);
    if (reviewedSources && !args.context.presentUserApproval) throw workflowError('approval_required');
    const subject = reviewedSources ? reviewedSources.accepted.subject
      : replaySource ? replaySource.accepted.subject
      : input.subject ? await admitRunTriageSubject(input.subject, args.context) : undefined;
    const discussionOrigin = reviewedSources ? reviewedSources.accepted.origin?.discussion : await resolveDiscussion();

    if (!admittedTarget) throw workflowError('target_unavailable',
      actionStartTargetUnavailableV1(args.context, 'workflow_workspace', 'workspace_unavailable').details,
      'No folder was given for this Workflow to run in. Add --project-directory <path> with --machine-id <id>, or start it from a Session, whose folder it then uses.');
    let controller: ReturnType<typeof currentControllerAuthorization> | undefined;
    const readController = () => controller ??= currentControllerAuthorization(args, combined !== undefined);
    let missingAgents: WorkflowMissingAgentsV1 | undefined;
    const materialize = async () => {
      const prepared = managedWorkspace && !replaySource ? await managedWorkspace.prepare() : { project: admittedTarget, withoutFolder: false };
      const projectTarget = prepared.project;
      const needsWorkspaceAdmission = !replaySource && Boolean(deps.admitProjectWorkspace || projectTarget.sessionPlacement?.kind === 'in_place');
      const workspaceAdmissionPromise = needsWorkspaceAdmission
        ? measureActionStartPhaseV1(args.context, 'workflow_workspace', async () => {
          deps.assertCurrent?.();
          const admitted = await deps.admitProjectWorkspace?.({ projectTarget, executionTargetKind: executionTarget.kind, accountId,
            ...(prepared.withoutFolder ? { withoutFolder: true } : {}),
            ...(args.context.signal ? { signal: args.context.signal } : {}) });
          deps.assertCurrent?.();
          args.context.signal?.throwIfAborted();
          return admitted ?? { ok: false as const, code: 'workspace_unavailable' as const };
        })
        : Promise.resolve(null);
      let agentStartContext: ReturnType<typeof resolveActionAgentStartContextV1> | undefined;
      const readAgentStartContext = () => agentStartContext ??= resolveActionAgentStartContextV1(deps, args.context);
      const materializationPromise = deps.resolveMaterializationContext
        ? measureActionStartPhaseV1(args.context, 'workflow_materialization_context',
          () => deps.resolveMaterializationContext!(args, projectTarget, readAgentStartContext))
        : null;
      const repositoryFiles = new Map<string, Promise<WorkflowRepositoryDefinitionGetResultV1>>();
      let repository: Promise<WorkflowRepositoryRunSourceV1 | undefined> | undefined;
      const readRepository = async (workflow: string): Promise<WorkflowResolvedRepositoryDefinitionV1> => {
        if (!repositoryFiles.has(workflow)) {
          repositoryFiles.set(workflow, (async () => {
            repository ??= workspaceAdmissionPromise.then(admitted => admitted?.ok ? admitted.openRepository?.(ingressContext) : undefined);
            const checkout = await repository;
            if (!checkout) throw workflowError('source_unavailable');
            return await checkout.get(workflow);
          })());
        }
        const file = await repositoryFiles.get(workflow)!;
        const { title, description, definition: fileDefinition } = file.document;
        return { kind: 'repo', workflow, sourceKey: workflow, digest: file.digest, definition: fileDefinition,
          metadata: { title: title ?? file.path.slice(file.path.lastIndexOf('/') + 1), ...(description === undefined ? {} : { description }) } };
      };
      const resolvedDefinitionPromise = readStartDefinition(args, inputSource, ingressContext, replaySource, checkedInline, projectExisting, readRepository);
      // Attach rejection handlers so parallel failures never surface as unhandledRejection before ordered awaits.
      workspaceAdmissionPromise.catch(() => {});
      materializationPromise?.catch(() => {});
      resolvedDefinitionPromise.catch(() => {});

      const workspaceAdmission = await workspaceAdmissionPromise;
      if (workspaceAdmission?.ok === false) throw workflowError('target_unavailable', {
        ...actionStartTargetUnavailableV1(args.context, 'workflow_workspace', 'workspace_unavailable').details,
        errorCode: workspaceAdmission.code,
      });
      if (!replaySource && inputSource.kind === 'catalog' && !materializationPromise) {
        throw workflowError('source_unavailable');
      }
      const resolvedDefinition = (await resolvedDefinitionPromise)!;
      if (resolvedDefinition.kind === 'existing') return resolvedDefinition;
      let { definition, definitionValidation, metadata, source } = resolvedDefinition;
      if (revisionlessSavedReplaySource && sameStrictJsonValue(revisionlessSavedReplaySource, definition)) {
        throw workflowError('currentness_conflict');
      }
      if (!materializationPromise) {
        throw workflowError('target_unavailable', actionStartTargetUnavailableV1(args.context,
          'workflow_materialization_context', 'materialization_owner_unavailable').details);
      }
      let materialization = await materializationPromise;
      missingAgents = materialization.missingAgents;
      const readArtifactDefinition = materialization.effects.readWorkflowDefinition;
      materialization = { ...materialization, effects: { ...materialization.effects,
        readWorkflowDefinition: (ref) => resolveWorkflowDefinitionRefV1(formatWorkflowDefinitionRefV1(ref), {
          readRepository,
          readPluginWorkflows: deps.readPluginWorkflows,
          readArtifact: async (artifactId) => await readArtifactDefinition?.({ kind: 'artifact', artifactId }) ?? null,
          ...(args.context.signal ? { signal: args.context.signal } : {}),
        }),
      } };
      const preparedStart = prepareWorkflowRunStartV1({ definition, inputs: startInputs });
      const resolvedInputs = await resolveWorkflowContextInputsV1({ definition, inputs: preparedStart.inputs,
        originSessionId, resolveSessionTarget: materialization.effects.resolveSessionTarget });
      for (const field of definition.inputs ?? []) {
        if (!field.inputType || resolvedInputs[field.name] === undefined) continue;
        const hint = workflowInputToFieldHint(field);
        const type = 'pluginId' in field.inputType ? await deps.inputTypeDeps?.resolveInputType?.(field.inputType, args.context) : undefined;
        args.context.signal?.throwIfAborted();
        const schema = validateInputFieldSchema({ field: hint, value: resolvedInputs[field.name]!, type });
        if (schema.status !== 'valid') throw workflowError(schema.reasonCode);
        let options: readonly InputOption[] | undefined;
        if (readInputFieldOptionsConstraint(hint, type).kind === 'dynamic') {
          const result = await resolveInputTypeOptions({ deps: deps.inputTypeDeps ?? {}, ctx: args.context, identity: field.inputType,
            ...(originSessionId ? { sessionId: originSessionId } : {}),
            readFailure: result => {
              const parsed = ActionExecuteFailureSchema.safeParse(result);
              return parsed.success ? parsed.data : null;
            },
          });
          if (!result.ok) throw workflowError(result.errorCode ?? 'input_type_options_unavailable');
          options = result.result;
        }
        const validation = validateInputFieldValue({ field: hint, value: resolvedInputs[field.name]!, type, options });
        if (validation.status !== 'valid') throw workflowError(validation.reasonCode);
        if ('hostType' in field.inputType) resolvedInputs[field.name] = validation.value;
        args.context.signal?.throwIfAborted();
        if (type && 'pluginId' in field.inputType) {
          const current = await deps.inputTypeDeps?.resolveInputType?.(field.inputType, args.context);
          args.context.signal?.throwIfAborted();
          if (!current || current.occurrenceId !== type.occurrenceId) throw workflowError('input_type_retired');
        }
      }
      const prepare = workspaceAdmission?.prepareWorkspace
        ?? (deps.prepareWorkspace ? (definition: WorkflowDefinitionV1) => deps.prepareWorkspace!({ projectTarget, definition }) : undefined);
      if (!replaySource && !prepare) throw workflowError('target_unavailable', actionStartTargetUnavailableV1(args.context,
        'workflow_workspace', 'workspace_unavailable').details);
      const preparedWorkspace = replaySource ? { ok: true as const, workspaceTarget: replaySource.accepted.workspaceTarget }
        : await measureActionStartPhaseV1(args.context, 'workflow_workspace', async () => {
          const result = await prepare!(definition);
          if (workspaceAdmission) deps.assertCurrent?.();
          args.context.signal?.throwIfAborted();
          return result;
        });
      if (!preparedWorkspace.ok) throw workflowError('target_unavailable', {
        ...actionStartTargetUnavailableV1(args.context, 'workflow_workspace', 'workspace_unavailable').details,
        errorCode: preparedWorkspace.code,
      });
      if (combinedPlacement?.receiverRunId) {
        const { project, sessionPlacement } = preparedWorkspace.workspaceTarget;
        if (sessionPlacement) throw combinedRunPlacementMismatch();
        assertRunResourceRestriction({ externalActionTarget: { kind: 'machine', machineId: combinedPlacement.project.machineId,
          project: combinedPlacement.project } }, { machineId: project.machineId, project }, deps.normalizeAbsolutePath);
      }
      const { projectFiles } = readSessionPlacementProjectFilesV1(preparedWorkspace.workspaceTarget.sessionPlacement,
        preparedWorkspace.workspaceTarget.projectFiles ?? (managedWorkspace ? undefined : input.managedProjectFiles));
      const controller = readController();
      materialization = { ...materialization, effects: { ...materialization.effects,
        admitSessionAuthority: async target => {
          const context = args.context;
          if (context.serverId && !isSameHome(context, target.address.serverId)) return false;
          // Starter targets spend start authority; Workflow callers below consume
          // their existing accepted invocation scope instead of a read grant.
          if (controller.principal.kind === 'session' && context.actionCaller?.kind !== 'workflowRun') {
            const authority = await resolveActionAgentStartContextV1(deps, context, target.address.sessionId);
            const admission = admitActionAgentStartV1(context, { kind: 'session_target', targetSessionId: target.address.sessionId,
              targetMachineId: target.machineId }, authority);
            if (!admission.ok) throw createActionExecuteFailureError(admission.error);
            return true;
          }
          const failure = await resolveActionCurrentSessionScopeFailure('workflow.run.start', {
            sessionId: target.address.sessionId, serverId: target.address.serverId,
          }, controller.principal.kind === 'session' ? { ...context, surface: 'agent' } : context, { sessionId: 'current_session' }, {
            resolveAgentStartContext: deps.resolveAgentStartContext,
            sessionList: deps.sessionList ?? (async () => { throw new Error('session_scope_unavailable'); }),
            sessionRead: deps.sessionRead,
            resolveServerProfileScopeId: deps.resolveServerProfileScopeId,
          }, undefined, undefined, workflowStartSessionScope);
          return failure === null;
        },
      } };
      let reportPolicy: FollowPolicyV1 | undefined;
      if (resultDelivery?.kind === 'originating_session') {
        if (!deps.resolveRunReportPolicy) throw workflowError('content_unavailable');
        const resolvedReportPolicy = await deps.resolveRunReportPolicy(args);
        try {
          reportPolicy = FollowPolicyV1Schema.parse(resolvedReportPolicy);
        } catch {
          args.context.signal?.throwIfAborted();
          throw workflowError('content_unavailable');
        }
      }
      const callerAuthorization = args.context.externalActionExecutionAuthorization;
      const callerBinding = callerAuthorization?.binding;
      const requesterAccount = callerAuthorization?.requesterAccountProjection;
      const requesterAccountId = callerBinding ? readAuthenticatedActionRequesterAccountIdV1(callerBinding) : null;
      const directPersonSurface = args.context.surface === 'ui'
        ? isHomeKeptRunStartV1(callerBinding) || args.context.authority === 'present_user' && callerBinding && 'authentication' in callerBinding
          && callerBinding.authentication.kind === 'account'
        : args.context.surface === 'cli' && !args.context.sessionInputSource
          && !args.context.causalPermissionAuthority && !args.context.rpcSessionAuthorization;
      // Only the receiving host's privately admitted Account custody can stamp a
      // direct person. The worker bearer, Run owner and public inputs cannot.
      // A plugin's Action that a person ran starts the Run for that person; it stays the plugin's call.
      const personPluginStart = args.context.surface === 'plugin' && args.context.actionCaller?.kind === 'plugin'
        && resolveWorkflowRunStartedByForActionCallerV1(args.context.actionCaller) === 'user'
        && !args.context.sessionInputSource && !args.context.causalPermissionAuthority && !args.context.rpcSessionAuthorization;
      // The App sends the Action pressed on a plugin's page as one call; its page alone names the press, never an Action called in turn.
      const pageCaller = personPluginStart && args.context.actionCaller?.kind === 'plugin' ? args.context.actionCaller.initiatingCaller : undefined;
      const requestedActionId = pageCaller?.kind === 'plugin' && pageCaller.startedBy === 'user'
        ? ACTION_INVOKE_ACTION_ID_V1 : 'workflow.run.start';
      // For one Session the receiving host records that same press as the request behind the Run. Any other recorded request is another cause.
      const recordedRequest = args.context.actionRequestAttributionV1;
      const recordsThisPress = requestedActionId === ACTION_INVOKE_ACTION_ID_V1 && recordedRequest?.origin === null
        && requesterAccountId !== null && recordedRequest.requestRef === callerBinding?.requestId
        && recordedRequest.requester?.accountId === requesterAccountId
        && recordedRequest.requester.serverId === callerBinding.serverIdentityId;
      const directPerson = (!recordedRequest || recordsThisPress)
        && (directPersonSurface && args.context.actionCaller?.kind === 'host' || personPluginStart);
      const authenticatedStarter = directPerson
        ? callerBinding?.actionId === (combined?.parent.actionId
          ?? readHostReviewedChildRootV1(args.context, args.actionId, input)?.actionId ?? requestedActionId)
        && 'authentication' in callerBinding
        && requesterAccountId
        && !callerBinding.sessionActionOrigin && !callerBinding.workflowActionOrigin
        && requesterAccount?.accountId === requesterAccountId
        && await requesterAccount.isCurrent()
        ? { requestRef: callerBinding.requestId,
          requester: { serverId: callerBinding.serverIdentityId, accountId: requesterAccountId } }
        : !callerAuthorization ? await deps.resolveLocalAuthenticatedStarter?.(args.context) : undefined
        : undefined;
      let replaySnapshot = replaySource?.accepted;
      const agentEditedSteps = seededSource !== undefined && inputSource.kind === 'inline' && usesAgentApprovalDefault(args.context)
        && !matchesWorkflowAcceptedDefinitionV1(seededSource.accepted.authoredDefinition, normalizedInline);
      // A Run started again keeps what was chosen for its trigger. That choice was for the steps that ran, so with
      // steps an Agent brings along it can only still ask.
      const previousSource = previousOrigin?.actionPolicy?.approvalProfileSource;
      const triggerPolicy = previousOrigin?.actionPolicy && (previousSource === 'trigger' || previousSource === 'outside_start')
        && (!agentEditedSteps || isExternalRestrictedApprovalProfileIdV1(previousOrigin.actionPolicy.approvalProfileId))
        ? previousOrigin.actionPolicy : undefined;
      const { approvalProfileId } = triggerPolicy ?? args.context;
      const approvalProfileSource = triggerPolicy ? previousSource : args.context.workflowApprovalProfileSource;
      const approvalProfileTeamOrGroupDerived = triggerPolicy ? undefined : args.context.approvalProfileTeamOrGroupDerived;
      if (replaySnapshot) {
        // A new Run reuses the frozen program, not its previous
        // requester. Retain the origin location without editing the prior Run.
        const { actionRequestAttributionV1: _priorCause, authenticatedStarterV1: _priorStarter,
          startApprovedBy: _priorApproval, invokedByOwner: _priorPress, outsideStartSourceKind: _priorOutsideStart, newSessionApprovalProfileId: _priorSessionDefault,
          ...origin } = replaySnapshot.origin ?? { kind: 'direct' as const };
        const { approvalProfileId: _priorProfile, approvalProfileSource: _priorProfileSource,
          approvalProfileTeamOrGroupDerived: _priorDerivedProfile, ...actionPolicy } = origin.actionPolicy
          ?? { authority: args.context.authority ?? 'account_automation' as const };
        const { executionSeed: _priorSeed, ...base } = 'executionSeed' in replaySnapshot ? replaySnapshot : { ...replaySnapshot, executionSeed: undefined };
        replaySnapshot = { ...base, origin: { ...origin,
          actionPolicy: { ...actionPolicy,
            // A person who starts it again brings the approvals they chose for where they press.
            ...(authenticatedStarter && args.context.surface ? { surface: args.context.surface } : {}),
            ...(authenticatedStarter && args.context.actionsSettings ? { actionsSettings: args.context.actionsSettings } : {}),
            ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
            ...(approvalProfileId === undefined || approvalProfileSource === undefined ? {} : { approvalProfileSource }),
            ...(approvalProfileTeamOrGroupDerived === undefined ? {} : { approvalProfileTeamOrGroupDerived }) },
          ...(authenticatedStarter ? { authenticatedStarterV1: authenticatedStarter } : {}),
          ...(args.context.actionRequestAttributionV1 ? { actionRequestAttributionV1: args.context.actionRequestAttributionV1 } : {}) } };
      }
      const originActionsSettings = args.context.actionsSettings ? { ...args.context.actionsSettings } : undefined;
      // Profile bodies remain in the held Artifact catalog, never frozen Run rules.
      const materialized = await measureActionStartPhaseV1(args.context, 'workflow_materialization',
        () => materializeWorkflowAcceptedSnapshotV1({
        definition, definitionValidation, ...materialization,
        ...(ingressContext ? { ingressContext } : {}),
        roleOverrides: input.roleOverrides,
        ...(replaySnapshot && replayRequest ? { replay: { snapshot: replaySnapshot, reviewScope: replayRequest.scope,
          anotherRound: replayRequest.intent === 'another_round',
          ...(replayRequest.agentOverride ? { agentOverride: replayRequest.agentOverride } : {}) } } : {}),
        admission: args.context.surface === 'agent' ? { kind: 'agent',
        admitRun: async ({ permissionCeiling, frozenChildrenSavedBy }) => admitActionAgentStartV1(args.context, {
          kind: 'workflow_run', facts: { machineId: projectTarget.machineId, directory: projectTarget.directory,
            permissionMode: permissionCeiling }, ...(originSessionId ? { targetSessionId: originSessionId } : {}),
        }, await resolveActionAgentStartContextV1(deps, args.context, undefined, { purpose: 'workflow_scope', readBotPause: true }),
        readWorkflowStepPlacement(args.context, source, frozenChildrenSavedBy)),
        admitLeaf: async (leaf, facts) => {
          const resolvedAgentContext = await readAgentStartContext();
          const resolved = resolvedAgentContext && !('ok' in resolvedAgentContext) && facts.role ? { ...resolvedAgentContext,
            roles: { ...resolvedAgentContext.roles, [facts.role.roleId]: facts.role } } : resolvedAgentContext;
          return admitActionAgentStartV1(args.context, readWorkflowRunLeafStartRequestV1(leaf), resolved,
            readWorkflowStepPlacement(args.context, source, facts.frozenChildrenSavedBy));
        } } : { kind: 'user' },
        context: {
        actionCaller: args.context.actionCaller ?? { kind: 'host' },
        ...(metadata ? { metadata } : {}), source, inputs: resolvedInputs, machineId: projectTarget.machineId,
        ...(subject === undefined ? {} : { subject }),
        executionTarget,
        workspaceTarget: { ...preparedWorkspace.workspaceTarget, ...(projectFiles ? { projectFiles } : {}) },
        origin: { kind: 'direct', ...(originSessionId ? { originSessionId } : {}),
          ...(discussionOrigin ? { discussion: discussionOrigin } : {}),
          ...(authenticatedStarter ? { authenticatedStarterV1: authenticatedStarter } : {}),
          actionPolicy: { ...(args.context.surface ? { surface: args.context.surface } : {}),
            authority: args.context.authority ?? 'account_automation',
            ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
            ...(approvalProfileId === undefined || approvalProfileSource === undefined ? {} : { approvalProfileSource }),
            ...(approvalProfileTeamOrGroupDerived === undefined ? {} : { approvalProfileTeamOrGroupDerived }),
            ...(originActionsSettings ? { actionsSettings: originActionsSettings } : {}) },
          ...(args.context.actionRequestAttributionV1 ? { actionRequestAttributionV1: args.context.actionRequestAttributionV1 } : {}) },
        authorization: { principal: controller.principal,
          ...('externalActionExecutionAuthorization' in controller ? {
            externalActionExecutionAuthorization: controller.externalActionExecutionAuthorization,
            ...('reviewedChild' in controller ? { reviewedChild: controller.reviewedChild } : {}),
          } : {}),
          ...('sourceAuthority' in controller ? { sourceAuthority: controller.sourceAuthority } : {}) },
        ...(resultDelivery?.kind === 'originating_session' && originSessionId ? {
          resultDelivery: {
            kind: 'originating_session',
            originSessionId,
            reportPolicy,
          },
        } : {}),
        ...(resultDelivery?.kind === 'originating_discussion' && discussionOrigin ? {
          resultDelivery: { kind: 'originating_discussion', ...discussionOrigin },
        } : {}),
        },
      }));
      if (!materialized.ok) {
        if (materialized.error.code === 'target_unavailable' && 'reason' in materialized.error)
          args.context.recordActionStartDiagnostic?.({ phase: 'workflow_materialization', refusalReason: materialized.error.reason });
        throw createActionExecuteFailureError({ ok: false, effectAttempted: false,
          errorCode: materialized.error.code, error: materialized.error.code, details: materialized.error });
      }
      // A step that would be refused refuses the start, before the steps ahead of it do half the work. An Action whose
      // answer depends on its input is asked only when that input is already known; the step itself asks it otherwise.
      for (const { kind, actionId, actionInput } of materialized.snapshot.materializedLeaves) {
        const action = kind === 'action' ? ActionIdSchema.safeParse(actionId).data : undefined;
        if (!action || (typeof getActionSpec(action).changesAccount === 'function'
          && (actionInput === undefined || hasUnresolvedWorkflowValueV1(actionInput)))) continue;
        const refusal = readActionAccountChangeRefusalV1(action, actionInput, args.context);
        if (refusal) throw createActionExecuteFailureError({ ...refusal, effectAttempted: false });
      }
      // An installed plugin's Action says so in its declaration; one that decides by its input answers in the step.
      const contributedRefusal = readAccountChangeRefusalV1(args.context);
      const contributedIds = contributedRefusal ? new Set(materialized.snapshot.materializedLeaves.flatMap(leaf => {
        const identity = leaf.kind === 'action' && leaf.actionId ? parseQualifiedPluginActionId(leaf.actionId) : null;
        return identity ? [formatQualifiedPluginActionId(identity)] : [];
      })) : [];
      for (const id of contributedIds) {
        const definition = (await deps.listContributedActionDefinitions?.({ id }, args.context))?.[0];
        if (contributedRefusal && definition && pluginActionDeclarationAlwaysNeedsAccountOwner(definition)) {
          throw createActionExecuteFailureError({ ...contributedRefusal, effectAttempted: false });
        }
      }
      if (executionSeed?.kind === 'test_step') {
        const locate = createWorkflowAuthoredOccurrenceLocatorV1(materialized.snapshot.authoredDefinition, materialized.snapshot.frozenChildren);
        if (!resolveWorkflowExecutionSeedTargetV1(locate, executionSeed.fromOccurrencePath, executionSeed.kind)) {
          throw workflowError('invalid_input');
        }
      }
      const reviewedFiles = await Promise.all(repositoryFiles.values());
      // On the person's own computer an Agent starts with that computer's sign-in. The steps of a Workflow they saved are
      // theirs, and so are the fields they declared in it. Steps or role changes that a limited token brings along could
      // make the Agent do more than the token may, so say so now instead of in the failed Run.
      const startsPersonsOwnSteps = rawSource.kind !== 'inline' && !input.roleOverrides?.length
        && reviewedFiles.every(file => file.consent === 'trusted');
      if (callerBinding && !('authentication' in callerBinding) && callerBinding.accountId === callerBinding.custodianAccountId
        && isApiTokenGrantRestrictedV1(callerBinding.grant) && (callerBinding.grant.oauth !== undefined || !startsPersonsOwnSteps)
        && materialized.snapshot.materializedLeaves.some(workflowStepStartsAgentV1)) {
        throw createActionExecuteFailureError({ ok: false, effectAttempted: false,
          errorCode: 'credential_scope_denied',
          error: "A limited API token can start an Agent on your own computer only from a Workflow you saved, without steps or role changes of its own. Use a full-access token for this Workflow.",
          details: { reason: 'run_agent_start_not_granted' satisfies ApiTokenGrantDenialReasonV1 } });
      }
      // A file nobody approved is what the starter could have sent inline, and gets the same answer.
      for (const { consent, document } of reviewedFiles) {
        const refusal = consent === 'trusted' ? null
          : readActionAccountChangeRefusalV1(args.actionId, { source: { definition: document.definition } }, args.context);
        if (refusal) throw createActionExecuteFailureError({ ...refusal, effectAttempted: false });
      }
      const repositoryDigests = reviewedFiles.length > 0
        ? Object.fromEntries(reviewedFiles.map(file => [file.workflow, file.digest])) : replaySnapshot?.repositoryDigests;
      const snapshot = { ...materialized.snapshot, ...(repositoryDigests ? { repositoryDigests } : {}),
        ...(executionSeed ? { executionSeed } : {}),
        ...(openedSeed?.triggerEventValues === undefined ? {} : { triggerEventValues: openedSeed.triggerEventValues }) };
      if (!reviewedFiles.some(file => file.consent !== 'trusted')) return { kind: 'prepared' as const, snapshot };
      // The approved review replays this snapshot without another look at the computer.
      const missing = missingAgents?.refusal();
      if (missing) throw workflowError('target_unavailable', missing);
      const trust = await (await repository)?.captureTrust?.();
      return { kind: 'prepared' as const, snapshot,
        repositoryReview: { files: reviewedFiles, accepted: snapshot, ...(trust ? { trust } : {}) } };
    };
    const preparedStart = reviewedSources ? { kind: 'prepared' as const, snapshot: reviewedSources.accepted } : await materialize();
    if (preparedStart.kind === 'existing') return preparedStart.prepared;
    const { snapshot } = preparedStart;
    const repositoryReview = 'repositoryReview' in preparedStart ? preparedStart.repositoryReview : undefined;
    const admittedCallerMode = readController().effectivePermissionMode;
    return { snapshot, ...(repositoryReview ? { repositoryReview } : {}), execute: async context => {
      args = { ...args, context };
      context.signal?.throwIfAborted();
      if (repositoryReview || reviewedSources && !context.presentUserApproval) throw workflowError('approval_required');
      const missing = await missingAgents?.install(context.signal);
      if (missing) throw workflowError('target_unavailable', missing);
      if (replaySource) await prepareRunRecipients(replayRequest!.runId, replaySource.enc,
        replaySource.snapshot.keyCensus, () => replaySource.accepted.visibleTeamId, context.signal);
      let accepted = snapshot;
      // An Agent asked and the owner said yes. Somebody else's yes in a shared Session doesn't speak for the owner.
      if (accepted.origin && !accepted.origin.authenticatedStarterV1
        && readApprovingAccountId(args.context, combined?.parent ?? args) === accountId) {
        accepted = { ...accepted, origin: { ...accepted.origin, startApprovedBy: { accountId } } };
      }
      // Only the exact witnessed parent review covers its materialized children.
      // Ordinary starts and unsupported deferred/live-only inputs keep per-child approval.
      if (combined || args.context.presentUserApproval) {
        const steps = readWorkflowApprovedOperationSteps(accepted);
        if (combined && steps.length === 0) throw workflowError('approval_required');
        if (steps.length > 0) {
          try {
            accepted = await prepareWorkflowApprovedOperationSnapshot({ snapshot: accepted,
              parent: combined ? { actionId: combined.parent.actionId,
                input: WorkflowApprovedOperationV1Schema.shape.parent.shape.input.parse(combined.parent.input) }
                : { actionId: args.actionId, input: WorkflowApprovedOperationV1Schema.shape.parent.shape.input.parse(args.input) },
              steps, context: args.context });
          } catch (error) {
            if (combined || !(error instanceof Error && 'code' in error && error.code === 'approval_required')) throw error;
          }
        }
      }
      const discussionRound = readWorkflowDiscussionRoundBindingV1(accepted);
      if (!('origin' in accepted)) throw workflowError('invalid_input');
      const startChoicesReceipt = 'heldRun' in enc && enc.heldRun.runId === input.runId
        ? enc.heldRun.birth.startChoicesReceipt : undefined;
      if (startChoicesReceipt) accepted = { ...accepted, startChoicesReceipt };
      if (!assertNonEscalatingPermissionMode({ requestedMode: accepted.authorization.admittedPermissionCeiling,
        callerMode: admittedCallerMode }).ok) throw workflowError('run_access_denied');
      if (reviewedSources && !requesterConfirmation) await deps.approveRepositoryReview?.(reviewedSources, context);
      if (replaySource) replayAccepted = accepted;
      const sourceArtifactId = accepted.source.kind === 'saved' || accepted.source.kind === 'automation'
        ? accepted.source.definitionId ?? null
        : accepted.source.kind === 'inline' ? accepted.source.sourceArtifactId ?? replaySource?.snapshot.run.sourceArtifactId ?? null : null;
      const census = enc.witness.mode === 'e2ee'
        ? admissionCensus ?? WorkflowRunRecipientCensusResponseV1Schema.parse(await deps.storage.execute({ operation: 'run-key.census',
          runId: input.runId, sourceArtifactId, ...(visibleTeamId !== undefined ? { visibleTeamId } : {}),
          ...(executionAdmission ? { executionAdmission } : {}) }, args.context.signal ? { signal: args.context.signal } : {}))
        : undefined;
      // A repeated Run stays with the Team its source names. That Team and the caller's own choice are this device's knowledge.
      const confirmedTeamId = await confirmWorkflowRunTeamV1({ census, workflowId: sourceArtifactId, signal: args.context.signal,
        named: testStep ? null : occurrenceReplay ? previous?.accepted.visibleTeamId : inputSource.kind === 'saved' || inputSource.kind === 'inline' && inputSource.visibleTeamId !== undefined
          ? inputSource.visibleTeamId : previous?.accepted.visibleTeamId,
        ...(deps.isWorkflowSharedWithTeam ? { isSharedWithTeam: deps.isWorkflowSharedWithTeam } : {}) });
      if (confirmedTeamId) accepted = { ...accepted, visibleTeamId: confirmedTeamId };
      const prepared = await prepareWorkflowRunDataKeyV1({ accountId, encryption: enc, ...(census ? { census } : {}),
        ...(confirmedTeamId ? { visibleTeamId: confirmedTeamId } : {}),
        homeId: context.serverIdentityId ?? await resolveCensusHome(census, args.context.signal), randomBytes: deps.randomBytes });
      const { acceptedEnvelope, displayEnvelope, hasCleanup } = sealWorkflowRunAcceptedEnvelopesV1({
        ...sealMode({ witness: enc.witness, runCrypto: prepared.runCrypto }, deps.randomBytes),
        accountId, runId: input.runId, acceptedSnapshot: accepted,
      });
      const subjectIndex = await readSubjectIndex(accepted.subject, args.context);
      const requesterScope = { scopeId: input.runId, machineId: accepted.machineId };
      await deps.workflowRequesterCustody?.retain(requesterScope);
      let result: Readonly<Record<string, unknown>>;
      try {
        result = record(await deps.storage.execute({
          operation: 'admit', runId: input.runId, origin: projectAcceptedOrigin(accepted.origin), machineId: requesterScope.machineId,
          ...(subjectIndex === undefined ? {} : { subjectIndex }),
          ...(input.managedCreation ? { managedCreation: input.managedCreation } : {}),
          accountCurrentness: enc.witness, acceptedEnvelope, displayEnvelope, hasCleanup,
          sourceArtifactId,
          recipientKeyEnvelopes: prepared.recipientKeyEnvelopes,
          ...(census ? { visibleTeamId: census.visibleTeamId } : visibleTeamId !== undefined ? { visibleTeamId } : {}),
          ...(executionAdmission ? { executionAdmission } : {}),
          ...(resultDelivery ? { resultDelivery } : {}),
          ...(discussionRound ? { discussionRoundPattern: discussionRound.pattern } : {}),
          ...(discussionOrigin ? { discussionTargetSessionIds: [...new Set(accepted.materializedLeaves
            .flatMap(listWorkflowAcceptedLeafSelectionsV1).flatMap(leaf => leaf.kind === 'step'
              && leaf.selection.conversation?.kind === 'existing_session' ? [leaf.selection.conversation.sessionId] : []))] } : {}),
        }, {
          ...(args.context.signal ? { signal: args.context.signal } : {}),
          publisherMachineId: requesterScope.machineId,
        }));
      } catch (error) {
        const responseCode = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
        const errorCode = (error as { code?: unknown })?.code;
        if (responseCode === 'currentness_conflict' || errorCode === 'currentness_conflict') {
          // Another admission may have won the caller-allocated Run id race. The
          // accepted E2EE envelope is randomized, so only the Action host can
          // reopen the committed snapshot and compare semantic correspondence.
          const existing = await projectExisting().catch((rejoinError: unknown) => {
            if (!isNotFound(rejoinError)) throw rejoinError;
            // A stale admission can fail before creating any Run to rejoin.
            // Preserve the server's typed refusal in that case.
            return undefined;
          });
          if (existing) {
            const result = WorkflowActionOutputSchemasV1['workflow.run.start'].parse(await existing.execute(args.context));
            if (isTerminalAutomationRunStateV3(result.run.state) && result.run.workflowCustodyState !== 'pending') {
              await deps.workflowRequesterCustody?.retire(requesterScope, { signal: args.context.signal });
            }
            return result;
          }
        }
        // A lost reply may already have queued the Run. Only a received client
        // refusal proves there is no new admitted work needing this custody.
        if (isConfirmedActionWriteRefusal(error)) {
          await deps.workflowRequesterCustody?.retire(requesterScope, { signal: args.context.signal });
        }
        translateStorageError(error, { unconfirmedWrite: 'workflow_outcome_unresolved' });
      }
      if (reviewedSources && requesterConfirmation) await deps.approveRepositoryReview?.(reviewedSources, context);
      const run = WorkflowRunSummaryV1Schema.parse(result.run);
      return WorkflowActionOutputSchemasV1['workflow.run.start'].parse({ run: { ...run,
        origin: projectAcceptedOrigin(accepted.origin, run.origin) }, admission: result.kind });
    } };
  };
  const start = async (args: WorkflowActionExecuteArgs<'workflow.run.start'>, ingressContext?: WorkflowIngressContextV1,
    combined?: WorkflowCombinedRunStartV1) => await (await prepareStart(args, ingressContext, combined)).execute(args.context);

  /** Opens one row's private progress under its exact row binding. */
  const openProgress = (
    runId: string,
    index: WorkflowRunInvocationIndexV1,
    rawEnvelope: unknown,
    resolvedEncryption: Readonly<{ accountId: string; enc: WorkflowRunEncryptionV1 }>,
  ) => {
    const envelope = typeof rawEnvelope === 'string' ? parseWorkflowStoredContentEnvelopeV1(rawEnvelope) : null;
    const opened = envelope && openWorkflowProgressStoredEnvelopeV1({
      ...openMode(resolvedEncryption.enc),
      envelope,
      binding: {
        v: 1, purpose: 'invocation_progress', accountId: resolvedEncryption.accountId, runId,
        recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
        memberOrdinal: index.memberOrdinal, attempt: index.attempt,
      },
    });
    if (!opened) throw workflowError('content_unavailable');
    if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
    return WorkflowProgressEnvelopeV1Schema.parse(opened.content);
  };

  const readPriorProgress = async (
    runId: string,
    invocationId: string,
    resolvedEncryption: Readonly<{
      accountId: string;
      enc: WorkflowRunEncryptionV1;
    }>,
    signal?: AbortSignal,
    prefetched?: Promise<unknown>,
  ) => {
    const { accountId, enc } = resolvedEncryption;
    let detail: unknown;
    try {
      detail = await (prefetched ?? deps.storage.execute({ operation: 'invocations.get', runId, invocationId }, signal ? { signal } : {}));
    } catch (error) {
      translateStorageError(error);
    }
    const body = record(detail);
    const invocation = record(body.invocation);
    const index = WorkflowRunInvocationIndexV1Schema.parse(invocation.index);
    return {
      accountId,
      enc,
      index,
      parentRevision: readProgressParentRevision(invocation.parentRevision),
      progress: openProgress(runId, index, invocation.contentEnvelope, resolvedEncryption),
    };
  };

  const readAdmissionReview = async (runId: string, invocationId: string, signal?: AbortSignal) => {
    let raw: unknown;
    try {
      raw = await deps.storage.execute({ operation: 'invocations.get', runId, invocationId }, signal ? { signal } : {});
    } catch (error) {
      translateStorageError(error);
    }
    const body = record(raw);
    const census = WorkflowRunRecipientCensusResponseV1Schema.parse(body.keyCensus);
    const exact = record(body.invocation);
    const index = WorkflowRunInvocationIndexV1Schema.parse(exact.index);
    if (census.runId !== runId || index.id !== invocationId || index.runId !== runId || typeof exact.contentEnvelope !== 'string')
      throw workflowError('content_unavailable');
    const key = await resolveWorkflowRunDataKeyV1({ encryption: await readEncryption(signal), census });
    if (key.kind !== 'available') throw workflowError(key.reason);
    const progress = openProgress(runId, index, exact.contentEnvelope, { accountId: census.ownerAccountId, enc: key.encryption });
    if (!WorkflowPrAdmissionReviewFactsV1Schema.safeParse(progress.input).success) throw workflowError('content_unavailable');
    return { index, progress, parentRevision: readProgressParentRevision(exact.parentRevision),
      contentEnvelope: exact.contentEnvelope, census };
  };

  function readProgressParentRevision(value: unknown): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw workflowError('content_unavailable');
    return value;
  }

  // Reuse the same scoped graph shape whether read via full scan or targeted recovery lineage.
  type PriorInvocationRow = Awaited<ReturnType<typeof readPriorProgress>>;
  type InvocationGraph = Map<string, PriorInvocationRow> & {
    currentParents: Map<string, string | null>;
    resolveInvocation?: (id: string) => Promise<PriorInvocationRow | undefined>;
  };

  // The same storage-side byte budget bounds the index and private progress sidecar together.
  const readRunInvocationProgressPage = async (
    runId: string,
    cursor: string | undefined,
    signal?: AbortSignal,
    filter?: Readonly<{
      parentRecordId?: string | null;
      memberOrdinal?: string;
      lifecycles?: readonly WorkflowInvocationLifecycleV1[];
      invocationIds?: readonly string[];
      indexOnly?: boolean;
    }>,
  ) => {
    try {
      return record(await deps.storage.execute({
        operation: 'invocations.list', runId, ...(filter?.indexOnly ? {} : { progressEnvelopes: true }),
        ...(filter && Object.hasOwn(filter, 'parentRecordId') ? { parentRecordId: filter.parentRecordId } : {}),
        ...(filter?.memberOrdinal !== undefined ? { memberOrdinal: filter.memberOrdinal } : {}),
        ...(filter?.lifecycles !== undefined ? { lifecycles: filter.lifecycles } : {}),
        ...(filter?.invocationIds !== undefined ? { invocationIds: filter.invocationIds } : {}),
        ...(cursor ? { cursor } : {}),
        pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
      }, signal ? { signal } : {}));
    } catch (error) {
      translateStorageError(error);
    }
  };

  const readRecoveryProgress = async (
    runId: string,
    invocationIds: readonly string[],
    revision: number,
    encryption: Readonly<{ accountId: string; enc: WorkflowRunEncryptionV1 }>,
    signal?: AbortSignal,
  ): Promise<PriorInvocationRow[]> => {
    const remaining = new Set(invocationIds);
    const rows = new Map<string, PriorInvocationRow>();
    let cursor: string | undefined;
    do {
      const page = await readRunInvocationProgressPage(runId, cursor, signal, { invocationIds });
      if (!Array.isArray(page.invocations)) throw workflowError('content_unavailable');
      const parentRevision = readProgressParentRevision(page.parentRevision);
      if (parentRevision !== revision) throw workflowError('currentness_conflict');
      const envelopes = page.invocations.length ? record(page.progressEnvelopesByInvocationId) : {};
      for (const raw of page.invocations) {
        const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
        if (index.runId !== runId || !remaining.delete(index.id)) throw workflowError('content_unavailable');
        rows.set(index.id, { ...encryption, index, parentRevision,
          progress: openProgress(runId, index, envelopes[index.id], encryption) });
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);
    if (remaining.size > 0) throw workflowError('run_not_found');
    return invocationIds.map(id => rows.get(id)!);
  };

  const readInvocationGraph = async (
    runId: string,
    resolvedEncryption: Readonly<{ accountId: string; enc: WorkflowRunEncryptionV1 }>,
    signal?: AbortSignal,
    seed?: PriorInvocationRow,
  ): Promise<InvocationGraph> => {
    const graph = new Map<string, PriorInvocationRow>();
    if (seed) graph.set(seed.index.id, seed);
    let cursor: string | undefined;
    do {
      const page = await readRunInvocationProgressPage(runId, cursor, signal);
      if (!Array.isArray(page.invocations)) throw workflowError('content_unavailable');
      const envelopes = page.invocations.length > 0 ? record(page.progressEnvelopesByInvocationId) : {};
      for (const raw of page.invocations) {
        const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
        if (index.runId !== runId) throw workflowError('content_unavailable');
        const prior = graph.get(index.id);
        if (prior) {
          if (prior.index.lifecycle !== index.lifecycle || prior.index.contentRevision !== index.contentRevision) {
            throw workflowError('currentness_conflict');
          }
          continue;
        }
        graph.set(index.id, {
          accountId: resolvedEncryption.accountId,
          enc: resolvedEncryption.enc,
          index,
          parentRevision: readProgressParentRevision(page.parentRevision),
          progress: openProgress(runId, index, envelopes[index.id], resolvedEncryption),
        });
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);
    return resolveCurrentInvocationGraph(graph);
  };

  const readSeedInvocationGraph = async (
    runId: string,
    attemptId: string,
    encryption: Readonly<{ accountId: string; enc: WorkflowRunEncryptionV1 }>,
    branchFrameDepths: readonly boolean[],
    signal?: AbortSignal,
  ): Promise<InvocationGraph> => {
    const indexById = new Map<string, WorkflowRunInvocationIndexV1>();
    const indexPages: WorkflowRunInvocationIndexV1[][] = [];
    const children = new Map<string | null, WorkflowRunInvocationIndexV1[]>();
    let cursor: string | undefined;
    do {
      const page = await readRunInvocationProgressPage(runId, cursor, signal, { indexOnly: true });
      if (!Array.isArray(page.invocations)) throw workflowError('content_unavailable');
      const pageIndexes = page.invocations.map(raw => WorkflowRunInvocationIndexV1Schema.parse(raw));
      indexPages.push(pageIndexes);
      for (const index of pageIndexes) {
        if (index.runId !== runId) throw workflowError('content_unavailable');
        indexById.set(index.id, index);
        const members = children.get(index.parentRecordId) ?? [];
        members.push(index);
        children.set(index.parentRecordId, members);
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);

    let index = indexById.get(attemptId);
    if (!index) throw workflowError('invalid_input');
    const cut: bigint[] = [];
    const seen = new Set<string>();
    for (;;) {
      if (seen.has(index.id)) throw workflowError('content_unavailable');
      seen.add(index.id);
      cut.push(BigInt(index.memberOrdinal));
      if (index.parentRecordId === null) break;
      index = indexById.get(index.parentRecordId);
      if (!index) throw workflowError('content_unavailable');
    }
    cut.reverse();

    // Keep preceding slots and all attempts of the enclosing slots. Recovered
    // parents may inherit members from an older attempt at the same address.
    const applicable = new Set<string>();
    const pending: Array<Readonly<{ parentId: string | null; cutDepth: number | null }>> = [{ parentId: null, cutDepth: 0 }];
    for (const { parentId, cutDepth } of pending) {
      const cutOrdinal = cutDepth === null ? undefined : cut[cutDepth];
      for (const member of children.get(parentId) ?? []) {
        const ordinal = BigInt(member.memberOrdinal);
        // Open sibling frame facts at a parallel cut even if authored later.
        // Descendants are needed only for a branch whose effects already finished.
        const siblingBranch = cutDepth !== null && branchFrameDepths[cutDepth] === true && ordinal !== cutOrdinal;
        if (!siblingBranch && cutOrdinal !== undefined && ordinal > cutOrdinal) continue;
        applicable.add(member.id);
        if (siblingBranch && member.lifecycle !== 'completed') continue;
        const nextDepth = cutOrdinal !== undefined && ordinal === cutOrdinal ? cutDepth! + 1 : null;
        if (nextDepth !== cut.length) pending.push({ parentId: member.id, cutDepth: nextDepth });
      }
    }

    const graph = new Map<string, PriorInvocationRow>();
    // Select only the cut's physical rows. The source index pages bound each ID
    // request, and the same storage pager bounds the private response bytes.
    for (const indexPage of indexPages) {
      const invocationIds = indexPage.filter(index => applicable.has(index.id)).map(index => index.id);
      if (invocationIds.length === 0) continue;
      const remaining = new Set(invocationIds);
      let progressCursor: string | undefined;
      do {
        const page = await readRunInvocationProgressPage(runId, progressCursor, signal, { invocationIds });
        if (!Array.isArray(page.invocations)) throw workflowError('content_unavailable');
        const envelopes = record(page.progressEnvelopesByInvocationId);
        const parentRevision = readProgressParentRevision(page.parentRevision);
        for (const raw of page.invocations) {
          const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
          const expected = indexById.get(index.id);
          if (!expected || !remaining.delete(index.id) || index.runId !== runId
            || index.sequence !== expected.sequence || index.parentRecordId !== expected.parentRecordId
            || index.memberOrdinal !== expected.memberOrdinal || index.attempt !== expected.attempt
            || index.lifecycle !== expected.lifecycle || index.contentRevision !== expected.contentRevision) {
            throw workflowError('currentness_conflict');
          }
          graph.set(index.id, { ...encryption, index, parentRevision,
            progress: openProgress(runId, index, envelopes[index.id], encryption) });
        }
        progressCursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
      } while (progressCursor);
      if (remaining.size !== 0) throw workflowError('currentness_conflict');
    }
    return resolveCurrentInvocationGraph(graph);
  };

  const resolveCurrentInvocationGraph = async (graph: Map<string, PriorInvocationRow>): Promise<InvocationGraph> => {
    // Reuse the admitted graph: resolving effective ancestry adds no storage
    // reads and never rewrites an authenticated physical parent binding.
    const children = new Map<string | null, PriorInvocationRow[]>();
    const childrenByParentOrdinal = new Map<string, PriorInvocationRow[]>();
    for (const row of graph.values()) {
      const siblings = children.get(row.index.parentRecordId) ?? [];
      siblings.push(row);
      children.set(row.index.parentRecordId, siblings);
      const ordinalKey = `${row.index.parentRecordId ?? ''}\u0000${row.index.memberOrdinal}`;
      const byOrdinal = childrenByParentOrdinal.get(ordinalKey);
      if (byOrdinal) byOrdinal.push(row);
      else childrenByParentOrdinal.set(ordinalKey, [row]);
    }
    const roots = children.get(null) ?? [];
    const currentRoot = roots.reduce<PriorInvocationRow | undefined>((selected, row) => !selected
      || BigInt(row.index.attempt) > BigInt(selected.index.attempt) ? row : selected, undefined);
    const members = await readWorkflowInvocationMembersV1({
      parentRecordIds: [...children.keys()].filter(id => id !== null),
      readParent: async id => graph.get(id), readChildren: async parents => parents.flatMap(id => children.get(id) ?? []),
      indexOf: row => row.index,
    });
    const physicalMembers = new Set([...members].flatMap(([parentId, rows]) => rows
      .filter(row => row.index.parentRecordId === parentId).map(row => row.index.id)));
    const currentParents = new Map<string, string | null>();
    for (const row of graph.values()) {
      if (row.index.parentRecordId !== null && !physicalMembers.has(row.index.id)) continue;
      const ancestry = await readWorkflowCurrentInvocationAncestryV1({ invocation: row,
        currentRootRecordId: currentRoot?.index.id,
        readInvocation: async id => graph.get(id), readCurrentRoot: async () => currentRoot,
        readChildren: async (parents, ordinal) => parents.flatMap(id => childrenByParentOrdinal.get(`${id}\u0000${ordinal}`) ?? []) });
      if (ancestry?.at(-1)?.index.id === row.index.id && row.index.lifecycle !== 'superseded') {
        currentParents.set(row.index.id, ancestry.at(-2)?.index.id ?? null);
      }
    }
    return Object.assign(graph, { currentParents });
  };

  /**
   * Targeted recovery graph for `workflow.run.invocations.get`: reads only the root slot,
   * the invocation's ancestor lineage, enclosing parallel/loop fail-stop containers' active
   * members, and on-demand `previousAttemptRecordId` hops for same-conversation recovery.
   */
  const readInvocationRecoveryLineage = async (
    runId: string,
    resolvedEncryption: Readonly<{ accountId: string; enc: WorkflowRunEncryptionV1 }>,
    seed: PriorInvocationRow,
    signal?: AbortSignal,
  ): Promise<InvocationGraph> => {
    const graph = new Map<string, PriorInvocationRow>([[seed.index.id, seed]]);
    const currentParents = new Map<string, string | null>();

    const cacheRow = (
      index: WorkflowRunInvocationIndexV1,
      parentRevision: number,
      rawEnvelope: unknown,
    ): PriorInvocationRow => {
      const existing = graph.get(index.id);
      if (existing) {
        if (existing.index.lifecycle !== index.lifecycle || existing.index.contentRevision !== index.contentRevision) {
          throw workflowError('currentness_conflict');
        }
        return existing;
      }
      const opened: PriorInvocationRow = {
        accountId: resolvedEncryption.accountId,
        enc: resolvedEncryption.enc,
        index,
        parentRevision,
        progress: openProgress(runId, index, rawEnvelope, resolvedEncryption),
      };
      graph.set(index.id, opened);
      return opened;
    };

    const readRowById = async (id: string): Promise<PriorInvocationRow | undefined> => {
      const cached = graph.get(id);
      if (cached) return cached;
      let detail: unknown;
      try {
        detail = await deps.storage.execute(
          { operation: 'invocations.get', runId, invocationId: id },
          signal ? { signal } : {},
        );
      } catch (error) {
        if (isInvocationNotFound(error)) return undefined;
        translateStorageError(error);
      }
      const body = record(detail);
      const invocation = record(body.invocation);
      const index = WorkflowRunInvocationIndexV1Schema.parse(invocation.index);
      if (index.runId !== runId || index.id !== id) throw workflowError('content_unavailable');
      return cacheRow(index, readProgressParentRevision(invocation.parentRevision), invocation.contentEnvelope);
    };

    const readScopedInvocations = async (query: Readonly<{
      parentRecordId: string | null;
      memberOrdinal?: string;
      lifecycles?: readonly WorkflowInvocationLifecycleV1[];
    }>): Promise<readonly PriorInvocationRow[]> => {
      const newestByOrdinal = new Map<string, Readonly<{
        index: WorkflowRunInvocationIndexV1;
        parentRevision: number;
        rawEnvelope: unknown;
      }>>();
      let cursor: string | undefined;
      do {
        const page = await readRunInvocationProgressPage(runId, cursor, signal, query);
        if (!Array.isArray(page.invocations)) throw workflowError('content_unavailable');
        const envelopes = page.invocations.length > 0 ? record(page.progressEnvelopesByInvocationId) : {};
        const parentRevision = readProgressParentRevision(page.parentRevision);
        for (const raw of page.invocations) {
          const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
          if (index.runId !== runId) throw workflowError('content_unavailable');
          if (index.parentRecordId !== query.parentRecordId) continue;
          if (query.memberOrdinal !== undefined && index.memberOrdinal !== query.memberOrdinal) continue;
          const previous = newestByOrdinal.get(index.memberOrdinal);
          if (!previous || BigInt(index.attempt) > BigInt(previous.index.attempt)) {
            newestByOrdinal.set(index.memberOrdinal, { index, parentRevision, rawEnvelope: envelopes[index.id] });
          }
        }
        cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
      } while (cursor);
      const lifecycleSet = query.lifecycles ? new Set<string>(query.lifecycles) : undefined;
      const result: PriorInvocationRow[] = [];
      for (const candidate of newestByOrdinal.values()) {
        if (lifecycleSet && !lifecycleSet.has(candidate.index.lifecycle)) continue;
        result.push(cacheRow(candidate.index, candidate.parentRevision, candidate.rawEnvelope));
      }
      return result;
    };

    const roots = await readScopedInvocations({ parentRecordId: null, memberOrdinal: '0' });
    const currentRoot = roots.reduce<PriorInvocationRow | undefined>((selected, row) => !selected
      || BigInt(row.index.attempt) > BigInt(selected.index.attempt) ? row : selected, undefined);
    const ancestry = await readWorkflowCurrentInvocationAncestryV1({
      invocation: seed,
      currentRootRecordId: currentRoot?.index.id,
      readInvocation: readRowById,
      readCurrentRoot: async () => currentRoot,
      readChildren: async ([parentId], ordinal) =>
        parentId === undefined ? [] : readScopedInvocations({ parentRecordId: parentId, memberOrdinal: ordinal }),
    });
    if (!ancestry || ancestry.at(-1)?.index.id !== seed.index.id || seed.index.lifecycle === 'superseded') {
      return Object.assign(graph, { currentParents, resolveInvocation: readRowById });
    }
    for (let i = 1; i < ancestry.length; i += 1) {
      const parent = ancestry[i - 1]!;
      const child = ancestry[i]!;
      if (child.index.parentRecordId === parent.index.id) {
        const slotMembers = await readScopedInvocations({
          parentRecordId: parent.index.id,
          memberOrdinal: child.index.memberOrdinal,
        });
        const latestInSlot = slotMembers.reduce<PriorInvocationRow | undefined>(
          (best, row) => !best || BigInt(row.index.attempt) > BigInt(best.index.attempt) ? row : best,
          undefined,
        );
        if (latestInSlot?.index.id !== child.index.id) {
          return Object.assign(graph, { currentParents, resolveInvocation: readRowById });
        }
      }
    }
    for (let i = 0; i < ancestry.length; i += 1) {
      currentParents.set(ancestry[i]!.index.id, i === 0 ? null : ancestry[i - 1]!.index.id);
    }

    const expandedContainers = new Set<string>();
    const queue = ancestry.filter((row) => row.progress.blockKind === 'parallel' || row.progress.blockKind === 'loop');
    while (queue.length > 0) {
      const container = queue.shift()!;
      if (expandedContainers.has(container.index.id)) continue;
      expandedContainers.add(container.index.id);
      const children = container.index.attempt === '0'
        ? await readScopedInvocations({
            parentRecordId: container.index.id,
            lifecycles: RECOVERY_CANDIDATE_LIFECYCLES,
          })
        : (await readWorkflowInvocationMembersV1({
            parentRecordIds: [container.index.id],
            readParent: readRowById,
            readChildren: async ([parentId]) =>
              parentId === undefined ? [] : readScopedInvocations({ parentRecordId: parentId }),
            indexOf: row => row.index,
          })).get(container.index.id) ?? [];
      for (const child of children) {
        if (!RECOVERY_CANDIDATE_LIFECYCLE_SET.has(child.index.lifecycle)) continue;
        currentParents.set(child.index.id, container.index.id);
        if (isStructuralRecoveryFrame(child.progress.blockKind)) {
          queue.push(child);
        }
      }
    }

    return Object.assign(graph, { currentParents, resolveInvocation: readRowById });
  };

  const isCurrentInvocation = (graph: InvocationGraph, target: PriorInvocationRow) =>
    graph.currentParents.has(target.index.id);

  const deriveRetryCausalSet = async (
    graph: Awaited<ReturnType<typeof readInvocationGraph>>,
    targetId: string,
    run: WorkflowRunSummaryV1,
    signal?: AbortSignal,
    workspaceRestore?: Readonly<{ kind: 'admit' | 'rejoin'; invocationIds: readonly string[] }>,
    observeCache?: Map<string, Promise<WorkflowInvocationRecoveryEvidence>>,
  ): Promise<WorkflowInvocationRecoveryAvailabilityV1['retry']> => {
    const unavailable = (reason: Exclude<WorkflowInvocationRecoveryAvailabilityV1['retry'], { kind: 'available' }>['reason']) =>
      ({ kind: 'unavailable' as const, reason });
    const target = graph.get(targetId);
    if (!target || (workspaceRestore?.kind !== 'rejoin' && !isCurrentInvocation(graph, target))) {
      return unavailable('invocation_not_recoverable');
    }
    const targets = new Set(workspaceRestore?.invocationIds ?? [targetId]);
    let parents = graph.currentParents;
    if (workspaceRestore?.kind === 'rejoin') {
      // Project the canonical current ancestry back through this recovery's
      // predecessor links, including members inherited from an older frame.
      // Storage assigns the transaction's replacements consecutive new sequences;
      // earlier completed/active recoveries retain their current identities.
      const start = [...graph.currentParents.keys()].reduce<bigint | undefined>((first, id) => {
        const row = graph.get(id)!;
        if (!targets.has(row.progress.previousAttemptRecordId ?? '')) return first;
        const sequence = BigInt(row.index.sequence);
        return first === undefined || sequence < first ? sequence : first;
      }, undefined);
      const originalId = (id: string) => {
        const row = graph.get(id)!;
        return start !== undefined && BigInt(row.index.sequence) >= start
          ? row.progress.previousAttemptRecordId ?? id : id;
      };
      parents = new Map([...graph.currentParents].map(([id, parentId]) => [
        originalId(id), parentId === null ? null : originalId(parentId),
      ]));
    }
    const ancestors = new Set<string>();
    for (let current: typeof target | undefined = workspaceRestore ? undefined : target; current;) {
      if (ancestors.has(current.index.id)) return unavailable('causal_set_requires_batch_review');
      ancestors.add(current.index.id);
      const parentId = parents.get(current.index.id);
      if (parentId === null) break;
      const parent = parentId === undefined ? undefined : graph.get(parentId);
      if (!parent) return unavailable('causal_set_requires_batch_review');
      current = parent;
    }
    const groupIds = new Set<string>();
    for (const row of graph.values()) {
      if (workspaceRestore || !isCurrentInvocation(graph, row)) continue;
      const code = row.progress.reason?.code;
      if (code === 'container_fail_stop') return unavailable('causal_set_requires_batch_review');
      if (!code?.startsWith('container_fail_stop:')) continue;
      const groupId = code.slice('container_fail_stop:'.length);
      const group = graph.get(groupId);
      if (!group || (group.progress.blockKind !== 'parallel' && group.progress.blockKind !== 'loop')) {
        return unavailable('causal_set_requires_batch_review');
      }
      if (ancestors.has(groupId)) groupIds.add(groupId);
    }
    const selected = new Set(targets);
    for (const row of graph.values()) {
      if (workspaceRestore) {
        if (row.index.lifecycle !== (workspaceRestore?.kind === 'rejoin' ? 'superseded' : 'needs_attention')
          || !isPreExecutionWorkspaceFailure(row.progress)) continue;
      } else if (!isCurrentInvocation(graph, row)) continue;
      // A stop request can race with successful completion. Its retained
      // causal reason is history, not permission to replay the successful leaf.
      if (row.index.lifecycle === 'completed' || row.index.lifecycle === 'skipped') continue;
      const code = row.progress.reason?.code;
      const groupId = code?.startsWith('container_fail_stop:')
        ? code.slice('container_fail_stop:'.length)
        : undefined;
      if (groupId && groupIds.has(groupId)) {
        selected.add(row.index.id);
        continue;
      }
      // The initiating failure may have its native failure reason rather than
      // the stop reason attached to cancelled siblings. Selecting a sibling
      // must recover that failure too, and must not overlook a still-active
      // member whose stop fact has not arrived yet.
      if (!workspaceRestore && !EXACT_RECOVERY_RETRY_LIFECYCLES.has(row.index.lifecycle)
        && !EXACT_RECOVERY_ACTIVE_LIFECYCLES.has(row.index.lifecycle)
        && row.progress.execution === undefined) continue;
      let parentId = parents.get(row.index.id);
      while (parentId != null) {
        if (workspaceRestore ? targets.has(parentId) : groupIds.has(parentId)) {
          selected.add(row.index.id);
          break;
        }
        parentId = parents.get(parentId);
      }
    }
    for (const seedId of workspaceRestore ? [] : [...selected]) {
      let current = graph.get(seedId);
      while (current) {
        // An independent failure replaces only its interrupted ancestry. A
        // healthy ancestor still owns the slot; replaying it is not causal.
        // Fail-stop groups retain their complete closure and eligibility check.
        if (groupIds.size === 0 && current.index.id !== seedId
          && !EXACT_RECOVERY_RETRY_LIFECYCLES.has(current.index.lifecycle)
          && !(current.index.lifecycle === 'needs_attention' && isStructuralRecoveryFrame(current.progress.blockKind))) break;
        selected.add(current.index.id);
        const parentId = parents.get(current.index.id);
        if (groupIds.has(current.index.id) || parentId === null) break;
        current = parentId === undefined ? undefined : graph.get(parentId);
        if (!current) return unavailable('causal_set_requires_batch_review');
      }
    }
    const rows = [...selected].map((id) => graph.get(id));
    if (rows.some((row) => !row)) return unavailable('causal_set_requires_batch_review');
    if (rows.some((row) => row!.index.lifecycle === 'cancel_requested')) return unavailable('stop_pending');
    if (rows.some((row) => workspaceRestore
      ? !targets.has(row!.index.id) && (row!.index.lifecycle !== (workspaceRestore.kind === 'rejoin' ? 'superseded' : 'needs_attention')
        || !isPreExecutionWorkspaceFailure(row!.progress))
      : !isRetryableInvocationState(row!.index, row!.progress))) {
      return unavailable('causal_set_requires_batch_review');
    }
    const stepRows = workspaceRestore ? [] : rows.filter((row): row is NonNullable<typeof row> => row !== undefined && row.progress.blockKind === 'step');
    const stepEvidence = await Promise.all(stepRows.map((row) => recoveryEvidence(run, row, signal, observeCache)));
    for (let i = 0; i < stepRows.length; i += 1) {
      const row = stepRows[i]!;
      const availability = deriveExactInvocationRecoveryAvailability({ run, index: row.index, progress: row.progress,
        evidence: stepEvidence[i]!, current: isCurrentInvocation(graph, row) });
      if (availability.retry.kind !== 'available') return availability.retry;
    }
    const depth = (row: NonNullable<typeof rows[number]>): number => {
      let value = 0;
      let parentId = parents.get(row.index.id);
      const seen = new Set<string>();
      while (parentId != null && selected.has(parentId)) {
        if (seen.has(parentId)) return Number.MAX_SAFE_INTEGER;
        seen.add(parentId);
        value += 1;
        parentId = parents.get(parentId);
      }
      return value;
    };
    const ordered = rows.filter((row): row is NonNullable<typeof row> => row !== undefined)
      .sort((left, right) => {
        const depthOrder = depth(left) - depth(right);
        if (depthOrder !== 0) return depthOrder;
        const leftSequence = BigInt(left.index.sequence);
        const rightSequence = BigInt(right.index.sequence);
        return leftSequence < rightSequence ? -1 : leftSequence > rightSequence ? 1 : 0;
      });
    return { kind: 'available', causalInvocationIds: ordered.map((row) => row.index.id) };
  };

  const recoveryEvidence = async (
    run: WorkflowRunSummaryV1,
    prior: Awaited<ReturnType<typeof readPriorProgress>>,
    signal?: AbortSignal,
    observeCache?: Map<string, Promise<WorkflowInvocationRecoveryEvidence>>,
  ) => {
    // Structural frames do not own an executable input. Their replacement
    // eligibility is derived from the exact causal leaves below.
    // The workspace owner refuses before execution admission. Its retained
    // typed failure proves inactivity; absence of execution by itself does not.
    if (isStructuralRecoveryFrame(prior.progress.blockKind) || isPreExecutionWorkspaceFailure(prior.progress)) {
      return { activity: 'not_active' as const, canReattach: false, canContinueConversation: false };
    }
    deps.assertCurrent?.();
    const cacheKey = `${run.id}\u0000${prior.index.id}\u0000${prior.index.attempt}\u0000${prior.index.contentRevision}`;
    let pending = observeCache?.get(cacheKey);
    if (!pending) {
      pending = Promise.resolve(
        deps.observeRecovery?.({ run, index: prior.index, progress: prior.progress, ...(signal ? { signal } : {}) })
          // Missing correspondence does not prove that admission never happened.
          // Account-only readers retain unknown activity until the execution owner
          // observes it, or an exact stopped-effects fact is already recorded.
          ?? { activity: prior.progress.uncertainPriorEffects?.activity === 'stopped' ? 'not_active' as const : 'unknown' as const,
            canReattach: false, canContinueConversation: false },
      );
      observeCache?.set(cacheKey, pending);
    }
    const evidence = await pending;
    deps.assertCurrent?.();
    return evidence;
  };

  const resolveRestoreWorkspaces = async (opened: Awaited<ReturnType<typeof openAccepted>>,
    prior: Awaited<ReturnType<typeof readPriorProgress>>, signal?: AbortSignal): Promise<readonly WorkflowWorkspaceProgressV1[]> => {
    // A leaf's own correspondence is exact, including an inherited pair copied
    // at admission. Only an unmaterialized leaf needs its qualified frame root.
    if (prior.progress.blockKind !== 'workflow' && prior.progress.workspace?.descriptor) return [prior.progress.workspace];
    const structure = await resolveWorkflowInvocationStructureV1({ definition: opened.accepted.definition,
      frozenChildren: opened.accepted.frozenChildren, invocation: prior,
      includeStructuralFrames: true,
      keyOfInvocation: row => row.index.id,
      readInvocation: id => readPriorProgress(prior.index.runId, id, opened, signal) });
    if (!structure) return [];
    if (structure.leaf.kind === 'workflow') {
      // A frame can propagate either slot's failure. Restore verifies every
      // recorded generated slot, not a guessed failing slot or a new checkout.
      const project = prior.progress.container?.kind === 'body' ? prior.progress.container.frameProjectWorkspace : undefined;
      return [project, prior.progress.workspace].filter((workspace): workspace is WorkflowWorkspaceProgressV1 =>
        workspace !== undefined && workspace.creationIntent !== undefined);
    }
    const frozen = opened.accepted.materializedLeaves.find(leaf => leaf.sourceKey === structure.sourceKey
      && leaf.blockId === structure.leaf.id && leaf.kind === structure.leaf.kind);
    // Structural frames have no independent workspace selection; they share
    // the exact generated default owned by this frozen definition's root.
    const selection = frozen?.authoredWorkspace ?? { kind: 'inherit' as const };
    if (structure.definition.defaults.workspace?.kind !== 'new_worktree'
      || (selection.kind !== 'inherit'
        && !(selection.kind === 'new_worktree' && selection.source.kind === 'workflow'))) return [];
    const workspace = structure.rootConversationOwnerWorkspace;
    return workspace ? [workspace] : [];
  };

  const recoveryAvailability = async (run: WorkflowRunSummaryV1, prior: Awaited<ReturnType<typeof readPriorProgress>>, signal?: AbortSignal,
    retryCausalSet?: WorkflowInvocationRecoveryAvailabilityV1['retry'], graph?: Awaited<ReturnType<typeof readInvocationGraph>>,
    restoreWorkspaces?: readonly WorkflowWorkspaceProgressV1[],
    observeCache?: Map<string, Promise<WorkflowInvocationRecoveryEvidence>>) => {
    const [recordedWorkspaces, currentGraph, evidence] = await Promise.all([
      restoreWorkspaces !== undefined
        ? Promise.resolve(restoreWorkspaces)
        : prior.progress.reason?.code === 'workspace_unavailable'
          ? resolveRestoreWorkspaces(await openAccepted(run.id, signal), prior, signal)
          : Promise.resolve<readonly WorkflowWorkspaceProgressV1[]>([]),
      graph !== undefined
        ? Promise.resolve(graph)
        : readInvocationGraph(run.id, { accountId: prior.accountId, enc: prior.enc }, signal, prior),
      recoveryEvidence(run, prior, signal, observeCache),
    ]);
    const current = isCurrentInvocation(currentGraph, prior);
    const initial = deriveExactInvocationRecoveryAvailability({ run, index: prior.index, progress: prior.progress, evidence, current,
      restoreWorkspaces: recordedWorkspaces });
    const causalSet = retryCausalSet ?? (initial.retry.kind === 'available'
      ? await deriveRetryCausalSet(currentGraph, prior.index.id, run, signal, undefined, observeCache) : initial.retry);
    // The executor rejoins this exact attempt lineage. A live native runtime
    // alone cannot supply correspondence missing from the Workflow record.
    const canRetainConversation = async (row: typeof prior, observation: WorkflowInvocationRecoveryEvidence) =>
      observation.canContinueConversation
        && await resolveWorkflowRetainedConversationAttemptV1({ invocation: row,
          readInvocation: async id => (await currentGraph.resolveInvocation?.(id)) ?? currentGraph.get(id) }) !== undefined;
    let canContinueConversation = await canRetainConversation(prior, evidence);
    if (canContinueConversation && causalSet.kind === 'available') {
      const siblingSteps = causalSet.causalInvocationIds
        .map((id) => currentGraph.get(id))
        .filter((row): row is NonNullable<typeof row> => Boolean(row && row.progress.blockKind === 'step' && row.index.id !== prior.index.id));
      const leafEligible = await Promise.all(siblingSteps.map(async (row) => {
        const observation = await recoveryEvidence(run, row, signal, observeCache);
        const leaf = deriveExactInvocationRecoveryAvailability({ run, index: row.index, progress: row.progress,
          evidence: { ...observation, canContinueConversation: await canRetainConversation(row, observation) },
          current: isCurrentInvocation(currentGraph, row) });
        return leaf.continueSameConversation.kind === 'available';
      }));
      if (leafEligible.some((ok) => !ok)) canContinueConversation = false;
    }
    return deriveExactInvocationRecoveryAvailability({ run, index: prior.index, progress: prior.progress,
      evidence: { ...evidence, canContinueConversation }, current, retryCausalSet: causalSet, restoreWorkspaces: recordedWorkspaces });
  };

  const readRunUsage = async (
    runId: string,
    resolvedEncryption: Readonly<{
      accountId: string;
      enc: WorkflowRunEncryptionV1;
    }>,
    signal?: AbortSignal,
  ): Promise<WorkflowUsageV1 | undefined> => {
    let cursor: string | undefined;
    const usageAccumulator = createWorkflowRunUsageAccumulatorV1();

    do {
      const page = await readRunInvocationProgressPage(runId, cursor, signal);
      // A row whose envelope is absent from the sidecar fails closed below.
      const sidecar = page.progressEnvelopesByInvocationId;
      const envelopesById: Readonly<Record<string, unknown>> = sidecar && typeof sidecar === 'object' && !Array.isArray(sidecar)
        ? sidecar as Readonly<Record<string, unknown>>
        : {};
      for (const raw of Array.isArray(page.invocations) ? page.invocations : []) {
        const index = WorkflowRunInvocationIndexV1Schema.parse(raw);
        const progress = openProgress(runId, index, envelopesById[index.id], resolvedEncryption);
        usageAccumulator.add(progress);
      }
      cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined;
    } while (cursor);

    return usageAccumulator.read();
  };

  const sealProgress = async (params: Readonly<{
    accountId: string;
    runId: string;
    recordId: string;
    sequence: string;
    parentRecordId: string | null;
    memberOrdinal: string;
    attempt: string;
    progress: WorkflowProgressEnvelopeV1;
    enc: WorkflowRunEncryptionV1;
    signal?: AbortSignal;
  }>): Promise<string> => {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      ...sealMode(params.enc, deps.randomBytes),
      binding: {
        v: 1, purpose: 'invocation_progress', accountId: params.accountId, runId: params.runId,
        recordId: params.recordId, sequence: params.sequence, parentRecordId: params.parentRecordId,
        memberOrdinal: params.memberOrdinal, attempt: params.attempt,
      },
      progress: params.progress,
    }));
  };

  const openSnapshotCheckpoint = async (params: Readonly<{
    runId: string;
    checkpointEnvelope: string | null;
    accountId: string;
    enc: WorkflowRunEncryptionV1;
    signal?: AbortSignal;
  }>): Promise<WorkflowCheckpoint | null> => {
    if (!params.checkpointEnvelope) return null;
    const envelope = parseWorkflowStoredContentEnvelopeV1(params.checkpointEnvelope);
    const opened = envelope && openWorkflowCheckpointStoredEnvelopeV1({
      ...openMode(params.enc),
      binding: { v: 1, purpose: 'checkpoint', accountId: params.accountId, runId: params.runId },
      envelope,
    });
    if (!opened) throw workflowError('content_unavailable');
    if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
    return WorkflowCheckpointEnvelopeV1Schema.parse(opened.content);
  };

  const sealCheckpoint = async (params: Readonly<{
    runId: string;
    checkpoint: WorkflowCheckpoint;
    accountId: string;
    enc: WorkflowRunEncryptionV1;
    signal?: AbortSignal;
  }>): Promise<string> => {
    return serializeWorkflowStoredContentEnvelopeV1(sealWorkflowCheckpointStoredEnvelopeV1({
      ...sealMode(params.enc, deps.randomBytes),
      binding: { v: 1, purpose: 'checkpoint', accountId: params.accountId, runId: params.runId },
      checkpoint: params.checkpoint,
    }));
  };

  const bumpCheckpointForNewSequences = (checkpoint: WorkflowCheckpoint, lastNewSequence: bigint): WorkflowCheckpoint => ({
    ...checkpoint,
    nextSequence: (lastNewSequence + 1n).toString(),
  });

  const retryInvocation = async (
    args: WorkflowActionExecuteArgs<'workflow.run.invocations.retry'>,
    openedAccepted: Awaited<ReturnType<typeof openAccepted>>,
    ingressContext: WorkflowIngressContextV1 | undefined,
  ) => {
    await assertControllerDominates(args, openedAccepted.accepted, ingressContext, deps.isAcceptedAuthorizationCurrent, deps);
    if (args.input.input.kind === 'replacement') assertRunTextFromItsPerson(args.context, openedAccepted.accepted);
    const signal = args.context.signal;
    const resolvedEncryption = { accountId: openedAccepted.accountId, enc: openedAccepted.enc };
    const prior = await readPriorProgress(
      args.input.runId, args.input.invocation.recordId, resolvedEncryption, signal,
    );
    const graph = await readInvocationGraph(args.input.runId, resolvedEncryption, signal, prior);
    const requestedRows = args.input.causalInvocationIds.map((id) => graph.get(id));
    if (requestedRows.length > 0 && requestedRows.every((row) => row?.index.lifecycle === 'superseded')) {
      const replacementIds = args.input.causalInvocationIds.map((id, index) => deriveWorkflowReplacementId([
        'workflow.run.invocations.retry', args.context.actionRequestId ?? args.input,
        args.input.runId, id, args.input.expectedRevision, index,
      ]));
      const replacements = replacementIds.map((id) => graph.get(id));
      const replacementByPriorId = new Map(args.input.causalInvocationIds.map((id, index) => [id, replacementIds[index]!]));
      const exact = replacements.every((replacement, index) => {
        const previous = requestedRows[index]!;
        const expectedParent = previous.index.parentRecordId === null
          ? null
          : replacementByPriorId.get(previous.index.parentRecordId) ?? previous.index.parentRecordId;
        return replacement?.index.lifecycle === 'pending'
          && replacement.index.parentRecordId === expectedParent
          && replacement.index.memberOrdinal === previous.index.memberOrdinal
          && replacement.index.attempt === (BigInt(previous.index.attempt) + 1n).toString()
          && replacement.progress.previousAttemptRecordId === previous.index.id;
      });
      const selectedIndex = args.input.causalInvocationIds.indexOf(prior.index.id);
      const selected = replacements[selectedIndex];
      const expectedSelectedInput = normalizeWorkflowInvocationRecoveryInput(prior.progress, args.input.input);
      if (openedAccepted.snapshot.run.revision === args.input.expectedRevision + 1
        && exact && selected
        && selected.progress.recovery?.conversation === (expectedSelectedInput ? args.input.conversation : undefined)
        && sameStrictJsonValue(selected.progress.recovery?.input, expectedSelectedInput)) {
        return WorkflowActionOutputSchemasV1['workflow.run.invocations.retry'].parse({
          run: openedAccepted.snapshot.run,
          invocation: selected.index,
          disposition: 'accepted',
        });
      }
      throw workflowError('currentness_conflict');
    }
    const observeCache = new Map<string, Promise<WorkflowInvocationRecoveryEvidence>>();
    const selectedAvailability = await recoveryAvailability(openedAccepted.snapshot.run, prior, signal, undefined, graph, undefined, observeCache);
    if (selectedAvailability.retry.kind !== 'available'
      || (args.input.conversation === 'same_conversation' && selectedAvailability.continueSameConversation.kind !== 'available')) {
      throw workflowError('ineligible_state');
    }
    const stoppedWithUncertainEffects = prior.progress.uncertainPriorEffects?.activity === 'stopped';
    if (prior.index.lifecycle === 'outcome_uncertain'
      || (stoppedWithUncertainEffects && args.input.acknowledgeUncertainPriorEffects !== true)) {
      throw workflowError('workflow_outcome_unresolved');
    }
    if (args.input.acknowledgeUncertainPriorEffects === true && !stoppedWithUncertainEffects) {
      throw workflowError('invalid_input');
    }
    const causalSet = await deriveRetryCausalSet(graph, prior.index.id, openedAccepted.snapshot.run, signal, undefined, observeCache);
    if (causalSet.kind !== 'available'
      || !sameStrictJsonValue(causalSet.causalInvocationIds, args.input.causalInvocationIds)) {
      throw workflowError('invalid_input');
    }
    const priors = causalSet.causalInvocationIds.map((id) => graph.get(id));
    if (priors.some((row) => row === undefined)) throw workflowError('currentness_conflict');
    const exactPriors = priors.filter((row): row is NonNullable<typeof row> => row !== undefined);
    const stepPriors = exactPriors.filter((row) => row.progress.blockKind === 'step');
    const stepAvailabilities = new Map(await Promise.all(stepPriors.map(async (row) => [
      row.index.id,
      await recoveryAvailability(openedAccepted.snapshot.run, row, signal, undefined, graph, undefined, observeCache),
    ] as const)));
    for (const row of stepPriors) {
      const availability = stepAvailabilities.get(row.index.id)!;
      if (availability.retry.kind !== 'available'
        || (args.input.conversation === 'same_conversation' && availability.continueSameConversation.kind !== 'available')) {
        throw workflowError('ineligible_state');
      }
      if (row.progress.uncertainPriorEffects?.activity === 'stopped' && args.input.acknowledgeUncertainPriorEffects !== true) {
        throw workflowError('workflow_outcome_unresolved');
      }
    }
    const checkpoint = await openSnapshotCheckpoint({
      runId: args.input.runId,
      checkpointEnvelope: openedAccepted.snapshot.checkpointEnvelope,
      ...resolvedEncryption,
      ...(signal ? { signal } : {}),
    });
    if (!checkpoint) throw workflowError('content_unavailable');
    const replacements = exactPriors.map((row, index) => ({
      prior: row,
      newId: deriveWorkflowReplacementId([
        'workflow.run.invocations.retry', args.context.actionRequestId ?? args.input,
        args.input.runId, row.index.id, args.input.expectedRevision, index,
      ]),
      newSequence: (BigInt(checkpoint.nextSequence) + BigInt(index)).toString(),
      newAttempt: (BigInt(row.index.attempt) + 1n).toString(),
    }));
    const replacementIdByPriorId = new Map(replacements.map((item) => [item.prior.index.id, item.newId]));
    const prepared = await Promise.all(replacements.map(async (item) => {
      const isSelected = item.prior.index.id === prior.index.id;
      const progress = createRecoveredWorkflowInvocationProgress({
        prior: item.prior.progress, priorRecordId: item.prior.index.id, attempt: item.newAttempt,
        input: isSelected ? args.input.input : { kind: 'original' }, conversation: args.input.conversation,
        ...(isSelected && args.input.acknowledgeUncertainPriorEffects !== undefined
          ? { acknowledgeUncertainPriorEffects: args.input.acknowledgeUncertainPriorEffects } : {}),
      });
      const parentRecordId = item.prior.index.parentRecordId === null
        ? null
        : replacementIdByPriorId.get(item.prior.index.parentRecordId) ?? item.prior.index.parentRecordId;
      const contentEnvelope = await sealProgress({
        accountId: item.prior.accountId, runId: args.input.runId,
        recordId: item.newId, sequence: item.newSequence, parentRecordId,
        memberOrdinal: item.prior.index.memberOrdinal, attempt: item.newAttempt,
        progress, enc: openedAccepted.enc, ...(signal ? { signal } : {}),
      });
      return { ...item, parentRecordId, progress, contentEnvelope };
    }));
    const checkpointEnvelope = await sealCheckpoint({
      runId: args.input.runId,
      checkpoint: bumpCheckpointForNewSequences({ ...checkpoint,
        rootRecordId: prepared.find(item => item.parentRecordId === null && item.progress.blockKind === 'root')?.newId ?? checkpoint.rootRecordId,
      }, BigInt(checkpoint.nextSequence) + BigInt(prepared.length - 1)),
      ...resolvedEncryption,
      ...(signal ? { signal } : {}),
    });
    let stored: unknown;
    try {
      stored = await deps.storage.execute({
        operation: 'invocations.recover', runId: args.input.runId, expectedRevision: args.input.expectedRevision,
        accountCurrentness: openedAccepted.enc.witness,
        checkpointEnvelope,
        recoveries: prepared.map((item) => ({
          invocationId: item.prior.index.id,
          newInvocationId: item.newId,
          contentEnvelope: item.contentEnvelope,
        })),
      }, signal ? { signal } : {});
    } catch (error) {
      const code = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
      if (code === 'ineligible_state') {
        try {
          const fresh = await getSnapshot(args.input.runId, signal);
          return WorkflowActionOutputSchemasV1['workflow.run.invocations.retry'].parse({ run: fresh.run, invocation: prior.index, disposition: 'ineligible' });
        } catch {
          translateStorageError(error);
        }
      }
      if (isIndeterminateWrite(error) || code === 'conflict' || code === 'currentness_conflict') {
        const fresh = await openAccepted(args.input.runId, signal);
        const freshEncryption = { accountId: fresh.accountId, enc: fresh.enc };
        const reopened = await Promise.all(prepared.flatMap((item) => [
          readPriorProgress(args.input.runId, item.prior.index.id, freshEncryption, signal),
          readPriorProgress(args.input.runId, item.newId, freshEncryption, signal),
        ]));
        const freshCheckpoint = await openSnapshotCheckpoint({
          runId: args.input.runId,
          checkpointEnvelope: fresh.snapshot.checkpointEnvelope,
          ...freshEncryption,
          ...(signal ? { signal } : {}),
        });
        const exact = prepared.every((item, index) => {
          const freshPrior = reopened[index * 2]!;
          const replacement = reopened[index * 2 + 1]!;
          return freshPrior.index.lifecycle === 'superseded'
            && replacement.parentRevision === fresh.snapshot.run.revision
            && replacement.index.parentRecordId === item.parentRecordId
            && replacement.index.memberOrdinal === item.prior.index.memberOrdinal
            && replacement.index.attempt === item.newAttempt
            && replacement.index.lifecycle === 'pending'
            && sameStrictJsonValue(replacement.progress, item.progress);
        });
        if (fresh.snapshot.run.revision === args.input.expectedRevision + 1
          && exact
          && freshCheckpoint?.nextSequence === (BigInt(checkpoint.nextSequence) + BigInt(prepared.length)).toString()) {
          const selected = reopened[prepared.findIndex((item) => item.prior.index.id === prior.index.id) * 2 + 1]!;
          return WorkflowActionOutputSchemasV1['workflow.run.invocations.retry'].parse({
            run: fresh.snapshot.run,
            invocation: selected.index,
            disposition: 'accepted',
          });
        }
        if (code === 'conflict' || code === 'currentness_conflict') {
          return WorkflowActionOutputSchemasV1['workflow.run.invocations.retry'].parse({ run: fresh.snapshot.run, invocation: prior.index, disposition: 'conflict' });
        }
        throw workflowError('currentness_conflict');
      }
      translateStorageError(error);
    }
    const body = record(stored);
    const disposition = body.disposition === 'existing' ? 'accepted' : body.disposition;
    const invocations = Array.isArray(body.invocations) ? body.invocations : [];
    const selectedIndex = prepared.findIndex((item) => item.prior.index.id === prior.index.id);
    return WorkflowActionOutputSchemasV1['workflow.run.invocations.retry'].parse({
      run: body.run,
      invocation: invocations[selectedIndex] ?? prior.index,
      disposition,
    });
  };

  const recoverContinuations = async (
    args: WorkflowActionExecuteArgs<'workflow.run.resume'>,
    openedAccepted: Awaited<ReturnType<typeof openAccepted>>,
    ingressContext: WorkflowIngressContextV1 | undefined,
  ) => {
    if (args.input.mode !== 'recover') throw workflowError('continuation_unavailable');
    if (args.input.invocations.some((choice) => choice.kind !== 'reattach')) {
      await assertControllerDominates(args, openedAccepted.accepted, ingressContext, deps.isAcceptedAuthorizationCurrent, deps);
    }
    if (args.input.invocations.some(choice => choice.kind === 'continue'
      || choice.kind === 'restore_workspace' && 'kind' in choice.input && choice.input.kind === 'replacement')) {
      assertRunTextFromItsPerson(args.context, openedAccepted.accepted);
    }
    const restoresWorkspace = args.input.invocations.some((choice) => choice.kind === 'restore_workspace');
    const restoreMachineTarget = args.context.externalActionTarget?.kind === 'machine'
      ? args.context.externalActionTarget
      : null;
    if (restoresWorkspace
      && (!restoreMachineTarget || restoreMachineTarget.machineId !== openedAccepted.accepted.machineId)) {
      throw workflowError('target_unavailable');
    }
    const signal = args.context.signal;
    const resolvedEncryption = { accountId: openedAccepted.accountId, enc: openedAccepted.enc };
    const makeRecoveryProgress = (
      prior: Awaited<ReturnType<typeof readPriorProgress>>,
      choice: (typeof args.input.invocations)[number],
    ): WorkflowProgressEnvelopeV1 => {
      if (choice.kind === 'reattach') throw workflowError('invalid_input');
      return createRecoveredWorkflowInvocationProgress({
        prior: prior.progress, priorRecordId: prior.index.id,
        attempt: (BigInt(prior.index.attempt) + 1n).toString(),
        input: choice.kind === 'restore_workspace'
          ? choice.input as { kind: 'original' } | { kind: 'replacement'; value: WorkflowAuthoredInputV1 }
          : { kind: 'replacement', value: choice.input as WorkflowAuthoredInputV1 },
        conversation: choice.conversation as 'same_conversation' | 'fresh_agent',
        ...(choice.acknowledgeUncertainPriorEffects !== undefined
          ? { acknowledgeUncertainPriorEffects: choice.acknowledgeUncertainPriorEffects } : {}),
      });
    };
    const checkpoint = await openSnapshotCheckpoint({
      runId: args.input.runId,
      checkpointEnvelope: openedAccepted.snapshot.checkpointEnvelope,
      ...resolvedEncryption,
      ...(signal ? { signal } : {}),
    });
    const priors = await Promise.all(args.input.invocations.map(choice => readPriorProgress(
      args.input.runId,
      choice.invocation.recordId,
      resolvedEncryption,
      signal,
    )));
    const observeCache = new Map<string, Promise<WorkflowInvocationRecoveryEvidence>>();
    let restoreGraph: Awaited<ReturnType<typeof readInvocationGraph>> | undefined;
    for (let index = 0; index < args.input.invocations.length; index += 1) {
      const choice = args.input.invocations[index]!;
      const prior = priors[index]!;
      if (choice.kind === 'reattach') {
        const availability = await recoveryAvailability(openedAccepted.snapshot.run, prior, signal, undefined, restoreGraph, undefined, observeCache);
        if (availability.reattach.kind !== 'available' || !deps.reattachInvocation) throw workflowError('ineligible_state');
        deps.assertCurrent?.();
        await deps.reattachInvocation({ run: openedAccepted.snapshot.run, index: prior.index, progress: prior.progress, ...(signal ? { signal } : {}) });
        deps.assertCurrent?.();
      } else {
        // A committed deterministic replacement is checked below without
        // repeating observation or filesystem effects after response loss.
        if (prior.index.lifecycle === 'superseded') {
          continue;
        }
        if (choice.kind === 'continue') {
          const availability = await recoveryAvailability(openedAccepted.snapshot.run, prior, signal, undefined, restoreGraph, undefined, observeCache);
          const offered = choice.conversation === 'same_conversation' ? availability.continueSameConversation : availability.continueFreshAgent;
          if (offered.kind !== 'available') throw workflowError('ineligible_state');
          // A continuation choice cannot silently omit failed/cancelled
          // siblings or structural recomputation. That review belongs to the
          // existing retry operation with its explicit exact causal ids.
          if (availability.retry.kind !== 'available'
            || availability.retry.causalInvocationIds.length !== 1
            || availability.retry.causalInvocationIds[0] !== prior.index.id) {
            throw workflowError('invalid_input');
          }
        }
        const stoppedWithUncertainEffects = prior.progress.uncertainPriorEffects?.activity === 'stopped';
        if (prior.index.lifecycle === 'outcome_uncertain'
          || (stoppedWithUncertainEffects && choice.acknowledgeUncertainPriorEffects !== true)) {
          throw workflowError('workflow_outcome_unresolved');
        }
        if (choice.acknowledgeUncertainPriorEffects === true && !stoppedWithUncertainEffects && choice.kind !== 'restore_workspace') {
          throw workflowError('invalid_input');
        }
        if (choice.kind === 'restore_workspace') {
          // Only the request that still owns the expected Run revision may
          // touch SCM. The +1 case is the deterministic response-loss rejoin
          // below and must observe, never repeat, that filesystem effect.
          if (openedAccepted.snapshot.run.revision !== args.input.expectedRevision) {
            throw workflowError('currentness_conflict');
          }
          const restoreWorkspaces = await resolveRestoreWorkspaces(openedAccepted, prior, signal);
          if (prior.progress.reason?.code !== 'workspace_unavailable'
            || restoreWorkspaces.length === 0
            || restoreWorkspaces.some(workspace => workspace.descriptor?.machineId !== openedAccepted.accepted.machineId)) {
            throw workflowError('workflow_workspace_restore_unavailable');
          }
          restoreGraph ??= await readInvocationGraph(args.input.runId, resolvedEncryption, signal, prior);
          const availability = await recoveryAvailability(openedAccepted.snapshot.run, prior, signal, undefined, restoreGraph, restoreWorkspaces, observeCache);
          if (availability.restoreWorkspace.kind !== 'available') throw workflowError('ineligible_state');
          const evidence = await recoveryEvidence(openedAccepted.snapshot.run, prior, signal, observeCache);
          if (prior.progress.execution && choice.acknowledgeUncertainPriorEffects !== true) throw workflowError('workflow_outcome_unresolved');
          if (choice.conversation === 'same_conversation' && !evidence.canContinueConversation) throw workflowError('ineligible_state');
          const workspaceTarget = openedAccepted.accepted.workspaceTarget;
          const restoredList = await Promise.all(restoreWorkspaces.map(async workspace =>
            await (workspaceTarget.sessionPlacement?.kind === 'in_place'
              ? deps.restoreWorkspace?.(workspace, { workspaceTarget, executionTargetKind: openedAccepted.accepted.executionTarget.kind,
                accountId: openedAccepted.snapshot.run.ownerAccountId,
                ...(signal ? { signal } : {}) })
              : deps.restoreWorkspace?.(workspace))
              ?? { ok: false as const, code: 'workflow_workspace_restore_unavailable' as const }));
          const failedRestore = restoredList.find(restored => !restored.ok);
          if (failedRestore && !failedRestore.ok) throw workflowError(failedRestore.code);
        }
      }
    }
    if (args.input.invocations.every((choice) => choice.kind === 'reattach')) {
      return WorkflowActionOutputSchemasV1['workflow.run.resume'].parse({
        run: openedAccepted.snapshot.run,
        intent: 'recovery_required',
      });
    }
    const continuing = args.input.invocations.flatMap((choice, index) => choice.kind === 'reattach'
      ? []
      : [{ choice, choiceIndex: index, prior: priors[index]! }]);
    if (restoresWorkspace) {
      const graph = restoreGraph ?? await readInvocationGraph(args.input.runId, resolvedEncryption, signal);
      const restoreChoices = continuing.filter(item => item.choice.kind === 'restore_workspace');
      const first = restoreChoices[0]!;
      const closure = await deriveRetryCausalSet(graph, first.prior.index.id, openedAccepted.snapshot.run, signal, {
        kind: first.prior.index.lifecycle === 'superseded' ? 'rejoin' : 'admit',
        invocationIds: restoreChoices.map(item => item.prior.index.id),
      }, observeCache);
      if (closure.kind !== 'available') throw workflowError('ineligible_state');
      const explicit = new Map(continuing.map(item => [item.prior.index.id, item]));
      const explicitInvocationCount = args.input.invocations.length;
      const ordered = closure.causalInvocationIds.map((id, index) => {
        const existing = explicit.get(id);
        explicit.delete(id);
        return existing ?? { prior: graph.get(id)!, choiceIndex: explicitInvocationCount + index, choice: {
          kind: 'restore_workspace' as const, invocation: { recordId: id }, conversation: first.choice.conversation,
          input: { kind: 'original' as const },
        } };
      });
      continuing.splice(0, continuing.length, ...ordered, ...explicit.values());
    }
    const replacementId = (priorId: string, choiceIndex: number) => deriveWorkflowReplacementId([
      'workflow.run.resume.recover', args.context.actionRequestId ?? args.input, args.input.runId, priorId, choiceIndex, args.input.expectedRevision,
    ]);
    const replacementByPriorId = new Map(continuing.map(({ prior, choiceIndex }) => [prior.index.id, replacementId(prior.index.id, choiceIndex)]));
    const replacementParent = (prior: Awaited<ReturnType<typeof readPriorProgress>>) => prior.index.parentRecordId === null
      ? null : replacementByPriorId.get(prior.index.parentRecordId) ?? prior.index.parentRecordId;
    if (continuing.some(({ prior }) => prior.index.lifecycle === 'superseded')) {
      if (!checkpoint
        || continuing.some(({ prior }) => prior.index.lifecycle !== 'superseded')
        || openedAccepted.snapshot.run.revision !== args.input.expectedRevision + 1) {
        throw workflowError('currentness_conflict');
      }
      const replacements = await readRecoveryProgress(args.input.runId,
        continuing.map(({ choiceIndex, prior }) => replacementId(prior.index.id, choiceIndex)),
        openedAccepted.snapshot.run.revision, resolvedEncryption, signal);
      const exact = continuing.every(({ choice, prior }, index) => {
        const replacement = replacements[index]!;
        return replacement.index.parentRecordId === replacementParent(prior)
          && replacement.index.memberOrdinal === prior.index.memberOrdinal
          && replacement.index.attempt === (BigInt(prior.index.attempt) + 1n).toString()
          && replacement.index.lifecycle === 'pending'
          && sameStrictJsonValue(replacement.progress, makeRecoveryProgress(prior, choice));
      });
      const lastSequence = replacements.reduce((maximum, replacement) => {
        const sequence = BigInt(replacement.index.sequence);
        return sequence > maximum ? sequence : maximum;
      }, -1n);
      if (!exact || checkpoint.nextSequence !== (lastSequence + 1n).toString()) throw workflowError('currentness_conflict');
      return WorkflowActionOutputSchemasV1['workflow.run.resume'].parse({ run: openedAccepted.snapshot.run, intent: 'resumed' });
    }
    if (!checkpoint) throw workflowError('content_unavailable');
    const start = BigInt(checkpoint.nextSequence);
    const recoveries: Array<{ invocationId: string; newInvocationId: string; contentEnvelope: string }> = [];
    const preparedRecoveries: Array<Readonly<{
      prior: Awaited<ReturnType<typeof readPriorProgress>>;
      newId: string;
      newSequence: string;
      newAttempt: string;
      parentRecordId: string | null;
      progress: WorkflowProgressEnvelopeV1;
    }>> = [];
    let nextSequence = start;
    for (const { choiceIndex, choice, prior } of continuing) {
      const newAttempt = (BigInt(prior.index.attempt) + 1n).toString();
      const newId = replacementId(prior.index.id, choiceIndex);
      const parentRecordId = replacementParent(prior);
      const newSequenceString = nextSequence.toString();
      nextSequence += 1n;
      const progress = makeRecoveryProgress(prior, choice);
      const contentEnvelope = await sealProgress({
        accountId: openedAccepted.accountId, enc: openedAccepted.enc,
        runId: args.input.runId, recordId: newId, sequence: newSequenceString,
        parentRecordId, memberOrdinal: prior.index.memberOrdinal, attempt: newAttempt,
        progress, ...(signal ? { signal } : {}),
      });
      recoveries.push({ invocationId: prior.index.id, newInvocationId: newId, contentEnvelope });
      preparedRecoveries.push({ prior, newId, newSequence: newSequenceString, newAttempt, parentRecordId, progress });
    }
    const lastNewSequence = nextSequence - 1n;
    const nextCheckpoint = bumpCheckpointForNewSequences(checkpoint, lastNewSequence);
    const checkpointEnvelope = await sealCheckpoint({
      runId: args.input.runId,
      checkpoint: nextCheckpoint,
      ...resolvedEncryption,
      ...(signal ? { signal } : {}),
    });
    let stored: unknown;
    try {
      stored = await deps.storage.execute({
        operation: 'invocations.recover', runId: args.input.runId, expectedRevision: args.input.expectedRevision,
        accountCurrentness: openedAccepted.enc.witness, checkpointEnvelope, recoveries,
      }, signal ? { signal } : {});
    } catch (error) {
      const code = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
      if (isIndeterminateWrite(error) || code === 'conflict' || code === 'currentness_conflict') {
        const fresh = await openAccepted(args.input.runId, signal);
        const freshEncryption = { accountId: fresh.accountId, enc: fresh.enc };
        const rows = await readRecoveryProgress(args.input.runId,
          preparedRecoveries.flatMap(prepared => [prepared.prior.index.id, prepared.newId]),
          fresh.snapshot.run.revision, freshEncryption, signal);
        const freshCheckpoint = await openSnapshotCheckpoint({
          runId: args.input.runId,
          checkpointEnvelope: fresh.snapshot.checkpointEnvelope,
          ...freshEncryption,
          ...(signal ? { signal } : {}),
        });
        const exact = fresh.snapshot.run.revision === args.input.expectedRevision + 1
          && preparedRecoveries.every((prepared, index) => {
            const freshPrior = rows[index * 2]!;
            const replacement = rows[index * 2 + 1]!;
            return freshPrior.index.lifecycle === 'superseded'
              && replacement.index.parentRecordId === prepared.parentRecordId
              && replacement.index.memberOrdinal === prepared.prior.index.memberOrdinal
              && replacement.index.sequence === prepared.newSequence
              && replacement.index.attempt === prepared.newAttempt
              && replacement.index.lifecycle === 'pending'
              && replacement.progress.previousAttemptRecordId === prepared.prior.index.id
              && sameStrictJsonValue(replacement.progress, prepared.progress);
          })
          && freshCheckpoint?.nextSequence === nextSequence.toString();
        if (exact) return WorkflowActionOutputSchemasV1['workflow.run.resume'].parse({ run: fresh.snapshot.run, intent: 'resumed' });
        throw workflowError('currentness_conflict');
      }
      translateStorageError(error);
    }
    const body = record(stored);
    return WorkflowActionOutputSchemasV1['workflow.run.resume'].parse({ run: body.run, intent: 'resumed' });
  };

  type ReviewArgs = Extract<RunArgs, { actionId: 'workflow.run.invocations.publish_draft' | 'workflow.run.invocations.complete_review' }>;
  type OpenedRun = Awaited<ReturnType<typeof openAccepted>>;
  type OpenedRow = Awaited<ReturnType<typeof readPriorProgress>>;

  const reviewStructure = async (opened: OpenedRun, row: OpenedRow, signal?: AbortSignal) => {
    const structure = await resolveWorkflowInvocationStructureV1({ definition: opened.accepted.definition,
      frozenChildren: opened.accepted.frozenChildren, invocation: row,
      keyOfInvocation: invocation => invocation.index.id,
      readInvocation: id => readPriorProgress(row.index.runId, id, opened, signal) });
    if (!structure || structure.leaf.kind === 'workflow' || structure.leaf.kind === 'finish') throw workflowError('ineligible_state');
    return { ...structure, leaf: structure.leaf };
  };

  const reviewResultContract = (opened: OpenedRun, structure: Awaited<ReturnType<typeof reviewStructure>>): ExecutionRunProfileResultContract | undefined => {
    if (structure.leaf.kind === 'code') return structure.leaf.output;
    if (structure.leaf.kind !== 'action') return structure.leaf.result;
    const frozen = opened.accepted.materializedLeaves.find(entry => entry.sourceKey === structure.sourceKey
      && entry.blockId === structure.leaf.id && entry.kind === 'action');
    if (!frozen?.actionContract || frozen.actionId !== structure.leaf.actionId) throw workflowError('content_unavailable');
    const schema = PluginJsonSchemaV2Schema.safeParse(readWorkflowActionOutputSchemaV1(frozen.actionContract));
    if (!schema.success) throw workflowError('content_unavailable');
    return { kind: 'json', schema: schema.data };
  };

  const sealReviewProgress = (opened: OpenedRun, index: OpenedRow['index'], progress: WorkflowProgressEnvelopeV1) =>
    serializeWorkflowStoredContentEnvelopeV1(sealWorkflowProgressStoredEnvelopeV1({
      ...sealMode(opened.enc, deps.randomBytes), binding: { v: 1, purpose: 'invocation_progress', accountId: opened.accountId,
        runId: index.runId, recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
        memberOrdinal: index.memberOrdinal, attempt: index.attempt }, progress }));

  const reviewActionStep = async (args: ReviewArgs, opened: OpenedRun, prior: OpenedRow) => {
    const { context, input } = args;
    const signal = context.signal;
    if (context.surface !== 'ui' || !isPresentUserHostInvocation(context)
      || context.actionCaller?.kind === 'session' || context.actionCaller?.kind === 'workflowRun'
      || context.externalActionTarget !== undefined
      || await deps.resolveAccountId(signal) !== opened.snapshot.run.ownerAccountId) throw workflowError('run_access_denied');
    if (args.actionId !== 'workflow.run.invocations.complete_review') throw workflowError('ineligible_state');
    if (args.input.mode !== 'use_result' || args.input.note !== undefined || args.input.followUp !== undefined) throw workflowError('invalid_input');
    const decision = WorkflowActionApprovalDecisionV1Schema.safeParse(args.input.value);
    if (!decision.success) throw workflowError('invalid_input');
    const facts = WorkflowActionApprovalFactsV1Schema.safeParse(prior.progress.result).data;
    if (!facts || facts.actionRecordId !== prior.index.parentRecordId) throw workflowError('content_unavailable');
    const revision = input.expectedContentRevision;
    const output = (run: unknown, invocation: unknown) =>
      WorkflowActionOutputSchemasV1['workflow.run.invocations.complete_review'].parse({ run, invocation, disposition: 'completed' });
    if (prior.index.lifecycle === 'completed' && facts.answer?.decision === decision.data
      && facts.answer.revision === revision) return output(opened.snapshot.run, prior.index);
    if (prior.index.contentRevision !== revision) throw workflowError('currentness_conflict');
    if (prior.index.lifecycle !== 'waiting_for_review' || facts.answer) throw workflowError('ineligible_state');
    const { runId, id: recordId } = prior.index;
    const signature = opened.enc.runCrypto.mode === 'e2ee' ? await deps.signWorkflowActionApproval?.(
      createWorkflowActionApprovalSigningInputV1({ runId, recordId, actionId: facts.actionId,
        inputDigest: digestWorkflowActionApprovalInputV1(facts.input), revision, decision: decision.data }), signal) : undefined;
    if (opened.enc.runCrypto.mode === 'e2ee' && !signature) throw workflowError('automation_rearm_required');
    const progress = applyWorkflowInvocationFactV1({
      ...prior.progress,
      result: { ...facts, answer: { decision: decision.data, revision, ...(signature ? { signature } : {}) } },
      review: { resultSource: { kind: 'human', accountId: opened.snapshot.run.ownerAccountId },
        decision: { kind: 'use_result', requestedFromContentRevision: revision } },
    }, {}, { previousLifecycle: prior.index.lifecycle, lifecycle: 'completed', observedAtMs: Date.now() });
    let stored: unknown;
    try {
      stored = await deps.storage.execute({ operation: 'invocations.complete_review', runId, invocationId: recordId,
        invocationAttempt: prior.index.attempt, expectedContentRevision: revision, accountCurrentness: opened.enc.witness,
        contentEnvelope: sealReviewProgress(opened, prior.index, progress), mode: 'use_result' }, signal ? { signal } : {});
    } catch (error) {
      translateStorageError(error, { unconfirmedWrite: 'workflow_outcome_unresolved' });
    }
    const result = record(stored);
    return output(result.run, record(result.invocation).index);
  };

  const review = async (args: ReviewArgs, ingressContext?: WorkflowIngressContextV1) => {
    const { input } = args;
    const signal = args.context.signal;
    if (input.invocation.recordId === workflowAdmissionReviewIdV1(input.runId)) {
      if (args.context.actionCaller?.kind === 'session'
        || args.context.actionCaller?.kind === 'workflowRun' || args.context.externalActionTarget !== undefined) {
        throw workflowError('run_access_denied');
      }
      if (args.actionId !== 'workflow.run.invocations.complete_review') throw workflowError('ineligible_state');
      if (args.input.mode !== 'use_result' || args.input.value !== undefined || args.input.note !== undefined
        || args.input.followUp !== undefined) throw workflowError('invalid_input');
      const prior = await readAdmissionReview(input.runId, input.invocation.recordId, signal);
      let stored: unknown;
      try {
        stored = await deps.storage.execute({ operation: 'invocations.complete_review', runId: input.runId,
          invocationId: prior.index.id, invocationAttempt: prior.index.attempt, expectedContentRevision: input.expectedContentRevision,
          contentEnvelope: prior.contentEnvelope, accountCurrentness: prior.census.ownerAccountCurrentness,
          mode: 'use_result' }, signal ? { signal } : {});
      } catch (error) {
        translateStorageError(error, { unconfirmedWrite: 'workflow_outcome_unresolved' });
      }
      const result = record(stored);
      return WorkflowActionOutputSchemasV1[args.actionId].parse({ run: result.run,
        invocation: record(result.invocation).index, disposition: result.disposition });
    }
    const opened = await openAccepted(input.runId, signal);
    const prior = await readPriorProgress(input.runId, input.invocation.recordId, opened, signal);
    if (prior.index.runId !== input.runId || prior.index.id !== input.invocation.recordId) throw workflowError('content_unavailable');
    if (isWorkflowActionApprovalInvocationV1(prior.index)) return await reviewActionStep(args, opened, prior);
    const completing = args.actionId === 'workflow.run.invocations.complete_review';
    // Use and Generate both admit work on the admitted Run: this decide step is
    // their one authority check (step 2, check once at admission).
    if (completing) await assertControllerDominates(args, opened.accepted, ingressContext, deps.isAcceptedAuthorizationCurrent, deps);
    else assertRunResourceRestriction(args.context, { machineId: opened.accepted.machineId,
      project: opened.accepted.workspaceTarget.project }, deps.normalizeAbsolutePath);
    if (args.actionId === 'workflow.run.invocations.publish_draft' || args.input.mode === 'use_result') {
      assertRunTextFromItsPerson(args.context, opened.accepted);
    }
    const callerAccountId = await deps.resolveAccountId(signal);
    // Execution/approval authority does not identify the author of supplied bytes.
    const author = artifactSavedByFromActionContextV1({ ...args.context, runtimeAccountId: callerAccountId });
    const suppliedResultSource = author?.kind === 'agent'
      ? { kind: 'published', by: 'agent' } as const
      : { kind: 'human', accountId: callerAccountId } as const;
    const structure = await reviewStructure(opened, prior, signal);
    const contract = reviewResultContract(opened, structure);
    const wait = structure.leaf.kind === 'wait' ? structure.leaf : undefined;
    const fieldless = wait !== undefined && contract === undefined;
    const note = args.actionId === 'workflow.run.invocations.complete_review' && args.input.mode === 'use_result'
      ? args.input.note?.trim() || undefined : undefined;
    const requireValidValue = (value: WorkflowProgressEnvelopeV1['result']) => {
      if (fieldless) {
        if (value !== undefined) throw workflowError('invalid_input');
        return;
      }
      if (value === undefined) throw workflowError('invalid_input');
      const decoded = decodeExecutionRunResultObservation({ encoding: 'typed', value }, contract);
      if (!decoded.ok) throw workflowError('invalid_input');
    };
    const completeOutput = (run: WorkflowRunSummaryV1, row: OpenedRow) => WorkflowActionOutputSchemasV1['workflow.run.invocations.complete_review'].parse({
      run, invocation: row.index, disposition: args.actionId === 'workflow.run.invocations.complete_review' && args.input.mode === 'generate' ? 'generation_requested' : 'completed',
    });
    const exactDecision = (row: OpenedRow) => {
      if (args.actionId !== 'workflow.run.invocations.complete_review') return false;
      const decision = row.progress.review?.decision;
      if (!decision || decision.kind !== args.input.mode || decision.requestedFromContentRevision !== input.expectedContentRevision) return false;
      if (args.input.mode === 'generate') return true;
      if (args.input.mode === 'withdraw') return sameStrictJsonValue(row.progress.review?.resultSource, suppliedResultSource);
      const source = row.progress.review?.resultSource;
      const compareSource = args.input.value !== undefined || (wait !== undefined && source !== undefined);
      return decision.kind === 'use_result' && decision.note === note
        && sameStrictJsonValue(decision.followUp ?? null, args.input.followUp ?? null)
        && (!compareSource || sameStrictJsonValue(source, suppliedResultSource))
        && (args.input.value === undefined || sameStrictJsonValue(row.progress.result, args.input.value));
    };
    const rejoin = async (fresh: OpenedRun, row: OpenedRow) => {
      if (!exactDecision(row) || args.actionId !== 'workflow.run.invocations.complete_review') return undefined;
      if (args.input.mode !== 'generate') return row.index.lifecycle === 'completed' ? completeOutput(fresh.snapshot.run, row) : undefined;
      if (classifyWorkflowHoldV1({ lifecycle: row.index.lifecycle, progress: row.progress, isCurrent: true }) === 'generate') return completeOutput(fresh.snapshot.run, row);
      if (row.index.lifecycle !== 'superseded') return undefined;
      const replacementId = deriveWorkflowReplacementId(['workflow.review.generate', input.runId, row.index.id, input.expectedContentRevision]);
      const replacement = await readPriorProgress(input.runId, replacementId, fresh, signal);
      if (replacement.index.lifecycle === 'superseded' || replacement.index.lifecycle === 'cancelled'
        || replacement.index.runId !== row.index.runId || replacement.index.parentRecordId !== row.index.parentRecordId
        || replacement.index.memberOrdinal !== row.index.memberOrdinal || BigInt(replacement.index.attempt) !== BigInt(row.index.attempt) + 1n
        || replacement.progress.previousAttemptRecordId !== row.index.id
        || replacement.progress.logicalInvocationRecordId !== row.progress.logicalInvocationRecordId
        || replacement.progress.blockKind !== row.progress.blockKind
        || !sameStrictJsonValue(replacement.progress.invocationPath, row.progress.invocationPath)) return undefined;
      return completeOutput(fresh.snapshot.run, replacement);
    };
    if (args.actionId === 'workflow.run.invocations.complete_review' && args.input.mode === 'generate') {
      if (structure.leaf.kind !== 'step' || !await resolveWorkflowRetainedConversationAttemptV1({ invocation: prior,
        readInvocation: id => readPriorProgress(input.runId, id, opened, signal) })) throw workflowError('continuation_unavailable');
      if (prior.progress.uncertainPriorEffects && args.input.acknowledgeUncertainPriorEffects !== true) throw workflowError('workflow_outcome_unresolved');
      if (!prior.progress.uncertainPriorEffects && args.input.acknowledgeUncertainPriorEffects === true) throw workflowError('invalid_input');
    }
    const existing = await rejoin(opened, prior);
    if (existing) return existing;
    if (prior.index.contentRevision !== input.expectedContentRevision) throw workflowError('currentness_conflict');
    const held = prior.index.lifecycle === 'waiting_for_review';
    if (completing && !held) throw workflowError('ineligible_state');
    if (!isWorkflowDraftPublicationLifecycleV1(prior.index.lifecycle)
      || (!held && structure.leaf.kind === 'wait')) throw workflowError('ineligible_state');
    if (structure.leaf.kind !== 'wait' && !structure.leaf.pauseForReview) throw workflowError('ineligible_state');
    if (!held && prior.progress.previousAttemptRecordId) {
      const previous = await readPriorProgress(input.runId, prior.progress.previousAttemptRecordId, opened, signal);
      if (previous.progress.review?.decision?.kind === 'generate') throw workflowError('ineligible_state');
    }
    let progress: WorkflowProgressEnvelopeV1;
    if (args.actionId === 'workflow.run.invocations.publish_draft') {
      requireValidValue(args.input.value);
      progress = WorkflowProgressEnvelopeV1Schema.parse({ ...prior.progress, result: args.input.value,
        review: { ...prior.progress.review, resultSource: { kind: 'published', by: suppliedResultSource.kind === 'human' ? 'user' : 'agent' } } });
    } else if (args.input.mode === 'use_result') {
      const value = args.input.value === undefined ? prior.progress.result : args.input.value;
      if (wait?.choices) {
        const choice = wait.choices.find(choice => choice.id === value);
        if (!choice || (choice.requireNote && note === undefined)) throw workflowError('invalid_input');
      }
      if (contract !== undefined || !wait?.choices) requireValidValue(value);
      if (!wait && note !== undefined) throw workflowError('invalid_input');
      if (args.input.followUp?.kind === 'run_started') {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) throw workflowError('invalid_input');
        const plan = record(value);
        if (typeof plan.document !== 'string' || plan.proposal === undefined) throw workflowError('invalid_input');
        const child = await openAccepted(args.input.followUp.runId, signal);
        if (!matchesWorkflowAcceptedDefinitionV1(child.accepted.authoredDefinition, plan.proposal,
            ingressContext ? { context: ingressContext } : {})) throw workflowError('invalid_input');
      }
      progress = WorkflowProgressEnvelopeV1Schema.parse({ ...prior.progress, ...(value === undefined ? {} : { result: value }),
        review: { ...prior.progress.review, ...(wait || args.input.value !== undefined ? { resultSource: suppliedResultSource } : {}),
          decision: { kind: 'use_result', requestedFromContentRevision: input.expectedContentRevision,
            ...(note === undefined ? {} : { note }), ...(args.input.followUp ? { followUp: args.input.followUp } : {}) } } });
    } else if (args.input.mode === 'withdraw') {
      if (!wait) throw workflowError('ineligible_state');
      if (!workflowWaitAsksForAnswerV1(wait)) throw workflowError('invalid_input', undefined,
        'This step only asks whether to go on, so there is no answer to withdraw. Continue it, or stop the Run.');
      const { result: _unanswered, ...unanswered } = prior.progress;
      progress = WorkflowProgressEnvelopeV1Schema.parse({ ...unanswered, review: { resultSource: suppliedResultSource,
        decision: { kind: 'withdraw', requestedFromContentRevision: input.expectedContentRevision } } });
    } else {
      progress = WorkflowProgressEnvelopeV1Schema.parse({ ...prior.progress, review: { ...prior.progress.review,
        decision: { kind: 'generate', requestedFromContentRevision: input.expectedContentRevision } } });
    }
    if (args.actionId === 'workflow.run.invocations.complete_review' && args.input.mode !== 'generate') {
      progress = applyWorkflowInvocationFactV1(progress, {}, {
        previousLifecycle: prior.index.lifecycle, lifecycle: 'completed', observedAtMs: Date.now(),
      });
    }
    const contentEnvelope = sealReviewProgress(opened, prior.index, progress);
    let stored: unknown;
    try {
      stored = await deps.storage.execute({ operation: completing ? 'invocations.complete_review' : 'invocations.publish_draft',
        runId: input.runId, invocationId: prior.index.id, invocationAttempt: prior.index.attempt,
        expectedContentRevision: input.expectedContentRevision, accountCurrentness: opened.enc.witness, contentEnvelope,
        ...(args.actionId === 'workflow.run.invocations.complete_review' ? { mode: args.input.mode } : {}) }, signal ? { signal } : {});
    } catch (error) {
      if (completing && isIndeterminateWrite(error)) {
        const fresh = await openAccepted(input.runId, signal);
        const row = await readPriorProgress(input.runId, prior.index.id, fresh, signal);
        const joined = await rejoin(fresh, row);
        if (joined) return joined;
        throw workflowError('currentness_conflict');
      }
      translateStorageError(error);
    }
    const body = record(stored);
    const invocation = record(body.invocation);
    const index = WorkflowRunInvocationIndexV1Schema.parse(invocation.index);
    if (index.id !== prior.index.id || index.runId !== input.runId || index.attempt !== prior.index.attempt) throw workflowError('content_unavailable');
    const published = openProgress(input.runId, index, invocation.contentEnvelope, opened);
    if (args.actionId === 'workflow.run.invocations.publish_draft') return WorkflowActionOutputSchemasV1[args.actionId].parse({
      invocation: { index, progress: published, parentRevision: body.parentRevision } });
    return WorkflowActionOutputSchemasV1[args.actionId].parse({ run: body.run, invocation: index, disposition: body.disposition });
  };

  function execute(args: Parameters<WorkflowRunActionOwner['execute']>[0],
    ingressContext?: WorkflowIngressContextV1): ReturnType<WorkflowRunActionOwner['execute']>;
  function execute(args: WorkflowActionExecuteArgs<'workflow.run.wait'>,
    ingressContext: WorkflowIngressContextV1 | undefined, combined: WorkflowCombinedRunStartV1): Promise<ReturnType<typeof WorkflowRunWaitSnapshotV1Schema.parse>>;
  function execute(args: WorkflowActionExecuteArgs<'workflow.run.invocations.list'>,
    ingressContext: WorkflowIngressContextV1 | undefined, combined: WorkflowCombinedRunStartV1): ReturnType<WorkflowRunActionOwner['execute']>;
  function execute(args: WorkflowActionExecuteArgs<'workflow.run.wait'>,
    ingressContext: undefined, combined: undefined, automaticCheck: Parameters<ActionAutomationWaitV1>[0]['run']): Promise<ActionAutomationRunObservationV1>;
  function execute(args: WorkflowActionExecuteArgs<'workflow.run.cancel'>,
    ingressContext: undefined, combined: undefined, automaticCheck: Parameters<ActionAutomationWaitV1>[0]['run']): ReturnType<WorkflowRunActionOwner['execute']>;
  async function execute(args: Parameters<WorkflowRunActionOwner['execute']>[0],
    ingressContext?: WorkflowIngressContextV1, combined?: WorkflowCombinedRunStartV1,
    automaticCheck?: Parameters<ActionAutomationWaitV1>[0]['run']): Promise<Awaited<ReturnType<WorkflowRunActionOwner['execute']>> | ReturnType<typeof WorkflowRunWaitSnapshotV1Schema.parse> | ActionAutomationRunObservationV1> {
    let preopenedSnapshot: ReturnType<typeof parseSnapshot> | undefined;
    const caller = args.context.actionCaller;
    if ('runId' in args.input && args.input.runId && args.actionId !== 'workflow.run.start' && args.actionId !== 'workflow.run.list' && !combined && !automaticCheck
      && !(caller?.kind === 'workflowRun' && caller.runId === args.input.runId) && readAccountChangeRefusalV1(args.context)) {
      // Only the Run's own record names the Session it was started in. Other work never pays this read.
      preopenedSnapshot = await getSnapshot(args.input.runId, args.context.signal);
      const refusal = await readOtherPersonRecordRefusal(preopenedSnapshot.run.origin.originSessionId, args.context, { sessionList: deps.sessionList, sessionRead: deps.sessionRead });
      if (refusal) throw createActionExecuteFailureError({ ...refusal, effectAttempted: false });
    }
    if (args.actionId === 'workflow.run.invocations.complete_review' || args.actionId === 'workflow.run.invocations.publish_draft') return await review(args, ingressContext);
    if (args.actionId === 'workflow.run.start') return await start(args, ingressContext);
    // The caller's resource restriction is not the transport relay. Check it
    // before scoped reads or durable intents; unqualified controls stay key-free.
    const target = args.context.externalActionTarget;
    const restrictedRunId = 'runId' in args.input ? args.input.runId : undefined;
    const combinedPlacement = combined && await resolveWorkflowCombinedRunPlacementV1(
      combined, restrictedRunId, deps.readCombinedRunHost, deps.normalizeAbsolutePath);
    let preopenedAccepted: Awaited<ReturnType<typeof openAccepted>> | undefined;
    if (combinedPlacement?.receiverRunId) {
      const { accepted, enc, snapshot } = await readAccepted(combinedPlacement.receiverRunId, args.context.signal);
      const { project } = combinedPlacement;
      if (!sameStrictJsonValue(accepted.approvedOperation?.parent, combined?.parent)
        || accepted.workspaceTarget.sessionPlacement || snapshot.run.machineId !== project.machineId) throw combinedRunPlacementMismatch();
      assertRunResourceRestriction({ externalActionTarget: { kind: 'machine', machineId: project.machineId, project } },
        { machineId: accepted.machineId, project: accepted.workspaceTarget.project }, deps.normalizeAbsolutePath);
      if (args.actionId === 'workflow.run.wait') {
        await prepareRunRecipients(combinedPlacement.receiverRunId, enc, snapshot.keyCensus, () => accepted.visibleTeamId, args.context.signal);
      }
    } else if (!automaticCheck && target !== undefined && typeof restrictedRunId === 'string'
      && args.actionId !== 'workflow.run.list'
      && args.actionId !== 'workflow.run.get'
      && args.actionId !== 'workflow.run.resume'
      && args.actionId !== 'workflow.run.invocations.get'
      && args.actionId !== 'workflow.run.invocations.retry') {
      if (target.kind !== 'machine') throw workflowError('target_unavailable');
      if (args.actionId === WORKFLOW_RUN_CANCEL_ACTION_ID_V1 && args.input.machineId !== undefined) {
        assertRunResourceRestriction(args.context, { machineId: args.input.machineId }, deps.normalizeAbsolutePath);
      } else if (target.project) {
        const opened = await openAccepted(restrictedRunId, args.context.signal);
        assertRunResourceRestriction(args.context, { machineId: opened.accepted.machineId, project: opened.accepted.workspaceTarget.project }, deps.normalizeAbsolutePath);
        preopenedAccepted = opened;
      } else {
        const snapshot = await getSnapshot(restrictedRunId, args.context.signal);
        assertRunResourceRestriction(args.context, { machineId: snapshot.run.machineId }, deps.normalizeAbsolutePath);
        preopenedSnapshot = snapshot;
      }
    }
    if (args.actionId === 'workflow.run.summaries') {
      const hostWorkflowRun = args.context.actionCaller?.kind === 'workflowRun'
        && args.context.actionCaller.authorization.principal.kind === 'host'
        && !args.context.externalActionCredential
        && !args.context.externalActionExecutionAuthorization;
      if (target !== undefined && !hostWorkflowRun) throw workflowError('target_unavailable');
      try {
        const result = WorkflowActionOutputSchemasV1[args.actionId].parse(await deps.storage.execute({
          operation: 'summaries', request: args.input, pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
        }, args.context.signal ? { signal: args.context.signal } : {}));
        if (('sourceArtifactIds' in args.input) !== ('summaries' in result)
          || ('automationIds' in args.input) !== ('automationSummaries' in result)) throw workflowError('content_unavailable');
        return result;
      } catch (error) {
        translateStorageError(error);
      }
    }
    if (args.actionId === 'workflow.run.list') {
      if (target !== undefined && (target.kind !== 'machine'
        || (args.input.machineId !== undefined && args.input.machineId !== target.machineId))) {
        throw workflowError('target_unavailable');
      }
      if (args.input.projection !== undefined) {
        WorkflowRunListRequestV1Schema.parse(args.input);
        if (target?.kind === 'machine' && target.project) throw workflowError('target_unavailable');
      }
      try {
        if (args.input.includeTriggerDispositions && target?.kind === 'machine' && target.project) throw workflowError('target_unavailable');
        const underSessionIds = args.input.underSessionId === undefined ? null
          : deps.sessionList ? await readActionCallerLedSubtreeSessionIds({ sessionList: deps.sessionList }, args.context, args.input.underSessionId) : null;
        if (args.input.underSessionId !== undefined && underSessionIds === null) throw workflowError('target_unavailable');
        let callerEncryption: Promise<WorkflowRunReadEncryptionV1> | undefined;
        const projectPage = async (raw: unknown) => {
          const storagePage = record(raw);
          if (storagePage.projection !== args.input.projection) throw workflowError('content_unavailable');
          if (args.input.projection === 'machine_control') return WorkflowRunListResultV1Schema.parse(storagePage);
          const page = {
            runs: WorkflowRunListResultV1Schema.shape.runs.parse(storagePage.runs),
            nextCursor: WorkflowRunListResultV1Schema.shape.nextCursor.parse(storagePage.nextCursor),
          };
          if (args.input.projection === 'membership') return WorkflowActionOutputSchemasV1[args.actionId].parse({
            ...page, projection: 'membership', metadataByRunId: {},
          });
          const acceptedEnvelopesByRunId = record(storagePage.acceptedEnvelopesByRunId);
          // Rows with a sealed display summary arrive without their frozen
          // program unless this request names authored steps.
          const displayEnvelopesByRunId = record(storagePage.displayEnvelopesByRunId ?? {});
          const activity = args.input.projection === 'activity';
          const keyCensusByRunId = record(storagePage.keyCensusByRunId);
          // Home omits both slots when the Run lifecycle has produced neither envelope.
          const hasContentSlot = (runId: string) => Object.hasOwn(acceptedEnvelopesByRunId, runId)
            || Object.hasOwn(displayEnvelopesByRunId, runId);
          const readEncryption = page.runs.some(run => (!activity || Object.hasOwn(keyCensusByRunId, run.id)) && hasContentSlot(run.id))
            ? await (callerEncryption ??= deps.resolveReadEncryption?.(args.context.signal) ?? encryption(args.context.signal)) : undefined;
          const rootProgressByRunId = record(storagePage.rootProgressByRunId ?? {});
          const heldProgressByRunId = record(storagePage.heldProgressByRunId ?? {});
          const metadataByRunId: Record<string, WorkflowRunPrivateMetadataV1> = {};
          const supportsAnotherRoundByRunId: Record<string, boolean> = {};
          const callerAccessByRunId: Record<string, ReturnType<typeof projectRunCallerAccess>> = {};
          const invocationProvenance: NonNullable<ReturnType<typeof WorkflowRunListResultV1Schema.parse>['invocationProvenance']> = [];
          const activeWaits: NonNullable<ReturnType<typeof WorkflowRunListResultV1Schema.parse>['activeWaits']> = [];
          let pageSubjectServerIdPromise: Promise<string | undefined> | undefined;
          const readPageSubjectServerId = () => (
            pageSubjectServerIdPromise ??= Promise.resolve(deps.resolveSubjectServerId?.(args.context.signal)).then(id => id ?? undefined)
          );
          const projectedRows = await withWorkflowRunOwnerKeyOpenerV1(readEncryption, async (openOwnerKey) =>
            await Promise.all(page.runs.map(async (run) => {
            if (activity && !Object.hasOwn(keyCensusByRunId, run.id)) {
              return { kind: 'passthrough' as const, run };
            }
            let callerAccess: ReturnType<typeof projectRunCallerAccess> | undefined;
            let supportsAnotherRound: boolean | undefined;
            const rowInvocationProvenance: NonNullable<ReturnType<typeof WorkflowRunListResultV1Schema.parse>['invocationProvenance']> = [];
            const rowActiveWaits: NonNullable<ReturnType<typeof WorkflowRunListResultV1Schema.parse>['activeWaits']> = [];
            let origin = run.origin;
            let matchesResource = !(target?.kind === 'machine' && target.project);
            let matchesDestination = args.input.targetSessionId === undefined;
            let matchesUnder = underSessionIds === null || (run.origin.originSessionId !== undefined
              && underSessionIds.has(run.origin.originSessionId));
            if (run.workflowCustodyState === null) {
              return matchesResource && matchesDestination && matchesUnder
                ? { kind: 'passthrough' as const, run }
                : { kind: 'filtered' as const, runId: run.id, callerAccess, supportsAnotherRound, rowInvocationProvenance, rowActiveWaits };
            }
            let projected: WorkflowRunPrivateMetadataV1 | null;
            let where: WorkflowRunSummaryV1['where'] = null;
            let startedBy: WorkflowRunSummaryV1['startedBy'] = null;
            let sourceSavedBy: WorkflowRunSummaryV1['sourceSavedBy'];
            let stepProgress: WorkflowRunSummaryV1['stepProgress'] = null;
            let resultProvenance: WorkflowProgressEnvelopeV1['resultProvenance'];
            let startWaitReason: WorkflowRunSummaryV1['startWaitReason'] = null;
            let observedAgentTurns: WorkflowRunSummaryV1['observedAgentTurns'];
            let stepProgressCurrentness = openRootProgress(run.id, rootProgressByRunId[run.id], undefined, run.ownerAccountId).stepProgressCurrentness;
            const hasHeldProjection = Object.hasOwn(heldProgressByRunId, run.id);
            let heldStep: WorkflowRunSummaryV1['heldStep'] = hasHeldProjection || args.input.attention === 'required' ? null : undefined;
            try {
              const census = WorkflowRunRecipientCensusResponseV1Schema.parse(keyCensusByRunId[run.id]);
              // Control access is admitted by the Home even before the Machine seals the snapshot.
              callerAccess = projectRunCallerAccess(census);
              if (!hasContentSlot(run.id)) {
                projected = null;
              } else {
                if (!readEncryption) throw workflowError('content_unavailable');
                const resolved = await resolveWorkflowRunDataKeyV1({ encryption: readEncryption, census, openOwnerKey });
                if (resolved.kind !== 'available') throw workflowError(resolved.reason);
                ({ stepProgress, stepProgressCurrentness, resultProvenance, startWaitReason, observedAgentTurns } = openRootProgress(run.id,
                  rootProgressByRunId[run.id], resolved.encryption, census.ownerAccountId));
                const rawEnvelope = acceptedEnvelopesByRunId[run.id];
                const rawDisplay = displayEnvelopesByRunId[run.id];
                const envelope = typeof rawEnvelope === 'string' ? parseWorkflowStoredContentEnvelopeV1(rawEnvelope) : null;
                if (typeof rawEnvelope === 'string' && !envelope) throw workflowError('content_unavailable');
                // This Run waits for its commit's approval: its program isn't sealed yet, which is not unreadable content.
                if (!envelope && rawDisplay == null && run.state === 'waiting_for_review' && run.workflowCustodyState === 'pending') {
                  const hold = hasHeldProjection ? projectHeldStep(heldProgressByRunId[run.id], run.id, census.ownerAccountId, resolved.encryption,
                    () => summarizedStepContext(undefined, { blockId: '$root', scope: [] })) : null;
                  if (!hasHeldProjection || hold?.invocationId === workflowAdmissionReviewIdV1(run.id)) {
                    assertRunResourceRestriction(args.context, { machineId: run.machineId }, deps.normalizeAbsolutePath);
                    if (matchesDestination && matchesUnder) {
                      return {
                        kind: 'row' as const,
                        runId: run.id,
                        callerAccess,
                        supportsAnotherRound,
                        projected: null,
                        rowInvocationProvenance,
                        rowActiveWaits,
                        row: activity || !hold ? run : { ...run, heldStep: hold },
                      };
                    }
                    return {
                      kind: 'filtered' as const,
                      runId: run.id,
                      callerAccess,
                      supportsAnotherRound,
                      rowInvocationProvenance,
                      rowActiveWaits,
                    };
                  }
                }
                const acceptedOpen = envelope ? { ...openMode(resolved.encryption), envelope,
                  binding: { v: 1, purpose: 'accepted_snapshot', accountId: census.ownerAccountId, runId: run.id } } as const : null;
                // A row shows only listed facts: the sealed display summary, or
                // for Runs admitted before summaries the snapshot's listed facts.
                // The frozen program is admitted only when this page must name
                // authored steps or derive an older snapshot's destinations.
                let accepted: WorkflowAcceptedSnapshotListingV1;
                let stepNames: WorkflowRunDisplaySummaryV1['stepNames'];
                if (acceptedOpen) {
                  const listed = openWorkflowAcceptedSnapshotListingStoredEnvelopeV1(acceptedOpen);
                  if (listed.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(listed));
                  accepted = listed.content;
                } else {
                  const displayEnvelope = typeof rawDisplay === 'string' ? parseWorkflowStoredContentEnvelopeV1(rawDisplay) : null;
                  if (!displayEnvelope) throw workflowError('content_unavailable');
                  const summary = openWorkflowRunDisplaySummaryStoredEnvelopeV1({ ...openMode(resolved.encryption), envelope: displayEnvelope,
                    binding: { v: 1, purpose: 'display_summary', accountId: census.ownerAccountId, runId: run.id } });
                  if (summary.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(summary));
                  accepted = summary.content;
                  stepNames = summary.content.stepNames;
                }
                await prepareRunRecipients(run.id, resolved.encryption, census, () => accepted.visibleTeamId, args.context.signal, readPageSubjectServerId);
                let program: WorkflowRunAcceptedContentV1 | undefined;
                const openProgram = () => {
                  if (program) return program;
                  if (!acceptedOpen) throw workflowError('content_unavailable');
                  const opened = openWorkflowRunAcceptedContentStoredEnvelopeV1(acceptedOpen);
                  if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
                  return program = opened.content;
                };
                origin = projectAcceptedOrigin(accepted.origin, run.origin) ?? run.origin;
                supportsAnotherRound = supportsWorkflowAnotherRoundV1(accepted.authoredDefinition);
                assertRunResourceRestriction(args.context, { machineId: accepted.machineId,
                  project: accepted.workspaceTarget?.project }, deps.normalizeAbsolutePath);
                matchesResource = true;
                if (hasHeldProjection) {
                  // Summarized rows name the hold without opening the frozen program.
                  heldStep = projectHeldStep(heldProgressByRunId[run.id], run.id, census.ownerAccountId, resolved.encryption,
                    path => acceptedOpen ? authoredStepContext(openProgram(), path) : summarizedStepContext(stepNames, path));
                }
                const requested = args.input.invocationProvenance?.find(ref => ref.runId === run.id);
                const rawFacts = record(storagePage.invocationProgressByRunId ?? {})[run.id];
                if ((requested || args.input.includeActiveWaits) && Array.isArray(rawFacts)) {
                  for (const rawFact of rawFacts) {
                    const fact = record(rawFact);
                    const parsed = WorkflowRunInvocationIndexV1Schema.safeParse(fact.index);
                    if (!parsed.success || parsed.data.runId !== run.id) continue;
                    const index = parsed.data;
                    const isRequested = requested?.invocationRecordIds.includes(index.id);
                    const isActiveReview = args.input.includeActiveWaits === true && index.lifecycle === 'waiting_for_review';
                    if (!isRequested && !isActiveReview) continue;
                    const progress = openWorkflowProgressStoredEnvelopeV1({ ...openMode(resolved.encryption),
                      binding: { v: 1, purpose: 'invocation_progress', accountId: census.ownerAccountId, runId: run.id,
                        recordId: index.id, sequence: index.sequence, parentRecordId: index.parentRecordId,
                        memberOrdinal: index.memberOrdinal, attempt: index.attempt },
                      envelope: typeof fact.contentEnvelope === 'string' ? parseWorkflowStoredContentEnvelopeV1(fact.contentEnvelope) : null });
                    if (progress.kind !== 'available') continue;
                    if (isActiveReview && progress.content.blockKind === 'wait') {
                      rowActiveWaits.push({ index, progress: progress.content, parentRevision: run.revision });
                    }
                    if (!isRequested) continue;
                    const { definition } = authoredStepContext(openProgram(), progress.content.invocationPath);
                    const stepOrdinal = definition ? workflowBlockOrdinalV1(definition.blocks, progress.content.invocationPath.blockId) : null;
                    if (stepOrdinal) rowInvocationProvenance.push({ index, stepOrdinal,
                      ...(resultProvenance?.[index.id] ? { notificationCondition: resultProvenance[index.id]!.notificationCondition } : {}) });
                  }
                }
                const targetSessionIds = accepted.targetSessionIds
                  ?? deriveWorkflowDestinationsV1({ definition: openProgram().definition, materializedLeaves: openProgram().materializedLeaves,
                    originSessionId: accepted.origin?.originSessionId }).targetSessionIds;
                matchesDestination = args.input.targetSessionId === undefined || targetSessionIds.includes(args.input.targetSessionId);
                if (underSessionIds !== null) matchesUnder ||= targetSessionIds.some(id => underSessionIds.has(id));
                startedBy = accepted.startedBy;
                sourceSavedBy = readWorkflowRunSourceSavedByV1(accepted) ?? undefined;
                const workspaceTarget = accepted.workspaceTarget;
                where = workspaceTarget ? { machineId: workspaceTarget.project.machineId, directory: workspaceTarget.project.directory,
                  ...(workspaceTarget.sessionPlacement === undefined ? {} : { sessionPlacement: workspaceTarget.sessionPlacement }),
                  ...(workspaceTarget.project.workspaceRefId ? { workspaceRefId: workspaceTarget.project.workspaceRefId } : {}) } : undefined;
                // Names come from this already-opened snapshot, never a mutable
                // definition lookup. Unnamed Runs use the frozen authored step.
                const displayMetadata = readWorkflowRunDisplayMetadataV1(accepted, () => accepted.authoredDefinition);
                projected = displayMetadata
                  ? { kind: 'available', value: displayMetadata }
                  : null;
              }
            } catch (error) {
              // The public row remains useful even when this Account cannot
              // open its private accepted content on the current host.
              args.context.signal?.throwIfAborted();
              const code = (error as { code?: unknown })?.code;
              if (code === 'ERR_CANCELED' || (error instanceof Error && error.name === 'AbortError')) throw error;
              const reason = WorkflowOperationErrorCodeV1Schema.safeParse(code);
              projected = { kind: 'unavailable', reason: reason.success ? reason.data : 'content_unavailable' };
            }
            if (!matchesResource || !matchesDestination || !matchesUnder) return { kind: 'filtered' as const, runId: run.id, callerAccess, supportsAnotherRound, rowInvocationProvenance, rowActiveWaits };
            // Storage/control rows cannot author private accepted-source or observed-turn facts.
            const { observedAgentTurns: _unopenedTurns, ...activityRun } = run;
            const { sourceSavedBy: _unopenedSavedBy, ...publicRun } = activityRun;
            return {
              kind: 'row' as const,
              runId: run.id,
              callerAccess,
              supportsAnotherRound,
              projected,
              rowInvocationProvenance,
              rowActiveWaits,
              row: activity ? activityRun : { ...publicRun, origin, where, startedBy, stepProgress, stepProgressCurrentness, startWaitReason, heldStep,
                ...(run.state === 'skipped' && observedAgentTurns !== undefined ? { observedAgentTurns } : {}),
                ...(sourceSavedBy ? { sourceSavedBy } : {}) },
            };
          }))
          );
          const runs: WorkflowRunSummaryV1[] = [];
          for (const entry of projectedRows) {
            if (entry.kind === 'passthrough') {
              runs.push(entry.run);
              continue;
            }
            if (entry.callerAccess !== undefined) callerAccessByRunId[entry.runId] = entry.callerAccess;
            if (entry.supportsAnotherRound !== undefined) supportsAnotherRoundByRunId[entry.runId] = entry.supportsAnotherRound;
            if (entry.rowActiveWaits.length > 0) activeWaits.push(...entry.rowActiveWaits);
            if (entry.rowInvocationProvenance.length > 0) invocationProvenance.push(...entry.rowInvocationProvenance);
            if (entry.kind === 'filtered') continue;
            if (entry.projected) metadataByRunId[entry.runId] = entry.projected;
            runs.push(entry.row);
          }
          const visibleRunIds = new Set(runs.map(run => run.id));
          return WorkflowActionOutputSchemasV1[args.actionId].parse({
            runs,
            ...(activity ? { projection: 'activity' } : {}),
            metadataByRunId,
            supportsAnotherRoundByRunId: Object.fromEntries(runs.flatMap(run =>
              supportsAnotherRoundByRunId[run.id] === undefined ? [] : [[run.id, supportsAnotherRoundByRunId[run.id]]])),
            callerAccessByRunId: Object.fromEntries(runs.flatMap(run =>
              callerAccessByRunId[run.id] === undefined ? [] : [[run.id, callerAccessByRunId[run.id]]])),
            ...(args.input.includeActiveWaits ? { activeWaits: activeWaits.filter(wait => visibleRunIds.has(wait.index.runId)) } : {}),
            ...(args.input.includeTriggerDispositions && storagePage.triggerDispositions !== undefined
              ? { triggerDispositions: storagePage.triggerDispositions } : {}),
            ...(args.input.invocationProvenance ? { invocationProvenance: invocationProvenance.filter(fact => visibleRunIds.has(fact.index.runId)) } : {}),
            ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
          });
        };
        const { subject, includeActiveWaits, ...selection } = args.input;
        const subjectIndex = await readSubjectIndex(subject, args.context);
        let cursor = selection.cursor;
        for (;;) {
          args.context.signal?.throwIfAborted();
          const request = { ...selection, ...(target?.kind === 'machine' ? { machineId: target.machineId } : {}),
            ...(includeActiveWaits && !subjectIndex ? { includeActiveWaits } : {}),
            ...(cursor === undefined ? {} : { cursor }) };
          const page = await projectPage(await deps.storage.execute({ operation: 'list', request,
            ...(subjectIndex === undefined ? {} : { subjectIndex, ...(includeActiveWaits ? { includeSubjectActiveWaits: true } : {}) }),
            pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
          }, args.context.signal ? { signal: args.context.signal } : {}));
          if ((args.input.targetSessionId === undefined && args.input.underSessionId === undefined && !(target?.kind === 'machine' && target.project))
            || page.runs.length > 0 || !page.nextCursor) return page;
          cursor = page.nextCursor;
        }
      } catch (error) {
        translateStorageError(error);
      }
    }
    if (args.actionId === 'workflow.run.pause' || args.actionId === 'workflow.run.cancel' || args.actionId === 'workflow.run.delete'
      || args.actionId === 'workflow.run.read_state.set') {
      try {
        const operation = { 'workflow.run.pause': 'pause', 'workflow.run.cancel': 'cancel',
          'workflow.run.delete': 'delete', 'workflow.run.read_state.set': 'read_state.set' } as const;
        return WorkflowActionOutputSchemasV1[args.actionId].parse(await deps.storage.execute({ operation: operation[args.actionId], ...args.input }, {
          ...(args.context.signal ? { signal: args.context.signal } : {}),
          ...(args.actionId === 'workflow.run.delete' && args.context.onTransportIssued
            ? { onTransportIssued: args.context.onTransportIssued } : {}),
        }));
      } catch (error) {
        translateStorageError(error);
      }
    }
    if (args.actionId === 'workflow.run.resume') {
      if (args.input.mode === 'boundary') {
        if (args.context.authority !== 'present_user') {
          const opened = await openAccepted(args.input.runId, args.context.signal);
          // The actual controller is available only at Action admission. The
          // marked worker claim checks the original source's currentness once.
          await assertControllerDominates(args, opened.accepted, ingressContext, () => true, deps);
        } else if (target !== undefined) {
          if (target.kind !== 'machine') throw workflowError('target_unavailable');
          if (target.project) {
            const { accepted } = await openAccepted(args.input.runId, args.context.signal);
            assertRunResourceRestriction(args.context, {
              machineId: accepted.machineId, project: accepted.workspaceTarget.project,
            }, deps.normalizeAbsolutePath);
          } else {
            const snapshot = await getSnapshot(args.input.runId, args.context.signal);
            assertRunResourceRestriction(args.context, { machineId: snapshot.run.machineId }, deps.normalizeAbsolutePath);
          }
        }
        try {
          return WorkflowActionOutputSchemasV1[args.actionId].parse(await deps.storage.execute({ operation: 'resume', runId: args.input.runId, expectedRevision: args.input.expectedRevision }, args.context.signal ? { signal: args.context.signal } : {}));
        } catch (error) {
          translateStorageError(error);
        }
      }
      const restorePublisherMachineId = args.input.mode === 'recover'
        && args.input.invocations.some((choice) => choice.kind === 'restore_workspace')
        && args.context.externalActionTarget?.kind === 'machine'
        ? args.context.externalActionTarget.machineId
        : undefined;
      const opened = await openAccepted(args.input.runId, args.context.signal, restorePublisherMachineId);
      if (args.input.mode === 'recover') {
        return await recoverContinuations(args, opened, ingressContext);
      }
      throw workflowError('continuation_unavailable');
    }
    if (args.actionId === 'workflow.run.get') {
      const wantsUsage = args.input.includeUsage !== false;
      const { accountId, enc, snapshot, accepted } = await readAcceptedContent(
        args.input.runId,
        args.context.signal,
        undefined,
        undefined,
        { projectionOnly: true, includeUsage: wantsUsage,
          ...(args.context.accountMadeRunContentOnly ? { accountMadeOnly: true } : {}) },
      );
      assertRunResourceRestriction(args.context, { machineId: accepted.machineId, project: accepted.workspaceTarget?.project }, deps.normalizeAbsolutePath);
      await prepareRunRecipients(args.input.runId, enc, snapshot.keyCensus, () => accepted.visibleTeamId, args.context.signal);
      let checkpoint = null;
      if (snapshot.checkpointEnvelope) {
        const envelope = parseWorkflowStoredContentEnvelopeV1(snapshot.checkpointEnvelope);
        const opened = envelope && openWorkflowCheckpointStoredEnvelopeV1({ ...openMode(enc), binding: { v: 1, purpose: 'checkpoint', accountId, runId: args.input.runId }, envelope });
        if (!opened) throw workflowError('content_unavailable');
        if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
        checkpoint = WorkflowCheckpointEnvelopeV1Schema.parse(opened.content);
      }
      let result: unknown;
      let finalProducer: ReturnType<typeof projectWorkflowFinalResultProducerV1> | undefined;
      if (snapshot.resultEnvelope) {
        const envelope = parseWorkflowStoredContentEnvelopeV1(snapshot.resultEnvelope);
        const opened = envelope && openWorkflowFinalResultStoredEnvelopeV1({ ...openMode(enc), binding: { v: 1, purpose: 'final_result', accountId, runId: args.input.runId }, envelope });
        if (!opened) throw workflowError('content_unavailable');
        if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
        result = opened.content.result.value;
        finalProducer = projectWorkflowFinalResultProducerV1(opened.content, args.input.runId);
      }
      const usage = !wantsUsage
        ? undefined
        : snapshot.run.usageSummary !== undefined
          ? snapshot.run.usageSummary
          : args.context.workflowRunUsageMode === 'summary_only'
            ? undefined
            : await readRunUsage(args.input.runId, { accountId, enc }, args.context.signal);
      const { stepProgress, stepProgressCurrentness, startWaitReason, observedAgentTurns } = openRootProgress(args.input.runId, snapshot.rootProgress, enc, accountId);
      const heldStep = snapshot.heldProgress === undefined ? undefined
        : projectHeldStep(snapshot.heldProgress, args.input.runId, accountId, enc, path => authoredStepContext(accepted, path));
      const replaySeed = 'executionSeed' in accepted && accepted.executionSeed?.kind === 'replay'
        ? accepted.executionSeed : undefined;
      const replaySource = replaySeed?.source;
      const locateReplay = replaySource && createWorkflowAuthoredOccurrenceLocatorV1(replaySource.definition, replaySource.frozenChildren);
      const replayCut = replaySeed && locateReplay?.(replaySeed.fromOccurrencePath);
      const completedBranches = new Set(replaySource?.facts.filter(fact => fact.index.lifecycle === 'completed'
        && fact.progress.frame?.source.kind === 'branch').map(fact => JSON.stringify(fact.progress.invocationPath)));
      const reused = replaySource?.facts.filter(fact => {
        if (fact.index.lifecycle !== 'completed') return false;
        const path = fact.progress.invocationPath;
        const occurrence = locateReplay?.(path);
        return occurrence !== undefined && replayCut !== undefined && compareWorkflowReplayOccurrenceV1({
          path, order: occurrence.order, cut: replaySeed!.fromOccurrencePath, cutOrder: replayCut.order,
          wasBranchCompleted: frame => completedBranches.has(JSON.stringify(frame)),
        }) === 'before';
      }).map(fact => fact.progress.invocationPath);
      return WorkflowActionOutputSchemasV1[args.actionId].parse({
        ...(replaySeed === undefined ? {} : { replay: {
          sourceRunId: replaySeed.source.seededFromRunId, reused,
        } }),
        run: { ...snapshot.run, origin: projectAcceptedOrigin('origin' in accepted ? accepted.origin : undefined, snapshot.run.origin), stepProgress, stepProgressCurrentness, startWaitReason,
          observedAgentTurns: snapshot.run.state === 'skipped' ? observedAgentTurns : undefined,
          ...(heldStep === undefined ? {} : { heldStep }) },
        callerAccess: projectRunCallerAccess(snapshot.keyCensus),
        definition: accepted.definition,
        authoredDefinition: accepted.authoredDefinition,
        acceptedContext: projectAcceptedContext(accepted),
        ...(args.input.includeTriggerEventValues && accepted.triggerEventValues?.length
          ? { triggerEventValues: accepted.triggerEventValues } : {}),
        checkpoint,
        ...(result === undefined ? {} : { result }),
        ...(finalProducer?.kind === 'same_run' ? { finalOutputInvocationId: finalProducer.recordId } : {}),
        ...(finalProducer?.kind === 'source_run' ? { finalOutputSource: { runId: finalProducer.runId, recordId: finalProducer.recordId } } : {}),
        ...(usage === undefined ? {} : { usage }),
      });
    }
    if (args.actionId === 'workflow.run.wait') {
      const waitArgs = args;
      if (combined && !combinedPlacement?.receiverRunId) {
        const opened = preopenedAccepted ?? await openAccepted(args.input.runId, args.context.signal, undefined, preopenedSnapshot);
        preopenedAccepted = opened;
        if (!sameStrictJsonValue(opened.accepted.approvedOperation?.parent, combined.parent)) throw workflowError('run_access_denied');
      }
      const deadline = args.input.timeoutSeconds === undefined
        ? undefined
        : Date.now() + args.input.timeoutSeconds * 1_000;
      const unboundedCallingSession = !automaticCheck && combined === undefined && deadline === undefined
        && (args.context.surface === 'agent' || args.context.surface === 'mcp')
        && Boolean(args.context.defaultSessionId);
      let stored: unknown;
      let revision = 0;
      let wake: (() => void) | undefined;
      let failure: unknown;
      let lastSnapshot: ReturnType<typeof WorkflowRunWaitSnapshotV1Schema.parse> | undefined;
      const armDeadline = (finish: () => void) => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const schedule = () => {
          if (deadline === undefined) return;
          const remaining = deadline - Date.now();
          if (remaining <= 0) finish();
          // Re-arm at JavaScript's signed timer boundary against the same
          // authored budget, whether waiting for output or a feed change.
          else timer = setTimeout(schedule, Math.min(remaining, 2_147_483_647));
        };
        schedule();
        return () => { if (timer !== undefined) clearTimeout(timer); };
      };
      args.context.signal?.throwIfAborted();
      const suppressProgressOnly = !(!automaticCheck && args.context.onWaitSnapshot)
        && !(args.context.defaultSessionId && (args.context.surface === 'agent' || args.context.surface === 'mcp'));
      const observation = deps.storage.observeChanges?.(args.input.runId,
        () => { revision += 1; wake?.(); },
        (error) => { failure = error; wake?.(); },
        suppressProgressOnly ? { suppressProgressOnly: true } : undefined);
      try { for (;;) {
        args.context.signal?.throwIfAborted();
        if (failure !== undefined) throw failure;
        const observedRevision = revision;
        const initialAccepted = preopenedAccepted;
        const initialSnapshot = preopenedSnapshot;
        preopenedAccepted = undefined;
        preopenedSnapshot = undefined;
        const preWaitCheck = unboundedCallingSession || automaticCheck
          ? undefined
          : await assertWaitDoesNotOccupyTargetConversation(waitArgs, initialAccepted, initialSnapshot);
        const afterRevision = preWaitCheck?.afterRevision;
        let issuedAtRevision = observedRevision;
        try {
          stored = await deps.storage.execute({
            operation: 'wait', runId: args.input.runId,
            ...(args.input.conditions === undefined ? {} : { conditions: args.input.conditions }),
            ...(deadline !== undefined && Date.now() >= deadline ? { timeoutSeconds: 0 } : {}),
            ...(afterRevision === undefined ? {} : { afterRevision }),
          }, {
            ...(args.context.signal ? { signal: args.context.signal } : {}),
            ...(observation ? { onTransportIssued: () => { issuedAtRevision = revision; } } : {}),
          });
        } catch (error) {
          if (args.context.signal?.aborted) throw args.context.signal.reason;
          translateStorageError(error);
        }
        const raw = record(stored);
        if (unboundedCallingSession) {
          // The storage wait is one exact read. A settled terminal observation
          // cannot occupy this Session waiting on a future workflow branch.
          // Active work and passive sinks still require the caller's deadline.
          if (args.context.onWaitSnapshot || record(raw.run).workflowCustodyState !== 'settled'
            || (raw.observation !== 'terminal' && raw.observation !== 'not_matched_terminal')) {
            throw workflowError('invalid_input');
          }
        } else if (!automaticCheck) {
          const runObj = raw.run && typeof raw.run === 'object' && !Array.isArray(raw.run) ? record(raw.run) : undefined;
          const waitUnchanged = preWaitCheck !== undefined && runObj?.revision === preWaitCheck.runRevision && revision === observedRevision;
          const skipPostWaitCheck = raw.observation === 'changed'
            || raw.observation === 'terminal'
            || raw.observation === 'not_matched_terminal'
            || waitUnchanged;
          if (!skipPostWaitCheck) await assertWaitDoesNotOccupyTargetConversation(waitArgs);
        }
        args.context.signal?.throwIfAborted();
        if (failure !== undefined) throw failure;
        const onSnapshot = automaticCheck ? undefined : args.context.onWaitSnapshot;
        if (onSnapshot) {
          const snapshot = WorkflowRunWaitSnapshotV1Schema.parse({ run: raw.run });
          if (!lastSnapshot || !sameStrictJsonValue(lastSnapshot, snapshot)) {
            // Output backpressure preserves order, but must not retain an
            // observer after the caller cancels or its deadline expires.
            await new Promise<void>((resolve, reject) => {
              const signal = args.context.signal;
              let cancelDeadline = () => {};
              const cleanup = () => { cancelDeadline(); signal?.removeEventListener('abort', abort); wake = undefined; };
              const finish = () => { cleanup(); resolve(); };
              const fail = (error: unknown) => { cleanup(); reject(error); };
              const abort = () => fail(signal?.reason);
              wake = () => { if (failure !== undefined) fail(failure); };
              signal?.addEventListener('abort', abort, { once: true });
              if (signal?.aborted) { abort(); return; }
              cancelDeadline = armDeadline(finish);
              void Promise.resolve().then(() => {
                signal?.throwIfAborted();
                if (deadline === undefined || Date.now() < deadline) return onSnapshot(snapshot);
              }).then(finish, fail);
            });
            lastSnapshot = snapshot;
          }
          args.context.signal?.throwIfAborted();
          if (failure !== undefined) throw failure;
        }
        if (raw.observation === 'changed') continue;
        const automaticRun = automaticCheck ? WorkflowRunSummaryV1Schema.parse(raw.run) : undefined;
        const run = automaticRun ?? record(raw.run);
        const pendingCombinedSettlement = combined !== undefined && run.state !== 'interrupted' && run.state !== 'outcome_uncertain'
          && (run.workflowCustodyState !== 'settled'
            || !(typeof run.state === 'string' && isTerminalAutomationRunStateV3(run.state)));
        // The Run owner decides failure; interrupted checks remain unavailable.
        const automaticCheckTerminal = automaticCheck !== undefined
          && (run.state === 'interrupted' || typeof run.state === 'string' && isTerminalAutomationRunStateV3(run.state));
        // A passive observer does not settle when a condition or terminal state
        // is seen. Keep the same feed until its cancellation/authored deadline.
        if (!onSnapshot && (combined !== undefined && (run.state === 'interrupted' || run.state === 'outcome_uncertain')
          || automaticCheckTerminal
          || raw.observation !== 'waiting' && !pendingCombinedSettlement)) break;
        if (deadline !== undefined && Date.now() >= deadline) {
          stored = { observation: 'timeout', run: raw.run };
          break;
        }
        if (!observation) throw workflowError('target_unavailable');
        // A wake before the exact request was sent is covered by that read.
        // A wake after dispatch still needs catch-up, including on reconnect.
        await new Promise<void>((resolve) => {
          let cancelDeadline = () => {};
          const finish = () => {
            cancelDeadline();
            args.context.signal?.removeEventListener('abort', finish);
            wake = undefined;
            resolve();
          };
          wake = finish;
          args.context.signal?.addEventListener('abort', finish, { once: true });
          cancelDeadline = armDeadline(finish);
          if (revision !== issuedAtRevision || failure !== undefined || args.context.signal?.aborted) finish();
        });
      } } finally { await observation?.dispose(); }
      const raw = record(stored);
      // Combined producers consume the same private snapshot at settlement or
      // an interrupted recovery boundary. Public wait conditions stay unchanged.
      if (combined) {
        return WorkflowRunWaitSnapshotV1Schema.parse({ run: raw.run });
      }
      const { resultEnvelope: _ignored, keyCensus: _keyCensus, ...base } = raw;
      const automaticRun = automaticCheck ? WorkflowRunSummaryV1Schema.parse(raw.run) : undefined;
      const automaticObservation = automaticRun && { state: automaticRun.state,
        ...(automaticRun.errorCode === undefined ? {} : { errorCode: automaticRun.errorCode }) };
      if (typeof raw.resultEnvelope !== 'string') return automaticObservation ?? WorkflowActionOutputSchemasV1[args.actionId].parse(base);
      const census = WorkflowRunRecipientCensusResponseV1Schema.parse(raw.keyCensus);
      const resolved = await resolveWorkflowRunDataKeyV1({ encryption: await encryption(args.context.signal), census,
        ...(args.context.accountMadeRunContentOnly ? { accountMadeOnly: true } : {}) });
      if (resolved.kind !== 'available') {
        // The row alone decides a check. Only its explanation stays closed to a computer without the check's key.
        if (automaticObservation) return automaticObservation;
        throw workflowError(resolved.reason);
      }
      await prepareRunRecipients(args.input.runId, resolved.encryption, census,
        () => readSealedTeamId(args.input.runId, resolved.encryption, census.ownerAccountId, args.context.signal), args.context.signal);
      const envelope = parseWorkflowStoredContentEnvelopeV1(raw.resultEnvelope);
      const opened = envelope && openWorkflowFinalResultStoredEnvelopeV1({ ...openMode(resolved.encryption), binding: { v: 1, purpose: 'final_result', accountId: census.ownerAccountId, runId: args.input.runId }, envelope });
      if (!opened) throw workflowError('content_unavailable');
      if (opened.kind !== 'available') throw workflowError(workflowStoredContentReadErrorCodeV1(opened));
      if (automaticObservation) {
        const producer = projectWorkflowFinalResultProducerV1(opened.content, args.input.runId);
        return { ...automaticObservation, finalResult: opened.content,
          ...(producer.kind === 'same_run' ? { resultId: producer.recordId } : {}) };
      }
      return WorkflowActionOutputSchemasV1[args.actionId].parse({ ...base, result: opened.content.result.value });
    }
    if (args.actionId === 'workflow.run.invocations.list') {
      try {
        const { includeContent, knownProgressRevisions, ...input } = args.input;
        const page = record(await deps.storage.execute({
          operation: 'invocations.list',
          ...input,
          ...(includeContent === true ? { progressEnvelopes: true } : {}),
          ...(knownProgressRevisions === undefined ? {} : { knownProgressRevisions }),
          pageByteLimit: EXTERNAL_ACTION_RESPONSE_MAX_SERIALIZED_BYTES,
        }, args.context.signal ? { signal: args.context.signal } : {}));
        const result = WorkflowActionOutputSchemasV1[args.actionId].parse({
          invocations: page.invocations,
          parentRevision: page.parentRevision,
          ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
        });
        if (includeContent !== true) return result;
        // An empty authorized page has no private content to open.
        if (result.invocations.length === 0) return { ...result, invocationDetails: [] };
        const census = WorkflowRunRecipientCensusResponseV1Schema.parse(page.keyCensus);
        if (census.runId !== input.runId) throw workflowError('content_unavailable');
        const resolved = await resolveWorkflowRunDataKeyV1({ encryption: await readEncryption(args.context.signal), census,
          ...(args.context.accountMadeRunContentOnly ? { accountMadeOnly: true } : {}) });
        if (resolved.kind !== 'available') throw workflowError(resolved.reason);
        await prepareRunRecipients(input.runId, resolved.encryption, census,
          () => readSealedTeamId(input.runId, resolved.encryption, census.ownerAccountId, args.context.signal), args.context.signal);
        const envelopes = record(page.progressEnvelopesByInvocationId);
        // `result` and every opened `progress` were already schema-validated at
        // the storage/decrypt trust boundaries above; avoid re-parsing the page.
        return {
          ...result,
          invocationDetails: result.invocations.flatMap(index => {
            if (index.runId !== input.runId) throw workflowError('content_unavailable');
            if (!Object.hasOwn(envelopes, index.id) && knownProgressRevisions?.[index.id] === index.contentRevision) return [];
            return [{ index, parentRevision: result.parentRevision,
              progress: openProgress(input.runId, index, envelopes[index.id], {
                accountId: census.ownerAccountId, enc: resolved.encryption,
              }) }];
          }),
        };
      } catch (error) {
        await rethrowPreExecutionFailure(error, args.input.runId, args.context.signal);
        translateStorageError(error);
      }
    }
    if (args.actionId === 'workflow.run.invocations.get') {
      if (target !== undefined && target.kind !== 'machine') throw workflowError('target_unavailable');
      if (args.input.invocationId === workflowAdmissionReviewIdV1(args.input.runId)) {
        if (target !== undefined) throw workflowError('target_unavailable');
        const { index, progress, parentRevision } = await readAdmissionReview(args.input.runId, args.input.invocationId, args.context.signal);
        return WorkflowActionOutputSchemasV1[args.actionId].parse({ invocation: { index, progress, parentRevision } });
      }
      const rawInvocationPromise = deps.storage.execute(
        { operation: 'invocations.get', runId: args.input.runId, invocationId: args.input.invocationId },
        args.context.signal ? { signal: args.context.signal } : {},
      );
      void rawInvocationPromise.catch(() => undefined);
      const acceptedRun = await openAccepted(args.input.runId, args.context.signal, undefined, undefined,
        args.context.accountMadeRunContentOnly ? { accountMadeOnly: true } : undefined);
      if (target !== undefined) {
        assertRunResourceRestriction(
          args.context,
          target.project
            ? { machineId: acceptedRun.accepted.machineId, project: acceptedRun.accepted.workspaceTarget.project }
            : { machineId: acceptedRun.snapshot.run.machineId },
          deps.normalizeAbsolutePath,
        );
      }
      const { accountId, enc, snapshot } = acceptedRun;
      const opened = await readPriorProgress(
        args.input.runId,
        args.input.invocationId,
        { accountId, enc },
        args.context.signal,
        rawInvocationPromise,
      );
      const run = snapshot.run;
      const observeCache = new Map<string, Promise<WorkflowInvocationRecoveryEvidence>>();
      const [evidence, restoreWorkspaces] = await Promise.all([
        recoveryEvidence(run, opened, args.context.signal, observeCache),
        opened.progress.reason?.code === 'workspace_unavailable'
          ? resolveRestoreWorkspaces(acceptedRun, opened, args.context.signal)
          : Promise.resolve<readonly WorkflowWorkspaceProgressV1[]>([]),
      ]);
      const initialAvailability = deriveExactInvocationRecoveryAvailability({ run, index: opened.index, progress: opened.progress, evidence, restoreWorkspaces });
      const graph = initialAvailability.retry.kind === 'available' || initialAvailability.reattach.kind === 'available' || initialAvailability.restoreWorkspace.kind === 'available'
        ? await readInvocationRecoveryLineage(args.input.runId, { accountId, enc }, opened, args.context.signal) : undefined;
      const retryCausalSet = initialAvailability.retry.kind === 'available' && graph
        ? await deriveRetryCausalSet(graph, opened.index.id, run, args.context.signal, undefined, observeCache)
        : initialAvailability.retry;
      return WorkflowActionOutputSchemasV1[args.actionId].parse({
        ...(acceptedRun.accepted.resultDelivery?.kind === 'originating_discussion'
          ? { discussionResultDelivery: acceptedRun.accepted.resultDelivery } : {}),
        invocation: {
          index: opened.index,
          progress: opened.progress,
          parentRevision: opened.parentRevision,
          recoveryAvailability: graph
            ? await recoveryAvailability(run, opened, args.context.signal, retryCausalSet, graph, restoreWorkspaces, observeCache)
            : deriveExactInvocationRecoveryAvailability({ run, index: opened.index, progress: opened.progress,
              evidence, current: opened.index.lifecycle !== 'superseded', retryCausalSet, restoreWorkspaces }),
        },
      });
    }
    if (args.actionId === 'workflow.run.invocations.retry') {
      const opened = await openAccepted(args.input.runId, args.context.signal);
      return await retryInvocation(
        args,
        opened,
        ingressContext,
      );
    }
    throw workflowError('continuation_unavailable');
  }
  /**
   * A Run that ended before anything was sealed for it has no content to open. Its listed row already tells every
   * reader of the Run how it ended, so the refusal repeats that row and nothing else.
   */
  const explainEndedBeforeStart = async (error: unknown, args: Parameters<WorkflowRunActionOwner['execute']>[0]): Promise<never> => {
    if ((args.actionId !== 'workflow.run.get' && args.actionId !== 'workflow.run.wait')
      || (error as { code?: unknown } | null)?.code !== 'content_unavailable') throw error;
    const { runId } = args.input;
    const listed = await execute({ actionId: 'workflow.run.list', input: { runId }, context: args.context }).catch(() => null);
    const page = WorkflowRunListResultV1Schema.safeParse(listed);
    const run = page.success ? page.data.runs.find(row => row.id === runId) : undefined;
    if (!page.success || !run || page.data.metadataByRunId[runId]
      || (run.state !== 'failed' && run.state !== 'cancelled' && run.state !== 'skipped')) throw error;
    const { state, errorCode } = run;
    throw createActionExecuteFailureError({ ok: false, errorCode: 'content_unavailable',
      error: `This Run ${state === 'skipped' ? 'was skipped' : state === 'failed' ? 'failed before it started' : 'was cancelled before it started'}${errorCode ? `: ${errorCode}` : ''}.`,
      details: { reason: 'ended_before_start', state, ...(errorCode ? { errorCode } : {}) } });
  };

  return { waitAutomaticCheck: async ({ run, context }) => {
    deps.assertCurrent?.();
    try {
      // The pending approval owns these exact recorded refs. Its operand scope
      // and conversation sink belong to the parent Action, not its check Run.
      return await execute({ actionId: 'workflow.run.wait', input: { runId: run.runId, conditions: ['terminal'] }, context },
        undefined, undefined, run);
    } finally { deps.assertCurrent?.(); }
  }, cancelAutomaticCheck: async ({ run, context }) => {
    deps.assertCurrent?.();
    try {
      // Stop targets this admitted Run across progress revisions, including
      // queued checks whose accepted content custody is not available yet.
      await execute({ actionId: 'workflow.run.cancel', input: { runId: run.runId, expectedRevision: 0 }, context },
        undefined, undefined, run);
    } finally { deps.assertCurrent?.(); }
  }, startCombined: async (request, ingressContext) => {
    deps.assertCurrent?.();
    try {
      return await start({ actionId: 'workflow.run.start', input: request.start, context: request.context }, ingressContext, request);
    } finally {
      deps.assertCurrent?.();
    }
  }, waitCombined: async (request, ingressContext, runId = request.start.runId) => {
    deps.assertCurrent?.();
    try {
      return await execute({ actionId: 'workflow.run.wait', input: { runId, conditions: ['terminal', 'attention'] },
        context: request.context }, ingressContext, request);
    } finally {
      deps.assertCurrent?.();
    }
  }, readCombinedInvocations: async (request, args, ingressContext) => {
    deps.assertCurrent?.();
    try {
      return await execute(args, ingressContext, request);
    } finally {
      deps.assertCurrent?.();
    }
  }, checkRetryApproval: async ({ input, context }: WorkflowActionExecuteArgs<'workflow.run.invocations.retry'>) => {
    // The Run state can rule out an approval without opening the invocation
    // graph. The revision-checked recovery transaction still owns the effect.
    deps.assertCurrent?.();
    try {
      const stored = record(await deps.storage.execute({ operation: 'get', projection: 'revision', runId: input.runId },
        context.signal ? { signal: context.signal } : {}));
      const state = WorkflowRunSummaryV1Schema.shape.state.parse(record(stored.run).state);
      if (!allowsInvocationRecovery(state)) throw workflowError('ineligible_state');
    } catch (error) {
      translateStorageError(error);
    } finally {
      deps.assertCurrent?.();
    }
  }, prepareStartApproval: async (args, presentationDeps, ingressContext) => {
    deps.assertCurrent?.();
    const prepared = await prepareStart(args, ingressContext, undefined, true, presentationDeps);
    if ('cloudApproval' in prepared) return prepared.cloudApproval;
    const credentialPreview = await prepareWorkflowRunApprovalPreview(prepared.snapshot, presentationDeps, args.context);
    const approvalPreview = prepared.repositoryReview
      ? { ...credentialPreview, repositoryWorkflowReview: StrictJsonValueSchema.parse(prepared.repositoryReview) }
      : credentialPreview;
    const children = readWorkflowApprovedOperationLeaves(prepared.snapshot).flatMap(({ leaf, step }) => {
      const action = ActionIdSchema.safeParse(step.actionId);
      return action.success && !step.binding && hasDurableWorkflowApprovalInput(step)
        ? [{ action: action.data, role: leaf.blockId, input: step.input }] : [];
    });
    // An encrypted guest's own device sent their folders. It keeps their yes and starts the Run, so it asks them.
    const asksRequesterDevice = args.context.externalActionExecutionAuthorization?.requesterAccountProjection?.projectRequestRows?.sent !== undefined
      && isHomeAdmittedPresentUserHostInvocation(args.context, args.actionId);
    return { children, ...(approvalPreview ? { approvalPreview } : {}),
    ...(prepared.repositoryReview ? { requiredByPolicy: true,
      ...(asksRequesterDevice ? { answeredByRequesterDevice: true } : { deciderRequirement: 'person' }) } as const : {}),
    executeAdmittedAction: async request => {
      deps.assertCurrent?.();
      try {
        const result = await prepared.execute(request.context);
        const failure = ActionExecuteFailureSchema.safeParse(result);
        return failure.success ? failure.data : { ok: true, result };
      } finally {
        deps.assertCurrent?.();
      }
    } };
  }, execute: async (args, ingressContext) => {
    deps.assertCurrent?.();
    try {
      return await execute(args, ingressContext).catch(error => explainEndedBeforeStart(error, args));
    } finally {
      deps.assertCurrent?.();
    }
  } };
}
