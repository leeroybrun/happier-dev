import { REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1 } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { classifyWorkflowHoldV1, classifyWorkflowReviewEntryV1, isTerminalWorkflowInvocationLifecycleV1, projectWorkflowLoopItemDisplayLabelV1, readWorkflowWorkspaceReferenceDescriptorV1, WORKFLOW_STEP_PREPARATION_FAILED, WorkflowSkippedReasonV1Schema, type WorkflowSkippedReasonV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import type { WorkflowAcceptedSnapshotV1, WorkflowRunExecutionSeedV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import type { WorkflowArtifactRevisionV1 } from '@happier-dev/protocol/workflows/workflowIdsV1';
import { prepareWorkflowExecutionSeed, WorkflowExecutionSeedError } from './executionSeed';
import { projectWorkflowWaitMetadataV1, workflowDefinitionInvocationBlocksV1, workflowGroupInvocationBlocksV1, workflowRootHandlerStartV1, type WorkflowResultContract } from '@happier-dev/protocol/workflows/workflowV1';
import { listWorkflowActionFieldReferencesV1, readWorkflowActionFieldTextEncodingV1 } from '@happier-dev/protocol/workflows/workflowActionTextV1';
import { readWorkflowActionOutputSchemaV1 } from '@happier-dev/protocol/actions/actionCatalog';
import { freezeWorkflowLoopLimitsV1, hasUnresolvedWorkflowValueV1, projectWorkflowFiniteActionInputV1, readWorkflowAcceptedActionStartDepthV1 } from '@happier-dev/protocol/workflows/materializeWorkflowAcceptedSnapshotV1';
import { resolveWorkflowAcceptedStepSelectionV1, workflowActionSelectionOverridesEngineV1, WorkflowStepSelectionErrorV1 } from '@happier-dev/protocol/workflows/workflowStepSelectionV1';
import { isAgentStartActionV1, resolveActionAgentStartRequestsV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { deriveWorkflowReplacementId } from '@happier-dev/protocol/workflows/workflowInvocationIdentityV1';
import { sameStrictJsonValue, StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import { ReviewRoundBindingV1Schema, type ReviewVerificationScopeV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { resolveWorkflowInvocationStructureV1, resolveWorkflowRetainedConversationAttemptV1 } from '@happier-dev/protocol/workflows/workflowInvocationStructureV1';
import type { SessionInputAttention } from '@/session/services/sessionInputAttention';
import { logger } from '@/ui/logger';
import type { WorkflowAuthoredInputV1, WorkflowAuthoredProducerRef, WorkflowBlock, WorkflowAcceptedAuthorizationV1, WorkflowCheckpointEnvelopeV1, WorkflowCodeLeafV1, WorkflowDefinitionV1, WorkflowMaterializedLeafV1, WorkflowFinalResultV1, WorkflowInvocationLifecycleV1, WorkflowRunInvocationIndexV1, WorkflowContainerProgressV1, WorkflowContainerResultSelectorV1, WorkflowInvocationFrameV1, WorkflowLoopSourceSelectionV1, WorkflowLoopOutcomeV1, WorkflowRunExecutionTargetV1, WorkflowProgressEnvelopeV1, WorkflowUsageV1, WorkflowStep, WorkflowWaitLeafV1, WorkflowActionLeafV1, WorkflowNestedLeafV1, WorkflowStepExecutionSelection, WorkflowValueReference, WorkflowWorkspaceDescriptorV1, WorkflowWorkspaceProgressV1, WorkflowWorkspaceResolutionV1 } from '@happier-dev/protocol/workflows';
import { workflowBlockOrdinalV1, workflowBlockReferenceLabel } from '@happier-dev/protocol/workflows/workflowStepLabel';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { decideWorkflowMetricAlertObservation } from '@happier-dev/protocol/workflows/workflowMetricAnomalyV1';
import { isWorkflowSeriesCondition } from '@happier-dev/protocol/workflows/workflowReferenceV1';
import { listWorkflowMetricSeriesSeasonalities } from '@happier-dev/protocol/workflows/workflowPaidWorkActionV1';
import { NOTIFICATION_NOTIFY_ME_ACTION_ID } from '@happier-dev/protocol/actions/notificationConfigurationActionIds';
import { NotificationsNotifyMeResultV1Schema } from '@happier-dev/protocol/account/notifications/notifyMeV1';
import type { WorkflowAlertConditionStateV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { prepareActionCompletionV1, resumeActionCompletionV1, type ActionCompletionResult, type ActionCompletionWorkflow } from '@happier-dev/protocol/actions/actionCompletion';
import { ActionApprovalRequestCreatedResultSchema, isActionOutcomeUnknownErrorCodeV1, parseActionExecuteFailure, projectActionFailureCauseV1, type ActionApprovalRequestCreatedResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectTargetActionApprovalInput } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import { isSessionAttentionResponseActionId, matchesSessionAttentionTriggerTarget } from '@happier-dev/protocol/actions/actionApprovalPolicy';
import { resolveSessionIdFromInput } from '@happier-dev/protocol/actions/executor/sessionScope';
import { ActionDefinitionV1Schema, type ActionDefinitionV1 } from '@happier-dev/protocol/actions/actionDefinitionV1';
import { withWorkflowStepAdmissionWitness, type WorkflowStepAdmissionWitness } from './workflowActionAdmission';
import { readAuthoredActionLeaf, readWorkflowStepComputerFact, readWorkflowStepSecretsFact } from './workflowStepSecrets';
import { resolveWorkflowCanvasDiscussionCreation } from './workflowCanvasDiscussionCreation';
import type { createActionExecutor, ActionExecuteResult, ActionExecutorContext, ActionCompletionRun, ActionCompletionOperation, ActionCompletionStateV1, ExecutionRunTerminalObservation } from '@happier-dev/protocol/actions';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { createReviewEngineAdmissionReadsV1 } from '@happier-dev/protocol/actions/executor/review/engineAdmission';
import { ActionIdSchema, isWorkflowReviewSessionScopeAction, REVIEW_START_ACTION_ID_V1, REVIEW_SETTLE_ROUND_ACTION_ID_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { deriveWorkflowSessionInputAskRequestIdV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { workflowActionApprovalIdV1, type WorkflowActionApprovalFactsV1 } from '@happier-dev/protocol/workflows/workflowRunStorageV1';
import { readWorkflowInvocationActionApprovalV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { MACHINE_SETUP_APPLY_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { projectMachineSetupAcceptedAppBlockIds } from '@/machines/setup/acceptedAppRuns';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { createWorkflowCodeStepCommandInputV1, getWorkflowActionOutputKindV1, isAcceptedCommandExitCodeV1, WorkflowMachineCommandOutputV1Schema } from '@happier-dev/protocol/workflows/stepActionsV1';
import { PAID_AUTOMATIC_WORK_REQUIRES_PERSON, readWorkflowActionOutputRefusalV1 } from '@happier-dev/protocol/workflows/workflowActionOutputRefusalV1';
import { RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { runWorkflowCodeStep, type RunWorkflowCodeStepParams, type WorkflowCodeStepPlacement } from '@/codeMode/runWorkflowCodeStep';
import type { ScriptToolConnection } from '@/codeMode/runCodeModeBroker';
import {
  createWorkflowCodeModeConnection,
  UNAVAILABLE_WORKFLOW_CODE_MODE_CONNECTION,
  type WorkflowCodeMcpApprovalRequester,
  type WorkflowCodeMcpBrokerHandle,
} from './createWorkflowCodeModeConnection';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { PluginContributionIdentityV1Schema } from '@happier-dev/protocol/plugins/contribution-identity';
import { readWorkflowActionApprovalSettlement, type WorkflowActionApprovalContext } from './actionApproval';
import { isWorkflowInlineAccountReadAction, isWorkflowInlineAccountReadWithoutResult } from './actionReadRecovery';
import { WorkflowInvocationSettlementFailure } from './invocationSettlementFailure';
import { createWorkflowActionRequestIdV1 } from '@happier-dev/protocol/workflows/workflowSessionScopeV1';
import { readRetainedWorkflowSessionStartupFailure, readWorkflowSessionStartupError } from './workflowSessionStartupFailure';
import { decodeWorkflowStepResultObservation, readWorkflowProjectSetupConsentHold, readWorkflowSessionReplyFailureCode } from './stepExecution';
import { validateExecutionRunProfileResult } from '@happier-dev/protocol/execution/runs/resultContract';
import type { ExecutionRunResultDecodeResult } from '@happier-dev/protocol/execution/runs/resultContract';
import { isAuthoritativeAutomationRunCancellation } from '@/daemon/automation/automationRunCancellation';
import type { AutomationRunCause } from '@happier-dev/protocol/automations/run-cause';
import type { LiveWorkProducerV1 } from '../lifecycle/managedActivity';
import { RequesterWorkAttributionV1Schema, type RequesterWorkAttributionV1 } from '../lifecycle/requesterWorkAttribution';
import type { WorkflowAcceptedOriginV1 } from '@happier-dev/protocol/workflows/workflowDefinitionV1';
import type { WorkflowTriggerEventValueV1 } from '@happier-dev/protocol/workflows/workflowTriggerEventReferenceV1';

import {
  evaluateWorkflowCondition,
  evaluateWorkflowAnomalyCondition,
  bindAutomationWorkflowInputs,
  evaluateWorkflowStopCondition,
  selectWorkflowResultPath,
  materializeWorkflowStepInput,
  captureWorkflowDiscussionContext,
  resolveWorkflowValueReference,
  resolveWorkflowActionFieldBinding,
  isWorkflowJsonObject,
  WorkflowInputResolutionError,
  type MaterializedWorkflowStepInput,
  type WorkflowJsonValue,
  type WorkflowValueResolutionRuntime,
} from './input';
import { findWorkflowStepById } from './workflowDefinitionTraversal';
import { projectWorkflowPaidWorkResult, WORKFLOW_PAID_WORK_RETAINED_LIFECYCLES } from './paidWorkAction';
import { WorkflowPaidWorkSourceOutputV1Schema, type WorkflowPaidWorkSourceV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { REPORTS_BOARD_DIGEST_ACTION_ID_V1 } from '@happier-dev/protocol/reports/reportDigestActionV1';
import type { WorkflowWorkspaceSource } from './resolveWorkflowWorkspace';
import {
  resolveWorkflowConversationBinding,
  workflowConversationAdmissionKey,
  sameWorkflowConversationTarget,
  workflowBodyOwnsConversation,
  type WorkflowConversationBinding,
  type WorkflowConversationTargetClass,
} from './workflowConversation';
import {
  createWorkflowProducerBinding,
  readWorkflowLoopBodyFrame,
  resolveWorkflowProducerInFrame,
  resolveWorkflowInvocationStructure,
  type WorkflowInvocationBindingRow,
  type WorkflowProducerBinding,
  type WorkflowScopeFrame,
} from './workflowScopeBinding';

type WorkflowInvocationPath = WorkflowProgressEnvelopeV1['invocationPath'];
export type WorkflowConversationWorkspace = Pick<WorkflowWorkspaceDescriptorV1, 'machineId' | 'directory'>;

export type WorkflowCoordinatorInvocation = Readonly<{
  key: string;
  /** Opaque persisted row id. It is deliberately distinct from the deterministic invocation key. */
  recordId: string;
  sequence?: string;
  /** Stable logical identity retained across explicit retry attempts. */
  logicalInvocationRecordId?: string;
  runId: string;
  blockId: string;
  /** Internal structural parent key; never projected into authored JSON. */
  parentKey?: string;
  /** Deterministic structural slot under parent, encoded as canonical decimal. */
  memberOrdinal?: string;
  path: WorkflowInvocationPath;
  attempt: number;
  acceptedAtMs: number;
  contentRevision?: string;
  blockKind?: WorkflowProgressEnvelopeV1['blockKind'];
  review?: WorkflowProgressEnvelopeV1['review'];
  resultProvenance?: WorkflowProgressEnvelopeV1['resultProvenance'];
  alertConditionStates?: WorkflowProgressEnvelopeV1['alertConditionStates'];
  lifecycle: WorkflowInvocationLifecycleV1;
  result?: WorkflowJsonValue;
  replyOutcome?: WorkflowProgressEnvelopeV1['replyOutcome'];
  usage?: WorkflowUsageV1;
  reason?: string;
  reasonMessage?: string;
  reasonDetails?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['details'];
  failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause'];
  runtimeIssueV1?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['runtimeIssueV1'];
  validationIssues?: WorkflowProgressEnvelopeV1['validationIssues'];
  sessionPermissionPending?: boolean;
  execution?: WorkflowProgressEnvelopeV1['execution'];
  sharedConversationInvocationRecordId?: WorkflowProgressEnvelopeV1['sharedConversationInvocationRecordId'];
  observationDeadline?: WorkflowProgressEnvelopeV1['observationDeadline'];
  previousAttemptRecordId?: string;
  recovery?: WorkflowProgressEnvelopeV1['recovery'];
  input?: WorkflowAuthoredInputV1;
  discussionReplyTo?: WorkflowProgressEnvelopeV1['discussionReplyTo'];
  resultContract?: WorkflowProgressEnvelopeV1['resultContract'];
  wait?: WorkflowProgressEnvelopeV1['wait'];
  workspace?: WorkflowWorkspaceProgressV1;
  frame?: WorkflowInvocationFrameV1;
  container?: WorkflowContainerProgressV1;
  containerResult?: WorkflowContainerResultSelectorV1;
}>;

export type WorkflowCoordinatorStore = Readonly<{
  /** Parent read precedes exact row reads; this revision alone authorizes park. */
  confirmReviewHolds: (params: Readonly<{ runId: string; recordIds: readonly string[] }>) => Promise<Readonly<{
    revision: number;
    control: 'running' | 'pause_requested' | 'cancel_requested';
    rows: readonly WorkflowCoordinatorInvocation[];
  }>>;
  admitReplacement: (params: Readonly<{ prior: WorkflowCoordinatorInvocation; recordId: string }> & (
    | Readonly<{ kind: 'review'; input: WorkflowAuthoredInputV1 }>
    | Readonly<{ kind: 'retry' }>
  )) => Promise<WorkflowCoordinatorInvocation>;
  read: (key: string) => WorkflowCoordinatorInvocation | undefined | Promise<WorkflowCoordinatorInvocation | undefined>;
  readCurrent: (params: Readonly<{
    runId: string;
    blockId: string;
    scope: WorkflowInvocationPath['scope'];
    parentKey?: string;
    memberOrdinal: string;
  }>) => WorkflowCoordinatorInvocation | undefined | Promise<WorkflowCoordinatorInvocation | undefined>;
  readByLogicalInvocation: (logicalInvocationRecordId: string) => WorkflowCoordinatorInvocation | undefined | Promise<WorkflowCoordinatorInvocation | undefined>;
  readInvocationBindingRow: (recordId: string) => Promise<WorkflowInvocationBindingRow | undefined>;
  /** Opaque current member indices, ordered by structural ordinal; no result content is opened. */
  listCurrentMembers: (parentKey: string) => Promise<readonly WorkflowRunInvocationIndexV1[]>;
  listByLifecycle: (params: Readonly<{
    runId: string;
    lifecycles: readonly WorkflowInvocationLifecycleV1[];
  }>) => readonly WorkflowCoordinatorInvocation[] | Promise<readonly WorkflowCoordinatorInvocation[]>;
  ensureIntent: (invocation: WorkflowCoordinatorInvocation & Readonly<{
    blockKind: WorkflowProgressEnvelopeV1['blockKind'];
    /** The top-level sequence can finish with this exact skipped admission. */
    advanceFrontierTo?: number;
  }>) => Promise<WorkflowCoordinatorInvocation>;
  commitFact: (params: Readonly<{
    key: string;
    lifecycle: WorkflowInvocationLifecycleV1;
    /** The top-level sequence can finish with this exact successful fact. */
    advanceFrontierTo?: number;
    review?: WorkflowProgressEnvelopeV1['review'];
    resultProvenance?: WorkflowProgressEnvelopeV1['resultProvenance'];
    alertConditionStates?: WorkflowProgressEnvelopeV1['alertConditionStates'];
    result?: WorkflowJsonValue;
    replyOutcome?: WorkflowProgressEnvelopeV1['replyOutcome'];
    usage?: WorkflowUsageV1;
    /** Private invocation-scoped request state; never a selected step result. */
    interaction?: WorkflowJsonValue;
    sessionPermissionPending?: boolean;
    reason?: string;
    reasonMessage?: string;
    observedAgentTurns?: number;
    reasonDetails?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['details'];
    failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause'];
    runtimeIssueV1?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['runtimeIssueV1'];
    validationIssues?: WorkflowProgressEnvelopeV1['validationIssues'];
    execution?: WorkflowProgressEnvelopeV1['execution'];
    sharedConversationInvocationRecordId?: WorkflowProgressEnvelopeV1['sharedConversationInvocationRecordId'];
    observationDeadline?: WorkflowProgressEnvelopeV1['observationDeadline'];
    input?: WorkflowAuthoredInputV1;
    discussionReplyTo?: WorkflowProgressEnvelopeV1['discussionReplyTo'];
    resultContract?: WorkflowProgressEnvelopeV1['resultContract'];
    wait?: WorkflowProgressEnvelopeV1['wait'];
    workspace?: WorkflowWorkspaceProgressV1;
    container?: WorkflowContainerProgressV1;
    containerResult?: WorkflowContainerResultSelectorV1;
  }>) => Promise<WorkflowCoordinatorInvocation>;
  readContainerResult: (record: WorkflowCoordinatorInvocation,
    resolveWorkflowOutput?: (record: WorkflowCoordinatorInvocation) => Promise<WorkflowJsonValue>,
  ) => WorkflowJsonValue | undefined | Promise<WorkflowJsonValue | undefined>;
  commitContainerResult: (params: Readonly<{ key: string; container?: WorkflowContainerProgressV1; advanceFrontierTo?: number }>) => Promise<WorkflowCoordinatorInvocation>;
  commitSharedConversation: (params: Readonly<{
    scopeOwnerKey: string;
    targetClass: WorkflowConversationTargetClass;
    invocationRecordId: string;
    replacesExecution?: WorkflowProgressEnvelopeV1['execution'];
  }>) => Promise<void>;
  readFrontier: () => WorkflowCheckpointEnvelopeV1['frontier'] | Promise<WorkflowCheckpointEnvelopeV1['frontier']>;
  commitFrontier: (params: Readonly<{ nextBlockOrdinal: number }>) => Promise<void>;
  readControl: (runId: string) => Promise<'running' | 'pause_requested' | 'cancel_requested'>;
  /** Returns false when this store created the Run fresh and has observed zero failed invocations. */
  hasRecordedFailure?: () => boolean | undefined | Promise<boolean | undefined>;
}>;

export type WorkflowStepExecutionResult = (
  | Readonly<{
      kind: 'completed';
      result?: WorkflowJsonValue;
      consumedImageCount?: number;
      usage?: WorkflowUsageV1;
      /** Native Execution Run results are already decoded; Session results remain exact assistant text. */
      resultEncoding?: 'raw_text' | 'typed';
    }>
  | Readonly<{ kind: 'failed'; code: string; message?: string; reasonDetails?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['details']; runtimeIssueV1?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['runtimeIssueV1']; failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause']; usage?: WorkflowUsageV1 }>
  | Readonly<{ kind: 'needs_attention'; code: string; message?: string; runtimeIssueV1?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['runtimeIssueV1']; failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause']; usage?: WorkflowUsageV1 }>
  | Readonly<{ kind: 'cancelled'; code?: string; usage?: WorkflowUsageV1 }>
  | Readonly<{ kind: 'outcome_uncertain'; code: string; failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause']; usage?: WorkflowUsageV1 }>
) & Readonly<{ replyOutcome?: WorkflowProgressEnvelopeV1['replyOutcome'] }>;

export type WorkflowStepExecutor = (params: Readonly<{
  runId: string;
  reviewVerification?: ReviewVerificationScopeV1;
  source?: WorkflowAcceptedSnapshotV1['source'];
  /** Where the step stands: `$root`, or the Workflow inside this one that holds it. */
  sourceKey?: string;
  frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
  automationCause?: AutomationRunCause;
  workflowApprovalProfileSource?: WorkflowMaterializedLeafV1['approvalProfileSource'];
  step: WorkflowStep;
  /** Role projected by the same source-qualified materialized leaf as execution selection. */
  role?: WorkflowMaterializedLeafV1['role'];
  admittedPresetSecretBindingsV1?: WorkflowMaterializedLeafV1['admittedPresetSecretBindingsV1'];
  initialTriggers?: WorkflowMaterializedLeafV1['initialTriggers'];
  /** The step's visible ordinal (`workflowBlockOrdinalV1`), exactly as its heading and map node show it. */
  stepOrdinal?: string;
  invocation: WorkflowProgressEnvelopeV1;
  /** Physical attempt row; exact input identities change across retries. */
  invocationRecordId?: string;
  recoveryPreviousExecution?: WorkflowProgressEnvelopeV1['execution'];
  /** The person asked for another version of a reviewed result, so the previous attempt had finished. */
  reviewGeneration?: true;
  recoveryPreviousWorkspace?: WorkflowWorkspaceDescriptorV1;
  input: MaterializedWorkflowStepInput;
  execution: WorkflowMaterializedLeafV1['selection'];
  /** Concrete participant frozen by the accepted Run, never a fresh picker read. */
  participant?: WorkflowMaterializedLeafV1['participant'];
  /** One immutable execution placement frozen at Run admission. */
  executionTarget: WorkflowRunExecutionTargetV1;
  workspace: WorkflowWorkspaceDescriptorV1;
  /** Explicit empty tool list enforced by the coordinator for tool-free decisionMode steps. */
  tools?: readonly [];
  /** Opaque preparation produced by the target's canonical conversation owner before workspace effects. */
  preparedStep?: unknown;
  producerBinding?: WorkflowProducerBinding;
  conversationBinding?: WorkflowConversationBinding;
  originSessionId?: string;
  origin?: WorkflowAcceptedOriginV1;
  /** Supplied only when ORC's real offered-row consumer is wired. */
  onOriginInputOffered?: (execution: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'session' }>, renderedText: string) => Promise<void>;
  /** Immutable authority admitted with the Run; leaf adapters reject broader effective requests. */
  authorization: WorkflowAcceptedAuthorizationV1;
  /** Reconstructed admission has no durable correspondence and may only locate/observe prior effects. */
  observationOnly?: boolean;
  item?: Readonly<{ value: WorkflowJsonValue; index: number; position: number; count: number }>;
  iteration?: Readonly<{ index: number; position: number; count: number; stopReason: WorkflowJsonValue | null }>;
  onInputAccepted: (execution: Exclude<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'session_ready' }>, acceptedAtMs?: number) => Promise<void>;
  onSessionReady?: (execution: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'session_ready' }>) => Promise<void>;
  /** Origin observation reads the canonical Run control before waiting for host dispatch. */
  readOriginInputControl?: () => Promise<'running' | 'pause_requested' | 'cancel_requested'>;
  /** Durable admission fence after preparation, immediately before releasing input. */
  beforeInputAdmission: (renderedText?: string) => Promise<void>;
  /** A native start for this invocation, keyed in its actual conversation. */
  onAgentTurnStarted?: (conversationId: string, turnId: string) => void;
  /** Exact pre-terminal Workflow fact emitted by its execution owner. */
  onExecutionObservation?: (observation: Readonly<{
    execution: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'detached_run' | 'action' }>;
    setupConsentOutput?: Readonly<{ operation: import('@happier-dev/protocol/actions/operations/v1').ActionOperationSnapshotV1 }>;
    usage?: WorkflowUsageV1;
  }> | Readonly<{
    execution: Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'session' }>;
    sessionInputAttention: SessionInputAttention;
  }>) => Promise<void>;
  /** The step lends its question store to the approval it waits for. The coordinator ends the loan with the wait. */
  onApprovalHeld?: (release: () => void) => void;
  signal?: AbortSignal;
}>) => Promise<WorkflowStepExecutionResult>;

export type WorkflowStepPreparer = (params: Readonly<{
  runId: string;
  source?: WorkflowAcceptedSnapshotV1['source'];
  step: WorkflowStep;
  role?: WorkflowMaterializedLeafV1['role'];
  admittedPresetSecretBindingsV1?: WorkflowMaterializedLeafV1['admittedPresetSecretBindingsV1'];
  initialTriggers?: WorkflowMaterializedLeafV1['initialTriggers'];
  /** The step's visible ordinal (`workflowBlockOrdinalV1`), exactly as its heading and map node show it. */
  stepOrdinal?: string;
  invocation: WorkflowProgressEnvelopeV1;
  invocationRecordId?: string;
  recoveryPreviousExecution?: WorkflowProgressEnvelopeV1['execution'];
  recoveryPreviousWorkspace?: WorkflowWorkspaceDescriptorV1;
  execution: WorkflowStepExecutionSelection;
  participant?: WorkflowMaterializedLeafV1['participant'];
  executionTarget: WorkflowRunExecutionTargetV1;
  producerBinding: WorkflowProducerBinding;
  conversationBinding?: WorkflowConversationBinding;
  originSessionId?: string;
  origin?: WorkflowAcceptedOriginV1;
  onOriginInputOffered?: NonNullable<Parameters<WorkflowStepExecutor>[0]['onOriginInputOffered']>;
  authorization: WorkflowAcceptedAuthorizationV1;
  item?: Readonly<{ value: WorkflowJsonValue; index: number; position: number; count: number }>;
  iteration?: Readonly<{ index: number; position: number; count: number; stopReason: WorkflowJsonValue | null }>;
  signal?: AbortSignal;
}>) => Promise<Readonly<{
  conversationWorkspace?: WorkflowConversationWorkspace;
  preparedStep?: unknown;
  failure?: Readonly<{ kind: 'failed' | 'needs_attention'; code: string; reasonDetails?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['details'] }>;
}>>;

export type WorkflowWorkspaceResolver = (params: Readonly<{
  runId: string;
  definition: WorkflowDefinitionV1;
  step: Pick<WorkflowStep, 'id' | 'execution'> & Partial<Pick<WorkflowActionLeafV1, 'actionId'>>;
  invocation: WorkflowCoordinatorInvocation;
  scope: WorkflowInvocationPath['scope'];
  producerBinding: WorkflowProducerBinding;
  conversationBinding?: WorkflowConversationBinding;
  defaultWorkspaceOwner?: WorkflowCoordinatorInvocation;
  useConversationWorkspace?: boolean;
  conversationWorkspace?: WorkflowConversationWorkspace;
  projectWorkspace?: WorkflowWorkspaceSource;
  publishProjectWorkspaceWithAdmission?: true;
  ensurePersisted?: () => Promise<WorkflowCoordinatorInvocation>;
}>) => Promise<WorkflowWorkspaceResolutionV1 & { publishWithAdmission?: true }>;

export type WorkflowActionExecutor = Readonly<{
  executor: Pick<ReturnType<typeof createActionExecutor>, 'prepare'>
    & Partial<Pick<ReturnType<typeof createActionExecutor>, 'requestApprovalForAdmittedInvocation'>>;
  prepareStep?: (actionId: ActionId, input: WorkflowJsonValue, context: ActionExecutorContext, review: Readonly<{
    actionRecordId: string;
    trackPreparation: <T>(prepare: () => Promise<T>) => Promise<T>;
    read: () => Promise<WorkflowCoordinatorInvocation | undefined>;
    ask: (question: WorkflowActionApprovalFactsV1) => Promise<WorkflowCoordinatorInvocation>;
  }>) => ReturnType<WorkflowActionExecutor['executor']['prepare']>;
  /** Host-owned role projection, snapshotted before effects; never an authored result policy. */
  prepareResultCapture?: (actionId: string) => Promise<((output: WorkflowJsonValue) => WorkflowJsonValue | undefined) | undefined>;
  /** Combined target spec + role-projection lookup for Workflow steps (eliminates action.spec.get round-trip). */
  prepareTargetAction?: (actionId: string, context?: ActionExecutorContext) => Promise<Readonly<{
    captureResult?: (output: WorkflowJsonValue) => WorkflowJsonValue | undefined;
    definition?: ActionDefinitionV1 | null;
  }>>;
  /** Observes the exact approval or retires a reclaimed live-only hold whose waiter is gone. */
  observeApproval?: (params: Readonly<{ artifactId: string; actionRequestId: string; actionId?: string;
    workflowTarget?: Readonly<{ runId: string; qualifiedActionId: string }>;
    authorization?: WorkflowAcceptedAuthorizationV1; signal: AbortSignal }>) => Promise<ActionExecuteResult>;
  buildContext: (params: Readonly<{ runId: string; invocationRecordId?: string; authorization: WorkflowAcceptedAuthorizationV1;
    source?: WorkflowAcceptedSnapshotV1['source']; sourceKey?: string; frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
    workDepth: number; originSessionId?: string; workspace: WorkflowWorkspaceDescriptorV1;
    origin?: WorkflowAcceptedOriginV1;
    automationId?: string;
    automationCause?: AutomationRunCause;
    sessionStartup?: true;
    approvalProfileId?: string | null;
    workflowApprovalProfileSource?: ActionExecutorContext['workflowApprovalProfileSource'];
    role?: WorkflowMaterializedLeafV1['role'];
    inputRoles?: WorkflowMaterializedLeafV1['inputRoles'];
    signal?: AbortSignal }>) => Promise<ActionExecutorContext>;
  observeRun: (run: ActionCompletionRun, params: Readonly<{ workspace: WorkflowWorkspaceDescriptorV1;
    signal?: AbortSignal }>) => Promise<ExecutionRunTerminalObservation>;
  observeOperation?: (operation: ActionCompletionOperation, params: Readonly<{ signal?: AbortSignal }>) => Promise<unknown>;
  observeWorkflow?: (workflow: ActionCompletionWorkflow, context: ActionExecutorContext) => Promise<unknown>;
  /** Opens a requester-scoped runner MCP broker for Workflow `kind: 'code'` steps. */
  openCodeModeMcpBroker?: (params: Readonly<{
    directory: string;
    context: ActionExecutorContext;
    signal: AbortSignal;
    requestApproval?: WorkflowCodeMcpApprovalRequester;
  }>) => Promise<WorkflowCodeMcpBrokerHandle>;
}>;

export type WorkflowAcceptedAuthorizationCurrentness = (params: Readonly<{
  authorization: WorkflowAcceptedAuthorizationV1;
  signal?: AbortSignal;
}>) => boolean | Promise<boolean>;

export type WorkflowCoordinatorResult = Readonly<{
  state: 'succeeded' | 'skipped' | 'interrupted' | 'paused' | 'cancelled' | 'outcome_uncertain' | 'failed' | 'waiting_for_review';
  parkRevision?: number;
  completedWithFailures?: boolean;
  finalOutput?: WorkflowJsonValue;
  finalResult?: WorkflowFinalResultV1;
  reason?: string;
  skippedReason?: WorkflowSkippedReasonV1;
  skippedSummary?: string;
  observedAgentTurns?: number;
  /** Resolved observation fingerprint to commit into the persistent checkpoint on accepted handoff. */
  observationFingerprint?: string;
}>;

type Frame = WorkflowScopeFrame & {
  scopeRunId: string;
  conversationOwnerKey: string;
  resultContext: Readonly<{ definition: WorkflowDefinitionV1; frozenChildren: Readonly<Record<string, WorkflowDefinitionV1>>;
    /** What the whole Run was started with. A Workflow inside it gets values of its own. */
    runInputs: Readonly<Record<string, WorkflowJsonValue>>;
    triggerEventValues?: readonly WorkflowTriggerEventValueV1[]; seed?: Awaited<ReturnType<typeof prepareWorkflowExecutionSeed>> }>;
  parent?: Frame;
  collectedFailures: boolean;
  readsPriorOutcomes?: boolean;
  stepFailure?: WorkflowValueResolutionRuntime['stepFailure'];
  item?: Readonly<{ value: WorkflowJsonValue; index: number; position: number; count: number }>;
  iteration?: Readonly<{ index: number; position: number; count: number; stopReason: WorkflowJsonValue | null }>;
};

export class WorkflowControlBoundary extends Error {
  constructor(readonly state: 'paused' | 'cancelled' | 'waiting_for_review', readonly code?: string) {
    super(state);
  }
}

/** Exact abort reason used by the claimed Run's pushed Stop signal. */
export const WORKFLOW_CANCEL_REQUESTED_ABORT_REASON = 'workflow_cancel_requested';

class WorkflowLeafFailure extends Error {
  constructor(
    readonly state: 'interrupted' | 'cancelled' | 'outcome_uncertain' | 'failed',
    readonly code: string,
    readonly collectable = false,
    readonly resultFailureReason?: Extract<ExecutionRunResultDecodeResult, { ok: false }>['reason'],
  ) {
    super(code);
  }
}

class WorkflowFinishNoWorkTermination extends Error {
  constructor(
    readonly skippedReason: WorkflowSkippedReasonV1,
    readonly summary?: string,
  ) {
    super(skippedReason);
  }
}

class WorkflowFailStopClosure extends WorkflowLeafFailure {
  constructor(code: string, readonly original: unknown) {
    super('interrupted', code);
  }
}

function failStopCausalReason(signal: AbortSignal | undefined): string {
  return signal?.reason instanceof WorkflowFailStopClosure
    ? signal.reason.code
    : 'container_fail_stop';
}

/**
 * This claim attempt lost its currentness (daemon shutdown, lease-heartbeat
 * loss, stale-attempt invalidation) without any cancellation authority. It
 * unwinds exactly like a crash: no leaf, container or parent fact is written
 * and no owned work is stopped, so the incumbent reclaim rejoins the durable
 * correspondence and observes whatever survived.
 */
export class WorkflowRuntimeInterruption extends Error {
  constructor() {
    super('runtime_interrupted');
  }
}

export type WorkflowAbortClassification =
  | 'none'
  | 'cancelled'
  | 'fail_stop'
  | 'waiting_for_review'
  | 'interrupted';

/**
 * The one reading of a claim/coordinator abort. Only an authoritative or
 * persisted cancel request or a fail-stop sibling closure may stop owned
 * work or close the frontier; every other abort is
 * a runtime interruption of this attempt.
 */
export function classifyWorkflowAbort(signal: AbortSignal | undefined): WorkflowAbortClassification {
  if (!signal?.aborted) return 'none';
  const reason: unknown = signal.reason;
  if (reason instanceof WorkflowControlBoundary && reason.state === 'waiting_for_review') return 'waiting_for_review';
  if (reason === WORKFLOW_CANCEL_REQUESTED_ABORT_REASON || isAuthoritativeAutomationRunCancellation(signal)) {
    return 'cancelled';
  }
  if (reason instanceof WorkflowLeafFailure || reason instanceof WorkflowInputResolutionError) return 'fail_stop';
  return 'interrupted';
}

/** The Run ended this work, so its open questions end with it. A daemon restart only stops watching. */
export function stopsWorkflowOwnedWork(signal: AbortSignal | undefined): boolean {
  const abort = classifyWorkflowAbort(signal);
  return abort === 'cancelled' || abort === 'fail_stop';
}

export function workflowInvocationKey(params: Readonly<{
  runId: string;
  blockId: string;
  scope: WorkflowInvocationPath['scope'];
  attempt: number;
}>): string {
  const scope = params.scope.map((part) => part.kind === 'branch'
    ? `b:${part.blockId}:${part.branchId}`
    : part.kind === 'iteration' ? `i:${part.blockId}:${part.index}`
    // Workflow frames have no index; preserve their existing internal lookup representation.
    : `i:${part.blockId}:undefined`).join('|');
  return `workflow:${params.runId}:${scope}:${params.blockId}:attempt:${params.attempt}`;
}


function childFrame(parent: Frame, overrides: Partial<Pick<Frame, 'item' | 'iteration'>> = {}): Frame {
  return {
    parent,
    scopeRunId: parent.scopeRunId,
    conversationOwnerKey: parent.conversationOwnerKey,
    resultContext: parent.resultContext,
    blocks: [],
    scope: parent.scope,
    collectedFailures: false,
    ...(parent.readsPriorOutcomes ? { readsPriorOutcomes: true } : {}),
    ...(parent.stepFailure ? { stepFailure: parent.stepFailure } : {}),
    ...(overrides.item !== undefined
      ? { item: overrides.item }
      : parent.item !== undefined
        ? { item: parent.item }
        : {}),
    ...(overrides.iteration !== undefined
      ? { iteration: overrides.iteration }
      : parent.iteration !== undefined
        ? { iteration: parent.iteration }
        : {}),
  };
}

/**
 * The Session the Run belongs to, when its own process can't fetch a step's message: an encrypted guest's Session holds
 * no sign-in of theirs. This computer then puts the message into that Session as into any other existing one.
 */
type HeldOriginSession = Readonly<{ sessionId: string; machineId: string }>;

/** Frozen sidecars own runtime selection/placement; authored fields retain lexical intent. */
function effectiveLeaf(input: Readonly<{
  definition: WorkflowDefinitionV1;
  authoredDefinition: WorkflowDefinitionV1;
  executionTarget: WorkflowRunExecutionTargetV1;
  materializedLeaves: readonly WorkflowMaterializedLeafV1[];
  heldOrigin?: HeldOriginSession;
  sourceKey?: string;
  itemValue?: WorkflowJsonValue;
  inputs?: Readonly<Record<string, WorkflowJsonValue>>;
}>, step: WorkflowStep) {
  const authoredDefinition = input.authoredDefinition;
  const authoredStep = findWorkflowStepById(workflowDefinitionInvocationBlocksV1(authoredDefinition), step.id);
  if (!authoredStep) return undefined;
  const leaf = input.materializedLeaves.find((candidate) => candidate.sourceKey === (input.sourceKey ?? '$root')
    && candidate.blockId === step.id && candidate.kind === 'step');
  if (!leaf) return undefined;
  const selected = resolveWorkflowAcceptedStepSelectionV1(leaf, input.itemValue, input.inputs);
  const selection = input.heldOrigin && selected.selection.conversation?.kind === 'origin_session'
    ? { ...selected.selection, conversation: { kind: 'existing_session' as const, ...input.heldOrigin } } : selected.selection;
  // Flattened defaults cannot establish explicit workspace intent. Keep every
  // frozen runtime field, while explicit inheritance stays lazy scope inheritance.
  const workspace = leaf.authoredWorkspace;
  return { selection: { ...selection, workspace },
    participant: selected.participant,
    role: selected.role,
    approvalProfileSource: leaf.approvalProfileSource,
    admittedPresetSecretBindingsV1: selected.admittedPresetSecretBindingsV1,
    initialTriggers: selected.initialTriggers,
    unavailableEngine: selected.unavailableEngine,
    executionTarget: selected.executionTarget, authoredDefinition,
    authoredStep: { ...authoredStep, execution: { ...authoredStep.execution, workspace } } };
}

/**
 * Conservatively projects only a directly addressable next top-level Session
 * binding. Structural reachability remains with the coordinator; callers must
 * treat `false` as "not proven equal", never as proof that no later step can
 * use the Session.
 */
export function doesWorkflowImmediateEligibleStepTargetSession(input: Readonly<{
  definition: WorkflowDefinitionV1;
  checkpoint: WorkflowCheckpointEnvelopeV1 | null;
  executionTarget: WorkflowRunExecutionTargetV1;
  materializedLeaves: readonly WorkflowMaterializedLeafV1[];
  inputs?: Readonly<Record<string, WorkflowJsonValue>>;
  sessionId: string;
}>): boolean {
  if (input.checkpoint?.frontier.paused) return false;
  const block = input.definition.blocks[input.checkpoint?.frontier.nextBlockOrdinal ?? 0];
  if (!block || block.kind !== 'step' || block.onlyWhen || block.runWhen === 'failure') return false;
  const leaf = effectiveLeaf({ ...input, authoredDefinition: input.definition }, block);
  if (!leaf || leaf.executionTarget.kind !== 'session') return false;
  const conversation = leaf.selection.conversation;
  return conversation?.kind === 'existing_session' && conversation.sessionId === input.sessionId;
}

async function resolveWorkflowReviewVerification(
  leaf: Pick<WorkflowStep | WorkflowActionLeafV1, 'reviewVerification'>,
  runtime: Parameters<typeof resolveWorkflowValueReference>[1],
): Promise<ReviewVerificationScopeV1 | undefined> {
  if (!leaf.reviewVerification) return undefined;
  const binding = await resolveWorkflowValueReference(leaf.reviewVerification, runtime);
  const { reviewId } = ReviewRoundBindingV1Schema.parse(binding);
  return { reviewId, verify: true };
}

async function readInvocationResult(
  record: WorkflowCoordinatorInvocation | undefined,
  store: WorkflowCoordinatorStore,
  frame: Frame,
  sessionContext?: Pick<WorkflowValueResolutionRuntime, 'resolveSessionContext' | 'resolveSessionContextField' | 'createSessionContextFieldResolver' | 'resolveDiscussionContext'>,
): Promise<WorkflowJsonValue> {
  if (record?.lifecycle !== 'completed') throw new WorkflowInputResolutionError('missing_reference');
  const result = record.result !== undefined ? record.result : await store.readContainerResult(record, async (workflow) => {
    const invocation = await store.readInvocationBindingRow(workflow.recordId);
    if (!invocation) throw new WorkflowInputResolutionError('missing_reference');
    const structure = await resolveWorkflowInvocationStructureV1({ ...frame.resultContext, invocation,
      readInvocation: store.readInvocationBindingRow,
      keyOfInvocation: (row) => workflowInvocationKey({ runId: row.index.runId, blockId: row.progress.invocationPath.blockId,
        scope: row.progress.invocationPath.scope, attempt: Number(row.index.attempt) }),
    });
    const child = structure?.leaf.kind === 'workflow' ? frame.resultContext.frozenChildren[structure.leaf.workflowRef] : undefined;
    if (!child) throw new WorkflowInputResolutionError('missing_reference');
    if (!child.finalOutput) return null;
    const childFrame: Frame = { scopeRunId: workflow.runId, structuralKey: workflow.key,
      conversationOwnerKey: workflow.recordId, resultContext: frame.resultContext, blocks: workflowDefinitionInvocationBlocksV1(child),
      scope: [...workflow.path.scope, { kind: 'workflow', blockId: workflow.blockId }],
      collectedFailures: false };
    const childInputs = workflow.container?.kind === 'body' ? workflow.container.frameInputs ?? {} : {};
    return await resolveWorkflowValueReference(child.finalOutput, createResolutionRuntime(childInputs, childFrame, store, sessionContext));
  });
  if (result === undefined) throw new WorkflowInputResolutionError('missing_reference');
  return result;
}

async function readInvocationResultPath(
  record: WorkflowCoordinatorInvocation | undefined,
  path: readonly (string | number)[],
  store: WorkflowCoordinatorStore,
  frame: Frame,
  sessionContext?: Pick<WorkflowValueResolutionRuntime, 'resolveSessionContext' | 'resolveSessionContextField' | 'createSessionContextFieldResolver' | 'resolveDiscussionContext'>,
  missingPathCode?: Parameters<typeof selectWorkflowResultPath>[2],
): Promise<WorkflowJsonValue> {
  if (record?.lifecycle !== 'completed') throw new WorkflowInputResolutionError('missing_reference');
  if (record.container?.kind === 'loop' && path[0] === 'outcome') {
    const outcome = record.container.closing?.outcome;
    if (!outcome) throw new WorkflowInputResolutionError('missing_reference');
    return selectWorkflowResultPath(outcome, path.slice(1), missingPathCode);
  }
  return selectWorkflowResultPath(await readInvocationResult(record, store, frame, sessionContext), path, missingPathCode);
}

function createResolutionRuntime(
  inputs: Readonly<Record<string, WorkflowJsonValue>>,
  frame: Frame,
  store: WorkflowCoordinatorStore,
  sessionContext?: Pick<WorkflowValueResolutionRuntime, 'resolveSessionContext' | 'resolveSessionContextField' | 'createSessionContextFieldResolver' | 'resolveDiscussionContext'>,
): WorkflowValueResolutionRuntime & { producerBinding: WorkflowProducerBinding } {
  store = frame.resultContext.seed?.results ?? store;
  const runId = frame.scopeRunId;
  const binding = createWorkflowProducerBinding({ runId, frame, store,
    resolveIndex: reference => resolveWorkflowValueReference(reference, runtime) });
  const readResultProducer = async (producer: WorkflowAuthoredProducerRef) => {
    const record = await binding.resolve(producer);
    if (record?.lifecycle === 'skipped' || (frame.readsPriorOutcomes && !record)) {
      throw new WorkflowInputResolutionError('referenced_step_did_not_run');
    }
    return record;
  };
  const resultOf = async (record: WorkflowCoordinatorInvocation | undefined) => await readInvocationResult(record, store, frame, sessionContext);
  const provenanceOf = (row: WorkflowCoordinatorInvocation): Record<string, WorkflowJsonValue> => frame.resultContext.seed?.isMock(row.recordId)
    ? { kind: 'test_mock' as const }
    : { runId: row.runId, invocation: { recordId: row.recordId }, readAction: 'workflow.run.invocations.get' };
  const runtime: WorkflowValueResolutionRuntime = captureWorkflowDiscussionContext({
    inputs,
    triggerEventValues: frame.resultContext.triggerEventValues,
    ...(frame.stepFailure ? { stepFailure: frame.stepFailure } : {}),
    ...sessionContext,
    ...(frame.item ? { item: frame.item } : {}),
    ...(frame.iteration ? { iteration: frame.iteration } : {}),
    resolveResult: async (producer) => await resultOf(await readResultProducer(producer)),
    resolveResultSource: async producer => {
      const record = await readResultProducer(producer);
      if (!record) throw new WorkflowInputResolutionError('missing_reference');
      const sourceOf = (row: WorkflowCoordinatorInvocation) => ({
        author: { kind: 'agent_session' as const,
          ...(row.execution?.kind === 'session' ? { sessionId: row.execution.sessionId } : {}), displayName: row.blockId },
        source: { ...provenanceOf(row), status: row.lifecycle,
          ...(row.reason ? { reason: row.reason } : {}), ...(row.replyOutcome ? { reply: StrictJsonValueSchema.parse(row.replyOutcome) } : {}) },
      });
      const entries: { author: ReturnType<typeof sourceOf>['author']; source: WorkflowJsonValue; value: WorkflowJsonValue }[] = [];
      if (record.container || record.frame) {
        const pending = [record];
        while (pending.length) {
          const row = pending.pop()!;
          if (row.blockKind === 'step' || row.blockKind === 'action' || row.blockKind === 'wait') {
            entries.push({ ...sourceOf(row), value: row.result ?? null });
          } else {
            const children = await store.listCurrentMembers(row.key);
            const members = await Promise.all(children.map(child => store.readByLogicalInvocation(child.id)));
            if (members.some(member => !member)) throw new WorkflowInputResolutionError('missing_reference');
            pending.push(...members.filter((member): member is WorkflowCoordinatorInvocation => member !== undefined).reverse());
          }
        }
      }
      return { author: { kind: 'agent_session',
        ...(record.execution?.kind === 'session' ? { sessionId: record.execution.sessionId } : {}),
        displayName: `Workflow result: ${producer.blockId}` },
        source: { ...provenanceOf(record),
          ...(record.replyOutcome ? { reply: StrictJsonValueSchema.parse(record.replyOutcome) } : {}) },
        ...(entries.length ? { entries } : {}) };
    },
    resolveResultPath: async (producer, path, missingPathCode) =>
      await readInvocationResultPath(await readResultProducer(producer), path, store, frame, sessionContext, missingPathCode),
    resolveWorkspace: async (producer) => {
      const record = await binding.resolve(producer);
      const workspace = readWorkflowWorkspaceReferenceDescriptorV1(record);
      if (record && frame.resultContext.seed?.isSeeded(record.recordId)) throw new WorkflowExecutionSeedError('workflow_seed_custody_unavailable');
      if (!workspace) throw new WorkflowInputResolutionError('missing_reference');
      return workspace;
    },
    resolveLoopTrailingCount: async (reference) => {
      let loopFrame: WorkflowScopeFrame | undefined = frame;
      while (loopFrame && !loopFrame.loop) loopFrame = loopFrame.parent;
      if (!loopFrame?.loop) throw new WorkflowInputResolutionError('invalid_reference_scope');
      let count = 0;
      for (let index = loopFrame.loop.index; index >= 0; index -= 1) {
        const body = index === loopFrame.loop.index ? loopFrame
          : await readWorkflowLoopBodyFrame({ runId, store, frame: loopFrame, index });
        if (!body) break;
        const record = await resolveWorkflowProducerInFrame({ runId, store, frame: body, blockId: reference.producer.blockId });
        try {
          const value = await resolveWorkflowValueReference({ kind: 'result', producer: reference.producer, path: reference.path }, {
            inputs, resolveResult: async () => await resultOf(record), resolveWorkspace: async () => { throw new WorkflowInputResolutionError('missing_reference'); },
          });
          if (!sameStrictJsonValue(value, reference.equals)) break;
          count += 1;
        } catch (error) {
          if (error instanceof WorkflowInputResolutionError && (error.code === 'missing_reference' || error.code === 'invalid_reference_scope')) break;
          throw error;
        }
      }
      return count;
    },
  });
  return { ...runtime, producerBinding: binding };
}

async function resolveLoopSourceSelection(
  reference: WorkflowValueReference,
  frame: Frame,
  context: ExecutionContext,
): Promise<WorkflowLoopSourceSelectionV1> {
  if (reference.kind === 'literal' || reference.kind === 'input') {
    return { kind: 'definition', reference };
  }
  if (reference.kind !== 'result') {
    const value = await resolveWorkflowValueReference(reference, createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext));
    return { kind: 'definition', reference: { kind: 'literal', value } };
  }
  const record = await createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext)
    .producerBinding.resolve(reference.producer);
  if (!record) throw new WorkflowInputResolutionError('missing_reference');
  if (frame.resultContext.seed?.isSeeded(record.recordId)) {
    const value = await resolveWorkflowValueReference(reference, createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext));
    return { kind: 'definition', reference: { kind: 'literal', value } };
  }
  return { kind: 'result', recordId: record.recordId, path: reference.path };
}

async function resolveSelectedLoopSource(
  selection: WorkflowLoopSourceSelectionV1,
  frame: Frame,
  context: ExecutionContext,
): Promise<WorkflowJsonValue> {
  const runtime = createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext);
  if (selection.kind === 'definition') {
    return await resolveWorkflowValueReference(selection.reference, runtime);
  }
  const store = frame.resultContext.seed?.results ?? context.deps.store;
  return await readInvocationResultPath(await store.readByLogicalInvocation(selection.recordId), selection.path, store, frame, context.deps.sessionContext);
}

/** A freed slot passes straight to the next queued branch, so every holder releases exactly once. */
class OptionalSemaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  constructor(private readonly maximum: number | undefined) {}
  async run<T>(operation: () => Promise<T>, onWaiting?: () => Promise<void>, assertOpen?: () => void): Promise<T> {
    if (this.maximum !== undefined && this.active >= this.maximum) {
      // Queue before recording the wait: a slot freed meanwhile is handed to this branch.
      let wake!: () => void;
      const turn = new Promise<void>((resolve) => { wake = resolve; });
      this.waiters.push(wake);
      try {
        await onWaiting?.();
      } catch (error) {
        const queued = this.waiters.indexOf(wake);
        if (queued >= 0) this.waiters.splice(queued, 1);
        else this.release();
        throw error;
      }
      await turn;
    } else {
      this.active += 1;
    }
    try {
      assertOpen?.();
      return await operation();
    } finally {
      this.release();
    }
  }
  private release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active -= 1;
  }
}

type WorkflowAdmissionGateEntry = {
  tail: Promise<{ error: unknown } | undefined>;
  reservation?: { recordId: string; release: (failure?: { error: unknown }) => void };
};

class KeyedAdmissionGate {
  private readonly tails = new Map<string, WorkflowAdmissionGateEntry>();
  async reserve(key: string, recordId: string): Promise<void> {
    if (this.tails.has(key)) throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    const release = await this.acquire(key);
    this.tails.get(key)!.reservation = { recordId, release };
  }
  closeUnclaimedReservations(error: unknown): void {
    for (const entry of this.tails.values()) entry.reservation?.release({ error });
  }
  async acquire(key: string, recordId?: string): Promise<(failure?: { error: unknown }) => void> {
    const entry: WorkflowAdmissionGateEntry = this.tails.get(key) ?? { tail: Promise.resolve(undefined) };
    if (entry.reservation && entry.reservation.recordId === recordId) {
      const release = entry.reservation.release;
      delete entry.reservation;
      return release;
    }
    const previous = entry.tail;
    let releaseCurrent!: (failure?: { error: unknown }) => void;
    const current = new Promise<{ error: unknown } | undefined>((resolve) => { releaseCurrent = resolve; });
    const tail = previous.then((failure) => failure ?? current);
    entry.tail = tail;
    this.tails.set(key, entry);
    const previousFailure = await previous;
    if (previousFailure) {
      releaseCurrent(previousFailure);
      throw previousFailure.error;
    }
    let released = false;
    return (failure) => {
      if (released) return;
      released = true;
      releaseCurrent(failure);
      if (!failure && entry.tail === tail) this.tails.delete(key);
    };
  }
}

function withAbortSignal(context: ExecutionContext, signal: AbortSignal): ExecutionContext {
  if (!context.signal) return { ...context, signal };
  return { ...context, signal: AbortSignal.any([context.signal, signal]) };
}

function hasDefinitiveFailedSessionStartup(execution: WorkflowProgressEnvelopeV1['execution']): boolean {
  if (execution?.kind !== 'action' || execution.actionId !== 'session.spawn_new'
    || execution.awaitedOperations?.length !== 1 || !isWorkflowJsonObject(execution.output)) return false;
  const failed = readRetainedWorkflowSessionStartupFailure(execution.output.operation,
    execution.awaitedOperations[0]!, execution.actionRequestId);
  // A typed Home read refusal settles this attempt, not the Workflow. Keep
  // ordinary user-initiated recovery available without retrying native work.
  return failed !== undefined && readWorkflowSessionStartupError(failed).code !== 'project_requester_home_unavailable';
}

function isAdmittedReachRefusal(record: WorkflowCoordinatorInvocation): boolean {
  return record.reason === RPC_ERROR_CODES.MACHINE_REACH_DENIED || record.failureCause?.errorCode === RPC_ERROR_CODES.MACHINE_REACH_DENIED;
}

function persistedFailure(record: WorkflowCoordinatorInvocation, automationCause?: AutomationRunCause): WorkflowLeafFailure | undefined {
  const code = record.reason ?? record.lifecycle;
  switch (record.lifecycle) {
    case 'cancelled':
      if (code.startsWith('container_fail_stop')) {
        return new WorkflowLeafFailure('interrupted', code);
      }
      return new WorkflowLeafFailure('cancelled', code);
    case 'cancel_requested':
      return new WorkflowLeafFailure('interrupted', code);
    case 'outcome_uncertain': {
      // Exact native operation correspondence remains observable. Scalar lost
      // acknowledgements and partially unknown Run launches do not prove it.
      const recoverable = record.blockKind === 'action'
        ? record.execution?.kind === 'action' && Boolean(record.execution.awaitedOperations?.length)
        : record.execution !== undefined;
      return new WorkflowLeafFailure(recoverable ? 'interrupted' : 'outcome_uncertain', code);
    }
    case 'failed':
      // Before-Action checks settle one admitted observation. Ordinary Workflows
      // retain the failed invocation for a person's explicit recovery instead.
      if (automationCause?.kind === 'trigger' && automationCause.triggerKind === 'action'
        && automationCause.evidence.phase === 'before') {
        return new WorkflowLeafFailure('failed', code, true);
      }
      // A scheduled database refusal proves the provider was never invoked.
      if (code === PAID_AUTOMATIC_WORK_REQUIRES_PERSON || code === 'referenced_step_did_not_run' || code === 'workflow_input_too_large') {
        return new WorkflowLeafFailure('failed', code, true);
      }
      if (code === 'invalid_reference_scope' || code === 'missing_reference') {
        return new WorkflowLeafFailure('failed', code);
      }
      if (record.execution?.kind === 'action' && record.execution.actionId === REVIEW_SETTLE_ROUND_ACTION_ID_V1) {
        // The Review round is settled. A parent waiting on the child needs its terminal refusal.
        return new WorkflowLeafFailure('failed', code, true);
      }
      if (code === WORKFLOW_STEP_PREPARATION_FAILED) {
        return new WorkflowLeafFailure('failed', code, true);
      }
      if (record.blockKind === 'step' && record.failureCause?.phase === 'requester.settings'
        && record.failureCause.nativeErrorReason === REQUESTER_ACCOUNT_SETTINGS_WITHHELD_V1) {
        // This Run keeps its admitted settings custody. A different computer requires a new start.
        return new WorkflowLeafFailure('failed', code, true);
      }
      if (isAdmittedReachRefusal(record)) {
        // The Run's admitted Machine reach is frozen in its accepted authorization: no recovery of this Run can pass it.
        return new WorkflowLeafFailure('failed', code, true);
      }
      if (automationCause !== undefined && automationCause.kind !== 'manual' && (code === 'approval_rejected'
        || (code === 'approval_unavailable' && record.blockKind === 'step' && record.execution?.kind === 'action'
          && record.execution.actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1))) {
        // A person said no, or the message is no longer the one they allowed. A Run kept open for it would hold back the
        // trigger's next Runs. A Run a person started stays open, so they can retry the step.
        return new WorkflowLeafFailure('failed', code, true);
      }
      // A persisted definitive leaf failure remains collectable after process
      // reconstruction. The authored parent policy decides whether that fact
      // is collected or fail-stops; the leaf row does not encode that policy.
      return new WorkflowLeafFailure(record.blockKind === 'step' && hasDefinitiveFailedSessionStartup(record.execution)
        ? 'failed' : 'interrupted', code, true);
    default:
      return undefined;
  }
}

function createWorkflowFinalResult(
  step: WorkflowStep | undefined,
  value: WorkflowJsonValue,
  producer: Pick<WorkflowCoordinatorInvocation, 'runId' | 'recordId'>,
  runId: string,
): WorkflowFinalResultV1 {
  const kind = step?.result.kind ?? 'json';
  let result: WorkflowFinalResultV1['result'];
  if (kind === 'json') {
    result = { kind, value };
  } else {
    if (typeof value !== 'string') throw new WorkflowInputResolutionError('invalid_reference_scope');
    result = { kind, value };
  }
  return {
    kind: 'happier.workflow-final-result.v1',
    result,
    producerInvocation: { recordId: producer.recordId },
    ...(producer.runId === runId ? {} : { producerRunId: producer.runId }),
  };
}

function holdReadiness(row: WorkflowCoordinatorInvocation) {
  return classifyWorkflowHoldV1({ isCurrent: row.lifecycle !== 'superseded', lifecycle: row.lifecycle, progress: { review: row.review } });
}

/** Dependency calls and exact held-row reads share this run-local quiescence owner. */
class WorkflowReviewHolds {
  readonly controller = new AbortController();
  readonly waiters = new Map<string, { resolve: (row: WorkflowCoordinatorInvocation) => void; reject: (error: unknown) => void }>();
  confirm?: () => ReturnType<WorkflowCoordinatorStore['confirmReviewHolds']>;
  parkRevision?: number;
  private inFlight = 0;
  private scheduled?: ReturnType<typeof setImmediate>;
  private refreshing?: Promise<void>;
  private closed = false;
  constructor(readonly runId: string, private readonly onActivityChanged: () => void) {}

  get retainsMaterialWork(): boolean {
    // This owner retains materialization, in-flight leaves and exact review
    // holds together until run() releases them. A persisted parked row alone
    // is not live coordinator custody.
    return !this.closed;
  }

  async track<T>(operation: () => T | Promise<T>): Promise<T> {
    this.inFlight += 1;
    try { return await operation(); }
    finally { this.inFlight -= 1; this.schedule(); }
  }

  private schedule(): void {
    if (this.closed || this.parkRevision !== undefined || this.scheduled || this.refreshing
      || this.inFlight !== 0 || this.waiters.size === 0) return;
    this.scheduled = setImmediate(() => {
      this.scheduled = undefined;
      void this.refresh().catch((error: unknown) => {
        for (const waiter of this.waiters.values()) waiter.reject(error);
      });
    });
  }

  async refresh(): Promise<void> {
    if (this.closed || this.parkRevision !== undefined || this.waiters.size === 0) return;
    if (this.refreshing) return await this.refreshing;
    this.refreshing = (async () => {
      if (!this.confirm) throw new Error('workflow_review_confirmation_missing');
      // Only these waiters belong to this confirmation. Independent lanes can
      // enter a new hold while its exact storage reads are still in flight.
      const confirmedWaiters = [...this.waiters];
      const snapshot = await this.confirm();
      if (this.parkRevision !== undefined || this.closed) return;
      if (snapshot.control !== 'running') {
        const boundary = new WorkflowControlBoundary(snapshot.control === 'cancel_requested' ? 'cancelled' : 'paused');
        for (const waiter of this.waiters.values()) waiter.reject(boundary);
        return;
      }
      let resolved = false;
      for (const [recordId, waiter] of confirmedWaiters) {
        if (this.waiters.get(recordId) !== waiter) continue;
        const row = snapshot.rows.find((candidate) => candidate.recordId === recordId);
        if (!row) throw new Error('workflow_invocation_intent_missing');
        if (holdReadiness(row) !== 'awaiting_person') { resolved = true; waiter.resolve(row); }
      }
      const allWaitersConfirmed = this.waiters.size === confirmedWaiters.length
        && confirmedWaiters.every(([id, waiter]) => this.waiters.get(id) === waiter);
      if (!resolved && this.inFlight === 0 && this.waiters.size > 0 && allWaitersConfirmed) {
        this.parkRevision = snapshot.revision;
        const boundary = new WorkflowControlBoundary('waiting_for_review');
        this.controller.abort(boundary);
        for (const waiter of this.waiters.values()) waiter.reject(boundary);
      }
    })();
    try { await this.refreshing; }
    finally { this.refreshing = undefined; this.schedule(); }
  }

  async wait(row: WorkflowCoordinatorInvocation, signal?: AbortSignal): Promise<WorkflowCoordinatorInvocation> {
    if (holdReadiness(row) !== 'awaiting_person') return row;
    assertWorkflowAdmissionSignal(signal);
    let detach = () => {};
    try {
      return await new Promise<WorkflowCoordinatorInvocation>((resolve, reject) => {
        const abort = () => {
          try { assertWorkflowAdmissionSignal(signal); }
          catch (error) { reject(error); }
        };
        signal?.addEventListener('abort', abort, { once: true });
        detach = () => signal?.removeEventListener('abort', abort);
        this.waiters.set(row.recordId, { resolve, reject });
        this.schedule();
      });
    } finally { detach(); this.waiters.delete(row.recordId); }
  }

  close(): void { this.closed = true; if (this.scheduled) clearImmediate(this.scheduled); this.onActivityChanged(); }
}

type WorkflowCoordinatorDependencies = Readonly<{
  requesterWorkAttributionV1?: RequesterWorkAttributionV1;
  store: WorkflowCoordinatorStore;
  /** Origin-owned context readers. Their content is retained in the existing invocation input. */
  sessionContext?: Pick<WorkflowValueResolutionRuntime, 'resolveSessionContext' | 'resolveSessionContextField' | 'createSessionContextFieldResolver' | 'resolveDiscussionContext'>;
  executeStep: WorkflowStepExecutor;
  prepareStep?: WorkflowStepPreparer;
  action?: WorkflowActionExecutor;
  settleActionObservation?: (execution: Extract<NonNullable<WorkflowCoordinatorInvocation['execution']>, { kind: 'action' }>,
    result: WorkflowJsonValue) => Promise<void>;
  /** Usage can rejoin from the same retained Action fact after claim recovery. */
  reconcileRetainedUsage?: boolean;
  /** Resolves the existing in-frame `step_witness` from the coordinator's just-committed `admitting` row before dispatch. */
  resolveActionStepWitness?: (params: Readonly<{
    recordId: string;
    context: ActionExecutorContext;
  }>) => WorkflowStepAdmissionWitness | undefined;
  /** Canonical Action & MCP broker connection used by `kind: 'code'` steps on Machine/Sandbox. */
  codeModeConnection?: ScriptToolConnection;
  /** Execution placement for `kind: 'code'` steps (`shared_server` is refused). */
  codeModePlacement?: WorkflowCodeStepPlacement;
  /** Managed Sandbox/target process owner used by `kind: 'code'` steps when `codeModePlacement === 'sandbox'`. */
  codeModeWorkspaceSource?: RunWorkflowCodeStepParams['workspaceSource'];
  resolveWorkspace: WorkflowWorkspaceResolver;
  /** Parks fresh effects without preventing observation of accepted native work. */
  waitForNewWorkAdmission?: (signal?: AbortSignal) => Promise<void>;
  /** Takes this Run's place on the Machine again after it waited for a person; returns at once while it holds one. */
  takeStartCapacity?: (signal?: AbortSignal) => Promise<void>;
  allocateInvocationRecordId?: () => string;
  rootInvocationRecordId?: string;
  onReviewEntered?: (params: Readonly<{ runId: string; invocation: WorkflowCoordinatorInvocation }>) => Promise<void>;
  /** Publish committed leaf outcomes, including terminal failures; replay repairs the same publication. */
  onInvocationSettled?: (params: Readonly<{ runId: string; invocation: WorkflowCoordinatorInvocation; signal?: AbortSignal }>) => Promise<void>;
  resolveDiscussionReplyParent?: (params: Readonly<{ runId: string; invocation: WorkflowCoordinatorInvocation }>) =>
    Promise<NonNullable<WorkflowProgressEnvelopeV1['discussionReplyTo']>>;
  /** No Continue reaches this Run's computer: a step that would wait for one fails instead, with the same reason. */
  cannotBeContinued?: boolean;
}>;

export function createWorkflowCoordinator(deps: WorkflowCoordinatorDependencies): Readonly<{
  liveWorkProducer: LiveWorkProducerV1;
  refreshReviewHolds: () => Promise<void>;
  run: (params: Readonly<{
    runId: string;
    source?: WorkflowAcceptedSnapshotV1['source'];
    definition: WorkflowDefinitionV1;
    authoredDefinition: WorkflowDefinitionV1;
    inputs: Readonly<Record<string, WorkflowJsonValue>>;
    triggerEventValues?: readonly WorkflowTriggerEventValueV1[];
    executionSeed?: WorkflowRunExecutionSeedV1;
    executionTarget: WorkflowRunExecutionTargetV1;
    materializedLeaves: readonly WorkflowMaterializedLeafV1[];
    frozenChildren: Readonly<Record<string, WorkflowDefinitionV1>>;
    frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
    workDepth: number;
    authorization: WorkflowAcceptedAuthorizationV1;
    originSessionId?: string;
    heldOrigin?: HeldOriginSession;
    origin?: WorkflowAcceptedOriginV1;
    automationCause?: AutomationRunCause;
    hasApprovedOperation?: boolean;
    cancelCleanup?: true;
    /** Persisted observation fingerprint from the last succeeded Run's checkpoint. */
    previousObservationFingerprint?: Readonly<{ fingerprint: string; workflowRevision?: WorkflowArtifactRevisionV1 }>;
    /** Home's idempotent reservation for this exact triggered Run and observation. */
    reserveObservation?: (fingerprint: string) => Promise<boolean>;
    /** Current Workflow definition revision for revision-scoped fingerprint deduplication. */
    workflowRevision?: WorkflowArtifactRevisionV1;
    /** Bypasses observation fingerprint deduplication ("Run again anyway"). */
    bypassObservationDedupe?: boolean;
    /** The executor owns this Run from creation, so no earlier turns are unobserved. */
    observesRunFromStart?: boolean;
    signal?: AbortSignal;
  }>) => Promise<WorkflowCoordinatorResult>;
}> {
  let activeHolds: WorkflowReviewHolds | undefined;
  const attribution = deps.requesterWorkAttributionV1
    ? Object.freeze(RequesterWorkAttributionV1Schema.parse(deps.requesterWorkAttributionV1)) : { kind: 'unknown' as const };
  const activityListeners = new Set<() => void>();
  const publishActivity = () => { for (const listener of activityListeners) listener(); };
  const liveWorkProducer: LiveWorkProducerV1 = {
    read: () => ({ coverage: 'complete', items: activeHolds?.retainsMaterialWork ? [{
      category: 'workflow_run', ownerRef: activeHolds.runId,
      attribution, state: 'active',
    }] : [] }),
    subscribe: listener => { activityListeners.add(listener); return () => { activityListeners.delete(listener); }; },
  };
  return {
    liveWorkProducer,
    refreshReviewHolds: async () => { await activeHolds?.refresh(); },
    run: async ({ runId, source, definition, authoredDefinition, inputs, triggerEventValues, executionSeed, executionTarget, materializedLeaves, frozenChildren, frozenChildrenSavedBy, workDepth, authorization, originSessionId, heldOrigin, origin, automationCause, hasApprovedOperation, cancelCleanup, previousObservationFingerprint, reserveObservation, workflowRevision, bypassObservationDedupe, observesRunFromStart, signal }) => {
      const rootOwnerKey = deps.rootInvocationRecordId ?? workflowInvocationKey({ runId, blockId: '$root', scope: [], attempt: 0 });
      const holds = new WorkflowReviewHolds(runId, publishActivity);
      activeHolds = holds;
      publishActivity();
      const trackedStore = new Proxy(deps.store, {
        get(target, property, receiver) {
          const value: unknown = Reflect.get(target, property, receiver);
          return typeof value === 'function'
            ? (...args: unknown[]) => holds.track(() => Reflect.apply(value, target, args))
            : value;
        },
      });
      holds.confirm = () => trackedStore.confirmReviewHolds({ runId, recordIds: [...holds.waiters.keys()] });
      const turnObservation = { fromStart: observesRunFromStart === true, unresolvedLeaves: 0, ids: new Set<string>() };
      const observedTurns = () => turnObservation.fromStart && turnObservation.unresolvedLeaves === 0
        ? { observedAgentTurns: turnObservation.ids.size } : {};
      try {
        const seed = executionSeed ? await prepareWorkflowExecutionSeed({ executionSeed, runId, definition: authoredDefinition,
          frozenChildren, inputs, triggerEventValues, store: trackedStore, invocationKey: workflowInvocationKey }) : undefined;
        const root: Frame = {
          scopeRunId: runId,
          conversationOwnerKey: rootOwnerKey,
          resultContext: { definition, frozenChildren, runInputs: inputs, triggerEventValues, seed },
          blocks: workflowDefinitionInvocationBlocksV1(definition),
          scope: [],
          collectedFailures: false,
        };
        const context = withAbortSignal({
          runId, source, definition, authoredDefinition, inputs, executionTarget, materializedLeaves, frozenChildren, frozenChildrenSavedBy,
          seed,
          workDepth, sourceKey: '$root', authorization, originSessionId, heldOrigin, origin, automationCause,
          ...(hasApprovedOperation === undefined ? {} : { hasApprovedOperation }),
          rootOwnerKey: root.conversationOwnerKey,
          deps: { ...deps, store: trackedStore,
            ...(deps.sessionContext ? { sessionContext: {
              ...(deps.sessionContext.resolveSessionContext ? { resolveSessionContext: (recentTurns: number) =>
                holds.track(() => deps.sessionContext!.resolveSessionContext!(recentTurns)) } : {}),
              ...(deps.sessionContext.resolveSessionContextField ? { resolveSessionContextField: (field: 'usage.tokensUsed' | 'goal.tokenBudget') =>
                holds.track(() => deps.sessionContext!.resolveSessionContextField!(field)) } : {}),
              ...(deps.sessionContext.createSessionContextFieldResolver ? { createSessionContextFieldResolver: () => {
                const resolve = deps.sessionContext!.createSessionContextFieldResolver!();
                return (field: 'usage.tokensUsed' | 'goal.tokenBudget') => holds.track(() => resolve(field));
              } } : {}),
              ...(deps.sessionContext.resolveDiscussionContext ? { resolveDiscussionContext: (scope: 'addressing_message' | 'so_far') =>
                holds.track(() => deps.sessionContext!.resolveDiscussionContext!(scope)) } : {}),
            } } : {}),
            ...(deps.takeStartCapacity ? { waitForNewWorkAdmission: async (stepSignal?: AbortSignal) => {
              await deps.waitForNewWorkAdmission?.(stepSignal);
              await holds.track(() => deps.takeStartCapacity!(stepSignal));
            } } : {}),
            executeStep: (input) => holds.track(() => deps.executeStep(input)),
            ...(deps.prepareStep ? { prepareStep: (input: Parameters<WorkflowStepPreparer>[0]) => holds.track(() => deps.prepareStep!(input)) } : {}),
            resolveWorkspace: (input) => holds.track(() => deps.resolveWorkspace(input)),
            ...(deps.onInvocationSettled ? { onInvocationSettled: (input: Parameters<NonNullable<typeof deps.onInvocationSettled>>[0]) =>
              holds.track(() => deps.onInvocationSettled!(input)) } : {}),
            ...(deps.onReviewEntered ? { onReviewEntered: (input: Parameters<NonNullable<typeof deps.onReviewEntered>>[0]) => holds.track(() => deps.onReviewEntered!(input)) } : {}),
            allocateInvocationRecordId: deps.allocateInvocationRecordId ?? randomUUID },
          settlesCaughtFailures: false, admissionGate: new KeyedAdmissionGate(), signal, holds, turnObservation,
        } satisfies ExecutionContext, holds.controller.signal);
        // Failed/stopped containers may never revisit their children. Recover
        // those committed leaf publications before traversing the frontier.
        if (!cancelCleanup && deps.onInvocationSettled) {
          const terminal = await trackedStore.listByLifecycle({ runId, lifecycles: ['failed', 'cancelled'] });
          for (const invocation of terminal) {
            if (invocation.blockKind === 'step' || invocation.blockKind === 'action') {
              await deps.onInvocationSettled({ runId, invocation, ...(signal ? { signal } : {}) });
            }
          }
        }
        if (deps.reconcileRetainedUsage && deps.settleActionObservation) {
          const retained = await trackedStore.listByLifecycle({ runId,
            lifecycles: WORKFLOW_PAID_WORK_RETAINED_LIFECYCLES });
          await Promise.all(retained.map((invocation) => settleRetainedActionObservation(context, invocation)));
        }
        if (cancelCleanup) {
          const reason = await unwindCancelledWorkflow(root, context);
          return { state: 'cancelled', ...(reason === undefined ? {} : { reason }) };
        }
        await reserveOwnedNativeInputs(context);
        const initialRoot = deps.rootInvocationRecordId === undefined
          ? await trackedStore.read(rootOwnerKey)
          : await trackedStore.readByLogicalInvocation(deps.rootInvocationRecordId);
        const runContext = initialRoot?.lifecycle === 'cancel_requested'
          ? (() => {
            const initialCancel = new AbortController();
            initialCancel.abort(WORKFLOW_CANCEL_REQUESTED_ABORT_REASON);
            return withAbortSignal(context, initialCancel.signal);
          })()
          : context;
        const frontier = await runContext.deps.store.readFrontier();
        let resolvedObservationFingerprint: string | undefined;
        let observationSkippedUnchanged = false;
        const observationFingerprintRef = seed?.kind === 'test_step' ? undefined : definition.observationFingerprint;
        const observationEvaluatesBeforeBody = observationFingerprintRef !== undefined
          && observationFingerprintRef.kind !== 'result';
        const observationProducerIndex = observationFingerprintRef?.kind === 'result'
          ? definition.blocks.findIndex((b) => b.id === observationFingerprintRef.producer.blockId)
          : -1;
        const evaluateObservationFingerprint = async (): Promise<boolean> => {
          if (observationFingerprintRef === undefined || resolvedObservationFingerprint !== undefined) return false;
          const rawFingerprint = await resolveWorkflowValueReference(
            observationFingerprintRef,
            createResolutionRuntime(inputs, root, deps.store, deps.sessionContext),
          );
          if (typeof rawFingerprint !== 'string' || rawFingerprint.length === 0) return false;
          resolvedObservationFingerprint = rawFingerprint;
          const sameRevision = sameStrictJsonValue(previousObservationFingerprint?.workflowRevision, workflowRevision);
          if (
            !bypassObservationDedupe
            && ((sameRevision && previousObservationFingerprint?.fingerprint === rawFingerprint)
              || (reserveObservation !== undefined && !await reserveObservation(rawFingerprint)))
          ) {
            observationSkippedUnchanged = true;
            return true;
          }
          return false;
        };
        await executeWorkflowBody(root, runContext, async () => {
          if (observationEvaluatesBeforeBody
            || (observationProducerIndex !== -1 && observationProducerIndex < frontier.nextBlockOrdinal)) {
            if (await evaluateObservationFingerprint()) return;
          }
          for (let index = frontier.nextBlockOrdinal; index < definition.blocks.length; index += 1) {
            await executeSequenceBlock(definition.blocks, index, [], root, runContext);
            await runContext.deps.store.commitFrontier({ nextBlockOrdinal: index + 1 });
            if (index === observationProducerIndex) {
              if (await evaluateObservationFingerprint()) return;
            }
          }
          assertWorkflowAbortSignal(runContext);
        });
        if (observationSkippedUnchanged) {
          return {
            state: 'skipped',
            reason: 'unchanged',
            skippedReason: 'unchanged',
            skippedSummary: 'Observation fingerprint unchanged since last accepted handoff',
            ...observedTurns(),
          };
        }
        // A reclaimed pause drains already-owned input, then hands off paused
        // even when that input was the last leaf in the definition.
        assertWorkflowAbortSignal(runContext);
        if (seed && !await seed.readSelected()) throw new WorkflowExecutionSeedError('workflow_seed_cut_invalid');
        const finalOutputRef = seed?.kind === 'test_step' ? undefined : definition.finalOutput;
        const finalRuntime = createResolutionRuntime(inputs, root, deps.store, deps.sessionContext);
        const finalOutput = finalOutputRef
          ? await resolveWorkflowValueReference(finalOutputRef, finalRuntime)
          : undefined;
        const selectedStep = finalOutputRef
          ? findWorkflowStepById(definition.blocks, finalOutputRef.producer.blockId)
          : undefined;
        const finalProducer = finalOutputRef
          ? await finalRuntime.producerBinding.resolve(finalOutputRef.producer)
          : undefined;
        const finalResult = finalOutput === undefined || !finalProducer
          ? undefined
          : createWorkflowFinalResult(selectedStep, finalOutput, finalProducer, runId);
        return {
          state: 'succeeded',
          ...(root.collectedFailures || await hasCurrentWorkflowFailure(context) ? { completedWithFailures: true } : {}),
          ...(finalOutput === undefined ? {} : { finalOutput }),
          ...(finalResult ? { finalResult } : {}),
          ...(resolvedObservationFingerprint !== undefined ? { observationFingerprint: resolvedObservationFingerprint } : {}),
        };
      } catch (error) {
        if (error instanceof WorkflowFinishNoWorkTermination) {
          return {
            state: 'skipped',
            reason: error.skippedReason,
            skippedReason: error.skippedReason,
            ...observedTurns(),
            ...(error.summary !== undefined ? { skippedSummary: error.summary } : {}),
          };
        }
        if (error instanceof WorkflowControlBoundary) return { state: error.state,
          ...(error.code ? { reason: error.code } : {}),
          ...(error.state === 'waiting_for_review' ? { parkRevision: holds.parkRevision } : {}) };
        if (error instanceof WorkflowLeafFailure) return { state: error.state, reason: error.code };
        if (error instanceof WorkflowInvocationSettlementFailure && error.terminal) return { state: 'failed', reason: error.code };
        if (error instanceof WorkflowInputResolutionError || error instanceof WorkflowExecutionSeedError) return { state: 'failed', reason: error.code };
        if (error instanceof WorkflowStepSelectionErrorV1) return { state: 'failed', reason: error.code };
        if (!signal?.aborted) {
          const failure = parseActionExecuteFailure(error);
          // A Home that is away gave no answer: the Run stays claimable and recovery takes it up again.
          if (failure && failure.errorCode !== 'server_unreachable') {
            // Unavailable input reads retain their admitted intent for Resume.
            // If recording attention also fails, lease reclaim still owns recovery.
            const owner = await trackedStore.readByLogicalInvocation(rootOwnerKey);
            if (!owner) throw error;
            await trackedStore.commitFact({ key: owner.key, lifecycle: 'needs_attention',
              reason: failure.errorCode, reasonMessage: failure.error,
              failureCause: projectActionFailureCauseV1(error) });
            return { state: 'interrupted', reason: failure.errorCode };
          }
        }
        throw error;
      } finally {
        holds.close();
        if (activeHolds === holds) activeHolds = undefined;
      }
    },
  };
}

type ExecutionContext = Readonly<{
  runId: string;
  seed?: Awaited<ReturnType<typeof prepareWorkflowExecutionSeed>>;
  source?: WorkflowAcceptedSnapshotV1['source'];
  definition: WorkflowDefinitionV1;
  authoredDefinition: WorkflowDefinitionV1;
  inputs: Readonly<Record<string, WorkflowJsonValue>>;
  authorization: WorkflowAcceptedAuthorizationV1;
  executionTarget: WorkflowRunExecutionTargetV1;
  materializedLeaves: readonly WorkflowMaterializedLeafV1[];
  frozenChildren: Readonly<Record<string, WorkflowDefinitionV1>>;
  frozenChildrenSavedBy?: WorkflowAcceptedSnapshotV1['frozenChildrenSavedBy'];
  sourceKey: string;
  workDepth: number;
  projectWorkspace?: WorkflowWorkspaceSource;
  rootOwnerKey: string;
  originSessionId?: string;
  heldOrigin?: HeldOriginSession;
  origin?: WorkflowAcceptedOriginV1;
  automationCause?: AutomationRunCause;
  hasApprovedOperation?: boolean;
  signal?: AbortSignal;
  inCancelCleanup?: boolean;
  settlesCaughtFailures: boolean;
  admissionGate: KeyedAdmissionGate;
  reviewEngineAdmissionReads?: () => NonNullable<ActionExecutorContext['reviewEngineAdmissionReads']>;
  holds: WorkflowReviewHolds;
  turnObservation: { fromStart: boolean; unresolvedLeaves: number; ids: Set<string> };
  deps: WorkflowCoordinatorDependencies & Readonly<{
    allocateInvocationRecordId: () => string;
  }>;
}>;

/**
 * Synchronous in-process abort classification shared by every admission
 * boundary. This performs no store I/O: fail-stop and pushed Stop stay
 * responsive without a full persisted control pre-read.
 */
export function assertWorkflowAdmissionSignal(signal: AbortSignal | undefined): void {
  switch (classifyWorkflowAbort(signal)) {
    case 'waiting_for_review':
      throw new WorkflowControlBoundary('waiting_for_review');
    case 'interrupted':
      throw new WorkflowRuntimeInterruption();
    case 'cancelled':
    case 'fail_stop':
      throw new WorkflowControlBoundary('cancelled');
    case 'none':
      break;
  }
}

function assertWorkflowAbortSignal(context: ExecutionContext): void {
  assertWorkflowAdmissionSignal(context.signal);
}

async function reconcileAdmissionRefusal(context: ExecutionContext): Promise<void> {
  assertWorkflowAbortSignal(context);
  const control = await context.deps.store.readControl(context.runId);
  if (control === 'pause_requested') throw new WorkflowControlBoundary('paused');
  if (control === 'cancel_requested' && !context.inCancelCleanup) throw new WorkflowControlBoundary('cancelled');
}

/** The final outcome selects current failures, not every completed result. */
async function hasCurrentWorkflowFailure(context: ExecutionContext): Promise<boolean> {
  if (await context.deps.store.hasRecordedFailure?.() === false) return false;
  const failed = await context.deps.store.listByLifecycle({ runId: context.runId, lifecycles: ['failed'] });
  for (const failure of failed) {
    let row: WorkflowCoordinatorInvocation | undefined = failure;
    let current = true;
    while (row && row.blockId !== '$root') {
      if (row.memberOrdinal === undefined) { current = false; break; }
      const selected = await context.deps.store.readCurrent({ runId: context.runId, blockId: row.blockId,
        scope: row.path.scope, memberOrdinal: row.memberOrdinal, ...(row.parentKey ? { parentKey: row.parentKey } : {}) });
      if (selected?.recordId !== row.recordId) { current = false; break; }
      row = row.parentKey ? await context.deps.store.read(row.parentKey) : undefined;
    }
    if (current) return true;
  }
  return false;
}

const CAPACITY_OCCUPYING_LIFECYCLES = [
  'admitting', 'running', 'waiting_for_approval', 'needs_attention', 'cancel_requested', 'waiting_for_review', 'outcome_uncertain',
] as const satisfies readonly WorkflowInvocationLifecycleV1[];

async function orderPipelinesForRecovery<T extends Readonly<{ memberOrdinal: string }>>(
  pipelines: readonly T[],
  context: ExecutionContext,
  parentKey: string,
  frame: Frame,
  collectFailures: boolean,
): Promise<readonly T[]> {
  const members = await context.deps.store.listCurrentMembers(parentKey);
  const current = new Map(members.map((member) => [member.memberOrdinal, member]));
  if (collectFailures && members.some((member) => member.lifecycle === 'failed')) frame.collectedFailures = true;
  return pipelines
    .map((pipeline, sourceIndex) => ({
      pipeline,
      sourceIndex,
      lifecycle: current.get(pipeline.memberOrdinal)?.lifecycle,
    }))
    .filter(({ lifecycle }) => lifecycle !== 'completed' && lifecycle !== 'skipped' && !(collectFailures && lifecycle === 'failed'))
    .sort((left, right) => {
      const occupied = (lifecycle: WorkflowInvocationLifecycleV1 | undefined) => lifecycle !== undefined
        && (CAPACITY_OCCUPYING_LIFECYCLES.some((candidate) => candidate === lifecycle) || lifecycle === 'failed');
      return Number(occupied(right.lifecycle)) - Number(occupied(left.lifecycle)) || left.sourceIndex - right.sourceIndex;
    })
    .map(({ pipeline }) => pipeline);
}

/** Both collection strategies advance admission, never a completion watermark.
 * Coalesces concurrent same-wave and in-flight-arriving advances to the highest
 * actually admitted frontier, updating committed state only after CAS succeeds. */
function createMemberFrontier(initial: number, commit: (next: number) => Promise<void>) {
  let committed = initial;
  let flushScheduled = false;
  let inFlight = false;
  let waiters: Array<{ target: number; resolve: () => void; reject: (error: unknown) => void }> = [];

  const flush = async (): Promise<void> => {
    flushScheduled = false;
    if (inFlight) return;
    inFlight = true;
    try {
      while (waiters.length > 0) {
        const batch = waiters;
        waiters = [];
        let highest = committed;
        for (const waiter of batch) {
          if (waiter.target > highest) highest = waiter.target;
        }
        if (highest <= committed) {
          for (const waiter of batch) waiter.resolve();
          continue;
        }
        try {
          await commit(highest);
          committed = highest;
          for (const waiter of batch) waiter.resolve();
        } catch (error) {
          for (const waiter of batch) waiter.reject(error);
        }
      }
    } finally {
      inFlight = false;
      if (waiters.length > 0 && !flushScheduled) {
        flushScheduled = true;
        queueMicrotask(() => { void flush(); });
      }
    }
  };

  return (next: number): Promise<void> => {
    if (next <= committed) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      waiters.push({ target: next, resolve, reject });
      if (!inFlight && !flushScheduled) {
        flushScheduled = true;
        queueMicrotask(() => { void flush(); });
      }
    });
  };
}

async function persistWaitingForCapacity(params: Readonly<{
  owner: Extract<WorkflowBlock, { kind: 'parallel' | 'loop' }>;
  source: WorkflowInvocationFrameV1['source'];
  scope: WorkflowInvocationPath['scope'];
  context: ExecutionContext;
  parentKey: string;
  memberOrdinal: string;
}>): Promise<void> {
  if (params.context.seed && !params.context.seed.shouldExecute({ blockId: params.owner.id, scope: params.scope })) return;
  const current = await params.context.deps.store.readCurrent({
    runId: params.context.runId,
    blockId: params.owner.id,
    scope: params.scope,
    parentKey: params.parentKey,
    memberOrdinal: params.memberOrdinal,
  });
  if (current) return;
  assertWorkflowAbortSignal(params.context);
  // The server's ordinary allocation CAS fences a new visibility marker too;
  // no full Run snapshot pre-read is needed before that transaction.
  const key = workflowInvocationKey({
    runId: params.context.runId,
    blockId: params.owner.id,
    scope: params.scope,
    attempt: 0,
  });
  try { await params.context.deps.store.ensureIntent({
    key,
    recordId: params.context.deps.allocateInvocationRecordId(),
    acceptedAtMs: Date.now(),
    runId: params.context.runId,
    blockId: params.owner.id,
    blockKind: params.owner.kind,
    parentKey: params.parentKey,
    memberOrdinal: params.memberOrdinal,
    path: { blockId: params.owner.id, scope: params.scope },
    attempt: 0,
    lifecycle: 'waiting_for_capacity',
    frame: { ownerBlockId: params.owner.id, source: params.source },
    container: { kind: 'body', nextBlockOrdinal: '0' },
  }); } catch (error) {
    if (await params.context.deps.store.readControl(params.context.runId) === 'running') throw error;
  }
}

async function closeWaitingAfterFailStop(params: Readonly<{
  owner: Extract<WorkflowBlock, { kind: 'parallel' | 'loop' }>;
  scope: WorkflowInvocationPath['scope'];
  context: ExecutionContext;
  parentKey: string;
  memberOrdinal: string;
  reason: string;
}>): Promise<void> {
  const current = await params.context.deps.store.readCurrent({
    runId: params.context.runId,
    blockId: params.owner.id,
    scope: params.scope,
    parentKey: params.parentKey,
    memberOrdinal: params.memberOrdinal,
  });
  if (current?.lifecycle === 'waiting_for_capacity' || current?.lifecycle === 'pending') {
    await params.context.deps.store.commitFact({
      key: current.key,
      lifecycle: 'cancelled',
      reason: params.reason,
    });
  }
}

function structuralFailureLifecycle(
  error: WorkflowLeafFailure | WorkflowInputResolutionError | WorkflowInvocationSettlementFailure | WorkflowControlBoundary,
  settlesCaughtFailures: boolean,
  abort: ReturnType<typeof classifyWorkflowAbort>,
): WorkflowInvocationLifecycleV1 {
  if (abort === 'fail_stop' || abort === 'cancelled') return 'cancelled';
  const state = error instanceof WorkflowInputResolutionError ? 'failed' : error.state;
  if (state === 'cancelled' || state === 'outcome_uncertain') return state;
  // The enclosing catcher can consume a definitive failure without retaining a retry slot for this frame.
  if (state === 'interrupted' && !(settlesCaughtFailures && error instanceof WorkflowLeafFailure && error.collectable)) {
    return 'needs_attention';
  }
  return 'failed';
}

async function executeBodyFrame(params: Readonly<{
  owner: Extract<WorkflowBlock, { kind: 'parallel' | 'loop' }>;
  source: WorkflowInvocationFrameV1['source'];
  blocks: readonly WorkflowBlock[];
  scope: WorkflowInvocationPath['scope'];
  frame: Frame;
  context: ExecutionContext;
  parentKey: string;
  memberOrdinal: string;
  failStopReason?: string;
  onFrameStarted?: (frameKey: string) => Promise<void>;
  afterBlocks?: (frameKey: string) => Promise<void>;
}>): Promise<void> {
  if (params.context.seed && !params.context.seed.shouldExecute({ blockId: params.owner.id, scope: params.scope })) {
    await params.onFrameStarted?.(workflowInvocationKey({ runId: params.context.runId, blockId: params.owner.id, scope: params.scope, attempt: 0 }));
    return;
  }
  const initialKey = workflowInvocationKey({
    runId: params.context.runId,
    blockId: params.owner.id,
    scope: params.scope,
    attempt: 0,
  });
  const existing = await params.context.deps.store.readCurrent({
    runId: params.context.runId,
    blockId: params.owner.id,
    scope: params.scope,
    parentKey: params.parentKey,
    memberOrdinal: params.memberOrdinal,
  });
  const key = existing?.key ?? initialKey;
  params.frame.structuralKey = key;
  params.frame.blocks = params.owner.kind === 'loop' && params.owner.repetition.kind === 'evaluate'
    ? [...params.blocks, params.owner.repetition.evaluator] : params.blocks;
  params.frame.scope = params.scope;
  if (existing) {
    // On reclaim, a sibling closed by this container cannot become the cause
    // of its fail-stop. The branch that caused the stop still replays its failure.
    if (existing.lifecycle === 'cancelled' && params.failStopReason !== undefined
      && existing.reason === params.failStopReason) return;
    const failure = persistedFailure(existing, params.context.automationCause);
    if (failure) throw failure;
  }
  if (existing?.lifecycle === 'completed' && existing.containerResult !== undefined) return;
  // Existing body frames may drain owned input during a reclaimed pause.
  // New frames and pending frames still pass the admission check below.
  assertWorkflowAbortSignal(params.context);
  if (!existing) {
    try {
      await params.context.deps.store.ensureIntent({
        key,
        recordId: params.context.deps.allocateInvocationRecordId(),
        runId: params.context.runId,
        blockId: params.owner.id,
        blockKind: params.owner.kind,
        parentKey: params.parentKey,
        memberOrdinal: params.memberOrdinal,
        path: { blockId: params.owner.id, scope: params.scope },
        attempt: 0,
        acceptedAtMs: Date.now(),
        lifecycle: 'running',
        frame: { ownerBlockId: params.owner.id, source: params.source },
        container: { kind: 'body', nextBlockOrdinal: '0' },
      });
    } catch (error) {
      // A parent CAS can lose to an external pause/cancel after the
      // container-level admission check. Re-read only the canonical control
      // owner; do not retry a new row or reinterpret unrelated failures.
      await reconcileAdmissionRefusal(params.context);
      throw error;
    }
  } else if (existing.lifecycle === 'pending' || existing.lifecycle === 'waiting_for_capacity') {
    assertWorkflowAbortSignal(params.context);
    await params.context.deps.store.commitFact({ key, lifecycle: 'running' });
  }
  if (workflowBodyOwnsConversation(params.owner)) {
    const body = await params.context.deps.store.read(key);
    if (!body) throw new WorkflowRuntimeInterruption();
    params.frame.conversationOwnerKey = body.recordId;
  }
  await params.onFrameStarted?.(key);
  let finalContainer: WorkflowContainerProgressV1 | undefined;
  try {
    const nextBlockOrdinal = existing?.container?.kind === 'body' ? Number(existing.container.nextBlockOrdinal) : 0;
    for (let index = nextBlockOrdinal; index < params.blocks.length; index += 1) {
      await executeSequenceBlock(params.blocks, index, params.scope, params.frame, params.context, key);
      const container: WorkflowContainerProgressV1 = { kind: 'body', nextBlockOrdinal: String(index + 1) };
      if (!params.afterBlocks && index + 1 === params.blocks.length) {
        finalContainer = container;
      } else {
        await params.context.deps.store.commitFact({
          key,
          lifecycle: 'running',
          container,
        });
      }
    }
    await params.afterBlocks?.(key);
  } catch (error) {
    if (error instanceof WorkflowLeafFailure || error instanceof WorkflowInputResolutionError || error instanceof WorkflowInvocationSettlementFailure && error.terminal || (error instanceof WorkflowControlBoundary && error.state === 'cancelled'
      && classifyWorkflowAbort(params.context.signal) !== 'fail_stop')) {
      const abort = classifyWorkflowAbort(params.context.signal);
      await params.context.deps.store.commitFact({
        key,
        lifecycle: structuralFailureLifecycle(error, params.context.settlesCaughtFailures, abort),
        ...(abort === 'fail_stop' ? { reason: failStopCausalReason(params.context.signal) }
          : error instanceof WorkflowLeafFailure || error instanceof WorkflowInvocationSettlementFailure ? { reason: error.code } : {}),
      });
    }
    throw error;
  }
  await params.context.deps.store.commitContainerResult({ key, ...(finalContainer ? { container: finalContainer } : {}) });
}

async function ensureAndCommitContainer(
  block: WorkflowBlock,
  scope: WorkflowInvocationPath['scope'],
  context: ExecutionContext,
  parentKey: string | undefined,
  memberOrdinal: string,
  body: (key: string) => Promise<WorkflowContainerProgressV1 | void>,
  initialContainer?: WorkflowContainerProgressV1,
): Promise<void> {
  const initialKey = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
  const existing = await context.deps.store.readCurrent({ runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) });
  const key = existing?.key ?? initialKey;
  if (existing?.lifecycle === 'completed' && existing.containerResult !== undefined) return;
  if (existing) {
    if (existing.lifecycle !== 'cancel_requested') {
      const failure = persistedFailure(existing, context.automationCause);
      if (failure) throw failure;
    }
    if (existing.lifecycle === 'superseded') {
      throw new WorkflowLeafFailure('interrupted', existing.reason ?? 'retry_not_current');
    }
  }
  // An existing structural frame can contain owned input which an expired
  // pause claim must reconcile. Controls fence only allocation/new admission.
  if (!existing || existing.lifecycle === 'pending' || existing.lifecycle === 'waiting_for_capacity') {
    assertWorkflowAbortSignal(context);
  }
  if (!existing) {
    await context.deps.store.ensureIntent({
      key, recordId: context.deps.allocateInvocationRecordId(), acceptedAtMs: Date.now(), runId: context.runId, blockId: block.id, memberOrdinal, ...(parentKey ? { parentKey } : {}),
      path: { blockId: block.id, scope }, blockKind: block.kind, attempt: 0, lifecycle: 'running', ...(initialContainer ? { container: initialContainer } : {}),
    });
  } else if (existing.lifecycle === 'waiting_for_capacity' || existing.lifecycle === 'pending') {
    await context.deps.store.commitFact({ key, lifecycle: 'running', ...(initialContainer ? { container: initialContainer } : {}) });
  } else if (initialContainer && !existing.container) {
    await context.deps.store.commitFact({ key, lifecycle: 'running', container: initialContainer });
  }
  try {
    const finalContainer = await body(key);
    const advances = canAdvanceCompletedFrontier(block, scope, context, parentKey, memberOrdinal);
    await context.deps.store.commitContainerResult({
      key,
      ...(finalContainer ? { container: finalContainer } : {}),
      ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}),
    });
  } catch (error) {
    if (error instanceof WorkflowFinishNoWorkTermination) {
      await context.deps.store.commitFact({
        key,
        lifecycle: 'skipped',
        reason: error.skippedReason,
        ...(error.summary !== undefined ? { reasonMessage: error.summary } : {}),
      });
      throw error;
    }
    if (error instanceof WorkflowLeafFailure || error instanceof WorkflowInvocationSettlementFailure && error.terminal || (error instanceof WorkflowControlBoundary && error.state === 'cancelled'
      && classifyWorkflowAbort(context.signal) !== 'fail_stop')) {
      const abort = classifyWorkflowAbort(context.signal);
      await context.deps.store.commitFact({
        key,
        lifecycle: structuralFailureLifecycle(error, context.settlesCaughtFailures, abort),
        ...(abort === 'fail_stop' ? { reason: failStopCausalReason(context.signal) }
          : error instanceof WorkflowLeafFailure || error instanceof WorkflowInvocationSettlementFailure ? { reason: error.code } : {}),
      });
    }
    throw error;
  }
}

async function skipWorkflowBlock(
  block: WorkflowBlock,
  scope: WorkflowInvocationPath['scope'],
  context: ExecutionContext,
  parentKey: string | undefined,
  memberOrdinal: string,
  reason: string,
): Promise<void> {
  assertWorkflowAbortSignal(context);
  const key = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
  const advances = canAdvanceCompletedFrontier(block, scope, context, parentKey, memberOrdinal);
  const admitted = await context.deps.store.ensureIntent({
    key, recordId: context.deps.allocateInvocationRecordId(), acceptedAtMs: Date.now(), runId: context.runId,
    blockId: block.id, blockKind: block.kind, memberOrdinal, ...(parentKey ? { parentKey } : {}),
    path: { blockId: block.id, scope }, attempt: 0, lifecycle: 'skipped', reason,
    ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}),
  });
  if (admitted.lifecycle !== 'skipped') {
    await context.deps.store.commitFact({
      key, lifecycle: 'skipped', reason,
      ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}),
    });
  }
}

function needsWorkflowConditionEvaluation(current: WorkflowCoordinatorInvocation | undefined): boolean {
  // A storage interruption can retain a skip's pending intent before its
  // skipped fact. That slot has admitted no execution or container work yet.
  return !current || (current.lifecycle === 'pending' && !current.execution && !current.container);
}

function workflowHandlerFailure(error: unknown): WorkflowLeafFailure | undefined {
  if (error instanceof WorkflowLeafFailure && (error.state === 'failed' || error.collectable)) {
    return new WorkflowLeafFailure('failed', error.code, true, error.resultFailureReason);
  }
  if (error instanceof WorkflowInputResolutionError
    || (error instanceof WorkflowInvocationSettlementFailure && error.terminal)) {
    return new WorkflowLeafFailure('failed', error.code, true);
  }
  return undefined;
}

function isWorkflowCancellationBoundary(error: unknown): boolean {
  return (error instanceof WorkflowLeafFailure && error.state === 'cancelled')
    || (error instanceof WorkflowControlBoundary && error.state === 'cancelled');
}

function createCancelCleanupContext(context: ExecutionContext): ExecutionContext {
  const signal = stopsWorkflowOwnedWork(context.signal) ? undefined : context.signal;
  return {
    ...context,
    signal,
    inCancelCleanup: true,
  };
}

async function executeWorkflowHandlers(params: Readonly<{
  body: () => Promise<void>;
  context: ExecutionContext;
  onFailure?: (failure: WorkflowLeafFailure) => Promise<void>;
  always?: (handlerContext: ExecutionContext) => Promise<void>;
  recover?: boolean;
}>): Promise<boolean> {
  let failure: WorkflowLeafFailure | undefined;
  let terminalControl: unknown;
  let cancelCleanup = false;
  try {
    await params.body();
  } catch (error) {
    failure = workflowHandlerFailure(error);
    if (failure) {
      if (!params.onFailure && !params.always) throw error;
    } else if (isWorkflowCancellationBoundary(error)) {
      if (!params.always || classifyWorkflowAbort(params.context.signal) === 'interrupted') throw error;
      terminalControl = error;
      cancelCleanup = true;
    } else if (error instanceof WorkflowFinishNoWorkTermination) {
      if (!params.always) throw error;
      terminalControl = error;
    } else {
      throw error;
    }
  }
  let recovered = false;
  const settleHandler = async (handler: () => Promise<void>, handlerContext: ExecutionContext) => {
    assertWorkflowAbortSignal(handlerContext);
    try {
      await handler();
      return true;
    } catch (error) {
      const handlerFailure = workflowHandlerFailure(error);
      if (!handlerFailure) throw error;
      if (!failure && terminalControl === undefined) failure = handlerFailure;
      return false;
    }
  };
  if (params.onFailure && failure) {
    try {
      recovered = await settleHandler(() => params.onFailure!(failure!), params.context) && params.recover === true;
      if (recovered) failure = undefined;
    } catch (error) {
      if (!isWorkflowCancellationBoundary(error) || !params.always
        || classifyWorkflowAbort(params.context.signal) === 'interrupted') throw error;
      terminalControl = error;
      cancelCleanup = true;
    }
  }
  if (params.always) {
    const alwaysContext = cancelCleanup ? createCancelCleanupContext(params.context) : params.context;
    await settleHandler(() => params.always!(alwaysContext), alwaysContext);
  }
  if (terminalControl !== undefined) throw terminalControl;
  if (failure) throw failure;
  return recovered;
}

async function executeWorkflowHandlerBlocks(
  blocks: readonly WorkflowBlock[], start: number, end: number, frame: Frame, context: ExecutionContext, parentKey?: string,
): Promise<void> {
  const handlerFrame: Frame = { ...frame, readsPriorOutcomes: true };
  for (let index = start; index < end; index++) {
    await executeSequenceBlock(blocks, index, frame.scope, handlerFrame, context, parentKey);
  }
  if (handlerFrame.collectedFailures) frame.collectedFailures = true;
}

async function executeWorkflowBody(frame: Frame, context: ExecutionContext, body: () => Promise<void>) {
  const { definition } = context;
  const alwaysStart = workflowRootHandlerStartV1(definition, 'alwaysAtEnd');
  await executeWorkflowHandlers({
    body, context,
    ...(definition.onRunFailure?.length ? { onFailure: () =>
      executeWorkflowHandlerBlocks(frame.blocks, workflowRootHandlerStartV1(definition, 'onRunFailure'), alwaysStart, frame, context, frame.structuralKey) } : {}),
    ...(definition.alwaysAtEnd?.length ? { always: (handlerContext) =>
      executeWorkflowHandlerBlocks(frame.blocks, alwaysStart, frame.blocks.length, frame, handlerContext, frame.structuralKey) } : {}),
  });
}

/**
 * Follow the admitted structure and enter only authored cleanup. The same
 * handler executor supplies the occurrence identities and rejoins leaf facts.
 */
async function unwindCancelledWorkflow(frame: Frame, context: ExecutionContext): Promise<string | undefined> {
  let originalFailure: string | undefined;
  let cleanupFailure: string | undefined;
  const runCleanup = async (execute: () => Promise<void>) => {
    try {
      await execute();
    } catch (error) {
      const failure = workflowHandlerFailure(error);
      if (!failure) throw error;
      cleanupFailure ??= failure.code;
    }
  };

  const visit = async (blocks: readonly WorkflowBlock[], start: number, end: number, frame: Frame, context: ExecutionContext) => {
    for (let index = start; index < end; index++) {
      const block = blocks[index]!;
      const row = await context.deps.store.readCurrent({ runId: context.runId, blockId: block.id,
        scope: frame.scope, parentKey: frame.structuralKey, memberOrdinal: String(index) });
      if (!row || row.lifecycle === 'skipped' || row.lifecycle === 'completed') continue;
      if (row.lifecycle === 'failed') originalFailure ??= row.reason ?? 'failed';

      const nested = { ...childFrame(frame), structuralKey: row.key };
      if (block.kind === 'group') {
        nested.blocks = workflowGroupInvocationBlocksV1(block);
        await visit(nested.blocks, 0, block.body.length, nested, context);
        await runCleanup(() => executeWorkflowHandlerBlocks(nested.blocks, block.body.length, nested.blocks.length, nested, context, row.key));
      } else if (block.kind === 'if' && row.container?.kind === 'if') {
        nested.blocks = row.container.selected === 'then' ? block.then : block.otherwise;
        await visit(nested.blocks, 0, nested.blocks.length, nested, context);
      } else if (block.kind === 'parallel' || block.kind === 'loop') {
        const members = await context.deps.store.listCurrentMembers(row.key);
        const loop = row.container?.kind === 'loop' ? row.container : undefined;
        const items = loop?.mode === 'items' && members.length > 0
          ? await resolveSelectedLoopSource(loop.source, frame, context) : undefined;
        for (const member of members) {
          if (member.lifecycle === 'completed' || member.lifecycle === 'skipped') continue;
          const body = await context.deps.store.readByLogicalInvocation(member.id);
          if (!body?.frame || body.container?.kind !== 'body') continue;
          const ordinal = Number(member.memberOrdinal);
          const bodyFrame = childFrame(frame);
          bodyFrame.scope = body.path.scope;
          bodyFrame.structuralKey = body.key;
          if (workflowBodyOwnsConversation(block)) bodyFrame.conversationOwnerKey = body.recordId;
          if (block.kind === 'parallel') {
            bodyFrame.blocks = blocksOf(block.branches[ordinal]!);
          } else {
            const repetition = block.repetition;
            const count = loop?.mode === 'items' ? Number(loop.itemCount) : loop?.mode === 'count' ? Number(loop.count)
              : Number(repetition.kind === 'evaluate' ? repetition.maxIterations : 0);
            bodyFrame.iteration = { index: ordinal, position: ordinal + 1, count, stopReason: null };
            if (Array.isArray(items)) bodyFrame.item = { ...bodyFrame.iteration, value: items[ordinal]! };
            bodyFrame.loop = repetition.kind === 'items'
              ? { blockId: block.id, kind: 'items', execution: repetition.execution, ownerKey: row.key, index: ordinal }
              : { blockId: block.id, kind: repetition.kind, ownerKey: row.key, index: ordinal };
            bodyFrame.blocks = repetition.kind === 'evaluate' ? [...block.body, repetition.evaluator] : block.body;
          }
          await visit(bodyFrame.blocks, 0, bodyFrame.blocks.length, bodyFrame, context);
        }
      } else if (block.kind === 'workflow' && row.container?.kind === 'body') {
        const childRef = context.materializedLeaves.find(leaf => leaf.kind === 'workflow'
          && leaf.sourceKey === context.sourceKey && leaf.blockId === block.id)?.childRef;
        const authoredChild = childRef ? context.frozenChildren[childRef] : undefined;
        const { frameInputs, frameProjectWorkspace } = row.container;
        if (childRef && authoredChild && frameInputs && frameProjectWorkspace?.descriptor) {
          const child = freezeWorkflowLoopLimitsV1(authoredChild, frameInputs);
          if (!child) throw new WorkflowInputResolutionError('invalid_input');
          const childFrame: Frame = { scopeRunId: context.runId, structuralKey: row.key, conversationOwnerKey: row.recordId,
            resultContext: frame.resultContext, blocks: workflowDefinitionInvocationBlocksV1(child),
            scope: [...frame.scope, { kind: 'workflow', blockId: block.id }], collectedFailures: false };
          const childContext: ExecutionContext = { ...context, definition: child, authoredDefinition: authoredChild, inputs: frameInputs,
            sourceKey: childRef, rootOwnerKey: row.recordId, projectWorkspace: { descriptor: frameProjectWorkspace.descriptor,
              ...(frameProjectWorkspace.creationIntent ? { creationIntent: frameProjectWorkspace.creationIntent } : {}) } };
          await visitWorkflow(childFrame, childContext);
        }
      }
      if ('onFailure' in block && block.onFailure?.steps?.length) {
        const handlers = block.onFailure.steps;
        await visit(handlers, 0, handlers.length, { ...stepFailureHandlerFrame(frame, row, handlers), readsPriorOutcomes: true }, context);
      }
    }
  };

  async function visitWorkflow(frame: Frame, context: ExecutionContext) {
    const { definition } = context;
    const failureEnd = definition.blocks.length + (definition.onRunFailure?.length ?? 0);
    await visit(frame.blocks, 0, failureEnd, frame, context);
    await runCleanup(() => executeWorkflowHandlerBlocks(frame.blocks, failureEnd, frame.blocks.length, frame, context, frame.structuralKey));
  }

  await visitWorkflow(frame, context);
  return originalFailure ?? cleanupFailure;
}

function stepFailureHandlerFrame(
  parent: Frame, failed: WorkflowCoordinatorInvocation, blocks: readonly WorkflowBlock[], fallbackCode?: string,
): Frame {
  return { ...childFrame(parent), scope: failed.path.scope, blocks, structuralKey: failed.key,
    stepFailure: { reason: failed.reason ?? fallbackCode, failureCause: failed.failureCause } };
}

async function executeLeafWithFailureHandler(
  block: WorkflowStep | WorkflowActionLeafV1 | WorkflowWaitLeafV1 | WorkflowNestedLeafV1 | WorkflowCodeLeafV1,
  scope: WorkflowInvocationPath['scope'], frame: Frame, context: ExecutionContext,
  parentKey: string | undefined, memberOrdinal: string, body: (bodyContext: ExecutionContext) => Promise<void>,
): Promise<boolean> {
  const handler = block.onFailure;
  const settleInput = async (bodyContext = context) => {
    try {
      await body(bodyContext);
    } catch (error) {
      if (error instanceof WorkflowInputResolutionError && error.code === 'referenced_step_did_not_run') {
        throw await recordUnrunWorkflowReference(block, scope, context, parentKey, memberOrdinal, error);
      }
      if (!context.deps.cannotBeContinued || context.signal?.aborted) throw error;
      if (error instanceof WorkflowLeafFailure) {
        if (error.state !== 'interrupted') throw error;
        throw await recordFailedLeaf(block, scope, context, parentKey, memberOrdinal, { reason: error.code });
      }
      const refusal = parseActionExecuteFailure(error);
      if (!refusal) throw error;
      throw await recordFailedLeaf(block, scope, context, parentKey, memberOrdinal,
        { reason: refusal.errorCode, reasonMessage: refusal.error, failureCause: projectActionFailureCauseV1(error) });
    }
  };
  if (!handler) {
    await settleInput();
    return false;
  }
  const recovered = await executeWorkflowHandlers({
    body: () => settleInput(handler.then === 'continue' ? { ...context, settlesCaughtFailures: true } : context),
    context, recover: handler.then === 'continue',
    onFailure: async (failure) => {
      if (!handler.steps?.length) return;
      const failed = await context.deps.store.readCurrent({ runId: context.runId, blockId: block.id, scope,
        memberOrdinal, ...(parentKey ? { parentKey } : {}) });
      if (!failed) throw new WorkflowRuntimeInterruption();
      const handlerFrame = stepFailureHandlerFrame(frame, failed, handler.steps, failure.code);
      await executeWorkflowHandlerBlocks(handler.steps, 0, handler.steps.length, handlerFrame, context, failed.key);
    },
  });
  if (recovered) frame.collectedFailures = true;
  return recovered;
}

async function recordUnrunWorkflowReference(
  block: WorkflowBlock, scope: WorkflowInvocationPath['scope'], context: ExecutionContext,
  parentKey: string | undefined, memberOrdinal: string, error: WorkflowInputResolutionError,
): Promise<WorkflowLeafFailure> {
  return await recordFailedLeaf(block, scope, context, parentKey, memberOrdinal,
    { reason: error.code, reasonMessage: 'Referenced step did not run.' });
}

/** A reason that the step already has stays: it is the Agent's or the Action's own. */
async function recordFailedLeaf(
  block: WorkflowBlock, scope: WorkflowInvocationPath['scope'], context: ExecutionContext,
  parentKey: string | undefined, memberOrdinal: string, failure: Pick<Parameters<WorkflowCoordinatorStore['commitFact']>[0], 'reasonMessage' | 'failureCause'> & Readonly<{ reason: string }>,
): Promise<WorkflowLeafFailure> {
  const coordinates = { runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) };
  let row = await context.deps.store.readCurrent(coordinates);
  if (!row) {
    assertWorkflowAbortSignal(context);
    row = await context.deps.store.ensureIntent({ ...coordinates,
      key: workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 }),
      recordId: context.deps.allocateInvocationRecordId(), acceptedAtMs: Date.now(),
      blockKind: block.kind, path: { blockId: block.id, scope }, attempt: 0, lifecycle: 'pending' });
  }
  if (!isTerminalWorkflowInvocationLifecycleV1(row.lifecycle)) {
    await context.deps.store.commitFact({ key: row.key, lifecycle: 'failed', ...failure });
  }
  return new WorkflowLeafFailure('failed', failure.reason, true);
}

/** One status predicate and failure progression for every ordered Workflow list. */
async function executeSequenceBlock(
  blocks: readonly WorkflowBlock[],
  index: number,
  scope: WorkflowInvocationPath['scope'],
  frame: Frame,
  context: ExecutionContext,
  parentKey?: string,
): Promise<void> {
  const block = blocks[index]!;
  const path = { blockId: block.id, scope };
  if (context.seed && !context.seed.shouldExecute(path)) {
    assertWorkflowAbortSignal(context);
    return;
  }
  const isSelectedTest = context.seed?.kind === 'test_step' && context.seed.classify(path) === 'selected';
  const coordinate = { runId: context.runId, scope, ...(parentKey ? { parentKey } : {}) };
  const current = await context.deps.store.readCurrent({ ...coordinate, blockId: block.id, memberOrdinal: String(index) });
  if (!isSelectedTest && needsWorkflowConditionEvaluation(current)) {
    const runWhen = block.runWhen ?? 'success';
    // Sequence advancement already proves success/skipped for an ordinary
    // successor: the catch below propagates failure unless the next block is
    // failure-only or always. Only a failure condition needs predecessor content;
    // reopening it for default/always would defeat the persisted frontier.
    if (runWhen === 'failure') {
      const previous = index === 0 ? undefined : await (context.seed?.results ?? context.deps.store).readCurrent({
        ...coordinate, blockId: blocks[index - 1]!.id, memberOrdinal: String(index - 1),
      });
      if (previous?.lifecycle !== 'failed') {
        await skipWorkflowBlock(block, scope, context, parentKey, String(index), 'run_when_false');
        return;
      }
    }
  }
  const nextRunWhen = blocks[index + 1]?.runWhen;
  try {
    await executeBlock(block, scope, frame, context, parentKey, String(index), nextRunWhen === 'always');
  } catch (error) {
    if (error instanceof WorkflowInputResolutionError && error.code === 'referenced_step_did_not_run') {
      throw await recordUnrunWorkflowReference(block, scope, context, parentKey, String(index), error);
    }
    if (!(error instanceof WorkflowLeafFailure && error.collectable) || context.signal?.aborted
      || (nextRunWhen !== 'failure' && nextRunWhen !== 'always')) throw error;
    const failed = await context.deps.store.readCurrent({ ...coordinate, blockId: block.id, memberOrdinal: String(index) });
    if (failed?.lifecycle !== 'failed') throw error;
    // A failure handler can recover; an always block only runs cleanup.
    frame.collectedFailures = true;
    return;
  }

  if (block.runWhen !== 'always' || nextRunWhen === 'always') return;
  // Inspect the current facts for this cleanup sequence, including when reclaim
  // starts at its last block. Earlier failure handlers have their own sequence.
  let firstCleanup = index;
  while (firstCleanup > 0 && blocks[firstCleanup - 1]!.runWhen === 'always') firstCleanup--;
  for (let prior = Math.max(0, firstCleanup - 1); prior < index; prior++) {
    const failed = await context.deps.store.readCurrent({
      ...coordinate, blockId: blocks[prior]!.id, memberOrdinal: String(prior),
    });
    if (failed?.lifecycle === 'failed') {
      throw new WorkflowLeafFailure('failed', failed.reason ?? 'failed', true);
    }
  }
}

async function executeBlock(
  block: WorkflowBlock,
  scope: WorkflowInvocationPath['scope'],
  frame: Frame,
  context: ExecutionContext,
  parentKey: string | undefined,
  memberOrdinal: string,
  alwaysCleanupFollows: boolean,
): Promise<void> {
  const current = await context.deps.store.readCurrent({ runId: context.runId, blockId: block.id, scope, memberOrdinal,
    ...(parentKey ? { parentKey } : {}) });
  if (current?.lifecycle === 'skipped') {
    const skippedReason = WorkflowSkippedReasonV1Schema.safeParse(current.reason);
    if (skippedReason.success) {
      const persistedSummary = typeof current.reasonMessage === 'string' && current.reasonMessage.length > 0
        ? current.reasonMessage
        : undefined;
      throw new WorkflowFinishNoWorkTermination(skippedReason.data, persistedSummary);
    }
    return;
  }
  if (current?.lifecycle === 'completed' && current.containerResult) return;
  const runtime = createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext);
  let deliveredAlertState: WorkflowAlertConditionStateV1 | undefined;
  const isSelectedTest = context.seed?.kind === 'test_step' && context.seed.classify({ blockId: block.id, scope }) === 'selected';
  if (!isSelectedTest && needsWorkflowConditionEvaluation(current) && 'onlyWhen' in block && block.onlyWhen) {
    let matched: boolean;
    if (block.kind === 'action' && block.actionId === NOTIFICATION_NOTIFY_ME_ACTION_ID
      && isWorkflowSeriesCondition(block.onlyWhen)) {
      const condition = block.onlyWhen;
      const observation = await evaluateWorkflowAnomalyCondition(condition, runtime);
      if (context.automationCause?.kind !== 'trigger') {
        matched = observation.evaluation.kind === 'anomaly';
      } else {
        const root = await context.deps.store.read(workflowInvocationKey({ runId: context.runId,
          blockId: '$root', scope: [], attempt: 0 }));
        if (!root) throw new WorkflowInputResolutionError('invalid_condition');
        const decision = decideWorkflowMetricAlertObservation({ ...observation, condition,
          prior: root.alertConditionStates?.[block.id] ?? null, now: Date.now() });
        matched = decision.kind === 'deliver';
        if (decision.kind === 'deliver') deliveredAlertState = decision.state;
        else if (decision.kind !== 'skip') {
          await context.deps.store.commitFact({ key: root.key, lifecycle: root.lifecycle,
            alertConditionStates: { [block.id]: decision.state } });
        }
      }
    } else matched = await evaluateWorkflowCondition(block.onlyWhen, runtime);
    if (block.kind === 'action' && block.actionId === NOTIFICATION_NOTIFY_ME_ACTION_ID) {
      const message = block.input.message;
      if (message?.kind === 'result' && message.path.length === 0) {
        const source = await runtime.producerBinding.resolve(message.producer);
        // Bind the actual evaluated condition to its whole text result, not a sentinel,
        // logical step name, or the last leaf. Completed result rows stay immutable.
        if (source?.blockKind === 'step' && typeof source.result === 'string') {
          // readCurrent selects children under a parent; the accepted root is already
          // loaded under its canonical key, not a child of itself.
          const root = await context.deps.store.read(workflowInvocationKey({ runId: context.runId, blockId: '$root', scope: [], attempt: 0 }));
          if (root) await context.deps.store.commitFact({ key: root.key, lifecycle: root.lifecycle,
            resultProvenance: { [source.recordId]: { notificationCondition: matched ? 'matched' : 'suppressed' } } });
        }
      }
    }
    if (!matched) {
      await skipWorkflowBlock(block, scope, context, parentKey, memberOrdinal, 'condition_false');
      return;
    }
  }
  if (block.kind === 'finish') {
    if (context.seed && !context.seed.shouldExecute({ blockId: block.id, scope })) return;
    if (current?.lifecycle === 'completed') {
      const persistedSummary = typeof current.reasonMessage === 'string' && current.reasonMessage.length > 0
        ? current.reasonMessage
        : undefined;
      throw new WorkflowFinishNoWorkTermination(block.outcome, persistedSummary);
    }
    assertWorkflowAbortSignal(context);
    let summaryText: string | undefined;
    if (block.summary !== undefined) {
      const resolvedSummary = await resolveWorkflowValueReference(block.summary, runtime);
      if (typeof resolvedSummary === 'string' && resolvedSummary.trim().length > 0) {
        summaryText = resolvedSummary.trim();
      }
    }
    const address = { runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) };
    const key = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
    const admitted = await context.deps.store.ensureIntent({
      key,
      recordId: context.deps.allocateInvocationRecordId(),
      acceptedAtMs: Date.now(),
      runId: context.runId,
      blockId: block.id,
      blockKind: 'finish',
      memberOrdinal,
      ...(parentKey ? { parentKey } : {}),
      path: { blockId: block.id, scope },
      attempt: 0,
      lifecycle: 'pending',
    });
    if (admitted.lifecycle !== 'completed') {
      await context.deps.store.commitFact({
        key: admitted.key,
        lifecycle: 'completed',
        reason: block.outcome,
        ...(summaryText !== undefined ? { reasonMessage: summaryText } : {}),
      });
      if (context.deps.onInvocationSettled) {
        const settled = await context.deps.store.readCurrent(address);
        if (settled && settled.lifecycle === 'completed') {
          await context.deps.onInvocationSettled({
            runId: context.runId,
            invocation: settled,
            ...(context.signal ? { signal: context.signal } : {}),
          });
        }
      }
    }
    const persistedSummary = admitted.lifecycle === 'completed'
      && typeof admitted.reasonMessage === 'string' && admitted.reasonMessage.length > 0
      ? admitted.reasonMessage
      : summaryText;
    throw new WorkflowFinishNoWorkTermination(block.outcome, persistedSummary);
  }
  if (block.kind === 'step' || block.kind === 'action' || block.kind === 'code' || block.kind === 'wait' || block.kind === 'workflow') {
    await executeLeafWithFailureHandler(block, scope, frame, context, parentKey, memberOrdinal, async (bodyContext) => {
      if (block.kind === 'wait') await executeWaitBlock(block, scope, frame, bodyContext, parentKey, memberOrdinal);
      else if (block.kind === 'workflow') await executeWorkflowBlock(block, scope, frame, bodyContext, parentKey, memberOrdinal);
      else await executePublishedLeaf(block, scope, frame, bodyContext, parentKey, memberOrdinal);
    });
    if (block.kind === 'action' && deliveredAlertState && current?.lifecycle !== 'completed') {
      const completed = await context.deps.store.readCurrent({ runId: context.runId, blockId: block.id, scope, memberOrdinal,
        ...(parentKey ? { parentKey } : {}) });
      const receipt = NotificationsNotifyMeResultV1Schema.safeParse(completed?.result);
      if (completed?.lifecycle === 'completed' && receipt.success && receipt.data.deliveredChannels > 0) {
        const root = await context.deps.store.read(workflowInvocationKey({ runId: context.runId,
          blockId: '$root', scope: [], attempt: 0 }));
        if (!root) throw new WorkflowInputResolutionError('invalid_condition');
        await context.deps.store.commitFact({ key: root.key, lifecycle: root.lifecycle,
          alertConditionStates: { [block.id]: { ...deliveredAlertState, lastDeliveredAt: Date.now() } } });
      }
    }
    return;
  }
  if (block.kind === 'group') {
    await ensureAndCommitContainer(block, scope, context, parentKey, memberOrdinal, async (key) => {
      const groupFrame: Frame = { ...childFrame(frame), structuralKey: key, scope, blocks: workflowGroupInvocationBlocksV1(block) };
      await executeWorkflowHandlers({ context, body: async () => {
        for (let index = 0; index < block.body.length; index++) {
          await executeSequenceBlock(block.body, index, scope, groupFrame, context, key);
        }
      }, ...(block.always?.length ? { always: (handlerContext) =>
        executeWorkflowHandlerBlocks(groupFrame.blocks, block.body.length, groupFrame.blocks.length, groupFrame, handlerContext, key) } : {}) });
      if (groupFrame.collectedFailures) frame.collectedFailures = true;
    });
    return;
  }
  if (block.kind === 'if') {
    const key = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
    const existing = await context.deps.store.readCurrent({
      runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}),
    });
    const captured = existing?.container ?? context.seed?.readEnclosing({ blockId: block.id, scope });
    const selected = captured?.kind === 'if'
      ? captured.selected
      : await evaluateWorkflowCondition(block.when, runtime) ? 'then' : 'otherwise';
    if (selected === 'otherwise' && block.otherwise.length === 0) {
      await skipWorkflowBlock(block, scope, context, parentKey, memberOrdinal, 'condition_false');
      return;
    }
    await ensureAndCommitContainer(block, scope, context, parentKey, memberOrdinal, async (key) => {
      const selectedBlocks = selected === 'then' ? block.then : block.otherwise;
      const branchFrame = childFrame(frame);
      branchFrame.structuralKey = key;
      branchFrame.blocks = selectedBlocks;
      const row = await context.deps.store.read(key);
      const nextBlockOrdinal = row?.container?.kind === 'if' ? Number(row.container.nextBlockOrdinal) : 0;
      for (let index = nextBlockOrdinal; index < selectedBlocks.length; index += 1) {
        await executeSequenceBlock(selectedBlocks, index, scope, branchFrame, context, key);
        const container: WorkflowContainerProgressV1 = { kind: 'if', selected, nextBlockOrdinal: String(index + 1) };
        if (index + 1 === selectedBlocks.length) return container;
        await context.deps.store.commitFact({
          key,
          lifecycle: 'running',
          container,
        });
      }
      return undefined;
    }, { kind: 'if', selected, nextBlockOrdinal: '0' });
    return;
  }
  if (block.kind === 'parallel') {
    await ensureAndCommitContainer(block, scope, context, parentKey, memberOrdinal, async (containerKey) => {
      const containerRecord = await context.deps.store.read(containerKey);
      if (!containerRecord) throw new WorkflowRuntimeInterruption();
      const failStopReason = `container_fail_stop:${containerRecord.recordId}`;
      const semaphore = new OptionalSemaphore(block.maxConcurrent);
      const failStop = new AbortController();
      const parallelContext = block.failurePolicy === 'fail_stop'
        ? withAbortSignal(context, failStop.signal)
        : { ...context, settlesCaughtFailures: true };
      // Work queued behind the limiter admits after an earlier branch has run.
      const concurrent = block.branches.length > 1 && (block.maxConcurrent === undefined || block.maxConcurrent >= block.branches.length);
      let reviewReads: ActionExecutorContext['reviewEngineAdmissionReads'];
      const readReviewEvidence = () => reviewReads ??= createReviewEngineAdmissionReadsV1(parallelContext.signal);
      const branches = block.branches.map((branch, index) => {
        return {
          branch,
          memberOrdinal: String(index),
          scope: [...scope, { kind: 'branch' as const, blockId: block.id, branchId: branch.id }],
        };
      });
      const advance = createMemberFrontier(containerRecord.container?.kind === 'parallel' ? Number(containerRecord.container.nextBranchOrdinal) : 0,
        async (next) => { await context.deps.store.commitFact({ key: containerKey, lifecycle: 'running',
          container: { kind: 'parallel', nextBranchOrdinal: String(next) } }); });
      const scheduledBranches = await orderPipelinesForRecovery(branches, context, containerKey, frame, block.failurePolicy === 'collect_outcomes');
      const branchSettlements = await Promise.allSettled(scheduledBranches.map(({ branch, scope: branchScope }) => semaphore.run(async () => {
        if (failStop.signal.aborted) {
          await closeWaitingAfterFailStop({ owner: block, scope: branchScope, context,
            parentKey: containerKey, memberOrdinal: String(block.branches.indexOf(branch)), reason: failStopReason });
          throw failStop.signal.reason;
        }
        const branchFrame = childFrame(frame);
        const [leaf] = branch.blocks;
        const branchContext = concurrent && branch.blocks.length === 1 && leaf?.kind === 'action'
          && leaf.actionId === REVIEW_START_ACTION_ID_V1 && !leaf.retry
          ? { ...parallelContext, reviewEngineAdmissionReads: readReviewEvidence }
          : parallelContext;
        try {
          await executeBodyFrame({
            owner: block,
            source: { kind: 'branch', branchId: branch.id },
            blocks: blocksOf(branch),
            scope: branchScope,
            frame: branchFrame,
            context: branchContext,
            parentKey: containerKey,
            memberOrdinal: String(block.branches.indexOf(branch)),
            ...(block.failurePolicy === 'fail_stop' ? { failStopReason } : {}),
            onFrameStarted: async () => await advance(block.branches.indexOf(branch) + 1),
          });
          if (branchFrame.collectedFailures) frame.collectedFailures = true;
        } catch (error) {
          if (!(error instanceof WorkflowLeafFailure && error.collectable)) context.admissionGate.closeUnclaimedReservations(error);
          if (error instanceof WorkflowControlBoundary || error instanceof WorkflowRuntimeInterruption) throw error;
          if (block.failurePolicy === 'fail_stop' || !(error instanceof WorkflowLeafFailure && error.collectable)) {
            if (!failStop.signal.aborted) failStop.abort(new WorkflowFailStopClosure(failStopReason, error));
            throw error;
          }
          frame.collectedFailures = true;
        }
      }, async () => {
        await persistWaitingForCapacity({ owner: block, source: { kind: 'branch', branchId: branch.id }, scope: branchScope, context,
          parentKey: containerKey, memberOrdinal: String(block.branches.indexOf(branch)) });
      // A fail-stop is settled by the branch itself (it closes its waiting record); only the Run's own stop ends a queued turn here.
      }, () => assertWorkflowAbortSignal(context))));
      const rejectedBranch = branchSettlements.find(
        (settlement): settlement is PromiseRejectedResult => settlement.status === 'rejected',
      );
      if (rejectedBranch) {
        const failure: unknown = failStop.signal.reason instanceof WorkflowFailStopClosure
          ? failStop.signal.reason.original
          : failStop.signal.reason ?? rejectedBranch.reason;
        // A definitive branch failure can leave the enclosing sequence to run
        // cleanup. Commit the failed group before its frontier advances.
        if (alwaysCleanupFollows && block.failurePolicy === 'fail_stop'
          && failure instanceof WorkflowLeafFailure && failure.collectable) {
          throw new WorkflowLeafFailure('failed', failure.code, true);
        }
        throw failure;
      }
    }, { kind: 'parallel', nextBranchOrdinal: '0' });
    return;
  }
  await executeLoop(block, scope, frame, context, parentKey, memberOrdinal);
}

function blocksOf(branch: { blocks: readonly WorkflowBlock[] }): readonly WorkflowBlock[] {
  return branch.blocks;
}

async function reserveOwnedNativeInputs(context: ExecutionContext): Promise<void> {
  if (!context.materializedLeaves.some((leaf) => leaf.kind === 'step' && leaf.executionTarget.kind === 'detached_run')) return;
  const store = context.deps.store;
  const candidates = await store.listByLifecycle({ runId: context.runId,
    lifecycles: [...CAPACITY_OCCUPYING_LIFECYCLES, 'outcome_uncertain'] });
  for (const admitted of candidates) {
    if (admitted.lifecycle === 'waiting_for_review') continue;
    if (admitted.execution?.kind !== 'detached_run' && admitted.lifecycle !== 'admitting') continue;
    const readInvocation = store.readInvocationBindingRow;
    if (!readInvocation) throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    const row = await readInvocation(admitted.recordId);
    if (!row) throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    if (row.progress.blockKind !== 'step') continue;
    const current = await store.readCurrent({ runId: context.runId, blockId: admitted.blockId,
      scope: admitted.path.scope, memberOrdinal: row.index.memberOrdinal,
      ...(admitted.parentKey ? { parentKey: admitted.parentKey } : {}) });
    if (current?.recordId !== admitted.recordId) continue;
    const structure = await resolveWorkflowInvocationStructure({ definition: context.definition,
      inputs: context.inputs,
      frozenChildren: context.frozenChildren,
      invocation: row, readInvocation,
      keyOfInvocation: ({ index, progress }) => workflowInvocationKey({ runId: index.runId,
        blockId: progress.invocationPath.blockId, scope: progress.invocationPath.scope, attempt: Number(index.attempt) }),
    });
    if (!structure) throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    const leaf = effectiveLeaf({ ...context, definition: structure.definition, authoredDefinition: structure.definition,
      sourceKey: structure.sourceKey, itemValue: structure.frame.item?.value, inputs: structure.inputs }, structure.step);
    if (!leaf) throw new WorkflowLeafFailure('interrupted', 'target_unavailable');
    if (leaf.executionTarget.kind !== 'detached_run') continue;
    const conversationBinding = resolveWorkflowConversationBinding({
      execution: leaf.selection,
      authoredConversation: leaf.authoredStep.execution?.conversation,
      inheritedOwnerKey: structure.inheritedConversationOwnerRecordId,
      rootOwnerKey: structure.rootConversationOwnerRecordId, targetClass: 'detached_run',
    });
    const key = await resolveConversationAdmissionKey({ conversationBinding, admitted,
      context: { ...context, rootOwnerKey: structure.rootConversationOwnerRecordId },
      producerBinding: createWorkflowProducerBinding({ runId: context.runId, store, frame: structure.frame, inputs: structure.inputs }) });
    if (key) await context.admissionGate.reserve(key, admitted.recordId);
  }
}

async function resolveConversationAdmissionKey(params: Readonly<{
  conversationBinding: WorkflowConversationBinding;
  producerBinding: WorkflowProducerBinding;
  admitted: WorkflowCoordinatorInvocation;
  context: ExecutionContext;
}>): Promise<string | undefined> {
  const { conversationBinding, context } = params;
  if (conversationBinding.kind === 'shared') return workflowConversationAdmissionKey(conversationBinding);
  if (!params.admitted.execution && params.admitted.recovery?.conversation === 'fresh_agent') return undefined;
  const sameRecovery = params.admitted.recovery?.conversation === 'same_conversation';
  if (!params.admitted.execution && conversationBinding.kind !== 'from_step' && !sameRecovery) return undefined;
  const producer = params.admitted.execution ? params.admitted : sameRecovery
    ? await readRetainedConversationAttempt(params.admitted, context.deps.store)
    : conversationBinding.kind === 'from_step' ? await params.producerBinding.resolve(conversationBinding.producer) : undefined;
  const execution = params.admitted.execution ?? producer?.execution;
  if (execution?.kind !== 'detached_run') return undefined;
  // Only exact ancestors may establish a shared owner. Independent native
  // conversations retain their own native key rather than a second shared key.
  const owners = new Set<string>();
  let owner = producer?.parentKey ? await context.deps.store.read(producer.parentKey)
    : await context.deps.store.readByLogicalInvocation(context.rootOwnerKey);
  while (owner && !owners.has(owner.recordId)) {
    owners.add(owner.recordId);
    const pointer = owner?.sharedConversationInvocationRecordId?.detached_run;
    const shared = pointer ? await context.deps.store.readByLogicalInvocation(pointer) : undefined;
    if (shared?.execution && sameWorkflowConversationTarget(shared.execution, execution)) {
      return workflowConversationAdmissionKey({ kind: 'shared', scopeOwnerKey: owner.recordId, targetClass: 'detached_run' });
    }
    if (owner.recordId === context.rootOwnerKey) break;
    owner = owner.parentKey ? await context.deps.store.read(owner.parentKey)
      : await context.deps.store.readByLogicalInvocation(context.rootOwnerKey);
  }
  return `retained:${execution.runId}`;
}

async function readRetainedConversationAttempt(row: WorkflowCoordinatorInvocation, store: WorkflowCoordinatorStore) {
  const invocation = await store.readInvocationBindingRow(row.recordId);
  if (!invocation) return undefined;
  const retained = await resolveWorkflowRetainedConversationAttemptV1({ invocation, readInvocation: store.readInvocationBindingRow });
  return retained ? await store.readByLogicalInvocation(retained.index.id) : undefined;
}

async function awaitReviewedInvocation(row: WorkflowCoordinatorInvocation, context: ExecutionContext) {
  try { return await context.holds.wait(row, context.signal); }
  catch (error) {
    if (error instanceof WorkflowControlBoundary && error.state === 'cancelled') {
      await context.deps.store.commitFact({ key: row.key, lifecycle: 'cancelled',
        ...(classifyWorkflowAbort(context.signal) === 'fail_stop' ? { reason: failStopCausalReason(context.signal) } : {}) });
    }
    throw error;
  }
}

async function enterReview(
  fact: Parameters<WorkflowCoordinatorStore['commitFact']>[0],
  context: ExecutionContext,
  onCommitted?: () => void,
) {
  const row = await context.deps.store.commitFact({ ...fact, lifecycle: 'waiting_for_review' });
  onCommitted?.();
  await context.deps.onReviewEntered?.({ runId: context.runId, invocation: row });
  return row;
}

async function executeWaitBlock(
  leaf: WorkflowWaitLeafV1, scope: WorkflowInvocationPath['scope'], frame: Frame,
  context: ExecutionContext, parentKey: string | undefined, memberOrdinal: string,
): Promise<void> {
  let row = await context.deps.store.readCurrent({ runId: context.runId, blockId: leaf.id, scope, memberOrdinal,
    ...(parentKey ? { parentKey } : {}) });
  if (row?.lifecycle === 'waiting_for_review') {
    row = await awaitReviewedInvocation(row, context);
    if (holdReadiness(row) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
  }
  if (!row) {
    assertWorkflowAbortSignal(context);
    try {
      row = await context.deps.store.ensureIntent({ key: workflowInvocationKey({ runId: context.runId, blockId: leaf.id, scope, attempt: 0 }),
        recordId: context.deps.allocateInvocationRecordId(), runId: context.runId, blockId: leaf.id, blockKind: 'wait',
        path: { blockId: leaf.id, scope }, attempt: 0, memberOrdinal, ...(parentKey ? { parentKey } : {}), acceptedAtMs: Date.now(), lifecycle: 'pending' });
    } catch (error) {
      // S29 refuses new slots after Pause/Stop; surface that control state.
      await reconcileAdmissionRefusal(context);
      throw error;
    }
  }
  if (row.lifecycle === 'pending') {
    const input = leaf.input === undefined ? undefined : await materializeWorkflowStepInput({
      document: leaf.document, references: leaf.input,
      runtime: createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext),
    });
    const wait = projectWorkflowWaitMetadataV1(leaf);
    row = await enterReview({ key: row.key, lifecycle: 'waiting_for_review',
      input: { document: leaf.document, input: input ? [...input.values] : [], ...(input ? { renderedText: input.text } : {}) },
      ...(wait ? { wait } : {}),
      ...(leaf.result ? { resultContract: leaf.result } : {}) }, context);
  }
  if (row.lifecycle === 'waiting_for_review') row = await awaitReviewedInvocation(row, context);
  if (holdReadiness(row) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
  const failure = persistedFailure(row, context.automationCause);
  if (failure) throw failure;
  if (row.lifecycle !== 'completed') throw new WorkflowRuntimeInterruption();
}

async function requireWorkflowWorkspace(
  resolution: WorkflowWorkspaceResolutionV1,
  row: WorkflowCoordinatorInvocation,
  context: ExecutionContext,
): Promise<WorkflowWorkspaceDescriptorV1> {
  if (!resolution.ok) {
    // Workflow frames publish through their container lifecycle owner.
    if (row.blockKind !== 'workflow') {
      await context.deps.store.commitFact({ key: row.key, lifecycle: 'needs_attention', reason: resolution.code });
    }
    throw new WorkflowLeafFailure('interrupted', resolution.code);
  }
  return resolution.workspace;
}

async function resolveLeafWorkspace(
  leaf: Parameters<WorkflowWorkspaceResolver>[0]['step'],
  row: WorkflowCoordinatorInvocation,
  scope: WorkflowInvocationPath['scope'],
  frame: Frame,
  context: ExecutionContext,
  publishProjectWorkspaceWithAdmission?: true,
  ensurePersisted?: () => Promise<WorkflowCoordinatorInvocation>,
): Promise<{ workspace: WorkflowWorkspaceDescriptorV1; publishWithAdmission?: true }> {
  const frozen = context.materializedLeaves.find((candidate) => candidate.sourceKey === context.sourceKey && candidate.blockId === leaf.id);
  if (!frozen) throw new WorkflowLeafFailure('interrupted', 'target_unavailable');
  const resolveIndex = (reference: WorkflowValueReference) => resolveWorkflowValueReference(reference,
    createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext));
  if (context.seed && frozen.authoredWorkspace.kind === 'from_step') {
    const seeded = await createWorkflowProducerBinding({ runId: context.runId, store: context.seed.results, frame, resolveIndex })
      .resolve(frozen.authoredWorkspace.producer);
    if (seeded && context.seed.isSeeded(seeded.recordId)) throw new WorkflowExecutionSeedError('workflow_seed_custody_unavailable');
  }
  const selected = { ...leaf, execution: { ...leaf.execution, workspace: frozen.authoredWorkspace } };
  const resolution = await context.deps.resolveWorkspace({ runId: context.runId, definition: context.definition,
    step: selected, invocation: row, scope,
    producerBinding: createWorkflowProducerBinding({ runId: context.runId, store: context.deps.store, frame, resolveIndex }),
    ...(publishProjectWorkspaceWithAdmission ? { publishProjectWorkspaceWithAdmission } : {}),
    ...(ensurePersisted ? { ensurePersisted } : {}),
    defaultWorkspaceOwner: await context.deps.store.readByLogicalInvocation(context.rootOwnerKey),
    ...(context.projectWorkspace ? { projectWorkspace: context.projectWorkspace } : {}) });
  if (!resolution.ok && ensurePersisted) row = await ensurePersisted();
  const workspace = await requireWorkflowWorkspace(resolution, row, context);
  if (row.blockKind === 'workflow') {
    const current = await context.deps.store.read(row.key);
    if (current?.container?.kind !== 'body') throw new WorkflowRuntimeInterruption();
    await context.deps.store.commitFact({ key: row.key, lifecycle: current.lifecycle,
      container: { ...current.container, frameProjectWorkspace: {
        ...current.container.frameProjectWorkspace, descriptor: workspace,
      } } });
  } else if (!resolution.publishWithAdmission) {
    if (ensurePersisted) row = await ensurePersisted();
    await context.deps.store.commitFact({ key: row.key, lifecycle: row.lifecycle, workspace: { descriptor: workspace } });
  }
  return { workspace, ...(resolution.publishWithAdmission ? { publishWithAdmission: true } : {}) };
}

async function executePublishedLeaf(
  block: WorkflowStep | WorkflowActionLeafV1 | Extract<WorkflowBlock, { kind: 'code' }>, scope: WorkflowInvocationPath['scope'], frame: Frame,
  context: ExecutionContext, parentKey: string | undefined, memberOrdinal: string,
  supplementalInputValues: readonly WorkflowJsonValue[] = [],
): Promise<void> {
  if (context.seed && !context.seed.shouldExecute({ blockId: block.id, scope })) return;
  const address = { runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) };
  const prior = context.deps.onInvocationSettled ? await context.deps.store.readCurrent(address) : undefined;
  const retry = block.retry;
  try {
    for (;;) {
      try {
        if (block.kind === 'step') await executeStepBlock(block, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
        else if (block.kind === 'code') await executeCodeBlock(block, scope, frame, context, parentKey, memberOrdinal);
        else await executeActionBlock(block, scope, frame, context, parentKey, memberOrdinal);
        return;
      } catch (error) {
        if (!retry || retry.maxAttempts === 1 || !(error instanceof WorkflowLeafFailure)) throw error;
        const failed = await context.deps.store.readCurrent(address);
        if (!failed || failed.lifecycle !== 'failed' || failed.attempt >= retry.maxAttempts - 1
          || !isTransientWorkflowFailure(failed)) throw error;
        assertWorkflowAbortSignal(context);
        await context.deps.store.admitReplacement({ kind: 'retry', prior: failed,
          recordId: deriveWorkflowReplacementId(['workflow.retry', context.runId, failed.recordId]) });
      }
    }
  } finally {
    // Existing failed/stopped rows were repaired before frontier traversal.
    const alreadyPublished = prior?.lifecycle === 'failed' || prior?.lifecycle === 'cancelled';
    if (context.deps.onInvocationSettled && (retry || !alreadyPublished)) {
      const settled = await context.deps.store.readCurrent(address);
      if (settled && (!alreadyPublished || settled.recordId !== prior?.recordId)
        && ['completed', 'failed', 'cancelled'].includes(settled.lifecycle)) {
        await context.deps.onInvocationSettled({ runId: context.runId, invocation: settled, ...(context.signal ? { signal: context.signal } : {}) });
      }
    }
  }
}

function isTransientWorkflowFailure(row: WorkflowCoordinatorInvocation): boolean {
  // An approval is settled by its own owner, including a refusal or a failed
  // approved execution. It cannot authorize a replacement.
  if (row.execution?.kind === 'action' && ActionApprovalRequestCreatedResultSchema.safeParse(row.execution.output).success) return false;
  if (row.reason === 'code_step_timeout') return true;
  const { kind } = classifyServerEndpointError({
    code: row.failureCause?.errorCode ?? row.reason,
    status: row.failureCause?.httpStatus,
  }, { allowMessageHeuristics: false });
  return kind === 'network' || kind === 'timeout' || kind === 'server_error';
}

async function executeCodeBlock(
  block: Extract<WorkflowBlock, { kind: 'code' }>, scope: WorkflowInvocationPath['scope'], frame: Frame,
  context: ExecutionContext, parentKey?: string, memberOrdinal = '0',
): Promise<void> {
  const address = { runId: context.runId, blockId: block.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) };
  let admitted = await context.deps.store.readCurrent(address);
  if (admitted?.lifecycle === 'waiting_for_review') {
    admitted = await awaitReviewedInvocation(admitted, context);
    if (holdReadiness(admitted) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
  }
  if (admitted?.lifecycle === 'completed') return;
  const pendingPreSpawnApproval = (admitted?.lifecycle === 'waiting_for_approval' || admitted?.lifecycle === 'needs_attention')
    && admitted.execution?.kind === 'action'
    ? ActionApprovalRequestCreatedResultSchema.safeParse(admitted.execution.output)
    : null;
  if (admitted) {
    const priorFailure = persistedFailure(admitted, context.automationCause);
    if (priorFailure) throw priorFailure;
    // A reclaimed in-flight Code invocation that already launched its worker may
    // have started side effects; settle as outcome_uncertain instead of relaunching.
    // A pre-spawn pending, needs_attention (e.g. workspace unavailable before launch),
    // or waiting_for_approval row with persisted pre-spawn approval never launched a Code worker.
    const launchedWorker = admitted.lifecycle === 'running'
      || (admitted.lifecycle !== 'pending' && admitted.lifecycle !== 'needs_attention' && !pendingPreSpawnApproval?.success);
    if (launchedWorker) {
      await context.deps.store.commitFact({
        key: admitted.key,
        lifecycle: 'outcome_uncertain',
        reason: 'outcome_uncertain',
      });
      throw new WorkflowLeafFailure('outcome_uncertain', 'outcome_uncertain');
    }
  }
  await context.deps.waitForNewWorkAdmission?.(context.signal);
  assertWorkflowAbortSignal(context);
  if (!admitted) {
    const key = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
    admitted = await context.deps.store.ensureIntent({
      key,
      recordId: context.deps.allocateInvocationRecordId(),
      acceptedAtMs: Date.now(),
      runId: context.runId,
      blockId: block.id,
      blockKind: 'code',
      path: { blockId: block.id, scope },
      attempt: 0,
      lifecycle: 'pending',
      ...(parentKey ? { parentKey } : {}),
      memberOrdinal,
    });
    if (admitted.lifecycle === 'completed') return;
    const priorFailure = persistedFailure(admitted, context.automationCause);
    if (priorFailure) throw priorFailure;
  }

  // Resolve the admitted leaf's selected workspace (never falling back to ambient daemon cwd).
  const frozenLeaf = context.materializedLeaves.find(
    (candidate) => candidate.sourceKey === context.sourceKey && candidate.blockId === block.id,
  );
  let workspace: WorkflowWorkspaceDescriptorV1;
  if (frozenLeaf) {
    const resolvedWs = await resolveLeafWorkspace(
      { id: block.id },
      admitted,
      scope,
      frame,
      context,
    );
    workspace = resolvedWs.workspace;
  } else {
    const resolution = await context.deps.resolveWorkspace({
      runId: context.runId,
      definition: context.definition,
      step: { id: block.id },
      invocation: admitted,
      scope,
      producerBinding: createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext).producerBinding,
      defaultWorkspaceOwner: await context.deps.store.readByLogicalInvocation(context.rootOwnerKey),
      ...(context.projectWorkspace ? { projectWorkspace: context.projectWorkspace } : {}),
    });
    workspace = await requireWorkflowWorkspace(resolution, admitted, context);
  }

  // Build requester-scoped Action context with frozen profile and role, and enforce
  // command-class admission/approval/Team-role policy once before spawning authored JS.
  const selectedLeaf = frozenLeaf
    ? resolveWorkflowAcceptedStepSelectionV1(frozenLeaf, frame.item?.value, context.inputs)
    : undefined;
  const approvalProfileId = selectedLeaf?.selection.approvalProfileId;
  const frozenRole = selectedLeaf?.role;

  let actionContext: WorkflowActionApprovalContext | undefined;
  if (context.deps.action) {
    const actionRequestId = createWorkflowActionRequestIdV1({
      runId: context.runId,
      logicalInvocationId: admitted.logicalInvocationRecordId ?? admitted.recordId,
      attempt: admitted.attempt,
    });
    const builtContext = await context.holds.track(() => context.deps.action!.buildContext({
      runId: context.runId,
      invocationRecordId: admitted!.recordId,
      authorization: context.authorization,
      source: context.source, sourceKey: context.sourceKey, frozenChildrenSavedBy: context.frozenChildrenSavedBy,
      workDepth: context.workDepth,
      workspace,
      ...(context.originSessionId ? { originSessionId: context.originSessionId } : {}),
      ...(context.origin ? { origin: context.origin } : {}),
      ...(context.automationCause ? { automationCause: context.automationCause } : {}),
      ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
      ...(frozenLeaf?.approvalProfileSource ? { workflowApprovalProfileSource: frozenLeaf.approvalProfileSource } : {}),
      ...(frozenRole ? { role: frozenRole } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
    }));
    const rawActionContext: WorkflowActionApprovalContext = { ...builtContext, actionRequestId };
    actionContext = context.hasApprovedOperation === false
      ? withWorkflowStepAdmissionWitness(rawActionContext, { kind: 'absent_approved_operation', runId: context.runId })
      : rawActionContext;
    const awaitCodeApproval = async (approvalData: Readonly<{ artifactId: string; actionId?: string }>, requestId: string) => {
      if (!context.deps.action!.observeApproval) {
        await context.deps.store.commitFact({
          key: admitted!.key,
          lifecycle: 'failed',
          reason: 'approval_required',
        });
        throw new WorkflowLeafFailure('failed', 'approval_required', true);
      }
      const observed = await context.holds.track(() => context.deps.action!.observeApproval!({
        artifactId: approvalData.artifactId,
        actionRequestId: requestId,
        actionId: approvalData.actionId ?? 'machines.command.run',
        authorization: context.authorization,
        signal: context.signal ?? new AbortController().signal,
      }));
      assertWorkflowAbortSignal(context);
      if (!observed.ok) {
        await context.deps.store.commitFact({
          key: admitted!.key,
          lifecycle: 'failed',
          reason: observed.errorCode,
          reasonMessage: observed.error,
          ...('failureCause' in observed && observed.failureCause ? { failureCause: observed.failureCause } : {}),
        });
        throw new WorkflowLeafFailure('failed', observed.errorCode, true);
      }
    };
    if (pendingPreSpawnApproval?.success && admitted.execution?.kind === 'action') {
      const pendingApprovalRequestId = admitted.execution.actionRequestId;
      if (admitted.lifecycle !== 'waiting_for_approval') {
        admitted = await context.deps.store.commitFact({
          key: admitted.key,
          lifecycle: 'waiting_for_approval',
          reason: 'approval_required',
        });
      }
      await awaitCodeApproval(pendingPreSpawnApproval.data, pendingApprovalRequestId);
    } else {
      const codeApprovalInput = createWorkflowCodeStepCommandInputV1({ blockId: block.id, runId: context.runId,
        step: workflowBlockReferenceLabel(block), code: block.code });
      const prepared = await context.holds.track(() =>
        context.deps.action!.executor.prepare(
          'machines.command.run',
          codeApprovalInput,
          actionContext!,
          { resolveWorkflowApproval: true },
        ),
      );
      if (prepared.kind === 'settled') {
        if (!prepared.result.ok) {
          await context.deps.store.commitFact({
            key: admitted.key,
            lifecycle: 'failed',
            reason: prepared.result.errorCode,
            reasonMessage: prepared.result.error,
            ...('failureCause' in prepared.result && prepared.result.failureCause
              ? { failureCause: prepared.result.failureCause }
              : {}),
          });
          throw new WorkflowLeafFailure('failed', prepared.result.errorCode, true);
        }
        const approval = ActionApprovalRequestCreatedResultSchema.safeParse(prepared.result.result);
        if (approval.success) {
          const localInputId = `workflow:${createHash('sha256').update(admitted.recordId).digest('hex')}:code`;
          admitted = await context.deps.store.commitFact({
            key: admitted.key,
            lifecycle: 'waiting_for_approval',
            reason: 'approval_required',
            execution: {
              kind: 'action',
              actionId: 'machines.command.run',
              actionRequestId,
              localInputId,
              input: codeApprovalInput,
              output: approval.data,
            },
          });
          await awaitCodeApproval(approval.data, actionRequestId);
        }
      }
    }
  }

  // Populate visible prior completed step/code/action outputs for `steps.<blockId>`,
  // resolving each outer frame's producers in their own owning frame.
  const priorReads: Array<{
    blockId: string;
    result: ReturnType<WorkflowProducerBinding['resolve']>;
  }> = [];
  let cursorFrame: Frame | undefined = frame;
  while (cursorFrame) {
    const frameProducerBinding = createWorkflowProducerBinding({
      runId: context.runId,
      store: context.seed?.results ?? context.deps.store,
      frame: cursorFrame,
    });
    for (const candidate of cursorFrame.blocks) {
      if (candidate.id === block.id) break;
      const result = frameProducerBinding.resolve({ blockId: candidate.id, scope: { kind: 'current' } });
      // Attach a handler now so a later read may reject before its turn below.
      void result.catch(() => undefined);
      priorReads.push({ blockId: candidate.id, result });
    }
    cursorFrame = cursorFrame.parent;
  }
  const stepsContext: Record<string, unknown> = {};
  for (const { blockId, result } of priorReads) {
    if (Object.hasOwn(stepsContext, blockId)) continue;
    const resolvedProducer = await result;
    if (resolvedProducer?.lifecycle === 'completed' && resolvedProducer.result !== undefined) {
      stepsContext[blockId] = resolvedProducer.result;
    }
  }

  const runtime = createResolutionRuntime(context.inputs, frame, context.seed?.results ?? context.deps.store, context.deps.sessionContext);
  const resolvedInputs = await Promise.all(
    block.input.map((ref) => resolveWorkflowValueReference(ref, runtime)),
  );
  // Other steps ask Home through their `admitting` fact. Code goes straight to
  // `running`, so a Pause that came during preparation is read here.
  await reconcileAdmissionRefusal(context);
  const ownedConnection = !context.deps.codeModeConnection && context.deps.action && actionContext
    ? createWorkflowCodeModeConnection({
        executor: context.deps.action.executor,
        context: actionContext,
        ...(context.deps.action.openCodeModeMcpBroker
          ? {
              openMcpBroker: async ({ context: brokerContext, signal, requestApproval }) =>
                await context.deps.action!.openCodeModeMcpBroker!({
                  directory: workspace.directory,
                  context: brokerContext,
                  signal,
                  ...(requestApproval ? { requestApproval } : {}),
                }),
            }
          : {}),
        ...(context.deps.action.observeApproval
          ? {
              observeApproval: async ({ artifactId, actionRequestId: nestedRequestId, actionId, signal }) =>
                await context.holds.track(() => context.deps.action!.observeApproval!({
                  artifactId,
                  actionRequestId: nestedRequestId,
                  actionId,
                  authorization: context.authorization,
                  signal,
                })),
            }
          : {}),
        onApprovalStateChange: async (state) => {
          await context.deps.store.commitFact({
            key: admitted!.key,
            lifecycle: state,
            ...(state === 'waiting_for_approval' ? { reason: 'approval_required' } : {}),
          });
        },
      })
    : undefined;
  const connection: ScriptToolConnection = context.deps.codeModeConnection
    ?? ownedConnection
    ?? UNAVAILABLE_WORKFLOW_CODE_MODE_CONNECTION;
  admitted = await context.deps.store.commitFact({
    key: admitted.key,
    lifecycle: 'running',
    ...(admitted.execution?.kind === 'action'
      ? { execution: { ...admitted.execution, output: { approved: true } } }
      : {}),
  });
  const firstEventValue = frame.resultContext.triggerEventValues?.[0];
  const trigger = firstEventValue === undefined ? null : {
    ...firstEventValue,
    values: block.input.flatMap((reference, index) => reference.kind === 'trigger_event'
      ? [{ event: reference.event, path: reference.path, value: resolvedInputs[index]! }]
      : []),
  };
  const codeResult = await context.holds.track(async () => {
    try {
      return await runWorkflowCodeStep({
        code: block.code,
        connection,
        placement: context.deps.codeModePlacement ?? 'machine',
        ...(context.deps.codeModeWorkspaceSource ? { workspaceSource: context.deps.codeModeWorkspaceSource } : {}),
        cwd: workspace.directory,
        input: resolvedInputs.length === 1 ? resolvedInputs[0] : resolvedInputs,
        steps: stepsContext,
        trigger,
        timeoutMs: block.timeoutMs,
        signal: context.signal,
      });
    } finally {
      try {
        await ownedConnection?.close?.();
      } catch (error) {
        logger.warn('[workflows] Code step broker cleanup failed; preserving step outcome', {
          runId: context.runId,
          blockId: block.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  });
  if (!codeResult.ok) {
    await context.deps.store.commitFact({
      key: admitted.key,
      lifecycle: 'failed',
      reason: codeResult.errorCode,
      reasonMessage: codeResult.error,
      ...(codeResult.failureCause ? { failureCause: codeResult.failureCause } : {}),
    });
    throw new WorkflowLeafFailure('failed', codeResult.errorCode, true);
  }

  // Validate Code output against its declared result contract and honor ordinary review lifecycle.
  let committedOutput: WorkflowJsonValue = codeResult.output as WorkflowJsonValue;
  let validatedOk = true;
  let validationIssues: WorkflowProgressEnvelopeV1['validationIssues'];
  let resultContract: WorkflowResultContract | undefined;
  if (block.output?.kind === 'json') {
    const outputSchema = block.output.schema;
    if (!isWorkflowJsonObject(outputSchema)) {
      await context.deps.store.commitFact({
        key: admitted.key,
        lifecycle: 'failed',
        reason: 'schema_mismatch',
      });
      throw new WorkflowLeafFailure('failed', 'schema_mismatch', true);
    }
    resultContract = { kind: 'json', schema: outputSchema };
    const validated = validateExecutionRunProfileResult(committedOutput, resultContract);
    if (validated.ok) {
      committedOutput = validated.value;
    } else {
      validatedOk = false;
      if ('issues' in validated && validated.issues) {
        validationIssues = [...validated.issues];
      }
    }
  }

  const reviewRequired = classifyWorkflowReviewEntryV1({
    mayEnterReview: true,
    pauseForReview: block.pauseForReview === true,
    isGeneration: false,
    inputCompleted: true,
    observation: { kind: validatedOk ? 'completed' : 'failed' },
  }) === 'waiting_for_review';
  if (!validatedOk && !reviewRequired) {
    await context.deps.store.commitFact({
      key: admitted.key,
      lifecycle: 'failed',
      reason: 'schema_mismatch',
      ...(validationIssues ? { validationIssues } : {}),
    });
    throw new WorkflowLeafFailure('failed', 'schema_mismatch', true);
  }
  if (reviewRequired) {
    admitted = await enterReview({
      key: admitted.key,
      lifecycle: 'waiting_for_review',
      ...(validatedOk
        ? { result: committedOutput, review: { resultSource: { kind: 'execution_input' as const } } }
        : { reason: 'schema_mismatch', ...(validationIssues ? { validationIssues } : {}) }),
      ...(resultContract ? { resultContract } : {}),
    }, context);
    admitted = await awaitReviewedInvocation(admitted, context);
    if (holdReadiness(admitted) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    if (admitted.lifecycle !== 'completed') throw new WorkflowRuntimeInterruption();
    return;
  }

  const advances = canAdvanceCompletedFrontier(block, scope, context, parentKey, memberOrdinal);
  await context.deps.store.commitFact({
    key: admitted.key,
    lifecycle: 'completed',
    result: committedOutput,
    ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}),
  });
}

async function settleRetainedActionObservation(context: ExecutionContext, row: WorkflowCoordinatorInvocation): Promise<void> {
  const execution = row.execution;
  if (execution?.kind !== 'action' || !context.deps.settleActionObservation) return;
  try {
    await context.deps.settleActionObservation(execution, row.result ?? null);
  } catch {
    logger.warn('[workflows] Usage observation delivery failed after retaining the Action result', {
      runId: context.runId, blockId: row.blockId,
    });
  }
}

async function executeActionBlock(
  leaf: WorkflowActionLeafV1, scope: WorkflowInvocationPath['scope'], frame: Frame,
  context: ExecutionContext, parentKey?: string, memberOrdinal = '0',
): Promise<WorkflowJsonValue> {
  let row = await context.deps.store.readCurrent({ runId: context.runId, blockId: leaf.id, scope, memberOrdinal,
    ...(parentKey ? { parentKey } : {}) });
  if (row?.lifecycle === 'waiting_for_review') {
    row = await awaitReviewedInvocation(row, context);
    if (holdReadiness(row) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
  }
  if (row?.lifecycle === 'completed') {
    const result = row.result ?? null;
    return result;
  }
  const heldConsent = row?.lifecycle === 'needs_attention'
    && row.execution?.kind === 'action' && row.execution.actionId === leaf.actionId
    ? readWorkflowProjectSetupConsentHold(row.execution.actionId, row.execution.output) : null;
  const setupConsentHold = heldConsent !== null && row?.reason === heldConsent.code;
  let pendingApproval = row?.execution?.kind === 'action'
    ? ActionApprovalRequestCreatedResultSchema.safeParse(row.execution.output) : null;
  let approvalHold = pendingApproval?.success === true;
  if (row && !setupConsentHold) { const failure = persistedFailure(row, context.automationCause); if (failure) throw failure; }
  const frozen = context.materializedLeaves.find((candidate) => candidate.sourceKey === context.sourceKey
    && candidate.blockId === leaf.id && candidate.kind === 'action');
  const actionId = frozen?.actionId;
  const builtinActionId = ActionIdSchema.safeParse(actionId);
  const contributedAction = parseQualifiedPluginActionId(actionId);
  if (!frozen?.actionContract || actionId !== leaf.actionId
    || (!builtinActionId.success && !contributedAction) || !context.deps.action) {
    throw new WorkflowLeafFailure('interrupted', 'target_unavailable');
  }
  let persisted = Boolean(row);
  const actionIntent = row ?? {
    key: workflowInvocationKey({ runId: context.runId, blockId: leaf.id, scope, attempt: 0 }),
    recordId: context.deps.allocateInvocationRecordId(),
    acceptedAtMs: Date.now(),
    runId: context.runId,
    blockId: leaf.id,
    blockKind: 'action' as const,
    path: { blockId: leaf.id, scope },
    attempt: 0,
    lifecycle: 'pending' as const,
    memberOrdinal,
    ...(parentKey ? { parentKey } : {}),
  };
  if (!row) {
    assertWorkflowAbortSignal(context);
    row = actionIntent;
  }
  const ensurePersisted = async (): Promise<WorkflowCoordinatorInvocation> => {
    if (persisted) return row!;
    assertWorkflowAbortSignal(context);
    try {
      row = await context.deps.store.ensureIntent({ ...actionIntent, blockKind: 'action', lifecycle: 'pending' });
      persisted = true;
      return row;
    } catch (error) {
      // S29 refuses new slots after Pause/Stop; surface that control state.
      await reconcileAdmissionRefusal(context);
      throw error;
    }
  };
  let workspace = row.workspace?.descriptor;
  let workspaceForAdmission: { descriptor: WorkflowWorkspaceDescriptorV1 } | undefined;
  let paidSourceUsage: readonly WorkflowPaidWorkSourceV1[] = [];
  const retainPaidWorkUsage = () => paidSourceUsage.length && row?.execution?.kind === 'action'
    ? { execution: { ...row.execution, output: WorkflowPaidWorkSourceOutputV1Schema.parse({
        paidWorkSourceUsage: [...paidSourceUsage],
      }) } } : {};
  let completed: Awaited<ReturnType<typeof resumeActionCompletionV1>> | undefined;
  const reportedUsage = () => completed?.usage ? { usage: completed.usage } : {};
  const fail = async (code: string, state: 'failed' | 'outcome_uncertain' = 'failed', collectable = false,
    result?: WorkflowJsonValue, failureCause?: NonNullable<WorkflowProgressEnvelopeV1['reason']>['failureCause'], message?: string,
    refusalBeforeEffect?: WorkflowJsonValue) => {
    if (!persisted) await ensurePersisted();
    row = await context.deps.store.commitFact({ key: row!.key, lifecycle: state, reason: code,
      ...(workspaceForAdmission ? { workspace: workspaceForAdmission } : {}),
      ...(refusalBeforeEffect !== undefined && row!.execution?.kind === 'action'
        ? { execution: { ...row!.execution, output: refusalBeforeEffect } } : {}),
      ...retainPaidWorkUsage(), ...reportedUsage(),
      ...(result === undefined ? {} : { result }), ...(failureCause === undefined ? {} : { failureCause }),
      ...(message === undefined ? {} : { reasonMessage: message }) });
    if (paidSourceUsage.length) await settleRetainedActionObservation(context, row);
    // An admitted Action keeps its failed/uncertain leaf for exact invocation recovery,
    // just like an admitted Session step; terminal Run failure forbids retry.
    const parentState = row.execution?.kind === 'action'
      ? persistedFailure(row, context.automationCause)!.state : state;
    throw new WorkflowLeafFailure(parentState, code, collectable);
  };
  let completionState: ActionCompletionStateV1 | undefined = row.execution?.kind === 'action'
    && (row.execution.awaitedRuns || row.execution.awaitedOperations || row.execution.awaitedWorkflows) && row.execution.output !== undefined
    ? { output: row.execution.output, ...(row.execution.awaitedRuns ? { awaitedRuns: row.execution.awaitedRuns } : {}),
      ...(row.execution.awaitedOperations ? { awaitedOperations: row.execution.awaitedOperations } : {}),
      ...(row.execution.awaitedWorkflows ? { awaitedWorkflows: row.execution.awaitedWorkflows } : {}) } : undefined;
  if (row.lifecycle !== 'pending' && !setupConsentHold && !completionState && !approvalHold) {
    if (row.lifecycle === 'admitting' && row.execution?.kind === 'action' && row.execution.actionId === actionId
      && !frozen.actionContract.completion && isWorkflowInlineAccountReadWithoutResult(row.execution)) {
      // Losing the read's result leaves a failed leaf. Resume may offer an
      // explicit retry through the existing control, without replay on reclaim.
      return await fail('action_failed', 'failed', true);
    }
    return await fail('outcome_uncertain', 'outcome_uncertain');
  }
  let captureResult: ((output: WorkflowJsonValue) => WorkflowJsonValue | undefined) | undefined;
  let targetPrepared = false;
  const readTarget = (input: Record<string, WorkflowJsonValue>) => {
    const wrapped = actionId === 'action.invoke' ? PluginContributionIdentityV1Schema.safeParse(input.action) : null;
    return contributedAction ?? (wrapped?.success ? wrapped.data : undefined);
  };
  const readCaptureResult = (id: string) => context.deps.action!.prepareTargetAction
    ? context.holds.track(() => context.deps.action!.prepareTargetAction!(id)).then(prepared => prepared.captureResult)
    : context.deps.action!.prepareResultCapture?.(id);
  if (completionState && row.execution?.kind === 'action') {
    const target = readTarget(row.execution.input);
    captureResult = await readCaptureResult(target ? formatQualifiedPluginActionId(target) : actionId);
    targetPrepared = true;
  }
  let noRunsLaunched = false;
  let refusalBeforeEffect: WorkflowJsonValue | undefined;
  let readOnlyAction = builtinActionId.success && getActionSpec(builtinActionId.data).sideEffectClass === 'read';
  const prepareCompletion = async (invoked: ActionExecuteResult, serverId?: string | null) => {
    const spec = builtinActionId.success ? getActionSpec(builtinActionId.data) : undefined;
    const declaration = frozen.actionContract!.completion ? spec?.completion : undefined;
    if (frozen.actionContract!.completion && !declaration) return await fail('outcome_uncertain', 'outcome_uncertain');
    // The admitted input selects the Home through the same Action declaration
    // used by dispatch; Workflow host context need not repeat that selector.
    const completionServerId = row!.execution?.kind === 'action'
      ? spec?.invocationServerIdForInput?.(row!.execution.input) ?? serverId : serverId;
    if (row!.execution?.kind === 'action') {
      const projection = projectWorkflowPaidWorkResult(row!.execution.actionId, row!.execution.input,
        invoked.ok ? invoked.result : invoked.details);
      if (projection?.billing && context.deps.settleActionObservation) paidSourceUsage = [projection.billing];
      if (projection?.kind === 'failure') {
        const { failure } = projection;
        invoked = invoked.ok ? { ok: false, errorCode: failure.code, error: 'reason' in failure && typeof failure.reason === 'string' ? failure.reason : failure.code, details: failure }
          : { ...invoked, details: projection.publicDetails };
      } else if (projection?.kind === 'result' && invoked.ok) {
        invoked = { ...invoked, result: projection.projected };
      }
    }
    const phase = prepareActionCompletionV1(declaration, invoked, { serverId: completionServerId ?? undefined,
      ...(row!.execution?.kind === 'action' ? { input: row!.execution.input } : {}) });
    if (phase.kind === 'awaiting' && row!.execution?.kind === 'action') {
      completionState = phase.state;
      row = await context.deps.store.commitFact({ key: row!.key, lifecycle: 'running', execution: { ...row!.execution, ...completionState } });
    } else if (phase.kind !== 'awaiting') {
      completed = phase;
      noRunsLaunched = phase.kind === 'failed' && 'noRunsLaunched' in phase && phase.noRunsLaunched === true;
      // A failure that did not start a child can still have attempted the effect.
      // Retain the producer's positive pre-effect refusal with the failed leaf.
      if (noRunsLaunched && !invoked.ok && invoked.effectAttempted === false) {
        refusalBeforeEffect = { ok: false, errorCode: invoked.errorCode, error: invoked.error, effectAttempted: false };
      }
    }
  };
  if (row.lifecycle === 'pending' || setupConsentHold) {
    const needsMetricSeriesRange = Object.values(leaf.input).some(binding =>
      listWorkflowActionFieldReferencesV1(binding).some(reference => reference.kind === 'metric_series_range'));
    const metricSeriesAnchorMs = needsMetricSeriesRange
      ? context.automationCause?.kind === 'trigger' && context.automationCause.triggerKind === 'schedule'
        ? context.automationCause.evidence.scheduledFor
        : (await context.deps.store.read(workflowInvocationKey({ runId: context.runId, blockId: '$root', scope: [], attempt: 0 })))?.acceptedAtMs
      : undefined;
    const runtime = { ...createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext),
      ...(metricSeriesAnchorMs === undefined ? {} : { metricSeriesAnchorMs,
        // The alert that reads this series decides how far back it must reach, exactly as Backtest does.
        metricSeriesSeasonalities: listWorkflowMetricSeriesSeasonalities(workflowDefinitionInvocationBlocksV1(context.authoredDefinition), leaf.id) }) };
    // Only this producer's explicit no-effect consent hold permits re-admission.
    // Preserve the original invocation's input and accepted Machine; no retry
    // attempt, reviewer decision or freshly resolved binding can change them.
    const heldInput = setupConsentHold && row.execution?.kind === 'action' ? row.execution.input : undefined;
    let input: Record<string, WorkflowJsonValue> = { ...(heldInput ?? frozen.actionInput) };
    const schema = frozen.actionContract.inputSchema;
    // A start whose Preset completed the input at admission keeps that input; only what was still open resolves now.
    const completedByPreset = frozen.admittedPresetSecretBindingsV1 !== undefined && Object.hasOwn(leaf.input, 'profileId');
    for (const [field, binding] of Object.entries(heldInput ? {} : leaf.input)) {
      if (completedByPreset && !hasUnresolvedWorkflowValueV1(frozen.actionInput?.[field])) continue;
      try {
        input[field] = await resolveWorkflowActionFieldBinding(binding, runtime, context.originSessionId,
          binding.kind === 'text' ? readWorkflowActionFieldTextEncodingV1(schema, field) : undefined);
      } catch (error) {
        if (!(error instanceof WorkflowInputResolutionError)) throw error;
        const missingValue = (binding.kind === 'trigger_event' || binding.kind === 'input') && error.code === 'missing_reference';
        const missingOptionalResult = binding.kind === 'result' && binding.optional
          && (error.code === 'missing_reference' || error.code === 'referenced_step_did_not_run');
        if (!missingValue && !missingOptionalResult) throw error;
        // An absent whole value is an omitted field; the frozen Action schema owns requiredness.
        delete input[field];
      }
    }
    const projectsAgentSelection = !heldInput && isAgentStartActionV1(actionId);
    const selected = projectsAgentSelection
      ? resolveWorkflowAcceptedStepSelectionV1(frozen, frame.item?.value, context.inputs) : frozen;
    if (projectsAgentSelection) {
      const resolvedBaseline = workspace
        ? { workspace, publishWithAdmission: undefined }
        : await resolveLeafWorkspace(leaf, row, scope, frame, context, !setupConsentHold ? true : undefined, ensurePersisted);
      const baseline = resolvedBaseline.workspace;
      workspace = baseline;
      if (resolvedBaseline.publishWithAdmission) workspaceForAdmission = { descriptor: baseline };
      const authored = readAuthoredActionLeaf(context.authoredDefinition, leaf.id);
      if (!authored) return await fail('target_unavailable');
      const projected = resolveActionAgentStartRequestsV1({ actionId, input,
        context: { executionRunTargetMachineId: baseline.machineId }, baseline,
        effectiveSelection: { selection: selected.selection,
          overrideEngine: workflowActionSelectionOverridesEngineV1(context.authoredDefinition.defaults,
            authored.execution, selected.role !== undefined) } });
      if (!projected.ok) return await fail(projected.errorCode, 'failed', true);
      const effective = StrictJsonValueSchema.safeParse(projected.effectiveInput);
      if (!effective.success || !isWorkflowJsonObject(effective.data)) return await fail('invalid_input', 'failed', true);
      input = effective.data;
    }
    if (!isWorkflowJsonObject(schema)) return await fail('invalid_input', 'failed', true);
    const validation = validateExecutionRunProfileResult(input, { kind: 'json', schema });
    if (!validation.ok) {
      await ensurePersisted();
      await context.deps.store.commitFact({ key: row.key, lifecycle: 'failed', reason: 'invalid_input',
        ...('issues' in validation && validation.issues
          ? { validationIssues: validation.issues.map(({ pointer, message }) => ({ pointer, message })) } : {}) });
      throw new WorkflowLeafFailure('failed', 'invalid_input', true);
    }
    const resolvedWorkspace = workspace ? { workspace, publishWithAdmission: undefined }
      : await resolveLeafWorkspace(leaf, row, scope, frame, context,
        !setupConsentHold ? true : undefined, ensurePersisted);
    const actionWorkspace = resolvedWorkspace.workspace;
    workspace = actionWorkspace;
    if (resolvedWorkspace.publishWithAdmission) workspaceForAdmission = { descriptor: actionWorkspace };
    input = projectWorkflowFiniteActionInputV1({ machineId: actionWorkspace.machineId, actionId, input });
    const target = readTarget(input);
    const localInputId = `workflow:${createHash('sha256').update(row.recordId).digest('hex')}:action`;
    const actionRequestId = createWorkflowActionRequestIdV1({ runId: context.runId,
      logicalInvocationId: row.logicalInvocationRecordId ?? row.recordId, attempt: row.attempt });
    const invocationRecordId = row.recordId;
    const declaration = leaf.canvasDiscussionPublication;
    const canvasDiscussion = declaration && context.source?.kind === 'catalog' && !context.inCancelCleanup
      ? await resolveWorkflowCanvasDiscussionCreation(declaration, runtime.producerBinding, frame) : undefined;
    if (declaration && !canvasDiscussion) return await fail('discussion_workflow_producer_mismatch', 'failed', true);
    const admittedStartDepth = readWorkflowAcceptedActionStartDepthV1({ machineId: actionWorkspace.machineId,
      workspaceTarget: { project: actionWorkspace }, workDepth: context.workDepth }, selected);
    const machineSetupAppBlockIds = actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
      ? projectMachineSetupAcceptedAppBlockIds(input, context.materializedLeaves) : undefined;
    const conversation = leaf.execution?.conversation;
    let actionSessionId: string | undefined;
    if (conversation?.kind === 'from_step') {
      const producer = await runtime.producerBinding.resolve(conversation.producer);
      const execution = producer?.execution;
      if (producer?.lifecycle !== 'completed' || (execution?.kind !== 'session' && execution?.kind !== 'session_ready')) {
        return await fail('target_unavailable');
      }
      actionSessionId = execution.sessionId;
    }
    const recordApprovalHold = async (approval: ActionApprovalRequestCreatedResult) => {
      if (row?.execution?.kind !== 'action') throw new Error('workflow_invocation_fact_conflict');
      row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'waiting_for_approval', reason: 'approval_required',
        execution: { ...row.execution, output: approval } });
      assertWorkflowAbortSignal(context);
    };
    const reviewVerification = await resolveWorkflowReviewVerification(leaf, runtime);
    const boardSourceReceipts: Promise<WorkflowPaidWorkSourceV1 | undefined>[] = [];
    const builtActionContext: WorkflowActionApprovalContext = { ...await context.holds.track(() => context.deps.action!.buildContext({ runId: context.runId, invocationRecordId, authorization: context.authorization,
      source: context.source, sourceKey: context.sourceKey, frozenChildrenSavedBy: context.frozenChildrenSavedBy,
      workDepth: context.workDepth, workspace: actionWorkspace, ...(context.originSessionId ? { originSessionId: context.originSessionId } : {}),
      ...(context.origin ? { origin: context.origin } : {}),
      ...(context.automationCause ? { automationCause: context.automationCause } : {}),
      ...(selected.selection.approvalProfileId === undefined ? {} : { approvalProfileId: selected.selection.approvalProfileId }),
      ...(frozen.approvalProfileSource ? { workflowApprovalProfileSource: frozen.approvalProfileSource } : {}),
      ...(selected.role ? { role: selected.role } : {}),
      ...(selected.inputRoles ? { inputRoles: selected.inputRoles } : {}),
      ...(context.signal ? { signal: context.signal } : {}) })), actionRequestId,
      ...(context.deps.settleActionObservation && actionId === REPORTS_BOARD_DIGEST_ACTION_ID_V1
        ? { retainBoardDigestSourceUsage: (usage: Promise<WorkflowPaidWorkSourceV1 | undefined>) => { boardSourceReceipts.push(usage); } } : {}),
      ...(reviewVerification ? { reviewVerification } : {}),
      ...(actionId === REVIEW_START_ACTION_ID_V1 && context.reviewEngineAdmissionReads
        ? { reviewEngineAdmissionReads: context.reviewEngineAdmissionReads() } : {}),
      ...(selected.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: selected.admittedPresetSecretBindingsV1 } : {}),
      ...(actionSessionId === undefined ? {} : { defaultSessionId: actionSessionId }),
      ...(target ? readWorkflowStepSecretsFact({ source: context.source, authoredDefinition: context.authoredDefinition,
        path: { blockId: leaf.id, scope }, actionId: formatQualifiedPluginActionId(target), input }) : {}),
      ...readWorkflowStepComputerFact({ ...frame.resultContext, input }),
      ...(target ? { workflowActionApprovalHold: {
        actionRequestId,
        onRequested: (artifactId: string) => recordApprovalHold({ kind: 'approval_request_created', actionId: 'action.invoke', artifactId }),
      } } : {}),
      ...(machineSetupAppBlockIds ? { machineSetupAppBlockIds } : {}),
      ...(admittedStartDepth === undefined ? {} : { agentStartWorkDepth: admittedStartDepth,
        ...(selected.role ? { agentStartWorkspaceWrites: selected.role.workspaceWrites } : {}) }) };
    // Review preparation proves the exact invocation even for a named Review without Session bindings.
    if (frozen.sessionAuthorityBindings?.length || (builtinActionId.success && isWorkflowReviewSessionScopeAction(builtinActionId.data))) {
      await ensurePersisted();
    }
    let stepAdmissionWitness: WorkflowStepAdmissionWitness | undefined = context.hasApprovedOperation === false
      ? { kind: 'absent_approved_operation', runId: context.runId }
      : !persisted
        ? { kind: 'unpersisted_prepare', runId: context.runId }
        : undefined;
    let nativeApprovalProjection: Promise<string | undefined> | undefined;
    const nativeActionId = builtinActionId.success ? builtinActionId.data : undefined;
    const approvalAwareContext: WorkflowActionApprovalContext = nativeActionId === undefined ? builtActionContext : {
      ...builtActionContext,
      operationOwnerUpdate: {
        update(update) {
          builtActionContext.operationOwnerUpdate?.update(update);
          const approval = update.progress?.approval;
          if (!nativeApprovalProjection && row?.lifecycle === 'admitting'
            && update.progress?.phase === 'waiting_for_approval'
            && approval?.actionId === nativeActionId) {
            // The Action owner installs the blocking waiter and runs the effect.
            // Retain its exact receipt on this invocation before publishing settlement.
            nativeApprovalProjection = recordApprovalHold(approval).then(() => approval.artifactId).catch(error => {
              logger.warn('[workflows] Native approval hold publication failed', {
                runId: context.runId, invocationRecordId,
                failureCause: projectActionFailureCauseV1(error, nativeActionId),
              });
              return undefined;
            });
          }
        },
      },
    };
    let admittedCanvasDiscussion = false;
    const actionContext: WorkflowActionApprovalContext = withWorkflowStepAdmissionWitness(approvalAwareContext,
      context.hasApprovedOperation === false && !context.deps.resolveActionStepWitness
        ? stepAdmissionWitness! : () => stepAdmissionWitness,
      canvasDiscussion === undefined ? undefined : () => admittedCanvasDiscussion
        ? { machineId: actionWorkspace.machineId, creation: canvasDiscussion } : undefined);
    const cause = context.automationCause;
    if (isSessionAttentionResponseActionId(actionId) && cause?.kind === 'trigger'
      && cause.triggerKind === 'sessionLifecycle' && cause.evidence.event === 'userActionRequired') {
      // Immediate settlement and approval replay use the same bound Session operand.
      const sessionId = resolveSessionIdFromInput(input, actionContext);
      if (sessionId !== null) input = { ...input, sessionId };
    }
    // Qualified plugin Actions consume the same host front door and approval
    // contract as every other contributed Action; workflow custody stays here.
    const action = context.deps.action;
    const prepared = builtinActionId.success && action.prepareStep
      ? await action.prepareStep(builtinActionId.data, input, actionContext, {
        actionRecordId: actionIntent.recordId,
        trackPreparation: prepare => context.holds.track(prepare),
        read: async () => {
          if (!persisted || !row) return undefined;
          const id = workflowActionApprovalIdV1(row.recordId);
          const held = await context.deps.store.readCurrent({ runId: context.runId, blockId: id,
            scope, parentKey: row.key, memberOrdinal: '0' });
          if (held?.recordId !== id || held.lifecycle === 'pending') return undefined;
          return held.lifecycle === 'waiting_for_review' ? await awaitReviewedInvocation(held, context) : held;
        },
        ask: async question => {
          const parent = await ensurePersisted();
          const id = workflowActionApprovalIdV1(parent.recordId);
          const held = await context.deps.store.ensureIntent({
            key: workflowInvocationKey({ runId: context.runId, blockId: id, scope, attempt: 0 }),
            recordId: id, runId: context.runId,
            blockId: id, blockKind: 'wait', path: { blockId: id, scope }, parentKey: parent.key,
            memberOrdinal: '0', attempt: 0, acceptedAtMs: Date.now(), lifecycle: 'pending' });
          const waiting = held.lifecycle === 'pending'
            ? await enterReview({ key: held.key, lifecycle: 'waiting_for_review', result: question }, context) : held;
          return waiting.lifecycle === 'waiting_for_review' ? await awaitReviewedInvocation(waiting, context) : waiting;
        },
      })
      : await context.holds.track(() => builtinActionId.success
        ? action.executor.prepare(builtinActionId.data, input, actionContext)
        : action.executor.prepare('action.invoke', { action: contributedAction, input }, actionContext));
    if (prepared.kind === 'settled' && !prepared.result.ok) {
      const offline = prepared.result.errorCode === 'machine_unavailable'
        || prepared.result.failureCause?.errorCode === 'machine_unavailable';
      return await fail(offline ? 'machine_unavailable' : prepared.result.errorCode, 'failed', true,
        undefined, prepared.result.failureCause,
        offline ? "The target Machine was offline; Retry when it's back."
          : prepared.result.error === prepared.result.errorCode ? undefined : prepared.result.error);
    }
    await context.deps.waitForNewWorkAdmission?.(context.signal);
    assertWorkflowAbortSignal(context);
    // Read the same declaration used by public approval presentation. The live
    // prepared invocation retains its admitted operand; correspondence is display
    // data and must never become a secret-bearing replay input.
    let presentedInput = input;
    let targetDefinition: unknown;
    const targetId = target ? formatQualifiedPluginActionId(target) : actionId;
    if (context.deps.action.prepareTargetAction) {
      const preparedTarget = await context.holds.track(() => context.deps.action!.prepareTargetAction!(targetId, actionContext));
      captureResult = preparedTarget.captureResult;
      targetDefinition = preparedTarget.definition;
    } else {
      captureResult = await context.deps.action.prepareResultCapture?.(targetId);
    }
    targetPrepared = true;
    if (target && (targetDefinition === undefined || targetDefinition === null)) {
      const preparedDescription = await context.holds.track(() => context.deps.action!.executor.prepare('action.spec.get',
        { id: targetId }, actionContext));
      const described = preparedDescription.kind === 'ready'
        ? await context.holds.track(() => preparedDescription.invocation.run()) : preparedDescription.result;
      if (!described.ok) return await fail(described.errorCode, 'failed', true, undefined, described.failureCause);
      targetDefinition = isWorkflowJsonObject(described.result) ? described.result.actionSpec : null;
    }
    if (target) {
      const definition = ActionDefinitionV1Schema.safeParse(targetDefinition);
      if (!definition.success) return await fail('target_unavailable', 'failed', true);
      readOnlyAction = definition.data.sideEffectClass === 'read';
      const projection = projectTargetActionApprovalInput(contributedAction ? input : input.input,
        (definition.data.inputHints?.fields ?? []).filter(field => field.widget === 'secret').map(field => field.path));
      if (!projection || contributedAction && !isWorkflowJsonObject(projection.input)) return await fail('invalid_input', 'failed', true);
      presentedInput = contributedAction && isWorkflowJsonObject(projection.input)
        ? projection.input : { ...input, input: projection.input };
    }
    const execution = { kind: 'action' as const, actionId, actionRequestId, localInputId, input: presentedInput,
      ...(canvasDiscussion ? { canvasDiscussionCreation: canvasDiscussion } : {}) };
    // This CAS is the last asynchronous boundary before the one-shot effect.
    // Failure/lost acknowledgement never authorizes dispatch or replay.
    try {
      if (!persisted) {
        row = await context.deps.store.ensureIntent({
          ...actionIntent,
          blockKind: 'action',
          lifecycle: 'admitting',
          execution,
          ...(workspaceForAdmission ? { workspace: workspaceForAdmission } : {}),
        });
        persisted = true;
      } else {
        row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'admitting', execution,
          ...(workspaceForAdmission ? { workspace: workspaceForAdmission } : {}) });
      }
    }
    catch (error) {
      if (error instanceof WorkflowInputResolutionError && error.code === 'workflow_input_too_large') {
        // The durable owner rejects this exact typed capacity error before the
        // fact transport. Attempted writes, including lost ACKs, stay uncertain.
        return await fail(error.code, 'failed', true);
      }
      // S29 refuses `admitting` after Pause/Stop. Nothing was dispatched, so
      // park on that control state; otherwise a lost ACK stays uncertain.
      await reconcileAdmissionRefusal(context);
      if (!persisted) {
        const loaded = await context.deps.store.readCurrent({
          runId: context.runId, blockId: leaf.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}),
        });
        if (loaded) {
          row = loaded;
          persisted = true;
          return await fail('outcome_uncertain', 'outcome_uncertain');
        }
        throw error;
      }
      return await fail('outcome_uncertain', 'outcome_uncertain');
    }
    await context.deps.waitForNewWorkAdmission?.(context.signal);
    assertWorkflowAbortSignal(context);
    stepAdmissionWitness = (!context.inCancelCleanup && row.lifecycle === 'admitting'
      ? context.deps.resolveActionStepWitness?.({ recordId: row.recordId, context: actionContext })
      : undefined) ?? (context.hasApprovedOperation === false
      ? { kind: 'absent_approved_operation', runId: context.runId } : undefined);
    admittedCanvasDiscussion = canvasDiscussion !== undefined && row.lifecycle === 'admitting';
    const invoked = await context.holds.track(async () => {
      try { return prepared.kind === 'ready' ? await prepared.invocation.run() : prepared.result; }
      catch (error) {
        return parseActionExecuteFailure(error) ?? { ok: false as const, errorCode: 'action_failed', error: 'action_failed',
          failureCause: projectActionFailureCauseV1(error, actionId) };
      } finally {
        admittedCanvasDiscussion = false;
        stepAdmissionWitness = undefined;
      }
    });
    const recordedNativeApprovalId = await nativeApprovalProjection;
    if (boardSourceReceipts.length) {
      paidSourceUsage = (await Promise.all(boardSourceReceipts)).filter(usage => usage !== undefined);
    }
    if (!invoked.ok && invoked.errorCode === 'action_failed') {
      // A failed read cannot leave an unknown mutation. Keep it interrupted so
      // the person can Retry, while writes retain their no-replay uncertainty.
      const failure = prepareActionCompletionV1(undefined, invoked);
      if (readOnlyAction) {
        return await fail('action_failed', 'failed', true,
          failure.kind === 'failed' && 'value' in failure ? failure.value : undefined, invoked.failureCause);
      }
      return await fail('outcome_uncertain', 'outcome_uncertain', false,
        failure.kind === 'failed' && 'value' in failure ? failure.value : undefined, invoked.failureCause);
    }
    if (!invoked.ok && isActionOutcomeUnknownErrorCodeV1(invoked.errorCode)) {
      // Retaining the native diagnosis does not establish whether its effect occurred.
      const failure = prepareActionCompletionV1(undefined, invoked);
      return await fail(invoked.errorCode, 'outcome_uncertain', false,
        failure.kind === 'failed' && 'value' in failure ? failure.value : undefined, invoked.failureCause);
    }
    const consent = readWorkflowProjectSetupConsentHold(actionId, invoked.ok ? invoked.result : invoked);
    if (consent) {
      row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'needs_attention', reason: consent.code,
        execution: { ...execution, output: consent },
        ...(!invoked.ok && invoked.failureCause !== undefined ? { failureCause: invoked.failureCause } : {}) });
      throw new WorkflowLeafFailure('interrupted', consent.code);
    }
    const approval = invoked.ok ? ActionApprovalRequestCreatedResultSchema.safeParse(invoked.result) : null;
    if (approval?.success) {
      // The approval owner owns execution. Retain its exact correspondence before
      // observing settlement; reclaim joins the same receipt and never re-invokes.
      if (approval.data.artifactId !== recordedNativeApprovalId) await recordApprovalHold(approval.data);
      pendingApproval = approval;
      approvalHold = true;
    } else {
      await prepareCompletion(invoked, actionContext.serverId);
    }
  }
  if (approvalHold && pendingApproval?.success && row.execution?.kind === 'action') {
    const target = readTarget(row.execution.input);
    if (!targetPrepared) {
      captureResult = await readCaptureResult(target ? formatQualifiedPluginActionId(target) : actionId);
      targetPrepared = true;
    }
    if (!workspace) return await fail('outcome_uncertain', 'outcome_uncertain');
    const approvalExecution = row.execution;
    const observeApproval = context.deps.action.observeApproval;
    let settlement: Awaited<ReturnType<typeof readWorkflowActionApprovalSettlement>>;
    if (observeApproval) {
      // The exact receipt owner can observe the admitted child even when the
      // public approval view is unavailable to the Run's host.
      const observed = await context.holds.track(() => observeApproval({
        artifactId: pendingApproval.data.artifactId, actionRequestId: approvalExecution.actionRequestId,
        actionId: pendingApproval.data.actionId, authorization: context.authorization,
        ...(target && row?.lifecycle === 'waiting_for_approval' ? { workflowTarget: {
          runId: context.runId, qualifiedActionId: formatQualifiedPluginActionId(target),
        } } : {}),
        signal: context.signal ?? new AbortController().signal,
      }));
      assertWorkflowAbortSignal(context);
      if (!observed.ok && isActionOutcomeUnknownErrorCodeV1(observed.errorCode)) {
        return await fail(observed.errorCode, 'outcome_uncertain', false, undefined, observed.failureCause);
      }
      const phase = prepareActionCompletionV1(undefined, observed);
      if (phase.kind === 'completed') settlement = { kind: 'completed', result: phase.value };
      else if (phase.kind === 'failed') {
        const failure: Extract<ActionCompletionResult, { kind: 'failed' }> = phase;
        settlement = failure.errorCode === 'approval_result_held' ? { kind: 'completed', result: {}, resultHeld: true } : { kind: 'failed', code: failure.errorCode,
          result: failure.value, failureCause: failure.failureCause, message: failure.error };
      } else return await fail('outcome_uncertain', 'outcome_uncertain');
    } else {
      const actionContext: ActionExecutorContext = { surface: 'agent', authority: 'account_automation',
        actionCaller: { kind: 'host' }, ...(context.signal ? { signal: context.signal } : {}) };
      settlement = await context.holds.track(() => readWorkflowActionApprovalSettlement({ runId: context.runId, execution: approvalExecution,
        read: async artifactId => {
          const prepared = await context.deps.action!.executor.prepare('approval.request.get', { artifactId }, actionContext);
          const observed = prepared.kind === 'ready' ? await prepared.invocation.run() : prepared.result;
          return observed.ok ? observed.result : null;
        } }));
    }
    if (!settlement || settlement.kind === 'unresolved') throw new WorkflowControlBoundary('paused', settlement?.code ?? 'approval_unavailable');
    if (settlement.kind === 'outcome_uncertain') {
      return await fail(settlement.code, 'outcome_uncertain', false, undefined, settlement.failureCause);
    }
    if (settlement.kind !== 'completed') {
      if (settlement.kind === 'failed') {
        await trySettleStaleSessionAttentionFailure({
          actionId,
          context,
          row,
          errorCode: settlement.code,
          resultValue: settlement.result,
        });
      }
      return await fail(settlement.code ?? 'action_failed', 'failed', true,
        settlement.kind === 'failed' ? settlement.result : undefined, settlement.kind === 'failed' ? settlement.failureCause : undefined,
        settlement.kind === 'failed' ? settlement.message : undefined);
    }
    const completionContext = frozen.actionContract.completion ? await context.deps.action.buildContext({
      runId: context.runId, invocationRecordId: row.recordId, authorization: context.authorization,
      source: context.source,
      workDepth: context.workDepth, workspace, ...(context.origin ? { origin: context.origin } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
    }) : undefined;
    await prepareCompletion(settlement.resultHeld ? { ok: false, errorCode: 'approval_result_held', error: 'approval_result_held' }
      : { ok: true, result: settlement.result }, completionContext?.serverId);
  }
  // The one-shot call may have returned exact launch ids after this claim was
  // interrupted. Preserve that correspondence before stopping observation.
  if (stopsWorkflowOwnedWork(context.signal) && row.execution?.kind === 'action') {
    if (completed?.kind === 'completed' && (getWorkflowActionOutputKindV1(actionId) !== 'command'
      || WorkflowMachineCommandOutputV1Schema.safeParse(completed.value).success)) {
      row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'cancelled',
        execution: { ...row.execution, output: completed.value }, ...retainPaidWorkUsage(), result: completed.value });
      await settleRetainedActionObservation(context, row);
    } else if (paidSourceUsage.length) {
      // A paid receipt independently proves that the provider accepted work.
      row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'cancelled', ...retainPaidWorkUsage(),
        ...(completed?.kind === 'failed' ? { reason: completed.errorCode,
          ...(completed.value === undefined ? {} : { result: completed.value }),
          ...(completed.failureCause === undefined ? {} : { failureCause: completed.failureCause }) } : {}) });
      await settleRetainedActionObservation(context, row);
    }
  }
  if (completionState) {
    assertWorkflowAbortSignal(context);
    if (!workspace || !builtinActionId.success) return await fail('outcome_uncertain', 'outcome_uncertain');
    const observationWorkspace = workspace;
    const completionActionId = builtinActionId.data;
    const completionExecution = row.execution;
    const workflowObservationContext = completionState.awaitedWorkflows ? await context.deps.action!.buildContext({
      runId: context.runId, invocationRecordId: row.recordId, authorization: context.authorization,
      source: context.source,
      workDepth: context.workDepth, workspace: observationWorkspace, ...(context.origin ? { origin: context.origin } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
    }) : undefined;
    completed = await context.holds.track(() => resumeActionCompletionV1({ actionId: completionActionId,
      completion: frozen.actionContract!.completion, state: completionState,
      ...(completionExecution?.kind === 'action' ? { context: { input: completionExecution.input } } : {}),
      resolveDeclaration: () => getActionSpec(completionActionId).completion,
      ...(context.deps.action!.observeOperation ? { observeOperation: async (operation: ActionCompletionOperation) =>
        await context.deps.action!.observeOperation!(operation, context.signal ? { signal: context.signal } : {}) } : {}),
      ...(context.deps.action!.observeWorkflow && workflowObservationContext ? { observeWorkflow: async (workflow: ActionCompletionWorkflow) =>
        await context.deps.action!.observeWorkflow!(workflow, workflowObservationContext) } : {}),
      observeRun: async (run) => await context.deps.action!.observeRun(run, { workspace: observationWorkspace, ...(context.signal ? { signal: context.signal } : {}) }) }));
  }
  if (!completed) return await fail('outcome_uncertain', 'outcome_uncertain');
  // The command owner confirms cancellation with its exact terminal output.
  // Native launch failures can carry details while their execution remains unknown.
  if (getWorkflowActionOutputKindV1(actionId) === 'command' && completed.kind === 'failed'
    && completed.errorCode === 'command_cancelled' && completed.value !== undefined
    && WorkflowMachineCommandOutputV1Schema.safeParse(completed.value).success
    && classifyWorkflowAbort(context.signal) === 'cancelled' && row.execution?.kind === 'action') {
    await context.deps.store.commitFact({ key: row.key, lifecycle: 'cancelled',
      reason: completed.errorCode, execution: { ...row.execution, output: completed.value }, result: completed.value,
      ...(completed.failureCause === undefined ? {} : { failureCause: completed.failureCause }) });
  }
  assertWorkflowAbortSignal(context);
  const completionConsent = completed.kind === 'failed'
    ? readWorkflowProjectSetupConsentHold(actionId, completed.value) : null;
  if (completionConsent && row.execution?.kind === 'action') {
    row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'needs_attention', reason: completionConsent.code,
      execution: { ...row.execution, output: completed.kind === 'failed' ? completed.value : undefined },
      ...(completed.kind === 'failed' && completed.failureCause !== undefined ? { failureCause: completed.failureCause } : {}) });
    throw new WorkflowLeafFailure('interrupted', completionConsent.code);
  }
  if (completed.kind === 'cancelled') {
    row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'cancelled', reason: completed.errorCode,
      ...retainPaidWorkUsage(), ...reportedUsage(), ...(completed.value === undefined ? {} : { result: completed.value }) });
    if (paidSourceUsage.length) await settleRetainedActionObservation(context, row);
    throw new WorkflowLeafFailure('cancelled', completed.errorCode);
  }
  // The approved effect ran and its private result stayed with the person, so the step completes without one.
  const resultHeld = completed.kind === 'failed' && completed.errorCode === 'approval_result_held';
  if (resultHeld) completed = { kind: 'completed', value: {} };
  if (completed.kind !== 'completed') {
    await trySettleStaleSessionAttentionFailure({
      actionId,
      context,
      row,
      errorCode: completed.errorCode,
      resultValue: completed.kind === 'failed' ? completed.value : undefined,
    });
    // Only the native start owner's explicit non-creation evidence proves failure. Otherwise
    // declaring Actions need persisted correspondence and terminal observation.
    const declaration = builtinActionId.success ? getActionSpec(builtinActionId.data).completion : undefined;
    const collectable = completed.kind === 'failed'
      && (!frozen.actionContract.completion || noRunsLaunched || (completionState !== undefined
        && (completionState.awaitedOperations !== undefined || completionState.awaitedWorkflows !== undefined
          || (declaration?.awaits === 'execution_runs' ? declaration : declaration?.awaits === 'workflow_runs' ? declaration.executionRuns : undefined)
            ?.launched(completionState.output).failed.length === 0)));
    return await fail(completed.errorCode, collectable ? 'failed' : 'outcome_uncertain', collectable,
      completed.kind === 'failed' ? completed.value : undefined, completed.kind === 'failed' ? completed.failureCause : undefined,
      completed.kind === 'failed' ? completed.error : undefined, refusalBeforeEffect);
  }
  const outputSchema = readWorkflowActionOutputSchemaV1(frozen.actionContract);
  if (!isWorkflowJsonObject(outputSchema)) return await fail('schema_mismatch');
  const validated = resultHeld ? { ok: true as const, value: completed.value }
    : validateExecutionRunProfileResult(completed.value, { kind: 'json', schema: outputSchema });
  const capturedOutput = validated.ok && !resultHeld ? captureResult?.(validated.value) : undefined;
  const capturedExecution = {
    ...(capturedOutput !== undefined && row.execution?.kind === 'action'
      ? { execution: { ...row.execution, output: capturedOutput } } : {}),
    ...retainPaidWorkUsage(), ...reportedUsage(),
  };
  const commandOutput = validated.ok && getWorkflowActionOutputKindV1(actionId) === 'command'
    ? WorkflowMachineCommandOutputV1Schema.safeParse(validated.value) : undefined;
  if (commandOutput && !commandOutput.success) {
    // The declared closed command result admitted an unknown-dispatch receipt,
    // not finite output. Retain uncertainty through the existing invocation owner.
    return await fail('action_outcome_unknown', 'outcome_uncertain');
  }
  if (commandOutput?.success) {
    const configuredSuccessExitCodes = (row.execution?.kind === 'action'
      && typeof row.execution.input === 'object'
      && row.execution.input !== null
      && 'successExitCodes' in row.execution.input
      && Array.isArray((row.execution.input as { successExitCodes?: unknown }).successExitCodes))
      ? (row.execution.input as { successExitCodes: readonly number[] }).successExitCodes
      : undefined;
    if (!isAcceptedCommandExitCodeV1(commandOutput.data.exitCode, configuredSuccessExitCodes)) {
      return await fail('command_failed', 'failed', true, commandOutput.data);
    }
  }
  // The Action owner's definitive refusal is data to its other callers; here it settles the step.
  const dispatchedTarget = row.execution?.kind === 'action' ? readTarget(row.execution.input) : undefined;
  const refusal = validated.ok ? readWorkflowActionOutputRefusalV1(
    dispatchedTarget ? formatQualifiedPluginActionId(dispatchedTarget) : actionId, validated.value,
    row.execution?.kind === 'action' ? row.execution.input : undefined) : null;
  if (refusal && validated.ok) {
    return await fail(refusal.code, 'failed', true, validated.value, refusal.failureCause, refusal.message);
  }
  if (validated.ok && actionId === 'session.status.get') {
    await settleWorkflowSessionAttentionStatus({ row, result: validated.value, context });
  }
  const settleRetainedObservation = async (): Promise<void> => {
    if (validated.ok || paidSourceUsage.length > 0) await settleRetainedActionObservation(context, row!);
  };
  const actionResult = validated.ok ? validated.value : null;
  const reviewRequired = classifyWorkflowReviewEntryV1({ mayEnterReview: true, pauseForReview: leaf.pauseForReview === true,
    isGeneration: false, inputCompleted: true, observation: { kind: validated.ok ? 'completed' : 'failed' } }) === 'waiting_for_review';
  if (!validated.ok && !reviewRequired) return await fail('schema_mismatch');
  if (reviewRequired) {
    row = await enterReview({ key: row.key, lifecycle: 'waiting_for_review',
      ...capturedExecution,
      ...(validated.ok ? { result: actionResult, review: { resultSource: { kind: 'execution_input' as const } } }
        : { reason: 'schema_mismatch', ...('issues' in validated && validated.issues ? { validationIssues: [...validated.issues] } : {}) }),
      resultContract: { kind: 'json', schema: outputSchema } }, context);
    await settleRetainedObservation();
    row = await awaitReviewedInvocation(row, context);
    if (holdReadiness(row) === 'generate') throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    if (row.lifecycle !== 'completed') throw new WorkflowRuntimeInterruption();
  } else {
    if (!validated.ok) return await fail('schema_mismatch');
    const advances = canAdvanceCompletedFrontier(leaf, scope, context, parentKey, memberOrdinal);
    row = await context.deps.store.commitFact({ key: row.key, lifecycle: 'completed', result: actionResult, ...capturedExecution,
      ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}) });
    await settleRetainedObservation();
  }
  return row.result ?? actionResult;
}

async function settleWorkflowSessionAttentionStatus(params: Readonly<{
  row: Pick<WorkflowCoordinatorInvocation, 'key'>;
  result: WorkflowJsonValue;
  context: ExecutionContext;
}>): Promise<void> {
  const { automationCause: cause } = params.context;
  const { result } = params;
  if (
    cause?.kind !== 'trigger'
    || cause.triggerKind !== 'sessionLifecycle'
    || cause.evidence.event !== 'userActionRequired'
    || !isWorkflowJsonObject(result)
    || !isWorkflowJsonObject(result.session)
    || result.session.id !== cause.evidence.sourceSessionId
    || result.triggeringPendingRequest !== undefined
  ) {
    return;
  }
  const available = Array.isArray(result.pendingRequests);
  const reason = available ? 'stale' : 'source_unavailable';
  const summary = available ? 'Session attention request already resolved or superseded' : 'Session pending requests are unavailable';
  await params.context.deps.store.commitFact({ key: params.row.key, lifecycle: 'skipped', reason, reasonMessage: summary });
  throw new WorkflowFinishNoWorkTermination(reason, summary);
}

function canAdvanceCompletedFrontier(
  block: WorkflowBlock, scope: WorkflowInvocationPath['scope'], context: ExecutionContext,
  parentKey: string | undefined, memberOrdinal: string,
): boolean {
  // Cleanup still inspects preceding failures, and Discussion results
  // still need their publication before the frontier moves.
  return !parentKey && scope.length === 0 && block.runWhen !== 'always' && !context.deps.onInvocationSettled
    && Number(memberOrdinal) < context.definition.blocks.length;
}

async function trySettleStaleSessionAttentionFailure(params: Readonly<{
  actionId: string;
  context: ExecutionContext;
  row: Pick<WorkflowCoordinatorInvocation, 'key' | 'execution'>;
  errorCode?: string;
  resultValue?: WorkflowJsonValue;
}>): Promise<void> {
  const cause = params.context.automationCause;
  if (
    params.errorCode !== 'permission_request_not_found'
    || !isSessionAttentionResponseActionId(params.actionId)
    || cause?.kind !== 'trigger'
    || cause.triggerKind !== 'sessionLifecycle'
    || cause.evidence.event !== 'userActionRequired'
    || cause.evidence.requestId === undefined
    || params.row.execution?.kind !== 'action'
    || !matchesSessionAttentionTriggerTarget(cause.evidence, params.row.execution.input, {})
  ) {
    return;
  }
  const summary = 'Session attention request already resolved before automation ran';
  await params.context.deps.store.commitFact({
    key: params.row.key,
    lifecycle: 'skipped',
    reason: 'stale',
    reasonMessage: summary,
    ...(params.resultValue !== undefined ? { result: params.resultValue } : {}),
  });
  throw new WorkflowFinishNoWorkTermination('stale', summary);
}

async function executeWorkflowBlock(
  leaf: WorkflowNestedLeafV1, scope: WorkflowInvocationPath['scope'], frame: Frame,
  context: ExecutionContext, parentKey?: string, memberOrdinal = '0',
): Promise<void> {
  const selected = context.materializedLeaves.find((candidate) => candidate.sourceKey === context.sourceKey
    && candidate.blockId === leaf.id && candidate.kind === 'workflow');
  const authoredChild = selected?.childRef ? context.frozenChildren[selected.childRef] : undefined;
  if (!authoredChild || !selected?.childRef) throw new WorkflowLeafFailure('interrupted', 'target_unavailable');
  const current = await context.deps.store.readCurrent({ runId: context.runId, blockId: leaf.id, scope, memberOrdinal,
    ...(parentKey ? { parentKey } : {}) });
  const captured = current?.container ?? context.seed?.readEnclosing({ blockId: leaf.id, scope });
  let childInputs = captured?.kind === 'body' ? captured.frameInputs : undefined;
  if (childInputs === undefined) {
    const suppliedInputs: Record<string, WorkflowJsonValue> = {};
    const runtime = createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext);
    for (const [name, reference] of Object.entries(leaf.input)) suppliedInputs[name] = await resolveWorkflowValueReference(reference, runtime);
    childInputs = bindAutomationWorkflowInputs({ definition: authoredChild, evidence: suppliedInputs });
  }
  // Each inline admission freezes its inputs before child effects. Reclaim
  // derives the same concrete definition from those persisted inputs.
  const child = freezeWorkflowLoopLimitsV1(authoredChild, childInputs);
  if (!child) throw new WorkflowInputResolutionError('invalid_input');
  const childScope = [...scope, { kind: 'workflow' as const, blockId: leaf.id }];
  await ensureAndCommitContainer(leaf, scope, context, parentKey, memberOrdinal, async (key) => {
    const row = await context.deps.store.read(key);
    if (!row) throw new WorkflowRuntimeInterruption();
    if (row.container?.kind === 'body' && row.container.frameInputs === undefined) {
      await context.deps.store.commitFact({ key, lifecycle: 'running', container: { ...row.container, frameInputs: childInputs } });
    }
    const { workspace } = await resolveLeafWorkspace(leaf, row, scope, frame, context);
    const resolvedRow = await context.deps.store.read(key);
    const frameProjectWorkspace = resolvedRow?.container?.kind === 'body'
      ? resolvedRow.container.frameProjectWorkspace : undefined;
    if (!frameProjectWorkspace?.descriptor) throw new WorkflowRuntimeInterruption();
    // A Workflow is a new lexical and conversation root, not another Run.
    const childFrame: Frame = { scopeRunId: context.runId, structuralKey: key, conversationOwnerKey: row.recordId, resultContext: frame.resultContext,
      blocks: workflowDefinitionInvocationBlocksV1(child), scope: childScope, collectedFailures: false };
    const childContext: ExecutionContext = { ...context, definition: child, authoredDefinition: child,
      inputs: childInputs, sourceKey: selected.childRef!, rootOwnerKey: row.recordId,
      projectWorkspace: { descriptor: workspace,
        ...(frameProjectWorkspace.creationIntent ? { creationIntent: frameProjectWorkspace.creationIntent } : {}) } };
    const nextBlockOrdinal = row.container?.kind === 'body' ? Number(row.container.nextBlockOrdinal) : 0;
    let finalContainer: WorkflowContainerProgressV1 | undefined;
    await executeWorkflowBody(childFrame, childContext, async () => {
      for (let index = nextBlockOrdinal; index < child.blocks.length; index++) {
        await executeSequenceBlock(child.blocks, index, childScope, childFrame, childContext, key);
        const container: WorkflowContainerProgressV1 = {
          kind: 'body', nextBlockOrdinal: String(index + 1), frameInputs: childInputs, frameProjectWorkspace,
        };
        if (index + 1 === child.blocks.length) {
          finalContainer = container;
        } else {
          await context.deps.store.commitFact({ key, lifecycle: 'running', container });
        }
      }
    });
    if (childFrame.collectedFailures) frame.collectedFailures = true;
    if (child.finalOutput && (context.seed?.kind !== 'test_step' || context.seed.classify({ blockId: leaf.id, scope }) !== 'enclosing')) await resolveWorkflowValueReference(child.finalOutput,
      createResolutionRuntime(childInputs, childFrame, context.deps.store, context.deps.sessionContext));
    return finalContainer;
  }, current?.container?.kind === 'body'
    ? { ...current.container, frameInputs: childInputs }
    : { kind: 'body', nextBlockOrdinal: '0', frameInputs: childInputs });
}

async function executeStepBlock(
  step: WorkflowStep,
  scope: WorkflowInvocationPath['scope'],
  frame: Frame,
  context: ExecutionContext,
  parentKey?: string,
  memberOrdinal = '0',
  supplementalInputValues: readonly WorkflowJsonValue[] = [],
): Promise<WorkflowJsonValue> {
  // The step's visible number in this frame's definition (a nested workflow numbers its own), the one
  // the editor heading and the Run map show; titles read it, never the persisted sibling slot.
  const stepOrdinal = workflowBlockOrdinalV1(context.definition.blocks, step.id);
  const current = await context.deps.store.readCurrent({ runId: context.runId, blockId: step.id, scope, memberOrdinal, ...(parentKey ? { parentKey } : {}) });
  const candidateKey = workflowInvocationKey({ runId: context.runId, blockId: step.id, scope, attempt: 0 });
  const existing = current;
  const key = existing?.key ?? candidateKey;
  if (existing?.lifecycle === 'waiting_for_review') {
    const resolved = await awaitReviewedInvocation(existing, context);
    if (holdReadiness(resolved) === 'generate') {
      assertWorkflowAbortSignal(context);
      if (!resolved.review?.decision) throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
      const originalMaterialized = resolved.input ? undefined : await materializeWorkflowStepInput({ document: step.document,
        automationCause: context.automationCause,
        references: [...step.input, ...supplementalInputValues.map((value) => ({ kind: 'literal' as const, value }))],
        runtime: createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext) });
      const original: WorkflowAuthoredInputV1 = { document: step.document,
        input: resolved.input ? [...resolved.input.input] : [...originalMaterialized!.values] };
      const input: WorkflowAuthoredInputV1 = { ...original, document: { ...original.document,
        text: `${original.document.text}\n\nGenerate the required result for this step and return it as the exact terminal output. Do not publish a draft during this input. The workflow will continue automatically when the result is valid.` } };
      await context.deps.store.admitReplacement({ kind: 'review', prior: resolved, input,
        recordId: deriveWorkflowReplacementId(['workflow.review.generate', context.runId, resolved.recordId,
          resolved.review.decision.requestedFromContentRevision]) });
    }
    return await executeStepBlock(step, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
  }
  const selectedLeaf = effectiveLeaf({ ...context, itemValue: frame.item?.value }, step);
  if (!selectedLeaf) throw new WorkflowLeafFailure('interrupted', 'target_unavailable');
  if (selectedLeaf.unavailableEngine) throw new WorkflowLeafFailure('failed', selectedLeaf.unavailableEngine.reason);
  const { selection: selectedExecution, executionTarget } = selectedLeaf;
  const conversationBinding = selectedLeaf.participant?.kind === 'session'
    ? { kind: 'existing_session' as const, sessionId: selectedLeaf.participant.session.sessionId,
      machineId: selectedLeaf.participant.machineId }
    : selectedLeaf.participant?.kind === 'model' ? { kind: 'fresh' as const }
    : resolveWorkflowConversationBinding({
    execution: selectedExecution,
    authoredConversation: selectedLeaf.authoredStep.execution?.conversation,
    inheritedOwnerKey: frame.conversationOwnerKey,
    rootOwnerKey: context.rootOwnerKey,
    targetClass: executionTarget.kind,
    });
  if (existing?.lifecycle === 'completed') {
    if (existing.execution && conversationBinding.kind === 'shared') {
      // Replaying a terminal predecessor releases no input. Its serialized,
      // sequence-aware pointer repair must not wait behind a recovered child
      // that cannot be reached until this predecessor has been replayed.
      const previous = existing.recovery?.conversation === 'fresh_agent' && existing.previousAttemptRecordId
        ? await context.deps.store.readByLogicalInvocation(existing.previousAttemptRecordId) : undefined;
      await context.deps.store.commitSharedConversation({
        scopeOwnerKey: conversationBinding.scopeOwnerKey, targetClass: conversationBinding.targetClass,
        invocationRecordId: existing.recordId,
        ...(previous?.execution ? { replacesExecution: previous.execution } : {}),
      });
    }
    const result = existing.result ?? null;
    return result;
  }
  if (existing) {
    const failure = conversationBinding.kind === 'origin_session' && existing.lifecycle === 'cancel_requested'
      ? undefined : persistedFailure(existing, context.automationCause);
    if (failure) throw failure;
    if (existing.lifecycle === 'superseded') {
      throw new WorkflowLeafFailure('interrupted', existing.reason ?? 'retry_not_current');
    }
  }
  const path = { blockId: step.id, scope };
  const valueRuntime = createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext);
  const producerBinding = createWorkflowProducerBinding({ runId: context.runId, store: context.deps.store, frame,
    resolveIndex: reference => resolveWorkflowValueReference(reference, valueRuntime) });
  if (context.seed && conversationBinding.kind === 'from_step') {
    const seeded = await valueRuntime.producerBinding.resolve(conversationBinding.producer);
    if (seeded && context.seed.isSeeded(seeded.recordId)) throw new WorkflowExecutionSeedError('workflow_seed_custody_unavailable');
  }
  const heldBeforeOriginInput = conversationBinding.kind === 'origin_session' && existing?.lifecycle === 'needs_attention'
    && existing.reason === 'held_by_person' && !existing.execution;
  const rejoining = existing !== undefined
    && existing.lifecycle !== 'pending'
    && existing.lifecycle !== 'waiting_for_capacity'
    && !heldBeforeOriginInput;
  const intent = existing ?? {
    key, recordId: context.deps.allocateInvocationRecordId(), acceptedAtMs: Date.now(), runId: context.runId, blockId: step.id, memberOrdinal, ...(parentKey ? { parentKey } : {}),
    path, blockKind: 'step' as const, attempt: 0, lifecycle: 'pending' as const, resultContract: step.result,
  };
  const persistIntent = async (input?: WorkflowAuthoredInputV1) => {
    assertWorkflowAbortSignal(context);
    try {
      return await context.deps.store.ensureIntent({ ...intent, blockKind: 'step', ...(input ? { input } : {}) });
    } catch (error) {
      // Allocation retains the exact parent CAS, including a Pause/Cancel
      // that arrived while the input was being resolved.
      await reconcileAdmissionRefusal(context);
      throw error;
    }
  };
  let admitted: WorkflowCoordinatorInvocation;
  if (rejoining) {
    // `admitting` may represent a lost admission acknowledgement. Without
    // correspondence the executor may only observe the deterministic identity,
    // never release input because a live controller cannot be found.
    if (!existing?.execution && existing?.lifecycle !== 'admitting') {
      throw new WorkflowLeafFailure('interrupted', 'continuation_unavailable');
    }
    admitted = existing;
  } else {
    // Allocation is fenced separately from input release. Preparation stays
    // pending; the adapter's final callback validates the exact parent claim
    // and controls atomically with the admitting fact after all async work.
    admitted = intent;
  }
  const isOriginInput = conversationBinding.kind === 'origin_session';
  const previousAttempt = admitted.previousAttemptRecordId
    ? await context.deps.store.readByLogicalInvocation(admitted.previousAttemptRecordId)
    : undefined;
  const isReviewGeneration = previousAttempt?.review?.decision?.kind === 'generate';
  const recoveryPrevious = admitted.recovery?.conversation === 'same_conversation'
    ? await readRetainedConversationAttempt(admitted, context.deps.store) : previousAttempt;
  const recoveryInput = admitted.recovery?.input;
  const effectiveStep = recoveryInput?.kind === 'replacement'
    ? { ...step, document: recoveryInput.value.document }
    : step;
  // Conversation custody may point to another invocation; original input
  // belongs to this leaf's exact previous attempt, regardless of that choice.
  const persistedInput = admitted.input
    ?? (recoveryInput?.kind === 'original' ? previousAttempt?.input : undefined);
  let replyParent = admitted.discussionReplyTo;
  let input: MaterializedWorkflowStepInput;
  try {
    if (!replyParent && step.discussionReplyTo && context.deps.resolveDiscussionReplyParent) {
      const producer = await producerBinding.resolve(step.discussionReplyTo);
      if (!producer || producer.lifecycle !== 'completed') throw new WorkflowInputResolutionError('missing_reference');
      replyParent = await context.deps.resolveDiscussionReplyParent({ runId: context.runId, invocation: producer });
    }
    const inputRuntime = createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext);
    input = step.inputMode === 'none' ? { text: '', references: [], attachments: [], values: [] } : await materializeWorkflowStepInput({
      automationCause: context.automationCause,
      document: persistedInput?.document ?? effectiveStep.document,
      ...(persistedInput ? { retainedInput: persistedInput } : {}),
      imageReferences: step.imageInputs,
      references: persistedInput
        ? persistedInput.input.map((value) => ({ kind: 'literal' as const, value }))
        : recoveryInput?.kind === 'replacement'
          ? recoveryInput.value.input.map((value) => ({ kind: 'literal' as const, value }))
          : [
              ...step.input,
              ...supplementalInputValues.map((value) => ({ kind: 'literal' as const, value })),
            ],
      // Accepted input already contains the captured Discussion frontier. A
      // reconstructed literal is not an invitation to append today's history.
      runtime: persistedInput ? { ...inputRuntime, resolveDiscussionContext: undefined } : inputRuntime,
      ...(step.pauseForReview && !isReviewGeneration ? { reviewContext: { runId: context.runId,
        invocationRecordId: admitted.recordId, contentRevision: admitted.contentRevision ?? '0' } } : {}),
    });
  } catch (error) {
    // No executor or workspace preparation has run at this point.
    if (!rejoining) {
      admitted = await persistIntent();
      if (error instanceof WorkflowInputResolutionError && error.code === 'workflow_input_too_large') {
        const failed = await context.deps.store.commitFact({ key: admitted.key, lifecycle: 'failed', reason: error.code });
        throw persistedFailure(failed, context.automationCause)!;
      }
    }
    throw error;
  }
  const authoredInput: WorkflowAuthoredInputV1 = {
    document: persistedInput?.document ?? effectiveStep.document,
    input: [...input.values],
    ...(input.imageInputs === undefined ? {} : { imageInputs: [...input.imageInputs] }),
    ...(input.renderedText === undefined ? {} : { renderedText: input.renderedText }),
  };
  // The input is already known before preparation. Seal it in the existing
  // admission write instead of a second fact and root-projection round trip.
  if (!rejoining) admitted = await persistIntent(step.inputMode === 'none' ? undefined : authoredInput);
  const invocation: WorkflowProgressEnvelopeV1 = {
    kind: 'happier.workflow-progress.v1',
    invocationPath: path,
    blockKind: 'step',
    attempt: String(admitted.attempt),
    logicalInvocationRecordId: admitted.logicalInvocationRecordId ?? admitted.recordId,
    resultContract: step.result,
    ...(admitted.execution && !(isOriginInput && !rejoining) ? { execution: admitted.execution } : {}),
    ...(admitted.recovery ? { recovery: admitted.recovery } : {}),
    ...(admitted.previousAttemptRecordId ? { previousAttemptRecordId: admitted.previousAttemptRecordId } : {}),
    ...(admitted.observationDeadline ? { observationDeadline: admitted.observationDeadline } : {}),
  };
  const executionInput: MaterializedWorkflowStepInput = { ...input,
    ...(replyParent ? { discussionReplyTo: replyParent } : {}) };
  let durableExecution = admitted.execution;
  const inputAskRequestId = deriveWorkflowSessionInputAskRequestIdV1({ purpose: 'invocation', runId: context.runId, invocationRecordId: admitted.recordId });
  const isInputAsk = (execution: NonNullable<WorkflowProgressEnvelopeV1['execution']>) => execution.kind === 'action'
    && execution.actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && execution.actionRequestId === inputAskRequestId;
  const onOriginInputOffered: Parameters<WorkflowStepExecutor>[0]['onOriginInputOffered'] = isOriginInput ? async (correspondence, renderedText) => {
      if (correspondence.sessionId !== context.originSessionId
        || (durableExecution && !isInputAsk(durableExecution) && !sameStrictJsonValue(durableExecution, correspondence))) {
        throw new Error('workflow_invocation_fact_conflict');
      }
      assertWorkflowAbortSignal(context);
      try {
        admitted = await context.deps.store.commitFact({ key, lifecycle: 'admitting', execution: correspondence,
          input: { ...authoredInput, renderedText }, resultContract: step.result,
          ...(replyParent ? { discussionReplyTo: replyParent } : {}) });
        durableExecution = correspondence;
      } catch (error) {
        await reconcileAdmissionRefusal(context);
        throw error;
      }
    } : undefined;
  if ((step.inputMode !== 'none' && !admitted.input) || (replyParent && !admitted.discussionReplyTo)) {
    admitted = await context.deps.store.commitFact({
      key,
      lifecycle: admitted.lifecycle,
      ...(step.inputMode !== 'none' && !admitted.input ? { input: authoredInput } : {}),
      ...(replyParent ? { discussionReplyTo: replyParent } : {}),
    });
  }
  const admissionKey = await resolveConversationAdmissionKey({ conversationBinding, producerBinding, admitted, context });
  const releaseAdmission = admissionKey === undefined
    ? (_failure?: { error: unknown }) => undefined : await context.admissionGate.acquire(admissionKey, admitted.recordId);
  let nativeTerminalCommitted = false;
  let admissionFailure: { error: unknown } | undefined;
  try {
    if (admitted.execution && admitted.execution.kind !== 'action' && conversationBinding.kind === 'shared') {
      await context.deps.store.commitSharedConversation({
        scopeOwnerKey: conversationBinding.scopeOwnerKey,
        targetClass: conversationBinding.targetClass,
        invocationRecordId: admitted.recordId,
        ...(admitted.recovery?.conversation === 'fresh_agent' && recoveryPrevious?.execution
          ? { replacesExecution: recoveryPrevious.execution } : {}),
      });
    }
    let preparedStep: Awaited<ReturnType<WorkflowStepPreparer>> | undefined;
    if (!admitted.execution || (isOriginInput && !rejoining)) {
      if (!rejoining) await context.deps.waitForNewWorkAdmission?.(context.signal);
      if (!rejoining) assertWorkflowAbortSignal(context);
      preparedStep = await context.deps.prepareStep?.({
        runId: context.runId,
        source: context.source,
        step: effectiveStep,
        ...(selectedLeaf.role ? { role: selectedLeaf.role } : {}),
        ...(selectedLeaf.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: selectedLeaf.admittedPresetSecretBindingsV1 } : {}),
        ...(selectedLeaf.initialTriggers?.length ? { initialTriggers: selectedLeaf.initialTriggers } : {}),
        ...(stepOrdinal === null ? {} : { stepOrdinal }),
        invocation,
        invocationRecordId: admitted.recordId,
        producerBinding,
        conversationBinding,
        ...(context.originSessionId ? { originSessionId: context.originSessionId } : {}),
        ...(context.origin ? { origin: context.origin } : {}),
        ...(onOriginInputOffered ? { onOriginInputOffered } : {}),
        ...(recoveryPrevious?.execution ? { recoveryPreviousExecution: recoveryPrevious.execution } : {}),
        ...(recoveryPrevious?.workspace?.descriptor
          ? { recoveryPreviousWorkspace: recoveryPrevious.workspace.descriptor }
          : {}),
        execution: selectedExecution,
        ...(selectedLeaf.participant ? { participant: selectedLeaf.participant } : {}),
        executionTarget,
        authorization: context.authorization,
        ...(frame.item ? { item: frame.item } : {}),
        ...(frame.iteration ? { iteration: frame.iteration } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      }).catch(async (error: unknown) => {
        if (context.signal?.aborted || error instanceof WorkflowControlBoundary || error instanceof WorkflowRuntimeInterruption
          || classifyServerEndpointError(error, { allowMessageHeuristics: false }).retryable
          || parseActionExecuteFailure(error)) throw error;
        // Preparation precedes native dispatch. An unexpected local failure has
        // no effect to reconcile, and rejoining the same accepted input repeats it.
        const failed = await context.deps.store.commitFact({
          key,
          lifecycle: 'failed',
          reason: WORKFLOW_STEP_PREPARATION_FAILED,
          failureCause: projectActionFailureCauseV1(error, 'workflow.step.prepare'),
        });
        nativeTerminalCommitted = true;
        throw persistedFailure(failed, context.automationCause)!;
      });
      if (!rejoining) assertWorkflowAbortSignal(context);
      if (preparedStep?.failure) {
        if (classifyWorkflowReviewEntryV1({ mayEnterReview: !rejoining && !durableExecution,
          pauseForReview: step.pauseForReview === true, isGeneration: isReviewGeneration, inputCompleted: false,
          observation: preparedStep.failure, continuationRefusedBeforeAdmission: true }) === 'waiting_for_review') {
          const row = await enterReview({ key, lifecycle: 'waiting_for_review', reason: preparedStep.failure.code,
            ...(preparedStep.failure.reasonDetails ? { reasonDetails: preparedStep.failure.reasonDetails } : {}) }, context, () => {
            nativeTerminalCommitted = true;
            releaseAdmission();
          });
          await awaitReviewedInvocation(row, context);
          return await executeStepBlock(step, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
        }
        const failed = await context.deps.store.commitFact({
          key,
          lifecycle: preparedStep.failure.kind,
          reason: preparedStep.failure.code,
          ...(preparedStep.failure.reasonDetails ? { reasonDetails: preparedStep.failure.reasonDetails } : {}),
        });
        nativeTerminalCommitted = preparedStep.failure.kind === 'failed';
        throw new WorkflowLeafFailure(
          persistedFailure(failed, context.automationCause)?.state ?? 'interrupted',
          preparedStep.failure.code,
          preparedStep.failure.kind === 'failed',
        );
      }
    }
    const defaultWorkspaceOwner = await context.deps.store.readByLogicalInvocation(context.rootOwnerKey);
    const canPublishWorkspaceWithAdmission = !rejoining && !isOriginInput && !admitted.workspace?.descriptor
      && selectedLeaf.participant?.kind !== 'model'
      && (admitted.lifecycle === 'pending' || admitted.lifecycle === 'waiting_for_capacity' || admitted.lifecycle === 'admitting');
    const workspaceResolution = await context.deps.resolveWorkspace({
      runId: context.runId,
      definition: selectedLeaf.authoredDefinition,
      step: selectedLeaf.authoredStep,
      invocation: admitted,
      scope,
      producerBinding,
      conversationBinding,
      ...(canPublishWorkspaceWithAdmission ? { publishProjectWorkspaceWithAdmission: true } : {}),
      ...(context.projectWorkspace ? { projectWorkspace: context.projectWorkspace } : {}),
      ...(defaultWorkspaceOwner ? { defaultWorkspaceOwner } : {}),
      ...((selectedLeaf.participant?.kind === 'model'
        || conversationBinding.kind === 'from_step' || conversationBinding.kind === 'existing_session' || conversationBinding.kind === 'origin_session'
        || conversationBinding.kind === 'shared')
        && executionTarget.kind === 'session' && (!selectedExecution.workspace || selectedExecution.workspace.kind === 'inherit')
        ? { useConversationWorkspace: true } : {}),
      ...(preparedStep?.conversationWorkspace
        ? { conversationWorkspace: preparedStep.conversationWorkspace }
        : {}),
    });
    if (!rejoining) assertWorkflowAbortSignal(context);
    const resolvedWorkspace = await requireWorkflowWorkspace(workspaceResolution, admitted, context);
    const workspaceForAdmission = workspaceResolution.publishWithAdmission ? { descriptor: resolvedWorkspace } : undefined;
    let execution: WorkflowStepExecutionResult;
    if (!admitted.execution && !rejoining) {
      assertWorkflowAbortSignal(context);
      await context.deps.waitForNewWorkAdmission?.(context.signal);
    }
    const reviewVerification = !admitted.execution && !rejoining
      ? await resolveWorkflowReviewVerification(step, createResolutionRuntime(context.inputs, frame, context.deps.store, context.deps.sessionContext))
      : undefined;
    // A refused, steered or interrupted input can settle without a provable new turn.
    let awaitsTurn = context.turnObservation.fromStart && step.inputMode !== 'none';
    if (awaitsTurn) context.turnObservation.unresolvedLeaves += 1;
    const heldForApproval: Array<() => void> = [];
    const stepExecution: Parameters<WorkflowStepExecutor>[0] = {
      onApprovalHeld: release => { heldForApproval.push(release); },
      ...(context.turnObservation.fromStart ? { onAgentTurnStarted: (conversationId: string, turnId: string) => {
        if (awaitsTurn) {
          awaitsTurn = false;
          context.turnObservation.unresolvedLeaves -= 1;
        }
        context.turnObservation.ids.add(JSON.stringify([executionTarget.kind, conversationId, turnId]));
      } } : {}),
      runId: context.runId,
      ...(reviewVerification ? { reviewVerification } : {}),
      source: context.source, sourceKey: context.sourceKey,
      ...(context.frozenChildrenSavedBy ? { frozenChildrenSavedBy: context.frozenChildrenSavedBy } : {}),
      ...(context.automationCause ? { automationCause: context.automationCause } : {}),
      ...(selectedLeaf.approvalProfileSource ? { workflowApprovalProfileSource: selectedLeaf.approvalProfileSource } : {}),
      step: effectiveStep,
      ...(selectedLeaf.role ? { role: selectedLeaf.role } : {}),
      ...(selectedLeaf.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: selectedLeaf.admittedPresetSecretBindingsV1 } : {}),
      ...(selectedLeaf.initialTriggers?.length ? { initialTriggers: selectedLeaf.initialTriggers } : {}),
      ...(stepOrdinal === null ? {} : { stepOrdinal }),
      invocation,
      invocationRecordId: admitted.recordId,
      producerBinding,
      conversationBinding,
      ...(context.originSessionId ? { originSessionId: context.originSessionId } : {}),
      ...(context.origin ? { origin: context.origin } : {}),
      ...(onOriginInputOffered ? { onOriginInputOffered,
        readOriginInputControl: async () => await context.deps.store.readControl(context.runId) } : {}),
      ...(recoveryPrevious?.execution ? { recoveryPreviousExecution: recoveryPrevious.execution } : {}),
      ...(recoveryPrevious?.workspace?.descriptor
        ? { recoveryPreviousWorkspace: recoveryPrevious.workspace.descriptor }
        : {}),
      ...(isReviewGeneration ? { reviewGeneration: true as const } : {}),
      input: executionInput,
      ...(effectiveStep.decisionMode !== undefined ? { tools: [] as const } : {}),
      execution: selectedExecution,
      ...(selectedLeaf.participant ? { participant: selectedLeaf.participant } : {}),
      executionTarget,
      workspace: resolvedWorkspace,
      ...(preparedStep?.preparedStep !== undefined
        ? { preparedStep: preparedStep.preparedStep }
        : {}),
      authorization: context.authorization,
      ...(rejoining && !admitted.execution ? { observationOnly: true } : {}),
      ...(frame.item ? { item: frame.item } : {}),
      ...(frame.iteration ? { iteration: frame.iteration } : {}),
      beforeInputAdmission: async (renderedText) => {
        await context.deps.waitForNewWorkAdmission?.(context.signal);
        assertWorkflowAbortSignal(context);
        if (!isOriginInput && (admitted.lifecycle === 'pending' || admitted.lifecycle === 'waiting_for_capacity' || admitted.lifecycle === 'admitting'
          || (admitted.lifecycle === 'waiting_for_approval' && admitted.execution?.kind === 'action'
            && (admitted.execution.actionId === 'discussion.invite' || isInputAsk(admitted.execution))))) {
          try {
            admitted = await context.deps.store.commitFact({ key, lifecycle: 'admitting',
              ...(workspaceForAdmission ? { workspace: workspaceForAdmission } : {}),
              ...(renderedText !== undefined && admitted.input?.renderedText === undefined
                ? { input: { ...authoredInput, renderedText } } : {}),
            });
          } catch (error) {
            // A lost transition response is ambiguous. Do not dispatch on the
            // strength of a subsequent read that merely says `admitting`.
            try {
              await reconcileAdmissionRefusal(context);
            } catch (boundary) {
              // The Session was being brought back when the Pause came. No input left yet, so
              // Resume starts this step instead of looking for an input nobody sent.
              if (boundary instanceof WorkflowControlBoundary && boundary.state === 'paused'
                && admitted.lifecycle === 'admitting' && !durableExecution) {
                admitted = await context.deps.store.commitFact({ key, lifecycle: 'pending' });
              }
              throw boundary;
            }
            throw error;
          }
        }
        await context.deps.waitForNewWorkAdmission?.(context.signal);
        assertWorkflowAbortSignal(context);
      },
      onSessionReady: async (correspondence) => {
        durableExecution = correspondence;
        await context.deps.store.commitFact({ key, lifecycle: 'running', execution: correspondence });
        if (conversationBinding.kind === 'shared') await context.deps.store.commitSharedConversation({
          scopeOwnerKey: conversationBinding.scopeOwnerKey, targetClass: conversationBinding.targetClass,
          invocationRecordId: admitted.recordId,
          ...(admitted.recovery?.conversation === 'fresh_agent' && recoveryPrevious?.execution
            ? { replacesExecution: recoveryPrevious.execution } : {}),
        });
        releaseAdmission();
      },
      onInputAccepted: async (correspondence, acceptedAtMs) => {
        if (isOriginInput && (correspondence.kind !== 'session' || correspondence.sessionId !== context.originSessionId
          || (durableExecution && !sameStrictJsonValue(durableExecution, correspondence)))) {
          throw new Error('workflow_invocation_fact_conflict');
        }
        const persistedCorrespondence = correspondence.kind === 'detached_run'
          && durableExecution?.kind === 'detached_run'
          && durableExecution.runId === correspondence.runId
          && durableExecution.localInputId === correspondence.localInputId
          && durableExecution.providerResumeIdentity
          ? { ...correspondence, providerResumeIdentity: durableExecution.providerResumeIdentity }
          : correspondence;
        if (durableExecution?.kind === 'action' && correspondence.kind === 'detached_run') {
          const approval = ActionApprovalRequestCreatedResultSchema.safeParse(durableExecution.output);
          const approvedStart = durableExecution.actionId === 'execution.run.start'
            && approval.success && approval.data.actionId === durableExecution.actionId;
          if ((durableExecution.actionId !== 'execution.run.start' && durableExecution.actionId !== 'execution.run.send')
            || !approvedStart && durableExecution.input.runId !== correspondence.runId
            || durableExecution.localInputId !== correspondence.localInputId) throw new Error('workflow_invocation_fact_conflict');
        }
        durableExecution = persistedCorrespondence;
        const current = await context.deps.store.read(key);
        const lifecycle = isOriginInput && current?.lifecycle === 'cancel_requested' ? 'cancel_requested'
          : current?.lifecycle === 'waiting_for_approval' && current.execution?.kind === 'session'
            && sameStrictJsonValue(current.execution, persistedCorrespondence) ? 'waiting_for_approval' : 'running';
        await context.deps.store.commitFact({ key, lifecycle, execution: persistedCorrespondence,
          ...(current?.observationDeadline ? { observationDeadline: current.observationDeadline } : step.timeoutMs !== undefined && acceptedAtMs !== undefined
            ? { observationDeadline: { kind: 'at', expiresAt: new Date(acceptedAtMs + step.timeoutMs).toISOString() } } : {}),
        });
        if (persistedCorrespondence.kind === 'session'
          && (current?.lifecycle === 'admitting' || !sameStrictJsonValue(current?.execution, persistedCorrespondence))) {
          logger.infoFile('[WORKFLOW] Run phase', {
            event: 'workflow_run_phase', phase: 'session_input_accepted', runId: context.runId,
            sessionId: persistedCorrespondence.sessionId, localId: persistedCorrespondence.localInputId,
            timestamp: new Date().toISOString(),
          });
        }
        if (conversationBinding.kind === 'shared') {
          await context.deps.store.commitSharedConversation({
            scopeOwnerKey: conversationBinding.scopeOwnerKey,
            targetClass: conversationBinding.targetClass,
            invocationRecordId: admitted.recordId,
            ...(admitted.recovery?.conversation === 'fresh_agent' && recoveryPrevious?.execution
              ? { replacesExecution: recoveryPrevious.execution } : {}),
          });
        }
        if (executionTarget.kind === 'session') releaseAdmission();
      },
      onExecutionObservation: async (observation) => {
        const currentExecution = durableExecution;
        if ('sessionInputAttention' in observation) {
          if (currentExecution?.kind !== 'session'
            || currentExecution.sessionId !== observation.execution.sessionId
            || currentExecution.localInputId !== observation.execution.localInputId) {
            throw new Error('workflow_invocation_fact_conflict');
          }
          const current = await context.deps.store.read(key);
          if (!current || current.lifecycle !== 'running' && current.lifecycle !== 'waiting_for_approval'
            || context.signal?.aborted) return;
          const lifecycle = observation.sessionInputAttention === null ? 'running' : 'waiting_for_approval';
          const sessionPermissionPending = observation.sessionInputAttention === 'permission';
          const permissionChanged = (current.sessionPermissionPending === true) !== sessionPermissionPending;
          if (current.lifecycle === lifecycle && !permissionChanged) return;
          await context.deps.store.commitFact({ key, lifecycle, ...(permissionChanged ? { sessionPermissionPending } : {}) });
          return;
        }
        if (observation.execution.kind === 'action') {
          const incoming = observation.execution;
          const consent = observation.setupConsentOutput
            ? readWorkflowProjectSetupConsentHold(incoming.actionId, observation.setupConsentOutput) : null;
          const approval = ActionApprovalRequestCreatedResultSchema.safeParse(incoming.output);
          const creationKey = `workflow:${context.runId}:${admitted.recordId}`;
          const invitationHold = executionTarget.kind === 'session' && selectedLeaf.participant?.kind === 'model'
            && incoming.actionId === 'discussion.invite' && incoming.localInputId === creationKey
            && incoming.actionRequestId === `${creationKey}:discussion.invite`
            && approval.success && approval.data.actionId === 'discussion.invite';
          const detachedStartHold = executionTarget.kind === 'detached_run'
            && (incoming.actionId === 'execution.run.start' || incoming.actionId === 'execution.run.send')
            && incoming.actionRequestId === `${incoming.localInputId}:${incoming.actionId === 'execution.run.start' ? 'execution-run-start' : 'execution-run-send'}`
            && approval.success && approval.data.actionId === incoming.actionId;
          const startupHold = executionTarget.kind === 'session' && incoming.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
            && incoming.actionRequestId === creationKey && incoming.localInputId === creationKey
            && incoming.input.creationKey === creationKey && readWorkflowInvocationActionApprovalV1(incoming) !== null;
          const inputHold = executionTarget.kind === 'session' && isInputAsk(incoming)
            && approval.success && approval.data.actionId === incoming.actionId;
          const approvalHold = invitationHold || detachedStartHold || startupHold || inputHold;
          const invitationToStartup = currentExecution?.kind === 'action' && currentExecution.actionId === 'discussion.invite'
            && incoming.actionId === 'session.spawn_new' && incoming.actionRequestId === creationKey
            && currentExecution.localInputId === creationKey && incoming.input.creationKey === creationKey;
          if (currentExecution && !invitationToStartup && (currentExecution.kind !== 'action'
            || currentExecution.actionId !== incoming.actionId || currentExecution.actionRequestId !== incoming.actionRequestId
            || !sameStrictJsonValue(currentExecution.input, incoming.input)
            || !sameStrictJsonValue(currentExecution.awaitedOperations, incoming.awaitedOperations))) {
            throw new Error('workflow_invocation_fact_conflict');
          }
          if (!approvalHold && incoming.actionId !== (executionTarget.kind === 'session' ? 'session.spawn_new' : 'execution.run.start')
            || incoming.awaitedOperations?.some(operation => operation.machineId !== resolvedWorkspace.machineId)) {
            throw new Error('workflow_invocation_fact_conflict');
          }
          const current = await context.deps.store.read(key);
          if (current?.lifecycle === 'cancel_requested' || current?.lifecycle === 'cancelled'
            || context.signal?.aborted) return;
          durableExecution = incoming;
          await context.deps.store.commitFact({ key, lifecycle: approvalHold ? 'waiting_for_approval' : consent ? 'needs_attention' : 'running', execution: incoming,
            ...(approvalHold ? { reason: 'approval_required' } : consent ? { reason: consent.code } : {}) });
          return;
        }
        if (currentExecution && (
          currentExecution.kind !== 'action' && (currentExecution.kind !== 'detached_run'
          || currentExecution.runId !== observation.execution.runId
          || currentExecution.localInputId !== observation.execution.localInputId)
          || currentExecution.kind === 'action' && ((currentExecution.actionId !== 'execution.run.start' && currentExecution.actionId !== 'execution.run.send')
            || currentExecution.localInputId !== observation.execution.localInputId)
        )) {
          throw new Error('workflow_invocation_fact_conflict');
        }
        const existingIdentity = currentExecution?.kind === 'detached_run'
          ? currentExecution.providerResumeIdentity
          : undefined;
        const observedIdentity = observation.execution.providerResumeIdentity;
        if (existingIdentity && observedIdentity
          && !sameStrictJsonValue(existingIdentity, observedIdentity)) {
          throw new Error('workflow_invocation_fact_conflict');
        }
        const mergedExecution = {
          ...(currentExecution?.kind === 'detached_run' ? currentExecution : {}),
          ...observation.execution,
          ...(existingIdentity ? { providerResumeIdentity: existingIdentity } : {}),
        } as Extract<NonNullable<WorkflowProgressEnvelopeV1['execution']>, { kind: 'detached_run' }>;
        durableExecution = mergedExecution;
        await context.deps.store.commitFact({
          key,
          lifecycle: 'running',
          execution: mergedExecution,
          ...(observation.usage ? { usage: observation.usage } : {}),
        });
      },
      ...(context.signal ? { signal: context.signal } : {}),
    };
    try {
      execution = await context.deps.executeStep(stepExecution);
      const readPendingApproval = () => {
        if (execution.kind !== 'needs_attention' || execution.code !== 'approval_required' && execution.code !== 'approval_unavailable'
          || durableExecution?.kind !== 'action') return null;
        const approval = ActionApprovalRequestCreatedResultSchema.safeParse(durableExecution.output);
        return approval.success ? { code: execution.code, held: durableExecution, approval: approval.data } : null;
      };
      const pending = readPendingApproval();
      const observeApproval = context.deps.action?.observeApproval;
      if (pending && observeApproval) {
        // The Run waits for the person's answer as an Action step does. The step
        // executor then settles the held input from the recorded decision.
        await context.holds.track(() => observeApproval({ artifactId: pending.approval.artifactId,
          actionRequestId: pending.held.actionRequestId, actionId: pending.approval.actionId,
          authorization: context.authorization, signal: context.signal ?? new AbortController().signal }));
        assertWorkflowAbortSignal(context);
        execution = await context.deps.executeStep({ ...stepExecution, invocation: { ...stepExecution.invocation, execution: pending.held } });
      }
      const unsettled = readPendingApproval();
      // Without an answer the same existing Artifact stays with the parked Run.
      if (unsettled) throw new WorkflowControlBoundary('paused', unsettled.code);
    } finally {
      for (const release of heldForApproval) release();
    }
    if (execution.kind === 'completed') {
      let result: WorkflowJsonValue;
      try {
        const published = !isReviewGeneration && step.pauseForReview ? await context.deps.store.read(key) : undefined;
        result = published?.review?.resultSource?.kind === 'published' && published.result !== undefined
          ? validateStepResult(step, published.result, 'typed')
          : validateStepResult(step, execution.result, execution.resultEncoding ?? 'raw_text');
        if (execution.consumedImageCount !== undefined) result = { value: result, consumedImageCount: execution.consumedImageCount };
      } catch (error) {
        if (error instanceof WorkflowLeafFailure) {
          if (classifyWorkflowReviewEntryV1({ mayEnterReview: true, pauseForReview: step.pauseForReview === true,
            isGeneration: isReviewGeneration, inputCompleted: true,
            observation: { kind: 'failed', code: error.code } }) === 'waiting_for_review') {
            const row = await enterReview({ key, lifecycle: 'waiting_for_review', reason: error.code,
              ...(error.resultFailureReason ? { reasonMessage: error.resultFailureReason } : {}),
              ...(execution.usage ? { usage: execution.usage } : {}),
              ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}) }, context, () => {
              nativeTerminalCommitted = true;
              releaseAdmission();
            });
            await awaitReviewedInvocation(row, context);
            return await executeStepBlock(step, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
          }
          const failedInvocation = await context.deps.store.commitFact({
            key,
            lifecycle: 'failed',
            reason: error.code,
            ...(error.resultFailureReason ? { reasonMessage: error.resultFailureReason } : {}),
            ...(execution.usage ? { usage: execution.usage } : {}),
            ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}),
          });
          nativeTerminalCommitted = true;
          throw new WorkflowLeafFailure(
            persistedFailure(failedInvocation, context.automationCause)!.state,
            error.code, error.collectable, error.resultFailureReason,
          );
        }
        throw error;
      }
      if (classifyWorkflowReviewEntryV1({ mayEnterReview: true, pauseForReview: step.pauseForReview === true,
        isGeneration: isReviewGeneration, inputCompleted: true, observation: { kind: 'completed' } }) === 'waiting_for_review') {
        const row = await enterReview({ key, lifecycle: 'waiting_for_review', result,
          review: { resultSource: { kind: 'execution_input' } },
          ...(execution.usage ? { usage: execution.usage } : {}),
          ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}) }, context, () => {
          nativeTerminalCommitted = true;
          releaseAdmission();
        });
        await awaitReviewedInvocation(row, context);
        return await executeStepBlock(step, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
      }
      const advances = !isReviewGeneration && canAdvanceCompletedFrontier(step, scope, context, parentKey, memberOrdinal);
      await context.deps.store.commitFact({
        key,
        lifecycle: 'completed',
        result,
        ...(advances ? { advanceFrontierTo: Number(memberOrdinal) + 1 } : {}),
        ...(isReviewGeneration ? { review: { resultSource: { kind: 'execution_input' as const } } } : {}),
        ...(execution.usage ? { usage: execution.usage } : {}),
        ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}),
      });
      nativeTerminalCommitted = true;
      return result;
    }
    const generationContinuationRefused = execution.kind === 'needs_attention' && !rejoining && !durableExecution
      && (execution.code === 'continuation_unavailable' || execution.code === 'workflow_conversation_unavailable');
    const failureCause = 'failureCause' in execution ? execution.failureCause : undefined;
    if (classifyWorkflowReviewEntryV1({ mayEnterReview: !context.signal?.aborted, pauseForReview: step.pauseForReview === true,
      isGeneration: isReviewGeneration, inputCompleted: false, observation: execution,
      continuationRefusedBeforeAdmission: generationContinuationRefused }) === 'waiting_for_review') {
      const row = await enterReview({ key, lifecycle: 'waiting_for_review', reason: execution.code,
        ...(failureCause ? { failureCause } : {}),
        ...((execution.kind === 'failed' || execution.kind === 'needs_attention') && execution.runtimeIssueV1 ? { runtimeIssueV1: execution.runtimeIssueV1 } : {}),
        ...(execution.kind === 'failed' && execution.reasonDetails ? { reasonDetails: execution.reasonDetails } : {}),
        ...(execution.kind === 'failed' && execution.message !== undefined ? { reasonMessage: execution.message } : {}),
        ...(execution.usage ? { usage: execution.usage } : {}),
        ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}) }, context, () => {
        nativeTerminalCommitted = true;
        releaseAdmission();
      });
      await awaitReviewedInvocation(row, context);
      return await executeStepBlock(step, scope, frame, context, parentKey, memberOrdinal, supplementalInputValues);
    }
    if (execution.kind === 'cancelled' && durableExecution?.kind === 'action'
      && durableExecution.actionId === 'session.spawn_new') {
      // Ending startup observation before input admission does not end the
      // original spawn. Recovery must observe that operation and handle any
      // Session it creates before this leaf can release custody.
      throw new WorkflowRuntimeInterruption();
    }
    const failStopClosure = classifyWorkflowAbort(context.signal) === 'fail_stop';
    if (isOriginInput && execution.kind === 'cancelled' && execution.code === 'workflow_origin_input_withdrawn') {
      const control = await context.deps.store.readControl(context.runId);
      if (control === 'pause_requested' && !context.signal?.aborted) {
        await context.deps.store.commitFact({ key, lifecycle: 'pending' });
        throw new WorkflowControlBoundary('paused');
      }
    }
    if (!failStopClosure && isOriginInput && !durableExecution && execution.kind === 'needs_attention' && execution.code === 'held_by_person') {
      await context.deps.store.commitFact({ key, lifecycle: 'needs_attention', reason: execution.code, reasonMessage: execution.message });
      throw new WorkflowControlBoundary('paused', execution.code);
    }
    const unresolvedOrigin = isOriginInput && execution.kind === 'needs_attention'
      ? await context.deps.store.read(key) : undefined;
    if (isOriginInput && execution.kind === 'needs_attention'
      && (unresolvedOrigin?.lifecycle === 'admitting' || unresolvedOrigin?.lifecycle === 'cancel_requested'
        || execution.code === 'workflow_origin_input_withdrawal_unavailable' || execution.code === 'workflow_origin_input_stop_pending')) {
      const current = unresolvedOrigin;
      const control = await context.deps.store.readControl(context.runId);
      await context.deps.store.commitFact({ key,
        lifecycle: current?.lifecycle === 'cancel_requested' || control === 'cancel_requested' || context.signal?.aborted
          ? 'cancel_requested' : current?.lifecycle ?? 'admitting', reason: execution.code });
      throw new WorkflowLeafFailure('interrupted', execution.code);
    }
    const reason = failStopClosure
      ? failStopCausalReason(context.signal)
      : execution.code;
    const failed = await context.deps.store.commitFact({
      key,
      lifecycle: failStopClosure ? 'cancelled' : execution.kind,
      reason,
      ...(failureCause && reason === execution.code ? { failureCause } : {}),
      ...((execution.kind === 'failed' || execution.kind === 'needs_attention') && execution.runtimeIssueV1 && reason === execution.code
        ? { runtimeIssueV1: execution.runtimeIssueV1 } : {}),
      ...(execution.kind === 'failed' && execution.reasonDetails && reason === execution.code
        ? { reasonDetails: execution.reasonDetails } : {}),
      ...((execution.kind === 'failed' || execution.kind === 'needs_attention') && execution.message !== undefined
        ? { reasonMessage: execution.message } : {}),
      ...(execution.usage ? { usage: execution.usage } : {}),
      ...(execution.replyOutcome ? { replyOutcome: execution.replyOutcome } : {}),
    });
    nativeTerminalCommitted = execution.kind === 'failed' || execution.kind === 'cancelled';
    if (context.signal?.aborted && context.signal.reason instanceof WorkflowLeafFailure) {
      throw context.signal.reason;
    }
    throw new WorkflowLeafFailure(
      persistedFailure(failed, context.automationCause)?.state ?? 'interrupted',
      execution.code ?? execution.kind,
      execution.kind === 'failed',
    );
  } catch (error) {
    if (executionTarget.kind === 'detached_run' && !nativeTerminalCommitted) {
      admissionFailure = { error };
    }
    throw error;
  } finally {
    // A shared detached conversation has no native prompt queue. Keep its
    // coordinator frontier closed until the exact row-local result or terminal
    // fact is durable, not merely until provider acceptance.
    // Unresolved native effects close this key for the remainder of this
    // coordinator run. Wake waiters with the same interruption, not permission
    // to dispatch onto an execution whose exact terminal fact is unavailable.
    releaseAdmission(admissionFailure);
  }
}

function validateStepResult(
  step: WorkflowStep,
  result: WorkflowJsonValue | undefined,
  encoding: 'raw_text' | 'typed',
): WorkflowJsonValue {
  const observation = encoding === 'typed'
    ? { encoding, value: result ?? null }
    : typeof result === 'string'
      ? { encoding, value: result }
      : null;
  if (!observation) throw new WorkflowLeafFailure('interrupted', 'invalid_result_contract', true);
  const decoded = decodeWorkflowStepResultObservation(step, observation);
  if (!decoded.ok) {
    throw new WorkflowLeafFailure('interrupted', observation.encoding === 'raw_text'
      ? readWorkflowSessionReplyFailureCode(observation.value, 'invalid_result_contract') : 'invalid_result_contract',
    true, decoded.reason);
  }
  return decoded.value;
}

async function executeLoop(
  block: Extract<WorkflowBlock, { kind: 'loop' }>,
  scope: WorkflowInvocationPath['scope'],
  frame: Frame,
  context: ExecutionContext,
  parentKey?: string,
  memberOrdinal = '0',
): Promise<void> {
  const repetition = block.repetition;
  const initialLoopKey = workflowInvocationKey({ runId: context.runId, blockId: block.id, scope, attempt: 0 });
  const existingLoop = await context.deps.store.readCurrent({
    runId: context.runId,
    blockId: block.id,
    scope,
    memberOrdinal,
    ...(parentKey ? { parentKey } : {}),
  });
  const loopKey = existingLoop?.key ?? initialLoopKey;
  const persistedLoop = existingLoop?.container?.kind === 'loop'
    ? existingLoop.container
    : undefined;
  let loopProgress: Extract<WorkflowContainerProgressV1, { kind: 'loop' }>;
  let count: number;
  let items: readonly WorkflowJsonValue[] | undefined;
  if (repetition.kind === 'count') {
    if (persistedLoop && persistedLoop.mode !== 'count') {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    const source = persistedLoop?.mode === 'count'
      ? persistedLoop.source
      : await resolveLoopSourceSelection(repetition.count, frame, context);
    const resolved = await resolveSelectedLoopSource(source, frame, context);
    if (typeof resolved !== 'number' || !Number.isSafeInteger(resolved) || resolved < 0) {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    count = resolved;
    if (persistedLoop?.mode === 'count' && Number(persistedLoop.count) !== count) {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    loopProgress = persistedLoop ?? {
      kind: 'loop', mode: 'count', source, count: String(count),
      nextMemberIndex: '0', nextBodyBlockOrdinal: '0',
    };
  } else if (repetition.kind === 'items') {
    if (persistedLoop && persistedLoop.mode !== 'items') {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    const source = persistedLoop?.mode === 'items'
      ? persistedLoop.source
      : await resolveLoopSourceSelection(repetition.items, frame, context);
    const resolved = await resolveSelectedLoopSource(source, frame, context);
    if (!Array.isArray(resolved)) throw new WorkflowInputResolutionError('invalid_reference_scope');
    items = resolved;
    count = items.length;
    if (persistedLoop?.mode === 'items' && Number(persistedLoop.itemCount) !== count) {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    loopProgress = persistedLoop ?? {
      kind: 'loop', mode: 'items', source, itemCount: String(count),
      nextMemberIndex: '0', nextBodyBlockOrdinal: '0',
    };
  } else {
    if (persistedLoop && persistedLoop.mode !== repetition.kind) {
      throw new WorkflowInputResolutionError('invalid_reference_scope');
    }
    if (typeof repetition.maxIterations !== 'number') throw new WorkflowInputResolutionError('invalid_input');
    count = repetition.maxIterations;
    loopProgress = persistedLoop ?? {
      kind: 'loop', mode: repetition.kind,
      nextMemberIndex: '0', nextBodyBlockOrdinal: '0',
    };
  }

  const persistedMemberIndex = Number(loopProgress.nextMemberIndex);
  const persistedBodyOrdinal = Number(loopProgress.nextBodyBlockOrdinal);
  const iterationWidth = block.body.length + (repetition.kind === 'evaluate' ? 1 : 0);
  if (!Number.isSafeInteger(persistedMemberIndex) || persistedMemberIndex < 0 || persistedMemberIndex > count
    || !Number.isSafeInteger(persistedBodyOrdinal) || persistedBodyOrdinal < 0
    || persistedBodyOrdinal > iterationWidth) {
    throw new WorkflowInputResolutionError('invalid_reference_scope');
  }

  await ensureAndCommitContainer(block, scope, context, parentKey, memberOrdinal, async (activeLoopKey) => {
    const loopRecord = await context.deps.store.read(activeLoopKey);
    if (!loopRecord) throw new WorkflowRuntimeInterruption();
    const failStopReason = `container_fail_stop:${loopRecord.recordId}`;
    const nextLoopProgress = (
      nextMemberIndex: number,
      nextBodyBlockOrdinal: number,
      outcome?: WorkflowLoopOutcomeV1,
    ) => ({
      ...loopProgress,
      nextMemberIndex: String(nextMemberIndex),
      nextBodyBlockOrdinal: String(nextBodyBlockOrdinal),
      ...(outcome ? { closing: { code: 'loop_completed' as const, outcome } } : {}),
    });
    const commitLoopProgress = async (
      nextMemberIndex: number,
      nextBodyBlockOrdinal: number,
      outcome?: WorkflowLoopOutcomeV1,
    ): Promise<void> => {
      loopProgress = nextLoopProgress(nextMemberIndex, nextBodyBlockOrdinal, outcome);
      await context.deps.store.commitFact({ key: loopKey, lifecycle: 'running', container: loopProgress });
    };
    if (repetition.kind === 'items') {
      const selectedItems = items!;
      const failStop = new AbortController();
      const itemContext = repetition.failurePolicy === 'fail_stop'
        ? withAbortSignal(context, failStop.signal)
        : { ...context, settlesCaughtFailures: true };
      const parentKey = activeLoopKey;
      const pipelines = selectedItems.map((value, index) => {
        const displayLabel = projectWorkflowLoopItemDisplayLabelV1(value);
        return { value, index, memberOrdinal: String(index),
          source: { kind: 'item' as const, index: String(index), ...(displayLabel === undefined ? {} : { displayLabel }) },
          scope: [...scope, { kind: 'iteration' as const, blockId: block.id, index }] };
      });
      const scheduledPipelines = await orderPipelinesForRecovery(pipelines, context, activeLoopKey, frame, repetition.failurePolicy === 'collect_outcomes');
      const advanceMemberFrontier = createMemberFrontier(Number(loopProgress.nextMemberIndex), async (next) => await commitLoopProgress(next, 0));
      const runItem = async ({ value, index, source, scope: itemScope }: typeof pipelines[number]) => {
        if (failStop.signal.aborted) {
          await closeWaitingAfterFailStop({ owner: block, scope: itemScope, context: itemContext, parentKey, memberOrdinal: String(index), reason: failStopReason });
          throw failStop.signal.reason;
        }
        const item = { value, index, position: index + 1, count: selectedItems.length };
        const iteration = {
          index,
          position: index + 1,
          count: selectedItems.length,
          stopReason: null,
        };
        const itemFrame = childFrame(frame, { item, iteration });
        itemFrame.loop = { blockId: block.id, kind: 'items', execution: repetition.execution, ownerKey: activeLoopKey, index };
        try {
          await executeBodyFrame({
            owner: block,
            source,
            blocks: block.body,
            scope: itemScope,
            frame: itemFrame,
            context: itemContext,
            parentKey: loopKey,
            memberOrdinal: String(index),
            ...(repetition.failurePolicy === 'fail_stop' ? { failStopReason } : {}),
            onFrameStarted: async () => await advanceMemberFrontier(index + 1),
          });
          if (itemFrame.collectedFailures) frame.collectedFailures = true;
        } catch (error) {
          if (!(error instanceof WorkflowLeafFailure && error.collectable)) context.admissionGate.closeUnclaimedReservations(error);
          if (error instanceof WorkflowControlBoundary || error instanceof WorkflowRuntimeInterruption) throw error;
          if (repetition.failurePolicy === 'fail_stop'
            || !(error instanceof WorkflowLeafFailure && error.collectable)) {
            if (!failStop.signal.aborted) failStop.abort(new WorkflowFailStopClosure(failStopReason, error));
            throw error;
          }
          frame.collectedFailures = true;
        }
      };
      if (repetition.execution === 'parallel') {
        const runWorker = async (nextPipeline: () => Promise<typeof pipelines[number] | undefined>): Promise<void> => {
          for (let pipeline = await nextPipeline(); pipeline; pipeline = await nextPipeline()) {
            assertWorkflowAbortSignal(itemContext);
            await runItem(pipeline);
          }
        };
        let nextPipelineIndex = 0;
        const workerCount = repetition.maxConcurrent === undefined
          ? scheduledPipelines.length
          : Math.min(repetition.maxConcurrent, scheduledPipelines.length);
        let scheduling = Promise.resolve();
        const nextPipeline = async () => {
          const index = nextPipelineIndex++;
          const pipeline = scheduledPipelines[index];
          const waiting = scheduledPipelines[nextPipelineIndex];
          // Item input is lazy: only the immediately reached unstarted member
          // is durable while every authored worker slot is occupied.
          if (!pipeline || !waiting || repetition.maxConcurrent === undefined || index + 1 < workerCount) {
            return pipeline;
          }
          const persist = scheduling.then(async () => {
            assertWorkflowAbortSignal(itemContext);
            await persistWaitingForCapacity({ owner: block, source: waiting.source,
              scope: waiting.scope, context: itemContext, parentKey, memberOrdinal: waiting.memberOrdinal });
          });
          scheduling = persist.catch(() => undefined);
          await persist;
          return pipeline;
        };
        const itemSettlements = await Promise.allSettled(
          Array.from({ length: workerCount }, () => runWorker(nextPipeline)),
        );
        const rejectedItem = itemSettlements.find(
          (settlement): settlement is PromiseRejectedResult => settlement.status === 'rejected',
        );
        if (rejectedItem) {
          throw failStop.signal.reason instanceof WorkflowFailStopClosure
            ? failStop.signal.reason.original
            : failStop.signal.reason ?? rejectedItem.reason;
        }
      }
      else for (const pipeline of scheduledPipelines) await runItem(pipeline);
      return;
    }
    if (loopProgress.closing) return;
    const evaluatorOutcomes: WorkflowJsonValue[] = [];

    for (let index = persistedMemberIndex; index < count; index += 1) {
      const iterationScope = [...scope, { kind: 'iteration' as const, blockId: block.id, index }];
      const iterationPath = { blockId: block.id, scope: iterationScope };
      const seedPosition = context.seed?.classify(iterationPath);
      if (seedPosition === 'before') continue;
      if (seedPosition === 'after' && context.seed?.kind === 'test_step') break;
      const loopResults = context.seed?.results ?? context.deps.store;
      const iteration = { index, position: index + 1, count, stopReason: null };
      const iterationFrame = childFrame(frame, { iteration });
      iterationFrame.loop = { blockId: block.id, kind: repetition.kind, ownerKey: activeLoopKey, index };
      iterationFrame.blocks = repetition.kind === 'evaluate' ? [...block.body, repetition.evaluator] : block.body;
      if (repetition.kind === 'evaluate' && repetition.history !== 'none' && evaluatorOutcomes.length === 0 && index > 0) {
        const first = repetition.history === 'latest' ? index - 1 : 0;
        const reconstructed = await Promise.all(
          Array.from({ length: index - first }, async (_, offset) => {
            const prior = first + offset;
            const historical = await readWorkflowLoopBodyFrame({ runId: context.runId, store: loopResults, frame: iterationFrame, index: prior });
            const evaluator = historical ? await resolveWorkflowProducerInFrame({ runId: context.runId, store: loopResults,
              frame: historical, blockId: repetition.evaluator.id }) : undefined;
            if (evaluator?.lifecycle === 'failed' && repetition.evaluator.onFailure?.then === 'continue') return undefined;
            return await readInvocationResult(evaluator, loopResults, iterationFrame, context.deps.sessionContext);
          }),
        );
        evaluatorOutcomes.push(...reconstructed.filter(value => value !== undefined));
      }
      const selectedEvaluatorHistory = repetition.kind !== 'evaluate' || repetition.history === 'none'
        ? []
        : repetition.history === 'latest'
          ? evaluatorOutcomes.slice(-1)
          : [...evaluatorOutcomes];
      await executeBodyFrame({
        owner: block,
        source: { kind: 'iteration', index: String(index) },
            blocks: block.body,
        scope: iterationScope,
        frame: iterationFrame,
        context,
        parentKey: loopKey,
        memberOrdinal: String(index),
        afterBlocks: repetition.kind === 'evaluate'
          ? async (iterationFrameKey) => {
              const ordinal = String(block.body.length);
              await executeLeafWithFailureHandler(repetition.evaluator, iterationScope, iterationFrame, context,
                iterationFrameKey, ordinal, async (bodyContext) => {
                  await executePublishedLeaf(repetition.evaluator, iterationScope, iterationFrame, bodyContext, iterationFrameKey, ordinal,
                    selectedEvaluatorHistory.length === 0 ? [] : [{ kind: 'evaluation_history', evaluations: selectedEvaluatorHistory }]);
                });
            }
          : undefined,
      });
      if (iterationFrame.collectedFailures) frame.collectedFailures = true;
      if (seedPosition === 'enclosing' && context.seed?.kind === 'test_step') {
        loopProgress = nextLoopProgress(index + 1, 0);
        return loopProgress;
      }
      let evaluationDecision: WorkflowJsonValue | undefined;
      if (repetition.kind === 'evaluate') {
        const evaluator = await resolveWorkflowProducerInFrame({ runId: context.runId,
          store: loopResults, frame: iterationFrame, blockId: repetition.evaluator.id });
        if (evaluator?.lifecycle === 'failed' && repetition.evaluator.onFailure?.then === 'continue') {
          frame.collectedFailures = true;
          evaluationDecision = 'continue';
        } else {
          evaluationDecision = await readInvocationResult(evaluator, loopResults, iterationFrame, context.deps.sessionContext);
          evaluatorOutcomes.push(evaluationDecision);
        }
      }
      if (repetition.kind === 'until') {
        const stop = await evaluateWorkflowStopCondition(
          repetition.stopWhen,
          createResolutionRuntime(context.inputs, iterationFrame, context.deps.store, context.deps.sessionContext),
        );
        const outcome = stop.matched
          ? { kind: 'stop_condition' as const, ...(stop.arm === undefined ? {} : { arm: stop.arm }) }
          : index === count - 1 ? { kind: 'exhausted' as const, rounds: count } : undefined;
        if (stop.matched || index === count - 1) {
          loopProgress = nextLoopProgress(index + 1, 0, outcome);
          return loopProgress;
        }
        await commitLoopProgress(index + 1, 0, outcome);
      }
      if (repetition.kind === 'evaluate') {
        const decision = evaluationDecision;
        if (decision === undefined) throw new WorkflowLeafFailure('failed', 'invalid_result_contract');
        const normalized = isWorkflowJsonObject(decision)
          ? decision.decision
          : decision;
        if (typeof normalized !== 'string') throw new WorkflowLeafFailure('failed', 'invalid_result_contract');
        // Declared membership is enforced by the shared result codec, not here.
        const outcome = normalized !== 'continue'
          ? { kind: 'decision' as const, value: normalized,
            ...(isWorkflowJsonObject(decision) && typeof decision.reason === 'string' ? { reason: decision.reason } : {}) }
          : index === count - 1 ? { kind: 'exhausted' as const, rounds: count } : undefined;
        if (normalized !== 'continue' || index === count - 1) {
          loopProgress = nextLoopProgress(index + 1, 0, outcome);
          return loopProgress;
        }
        await commitLoopProgress(index + 1, 0, outcome);
      }
      if (repetition.kind === 'count') {
        if (index + 1 === count) {
          loopProgress = nextLoopProgress(index + 1, 0);
          return loopProgress;
        }
        await commitLoopProgress(index + 1, 0);
      }
    }
    return undefined;
  }, loopProgress);
}
