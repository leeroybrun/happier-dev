import { isPluginAutomationActionSubjectV1, readPluginAutomationSubjectV1 } from '../../automations/automationPluginSubjectV1.js';
import { encodeBase64 } from '../../crypto/base64.js';
import { readActionErrorCodeV1 } from '../actionErrorClassV1.js';
import { GITHUB_WEBHOOK_REMOVAL_UNCONFIRMED } from '../../automations/automationEventSetupResultV1.js';
import { GSC_ACCESS_WITHDRAWAL_UNCONFIRMED } from '../../growth/privateGscOAuth.js';
import { MCP_WEBHOOK_REMOVAL_UNCONFIRMED } from '../../mcp/protocol2026V1.js';
import { collectWorkflowTriggerEventReferencesV1, createWorkflowActionTriggerEventDeclarationV1, type WorkflowTriggerEventDeclarationV1 } from '../../workflows/workflowTriggerEventReferenceV1.js';
import type {
  AutomationArmingGrantV1, AutomationCloudDataViewTarget, AutomationCloudGrowthTarget, AutomationDefinitionCreateRequest, AutomationDefinitionDetail, AutomationExecutionDefinitionCreateRequestSchema, AutomationTriggerDetail, AutomationTriggerListItem, AutomationDefinitionListResponse,
  AutomationDefinitionDetailsResponse, AutomationTriggerEventDeclarationsRequest, AutomationTriggerEventDeclarationsResponse,
  AutomationDefinitionReconcileRequest, AutomationTriggerReconcileExistingItem, AutomationDefinitionListRequest, AutomationDeleteResponse,
} from '../../automations/automationApiV3.js';
import { deriveAutomationDefinitionDisplayV1 } from '../../automations/automationDefinitionDisplayV1.js';
import { AUTOMATION_V3_DEFINITION_LIST_MAX_ITEMS, AutomationV3RunMutationResponseSchema, readHomeMonitorHealthCheckV1, readHomeMonitorResultV1, readHomeMonitorStoredAutomationDefinitionV1, type AutomationV3RunMutationResponse } from '../../automations/automationApiV3.js';
import { AutomationTriggerIdSchema } from '../../automations/automationTriggerIdentity.js';
import { validateAutomationActionOccurrenceFilterV1 } from '../../automations/automationActionOccurrenceV1.js';
import { isDeploymentReceiptChangedEventV1, isDeploymentReceiptEventSourceV1, isEnvironmentDeploymentSucceededTriggerV1, isSuccessfulDeploymentReceiptEventV1, readDeploymentPreviewReceiptTemplateV1,
  readDeploymentReceiptEventSubjectV1 } from '../../deployments/deploymentReceiptEventsV1.js';
import { HealthCheckSourceConfigV1Schema, isHealthCheckSourceMovedToHomeV1, isHomeMonitorEventSourceV1, isMachineHealthCheckEventSourceV1, readHealthCheckEventSubjectV1 } from '../../deployments/healthCheckSourceV1.js';
import { createHealthCheckSourceInstanceIdV1 } from '../../deployments/healthCheckSubjectV1.js';
import type { AutomationEventTriggerDefinitionStoredPayloadV1 } from '../../automations/automationEventV1.js';
import { createActionAutomationPrivateMatchingV1 } from './actionAutomationPrivateMatching.js';
import type { ActionAutomationPrepareMatchingV1 } from './actionAutomationAdmission.js';
import { readAutomationTemplateStoredEnvelopeV1 } from '../../automations/automationTemplateStoredV1.js';
import { hasWorkflowTriggerArmingInputV1 } from '../presentUserApprovalAuthority.js';
import {
  AutomationStoredWorkflowDefinitionV2Schema,
  AutomationStoredWorkflowDefinitionV2ReadSchema,
  type AutomationObservationOnlyDefinitionV1, type AutomationStoredWorkflowDefinitionRecipeV2, type WorkflowTriggerContextV1,
} from '../../automations/automationWorkflowRecipeSchemaV2.js';
import { isKeepGoingTriggerTargetV1, readTriggerTargetV1, type TriggerTargetV1 } from '../../workflows/triggers/triggerTargetV1.js';
import type { ArtifactOwnerV1 } from '../../artifacts/artifactOwnerV1.js';
import { formatWorkflowDefinitionRefV1, parseWorkflowDefinitionRefV1 } from '../../workflows/workflowDefinitionRefV1.js';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '../../artifacts/artifactListSelectionV1.js';
import type { ArtifactRevisionV1 } from '../../artifacts/artifactRevisionV1.js';
import { EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID, resolveInheritedApprovalProfileIdV1 } from '../approvalProfiles.js';
import { ActionRefusalDiagnosticV1Schema } from '../actionRefusalDiagnostic.js';
import { resolveWorkflowRunVisibleTeamV1 } from '../../workflows/workflowRunVisibilityV1.js';
import { deriveWorkflowObservationTriggerIdentityV1 } from '../../workflows/workflowInvocationIdentityV1.js';
import type { HostedDataViewDeliverySelectionV1 } from '../../dataViews/hostedDataViewActionsV1.js';
import {
  WorkflowTriggerAddRequestV1Schema, WorkflowTriggerListRequestV1Schema,
  WorkflowSubjectsListRequestV1Schema, type WorkflowSubjectsListRequestV1, type WorkflowSubjectsListResultV1,
  WorkflowAttachedTriggerPageV1Schema,
  WorkflowTriggerUpdateRequestV1Schema, WorkflowTriggerRemoveRequestV1Schema,
  WorkflowTriggerRunNowRequestV1Schema, type WorkflowTriggerRunNowRequestV1,
  type WorkflowTriggerAddRequestV1, type WorkflowTriggerListRequestV1,
  type WorkflowTriggerUpdateRequestV1, type WorkflowTriggerRemoveRequestV1,
  type WorkflowTriggerSetV1,
  type WorkflowTriggerWriteResultV1Schema,
  type WorkflowTriggerListResultV1Schema, type WorkflowTriggerRemoveResultV1Schema,
  type SessionTriggerListResultV1Schema,
  SessionTriggerListRequestV1Schema, SessionTriggerAddRequestV1Schema,
  SessionTriggerRemoveRequestV1Schema,
  type SessionTriggerListRequestV1, type SessionTriggerAddRequestV1,
  type SessionTriggerRemoveRequestV1,
  type SessionPullRequestLinkV1, type SessionTriggerDefinitionV1, type SessionTriggerPullRequestLinksV1,
  type WorkflowTriggerSummaryInputV1, type WorkflowIntendedTriggerV1, type WorkflowIntendedPluginEventV1,
  type WorkflowTriggerHealthSourceV1, type WorkflowTriggerHomeHealthCheckV1,
  preferWorkflowTriggerHealthSourceV1, workflowTriggerHealthSourceRevisionV1,
  WorkflowDeploymentBackupTargetV1Schema,
  summarizeWorkflowTriggerRowsV1,
  isWorkflowTriggerSourceGoneV1, readWorkflowTriggerSubjectProjectV1,
  SessionInitialTriggerV1Schema, type SessionInitialTriggerV1, type SessionInitialTriggerDefinitionV1,
} from '../../workflows/triggers/workflowTriggerActionsV1.js';
import { SessionInitialTriggerAdmissionV1Schema, type SessionInitialTriggerAdmissionV1 } from '../../sessions/creation/sessionInitialTriggerAdmissionV1.js';
import { AutomationScheduleTriggerInputSchema, AutomationTriggerDefinitionInputSchema, type AutomationScheduleTriggerInput, type AutomationTriggerDefinition, type AutomationTriggerDefinitionInput } from '../../automations/automationTriggerDefinition.js';
import { ActionIdSchema } from '../actionIds.js';
import { formatQualifiedPluginActionId, parseQualifiedPluginActionId, type QualifiedPluginActionId } from '../../plugins/actions/qualifiedActionId.js';
import type { ActionDefinitionSummaryV1 } from '../actionDefinitionV1.js';
import type { AutomationActionConsentTrigger } from '../../automations/automationActionTriggerV1.js';
import { AutomationPullRequestTriggerSchema, type AutomationPullRequestTrigger } from '../../automations/pullRequestTrigger.js';
import { admitAgentStartV1, readAgentMachineReachRefusalV1, type AgentStartContextV1 } from '../../account/settings/admitAgentStartV1.js';
import { SessionAgentSpawnPolicyV1StrictSchema } from '../../account/settings/sessionAgentSpawnPolicyV1.js';
import { bindWorkflowLeafInputsV1, materializeWorkflowAcceptedSnapshotV1, materializeWorkflowDefinitionAuthorityV1, readArmedWorkflowCopyV1, validateWorkflowSessionContentPlacementV1, readWorkflowRunLeafStartRequestV1, type MaterializeWorkflowAcceptedSnapshotV1Input } from '../../workflows/materializeWorkflowAcceptedSnapshotV1.js';
import type { WorkflowSessionContentPlacementV1 } from '../../workflows/workflowSessionContentPlacementV1.js';
import { validateWorkflowDefinition } from '../../workflows/workflowValidationV1.js';
import type { WorkflowDefinitionV1 } from '../../workflows/workflowV1.js';
import type { WorkflowDefinitionCreateRequestV1 } from '../../workflows/actionsV1.js';
import { placeWorkflowPoolRunV1, resolveWorkflowProjectTargetMachineV1, WORKFLOW_ACTION_INVOCATION_DIRECTORY_V1, type WorkflowProjectTargetV1, type WorkflowRunsOnTargetV1 } from '../../workflows/workflowWorkspaceV1.js';
import { collectWorkflowLeavesV1, resolveWorkflowDestinationsV1 } from '../../workflows/workflowDestinationsV1.js';
import { assertWorkflowInputSessionsV1, resolveWorkflowRunStartInputsV1 } from '../../workflows/workflowStartPreparationV1.js';
import type { ActionExecutorDeps, WorkflowActionExecuteArgs } from './types.js';
import { admitActionAgentStartV1, isActionCallerOwnSessionV1, resolveActionAgentStartContextV1, withRequesterMachineReach } from './agentStartAdmission.js';
import type { readActionWorkflowInvocationContextV1 } from './workflowSessionScope.js';
import { normalizeAuthoredExecutableParticipantSelectionV1 } from '../../discussions/executableParticipants.js';
import type { ActionSessionAddressV1 } from '../sessionAddressV1.js';
import { randomBytes } from '@noble/hashes/utils.js';
import { signPrivateProvisionBrokerPressV1, type PrivateProvisionBrokerArmReferenceV1, type PrivateProvisionBrokerPressV1 } from '../../machines/managed/privateProvisionBrokerV1.js';
import { deriveAccountMlDsa65PublicKey } from '../../crypto/accountMlDsa65.js';
import { createCanonicalJsonSigningInput } from '../../crypto/canonicalJson.js';
import { computeSha256HexDigest } from '../../crypto/canonicalDigest.js';
import type { RequesterRolesV1 } from '../../prompts/roles/requesterRolesV1.js';
import { listStepsFailingWithoutAccountKeysV1 } from '../../workflows/workflowSessionContentPlacementV1.js';
import type { AutomationRunLifecycleSource } from '../../automations/automationRunLifecycle.js';
import { ManagedPowerInputV1Schema, ManagedDeleteInputV1Schema } from '../../machines/managed/actionsV1.js';
import { hasPresentUserActionConsentV1 } from '../decisionAuthority.js';
import type { ManagedMachineV1 } from '../../machines/managed/managedMachineV1.js';
import { readMachineRequestReachabilityFailureCodeV1, type MachineRequestReachabilityFailureCodeV1 } from '../../machines/machineReachabilityV1.js';
import { areServerProfileIdentifiersEquivalent } from '../../features/payload/capabilities/serverIdentityCapabilities.js';
import { parseActionExecuteFailure, projectActionExecuteFailure, type ActionExecuteFailure } from '../actionExecutionResult.js';
import { normalizeActionExecutorThrownError } from './resultProjection.js';
import { normalizeWorkflowActionThrownError, parseWorkflowActionInput } from './workflowAccountActions.js';
import { createActionExecuteFailureError } from '../actionExecutionResult.js';
import type { WorkflowActionFailureV1 } from '../../workflows/workflowProgressV1.js';
import type { WorkflowApprovedOperationV1 } from '../../actions/approvedOperationV1.js';
import { readWorkflowOnceScheduleConsent } from './deploymentRoleChild.js';
import { z } from '../../zodRuntimePolicy.js';
import { SessionGoalRolePolicyDecisionV1Schema, type SessionExecutionRunRolePolicyRequestV1, type SessionGoalGetRequestV1, type SessionGoalRolePolicyDecisionV1 } from '../../sessions/work/state/sessionWorkStateRpc.js';
import type { ActionsSettingsV1 } from '../actionSettings.js';
import { projectNativeJsonValueForTransport, sameStrictJsonValue, StrictJsonValueSchema } from '../../json/strictJsonValue.js';
import { artifactSavedByFromActionContextV1 } from '../../artifacts/artifactBinaryV1.js';
import { projectWorkflowActorConsentWorkspace, readWorkflowTriggerActionConsent, readWorkflowTriggerActorConsentSteps, readWorkflowTriggerRoleRefusal,
  type WorkflowActorConsentPlacement } from './workflowTriggerConsent.js';
import { readActionAutomationExecutionMachineV1 } from './actionSettlement.js';
import type { WorkflowApprovedOperationNativeAccountV1 } from './workflowRunActions.js';
import type { WorkflowDefinitionMetadataV1, WorkflowDefinitionSavedByV1 } from '../../workflows/workflowDefinitionV1.js';
import type { ProviderConnectionsCatalogSnapshotV1 } from '../../providers/connections/catalogSchemasV1.js';
import { readRunProviderVersionsV1 } from '../../workflows/workflowRunProvidersV1.js';
import { readWorkflowRunSignInNeedsV1 } from '../../workflows/workflowRunSignInsV1.js';
import { createWorkflowTriggerRenewalRequestV1, listArmedSavedWorkflowsV1, mayRenewArmedWorkflowV1, readArmedWorkflowHolderV1, readHeldStartRenewalV1, selectWorkflowActionChoicesV1, type ArmedWorkflowCopyV1, type ArmedWorkflowVersionsV1 } from '../../workflows/armedWorkflowCopyV1.js';
import { resolveInitialDeploymentApprovalV1 } from '../../deployments/deploymentApprovalScopeV1.js';
import { DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1 } from '../../deployments/deploymentActionIdsV1.js';
import { readDeploymentBackupOccurrenceV1 } from '../../workflows/builtins/backupExamples.js';
import { DeploymentEnvironmentGetInputV1Schema } from '../../deployments/deploymentActionsV1.js';
import { WORKFLOW_TRIGGER_SET_STORAGE_NAME, workflowTriggerDisplayNameV1 } from '../../workflows/workflowStepLabel.js';
import type { ApprovalRequestDecideInputSchema } from '../specs/approvals.js';
import type { ActionAutomationAllowConsentV1, ActionAutomationSelectedTriggerV1,
  ActionAutomationTriggerReferenceV1, ActionAutomationConsentResolutionV1 } from './actionAutomationAdmission.js';
import type { ActionAutomationConsentReviewV1 } from '../../approvals/approvalAutomaticChecks.js';
import { WORKFLOW_TRIGGER_ADD_ACTION_ID, WORKFLOW_TRIGGER_UPDATE_ACTION_ID, WORKFLOW_TRIGGER_REMOVE_ACTION_ID,
  type WorkflowTriggerMutationActionId } from '../workflowTriggerActionIds.js';

type Caller = WorkflowActionExecuteArgs['context'];
type AdmittedSessionWrite = Readonly<{
  sessionId: string; project: WorkflowProjectTargetV1; authority?: AgentStartContextV1;
  onComplete?: WorkflowTriggerContextV1['onComplete'];
}>;
/** Opens the Run's own Action step that asks for this write; null for every other caller. */
type ReadRunActionStep = () => ReturnType<typeof readActionWorkflowInvocationContextV1>;
type WorkflowTriggerWriteResult = ReturnType<typeof WorkflowTriggerWriteResultV1Schema.parse>;

export type WorkflowActorConsentSelection = Readonly<{
  workflow: string;
  workflowRevision: number;
  matching: Omit<NonNullable<WorkflowTriggerContextV1['actorConsent']>, 'agentSteps'>;
  /** Own consent identity selected once by the host's consentFor index. */
  saved?: Readonly<{ automationId: string; triggerId: string; workflowRevision: number }>;
}>;
export type WorkflowActorConsentReadSelection = WorkflowActorConsentSelection & Readonly<{
  resolvePlacement: () => Promise<WorkflowActorConsentPlacement>;
}>;
export type WorkflowActorConsentReference = Readonly<{
  automationId: string;
  triggerId: z.infer<typeof AutomationTriggerIdSchema>;
  triggerRevision: number;
  workflowRevision: number;
}>;

function actorConsentMatching(selection: Pick<WorkflowActorConsentSelection, 'matching'>) {
  return { ...selection.matching, actionIds: [...new Set(selection.matching.actionIds)].sort() };
}

type WorkflowTriggerWrittenRow = AutomationDefinitionDetail & Readonly<{
  /** Custody saved by the Account host during this write. */
  savedArmedWorkflow?: ArmedWorkflowVersionsV1;
}>;

export type WorkflowTriggerAutomationOperations = Readonly<{
  list: (input: Readonly<Partial<AutomationDefinitionListRequest>>) => Promise<AutomationDefinitionListResponse>;
  listDetails: (input: Readonly<Partial<AutomationDefinitionListRequest>>) => Promise<AutomationDefinitionDetailsResponse>;
  readTriggerEventDeclarations?: (input: AutomationTriggerEventDeclarationsRequest) => Promise<AutomationTriggerEventDeclarationsResponse>;
  get: (automationId: string, options?: Readonly<{ dataViewReview: true }>) => Promise<AutomationDefinitionDetail | null>;
  /** Awaited encoding adapters re-run this owner-supplied check immediately before transport. */
  create: (input: AutomationDefinitionCreateRequest, beforeWrite?: () => Promise<void>, signal?: AbortSignal) => Promise<WorkflowTriggerWrittenRow>;
  reconcile: (automationId: string, input: AutomationDefinitionReconcileRequest,
    current?: AutomationDefinitionDetail, beforeWrite?: () => Promise<void>, signal?: AbortSignal) => Promise<WorkflowTriggerWrittenRow>;
  delete: (automationId: string, current?: AutomationDefinitionListResponse['automations'][number], signal?: AbortSignal) => Promise<AutomationDeleteResponse>;
  runNow?: (automationId: string, options?: Readonly<Pick<WorkflowTriggerRunNowRequestV1, 'idempotencyKey' | 'scheduledSocialPostId'> & { privateProvisionPress?: PrivateProvisionBrokerPressV1 }>, caller?: Caller) => Promise<AutomationV3RunMutationResponse>;
}>;
/** Associated trigger content borrows the admitted Workflow Artifact's existing mode and key. */
type WorkflowArtifactAssociatedContentV1 = Readonly<{ t: 'plain'; v: unknown } | { t: 'encrypted'; c: string }>;
export type WorkflowTriggerWorkflowContentV1 = Readonly<{
  revision: ArtifactRevisionV1;
  sealAssociatedContent(value: unknown): Promise<WorkflowArtifactAssociatedContentV1>;
  openAssociatedContent(content: WorkflowArtifactAssociatedContentV1): Promise<unknown>;
}>;
export type WorkflowTriggerArmInput = Readonly<{
  automationId: string;
  templateVersion: number;
  armingCustody: NonNullable<WorkflowTriggerAddRequestV1['armingCustody']>;
  resources: AutomationArmingGrantV1['resources'];
}> & (Readonly<{
  context: WorkflowTriggerContextV1;
  presetTarget: NonNullable<AutomationStoredWorkflowDefinitionRecipeV2['presetTarget']>;
  /** The Workflow and those inside it as this save opened them, for the sealed start. */
  workflowCopy: ArmedWorkflowCopyV1;
  roles?: RequesterRolesV1;
  armingIssuer?: 'private_provision_broker';
  scheduled?: Readonly<{ triggerId: z.infer<typeof AutomationTriggerIdSchema>;
    trigger: AutomationScheduleTriggerInput; withdrawalPublicKey: string }>;
}> | Readonly<{
  context: Readonly<{ observationOnly: AutomationObservationOnlyDefinitionV1; cloudDataView: AutomationCloudDataViewTarget;
    hostedDeliverySelection?: HostedDataViewDeliverySelectionV1 }>;
  presetTarget: undefined;
}>);

class PlacedWorkflowSourceUnavailable extends Error {
  constructor(readonly code: MachineRequestReachabilityFailureCodeV1, cause: unknown) {
    super(code, { cause });
  }
}

type PrivateGscSchedule = NonNullable<WorkflowTriggerContextV1['privateGscSchedule']>;

export type PreparePrivateGscSchedule = (input: Readonly<{
  cloudGrowth: Extract<AutomationCloudGrowthTarget, { jobKind: 'gsc_sync' }>;
  automationId: string;
  triggerId: string;
  triggerRevision: number;
  enrollment?: PrivateGscSchedule['enrollment'];
  schedule: Extract<Extract<WorkflowTriggerAddRequestV1['trigger'], { kind: 'schedule' }>['schedule'], { kind: 'interval' }>;
}>, signal?: AbortSignal) => Promise<Readonly<{ startsAt: number; enrollment: PrivateGscSchedule['enrollment'] }>>;

export type WorkflowTriggerActionsDependencies = Readonly<{
  preparePrivateGscSchedule?: PreparePrivateGscSchedule;
  withdrawPrivateGscSchedule?: (arm: PrivateGscSchedule, signal?: AbortSignal) => Promise<void>;
  /** Ends the stored Search Console access itself. Pausing keeps it; removing the schedule ends it. */
  withdrawPrivateGscAccess?: (enrollment: PrivateGscSchedule['enrollment'], signal?: AbortSignal) => Promise<void>;
  automations: WorkflowTriggerAutomationOperations;
  listContributedActionDefinitions?: (selection: Readonly<{ id: QualifiedPluginActionId }>, caller?: Caller,
    placement?: WorkflowProjectTargetV1) =>
    readonly ActionDefinitionSummaryV1[] | Promise<readonly ActionDefinitionSummaryV1[]>;
  nativeAccount?: WorkflowApprovedOperationNativeAccountV1;
  /** Existing Home-bound Session-list transport; the shared resolver owns current led access. */
  sessionList?: ActionExecutorDeps['sessionList'];
  sessionRead?: ActionExecutorDeps['sessionRead'];
  resolveAgentStartContext?: ActionExecutorDeps['resolveAgentStartContext'];
  resolveServerProfileScopeId?: ActionExecutorDeps['resolveServerProfileScopeId'];
  openContext: (automation: AutomationDefinitionDetail) => Promise<unknown>;
  /** This device tried the Account's current key and every earlier one, so content that doesn't open here opens nowhere else either. */
  holdsEveryAccountKey?: () => Promise<boolean>;
  /** Prepares one scoped arm from the exact definition that this Action will write. */
  prepareArm?: (input: WorkflowTriggerArmInput, signal?: AbortSignal) => Promise<AutomationArmingGrantV1 | null>;
  /** Hands a changed Workflow's new version to its Broker, before the earlier one is turned off. */
  registerPrivateProvisionArm?: (arm: Extract<AutomationArmingGrantV1, { issuerMode: 'private_provision_broker' }>['brokerArm'], signal?: AbortSignal) => Promise<void>;
  withdrawPrivateProvisionArm?: (arm: NonNullable<WorkflowTriggerContextV1['privateProvisionArm']>, signal?: AbortSignal) => Promise<void>;
  /** This Account's device renews a sealed start by itself: who holds it stays the same, and a save that can't finish changes nothing. */
  automaticRenewal?: Readonly<{ accountId: string }>;
  /** This Account's current Off and Ask choices. Read only for a sealed start whose Workflow runs a built-in Action. */
  readActionsSettings?: () => Promise<ActionsSettingsV1>;
  /** This Account's current Provider connections. Read only for a sealed start whose steps name one. */
  readProviderConnections?: () => Promise<ProviderConnectionsCatalogSnapshotV1>;
  readRequesterRoles?: (roleIds: ReadonlySet<string>, signal?: AbortSignal) => Promise<RequesterRolesV1>;
  sealContext: (input: Readonly<{ automationId: string; templateVersion: number; context: WorkflowTriggerContextV1;
    caller?: Caller; deploymentEnvironment?: AutomationStoredWorkflowDefinitionRecipeV2['deploymentEnvironment'];
  }>) => Promise<AutomationStoredWorkflowDefinitionRecipeV2>;
  newId: (kind: 'automation' | 'trigger') => string;
  /** One authorized current-definition read supplies both execution content and display provenance. */
  resolveWorkflow: (ref: string, selection?: Readonly<{ project?: WorkflowProjectTargetV1; caller?: Caller }>) => Promise<Readonly<{
    definition: WorkflowDefinitionV1; revision?: Readonly<{ headerVersion: number; bodyVersion: number }>;
    savedBy?: WorkflowDefinitionSavedByV1; savedAt?: number; owner?: ArtifactOwnerV1;
    metadata?: WorkflowDefinitionMetadataV1; version?: number | string;
  }>>;
  /** Optional batched current-definition read; list() prefers this for unique saved workflow refs. */
  resolveWorkflows?: (refs: readonly string[]) => Promise<ReadonlyMap<string, PromiseSettledResult<Readonly<{
    definition: WorkflowDefinitionV1; revision?: Readonly<{ headerVersion: number; bodyVersion: number }>;
    savedBy?: WorkflowDefinitionSavedByV1; savedAt?: number;
  }>>>>;
  /** Authorized header projection, in request order. An unavailable revision cannot prove currentness. */
  readWorkflowChildBodyVersions?: (artifactIds: readonly string[], signal?: AbortSignal) => Promise<readonly (number | undefined)[]>;
  /** Authorized Artifact grant transport; visibility policy remains shared with Run admission. */
  resolveWorkflowTeamIds?: (artifactId: string) => Promise<readonly string[]>;
  resolveWorkflowContent?: (workflowId: string) => Promise<WorkflowTriggerWorkflowContentV1>;
  /** Session transport authorizes and opens the Session; callers cannot choose placement. */
  resolveSession?: (sessionId: string, caller?: Caller, options?: Readonly<{
    checkNativeGoalOwner: boolean;
    rolePolicy?: SessionExecutionRunRolePolicyRequestV1;
  }>) => Promise<Readonly<{
    project: WorkflowProjectTargetV1; nativeGoalOwner: boolean | null;
    rolePolicy?: SessionGoalRolePolicyDecisionV1;
    /** Current Session-owned execution facts, used when converting its retained Automation. */
    executionSelection?: WorkflowDefinitionV1['defaults'];
  }>>;
  resolveRunTrigger?: (runId: string) => Promise<Readonly<{ sessionId: string; triggerId: string; automationId: string }> | null>;
  /** Exact authorized Run read; no caller-created lifecycle or placement facts. */
  resolveRunSource?: (source: AutomationRunLifecycleSource, caller?: Caller) => Promise<Readonly<{ terminal: boolean }>>;
  /** Authenticated Home row read; inline managed Actions never acquire caller-selected controller placement. */
  resolveManagedMachine?: (input: Readonly<{ homeId: string; managedId: string }>, caller?: Caller) => Promise<ManagedMachineV1>;
  /** Current owner of the Preset a person is choosing; a saved Trigger keeps it beside the Preset ID. */
  readPresetOwner?: (input: Readonly<{ homeId: string; presetId: string }>, caller?: Caller) => Promise<ArtifactOwnerV1>;
  resolveMaterializer?: (target: WorkflowProjectTargetV1, caller: Caller) => Promise<Pick<MaterializeWorkflowAcceptedSnapshotV1Input, 'effects' | 'roleSelection'>>;
  /** The legacy owner supplies its typed conversion; no second mapping here. */
  convertLegacy?: (automation: AutomationDefinitionDetail, caller?: Caller) => Promise<Readonly<{ target: TriggerTargetV1; context: WorkflowTriggerContextV1;
    project?: WorkflowProjectTargetV1 }>>;
  /** Framing and authenticated Account mode only; never opens retained private content. */
  requiresLegacyReview?: (automation: AutomationDefinitionDetail) => Promise<boolean>;
  openPullRequestTrigger?: (automation: AutomationDefinitionDetail,
    trigger: Extract<AutomationDefinitionDetail['triggers'][number], { kind: 'prComment' | 'ciFailed' }>) => Promise<AutomationPullRequestTrigger>;
  openSessionLifecycleTrigger?: (automation: AutomationDefinitionDetail,
    trigger: Extract<AutomationDefinitionDetail['triggers'][number], { kind: 'sessionLifecycle' }>) => Promise<import('../../automations/automationTriggerDefinition.js').AutomationSessionLifecycleTrigger>;
  prepareBirthTrigger?: (automationId: string, triggerId: string, trigger: AutomationTriggerDefinitionInput) => Promise<AutomationTriggerDefinitionInput>;
  openActionTrigger?: (automation: AutomationDefinitionDetail,
    trigger: Extract<AutomationDefinitionDetail['triggers'][number], { kind: 'action' }>) => Promise<import('../../automations/automationActionTriggerV1.js').AutomationActionTrigger>;
  openOwnActionTrigger?: (reference: ActionAutomationSelectedTriggerV1) => Promise<import('../../automations/automationActionTriggerV1.js').AutomationActionTrigger>;
  readCarriedActionTrigger?: (reference: ActionAutomationSelectedTriggerV1) => import('../../automations/automationActionTriggerV1.js').AutomationActionTrigger;
  openSharedActionTrigger?: (reference: ActionAutomationSelectedTriggerV1, caller: Caller)
    => Promise<import('../../automations/automationActionTriggerV1.js').AutomationActionTrigger>;
  openPluginEventTrigger?: (automation: AutomationDefinitionDetail,
    trigger: Extract<AutomationDefinitionDetail['triggers'][number], { kind: 'pluginEvent' }>) => Promise<AutomationEventTriggerDefinitionStoredPayloadV1>;
  pullRequests?: Readonly<{
    listLinks: (sessionId: string, caller?: Caller) => Promise<SessionPullRequestLinkV1[]>;
    attach: (input: Readonly<{ sessionId: string; automationId: string; triggerId: string; triggerRevision: number;
      triggerKind: 'prComment' | 'ciFailed'; pullRequest: AutomationPullRequestTrigger['pullRequest'] }>, caller?: Caller) => Promise<void>;
    removeTrigger: (input: Readonly<{ sessionId: string } & (
      { triggerId: string; automationId?: never } | { automationId: string; triggerId?: string }
    )>, caller?: Caller) => Promise<void>;
  }>;
}>;

export interface WorkflowTriggerActions {
  /** Host-private selected envelope reader; no editor projection or Workflow resolution. */
  prepareActionMatching(accountId: string): ActionAutomationPrepareMatchingV1;
  /** This Account's own rules opened for a computer that can't open them. One that doesn't open is left out. */
  openOwnActionTriggers(references: readonly ActionAutomationSelectedTriggerV1[]): Promise<import('../../automations/automationActionTriggerV1.js').OpenedActionTriggerV1[]>;
  prepareMutation: (args: WorkflowActionExecuteArgs<WorkflowTriggerMutationActionId>)
    => Promise<Pick<Caller, 'workflowTriggerMutationAdmission'>>;
  readActorConsent: (input: WorkflowActorConsentReadSelection & Readonly<{
    /** The canonical action-trigger owner supplies the revision update arm. */
    consentTrigger: AutomationActionConsentTrigger & Readonly<{ enabled: boolean }>;
  }>, caller: Caller) => Promise<Readonly<{ current: false; review?: ActionAutomationConsentReviewV1 }> | (WorkflowActorConsentReference & Readonly<{ current: true }>)>;
  saveActorConsent: (input: WorkflowActorConsentSelection & WorkflowActorConsentPlacement & Readonly<{
    consentTrigger: AutomationActionConsentTrigger & Readonly<{ enabled: boolean }>;
    decisionInput: z.infer<typeof ApprovalRequestDecideInputSchema>;
  }>, caller: Caller) => Promise<WorkflowActorConsentReference>;
  readWorkflowTriggerEvents: (input: Readonly<{ workflow: string; intendedTriggers?: readonly WorkflowIntendedTriggerV1[] }>)
    => Promise<readonly WorkflowTriggerEventDeclarationV1[]>;
  runNow: (raw: WorkflowTriggerRunNowRequestV1, caller?: Caller) => Promise<AutomationV3RunMutationResponse>;
  readWorkflowSummaries: (workflowDefinitionIds: readonly string[]) => Promise<ReadonlyMap<string, Readonly<{
    triggers: readonly WorkflowTriggerSummaryInputV1[]; nextRunAt: number | null;
  }>>>;
  listSubjects: (raw: WorkflowSubjectsListRequestV1) => Promise<WorkflowSubjectsListResultV1>;
  list: (raw: WorkflowTriggerListRequestV1, caller?: Caller, options?: Readonly<{ triggerSetsOnly?: true }>) => Promise<ReturnType<typeof WorkflowTriggerListResultV1Schema.parse>>;
  /** Called by definition Create with the accepted Artifact data. */
  saveWorkflowSchedule: (input: NonNullable<WorkflowDefinitionCreateRequestV1['schedule']> & Readonly<{
    definitionId: string; definition: WorkflowDefinitionV1; metadata: WorkflowDefinitionCreateRequestV1['metadata'];
    owner?: ArtifactOwnerV1;
  }>, caller?: Caller) => Promise<void>;
  add: (raw: WorkflowTriggerAddRequestV1, caller?: Caller, readRunActionStep?: ReadRunActionStep) => Promise<WorkflowTriggerWriteResult>;
  update: (raw: WorkflowTriggerUpdateRequestV1, caller?: Caller) => Promise<WorkflowTriggerWriteResult>;
  remove: (raw: WorkflowTriggerRemoveRequestV1, caller?: Caller) => Promise<ReturnType<typeof WorkflowTriggerRemoveResultV1Schema.parse>>;
  removeForWorkflow: (workflow: string, caller?: Caller) => Promise<ActionExecuteFailure | undefined>;
  /** The Account's Allow ended: every Workflow a Broker may still start is turned off, or stays marked as not turned off yet. */
  turnOffPrivateProvisionWorkflows: (caller?: Caller) => Promise<void>;
  prepareSessionInitialTriggers: (input: Readonly<{
    initialTriggers: readonly SessionInitialTriggerV1[]; project: WorkflowProjectTargetV1; preparedFinalSessionId: string; caller?: Caller;
  }>) => Promise<SessionInitialTriggerAdmissionV1[]>;
  sessionList: (raw: SessionTriggerListRequestV1, caller?: Caller) => Promise<ReturnType<typeof SessionTriggerListResultV1Schema.parse>>;
  sessionAdd: (raw: SessionTriggerAddRequestV1, caller?: Caller) => Promise<WorkflowTriggerWriteResult>;
  sessionRemove: (raw: SessionTriggerRemoveRequestV1, caller?: Caller) => Promise<WorkflowTriggerWriteResult>;
  /** Native Goal handoff uses the incumbent Session trigger writer. */
  removeSessionKeepGoingTriggers: (raw: SessionTriggerListRequestV1, caller?: Caller) => Promise<void>;
}

/** Both Account hosts bind their workspace reader to this one consent owner. */
export function createWorkflowActorConsentPortV1(options: Readonly<{
  actions: Pick<WorkflowTriggerActions, 'readActorConsent' | 'saveActorConsent' | 'prepareActionMatching'>;
  accountId: string;
  resolveProject(context: Caller): Promise<WorkflowProjectTargetV1 | undefined>;
}>): Readonly<{
  resolveConsent(args: Readonly<{ selection: ActionAutomationSelectedTriggerV1; context: Caller }>): Promise<ActionAutomationConsentResolutionV1>;
  allowConsent(args: Parameters<ActionAutomationAllowConsentV1>[0] & Readonly<{ executionContext: Caller }>): Promise<ActionAutomationTriggerReferenceV1>;
  prepareMatching: ActionAutomationPrepareMatchingV1;
}> {
  const resolvePlacement = async (context: Caller): Promise<WorkflowActorConsentPlacement> => {
    const machineId = readActionAutomationExecutionMachineV1(context);
    if (!machineId) refuse('target_unavailable');
    const target = context.externalActionTarget;
    const explicitProject = target?.kind === 'machine' ? target.project : undefined;
    if (explicitProject && explicitProject.machineId !== machineId) refuse('target_unavailable');
    const project = explicitProject ?? await options.resolveProject(context);
    return project?.machineId === machineId ? { project } : { machineId };
  };
  const selectionInput = (selection: ActionAutomationSelectedTriggerV1) => {
    const saved = selection.consent?.row;
    return { workflow: selection.workflowId, workflowRevision: selection.workflowRevision,
      matching: { actionIds: [...selection.actionIds], phase: selection.phase,
        ...(selection.subject ? { subject: selection.subject } : {}) },
      ...(saved ? { saved: { automationId: saved.automationId, triggerId: saved.triggerId,
        workflowRevision: saved.consentedWorkflowRevision ?? saved.workflowRevision } } : {}),
      consentTrigger: { kind: 'action' as const, enabled: true,
        consentFor: { automationId: selection.automationId, triggerId: selection.triggerId },
        consentedWorkflowRevision: selection.workflowRevision },
    };
  };
  const reference = (selection: ActionAutomationSelectedTriggerV1, saved: WorkflowActorConsentReference): ActionAutomationTriggerReferenceV1 => {
    const { consent: _consent, subject: _subject, ...matching } = selection;
    return { ...matching, automationId: saved.automationId, triggerId: saved.triggerId,
      triggerRevision: saved.triggerRevision, workflowRevision: saved.workflowRevision, ownerAccountId: options.accountId,
      consentFor: { automationId: selection.automationId, triggerId: selection.triggerId },
      consentedWorkflowRevision: saved.workflowRevision };
  };
  return {
    prepareMatching: options.actions.prepareActionMatching(options.accountId),
    async resolveConsent({ selection, context }) {
      if (!selection.consent?.row) return { current: false };
      // A native terminal Event has Machine context. Its Account-bound port supplies the actor.
      const actor = context.runtimeAccountId === undefined ? { ...context, runtimeAccountId: options.accountId } : context;
      const current = await options.actions.readActorConsent({ ...selectionInput(selection),
        resolvePlacement: () => resolvePlacement(actor) }, actor);
      return current.current ? { current: true, row: reference(selection, current) } : current;
    },
    async allowConsent({ selection, context, executionContext, decisionInput }) {
      const saved = await options.actions.saveActorConsent({ ...selectionInput(selection),
        ...await resolvePlacement(executionContext), decisionInput }, context);
      return reference(selection, saved);
    },
  };
}

/** Inline managed scope effects are identified from the incumbent executable target, never extra scope metadata. */
export function readManagedMachineTriggerAction(target: TriggerTargetV1) {
  if (target.kind !== 'inline' || target.definition.blocks.length !== 1) return null;
  const block = target.definition.blocks[0];
  if (block?.kind !== 'action' || (block.actionId !== 'machines.managed.power.set' && block.actionId !== 'machines.managed.delete')) return null;
  const input: Record<string, unknown> = {};
  for (const [key, binding] of Object.entries(block.input)) {
    if (binding.kind !== 'literal') return null;
    input[key] = binding.value;
  }
  const parsed = (block.actionId === 'machines.managed.delete' ? ManagedDeleteInputV1Schema : ManagedPowerInputV1Schema).safeParse(input);
  return parsed.success && parsed.data.when === 'after-idle'
    ? { actionId: block.actionId, input: parsed.data } : null;
}

/**
 * Members of a set's Environment see every after-deployment trigger in it. One may join only by naming the
 * Environment, or by editing the set's own check while it keeps watching that Environment.
 */
function joinsSharedChecksUnnamed(row: Pick<AutomationDefinitionDetail, 'deploymentEnvironment'>, trigger: Readonly<{ kind: string }>,
  edited?: Readonly<{ kind: string }>): boolean {
  const startsAfterDeployment = (item: Readonly<{ kind: string }>) => item.kind === 'pluginEvent'
    && isSuccessfulDeploymentReceiptEventV1(item as Parameters<typeof isSuccessfulDeploymentReceiptEventV1>[0] & typeof item);
  return row.deploymentEnvironment !== undefined && startsAfterDeployment(trigger)
    && !(edited && startsAfterDeployment(edited) && isEnvironmentDeploymentSucceededTriggerV1(trigger, row.deploymentEnvironment));
}

function refuse(code: string, details?: unknown): never {
  throw Object.assign(new Error(code), { code, ...(details === undefined ? {} : { details }) });
}
type TriggerWorkflowSource = Awaited<ReturnType<WorkflowTriggerActionsDependencies['resolveWorkflow']>>;

/** A computer that opens no Library runs the Workflow, and those inside it, exactly as this save read them. */
export async function readTriggerWorkflowCopy({ target, source, inputs, resolveWorkflow, readActionsSettings, readProviderConnections, readRequesterRoles, signal }: Readonly<{ target: TriggerTargetV1;
  source: TriggerWorkflowSource; inputs?: unknown; signal?: AbortSignal }> & Pick<WorkflowTriggerActionsDependencies,
  'resolveWorkflow' | 'readActionsSettings' | 'readProviderConnections' | 'readRequesterRoles'>) {
  const { definition, metadata, revision, savedBy, version } = source;
  const read = await readArmedWorkflowCopyV1({ definition,
    ...(target.kind === 'workflow' ? { target: { ref: target.ref,
      ...(metadata ? { metadata: { title: metadata.title, ...(metadata.description === undefined ? {} : { description: metadata.description }) } } : {}),
      ...(revision ? { revision, savedBy: savedBy ?? null } : {}), ...(version === undefined ? {} : { version }) } } : {}),
    readChild: ref => resolveWorkflow(formatWorkflowDefinitionRefV1(ref)) });
  if (!read.ok) refuse(read.error.code, read.error);
  const definitions = [definition, ...Object.values(read.copy.children).map(child => child.definition)];
  const actionChoices = readActionsSettings ? selectWorkflowActionChoicesV1(await readActionsSettings(), definitions) : undefined;
  const choices = { request: { source: definitions, inputs }, savedSources: [] };
  const { roleIds } = readWorkflowRunSignInNeedsV1(choices);
  const roles = await readScheduledWorkflowRoles(roleIds, readRequesterRoles, signal);
  const rolesDigest = readScheduledWorkflowRolesDigest(roleIds, roles);
  const { providerConnectionIds } = readWorkflowRunSignInNeedsV1({ ...choices, roles });
  const providerConnections = providerConnectionIds.size > 0 && readProviderConnections
    ? readRunProviderVersionsV1(providerConnectionIds, await readProviderConnections()) : undefined;
  const versions: ArmedWorkflowVersionsV1 = { ...(actionChoices ? { actionChoices } : {}), ...(providerConnections ? { providerConnections } : {}),
    ...(typeof rolesDigest === 'string' ? { rolesDigest } : {}), bodyVersions: Object.fromEntries(listArmedSavedWorkflowsV1(read.copy)
    .map(({ ref, bodyVersion }) => [ref, bodyVersion])) };
  return { workflowCopy: read.copy, versions, definitions, roles, rolesDigest };
}

async function readScheduledWorkflowRoles(roleIds: ReadonlySet<string>, readRequesterRoles: WorkflowTriggerActionsDependencies['readRequesterRoles'],
  signal?: AbortSignal): Promise<RequesterRolesV1 | undefined> {
  const roles = roleIds.size ? await readRequesterRoles?.(roleIds, signal) : undefined;
  if (!roles) return undefined;
  // The manual reader also supplies built-ins for a Workflow resolved on the receiving computer. Here the saved copy is already known.
  return {
    changes: roles.changes.status === 'ready' ? { status: 'ready', overrides: Object.fromEntries(
      Object.entries(roles.changes.overrides).filter(([roleId]) => roleIds.has(roleId))) } : roles.changes,
    own: roles.own.status === 'ready' ? { status: 'ready', entries: roles.own.entries.filter(({ roleId }) => roleIds.has(roleId)) } : roles.own,
    leftOut: roles.leftOut.filter(({ roleId }) => roleIds.has(roleId)),
  };
}

function readScheduledWorkflowRolesDigest(roleIds: ReadonlySet<string>, roles: RequesterRolesV1 | undefined): string | null | undefined {
  if (roleIds.size === 0) return undefined;
  if (roles?.changes.status !== 'ready' || roles.own.status !== 'ready') return null;
  const byId = <T extends { roleId: string }>(entries: readonly T[]) => [...entries].sort((a, b) => a.roleId < b.roleId ? -1 : a.roleId > b.roleId ? 1 : 0);
  return computeSha256HexDigest(createCanonicalJsonSigningInput({ ...roles,
    own: { ...roles.own, entries: byId(roles.own.entries) },
    leftOut: byId(roles.leftOut),
  }));
}
function refuseInput(code: NonNullable<NonNullable<Extract<WorkflowActionFailureV1, { errorCode: 'invalid_input' }>['details']>['code']>): never {
  return refuse('invalid_input', { code });
}
function assertHostedWorkflowSiteInput(siteId: string | null | undefined, inputs: WorkflowTriggerContextV1['inputs']): void {
  if (siteId != null && inputs?.siteId !== siteId) refuse('invalid_input');
}
function unresolvedWriteReceipt(cause: unknown): never {
  throw Object.assign(new Error('workflow_outcome_unresolved', { cause }), { code: 'workflow_outcome_unresolved' });
}
const PR_BINDING_FAILURE_PHASE = 'workflow.trigger.pr_binding';

function withPostWriteFailure<T extends object>(receipt: T & { postWriteFailure?: ActionExecuteFailure }, cause: unknown, phase: string) {
  const previous = receipt.postWriteFailure;
  const { automationNotices, ...failure } = (previous?.errorCode === MCP_WEBHOOK_REMOVAL_UNCONFIRMED
    || previous?.errorCode === GITHUB_WEBHOOK_REMOVAL_UNCONFIRMED ? previous : undefined)
    ?? parseActionExecuteFailure(cause)
    ?? (phase === PR_BINDING_FAILURE_PHASE
      ? projectPrBindingThrownError(cause)
      : normalizeWorkflowActionThrownError(cause, undefined, false, phase));
  return {
    ...receipt,
    postWriteFailure: { ...failure, ...(automationNotices && { automationNotices: [...automationNotices] }) },
  };
}

function readManagedWebhookRemovalWarning(code: string | undefined) {
  if (code === undefined) return undefined;
  // Every other code is why GitHub, or the way to it, refused.
  if (code !== MCP_WEBHOOK_REMOVAL_UNCONFIRMED) return {
    ok: false,
    errorCode: GITHUB_WEBHOOK_REMOVAL_UNCONFIRMED,
    error: 'The webhook could not be deleted at GitHub. Delete it in the repository settings under Webhooks.',
    details: { code },
  } satisfies ActionExecuteFailure;
  return {
    ok: false,
    errorCode: code,
    error: 'Revoke the webhook subscription at the MCP provider to finish cleanup.',
  } satisfies ActionExecuteFailure;
}

function withManagedWebhookRemovalWarning<T extends object>(receipt: T, code: string | undefined) {
  const postWriteFailure = readManagedWebhookRemovalWarning(code);
  return postWriteFailure ? { ...receipt, postWriteFailure } : receipt;
}

function projectPrBindingThrownError(cause: unknown) {
  const failure = normalizeActionExecutorThrownError(cause, PR_BINDING_FAILURE_PHASE);
  if (failure.errorCode !== 'action_failed') return projectActionExecuteFailure({ ok: false, ...failure });
  // Session resolution also raises host-authored Workflow refusals before dispatch.
  const workflowFailure = normalizeWorkflowActionThrownError(cause, undefined, false, PR_BINDING_FAILURE_PHASE);
  if (workflowFailure.errorCode !== 'storage_unavailable') return workflowFailure;
  // An uncoded binding exception supplies no storage diagnosis. Its raw text is private.
  return projectActionExecuteFailure({ ok: false, ...failure, error: failure.errorCode });
}

/** Shared host-routing predicate for trigger operations that consume Agent-start authority. */
export function isWorkflowTriggerAgentCallerV1(caller?: Caller) {
  return caller?.surface === 'agent' || caller?.actionCaller?.kind === 'session' || caller?.actionCaller?.kind === 'workflowRun'
    || caller?.actionCaller?.kind === 'automationRun';
}
function isSignedForBroker(row: Pick<AutomationDefinitionDetail, 'executionRecipe'>): boolean {
  return row.executionRecipe?.v === 2 && row.executionRecipe.privateProvisionArm === true;
}

function retainedTriggers(row: AutomationDefinitionDetail): AutomationTriggerReconcileExistingItem[] {
  return row.triggers.map((trigger) => ({ kind: 'existing', triggerId: trigger.id, expectedRevision: trigger.revision }));
}

async function automationRows<T>(readPage: (input: Readonly<Partial<AutomationDefinitionListRequest>>) => Promise<Readonly<{
  automations: readonly T[]; nextCursor: string | null;
}>>,
  filter: Readonly<Partial<AutomationDefinitionListRequest>>) {
  const rows: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await readPage({ ...filter, ...(cursor ? { cursor } : {}) });
    rows.push(...page.automations);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return rows;
}

async function selectedAutomationRows(readPage: WorkflowTriggerAutomationOperations['listDetails'], automationIds: readonly string[]) {
  const rows: AutomationDefinitionDetail[] = [];
  for (let offset = 0; offset < automationIds.length; offset += AUTOMATION_V3_DEFINITION_LIST_MAX_ITEMS) {
    rows.push(...await automationRows(readPage, {
      automationIds: automationIds.slice(offset, offset + AUTOMATION_V3_DEFINITION_LIST_MAX_ITEMS) }));
  }
  return rows;
}

type SavedHealthCheckReadDeps = Readonly<{
  automations: Pick<WorkflowTriggerAutomationOperations, 'listDetails'>;
  openPluginEventTrigger?: WorkflowTriggerActionsDependencies['openPluginEventTrigger'];
}>;

function readSavedHealthCheckRows(deps: SavedHealthCheckReadDeps, selection: NonNullable<AutomationDefinitionListRequest['healthCheckSources']>) {
  if (!deps.openPluginEventTrigger) refuse('source_unavailable');
  return automationRows(deps.automations.listDetails, { healthCheckSources: selection });
}

/** The Account's own checks that its Home runs for an Environment. The Home reads these, so nothing is opened. */
function readHomeHealthChecks(rows: readonly AutomationDefinitionDetail[]): WorkflowTriggerHomeHealthCheckV1[] {
  return rows.flatMap(row => row.triggers.flatMap(trigger => {
    if (trigger.kind !== 'pluginEvent' || !isHomeMonitorEventSourceV1(trigger) || trigger.triggerDefinitionEnvelope === null) return [];
    const stored = readHomeMonitorStoredAutomationDefinitionV1(trigger.triggerDefinitionEnvelope);
    if (!stored?.subject) return [];
    const result = readHomeMonitorResultV1(stored, trigger);
    return [{ automationId: row.id, triggerId: trigger.id, enabled: row.enabled && trigger.enabled,
      source: { v: 1, subject: stored.subject, checks: [readHomeMonitorHealthCheckV1(stored.definition, trigger.id)] },
      ...(result && { result }) }];
  }));
}

/** Open each admitted saved probe with its actual watcher and exact removal target. */
async function* openSavedHealthCheckCandidates(deps: SavedHealthCheckReadDeps,
  rows: readonly AutomationDefinitionDetail[], triggerIds?: ReadonlySet<string>) {
  if (!deps.openPluginEventTrigger) refuse('source_unavailable');
  for (const row of rows) {
    for (const trigger of row.triggers) {
      if (trigger.kind !== 'pluginEvent' || !isMachineHealthCheckEventSourceV1(trigger) || isHealthCheckSourceMovedToHomeV1(trigger, row.triggers)
        || (triggerIds !== undefined && !triggerIds.has(trigger.id))) continue;
      const definition = await deps.openPluginEventTrigger(row, trigger);
      // Transition listeners use these Events without defining saved probes.
      const source = HealthCheckSourceConfigV1Schema.safeParse(definition.sourceConfig);
      if (!source.success) continue;
      const sourceInstanceId = definition.sourceInstanceId;
      const saved = { sourceInstanceId, revision: workflowTriggerHealthSourceRevisionV1(row.id, trigger.id, trigger.revision),
        source: source.data, enabled: row.enabled && trigger.enabled,
        observer: trigger.observation.kind === 'checkpointedPull' ? trigger.observation.watcher : null,
        automationId: row.id, triggerId: trigger.id, templateVersion: row.templateVersion } satisfies WorkflowTriggerHealthSourceV1;
      yield { saved, triggerRevision: trigger.revision, sourceSelectorId: trigger.sourceSelectorId };
    }
  }
}

/** A lookup by source id selects the incumbent used by finite health Actions. */
export async function readSavedHealthCheckSourceSnapshotV1(deps: SavedHealthCheckReadDeps,
  selection: Pick<WorkflowSubjectsListRequestV1, 'sources'> = {}): Promise<ReadonlyMap<string, WorkflowTriggerHealthSourceV1>> {
  return selectSavedHealthCheckIncumbents(deps, await readSavedHealthCheckRows(deps, selection));
}

async function selectSavedHealthCheckIncumbents(deps: SavedHealthCheckReadDeps, rows: readonly AutomationDefinitionDetail[]) {
  const candidates = new Map<string, WorkflowTriggerHealthSourceV1>();
  for await (const { saved: candidate } of openSavedHealthCheckCandidates(deps, rows)) {
    const previous = candidates.get(candidate.sourceInstanceId);
    candidates.set(candidate.sourceInstanceId, preferWorkflowTriggerHealthSourceV1(previous, candidate));
  }
  return candidates;
}

/** Local checkpoint reader selects the exact installed Environment triggers before opening their definitions. */
export async function readSavedEnvironmentHealthCheckDefinitionsV1(deps: SavedHealthCheckReadDeps,
  selection: Readonly<{ environmentId: string; triggerIds: readonly string[]; machineId: string; installationId: string }>) {
  const { environmentId, machineId, installationId } = selection;
  const triggerIds = new Set(selection.triggerIds);
  const definitions = [];
  const rows = await readSavedHealthCheckRows(deps, { environmentId });
  for await (const { saved, triggerRevision, sourceSelectorId } of openSavedHealthCheckCandidates(deps, rows, triggerIds)) {
    if (!sourceSelectorId || saved.observer?.machineId !== machineId || saved.observer.machineInstallationId !== installationId
      || saved.source.subject.kind !== 'environment' || saved.source.subject.environmentId !== environmentId) continue;
    definitions.push({ sourceInstanceId: saved.sourceInstanceId, automationId: saved.automationId, triggerId: saved.triggerId,
      enabled: saved.enabled, triggerRevision, sourceSelectorId, checks: saved.source.checks });
  }
  return definitions;
}

async function scopedRows(automations: Pick<WorkflowTriggerAutomationOperations, 'list'>, sessionId: string | null = null,
  filter: Readonly<Partial<AutomationDefinitionListRequest>> = {}) {
  return (await automationRows(automations.list, { ...filter, ...(sessionId ? { scopeSessionId: sessionId } : {}) }))
    .filter((row) => (row.scopeSessionId ?? null) === sessionId);
}

/** Definition deletion needs the Automation census, not private trigger context. */
export async function removeWorkflowTriggersForDefinition(
  automations: Pick<WorkflowTriggerAutomationOperations, 'list' | 'delete'>,
  workflow: string,
  signal?: AbortSignal,
): Promise<ActionExecuteFailure | undefined> {
  let postWriteFailure: ActionExecuteFailure | undefined;
  for (const row of await automationRows(automations.list, { workflowDefinitionId: workflow })) {
    if (row.workflowDefinitionId !== workflow) continue;
    const deleted = await automations.delete(row.id, row, signal);
    postWriteFailure ??= readManagedWebhookRemovalWarning(deleted.managedGithubRepositoryHookRemovalError);
  }
  return postWriteFailure;
}

/** Trigger semantics compose the one Automation owner; no trigger storage or claim policy lives here. */
export async function readWorkflowTriggerSessionCapabilities(
  read: (request: SessionGoalGetRequestV1) => Promise<unknown>,
  roleRequest?: SessionExecutionRunRolePolicyRequestV1,
): Promise<Readonly<{ nativeGoalOwner: boolean | null; rolePolicy?: SessionGoalRolePolicyDecisionV1 }>> {
  const goal = await read({ capabilitiesOnly: true });
  const nativeGoalOwner = goal !== null && typeof goal === 'object' && 'nativeGoalOwner' in goal
    && typeof goal.nativeGoalOwner === 'boolean' ? goal.nativeGoalOwner : null;
  if (nativeGoalOwner !== false || roleRequest === undefined) return { nativeGoalOwner };
  // The Role arm never waits for the runtime, so its incidental Goal bit
  // cannot establish native ownership. Only fallback admission needs Role policy.
  const role = await read({ capabilitiesOnly: true, rolePolicy: roleRequest });
  const decision = SessionGoalRolePolicyDecisionV1Schema.safeParse(role !== null
    && typeof role === 'object' && 'rolePolicy' in role ? role.rolePolicy : undefined);
  return { nativeGoalOwner, ...(decision.success ? { rolePolicy: decision.data } : {}) };
}

function resolveTriggerUpdateEnablement(row: AutomationDefinitionDetail, triggerId: string | undefined, enabled: boolean | undefined) {
  const enablingDisabledSet = triggerId !== undefined && enabled === true && !row.enabled;
  const setEnabled = enablingDisabledSet || (triggerId === undefined ? enabled ?? row.enabled : row.enabled);
  return { enablingDisabledSet, setEnabled };
}

const namesSession = (value: unknown, address: ActionSessionAddressV1) => [value].flat().some(choice => {
  if (sameStrictJsonValue(choice, address)) return true;
  const participant = normalizeAuthoredExecutableParticipantSelectionV1(choice);
  return participant?.kind === 'session' && sameStrictJsonValue(participant.session, address);
});

export function createWorkflowTriggerActions(deps: WorkflowTriggerActionsDependencies): WorkflowTriggerActions {
  const detachPullRequests = async (
    row: Pick<AutomationDefinitionListResponse['automations'][number], 'id' | 'scopeSessionId'> &
      Readonly<{ triggers: readonly Pick<AutomationTriggerListItem, 'id' | 'kind'>[] }>,
    caller?: Caller,
    triggerId?: string,
  ) => {
    if (!row.scopeSessionId || !row.triggers.some(item => (triggerId === undefined || item.id === triggerId)
      && (item.kind === 'prComment' || item.kind === 'ciFailed'))) return;
    await deps.pullRequests?.removeTrigger({ sessionId: row.scopeSessionId, automationId: row.id,
      ...(triggerId === undefined ? {} : { triggerId }) }, caller);
  };
  type SessionAdmission = Readonly<{ authority?: AgentStartContextV1;
    firingTrigger?: NonNullable<Awaited<ReturnType<NonNullable<WorkflowTriggerActionsDependencies['resolveRunTrigger']>>>>;
  }>;
  const readSessionAdmission = async (
    sessionId: string, caller?: Caller, removalTriggerId?: string,
  ): Promise<{ ok: true; admission: SessionAdmission } | { ok: false; code: string; details?: unknown }> => {
    caller?.signal?.throwIfAborted();
    if (!isWorkflowTriggerAgentCallerV1(caller)) return { ok: true, admission: {} };
    const admission = caller?.workflowTriggerMutationAdmission;
    const exact = admission?.actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID ? admission.exactFiringCleanup : undefined;
    if (exact && exact.lifetimeSessionId === sessionId && exact.triggerId === removalTriggerId) {
      return { ok: true, admission: { firingTrigger: {
        automationId: exact.automationId, triggerId: exact.triggerId, sessionId: exact.lifetimeSessionId,
      } } };
    }
    if (isActionCallerOwnSessionV1(caller, sessionId)) return { ok: true, admission: {} };
    const authority = caller ? await resolveActionAgentStartContextV1(deps, caller, sessionId) : null;
    caller?.signal?.throwIfAborted();
    const policy = SessionAgentSpawnPolicyV1StrictSchema.safeParse(caller?.sessionAgentSpawnPolicyV1);
    if (authority && 'ok' in authority) return { ok: false, code: authority.errorCode, details: authority.details };
    if (!authority || !policy.success) return { ok: false, code: 'target_unavailable' };
    if (authority.caller.kind === 'originless') return { ok: false, code: 'run_access_denied' };
    const admitted = admitAgentStartV1(policy.data, { kind: 'session_target', targetSessionId: sessionId }, authority);
    if (!admitted.ok) return { ok: false, code: admitted.refusal.code, details: admitted.refusal };
    return { ok: true, admission: { authority } };
  };
  const assertSessionAdmission = async (sessionId: string, caller?: Caller, removalTriggerId?: string) => {
    const admitted = await readSessionAdmission(sessionId, caller, removalTriggerId);
    if (!admitted.ok) refuse(admitted.code, admitted.details);
    return admitted.admission;
  };
  const session = async (sessionId: string, caller?: Caller, removalTriggerId?: string) => {
    const admission = await assertSessionAdmission(sessionId, caller, removalTriggerId);
    if (!deps.resolveSession) refuse('target_unavailable');
    const resolved = await deps.resolveSession(sessionId, caller, { checkNativeGoalOwner: false });
    return { ...resolved, ...admission };
  };
  const findRetained = (automationId: string, caller?: Caller) => {
    const admission = caller?.workflowTriggerMutationAdmission;
    const admitted = admission && 'row' in admission ? admission.row : undefined;
    return admitted?.id === automationId ? Promise.resolve(admitted) : deps.automations.get(automationId);
  };
  const readRetained = async (automationId: string, caller?: Caller) => {
    const row = await findRetained(automationId, caller);
    if (!row) refuse('content_unavailable');
    return row;
  };
  const read = async (automationId: string, sessionId: string | null = null, caller?: Caller) => {
    const row = await readRetained(automationId, caller);
    if ((row.scopeSessionId ?? null) !== sessionId) refuse('content_unavailable');
    return row;
  };
  const writeWithFreshRow = <T>(row: AutomationDefinitionDetail, write: (row: AutomationDefinitionDetail | null, reread: boolean) => Promise<T>,
    caller?: Caller, shouldReadAgain?: (error: unknown) => boolean): Promise<T> => write(row, false).catch(async (error: unknown) => {
    if (shouldReadAgain && !shouldReadAgain(error)) throw error;
    caller?.signal?.throwIfAborted();
    return write(await deps.automations.get(row.id), true);
  });
  const readRemovalSet = async (automationId: string, caller?: Caller) => {
    // The Account census also exposes Session-scoped Manual sets. Authorize
    // their scope without opening private recipes or requiring a live runtime.
    const row = await deps.automations.get(automationId);
    if (!row) refuse('content_unavailable');
    if (row.scopeSessionId) await assertSessionAdmission(row.scopeSessionId, caller);
    return row;
  };
  const opened = async (row: AutomationDefinitionDetail, _projectionOnly = false, caller?: Caller): Promise<Readonly<{
    target: TriggerTargetV1; context: WorkflowTriggerContextV1; placements?: NonNullable<WorkflowTriggerSetV1['legacy']>['placements'];
    storedContext?: unknown;
  }>> => {
    if (row.executionRecipe?.v !== 2) {
      if (await deps.requiresLegacyReview?.(row)) refuse('legacy_conversion_unsupported', { reason: 'review_required' });
      if (!deps.convertLegacy) refuse('legacy_conversion_unsupported', { reason: 'runtime_descriptor_unsupported' });
      return deps.convertLegacy(row, caller);
    }
    const context = AutomationStoredWorkflowDefinitionV2ReadSchema.safeParse(await deps.openContext(row));
    const target = readTriggerTargetV1(row, context.success ? context.data : null, { forEditing: true });
    if (!context.success || target.kind !== 'available') refuse('source_unavailable');
    const { hostedWorkflowSiteId } = row;
    const storedContext = context.data;
    return {
      target: target.target,
      context: hostedWorkflowSiteId === undefined ? storedContext : {
        ...storedContext, inputs: { ...storedContext.inputs, siteId: hostedWorkflowSiteId },
      },
      storedContext,
    };
  };
  /** A place on a named Machine. A Pool picks the Machine itself, so it never stands beside one. */
  const machinePlace = (machineId: string, { sessionPlacement, ...folder }: NonNullable<WorkflowTriggerContextV1['workspace']>): WorkflowProjectTargetV1 =>
    sessionPlacement?.kind === 'pool' ? refuse('source_unavailable')
      : { machineId, ...folder, ...(sessionPlacement ? { sessionPlacement } : {}) };
  /** The saved place, or none where the set names neither a Machine, a cloud computer nor a Pool. */
  const savedProject = (row: AutomationDefinitionDetail, context: WorkflowTriggerContextV1): WorkflowRunsOnTargetV1 | undefined => {
    const [assignment] = row.assignments;
    if (row.assignments.length === 1 && assignment) {
      if (!context.workspace) refuse('source_unavailable');
      return machinePlace(assignment.machineId, context.workspace);
    }
    const placement = context.workspace?.sessionPlacement;
    if (assignment || !placement) return undefined;
    if (placement.kind === 'preset') return { directory: WORKFLOW_ACTION_INVOCATION_DIRECTORY_V1, sessionPlacement: placement };
    return placement.kind === 'pool' ? { directory: WORKFLOW_ACTION_INVOCATION_DIRECTORY_V1, sessionPlacement: placement } : undefined;
  };
  const project = (row: AutomationDefinitionDetail, context: WorkflowTriggerContextV1) =>
    savedProject(row, context) ?? refuse('source_unavailable');
  const machineProject = (project: WorkflowRunsOnTargetV1 | undefined) => project?.machineId === undefined ? undefined : project;
  /** What a save reviews runs on the Run's own computer; until there is one, its setup or its Pool stands for it. */
  const reviewProject = (project: WorkflowRunsOnTargetV1): WorkflowProjectTargetV1 =>
    project.machineId !== undefined ? project : project.sessionPlacement.kind === 'pool'
      ? placeWorkflowPoolRunV1({ serverId: project.sessionPlacement.homeId, machineId: project.sessionPlacement.poolId }, project.sessionPlacement)
      : { directory: project.directory, machineId: project.sessionPlacement.presetId, sessionPlacement: project.sessionPlacement };
  const projectAssignments = (project: WorkflowRunsOnTargetV1 | undefined, current?: AutomationDefinitionDetail['assignments'][number]) =>
    project?.machineId === undefined ? [] : [{ machineId: project.machineId, enabled: current?.enabled ?? true,
      ...(current?.priority === undefined ? {} : { priority: current.priority }) }];
  const resolveSelectedWorkflow = (project: WorkflowRunsOnTargetV1 | undefined, caller: Caller | undefined) =>
    (ref: string) => deps.resolveWorkflow(ref, { project: machineProject(project), caller });
  const readTriggerEventDeclarations = async (
    events: readonly (WorkflowTriggerEventDeclarationV1 | WorkflowIntendedPluginEventV1)[],
  ): Promise<readonly WorkflowTriggerEventDeclarationV1[]> => {
    const pending = events.filter((event): event is WorkflowIntendedPluginEventV1 => 'observationTransport' in event);
    const readDeclarations = deps.automations.readTriggerEventDeclarations;
    if (pending.length && !readDeclarations) refuse('source_unavailable');
    const declared = pending.length && readDeclarations
      ? (await readDeclarations({ triggerEventDeclarations: pending })).triggerEvents : [];
    let pendingIndex = 0;
    return events.flatMap(event => {
      if (!('observationTransport' in event)) return [event];
      const declaration = declared[pendingIndex++];
      return declaration ? [declaration] : [];
    });
  };
  const readPluginEventDeclaration = async (trigger: Pick<Extract<AutomationTriggerDefinition, { kind: 'pluginEvent' }>, 'eventRef' | 'observationTransport'>) =>
    await readTriggerEventDeclarations([{ kind: 'pluginEvent', eventRef: trigger.eventRef, observationTransport: trigger.observationTransport }]);
  /** Where strangers write the text, somebody says once how the trigger's Runs act; nothing decides it for them. */
  const requireStrangerChoice = async (trigger: AutomationTriggerDefinition | undefined) => {
    // A sealed definition can't be read here; the Run start reads its choice.
    if (trigger?.kind !== 'pluginEvent' || !('sourceInstanceId' in trigger) || trigger.defaultApprovalProfileId !== undefined
      || !deps.automations.readTriggerEventDeclarations) return undefined;
    const events = await readPluginEventDeclaration(trigger);
    if (events.some(event => event.strangersCanWrite)) refuseInput('trigger_stranger_choice_required');
    return events;
  };
  /** Letting strangers' text start Runs that act by themselves is the person's choice, so an Agent's save of it asks them. */
  const letsStrangersStartUnasked = async (trigger: AutomationTriggerDefinition | WorkflowTriggerAddRequestV1['trigger'] | undefined,
    saved?: Readonly<{ row: AutomationDefinitionDetail; triggerId: string | undefined }>) => {
    if (trigger?.kind !== 'pluginEvent' || !('sourceInstanceId' in trigger) || trigger.defaultApprovalProfileId === undefined
      || trigger.defaultApprovalProfileId === EXTERNAL_RESTRICTED_APPROVAL_PROFILE_ID || !deps.automations.readTriggerEventDeclarations) return false;
    if (!(await readPluginEventDeclaration(trigger)).some(event => event.strangersCanWrite)) return false;
    const previous = saved?.row.triggers.find(item => item.id === saved.triggerId);
    if (!saved || previous?.kind !== 'pluginEvent' || !deps.openPluginEventTrigger) return true;
    // Editing something else about the same source keeps the answer already given for it.
    const answered = await deps.openPluginEventTrigger(saved.row, previous);
    return answered.defaultApprovalProfileId !== trigger.defaultApprovalProfileId || answered.sourceInstanceId !== trigger.sourceInstanceId
      || !sameStrictJsonValue(previous.eventRef, trigger.eventRef);
  };
  const readInlineTriggerEvents = async (target: TriggerTargetV1,
    triggers: readonly (AutomationTriggerDefinition | AutomationTriggerDetail)[],
    declared?: readonly WorkflowTriggerEventDeclarationV1[]) => {
    if (target.kind !== 'inline' || collectWorkflowTriggerEventReferencesV1(target.definition).length === 0) return undefined;
    if (declared) return declared;
    return readTriggerEventDeclarations(triggers.flatMap((trigger): (WorkflowTriggerEventDeclarationV1 | WorkflowIntendedPluginEventV1)[] => {
      if (trigger.kind === 'action' && 'phase' in trigger) return [createWorkflowActionTriggerEventDeclarationV1(trigger.phase)];
      if (trigger.kind !== 'pluginEvent') return [];
      return 'observationTransport' in trigger
        ? [{ kind: 'pluginEvent', eventRef: trigger.eventRef, observationTransport: trigger.observationTransport }]
        : [{ event: trigger.eventRef, payloadSchema: trigger.payloadSchema ?? null }];
    }));
  };
  const resolveTarget = async (target: TriggerTargetV1, validate = true, triggerEvents?: readonly WorkflowTriggerEventDeclarationV1[],
    resolveWorkflow = deps.resolveWorkflow) => {
    const source: Awaited<ReturnType<WorkflowTriggerActionsDependencies['resolveWorkflow']>> = target.kind === 'inline'
      ? { definition: target.definition } : await resolveWorkflow(target.ref);
    if (validate) {
      const checked = validateWorkflowDefinition(source.definition, { triggerEvents });
      if (!checked.valid) refuse('invalid_input', { code: 'invalid_trigger_target', issues: checked.issues });
    }
    return source;
  };
  const bindSavedTarget = (context: WorkflowTriggerContextV1, target: TriggerTargetV1, owner: ArtifactOwnerV1 | undefined) => {
    if (target.kind === 'inline') {
      delete context.workflowTarget;
      return;
    }
    const expectedOwner = parseWorkflowDefinitionRefV1(target.ref)?.kind === 'artifact'
      ? owner ?? refuse('source_unavailable') : null;
    context.workflowTarget = { workflowDefinitionId: target.ref, owner: expectedOwner };
  };
  const bindSavedPreset = async (context: WorkflowTriggerContextV1, caller?: Caller) => {
    delete context.presetTarget;
    const placement = context.workspace?.sessionPlacement;
    if (placement?.kind !== 'preset' || !deps.readPresetOwner) return;
    const { homeId, presetId } = placement;
    context.presetTarget = { homeId, presetId, owner: await deps.readPresetOwner({ homeId, presetId }, caller) };
    caller?.signal?.throwIfAborted();
  };
  const cacheWorkflowSources = (resolveWorkflow: WorkflowTriggerActionsDependencies['resolveWorkflow']): typeof resolveWorkflow => {
    const pendingBySource = new Map<string, ReturnType<typeof resolveWorkflow>>();
    return (ref, selection) => {
      const machineId = parseWorkflowDefinitionRefV1(ref)?.kind === 'plugin' ? selection?.project?.machineId : undefined;
      const key = machineId === undefined ? ref : JSON.stringify([machineId, ref]);
      let pending = pendingBySource.get(key);
      if (!pending) {
        pending = resolveWorkflow(ref, selection);
        pendingBySource.set(key, pending);
      }
      return pending;
    };
  };
  const resolveWorkflowSourcesForList = (refs: readonly string[]) => {
    const selection = new Set(refs);
    const batch = selection.size ? deps.resolveWorkflows?.([...selection]) : undefined;
    // Some projected rows never need the source (for example, legacy conversions).
    batch?.catch(() => undefined);
    return cacheWorkflowSources((ref, options) => {
      const machineId = parseWorkflowDefinitionRefV1(ref)?.kind === 'plugin' ? options?.project?.machineId : undefined;
      if (machineId !== undefined || !batch || !selection.has(ref)) return deps.resolveWorkflow(ref, options);
      return batch.then(sources => {
        const source = sources.get(ref);
        if (!source) refuse('source_unavailable');
        if (source.status === 'rejected') throw source.reason;
        return source.value;
      });
    });
  };
  type TriggerWrite = Readonly<{
    triggerId: string;
    trigger: AutomationTriggerDefinition | AutomationTriggerDefinitionInput;
    authoredFilterPath?: '/trigger/filter' | '/patch/trigger/filter';
  }>;
  const hasEnabledSchedule = (writes: readonly TriggerWrite[] = []) =>
    writes.some(({ trigger }) => trigger.kind === 'schedule' && 'enabled' in trigger && trigger.enabled);
  const assertTargetAccess = async (target: TriggerTargetV1, context: WorkflowTriggerContextV1,
    triggerEvents?: readonly WorkflowTriggerEventDeclarationV1[], triggerWrites: readonly TriggerWrite[] = [],
    caller?: Caller, targetProject?: WorkflowRunsOnTargetV1, sessionContentPlacement?: WorkflowSessionContentPlacementV1, acceptedDefinition?: WorkflowDefinitionV1,
    savedAudience?: string | null) => {
    for (const { trigger, authoredFilterPath } of triggerWrites) {
      if (trigger.kind !== 'action' || 'consentFor' in trigger) continue;
      // Structural headers are host output. A caller cannot author admission facts.
      if ('triggerDefinitionEnvelope' in trigger) refuseInput('trigger_definition_envelope_not_allowed');
      if (authoredFilterPath && trigger.filter) {
        const { invalidClauses, availableFields } = validateAutomationActionOccurrenceFilterV1(trigger.phase, trigger.filter);
        if (invalidClauses.length > 0) refuse('invalid_input', { code: 'invalid_trigger_target', issues: invalidClauses.map(index => ({
          code: 'invalid_condition',
          severity: 'error',
          path: `${authoredFilterPath}/all/${index}/field`,
          message: `That field is unavailable for ${trigger.phase} Action conditions. Remove the condition or choose from ${availableFields.join(', ')}.`,
        })) });
      }
      const { getActionSpec, isActionEffectHookableV1 } = await import('../actionSpecs.js');
      const subject = trigger.subject;
      let declaredPluginSubject = false;
      for (const actionId of trigger.actionIds) {
        const core = ActionIdSchema.safeParse(actionId);
        const contributed = core.success ? null : parseQualifiedPluginActionId(actionId);
        const contributedDefinition = contributed
          ? (await deps.listContributedActionDefinitions?.({ id: formatQualifiedPluginActionId(contributed) }, caller, machineProject(targetProject)))
            ?.find(definition => definition.id === actionId) : undefined;
        caller?.signal?.throwIfAborted();
        const spec = core.success ? getActionSpec(core.data) : contributedDefinition;
        if (!spec) refuse('target_unavailable');
        if (!isActionEffectHookableV1(spec.sideEffectClass)) refuseInput('invalid_trigger_target');
        if (subject?.kind === 'plugin' && contributed && contributedDefinition
          && isPluginAutomationActionSubjectV1(subject, { pluginId: contributed.pluginId,
            approvalScope: contributedDefinition.approvalScope })) {
          const kind = contributedDefinition.subjectKindDefinition;
          if (!kind) refuse('target_unavailable');
          const admitted = readPluginAutomationSubjectV1({ ...subject,
            subjectKinds: [{ pluginId: subject.pluginId, definition: kind }] });
          if (!admitted.ok) {
            if (admitted.code === 'subject_kind_unavailable') refuse('target_unavailable');
            refuseInput('invalid_trigger_target');
          }
          declaredPluginSubject = true;
        }
      }
      if (subject?.kind === 'plugin' && !declaredPluginSubject) refuse('target_unavailable');
    }
    const resolveWorkflow = resolveSelectedWorkflow(targetProject, caller);
    const resolved = await resolveTarget(target, true, triggerEvents, acceptedDefinition
      ? async () => ({ definition: acceptedDefinition })
      : resolveWorkflow);
    const source = target.kind === 'workflow' ? parseWorkflowDefinitionRefV1(target.ref) : null;
    if (sessionContentPlacement) {
      const refusal = await validateWorkflowSessionContentPlacementV1({
        root: resolved.definition,
        ...(source ? { sourceRef: formatWorkflowDefinitionRefV1(source) } : {}),
        readChild: ref => resolveWorkflow(formatWorkflowDefinitionRefV1(ref)),
      }, sessionContentPlacement);
      if (refusal) refuse(refusal.code, refusal.code === 'source_unavailable' ? undefined : refusal);
    }
    const resolveTeamIds = deps.resolveWorkflowTeamIds;
    if (source?.kind === 'artifact' && !resolveTeamIds) refuse('target_unavailable');
    const teamIds = source?.kind === 'artifact' && resolveTeamIds ? await resolveTeamIds(source.artifactId) : [];
    // An edit that leaves a set's audience alone keeps it, also after its Workflow gains or loses a Team; the Home judges each start.
    if (savedAudience === undefined || context.visibleTeamId !== savedAudience) {
      const visibility = resolveWorkflowRunVisibleTeamV1(teamIds, context.visibleTeamId);
      if (!visibility.ok) refuse(visibility.code);
      if (source?.kind === 'artifact') context.visibleTeamId = visibility.visibleTeamId;
    }
    return resolved;
  };
  /** What the trigger that directly started this Run has saved, when the Run's own step adds to that same Workflow. */
  const readStartingTriggerInputs = async (target: TriggerTargetV1, caller: Caller, readRunActionStep?: ReadRunActionStep) => {
    if (target.kind !== 'workflow') return undefined;
    const run = (await readRunActionStep?.())?.opened;
    if (run?.run.origin.kind !== 'automation' || run.acceptedContext.source.kind !== 'automation') return undefined;
    const { automationId, cause } = run.run.origin;
    if (cause?.kind !== 'trigger' || run.acceptedContext.source.definitionId !== target.ref) return undefined;
    const row = await deps.automations.get(automationId);
    // A trigger that was removed or changed since then no longer stands for the choice.
    if (!row?.triggers.some(trigger => trigger.id === cause.triggerId && trigger.revision === cause.triggerRevision)) return undefined;
    return (await opened(row, false, caller)).context.inputs;
  };
  const assertWrite = async (target: TriggerTargetV1, context: WorkflowTriggerContextV1, targetProject: WorkflowRunsOnTargetV1 | undefined, caller?: Caller, sessionId?: string, creatingSession = false, runNow = false, admittedSession?: AdmittedSessionWrite, triggerEvents?: readonly WorkflowTriggerEventDeclarationV1[], triggerWrites?: readonly TriggerWrite[], sessionContentPlacement?: WorkflowSessionContentPlacementV1, acceptedDefinition?: WorkflowDefinitionV1, savedAudience?: string | null,
    savesInputs = true, readRunActionStep?: ReadRunActionStep) => {
    const source = await assertTargetAccess(target, context, triggerEvents, triggerWrites, caller, targetProject, sessionContentPlacement, acceptedDefinition, savedAudience);
    if (savesInputs) assertWorkflowInputSessionsV1(source.definition, context.inputs);
    if (!acceptedDefinition && !runNow) bindSavedTarget(context, target, source.owner);
    if (!runNow) await bindSavedPreset(context, caller);
    const useScheduledRoleAgentDefaults = targetProject?.machineId !== undefined && hasEnabledSchedule(triggerWrites);
    const managed = readManagedMachineTriggerAction(target);
    if (managed) {
      if (targetProject?.machineId === undefined) refuse('invalid_input');
      if (!deps.resolveManagedMachine) refuse('target_unavailable');
      const row = await deps.resolveManagedMachine({ homeId: managed.input.homeId, managedId: managed.input.managedId }, caller);
      caller?.signal?.throwIfAborted();
      if (row.homeId !== managed.input.homeId || row.id !== managed.input.managedId || row.creationState !== 'active'
        || row.allocation !== 'bound' || !row.enrolledMachineId || row.controller?.machineId !== targetProject.machineId) refuse('target_unavailable');
      if (admittedSession && admittedSession.project.machineId !== row.enrolledMachineId) refuse('target_unavailable');
    }
    if (isWorkflowTriggerAgentCallerV1(caller)) {
      if (!targetProject) refuse('invalid_input');
      const writeTarget = target;
      const reviewed = reviewProject(targetProject);
      const { sessionPlacement, ...reviewedProject } = reviewed;
      const policy = SessionAgentSpawnPolicyV1StrictSchema.safeParse(caller?.sessionAgentSpawnPolicyV1);
      if (!caller || !policy.success || !deps.resolveMaterializer) refuse('target_unavailable');
      const definition = source.definition;
      const materializer = await deps.resolveMaterializer(reviewed, caller);
      const assertSessionReach = (machineId: string, authority: AgentStartContextV1, reach: Caller) => {
        const callerMachineId = reach.machineDriveReachCallerMachineId ?? authority.machineDriveReachCallerMachineId;
        const refusal = readAgentMachineReachRefusalV1(machineId, {
          ...authority,
          machineDriveReach: reach.machineDriveReach ?? authority.machineDriveReach,
          ...(callerMachineId ? { machineDriveReachCallerMachineId: callerMachineId } : {}),
        });
        if (refusal) refuse(refusal.code, refusal);
      };
      let startingTriggerInputs: ReturnType<typeof readStartingTriggerInputs> | undefined;
      const materialization = { definition, ...materializer,
        useScheduledRoleAgentDefaults,
        effects: { ...materializer.effects,
          // What a computer has is the Run's question once it has one; what this Agent may do is decided here.
          ...(targetProject.machineId === undefined ? { resolveTargetAvailability: async () => true } : {}),
          admitSessionAuthority: async (target: Parameters<NonNullable<typeof materializer.effects.admitSessionAuthority>>[0]) => {
          if (caller.serverId && !areServerProfileIdentifiersEquivalent(target.address.serverId, caller.serverId,
            identifier => identifier === caller.serverId || identifier === caller.serverIdentityId
              ? caller.serverIdentityId : deps.resolveServerProfileScopeId?.(identifier))) return false;
          // Reuse the admitted lifetime relation; its resolved Machine still needs start reach.
          if (admittedSession?.sessionId === target.address.sessionId && admittedSession.authority) {
            assertSessionReach(target.machineId, admittedSession.authority, caller);
            return true;
          }
          const authority = await resolveActionAgentStartContextV1(deps, caller, target.address.sessionId);
          const admission = admitActionAgentStartV1(caller, { kind: 'session_target', targetSessionId: target.address.sessionId,
            targetMachineId: target.machineId }, authority);
          if (admission.ok) return true;
          if (admission.error.errorCode === 'subtree_denied' && authority && !('ok' in authority)) {
            const saved = await (startingTriggerInputs ??= readStartingTriggerInputs(writeTarget, caller, readRunActionStep));
            const holding = Object.entries(context.inputs ?? {}).filter(([, value]) => namesSession(value, target.address));
            // The Session was chosen, or checked, when that trigger was saved. Its own Run may hand on the same choice.
            if (saved && holding.length > 0 && holding.every(([name, value]) => Object.hasOwn(saved, name) && sameStrictJsonValue(saved[name], value))) {
              assertSessionReach(target.machineId, authority, withRequesterMachineReach(caller));
              return true;
            }
          }
          throw createActionExecuteFailureError(admission.error);
        } },
        roleOverrides: context.roleOverrides,
        context: { actionCaller: caller.actionCaller, source: { kind: 'inline' as const }, inputs: context.inputs ?? {}, machineId: reviewed.machineId,
          executionTarget: context.executionTarget, workspaceTarget: { project: { ...reviewedProject, checkoutRootPath: reviewed.directory }, ...(sessionPlacement ? { sessionPlacement } : {}) },
          origin: { kind: 'direct' as const, ...(sessionId ? { originSessionId: sessionId } : {}) }, authorization: { principal: { kind: 'host' as const } } },
      };
      // Birth has no origin id or first turn yet. The existing definition-authority
      // materializer validates concrete leaves without inventing future Run inputs.
      const materialized = creatingSession ? await materializeWorkflowDefinitionAuthorityV1(materialization)
        : await materializeWorkflowAcceptedSnapshotV1({ ...materialization, admission: { kind: 'user' } });
      if (!materialized.ok) refuse(materialized.error.code, materialized.error);
      // A Workflow with no Agent-start leaves only needs the Session's work policy.
      // Role-bearing leaves still use the full Agent-start snapshot.
      const authority = admittedSession?.authority ?? await resolveActionAgentStartContextV1(
        deps, caller, sessionId, materialized.agentStartLeaves.length === 0 ? { purpose: 'workflow_scope' } : undefined,
      );
      caller.signal?.throwIfAborted();
      if (authority && 'ok' in authority) refuse(authority.errorCode, authority.details);
      if (!authority) refuse('target_unavailable');
      const materializedLeaves = 'snapshot' in materialized ? materialized.snapshot.materializedLeaves : materialized.materializedLeaves;
      const sourceKeys = new Set(materialized.agentStartLeaves.map((leaf) => leaf.sourceKey ?? '$root'));
      if (sourceKeys.size === 0) sourceKeys.add('$root');
      for (const sourceKey of sourceKeys) {
        const roles = { ...authority.roles };
        for (const leaf of materializedLeaves) {
          if (leaf.sourceKey === sourceKey && leaf.role) roles[leaf.role.roleId] = leaf.role;
        }
        if (runNow) {
          for (const leaf of materialized.agentStartLeaves.filter((leaf) => (leaf.sourceKey ?? '$root') === sourceKey)) {
            const admitted = admitAgentStartV1(policy.data, { ...readWorkflowRunLeafStartRequestV1(leaf),
              ...(sessionId ? { targetSessionId: sessionId } : {}) }, { ...authority, roles });
            if (!admitted.ok) refuse(admitted.refusal.code, admitted.refusal);
          }
          continue;
        }
        const admitted = admitAgentStartV1(policy.data, { kind: 'trigger_write', scope: sessionId || creatingSession ? 'session' : 'workflow',
          permissionCeiling: 'snapshot' in materialized ? materialized.snapshot.authorization.admittedPermissionCeiling : materialized.permissionCeiling,
          ...(sessionId ? { targetSessionId: sessionId } : {}),
          leaves: materialized.agentStartLeaves.filter((leaf) => (leaf.sourceKey ?? '$root') === sourceKey) }, { ...authority, roles });
        if (!admitted.ok) refuse(admitted.refusal.code, admitted.refusal);
      }
    // Which Agents there are is a computer's own answer: without one yet, the Run asks the computer it gets.
    } else if (caller && targetProject?.machineId !== undefined && deps.resolveMaterializer && triggerWrites?.some(({ trigger }) => 'enabled' in trigger && trigger.enabled)) {
      const { resolveMaterializer } = deps;
      const reviewed = reviewProject(targetProject);
      const resolveWorkflow = resolveSelectedWorkflow(targetProject, caller);
      const refusal = await readWorkflowTriggerRoleRefusal({ definition: source.definition, context, project: reviewed,
        useScheduledRoleAgentDefaults,
        resolveWorkflow: async ref => (await resolveWorkflow(ref)).definition,
        readMaterializer: () => resolveMaterializer(reviewed, caller) });
      if (refusal) refuse(refusal.code, refusal);
    }
    return source;
  };
  /** The steps of a trigger without a saved Workflow, and who wrote them. An Agent's save that leaves them as they were changes neither. */
  const inlineSteps = (target: TriggerTargetV1, caller?: Caller, saved?: WorkflowTriggerContextV1): Pick<WorkflowTriggerContextV1, 'inlineDefinition' | 'inlineSavedBy'> => {
    if (target.kind !== 'inline') return {};
    const writer = artifactSavedByFromActionContextV1(caller);
    const inlineSavedBy = writer?.kind !== 'person' && sameStrictJsonValue(saved?.inlineDefinition, target.definition) ? saved?.inlineSavedBy : writer;
    return { inlineDefinition: target.definition, ...(inlineSavedBy ? { inlineSavedBy } : {}) };
  };
  const triggerContext = (input: Partial<Omit<WorkflowTriggerContextV1, 'workspace' | 'inlineDefinition' | 'inlineSavedBy'>>, target: TriggerTargetV1,
    targetProject: WorkflowRunsOnTargetV1 | undefined, caller?: Caller) => {
    const { machineId: _machineId, ...workspace } = targetProject ?? {};
    const approvalProfileId = input.approvalProfileId === undefined && caller?.approvalProfileId === undefined
      ? undefined : resolveInheritedApprovalProfileIdV1(input.approvalProfileId, caller?.approvalProfileId);
    return parseWorkflowActionInput(AutomationStoredWorkflowDefinitionV2Schema, { ...(targetProject && { workspace }), executionTarget: input.executionTarget ?? { kind: 'session' },
      ...(input.display === undefined ? {} : { display: input.display }),
      ...(input.inputs === undefined ? {} : { inputs: input.inputs }),
      ...(input.roleOverrides === undefined ? {} : { roleOverrides: input.roleOverrides }),
      ...(approvalProfileId === undefined ? {} : { approvalProfileId }),
      ...(input.approvalProfileId === undefined ? {} : { approvalProfileChosen: true }),
      ...(input.visibleTeamId === undefined ? {} : { visibleTeamId: input.visibleTeamId }),
      ...(input.onComplete === undefined ? {} : { onComplete: input.onComplete }),
      ...(input.deploymentPreview === undefined ? {} : { deploymentPreview: input.deploymentPreview }),
      ...inlineSteps(target, caller) });
  };
  const withoutTriggerApprovals = (context: WorkflowTriggerContextV1) => {
    delete context.actionApprovals;
  };
  const createTriggerSet = async (input: Omit<z.infer<typeof AutomationExecutionDefinitionCreateRequestSchema>, 'executionRecipe'>,
    context: WorkflowTriggerContextV1, caller?: Caller, deploymentEnvironment?: Parameters<typeof deps.sealContext>[0]['deploymentEnvironment']) => {
    const executionRecipe = await deps.sealContext({ automationId: input.automationId, templateVersion: 1, context, caller,
      ...(deploymentEnvironment === undefined ? {} : { deploymentEnvironment }) });
    return deps.automations.create({ ...input, executionRecipe }, undefined, caller?.signal);
  };
  const approvalInput = (input: Readonly<Record<string, unknown>>) => {
    return z.record(z.string(), StrictJsonValueSchema)
      .parse(projectNativeJsonValueForTransport(input));
  };
  const admitArming = (actionId: typeof WORKFLOW_TRIGGER_ADD_ACTION_ID | typeof WORKFLOW_TRIGGER_UPDATE_ACTION_ID,
    input: WorkflowTriggerAddRequestV1 | WorkflowTriggerUpdateRequestV1, caller: Caller | undefined, scope: AdmittedSessionWrite | undefined) => {
    if (hasWorkflowTriggerArmingInputV1(actionId, input)
      && (!caller || !hasPresentUserActionConsentV1(actionId, input, caller))) refuse('present_user_required');
    if (input.armingCustody !== undefined && scope) refuse('automation_rearm_required');
  };
  const prepareArming = async (input: Pick<WorkflowTriggerAddRequestV1, 'armingCustody' | 'termsAcceptance'> & Readonly<{ armingIssuer?: 'private_provision_broker' }>,
    identity: Pick<WorkflowTriggerArmInput, 'automationId' | 'templateVersion'>,
    context: WorkflowTriggerContextV1 | Readonly<{
      observationOnly: AutomationObservationOnlyDefinitionV1; cloudDataView?: AutomationCloudDataViewTarget;
      hostedDeliverySelection?: HostedDataViewDeliverySelectionV1;
    }>, signal?: AbortSignal, reviewed?: Readonly<{
      triggerId: z.infer<typeof AutomationTriggerIdSchema>; trigger: unknown;
    }>, workflow?: Readonly<{ target: TriggerTargetV1; source: Awaited<ReturnType<typeof resolveTarget>>;
      resolveWorkflow: WorkflowTriggerActionsDependencies['resolveWorkflow']; replaced?: ArmedWorkflowVersionsV1;
    }>): Promise<Pick<AutomationDefinitionCreateRequest, 'restrictedArmingGrant' | 'termsAcceptance'>> => {
    const { armingCustody, armingIssuer, termsAcceptance } = input;
    const terms = termsAcceptance === undefined ? {} : { termsAcceptance };
    if (armingCustody === undefined) return terms;
    if (!deps.prepareArm) refuse('automation_rearm_required');
    const scope = { ...identity, armingCustody, resources: [] };
    let request: WorkflowTriggerArmInput;
    /** Stays with the encrypted Workflow; the Home and the Broker get only its public half. */
    let withdrawalSigningSeed: Uint8Array | undefined;
    if ('observationOnly' in context) {
      if (armingCustody !== 'hosted' || !context.cloudDataView) refuse('automation_rearm_required');
      request = { ...scope, context: { ...context, cloudDataView: context.cloudDataView }, presetTarget: undefined };
    } else {
      const placement = context.workspace?.sessionPlacement;
      if (placement?.kind !== 'preset') refuse('automation_rearm_required');
      const { homeId, presetId } = placement;
      const schedule = AutomationScheduleTriggerInputSchema.safeParse(reviewed?.trigger);
      if (armingIssuer && (!reviewed || !schedule.success)) refuse('automation_rearm_required');
      if (!workflow) refuse('automation_rearm_required');
      const { workflowCopy, versions, definitions, roles, rolesDigest } = await readTriggerWorkflowCopy({ ...workflow, inputs: context.inputs,
        readActionsSettings: deps.readActionsSettings, readProviderConnections: deps.readProviderConnections,
        readRequesterRoles: deps.readRequesterRoles, signal });
      if (deps.automaticRenewal && !mayRenewArmedWorkflowV1(workflowCopy, workflow.replaced, deps.automaticRenewal.accountId, rolesDigest)) {
        refuse('automation_rearm_required');
      }
      const failingSteps = armingCustody === 'hosted' ? listStepsFailingWithoutAccountKeysV1(definitions, context.inputs, roles) : [];
      context.armedWorkflow = { ...versions, ...(failingSteps.length ? { failingSteps } : {}) };
      if (armingIssuer) withdrawalSigningSeed = randomBytes(32);
      request = { ...scope, context, presetTarget: { homeId, presetId }, workflowCopy, ...(roles ? { roles } : {}),
        ...(armingIssuer && reviewed && schedule.success && withdrawalSigningSeed
          ? { armingIssuer, scheduled: { ...reviewed, trigger: schedule.data,
            withdrawalPublicKey: encodeBase64(await deriveAccountMlDsa65PublicKey(withdrawalSigningSeed), 'base64url') } } : {}) };
    }
    signal?.throwIfAborted();
    const grant = await deps.prepareArm(request, signal);
    signal?.throwIfAborted();
    const expectedIssuer = armingCustody === 'hosted' ? armingIssuer ?? 'hosted_escrow' : undefined;
    if (!grant || grant.automationId !== identity.automationId || grant.templateVersion !== identity.templateVersion
      || grant.issuerMode !== expectedIssuer) refuse('automation_rearm_required');
    const pin = grant.issuerMode === 'hosted_escrow' ? grant.hostedDelivery : undefined;
    if (request.presetTarget) {
      if (grant.homeId !== request.presetTarget.homeId || pin !== undefined) refuse('automation_rearm_required');
      const holder = readArmedWorkflowHolderV1(grant);
      // Nobody pressed Save, so nobody but the present holder gets the start, whatever the preset or the Home names now.
      // The keys of another Account's computer come from the Home alone, so that one waits for the person's own save.
      if (deps.automaticRenewal && !(holder && workflow?.replaced?.holder && sameStrictJsonValue(holder, workflow.replaced.holder)
        && (holder.kind !== 'computer' || holder.accountId === deps.automaticRenewal.accountId))) {
        refuse('automation_rearm_required');
      }
      if (request.context.armedWorkflow && holder) request.context.armedWorkflow.holder = holder;
      if (grant.issuerMode === 'private_provision_broker' && (!request.scheduled
        || grant.brokerArm.withdrawalPublicKey !== request.scheduled.withdrawalPublicKey
        || grant.brokerArm.triggerId !== request.scheduled.triggerId || grant.brokerArm.presetId !== request.presetTarget.presetId
        || createCanonicalJsonSigningInput(grant.brokerArm.trigger) !== createCanonicalJsonSigningInput(request.scheduled.trigger))) {
        refuse('automation_rearm_required');
      }
      if (grant.issuerMode === 'private_provision_broker' && !('observationOnly' in context) && withdrawalSigningSeed) {
        const { v, brokerId, homeId, accountId, armId, automationId, templateVersion, triggerId, armingDelegation } = grant.brokerArm;
        context.privateProvisionArm = { v, brokerId, homeId, accountId, armId, automationId, templateVersion,
          triggerId, delegatePublicKey: armingDelegation.delegate.mlDsa65Pk,
          withdrawalSigningSeed: encodeBase64(withdrawalSigningSeed, 'base64url') };
      }
    } else {
      const view = request.context.cloudDataView;
      if (!pin || pin.dataViewId !== view.dataViewId || pin.dataViewRevision !== view.revision) refuse('automation_rearm_required');
    }
    return { ...terms, restrictedArmingGrant: grant };
  };
  /**
   * Turns a signed Workflow off at its Broker. Until the Broker's receipt is there it may still start, so without one
   * the Workflow stays: paused, marked, and with what the next try needs. A renewal leaves it on, for its next try.
   */
  const withdrawPrivateProvisionArm = async (row: AutomationDefinitionDetail, current: Awaited<ReturnType<typeof opened>>, caller?: Caller) => {
    const { context, target, storedContext } = current;
    const arm = context.privateProvisionArm;
    if (!arm) return;
    if (!deps.withdrawPrivateProvisionArm) refuse('automation_rearm_required');
    try {
      await deps.withdrawPrivateProvisionArm(arm, caller?.signal);
    } catch {
      caller?.signal?.throwIfAborted();
      if (!deps.automaticRenewal && (row.enabled || !arm.withdrawalPending)) {
        await reconcile(row, { ...context, privateProvisionArm: { ...arm, withdrawalPending: true } }, target, savedProject(row, context),
          { triggers: retainedTriggers(row), removedTriggers: [] }, false, true, storedContext, caller);
      }
      refuse('automation_not_turned_off');
    }
  };
  /**
   * The content of a Workflow that may be signed for a Broker, or null. What opens decides whether it is signed: a Home
   * may leave the readable mark out. The mark only counts where nothing opens, and there it refuses instead of passing.
   */
  const openedForBroker = async (row: AutomationDefinitionDetail, caller?: Caller, mayStillStart?: true) => {
    const recipe = row.executionRecipe;
    const signed = isSignedForBroker(row);
    if (recipe?.v !== 2 || !(signed || recipe.presetTarget)) return null;
    return opened(row, false, caller).catch(async (error: unknown) => {
      const code = readActionErrorCodeV1(error);
      if (signed && mayStillStart && code === 'content_unavailable' && await deps.holdsEveryAccountKey?.()) return null;
      if (signed || (code !== 'content_unavailable' && code !== 'source_unavailable')) throw error;
      return null;
    });
  };
  const withdrawPrivateGscSchedule = async (
    arm: PrivateGscSchedule | undefined,
    actionId: typeof WORKFLOW_TRIGGER_UPDATE_ACTION_ID | typeof WORKFLOW_TRIGGER_REMOVE_ACTION_ID,
    input: Readonly<Record<string, unknown>>, caller?: Caller,
  ) => {
    if (!arm) return;
    if (!caller || !hasPresentUserActionConsentV1(actionId, input, caller)) refuse('present_user_required');
    if (!deps.withdrawPrivateGscSchedule) refuse('broker_signer_unavailable');
    await deps.withdrawPrivateGscSchedule(arm, caller.signal);
  };
  /** Runs once the schedule no longer uses this access. Another saved schedule, paused or not, keeps it. */
  const endPrivateGscAccess = async <T extends object>(receipt: T, arm: PrivateGscSchedule | undefined, caller?: Caller) => {
    if (!arm || !deps.withdrawPrivateGscAccess) return receipt;
    try {
      for (const row of await automationRows(deps.automations.listDetails, {})) {
        if (row.id === arm.automationId || row.cloudGscSchedule?.issuer !== 'private_broker'
          || row.cloudGscSchedule.siteId !== arm.siteId) continue;
        const other = (await opened(row, false, caller)).context.privateGscSchedule;
        if (other?.enrollment.binding.resourceId === arm.enrollment.binding.resourceId) return receipt;
      }
      await deps.withdrawPrivateGscAccess(arm.enrollment, caller?.signal);
      return receipt;
    } catch {
      return { ...receipt, postWriteFailure: { ok: false as const, errorCode: GSC_ACCESS_WITHDRAWAL_UNCONFIRMED,
        error: GSC_ACCESS_WITHDRAWAL_UNCONFIRMED } };
    }
  };
  type ActionConsentSource = Readonly<{
    context: WorkflowTriggerContextV1; definition: WorkflowDefinitionV1; project: WorkflowRunsOnTargetV1 | undefined; target: TriggerTargetV1;
  }>;
  const readActionConsent = async ({ context, definition, project, target }: ActionConsentSource, triggerId: string,
    triggerKind: AutomationTriggerDefinition['kind'] | undefined, caller: Caller) => {
    const reviewed = reviewProject(project ?? refuse('invalid_input'));
    return readWorkflowTriggerActionConsent({
      definition, context, project: reviewed, triggerId, useScheduledRoleAgentDefaults: triggerKind === 'schedule' && project?.machineId !== undefined,
      resolveWorkflow: async ref => (await deps.resolveWorkflow(ref, { project: machineProject(project), caller })).definition,
      ...(target.kind === 'workflow' ? { workflowRef: target.ref } : {}),
      materializer: await deps.resolveMaterializer?.(reviewed, caller),
    });
  };
  const withoutTriggerAsk = (context: WorkflowTriggerContextV1, triggerId: string) => {
    const asks = context.actionAsks?.filter(id => id !== triggerId) ?? [];
    if (asks.length) context.actionAsks = asks;
    else delete context.actionAsks;
  };
  /** A trigger that is switched off keeps its yes for when the person switches it on. */
  const prepareActionConsent = async (input: ActionConsentSource & Readonly<{
    triggerId: string; enabled: boolean; mode?: 'automatic' | 'ask'; initialDeployment?: boolean;
    triggerKind?: AutomationTriggerDefinition['kind'];
    parent: Readonly<{ actionId: 'workflow.trigger.add' | 'workflow.trigger.update'; input: WorkflowApprovedOperationV1['parent']['input'] }>;
    caller?: Caller;
  }>) => {
    if (input.mode === undefined && !input.initialDeployment) return;
    const retained = input.context.actionApprovals?.filter(row => row.triggerId !== input.triggerId) ?? [];
    if (retained.length) input.context.actionApprovals = retained;
    else delete input.context.actionApprovals;
    if (input.mode !== undefined) {
      withoutTriggerAsk(input.context, input.triggerId);
      if (input.mode === 'ask') input.context.actionAsks = [...input.context.actionAsks ?? [], AutomationTriggerIdSchema.parse(input.triggerId)];
    }
    if (input.mode === 'ask') return;
    try {
      await saveActionConsent(input, retained);
    } catch (error) {
      input.caller?.signal?.throwIfAborted();
      // A draft may still be incomplete. It is saved without a yes and then asks.
      if (input.enabled) throw error;
    }
  };
  const saveActionConsent = async (input: Parameters<typeof prepareActionConsent>[0], retained: NonNullable<WorkflowTriggerContextV1['actionApprovals']>) => {
    if (!input.project) refuse('invalid_input');
    if (!input.caller) {
      if (input.mode === 'automatic') refuse('approval_required');
      return;
    }
    const { steps, materializedLeaves } = await readActionConsent(input, input.triggerId, input.triggerKind, input.caller);
    let mode: 'automatic' | 'ask' | undefined = input.mode;
    if (mode === undefined) {
      const step = steps[0];
      // Preserve the predecessor's one-deployment default, not a new aggregate policy.
      if (steps.length !== 1 || step?.actionId !== 'deployments.deploy' || step.binding?.kind !== 'deployment_sha') return;
      mode = resolveInitialDeploymentApprovalV1(input.caller, input.parent.actionId);
    }
    if (mode !== 'automatic') return;
    if (steps.length === 0) refuse('approval_required');
    const { prepareWorkflowApprovedOperation } = await import('./workflowRunActions.js');
    const operation = await prepareWorkflowApprovedOperation({ parent: input.parent, steps, materializedLeaves, context: input.caller,
      ...(deps.nativeAccount ? { nativeAccount: deps.nativeAccount } : {}) });
    input.context.actionApprovals = [...retained, { triggerId: AutomationTriggerIdSchema.parse(input.triggerId), operation }];
  };
  /**
   * A person's own edit, or one they approved, keeps the triggers of the set on Automatic, bound to what they run
   * with now. Nothing else carries it on: not an edit an Agent makes without them, and not what somebody changed in
   * the Workflow since their yes. A trigger whose Actions can't be read now asks, as its sheet then shows.
   */
  const keepOwnApprovals = async (input: Omit<Parameters<typeof prepareActionConsent>[0], 'triggerId' | 'enabled' | 'mode' | 'triggerKind'>
    & Readonly<{ row: AutomationDefinitionDetail; previous: Awaited<ReturnType<typeof opened>>; edited?: Readonly<{
      triggerId?: string; kind?: AutomationTriggerDefinition['kind']; chosen: boolean }> }>) => {
    const { row, previous, edited, ...edit } = input;
    if (!edit.caller || isWorkflowTriggerAgentCallerV1(edit.caller)) return;
    for (const { triggerId, operation } of previous.context.actionApprovals ?? []) {
      const { actionApprovals, actionAsks } = edit.context;
      const kind = row.triggers.find(item => item.id === triggerId)?.kind;
      if (!kind || edited?.chosen && edited.triggerId === triggerId || operation.approvedBy.accountId !== edit.caller.runtimeAccountId
        || actionAsks?.includes(triggerId) || actionApprovals?.some(row => row.triggerId === triggerId)) continue;
      try {
        const { definition } = await resolveTarget(previous.target, false, undefined,
          resolveSelectedWorkflow(savedProject(row, previous.context), edit.caller));
        const { steps } = await readActionConsent({ ...previous, definition, project: savedProject(row, previous.context) }, triggerId, kind, edit.caller);
        if (!sameStrictJsonValue(steps, operation.steps)) continue;
        await prepareActionConsent({ ...edit, triggerId, triggerKind: edited?.triggerId === triggerId ? edited.kind ?? kind : kind,
          enabled: true, mode: 'automatic' });
      } catch {
        edit.caller.signal?.throwIfAborted();
      }
    }
  };
  type PreparedTriggerProjection = Readonly<{
    fields: Pick<WorkflowTriggerSetV1, 'health' | 'target' | 'context' | 'destinations' | 'sourceSavedBy' | 'sourceSavedAt' | 'legacy'>;
    definition?: WorkflowDefinitionV1;
    children?: ReadonlyMap<string, WorkflowDefinitionV1>;
    /** Body versions of the saved Workflows this read opened, by reference. */
    bodyVersions?: ReadonlyMap<string, number>;
  }>;
  const prepareTriggerProjection = async (value: Readonly<{ target: TriggerTargetV1; context: WorkflowTriggerContextV1 }>,
    scopeSessionId: string | null | undefined,
    source: Awaited<ReturnType<typeof resolveTarget>>,
    resolveWorkflow = deps.resolveWorkflow): Promise<PreparedTriggerProjection> => {
    const definition = source.definition;
    const children = new Map<string, WorkflowDefinitionV1>();
    const bodyVersions = new Map<string, number>();
    if (value.target.kind === 'workflow' && source.revision) bodyVersions.set(value.target.ref, source.revision.bodyVersion);
    const destinations = await resolveWorkflowDestinationsV1({ definition, inputs: value.context.inputs,
      originSessionId: scopeSessionId ?? undefined }, async ref => {
        const child = await resolveWorkflow(ref);
        children.set(ref, child.definition);
        if (child.revision) bodyVersions.set(ref, child.revision.bodyVersion);
        return child.definition;
      });
    return { definition, children, bodyVersions, fields: {
      ...(source.savedBy ? { sourceSavedBy: { kind: source.savedBy.kind, accountId: source.savedBy.accountId } } : {}),
      ...(source.savedAt === undefined ? {} : { sourceSavedAt: source.savedAt }),
      health: 'available', target: value.target, context: value.context, destinations,
    } };
  };
  const readMissedSchedules = (row: AutomationDefinitionDetail, now: number) => {
    const occurrences = row.scheduleOccurrences;
    if (!row.enabled || occurrences === undefined) return [];
    const heldTriggerIds = new Set(row.scheduleHolds?.map(hold => hold.triggerId));
    return row.triggers.flatMap(trigger => {
      if (trigger.kind !== 'schedule' || !trigger.enabled || heldTriggerIds.has(trigger.id)) return [];
      const occurrence = occurrences.find(item => item.triggerId === trigger.id && item.triggerRevision === trigger.revision);
      const dueAt = trigger.nextRunAt !== null && trigger.nextRunAt < now
        ? Math.max(trigger.nextRunAt, occurrence?.scheduledFor ?? 0) : occurrence?.scheduledFor;
      if (dueAt === undefined || dueAt >= now) return [];
      if (occurrence?.scheduledFor === dueAt && (occurrence.startedAt !== null || occurrence.held)) return [];
      return [{ triggerId: trigger.id, dueAt, lastRunAt: null }];
    });
  };
  const triggerSetReceipt = (row: AutomationDefinitionDetail, missedSchedules?: WorkflowTriggerSetV1['missedSchedules']) => {
    // The storage label every executable set is created with is not a name anyone chose: readers name
    // such a Workflow by what it runs. A 0.2 Automation or a named observation keeps its own name.
    const name = workflowTriggerDisplayNameV1({ name: row.name });
    return { automationId: row.id, ...(name === undefined ? {} : { name }), updatedAt: row.updatedAt,
      ...(row.hostedWorkflow ? { hostedWorkflow: row.hostedWorkflow } : {}),
      ...(row.executionPlacement === undefined ? {} : { executionPlacement: row.executionPlacement }),
      ...(row.hostedDataViewArtifactId === undefined ? {} : { hostedDataViewArtifactId: row.hostedDataViewArtifactId }),
      ...(row.scheduleOccurrences === undefined ? {} : {
        missedSchedules: missedSchedules ?? readMissedSchedules(row, Date.now()),
      }),
      ...(row.scheduleHolds?.length ? { scheduleHolds: row.scheduleHolds } : {}),
      ...(row.arming === undefined ? {} : { arming: row.arming }),
      ...(row.deploymentEnvironment === undefined ? {} : { deploymentEnvironment: row.deploymentEnvironment }),
      revision: row.templateVersion, enabled: row.enabled, scopeSessionId: row.scopeSessionId ?? null,
      ...(row.priority === undefined ? {} : { priority: row.priority }),
      ...(row.maxConcurrentRuns === undefined ? {} : { maxActiveRuns: row.maxConcurrentRuns }),
      ...(row.templateCiphertext !== undefined && !row.observationOnly ? { legacy: { editable: false as const, reason: 'created_in_0_2' as const } } : {}) };
  };
  /** Whoever reads a set may learn that it is not turned off yet, never the secret that turns it off. */
  const disclosedContext = ({ privateProvisionArm, startedByBroker: _starter, ...context }: WorkflowTriggerContextV1) => ({ context,
    ...(privateProvisionArm?.withdrawalPending ? { turnOffPending: true as const } : {}) });
  const projectedDefinition = async (row: WorkflowTriggerWrittenRow, reviewed?: Readonly<{ target: TriggerTargetV1; context: WorkflowTriggerContextV1;
    project?: WorkflowProjectTargetV1 }>, prepared?: PreparedTriggerProjection, options?: Readonly<{
      sourceUnavailable?: boolean;
      missedSchedules?: WorkflowTriggerSetV1['missedSchedules'];
      resolveWorkflow?: WorkflowTriggerActionsDependencies['resolveWorkflow'];
      openedEvent?: Readonly<{ triggerId: string; read: () => Promise<{ definition: AutomationEventTriggerDefinitionStoredPayloadV1 }> }>;
      caller?: Caller;
    }>): Promise<Readonly<{ set: WorkflowTriggerSetV1; definition?: WorkflowDefinitionV1;
      children?: ReadonlyMap<string, WorkflowDefinitionV1> }>> => {
    const triggers: WorkflowTriggerSetV1['triggers'] = [];
    const scheduleOccurrences = new Map(row.scheduleOccurrences?.map(occurrence => [occurrence.triggerId, occurrence]));
    for (const trigger of row.triggers) {
      if (isHealthCheckSourceMovedToHomeV1(trigger, row.triggers)) continue;
      if (trigger.kind === 'sessionLifecycle') {
        if (!deps.openSessionLifecycleTrigger) refuse('target_unavailable');
        const definition = await deps.openSessionLifecycleTrigger(row, trigger);
        triggers.push({ ...trigger, ...definition });
      } else if (trigger.kind === 'action' && !('consentFor' in trigger)) {
        if (!deps.openActionTrigger) refuse('target_unavailable');
        const definition = await deps.openActionTrigger(row, trigger);
        triggers.push({ id: trigger.id, revision: trigger.revision, enabled: trigger.enabled,
          createdAt: trigger.createdAt, updatedAt: trigger.updatedAt, ...definition,
          ...(trigger.reachesOthers === undefined ? {} : { reachesOthers: trigger.reachesOthers }) });
      } else if (trigger.kind === 'prComment' || trigger.kind === 'ciFailed') {
        if (!deps.openPullRequestTrigger) refuse('target_unavailable');
        const definition = AutomationPullRequestTriggerSchema.parse(await deps.openPullRequestTrigger(row, trigger));
        if (definition.kind !== trigger.kind) refuse('source_unavailable');
        triggers.push({ ...trigger, ...definition });
      } else if (trigger.kind === 'schedule' && trigger.schedule.kind === 'once') {
        const occurrence = scheduleOccurrences.get(trigger.id);
        triggers.push(occurrence?.runState !== undefined && occurrence.triggerRevision === trigger.revision
          && occurrence.scheduledFor === trigger.schedule.scheduledAt
          ? { ...trigger, spentOnceRun: { runState: occurrence.runState, startedAt: occurrence.startedAt } } : trigger);
      } else if (trigger.kind === 'pluginEvent') {
        try {
          if (!deps.openPluginEventTrigger) refuse('source_unavailable');
          const definition = options?.openedEvent?.triggerId === trigger.id
            ? (await options.openedEvent.read()).definition : await deps.openPluginEventTrigger(row, trigger);
          const subject = isDeploymentReceiptEventSourceV1(trigger) ? readDeploymentReceiptEventSubjectV1(definition.sourceConfig)
            : isMachineHealthCheckEventSourceV1(trigger) ? readHealthCheckEventSubjectV1(definition.sourceConfig) : null;
          triggers.push({ ...trigger, ...(subject ? { subject } : {}),
            ...(definition.defaultApprovalProfileId === undefined ? {} : { defaultApprovalProfileId: definition.defaultApprovalProfileId }),
          });
        } catch (error) {
          const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined;
          if (code !== 'content_unavailable' && code !== 'source_unavailable') throw error;
          triggers.push({ ...trigger, approvalProfileUnavailable: true });
        }
      } else triggers.push(trigger);
    }
    const base = { ...triggerSetReceipt(row, options?.missedSchedules), triggers,
      ...(row.cloudGscSchedule ? { cloudGscSchedule: row.cloudGscSchedule } : {}) };
    if (row.observationOnly) return { set: { ...base, observationOnly: row.observationOnly, health: 'available',
      ...(row.hostedDataViewDeliveryReview === undefined ? {} : { hostedDataViewDeliveryReview: row.hostedDataViewDeliveryReview }) } };
    if (prepared) {
      const preparedContext = prepared.fields.context;
      const context = preparedContext && row.savedArmedWorkflow
        ? { ...preparedContext, armedWorkflow: row.savedArmedWorkflow }
        : preparedContext;
      const workspace = context?.workspace;
      const placed = context && savedProject(row, context);
      return { definition: prepared.definition, children: prepared.children, set: { ...base, ...prepared.fields,
        ...(context ? { ...disclosedContext(context), ...(placed ? { project: placed } : {}),
          placements: workspace ? row.assignments.filter(assignment => assignment.enabled).map(({ machineId }) => ({
            machineId, directory: workspace.directory,
          })) : [] } : {}),
      } };
    }
    const signed = isSignedForBroker(row);
    // Without its content nobody can ask the Broker for a receipt, so one that is off here stays marked.
    let turnOffPending: Pick<WorkflowTriggerSetV1, 'turnOffPending'> = signed && !row.enabled ? { turnOffPending: true } : {};
    try {
      if (base.legacy && !reviewed && await deps.requiresLegacyReview?.(row)) {
        return { set: { ...base, health: 'source_unavailable', legacy: { ...base.legacy, lockedReason: 'review_required' } } };
      }
      const value = reviewed ?? await opened(row, true);
      const { context, ...pending } = disclosedContext(value.context);
      turnOffPending = pending;
      if (row.hostedWorkflow) return { set: { ...base, health: 'available',
        target: value.target, context, placements: [] } };
      // Source selection already resolved this reference. Still open through the Account codec before disclosure.
      if (options?.sourceUnavailable) refuse('source_unavailable');
      const targetProject = reviewed?.project ?? savedProject(row, value.context);
      // Retained templates are readable even when their settings cannot become a current Workflow.
      const resolveWorkflow = async (ref: string) => {
        try {
          return await (options?.resolveWorkflow ?? deps.resolveWorkflow)(ref, { project: machineProject(targetProject), caller: options?.caller });
        } catch (error) {
          const code = targetProject?.machineId && parseWorkflowDefinitionRefV1(ref)?.kind === 'plugin'
            ? readMachineRequestReachabilityFailureCodeV1(error) : undefined;
          if (code) throw new PlacedWorkflowSourceUnavailable(code, error);
          throw error;
        }
      };
      const prepared = await prepareTriggerProjection(value, row.scopeSessionId, await resolveTarget(value.target, !base.legacy, undefined, resolveWorkflow), resolveWorkflow);
      const workspace = value.context.workspace;
      const armed = value.context.armedWorkflow;
      const holder = armed?.holder;
      const kept = row.arming || holder?.kind === 'computer'
        && row.assignments.some(({ enabled, machineId }) => enabled && machineId === holder.machineId);
      const choices = kept && armed?.actionChoices && prepared.definition ? await deps.readActionsSettings?.().catch(() => undefined) : undefined;
      const heldProviders = armed?.providerConnections;
      const providers = kept && heldProviders ? await deps.readProviderConnections?.().catch(() => undefined) : undefined;
      const providerVersions = providers && readRunProviderVersionsV1((heldProviders ?? []).map(({ connectionId }) => connectionId), providers);
      const roleIds = kept && armed && prepared.definition && readWorkflowRunSignInNeedsV1({
        request: { source: [prepared.definition, ...prepared.children?.values() ?? []], inputs: value.context.inputs }, savedSources: [],
      }).roleIds;
      const roles = roleIds ? await readScheduledWorkflowRoles(roleIds, deps.readRequesterRoles, options?.caller?.signal).catch(() => undefined) : undefined;
      const rolesDigest = roleIds ? readScheduledWorkflowRolesDigest(roleIds, roles) : null;
      const rolesChanged = rolesDigest !== null && armed?.rolesDigest !== rolesDigest;
      const chosenSince = armed?.actionChoices && prepared.definition && choices && !sameStrictJsonValue(armed.actionChoices,
        selectWorkflowActionChoicesV1(choices, [prepared.definition, ...prepared.children?.values() ?? []]));
      const newer = chosenSince || rolesChanged || kept && armed && (providerVersions && !sameStrictJsonValue(heldProviders, providerVersions)
        || [...prepared.bodyVersions ?? []].some(([ref, version]) => version > (armed.bodyVersions[ref] ?? -1)));
      return { definition: prepared.definition, children: prepared.children, set: { ...base, ...prepared.fields, context, ...turnOffPending,
        ...(newer ? { armedWorkflowOutdated: true as const } : {}),
        ...(chosenSince ? { armedActionChoicesOutdated: true as const } : {}),
        ...(rolesChanged ? { armedRolesOutdated: true as const } : {}),
        ...(targetProject ? { project: targetProject } : {}),
        ...(reviewed && base.legacy ? { legacy: { ...base.legacy, lockedReason: 'review_required' as const } } : {}),
        placements: workspace ? row.assignments.filter(assignment => assignment.enabled).map(({ machineId }) => ({
          machineId, directory: workspace.directory,
        })) : [],
      } };
    } catch (error) {
      if (error instanceof PlacedWorkflowSourceUnavailable) {
        return { set: { ...base, ...turnOffPending, health: 'source_unavailable', sourceUnavailableCode: error.code } };
      }
      const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined;
      const lockedReason = code === 'session_key_required' || code === 'encryption_material_unavailable' ? 'session_key_required' as const
        : code === 'encryption_mode_mismatch' ? 'migration_required' as const
        : code === 'invalid_template' ? 'decryption_failed' as const : undefined;
      if (base.legacy && lockedReason) return { set: { ...base, health: 'source_unavailable', legacy: { ...base.legacy, lockedReason } } };
      // A retained existing-Session target may have lost its Session. It does not block listing or removal.
      if (code !== 'source_unavailable' && code !== 'invalid_input' && !(signed && code === 'content_unavailable')
        && !(base.legacy && (code === 'target_unavailable' || code === 'legacy_conversion_unsupported'))) throw error;
      const contentLost = signed && code === 'content_unavailable' && await deps.holdsEveryAccountKey?.();
      return { set: { ...base, ...turnOffPending, ...(contentLost ? { contentLost } : {}), health: 'source_unavailable' } };
    }
  };
  const backupTargets = (value: Awaited<ReturnType<typeof projectedDefinition>>) => {
    const { set, definition, children } = value;
    const environments = new Map<string, { serverId: string; environmentId: string }>();
    const captures: z.infer<typeof WorkflowDeploymentBackupTargetV1Schema>[] = [];
    if (!definition || !set.context) return { environments: [], captures };
    const pending = [{ definition, inputs: resolveWorkflowRunStartInputsV1(definition, set.context.inputs), refs: new Set<string>() }];
    while (pending.length) {
      const frame = pending.pop()!;
      for (const leaf of collectWorkflowLeavesV1(frame.definition)) {
        if (leaf.kind !== 'action' && leaf.kind !== 'workflow') continue;
        const occurrence = leaf.kind === 'action'
          ? readDeploymentBackupOccurrenceV1(frame.definition, leaf) : null;
        if (occurrence) {
          for (const bound of bindWorkflowLeafInputsV1(frame.definition, occurrence.producer, { inputs: frame.inputs,
            origin: { kind: 'direct', ...(set.scopeSessionId ? { originSessionId: set.scopeSessionId } : {}) } }, 'definition')) {
            const selected = DeploymentEnvironmentGetInputV1Schema.safeParse(bound);
            if (selected.success) {
              const environment = { serverId: selected.data.serverId, environmentId: selected.data.environmentId };
              environments.set(JSON.stringify(environment), environment);
            }
          }
        }
        for (const bound of bindWorkflowLeafInputsV1(frame.definition, leaf, { inputs: frame.inputs,
          origin: { kind: 'direct', ...(set.scopeSessionId ? { originSessionId: set.scopeSessionId } : {}) } }, 'definition')) {
          if (leaf.kind === 'action' && leaf.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1) {
            const target = WorkflowDeploymentBackupTargetV1Schema.safeParse(Object.fromEntries(
              Object.keys(WorkflowDeploymentBackupTargetV1Schema.shape).map(key => [key, bound[key]])));
            if (target.success) {
              captures.push(target.data);
              const environment = { serverId: target.data.serverId, environmentId: target.data.environmentId };
              environments.set(JSON.stringify(environment), environment);
            }
          } else if (leaf.kind === 'workflow' && !frame.refs.has(leaf.workflowRef)) {
            const child = children?.get(leaf.workflowRef);
            if (child) pending.push({ definition: child, inputs: resolveWorkflowRunStartInputsV1(child, bound),
              refs: new Set([...frame.refs, leaf.workflowRef]) });
          }
        }
      }
    }
    return { environments: [...environments.values()], captures };
  };
  const projection = async (row: WorkflowTriggerWrittenRow, reviewed?: Readonly<{ target: TriggerTargetV1; context: WorkflowTriggerContextV1;
    project?: WorkflowProjectTargetV1 }>, prepared?: PreparedTriggerProjection, options?: Parameters<typeof projectedDefinition>[3]) => (await projectedDefinition(row, reviewed, prepared, options)).set;
  const eventDefinition = async (row: AutomationDefinitionDetail, triggerId: string) => {
    const trigger = row.triggers.find(item => item.id === triggerId);
    if (!trigger || trigger.kind !== 'pluginEvent' || !deps.openPluginEventTrigger) refuse('source_unavailable');
    return { triggerId: trigger.id, definition: await deps.openPluginEventTrigger(row, trigger) };
  };
  const writeResult = async (row: WorkflowTriggerWrittenRow, triggerId?: ReturnType<typeof AutomationTriggerIdSchema.parse>, includeEventDefinition = false, prepared?: PreparedTriggerProjection): Promise<WorkflowTriggerWriteResult> => {
    const trigger = triggerId ? row.triggers.find((item) => item.id === triggerId) : undefined;
    const managedGithubRepositoryHook = row.managedGithubRepositoryHooks?.find(item => item.triggerId === triggerId)?.result;
    const managedSep3415Webhook = row.managedSep3415Webhooks?.find(item => item.triggerId === triggerId)?.result;
    const receipt = withManagedWebhookRemovalWarning({ ...(managedGithubRepositoryHook ? { managedGithubRepositoryHook } : {}),
      ...(managedSep3415Webhook ? { managedSep3415Webhook } : {}),
      ...(triggerId ? { triggerId } : {}), ...(trigger ? { triggerRevision: trigger.revision } : {}) },
      row.managedGithubRepositoryHookRemovalError);
    let eventRead: ReturnType<typeof eventDefinition> | undefined;
    const readEvent = includeEventDefinition && triggerId
      ? { triggerId, read: () => (eventRead ??= eventDefinition(row, triggerId)) } : undefined;
    let set: WorkflowTriggerSetV1;
    try {
      set = await projection(row, undefined, prepared, { openedEvent: readEvent });
    } catch (cause) {
      return withPostWriteFailure({ ...receipt, set: { ...triggerSetReceipt(row), health: 'source_unavailable', triggers: [] } },
        cause, 'workflow.trigger.projection');
    }
    const result = { ...receipt, set };
    if (managedSep3415Webhook?.kind === 'unavailable') {
      return withPostWriteFailure(result,
        { code: managedSep3415Webhook.code }, 'workflow.trigger.mcp_webhook');
    }
    if (!readEvent) return result;
    try {
      return { ...result, triggerDefinition: await readEvent.read() };
    } catch (cause) {
      return withPostWriteFailure(result, cause, 'workflow.trigger.eventDefinition');
    }
  };
  const dispatchSettings = (input: Pick<WorkflowTriggerUpdateRequestV1['patch'], 'priority' | 'maxActiveRuns'>) => ({
    ...(input.priority === undefined ? {} : { priority: input.priority }),
    ...(input.maxActiveRuns === undefined ? {} : { maxConcurrentRuns: input.maxActiveRuns }),
  });
  const reconcile = async (row: AutomationDefinitionDetail, context: WorkflowTriggerContextV1, target: TriggerTargetV1,
    targetProject: WorkflowRunsOnTargetV1 | undefined, changes: Pick<AutomationDefinitionReconcileRequest, 'triggers' | 'removedTriggers' | 'priority' | 'maxConcurrentRuns'>
      & Partial<Pick<AutomationDefinitionReconcileRequest, 'cloudGrowth' | 'termsAcceptance' | 'restrictedArmingGrant'>>,
    enabled = row.enabled, preserveAssignments = false, storedContext?: unknown, caller?: Caller) => deps.automations.reconcile(row.id, {
      expectedTemplateVersion: row.templateVersion,
      name: context.display?.name ?? row.name,
      description: context.display !== undefined ? context.display.description : row.description,
      enabled,
      workflowDefinitionId: target.kind === 'workflow' ? target.ref : null,
      ...(changes.restrictedArmingGrant === undefined && storedContext !== undefined && sameStrictJsonValue(storedContext, context)
        && (row.executionRecipe?.v !== 2 || (row.executionRecipe.visibleTeamId ?? null) === (context.visibleTeamId ?? null)) ? {} : {
        executionRecipe: await deps.sealContext({ automationId: row.id, templateVersion: row.templateVersion + 1, context, caller,
          deploymentEnvironment: row.executionRecipe?.v === 2 ? row.executionRecipe.deploymentEnvironment : undefined }),
      }),
      assignments: preserveAssignments
        ? row.assignments.map(({ machineId, enabled, priority }) => ({ machineId, enabled, priority }))
        : projectAssignments(targetProject, row.assignments[0]),
      ...changes,
    }, row, undefined, caller?.signal);

  const actions = {
    prepareActionMatching: (accountId: string) => createActionAutomationPrivateMatchingV1({ accountId,
      readDefinition: findRetained,
      ...(deps.openOwnActionTrigger ? { readOwnDefinition: deps.openOwnActionTrigger } : {}),
      ...(deps.readCarriedActionTrigger ? { readCarriedDefinition: deps.readCarriedActionTrigger } : {}),
      ...(deps.openSharedActionTrigger ? { readSharedDefinition: deps.openSharedActionTrigger } : {}),
      openTrigger: async (row, trigger) => {
        if (!deps.openActionTrigger) refuse('target_unavailable');
        return deps.openActionTrigger(row, trigger);
      },
    }),
    openOwnActionTriggers: async (references: readonly ActionAutomationSelectedTriggerV1[]) => (await Promise.all(references.map(async reference => {
      const { automationId, triggerId, triggerRevision } = reference;
      // A rule linked to a shared Workflow lies under that Workflow's key, also for its owner.
      const open = reference.ownDefinitionEnvelope ? deps.openOwnActionTrigger : deps.openSharedActionTrigger;
      const trigger = await open?.(reference, {}).catch(() => undefined);
      return trigger ? [{ automationId, triggerId, triggerRevision, trigger }] : [];
    }))).flat(),
    prepareMutation: async (args: WorkflowActionExecuteArgs<WorkflowTriggerMutationActionId>) => {
      if (args.actionId === WORKFLOW_TRIGGER_ADD_ACTION_ID) {
        const input = parseWorkflowActionInput(WorkflowTriggerAddRequestV1Schema, args.input);
        return { workflowTriggerMutationAdmission: { actionId: args.actionId,
          changesProfile: 'subject' in input.trigger && input.trigger.subject?.kind === 'approvalProfile'
            || await letsStrangersStartUnasked(input.trigger) } };
      }
      const update = args.actionId === WORKFLOW_TRIGGER_UPDATE_ACTION_ID
        ? parseWorkflowActionInput(WorkflowTriggerUpdateRequestV1Schema, args.input) : undefined;
      const input = update ?? parseWorkflowActionInput(WorkflowTriggerRemoveRequestV1Schema, args.input);
      // Move the mutation's authorized row read before routing; dispatch keeps its snapshot and normal CAS.
      const row = args.actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID && input.triggerId === undefined
        ? await readRemovalSet(input.automationId, args.context) : await readRetained(input.automationId, args.context);
      const incumbentProfile = row.triggers.some(trigger => (input.triggerId === undefined || trigger.id === input.triggerId)
        && 'subjectKind' in trigger && trigger.subjectKind === 'approvalProfile');
      const next = update?.patch.trigger;
      const runId = args.context.actionCaller?.kind === 'workflowRun' || args.context.actionCaller?.kind === 'automationRun'
        ? args.context.actionCaller.runId : undefined;
      const firing = args.actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID && input.triggerId !== undefined
        && row.scopeSessionId && runId ? await deps.resolveRunTrigger?.(runId) : undefined;
      args.context.signal?.throwIfAborted();
      const exactFiringCleanup = firing && firing.automationId === row.id && firing.triggerId === input.triggerId
        && firing.sessionId === row.scopeSessionId
        ? { automationId: row.id, triggerId: firing.triggerId, lifetimeSessionId: firing.sessionId } : undefined;
      return { workflowTriggerMutationAdmission: { actionId: args.actionId, row,
        ...(exactFiringCleanup === undefined ? {} : { exactFiringCleanup }), changesProfile: incumbentProfile
        || update?.patch.approvalProfileChoice !== undefined
        || next !== undefined && 'subject' in next && next.subject?.kind === 'approvalProfile'
        || await letsStrangersStartUnasked(next, { row, triggerId: input.triggerId }) } };
    },
    readActorConsent: async (input: Parameters<WorkflowTriggerActions['readActorConsent']>[0], caller: Caller): ReturnType<WorkflowTriggerActions['readActorConsent']> => {
      if (!input.saved) return { current: false };
      const row = await read(input.saved.automationId);
      const context = AutomationStoredWorkflowDefinitionV2Schema.parse(await deps.openContext(row));
      const pinned = context.actorConsent;
      const operation = context.actionApprovals?.find(item => item.triggerId === input.saved!.triggerId)?.operation;
      const trigger = row.triggers.find(item => item.id === input.saved!.triggerId);
      if (!row.enabled || !trigger?.enabled || !pinned || !operation
        || operation.approvedBy.accountId !== caller.runtimeAccountId) return { current: false };
      const { agentSteps, actionStepRefs, childRevisions, ...matching } = pinned;
      if (!sameStrictJsonValue(matching, actorConsentMatching(input))) return { current: false, review: { reason: 'match' } };
      const projectlessPlacement = context.workspace === undefined ? await input.resolvePlacement() : undefined;
      if (projectlessPlacement?.project) return { current: false };
      const rootMatches = 'consentedWorkflowRevision' in trigger && trigger.consentedWorkflowRevision === input.workflowRevision;
      const currentReference = { current: true as const, automationId: row.id, triggerId: trigger.id,
        triggerRevision: trigger.revision, workflowRevision: input.workflowRevision };
      if (rootMatches && childRevisions !== undefined) {
        if (childRevisions.length === 0) return currentReference;
        // Independently editable children need fresh authorized revisions even when the root matches.
        const revisions = await deps.readWorkflowChildBodyVersions?.(childRevisions.map(child => child.sourceKey), caller.signal);
        caller.signal?.throwIfAborted();
        if (revisions && childRevisions.every((child, index) => child.bodyVersion === revisions[index])) return currentReference;
      }
      const placement = projectlessPlacement ?? await input.resolvePlacement();
      const project = projectWorkflowActorConsentWorkspace(placement);
      const resolveWorkflow = resolveSelectedWorkflow(project, caller);
      const source = await resolveWorkflow(input.workflow);
      const current = await readWorkflowTriggerActorConsentSteps({ definition: source.definition, context, placement, project,
        triggerId: trigger.id, resolveWorkflow, materializer: await deps.resolveMaterializer?.(project, caller) });
      const changedActions = current.steps.flatMap((step, index) => {
        const ref = current.actionStepRefs[index]!;
        return sameStrictJsonValue(step, operation.steps[index])
          && (actionStepRefs === undefined || sameStrictJsonValue(ref, actionStepRefs[index])) ? [] : [ref];
      });
      const changedAgents = current.agentSteps.filter((step, index) => !sameStrictJsonValue(step, agentSteps[index]));
      if (current.steps.length !== operation.steps.length || current.agentSteps.length !== agentSteps.length
        || changedActions.length > 0 || changedAgents.length > 0) return { current: false, review: { reason: 'steps',
        changedSteps: [...changedActions, ...changedAgents.map(({ sourceKey, blockId }) => ({ sourceKey, blockId }))] } };

      const pinsMatch = sameStrictJsonValue(current.childRevisions, childRevisions)
        && sameStrictJsonValue(current.actionStepRefs, actionStepRefs);
      if (rootMatches && pinsMatch) return currentReference;
      const executionRecipe = pinsMatch ? undefined : await deps.sealContext({ automationId: row.id, templateVersion: row.templateVersion + 1, caller,
        context: { ...context, actorConsent: { ...matching, agentSteps, actionStepRefs: current.actionStepRefs,
          ...(current.childRevisions === undefined ? {} : { childRevisions: current.childRevisions }) } },
        deploymentEnvironment: row.executionRecipe?.v === 2 ? row.executionRecipe.deploymentEnvironment : undefined });
      const { enabled, ...consentTrigger } = input.consentTrigger;
      const saved = await deps.automations.reconcile(row.id, {
        expectedTemplateVersion: row.templateVersion, name: row.name, description: row.description, enabled: row.enabled,
        ...(executionRecipe === undefined ? {} : { executionRecipe }), assignments: [],
        triggers: [{ kind: 'existing', triggerId: trigger.id, expectedRevision: trigger.revision,
          ...(rootMatches ? {} : { enabled, trigger: consentTrigger }) }], removedTriggers: [],
      }, row, undefined, caller.signal);
      const revised = saved.triggers.find(item => item.id === trigger.id);
      if (!revised) refuse('content_unavailable');
      return { current: true, automationId: saved.id, triggerId: revised.id,
        triggerRevision: revised.revision, workflowRevision: input.workflowRevision };
    },
    saveActorConsent: async (input: Parameters<WorkflowTriggerActions['saveActorConsent']>[0], caller: Caller): ReturnType<WorkflowTriggerActions['saveActorConsent']> => {
      // Only the decide owner admits Allow. This owner stamps the real deciding
      // person through the incumbent operation producer, never another Account.
      const project = projectWorkflowActorConsentWorkspace(input);
      const resolveWorkflow = resolveSelectedWorkflow(project, caller);
      const source = await resolveWorkflow(input.workflow);
      const row = input.saved ? await read(input.saved.automationId) : undefined;
      const automationId = row?.id ?? deps.newId('automation');
      const triggerId = input.saved?.triggerId ?? AutomationTriggerIdSchema.parse(deps.newId('trigger'));
      const context: WorkflowTriggerContextV1 = { ...(input.project ? { workspace: { directory: input.project.directory } } : {}),
        executionTarget: { kind: 'detached_run' } };
      bindSavedTarget(context, { kind: 'workflow', ref: input.workflow }, source.owner);
      const projected = await readWorkflowTriggerActorConsentSteps({ definition: source.definition, context,
        placement: input, project, triggerId, resolveWorkflow, materializer: await deps.resolveMaterializer?.(project, caller) });
      context.actorConsent = { ...actorConsentMatching(input), agentSteps: projected.agentSteps, actionStepRefs: projected.actionStepRefs,
        ...(projected.childRevisions === undefined ? {} : { childRevisions: projected.childRevisions }) };
      const { prepareWorkflowApprovedOperation } = await import('./workflowRunActions.js');
      const operation = await prepareWorkflowApprovedOperation({ parent: { actionId: 'approval.request.decide',
        input: Object.fromEntries(Object.entries(input.decisionInput).filter(([, value]) => value !== undefined)
          .map(([key, value]) => [key, projectNativeJsonValueForTransport(value)])) },
        steps: projected.steps, materializedLeaves: projected.materializedLeaves,
        context: caller, ...(deps.nativeAccount ? { nativeAccount: deps.nativeAccount } : {}) });
      context.actionApprovals = [{ triggerId: AutomationTriggerIdSchema.parse(triggerId), operation }];
      const executionRecipe = await deps.sealContext({ automationId, templateVersion: (row?.templateVersion ?? 0) + 1, context, caller,
        deploymentEnvironment: row?.executionRecipe?.v === 2 ? row.executionRecipe.deploymentEnvironment : undefined });
      let saved: AutomationDefinitionDetail;
      if (row) {
        const trigger = row.triggers.find(item => item.id === triggerId);
        if (!trigger) refuse('content_unavailable');
        const { enabled, ...consentTrigger } = input.consentTrigger;
        saved = await deps.automations.reconcile(row.id, { expectedTemplateVersion: row.templateVersion, name: row.name,
          description: row.description, enabled: true, executionRecipe, assignments: [],
          triggers: [{ kind: 'existing', triggerId: trigger.id, expectedRevision: trigger.revision, enabled, trigger: consentTrigger }],
          removedTriggers: [] }, row, undefined, caller.signal);
      } else {
        saved = await deps.automations.create({ automationId, name: WORKFLOW_TRIGGER_SET_STORAGE_NAME, description: null,
          enabled: true, workflowDefinitionId: input.workflow, executionRecipe, assignments: [],
          triggers: [{ triggerId: AutomationTriggerIdSchema.parse(triggerId), trigger: input.consentTrigger }] }, undefined, caller.signal);
      }
      const trigger = saved.triggers.find(item => item.id === triggerId);
      if (!trigger) refuse('content_unavailable');
      return { automationId: saved.id, triggerId: trigger.id,
        triggerRevision: trigger.revision, workflowRevision: input.workflowRevision };
    },
    runNow: async (raw: WorkflowTriggerRunNowRequestV1, caller?: Caller): Promise<AutomationV3RunMutationResponse> => {
      const input = WorkflowTriggerRunNowRequestV1Schema.parse(raw);
      const runNow = deps.automations.runNow;
      if (!runNow) refuse('target_unavailable');
      const row = await deps.automations.get(input.automationId);
      let privateProvisionArm: PrivateProvisionBrokerArmReferenceV1 | undefined;
      if (isWorkflowTriggerAgentCallerV1(caller)) {
        if (!row) refuse('content_unavailable');
        const sessionId = row.scopeSessionId ?? undefined;
        const admittedSession = sessionId ? { ...await session(sessionId, caller), sessionId } : undefined;
        // Legacy opening is read-only. Manual admission never upgrades or reconciles a definition.
        const value = await opened(row, false, caller);
        const placements = row.assignments.filter((assignment) => assignment.enabled);
        // A detached Cloud definition has no Machine to authorize here. The server
        // remains the owner of its placement and requester admission.
        if (placements.length === 0 && row.targetType !== null) refuse('target_unavailable');
        if (placements.length > 0 && !value.context.workspace) refuse('source_unavailable');
        for (const placement of placements) {
          await assertWrite(value.target, value.context, machinePlace(placement.machineId, value.context.workspace!),
            caller, sessionId, false, true, admittedSession);
        }
        const cloudOnly = row.assignments.length === 0 ? savedProject(row, value.context) : undefined;
        if (cloudOnly) await assertWrite(value.target, value.context, cloudOnly, caller, sessionId, false, true, admittedSession);
        privateProvisionArm = value.context.privateProvisionArm;
      } else if (row?.executionRecipe?.v === 2 && row.executionRecipe.workflow.t === 'encrypted') {
        const value = await openedForBroker(row, caller).catch((error: unknown) => {
          const code = readActionErrorCodeV1(error);
          if (code === 'content_unavailable' || code === 'source_unavailable') return null;
          throw error;
        });
        privateProvisionArm = value?.context.privateProvisionArm;
      }
      const privateProvisionPress = privateProvisionArm && !privateProvisionArm.withdrawalPending
        ? await signPrivateProvisionBrokerPressV1(privateProvisionArm, Date.now(), randomBytes) : undefined;
      caller?.signal?.throwIfAborted();
      const { automationId: _automationId, ...operands } = input;
      const options = privateProvisionPress ? { ...operands, privateProvisionPress }
        : Object.keys(operands).length ? operands : undefined;
      const admitted = await runNow(input.automationId, options, caller);
      try {
        const receipt = AutomationV3RunMutationResponseSchema.parse(admitted);
        if (receipt.run.automationId !== input.automationId) refuse('content_unavailable');
        return receipt;
      } catch (cause) { return unresolvedWriteReceipt(cause); }
    },
    readWorkflowTriggerEvents: async ({ workflow, intendedTriggers }: Parameters<WorkflowTriggerActions['readWorkflowTriggerEvents']>[0]) => {
      const needsStoredRead = intendedTriggers === undefined || intendedTriggers.some(input => input.kind === 'pluginEvent'
        && 'automationId' in input && input.automationId !== undefined && input.triggerId !== undefined);
      const rows = needsStoredRead
        ? (await automationRows(deps.automations.listDetails, { workflowDefinitionId: workflow }))
          .filter(row => (row.scopeSessionId ?? null) === null && row.workflowDefinitionId === workflow)
        : [];
      const storedEvents = rows.flatMap(row => row.triggers.flatMap(trigger => {
        const declaration = trigger.kind === 'action' && 'phase' in trigger
          ? createWorkflowActionTriggerEventDeclarationV1(trigger.phase)
          : trigger.kind === 'pluginEvent' ? { event: trigger.eventRef, payloadSchema: trigger.payloadSchema ?? null } : undefined;
        return declaration ? [{ automationId: row.id, triggerId: trigger.id, ...declaration }] : [];
      }));
      if (intendedTriggers === undefined) return storedEvents.map(({ event, payloadSchema }) => ({ event, payloadSchema }));
      const storedById = new Map(storedEvents.map(event => [JSON.stringify([event.automationId, event.triggerId]), event]));
      return readTriggerEventDeclarations(intendedTriggers.flatMap((input): (WorkflowTriggerEventDeclarationV1 | WorkflowIntendedPluginEventV1)[] => {
        if (input.kind === 'action') return [createWorkflowActionTriggerEventDeclarationV1(input.phase)];
        if (input.kind !== 'pluginEvent') return [];
        if ('observationTransport' in input) return [input];
        const saved = storedById.get(JSON.stringify([input.automationId, input.triggerId]));
        return saved ? [{ event: saved.event, payloadSchema: saved.payloadSchema }] : [];
      }));
    },
    readWorkflowSummaries: async (workflowDefinitionIds: readonly string[]): Promise<ReadonlyMap<string, Readonly<{ triggers: readonly WorkflowTriggerSummaryInputV1[]; nextRunAt: number | null }>>> => {
      const summaries = new Map<string, { triggers: WorkflowTriggerSummaryInputV1[]; nextRunAt: number | null }>();
      const selected = new Set(workflowDefinitionIds);
      if (selected.size === 0) return summaries;
      let cursor: string | undefined;
      do {
        const page = await deps.automations.list({ workflowDefinitionIds: [...selected], workflowSummaries: true, ...(cursor ? { cursor } : {}) });
        const pageSummaries = page.workflowSummaries
          ?? [...summarizeWorkflowTriggerRowsV1(page.automations.filter(row => (row.scopeSessionId ?? null) === null)).values()];
        for (const value of [...pageSummaries, ...(page.sharedWorkflowSummaries ?? [])]) {
          if (!selected.has(value.workflowDefinitionId)) continue;
          const summary = summaries.get(value.workflowDefinitionId) ?? { triggers: [], nextRunAt: null };
          summary.triggers.push(...value.triggers);
          if (value.nextRunAt !== null) summary.nextRunAt = summary.nextRunAt === null ? value.nextRunAt : Math.min(summary.nextRunAt, value.nextRunAt);
          summaries.set(value.workflowDefinitionId, summary);
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return summaries;
    },
    listSubjects: async (raw: WorkflowSubjectsListRequestV1) => {
      const input = WorkflowSubjectsListRequestV1Schema.parse(raw);
      if (input.sources?.length === 0) return { subjects: [], nextCursor: null };
      if (!deps.nativeAccount) refuse('source_unavailable');
      const serverId = deps.nativeAccount.serverId;
      const snapshot = await readSavedHealthCheckSourceSnapshotV1(deps, { sources: input.sources });
      const sources = [...snapshot.values()];
      // Global dedup/priority precedes pagination. The cursor identifies a saved source,
      // never a check row; the inherited definition-list limit counts saved sources.
      const cursorFor = (source: WorkflowTriggerHealthSourceV1) => encodeBase64(new TextEncoder().encode(source.sourceInstanceId), 'base64url');
      const start = input.cursor ? sources.findIndex(source => cursorFor(source) === input.cursor) + 1 : 0;
      if (input.cursor && start === 0) refuse('invalid_input');
      const page = sources.slice(start, start + input.limit);
      return { subjects: page.flatMap(source => source.source.checks.map(check => ({
        subject: { kind: 'healthCheck' as const, serverId, sourceInstanceId: source.sourceInstanceId, checkId: check.checkId },
        source: { automationId: source.automationId, triggerId: source.triggerId },
        label: `${check.kind.localId} (${check.checkId})`,
      }))), nextCursor: start + page.length < sources.length ? cursorFor(page[page.length - 1]!) : null };
    },
    list: async (raw: WorkflowTriggerListRequestV1, caller?: Caller) => {
      const input = WorkflowTriggerListRequestV1Schema.parse(raw);
      if ('subject' in input || 'actionId' in input) {
        const page = await deps.automations.list(input);
        return { sets: [], ...WorkflowAttachedTriggerPageV1Schema.parse({
          attached: page.attached, nextCursor: page.nextCursor, skippedNotSharedCount: page.skippedNotSharedCount,
        }) };
      }
      if ('backupFreshness' in input) {
        const row = await read(input.backupFreshness.automationId);
        if (row.scheduleOccurrences === undefined) refuse('source_unavailable');
        const missedSchedules = readMissedSchedules(row, Date.now());
        if (!missedSchedules.length) return { sets: [], backupEnvironments: [] };
        const value = await projectedDefinition(row, undefined, undefined, { missedSchedules });
        if (value.set.health !== 'available') refuse('source_unavailable');
        return { sets: [value.set], backupEnvironments: backupTargets(value).environments };
      }
      if ('deploymentPreviewEnrollment' in input) {
        const selection = input.deploymentPreviewEnrollment;
        const rows = await automationRows(deps.automations.listDetails, { deploymentPreviewEnrollment: selection });
        const uniqueRows = [...new Map(rows.map(row => [row.id, row])).values()];
        const sets = await Promise.all(uniqueRows.map(async row => {
          if (row.deploymentEnvironment?.previewRole === 'preview_admission') {
            return projection(row, undefined, undefined, { caller });
          }
          const trigger = row.triggers.find(item => item.kind === 'pluginEvent' && isDeploymentReceiptChangedEventV1(item));
          if (!trigger) return null;
          // The same plugin Event can watch an ordinary Environment. Only the Account opens the source selection.
          const event = await eventDefinition(row, trigger.id);
          const template = readDeploymentPreviewReceiptTemplateV1(event.definition.sourceConfig);
          if (!template || template.serverId !== selection.serverId || template.environmentId !== selection.environmentId) return null;
          return projection(row, undefined, undefined, { caller, openedEvent: { triggerId: trigger.id, read: async () => event } });
        }));
        return { sets: sets.filter(set => set !== null) };
      }
      if ('healthSource' in input) {
        const selection = input.healthSource;
        if ('sourceInstanceIds' in selection) {
          const ids = new Set(selection.sourceInstanceIds);
          if (ids.size === 0) return { sets: [], healthSources: [] };
          const rows = await readSavedHealthCheckRows(deps, { includeHomeMonitors: true });
          const incumbents = await selectSavedHealthCheckIncumbents(deps, rows);
          return { sets: [], healthSources: [...ids].flatMap(id => incumbents.get(id) ?? []),
            homeHealthChecks: readHomeHealthChecks(rows).filter(check => ids.has(createHealthCheckSourceInstanceIdV1(check.source.subject))) };
        }
        const { environmentId } = selection;
        const rows = await readSavedHealthCheckRows(deps, selection);
        // A Home check's own Automation can also watch something else; only the Environment's Automations hold its sources.
        const own = rows.filter(row => (row.deploymentEnvironment ?? row.observationOnly?.deploymentEnvironment)?.environmentId === environmentId);
        // Environment inventory retains every removal target, including paused sources.
        const healthSources = new Map<string, WorkflowTriggerHealthSourceV1>();
        for await (const { saved } of openSavedHealthCheckCandidates(deps, own)) {
          healthSources.set(JSON.stringify([saved.automationId, saved.triggerId]), saved);
        }
        return { sets: [], healthSources: [...healthSources.values()], homeHealthChecks: readHomeHealthChecks(rows)
          .filter(({ source: { subject } }) => subject.kind === 'environment' && subject.environmentId === environmentId) };
      }
      if ('triggerId' in input) {
        const row = await read(input.automationId);
        const triggerDefinition = await eventDefinition(row, input.triggerId);
        const set = await projection(row, undefined, undefined, {
          openedEvent: { triggerId: input.triggerId, read: async () => triggerDefinition },
        });
        return { sets: [set], triggerDefinition };
      }
      if ('review' in input) {
        const row = await read(input.automationId);
        if (!row.templateCiphertext || !await deps.requiresLegacyReview?.(row) || !deps.convertLegacy) refuseInput('legacy_conversion_review_invalid');
        return { sets: [await projection(row, await deps.convertLegacy(row, caller))] };
      }
      if ('dataViewReview' in input) {
        if (caller?.surface !== 'ui' || isWorkflowTriggerAgentCallerV1(caller)) refuse('present_user_required');
        const row = await deps.automations.get(input.automationId, { dataViewReview: true });
        if (!row?.observationOnly || row.scopeSessionId != null) refuse('content_unavailable');
        return { sets: [await projection(row)] };
      }
      if ('automationId' in input) {
        return { sets: [await projection(await read(input.automationId), undefined, undefined, { caller })] };
      }
      if ('scope' in input && input.scope === 'account_source_unavailable') {
        const summaries = await automationRows(deps.automations.list, { scope: 'account_saved' });
        const refs = [...new Set(summaries.flatMap(row => row.workflowDefinitionId && !row.hostedWorkflow ? [row.workflowDefinitionId] : []))];
        const pluginRefs = new Set(refs.filter(ref => parseWorkflowDefinitionRefV1(ref)?.kind === 'plugin'));
        const savedRefs = refs.filter(ref => !pluginRefs.has(ref));
        const resolveWorkflow = resolveWorkflowSourcesForList(savedRefs);
        const sources = await Promise.allSettled(savedRefs.map(async ref => {
          try {
            await resolveTarget({ kind: 'workflow', ref }, true, undefined, resolveWorkflow);
            return null;
          } catch (error) {
            const code = error !== null && typeof error === 'object' && 'code' in error ? error.code : undefined;
            if (code !== 'source_unavailable' && code !== 'invalid_input') throw error;
            return ref;
          }
        }));
        const missing = new Set(sources.flatMap(result => {
          if (result.status === 'rejected') throw result.reason;
          return result.value === null ? [] : [result.value];
        }));
        const candidates = [...missing, ...pluginRefs];
        const rows: AutomationDefinitionDetail[] = [];
        // Reuse the list owner's existing selection width while paging every matching definition.
        for (let offset = 0; offset < candidates.length; offset += ARTIFACT_LIST_PAGE_MAX_ITEMS_V1) {
          rows.push(...await automationRows(deps.automations.listDetails, {
            scope: 'account_saved', workflowDefinitionIds: candidates.slice(offset, offset + ARTIFACT_LIST_PAGE_MAX_ITEMS_V1),
          }));
        }
        const projected = await Promise.allSettled([...new Map(rows.map(row => [row.id, row])).values()]
          .filter(row => !row.hostedWorkflow)
          .map(row => projectedDefinition(row, undefined, undefined, {
            caller, resolveWorkflow,
            sourceUnavailable: typeof row.workflowDefinitionId === 'string' && missing.has(row.workflowDefinitionId),
          })));
        return { sets: projected.flatMap(result => {
          if (result.status === 'rejected') throw result.reason;
          return isWorkflowTriggerSourceGoneV1(result.value.set) ? [result.value.set] : [];
        }) };
      }
      const managedTarget = 'managedTarget' in input ? input.managedTarget : null;
      const deploymentBackup = 'deploymentBackup' in input ? input.deploymentBackup : null;
      const deploymentBackupEnvironment = 'deploymentBackupEnvironment' in input ? input.deploymentBackupEnvironment : null;
      const all = deploymentBackup !== null || deploymentBackupEnvironment !== null || managedTarget !== null
        || ('scope' in input && input.scope === 'account_all');
      const rows = 'automationIds' in input ? await selectedAutomationRows(deps.automations.listDetails, input.automationIds)
        : await automationRows(deps.automations.listDetails, managedTarget
        ? { managedTarget, includeUnindexedManagedTargets: true } : all ? {} : 'workflow' in input
          ? { workflowDefinitionId: input.workflow } : { scope: 'account_inline' });
      const selectedRows = all ? rows : 'workflow' in input
        ? rows.filter(row => row.workflowDefinitionId === input.workflow)
        : rows.filter(row => row.scopeSessionId == null && row.workflowDefinitionId == null);
      // Pages can overlap while the Account changes. Project each Automation once,
      // preserving census order.
      const uniqueRows = [...new Map(selectedRows.map((row) => [row.id, row])).values()];
      const sessionAdmissions = new Map<string, ReturnType<typeof readSessionAdmission>>();
      const authorizeExactScopes = 'workflow' in input && isWorkflowTriggerAgentCallerV1(caller);
      const resolveWorkflowForList = resolveWorkflowSourcesForList(authorizeExactScopes ? [] : uniqueRows.flatMap(row => {
        if (!row.workflowDefinitionId || row.hostedWorkflow) return [];
        return [row.workflowDefinitionId];
      }));
      const listProjectionOptions = { resolveWorkflow: resolveWorkflowForList, caller };
      const projected = await Promise.allSettled(uniqueRows.map(async (row) => {
        if (authorizeExactScopes && row.scopeSessionId) {
          let admission = sessionAdmissions.get(row.scopeSessionId);
          if (!admission) {
            admission = readSessionAdmission(row.scopeSessionId, caller);
            sessionAdmissions.set(row.scopeSessionId, admission);
          }
          if (!(await admission).ok) return null;
        }
        if (deploymentBackup || deploymentBackupEnvironment) {
          // One that is off backs up nothing: when it can't be read it must not hide the others.
          const off = deploymentBackupEnvironment !== null && (!row.enabled || !row.triggers.some(trigger => trigger.enabled));
          const { set, definition, children } = await projectedDefinition(row, undefined, undefined, listProjectionOptions)
            .catch(error => { if (off) return { set: null, definition: undefined, children: undefined }; throw error; });
          if (!off && set?.health !== 'available') refuse('source_unavailable');
          if (!definition || !set?.context) return null;
          const targets = backupTargets({ set, definition, children });
          const matches = deploymentBackupEnvironment
            ? targets.environments.some(value => value.serverId === deploymentBackupEnvironment.serverId
              && value.environmentId === deploymentBackupEnvironment.environmentId)
            : targets.captures.some(value => sameStrictJsonValue(value, deploymentBackup));
          if (matches) {
            if (!off && row.scheduleOccurrences === undefined) refuse('source_unavailable');
            return set;
          }
          return null;
        } else if (managedTarget) {
          const set = await projection(row, undefined, undefined, listProjectionOptions);
          if (set.health !== 'available') refuse('source_unavailable');
          const managed = set.target && readManagedMachineTriggerAction(set.target);
          const matches = managed && managed.input.homeId === managedTarget.homeId && managed.input.managedId === managedTarget.managedId;
          if (!matches && row.managedTarget?.homeId === managedTarget.homeId && row.managedTarget.managedId === managedTarget.managedId) {
            refuse('source_unavailable');
          }
          return matches ? set : null;
        } else if ('scope' in input && (row.executionRecipe?.v === 2 || row.observationOnly)) {
          // Invalid inline context remains visible as unavailable, rather than disappearing from the Triggers section.
          return await projection(row, undefined, undefined, listProjectionOptions);
        } else if ('workflow' in input || row.templateCiphertext !== undefined) {
          return await projection(row, undefined, undefined, listProjectionOptions);
        }
        return null;
      }));
      // Settle all admitted projections before reporting failure.
      const sets = projected.flatMap((result) => {
        if (result.status === 'rejected') throw result.reason;
        return result.value ? [result.value] : [];
      });
      return { sets };
    },
    saveWorkflowSchedule: async (
      { definitionId, definition, metadata, owner, project, triggers }: Parameters<WorkflowTriggerActions['saveWorkflowSchedule']>[0],
      caller?: Caller,
    ) => {
      const target = { kind: 'workflow' as const, ref: definitionId };
      const targetProject = resolveWorkflowProjectTargetMachineV1(project);
      const display = deriveAutomationDefinitionDisplayV1(metadata);
      const context = triggerContext({ display }, target, targetProject, caller);
      await assertWrite(target, context, targetProject, caller, undefined, false, false, undefined,
        undefined, triggers, undefined, definition);
      const accountId = caller?.runtimeAccountId ?? deps.nativeAccount?.accountId;
      bindSavedTarget(context, target, owner ?? (accountId ? { kind: 'account', accountId } : undefined));
      // Both owners already admit stable caller-supplied creation identities.
      await createTriggerSet({ automationId: definitionId, workflowDefinitionId: definitionId, scopeSessionId: null,
        // Without a trigger it stays off: nothing may start before the write that adds and confirms its first one.
        ...display, enabled: triggers.length > 0,
        assignments: projectAssignments(targetProject), triggers }, context, caller);
    },
    add: async (raw: WorkflowTriggerAddRequestV1, caller?: Caller, scope?: AdmittedSessionWrite, readRunActionStep?: ReadRunActionStep) => {
      const parsed = WorkflowTriggerAddRequestV1Schema.parse(raw);
      admitArming(WORKFLOW_TRIGGER_ADD_ACTION_ID, parsed, caller, scope);
      const input = { ...parsed, trigger: AutomationTriggerDefinitionInputSchema.parse(parsed.trigger) };
      const cloudGrowth = 'cloudGrowth' in input ? input.cloudGrowth : undefined;
      const privateGsc = cloudGrowth?.jobKind === 'gsc_sync' && cloudGrowth.secret.issuer === 'private_broker'
        ? cloudGrowth : undefined;
      if (privateGsc) {
        if (scope || !caller || !hasPresentUserActionConsentV1(WORKFLOW_TRIGGER_ADD_ACTION_ID, input, caller)) refuse('present_user_required');
        if (!deps.preparePrivateGscSchedule) refuse('broker_signer_unavailable');
        if (input.trigger.kind !== 'schedule' || input.trigger.schedule.kind !== 'interval' || !input.trigger.enabled) {
          refuse('invalid_input');
        }
      }
      if (input.trigger.kind === 'sessionLifecycle' && input.trigger.policy.kind === 'currentTurn'
        && (!('subject' in input.trigger) || input.trigger.subject?.kind !== 'session')) refuseInput('session_trigger_current_turn_requires_session');
      if (input.observationOnly) {
        if (scope) refuse('invalid_input');
        const requestId = caller?.actionRequestId;
        const identity = requestId
          ? deriveWorkflowObservationTriggerIdentityV1(
            caller?.runtimeAccountId ?? '',
            requestId,
            input.trigger.kind === 'pluginEvent' ? input.trigger.eventRef : undefined,
          )
          : null;
        const automationId = identity?.automationId ?? deps.newId('automation');
        const triggerId = AutomationTriggerIdSchema.parse(identity?.triggerId ?? deps.newId('trigger'));
        const observationOnly = { ...input.observationOnly, templateVersion: 1 };
        const { hostedDeliverySelection } = input;
        const arming = await prepareArming(input, { automationId, templateVersion: 1 },
          { observationOnly, cloudDataView: input.cloudDataView, hostedDeliverySelection }, caller?.signal);
        const { hostedDataViewAlert: _alert, hostedDataViewDigest: _digest, ...publicObservation } = observationOnly;
        const row = await deps.automations.create({ automationId,
          name: input.name ?? 'Event observation',
          description: null, enabled: true, observationOnly: hostedDeliverySelection ? publicObservation : observationOnly,
          ...(input.cloudDataView === undefined ? {} : { cloudDataView: input.cloudDataView }),
          assignments: [], triggers: [{ triggerId, trigger: input.trigger }], ...arming }, undefined, caller?.signal);
        return writeResult(row, row.triggers[0]?.id ?? triggerId, input.includeEventDefinition === true);
      }
      const subjectProject = !scope && !input.lifetimeSession && !input.project
        ? readWorkflowTriggerSubjectProjectV1(input.trigger) : undefined;
      const targetProject = !scope && input.project ? resolveWorkflowProjectTargetMachineV1(input.project) : input.project ?? subjectProject;
      if ((input.trigger.kind === 'prComment' || input.trigger.kind === 'ciFailed') && !scope) refuseInput('session_trigger_scope_required');
      const declaredEvents = await requireStrangerChoice(input.trigger);
      const target = input.target ?? { kind: 'workflow' as const, ref: input.workflow! };
      if (input.trigger.kind === 'runLifecycle') {
        if (input.trigger.source.kind === 'execution_run' && input.trigger.condition !== 'terminal') refuse('unsupported_condition');
        if (!deps.resolveRunSource) refuse('target_unavailable');
        await deps.resolveRunSource(input.trigger.source, caller);
      }
      const deploymentEnvironment = 'deploymentEnvironment' in input ? input.deploymentEnvironment : undefined;
      const context = triggerContext({ ...input, ...(scope?.onComplete === undefined ? {} : { onComplete: scope.onComplete }),
        ...(deploymentEnvironment?.previewRole === 'preview_admission' ? { deploymentPreview: {
          serverId: deploymentEnvironment.serverId, environmentId: deploymentEnvironment.environmentId } } : {}) }, target, targetProject, caller);
      assertHostedWorkflowSiteInput(cloudGrowth?.jobKind === 'workflow_template' ? cloudGrowth.siteId : undefined, context.inputs);
      const triggerId = AutomationTriggerIdSchema.parse(deps.newId('trigger'));
      const canAddToExistingSet = target.kind === 'workflow' && !privateGsc && input.cloudGrowth?.jobKind !== 'workflow_template'
        && !('armingIssuer' in input && input.armingIssuer);
      const scopeSessionId = scope?.sessionId ?? null;
      const existing = canAddToExistingSet ? (await automationRows(deps.automations.listDetails, {
        workflowDefinitionId: target.ref, ...(scopeSessionId ? { scopeSessionId } : { scope: 'account_saved' }),
      })).filter(row => (row.scopeSessionId ?? null) === scopeSessionId
        && row.workflowDefinitionId === target.ref && !row.hostedWorkflow) : [];
      // The caller named this trigger's identity in an earlier try whose answer it never got: that try saved it.
      const alreadySaved = existing.find(row => row.triggers.some(trigger => trigger.id === triggerId));
      const isSchedule = input.trigger.kind === 'schedule';
      const isOnceSchedule = input.trigger.kind === 'schedule' && input.trigger.schedule.kind === 'once';
      const scheduleConsent = isSchedule ? readWorkflowOnceScheduleConsent(caller, parsed) : undefined;
      let incompatibleScheduleSet = false;
      for (const row of alreadySaved ? [alreadySaved] : existing) {
        if (scheduleConsent && row.id !== scheduleConsent.automationId) continue;
        const usesInvocationPlacement = row.executionRecipe?.v === 2 && row.executionRecipe.placement === 'action_invocation';
        const linked = row.deploymentEnvironment;
        const attached = linked !== undefined && linked.previewRole === undefined;
        const placementDiffers = usesInvocationPlacement !== (targetProject === undefined);
        const current = await opened(row, false, caller);
        if (current.context.privateProvisionArm || current.context.startedByBroker || current.context.privateGscSchedule) continue;
        // A set whose triggers are all gone holds no place: the next trigger brings its own.
        const placeIsFree = !linked && row.triggers.length === 0;
        if (!attached && !isSchedule && placementDiffers && !placeIsFree) refuseInput('workflow_trigger_placement_mismatch');
        if (isSchedule || deploymentEnvironment
          || joinsSharedChecksUnnamed(row, input.trigger)) {
          if (!linked && placementDiffers) {
            incompatibleScheduleSet ||= deploymentEnvironment !== undefined;
            continue;
          }
          const conflict = linked?.previewRole || linked && deploymentEnvironment
              && (linked.environmentId !== deploymentEnvironment.environmentId
                || linked.serverId !== deploymentEnvironment.serverId
                || linked.projectSourceId !== deploymentEnvironment.projectSourceId) ? 'another_environment'
            // The one-time follow-up of an after-deployment check stays with that check; its Run doesn't name the Environment.
            : linked && !deploymentEnvironment && !(isOnceSchedule && row.triggers.some(trigger =>
              trigger.kind === 'pluginEvent' && isSuccessfulDeploymentReceiptEventV1(trigger))) ? 'already_shared'
            : !linked && deploymentEnvironment ? 'personal'
            : null;
          if (conflict) refuse('invalid_input', { code: 'workflow_schedule_sharing_conflict', scheduleSharing: conflict });
        }
        const retainedProject = attached ? project(row, current.context) : targetProject;
        if (!attached && !placeIsFree && subjectProject && (row.assignments[0]?.machineId !== subjectProject.machineId
          || !sameStrictJsonValue(current.context.workspace, context.workspace))) refuseInput('workflow_trigger_placement_mismatch');
        const { workspace: savedWorkspace, ...placelessContext } = current.context;
        const mergedContext = AutomationStoredWorkflowDefinitionV2Schema.parse({ ...placelessContext,
          ...(!attached && context.workspace ? { workspace: context.workspace } : savedWorkspace && !placeIsFree ? { workspace: savedWorkspace } : {}),
          ...(input.display === undefined ? {} : { display: input.display }),
          ...(input.executionTarget === undefined ? {} : { executionTarget: input.executionTarget }),
          ...(input.inputs === undefined ? {} : { inputs: input.inputs }),
          ...(input.visibleTeamId === undefined ? {} : { visibleTeamId: input.visibleTeamId }),
          ...(input.approvalProfileId === undefined ? {} : { approvalProfileId: input.approvalProfileId, approvalProfileChosen: true }),
          ...(input.roleOverrides === undefined ? {} : { roleOverrides: input.roleOverrides }) });
        const { deploymentTriggers: _oldRows, ...oldOperands } = current.context;
        const { deploymentTriggers: _nextRows, ...nextOperands } = mergedContext;
        if (!sameStrictJsonValue(oldOperands, nextOperands)) withoutTriggerApprovals(mergedContext);
        if (input.deployment !== undefined) mergedContext.deploymentTriggers = [
          ...(mergedContext.deploymentTriggers ?? []).filter(item => item.triggerId !== triggerId), { triggerId, ...input.deployment },
        ];
        if (scope?.onComplete !== undefined) mergedContext.onComplete = scope.onComplete;
        const admittedSource = await assertWrite(target, mergedContext, retainedProject, caller, scope?.sessionId, false, false, scope,
          undefined, [{ triggerId, trigger: input.trigger, authoredFilterPath: '/trigger/filter' }],
          input.armingCustody === 'hosted' ? 'restricted' : input.cloudGrowth ? 'unavailable' : undefined, undefined, current.context.visibleTeamId, true, readRunActionStep);
        await prepareActionConsent({ context: mergedContext, definition: admittedSource.definition, project: retainedProject, target, triggerId,
          triggerKind: input.trigger.kind,
          enabled: input.trigger.enabled, mode: input.actionApproval,
          initialDeployment: input.trigger.kind === 'pluginEvent' && input.deployment !== undefined,
          parent: { actionId: 'workflow.trigger.add', input: approvalInput(input) }, caller });
        await keepOwnApprovals({ context: mergedContext, definition: admittedSource.definition, project: retainedProject, target,
          row, previous: current,
          parent: { actionId: 'workflow.trigger.add', input: approvalInput(input) }, caller });
        if (scheduleConsent) {
          mergedContext.actionApprovals = [...(mergedContext.actionApprovals ?? []), { triggerId, operation: scheduleConsent.operation }];
        }
        if (input.armingCustody !== undefined) mergedContext.display ??= { name: row.name, description: row.description };
        const prepared = await prepareTriggerProjection({ target, context: mergedContext }, scope?.sessionId, admittedSource, resolveSelectedWorkflow(retainedProject, caller));
        const arming = await prepareArming(input, { automationId: row.id, templateVersion: row.templateVersion + 1 },
          mergedContext, caller?.signal, { triggerId, trigger: input.trigger },
          { target, source: admittedSource, resolveWorkflow: resolveSelectedWorkflow(retainedProject, caller) });
        const { enabled, ...triggerDefinition } = input.trigger;
        const repository = 'managedGithubRepositoryId' in input && input.managedGithubRepositoryId !== undefined
          ? { managedGithubRepositoryId: input.managedGithubRepositoryId } : {};
        const committed = await reconcile(row, mergedContext, target, retainedProject, {
          triggers: row === alreadySaved ? retainedTriggers(row).map(item => item.triggerId === triggerId
            ? { ...item, enabled, trigger: triggerDefinition, ...repository } : item)
            : [...retainedTriggers(row), { kind: 'new', triggerId, trigger: input.trigger, ...repository }], removedTriggers: [],
          ...dispatchSettings(input), ...arming,
        }, row.enabled, false, current.storedContext, caller);
        return writeResult(committed, triggerId, false, prepared);
      }
      if (scheduleConsent) refuse('approval_required');
      if (incompatibleScheduleSet) {
        refuse('invalid_input', { code: 'workflow_schedule_sharing_conflict', scheduleSharing: 'incompatible_placement' });
      }
      if (input.deployment !== undefined) context.deploymentTriggers = [{ triggerId, ...input.deployment }];
      const triggerEvents = await readInlineTriggerEvents(target, [input.trigger], declaredEvents);
      const admittedSource = await assertWrite(target, context, targetProject, caller, scope?.sessionId, false, false, scope,
        triggerEvents, [{ triggerId, trigger: input.trigger, authoredFilterPath: '/trigger/filter' }],
        input.armingCustody === 'hosted' ? 'restricted' : input.cloudGrowth ? 'unavailable' : undefined, undefined, undefined, true, readRunActionStep);
      const automationId = deps.newId('automation');
      await prepareActionConsent({ context, definition: admittedSource.definition, project: targetProject, target, triggerId, enabled: input.trigger.enabled,
        triggerKind: input.trigger.kind,
        mode: input.actionApproval, initialDeployment: input.trigger.kind === 'pluginEvent' && input.deployment !== undefined,
        parent: { actionId: 'workflow.trigger.add', input: approvalInput(input) }, caller });
      if (input.armingCustody !== undefined) context.display ??= { name: WORKFLOW_TRIGGER_SET_STORAGE_NAME, description: null };
      const prepared = await prepareTriggerProjection({ target, context }, scope?.sessionId, admittedSource, resolveSelectedWorkflow(targetProject, caller));
      const arming = await prepareArming(input, { automationId, templateVersion: 1 }, context, caller?.signal,
        { triggerId, trigger: input.trigger }, { target, source: admittedSource, resolveWorkflow: resolveSelectedWorkflow(targetProject, caller) });
      let intervalStartsAt: number | undefined;
      if (privateGsc && input.trigger.kind === 'schedule' && input.trigger.schedule.kind === 'interval') {
        const { startsAt, enrollment } = await deps.preparePrivateGscSchedule!({ cloudGrowth: privateGsc, automationId, triggerId,
          triggerRevision: 0, schedule: input.trigger.schedule }, caller?.signal);
        intervalStartsAt = startsAt;
        context.privateGscSchedule = { siteId: privateGsc.siteId, automationId, triggerId, triggerRevision: 0, enrollment };
      }
      const row = await createTriggerSet({ automationId,
        name: context.display?.name ?? WORKFLOW_TRIGGER_SET_STORAGE_NAME,
        description: context.display?.description ?? null,
        enabled: true,
        workflowDefinitionId: target.kind === 'workflow' ? target.ref : null, scopeSessionId: scope?.sessionId ?? null,
        ...dispatchSettings(input), ...arming,
        ...(input.cloudGrowth ? { cloudGrowth: input.cloudGrowth } : {}),
        assignments: input.cloudGrowth ? [] : projectAssignments(targetProject), triggers: [{ triggerId, trigger: input.trigger,
          ...(intervalStartsAt === undefined ? {} : { intervalStartsAt }),
          ...('managedGithubRepositoryId' in input && input.managedGithubRepositoryId !== undefined
            ? { managedGithubRepositoryId: input.managedGithubRepositoryId } : {}) }] }, context, caller, deploymentEnvironment);
      return writeResult(row, triggerId, false, prepared);
    },
    update: async (raw: WorkflowTriggerUpdateRequestV1, caller?: Caller, scope?: AdmittedSessionWrite, retained?: AutomationDefinitionDetail) => {
      const input = WorkflowTriggerUpdateRequestV1Schema.parse(raw);
      admitArming(WORKFLOW_TRIGGER_UPDATE_ACTION_ID, input, caller, scope);
      if ((input.patch.trigger?.kind === 'prComment' || input.patch.trigger?.kind === 'ciFailed') && !scope) refuseInput('session_trigger_scope_required');
      const row = retained ?? await read(input.automationId, scope?.sessionId, caller);
      if (row.templateVersion !== input.expectedRevision) refuse('currentness_conflict', { revision: row.templateVersion });
      if (input.triggerId && !row.triggers.some((item) => item.id === input.triggerId)) refuse('content_unavailable');
      // The form covers the whole set, so a signed schedule is its only trigger. `add` never joins one to a signed set.
      if (input.armingIssuer && row.triggers.length !== 1) refuse('automation_rearm_required');
      const { enablingDisabledSet, setEnabled } = resolveTriggerUpdateEnablement(row, input.triggerId, input.patch.enabled);
      const { approvalProfileId: echoedProfile, approvalProfileChosen: _echoedChoice,
        approvalProfileChoice, ...patch } = input.patch;
      if (row.observationOnly) {
        if (echoedProfile !== undefined) refuseInput('trigger_approval_profile_choice_required');
        const { cloudDataView, enabled, trigger, intervalStartsAt, ...otherChanges } = patch;
        if (scope || Object.keys(otherChanges).length > 0 || approvalProfileChoice !== undefined
          || (cloudDataView === undefined && trigger !== undefined && trigger.kind !== 'pluginEvent')) refuse('invalid_input');
        const triggers = retainedTriggers(row).map((item, index) => item.triggerId === input.triggerId
          ? { ...item, ...(enabled === undefined ? {} : { enabled }), ...(trigger === undefined ? {} : { trigger }),
              ...(intervalStartsAt === undefined ? {} : { intervalStartsAt }) }
          : enablingDisabledSet && row.triggers[index]?.enabled ? { ...item, enabled: false } : item);
        const templateVersion = row.templateVersion + 1;
        const arming = await prepareArming(input, { automationId: row.id, templateVersion },
          { observationOnly: { ...row.observationOnly, templateVersion }, cloudDataView }, caller?.signal);
        return writeResult(await deps.automations.reconcile(row.id, { expectedTemplateVersion: row.templateVersion,
          name: row.name, description: row.description,
          enabled: setEnabled,
          ...(cloudDataView === undefined ? {} : { cloudDataView }),
          assignments: [], triggers, removedTriggers: [], ...arming }, row, undefined, caller?.signal), input.triggerId);
      }
      if (input.patch.cloudDataView !== undefined) refuse('invalid_input');
      await requireStrangerChoice(patch.trigger);
      let current: Awaited<ReturnType<typeof opened>>;
      let reviewedProject: WorkflowRunsOnTargetV1 | undefined;
      if (input.confirmLegacyConversion) {
        if (!row.templateCiphertext || !await deps.requiresLegacyReview?.(row)
          || input.patch.target?.kind !== 'inline' || !input.patch.project) refuseInput('legacy_conversion_review_invalid');
        const sessionId = readAutomationTemplateStoredEnvelopeV1(row.templateCiphertext)?.legacyExistingSessionId;
        if (!sessionId || !deps.resolveSession) refuse('source_unavailable');
        reviewedProject = (await deps.resolveSession(sessionId, caller)).project;
        current = { target: input.patch.target, context: triggerContext(patch, input.patch.target, input.patch.project) };
      } else current = await opened(row, false, caller);
      if (echoedProfile !== undefined && echoedProfile !== current.context.approvalProfileId) {
        refuseInput('trigger_approval_profile_choice_required');
      }
      const { target: nextTarget, project: nextProject, cloudDataView: _cloudDataView, cloudGrowth, enabled, trigger, deployment, actionApproval, managedGithubRepositoryId: registrationRepository, priority, maxActiveRuns, ...contextPatch } = patch;
      assertHostedWorkflowSiteInput(
        cloudGrowth?.jobKind === 'workflow_template' ? cloudGrowth.siteId : row.hostedWorkflowSiteId,
        'inputs' in contextPatch ? contextPatch.inputs : current.context.inputs,
      );
      const privateGsc = current.context.privateGscSchedule;
      if (row.cloudGscSchedule?.issuer === 'private_broker' && !privateGsc) refuse('gsc_rearm_required');
      if (cloudGrowth?.jobKind === 'gsc_sync' && cloudGrowth.secret.issuer === 'private_broker') {
        if (scope || !caller || !hasPresentUserActionConsentV1(WORKFLOW_TRIGGER_UPDATE_ACTION_ID, input, caller)) {
          refuse('present_user_required');
        }
        if (!deps.preparePrivateGscSchedule) refuse('broker_signer_unavailable');
        const [incumbent] = row.triggers;
        if (row.cloudGscSchedule && (row.cloudGscSchedule.siteId !== cloudGrowth.siteId
          || row.cloudGscSchedule.property !== cloudGrowth.gscProperty)) refuse('broker_scope_mismatch');
        const resumesPrivateSchedule = row.cloudGscSchedule?.issuer === 'private_broker'
          && privateGsc?.triggerId === incumbent?.id;
        if (Object.keys(input.patch).length !== 1 || input.confirmLegacyConversion || input.armingCustody !== undefined
          || row.assignments.length !== 0 || row.triggers.length !== 1 || !incumbent || incumbent.id !== input.triggerId
          || (!resumesPrivateSchedule && (!row.enabled || !incumbent.enabled))
          || incumbent.kind !== 'schedule' || incumbent.schedule.kind !== 'interval') {
          refuse('gsc_rearm_required');
        }
        const { id: triggerId, schedule } = incumbent;
        const replacement = { kind: 'schedule', schedule, advanceRevision: true } as const;
        const triggerRevision = incumbent.revision + 1;
        const { target, context } = current;
        const admittedSource = await assertWrite(target, context, undefined, caller, undefined, false, false, undefined,
          [], [{ triggerId, trigger: { ...replacement, enabled: true } }], 'unavailable', undefined, context.visibleTeamId);
        const prepared = await prepareTriggerProjection(current, row.scopeSessionId, admittedSource);
        const { startsAt, enrollment } = await deps.preparePrivateGscSchedule({ cloudGrowth, automationId: row.id,
          triggerId, triggerRevision, schedule, ...(input.privateGscEnrollment ? { enrollment: input.privateGscEnrollment } : {}) }, caller.signal);
        const saved = await reconcile(row, { ...context, privateGscSchedule: { siteId: cloudGrowth.siteId,
          automationId: row.id, triggerId, triggerRevision, enrollment } }, target, undefined, {
          cloudGrowth, triggers: [{ kind: 'existing', triggerId, expectedRevision: incumbent.revision, enabled: true,
            trigger: replacement, intervalStartsAt: startsAt }], removedTriggers: [],
        }, true, false, current.storedContext, caller);
        const replaced = privateGsc && privateGsc.enrollment.binding.resourceId !== enrollment.binding.resourceId ? privateGsc : undefined;
        return endPrivateGscAccess(await writeResult(saved, triggerId, false, prepared), replaced, caller);
      }
      if (privateGsc) {
        if (enabled !== false || Object.keys(input.patch).length !== 1
          || (input.triggerId !== undefined && input.triggerId !== privateGsc.triggerId)) refuse('gsc_rearm_required');
        await withdrawPrivateGscSchedule(privateGsc, WORKFLOW_TRIGGER_UPDATE_ACTION_ID, input, caller);
      }
      const previousArm = current.context.privateProvisionArm;
      if (previousArm && enabled === false && Object.keys(input.patch).length === 1) {
        // Turning off depends on nothing but the arm: not on its setup, its Workflow or the Account's keys.
        await withdrawPrivateProvisionArm(row, current, caller);
        const { privateProvisionArm: _withdrawn, ...context } = current.context;
        return writeResult(await reconcile(row, { ...context, startedByBroker: true }, current.target, savedProject(row, context), {
          triggers: retainedTriggers(row).map(item => item.triggerId === input.triggerId ? { ...item, enabled } : item), removedTriggers: [],
        }, setEnabled, true, current.storedContext, caller), input.triggerId);
      }
      // A Workflow signed for the Broker has one trigger. A turned off one is only signed again once that trigger is on.
      const signedTrigger = row.triggers.find(item => previousArm ? item.id === previousArm.triggerId : current.context.startedByBroker);
      const staysWithBroker = signedTrigger !== undefined && (trigger ?? signedTrigger).kind === 'schedule'
        && (input.armingCustody !== 'device' || deps.automaticRenewal !== undefined)
        && (nextProject ?? current.context.workspace)?.sessionPlacement?.kind === 'preset';
      // The person changes a Workflow they let run while away, or turns it on, so it is signed again without another question.
      const rearms = staysWithBroker && setEnabled && enabled !== false
        && (previousArm !== undefined || signedTrigger.enabled || (enabled === true && input.triggerId === signedTrigger.id));
      if (rearms && (!caller || !hasPresentUserActionConsentV1(WORKFLOW_TRIGGER_UPDATE_ACTION_ID, input, caller))) {
        refuse('automation_rearm_required');
      }
      const armingRequest = rearms ? { armingCustody: 'hosted' as const, armingIssuer: 'private_provision_broker' as const,
        ...(input.termsAcceptance === undefined ? {} : { termsAcceptance: input.termsAcceptance }) } : input;
      const usesInvocationPlacement = row.executionRecipe?.v === 2 && row.executionRecipe.placement === 'action_invocation';
      if (usesInvocationPlacement && !nextProject
        && (trigger && (trigger.kind !== 'action' || 'consentFor' in trigger)
          || actionApproval === 'automatic' || deployment !== undefined || contextPatch.deploymentPreview !== undefined)) refuse('invalid_input');
      if (trigger && joinsSharedChecksUnnamed(row, trigger, row.triggers.find(item => item.id === input.triggerId))) {
        refuse('invalid_input', { code: 'workflow_schedule_sharing_conflict', scheduleSharing: 'already_shared' });
      }
      if (trigger?.kind === 'runLifecycle') {
        if (trigger.source.kind === 'execution_run' && trigger.condition !== 'terminal') refuse('unsupported_condition');
        if (!deps.resolveRunSource) refuse('source_unavailable');
        await deps.resolveRunSource(trigger.source, caller);
      }
      // A per-trigger switch enables that trigger, not enabled siblings hidden
      // behind a disabled set. Conversion does not change the person's enabled state.
      const disabledSiblings = new Set<string>();
      const triggers = retainedTriggers(row).map((item, index) => {
        if (item.triggerId === input.triggerId) return { ...item,
          ...(enabled === undefined ? {} : { enabled }), ...(trigger === undefined ? {} : { trigger }) };
        if (enablingDisabledSet && row.triggers[index]?.enabled) {
          disabledSiblings.add(item.triggerId);
          return { ...item, enabled: false };
        }
        return item;
      });
      const triggerWrites: TriggerWrite[] = [];
      for (const item of triggers) {
        const stored = row.triggers.find(candidate => candidate.id === item.triggerId);
        const nextTrigger = item.trigger ?? stored;
        if (nextTrigger?.kind === 'schedule' && setEnabled && (item.enabled ?? stored?.enabled)
          && (item.trigger || item.enabled === true || !row.enabled || nextTarget || nextProject || Object.hasOwn(contextPatch, 'roleOverrides'))) {
          triggerWrites.push({ triggerId: item.triggerId, trigger: { kind: 'schedule', schedule: nextTrigger.schedule, enabled: true } });
          continue;
        }
        if (item.trigger) {
          triggerWrites.push({ triggerId: item.triggerId, trigger: item.trigger, authoredFilterPath: '/patch/trigger/filter' });
          continue;
        }
        if (input.triggerId !== undefined && item.triggerId !== input.triggerId && item.enabled === undefined) continue;
        // Withdrawing a retained trigger does not require readmitting its Action declaration.
        if (item.enabled === false || (input.triggerId === undefined && enabled === false)) continue;
        if (stored?.kind !== 'action' || 'consentFor' in stored) continue;
        if (!deps.openActionTrigger) refuse('target_unavailable');
        triggerWrites.push({ triggerId: item.triggerId, trigger: await deps.openActionTrigger(row, stored) });
      }
      const target = nextTarget ?? current.target;
      const triggerEvents = await readInlineTriggerEvents(target, row.triggers.map(item =>
        item.id === input.triggerId && trigger !== undefined ? trigger : item));
      const retainedCloudEnablement = row.hostedWorkflow === true && enabled !== undefined
        && Object.keys(input.patch).length === 1 && !input.confirmLegacyConversion;
      if (input.armingCustody === undefined && !current.context.privateProvisionArm && !rearms && row.executionRecipe?.v === 2
        && (retainedCloudEnablement || (caller?.authority === 'present_user'
          && caller.actionCaller?.kind === 'host' && !isWorkflowTriggerAgentCallerV1(caller)))
        && scope?.onComplete === undefined
        && !current.context.actionApprovals?.some(approval => input.triggerId === undefined
          || approval.triggerId === input.triggerId || disabledSiblings.has(approval.triggerId))
        && Object.keys(contextPatch).length === 0 && approvalProfileChoice === undefined
        && (current.target.kind === 'inline' || current.context.workflowTarget !== undefined)
        && (current.context.workspace?.sessionPlacement?.kind !== 'preset' || current.context.presetTarget !== undefined)
        && nextTarget === undefined && nextProject === undefined && deployment === undefined
        && actionApproval === undefined && registrationRepository === undefined && cloudGrowth === undefined) {
        let prepared: PreparedTriggerProjection;
        if (retainedCloudEnablement) {
          prepared = { fields: { health: 'available', target: current.target, context: current.context } };
        } else {
          const placement = !usesInvocationPlacement && current.context.workspace ? savedProject(row, current.context) : undefined;
          const admittedSource = hasEnabledSchedule(triggerWrites)
            ? await assertWrite(current.target, { ...current.context }, placement, caller, scope?.sessionId,
              false, false, scope, triggerEvents, triggerWrites, undefined, undefined, current.context.visibleTeamId)
            : await assertTargetAccess(current.target, { ...current.context }, triggerEvents, triggerWrites, caller, placement,
              undefined, undefined, current.context.visibleTeamId);
          prepared = await prepareTriggerProjection(current, row.scopeSessionId, admittedSource, resolveSelectedWorkflow(placement, caller));
        }
        // The Automation owner advances the outer revision while retaining
        // the private recipe and complete placement census verbatim.
        return writeResult(await deps.automations.reconcile(row.id, {
          expectedTemplateVersion: row.templateVersion, name: row.name, description: row.description, enabled: setEnabled,
          assignments: row.assignments.map(({ machineId, enabled, priority }) => ({ machineId, enabled, priority })),
          triggers, removedTriggers: [], ...dispatchSettings({ priority, maxActiveRuns }),
          ...(input.termsAcceptance === undefined ? {} : { termsAcceptance: input.termsAcceptance }),
        }, row, undefined, caller?.signal), input.triggerId, false, prepared);
      }
      if (!scope && current.target.kind === 'workflow' && nextTarget && (nextTarget.kind !== 'workflow' || nextTarget.ref !== current.target.ref)) refuseInput('workflow_trigger_target_mismatch');
      if (nextProject && reviewedProject === undefined) {
        // Placement belongs to the stored assignment/context, independently of
        // the old conversation's availability or current Session location.
        reviewedProject = savedProject(row, current.context);
        if (!reviewedProject) {
          // Converted predecessor rows can retain a plural placement census.
          // Their frozen Session address identifies an unchanged reviewed project.
          const conversation = current.target.kind === 'inline' ? current.target.definition.defaults.conversation : undefined;
          if (conversation?.kind === 'existing_session' && current.context.workspace) reviewedProject =
            machinePlace(conversation.machineId, current.context.workspace);
        }
      }
      // Cloud Growth schedules retain no Machine assignment. A disable-only
      // update does not need a project; the Automation owner preserves its
      // sealed target and invalidates queued occurrences in the same write.
      // A learning schedule needs none either, as when it was added.
      const selectedProject = nextProject ?? (usesInvocationPlacement || (row.assignments.length === 0
        && (enabled === false || cloudGrowth?.jobKind === 'workflow_template'))
        ? undefined : project(row, current.context));
      const targetProject = scope || !selectedProject ? selectedProject : resolveWorkflowProjectTargetMachineV1(selectedProject);
      const { machineId: _machineId, ...workspace } = targetProject ?? {};
      const { inlineDefinition: _inlineDefinition, inlineSavedBy: _inlineSavedBy, ...previous } = current.context;
      const context = AutomationStoredWorkflowDefinitionV2Schema.parse({ ...previous, ...contextPatch, ...(targetProject && { workspace }),
        ...(approvalProfileChoice === undefined ? {} : { approvalProfileId: approvalProfileChoice, approvalProfileChosen: true }),
        ...(scope?.onComplete === undefined ? {} : { onComplete: scope.onComplete }),
        ...inlineSteps(target, nextTarget ? caller : undefined, current.context) });
      const projectChanged = nextProject !== undefined && (reviewedProject === undefined
        || createCanonicalJsonSigningInput(reviewedProject) !== createCanonicalJsonSigningInput(targetProject));
      if (Object.keys(contextPatch).length || approvalProfileChoice !== undefined || nextTarget || projectChanged || deployment !== undefined) withoutTriggerApprovals(context);
      const previousTrigger = row.triggers.find(item => item.id === input.triggerId);
      if (trigger !== undefined && (trigger.kind === 'schedule' || previousTrigger?.kind === 'schedule')
        && !(trigger.kind === 'schedule' && previousTrigger?.kind === 'schedule'
          && sameStrictJsonValue(trigger.schedule, previousTrigger.schedule)) && context.actionApprovals) {
        context.actionApprovals = context.actionApprovals.filter(approval => approval.triggerId !== input.triggerId
          || !approval.operation.steps.some(step => step.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1));
        if (context.actionApprovals.length === 0) delete context.actionApprovals;
      }
      const switchedOn = new Set(setEnabled ? triggers.filter((item, index) => {
        const wasEnabled = row.triggers[index]?.enabled ?? false;
        return (item.enabled ?? wasEnabled) && !(row.enabled && wasEnabled);
      }).map(item => item.triggerId) : []);
      if (switchedOn.size && context.actionApprovals) {
        context.actionApprovals = context.actionApprovals.filter(row => !switchedOn.has(row.triggerId));
        if (context.actionApprovals.length === 0) delete context.actionApprovals;
      }
      if (deployment !== undefined && input.triggerId !== undefined) context.deploymentTriggers = [
        ...(context.deploymentTriggers ?? []).filter(row => row.triggerId !== input.triggerId),
        ...(deployment === null ? [] : [{ triggerId: input.triggerId, ...deployment }]),
      ];
      if (target.kind === 'inline' && context.visibleTeamId !== undefined) refuseInput('inline_trigger_team_not_allowed');
      const admittedSource = await assertWrite(target, context, targetProject, caller, scope?.sessionId, false, false, scope, triggerEvents, triggerWrites,
        armingRequest.armingCustody === 'hosted' ? 'restricted' : cloudGrowth ? 'unavailable' : undefined,
        undefined, nextTarget ? undefined : current.context.visibleTeamId,
        // An older choice this step can't use never keeps a trigger from being renamed or turned off.
        'inputs' in contextPatch || nextTarget !== undefined || trigger !== undefined || enabled === true);
      if (input.triggerId !== undefined) await prepareActionConsent({ context, definition: admittedSource.definition, project: targetProject, target,
        triggerKind: trigger?.kind ?? previousTrigger?.kind,
        triggerId: input.triggerId, enabled: setEnabled && (enabled ?? row.triggers.find(item => item.id === input.triggerId)?.enabled ?? false),
        initialDeployment: deployment != null && !current.context.deploymentTriggers?.some(item => item.triggerId === input.triggerId)
          && (trigger?.kind ?? row.triggers.find(item => item.id === input.triggerId)?.kind) === 'pluginEvent',
        mode: actionApproval, parent: { actionId: 'workflow.trigger.update', input: approvalInput(input) }, caller });
      await keepOwnApprovals({ context, definition: admittedSource.definition, project: targetProject, target,
        row, previous: current, edited: { triggerId: input.triggerId, kind: trigger?.kind, chosen: actionApproval !== undefined },
        parent: { actionId: 'workflow.trigger.update', input: approvalInput(input) }, caller });
      if (armingRequest.armingCustody !== undefined) context.display ??= { name: row.name, description: row.description };
      const prepared = await prepareTriggerProjection({ target, context }, row.scopeSessionId, admittedSource, resolveSelectedWorkflow(targetProject, caller));
      delete context.privateProvisionArm;
      delete context.startedByBroker;
      if (staysWithBroker && !rearms) context.startedByBroker = true;
      const armedTriggerId = input.triggerId ?? signedTrigger?.id;
      const armedSchedule = trigger ?? row.triggers.find(item => item.id === armedTriggerId);
      const arming = await prepareArming(armingRequest, { automationId: row.id, templateVersion: row.templateVersion + 1 },
        context, caller?.signal, armedTriggerId === undefined || !setEnabled || armedSchedule?.kind !== 'schedule' ? undefined
          : { triggerId: AutomationTriggerIdSchema.parse(armedTriggerId), trigger: { kind: 'schedule', schedule: armedSchedule.schedule,
            ...('overlapPolicy' in armedSchedule && armedSchedule.overlapPolicy !== undefined ? { overlapPolicy: armedSchedule.overlapPolicy } : {}),
            enabled: enabled ?? true } },
        { target, source: admittedSource, resolveWorkflow: resolveSelectedWorkflow(targetProject, caller),
          ...(nextTarget || !current.context.armedWorkflow ? {} : { replaced: current.context.armedWorkflow }) });
      if (current.context.privateProvisionArm && arming.restrictedArmingGrant?.issuerMode === 'private_provision_broker') {
        // Its Broker may refuse the new version. The earlier one is only turned off once it can be replaced.
        if (!deps.registerPrivateProvisionArm) refuse('automation_rearm_required');
        await deps.registerPrivateProvisionArm(arming.restrictedArmingGrant.brokerArm, caller?.signal);
      }
      await withdrawPrivateProvisionArm(row, current, caller);
      const savedTriggers = registrationRepository === undefined ? triggers : triggers.map(item => item.triggerId === input.triggerId
        ? { ...item, managedGithubRepositoryId: registrationRepository } : item);
      return writeResult(await reconcile(row, context, target, targetProject, { triggers: savedTriggers, removedTriggers: [], ...dispatchSettings({ priority, maxActiveRuns }),
        ...(cloudGrowth === undefined ? {} : { cloudGrowth }),
        ...arming },
        setEnabled, cloudGrowth !== undefined || !projectChanged, current.storedContext, caller), input.triggerId, false, prepared);
    },
    remove: async (raw: WorkflowTriggerRemoveRequestV1 & { triggerId: string }, sessionId?: string, caller?: Caller) => {
      const input = WorkflowTriggerRemoveRequestV1Schema.parse(raw);
      const row = await read(input.automationId, sessionId, caller);
      const trigger = row.triggers.find((item) => item.id === input.triggerId);
      if (!trigger) return writeResult(row, input.triggerId);
      let removedGscSchedule: PrivateGscSchedule | undefined;
      const current = row.executionRecipe?.v === 2 && row.cloudGscSchedule?.issuer === 'private_broker'
        ? await opened(row, false, caller) : await openedForBroker(row, caller);
      if (current) {
        const { privateProvisionArm, privateGscSchedule } = current.context;
        if (row.cloudGscSchedule?.issuer === 'private_broker' && !privateGscSchedule) refuse('gsc_rearm_required');
        if (privateGscSchedule?.triggerId === trigger.id) {
          await withdrawPrivateGscSchedule(privateGscSchedule, WORKFLOW_TRIGGER_REMOVE_ACTION_ID, input, caller);
          removedGscSchedule = privateGscSchedule;
        }
        if (privateProvisionArm?.triggerId === trigger.id) {
          await withdrawPrivateProvisionArm(row, current, caller);
        }
      }
      // A missing source still projects as unavailable and never prevents removal.
      // Finish optional source reads before the effect, so its accepted receipt needs no reread.
      const projected = await projectedDefinition(row, undefined, undefined, { caller });
      const prepared: PreparedTriggerProjection = { fields: {
        health: projected.set.health,
        ...(projected.set.target === undefined ? {} : { target: projected.set.target }),
        ...(projected.set.context === undefined ? {} : { context: projected.set.context }),
        ...(projected.set.destinations === undefined ? {} : { destinations: projected.set.destinations }),
        ...(projected.set.sourceSavedBy === undefined ? {} : { sourceSavedBy: projected.set.sourceSavedBy }),
        ...(projected.set.sourceSavedAt === undefined ? {} : { sourceSavedAt: projected.set.sourceSavedAt }),
        ...(projected.set.legacy === undefined ? {} : { legacy: projected.set.legacy }),
      }, definition: projected.definition, children: projected.children };
      const changes = { triggers: retainedTriggers(row).filter((item) => item.triggerId !== input.triggerId),
        removedTriggers: [{ triggerId: trigger.id, expectedRevision: trigger.revision }] };
      const removeOnly = () => deps.automations.reconcile(row.id, {
        expectedTemplateVersion: row.templateVersion, name: row.name, description: row.description, enabled: row.enabled,
        assignments: row.assignments.map(({ machineId, enabled, priority }) => ({ machineId, enabled, priority })),
        ...changes,
      }, row, undefined, caller?.signal);
      const saved = current ?? (row.executionRecipe?.v === 2 ? await opened(row, false, caller).catch(() => null) : null);
      let committed: WorkflowTriggerWrittenRow;
      if (saved?.context.actionAsks?.some(id => id === trigger.id)) {
        withoutTriggerAsk(saved.context, trigger.id);
        // The Home checks a changed Workflow like any save, a bare removal not: where it refuses, for instance because
        // the Environment is gone, the trigger still goes and only its Ask stays behind.
        committed = await reconcile(row, saved.context, saved.target, undefined, changes, row.enabled, true, undefined, caller)
          .then((written) => {
            if (prepared.fields.context) withoutTriggerAsk(prepared.fields.context, trigger.id);
            return written;
          }, removeOnly);
      } else committed = await removeOnly();
      return endPrivateGscAccess(await writeResult(committed, input.triggerId, false, prepared), removedGscSchedule, caller);
    },
    removeForWorkflow: (workflow: string, caller?: Caller) => removeWorkflowTriggersForDefinition({
      list: deps.automations.list,
      delete: async (automationId, row, signal) => {
        // Only a Workflow without a device of its own can have been signed for a Broker; the list leaves its recipe out.
        const armed = row?.assignments.length === 0 ? await deps.automations.get(automationId) : null;
        const current = armed && await openedForBroker(armed, caller);
        if (current) await withdrawPrivateProvisionArm(armed, current, caller);
        const deleted = await deps.automations.delete(automationId, row, signal);
        if (row) await detachPullRequests(row, caller);
        return deleted;
      },
    }, workflow, caller?.signal),
    turnOffPrivateProvisionWorkflows: async (caller?: Caller) => {
      const turnOff = async (row: AutomationDefinitionDetail | null) => {
        if (!row) return;
        const content = await openedForBroker(row, caller).catch((error: unknown) => {
          const code = readActionErrorCodeV1(error);
          if (code !== 'content_unavailable' && code !== 'source_unavailable') throw error;
          return 'unreadable' as const;
        });
        if (content === 'unreadable') {
          // Its withdrawal key can't be read, so only this Home can turn it off. It stays marked.
          if (row.enabled) await deps.automations.reconcile(row.id, { expectedTemplateVersion: row.templateVersion,
            name: row.name, description: row.description, enabled: false,
            assignments: row.assignments.map(({ machineId, enabled, priority }) => ({ machineId, enabled, priority })),
            triggers: retainedTriggers(row), removedTriggers: [] }, row, undefined, caller?.signal);
          return;
        }
        if (!content?.context.privateProvisionArm) return;
        await actions.update({ automationId: row.id, expectedRevision: row.templateVersion, patch: { enabled: false } }, caller)
          // One without a receipt is paused and marked by its own update.
          .catch((error: unknown) => { if (readActionErrorCodeV1(error) !== 'automation_not_turned_off') throw error; });
      };
      const stillOn: unknown[] = [];
      for (const row of await automationRows(deps.automations.listDetails, {})) {
        // Another device may have changed it since the list was read, so it gets one try with what is saved now.
        await writeWithFreshRow(row, turnOff, caller).catch((error: unknown) => {
          caller?.signal?.throwIfAborted();
          stillOn.push(error);
        });
      }
      // One that stays on must not keep the others on, and is never reported as turned off.
      if (stillOn.length > 0) throw stillOn[0];
    },
  };
  const findScoped = async (sessionId: string, triggerId: string) => {
    const row = (await scopedRows(deps.automations, sessionId)).find((row) => row.triggers.some((trigger) => trigger.id === triggerId));
    if (!row) refuse('content_unavailable');
    return read(row.id, sessionId);
  };
  const assertScopedTrigger = (trigger: SessionTriggerDefinitionV1 | SessionInitialTriggerDefinitionV1, sessionId?: string) => {
    if (trigger.kind === 'runLifecycle') refuseInput('session_trigger_kind_unsupported');
    if (trigger.kind === 'sessionLifecycle') {
      if (trigger.policy.kind === 'currentTurn' && (!('subject' in trigger) || trigger.subject?.kind !== 'session')) refuseInput('session_trigger_current_turn_requires_session');
    }
  };
  const resolveScopedTrigger = async <T extends SessionTriggerDefinitionV1>(trigger: T, sessionId: string, caller?: Caller) => {
    if (trigger.kind !== 'prComment' && trigger.kind !== 'ciFailed') return trigger;
    if ('triggerDefinitionEnvelope' in trigger) refuseInput('trigger_definition_envelope_not_allowed');
    if (!deps.pullRequests) refuse('target_unavailable');
    const links = trigger.pullRequest === undefined ? await deps.pullRequests.listLinks(sessionId, caller) : [];
    const pullRequest = trigger.pullRequest ?? (links.length === 1
      ? { repository: links[0]!.repository, number: links[0]!.number } : undefined);
    if (!pullRequest) refuse('pull_request_link_required');
    return { ...trigger, pullRequest };
  };
  const attachPullRequest = async (sessionId: string, result: Awaited<ReturnType<typeof writeResult>>, caller?: Caller) => {
    const trigger = result.set.triggers.find((item) => item.id === result.triggerId);
    if (!result.set.enabled || !trigger?.enabled || (trigger.kind !== 'prComment' && trigger.kind !== 'ciFailed')) return;
    if (!deps.pullRequests || !('pullRequest' in trigger)) refuse('target_unavailable');
    await deps.pullRequests.attach({ sessionId, automationId: result.set.automationId,
      triggerId: trigger.id, triggerRevision: trigger.revision, triggerKind: trigger.kind, pullRequest: trigger.pullRequest }, caller);
  };
  const assertContinuationOwner = async (target: TriggerTargetV1, sessionId: string, caller?: Caller,
    rolePolicy?: SessionExecutionRunRolePolicyRequestV1) => {
    if (!isKeepGoingTriggerTargetV1(target)) return;
    if (!deps.resolveSession) refuse('target_unavailable');
    const resolved = await deps.resolveSession(sessionId, caller, {
      checkNativeGoalOwner: true, ...(rolePolicy === undefined ? {} : { rolePolicy }),
    });
    if (resolved.nativeGoalOwner === true) refuse('native_goal_owner');
    if (resolved.nativeGoalOwner === null) refuse('target_unavailable');
    if (rolePolicy !== undefined && resolved.rolePolicy?.status === 'refused') refuse(resolved.rolePolicy.code);
  };
  const readSessionSets = async (sessionId: string) => {
    const rows = (await automationRows(deps.automations.listDetails, { scopeSessionId: sessionId }))
      .filter(row => row.scopeSessionId === sessionId);
    const resolveWorkflow = resolveWorkflowSourcesForList(rows.flatMap(row =>
      row.workflowDefinitionId && !row.hostedWorkflow ? [row.workflowDefinitionId] : []));
    return await Promise.all(rows.map(row => projection(row, undefined, undefined, { resolveWorkflow })));
  };
  const sessionActions: WorkflowTriggerActions = { ...actions,
    removeSessionKeepGoingTriggers: async (raw, caller) => {
      const listed = await sessionActions.sessionList(raw, caller);
      for (const set of listed.sets) {
        if (!isKeepGoingTriggerTargetV1(set.target)) continue;
        for (const trigger of set.triggers) {
          await sessionActions.sessionRemove({ sessionId: listed.sessionId, triggerId: trigger.id }, caller);
        }
      }
    },
    prepareSessionInitialTriggers: async (input: Readonly<{ initialTriggers: readonly SessionInitialTriggerV1[];
      project: WorkflowProjectTargetV1; preparedFinalSessionId: string; caller?: Caller }>): Promise<SessionInitialTriggerAdmissionV1[]> => {
      const prepared: SessionInitialTriggerAdmissionV1[] = [];
      for (const raw of input.initialTriggers) {
        input.caller?.signal?.throwIfAborted();
        const draft = SessionInitialTriggerV1Schema.parse(raw);
        assertScopedTrigger(draft.trigger);
        // Generic Event writes and PR/CI registration require a born Session;
        // preserve their early refusal before preparing any birth effects.
        const authoredTrigger = draft.trigger;
        switch (authoredTrigger.kind) {
          case 'pluginEvent':
          case 'prComment':
          case 'ciFailed':
            refuse('target_unavailable');
        }
        const context = triggerContext(draft, draft.target, input.project, input.caller);
        await assertWrite(draft.target, context, input.project, input.caller, undefined, true);
        const automationId = deps.newId('automation');
        const triggerId = AutomationTriggerIdSchema.parse(deps.newId('trigger'));
        const trigger = authoredTrigger.kind === 'sessionLifecycle'
          ? { ...authoredTrigger, subject: { kind: 'session' as const,
              serverId: input.caller?.serverIdentityId ?? refuse('target_unavailable'),
              sessionId: input.preparedFinalSessionId } }
          : authoredTrigger;
        if (trigger.kind === 'sessionLifecycle' && !deps.prepareBirthTrigger) refuse('target_unavailable');
        const admittedTrigger = deps.prepareBirthTrigger
          ? await deps.prepareBirthTrigger(automationId, triggerId, trigger) : trigger;
        prepared.push(SessionInitialTriggerAdmissionV1Schema.parse({ automationId,
          name: context.display?.name ?? WORKFLOW_TRIGGER_SET_STORAGE_NAME,
          description: context.display?.description ?? null,
          enabled: true, workflowDefinitionId: draft.target.kind === 'workflow' ? draft.target.ref : null,
          executionRecipe: await deps.sealContext({ automationId, templateVersion: 1, context, caller: input.caller }),
          assignments: [{ machineId: input.project.machineId, enabled: true }],
          triggers: [{ triggerId, trigger: admittedTrigger }],
        }));
      }
      return prepared;
    },
    list: async (raw: WorkflowTriggerListRequestV1, caller?: Caller, options?: Readonly<{ triggerSetsOnly?: true }>) => {
      const input = WorkflowTriggerListRequestV1Schema.parse(raw);
      if (!('lifetimeSession' in input)) return actions.list(input, caller);
      if ('automationId' in input) {
        await assertSessionAdmission(input.lifetimeSession.sessionId, caller);
        const row = await findRetained(input.automationId, caller);
        const sets = row?.scopeSessionId === input.lifetimeSession.sessionId ? [await projection(row)] : [];
        caller?.signal?.throwIfAborted();
        return { lifetimeSession: input.lifetimeSession, sets };
      }
      if (options?.triggerSetsOnly) {
        await assertSessionAdmission(input.lifetimeSession.sessionId, caller);
        const sets = await readSessionSets(input.lifetimeSession.sessionId);
        caller?.signal?.throwIfAborted();
        return { lifetimeSession: input.lifetimeSession, sets };
      }
      const { sessionId, ...listed } = await sessionActions.sessionList({ sessionId: input.lifetimeSession.sessionId }, caller);
      return { ...listed, lifetimeSession: { sessionId } };
    },
    add: async (raw: WorkflowTriggerAddRequestV1, caller?: Caller, readRunActionStep?: ReadRunActionStep) => {
      const input = WorkflowTriggerAddRequestV1Schema.parse(raw);
      if (!('lifetimeSession' in input) || input.lifetimeSession === undefined) return actions.add(input, caller, undefined, readRunActionStep);
      const { lifetimeSession, workflow, target, project: selectedProject, ...fields } = input;
      // A Session has its own Machine, so a place that names none is never its project.
      const sessionProject = machineProject(selectedProject);
      if (selectedProject && !sessionProject) refuseInput('session_trigger_project_mismatch');
      return sessionActions.sessionAdd({ ...fields, ...(sessionProject ? { project: sessionProject } : {}),
        target: target ?? { kind: 'workflow', ref: workflow! },
        sessionId: lifetimeSession.sessionId,
        ...(lifetimeSession.onComplete === undefined ? {} : { onComplete: lifetimeSession.onComplete }) }, caller);
    },
    update: async (raw: WorkflowTriggerUpdateRequestV1, caller?: Caller) => {
      const input = WorkflowTriggerUpdateRequestV1Schema.parse(raw);
      const row = await readRetained(input.automationId, caller);
      if (!row.scopeSessionId) {
        const renewal = deps.automaticRenewal && !row.arming ? readHeldStartRenewalV1(row) : null;
        if (renewal === 'never') return writeResult(row);
        if (renewal !== 'again') return actions.update(input, caller, undefined, row);
        return writeWithFreshRow(row, async (current, reread) => {
          if (!current || current.scopeSessionId) refuse('content_unavailable');
          if (!reread) return actions.update(input, caller, undefined, current);
          if (current.arming || readHeldStartRenewalV1(current) !== 'again') return writeResult(current);
          return actions.update(createWorkflowTriggerRenewalRequestV1({ automationId: current.id,
            revision: current.templateVersion, enabled: current.enabled }), caller, undefined, current);
        }, caller, error => {
          const code = readActionErrorCodeV1(error);
          if (code === 'currentness_conflict' && row.templateVersion !== input.expectedRevision) return true;
          // The CLI also maps Home's code to a Workflow failure, retaining the native cause.
          const cause = error && typeof error === 'object' && 'cause' in error ? error.cause : undefined;
          const native = code === 'currentness_conflict' ? parseActionExecuteFailure(cause)?.failureCause?.errorCode : code;
          return native === 'automation_template_version_conflict' || native === 'automation_trigger_revision_conflict';
        });
      }
      const authorized = await session(row.scopeSessionId, caller);
      const current = await opened(row, false, caller);
      const managed = readManagedMachineTriggerAction(input.patch.target ?? current.target);
      if (input.patch.project && !managed
        && createCanonicalJsonSigningInput(input.patch.project) !== createCanonicalJsonSigningInput(authorized.project)) refuseInput('session_trigger_project_mismatch');
      await assertContinuationOwner(input.patch.target ?? current.target, row.scopeSessionId, caller);
      if (input.patch.trigger) assertScopedTrigger(input.patch.trigger, row.scopeSessionId);
      const trigger = input.patch.trigger === undefined ? undefined
        : await resolveScopedTrigger(input.patch.trigger, row.scopeSessionId, caller);
      const result = await actions.update({ ...input, patch: { ...input.patch,
        ...(trigger === undefined ? {} : { trigger }), project: managed
          ? input.patch.project ?? project(row, current.context) : authorized.project } }, caller,
        { sessionId: row.scopeSessionId, onComplete: input.patch.onComplete, project: authorized.project, authority: authorized.authority });
      try {
        if (input.triggerId !== undefined
          && (input.patch.enabled === false || (input.patch.trigger && input.patch.trigger.kind !== 'prComment'
            && input.patch.trigger.kind !== 'ciFailed'))) {
          await detachPullRequests(row, caller, input.triggerId);
        } else {
          await attachPullRequest(row.scopeSessionId, result, caller);
        }
      } catch (cause) { return withPostWriteFailure(result, cause, PR_BINDING_FAILURE_PHASE); }
      return result;
    },
    remove: async (raw: WorkflowTriggerRemoveRequestV1, caller?: Caller) => {
      const input = WorkflowTriggerRemoveRequestV1Schema.parse(raw);
      if (input.triggerId !== undefined) {
        const row = await readRetained(input.automationId, caller);
        if (row.scopeSessionId) await assertSessionAdmission(row.scopeSessionId, caller, input.triggerId);
        const result = await actions.remove({ ...input, triggerId: input.triggerId }, row.scopeSessionId ?? undefined, caller);
        try {
          await detachPullRequests(row, caller, input.triggerId);
        } catch (cause) { return withPostWriteFailure(result, cause, PR_BINDING_FAILURE_PHASE); }
        return result;
      }
      const admission = caller?.workflowTriggerMutationAdmission;
      const row = admission?.actionId === WORKFLOW_TRIGGER_REMOVE_ACTION_ID && admission.row.id === input.automationId
        ? admission.row : await readRemovalSet(input.automationId, caller);
      let removedGscSchedule: PrivateGscSchedule | undefined;
      const current = row.executionRecipe?.v === 2 && row.cloudGscSchedule?.issuer === 'private_broker'
        ? await opened(row, false, caller) : await openedForBroker(row, caller, input.mayStillStart);
      if (current) {
        const { privateGscSchedule } = current.context;
        if (row.cloudGscSchedule?.issuer === 'private_broker' && !privateGscSchedule) refuse('gsc_rearm_required');
        await withdrawPrivateProvisionArm(row, current, caller);
        await withdrawPrivateGscSchedule(privateGscSchedule, WORKFLOW_TRIGGER_REMOVE_ACTION_ID, input, caller);
        removedGscSchedule = privateGscSchedule;
      }
      const deleted = await deps.automations.delete(row.id, row, caller?.signal);
      const result = await endPrivateGscAccess(withManagedWebhookRemovalWarning({ automationId: row.id, deleted: true as const,
        ...(deleted.removedRevision === undefined ? {} : { removedRevision: deleted.removedRevision }) },
        deleted.managedGithubRepositoryHookRemovalError), removedGscSchedule, caller);
      try {
        await detachPullRequests(row, caller);
      } catch (cause) { return withPostWriteFailure(result, cause, PR_BINDING_FAILURE_PHASE); }
      return result;
    },
    sessionList: async (raw: SessionTriggerListRequestV1, caller?: Caller) => {
      const input = SessionTriggerListRequestV1Schema.parse(raw);
      // Listing Account-owned trigger sets consumes no execution placement.
      // Session caller admission belongs here, once for this Action.
      await assertSessionAdmission(input.sessionId, caller);
      const readPullRequestLinks = async () => {
        const unavailable = { status: 'unavailable', code: 'target_unavailable' } as const;
        let pullRequestLinks: SessionTriggerPullRequestLinksV1 = unavailable;
        if (deps.pullRequests) {
          try {
            pullRequestLinks = await deps.pullRequests.listLinks(input.sessionId, caller);
          } catch (error) {
            caller?.signal?.throwIfAborted();
            const details = error && typeof error === 'object' ? Reflect.get(error, 'details') : undefined;
            const diagnostic = ActionRefusalDiagnosticV1Schema.safeParse(details && typeof details === 'object'
              ? Reflect.get(details, 'diagnostic') : undefined);
            if (diagnostic.success) pullRequestLinks = { ...unavailable, diagnostic: diagnostic.data };
          }
        }
        return pullRequestLinks;
      };
      const [sets, pullRequestLinks] = await Promise.all([readSessionSets(input.sessionId), readPullRequestLinks()]);
      caller?.signal?.throwIfAborted();
      return { sessionId: input.sessionId, sets, pullRequestLinks };
    },
    sessionAdd: async (raw: SessionTriggerAddRequestV1, caller?: Caller) => {
      const { sessionId, onComplete, project: selectedProject, ...input } = SessionTriggerAddRequestV1Schema.parse(raw);
      const authorized = await session(sessionId, caller);
      if (selectedProject && !readManagedMachineTriggerAction(input.target)
        && createCanonicalJsonSigningInput(selectedProject) !== createCanonicalJsonSigningInput(authorized.project)) {
        refuseInput('session_trigger_project_mismatch');
      }
      // Judge and the optional Second opinion both use this same detached, read-only Run on the Session Agent.
      await assertContinuationOwner(input.target, sessionId, caller, {
        scope: 'detached', intent: 'agent', runClass: 'long_lived', retentionPolicy: 'resumable', workspaceWrites: 'deny',
      });
      assertScopedTrigger(input.trigger, sessionId);
      const trigger = await resolveScopedTrigger(input.trigger, sessionId, caller);
      const result = await actions.add(WorkflowTriggerAddRequestV1Schema.parse({ ...input, trigger, project: selectedProject ?? authorized.project }), caller,
        { sessionId, onComplete, project: authorized.project, authority: authorized.authority });
      try {
        await attachPullRequest(sessionId, result, caller);
      } catch (cause) { return withPostWriteFailure(result, cause, PR_BINDING_FAILURE_PHASE); }
      return result;
    },
    sessionRemove: async (raw: SessionTriggerRemoveRequestV1, caller?: Caller) => {
      const input = SessionTriggerRemoveRequestV1Schema.parse(raw);
      const { firingTrigger } = await session(input.sessionId, caller, input.triggerId);
      // The claim retains the firing set after a previous/coalesced occurrence
      // detached its trigger. Only that authorized set may use remove's no-op.
      const row = firingTrigger ? await read(firingTrigger.automationId, input.sessionId)
        : await findScoped(input.sessionId, input.triggerId);
      const result = await actions.remove({ automationId: row.id, triggerId: input.triggerId }, input.sessionId, caller);
      try {
        await detachPullRequests(row, caller, input.triggerId);
      } catch (cause) { return withPostWriteFailure(result, cause, PR_BINDING_FAILURE_PHASE); }
      return result;
    },
  };
  return sessionActions;
}
