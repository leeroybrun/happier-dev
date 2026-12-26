import { MACHINE_REQUEST_REACHABILITY_FAILURE_CODES_V1 } from '../../machines/machineReachabilityV1.js';
import * as zMini from '../../zodRuntimePolicy.js';
import { ManagedGithubRepositoryIdV1Schema, ManagedGithubRepositoryHookSaveResultV1Schema, ManagedSep3415WebhookSaveResultV1Schema } from '../../automations/automationEventSetupResultV1.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { PrivateGscOAuthEnrollmentSchema } from '../../growth/privateGscOAuth.js';
import { ActionExecuteFailureSchema } from '../../actions/actionExecutionResult.js';
import { ActionRefusalDiagnosticV1Schema } from '../../actions/actionRefusalDiagnostic.js';
import { DeploymentBackupRunInputV1Schema } from '../../deployments/deploymentBackupActionsV1.js';
import { DeploymentEnvironmentRefV1Schema, DeploymentPreviewTemplateRefV1Schema } from '../../deployments/deploymentEnvironmentRefV1.js';
import { isCloudDeploymentReceiptTriggerV1, isDeploymentReceiptChangedEventV1, isEnvironmentDeploymentSucceededTriggerV1, readDeploymentPreviewReceiptTemplateV1 } from '../../deployments/deploymentReceiptEventsV1.js';
import { isHealthCheckSourceMovedToHomeV1 } from '../../deployments/healthCheckSourceV1.js';
import { WorkflowDefinitionSavedByV1Schema } from '../workflowDefinitionV1.js';
import { ArtifactSavedByPersonV1Schema } from '../../artifacts/artifactBinaryV1.js';
import { ArtifactCallerAccessV1Schema } from '../../artifacts/artifactAccessV1.js';
import { z } from '../../zodRuntimePolicy.js';
import { WorkflowDestinationsV1Schema } from '../workflowDestinationsV1.js';
import { AutomationAuthoredPullRequestTriggerSchema, AutomationTriggerDefinitionInputSchema, AutomationTriggerDefinitionSchema, AutomationPluginEventDefinitionTriggerSchema, AutomationSessionLifecycleTriggerSchema, AutomationSessionLifecycleAuthoredTriggerInputSchema } from '../../automations/automationTriggerDefinition.js';
import { AutomationTriggerIdSchema, AutomationTriggerRevisionSchema } from '../../automations/automationTriggerIdentity.js';
import { OPAQUE_CURSOR_SCHEMA } from '../../automations/automationActionSpecsV1.js';
import { HostedTermsAcceptanceSchema } from '../../auth/hostedTermsAcceptance.js';
import { HostedDataViewDeliverySelectionV1Schema } from '../../dataViews/hostedDataViewActionsV1.js';
import { AutomationEventSourceStatusV1Schema } from '../../automations/automationEventSourceStatusV1.js';
import { AutomationHealthCheckSubjectV1Schema } from '../../automations/automationSubjectV1.js';
import { AutomationTriggerReferenceV1Schema } from '../../automations/automationTriggerIdentity.js';
import { AutomationCloudDataViewTargetSchema, AutomationCloudGrowthTargetSchema, AutomationDefinitionDetailSchema, AutomationDefinitionListRequestSchema, AutomationEnvironmentHealthCheckSelectionV1Schema, AutomationScheduledSocialPostIdSchema, AutomationScheduleHoldV1Schema, AutomationV3RulePrioritySchema, AutomationV3RuleMaxConcurrentRunsSchema } from '../../automations/automationApiV3.js';
import { AutomationRunStateV3Schema } from '../../automations/automationRunStateV3.js';
import { AutomationOnceScheduleSchema } from '../../automations/automationSchedule.js';
import { WorkflowRunLastStartedSummaryV1Schema } from '../workflowProgressV1.js';
import { AutomationSubjectV1Schema, type AutomationSubjectV1 } from '../../automations/automationSubjectV1.js';
import { AutomationIdV1Schema } from '../../automations/automationIdV1.js';
import { AutomationManualIdempotencyKeyV1Schema } from '../../automations/automationOccurrenceV1.js';
import { AutomationTriggerDetailSchema, AutomationScheduleTriggerProjectionSchema,
  AutomationPluginEventTriggerProjectionSchema, AutomationSessionLifecycleTriggerProjectionSchema,
  AutomationActionTriggerProjectionSchema, AutomationEventSourceCatalogStatusSchema, AutomationPullRequestWatchProjectionV1Schema,
  AutomationCheckpointedPullObservationSchema } from '../../automations/automationTriggerProjectionV1.js';
import { AutomationRunLifecycleTriggerSchema } from '../../automations/automationRunLifecycle.js';
import { asProtocolZod, type ProtocolZodSchema } from '../../plugins/actions/internalProtocolZodAdapter.js';
import { AutomationDeploymentTriggerFilterV1Schema, AutomationManagedTargetV1Schema, AutomationObservationOnlyDefinitionV1Schema, AutomationObservationOnlyDraftV1Schema, AutomationStoredWorkflowDefinitionV2Schema, AutomationWorkflowTriggerContextV1Schema } from '../../automations/automationWorkflowRecipeSchemaV2.js';
import { WorkflowProjectTargetV1Schema, WorkflowRunsOnTargetV1Schema, type WorkflowProjectTargetV1 } from '../workflowWorkspaceV1.js';
import { WorkflowAutomationDefinitionRefV1StringSchema } from '../workflowDefinitionRefV1.js';
import { TriggerTargetV1Schema } from './triggerTargetV1.js';
import { SessionIdSchema } from '../../sessions/idsV1.js';
import { AutomationPullRequestTriggerSchema } from '../../automations/pullRequestTrigger.js';
import { AutomationSessionLifecyclePolicySchema } from '../../automations/automationSessionLifecycle.js';
import { AutomationEventTriggerDefinitionStoredPayloadV1Schema } from '../../automations/automationEventV1.js';
import { ScmHostingProviderKindSchema } from '../../scm/pullRequests.js';
import { HealthCheckSubjectV1Schema } from '../../deployments/healthCheckSubjectV1.js';
import { HealthCheckCauseV1Schema, HealthCheckStatusV1Schema } from '../../deployments/healthCheckV1.js';
import { HealthCheckSourceConfigV1Schema } from '../../deployments/healthCheckSourceV1.js';
import { AutomationEventSourceInstanceIdV1Schema } from '../../automations/automationEventJsonBoundsV1.js';
import { AutomationActionTriggerSchema } from '../../automations/automationActionTriggerV1.js';
import { AutomationTriggerActionIdV1Schema, AutomationActionPhaseV1Schema } from '../../automations/automationActionIdentityV1.js';

const Revision = z.number().check(z.int(), z.nonnegative(), z.int());
/** Safe author identity shared by attached and Workflow-level trigger summaries. */
export const WorkflowTriggerSetUpByV1Schema = lazyZodSchema(() => z.strictObject({
  accountId: ArtifactSavedByPersonV1Schema.shape.accountId,
  displayName: z.nullable(z.string()),
}));
export type WorkflowTriggerSetUpByV1 = z.infer<typeof WorkflowTriggerSetUpByV1Schema>;
/** Only public list-safe inputs consumed by the shared human-readable trigger summary. */
export const WorkflowTriggerSummaryInputV1Schema = lazyZodSchema(() => {
  const historyIdentity = {
    automationId: zMini.optional(asProtocolZod(AutomationIdV1Schema)),
    triggerId: zMini.optional(AutomationTriggerIdSchema),
    /** False when the trigger or its set is off, so every summary says Off where its detail does; older summaries omit it. */
    enabled: zMini.optional(z.boolean()),
    setUpBy: zMini.optional(WorkflowTriggerSetUpByV1Schema),
  };
  return z.discriminatedUnion('kind', [
    zMini.extend(zMini.pick(AutomationActionTriggerProjectionSchema, { kind: true, phase: true, actionIds: true,
      subjectKind: true, subjectKey: true, mode: true, onFailure: true }), historyIdentity),
    zMini.extend(zMini.pick(AutomationScheduleTriggerProjectionSchema, { kind: true, schedule: true }), {
      ...historyIdentity,
      /** Exact enabled occurrence from the scheduler; older summaries omit it. */
      nextRunAt: zMini.optional(AutomationScheduleTriggerProjectionSchema.shape.nextRunAt),
      remainingOccurrences: AutomationScheduleTriggerProjectionSchema.shape.remainingOccurrences,
    }),
    zMini.extend(zMini.pick(AutomationPluginEventTriggerProjectionSchema, { kind: true, eventRef: true }), historyIdentity),
    zMini.extend(zMini.pick(AutomationSessionLifecycleTriggerProjectionSchema, { kind: true, events: true, filter: true }), historyIdentity),
    zMini.extend(zMini.pick(AutomationRunLifecycleTriggerSchema, { kind: true, condition: true }), historyIdentity),
    z.strictObject({ kind: z.literal('prComment'), ...historyIdentity }),
    z.strictObject({ kind: z.literal('ciFailed'), ...historyIdentity }),
  ]);
});
export type WorkflowTriggerSummaryInputV1 = z.infer<typeof WorkflowTriggerSummaryInputV1Schema>;
/** Selected, list-safe rows; the query owner admits visibility before this projection. */
export const WorkflowAttachedTriggerV1Schema = lazyZodSchema(() => z.strictObject({
  automationId: asProtocolZod(AutomationIdV1Schema),
  triggerId: AutomationTriggerIdSchema,
  workflowDefinitionId: z.nullable(WorkflowAutomationDefinitionRefV1StringSchema),
  workflowAccess: z.optional(z.strictObject({
    /** Null when a Team owns the Workflow. */
    ownerAccountId: z.nullable(ArtifactSavedByPersonV1Schema.shape.accountId),
    access: ArtifactCallerAccessV1Schema,
  })),
  relation: z.enum(['direct', 'context']),
  /** The peer schedule or after-deployment check is saved on the selected Environment itself. */
  environmentScheduleAttachment: z.optional(z.literal(true)),
  enabled: z.boolean(),
  revision: AutomationTriggerRevisionSchema,
  summary: WorkflowTriggerSummaryInputV1Schema,
  sourceStatus: z.optional(z.nullable(AutomationEventSourceStatusV1Schema)),
  sourceCatalogStatus: z.optional(z.nullable(AutomationEventSourceCatalogStatusSchema)),
  lastRun: z.optional(z.nullable(WorkflowRunLastStartedSummaryV1Schema)),
  setUpBy: WorkflowTriggerSetUpByV1Schema,
}));
export type WorkflowAttachedTriggerV1 = z.infer<typeof WorkflowAttachedTriggerV1Schema>;
/** Denied references are represented only by a scope-wide count, independent of the displayed page. */
export const WorkflowAttachedTriggerPageV1Schema: z.ZodMiniObject<{
    attached: z.ZodMiniArray<typeof WorkflowAttachedTriggerV1Schema>;
    nextCursor: z.ZodMiniNullable<typeof OPAQUE_CURSOR_SCHEMA>;
    skippedNotSharedCount: z.ZodMiniNumber<number>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  attached: z.array(WorkflowAttachedTriggerV1Schema),
  nextCursor: z.nullable(OPAQUE_CURSOR_SCHEMA),
  skippedNotSharedCount: z.number().check(z.int(), z.nonnegative()),
}));
export type WorkflowAttachedTriggerPageV1 = z.infer<typeof WorkflowAttachedTriggerPageV1Schema>;
/** Intended Event membership needs only its current declaration locator, never private source configuration. */
export const WorkflowIntendedPluginEventV1Schema = lazyZodSchema(() => z.pick(AutomationPluginEventDefinitionTriggerSchema, {
  kind: true, eventRef: true, observationTransport: true,
}));
export type WorkflowIntendedPluginEventV1 = z.infer<typeof WorkflowIntendedPluginEventV1Schema>;
/** Stored rows retain their identity; pending Event rows carry the declaration's source locator. */
export const WorkflowIntendedTriggerV1Schema: z.ZodMiniUnion<readonly [typeof WorkflowTriggerSummaryInputV1Schema, typeof WorkflowIntendedPluginEventV1Schema]> = lazyZodSchema(() => z.union([
  WorkflowTriggerSummaryInputV1Schema, WorkflowIntendedPluginEventV1Schema,
]));
export type WorkflowIntendedTriggerV1 = z.infer<typeof WorkflowIntendedTriggerV1Schema>;
export const WorkflowTriggerSummaryV1Schema = lazyZodSchema(() => z.strictObject({
  workflowDefinitionId: WorkflowAutomationDefinitionRefV1StringSchema,
  triggers: z.array(WorkflowTriggerSummaryInputV1Schema),
  nextRunAt: z.nullable(z.number().check(z.int(), z.nonnegative())),
}));
export type WorkflowTriggerSummaryV1 = z.infer<typeof WorkflowTriggerSummaryV1Schema>;

type WorkflowTriggerSummarySourceBaseV1 = Readonly<{ id: string; enabled: boolean }>;
export type WorkflowTriggerSummarySourceTriggerV1 =
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{ kind: 'action'; consentFor: unknown }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'action';
      phase: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['phase'];
      actionIds: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['actionIds'];
      subjectKind?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['subjectKind'];
      subjectKey?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['subjectKey'];
      mode?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['mode'];
      onFailure?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'action' }>['onFailure'];
    }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'schedule';
      schedule: Extract<WorkflowTriggerSummaryInputV1, { kind: 'schedule' }>['schedule'];
      nextRunAt: number | null;
      remainingOccurrences?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'schedule' }>['remainingOccurrences'];
    }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'pluginEvent';
      eventRef: Extract<WorkflowTriggerSummaryInputV1, { kind: 'pluginEvent' }>['eventRef'];
      sourceContractVersion?: number | null;
      sourceSelectorId?: string | null;
    }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'sessionLifecycle';
      events: Extract<WorkflowTriggerSummaryInputV1, { kind: 'sessionLifecycle' }>['events'];
      filter?: Extract<WorkflowTriggerSummaryInputV1, { kind: 'sessionLifecycle' }>['filter'];
    }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'runLifecycle';
      condition: Extract<WorkflowTriggerSummaryInputV1, { kind: 'runLifecycle' }>['condition'];
    }>)
  | (WorkflowTriggerSummarySourceBaseV1 & Readonly<{
      kind: 'prComment' | 'ciFailed';
      watch?: Readonly<{ nextRunAt: number | null }>;
    }>);

/** Both owned and Team projections consume the scheduler's next time, never recompute it. */
export function summarizeWorkflowTriggerInputsV1(row: Readonly<{
  id: string; workflowDefinitionId?: string | null; enabled: boolean;
  setUpBy?: WorkflowTriggerSetUpByV1;
  triggers: readonly WorkflowTriggerSummarySourceTriggerV1[];
}>): Pick<WorkflowTriggerSummaryV1, 'triggers' | 'nextRunAt'> {
    const summary: Pick<WorkflowTriggerSummaryV1, 'triggers' | 'nextRunAt'> = { triggers: [], nextRunAt: null };
    for (const trigger of row.triggers) {
      const historyIdentity = { automationId: row.id, triggerId: AutomationTriggerIdSchema.parse(trigger.id), enabled: row.enabled && trigger.enabled,
        ...(row.setUpBy === undefined ? {} : { setUpBy: row.setUpBy }) };
      switch (trigger.kind) {
        case 'action': {
          if ('consentFor' in trigger) break;
          summary.triggers.push({ ...historyIdentity, kind: trigger.kind, phase: trigger.phase, actionIds: trigger.actionIds,
            ...(trigger.subjectKind === undefined ? {} : { subjectKind: trigger.subjectKind, subjectKey: trigger.subjectKey }),
            ...(trigger.mode === undefined ? {} : { mode: trigger.mode }),
            ...(trigger.onFailure === undefined ? {} : { onFailure: trigger.onFailure }) });
          break;
        }
        case 'schedule': {
          const nextRunAt = row.enabled && trigger.enabled ? trigger.nextRunAt : null;
          summary.triggers.push({ ...historyIdentity, kind: trigger.kind, schedule: trigger.schedule, nextRunAt,
            ...(trigger.remainingOccurrences === undefined ? {} : { remainingOccurrences: trigger.remainingOccurrences }) });
          if (nextRunAt !== null) summary.nextRunAt = summary.nextRunAt === null ? nextRunAt : Math.min(summary.nextRunAt, nextRunAt);
          break;
        }
        case 'pluginEvent':
          if (!isHealthCheckSourceMovedToHomeV1(trigger, row.triggers)) summary.triggers.push({ ...historyIdentity, kind: trigger.kind, eventRef: trigger.eventRef });
          break;
        case 'sessionLifecycle': summary.triggers.push({
          ...historyIdentity,
          kind: trigger.kind,
          events: trigger.events,
          ...(trigger.filter === undefined ? {} : { filter: trigger.filter }),
        }); break;
        case 'runLifecycle': summary.triggers.push({ ...historyIdentity, kind: trigger.kind, condition: trigger.condition }); break;
        case 'prComment': case 'ciFailed': {
          summary.triggers.push({ ...historyIdentity, kind: trigger.kind });
          const nextRunAt = row.enabled && trigger.enabled ? trigger.watch?.nextRunAt ?? null : null;
          if (nextRunAt !== null) summary.nextRunAt = summary.nextRunAt === null ? nextRunAt : Math.min(summary.nextRunAt, nextRunAt);
          break;
        }
      }
    }
    return summary;
}

export function summarizeWorkflowTriggerRowsV1(rows: readonly Parameters<typeof summarizeWorkflowTriggerInputsV1>[0][]): Map<string, WorkflowTriggerSummaryV1> {
  const result = new Map<string, WorkflowTriggerSummaryV1>();
  for (const row of rows) {
    if (!row.workflowDefinitionId) continue;
    const incoming = summarizeWorkflowTriggerInputsV1(row);
    const summary = result.get(row.workflowDefinitionId);
    if (!summary) result.set(row.workflowDefinitionId, { workflowDefinitionId: row.workflowDefinitionId, ...incoming });
    else {
      summary.triggers.push(...incoming.triggers);
      if (incoming.nextRunAt !== null) summary.nextRunAt = summary.nextRunAt === null
        ? incoming.nextRunAt : Math.min(summary.nextRunAt, incoming.nextRunAt);
    }
  }
  return result;
}
const ContextFields = lazyZodSchema(() => zMini.omit(AutomationWorkflowTriggerContextV1Schema, { onComplete: true }));
// Older editors may echo this stored field. The trigger owner ignores it.
const echoedApprovalProfileChoice = () => z.optional(z.unknown());
/** A policy-independent capture identity; Environment edits do not rewrite a saved Workflow's target. */
export const WorkflowDeploymentBackupTargetV1Schema = lazyZodSchema(() => z.omit(DeploymentBackupRunInputV1Schema, { expectedRevision: true }));
export const WorkflowTriggerListRequestV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({
    actionId: AutomationTriggerActionIdV1Schema,
    phase: z.optional(AutomationActionPhaseV1Schema),
    limit: z.optional(AutomationDefinitionListRequestSchema.shape.limit),
    cursor: z.optional(AutomationDefinitionListRequestSchema.shape.cursor),
  }),
  z.strictObject({
    subject: AutomationSubjectV1Schema,
    contextSubjects: z.optional(z.array(AutomationSubjectV1Schema)),
    limit: z.optional(AutomationDefinitionListRequestSchema.shape.limit),
    cursor: z.optional(AutomationDefinitionListRequestSchema.shape.cursor),
  }),
  z.strictObject({ workflow: WorkflowAutomationDefinitionRefV1StringSchema }),
  z.strictObject({ managedTarget: AutomationManagedTargetV1Schema }),
  z.strictObject({ deploymentPreviewEnrollment: DeploymentPreviewTemplateRefV1Schema }),
  z.strictObject({ deploymentBackup: WorkflowDeploymentBackupTargetV1Schema }),
  z.strictObject({ backupFreshness: z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema) }) }),
  z.strictObject({ deploymentBackupEnvironment: z.strictObject({
    serverId: WorkflowDeploymentBackupTargetV1Schema.shape.serverId,
    environmentId: WorkflowDeploymentBackupTargetV1Schema.shape.environmentId,
  }) }),
  z.strictObject({ healthSource: z.union([
    z.strictObject({ sourceInstanceIds: z.array(AutomationEventSourceInstanceIdV1Schema) }),
    AutomationEnvironmentHealthCheckSelectionV1Schema,
  ]) }),
  z.strictObject({ scope: z.enum(['account_inline', 'account_all', 'account_source_unavailable']) }),
  /** Only these inline sets, so a caller that knows its Automations need not open every inline set. */
  z.strictObject({ scope: z.literal('account_inline'), automationIds: z.array(asProtocolZod(AutomationIdV1Schema)) }),
  z.strictObject({ lifetimeSession: z.pick(WorkflowTriggerLifetimeSessionV1Schema, { sessionId: true }) }),
  z.strictObject({ lifetimeSession: z.pick(WorkflowTriggerLifetimeSessionV1Schema, { sessionId: true }), automationId: asProtocolZod(AutomationIdV1Schema) }),
  z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema), review: z.literal(true) }),
  z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema), dataViewReview: z.literal(true) }),
  z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema), triggerId: AutomationTriggerIdSchema }),
  z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema) }),
]));
const WorkflowTriggerLifetimeSessionV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: asProtocolZod(SessionIdSchema),
  onComplete: z.optional(AutomationStoredWorkflowDefinitionV2Schema.shape.onComplete),
}));
/** A Machine-local Database Event already names the accepted checkout where it can run. */
export function readWorkflowTriggerSubjectProjectV1(trigger: Readonly<{ kind: string; subject?: AutomationSubjectV1 }>): WorkflowProjectTargetV1 | undefined {
  if (trigger.kind !== 'pluginEvent' || trigger.subject?.kind !== 'database') return undefined;
  const { target, serverId } = trigger.subject;
  if (target.kind !== 'worktree' && target.kind !== 'manual') return undefined;
  const { workspace } = target;
  if (workspace.serverId !== serverId) return undefined;
  const project = WorkflowProjectTargetV1Schema.safeParse({
    machineId: workspace.kind === 'managed' ? workspace.controller.machineId : workspace.machineId,
    directory: workspace.rootPath, workspaceRefId: workspace.workspaceId,
    ...(workspace.kind === 'managed' ? { sessionPlacement: { kind: 'in_place', workspace } } : {}),
  });
  return project.success ? project.data : undefined;
}

const workflowTriggerDispatchFields = () => ({
  priority: z.optional(AutomationV3RulePrioritySchema),
  maxActiveRuns: z.optional(z.nullable(AutomationV3RuleMaxConcurrentRunsSchema)),
});

const workflowTriggerArmingCustodySchema = lazyZodSchema(() => z.enum(['device', 'hosted']));

const privateProvisionIssuerSchema = lazyZodSchema(() => z.literal('private_provision_broker'));

const triggerArmingFields = () => ({
  armingCustody: z.optional(workflowTriggerArmingCustodySchema),
  termsAcceptance: z.optional(HostedTermsAcceptanceSchema),
});

const WorkflowTriggerExecutableAddRequestV1Schema: z.ZodMiniObject<
  {
    trigger: typeof SessionTriggerDefinitionInputV1Schema;
    managedGithubRepositoryId: z.ZodMiniOptional<typeof ManagedGithubRepositoryIdV1Schema>;
    deployment: z.ZodMiniOptional<typeof AutomationDeploymentTriggerFilterV1Schema>;
    deploymentEnvironment: z.ZodMiniOptional<typeof DeploymentEnvironmentRefV1Schema>;
    actionApproval: z.ZodMiniOptional<z.ZodMiniEnum<{ automatic: 'automatic'; ask: 'ask' }>>;
  } & ReturnType<typeof zMini.partial<typeof ContextFields>>['shape'] & {
    workflow: zMini.ZodMiniOptional<typeof WorkflowAutomationDefinitionRefV1StringSchema>;
    target: zMini.ZodMiniOptional<typeof TriggerTargetV1Schema>;
    project: z.ZodMiniOptional<typeof WorkflowRunsOnTargetV1Schema>;
    cloudGrowth: z.ZodMiniOptional<typeof AutomationCloudGrowthTargetSchema>;
    lifetimeSession: z.ZodMiniOptional<typeof WorkflowTriggerLifetimeSessionV1Schema>;
    observationOnly: z.ZodMiniOptional<z.ZodMiniNever>;
    armingCustody: z.ZodMiniOptional<typeof workflowTriggerArmingCustodySchema>;
    armingIssuer: z.ZodMiniOptional<typeof privateProvisionIssuerSchema>;
    termsAcceptance: z.ZodMiniOptional<typeof HostedTermsAcceptanceSchema>;
    priority: z.ZodMiniOptional<typeof AutomationV3RulePrioritySchema>;
    maxActiveRuns: z.ZodMiniOptional<z.ZodMiniNullable<typeof AutomationV3RuleMaxConcurrentRunsSchema>>;
  },
  z.core.$strict
> = lazyZodSchema(() => z.strictObject({
  ...workflowTriggerDispatchFields(),
  workflow: zMini.optional(WorkflowAutomationDefinitionRefV1StringSchema),
  target: zMini.optional(TriggerTargetV1Schema),
  project: z.optional(WorkflowRunsOnTargetV1Schema),
  cloudGrowth: z.optional(AutomationCloudGrowthTargetSchema),
  lifetimeSession: z.optional(WorkflowTriggerLifetimeSessionV1Schema),
  observationOnly: z.optional(z.never()),
  ...triggerArmingFields(),
  armingIssuer: z.optional(privateProvisionIssuerSchema),
  ...zMini.partial(ContextFields).shape,
  trigger: SessionTriggerDefinitionInputV1Schema,
  managedGithubRepositoryId: z.optional(ManagedGithubRepositoryIdV1Schema),
  deployment: z.optional(AutomationDeploymentTriggerFilterV1Schema),
  /** Scope of an Environment schedule, after-deployment check, deployment receipt or preview registration. */
  deploymentEnvironment: z.optional(DeploymentEnvironmentRefV1Schema),
  actionApproval: z.optional(z.enum(['automatic', 'ask'])),
}).check(z.superRefine((value, ctx) => {
  if (value.armingIssuer !== undefined && value.armingCustody !== 'hosted') {
    ctx.addIssue({ code: 'custom', path: ['armingIssuer'], message: 'A private provision issuer requires hosted custody' });
  }
  const environment = value.deploymentEnvironment;
  const hostedDeployment = value.cloudGrowth?.jobKind === 'seo_crawl' && value.trigger.kind === 'pluginEvent'
    && value.deployment === undefined && environment !== undefined && isCloudDeploymentReceiptTriggerV1(value.trigger, environment);
  const cloudSchedule = value.trigger.kind === 'schedule'
    && (value.cloudGrowth?.jobKind !== 'social_publish' || value.trigger.schedule.kind === 'once');
  const learningTarget = value.cloudGrowth?.jobKind === 'workflow_template' ? value.cloudGrowth : undefined;
  if (learningTarget) {
    const learningReference = value.target?.kind === 'workflow' ? value.target.ref : value.workflow;
    if (!cloudSchedule || learningTarget.workflow !== learningReference) {
      ctx.addIssue({ code: 'custom', path: ['cloudGrowth'], message: 'Choose the Growth Learning Workflow used by this schedule' });
    }
  } else if (value.cloudGrowth && ((!cloudSchedule && !hostedDeployment)
    || value.target?.kind !== 'inline' || !value.project)) {
    ctx.addIssue({ code: 'custom', path: ['cloudGrowth'], message: 'Cloud Growth requires an inline schedule or eligible deployment receipt and an authoring project' });
  }
  if (environment) {
    const environmentSchedule = value.trigger.kind === 'schedule' && value.deployment === undefined && environment.previewRole === undefined;
    const inlinePreview = value.trigger.kind === 'pluginEvent' && value.target?.kind === 'inline'
      && value.executionTarget?.kind === 'detached_run' && value.deployment === undefined;
    const previewReceipt = value.trigger.kind === 'pluginEvent' && isDeploymentReceiptChangedEventV1(value.trigger);
    const previewReceiptAddress = inlinePreview && previewReceipt && 'sourceConfig' in value.trigger
      ? readDeploymentPreviewReceiptTemplateV1(value.trigger.sourceConfig) : null;
    const previewEnrollment = inlinePreview && (environment.previewRole === 'preview_admission' && !previewReceipt
      || environment.previewRole === undefined && previewReceiptAddress?.serverId === environment.serverId
        && previewReceiptAddress.environmentId === environment.environmentId);
    const environmentReceipt = value.trigger.kind === 'pluginEvent' && value.target?.kind === 'inline'
      && environment.previewRole === undefined && (hostedDeployment || value.deployment !== undefined)
      && value.inputs?.serverId === environment.serverId
      && value.inputs?.environmentId === environment.environmentId;
    const environmentCheck = (value.workflow !== undefined || value.target?.kind === 'workflow') && value.deployment === undefined
      && environment.previewRole === undefined && isEnvironmentDeploymentSucceededTriggerV1(value.trigger, environment);
    if ((!environmentSchedule && !environmentCheck && !environmentReceipt && !previewEnrollment) || value.deploymentPreview !== undefined || value.lifetimeSession !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['deploymentEnvironment'],
        message: 'Choose the Environment used by this trigger' });
    }
  }
  const usesInvocationPlacement = (value.workflow !== undefined || value.target?.kind === 'workflow')
    && value.trigger.kind === 'action' && !('consentFor' in value.trigger)
    && value.actionApproval !== 'automatic' && value.deployment === undefined && value.deploymentPreview === undefined;
  if (value.project === undefined && value.lifetimeSession === undefined && !usesInvocationPlacement && !learningTarget
    && readWorkflowTriggerSubjectProjectV1(value.trigger) === undefined) {
    ctx.addIssue({ code: 'custom', path: ['project'], message: 'Choose an execution project or Session lifetime' });
  }
  if ((value.workflow === undefined) === (value.target === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['target'], message: 'Choose exactly one workflow or target' });
  }
  if (value.target?.kind === 'inline' && value.visibleTeamId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['visibleTeamId'], message: 'Inline triggers are private' });
  }
})));
export const WorkflowTriggerAddRequestV1Schema: z.ZodMiniUnion<readonly [
    typeof WorkflowTriggerExecutableAddRequestV1Schema,
    z.ZodMiniObject<{
        observationOnly: typeof AutomationObservationOnlyDraftV1Schema;
        cloudDataView: z.ZodMiniOptional<typeof AutomationCloudDataViewTargetSchema>;
        hostedDeliverySelection: z.ZodMiniOptional<typeof HostedDataViewDeliverySelectionV1Schema>;
        includeEventDefinition: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
        name: z.ZodMiniOptional<z.ZodMiniString<string>>;
        trigger: typeof AutomationTriggerDefinitionInputSchema;
        armingCustody: z.ZodMiniOptional<typeof workflowTriggerArmingCustodySchema>;
        termsAcceptance: z.ZodMiniOptional<typeof HostedTermsAcceptanceSchema>;
        workflow: z.ZodMiniOptional<z.ZodMiniNever>;
        target: z.ZodMiniOptional<z.ZodMiniNever>;
        project: z.ZodMiniOptional<z.ZodMiniNever>;
    }, z.core.$strict>,
]> = lazyZodSchema(() => z.union([
  WorkflowTriggerExecutableAddRequestV1Schema,
  z.strictObject({
    observationOnly: AutomationObservationOnlyDraftV1Schema,
    ...triggerArmingFields(),
    cloudDataView: z.optional(AutomationCloudDataViewTargetSchema),
    hostedDeliverySelection: z.optional(HostedDataViewDeliverySelectionV1Schema),
    /** Return the retained private Event definition, including when enrollment rejoins an existing source. */
    includeEventDefinition: z.optional(z.literal(true)),
    name: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(128))),
    trigger: AutomationTriggerDefinitionInputSchema,
    workflow: z.optional(z.never()), target: z.optional(z.never()), project: z.optional(z.never()),
  }).check(
    z.refine(value => value.cloudDataView !== undefined || value.trigger.kind === 'pluginEvent',
      'Observation-only definitions require an Event source or a hosted Data View'),
    z.refine(value => value.hostedDeliverySelection === undefined || (value.armingCustody === 'hosted'
      && value.cloudDataView !== undefined && value.trigger.kind === 'schedule'
      && (value.observationOnly.hostedDataViewAlert !== undefined || value.observationOnly.hostedDataViewDigest !== undefined)),
    'A Channels selection requires a hosted Data View delivery schedule'),
  ),
]));
export const WorkflowTriggerUpdateRequestV1Schema = lazyZodSchema(() => z.strictObject({
  automationId: asProtocolZod(AutomationIdV1Schema),
  triggerId: zMini.optional(AutomationTriggerIdSchema),
  expectedRevision: Revision,
  confirmLegacyConversion: z.optional(z.literal(true)),
  privateGscEnrollment: z.optional(PrivateGscOAuthEnrollmentSchema),
  ...triggerArmingFields(),
  armingIssuer: z.optional(privateProvisionIssuerSchema),
  patch: z.strictObject({
    ...workflowTriggerDispatchFields(),
    project: zMini.optional(WorkflowRunsOnTargetV1Schema),
    cloudGrowth: z.optional(AutomationCloudGrowthTargetSchema),
    cloudDataView: z.optional(AutomationCloudDataViewTargetSchema),
    intervalStartsAt: z.optional(AutomationOnceScheduleSchema.shape.scheduledAt),
    ...zMini.partial(ContextFields).shape,
    /** The profile control's explicit choice. Null selects the Account settings. */
    approvalProfileChoice: AutomationStoredWorkflowDefinitionV2Schema.shape.approvalProfileId,
    approvalProfileChosen: echoedApprovalProfileChoice(),
    target: zMini.optional(TriggerTargetV1Schema),
    enabled: z.optional(z.boolean()),
    trigger: zMini.optional(AutomationTriggerDefinitionSchema),
    managedGithubRepositoryId: z.optional(ManagedGithubRepositoryIdV1Schema),
    deployment: z.optional(z.nullable(AutomationDeploymentTriggerFilterV1Schema)),
    actionApproval: z.optional(z.enum(['automatic', 'ask'])),
    onComplete: z.optional(AutomationStoredWorkflowDefinitionV2Schema.shape.onComplete),
  }),
}).check(z.superRefine((value, ctx) => {
  if (value.armingIssuer !== undefined && value.armingCustody !== 'hosted') {
    ctx.addIssue({ code: 'custom', path: ['armingIssuer'], message: 'A private provision issuer requires hosted custody' });
  }
  if (value.privateGscEnrollment !== undefined && (value.patch.cloudGrowth?.jobKind !== 'gsc_sync'
    || value.patch.cloudGrowth.secret.issuer !== 'private_broker' || value.triggerId === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['privateGscEnrollment'], message: 'A private Search Console enrollment needs its exact trigger' });
  }
  if (value.armingCustody === undefined && Object.keys(value.patch).length === 0) {
    ctx.addIssue({ code: 'custom', path: ['patch'], message: 'A trigger update needs a change' });
  }
  if (value.patch.trigger !== undefined && value.triggerId === undefined) {
    ctx.addIssue({ code: 'custom', path: ['triggerId'], message: 'A trigger definition update needs its trigger id' });
  }
  if (value.patch.intervalStartsAt !== undefined && (value.patch.cloudDataView === undefined || value.triggerId === undefined)) {
    ctx.addIssue({ code: 'custom', path: ['patch', 'intervalStartsAt'], message: 'An interval start needs its hosted Data View trigger' });
  }
  if ((value.patch.deployment !== undefined || value.patch.actionApproval !== undefined) && value.triggerId === undefined) {
    ctx.addIssue({ code: 'custom', path: ['triggerId'], message: 'Deployment routing requires its trigger id' });
  }
  if (value.patch.target?.kind === 'inline' && value.patch.visibleTeamId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['patch', 'visibleTeamId'], message: 'Inline triggers are private' });
  }
})));
export const WorkflowTriggerRemoveRequestV1Schema = lazyZodSchema(() => z.strictObject({
  automationId: asProtocolZod(AutomationIdV1Schema),
  /** Omission removes the Account trigger set; a child id removes only that trigger. */
  triggerId: zMini.optional(AutomationTriggerIdSchema),
  /**
   * The person was told that the private Broker a Workflow is signed for can't be told of this. It counts only
   * where this device has the Account's key and still can't open the content, so nobody can turn it off first.
   */
  mayStillStart: zMini.optional(z.literal(true)),
}));
/** Admits the retained Automation's manual occurrence; it does not edit or convert the definition. */
export const WorkflowTriggerRunNowRequestV1Schema = lazyZodSchema(() => z.strictObject({
  automationId: asProtocolZod(AutomationIdV1Schema),
  idempotencyKey: zMini.optional(AutomationManualIdempotencyKeyV1Schema),
  scheduledSocialPostId: z.optional(AutomationScheduledSocialPostIdSchema),
}));
const OpenedPullRequestTriggerDetailSchema = lazyZodSchema(() => z.strictObject({
  id: AutomationTriggerIdSchema, revision: Revision, enabled: z.boolean(),
  createdAt: z.number().check(z.int(), z.nonnegative(), z.int()), updatedAt: z.number().check(z.int(), z.nonnegative(), z.int()),
  sourceSessionId: asProtocolZod(SessionIdSchema), triggerDefinitionEnvelope: z.string().check(z.minLength(1)),
  watch: z.optional(AutomationPullRequestWatchProjectionV1Schema),
  ...AutomationPullRequestTriggerSchema.shape,
}));
const OpenedSessionLifecycleTriggerDetailSchema = lazyZodSchema(() => z.strictObject({
  ...AutomationSessionLifecycleTriggerProjectionSchema.shape,
  ...AutomationSessionLifecycleTriggerSchema.shape,
  triggerDefinitionEnvelope: z.string().check(z.minLength(1)),
}));
const OpenedActionTriggerDetailSchema = lazyZodSchema(() => z.extend(AutomationActionTriggerSchema,
  z.pick(AutomationActionTriggerProjectionSchema, {
    id: true, revision: true, enabled: true, createdAt: true, updatedAt: true, reachesOthers: true,
  }).shape));
const sourceUnavailableCodeSchema = () => zMini.enum(MACHINE_REQUEST_REACHABILITY_FAILURE_CODES_V1);

export const WorkflowTriggerSetV1Schema: z.ZodMiniObject<{
  name: z.ZodMiniOptional<z.ZodMiniString<string>>;
  updatedAt: z.ZodMiniOptional<z.ZodMiniNumber<number>>;
  missedSchedules: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniObject<{
    triggerId: typeof AutomationTriggerIdSchema;
    dueAt: z.ZodMiniNumber<number>;
    lastRunAt: z.ZodMiniNullable<z.ZodMiniNumber<number>>;
  }, z.core.$strict>>>;
  scheduleHolds: z.ZodMiniOptional<z.ZodMiniArray<typeof AutomationScheduleHoldV1Schema>>;
  sourceSavedBy: z.ZodMiniOptional<typeof WorkflowDefinitionSavedByV1Schema>;
  sourceSavedAt: z.ZodMiniOptional<z.ZodMiniNumber<number>>;
  armedWorkflowOutdated: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  armedActionChoicesOutdated: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  armedRolesOutdated: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  automationId: ProtocolZodSchema<string, string>;
  revision: typeof Revision;
  enabled: z.ZodMiniBoolean<boolean>;
  scopeSessionId: zMini.ZodMiniOptional<zMini.ZodMiniNullable<ProtocolZodSchema<string, string>>>;
  health: z.ZodMiniEnum<{ available: 'available'; source_unavailable: 'source_unavailable' }>;
  sourceUnavailableCode: z.ZodMiniOptional<ReturnType<typeof sourceUnavailableCodeSchema>>;
  observationOnly: z.ZodMiniOptional<typeof AutomationObservationOnlyDefinitionV1Schema>;
  hostedWorkflow: typeof AutomationDefinitionDetailSchema.shape.hostedWorkflow;
  executionPlacement: typeof AutomationDefinitionDetailSchema.shape.executionPlacement;
  hostedDataViewArtifactId: typeof AutomationDefinitionDetailSchema.shape.hostedDataViewArtifactId;
  hostedDataViewDeliveryReview: typeof AutomationDefinitionDetailSchema.shape.hostedDataViewDeliveryReview;
  cloudGscSchedule: typeof AutomationDefinitionDetailSchema.shape.cloudGscSchedule;
  arming: typeof AutomationDefinitionDetailSchema.shape.arming;
  turnOffPending: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  contentLost: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  deploymentEnvironment: typeof AutomationDefinitionDetailSchema.shape.deploymentEnvironment;
  legacy: z.ZodMiniOptional<z.ZodMiniObject<{
    editable: z.ZodMiniLiteral<false>;
    reason: z.ZodMiniLiteral<'created_in_0_2'>;
    lockedReason: z.ZodMiniOptional<z.ZodMiniEnum<{ session_key_required: 'session_key_required'; migration_required: 'migration_required'; decryption_failed: 'decryption_failed'; review_required: 'review_required' }>>;
    placements: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniObject<Pick<(typeof WorkflowProjectTargetV1Schema)['shape'], 'machineId' | 'directory'>, z.core.$strict>>>;
  }, z.core.$strict>>;
  target: zMini.ZodMiniOptional<typeof TriggerTargetV1Schema>;
  project: zMini.ZodMiniOptional<typeof WorkflowRunsOnTargetV1Schema>;
  context: zMini.ZodMiniOptional<typeof AutomationStoredWorkflowDefinitionV2Schema>;
  destinations: zMini.ZodMiniOptional<typeof WorkflowDestinationsV1Schema>;
  placements: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniObject<Pick<(typeof WorkflowProjectTargetV1Schema)['shape'], 'machineId' | 'directory'>, z.core.$strict>>>;
  triggers: z.ZodMiniArray<z.ZodMiniUnion<readonly [
    ReturnType<typeof zMini.extend<(typeof AutomationTriggerDetailSchema)['_zod']['def']['options'][2], {
      spentOnceRun: z.ZodMiniOptional<z.ZodMiniObject<{ runState: typeof AutomationRunStateV3Schema; startedAt: z.ZodMiniNullable<z.ZodMiniNumber<number>> }, z.core.$strict>>;
    }>>,
    ReturnType<typeof zMini.extend<(typeof AutomationTriggerDetailSchema)['_zod']['def']['options'][3], {
      subject: z.ZodMiniOptional<typeof HealthCheckSubjectV1Schema>;
      defaultApprovalProfileId: (typeof AutomationEventTriggerDefinitionStoredPayloadV1Schema)['shape']['defaultApprovalProfileId'];
      approvalProfileUnavailable: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
    }>>,
    typeof OpenedSessionLifecycleTriggerDetailSchema,
    (typeof AutomationTriggerDetailSchema)['_zod']['def']['options'][5],
    typeof OpenedPullRequestTriggerDetailSchema,
    typeof OpenedActionTriggerDetailSchema,
    (typeof AutomationTriggerDetailSchema)['_zod']['def']['options'][7],
  ]>>;
  priority: z.ZodMiniOptional<typeof AutomationV3RulePrioritySchema>;
  maxActiveRuns: z.ZodMiniOptional<z.ZodMiniNullable<typeof AutomationV3RuleMaxConcurrentRunsSchema>>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  ...workflowTriggerDispatchFields(),
  /** Display facts from the already-admitted Account record, not another lookup. */
  name: z.optional(z.string()),
  updatedAt: z.optional(z.number().check(z.int(), z.nonnegative())),
  /** Read-time fact from the saved scheduler cursor and the actual latest started Run. */
  missedSchedules: z.optional(z.array(z.strictObject({ triggerId: AutomationTriggerIdSchema,
    dueAt: z.number().check(z.int(), z.nonnegative()), lastRunAt: z.nullable(z.number().check(z.int(), z.nonnegative())) }))),
  /** Why a recurring schedule waits. Run identity and state require Run read access. */
  scheduleHolds: z.optional(z.array(AutomationScheduleHoldV1Schema)),
  /** Current saved definition provenance, never an occurrence's accepted source. Display only. */
  sourceSavedBy: z.optional(WorkflowDefinitionSavedByV1Schema),
  sourceSavedAt: z.optional(z.number().check(z.int(), z.nonnegative())),
  /** The sealed start holds an older version of the Workflow, or of one inside it, than this device just opened. */
  armedWorkflowOutdated: z.optional(z.literal(true)),
  /** It is outdated because it holds earlier Off or Ask choices for what the Workflow does. */
  armedActionChoicesOutdated: z.optional(z.literal(true)),
  armedRolesOutdated: z.optional(z.literal(true)),
  automationId: asProtocolZod(AutomationIdV1Schema), revision: Revision, enabled: z.boolean(),
  scopeSessionId: zMini.optional(zMini.nullable(asProtocolZod(SessionIdSchema))),
  health: z.enum(['available', 'source_unavailable']),
  sourceUnavailableCode: z.optional(sourceUnavailableCodeSchema()),
  observationOnly: z.optional(AutomationObservationOnlyDefinitionV1Schema),
  hostedWorkflow: AutomationDefinitionDetailSchema.shape.hostedWorkflow,
  executionPlacement: AutomationDefinitionDetailSchema.shape.executionPlacement,
  hostedDataViewArtifactId: AutomationDefinitionDetailSchema.shape.hostedDataViewArtifactId,
  hostedDataViewDeliveryReview: AutomationDefinitionDetailSchema.shape.hostedDataViewDeliveryReview,
  cloudGscSchedule: AutomationDefinitionDetailSchema.shape.cloudGscSchedule,
  arming: AutomationDefinitionDetailSchema.shape.arming,
  /** The person turned it off, but the Broker that starts it has not confirmed that yet: it may still run. */
  turnOffPending: z.optional(z.literal(true)),
  /** This device has every key of the Account and its content still doesn't open, so nobody can ask for the receipt any more. */
  contentLost: z.optional(z.literal(true)),
  deploymentEnvironment: AutomationDefinitionDetailSchema.shape.deploymentEnvironment,
  legacy: z.optional(z.strictObject({ editable: z.literal(false), reason: z.literal('created_in_0_2'),
    lockedReason: z.optional(z.enum(['session_key_required', 'migration_required', 'decryption_failed', 'review_required'])),
    placements: z.optional(z.array(zMini.pick(WorkflowProjectTargetV1Schema, { machineId: true, directory: true }))),
  })),
  target: zMini.optional(TriggerTargetV1Schema),
  project: zMini.optional(WorkflowRunsOnTargetV1Schema),
  context: zMini.optional(AutomationStoredWorkflowDefinitionV2Schema),
  destinations: zMini.optional(WorkflowDestinationsV1Schema),
  /** Current enabled assignments; plural/empty predecessor placement is preserved on conversion. */
  placements: z.optional(z.array(zMini.pick(WorkflowProjectTargetV1Schema, { machineId: true, directory: true }))),
  triggers: z.array(z.union([
    zMini.extend(AutomationTriggerDetailSchema._zod.def.options[2], {
      /** An exact schedule occurrence, independent of the Automation's most recent start. */
      spentOnceRun: z.optional(z.strictObject({
        runState: AutomationRunStateV3Schema,
        startedAt: z.nullable(z.number().check(z.int(), z.nonnegative())),
      })),
    }),
    zMini.extend(AutomationTriggerDetailSchema._zod.def.options[3], {
      /** Private source owner projection, independent of execution placement and Environment lifecycle. */
      subject: z.optional(HealthCheckSubjectV1Schema),
      defaultApprovalProfileId: AutomationEventTriggerDefinitionStoredPayloadV1Schema.shape.defaultApprovalProfileId,
      /** The Event definition could not be opened to read the saved choice. */
      approvalProfileUnavailable: z.optional(z.literal(true)),
    }),
    OpenedSessionLifecycleTriggerDetailSchema, AutomationTriggerDetailSchema._zod.def.options[5],
    OpenedPullRequestTriggerDetailSchema,
    OpenedActionTriggerDetailSchema, AutomationTriggerDetailSchema._zod.def.options[7],
  ])),
}));
const WorkflowTriggerEventDefinitionV1Schema = lazyZodSchema(() => z.strictObject({
  triggerId: AutomationTriggerIdSchema, definition: AutomationEventTriggerDefinitionStoredPayloadV1Schema,
}));
/** Public saved-check selection exposes identity and a config-free label only. */
export const WorkflowSubjectsListRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('healthCheck'),
  sources: z.optional(z.array(AutomationTriggerReferenceV1Schema)),
  /** Saved sources per page; a source may contain several check subjects. */
  limit: AutomationDefinitionListRequestSchema.shape.limit,
  cursor: z.optional(AutomationDefinitionListRequestSchema.shape.cursor),
}));
export type WorkflowSubjectsListRequestV1 = z.infer<typeof WorkflowSubjectsListRequestV1Schema>;
export const WorkflowSubjectsListResultV1Schema = lazyZodSchema(() => z.strictObject({
  subjects: z.array(z.strictObject({ subject: AutomationHealthCheckSubjectV1Schema, source: AutomationTriggerReferenceV1Schema, label: z.string() })),
  nextCursor: z.nullable(OPAQUE_CURSOR_SCHEMA),
}));
export type WorkflowSubjectsListResultV1 = z.infer<typeof WorkflowSubjectsListResultV1Schema>;

/** Saved health configuration and its observer are one private source-owner answer. */
export const WorkflowTriggerHealthSourceV1Schema = lazyZodSchema(() => z.strictObject({
  sourceInstanceId: AutomationEventSourceInstanceIdV1Schema,
  revision: z.string().check(z.minLength(1)),
  source: HealthCheckSourceConfigV1Schema,
  enabled: z.boolean(),
  observer: AutomationCheckpointedPullObservationSchema.shape.watcher,
  automationId: asProtocolZod(AutomationIdV1Schema),
  triggerId: AutomationTriggerIdSchema,
  templateVersion: z.optional(z.number().check(z.int(), z.minimum(1))),
}));
export type WorkflowTriggerHealthSourceV1 = z.infer<typeof WorkflowTriggerHealthSourceV1Schema>;
/** A check the Account's Home runs for an Environment, as a computer would save it, with the Home's own last result. */
export const WorkflowTriggerHomeHealthCheckV1Schema = lazyZodSchema(() => z.strictObject({
  automationId: asProtocolZod(AutomationIdV1Schema),
  triggerId: AutomationTriggerIdSchema,
  enabled: z.boolean(),
  source: HealthCheckSourceConfigV1Schema,
  result: z.optional(z.strictObject({ status: HealthCheckStatusV1Schema, observedAt: z.number().check(z.int(), z.nonnegative()),
    cause: z.optional(HealthCheckCauseV1Schema) })),
}));
export type WorkflowTriggerHomeHealthCheckV1 = z.infer<typeof WorkflowTriggerHomeHealthCheckV1Schema>;
export function preferWorkflowTriggerHealthSourceV1(
  current: WorkflowTriggerHealthSourceV1 | undefined,
  candidate: WorkflowTriggerHealthSourceV1,
): WorkflowTriggerHealthSourceV1 {
  const priority = (source: WorkflowTriggerHealthSourceV1) => source.enabled ? source.observer ? 2 : 1 : 0;
  return !current || priority(candidate) > priority(current) ? candidate : current;
}

export function workflowTriggerHealthSourceRevisionV1(automationId: string, triggerId: string, revision: number): string {
  return `${automationId}:${triggerId}:${revision}`;
}
export function isWorkflowTriggerHealthSourceMemberV1(
  source: Pick<WorkflowTriggerHealthSourceV1, 'automationId' | 'triggerId' | 'revision' | 'enabled'>,
  member: Readonly<{ automationId: string; triggerId: string; triggerRevision: number }>,
): boolean {
  return source.enabled && member.automationId === source.automationId && member.triggerId === source.triggerId
    && workflowTriggerHealthSourceRevisionV1(member.automationId, member.triggerId, member.triggerRevision) === source.revision;
}
export const WorkflowTriggerListResultV1Schema: z.ZodMiniObject<{
    lifetimeSession: z.ZodMiniOptional<ReturnType<typeof z.pick<typeof WorkflowTriggerLifetimeSessionV1Schema, { sessionId: true }>>>;
    pullRequestLinks: z.ZodMiniOptional<typeof SessionTriggerPullRequestLinksV1Schema>;
    sets: z.ZodMiniArray<typeof WorkflowTriggerSetV1Schema>;
    triggerDefinition: z.ZodMiniOptional<typeof WorkflowTriggerEventDefinitionV1Schema>;
    attached: z.ZodMiniOptional<typeof WorkflowAttachedTriggerPageV1Schema.shape.attached>;
    nextCursor: z.ZodMiniOptional<typeof WorkflowAttachedTriggerPageV1Schema.shape.nextCursor>;
    skippedNotSharedCount: z.ZodMiniOptional<typeof WorkflowAttachedTriggerPageV1Schema.shape.skippedNotSharedCount>;
    healthSources: z.ZodMiniOptional<z.ZodMiniArray<typeof WorkflowTriggerHealthSourceV1Schema>>;
    homeHealthChecks: z.ZodMiniOptional<z.ZodMiniArray<typeof WorkflowTriggerHomeHealthCheckV1Schema>>;
    backupEnvironments: z.ZodMiniOptional<z.ZodMiniArray<z.ZodMiniObject<{
        serverId: typeof WorkflowDeploymentBackupTargetV1Schema.shape.serverId;
        environmentId: typeof WorkflowDeploymentBackupTargetV1Schema.shape.environmentId;
    }, z.core.$strict>>>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  lifetimeSession: z.optional(z.pick(WorkflowTriggerLifetimeSessionV1Schema, { sessionId: true })),
  pullRequestLinks: z.optional(SessionTriggerPullRequestLinksV1Schema),
  sets: z.array(WorkflowTriggerSetV1Schema), triggerDefinition: z.optional(WorkflowTriggerEventDefinitionV1Schema),
  attached: z.optional(WorkflowAttachedTriggerPageV1Schema.shape.attached),
  nextCursor: z.optional(WorkflowAttachedTriggerPageV1Schema.shape.nextCursor),
  skippedNotSharedCount: z.optional(WorkflowAttachedTriggerPageV1Schema.shape.skippedNotSharedCount),
  healthSources: z.optional(z.array(WorkflowTriggerHealthSourceV1Schema)),
  /** Beside `healthSources`: no computer runs these, so none of them is a source to edit or to run from one. */
  homeHealthChecks: z.optional(z.array(WorkflowTriggerHomeHealthCheckV1Schema)),
  backupEnvironments: z.optional(z.array(z.strictObject({
    serverId: WorkflowDeploymentBackupTargetV1Schema.shape.serverId,
    environmentId: WorkflowDeploymentBackupTargetV1Schema.shape.environmentId,
  }))),
}));
export const WorkflowTriggerWriteResultV1Schema: z.ZodMiniObject<{
    set: typeof WorkflowTriggerSetV1Schema;
    triggerId: zMini.ZodMiniOptional<typeof AutomationTriggerIdSchema>;
    triggerRevision: z.ZodMiniOptional<typeof Revision>;
    managedGithubRepositoryHook: z.ZodMiniOptional<typeof ManagedGithubRepositoryHookSaveResultV1Schema>;
    managedSep3415Webhook: z.ZodMiniOptional<typeof ManagedSep3415WebhookSaveResultV1Schema>;
    postWriteFailure: z.ZodMiniOptional<typeof ActionExecuteFailureSchema>;
    triggerDefinition: z.ZodMiniOptional<typeof WorkflowTriggerEventDefinitionV1Schema>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  set: WorkflowTriggerSetV1Schema,
  triggerId: zMini.optional(AutomationTriggerIdSchema),
  triggerRevision: z.optional(Revision),
  managedGithubRepositoryHook: z.optional(ManagedGithubRepositoryHookSaveResultV1Schema),
  managedSep3415Webhook: z.optional(ManagedSep3415WebhookSaveResultV1Schema),
  // The Automation mutation committed even when a follow-up could not settle.
  postWriteFailure: z.optional(ActionExecuteFailureSchema),
  triggerDefinition: z.optional(WorkflowTriggerEventDefinitionV1Schema),
}));
export const WorkflowTriggerRemoveResultV1Schema = lazyZodSchema(() => z.union([
  WorkflowTriggerWriteResultV1Schema,
  z.strictObject({ automationId: asProtocolZod(AutomationIdV1Schema), deleted: z.literal(true),
    removedRevision: z.optional(Revision), postWriteFailure: z.optional(ActionExecuteFailureSchema) }),
]));
export type WorkflowTriggerListRequestV1 = z.infer<typeof WorkflowTriggerListRequestV1Schema>;
export type WorkflowTriggerAddRequestV1 = z.infer<typeof WorkflowTriggerAddRequestV1Schema>;
export type WorkflowTriggerUpdateRequestV1 = z.infer<typeof WorkflowTriggerUpdateRequestV1Schema>;
export type WorkflowTriggerRemoveRequestV1 = z.infer<typeof WorkflowTriggerRemoveRequestV1Schema>;
export type WorkflowTriggerRunNowRequestV1 = z.infer<typeof WorkflowTriggerRunNowRequestV1Schema>;
export type WorkflowTriggerSetV1 = z.infer<typeof WorkflowTriggerSetV1Schema>;

/** Unavailable saved sources retain their Account cleanup path; legacy copies keep their own review flow. */
export function isWorkflowTriggerSourceGoneV1(set: Pick<WorkflowTriggerSetV1, 'health' | 'legacy' | 'sourceUnavailableCode'>): boolean {
  return set.health === 'source_unavailable' && set.legacy === undefined && set.sourceUnavailableCode === undefined;
}

const SessionId = asProtocolZod(SessionIdSchema);
const SessionContextFields = lazyZodSchema(() => zMini.partial(AutomationWorkflowTriggerContextV1Schema));
const SessionPullRequestTriggerSchema = lazyZodSchema(() => (<T extends zMini.ZodMiniObject>(schema: T) => zMini.core.clone(schema, { ...schema._zod.def, catchall: zMini.never() }) as zMini.ZodMiniObject<T['shape'], zMini.core.$strict>)(zMini.extend(AutomationAuthoredPullRequestTriggerSchema, {
  pullRequest: zMini.optional(AutomationPullRequestTriggerSchema.shape.pullRequest),
})));
export const SessionTriggerDefinitionV1Schema: z.ZodMiniUnion<readonly [typeof AutomationTriggerDefinitionSchema, typeof SessionPullRequestTriggerSchema]> = lazyZodSchema(() => z.union([AutomationTriggerDefinitionSchema, SessionPullRequestTriggerSchema]));
export const SessionTriggerDefinitionInputV1Schema: z.ZodMiniUnion<readonly [
    typeof AutomationTriggerDefinitionInputSchema,
    zMini.ZodMiniObject<(ReturnType<typeof zMini.extend<typeof SessionPullRequestTriggerSchema, {
        enabled: z.ZodMiniBoolean<boolean>;
    }>>)['shape'], zMini.core.$strict>,
]> = lazyZodSchema(() => z.union([
  AutomationTriggerDefinitionInputSchema, (<T extends zMini.ZodMiniObject>(schema: T) => zMini.core.clone(schema, { ...schema._zod.def, catchall: zMini.never() }) as zMini.ZodMiniObject<T['shape'], zMini.core.$strict>)(zMini.extend(SessionPullRequestTriggerSchema, { enabled: z.boolean() })),
]));
export type SessionTriggerDefinitionV1 = z.infer<typeof SessionTriggerDefinitionV1Schema>;
export type SessionTriggerDefinitionInputV1 = z.infer<typeof SessionTriggerDefinitionInputV1Schema>;
/** Birth owns the source Session identity; a turn cannot exist before birth. */
export const SessionInitialTriggerDefinitionV1Schema = lazyZodSchema(() => z.union([
  AutomationTriggerDefinitionInputSchema._zod.def.options[0],
  AutomationTriggerDefinitionInputSchema._zod.def.options[1],
  z.strictObject({
    ...zMini.omit(AutomationSessionLifecycleAuthoredTriggerInputSchema, { subject: true }).shape,
    policy: z.union(AutomationSessionLifecyclePolicySchema._zod.def.options.filter(policy => policy.shape.kind._zod.def.values[0] !== 'currentTurn')),
  }),
  AutomationTriggerDefinitionInputSchema._zod.def.options[3],
  (<T extends zMini.ZodMiniObject>(schema: T) => zMini.core.clone(schema, { ...schema._zod.def, catchall: zMini.never() }) as zMini.ZodMiniObject<T['shape'], zMini.core.$strict>)(zMini.extend(SessionPullRequestTriggerSchema, { enabled: z.boolean() })),
]));
export type SessionInitialTriggerDefinitionV1 = z.infer<typeof SessionInitialTriggerDefinitionV1Schema>;
export const SessionInitialTriggerV1Schema = lazyZodSchema(() => z.strictObject({
  target: TriggerTargetV1Schema,
  ...SessionContextFields.shape,
  trigger: SessionInitialTriggerDefinitionV1Schema,
}).check(z.superRefine((value, ctx) => {
  if (value.target.kind === 'inline' && value.visibleTeamId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['visibleTeamId'], message: 'Inline triggers are private' });
  }
})));
export type SessionInitialTriggerV1 = z.infer<typeof SessionInitialTriggerV1Schema>;
export const SessionTriggerListRequestV1Schema = lazyZodSchema(() => z.strictObject({ sessionId: SessionId }));
export const SessionTriggerAddRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ...workflowTriggerDispatchFields(),
  sessionId: SessionId, target: TriggerTargetV1Schema,
  /** Ordinary triggers may repeat the authorized Session project; managed scope-end rules use their controller. */
  project: zMini.optional(WorkflowProjectTargetV1Schema),
  ...SessionContextFields.shape, trigger: SessionTriggerDefinitionInputV1Schema,
}).check(z.superRefine((value, ctx) => {
  if (value.target.kind === 'inline' && value.visibleTeamId !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['visibleTeamId'], message: 'Inline triggers are private' });
  }
})));
export const SessionTriggerUpdateRequestV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: SessionId, triggerId: AutomationTriggerIdSchema, expectedRevision: Revision,
  patch: z.strictObject({ ...SessionContextFields.shape, approvalProfileChosen: echoedApprovalProfileChoice(), target: zMini.optional(TriggerTargetV1Schema),
    project: zMini.optional(WorkflowProjectTargetV1Schema),
    enabled: z.optional(z.boolean()), trigger: z.optional(SessionTriggerDefinitionV1Schema) }).check(z.refine((patch) => Object.keys(patch).length > 0, 'A trigger update needs a change')),
}));
export const SessionTriggerRemoveRequestV1Schema = lazyZodSchema(() => z.strictObject({ sessionId: SessionId, triggerId: AutomationTriggerIdSchema }));
export const SessionPullRequestLinkV1Schema = lazyZodSchema(() => z.strictObject({
  provider: ScmHostingProviderKindSchema, repository: z.string().check(z.minLength(1)), number: z.number().check(z.int(), z.positive(), z.int()),
  url: z.string().check(z.url()),
  state: z.optional(z.enum(['open', 'merged', 'closed', 'unknown'])),
  observedAt: z.optional(z.number().check(z.int(), z.nonnegative())),
}));
export type SessionPullRequestLinkV1 = z.infer<typeof SessionPullRequestLinkV1Schema>;
/** Unavailable is not evidence that the Session has no linked pull requests. */
export const SessionTriggerPullRequestLinksV1Schema = lazyZodSchema(() => z.union([
  z.array(SessionPullRequestLinkV1Schema),
  z.strictObject({ status: z.literal('unavailable'), code: z.literal('target_unavailable'),
    diagnostic: z.optional(ActionRefusalDiagnosticV1Schema) }),
]));
export type SessionTriggerPullRequestLinksV1 = z.infer<typeof SessionTriggerPullRequestLinksV1Schema>;
export const SessionTriggerListResultV1Schema: z.ZodMiniObject<(ReturnType<typeof z.extend<typeof WorkflowTriggerListResultV1Schema, {
    sessionId: typeof SessionId;
    pullRequestLinks: typeof SessionTriggerPullRequestLinksV1Schema;
}>>)['shape'], z.core.$strict> = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(WorkflowTriggerListResultV1Schema, {
  sessionId: SessionId,
  pullRequestLinks: SessionTriggerPullRequestLinksV1Schema,
})));
export type SessionTriggerListRequestV1 = z.infer<typeof SessionTriggerListRequestV1Schema>;
export type SessionTriggerAddRequestV1 = z.infer<typeof SessionTriggerAddRequestV1Schema>;
export type SessionTriggerUpdateRequestV1 = z.infer<typeof SessionTriggerUpdateRequestV1Schema>;
export type SessionTriggerRemoveRequestV1 = z.infer<typeof SessionTriggerRemoveRequestV1Schema>;
