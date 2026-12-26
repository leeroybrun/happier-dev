import { installationKeyRefusedMessage, type INSTALLATION_KEY_REFUSAL_CODES_V1 } from './sessionMachineEncryptionAdmission.js';
import { SessionIdSchema } from '../idsV1.js';
import { WorkflowRunIdV1Schema } from '../../workflows/workflowIdsV1.js';
import { AdmittedPresetSecretBindingsV1Schema } from '../../profiles/secretReferenceOverlayV1.js';
import { splitExternalActionInvocationContentV1, type ExternalActionEncryptionMaterialV2, type ExternalActionInvocationMaterialV2 } from '../../actions/externalActionEncryption.js';
import { PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1 } from '../../providers/providerActionIdsV1.js';
import type { ProviderConnectionsCatalogV1 } from '../../providers/connections/catalogSchemasV1.js';
import { ProviderDescribeProjectionV1Schema, projectProviderDescribeV1 } from '../../providers/connections/describeProjectionV1.js';
import { DaemonProviderConnectionsDescribeRequestV1Schema } from '../../rpc/providers.js';
import { ActionExecuteFailureSchema, createActionExecuteFailureError } from '../../actions/actionExecutionResult.js';
import { computeMachineInstallationKeyFingerprintV1 } from '../../machines/identity/installationKeySchemas.js';
import { verifyMachineInstallationXWingKeyV1 } from '../../machines/identity/installationXWingKeySignatureV1.js';
import { isMachineSetupNativeCodecActionIdV1 } from '../../machines/managed/actionIdsV1.js';
import { z } from '../../zodRuntimePolicy.js';
import { listRequesterRoleIdsV1 } from '../../prompts/roles/requesterRolesV1.js';
import { RoleArtifactV1Schema } from '../../prompts/roles/roleArtifactV1.js';
import { SessionRolesV1Schema } from '../../prompts/roles/sessionRolesSnapshot.js';
import { lazyZodSchema } from '../../lazyZodSchema.js';
import { RequestPluginDataV1Schema, type RequestPluginDataV1 } from '../../plugins/data/requestPluginDataV1.js';
import { isDeploymentDatabaseStatementWriteAdmissionV1, isDeploymentReadCarrierAdmissionV1, readAdmittedDeploymentDatabaseAccessFailureV1, type DeploymentReadAdmissionV1 } from '../../deployments/deploymentReadAdmissionV1.js';
import type { DeploymentArtifactContentReferenceV1 } from '../../deployments/deploymentArtifactContentReferenceV1.js';
import type { DeploymentSavedHealthWatcherPinV1 } from '../../deployments/deploymentTelemetryV1.js';
import { sameStrictJsonValue } from '../../json/strictJsonValue.js';
import { createStoredReadSchema, defineStoredReadProjection } from '../../json/storedReadSchema.js';
import { StrictJsonValueSchema } from '../../json/strictJsonValue.js';
import { readSessionStopChildTargetV1 } from '../../actions/sessionFolderArchive.js';
import { SessionSpawnNewInputV2Schema } from './sessionSpawnNewInputV2.js';
import { isSessionProjectFilesSourceOpenChildRecipientOperandV1, projectManagedWorkflowGuestProjectV1,
  readManagedWorkflowProjectFilesPlacementV1 } from './sessionProjectFilesOpenV1.js';
import { decodeBase64, encodeBase64 } from '../../crypto/base64.js';
import { createRequesterAccountKeyProofV1, RequesterAccountKeyProofV1Schema, type AccountProofKeysV1, type RequesterAccountKeyProofV1 } from '../../crypto/accountKeyProofV1.js';
import { ENCRYPTED_DATA_KEY_SELF_TAG, readEncryptedDataKeyEnvelopeV1Base64Tag } from '../../crypto/encryptedDataKeyEnvelopeFormatV1.js';
import { isValidEd25519PublicKey } from '../../crypto/ed25519.js';
import { createCanonicalJsonSigningInput } from '../../crypto/canonicalJson.js';
import { SessionHandoffPrepareTargetPrivateRequestV1Schema, SessionHandoffExistingStateCheckRequestV3Schema } from '../control/handoff/handoffSchemas.js';
import { ExternalActionExecutionAuthorizationV1Schema, ExternalActionManagedContinuationV1Schema, ExternalActionRequestEnvelopeSchema, ExternalActionTargetV1Schema,
  isExternalActionRequestVersionAllowedForAccountModeV1, externalActionTargetsEqualV1, isForeignProviderDescribeBindingV1, startsEncryptedForeignRunV1,
  type ExternalActionExecutionAuthorizationV1, type ExternalActionManagedAdmissionV1, type ReviewedActionChildHttpProofV1,
  type ExternalActionRequestEnvelope, type ExternalActionRequestEnvelopeV2 } from '../../actions/externalActionApi.js';
import { computeExternalActionRequestEnvelopeDigestV1 } from '../../actions/externalActionExecutionAuthorization.js';
import { isOriginalSessionInputAccountActionCustody, readExternalActionBindingAuthority } from '../../actions/externalActionBindingAuthority.js';
import { MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1 } from '../../machines/managed/enrollmentIdentityV1.js';
import { ManagedAcquireInputV1Schema, ManagedEnrollmentInstallationV1Schema } from '../../machines/managed/actionsV1.js';
import { computeCanonicalDomainSeparatedDigest } from '../../crypto/canonicalDigest.js';
import { ManagedWakeTargetV1Schema, type ManagedWakeTargetV1 } from '../../machines/managed/managedIntentV1.js';
import type { AccessibleMachineAccessV1 } from '../../machines/machineAccessV1.js';
import { SessionOwnerMetadataEnvelopeV1Schema } from '../metadata/sessionMetadataSchemasV1.js';
import { SessionRequesterBootstrapCredentialsV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema } from './sessionRequesterBootstrapSchemasV1.js';
import { ExternalActionPrivateRequesterCallerV1Schema, ExternalActionRequesterInvocationBaseV1Schema } from './externalActionRequesterInvocationBaseV1.js';
import { PrivateMountedSelectedActionInputV1Schema } from '../../plugins/ui/selectedActionInput.js';
import { isSessionPresetMadeByHomeV1 } from '../../auth/apiTokenGrantSchemaV1.js';
import { isDelegatedPresetStartV1, readRestrictedRequesterAccountRefusalV1 } from '../../auth/restrictedMachineCredentialScope.js';
import { SelectedProviderConnectionV1Schema } from '../../providers/connections/selectedConnectionV1.js';
import { CallerInputConstraintsV1Schema } from '../../auth/callerInputConstraintsV1.js';
import { AgentPermissionIntentV1Schema, parseAgentPermissionIntentV1Alias } from '../../runtime/permissionIntentV1.js';
import { openXWingBoxV1, sealXWingBoxV1, type XWingDraft11Kem, type XWingDraft11Recipient } from '../../crypto/xWingBoxV1.js';
import { RestrictedSessionStartValuesV1Schema, RestrictedStartLaunchProfileV1Schema, type RestrictedSessionStartValuesV1 } from './restrictedSessionStartValuesV1.js';
import { asProtocolZod } from '../../plugins/actions/internalProtocolZodAdapter.js';
import { WorkspaceSyncPrepareBetweenRequestV1Schema, SessionHandoffWorkspaceCaptureRequestV3Schema, type WorkspaceSyncPrepareBetweenRequestV1 } from '../control/handoff/workspaceSyncSchemas.js';
import { doesWorkspaceSyncCopyRetirementRequestMatchV1, WorkspaceSyncCommittedCopyTargetV1Schema, type WorkspaceSyncCommittedCopyTargetV1 } from '../control/handoff/workspaceSyncCommittedCopyV1.js';
import { WorkspaceSyncSourceWriterTargetRoutingV1Schema, type WorkspaceSyncSourceWriterTargetRoutingV1 } from '../../rpc/socket.js';
import { ProjectAccountOrganizationKeyV1Schema, ProjectAccountOrganizationV1Schema,
  ProjectRequestRowsV1Schema, type ProjectRequestRowsV1 } from '../../projects/projectAccountRowsV1.js';
import { ProjectSetupContentV1Schema } from '../../projects/projectSetupV1.js';
import { QualifiedProjectTrustProjectV1Schema } from '../../workspaces/projectSetup/projectTrustRowV1.js';
import { isProjectWorkspaceSyncPreparationActionV1 } from '../../actions/projectActionIdsV1.js';
import { DeploymentChildRpcV1Schema, readDeploymentChildRpcV1 } from '../../deployments/deploymentChildRpcV1.js';
import { deploymentChildEffectActionIdForRootV1 } from '../../deployments/deploymentActionIdsV1.js';
import { MachineSetupPlanInputV1Schema } from '../../machines/managed/actionsV1.js';
import { isBackupReceiverSetupChildOperandV1, isSessionWorkspaceReturnCaptureChildOperandV1, readReviewedMachineRpcChildFamilyV1 } from '../../machines/peer/mediation/rpc/reviewedChildFamilyV1.js';
import { HostReviewedParentV1Schema, type HostReviewedParentV1 } from '../../actions/approvedOperationV1.js';
import { MACHINE_SETUP_APPLY_ACTION_ID_V1, MANAGED_EXEC_ACTION_ID_V1, isManagedControlAdmissionActionIdV1, isManagedCreationContinuationRootV1, isManagedCreationMutationActionIdV1 } from '../../machines/managed/actionIdsV1.js';
import { ACTION_INVOKE_ACTION_ID_V1, APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, ActionIdSchema, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, type ActionId } from '../../actions/actionIds.js';
import { SessionCreationTagV1Schema, type SessionCreationTagV1 } from './sessionCreationIdentityV1.js';
import { getActionSpec } from '../../actions/actionSpecs.js';
import { MACHINE_SERVICE_FRONTDOOR_ACTION_IDS } from '../../local/services/actionIdsV1.js';
import { isPresentUserHostInvocation, isPluginActionInvokeConfirmationV1 } from '../../actions/invocationAuthority.js';
import { ActionRequestAttributionV1Schema, materializeActionRequestAttributionV1, type ActionRequestAttributionV1 } from '../../actions/actionRequestAttributionV1.js';
import type { ActionExecutorContext } from '../../actions/executor/types.js';
import { resolveActionSurfaceAvailability } from '../../actions/actionSurfaceAvailability.js';
import { resolveActionApprovalRouting } from '../../actions/actionApprovalPolicy.js';
import { ApprovalProfileIdV1Schema, ApprovalProfileResolutionV1Schema, ApprovalProfileV1Schema, resolveProfiledActionsSettingsV1 } from '../../actions/approvalProfiles.js';
import { SessionApprovalConsentRowV1Schema } from '../../actions/sessionApprovalConsentsV1.js';
import { ActionsSettingsV1Schema, type ActionsSettingsV1 } from '../../actions/actionSettings.js';
import type { ActionExecuteFailure } from '../../actions/actionExecutionResult.js';
import { readHostReviewedParentV1, readHostReviewedChildPresentUserApprovalV1 } from '../../actions/executor/deploymentRoleChild.js';
import { ManagedSessionDefaultsContextV1Schema } from '../../teams/managedDefaults.js';
import { SessionSpawnPlacementV1Schema } from './sessionPlacementSelectionV1.js';
import { ManagedControllerAccessV1Schema } from '../../machines/managed/managedMachineV1.js';
import { WorkflowMaterializationLaunchFactsSchema } from '../../automations/automationArmedWorkflowMaterialV1.js';
import { RequesterRolesV1Schema } from '../../prompts/roles/requesterRolesV1.js';
import { OpenedActionTriggerV1Schema } from '../../automations/automationActionTriggerV1.js';
import { WorkflowRunSignInsV1Schema, type WorkflowRunSignInsV1 } from '../../workflows/workflowRunSignInsV1.js';
import { WorkflowRunSavedSourceV1Schema, type WorkflowRunSavedSourceV1 } from '../../workflows/workflowRunSourcesV1.js';
import { readsWorkspaceSyncRequestRowsV1, WorkspaceSyncRequestRowsV1Schema, type WorkspaceSyncRequestRowsV1 } from '../../workspaces/workspaceSyncRequestRowsV1.js';
export { SessionRequesterBootstrapCredentialsV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema } from './sessionRequesterBootstrapSchemasV1.js';

/** A request in the person's own name, and its Account key proof. */
export type ProvenRequesterRequestV1 = Readonly<{ request: unknown; proof?: RequesterAccountKeyProofV1 }>;

/** A person's saved Off and Ask choices, for another person's Machine that starts something for them without their sign-in. */
export const RequesterActionChoicesV1Schema = lazyZodSchema(() => z.strictObject({
  settings: ActionsSettingsV1Schema,
  settingsVersion: z.number().check(z.int(), z.nonnegative(), z.maximum(Number.MAX_SAFE_INTEGER)),
}));
export type RequesterActionChoicesV1 = Readonly<z.infer<typeof RequesterActionChoicesV1Schema>>;

/** The profiles of the person's computers stay with them; their own start already carries the one it uses. */
export function projectRequesterActionChoicesV1({ machineApprovalProfiles: _profiles, ...settings }: ActionsSettingsV1, settingsVersion: number): RequesterActionChoicesV1 {
  return { settings, settingsVersion };
}

/** Private Machine transport only. Never an Action input, output, or persisted metadata. */
export const SessionRequesterCreationContextV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1),
  disposition: z.literal('ordinary_requester'),
  credentials: SessionRequesterBootstrapCredentialsV1Schema,
  /** Required by the person's own Machine; see `proveSessionRequesterRequestV1`. */
  accountKeyProof: z.optional(RequesterAccountKeyProofV1Schema),
}));
export type SessionRequesterCreationContextV1 = Readonly<z.infer<typeof SessionRequesterCreationContextV1Schema>>;

/** Safe projection of the selected D3 disposition, never credential material or a second decision. */
export function projectRequesterSessionCredentialDisclosure(input: Readonly<{
  disposition: SessionRequesterCreationContextV1['disposition'];
  accountId: string;
  machineId: string;
  custodian?: AccessibleMachineAccessV1['custodian'];
  effectiveAccessClass?: AccessibleMachineAccessV1['effectiveAccessClass'];
}>) {
  return { disposition: input.disposition, accountId: input.accountId, machineId: input.machineId,
    ...(input.custodian ? { custodian: input.custodian } : {}),
    // Restricted access always places a sign-in limited to the work it starts.
    fullSignIn: input.effectiveAccessClass !== 'restricted', selectedPurposeRuntimeAuth: true, hostCanInspectLocalProcess: true } as const;
}

export const SessionRequesterBootstrapV1Schema = lazyZodSchema(() => z.union([
  SessionRequesterCreationContextV1Schema,
  (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(SessionRequesterCreationContextV1Schema, {
    sessionId: z.string().check(z.trim(), z.minLength(1)),
    sessionCreationDisposition: z.enum(['created', 'rejoined']),
  })),
]));
export type SessionRequesterBootstrapV1 = Readonly<z.infer<typeof SessionRequesterBootstrapV1Schema>>;

/** Private invocation scope, independent of Session birth or custody. Every boundary is closed. */
export type ExternalActionRequesterAccountContextPurposeV1 = Readonly<
  { kind: 'external_action' } | { kind: 'machine_rpc'; method: string; params: unknown;
    /** Private ingress proof; the signed RPC packet carries it, not the sealed purpose. */
    reviewedChild?: ReviewedActionChildHttpProofV1;
    recipient?: Readonly<{ machineId: string; installationId: string }> }
  | { kind: 'managed_finite_wake'; target: ManagedWakeTargetV1 }
  | { kind: 'workspace_sync_prepare'; controller: Readonly<{ machineId: string; installationId: string }>;
    request: WorkspaceSyncPrepareBetweenRequestV1 }
>;
const RequesterAccountContextPurposeV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ kind: z.literal('external_action') }),
  z.strictObject({ kind: z.literal('machine_rpc'), method: z.string().check(z.trim(), z.minLength(1)),
    recipient: z.optional(z.strictObject({ machineId: z.string().check(z.trim(), z.minLength(1)),
      installationId: z.string().check(z.trim(), z.minLength(1)) })),
    paramsPresent: z.boolean(),
    requestDigest: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)) }),
  z.strictObject({ kind: z.literal('managed_finite_wake'), target: ManagedWakeTargetV1Schema }).check(z.refine(value => value.target.origin.kind === 'finite-command')),
  z.strictObject({ kind: z.literal('workspace_sync_prepare'), controller: z.strictObject({
    machineId: z.string().check(z.trim(), z.minLength(1)), installationId: z.string().check(z.trim(), z.minLength(1)),
  }), request: WorkspaceSyncPrepareBetweenRequestV1Schema }),
]));
// Name the extension's member schemas so declaration emit can reference them.
import { MultiProviderPoolV1Schema } from '../../connect/multiProviderPoolV1.js';

type ExternalActionRequesterInvocationV1Shape = {
  caller: typeof ExternalActionPrivateRequesterCallerV1Schema;
  selectedActionInput: z.ZodMiniOptional<typeof PrivateMountedSelectedActionInputV1Schema>;
  presentUserSessionSend: z.ZodMiniOptional<z.ZodMiniString>;
  mountedHostedUiAction: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  refuseOnApprovalRequired: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
  sessionListAccess: z.ZodMiniOptional<z.ZodMiniEnum<{
    [Access in Exclude<ActionExecutorContext['sessionListAccess'], 'mounted_ui' | undefined>]: Access;
  }>>;
  actionRequestAttributionV1: z.ZodMiniOptional<typeof ActionRequestAttributionV1Schema>;
  callerPermissionMode: z.ZodMiniOptional<z.ZodMiniNullable<z.ZodMiniType<
    ReturnType<typeof AgentPermissionIntentV1Schema.parse>,
    Parameters<typeof AgentPermissionIntentV1Schema.parse>[0]
  >>>;
  callerInputConstraints: z.ZodMiniOptional<typeof CallerInputConstraintsV1Schema>;
  workspaceWrites: z.ZodMiniOptional<typeof RoleArtifactV1Schema.shape.workspaceWrites>;
  defaultSessionId: z.ZodMiniOptional<z.ZodMiniString>;
  admittedPresetSecretBindingsV1: z.ZodMiniOptional<typeof AdmittedPresetSecretBindingsV1Schema>;
  admittedSessionRolesV1: z.ZodMiniOptional<typeof SessionRolesV1Schema>;
  sessionCreationDefaults: z.ZodMiniOptional<z.ZodMiniObject<{
    context: typeof ManagedSessionDefaultsContextV1Schema;
    defaultPermissionMode: typeof SessionSpawnNewInputV2Schema.shape.permissionMode;
    multiProviderPool: z.ZodMiniOptional<z.ZodMiniNullable<typeof MultiProviderPoolV1Schema>>;
    unavailableDefaults: z.ZodMiniOptional<z.ZodMiniArray<typeof ActionExecuteFailureSchema>>;
    managedPresetAcquisition: z.ZodMiniOptional<typeof ManagedAcquireInputV1Schema>;
    managedPresetControllerAccess: z.ZodMiniOptional<typeof ManagedControllerAccessV1Schema>;
    authoredChoices: z.ZodMiniObject<{
      executionTarget: z.ZodMiniOptional<typeof SessionSpawnNewInputV2Schema.shape.executionTarget>;
      agentTarget: z.ZodMiniOptional<typeof SessionSpawnNewInputV2Schema.shape.agentTarget>;
      sessionPlacement: z.ZodMiniOptional<typeof SessionSpawnPlacementV1Schema>;
    }, z.core.$strict>;
  }, z.core.$strict>>;
  requesterPolicy: z.ZodMiniOptional<z.ZodMiniObject<{
    actionId: typeof ActionIdSchema;
    requestId: z.ZodMiniString;
    approvalRequired: z.ZodMiniBoolean;
    actionChoices: z.ZodMiniOptional<typeof RequesterActionChoicesV1Schema>;
    projectRows: z.ZodMiniOptional<typeof ProjectRequestRowsV1Schema>;
    pluginData: z.ZodMiniOptional<z.ZodMiniArray<typeof RequestPluginDataV1Schema>>;
    sessionApproval: z.ZodMiniOptional<typeof RequesterSessionApprovalV1Schema>;
    approvedAsk: z.ZodMiniOptional<z.ZodMiniObject<{
      artifactId: z.ZodMiniString;
      actionId: typeof ActionIdSchema;
    }, z.core.$strict>>;
    providerDescribe: z.ZodMiniOptional<typeof ProviderDescribeProjectionV1Schema>;
  }, z.core.$strict>>;
  selectedProviderConnection: z.ZodMiniOptional<typeof SelectedProviderConnectionV1Schema>;
  reviewedParent: z.ZodMiniOptional<typeof HostReviewedParentV1Schema>;
  presentUserConfirmation: z.ZodMiniOptional<z.ZodMiniObject<{
    actionId: typeof ActionIdSchema;
    inputDigest: z.ZodMiniString;
    reviewDigest: z.ZodMiniOptional<z.ZodMiniString>;
    reviewedDeploymentInput: z.ZodMiniOptional<typeof StrictJsonValueSchema>;
    requestId: z.ZodMiniString;
    accountId: z.ZodMiniString;
    serverId: z.ZodMiniString;
    target: z.ZodMiniNullable<typeof ExternalActionTargetV1Schema>;
  }, z.core.$strict>>;
};

/** The calling Session's own approval facts, read where that Session runs and its Account keys are held. */
const RequesterSessionApprovalV1Schema = lazyZodSchema(() => z.strictObject({
  approvalProfileId: z.nullable(ApprovalProfileIdV1Schema),
  approvalProfileTeamOrGroupDerived: z.boolean(),
  approvalProfile: z.nullable(z.strictObject({
    profile: z.nullable(ApprovalProfileV1Schema), resolution: ApprovalProfileResolutionV1Schema })),
  sessionApprovalConsents: z.strictObject({
    sessionId: z.string().check(z.minLength(1)), rows: z.array(SessionApprovalConsentRowV1Schema) }),
}));

/** Host-stamped facts inside the existing private box, never a public Action field. */
export const ExternalActionRequesterInvocationV1Schema: ReturnType<typeof z.extend<
  typeof ExternalActionRequesterInvocationBaseV1Schema,
  ExternalActionRequesterInvocationV1Shape
>> = lazyZodSchema(() => z.extend(ExternalActionRequesterInvocationBaseV1Schema, {
  caller: ExternalActionPrivateRequesterCallerV1Schema,
  /** Transient mounted selection. The receiver verifies its signed commitment before use. */
  selectedActionInput: z.optional(PrivateMountedSelectedActionInputV1Schema),
  mountedHostedUiAction: z.optional(z.literal(true)),
  refuseOnApprovalRequired: z.optional(z.literal(true)),
  presentUserSessionSend: z.optional(z.string().check(z.trim(), z.minLength(1))),
  sessionListAccess: z.optional(z.enum(['current_session', 'led_subtree', 'unavailable'])),
  actionRequestAttributionV1: z.optional(ActionRequestAttributionV1Schema),
  callerPermissionMode: z.optional(z.nullable(asProtocolZod(AgentPermissionIntentV1Schema))),
  callerInputConstraints: z.optional(CallerInputConstraintsV1Schema),
  workspaceWrites: z.optional(RoleArtifactV1Schema.shape.workspaceWrites),
  defaultSessionId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  admittedPresetSecretBindingsV1: z.optional(AdmittedPresetSecretBindingsV1Schema),
  admittedSessionRolesV1: z.optional(SessionRolesV1Schema),
  /** Creation-owner selection bound to this request by the existing private admission box. */
  sessionCreationDefaults: z.optional(z.strictObject({
    context: ManagedSessionDefaultsContextV1Schema,
    defaultPermissionMode: SessionSpawnNewInputV2Schema.shape.permissionMode,
    multiProviderPool: z.optional(z.nullable(MultiProviderPoolV1Schema)),
    unavailableDefaults: z.optional(z.array(ActionExecuteFailureSchema)),
    managedPresetAcquisition: z.optional(ManagedAcquireInputV1Schema),
    managedPresetControllerAccess: z.optional(ManagedControllerAccessV1Schema),
    authoredChoices: z.strictObject({
      executionTarget: z.optional(SessionSpawnNewInputV2Schema.shape.executionTarget),
      agentTarget: z.optional(SessionSpawnNewInputV2Schema.shape.agentTarget),
      sessionPlacement: z.optional(SessionSpawnPlacementV1Schema),
    }),
  })),
  /** Only the requester Account's decision for this signed root travels. */
  requesterPolicy: z.optional(z.strictObject({
    actionId: ActionIdSchema,
    requestId: z.string().check(z.minLength(1)),
    approvalRequired: z.boolean(),
    providerDescribe: z.optional(ProviderDescribeProjectionV1Schema),
    /** The saved choices behind this decision. The person's Sessions on that Machine follow them from here on. */
    actionChoices: z.optional(RequesterActionChoicesV1Schema),
    /** The person's folders on that computer, which can't open their Project rows itself. */
    projectRows: z.optional(ProjectRequestRowsV1Schema),
    /** What plugins saved in the person's Account and need for this one request there. */
    pluginData: z.optional(z.array(RequestPluginDataV1Schema)),
    /** Present only when a Session made the call and its host read every fact. */
    sessionApproval: z.optional(RequesterSessionApprovalV1Schema),
    /** The one Ask this decide call approves, whose Action these Settings still allow. */
    approvedAsk: z.optional(z.strictObject({ artifactId: z.string().check(z.minLength(1)), actionId: ActionIdSchema })),
  })),
  /** One requester-owned Provider connection, sealed to the addressed installation. */
  selectedProviderConnection: z.optional(SelectedProviderConnectionV1Schema),
  /** Admitted host operation facts; the receiving issuer still matches the declared child plan. */
  reviewedParent: z.optional(HostReviewedParentV1Schema),
  /** The designed host confirmation, bound before dispatch; the common review owner admits it once. */
  presentUserConfirmation: z.optional(z.strictObject({
    actionId: ActionIdSchema,
    inputDigest: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)),
    /** The receiving executor's reviewed consequences the person confirmed (computeActionReviewDigestV1). */
    reviewDigest: z.optional(z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u))),
    reviewedDeploymentInput: z.optional(StrictJsonValueSchema),
    requestId: z.string().check(z.minLength(1)),
    accountId: z.string().check(z.minLength(1)),
    serverId: z.string().check(z.minLength(1)),
    target: z.nullable(ExternalActionTargetV1Schema),
  })),
}).check(z.refine(value => value.caller.kind === 'host' || value.authority === 'account_automation', {
  message: 'An Agent Session or Plugin invocation cannot carry present-user authority.',
}), z.refine(value => value.presentUserSessionSend === undefined || value.caller.kind === 'plugin' && value.surface === 'plugin', {
  message: 'A relayed Session Send press belongs to a Plugin host dispatch.',
}), z.refine(value => !value.mountedHostedUiAction || value.caller.kind === 'plugin' && value.surface === 'ui', {
  message: 'Hosted UI confirmation scope belongs to a UI plugin invocation.',
}), z.refine(value => !value.reviewedParent || value.caller.kind === 'host', {
  message: 'A reviewed parent belongs to a host invocation.',
}), z.refine(value => !value.presentUserConfirmation
  || value.caller.kind === 'host' && isPresentUserHostInvocation({ surface: value.surface,
    authority: value.authority, actionCaller: { kind: 'host' } })
  || isPluginActionInvokeConfirmationV1({ surface: value.surface, authority: value.authority,
    actionCaller: value.caller, presentUserConfirmation: value.presentUserConfirmation }), {
  message: 'An in-flow confirmation belongs to a present-person host or Plugin action.invoke.',
})));
export type ExternalActionRequesterInvocationV1 = z.infer<typeof ExternalActionRequesterInvocationV1Schema>;

/** Project process-local descriptors onto the incumbent private caller contract. */
export function projectExternalActionRequesterCallerV1(caller: ActionExecutorContext['actionCaller']): unknown {
  const projected = z.union(ExternalActionRequesterInvocationV1Schema.shape.caller.def.options.map(option =>
    z.object(option.shape))).safeParse(caller);
  return projected.success ? projected.data : caller;
}

/** Project process-local context without inventing a Session or admitting a review. */
export function projectExternalActionRequesterInvocationContextV1(
  context: ActionExecutorContext,
  retained: Readonly<Pick<ExternalActionRequesterInvocationV1, 'actionRequestAttributionV1' | 'reviewedParent' | 'presentUserSessionSend' | 'mountedHostedUiAction' | 'sessionListAccess'>
    & Pick<ActionExecutorContext, 'presentUserConfirmation'>> = {},
): ExternalActionRequesterInvocationV1 | null {
  const workspaceWrites = context.workspaceWrites === 'deny' || context.agentStartWorkspaceWrites === 'deny'
    ? 'deny' : context.workspaceWrites ?? context.agentStartWorkspaceWrites;
  const parsed = ExternalActionRequesterInvocationV1Schema.safeParse({
    caller: projectExternalActionRequesterCallerV1(context.actionCaller), surface: context.surface, authority: context.authority,
    ...(context.callerPermissionMode !== undefined ? { callerPermissionMode: typeof context.callerPermissionMode === 'string'
      ? parseAgentPermissionIntentV1Alias(context.callerPermissionMode) ?? context.callerPermissionMode : context.callerPermissionMode } : {}),
    ...(context.callerInputConstraints !== undefined ? { callerInputConstraints: context.callerInputConstraints } : {}),
    ...(workspaceWrites !== undefined ? { workspaceWrites } : {}),
    ...(context.defaultSessionId != null ? { defaultSessionId: context.defaultSessionId } : {}),
    ...(context.sessionCreationDefaults ? { sessionCreationDefaults: context.sessionCreationDefaults } : {}),
    ...(context.admittedPresetSecretBindingsV1 ? { admittedPresetSecretBindingsV1: context.admittedPresetSecretBindingsV1 } : {}),
    ...(context.admittedSessionRolesV1 ? { admittedSessionRolesV1: context.admittedSessionRolesV1 } : {}),
    ...retained,
  });
  return parsed.success ? parsed.data : null;
}

type RequesterInvocationProjection = Readonly<{
  actionId: string;
  context: ActionExecutorContext;
  account: Readonly<{ accountId: string; serverId: string; serverIdentityId?: string }>;
  target: NonNullable<ActionExecutorContext['externalActionTarget']>;
  authentication?: Readonly<{ kind: 'account' | 'terminal' }>;
}>;
type RequesterPolicyProjection = Readonly<{
  requestId: string;
  input: unknown;
  settings: ActionsSettingsV1;
  /** Home version that `settings` was read at. */
  settingsVersion?: number;
  /** The receiver can't open these Settings, so the choices travel with the decision. */
  settingsWithheld?: boolean;
  projectRows?: ProjectRequestRowsV1;
  pluginData?: readonly RequestPluginDataV1[];
  invocation?: ExternalActionRequesterInvocationV1;
  /** The Ask a decide call approves, and the surface its Action was asked from. */
  approvedAsk?: NonNullable<NonNullable<ExternalActionRequesterInvocationV1['requesterPolicy']>['approvedAsk']>
    & Readonly<{ surface: NonNullable<ActionExecutorContext['surface']> }>;
}>;

/** The saved connection a Describe names, or every one when it names none. Drafts, Account reads and probes have no saved operand here. */
export function savedProviderDescribeTargetV1(args: Pick<RequesterInvocationProjection, 'actionId' | 'target'> & { input: unknown }) {
  if (args.actionId !== PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1 || args.target.kind !== 'machine') return;
  const parsed = DaemonProviderConnectionsDescribeRequestV1Schema.safeParse(args.input);
  if (!parsed.success || parsed.data.authoringPreview || parsed.data.machineId !== args.target.machineId) return;
  const { connectionId, machineId } = parsed.data;
  return { machineId, ...(connectionId ? { connectionId } : {}) };
}

// Only the admitted requester reads its catalog, after Home selected a Full installation.
export function attachSavedProviderDescribeV1(
  invocation: ExternalActionRequesterInvocationV1,
  catalog: ProviderConnectionsCatalogV1,
  target: NonNullable<ReturnType<typeof savedProviderDescribeTargetV1>>,
): ExternalActionRequesterInvocationV1 {
  const policy = invocation.requesterPolicy;
  if (policy?.actionId !== PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1) {
    throw createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_material_unavailable',
      error: 'requester_account_material_unavailable', effectAttempted: false });
  }
  return { ...invocation, requesterPolicy: { ...policy, providerDescribe: projectProviderDescribeV1(catalog, target) } };
}

/** The Session's facts travel complete or not at all: the receiver refuses a call without them. */
function projectRequesterSessionApprovalV1(context: ActionExecutorContext) {
  const { actionCaller, approvalProfileId, approvalProfile, sessionApprovalConsents } = context;
  if (actionCaller?.kind !== 'session' || approvalProfileId === undefined || approvalProfileId !== null && !approvalProfile
    || sessionApprovalConsents?.sessionId !== actionCaller.sessionId) return undefined;
  return { approvalProfileId, approvalProfileTeamOrGroupDerived: context.approvalProfileTeamOrGroupDerived === true,
    approvalProfile: approvalProfileId === null ? null : approvalProfile!,
    sessionApprovalConsents: { sessionId: sessionApprovalConsents.sessionId, rows: [...sessionApprovalConsents.rows] } };
}

/** Preserve the host's admitted caller and exact review across Account transport. */
export function projectExternalActionRequesterInvocationV1(args: RequesterInvocationProjection):
  ExternalActionRequesterInvocationV1 | null;
export function projectExternalActionRequesterInvocationV1(args: RequesterInvocationProjection & {
  requesterPolicy: RequesterPolicyProjection;
}): ExternalActionRequesterInvocationV1 | ActionExecuteFailure | null;
export function projectExternalActionRequesterInvocationV1(args: RequesterInvocationProjection & {
  requesterPolicy?: RequesterPolicyProjection;
}): ExternalActionRequesterInvocationV1 | ActionExecuteFailure | null {
  const projection = projectRequesterInvocation(args.requesterPolicy && args.context.actionCaller?.kind === 'workflowRun'
    ? { ...args, context: { ...args.context, actionCaller: { kind: 'host' } } }
    : args);
  if (!projection || !args.requesterPolicy) return projection;
  const { requestId, input, settings, settingsVersion, settingsWithheld, projectRows, pluginData, invocation = projection, approvedAsk } = args.requesterPolicy;
  const actionId = ActionIdSchema.safeParse(args.actionId);
  if (!actionId.success) return null;
  const spec = getActionSpec(actionId.data);
  const context = { ...args.context, surface: invocation.surface, authority: invocation.authority,
    actionCaller: args.context.actionCaller ?? invocation.caller, presentUserConfirmation: invocation.presentUserConfirmation };
  const effective = resolveProfiledActionsSettingsV1(settings, context.approvalProfileId, {
    actionId: actionId.data, boundProfile: context.approvalProfile,
    approvalProfileTeamOrGroupDerived: context.approvalProfileTeamOrGroupDerived, context,
  }).settings;
  const availability = resolveActionSurfaceAvailability({ actionId: actionId.data, definition: spec,
    surface: context.surface, callerSurface: context.callerSurface, placement: context.placement, settings: effective });
  if (!availability.available) return {
    ok: false, errorCode: 'action_disabled', error: 'action_disabled', details: availability, effectAttempted: false,
  };
  // The receiver cannot read these Settings, so an Action switched off since the Ask is refused here.
  const asked = approvedAsk && resolveActionSurfaceAvailability({ actionId: approvedAsk.actionId, surface: approvedAsk.surface, settings });
  if (asked?.reason === 'disabled_by_settings') return {
    ok: false, errorCode: 'action_disabled', error: 'action_disabled', details: asked, effectAttempted: false,
  };
  const approval = resolveActionApprovalRouting({ actionId: actionId.data, spec, input, context, settings });
  const sessionApproval = projectRequesterSessionApprovalV1(context);
  return { ...invocation, requesterPolicy: { actionId: actionId.data, requestId,
    ...(sessionApproval ? { sessionApproval } : {}),
    ...(approvedAsk ? { approvedAsk: { artifactId: approvedAsk.artifactId, actionId: approvedAsk.actionId } } : {}),
    approvalRequired: approval.required || approval.uiConfirmationRequired === true,
    ...(settingsWithheld && settingsVersion !== undefined ? { actionChoices: projectRequesterActionChoicesV1(settings, settingsVersion) } : {}),
    ...(projectRows ? { projectRows } : {}), ...(pluginData?.length ? { pluginData: [...pluginData] } : {}) } };
}

function projectRequesterInvocation(args: RequesterInvocationProjection): ExternalActionRequesterInvocationV1 | null {
  const childReview = readHostReviewedChildPresentUserApprovalV1(args.context, args.actionId);
  const review = childReview ?? args.context.presentUserApproval;
  if (review?.actionId === args.actionId && review.decidingAccountId !== undefined
    && review.decidingAccountId !== args.account.accountId) return null;
  // A plugin child keeps its caller identity. The host's local parent review has no meaning in that requester envelope.
  const reviewedParent = args.context.actionCaller?.kind === 'host' ? readHostReviewedParentV1(args.context) : null;
  const confirmation = !childReview && args.context.presentUserConfirmation?.inputDigest !== undefined
    ? args.context.presentUserConfirmation
    : review?.actionId === args.actionId ? {
      actionId: review.actionId, inputDigest: review.inputDigest, requestId: review.requestId,
      ...(review.reviewDigest ? { reviewDigest: review.reviewDigest } : {}),
      accountId: args.account.accountId, serverId: args.context.serverIdentityId ?? args.account.serverId,
      target: args.target,
    } : undefined;
  const provenance = !args.context.externalActionCredential
    ? projectExternalActionRequesterInvocationContextV1(args.context, {
      ...(args.context.actionRequestAttributionV1 ? { actionRequestAttributionV1: args.context.actionRequestAttributionV1 } : {}),
      ...(confirmation ? { presentUserConfirmation: confirmation } : {}),
      ...(reviewedParent ? { reviewedParent } : {}),
      ...(args.actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && args.context.presentUserSessionSend
        ? { presentUserSessionSend: args.context.presentUserSessionSend } : {}),
      ...(args.actionId === ACTION_INVOKE_ACTION_ID_V1 && args.context.mountedHostedUiAction
        && (args.authentication?.kind ?? 'account') === 'account' ? { mountedHostedUiAction: true } : {}),
      ...(args.actionId === ACTION_INVOKE_ACTION_ID_V1 && args.context.sessionListAccess && args.context.sessionListAccess !== 'mounted_ui'
        ? { sessionListAccess: args.context.sessionListAccess } : {}),
    }) : null;
  if (!provenance) return null;
  const attribution = admitExternalActionRequesterInvocationAttributionV1(provenance, {
    accountId: args.account.accountId, serverIdentityId: args.account.serverIdentityId ?? args.account.serverId,
    authentication: args.authentication ?? { kind: 'account' },
  });
  return attribution.ok ? provenance : null;
}

/** An Account's private host invocation can retain its own cause, never name another person. */
export function admitExternalActionRequesterInvocationAttributionV1(
  invocation: ExternalActionRequesterInvocationV1 | undefined,
  principal: Readonly<{ accountId: string; serverIdentityId: string; authentication?: Readonly<{ kind: 'account' | 'terminal' }>;
    sessionActionOrigin?: unknown; workflowActionOrigin?: unknown }> | undefined,
  caller: Readonly<{ kind: string }> | undefined = invocation?.caller,
): Readonly<{ ok: true; actionRequestAttributionV1?: ActionRequestAttributionV1 }> | Readonly<{ ok: false }> {
  const cause = invocation?.actionRequestAttributionV1;
  if (!cause) return { ok: true };
  if (!principal || readExternalActionBindingAuthority(principal) !== 'present_user'
    || caller?.kind !== 'host' || cause.requester && (cause.requester.accountId !== principal.accountId
      || cause.requester.serverId !== principal.serverIdentityId)) return { ok: false };
  return { ok: true, actionRequestAttributionV1: materializeActionRequestAttributionV1(cause) };
}
const installationContextRootShape = () => ({
  v: z.literal(1), authorization: z.pipe(ExternalActionExecutionAuthorizationV1Schema, z.transform(value => ({
    v: value.v, token: value.token, binding: value.binding,
  }))),
});
export const WorkflowRunBirthV1Schema = lazyZodSchema(() => z.strictObject({
  /** The Run key sealed to the guest's own Account; the Home stores it with the Run. */
  dataEncryptionKey: z.string().check(z.refine(value => readEncryptedDataKeyEnvelopeV1Base64Tag(value) === ENCRYPTED_DATA_KEY_SELF_TAG)),
  runDataKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)),
  /** The guest's start limits, read on their own device; the other computer can't open their Settings. */
  launchFacts: WorkflowMaterializationLaunchFactsSchema,
  signIns: z.optional(WorkflowRunSignInsV1Schema.check(z.refine(signIns =>
    signIns.startEnvironments === undefined || typeof signIns.startEnvironments === 'string'))),
  /** Presets selected by this start's steps, opened on the requester's device. */
  launchProfiles: z.optional(z.array(RestrictedStartLaunchProfileV1Schema)),
  /** Only the existing Discussion this composed Review uses. */
  reviewKey: z.optional(ReviewRunKeyV1Schema),
  startChoicesReceipt: z.optional(z.string().check(z.base64())),
  /** The Roles its steps name; the other computer can't open this Account. */
  roles: z.optional(RequesterRolesV1Schema),
  /** The guest's own rules before and after a Session starts. Their conditions are sealed for the guest's devices only. */
  sessionStartRules: z.optional(z.array(OpenedActionTriggerV1Schema)),
  /** Keys of the guest's own Sessions that this start names and that run on this same computer. */
  namedSessions: z.optional(z.array(z.strictObject({ sessionId: z.string().check(z.minLength(1)),
    dataKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)) }))),
  /** What this Run's questions to the guest are sealed with. The Run's Team never gets it, and it opens no other Run's questions. */
  questionKey: z.optional(z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32))),
}));
export type WorkflowRunBirthV1 = Readonly<z.infer<typeof WorkflowRunBirthV1Schema>>;

export function readWorkflowRunLaunchProfileV1(birth: WorkflowRunBirthV1 | undefined, profileId: string) {
  return birth?.launchProfiles?.find(profile => profile.id === profileId) ?? null;
}

const WorkflowReplaySourceKeyV1Schema = lazyZodSchema(() => z.strictObject({
  runId: WorkflowRunIdV1Schema,
  runDataKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)),
}));
export type WorkflowReplaySourceKeyV1 = Readonly<z.infer<typeof WorkflowReplaySourceKeyV1Schema>>;

const RestrictedReviewBirthV1Schema = lazyZodSchema(() => z.strictObject({
  dataEncryptionKey: z.string().check(z.refine(value => readEncryptedDataKeyEnvelopeV1Base64Tag(value) === ENCRYPTED_DATA_KEY_SELF_TAG)),
  reviewDataKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)),
}));
/** One Discussion's key for the Review that runs on the other computer; it counts for this Discussion only. */
export const ReviewRunKeyV1Schema = lazyZodSchema(() => z.strictObject({
  discussionId: z.string().check(z.minLength(1)), ...RestrictedReviewBirthV1Schema.shape,
}));
export type ReviewRunKeyV1 = Readonly<z.infer<typeof ReviewRunKeyV1Schema>>;

/** The value a person sends for one requested secret. It names no request: the signed decision it travels with does. */
const RequestedSecretAnswerV1Schema = lazyZodSchema(() => z.strictObject({ value: z.string().check(z.minLength(1)) }));
export type RequestedSecretAnswerV1 = Readonly<z.infer<typeof RequestedSecretAnswerV1Schema>>;

/** One Sync link's rows travel only for an encrypted person whose link runs on another person's computer. */
function admitsWorkspaceSyncRowsV1({ authorization: { binding }, workspaceSyncRows }: Readonly<{
  authorization: Pick<ExternalActionExecutionAuthorizationV1, 'binding'>; workspaceSyncRows?: WorkspaceSyncRequestRowsV1 | undefined;
}>): boolean {
  return !workspaceSyncRows || readsWorkspaceSyncRequestRowsV1(binding.actionId)
    && binding.accountEncryptionMode === 'e2ee' && binding.accountId !== binding.custodianAccountId;
}
const RequesterAccountContextPlaintextV1Schema = lazyZodSchema(() => z.strictObject({
  ...installationContextRootShape(),
  purpose: RequesterAccountContextPurposeV1Schema, credentials: SessionRequesterBootstrapCredentialsV1Schema,
  invocation: z.optional(ExternalActionRequesterInvocationV1Schema),
  accountKeyProof: z.optional(RequesterAccountKeyProofV1Schema),
  workflowRunBirth: z.optional(WorkflowRunBirthV1Schema),
  /** The owner's device opens this one source Run for the signed rerun. Custody keeps only the new Run's birth. */
  workflowReplaySourceKey: z.optional(WorkflowReplaySourceKeyV1Schema),
  /** Only this start reads them; the accepted Run then holds its own copy. */
  workflowRunSources: z.optional(z.array(WorkflowRunSavedSourceV1Schema)),
  /** The accounts an encrypted guest's device lends one background Run, and their default for its Agent. */
  runSignIns: z.optional(WorkflowRunSignInsV1Schema),
  reviewRunKey: z.optional(ReviewRunKeyV1Schema),
  /** The one Sync link this Action is about, opened by an encrypted guest's own device. */
  workspaceSyncRows: z.optional(WorkspaceSyncRequestRowsV1Schema),
  /** Never an Action input: whoever records or answers with the decision doesn't have it. */
  secretAnswer: z.optional(RequestedSecretAnswerV1Schema),
}).check(z.refine(({ authorization }) => !readRestrictedRequesterAccountRefusalV1(authorization.binding, 'account_credentials'),
  { message: 'This Action binding cannot carry requester Account credentials' }),
z.refine(({ authorization, purpose, workflowRunBirth }) =>
  carriesWorkflowRunBirthV1(authorization.binding, purpose.kind) === (workflowRunBirth !== undefined)),
z.refine(({ workflowRunSources, workflowRunBirth }) => !workflowRunSources || workflowRunBirth !== undefined),
z.refine(({ authorization: { binding }, workflowReplaySourceKey, workflowRunBirth }) => !workflowReplaySourceKey
  || workflowRunBirth !== undefined && binding.workflowRequesterConfirmation !== undefined
    && binding.accountId !== binding.custodianAccountId
    && workflowReplaySourceKey.runId !== binding.workflowRequesterConfirmation.runId),
z.refine(({ authorization, purpose, runSignIns, reviewRunKey }) =>
  !runSignIns && !reviewRunKey || purpose.kind === 'external_action' && startsEncryptedForeignRunV1(authorization.binding)),
z.refine(admitsWorkspaceSyncRowsV1),
z.refine(({ authorization: { binding }, purpose, secretAnswer }) => !secretAnswer || purpose.kind === 'external_action'
  && binding.actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1 && binding.accountId !== binding.custodianAccountId),
z.refine(({ credentials, workflowRunBirth }) => !workflowRunBirth || credentials.accountXWingPublicKey !== undefined)));
const invocationTransportBindingShape = () => ({
  serverIdentityId: z.string(), accountId: z.string(), machineId: z.string(), installationId: z.string(),
  requestId: z.string(), requestEnvelopeDigest: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)),
});
const ExternalActionInvocationTransportKeyV1Schema = lazyZodSchema(() => {
  const key = z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32));
  return z.discriminatedUnion('kind', [
    z.strictObject({
      v: z.literal(1), kind: z.literal('external_action_invocation_key'),
      binding: z.strictObject({ ...invocationTransportBindingShape(), workflowRunId: z.optional(z.string()) }),
      transportKey: key,
    }),
    z.strictObject({
      v: z.literal(1), kind: z.literal('external_action_token_session_invocation_key'),
      binding: z.strictObject({ ...invocationTransportBindingShape(),
        credentialId: z.string(), actionId: z.string(), sessionId: z.string(),
      }),
      transportKey: key, sessionDataKey: z.optional(key),
    }),
  ]);
});
const RestrictedSessionBirthV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: asProtocolZod<string, string>(SessionIdSchema),
  ownerMetadata: SessionOwnerMetadataEnvelopeV1Schema.check(z.refine(value => value.t === 'encrypted')),
  dataEncryptionKey: z.string().check(z.refine(value => readEncryptedDataKeyEnvelopeV1Base64Tag(value) === ENCRYPTED_DATA_KEY_SELF_TAG)),
  sessionDataKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)),
  /** The person's sign-in for a computer with Full access. It opens nothing: no Account key ever travels here. */
  credentials: z.optional(SessionRequesterBootstrapCredentialsV1Schema),
}));
export type RestrictedSessionBirthV1 = Readonly<z.infer<typeof RestrictedSessionBirthV1Schema>>;

export type RestrictedReviewBirthV1 = Readonly<z.infer<typeof RestrictedReviewBirthV1Schema>>;

const ManagedControllerCodecPlaintextV1Schema = lazyZodSchema(() => z.strictObject({
  ...installationContextRootShape(), purpose: z.strictObject({ kind: z.literal('managed_controller_codec') }),
  codec: z.strictObject({ machineKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)) }),
  invocation: z.optional(ExternalActionRequesterInvocationV1Schema),
  machineSetupAppBlockIds: z.optional(z.array(z.string().check(z.minLength(1))).check(z.minLength(1))),
  telemetryEnvironmentContentKey: z.optional(z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32))),
  restrictedSessionBirth: z.optional(RestrictedSessionBirthV1Schema),
  restrictedReviewBirth: z.optional(RestrictedReviewBirthV1Schema),
  startValues: z.optional(RestrictedSessionStartValuesV1Schema),
  workspaceSyncRows: z.optional(WorkspaceSyncRequestRowsV1Schema),
}).check(z.refine(admitsWorkspaceSyncRowsV1), z.refine(({ authorization, restrictedReviewBirth }) =>
  (authorization.binding.restrictedReviewStartCodec === true) === (restrictedReviewBirth !== undefined)),
z.refine(({ authorization, restrictedSessionBirth }) =>
  (authorization.binding.restrictedSessionSpawnCodec === true) === (restrictedSessionBirth !== undefined)),
z.refine(({ authorization, restrictedSessionBirth }) => !restrictedSessionBirth
  || (authorization.binding.sealsRequesterSignIn === true) === (restrictedSessionBirth.credentials !== undefined)),
z.refine(({ restrictedSessionBirth, startValues }) => startValues === undefined || restrictedSessionBirth !== undefined
  && (startValues.roles === undefined || restrictedSessionBirth.credentials !== undefined
    // Without that person's sign-in, at most the one Role the Session starts with.
    || listRequesterRoleIdsV1(startValues.roles).length <= 1)),
z.refine(({ authorization, telemetryEnvironmentContentKey }) => telemetryEnvironmentContentKey === undefined
  || isTelemetryCollectorKeyPinRequiredV1(authorization.binding) && readTelemetryEnvironmentContentV1(authorization.binding) !== undefined),
z.refine(plaintext => plaintext.machineSetupAppBlockIds === undefined
  || (plaintext.authorization.binding.actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
    && plaintext.authorization.binding.workflowActionOrigin !== undefined))));
const ManagedCreationCodecPlaintextV1Schema = lazyZodSchema(() => z.strictObject({
  ...installationContextRootShape(),
  invocation: z.optional(ExternalActionRequesterInvocationV1Schema),
  /** Existing parent facts; meaningful only after the source-signed domain continuation is admitted. */
  reviewedParent: z.optional(HostReviewedParentV1Schema),
  sessionCreationTag: z.optional(SessionCreationTagV1Schema),
  purpose: z.strictObject({ kind: z.literal('managed_creation_codec'),
    actionId: z.enum(MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1),
    continuation: ExternalActionManagedContinuationV1Schema,
    recipient: z.strictObject({ machineId: z.string().check(z.minLength(1)), installationId: z.string().check(z.minLength(1)) }),
    requestEnvelopeDigest: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)),
  }),
  codec: z.optional(z.strictObject({ machineKey: z.string().check(z.base64(), z.refine(value => decodeBase64(value).length === 32)) })),
}));
const RetainedCheckoutTeardownDataV1Schema = lazyZodSchema(() => z.strictObject({
  project: QualifiedProjectTrustProjectV1Schema,
  organization: z.nullable(z.strictObject({ key: ProjectAccountOrganizationKeyV1Schema, value: ProjectAccountOrganizationV1Schema })),
  acceptedSetup: z.strictObject({ ...ProjectSetupContentV1Schema.shape, kind: z.literal('ready') }),
  trust: z.nullable(z.strictObject({ reviewedEffectDigest: z.string().check(z.minLength(1)) })),
  selectedEnvironment: z.record(z.string(), z.string()),
}));
export type RetainedCheckoutTeardownDataV1 = z.infer<typeof RetainedCheckoutTeardownDataV1Schema>;

const RetainedCheckoutTeardownPlaintextV1Schema = lazyZodSchema(() => z.strictObject({
  ...installationContextRootShape(),
  purpose: z.strictObject({ kind: z.literal('retained_checkout_teardown'),
    recipient: z.strictObject({ machineId: z.string().check(z.minLength(1)), installationId: z.string().check(z.minLength(1)) }),
    requestDigest: z.string().check(z.regex(/^[A-Za-z0-9_-]{43}$/u)),
  }),
  data: z.nullable(RetainedCheckoutTeardownDataV1Schema),
}));
const InstallationContextPlaintextV1Schema = lazyZodSchema(() => z.union([
  RequesterAccountContextPlaintextV1Schema, ManagedControllerCodecPlaintextV1Schema, ManagedCreationCodecPlaintextV1Schema,
  RetainedCheckoutTeardownPlaintextV1Schema,
]));

/** The recipient's keys are for the sender alone; the receiver gets the authorization without them. */
function parseSentAuthorization(value: ExternalActionExecutionAuthorizationV1): ExternalActionExecutionAuthorizationV1 {
  const { installationRecipient: _recipient, ...authorization } = ExternalActionExecutionAuthorizationV1Schema.parse(value);
  return authorization;
}

type RetainedCheckoutTeardownRoute = Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  routing: WorkspaceSyncSourceWriterTargetRoutingV1;
  request: WorkspaceSyncCommittedCopyTargetV1;
  machineId: string;
  installationId: string;
}>;

function retainedCheckoutTeardownPurpose(input: RetainedCheckoutTeardownRoute) {
  const routing = WorkspaceSyncSourceWriterTargetRoutingV1Schema.parse(input.routing);
  const request = WorkspaceSyncCommittedCopyTargetV1Schema.parse(input.request);
  if (routing.target.phase !== 'remove' || routing.target.targetMachineId !== input.machineId
    || !doesWorkspaceSyncCopyRetirementRequestMatchV1(input.authorization, routing, request)) return null;
  return { kind: 'retained_checkout_teardown' as const, recipient: { machineId: input.machineId, installationId: input.installationId },
    requestDigest: computeCanonicalDomainSeparatedDigest('happier-retained-checkout-teardown-v1', [
      createCanonicalJsonSigningInput(routing), createCanonicalJsonSigningInput(request),
    ]) };
}

/** The signed SOURCE RPC authenticates the exact operation; this box grants only its selected Project data. */
export function sealRetainedCheckoutTeardownV1(input: RetainedCheckoutTeardownRoute & InstallationRecipientV1 & Readonly<{
  data: RetainedCheckoutTeardownDataV1 | null;
  executorKeyPin?: InstallationKeyPinV1 | null;
  randomBytes(length: number): Uint8Array;
}>): ExternalActionExecutionAuthorizationV1 {
  const authorization = parseSentAuthorization(input.authorization);
  const purpose = retainedCheckoutTeardownPurpose({ ...input, authorization });
  if (!purpose) throw new Error('retained_checkout_teardown_root_mismatch');
  const plaintext = RetainedCheckoutTeardownPlaintextV1Schema.parse({ v: 1,
    authorization: { v: authorization.v, token: authorization.token, binding: authorization.binding },
    purpose, data: input.data });
  return { ...authorization, requesterAccountContext: sealInstallationContext({ ...input, plaintext,
    context: authorizationBoxContextV1(authorization), accountEncryptionMode: authorization.binding.accountEncryptionMode }) };
}

/** Call only after admitting the SOURCE signature and exact writer target route. */
export function openRetainedCheckoutTeardownV1(input: RetainedCheckoutTeardownRoute & Readonly<{
  installationXWing: InstallationXWingOpenerV1;
}>): Readonly<{ data: RetainedCheckoutTeardownDataV1 | null }> | null {
  try {
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse(input.authorization);
    const sealed = authorization.requesterAccountContext;
    const purpose = retainedCheckoutTeardownPurpose({ ...input, authorization });
    if (!sealed || sealed.installationId !== input.installationId || !purpose) return null;
    const plaintext = openInstallationSealedContext(sealed, authorizationBoxContextV1(authorization), input.installationXWing);
    if (!plaintext || !('data' in plaintext)
      || createCanonicalJsonSigningInput(plaintext.authorization) !== createCanonicalJsonSigningInput({
        v: authorization.v, token: authorization.token, binding: authorization.binding,
      }) || createCanonicalJsonSigningInput(plaintext.purpose) !== createCanonicalJsonSigningInput(purpose)) return null;
    const { data } = plaintext;
    if (data && (data.project.serverId !== authorization.binding.serverIdentityId
      || data.organization && (data.organization.key.serverId !== data.project.serverId
        || data.organization.key.projectKey !== data.project.projectId))) return null;
    return { data };
  } catch { return null; }
}

/** Nested purpose discriminants select an already parsed closed context arm. */
function hasManagedCodecPurpose<Kind extends 'managed_creation_codec' | 'managed_controller_codec'>(
  value: z.infer<typeof InstallationContextPlaintextV1Schema>, kind: Kind,
): value is Extract<z.infer<typeof InstallationContextPlaintextV1Schema>, { purpose: { kind: Kind } }> {
  return value.purpose.kind === kind;
}

type SealManagedCreationActionCodecInput = Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  actionId: typeof MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1[number];
  invocation?: ExternalActionRequesterInvocationV1;
  reviewedParent?: HostReviewedParentV1;
  sessionCreationTag?: SessionCreationTagV1;
  continuation: Pick<z.infer<typeof ExternalActionManagedContinuationV1Schema>, 'managedId' | 'creationRequestId' | 'expectedIntentRevision'>;
  envelope: ExternalActionRequestEnvelope;
  recipient: z.infer<typeof ManagedEnrollmentInstallationV1Schema>;
  kem: XWingDraft11Kem;
  material?: Readonly<{ type: 'dataKey'; machineKey: Uint8Array }>;
  executorKeyPin?: InstallationKeyPinV1 | null;
  randomBytes(length: number): Uint8Array;
}>;

/** Who manages the new computer: the one that signed its creation, or nobody when the Home makes a preset's computer itself. */
export function readManagedCreationControllerV1(root: ExternalActionExecutionAuthorizationV1['binding']) {
  return isSessionPresetMadeByHomeV1(root.sessionPresetAcquisition) ? undefined
    : { machineId: root.machineId, installationId: root.installationId };
}

/** One value for the sender, the Home and the new computer. */
export function projectManagedCreationContinuationV1(root: ExternalActionExecutionAuthorizationV1['binding'],
  continuation: SealManagedCreationActionCodecInput['continuation']): z.infer<typeof ExternalActionManagedContinuationV1Schema> {
  const controller = readManagedCreationControllerV1(root);
  return { managedId: continuation.managedId, creationRequestId: continuation.creationRequestId,
    expectedIntentRevision: continuation.expectedIntentRevision, ...(controller ? { controller } : {}),
    acquireRequestEnvelopeDigest: root.requestEnvelopeDigest };
}

/** The existing source signature, not recipient encryption, authenticates this continuation. */
export function sealManagedCreationActionCodecV1(input: SealManagedCreationActionCodecInput & Readonly<{ envelope: ExternalActionRequestEnvelopeV2 }>): ExternalActionRequestEnvelopeV2;
export function sealManagedCreationActionCodecV1(input: SealManagedCreationActionCodecInput): ExternalActionRequestEnvelope;
export function sealManagedCreationActionCodecV1(input: SealManagedCreationActionCodecInput): ExternalActionRequestEnvelope {
  const authorization = parseSentAuthorization(input.authorization);
  const root = authorization.binding;
  const recipient = ManagedEnrollmentInstallationV1Schema.parse(input.recipient);
  const envelope = ExternalActionRequestEnvelopeSchema.parse(input.envelope);
  const needsCodecMaterial = root.accountEncryptionMode === 'e2ee' && root.accountId !== root.custodianAccountId;
  const continuesSession = root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && input.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
  if (!isManagedCreationCodecParent(root, input.actionId) || envelope.managedCreationCodec
    || envelope.target?.kind !== 'machine' || envelope.target.machineId !== recipient.machineId
    || envelope.requestId !== root.requestId
    || (root.actionId === 'machines.managed.acquire' || root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1)
      && input.continuation.creationRequestId !== root.requestId
    || continuesSession !== (input.sessionCreationTag !== undefined)
    || !root.accountEncryptionMode || !isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: root.accountEncryptionMode, envelopeVersion: envelope.v })
    || needsCodecMaterial && !input.material)
    throw new Error('managed_creation_codec_root_mismatch');
  const plaintext = ManagedCreationCodecPlaintextV1Schema.parse({ v: 1, authorization,
    ...(input.invocation ? { invocation: input.invocation } : {}),
    ...(input.reviewedParent ? { reviewedParent: input.reviewedParent } : {}),
    ...(input.sessionCreationTag ? { sessionCreationTag: input.sessionCreationTag } : {}),
    purpose: { kind: 'managed_creation_codec', actionId: input.actionId,
      continuation: projectManagedCreationContinuationV1(root, input.continuation),
      recipient: { machineId: recipient.machineId, installationId: recipient.installationId },
      requestEnvelopeDigest: computeExternalActionRequestEnvelopeDigestV1(envelope) },
    ...(needsCodecMaterial ? { codec: { machineKey: encodeBase64(input.material!.machineKey) } } : {}) });
  return { ...envelope, managedCreationCodec: sealInstallationContext({ plaintext, installationId: recipient.installationId,
    context: managedCreationBoxContextV1(plaintext.purpose),
    installationPublicKey: decodeBase64(recipient.installationPublicKey, 'base64url'),
    installationXWing: { publicKey: decodeBase64(recipient.installationXWingPublicKey, 'base64url'), kem: input.kem },
    installationXWingKeySignature: recipient.installationXWingKeySignature, randomBytes: input.randomBytes,
    machineId: recipient.machineId, accountEncryptionMode: root.accountEncryptionMode, executorKeyPin: input.executorKeyPin }) };
}

function isManagedCreationCodecParent(root: ExternalActionExecutionAuthorizationV1['binding'], actionId: string) {
  return 'authentication' in root && (root.accountEncryptionMode === 'plain' || root.accountEncryptionMode === 'e2ee')
    && root.target.kind === 'machine' && root.target.machineId === root.machineId
    && (root.actionId !== SESSION_SPAWN_NEW_ACTION_ID_V1 || root.sessionPresetAcquisition?.admission !== undefined)
    && isManagedCreationContinuationRootV1(root.actionId, actionId);
}

/** Called only after Home verifies the child root; no Account credentials are recovered. */
type OpenManagedCreationActionCodecInput = Readonly<{
  authorization: unknown; envelope: ExternalActionRequestEnvelope;
  machineId: string; installationId: string; serverIdentityId: string; installationXWing: InstallationXWingOpenerV1;
}>;
export function openManagedCreationActionCodecV1(input: OpenManagedCreationActionCodecInput & Readonly<{ includeInvocation: true }>):
  Readonly<{ material: ManagedControllerCodecMaterial | null; invocation?: ExternalActionRequesterInvocationV1;
    reviewedParent?: HostReviewedParentV1; sessionCreationTag?: SessionCreationTagV1 }> | null;
export function openManagedCreationActionCodecV1(input: OpenManagedCreationActionCodecInput): ManagedControllerCodecMaterial | null;
export function openManagedCreationActionCodecV1(input: OpenManagedCreationActionCodecInput & Readonly<{ includeInvocation?: boolean }>) {
  try {
    const authorization = ExternalActionExecutionAuthorizationV1Schema.parse(input.authorization);
    const root = authorization.binding;
    const envelope = ExternalActionRequestEnvelopeSchema.parse(input.envelope);
    const sealed = envelope.managedCreationCodec;
    if (!sealed || !root.managedContinuation || !('authentication' in root) || root.accountId !== root.custodianAccountId
      || !root.accountEncryptionMode || !isExternalActionRequestVersionAllowedForAccountModeV1({ accountEncryptionMode: root.accountEncryptionMode, envelopeVersion: envelope.v })
      || root.serverIdentityId !== input.serverIdentityId
      || root.machineId !== input.machineId || root.installationId !== input.installationId
      || root.target.kind !== 'machine' || root.target.machineId !== input.machineId
      || envelope.target?.kind !== 'machine' || envelope.target.machineId !== input.machineId
      || envelope.requestId !== root.requestId || sealed.installationId !== input.installationId
      || root.requestEnvelopeDigest !== computeExternalActionRequestEnvelopeDigestV1(envelope)) return null;
    // The final Home-signed digest includes the box. Its internal base digest
    // commits all other envelope bytes, avoiding a circular digest definition.
    const { managedCreationCodec: _codec, ...baseEnvelope } = envelope;
    const requestEnvelopeDigest = computeExternalActionRequestEnvelopeDigestV1(baseEnvelope);
    const plaintext = openInstallationSealedContext(sealed, managedCreationBoxContextV1({ requestEnvelopeDigest,
      recipient: { machineId: input.machineId, installationId: input.installationId } }), input.installationXWing);
    if (!plaintext || !hasManagedCodecPurpose(plaintext, 'managed_creation_codec')) return null;
    const parent = plaintext.authorization.binding;
    const continuesSession = parent.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && root.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
    if (!isManagedCreationCodecParent(parent, root.actionId) || parent.serverIdentityId !== root.serverIdentityId
      || parent.accountId !== root.accountId || !('authentication' in parent)
      || createCanonicalJsonSigningInput(parent.authentication) !== createCanonicalJsonSigningInput(root.authentication)
      || parent.requestId !== root.requestId || plaintext.purpose.actionId !== root.actionId
      || plaintext.purpose.recipient.machineId !== input.machineId || plaintext.purpose.recipient.installationId !== input.installationId
      || createCanonicalJsonSigningInput(plaintext.purpose.continuation)
        !== createCanonicalJsonSigningInput(projectManagedCreationContinuationV1(parent, root.managedContinuation))
      || createCanonicalJsonSigningInput(plaintext.purpose.continuation) !== createCanonicalJsonSigningInput(root.managedContinuation)
      || plaintext.reviewedParent && plaintext.reviewedParent.actionId !== parent.actionId
      || continuesSession !== (plaintext.sessionCreationTag !== undefined)
      || continuesSession && root.managedContinuation.creationRequestId !== parent.requestId
      || plaintext.purpose.requestEnvelopeDigest !== requestEnvelopeDigest) return null;
    if (parent.actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
      if (parent.target.kind !== 'machine' || !parent.target.project) return null;
      // Setup and enrollment children are Machine-scoped; the canonical
      // continuation declaration above already admitted their exact Action.
      // The continued Run alone retains the original signed Project binding.
      if (root.actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
        const { workspaceRefId: _previousWorkspace, ...project } = parent.target.project;
        if (!externalActionTargetsEqualV1(root.target, envelope.target)) return null;
        if (readManagedWorkflowProjectFilesPlacementV1(root)) {
          // Home already matched the captured source to the retained request. Unless
          // it was captured after signing, the original binding states it too.
          const guestPlacement = root.target.kind === 'machine' ? root.target.project?.sessionPlacement : undefined;
          if (project.sessionPlacement?.kind === 'preset' && (project.sessionPlacement.projectFilesSource
            || guestPlacement?.kind === 'preset' && !guestPlacement.projectFilesSource)
            && !sameStrictJsonValue(root.target.project, projectManagedWorkflowGuestProjectV1(project,
              root.serverIdentityId, input.machineId))) return null;
        } else if (!externalActionTargetsEqualV1({ kind: 'machine', machineId: input.machineId,
          project: { ...project, machineId: input.machineId } }, root.target)) return null;
      }
    }
    const needsCodecMaterial = parent.accountEncryptionMode === 'e2ee' && parent.accountId !== parent.custodianAccountId;
    if (parent.accountEncryptionMode !== root.accountEncryptionMode || needsCodecMaterial !== Boolean(plaintext.codec)) return null;
    const material: ManagedControllerCodecMaterial | null = plaintext.codec
      ? { type: 'dataKey', machineKey: decodeBase64(plaintext.codec.machineKey) } : null;
    return input.includeInvocation ? { material,
      ...('reviewedParent' in plaintext && plaintext.reviewedParent ? { reviewedParent: plaintext.reviewedParent } : {}),
      ...(plaintext.sessionCreationTag ? { sessionCreationTag: plaintext.sessionCreationTag } : {}),
      ...('invocation' in plaintext && plaintext.invocation ? { invocation: plaintext.invocation } : {}) } : material;
  } catch { return null; }
}

function openInstallationSealedContext(sealed: z.infer<typeof SessionRequesterInstallationSealedBootstrapV1Schema>, context: Uint8Array,
  installationXWing: InstallationXWingOpenerV1) {
  const plaintext = InstallationContextPlaintextV1Schema.safeParse(openInstallationSealedValue(sealed, context, installationXWing));
  return plaintext.success ? plaintext.data : null;
}

function openInstallationSealedValue(sealed: z.infer<typeof SessionRequesterInstallationSealedBootstrapV1Schema>, context: Uint8Array,
  installationXWing: InstallationXWingOpenerV1): unknown {
  const bytes = openXWingBoxV1({ envelope: decodeBase64(sealed.ciphertext, 'base64url'), ...installationXWing,
    purpose: 'requester-bootstrap', context });
  if (!bytes) return null;
  try { return JSON.parse(new TextDecoder().decode(bytes)); } finally { bytes.fill(0); }
}

/** A Home-admitted finite Setup leaf needs only its existing invocation codec. */
export function isReviewedMachineSetupCodecV1(binding: Readonly<{
  actionId: string; workflowActionOrigin?: ExternalActionExecutionAuthorizationV1['binding']['workflowActionOrigin'];
}>): boolean {
  return isMachineSetupNativeCodecActionIdV1(binding.actionId)
    && binding.workflowActionOrigin !== undefined;
}

/** On an E2EE Account the signed Full Workflow start needs that Run's key; a Plain Account has none to send. */
export function requiresWorkflowRunBirthV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return binding.fullRequesterStart === true && binding.accountEncryptionMode === 'e2ee' && binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
}

/** Only the start itself carries the Run key. A wake or RPC under it never does. */
function carriesWorkflowRunBirthV1(binding: ExternalActionExecutionAuthorizationV1['binding'], purposeKind: string): boolean {
  return purposeKind === 'external_action' && requiresWorkflowRunBirthV1(binding);
}

/** The exact signed start a box is bound to. */
function authorizationBoxContextV1(authorization: ExternalActionExecutionAuthorizationV1): Uint8Array {
  return new TextEncoder().encode(createCanonicalJsonSigningInput({
    v: authorization.v, token: authorization.token, binding: authorization.binding,
  }));
}

/** A new computer's box travels inside its request, so it is bound to the rest of that request. */
function managedCreationBoxContextV1({ recipient, requestEnvelopeDigest }: Readonly<{
  recipient: Readonly<{ machineId: string; installationId: string }>; requestEnvelopeDigest: string;
}>): Uint8Array {
  return new TextEncoder().encode(createCanonicalJsonSigningInput({ kind: 'managed_creation_codec', recipient, requestEnvelopeDigest }));
}

export function isManagedControllerCodecActionV1(binding: Readonly<{
  actionId: string;
  managedAdmission?: ExternalActionManagedAdmissionV1;
  workflowActionOrigin?: ExternalActionExecutionAuthorizationV1['binding']['workflowActionOrigin'];
}>): boolean {
  const actionId = ActionIdSchema.safeParse(binding.actionId);
  const spec = actionId.success ? getActionSpec(actionId.data) : undefined;
  return isReviewedMachineSetupCodecV1(binding)
    || spec?.originalExecution?.requesterCredentials === 'none'
    || spec?.sideEffectClass === 'read' && MACHINE_SERVICE_FRONTDOOR_ACTION_IDS.some(id => id === binding.actionId)
    || binding.actionId === 'machines.managed.acquire' || binding.actionId === 'machines.managed.inspect'
    || binding.actionId === 'machines.managed.bootstrap.retry'
    || binding.actionId === MANAGED_EXEC_ACTION_ID_V1 && binding.managedAdmission?.actionId === binding.actionId
    || isManagedCreationMutationActionIdV1(binding.actionId)
    || isManagedControlAdmissionActionIdV1(binding.actionId) && binding.managedAdmission?.actionId === binding.actionId
    || binding.actionId === 'machines.managed.credentials.install'
      && binding.managedAdmission?.actionId === binding.actionId
    || (binding.actionId === 'action.operations.list' || binding.actionId === 'action.operations.get')
      && binding.managedAdmission?.actionId === binding.actionId;
}

/** The unsigned carrier is only a candidate for preparing an invocation envelope. */
export function isDeploymentReadOnlyCarrierAdmissionV1(admission: DeploymentReadAdmissionV1 | undefined): boolean {
  return isDeploymentReadCarrierAdmissionV1(admission) && (!('access' in admission) || admission.access === 'read');
}

function isRestrictedDeploymentGuestV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return 'authentication' in binding && binding.restrictedTarget === true && binding.accountId !== binding.custodianAccountId;
}

export function isRestrictedDeploymentReadCodecV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return 'authentication' in binding && binding.restrictedTarget === true
    && isDeploymentReadOnlyCarrierAdmissionV1(binding.deploymentReadAdmission);
}

export function isRestrictedDeploymentDatabaseWriteCodecV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return isRestrictedDeploymentGuestV1(binding) && isDeploymentDatabaseStatementWriteAdmissionV1(binding.deploymentReadAdmission)
    && binding.deploymentDatabaseAccess?.summary.canWrite === true && binding.deploymentDatabaseAccess.summary.canRead;
}

/** Use the installation codec for a signed Restricted read or a guest's exact admitted Console write. */
export function isRestrictedDeploymentCarrierCodecV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return isRestrictedDeploymentReadCodecV1(binding) || isRestrictedDeploymentDatabaseWriteCodecV1(binding);
}

export function readRestrictedDeploymentDatabaseWriteRefusalV1(binding: ExternalActionExecutionAuthorizationV1['binding']) {
  const { deploymentReadAdmission, deploymentDatabaseAccess } = binding;
  if (!isRestrictedDeploymentGuestV1(binding) || !deploymentReadAdmission || !('databaseTarget' in deploymentReadAdmission)
    || deploymentReadAdmission.access !== 'write' || !deploymentDatabaseAccess) return null;
  return readAdmittedDeploymentDatabaseAccessFailureV1(deploymentReadAdmission, deploymentDatabaseAccess.summary);
}

/** Account roots and reviewed Setup leaves carry this codec; ordinary PAT roots use their own transport. */
export function isManagedControllerCodecRootV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return binding.restrictedSessionSpawnCodec === true || binding.restrictedReviewStartCodec === true || binding.telemetryCollectorCodec === true
    || binding.requesterOperationRead === true || isDelegatedPresetStartV1(binding) || isRestrictedDeploymentCarrierCodecV1(binding)
    || isManagedControllerCodecActionV1(binding)
    && ('authentication' in binding || isReviewedMachineSetupCodecV1(binding));
}

/** The authenticated routing facts that select an invocation codec at the Action receiver. */
export function usesManagedControllerExternalActionCodecV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return (binding.accountId !== binding.custodianAccountId
    // A Restricted computer opens its own person's start with this codec too. A step it starts itself was never sealed.
    || binding.restrictedSessionSpawnCodec === true && !binding.enrolledWorkflowRunStep
    || isRestrictedDeploymentReadCodecV1(binding)
    || binding.requesterOperationRead === true
    || binding.telemetryCollectorCodec === true
    || isReviewedMachineSetupCodecV1(binding))
    && isManagedControllerCodecRootV1(binding);
}

/**
 * A Machine installation key fingerprint read from E2EE content that Home cannot forge. The person's own confirmed
 * computer also names its X-Wing key; every other pin relies on the pinned key's signature over it.
 */
export type InstallationKeyPinV1 = Readonly<{ machineId: string; installationKeyFingerprint: string; installationXWingPublicKey?: string }>;

/** The installation that opens a box: both its public keys, and its own signature over the X-Wing one. */
export type InstallationRecipientV1 = Readonly<{
  installationPublicKey: Uint8Array;
  installationXWing: Readonly<{ publicKey: Uint8Array; kem: XWingDraft11Kem }>;
  installationXWingKeySignature?: string | undefined;
}>;
/** Opens a box with the X-Wing key this installation holds. */
export type InstallationXWingOpenerV1 = Readonly<{ recipient: XWingDraft11Recipient; kem: XWingDraft11Kem }>;

/** One admitted Environment's private collector pin, read from its content by the reader. */
export type TelemetryCollectorKeyPinV1 = Readonly<{
  environmentId: string;
  collector?: InstallationKeyPinV1;
  environmentContent?: Readonly<{ reference: DeploymentArtifactContentReferenceV1; contentKey: Uint8Array | null }>;
}>;
export type SavedHealthWatcherKeyPinV1 = Readonly<{ environmentId: string; watcher: DeploymentSavedHealthWatcherPinV1 }>;

/** Funnel and product comparisons are single-Environment collector reads. */
export function readTelemetryEnvironmentContentV1(binding: ExternalActionExecutionAuthorizationV1['binding']) {
  return binding.telemetryCollectorCodec === true
    ? binding.deploymentTelemetryRead?.find(fact => fact.environmentContent !== undefined) : undefined;
}

/**
 * Home delivers the collector key for an Environment read. An E2EE reader seals
 * only to the key its Environment's private content pins; plain content is
 * server-readable by contract, so a plain reader keeps the delivered key.
 */
export function isTelemetryCollectorKeyPinRequiredV1(binding: Pick<ExternalActionExecutionAuthorizationV1['binding'],
  'telemetryCollectorCodec' | 'accountEncryptionMode'>): boolean {
  return binding.telemetryCollectorCodec === true && binding.accountEncryptionMode === 'e2ee';
}

/**
 * The executor pin a reader derives from a Machine whose content it opened: undefined unless that
 * content is E2EE (plain content is server-readable, so the delivered key stays Home-vouched), null
 * when the content publishes no key.
 */
export function readExecutorKeyPinFromMachineContentV1(machine: Readonly<{ machineId: string;
  contentMode: 'plain' | 'e2ee'; installationPublicKey?: string | null }>): InstallationKeyPinV1 | null | undefined {
  if (machine.contentMode !== 'e2ee') return undefined;
  if (!machine.installationPublicKey) return null;
  return { machineId: machine.machineId,
    installationKeyFingerprint: computeMachineInstallationKeyFingerprintV1(decodeBase64(machine.installationPublicKey, 'base64url')) };
}

function refuseInstallationKey(code: typeof INSTALLATION_KEY_REFUSAL_CODES_V1[number],
  details: Readonly<Record<string, unknown>>, message?: string): never {
  const error = message ?? (details.recovery === 'restart_daemon' ? installationKeyRefusedMessage('that computer') : code);
  throw createActionExecuteFailureError({ ok: false, errorCode: code, error, effectAttempted: false, details: { ...details } });
}

function isInstallationKeyPinnedV1(pin: InstallationKeyPinV1, machineId: string, fingerprint: string): boolean {
  return pin.machineId === machineId && pin.installationKeyFingerprint === fingerprint;
}

/** The box opens with the X-Wing key, so a pinned computer must have named exactly that one. */
function assertXWingKeyNamedV1({ installationPublicKey, installationXWing, installationXWingKeySignature, ...input }: InstallationRecipientV1 & Readonly<{
  machineId: string; installationId: string; pinnedXWingPublicKey?: string | undefined;
}>): void {
  const sent = encodeBase64(installationXWing.publicKey, 'base64url');
  const details = { machineId: input.machineId, recovery: 'restart_daemon' };
  if (input.pinnedXWingPublicKey !== undefined) {
    if (input.pinnedXWingPublicKey !== sent) refuseInstallationKey('installation_key_mismatch', details);
    return;
  }
  // The Home names the Account that signs an installation binding too, so only the pinned key can vouch here.
  if (installationXWingKeySignature === undefined) refuseInstallationKey('installation_key_unbound', details);
  if (!verifyMachineInstallationXWingKeyV1({ installationId: input.installationId, installationXWingPublicKey: sent,
    signature: installationXWingKeySignature, installationPublicKey })) refuseInstallationKey('installation_key_mismatch', details);
}

function assertEnvironmentKeyPinnedV1(binding: ExternalActionExecutionAuthorizationV1['binding'], installationPublicKey: Uint8Array,
  input: Readonly<{ collectorKeyPins?: readonly TelemetryCollectorKeyPinV1[]; savedHealthWatcherPin?: SavedHealthWatcherKeyPinV1 }>): void {
  if (!isTelemetryCollectorKeyPinRequiredV1(binding)) return;
  const fingerprint = computeMachineInstallationKeyFingerprintV1(installationPublicKey);
  const admission = binding.deploymentReadAdmission;
  if (admission && 'savedHealthWatcher' in admission) {
    const { environmentId } = admission.savedHealthWatcher;
    const pin = input.savedHealthWatcherPin;
    const details = { environmentIds: [environmentId], recovery: 'retry' };
    if (!pin || pin.environmentId !== environmentId) refuseInstallationKey('installation_key_unbound', details);
    if (pin.watcher.installationId !== binding.installationId || !isInstallationKeyPinnedV1(pin.watcher, binding.machineId, fingerprint))
      refuseInstallationKey('installation_key_mismatch', details);
    return;
  }
  const environmentIds = admission && 'telemetryCollector' in admission ? admission.telemetryCollector.environmentIds : [];
  const byEnvironment = new Map(input.collectorKeyPins?.map(pin => [pin.environmentId, pin.collector]));
  const unbound = environmentIds.filter(environmentId => !byEnvironment.get(environmentId));
  if (!environmentIds.length || unbound.length)
    refuseInstallationKey('installation_key_unbound', { environmentIds: unbound, recovery: 'telemetry_setup' });
  const mismatched = environmentIds.filter(environmentId =>
    !isInstallationKeyPinnedV1(byEnvironment.get(environmentId)!, binding.machineId, fingerprint));
  if (mismatched.length) refuseInstallationKey('installation_key_mismatch', { environmentIds: mismatched, recovery: 'telemetry_setup' });
}

export function sealManagedControllerActionCodecV1(input: InstallationRecipientV1 & Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  material: Readonly<{ type: 'dataKey'; machineKey: Uint8Array }>;
  invocation?: ExternalActionRequesterInvocationV1;
  machineSetupAppBlockIds?: readonly string[];
  restrictedSessionBirth?: RestrictedSessionBirthV1;
  restrictedReviewBirth?: RestrictedReviewBirthV1;
  startValues?: RestrictedSessionStartValuesV1;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
  /** Required for an E2EE Environment collector read; see isTelemetryCollectorKeyPinRequiredV1. */
  collectorKeyPins?: readonly TelemetryCollectorKeyPinV1[];
  savedHealthWatcherPin?: SavedHealthWatcherKeyPinV1;
  executorKeyPin?: InstallationKeyPinV1 | null;
  randomBytes(length: number): Uint8Array;
}>): ExternalActionExecutionAuthorizationV1 {
  const authorization = parseSentAuthorization(input.authorization);
  const providerDescribeCodec = isForeignProviderDescribeBindingV1(authorization.binding);
  if (authorization.binding.actionId === PROVIDER_CONNECTION_DESCRIBE_ACTION_ID_V1) {
    const refusal = readRestrictedRequesterAccountRefusalV1(authorization.binding, 'account_credentials');
    if (refusal) throw createActionExecuteFailureError(refusal);
    if (!input.invocation?.requesterPolicy?.providerDescribe) {
      throw createActionExecuteFailureError({ ok: false, errorCode: 'requester_account_material_unavailable',
        error: 'requester_account_material_unavailable', effectAttempted: false });
    }
  }
  if (!(providerDescribeCodec || isManagedControllerCodecRootV1(authorization.binding))
    || authorization.binding.target.kind !== 'machine' || authorization.binding.target.machineId !== authorization.binding.machineId)
    throw new Error('managed_controller_codec_root_mismatch');
  assertEnvironmentKeyPinnedV1(authorization.binding, input.installationPublicKey, input);
  const environment = isTelemetryCollectorKeyPinRequiredV1(authorization.binding)
    ? readTelemetryEnvironmentContentV1(authorization.binding) : undefined;
  const scoped = input.collectorKeyPins?.find(pin => pin.environmentId === environment?.environmentId)?.environmentContent;
  if (environment && (!scoped || !sameStrictJsonValue(environment.environmentContent, scoped.reference)))
    throw createActionExecuteFailureError({ ok: false, errorCode: 'deployment_content_unavailable',
      error: 'deployment_content_unavailable', effectAttempted: false });
  const plaintext = ManagedControllerCodecPlaintextV1Schema.parse({ v: 1,
    authorization: { v: authorization.v, token: authorization.token, binding: authorization.binding },
    purpose: { kind: 'managed_controller_codec' }, codec: { machineKey: encodeBase64(input.material.machineKey) },
    ...(scoped?.contentKey ? { telemetryEnvironmentContentKey: encodeBase64(scoped.contentKey) } : {}),
    ...(input.machineSetupAppBlockIds ? { machineSetupAppBlockIds: input.machineSetupAppBlockIds } : {}),
    ...(input.restrictedSessionBirth ? { restrictedSessionBirth: input.restrictedSessionBirth } : {}),
    ...(input.restrictedReviewBirth ? { restrictedReviewBirth: input.restrictedReviewBirth } : {}),
    ...(input.startValues ? { startValues: input.startValues } : {}),
    ...(input.workspaceSyncRows ? { workspaceSyncRows: input.workspaceSyncRows } : {}),
    ...(input.invocation ? { invocation: input.invocation } : {}) });
  return { ...authorization, ...(providerDescribeCodec ? { providerDescribeCodec: true as const } : {}),
    requesterAccountContext: sealInstallationContext({ ...input, plaintext, context: authorizationBoxContextV1(authorization),
    pinnedByEnvironment: isTelemetryCollectorKeyPinRequiredV1(authorization.binding),
    installationId: authorization.binding.installationId, machineId: authorization.binding.machineId,
    accountEncryptionMode: authorization.binding.accountEncryptionMode }) };
}

/**
 * Refuses a Home-delivered key that differs from the executor pin the sealer read from that Machine's own
 * E2EE content (null: the content publishes no key). An undefined pin means the sealer cannot open that
 * content, so the delivered key stays Home-vouched.
 */
export function assertExecutorKeyPinnedV1(input: Readonly<{
  machineId: string; installationPublicKey: Uint8Array; executorKeyPin?: InstallationKeyPinV1 | null | undefined;
}>): void {
  if (input.executorKeyPin === undefined) return;
  const details = { machineId: input.machineId, recovery: 'restart_daemon' };
  if (input.executorKeyPin === null) refuseInstallationKey('installation_key_unbound', details);
  if (!isInstallationKeyPinnedV1(input.executorKeyPin, input.machineId,
    computeMachineInstallationKeyFingerprintV1(input.installationPublicKey))) refuseInstallationKey('installation_key_mismatch', details);
}

/** The one installation sealer for an Action. Plain Accounts are server-readable by contract, so their key is not pinned. */
function sealInstallationContext(input: InstallationRecipientV1 & Readonly<{
  plaintext: z.infer<typeof InstallationContextPlaintextV1Schema> | z.infer<typeof ExternalActionInvocationTransportKeyV1Schema>;
  /** What the opener knows by itself; a box moved anywhere else stays closed. */
  context: Uint8Array;
  installationId: string; randomBytes(length: number): Uint8Array;
  /** The Environment's own content already pinned the Ed25519 key. */
  pinnedByEnvironment?: boolean;
  machineId: string; accountEncryptionMode: 'plain' | 'e2ee' | undefined; executorKeyPin?: InstallationKeyPinV1 | null | undefined;
}>) {
  const seal = prepareInstallationSealer(input.accountEncryptionMode === 'e2ee' ? input
    : { ...input, executorKeyPin: undefined, pinnedByEnvironment: false });
  return seal(input.plaintext, input.context);
}

type InstallationSealerInput = InstallationRecipientV1 & Readonly<{
  machineId: string; installationId: string; randomBytes(length: number): Uint8Array;
  pinnedByEnvironment?: boolean; executorKeyPin?: InstallationKeyPinV1 | null | undefined;
}>;

/** Check the installation once, before preparing any work for it. */
function prepareInstallationSealer(input: InstallationSealerInput) {
  if (!isValidEd25519PublicKey(input.installationPublicKey)) throw new Error('invalid_installation_public_key');
  assertExecutorKeyPinnedV1(input);
  if (input.executorKeyPin || input.pinnedByEnvironment) assertXWingKeyNamedV1({ ...input,
    pinnedXWingPublicKey: input.executorKeyPin?.installationXWingPublicKey });
  return (plaintext: unknown, context: Uint8Array) => {
    const ciphertext = sealXWingBoxV1({ plaintext: new TextEncoder().encode(JSON.stringify(plaintext)),
      recipientPublicKey: input.installationXWing.publicKey, purpose: 'requester-bootstrap', context,
      kem: input.installationXWing.kem, randomBytes: input.randomBytes });
    return { kind: 'installation_sealed_v1' as const, installationId: input.installationId,
      ciphertext: encodeBase64(ciphertext, 'base64url') };
  };
}

function projectRequesterAccountContextPurpose(input: ExternalActionRequesterAccountContextPurposeV1, machineId: string) {
  // Socket routing scopes methods with the Machine id already bound by the
  // signed root. Seal and open commit one unscoped method identity, never try
  // alternative signed purposes if opening fails.
  const prefix = `${machineId}:`;
  return RequesterAccountContextPurposeV1Schema.parse(input.kind !== 'machine_rpc' ? input : {
    kind: input.kind, method: input.method.startsWith(prefix) ? input.method.slice(prefix.length) : input.method,
    ...(input.recipient ? { recipient: input.recipient } : {}),
    paramsPresent: input.params !== undefined,
    requestDigest: computeCanonicalDomainSeparatedDigest('happier-external-action-rpc-payload-v1', [
      createCanonicalJsonSigningInput(input.params === undefined ? null : input.params),
    ]),
  });
}

/** Whose Machine controls the admitted wake. The Home names its custodian only when that is not the woken Machine's. */
export function readManagedFiniteWakeControllerOwnerAccountIdV1(authorization: ExternalActionExecutionAuthorizationV1): string {
  return authorization.managedFiniteWake?.requesterCredentialDisclosure?.accountId ?? authorization.binding.custodianAccountId;
}

/** The signed binding proves ownership only for its own installation. */
export function readRequesterAccountContextTargetOwnerAccountIdV1(
  authorization: ExternalActionExecutionAuthorizationV1,
  purpose: ExternalActionRequesterAccountContextPurposeV1,
): string | undefined {
  const { binding } = authorization;
  const alternate = purpose.kind === 'machine_rpc' ? purpose.recipient
    : purpose.kind === 'workspace_sync_prepare' ? purpose.controller
      : purpose.kind === 'managed_finite_wake' ? authorization.managedFiniteWake?.target.controller : undefined;
  if (purpose.kind === 'managed_finite_wake'
    && (!alternate || authorization.managedFiniteWake?.requesterCredentialDisclosure)) return undefined;
  if (alternate && (alternate.machineId !== binding.machineId || alternate.installationId !== binding.installationId)) {
    return undefined;
  }
  return binding.custodianAccountId;
}

/** The computer that wakes the target never uses the requester's Provider, so its box carries neither the connection nor its key. */
function withoutSelectedProviderConnection({ selectedProviderConnection: _selected, ...invocation }: ExternalActionRequesterInvocationV1): ExternalActionRequesterInvocationV1 {
  return invocation;
}

/** Reuses the installed-key box and credential codec on the existing Home authorization carrier. */
export function sealExternalActionRequesterAccountContextV1(input: InstallationRecipientV1 & Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
  credentials: z.infer<typeof SessionRequesterBootstrapCredentialsV1Schema>;
  invocation?: ExternalActionRequesterInvocationV1;
  /** Required exactly when `requiresWorkflowRunBirthV1` holds for the signed start. */
  workflowRunBirth?: WorkflowRunBirthV1;
  workflowReplaySourceKey?: WorkflowReplaySourceKeyV1;
  workflowRunSources?: readonly WorkflowRunSavedSourceV1[];
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
  runSignIns?: WorkflowRunSignInsV1;
  reviewRunKey?: ReviewRunKeyV1;
  secretAnswer?: RequestedSecretAnswerV1;
  transportMaterial?: ExternalActionInvocationMaterialV2;
  purpose: ExternalActionRequesterAccountContextPurposeV1;
  /** The sender's own Account keys. They stay here; an own encrypted request carries only a proof made with them.
   * A Plain Account passes the keys it kept only to continue an older encrypted Session. */
  accountProofKeys?: AccountProofKeysV1;
  /** The recipient Machine's key pin from content this Account opened. */
  executorKeyPin?: InstallationKeyPinV1 | null;
  randomBytes(length: number): Uint8Array;
}>): ExternalActionExecutionAuthorizationV1 {
  const authorization = parseSentAuthorization(input.authorization);
  const refusal = readRestrictedRequesterAccountRefusalV1(authorization.binding, 'account_credentials');
  if (refusal) throw createActionExecuteFailureError(refusal);
  if (input.purpose.kind === 'external_action' && isManagedControllerCodecActionV1(authorization.binding)
    && authorization.binding.accountId !== authorization.binding.custodianAccountId)
    throw new Error('managed_controller_credentials_forbidden');
  const preparation = input.purpose.kind === 'workspace_sync_prepare' ? input.purpose : undefined;
  const moveRecipient = input.purpose.kind === 'machine_rpc' ? input.purpose.recipient : undefined;
  if (moveRecipient && !isReviewedChildRecipientPurposeV1(authorization, input.purpose)) throw new Error('requester_account_move_root_mismatch');
  if (preparation && !isWorkspaceSyncPreparationRoot(authorization)) throw new Error('requester_account_prepare_root_mismatch');
  const wake = input.purpose.kind === 'managed_finite_wake' ? authorization.managedFiniteWake : undefined;
  if (input.purpose.kind === 'managed_finite_wake' && (!wake?.target.controller
    || createCanonicalJsonSigningInput(wake.target) !== createCanonicalJsonSigningInput(input.purpose.target)
    || wake.installationPublicKey !== encodeBase64(input.installationPublicKey, 'base64url')
    || wake.installationXWingPublicKey !== encodeBase64(input.installationXWing.publicKey, 'base64url'))) {
    throw new Error('requester_account_controller_mismatch');
  }
  const destinationOwnerAccountId = readRequesterAccountContextTargetOwnerAccountIdV1(authorization, input.purpose);
  const ownDestination = destinationOwnerAccountId === authorization.binding.accountId;
  const ownRequest = authorization.binding.accountEncryptionMode === 'e2ee' && ownDestination;
  const carried = wake && input.invocation ? withoutSelectedProviderConnection(input.invocation) : input.invocation;
  // The content of an own encrypted call travels with its input, under the Account key.
  const invocation = carried && ownRequest ? splitExternalActionInvocationContentV1(carried).invocation : carried;
  const plaintext = RequesterAccountContextPlaintextV1Schema.parse({ v: 1,
    authorization: { v: authorization.v, token: authorization.token, binding: authorization.binding },
    purpose: projectRequesterAccountContextPurpose(input.purpose, authorization.binding.machineId),
    credentials: input.credentials,
    ...(input.workflowRunBirth ? { workflowRunBirth: input.workflowRunBirth } : {}),
    ...(input.workflowReplaySourceKey ? { workflowReplaySourceKey: input.workflowReplaySourceKey } : {}),
    ...(input.workflowRunSources?.length ? { workflowRunSources: input.workflowRunSources } : {}),
    ...(input.runSignIns ? { runSignIns: input.runSignIns } : {}),
    ...(input.reviewRunKey ? { reviewRunKey: input.reviewRunKey } : {}),
    ...(input.workspaceSyncRows ? { workspaceSyncRows: input.workspaceSyncRows } : {}),
    ...(input.secretAnswer ? { secretAnswer: input.secretAnswer } : {}),
    ...(invocation ? { invocation } : {}) });
  const mode = authorization.binding.accountEncryptionMode;
  if (mode === undefined) throw new Error('requester_account_mode_mismatch');
  // Another person's installation opens an encrypted Action only with its one-request key; a stored request brings its own.
  if (mode === 'e2ee' && input.purpose.kind === 'external_action' && !input.transportMaterial && !authorization.invocationTransportKey
    && destinationOwnerAccountId !== authorization.binding.accountId) {
    throw createActionExecuteFailureError({
      ok: false, errorCode: 'requester_account_material_unavailable', error: 'requester_account_material_unavailable', effectAttempted: false,
    });
  }
  // A forwarded native request can name an exact recipient without an Account id on the sender.
  // Its receiving admission determines whether that installation can use the proof.
  const forwardedRequest = mode === 'e2ee' && destinationOwnerAccountId === undefined
    && (moveRecipient !== undefined || preparation !== undefined);
  const accountKeyProof = (ownDestination || forwardedRequest) && input.accountProofKeys
    ? createRequesterAccountKeyProofV1(plaintext, input.accountProofKeys) : undefined;
  if (ownRequest && !accountKeyProof) throw createActionExecuteFailureError({
    ok: false, errorCode: 'requester_account_material_unavailable', error: 'requester_account_material_unavailable', effectAttempted: false,
  });
  const sealed = sealInstallationContext({ ...input, context: authorizationBoxContextV1(authorization),
    plaintext: accountKeyProof ? { ...plaintext, accountKeyProof } : plaintext,
    installationId: moveRecipient?.installationId ?? preparation?.controller.installationId ?? wake?.target.controller?.installationId ?? authorization.binding.installationId,
    machineId: moveRecipient?.machineId ?? preparation?.controller.machineId ?? wake?.target.controller?.machineId ?? authorization.binding.machineId,
    accountEncryptionMode: mode,
  });
  const invocationTransportKey = input.transportMaterial ? (() => {
    const binding = readInvocationTransportKeyBinding(authorization);
    if (binding?.kind !== 'external_action_invocation_key' || input.purpose.kind !== 'external_action') {
      throw new Error('invocation_transport_scope_mismatch');
    }
    return sealInvocationTransportKey({ ...input, transportBinding: binding, invocationSecret: input.transportMaterial.machineKey });
  })() : undefined;
  return wake ? { ...authorization, managedFiniteWake: { ...wake, requesterAccountContext: sealed } }
    : { ...authorization, requesterAccountContext: sealed, ...(invocationTransportKey ? { invocationTransportKey } : {}) };
}

/** Authority is verified by ingress first; opening can only recover this exact root's private custody. */
type OpenRequesterAccountContextInput = Readonly<{
  authorization: unknown;
  purpose: ExternalActionRequesterAccountContextPurposeV1;
  machineId: string;
  installationId: string;
  serverIdentityId: string;
  installationXWing: InstallationXWingOpenerV1;
}>;
type OpenManagedControllerActionCodecInput = Omit<OpenRequesterAccountContextInput, 'purpose'>;
export function openExternalActionRequesterAccountContextV1(input: OpenRequesterAccountContextInput & Readonly<{ includeInvocation: true }>):
  Readonly<{ credentials: z.infer<typeof SessionRequesterBootstrapCredentialsV1Schema>; invocation?: ExternalActionRequesterInvocationV1;
    provenRequest: ProvenRequesterRequestV1; workflowRunBirth?: WorkflowRunBirthV1; workflowReplaySourceKey?: WorkflowReplaySourceKeyV1;
    workflowRunSources?: readonly WorkflowRunSavedSourceV1[];
    runSignIns?: WorkflowRunSignInsV1; reviewRunKey?: ReviewRunKeyV1;
    workspaceSyncRows?: WorkspaceSyncRequestRowsV1; secretAnswer?: RequestedSecretAnswerV1;
  }> | null;
export function openExternalActionRequesterAccountContextV1(input: OpenRequesterAccountContextInput): z.infer<typeof SessionRequesterBootstrapCredentialsV1Schema> | null;
export function openExternalActionRequesterAccountContextV1(input: OpenRequesterAccountContextInput & Readonly<{ includeInvocation?: boolean }>):
  z.infer<typeof SessionRequesterBootstrapCredentialsV1Schema> | Readonly<{ credentials: z.infer<typeof SessionRequesterBootstrapCredentialsV1Schema>;
    invocation?: ExternalActionRequesterInvocationV1; provenRequest: ProvenRequesterRequestV1; workflowRunBirth?: WorkflowRunBirthV1;
    workflowReplaySourceKey?: WorkflowReplaySourceKeyV1;
    workflowRunSources?: readonly WorkflowRunSavedSourceV1[]; runSignIns?: WorkflowRunSignInsV1; workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
    reviewRunKey?: ReviewRunKeyV1; secretAnswer?: RequestedSecretAnswerV1 }> | null {
  const plaintext = openInstallationContext(input);
  if (!plaintext || !('credentials' in plaintext)) return null;
  if (!input.includeInvocation) return plaintext.credentials;
  const { accountKeyProof, ...request } = plaintext;
  return { credentials: plaintext.credentials, provenRequest: { request, ...(accountKeyProof ? { proof: accountKeyProof } : {}) },
    ...(plaintext.workflowRunBirth ? { workflowRunBirth: plaintext.workflowRunBirth } : {}),
    ...(plaintext.workflowReplaySourceKey ? { workflowReplaySourceKey: plaintext.workflowReplaySourceKey } : {}),
    ...(plaintext.workflowRunSources ? { workflowRunSources: plaintext.workflowRunSources } : {}),
    ...(plaintext.runSignIns ? { runSignIns: plaintext.runSignIns } : {}),
    ...(plaintext.reviewRunKey ? { reviewRunKey: plaintext.reviewRunKey } : {}),
    ...(plaintext.workspaceSyncRows ? { workspaceSyncRows: plaintext.workspaceSyncRows } : {}),
    ...(plaintext.secretAnswer ? { secretAnswer: plaintext.secretAnswer } : {}),
    ...(plaintext.invocation ? { invocation: plaintext.invocation } : {}) };
}

/** Plain deployment invocations can use the installation's one-use key. */
export function isPlainDeploymentReadInvocationTransportV1(binding: ExternalActionExecutionAuthorizationV1['binding']): boolean {
  return 'authentication' in binding && binding.accountEncryptionMode === 'plain'
    && (isDeploymentReadOnlyCarrierAdmissionV1(binding.deploymentReadAdmission)
      || binding.accountId !== binding.custodianAccountId && isDeploymentDatabaseStatementWriteAdmissionV1(binding.deploymentReadAdmission));
}

function readInvocationTransportKeyBinding(authorization: ExternalActionExecutionAuthorizationV1) {
  const { binding } = authorization;
  if (!isPlainDeploymentReadInvocationTransportV1(binding) && (binding.accountEncryptionMode !== 'e2ee'
    || !binding.custodianAccountId || binding.accountId === binding.custodianAccountId)) return null;
  const { serverIdentityId, accountId, machineId, installationId, requestId, requestEnvelopeDigest } = binding;
  const placement = { serverIdentityId, accountId, machineId, installationId, requestId, requestEnvelopeDigest };
  if ('authentication' in binding) return { kind: 'external_action_invocation_key' as const, mode: binding.accountEncryptionMode ?? 'e2ee',
    binding: { ...placement, ...(binding.workflowActionOrigin ? { workflowRunId: binding.workflowActionOrigin.runId } : {}) } };
  if (authorization.requesterAccountContext || !isOriginalSessionInputAccountActionCustody(binding)
    || binding.target.kind !== 'session') return null;
  return { kind: 'external_action_token_session_invocation_key' as const, mode: 'e2ee' as const,
    binding: { ...placement, credentialId: binding.credentialId, actionId: binding.actionId, sessionId: binding.target.sessionId } };
}

type SealInvocationKeyInputV1 = InstallationRecipientV1 & Readonly<{
  executorKeyPin?: InstallationKeyPinV1 | null;
  invocationSecret: Uint8Array;
  sessionDataKey?: Uint8Array;
  randomBytes(length: number): Uint8Array;
}>;
/** The key is bound to the one request it opens, not to the sign-in beside it. */
function invocationKeyBoxContextV1(transportBinding: NonNullable<ReturnType<typeof readInvocationTransportKeyBinding>>): Uint8Array {
  return new TextEncoder().encode(createCanonicalJsonSigningInput(transportBinding));
}

function sealInvocationTransportKey(input: SealInvocationKeyInputV1 & Readonly<{
  transportBinding: NonNullable<ReturnType<typeof readInvocationTransportKeyBinding>>;
}>) {
  const { kind, binding } = input.transportBinding;
  const plaintext = ExternalActionInvocationTransportKeyV1Schema.parse({
    v: 1, kind, binding, transportKey: encodeBase64(input.invocationSecret),
    ...(input.sessionDataKey ? { sessionDataKey: encodeBase64(input.sessionDataKey) } : {}),
  });
  return sealInstallationContext({ ...input, plaintext, context: invocationKeyBoxContextV1(input.transportBinding),
    installationId: binding.installationId, machineId: binding.machineId,
    accountEncryptionMode: input.transportBinding.mode,
    ...(kind === 'external_action_token_session_invocation_key' ? { executorKeyPin: input.executorKeyPin ?? null } : {}),
  });
}

/** Seal only the invocation secret and this token invocation's exact Session key. */
export function sealExternalActionApiTokenInvocationV1(input: SealInvocationKeyInputV1 & Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1; executorKeyPin: InstallationKeyPinV1 | null;
}>): ExternalActionExecutionAuthorizationV1 {
  const authorization = parseSentAuthorization(input.authorization);
  const transportBinding = readInvocationTransportKeyBinding(authorization);
  if (transportBinding?.kind !== 'external_action_token_session_invocation_key') {
    throw new Error('invocation_transport_scope_mismatch');
  }
  return { ...authorization, invocationTransportKey: sealInvocationTransportKey({ ...input, transportBinding }) };
}

/** Seal the invocation key when the installation already has the requester's sign-in. */
export function sealExternalActionOwnInstallationInvocationV1(input: Omit<SealInvocationKeyInputV1, 'sessionDataKey' | 'executorKeyPin'> & Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
}>): ExternalActionExecutionAuthorizationV1 {
  const authorization = parseSentAuthorization(input.authorization);
  const transportBinding = readInvocationTransportKeyBinding(authorization);
  if (transportBinding?.kind !== 'external_action_invocation_key') throw new Error('invocation_transport_scope_mismatch');
  return { ...authorization, invocationTransportKey: sealInvocationTransportKey({ ...input, transportBinding }) };
}

type OpenInvocationTransportKeyInputV1 = Omit<OpenRequesterAccountContextInput, 'purpose' | 'authorization'> & Readonly<{
  authorization: ExternalActionExecutionAuthorizationV1;
}>;
type OpenedInvocationTransportV1 = Readonly<{
  material: ExternalActionEncryptionMaterialV2;
  sessionDataKey?: Uint8Array;
}>;

/** Called by the daemon's reviewed-envelope reader after it verifies the exact signed root. */
export function openExternalActionInvocationTransportKeyV1(input: OpenInvocationTransportKeyInputV1): ExternalActionInvocationMaterialV2 | null;
export function openExternalActionInvocationTransportKeyV1(
  input: OpenInvocationTransportKeyInputV1 & Readonly<{ includeSessionMaterial: true }>,
): OpenedInvocationTransportV1 | null;
export function openExternalActionInvocationTransportKeyV1(
  input: OpenInvocationTransportKeyInputV1 & Readonly<{ includeSessionMaterial?: true }>,
): ExternalActionInvocationMaterialV2 | OpenedInvocationTransportV1 | null {
  const transportBinding = readInvocationTransportKeyBinding(input.authorization);
  if (!transportBinding) return null;
  const { kind, binding } = transportBinding;
  const sealed = input.authorization.invocationTransportKey;
  if (!sealed || sealed.installationId !== input.installationId || binding.installationId !== input.installationId
    || binding.machineId !== input.machineId || binding.serverIdentityId !== input.serverIdentityId) return null;
  try {
    const opened = ExternalActionInvocationTransportKeyV1Schema.safeParse(openInstallationSealedValue(sealed,
      invocationKeyBoxContextV1(transportBinding), input.installationXWing));
    if (!opened.success || opened.data.kind !== kind
      || createCanonicalJsonSigningInput(opened.data.binding) !== createCanonicalJsonSigningInput(binding)) return null;
    if (opened.data.kind === 'external_action_token_session_invocation_key') {
      return input.includeSessionMaterial ? {
        material: { type: 'contentRoot', contentRoot: decodeBase64(opened.data.transportKey) },
        ...(opened.data.sessionDataKey ? { sessionDataKey: decodeBase64(opened.data.sessionDataKey) } : {}),
      } : null;
    }
    const material = { type: 'dataKey' as const, machineKey: decodeBase64(opened.data.transportKey) };
    return input.includeSessionMaterial ? { material } : material;
  } catch { return null; }
}

/** The collector can recover its exact Environment Artifact key, with no Account credentials. */
type ManagedControllerCodecMaterial = Readonly<{ type: 'dataKey'; machineKey: Uint8Array }>;
export type ManagedControllerOpenedActionCodec = Readonly<{
  material: ManagedControllerCodecMaterial;
  invocation?: ExternalActionRequesterInvocationV1;
  machineSetupAppBlockIds?: string[];
  telemetryEnvironmentContentKey?: Uint8Array;
  restrictedSessionBirth?: RestrictedSessionBirthV1;
  restrictedReviewBirth?: RestrictedReviewBirthV1;
  startValues?: RestrictedSessionStartValuesV1;
  workspaceSyncRows?: WorkspaceSyncRequestRowsV1;
}>;
export function openManagedControllerActionCodecV1(input: OpenManagedControllerActionCodecInput & Readonly<{ includeInvocation: true }>): ManagedControllerOpenedActionCodec | null;
export function openManagedControllerActionCodecV1(input: OpenManagedControllerActionCodecInput): ManagedControllerCodecMaterial | null;
export function openManagedControllerActionCodecV1(input: OpenManagedControllerActionCodecInput & Readonly<{ includeInvocation?: boolean }>): ManagedControllerOpenedActionCodec | ManagedControllerCodecMaterial | null {
  const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
  if (!parsed.success || !(parsed.data.providerDescribeCodec || isManagedControllerCodecRootV1(parsed.data.binding))
    || parsed.data.binding.target.kind !== 'machine'
    || parsed.data.binding.target.machineId !== input.machineId) return null;
  const plaintext = openInstallationContext({ ...input, purpose: { kind: 'managed_controller_codec' } });
  if (!plaintext || !hasManagedCodecPurpose(plaintext, 'managed_controller_codec')) return null;
  const material: ManagedControllerCodecMaterial = { type: 'dataKey', machineKey: decodeBase64(plaintext.codec.machineKey) };
  return input.includeInvocation ? { material,
    ...(plaintext.telemetryEnvironmentContentKey ? { telemetryEnvironmentContentKey: decodeBase64(plaintext.telemetryEnvironmentContentKey) } : {}),
    ...(plaintext.machineSetupAppBlockIds ? { machineSetupAppBlockIds: plaintext.machineSetupAppBlockIds } : {}),
    ...(plaintext.restrictedSessionBirth ? { restrictedSessionBirth: plaintext.restrictedSessionBirth } : {}),
    ...(plaintext.restrictedReviewBirth ? { restrictedReviewBirth: plaintext.restrictedReviewBirth } : {}),
    ...(plaintext.startValues ? { startValues: plaintext.startValues } : {}),
    ...(plaintext.workspaceSyncRows ? { workspaceSyncRows: plaintext.workspaceSyncRows } : {}),
    ...('invocation' in plaintext && plaintext.invocation ? { invocation: plaintext.invocation } : {}) } : material;
}

function openInstallationContext(input: OpenManagedControllerActionCodecInput & Readonly<{
  purpose: ExternalActionRequesterAccountContextPurposeV1 | Readonly<{ kind: 'managed_controller_codec' }>;
}>) {
  try {
    const parsed = ExternalActionExecutionAuthorizationV1Schema.safeParse(input.authorization);
    if (!parsed.success) return null;
    const authorization = parsed.data;
    const preparation = input.purpose.kind === 'workspace_sync_prepare' ? input.purpose : undefined;
    const moveRecipient = input.purpose.kind === 'machine_rpc' ? input.purpose.recipient : undefined;
    if (input.purpose.kind === 'machine_rpc' && moveRecipient && !isReviewedChildRecipientPurposeV1(authorization, input.purpose)) return null;
    if (preparation && !isWorkspaceSyncPreparationRoot(authorization)) return null;
    const wake = input.purpose.kind === 'managed_finite_wake' ? authorization.managedFiniteWake : undefined;
    if (input.purpose.kind === 'managed_finite_wake' && (!wake
      || createCanonicalJsonSigningInput(wake.target) !== createCanonicalJsonSigningInput(input.purpose.target))) return null;
    const recipient = moveRecipient ?? preparation?.controller ?? wake?.target.controller ?? { machineId: authorization.binding.machineId,
      installationId: authorization.binding.installationId };
    const sealed = wake ? wake.requesterAccountContext : authorization.requesterAccountContext;
    if (!sealed || sealed.installationId !== input.installationId
      || recipient.machineId !== input.machineId || recipient.installationId !== input.installationId
      || authorization.binding.serverIdentityId !== input.serverIdentityId) return null;
    const plaintext = openInstallationSealedContext(sealed, authorizationBoxContextV1(authorization), input.installationXWing);
    if (!plaintext
      || createCanonicalJsonSigningInput(plaintext.authorization) !== createCanonicalJsonSigningInput({
        v: authorization.v, token: authorization.token, binding: authorization.binding,
      })
      || createCanonicalJsonSigningInput(plaintext.purpose) !== createCanonicalJsonSigningInput(input.purpose.kind === 'managed_controller_codec'
        ? input.purpose : projectRequesterAccountContextPurpose(input.purpose, authorization.binding.machineId))) return null;
    return plaintext;
  } catch { return null; }
}

/** Whether this purpose may seal requester custody to a recipient other than the root's own installation. */
export function isReviewedChildRecipientPurposeV1(authorization: ExternalActionExecutionAuthorizationV1,
  purpose: ExternalActionRequesterAccountContextPurposeV1): boolean {
  if (purpose.kind !== 'machine_rpc' || !purpose.recipient) return false;
  const { binding } = authorization;
  const recipient = purpose.recipient;
  // Custody leaves the root's own installation only for a child the one cross-Machine owner names.
  switch (readReviewedMachineRpcChildFamilyV1({ binding, method: purpose.method, target: recipient,
    reviewedChild: purpose.reviewedChild })) {
    case 'setup_plan': {
      const input = MachineSetupPlanInputV1Schema.safeParse(purpose.params);
      return input.success && input.data.homeId === binding.serverIdentityId && recipient.machineId === input.data.machineId;
    }
    case 'backup_receiver_setup':
      return isBackupReceiverSetupChildOperandV1({ binding, reviewedChild: purpose.reviewedChild,
        machineId: recipient.machineId, params: purpose.params });
    case 'deployment': {
      const requested = DeploymentChildRpcV1Schema.safeParse(purpose.params);
      const child = readDeploymentChildRpcV1({ deploymentChildRoot: binding.deploymentChildRoot, rootActionId: binding.actionId,
        rootPreparationAdmission: binding.deploymentPreparationAdmission, effectActionId: deploymentChildEffectActionIdForRootV1(binding.actionId,
          binding.deploymentPreparationAdmission, requested.success ? requested.data.actionId : undefined) ?? '',
        ...(purpose.reviewedChild ? { reviewedChild: purpose.reviewedChild } : {}), method: purpose.method, params: purpose.params });
      return child !== null && recipient.machineId === child.machineId && recipient.installationId === child.installationId;
    }
    case 'stop': return readSessionStopChildTargetV1(purpose.params) !== null;
    case 'session_project_files_source':
      return isSessionProjectFilesSourceOpenChildRecipientOperandV1({
        reviewedChild: purpose.reviewedChild, machineId: recipient.machineId, params: purpose.params,
      });
    case 'session_workspace_return_capture':
      return isSessionWorkspaceReturnCaptureChildOperandV1({ reviewedChild: purpose.reviewedChild,
        machineId: recipient.machineId, params: purpose.params });
    case 'service_move': case 'creation': case 'project_setup_set': return true;
    // Readiness and Fleet Vitals stay on the root's own installation; no recipient is sealed for them.
    case 'readiness': case 'fleet_vitals': case null: return false;
  }
}

function isWorkspaceSyncPreparationRoot(authorization: ExternalActionExecutionAuthorizationV1): boolean {
  const binding = authorization.binding;
  return isProjectWorkspaceSyncPreparationActionV1(binding.actionId)
    && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId;
}
const SessionRequesterSessionBootstrapRpcRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requester_session_bootstrap_v1'),
  scope: z.optional(z.literal('session')),
  input: SessionSpawnNewInputV2Schema,
  requesterBootstrap: z.union([SessionRequesterBootstrapV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema]),
}));
const SessionRequesterWorkflowBootstrapRpcRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requester_session_bootstrap_v1'),
  scope: z.literal('workflow_trigger'),
  input: z.strictObject({
    executionTarget: z.strictObject({ serverId: z.string().check(z.minLength(1)), machineId: z.string().check(z.minLength(1)) }),
    scopeId: z.string().check(z.minLength(1)),
    automationId: z.optional(z.string().check(z.minLength(1))),
    operation: z.enum(['retain', 'retire']),
  }),
  requesterBootstrap: z.union([SessionRequesterCreationContextV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema]),
}));
/** Existing private delivery, with an explicit finite/trigger custody scope instead of Session birth. */
export const SessionRequesterBootstrapRpcRequestV1Schema = lazyZodSchema(() => z.union([
  SessionRequesterSessionBootstrapRpcRequestV1Schema, SessionRequesterWorkflowBootstrapRpcRequestV1Schema,
]));
export type SessionRequesterBootstrapRpcRequestV1 = Readonly<z.infer<typeof SessionRequesterBootstrapRpcRequestV1Schema>>;

const SessionRequesterSessionBootstrapOpenedRequestV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(SessionRequesterSessionBootstrapRpcRequestV1Schema, {
  requesterBootstrap: SessionRequesterBootstrapV1Schema,
})));
const SessionRequesterWorkflowBootstrapOpenedRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ...SessionRequesterWorkflowBootstrapRpcRequestV1Schema.shape,
  requesterBootstrap: SessionRequesterCreationContextV1Schema,
  /** An encrypted Account's schedule, sealed by `sealRetainedArmedWorkflowV1`. It travels only inside the sealed box. */
  armedWorkflow: z.optional(z.string().check(z.minLength(1))),
}));
const SessionRequesterBootstrapOpenedRequestV1Schema = lazyZodSchema(() => z.union([
  SessionRequesterSessionBootstrapOpenedRequestV1Schema, SessionRequesterWorkflowBootstrapOpenedRequestV1Schema,
]));
type OpenedRequest = Readonly<z.infer<typeof SessionRequesterBootstrapOpenedRequestV1Schema>>;
export const SessionRequesterHandoffBootstrapRpcRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requester_session_handoff_bootstrap_v1'),
  input: SessionHandoffPrepareTargetPrivateRequestV1Schema,
  requesterBootstrap: z.union([SessionRequesterCreationContextV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema]),
}));
export type SessionRequesterHandoffBootstrapRpcRequestV1 = Readonly<z.infer<typeof SessionRequesterHandoffBootstrapRpcRequestV1Schema>>;
const SessionRequesterHandoffBootstrapOpenedRequestV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(SessionRequesterHandoffBootstrapRpcRequestV1Schema, {
  requesterBootstrap: SessionRequesterCreationContextV1Schema,
})));
type OpenedHandoffRequest = Readonly<z.infer<typeof SessionRequesterHandoffBootstrapOpenedRequestV1Schema>>;
/** Read-only existing-state inspection shares the same private installed-key carrier. */
export const SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requester_session_handoff_preflight_bootstrap_v1'),
  input: SessionHandoffExistingStateCheckRequestV3Schema,
  requesterBootstrap: z.union([SessionRequesterCreationContextV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema]),
}));
const SessionRequesterHandoffPreflightBootstrapOpenedRequestV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema, {
  requesterBootstrap: SessionRequesterCreationContextV1Schema,
})));
type OpenedHandoffPreflightRequest = Readonly<z.infer<typeof SessionRequesterHandoffPreflightBootstrapOpenedRequestV1Schema>>;
/** Pre-start TARGET workspace capture keeps the requester custody for the handoff's workspace lifetime. */
export const SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('requester_session_handoff_workspace_capture_v1'),
  input: SessionHandoffWorkspaceCaptureRequestV3Schema,
  requesterBootstrap: z.union([SessionRequesterCreationContextV1Schema, SessionRequesterInstallationSealedBootstrapV1Schema]),
}));
const SessionRequesterHandoffWorkspaceCaptureOpenedRequestV1Schema = lazyZodSchema(() => (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(z.extend(SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema, {
  requesterBootstrap: SessionRequesterCreationContextV1Schema,
})));
type OpenedHandoffWorkspaceCaptureRequest = Readonly<z.infer<typeof SessionRequesterHandoffWorkspaceCaptureOpenedRequestV1Schema>>;
type InstalledRequest = OpenedRequest | OpenedHandoffRequest | OpenedHandoffPreflightRequest | OpenedHandoffWorkspaceCaptureRequest;
const InstallationPlaintextV1Schema = lazyZodSchema(() => z.strictObject({
  v: z.literal(1), machineId: z.string().check(z.minLength(1)), installationId: z.string().check(z.minLength(1)),
  request: z.union([SessionRequesterBootstrapOpenedRequestV1Schema, SessionRequesterHandoffBootstrapOpenedRequestV1Schema,
    SessionRequesterHandoffPreflightBootstrapOpenedRequestV1Schema, SessionRequesterHandoffWorkspaceCaptureOpenedRequestV1Schema]),
}));

function readInstalledRequestMachineId(request: InstalledRequest): string {
  return request.kind === 'requester_session_bootstrap_v1' ? request.input.executionTarget.machineId : request.input.targetMachineId;
}

/** Pending stores only the box. Its opener knows the installation and reads the Session binding inside. */
function installedRequestBoxContextV1({ machineId, installationId }: Readonly<{ machineId: string; installationId: string }>): Uint8Array {
  return new TextEncoder().encode(createCanonicalJsonSigningInput({ kind: 'installed_request', machineId, installationId }));
}

type SealInstalledRequestInput<T extends InstalledRequest> =
  Omit<InstallationSealerInput, 'machineId' | 'pinnedByEnvironment'> & Readonly<{ request: T }>;

/** A checked recipient and its bound sealer, usable before the request's contents are prepared. */
export function prepareInstalledRequestSealerV1(input: Omit<InstallationSealerInput, 'pinnedByEnvironment'>) {
  const seal = prepareInstallationSealer(input);
  const context = installedRequestBoxContextV1(input);
  return <T extends InstalledRequest>(request: T) => {
    const plaintext = InstallationPlaintextV1Schema.parse({ v: 1, machineId: input.machineId,
      installationId: input.installationId, request });
    if (readInstalledRequestMachineId(plaintext.request) !== input.machineId) throw new Error('private_target_mismatch');
    const { requesterBootstrap: _requesterBootstrap, armedWorkflow: _armedWorkflow, ...routing } = { armedWorkflow: undefined, ...request };
    return { ...routing, requesterBootstrap: seal(plaintext, context) };
  };
}

function sealInstalledRequest<T extends InstalledRequest>(input: SealInstalledRequestInput<T>) {
  return prepareInstalledRequestSealerV1({ ...input, machineId: readInstalledRequestMachineId(input.request) })(input.request);
}

function withoutAccountKeyProof<T extends Readonly<{ requesterBootstrap: object }>>(request: T) {
  const { accountKeyProof: _proof, ...requesterBootstrap } = request.requesterBootstrap as Readonly<Record<string, unknown>>;
  return { ...request, requesterBootstrap };
}

/** Adds the sender's proof to a Session start, Workflow custody or Handoff request for the person's own Machine. */
export function proveSessionRequesterRequestV1<T extends InstalledRequest>(request: T, keys: AccountProofKeysV1): T {
  const plaintext = InstallationPlaintextV1Schema.shape.request.parse(request);
  const accountKeyProof = createRequesterAccountKeyProofV1(withoutAccountKeyProof(plaintext), keys);
  if (!accountKeyProof) throw createActionExecuteFailureError({
    ok: false, errorCode: 'requester_account_material_unavailable', error: 'requester_account_material_unavailable', effectAttempted: false,
  });
  return { ...request, requesterBootstrap: { ...request.requesterBootstrap, accountKeyProof } };
}

/** The opened request and its proof, for the one check on the person's own Machine. */
export function readProvenSessionRequesterRequestV1(request: InstalledRequest): ProvenRequesterRequestV1 {
  const { accountKeyProof } = request.requesterBootstrap;
  return { request: withoutAccountKeyProof(request), ...(accountKeyProof ? { proof: accountKeyProof } : {}) };
}

/** Confidentiality is independent of Machine content storage mode. */
export function sealSessionRequesterBootstrapRpcRequestV1(input: SealInstalledRequestInput<OpenedRequest>) {
  const request = SessionRequesterBootstrapOpenedRequestV1Schema.parse(input.request);
  return sealInstalledRequest({ ...input, request });
}

export function sealSessionRequesterHandoffBootstrapRpcRequestV1(input: SealInstalledRequestInput<OpenedHandoffRequest>) {
  return sealInstalledRequest({ ...input, request: SessionRequesterHandoffBootstrapOpenedRequestV1Schema.parse(input.request) });
}

export function sealSessionRequesterHandoffPreflightBootstrapRpcRequestV1(input: SealInstalledRequestInput<OpenedHandoffPreflightRequest>) {
  return sealInstalledRequest({ ...input, request: SessionRequesterHandoffPreflightBootstrapOpenedRequestV1Schema.parse(input.request) });
}

export function sealSessionRequesterHandoffWorkspaceCaptureRpcRequestV1(input: SealInstalledRequestInput<OpenedHandoffWorkspaceCaptureRequest>) {
  return sealInstalledRequest({ ...input, request: SessionRequesterHandoffWorkspaceCaptureOpenedRequestV1Schema.parse(input.request) });
}

export type OpenInstalledRequestInput = Readonly<{
  request: unknown; machineId: string; installationId: string; installationXWing: InstallationXWingOpenerV1;
}>;

/** The host supplies its current local installation, never a caller-selected key. */
export function openSessionRequesterBootstrapRpcRequestV1(input: OpenInstalledRequestInput): OpenedRequest | null {
  const request = openInstalledRequest(input, true);
  return request?.kind === 'requester_session_bootstrap_v1' ? request : null;
}

export function openSessionRequesterHandoffBootstrapRpcRequestV1(input: OpenInstalledRequestInput): OpenedHandoffRequest | null {
  const request = openInstalledRequest(input);
  return request?.kind === 'requester_session_handoff_bootstrap_v1' ? request : null;
}

export function openSessionRequesterHandoffPreflightBootstrapRpcRequestV1(input: OpenInstalledRequestInput): OpenedHandoffPreflightRequest | null {
  const request = openInstalledRequest(input);
  return request?.kind === 'requester_session_handoff_preflight_bootstrap_v1' ? request : null;
}

export function openSessionRequesterHandoffWorkspaceCaptureRpcRequestV1(input: OpenInstalledRequestInput): OpenedHandoffWorkspaceCaptureRequest | null {
  const request = openInstalledRequest(input);
  return request?.kind === 'requester_session_handoff_workspace_capture_v1' ? request : null;
}

function openInstalledRequest(input: OpenInstalledRequestInput, allowSealedSessionBirth = false): InstalledRequest | null {
  try {
    const parsed = z.union([SessionRequesterBootstrapRpcRequestV1Schema, SessionRequesterHandoffBootstrapRpcRequestV1Schema,
      SessionRequesterHandoffPreflightBootstrapRpcRequestV1Schema, SessionRequesterHandoffWorkspaceCaptureRpcRequestV1Schema]).safeParse(input.request);
    const sealedBirth = allowSealedSessionBirth ? SessionRequesterInstallationSealedBootstrapV1Schema.safeParse(input.request) : null;
    const sealed = sealedBirth?.success ? sealedBirth.data
      : parsed.success && 'kind' in parsed.data.requesterBootstrap ? parsed.data.requesterBootstrap : null;
    if (!sealed || sealed.installationId !== input.installationId
      || parsed.success && (parsed.data.kind === 'requester_session_bootstrap_v1' ? parsed.data.input.executionTarget.machineId
        : parsed.data.input.targetMachineId) !== input.machineId) return null;
    const plaintext = InstallationPlaintextV1Schema.safeParse(
      openInstallationSealedValue(sealed, installedRequestBoxContextV1(input), input.installationXWing));
    if (!plaintext.success || plaintext.data.machineId !== input.machineId
      || plaintext.data.installationId !== input.installationId
      || readInstalledRequestMachineId(plaintext.data.request) !== input.machineId) return null;
    if (!parsed.success) {
      // Pending retains the existing box only. It must contain an already
      // committed Session, never an unbound birth or Workflow credential.
      return sealedBirth?.success && plaintext.data.request.kind === 'requester_session_bootstrap_v1'
        && plaintext.data.request.scope !== 'workflow_trigger' && 'sessionId' in plaintext.data.request.requesterBootstrap
        ? plaintext.data.request : null;
    }
    if (plaintext.data.request.kind !== parsed.data.kind
      || (plaintext.data.request.kind === 'requester_session_bootstrap_v1' && parsed.data.kind === 'requester_session_bootstrap_v1'
        && plaintext.data.request.scope !== parsed.data.scope)
      || createCanonicalJsonSigningInput(plaintext.data.request.input) !== createCanonicalJsonSigningInput(parsed.data.input)) return null;
    return plaintext.data.request;
  } catch { return null; }
}
