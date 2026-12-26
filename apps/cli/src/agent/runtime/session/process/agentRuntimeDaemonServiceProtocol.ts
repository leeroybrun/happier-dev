import { SelectedSkillReadDemandSchema, SelectedSkillsFactsSchema } from './selectedSessionCapabilityProtocol';
import { WorkflowOriginDaemonDemandSchema, WorkflowOriginDaemonResultSchema } from './workflowOriginDaemonProtocol';
import { lazyZodSchema } from '@happier-dev/protocol/lazyZodSchema';
import { SelectedMcpFactsSchema } from './selectedSessionMcpFacts';
import { AccountRoleOverridesReadV1Schema } from '@happier-dev/protocol/prompts/roles/roleOverrideRecordV1';
import { z } from 'zod/mini';
import { ConfiguredAcpLaunchMaterialV1Schema } from '@/agent/acp/catalog/configured/admittedConfiguredAcpLaunch';
import { SessionOwnerRuntimeFactsSchema } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { CapabilitySelectionOwnerMetadataSchema } from '@/agent/runtime/capabilitySelectionApply';
import { SessionSpawnLaunchErrorV1Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnLaunchErrorV1';
import { AgentSessionConnectedAccountIdentityObservedEventV1Schema } from '@happier-dev/protocol/runtime/agentSessionV1';
import { MachineReachV1Schema, SessionAgentSpawnPolicyV1StrictSchema } from '@happier-dev/protocol/account/settings/sessionAgentSpawnPolicyV1';
import { SessionAgentStartAllowListsV1StrictSchema } from '@happier-dev/protocol/account/settings/sessionAgentStartAllowListsV1';
import { RUNNER_EXECUTION_RUN_SNAPSHOT_OPERATIONS, RUNNER_EXECUTION_RUN_SNAPSHOT_RESULTS } from './executionRunSnapshotProtocol';
import { FiniteCommandFailureDetailsV1Schema } from '@happier-dev/protocol/actions/operations/finiteCommandFailureV1';
import { ActionIdSchema } from '@happier-dev/protocol/actions/actionIds';
import { ReviewCommentPrincipalHeaderV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { ManagedExecutableRefSchema } from '@happier-dev/protocol/plugins/contributions/agentAcpTransport';
import { AgentSessionTeamProviderBindingV1Schema } from '@happier-dev/protocol/providers/sessions/agentSessionProviderBindingV1';
import { ProviderErrorV1Schema } from '@happier-dev/protocol/providers/errors';
import { SessionEnvOverlayV1Schema } from '@happier-dev/protocol/spawn/envOverlay';
import { SessionInputEnqueueResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SessionPendingEnqueueByMachineRequestV1Schema, type SessionPendingEnqueueByMachineRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { SessionPendingExecutionRunEnqueueByMachineRequestV2Schema, type SessionPendingExecutionRunEnqueueByMachineRequestV2 } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { ProviderBrokerRuntimeConsumerV1Schema } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { ProviderRuntimeBindingBasisV1Schema } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { QualifiedConnectedAccountPurposeV1Schema } from '@happier-dev/protocol/connect/connectedAccountPurposeIdentity';
import { QualifiedConnectedAccountPurposeBindingV1Schema, QualifiedConnectedAccountPurposeBindingTargetV1Schema } from '@happier-dev/protocol/connect/connected-account-purpose-bindings';
import { PluginContributionIdentityV1Schema } from '@happier-dev/protocol/plugins/contribution-identity';
import { ActionExecuteResultSchema as CanonicalActionExecuteResultSchema, ActionFailureCauseV1Schema } from '@happier-dev/protocol/actions/actionExecutionResult';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { TeamCredentialRouteV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { RuntimeDescriptorV1Schema } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor';
import { ExternalSessionsSourceSchema } from '@happier-dev/protocol/sessions/external/sourceCatalog';
import { ExternalSessionTranscriptPageRequestSchema, ExternalSessionTranscriptPageResponseSchema,
  ExternalSessionTranscriptReadAfterRequestSchema, ExternalSessionTranscriptReadAfterResponseSchema } from '@happier-dev/protocol/sessions/external/daemonRpcV1';
import { ConnectedServiceMaterializationIdentityV1Schema } from '@happier-dev/protocol/sessions/metadata/connectedServiceMaterializationIdentityV1';
import { SessionIdSchema } from '@happier-dev/protocol/sessions/idsV1';
import { RunnerDaemonPluginServicesPreparationCauseV1Schema, SessionRuntimeCarrierFailureV1Schema, SessionRuntimeTeamCredentialDenialDetailsV1Schema, SessionRuntimeFailureCauseV1Schema } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { asHostProtocolZod } from '@/plugins/runtime/protocolComposableZodAdapter';
import { WorkflowProjectTargetV1Schema } from '@happier-dev/protocol/workflows/workflowWorkspaceV1';
import { McpRequestAuthOpenV1Schema, McpRequestAuthCloseV1Schema, McpRequestAuthResultV1Schema, McpRequestAuthClosedV1Schema } from '@/mcp/runtime/mcpRequestAuth';
import { RUNNER_PLUGIN_MCP_OPERATIONS, RUNNER_PLUGIN_MCP_RESULTS } from './runnerPluginMcpProtocol';

import {
  AgentRuntimeDaemonModelTransitionAuthorizationResultV1Schema,
  AgentRuntimeDaemonProviderConnectionModelRefV1Schema,
  AgentRuntimeDaemonSessionOpenAttestationRequestV1Schema,
  AgentRuntimeDaemonSessionOpenRequestV1Schema,
  AgentRuntimeDaemonTurnContributionRequestV1Schema,
  AgentRuntimeDaemonTurnContributionsResultV1Schema,
} from './agentRuntimeRunnerProtocol';
import {
  createManagedServiceEndpointProjectionV1,
  parseManagedServiceEndpointProjectionV1,
  type ManagedServiceEndpointProjectionInputV1,
  type ManagedServiceEndpointProjectionV1,
} from '@/plugins/runtime/invocation/services/managedServiceEndpointProjection';
import {
  RUNNER_AGENT_DAEMON_FACET_OPERATION_SCHEMAS,
  RunnerAgentDaemonFacetResultV1Schema,
} from './agentRuntimeDaemonFacetProtocol';
import {
  RUNNER_DAEMON_PLUGIN_SERVICE_OPERATION_V1_SCHEMAS,
  RunnerDaemonPluginServiceResultV1Schema,
} from './agentRuntimeDaemonPluginServicesProtocol';
import {
  AgentRuntimeDaemonServiceTurnWitnessV1Schema,
  NativeRealtimeInputAdmissionV1Schema,
} from './agentRuntimeDaemonServiceTurnWitness';
import { RoleLeftOutV1Schema } from '@happier-dev/protocol/prompts/roles/roleLeftOutV1';
import { RoleActionEntryV1Schema, RoleSourceDiagnosticV1Schema } from '@happier-dev/protocol/prompts/roles/roleActionsV1';
import { ProtectedSessionLiveSettingsSchema, ProtectedSessionRunSettingsSchema } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { SessionCapabilitySelectionV1Schema } from '@happier-dev/protocol/reach/sessionCapabilitySelectionV1';
import { ProjectSessionDefaultsContextSelectionV1Schema } from '@happier-dev/protocol/projects/projectSessionDefaultsSelectionV1';
import { ExecutionRunIdSchema } from '@happier-dev/protocol/sessions/idsV1';

export {
  RunnerDaemonPluginServicesPreparationCauseV1Schema,
  type RunnerDaemonPluginServicesPreparationCauseV1,
} from '@happier-dev/protocol/sessions/control/runtimeIssueV1';

export {
  AgentRuntimeDaemonServiceTurnWitnessV1Schema,
  NativeRealtimeInputAdmissionV1Schema,
  type NativeRealtimeInputAdmissionV1,
} from './agentRuntimeDaemonServiceTurnWitness';

export const AGENT_RUNTIME_DAEMON_SERVICES_PATH =
  '/agent-runtime/session/services/v1';

/** Identifies an admitted broker open refused by the Machine carrier. */
export const PROVIDER_BROKER_CARRIER_OPEN_PHASE = 'providers.team_credential.carrier_open';

/** New-turn admission refusal: the runtime's brokered Team endpoint is not a
 * current binding of this daemon. Recoverable by reopening the runtime. */
export const TURN_ADMISSION_TEAM_CREDENTIAL_BINDING_NOT_CURRENT =
  'team_credential_binding_not_current';
export const TURN_ADMISSION_CONNECTED_SERVICE_POOL_PENDING =
  'connected_service_pool_reconciliation_pending';

const OpaqueIdSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(512));
// Host-private projection: never transport the requester's Account document.
const AgentStartPolicyV1Schema = z.strictObject({
  machineDriveReach: z.optional(asHostProtocolZod(MachineReachV1Schema)),
  workDepthLimit: z.int().check(z.gte(0)),
  sessionAgentStartAllowListsV1: asHostProtocolZod(SessionAgentStartAllowListsV1StrictSchema),
  sessionAgentSpawnPolicyV1: asHostProtocolZod(SessionAgentSpawnPolicyV1StrictSchema),
});
const ActionExecuteResultSchema = z.custom<ActionExecuteResult>((value) => {
  const parsed = CanonicalActionExecuteResultSchema.safeParse(value);
  return parsed.success && (!parsed.data.ok || Object.prototype.hasOwnProperty.call(value, 'result'));
});
const ProjectionTokenSchema = z.string().check(z.regex(/^[a-f0-9]{64}$/u));
const CanonicalOriginSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(2_048));
const EnvironmentKeySchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(256));
const ManagedProviderBindingProofShape = {
  executionRunId: OpaqueIdSchema,
  executionRunOccurrenceId: OpaqueIdSchema,
  agentId: OpaqueIdSchema,
  modelId: OpaqueIdSchema,
  runtimeBindingBasis: asHostProtocolZod(ProviderRuntimeBindingBasisV1Schema),
  expectedAccountSettingsScopeKey: z.string().check(z.minLength(1)),
};
const EnvironmentKeysSchema = z.array(EnvironmentKeySchema).check(z.maxLength(256), z.superRefine((keys, context) => {
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        message: 'Environment keys must be unique',
      });
    }
  }));
const ResolvedManagedServiceLaunchSchema = z.strictObject({
  command: z.string().check(z.trim(), z.minLength(1), z.maxLength(8_192)),
  args: z.optional(z.array(z.string().check(z.maxLength(16_384))).check(z.maxLength(4_096))),
  env: z.optional(z.record(
    EnvironmentKeySchema,
    z.string(),
  ).check(z.refine((value) => Object.keys(value).length <= 256))),
  allowedArguments:
    z.optional(z.array(z.string().check(z.maxLength(16_384))).check(z.maxLength(4_096))),
});
const AuthorizedManagedServiceLaunchSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('daemonResolved'),
    value: ResolvedManagedServiceLaunchSchema,
  }),
  z.strictObject({
    kind: z.literal('runnerPackagedRuntime'),
  }),
]);
const SessionRunnerManagedServiceEndpointProjectionInputV1Schema =
  z.custom<ManagedServiceEndpointProjectionInputV1>((value) => {
    try {
      return createManagedServiceEndpointProjectionV1(
        value as ManagedServiceEndpointProjectionInputV1,
      ).custodyOwner === 'sessionRunner';
    } catch {
      return false;
    }
  });
const ManagedServiceEndpointProjectionV1Schema =
  z.custom<ManagedServiceEndpointProjectionV1>(
    (value) => parseManagedServiceEndpointProjectionV1(value) !== null,
  );

// Construction can fail while its controller remains available for recovery.
const SessionOpenConstructionFailureV1Schema = lazyZodSchema(() => z.strictObject({
  phase: z.literal('agent_runtime_open'),
  code: asHostProtocolZod(SessionSpawnLaunchErrorV1Schema.shape.code),
  // Only an explicit pre-effect witness can authorize a different fork strategy.
  effectAttempted: z.optional(z.literal(false)),
  failureCause: z.optional(asHostProtocolZod(SessionRuntimeFailureCauseV1Schema)),
}));

export const AgentRuntimeDaemonServiceSessionOpenAttestationV1Schema =
  z.strictObject({
    request: AgentRuntimeDaemonSessionOpenAttestationRequestV1Schema,
    providerSessionId: z.nullable(OpaqueIdSchema),
    refusal: z.optional(z.strictObject({ code: z.literal('native_agent_session_mode_unavailable') })),
    failure: z.optional(SessionOpenConstructionFailureV1Schema),
  });

export type AgentRuntimeDaemonServiceSessionOpenAttestationV1 =
  z.infer<
    typeof AgentRuntimeDaemonServiceSessionOpenAttestationV1Schema
  >;

const AgentRuntimeDaemonServiceRequestContextV1Schema = z.strictObject({
  token: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)),
  sessionId: asHostProtocolZod(SessionIdSchema),
  executionRunSnapshotId: z.optional(z.uuid()),
});

// The request's operations are grouped into named tuples so its declaration
// stays within the compiler's serialization limit (TS7056): the exported schema
// is annotated with `AgentRuntimeDaemonServiceRequestV1`, which names each group.
const AdmittedFactsDemandSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('selected_mcp') }),
  z.strictObject({
    kind: z.literal('selected_run_capabilities'),
    runId: asHostProtocolZod(ExecutionRunIdSchema),
    executionRunOccurrenceId: z.optional(OpaqueIdSchema),
    agentId: OpaqueIdSchema,
    directory: z.string(),
    capabilitySelection: z.optional(asHostProtocolZod(SessionCapabilitySelectionV1Schema)),
    projectContext: z.optional(asHostProtocolZod(ProjectSessionDefaultsContextSelectionV1Schema)),
    skills: z.boolean(),
  }).check(z.refine(demand => demand.skills || demand.executionRunOccurrenceId !== undefined,
    { message: 'Attached Run demand requires MCP or Skills' })),
  SelectedSkillReadDemandSchema,
  z.strictObject({ kind: z.literal('record_skill_use'), skillIds: z.array(OpaqueIdSchema) }),
  z.strictObject({ kind: z.literal('selected_skills'),
    lifecycle: z.enum(['start', 'reapply', 'observe']),
    accountChangesCursor: z.optional(z.int().check(z.gte(0))),
  }).check(z.refine(demand => demand.accountChangesCursor === undefined || demand.lifecycle === 'observe',
    { message: 'Only selected Skills observation accepts an Account wake' })),
  z.strictObject({ kind: z.literal('session_home') }),
  z.strictObject({ kind: z.literal('session_project_prompt') }),
  z.strictObject({ kind: z.literal('session_prompt_sources'), includeProject: z.boolean() }),
  z.strictObject({ kind: z.literal('workspace_worker_preferences') }),
  z.strictObject({ kind: z.literal('session_settings'), minimumVersion: z.nullable(z.int().check(z.gte(0))) }),
  z.strictObject({ kind: z.literal('execution_run_settings') }),
  /** The tracked Session's capability selection and its apply and restart markers. */
  z.strictObject({ kind: z.literal('capability_selection') }),
  z.strictObject({ kind: z.literal('widget_references'),
    references: z.array(z.strictObject({ ref: OpaqueIdSchema, opaque: OpaqueIdSchema })) }),
  z.strictObject({ kind: z.literal('role_sources'), roleIds: z.optional(z.array(OpaqueIdSchema)) }),
  z.strictObject({ kind: z.literal('role_overrides') }),
  /** Account, Profile and Session attachments, which the runner can't read without its owner's key. */
  z.strictObject({ kind: z.literal('prompt_library_sources') }),
  /** The launch the daemon resolved for the tracked Session's Account ACP definition. */
  z.strictObject({ kind: z.literal('configured_acp_launch') }),
  /** The sign-in this computer has now; a guest's Session connects with the computer's. */
  z.strictObject({ kind: z.literal('machine_sign_in') }),
  z.strictObject({ kind: z.literal('session_voice_prompt') }),
]);
const SessionProjectPromptShape = { blocks: z.array(z.string()), designPrompt: z.nullable(z.string()) };
const SessionPromptLibrarySourcesSchema = z.discriminatedUnion('status', [
    /** `incomplete`: an optional attachment no longer exists. Project text goes between the two lists. */
    z.strictObject({ status: z.literal('ready'), inheritedBlocks: z.array(z.string()), sessionBlocks: z.array(z.string()),
      incomplete: z.boolean() }),
    z.strictObject({ status: z.literal('refused'), reason: z.enum(['not_found', 'wrong_kind', 'malformed', 'locked', 'unavailable']) }),
  ]);
const SessionProjectPromptOutcomeSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), ...SessionProjectPromptShape }),
  z.strictObject({ ok: z.literal(false), error: z.strictObject({
    code: OpaqueIdSchema, message: z.string().check(z.maxLength(4_096)), retryable: z.boolean(),
  }) }),
]);
const AdmittedFactsReleaseDemandSchema = z.strictObject({
  kind: z.literal('selected_mcp'),
  runId: asHostProtocolZod(ExecutionRunIdSchema),
  preparationId: OpaqueIdSchema,
});
const AdmittedFactsSchema = z.discriminatedUnion('kind', [
  SelectedMcpFactsSchema,
  SelectedSkillsFactsSchema,
  z.strictObject({ kind: z.literal('selected_run_capabilities'),
    mcp: z.optional(SelectedMcpFactsSchema), skills: z.optional(SelectedSkillsFactsSchema),
  }),
  z.strictObject({ kind: z.literal('selected_skill_body'), outcome: ActionExecuteResultSchema }),
  z.strictObject({ kind: z.literal('record_skill_use') }),
  z.strictObject({ kind: z.literal('session_home'), homeServerIdentityId: OpaqueIdSchema, serverHttpBaseUrl: CanonicalOriginSchema }),
  z.strictObject({ kind: z.literal('session_project_prompt'), ...SessionProjectPromptShape }),
  z.strictObject({ kind: z.literal('session_prompt_sources'),
    project: z.nullable(SessionProjectPromptOutcomeSchema), sources: z.nullable(SessionPromptLibrarySourcesSchema) }),
  z.strictObject({ kind: z.literal('workspace_worker_preferences'), enabled: z.boolean(), allowAdHoc: z.boolean(),
    destinationLabel: z.optional(z.string().check(z.minLength(1))) }),
  z.strictObject({ kind: z.literal('session_settings'), settings: ProtectedSessionLiveSettingsSchema }),
  z.strictObject({ kind: z.literal('execution_run_settings'), settings: ProtectedSessionRunSettingsSchema }),
  z.strictObject({ kind: z.literal('capability_selection'), metadata: CapabilitySelectionOwnerMetadataSchema }),
  z.strictObject({ kind: z.literal('widget_references'), references: z.array(z.strictObject({
    ref: OpaqueIdSchema, available: z.boolean(), label: z.optional(z.string()),
    readAction: z.optional(z.string()), unavailableCode: z.optional(z.string()),
  })) }),
  z.strictObject({ kind: z.literal('role_sources'), inventory: z.strictObject({
    status: z.enum(['ready', 'partial']), entries: z.array(asHostProtocolZod(RoleActionEntryV1Schema)),
    diagnostics: z.array(asHostProtocolZod(RoleSourceDiagnosticV1Schema)),
    leftOut: z.optional(z.array(asHostProtocolZod(RoleLeftOutV1Schema))),
  }) }),
  // Names whose Role overrides these are, so a Run for another requester cannot consume them.
  z.strictObject({ kind: z.literal('role_overrides'), accountId: z.string().check(z.minLength(1)),
    overrides: AccountRoleOverridesReadV1Schema }),
  z.strictObject({ kind: z.literal('prompt_library_sources'), sources: SessionPromptLibrarySourcesSchema }),
  z.strictObject({ kind: z.literal('configured_acp_launch'), definitionId: z.string().check(z.minLength(1)),
    material: ConfiguredAcpLaunchMaterialV1Schema }),
  z.strictObject({ kind: z.literal('machine_sign_in'), token: z.string().check(z.minLength(1)) }),
  z.strictObject({ kind: z.literal('session_voice_prompt'), preparation: z.strictObject({
    systemAppendBlocks: z.readonly(z.array(z.string())),
    memoryRecallGuidanceEnabled: z.boolean(),
    disabledActionIds: z.readonly(z.array(z.string())),
    preparedInstructionsFor: z.optional(z.strictObject({ serverId: OpaqueIdSchema, sessionId: OpaqueIdSchema })),
  }) }),
]);
export type RunnerAdmittedFactsDemand = z.infer<typeof AdmittedFactsDemandSchema>;
export type RunnerAdmittedFacts = z.infer<typeof AdmittedFactsSchema>;
export type RunnerAdmittedFactsReleaseDemand = z.infer<typeof AdmittedFactsReleaseDemandSchema>;
export const REQUESTER_ADMITTED_FACTS_UNAVAILABLE = 'requester_admitted_facts_unavailable';
/** In a protected Session, this Run was not requested by the person whose Account its Actions would use. */
export const EXECUTION_RUN_REQUESTER_REFUSED_CODE = 'execution_run_requester_refused';

/** The conversation the Session's own Agent named. The daemon holds the Agents' readers. */
// `agentRunsAsAnotherUser` says how this process started its Agent, whatever the computer is set to now.
const OWN_CONVERSATION_MATERIALIZATION = z.optional(asHostProtocolZod(ConnectedServiceMaterializationIdentityV1Schema));

const SESSION_IDENTITY_OPERATIONS = [
  z.strictObject({ kind: z.literal('admitted_facts.read'), demand: AdmittedFactsDemandSchema }),
  z.strictObject({ kind: z.literal('admitted_facts.release'), demand: AdmittedFactsReleaseDemandSchema }),
  z.strictObject({ kind: z.literal('workflow_origin.delivery'), demand: WorkflowOriginDaemonDemandSchema }),
  z.strictObject({ kind: z.literal('connected_account.identity.observe'),
    observation: asHostProtocolZod(AgentSessionConnectedAccountIdentityObservedEventV1Schema) }),
  z.strictObject({ kind: z.literal('native_realtime.input.admit'), admission: NativeRealtimeInputAdmissionV1Schema }),
  z.strictObject({ kind: z.literal('native_realtime.input.retire'), admission: NativeRealtimeInputAdmissionV1Schema }),
  z.strictObject({ kind: z.literal('agent_start.policy.read') }),
  z.strictObject({ kind: z.literal('own_conversation.page'), request: asHostProtocolZod(ExternalSessionTranscriptPageRequestSchema),
    materialization: OWN_CONVERSATION_MATERIALIZATION, agentRunsAsAnotherUser: z.optional(z.literal(true)) }),
  z.strictObject({ kind: z.literal('own_conversation.read_after'), request: asHostProtocolZod(ExternalSessionTranscriptReadAfterRequestSchema),
    materialization: OWN_CONVERSATION_MATERIALIZATION, agentRunsAsAnotherUser: z.optional(z.literal(true)) }),
] as const;

const ActionExecuteOperationSchema = z.strictObject({
  kind: z.literal('action.execute'),
  surface: z.optional(z.enum(['agent', 'mcp'])),
  reviewCommentPrincipal: z.optional(asHostProtocolZod(ReviewCommentPrincipalHeaderV1Schema)),
  executionRun: z.optional(z.strictObject({ runId: OpaqueIdSchema, occurrenceId: OpaqueIdSchema })),
  /** Host-selected Session/Run workspace, separate from authored SCM input. */
  scmWorkspace: z.optional(asHostProtocolZod(WorkflowProjectTargetV1Schema)),
  requestId: OpaqueIdSchema,
  actionId: asHostProtocolZod(ActionIdSchema),
  input: z.unknown(),
  witness: AgentRuntimeDaemonServiceTurnWitnessV1Schema,
  toolCallId: z.optional(OpaqueIdSchema),
}).check(z.refine((operation) => Object.prototype.hasOwnProperty.call(operation, 'input'), {
  path: ['input'],
  message: 'Action input must be present',
}));

const SessionOpenAttestOperationSchema = z.strictObject({
  kind: z.literal('session.open.attest'),
  requestId: OpaqueIdSchema,
  phase: z._default(z.enum(['prepare', 'commit', 'refused']), 'commit'),
  failure: z.optional(SessionOpenConstructionFailureV1Schema),
  request: AgentRuntimeDaemonSessionOpenRequestV1Schema,
  providerSessionId: z.nullable(OpaqueIdSchema),
  openedRuntimeDescriptor: z.optional(RuntimeDescriptorV1Schema),
  awaitProviderSessionIdPersistence: z.optional(z.literal(true)),
  /** The unused conversation the Agent no longer has, or the resumed one that went on under a new ID; only this saved ID gives way. */
  replacesProviderSessionId: z.optional(OpaqueIdSchema),
  nativeExternalTranscriptSource: z.optional(ExternalSessionsSourceSchema),
  ownerRuntimeFacts: z.optional(SessionOwnerRuntimeFactsSchema),
}).check(z.refine((operation) => !operation.openedRuntimeDescriptor || operation.phase === 'commit', {
  path: ['openedRuntimeDescriptor'],
  message: 'An opened runtime descriptor requires a committed Session open',
}), z.refine((operation) => !operation.awaitProviderSessionIdPersistence || (
  operation.phase === 'commit' && operation.providerSessionId !== null
    && (operation.request.kind === 'create' || operation.replacesProviderSessionId !== undefined)
), {
  path: ['awaitProviderSessionIdPersistence'],
  message: 'Provider Session identity persistence requires a committed open with a new provider Session ID',
}), z.refine((operation) => !operation.nativeExternalTranscriptSource || operation.awaitProviderSessionIdPersistence === true, {
  path: ['nativeExternalTranscriptSource'],
  message: 'A native conversation address requires its provider Session ID',
}), z.refine((operation) => !operation.ownerRuntimeFacts || (
  operation.phase === 'commit' && !operation.failure && !operation.openedRuntimeDescriptor
    && !operation.awaitProviderSessionIdPersistence
    && Object.keys(operation.ownerRuntimeFacts).length > 0
), {
  path: ['ownerRuntimeFacts'],
  message: 'Owner runtime facts require a publication after Session open',
}));

const TurnAdmissionAuthorizeOperationSchema = z.strictObject({
  kind: z.literal('turn.admission.authorize'),
  requestId: OpaqueIdSchema,
  witness: AgentRuntimeDaemonServiceTurnWitnessV1Schema,
  /** The sender's Git name, sealed for this daemon. It isn't part of the witness, which later operations repeat. */
  sealedGitIdentityV1: z.optional(z.string()),
  /** Nobody sent a message for this turn now, so the Session's own process keeps the turn's Git name. */
  keepsGitName: z.optional(z.literal(true)),
});

const TurnContributionsResolveOperationSchema = z.strictObject({
  kind: z.literal('turn_contributions.resolve'),
  requestId: OpaqueIdSchema,
  request:
    AgentRuntimeDaemonTurnContributionRequestV1Schema,
});

const SessionInputAdmitRequestSchema: z.ZodMiniType<
  SessionPendingEnqueueByMachineRequestV1 | SessionPendingExecutionRunEnqueueByMachineRequestV2
> = z.union([asHostProtocolZod(SessionPendingEnqueueByMachineRequestV1Schema), asHostProtocolZod(SessionPendingExecutionRunEnqueueByMachineRequestV2Schema)]);
const SessionInputAdmitOperationSchema: KindSchema<'session.input.admit', {
  requestId: typeof OpaqueIdSchema; request: typeof SessionInputAdmitRequestSchema }> = z.strictObject({
  kind: z.literal('session.input.admit'),
  requestId: OpaqueIdSchema,
  request: SessionInputAdmitRequestSchema,
});

const ModelTransitionAuthorizeOperationSchema = z.strictObject({
  kind: z.literal('model_transition.authorize'),
  requestId: OpaqueIdSchema,
  selection:
    AgentRuntimeDaemonProviderConnectionModelRefV1Schema,
});

type SessionTurnOperationSchemas = readonly [
  typeof ActionExecuteOperationSchema,
  typeof SessionOpenAttestOperationSchema,
  typeof TurnAdmissionAuthorizeOperationSchema,
  typeof TurnContributionsResolveOperationSchema,
  typeof SessionInputAdmitOperationSchema,
  typeof ModelTransitionAuthorizeOperationSchema,
];

const SESSION_TURN_OPERATIONS: SessionTurnOperationSchemas = [
  ActionExecuteOperationSchema,
  SessionOpenAttestOperationSchema,
  TurnAdmissionAuthorizeOperationSchema,
  TurnContributionsResolveOperationSchema,
  SessionInputAdmitOperationSchema,
  ModelTransitionAuthorizeOperationSchema,
];

const PROVIDER_BINDING_OPERATIONS = [
  z.strictObject({
    kind: z.literal('provider_managed.purpose.resolve'),
    requestId: OpaqueIdSchema,
    expectedAccountSettingsScopeKey: z.string().check(z.minLength(1)),
    purpose: asHostProtocolZod(QualifiedConnectedAccountPurposeV1Schema),
    target: asHostProtocolZod(QualifiedConnectedAccountPurposeBindingTargetV1Schema),
    serviceRefs: z.array(asHostProtocolZod(PluginContributionIdentityV1Schema)),
  }),
  z.strictObject({
    kind: z.literal('provider_managed.binding.open'),
    requestId: OpaqueIdSchema,
    ...ManagedProviderBindingProofShape,
  }),
  z.strictObject({
    kind: z.literal('provider_managed.binding.read'),
    requestId: OpaqueIdSchema,
    ...ManagedProviderBindingProofShape,
    bindingId: z.optional(OpaqueIdSchema),
  }),
  z.strictObject({
    kind: z.literal('provider_managed.binding.close'),
    requestId: OpaqueIdSchema,
    bindingId: OpaqueIdSchema,
  }),
  z.strictObject({
    kind: z.literal('provider_broker.binding.open'),
    requestId: OpaqueIdSchema,
    resourceId: OpaqueIdSchema,
    expectedResourceRevision: z.number().check(z.int(), z.nonnegative()),
    agentTargetKey: OpaqueIdSchema,
    modelId: OpaqueIdSchema,
    consumer: z.optional(asHostProtocolZod(ProviderBrokerRuntimeConsumerV1Schema)),
    /**
     * An Execution Run's own accepted selection (`PLAN.md` §2.3): its Team
     * and route travel with it, because a Run selected from the Home-wide
     * catalog need not share its parent Session's binding. Only an
     * `execution_run` consumer may carry them, and only together; a Session,
     * or a Run that selected nothing, is bound by its tracked Session.
     */
    teamId: z.optional(OpaqueIdSchema),
    deliveryMode: z.optional(TeamCredentialRouteV1Schema),
    /**
     * The Agent an `execution_run` consumer runs, which need not be its
     * parent Session's; required for every Run and refused for a Session,
     * which always materializes for the daemon-retained Agent.
     */
    agentId: z.optional(OpaqueIdSchema),
  }),
  z.strictObject({
    kind: z.literal('provider_broker.binding.close'),
    requestId: OpaqueIdSchema,
    bindingId: OpaqueIdSchema,
  }),
  z.strictObject({
    kind: z.literal('provider_broker.refusal.read'),
    requestId: OpaqueIdSchema,
    turnId: OpaqueIdSchema,
  }),
] as const;

const MANAGED_SERVER_OPERATIONS = [
  z.strictObject({
    kind: z.literal('managed_server.supervision.authorize'),
    requestId: OpaqueIdSchema,
    contributionId: OpaqueIdSchema,
    operationClaimId: z.optional(OpaqueIdSchema),
    serverId: OpaqueIdSchema,
    executable: ManagedExecutableRefSchema,
    environmentKeys: EnvironmentKeysSchema,
  }),
  z.strictObject({
    kind: z.literal('managed_server.endpoint.publish'),
    requestId: OpaqueIdSchema,
    projection: SessionRunnerManagedServiceEndpointProjectionInputV1Schema,
  }),
  z.strictObject({
    kind: z.literal('managed_server.endpoint.release'),
    requestId: OpaqueIdSchema,
    pluginId: OpaqueIdSchema,
    instanceId: OpaqueIdSchema,
    projectionToken: ProjectionTokenSchema,
  }),
  z.strictObject({
    kind: z.literal('managed_server.endpoint.resolve'),
    requestId: OpaqueIdSchema,
    witness: AgentRuntimeDaemonServiceTurnWitnessV1Schema,
    selector: z.strictObject({
      kind: z.literal('projectionToken'),
      projectionToken: ProjectionTokenSchema,
    }),
  }),
  z.strictObject({
    kind: z.literal('managed_server.endpoint.read.claim'),
    requestId: OpaqueIdSchema,
    projectionToken: ProjectionTokenSchema,
  }),
  /**
   * Host-private, operation-scoped read of one declared managed-service
   * secret. The runner never holds device-local secret key material: the
   * current daemon owns the retained-generation declaration, the canonical
   * custody router, and the revision this operation reports. `revalidate`
   * rechecks the same declaration against `expectedRevision` immediately
   * before the runner dispatches a credential-bearing request.
   */
  z.strictObject({
    kind: z.literal('managed_server.secret.read'),
    requestId: OpaqueIdSchema,
    phase: z._default(z.enum(['read', 'revalidate']), 'read'),
    secretId: OpaqueIdSchema,
    canonicalOrigin: CanonicalOriginSchema,
    expectedRevision: z.optional(OpaqueIdSchema),
  }),
] as const;

type OperationOf<Group extends readonly z.core.$ZodType[]> = z.infer<Group[number]>;

export type AgentRuntimeDaemonServiceOperationV1 =
  | OperationOf<typeof SESSION_IDENTITY_OPERATIONS>
  | OperationOf<typeof RUNNER_EXECUTION_RUN_SNAPSHOT_OPERATIONS>
  | z.infer<typeof McpRequestAuthOpenV1Schema>
  | z.infer<typeof McpRequestAuthCloseV1Schema>
  | OperationOf<typeof RUNNER_PLUGIN_MCP_OPERATIONS>
  | OperationOf<typeof RUNNER_AGENT_DAEMON_FACET_OPERATION_SCHEMAS>
  | OperationOf<typeof RUNNER_DAEMON_PLUGIN_SERVICE_OPERATION_V1_SCHEMAS>
  | OperationOf<typeof SESSION_TURN_OPERATIONS>
  | OperationOf<typeof PROVIDER_BINDING_OPERATIONS>
  | OperationOf<typeof MANAGED_SERVER_OPERATIONS>;

export type AgentRuntimeDaemonServiceRequestV1 = {
  v: 1;
  context: z.infer<typeof AgentRuntimeDaemonServiceRequestContextV1Schema>;
  operation: AgentRuntimeDaemonServiceOperationV1;
};

/** What a Session asks before its input reaches the Agent: it waits while the daemon is being replaced. */
export function isTurnPreparationOperation(operation: AgentRuntimeDaemonServiceOperationV1): boolean {
  return operation.kind === 'turn.admission.authorize'
    || (operation.kind === 'turn_contributions.resolve'
      && operation.request.kind !== 'lifecycleHook'
      && operation.request.kind !== 'composerAttachmentAccepted'
      && operation.request.kind !== 'settleComposerStagedMedia');
}

export const AgentRuntimeDaemonServiceRequestV1Schema: z.ZodMiniType<AgentRuntimeDaemonServiceRequestV1> = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  context: AgentRuntimeDaemonServiceRequestContextV1Schema,
  operation: z.discriminatedUnion('kind', [
    ...SESSION_IDENTITY_OPERATIONS,
    ...RUNNER_EXECUTION_RUN_SNAPSHOT_OPERATIONS,
    McpRequestAuthOpenV1Schema,
    McpRequestAuthCloseV1Schema,
    ...RUNNER_PLUGIN_MCP_OPERATIONS,
    ...RUNNER_AGENT_DAEMON_FACET_OPERATION_SCHEMAS,
    ...RUNNER_DAEMON_PLUGIN_SERVICE_OPERATION_V1_SCHEMAS,
    ...SESSION_TURN_OPERATIONS,
    ...PROVIDER_BINDING_OPERATIONS,
    ...MANAGED_SERVER_OPERATIONS,
  ]),
}));

const OwnConversationPageAnswerSchema = asHostProtocolZod(ExternalSessionTranscriptPageResponseSchema);
const OwnConversationReadAfterAnswerSchema = asHostProtocolZod(ExternalSessionTranscriptReadAfterResponseSchema);

type KindSchema<Kind extends string, Fields extends z.core.$ZodShape = Record<never, never>> =
  z.ZodMiniObject<{ kind: z.ZodMiniLiteral<Kind> } & Fields, z.core.$strict>;

export type AgentRuntimeDaemonServiceSessionIdentityResultSchemas = readonly [
  KindSchema<'admitted_facts', { facts: typeof AdmittedFactsSchema }>,
  KindSchema<'admitted_facts.released'>,
  KindSchema<'workflow_origin.delivery', { delivery: typeof WorkflowOriginDaemonResultSchema }>,
  KindSchema<'connected_account.identity.observed'>,
  KindSchema<'native_realtime.input.admission', { admission: typeof NativeRealtimeInputAdmissionV1Schema }>,
  KindSchema<'native_realtime.input.retired'>,
  KindSchema<'agent_start.policy', { policy: typeof AgentStartPolicyV1Schema }>,
  KindSchema<'own_conversation.page', { answer: typeof OwnConversationPageAnswerSchema }>,
  KindSchema<'own_conversation.read_after', { answer: typeof OwnConversationReadAfterAnswerSchema }>,
  ...typeof RUNNER_EXECUTION_RUN_SNAPSHOT_RESULTS,
  typeof McpRequestAuthResultV1Schema,
  typeof McpRequestAuthClosedV1Schema,
  ...typeof RUNNER_PLUGIN_MCP_RESULTS,
];

function createSessionIdentityResultSchemas(): AgentRuntimeDaemonServiceSessionIdentityResultSchemas {
  return [
    z.strictObject({ kind: z.literal('admitted_facts'), facts: AdmittedFactsSchema }),
    z.strictObject({ kind: z.literal('admitted_facts.released') }),
    z.strictObject({ kind: z.literal('workflow_origin.delivery'), delivery: WorkflowOriginDaemonResultSchema }),
    z.strictObject({ kind: z.literal('connected_account.identity.observed') }),
    z.strictObject({ kind: z.literal('native_realtime.input.admission'), admission: NativeRealtimeInputAdmissionV1Schema }),
    z.strictObject({ kind: z.literal('native_realtime.input.retired') }),
    z.strictObject({ kind: z.literal('agent_start.policy'), policy: AgentStartPolicyV1Schema }),
    z.strictObject({ kind: z.literal('own_conversation.page'), answer: OwnConversationPageAnswerSchema }),
    z.strictObject({ kind: z.literal('own_conversation.read_after'), answer: OwnConversationReadAfterAnswerSchema }),
    ...RUNNER_EXECUTION_RUN_SNAPSHOT_RESULTS,
    McpRequestAuthResultV1Schema,
    McpRequestAuthClosedV1Schema,
    ...RUNNER_PLUGIN_MCP_RESULTS,
  ] as const;
}

function createSessionTurnResultSchemas() {
  return [
    z.strictObject({
      kind: z.literal('action.execution'),
      requestId: OpaqueIdSchema,
      outcome: ActionExecuteResultSchema,
    }),
    z.strictObject({
      kind: z.literal('session.open.attestation'),
      status: z.enum(['accepted', 'recorded']),
      /** Only for a published model intent: whether the owner's compare-and-set took it, and its order. */
      modelIntent: z.optional(z.strictObject({
        accepted: z.boolean(),
        updatedAt: z.nullable(z.number().check(z.nonnegative())),
      })),
    }),
    z.strictObject({
      kind: z.literal('turn.admission'),
      status: z.literal('admitted'),
      witness:
        AgentRuntimeDaemonServiceTurnWitnessV1Schema,
    }),
    z.strictObject({
      kind: z.literal('turn_contributions'),
      status: z.literal('resolved'),
      contributions:
        AgentRuntimeDaemonTurnContributionsResultV1Schema,
    }),
    z.strictObject({
      kind: z.literal('session.input.admission'),
      status: z.literal('resolved'),
      admission: SessionInputEnqueueResultV1Schema,
    }),
    z.strictObject({
      kind: z.literal('model_transition'),
      status: z.literal('authorized'),
      authorization:
        AgentRuntimeDaemonModelTransitionAuthorizationResultV1Schema,
    }),
  ] as const;
}

function createProviderBindingResultSchemas() {
  return [
    z.strictObject({
      kind: z.literal('provider_managed.purpose'),
      binding: asHostProtocolZod(QualifiedConnectedAccountPurposeBindingV1Schema),
    }),
    z.strictObject({
      kind: z.literal('provider_managed.binding'),
      bindingId: OpaqueIdSchema,
      endpointUrl: CanonicalOriginSchema,
      headers: z.record(EnvironmentKeySchema, z.string()),
    }),
    z.strictObject({
      kind: z.literal('provider_managed.binding.closed'),
      status: z.literal('closed'),
    }),
    z.strictObject({
      kind: z.literal('provider_broker.binding'),
      status: z.literal('opened'),
      providerBinding: AgentSessionTeamProviderBindingV1Schema,
      environmentOverlay: SessionEnvOverlayV1Schema,
      additionalRedactionValues: z.array(z.string().check(z.minLength(1))),
      bindingId: z.optional(OpaqueIdSchema),
    }),
    z.strictObject({
      kind: z.literal('provider_broker.binding.closed'),
      status: z.literal('closed'),
    }),
    z.strictObject({
      kind: z.literal('provider_broker.refusal'),
      denial: z.nullable(asHostProtocolZod(SessionRuntimeTeamCredentialDenialDetailsV1Schema)),
      carrierFailure: z.optional(asHostProtocolZod(SessionRuntimeCarrierFailureV1Schema)),
    }),
    z.strictObject({
      kind: z.literal('turn.admission'),
      status: z.literal('denied'),
      reason: OpaqueIdSchema,
    }),
  ] as const;
}

function createManagedServerResultSchemas() {
  return [
    z.strictObject({
      kind: z.literal('managed_server.supervision'),
      status: z.literal('authorized'),
      launch: AuthorizedManagedServiceLaunchSchema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint'),
      status: z.literal('published'),
      projectionToken: ProjectionTokenSchema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint'),
      status: z.literal('released'),
      released: z.boolean(),
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint'),
      status: z.literal('resolved'),
      projection: ManagedServiceEndpointProjectionV1Schema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint'),
      status: z.literal('unavailable'),
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint.read'),
      status: z.literal('claimed'),
      requestId: OpaqueIdSchema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.endpoint.read'),
      status: z.literal('unavailable'),
      requestId: OpaqueIdSchema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.secret'),
      status: z.literal('resolved'),
      requestId: OpaqueIdSchema,
      /** `null` is the configured-but-missing/empty credential state. */
      value: z.nullable(z.string()),
      revision: OpaqueIdSchema,
    }),
    z.strictObject({
      kind: z.literal('managed_server.secret'),
      status: z.enum(['current', 'stale', 'unavailable']),
      requestId: OpaqueIdSchema,
    }),
    RunnerAgentDaemonFacetResultV1Schema,
    RunnerDaemonPluginServiceResultV1Schema,
  ] as const;
}

type AgentRuntimeDaemonServiceResultSchemas = readonly [
  ...AgentRuntimeDaemonServiceSessionIdentityResultSchemas,
  ...ReturnType<typeof createSessionTurnResultSchemas>,
  ...ReturnType<typeof createProviderBindingResultSchemas>,
  ...ReturnType<typeof createManagedServerResultSchemas>,
];

function createAgentRuntimeDaemonServiceResultSchema(): z.ZodMiniUnion<AgentRuntimeDaemonServiceResultSchemas> {
  return z.union<AgentRuntimeDaemonServiceResultSchemas>([
    ...createSessionIdentityResultSchemas(),
    ...createSessionTurnResultSchemas(),
    ...createProviderBindingResultSchemas(),
    ...createManagedServerResultSchemas(),
  ]);
}

export type AgentRuntimeDaemonServiceSuccessResponseSchema = z.ZodMiniObject<{
  ok: z.ZodMiniLiteral<true>;
  result: ReturnType<typeof createAgentRuntimeDaemonServiceResultSchema>;
}, z.core.$strict>;

function createSuccessResponseSchema(): AgentRuntimeDaemonServiceSuccessResponseSchema {
  return z.strictObject({ ok: z.literal(true), result: createAgentRuntimeDaemonServiceResultSchema() });
}

function createFailureResponseSchema() {
  return z.strictObject({
    ok: z.literal(false),
    error: z.strictObject({
      code: OpaqueIdSchema,
      message: z.string().check(z.maxLength(4_096)),
      cause: z.optional(RunnerDaemonPluginServicesPreparationCauseV1Schema),
      retryable: z.optional(z.boolean()),
      failureCause: z.optional(asHostProtocolZod(ActionFailureCauseV1Schema)),
      providerError: z.optional(asHostProtocolZod(ProviderErrorV1Schema)),
      finiteCommandFailure: z.optional(asHostProtocolZod(FiniteCommandFailureDetailsV1Schema)),
    }),
  });
}

type AgentRuntimeDaemonServiceResponseSchema = z.ZodMiniDiscriminatedUnion<readonly [
  AgentRuntimeDaemonServiceSuccessResponseSchema,
  ReturnType<typeof createFailureResponseSchema>,
], 'ok'>;

export const AgentRuntimeDaemonServiceResponseV1Schema: AgentRuntimeDaemonServiceResponseSchema =
  lazyZodSchema(() => z.discriminatedUnion('ok', [createSuccessResponseSchema(), createFailureResponseSchema()]));

export type AgentRuntimeDaemonServiceResponseV1 =
  z.infer<typeof AgentRuntimeDaemonServiceResponseV1Schema>;
