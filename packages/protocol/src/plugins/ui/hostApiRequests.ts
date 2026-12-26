import { ExpressionRefV1Schema, LinkedGifExpressionRefV1Schema } from '../../expressions/expressionRefV1.js';
import { MessageReactionV1Schema } from '../../expressions/reactionsV1.js';
import { RegistryAssetMediaTypeV1Schema } from '../../registries/registryAssetPackV1.js';
import {
  PluginUiJsonObjectV1Schema,
  PluginUiQualifiedActionReferenceV1Schema,
  PluginUiSelectActionInputTargetedSubmittedV1Schema,
  type PluginUiJsonObjectV1,
  type PluginUiQualifiedActionReferenceV1,
} from './selectedActionInput.js';
export { PluginUiJsonObjectV1Schema, PluginUiQualifiedActionReferenceV1Schema, PluginUiSelectActionInputTargetedSubmittedV1Schema } from './selectedActionInput.js';
export type { PluginUiJsonObjectV1, PluginUiQualifiedActionReferenceV1, PluginUiSelectActionInputTargetedSubmittedV1 } from './selectedActionInput.js';
import { SESSION_WORK_STATUS_BUCKETS_V1, SESSION_WORK_STATUS_TONES_V1 } from '../../sessions/awareness/presentationV1.js';
import { SessionForkPointSchema } from '../../sessions/forkPoint.js';
import { ConnectedServiceBindingsV2IngressSchema } from '../../connect/connectedServiceBindings.js';
import { ActionExecuteFailureSchema } from '../../actions/actionExecutionResult.js';
import { ExternalActionTargetV1Schema } from '../../actions/externalActionApi.js';
import { WORKFLOW_RUN_START_ACTION_ID_V1 } from '../../actions/actionIds.js';
import { WorkflowProjectTargetV1Schema } from '../../workflows/workflowWorkspaceV1.js';
import { ARTIFACT_CREATE_ACTION_ID_V1 } from '../../artifacts/artifactActionIdsV1.js';
import { ArtifactOwnerV1Schema } from '../../artifacts/artifactOwnerV1.js';
import { ARTIFACT_FOLDER_SET_ACTION_ID_V1 } from '../../prompts/library/artifactFolderActionIdsV1.js';
import { SESSION_APPROVAL_PROFILE_SET_ACTION_ID } from '../../actions/actionPolicyActionIds.js';
import { ApprovalProfileIdV1Schema } from '../../actions/approvalProfileIdV1.js';
import { BrowserBridgeTabReferenceV1Schema } from '../../actions/browserBridgeActions.js';
import { BrowserCaptureComposerContextV1Schema } from '../../browser/context/composerAttachment.js';
import { PluginDiagnosticRemediationV1Schema } from '../../daemon/pluginContributionIntrospection.js';
import * as zMini from '../../zodRuntimePolicy.js';
import { WorkspaceManifestRelativePathSchema } from '../../workspaces/manifestSchema.js';
import { lazyDefinition, lazyZodSchema } from '../../lazyZodSchema.js';
import { AutomationEventSourceInstanceIdV1Schema } from '../../automations/automationEventJsonBoundsV1.js';
import { HealthCheckAlertChannelV1Schema } from '../../deployments/healthCheckSourceV1.js';
import { DeploymentEnvironmentOpenProposedServiceEditV1Schema } from '../../deployments/deploymentEnvironmentContentPatchV1.js';
import { MachineTargetV1Schema } from '../../machines/machineAccessV1.js';
import { NOTIFICATION_NOTIFY_ME_ACTION_ID } from '../../actions/notificationConfigurationActionIds.js';
import { z } from '../../zodRuntimePolicy.js';
import { SessionIdentityAdditionsV1Schema } from '../../sessions/identity/sessionBotV1.js';
import { SessionStartsAsCrewV1Schema } from '../../sessions/creation/sessionSetupBodyV1.js';
import { SessionPromptStackV1Schema } from '../../sessions/context/sessionContextV1.js';
import { AgentExecutionTargetV1Schema } from '../../agents/executionTargetV1.js';
import { SessionModelSelectionSchema } from '../../providers/selection/schemas.js';
import { AgentSessionCompactionAvailabilityV1Schema } from '../../sessions/control/sessionCompactionAvailabilityV1.js';
import { ActionSessionAddressV1Schema } from '../../actions/sessionTargetV1.js';
import { SessionIdSchema } from '../../sessions/idsV1.js';
import { InputPathSchema, readInputPath } from '../../inputs/inputPredicates.js';
import { writeInputPath } from '../../inputs/inputFieldRuntime.js';
import { NativePermissionChoicesV1Schema, NativePermissionChoiceAnswerV1Schema, NativePermissionChoiceAvailabilityV1Schema } from '../../sessions/permissions/respondRpcParamsV1.js';
import { NativePermissionChoiceV1Schema } from '../../sessions/permissions/nativeChoicesV1.js';
import { AgentPermissionIntentV1Schema } from '../../runtime/permissionIntentV1.js';
import { PendingLocalIdSchema } from '../../sessions/pending/pendingLocalId.js';
import { SessionDirectoryIntentV1Schema, SessionDirectoryPathIntentV1Schema } from '../../sessions/creation/sessionDirectoryIntentV1.js';
import { SessionInputForgeEvidenceV1Schema } from '../../sessions/messages/sessionInputForgeEvidenceV1.js';
import { buildSessionInputForgeEvidenceAttachmentValuesV1 } from '../../sessions/messages/sessionInputForgeEvidenceAttachmentV1.js';

import {
  PluginContributionIdentityV1Schema,
  type PluginContributionIdentityV1,
} from '../contributionIdentity.js';
import { PluginIdSchema } from '../pluginId.js';
import { PluginLocalizedStringV2Schema } from '../contributions/publicTypes.js';
import { QualifiedConnectedAccountPurposeV1Schema } from '../../connect/connectedAccountPurposeIdentity.js';
import { PluginContributionLocalIdSchema } from '../contributionIdentity.js';
import {
  QualifiedConnectedAccountIdSchema,
  QualifiedConnectedAccountRefSchema,
} from '../../connect/qualifiedConnectedAccountPersistence.js';
import { PluginUiJsonValueV1Schema, type PluginUiJsonValueV1 } from '../contributions/ui/json.js';
import { isJsonObject } from '../../json/strictJsonValue.js';
import { measureSerializedStrictPluginJsonUtf8Bytes } from '../contributions/strictJsonValue.js';
import { PluginUiHostApiRequestMethodV1Schema } from './hostApiDefinition.js';
import {
  ComposerDecorationResultV1Schema,
  ComposerDecorationSetV1Schema,
  ComposerFocusResultV1Schema,
  ComposerInputLockRequestV1Schema,
  ComposerReadResultV1Schema,
  ComposerRefV1Schema,
  ComposerSnapshotV1Schema,
  ComposerTransactionResultV1Schema,
  ComposerTransactionV1Schema,
} from './composer.js';
import {
  ComposerAttachmentAuthorValueV1Schema,
  ComposerAttachmentValueV1Schema,
  MAX_COMPOSER_ATTACHMENT_INSTANCES_V1,
} from '../../runtime/input/composerAttachmentV1.js';
import {
  ComposerContentHandleV1Schema,
  ComposerContentInspectRequestV1Schema,
  ComposerContentInspectWireResultV1Schema,
  ComposerContentPickMediaRequestV1Schema,
} from '../../runtime/input/composerContentV1.js';
import {
  PLUGIN_UI_INSTANCE_KEY_MAX_UTF8_BYTES_V1,
  PLUGIN_UI_LAUNCH_INPUT_MAX_UTF8_BYTES_V1,
  PLUGIN_UI_SUB_PATH_MAX_UTF8_BYTES_V1,
  PluginUiInstanceKeyV1Schema,
  PluginUiLaunchInputV1Schema,
  PluginUiSubPathV1Schema,
  PluginUiSurfacePresentationV1Schema,
  normalizePluginUiSubPathV1,
} from './semanticCommands.js';
import { PluginUiSurfaceContextV1Schema } from './surfaceContext.js';
import { CurrentUiContextSnapshotV1Schema, PluginUiContextEnrichmentV1Schema } from './currentUiContext.js';
import { SideChatRecordRefV1Schema } from './currentUiContextRoute.js';
import { asProtocolZod } from '../actions/internalProtocolZodAdapter.js';
import {
  PluginUiTargetedContributionOperationV1Schema,
} from './targetedContributions.js';
import { SessionServerStartSpawnDraftV1Schema } from '../../sessions/creation/sessionSpawnNewInputV2.js';
import { ReviewStartInputFieldsSchema, ReviewStartInputSchema } from '../../reviews/reviewStart.js';
import {
  SessionAwarenessLifecycleV1Schema,
  SessionAwarenessOperationalPrimaryV1Schema,
  SessionAwarenessRuntimeV1Schema,
  SessionAwarenessWorkspaceV1Schema,
} from '../../sessions/awareness/projectionV1.js';
import { ScmHostingRepositoryIdentityV1Schema } from '../../scm/hostingRepositoryIdentity.js';
import { ProjectKeyV1Schema, SessionAcceptedWorkspaceV1Schema, SessionAcceptedWorkspaceV2Schema, WorkspaceAddressV1Schema } from '../../workspaces/workspaceRefV1.js';
import { PluginUiNewSessionSeedOriginV1Schema } from './newSessionSeedOrigin.js';
import { VoiceTrackedSessionAddressV1Schema } from '../../sessions/follow/voiceTrackedSessionAddressV1.js';
import { InboxItemAttentionTypeV1Schema } from '../../sessions/follow/sessionFollowPolicyV1.js';
import { PluginUiIconTokenV1Schema } from '../contributions/ui/tokens.js';
import { AutomationEventFilterV1Schema } from '../../automations/automationEventFilterV1.js';
export { PluginUiNewSessionSeedOriginV1Schema, StoredPluginUiNewSessionSeedOriginV1Schema,
  type PluginUiNewSessionSeedOriginV1 } from './newSessionSeedOrigin.js';

/** Event intent. A direct setup request opens the existing native form without submitting it. */
export const PluginUiOpenAutomationEventRequestV1Schema = lazyZodSchema(() => z.strictObject({
  eventRef: asProtocolZod(PluginContributionIdentityV1Schema),
  sourceInstanceId: z.optional(AutomationEventSourceInstanceIdV1Schema),
  monitoringMachineId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  connectedAccount: z.optional(asProtocolZod(QualifiedConnectedAccountRefSchema)),
  setupInput: z.record(z.string(), PluginUiJsonValueV1Schema),
  initialFilter: z.optional(AutomationEventFilterV1Schema),
  newSourceSetup: z.optional(z.literal(true)),
}));
export type PluginUiOpenAutomationEventRequestV1 = z.infer<typeof PluginUiOpenAutomationEventRequestV1Schema>;

/** The mounted Account supplies Home authority; author input supplies only an exact lookup key. */
export const PluginUiRevealSessionInputRequestV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: asProtocolZod(SessionIdSchema),
  localId: PendingLocalIdSchema,
}));
export type PluginUiRevealSessionInputRequestV1 = z.infer<typeof PluginUiRevealSessionInputRequestV1Schema>;

export {
  PLUGIN_UI_INSTANCE_KEY_MAX_UTF8_BYTES_V1,
  PLUGIN_UI_LAUNCH_INPUT_MAX_UTF8_BYTES_V1,
  PLUGIN_UI_SUB_PATH_MAX_UTF8_BYTES_V1,
  PluginUiInstanceKeyV1Schema,
  PluginUiLaunchInputV1Schema,
  PluginUiSemanticCommandV1Schema,
  PluginUiSemanticExecuteActionCommandV1Schema,
  PluginUiSemanticOpenSurfaceCommandV1Schema,
  PluginUiResolvedSemanticCommandV1Schema,
  PluginUiResolvedSemanticExecuteActionCommandV1Schema,
  PluginUiResolvedSemanticOpenSurfaceCommandV1Schema,
  PluginUiSubPathV1Schema,
  normalizePluginUiSemanticCommandV1,
  normalizePluginUiSubPathV1,
} from './semanticCommands.js';
export type {
  PluginUiInstanceKeyV1,
  PluginUiLaunchInputV1,
  PluginUiResolvedSemanticCommandV1,
  PluginUiResolvedSemanticExecuteActionCommandV1,
  PluginUiResolvedSemanticOpenSurfaceCommandV1,
  PluginUiSemanticCommandV1,
  PluginUiSemanticExecuteActionCommandV1,
  PluginUiSemanticOpenSurfaceCommandV1,
  PluginUiSubPathV1,
} from './semanticCommands.js';

export const PluginUiHostApiErrorCodeV1Schema = lazyZodSchema(() => z.enum([
  'unavailable',
  'denied',
  'invalid_payload',
  'unsupported_method',
  'stale_surface',
  'expired_resource',
  'timeout',
  'internal_error',
]));

/**
 * Generic first-terminal result for a mount whose host placement explicitly
 * requested ephemeral input. It is never persisted and carries no authority.
 */
export const PluginUiEphemeralInputSettlementV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('completed'),
    input: PluginUiJsonValueV1Schema,
  }),
  z.strictObject({ kind: z.literal('cancelled') }),
]));
export type PluginUiEphemeralInputSettlementV1 = z.infer<
  typeof PluginUiEphemeralInputSettlementV1Schema
>;
export type PluginUiHostApiErrorCodeV1 =
  z.infer<typeof PluginUiHostApiErrorCodeV1Schema>;

/**
 * A typed mounted-host failure. This is distinct from an Action result: plugin
 * Action JSON is allowed to carry a `code` member with the same spelling.
 */
export const PluginUiHostApiErrorPayloadV1Schema = lazyZodSchema(() => z.strictObject({
  // The deciding owner's code, including domain refusals. The coarse Host API
  // vocabulary above remains available for failures decided at that boundary.
  code: z.string().check(z.trim(), z.minLength(1)),
  layer: z.optional(z.enum(['target', 'accountSelection', 'executionSelection', 'transport', 'source', 'artifact', 'registration', 'policy', 'input', 'approval', 'host'])),
  phase: z.optional(z.enum(['admission', 'preparation', 'activation', 'invocation', 'settlement'])),
  retryable: z.optional(z.boolean()),
  message: z.optional(z.string().check(z.trim(), z.minLength(1))),
  diagnostics: z._default(z.array(z.string().check(z.trim(), z.minLength(1))), []),
  details: z.optional(PluginUiJsonValueV1Schema),
  failureCause: ActionExecuteFailureSchema.shape.failureCause,
  remediation: z.optional(PluginDiagnosticRemediationV1Schema),
  requestId: ActionExecuteFailureSchema.shape.requestId,
  effectAttempted: ActionExecuteFailureSchema.shape.effectAttempted,
}));
export type PluginUiHostApiErrorPayloadV1 =
  z.infer<typeof PluginUiHostApiErrorPayloadV1Schema>;

/**
 * One mount-bound replacement or clear of the caller's semantic current-UI
 * enrichment. The mounted host owns identity binding and opaque command-handle
 * allocation; the author can only send closed semantic data or clear it.
 */
export const PluginUiPublishCurrentUiContextRequestV1Schema = lazyZodSchema(() => z.strictObject({
  enrichment: zMini.nullable(PluginUiContextEnrichmentV1Schema),
}));
export type PluginUiPublishCurrentUiContextRequestV1 =
  z.infer<typeof PluginUiPublishCurrentUiContextRequestV1Schema>;

const ComposerRefV1ZodSchema = lazyZodSchema(() => asProtocolZod(ComposerRefV1Schema));

/** No request payload: resolve the mounted opener, otherwise the focused Composer; absence is null. */
export const PluginUiActiveComposerResultV1Schema = lazyZodSchema(() => zMini.nullable(ComposerRefV1ZodSchema));
export type PluginUiActiveComposerResultV1 =
  z.infer<typeof PluginUiActiveComposerResultV1Schema>;

export const PluginUiReadComposerRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ref: ComposerRefV1ZodSchema,
}));
export type PluginUiReadComposerRequestV1 =
  z.infer<typeof PluginUiReadComposerRequestV1Schema>;
export const PluginUiReadComposerResultV1Schema = lazyZodSchema(() => ComposerReadResultV1Schema);
export type PluginUiReadComposerResultV1 =
  z.infer<typeof PluginUiReadComposerResultV1Schema>;

/** Watch establishment returns through the shared subscription acknowledgement. */
export const PluginUiWatchComposerRequestV1Schema = PluginUiReadComposerRequestV1Schema;
export type PluginUiWatchComposerRequestV1 =
  z.infer<typeof PluginUiWatchComposerRequestV1Schema>;
export const PluginUiWatchComposerEventV1Schema = lazyZodSchema(() => ComposerSnapshotV1Schema);
export type PluginUiWatchComposerEventV1 =
  z.infer<typeof PluginUiWatchComposerEventV1Schema>;

export const PluginUiApplyComposerRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ref: ComposerRefV1ZodSchema,
  transaction: ComposerTransactionV1Schema,
}));
export type PluginUiApplyComposerRequestV1 =
  z.infer<typeof PluginUiApplyComposerRequestV1Schema>;
export const PluginUiApplyComposerResultV1Schema = lazyZodSchema(() => ComposerTransactionResultV1Schema);
export type PluginUiApplyComposerResultV1 =
  z.infer<typeof PluginUiApplyComposerResultV1Schema>;

export const PluginUiFocusComposerRequestV1Schema = PluginUiReadComposerRequestV1Schema;
export type PluginUiFocusComposerRequestV1 =
  z.infer<typeof PluginUiFocusComposerRequestV1Schema>;
export const PluginUiFocusComposerResultV1Schema = lazyZodSchema(() => ComposerFocusResultV1Schema);
export type PluginUiFocusComposerResultV1 =
  z.infer<typeof PluginUiFocusComposerResultV1Schema>;

export const PluginUiSetComposerDecorationsRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ref: ComposerRefV1ZodSchema,
  key: z.string().check(z.trim(), z.minLength(1)),
  decorations: zMini.nullable(ComposerDecorationSetV1Schema),
}));
export type PluginUiSetComposerDecorationsRequestV1 =
  z.infer<typeof PluginUiSetComposerDecorationsRequestV1Schema>;
export const PluginUiSetComposerDecorationsResultV1Schema = lazyZodSchema(() => ComposerDecorationResultV1Schema);
export type PluginUiSetComposerDecorationsResultV1 =
  z.infer<typeof PluginUiSetComposerDecorationsResultV1Schema>;

export const PluginUiAcquireComposerInputLockRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ref: ComposerRefV1ZodSchema,
  request: ComposerInputLockRequestV1Schema,
}));
export type PluginUiAcquireComposerInputLockRequestV1 =
  z.infer<typeof PluginUiAcquireComposerInputLockRequestV1Schema>;

/** Selection is host-bound to the exact Composer and mounted contribution. */
export const PluginUiPickComposerMediaRequestV1Schema = lazyZodSchema(() => z.strictObject({
  ref: ComposerRefV1ZodSchema,
  request: ComposerContentPickMediaRequestV1Schema,
}));
export type PluginUiPickComposerMediaRequestV1 =
  z.infer<typeof PluginUiPickComposerMediaRequestV1Schema>;
export const PluginUiPickComposerMediaResultV1Schema = lazyZodSchema(() => ComposerContentHandleV1Schema);
export type PluginUiPickComposerMediaResultV1 =
  z.infer<typeof PluginUiPickComposerMediaResultV1Schema>;

/** Inspection reads bounded bytes through the incumbent transfer carrier, never a path or transfer session. */
export const PluginUiInspectComposerContentRequestV1Schema = lazyZodSchema(() => z.strictObject({
  handle: ComposerContentHandleV1Schema,
  request: ComposerContentInspectRequestV1Schema,
}));
export type PluginUiInspectComposerContentRequestV1 =
  z.infer<typeof PluginUiInspectComposerContentRequestV1Schema>;
export const PluginUiInspectComposerContentResultV1Schema = lazyZodSchema(() => ComposerContentInspectWireResultV1Schema);
export type PluginUiInspectComposerContentResultV1 =
  z.infer<typeof PluginUiInspectComposerContentResultV1Schema>;

/** Release is idempotent at the transfer-owned stage owner; callers carry only the opaque claim. */
export const PluginUiReleaseComposerContentRequestV1Schema = lazyZodSchema(() => z.strictObject({
  handle: ComposerContentHandleV1Schema,
}));
export type PluginUiReleaseComposerContentRequestV1 =
  z.infer<typeof PluginUiReleaseComposerContentRequestV1Schema>;

/**
 * The shared answer vocabulary for one pending Session permission request.
 * The mounted host maps it through the same decision owner the Session UI's
 * footer uses; it is not a second permission authority.
 */
export const PluginUiSessionPermissionAnswerV1Schema = lazyZodSchema(() => z.enum(['allowOnce', 'allowForSession', 'deny']));
export type PluginUiSessionPermissionAnswerV1 =
  z.infer<typeof PluginUiSessionPermissionAnswerV1Schema>;

/**
 * One pending permission request as the plugin UI sees it: what the Agent wants
 * to run, when it asked, and which answers this viewer may give (empty when the
 * viewer may not approve for this Session).
 */
export const PluginUiSessionPendingPermissionV1Schema = lazyZodSchema(() => z.strictObject({
  requestId: z.string().check(z.trim(), z.minLength(1)),
  toolName: z.string().check(z.trim(), z.minLength(1)),
  summary: z.string(),
  command: z.optional(z.string().check(z.minLength(1))),
  createdAtMs: z.optional(z.number().check(z.int(), z.nonnegative())),
  answers: z.array(PluginUiSessionPermissionAnswerV1Schema),
  nativeChoices: z.optional(NativePermissionChoicesV1Schema),
  nativeChoiceAvailability: z.optional(z.array(NativePermissionChoiceAvailabilityV1Schema)),
  permissionOwnerLabel: z.optional(z.string()),
}));
export type PluginUiSessionPendingPermissionV1 =
  z.infer<typeof PluginUiSessionPendingPermissionV1Schema>;

/**
 * The live state of one Session this Account's client can open. Lifecycle,
 * runtime, operational state, title and workspace are the canonical Session
 * awareness projection's own fields. Work presentation comes from the host's
 * shared Work owner, including report-aware settlement. Both objects are closed.
 */
export const PluginUiSessionStateV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: z.string().check(z.trim(), z.minLength(1)),
  // Exact mounted Account scope, not the client's currently focused Home.
  serverId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  /** Canonical Session selection, independent of catalog presentation and installed availability. */
  agentTarget: z.optional(AgentExecutionTargetV1Schema),
  /** The Session's chosen model with its source, only when the read asks for it and the viewer owns the choice. */
  modelSelection: z.optional(SessionModelSelectionSchema),
  compaction: z.optional(AgentSessionCompactionAvailabilityV1Schema),
  /** Private accepted checkout facts; unknown or ambiguous correspondence remains absent. */
  acceptedWorkspace: z.optional(SessionAcceptedWorkspaceV2Schema),
  title: z.optional(z.string().check(z.minLength(1))),
  /** Catalog presentation only; unknown identity stays absent rather than selecting a default Agent. */
  agent: z.optional(z.strictObject({
    agentId: z.string().check(z.trim(), z.minLength(1)),
    displayName: z.string().check(z.trim(), z.minLength(1)),
    /** Exact package target for the public BrandMark owner, when the catalog knows it. */
    brand: z.optional(z.strictObject({ pluginId: asProtocolZod(PluginIdSchema) })),
  })),
  lifecycle: SessionAwarenessLifecycleV1Schema,
  runtime: SessionAwarenessRuntimeV1Schema,
  /** Positive facts from the admitted Session that can settle a bound Task attempt. */
  taskClaimFacts: z.optional(z.strictObject({
    hostLostAt: z.optional(z.number().check(z.int(), z.nonnegative())),
    questionPending: z.optional(z.literal(true)),
    terminalRunIds: z.optional(z.array(z.string().check(z.minLength(1)))),
  })),
  /** A recorded explicit Stop hold, independent of runner lifecycle. */
  hasExplicitStopHold: z.optional(z.literal(true)),
  operational: SessionAwarenessOperationalPrimaryV1Schema,
  workStatus: z.strictObject({
    state: z.string(),
    bucket: z.enum(SESSION_WORK_STATUS_BUCKETS_V1),
    tone: z.enum(SESSION_WORK_STATUS_TONES_V1),
    attentionType: z.nullable(InboxItemAttentionTypeV1Schema),
    word: z.string(),
    glyph: z.optional(PluginUiIconTokenV1Schema),
  }),
  workspace: zMini.optional(SessionAwarenessWorkspaceV1Schema),
  pendingPermissions: z.array(PluginUiSessionPendingPermissionV1Schema),
  /** Absent on older mounted hosts; absence never means read or empty. */
  hasUnreadMessages: z.optional(z.boolean()),
  latestActivity: z.optional(z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('ready'), text: z.string(), createdAt: z.number().check(z.int(), z.nonnegative()) }),
    z.strictObject({ kind: z.literal('empty') }),
    z.strictObject({ kind: z.literal('hidden') }),
    z.strictObject({ kind: z.literal('unavailable') }),
  ])),
}));
export type PluginUiSessionStateV1 = z.infer<typeof PluginUiSessionStateV1Schema>;

export const PluginUiReadSessionRequestV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: z.string().check(z.trim(), z.minLength(1)),
  /** False omits latestActivity and avoids transcript-tail acquisition; omission preserves full state. */
  includeActivity: z.optional(z.boolean()),
  /** Asked for explicitly, so readers built before this field never receive it. */
  includeModelSelection: z.optional(z.boolean()),
}));
export type PluginUiReadSessionRequestV1 = z.infer<typeof PluginUiReadSessionRequestV1Schema>;
/** `null` is a Session this Account's client cannot reach, never an error. */
export const PluginUiReadSessionResultV1Schema = lazyZodSchema(() => z.nullable(PluginUiSessionStateV1Schema));
export type PluginUiReadSessionResultV1 = z.infer<typeof PluginUiReadSessionResultV1Schema>;

/** Qualified presentation lookup only; Account authority belongs to the mounted host. */
export const PluginUiReadMachineDisplayNameRequestV1Schema = lazyZodSchema(() => z.strictObject({
  serverId: z.string().check(z.trim(), z.minLength(1)),
  machineId: z.string().check(z.trim(), z.minLength(1)),
}));
export type PluginUiReadMachineDisplayNameRequestV1 = z.infer<typeof PluginUiReadMachineDisplayNameRequestV1Schema>;
/** Unknown or out-of-scope identities disclose no Machine content. */
export const PluginUiReadMachineDisplayNameResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('ready'), displayName: z.string() }),
  z.strictObject({ status: z.literal('unavailable') }),
]));
export type PluginUiReadMachineDisplayNameResultV1 = z.infer<typeof PluginUiReadMachineDisplayNameResultV1Schema>;

/**
 * A Session watch is the same bounded invalidation signal as `watchResource`:
 * events are `PluginUiResourceSubscriptionEventV1`, and `readSession` remains
 * the one snapshot authority.
 */
export const PluginUiWatchSessionRequestV1Schema = PluginUiReadSessionRequestV1Schema;
export type PluginUiWatchSessionRequestV1 = z.infer<typeof PluginUiWatchSessionRequestV1Schema>;

export const PluginUiRespondToSessionPermissionRequestV1Schema = lazyZodSchema(() => z.strictObject({
  sessionId: z.string().check(z.trim(), z.minLength(1)),
  requestId: z.string().check(z.trim(), z.minLength(1)),
  answer: z.optional(PluginUiSessionPermissionAnswerV1Schema),
  nativeChoice: z.optional(NativePermissionChoiceAnswerV1Schema),
}).check(z.refine((value) => value.answer !== undefined || value.nativeChoice !== undefined, 'A permission answer is required')));
export type PluginUiRespondToSessionPermissionRequestV1 =
  z.infer<typeof PluginUiRespondToSessionPermissionRequestV1Schema>;

export const PluginUiRespondToSessionPermissionResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('answered'),
    followUp: NativePermissionChoiceV1Schema.shape.followUp,
    errorCode: z.optional(z.string()),
  }),
  z.strictObject({
    status: z.literal('refused'),
    reason: z.enum(['sessionUnavailable', 'requestNotPending', 'answerUnavailable']),
  }),
]));
export type PluginUiRespondToSessionPermissionResultV1 =
  z.infer<typeof PluginUiRespondToSessionPermissionResultV1Schema>;

/**
 * Diagnostic data is part of the public mounted Host API, not a daemon-only
 * introspection record. Keep this grammar beside the request vocabulary so the
 * wire error envelope, mounted UI host, and SDK fixture all decode the exact
 * same author payload.
 */
export {
  PLUGIN_UI_HOST_API_DIAGNOSTIC_MAX_UTF8_BYTES_V1,
  PluginUiHostApiDiagnosticRemediationV1Schema,
  PluginUiHostApiDiagnosticV1Schema,
  type PluginUiHostApiDiagnosticRemediationV1,
  type PluginUiHostApiDiagnosticV1,
} from './hostApiWireDiagnostics.js';

/** The public utility-effect payloads remain strict even though their effects are host-owned. */
export const PluginUiHostApiWriteClipboardRequestV1Schema = lazyZodSchema(() => z.strictObject({
  value: z.string(),
}));
export type PluginUiHostApiWriteClipboardRequestV1 =
  z.infer<typeof PluginUiHostApiWriteClipboardRequestV1Schema>;

export const PluginUiHostApiOpenExternalLinkRequestV1Schema = lazyZodSchema(() => z.strictObject({
  url: z.string(),
}));
export type PluginUiHostApiOpenExternalLinkRequestV1 =
  z.infer<typeof PluginUiHostApiOpenExternalLinkRequestV1Schema>;

/**
 * A destination is always an exact qualified contribution reference. The caller
 * can never smuggle a host route, machine, Resource, or ambient plugin identity
 * through it.
 */
export const PluginUiDestinationReferenceV1Schema = lazyDefinition(() => PluginContributionIdentityV1Schema);
export type PluginUiDestinationReferenceV1 = PluginContributionIdentityV1;

/**
 * The raw mounted host request accepts a bare action string because that string
 * may name either a host ActionSpec or a caller-local contributed Action. Keep
 * it raw: the mounted dispatcher classifies host ActionSpecs before invoking
 * contributed-action normalization. The refinement deliberately preserves the
 * original string instead of trimming it, so the downstream canonical owners
 * retain their existing exact-id semantics.
 */
const PluginUiMountedBareActionReferenceV1Schema = lazyZodSchema(() => z.string().check(z.refine((value) => value.trim().length > 0, 'Mounted Action references must not be blank.')));
export const PluginUiMountedActionReferenceV1Schema = lazyZodSchema(() => z.union([
  PluginUiMountedBareActionReferenceV1Schema,
  asProtocolZod(PluginUiQualifiedActionReferenceV1Schema),
]));
export type PluginUiMountedActionReferenceV1 =
  z.infer<typeof PluginUiMountedActionReferenceV1Schema>;

/**
 * Bind a mounted contributed Action reference to the host-stamped caller.
 *
 * This is intentionally not ActionSpec classification: callers invoke it only
 * after the canonical ActionSpec owner has declined a bare string. A bare
 * reference then belongs to the mounted plugin, while an exact qualified
 * reference preserves its target plugin.
 */
export function normalizePluginUiMountedContributedActionReferenceV1(
  input: unknown,
): PluginUiQualifiedActionReferenceV1 | null {
  const parsed = z.strictObject({
    callerPluginId: asProtocolZod(PluginIdSchema),
    action: PluginUiMountedActionReferenceV1Schema,
  }).safeParse(input);
  if (!parsed.success) return null;

  const reference = typeof parsed.data.action === 'string'
    ? { pluginId: parsed.data.callerPluginId, localId: parsed.data.action }
    : parsed.data.action;
  const normalized = PluginUiQualifiedActionReferenceV1Schema.safeParse(reference);
  return normalized.success ? Object.freeze(normalized.data) : null;
}

/**
 * The mounted open request carries concrete bounded values. It is intentionally
 * not the declarative selector schema below: a renderer cannot turn a document
 * path into a caller-selected route or an arbitrary JSON channel.
 */
export const PluginUiOpenSurfaceRequestV1Schema = lazyZodSchema(() => z.strictObject({
  destination: asProtocolZod(PluginUiDestinationReferenceV1Schema),
  input: zMini.optional(PluginUiLaunchInputV1Schema),
  subPath: zMini.optional(PluginUiSubPathV1Schema),
  /** The page location history holds under `subPath` (a database's root under its Console), as `replacePageLocation`'s. */
  backLocation: zMini.optional(PluginUiSubPathV1Schema),
  instanceKey: zMini.optional(PluginUiInstanceKeyV1Schema),
  presentation: zMini.optional(z.union([PluginUiSurfacePresentationV1Schema, z.literal('temporary')])),
}));
export type PluginUiOpenSurfaceRequestV1 =
  z.infer<typeof PluginUiOpenSurfaceRequestV1Schema>;

/** Open the existing managed-Machine draft from this mount's exact Machine target. */
export const PluginUiOpenManagedMachineConfigurationRequestV1Schema = lazyZodSchema(() => z.strictObject({
  provisioner: asProtocolZod(PluginContributionIdentityV1Schema),
}));
export type PluginUiOpenManagedMachineConfigurationRequestV1 =
  z.infer<typeof PluginUiOpenManagedMachineConfigurationRequestV1Schema>;

/**
 * Navigation only: open a deployment Environment in Happier's Deployments page, optionally one of its
 * receipts, tabs or Settings sections. It grants nothing; the page reads the Environment with the
 * viewer's own access. `serverId` defaults to the mount's active Home; `tab` and `section` are the
 * Environment page's canonical ids, and an unknown one opens Overview or the Settings landing.
 */
export const PluginUiOpenDeploymentRequestV1Schema = lazyZodSchema(() => z.strictObject({
  environmentId: z.string().check(z.trim(), z.minLength(1)),
  serverId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  receiptId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  tab: z.optional(z.string().check(z.trim(), z.minLength(1))),
  section: z.optional(z.string().check(z.trim(), z.minLength(1))),
  proposedServiceEdit: z.optional(DeploymentEnvironmentOpenProposedServiceEditV1Schema),
}));
export type PluginUiOpenDeploymentRequestV1 = z.infer<typeof PluginUiOpenDeploymentRequestV1Schema>;

/**
 * Open Happier's canonical Connected Accounts experience.
 *
 * The request names semantic identity only. It cannot carry an app route,
 * arbitrary query parameters, credential material, or a plugin surface id.
 * Account focus is valid only beside its exact service because connected
 * account ids are qualified by the producing contribution.
 */
/** The mount supplies the checkout. Authors cannot address a filesystem. */
export const PluginUiPickWorkspaceFileRequestV1Schema = lazyZodSchema(() => z.strictObject({}));
export const PluginUiPickWorkspaceFileResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('picked'), relativePath: WorkspaceManifestRelativePathSchema }),
  z.strictObject({ kind: z.literal('cancelled') }),
  z.strictObject({
    kind: z.literal('unavailable'),
    reason: z.enum(['checkout_unavailable', 'outside_checkout']),
  }),
]));
export type PluginUiPickWorkspaceFileResultV1 = z.infer<typeof PluginUiPickWorkspaceFileResultV1Schema>;

export const PluginUiOpenConnectedAccountsRequestV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({}),
  // A purpose names its own services; hosts from before 24 Dec 2026 refuse this form as invalid_payload.
  z.strictObject({ purpose: QualifiedConnectedAccountPurposeV1Schema }),
  z.strictObject({
    service: asProtocolZod(PluginContributionIdentityV1Schema),
    accountId: zMini.optional(asProtocolZod(QualifiedConnectedAccountIdSchema)),
    purpose: zMini.optional(QualifiedConnectedAccountPurposeV1Schema),
  }),
]));
export type PluginUiOpenConnectedAccountsRequestV1 =
  z.infer<typeof PluginUiOpenConnectedAccountsRequestV1Schema>;

/** Account references only. Older hosts acknowledge navigation without a result. */
export const PluginUiOpenConnectedAccountsResultV1Schema = lazyZodSchema(() => z.pipe(
  z.transform(value => value === null ? undefined : value),
  z.optional(z.union([
    z.strictObject({ kind: z.enum(['connected', 'selected']), account: asProtocolZod(QualifiedConnectedAccountRefSchema) }),
    z.strictObject({ kind: z.literal('dismissed') }),
  ])),
));
export type PluginUiOpenConnectedAccountsResultV1 =
  z.infer<typeof PluginUiOpenConnectedAccountsResultV1Schema>;

/**
 * Same-page location and its optional detail source in ordinary host history.
 * Filters and ordering replace the current entry. Opening a detail whose
 * `backLocation` is the current location pushes one entry; further selections
 * within that detail replace it. Back returns to the source and Forward restores
 * the detail, without a separate page-internal Back callback. The host decides
 * history behavior from this declaration; the plugin renders its settled location.
 */
export const PluginUiReplacePageLocationRequestV1Schema = lazyZodSchema(() => z.strictObject({
  subPath: PluginUiSubPathV1Schema,
  backLocation: zMini.optional(PluginUiSubPathV1Schema),
  preserveUnsavedChanges: zMini.optional(z.boolean()),
  /**
   * The caller's own declared page this location presents, when the page shows several of its declared
   * views a lens apart (Tasks and PRs & Issues on one page). The host titles its chrome with that view;
   * absent means the mounted page itself.
   */
  view: zMini.optional(asProtocolZod(PluginContributionLocalIdSchema)),
}));
export type PluginUiReplacePageLocationRequestV1 =
  z.infer<typeof PluginUiReplacePageLocationRequestV1Schema>;

/**
 * The host's settlement: the page location that is now current.
 *
 * It carries no echo of the request and no history fact, because the caller
 * must not be able to conclude anything about navigation it does not own. A
 * caller that replaced to `a` and is told `b` has been superseded and should
 * render `b`.
 */
export const PluginUiReplacePageLocationResultV1Schema = lazyZodSchema(() => z.strictObject({
  subPath: PluginUiSubPathV1Schema,
}));
export type PluginUiReplacePageLocationResultV1 =
  z.infer<typeof PluginUiReplacePageLocationResultV1Schema>;

/** A mount-local fact; the host alone decides whether a departure may continue. */
export const PluginUiSetUnsavedChangesRequestV1Schema = lazyZodSchema(() => z.strictObject({
  isDirty: z.boolean(),
}));
export type PluginUiSetUnsavedChangesRequestV1 = z.infer<typeof PluginUiSetUnsavedChangesRequestV1Schema>;

/** Action dispatch is distinct from navigation and has no destination arm. */
export const PluginUiExecuteActionRequestV1Schema = lazyZodSchema(() => z.strictObject({
  action: PluginUiMountedActionReferenceV1Schema,
  // Action data is admitted by its Action schema and containing transport;
  // the surface-navigation launch budget does not bound an invocation.
  input: zMini.optional(PluginUiJsonValueV1Schema),
  sessionAddress: zMini.optional(ActionSessionAddressV1Schema),
  externalActionTarget: z.optional(ExternalActionTargetV1Schema),
}).check(z.refine(request => request.externalActionTarget === undefined
  || (request.sessionAddress === undefined && request.externalActionTarget.kind === 'machine'), {
  path: ['externalActionTarget'],
  message: 'Machine placement cannot accompany a Session',
})));
export type PluginUiExecuteActionRequestV1 =
  z.infer<typeof PluginUiExecuteActionRequestV1Schema>;

/** Admission for a caller-owned Account effect; it does not invoke a daemon handler. */
export const PluginUiActionAdmissionResultV1Schema = lazyZodSchema(() => z.strictObject({
  admitted: z.boolean(),
}));

/** The host alone chooses the opaque receiving destination; bytes never ride Action JSON. */
export const PluginUiDownloadFileRequestV1Schema = lazyZodSchema(() => z.strictObject({
  action: asProtocolZod(PluginContributionIdentityV1Schema),
  input: PluginUiJsonObjectV1Schema.check(z.refine(value => !Object.prototype.hasOwnProperty.call(value, 'destination'),
    { message: 'Download destination is host-owned' })),
}));
export type PluginUiDownloadFileRequestV1 = z.infer<typeof PluginUiDownloadFileRequestV1Schema>;

/**
 * No-invoke selection names one exact operation already admitted into the
 * mounted target's Host API context. The host matches this JSON value back
 * to that snapshot; it does not treat the request as caller provenance or an
 * arbitrary Action lookup.
 */
// Selector drafts are transient form seeds carried by the Host API envelope.
// Surface launch input uses a separate contract.
const PluginUiSelectionDraftV1Schema = lazyZodSchema(() => z.custom<PluginUiJsonObjectV1>((value) => {
  const parsed = PluginUiJsonValueV1Schema.safeParse(value);
  return parsed.success && isJsonObject(parsed.data);
}, { message: 'Selection draft must be a strict JSON object.' }));

export const PluginUiSelectActionInputTargetedRequestV1Schema = lazyZodSchema(() => z.strictObject({
    operation: PluginUiTargetedContributionOperationV1Schema,
    draft: zMini.optional(PluginUiSelectionDraftV1Schema),
}));
export type PluginUiSelectActionInputTargetedRequestV1 =
  z.infer<typeof PluginUiSelectActionInputTargetedRequestV1Schema>;

/** Exact host-owned no-invoke selection literals. */
const PluginUiSelectActionInputSessionHostActionV1Schema = lazyZodSchema(() => z.strictObject({
  action: z.literal('session.spawn_new'),
  projection: z.enum(['serverStartDraft', 'sessionPlacement']),
}));
const PluginUiSelectActionInputReviewHostActionV1Schema = lazyZodSchema(() => z.strictObject({
  action: z.literal('review.start'),
  projection: z.enum(['executionRunLaunch', 'composition']),
}));
const PluginUiSelectActionInputSessionAddressHostActionV1Schema = lazyZodSchema(() => z.strictObject({
  action: z.literal('session.transcript.get'),
  projection: z.literal('sessionAddress'),
}));
export const PluginUiSelectActionInputHostActionV1Schema = lazyZodSchema(() => z.discriminatedUnion('action', [
  PluginUiSelectActionInputSessionHostActionV1Schema,
  PluginUiSelectActionInputReviewHostActionV1Schema,
  PluginUiSelectActionInputSessionAddressHostActionV1Schema,
]));
export type PluginUiSelectActionInputHostActionV1 =
  z.infer<typeof PluginUiSelectActionInputHostActionV1Schema>;

/**
 * What a seed may declare.
 *
 * Every member is optional and an ABSENT member means "not seeded", never
 * "seeded empty": a caller that only carries a prompt must not clear a directory
 * the reader already chose. Prompt text carries no ceiling because the composer
 * it lands in has none either — a reader may type any length, so refusing a seed
 * of that same text would be a limit protecting nothing.
 *
 * Composer ATTACHMENTS travel as the AUTHOR half only, exactly as they do on a
 * live composer transaction: `{ attachmentLocalId, value }`, and nothing more.
 * A seed cannot state the rest of an attachment record — the qualified
 * contribution identity, the host-resolved type label, the cardinality upsert
 * and the host-minted instance id — because only a MOUNTED composer target
 * resolves those (`createAttachmentAuthorityResolver`/`resolveAttachments`), and
 * minting them here would be a second, unauthoritative attachment owner. So the
 * seed carries the request and the New Session composer applies it AT ITS OWN
 * MOUNT, through that same authority, against the caller's own admitted
 * contributor. Staged media content is deliberately not seedable: its handle is
 * bound to an execution target the seed has not chosen yet.
 */
export const PluginUiNewSessionSeedAttachmentV1Schema = lazyZodSchema(() => z.strictObject({
  // The host qualifies this local id from the CALLER, exactly as it does for a
  // live `attachment.add`. A seed never supplies a plugin or host identity.
  attachmentLocalId: asProtocolZod(PluginContributionLocalIdSchema),
  value: ComposerAttachmentAuthorValueV1Schema,
}));
export type PluginUiNewSessionSeedAttachmentV1 =
  z.infer<typeof PluginUiNewSessionSeedAttachmentV1Schema>;

/**
 * The existing server-start presentation's checkout choice vocabulary.
 *
 * New Session seeding deliberately reuses it instead of declaring another
 * near-identical set of strings: a candidate remains a host-owned placement
 * hint until the real New Session screen accepts one.
 */
export const PluginUiSessionCheckoutIntentV1Schema = lazyZodSchema(() => z.enum([
  'none',
  // Requires the exact active selected operation carried by the public
  // `openNewSession` options. The host executes it before any route handoff;
  // this string alone is never workspace authority.
  'preparedReviewWorkspace',
  'reuseWorkspace',
  'createWorktree',
  'ask',
]));
export type PluginUiSessionCheckoutIntentV1 =
  z.infer<typeof PluginUiSessionCheckoutIntentV1Schema>;

/** One worktree fact carried by the incumbent host-owned placement candidate. */
export const PluginUiSessionPlacementWorktreeV1Schema = lazyZodSchema(() => z.strictObject({
  path: z.string().check(z.trim(), z.minLength(1)),
  branch: z.nullable(z.string()),
  isMain: z.boolean(),
  isCurrent: z.boolean(),
}));
export type PluginUiSessionPlacementWorktreeV1 =
  z.infer<typeof PluginUiSessionPlacementWorktreeV1Schema>;

/**
 * An exact candidate the host may present for a New Session placement.
 *
 * This is the one grammar shared by the incumbent `serverStartDraft`
 * presentation and the seeded-New-Session path. The host returns one checkout
 * after the person selects it.
 */
export const PluginUiSessionPlacementCandidateV1Schema = lazyZodSchema(() => z.strictObject({
  projectKey: ProjectKeyV1Schema,
  serverId: z.string().check(z.trim(), z.minLength(1)),
  machineId: z.string().check(z.trim(), z.minLength(1)),
  rootPath: z.string().check(z.trim(), z.minLength(1)),
  label: z.optional(z.string().check(z.trim(), z.minLength(1))),
  reachable: z.boolean(),
  worktrees: z.array(PluginUiSessionPlacementWorktreeV1Schema),
}));
export type PluginUiSessionPlacementCandidateV1 =
  z.infer<typeof PluginUiSessionPlacementCandidateV1Schema>;

/** Saved checkout choices are read by the mounted New Session host. */
export const PluginUiSessionPlacementProjectQueryV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('saved') }),
  z.strictObject({ kind: z.literal('repository'), repository: ScmHostingRepositoryIdentityV1Schema }),
]));
export type PluginUiSessionPlacementProjectQueryV1 =
  z.infer<typeof PluginUiSessionPlacementProjectQueryV1Schema>;

export const PluginUiNewSessionPlacementV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('exactTarget'),
    serverId: z.string().check(z.trim(), z.minLength(1)),
    machineId: z.string().check(z.trim(), z.minLength(1)),
    directory: z.optional(SessionDirectoryPathIntentV1Schema),
  }),
  z.strictObject({
    kind: z.literal('currentTarget'),
    directory: SessionDirectoryPathIntentV1Schema,
  }),
]));
export type PluginUiNewSessionPlacementV1 =
  z.infer<typeof PluginUiNewSessionPlacementV1Schema>;

/** The configured action whose editable defaults this ordinary draft can save. */
export const PluginUiNewSessionActionDefaultV1Schema = lazyZodSchema(() => z.strictObject({
  pluginId: asProtocolZod(PluginIdSchema),
  configuredActionId: z.string().check(z.trim(), z.minLength(1)),
  // Draft names may be temporarily empty while editing; the save Action admits them.
  label: z.string(),
  launchMode: z.enum(['review', 'start']),
}));
export type PluginUiNewSessionActionDefaultV1 = z.infer<typeof PluginUiNewSessionActionDefaultV1Schema>;

/** Authored copy for the native review of a seeded Session creation. */
export const PluginUiNewSessionCreationReviewV1Schema = lazyZodSchema(() => z.strictObject({
  title: PluginLocalizedStringV2Schema,
  body: PluginLocalizedStringV2Schema,
}));

function isWritableInputPath(input: z.infer<typeof PluginUiJsonObjectV1Schema>, path: string) {
  return readInputPath(writeInputPath(input, path, null), path) === null;
}

const PluginUiNewSessionPostCreateActionV1Schema = lazyZodSchema(() => z.strictObject({
  action: asProtocolZod(PluginUiQualifiedActionReferenceV1Schema),
  input: PluginUiJsonObjectV1Schema,
  /** Dot-separated Action input path that receives the settled Session ID. */
  sessionIdPath: InputPathSchema,
  /** Action input path that receives the text the person sent, which they may have edited in the draft. */
  promptPath: z.optional(InputPathSchema),
}).check(z.refine(intent => isWritableInputPath(intent.input, intent.sessionIdPath),
  { message: 'The Action input path must address a writable field.', path: ['sessionIdPath'] },
), z.refine(intent => intent.promptPath === undefined || isWritableInputPath(intent.input, intent.promptPath),
  { message: 'The Action input path must address a writable field.', path: ['promptPath'] },
)));

/** Bind the admitted intent without mutating the draft input. */
export function bindPluginUiNewSessionPostCreateActionV1(
  intent: z.infer<typeof PluginUiNewSessionPostCreateActionV1Schema>,
  sessionId: string,
  sentPrompt: string,
) {
  const input = intent.promptPath === undefined ? intent.input : writeInputPath(intent.input, intent.promptPath, sentPrompt);
  return { action: intent.action, input: writeInputPath(input, intent.sessionIdPath, sessionId) };
}

const SessionAuthoringOpenSeedV1Schema = lazyZodSchema(() => z.strictObject({
  actionDefault: z.optional(PluginUiNewSessionActionDefaultV1Schema),
  /** An empty name requests the ordinary Session's automatic name. */
  sessionName: z.optional(z.string()),
  initialSessionFacts: zMini.optional(SessionIdentityAdditionsV1Schema),
  promptStack: zMini.optional(SessionPromptStackV1Schema),
  /**
   * Kept as written: a seed that ends where the person types ("…a workflow that ") keeps its
   * trailing space. Whitespace-only text is still refused.
   */
  prompt: z.optional(z.string().check(z.refine(text => text.trim().length > 0, { message: 'Prompt must not be blank.' }))),
  /** Captured screen data becomes the declared current-screen attachment at the seed owner. */
  currentUiContext: z.optional(CurrentUiContextSnapshotV1Schema.check(z.refine(
    value => ComposerAttachmentValueV1Schema.safeParse(value).success,
    { message: 'Current-screen context must fit the Composer attachment value contract.' },
  ))),
  /** Descriptive data admitted through the declared native evidence attachment, never prompt text. */
  forgeEvidence: z.optional(asProtocolZod(SessionInputForgeEvidenceV1Schema).check(z.refine(
    value => buildSessionInputForgeEvidenceAttachmentValuesV1(value)
      .every(card => ComposerAttachmentAuthorValueV1Schema.safeParse(card).success),
    { message: 'Descriptive evidence must fit the Composer attachment value contract.' },
  ))),
  profileId: z.optional(z.string().check(z.trim(), z.minLength(1))),
  /** Qualified by the draft's Home and opened by Session admission when sent. */
  crewId: z.optional(SessionStartsAsCrewV1Schema.shape.crewId),
  agentTarget: z.optional(AgentExecutionTargetV1Schema),
  /** Initial authoring choice; the Session default/policy owner keeps later choices and locks. */
  permissionMode: z.optional(asProtocolZod(AgentPermissionIntentV1Schema)),
  origin: zMini.optional(PluginUiNewSessionSeedOriginV1Schema),
  /**
   * A resolved checkout question, not a concrete checkout draft. The New
   * Session screen owns the eventual worktree name, base ref and persisted
   * `checkoutCreationDraft`; a seed can only state which existing reader
   * choice it needs to present.
   */
  checkoutIntent: z.optional(PluginUiSessionCheckoutIntentV1Schema),
  placement: z.optional(PluginUiNewSessionPlacementV1Schema),
  /** Only the target Session owner allocates a managed path. */
  directoryIntent: z.optional(SessionDirectoryIntentV1Schema),
  /** Suggest saved checkouts in the folder picker when the person opens it. */
  projectQuery: z.optional(PluginUiSessionPlacementProjectQueryV1Schema),
  /**
   * Bounded by the composer's OWN instance ceiling rather than by a number
   * chosen here: a seed that carried more attachments than one composer can
   * hold would be refused by the document owner anyway, and a smaller bound
   * here would refuse a selection the composer could carry.
   *
   * Readonly by contract: the canonical producers build these from readonly
   * delivery plans and hand ownership of no array to the host. The host
   * consumes the seed read-only and freezes the parsed array.
   */
  attachments: z.optional(z.readonly(z.array(PluginUiNewSessionSeedAttachmentV1Schema).check(z.minLength(1), z.maxLength(MAX_COMPOSER_ATTACHMENT_INSTANCES_V1)))),
}).check(z.refine(seed => (seed.attachments?.length ?? 0) + (seed.currentUiContext ? 1 : 0) + (seed.forgeEvidence?.items.length ?? 0) <= MAX_COMPOSER_ATTACHMENT_INSTANCES_V1,
  { message: 'Seeded attachments must fit the Composer attachment instance contract.' }),
  z.refine(seed => !seed.directoryIntent || seed.placement?.directory === undefined
    && (seed.directoryIntent.kind !== 'managed' || seed.checkoutIntent === undefined || seed.checkoutIntent === 'none'),
  { message: 'A directory intent cannot compete with a placement path or request a managed checkout.' }),
  z.refine(seed => seed.crewId === undefined || seed.profileId === undefined,
    { message: 'Select either a Crew or a Preset for this draft.' })));
export const PluginUiNewSessionSeedV1Schema = lazyZodSchema(() => z.safeExtend(SessionAuthoringOpenSeedV1Schema, {
  postCreateAction: z.optional(PluginUiNewSessionPostCreateActionV1Schema),
  creationReview: z.optional(PluginUiNewSessionCreationReviewV1Schema),
  /** The calling plugin's own skills this Session needs. The host qualifies each local id with the caller's plugin. */
  skills: z.optional(z.readonly(z.array(asProtocolZod(PluginContributionLocalIdSchema)).check(z.minLength(1)))),
}));
export type PluginUiNewSessionSeedV1 = z.infer<typeof PluginUiNewSessionSeedV1Schema>;

const SessionNewSessionSeedFailureV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('invalid'), reason: z.enum([
    'seed_invalid', 'seed_empty', 'seed_attachments_uncredited',
  ]) }),
  z.strictObject({ kind: z.literal('unavailable'), reason: z.enum([
    'aborted', 'navigation_unavailable', 'prepared_review_workspace_unavailable', 'origin_unavailable',
  ]) }),
  z.strictObject({ kind: z.literal('stale'), reason: z.literal('host_retired') }),
]));

/** One settlement vocabulary for page and embedded New Session hosts. */
export const SessionNewSessionSeedOutcomeSchema = lazyZodSchema(() => z.union([
  z.strictObject({ kind: z.literal('opened'), dataId: z.nullable(z.string()), draftId: z.string().check(z.minLength(1)) }),
  SessionNewSessionSeedFailureV1Schema,
]));
export type SessionNewSessionSeedOutcome = z.infer<typeof SessionNewSessionSeedOutcomeSchema>;

// The ordinary seed is callable by agents. The tab handoff is received through
// the authenticated Machine's answering-client route.
export const SessionAuthoringOpenV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ seed: SessionAuthoringOpenSeedV1Schema }),
  z.strictObject({
    sourceSession: VoiceTrackedSessionAddressV1Schema,
    /** Editable changes to the copied setup, not an execution request. */
    seed: z.optional(SessionAuthoringOpenSeedV1Schema),
    replay: z.optional(SessionForkPointSchema),
    connectedServices: z.optional(z.nullable(ConnectedServiceBindingsV2IngressSchema)),
  }),
  z.strictObject({
    browserTab: BrowserBridgeTabReferenceV1Schema,
    browserContext: BrowserCaptureComposerContextV1Schema,
    sessionId: z.optional(asProtocolZod(SessionIdSchema)),
  }),
]));
export type SessionAuthoringOpenV1 = z.infer<typeof SessionAuthoringOpenV1Schema>;

/** The Action acknowledges an editable page draft, never a Session or a writable copy. */
export const SessionAuthoringOpenResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ kind: z.literal('opened'), draftId: z.string().check(z.minLength(1)), destination: z.literal('newSession') }),
  z.strictObject({ kind: z.literal('browser_tab_handoff_opened') }),
  SessionNewSessionSeedFailureV1Schema,
  z.strictObject({ kind: z.literal('unavailable'), reason: z.literal('client_unavailable') }),
]));
export type SessionAuthoringOpenResultV1 = z.infer<typeof SessionAuthoringOpenResultV1Schema>;

/**
 * Open the incumbent New Session screen with one author-shaped handoff.
 *
 * This is deliberately a distinct semantic Host API operation. Input
 * selection remains no-invoke and never creates, persists, or navigates to a
 * Session draft as a side effect.
 */
export const PluginUiOpenNewSessionRequestV1Schema = lazyZodSchema(() => z.safeExtend(PluginUiNewSessionSeedV1Schema, {
  /** A Session within the mounted Account. It contributes only its qualified Team model and Agent. */
  teamModelFromSessionId: z.optional(asProtocolZod(SessionIdSchema)),
}));
export type PluginUiOpenNewSessionRequestV1 = z.infer<typeof PluginUiOpenNewSessionRequestV1Schema>;

/**
 * A `canvas` app page opens the host's own Machine picker from the Machine chip it draws (`context().page.machine`).
 * `anchor` is the chip's rectangle in the page's own viewport, so the picker opens beside it; a phone presents it as a
 * sheet. Presentation only: choosing a Machine goes through the host's existing execution-origin Action.
 */
export const PluginUiOpenPageMachinePickerRequestV1Schema = lazyZodSchema(() => z.strictObject({
    anchor: z.optional(z.strictObject({
        x: z.number(),
        y: z.number(),
        width: z.number().check(z.nonnegative()),
        height: z.number().check(z.nonnegative()),
    })),
}));
export type PluginUiOpenPageMachinePickerRequestV1 = z.infer<typeof PluginUiOpenPageMachinePickerRequestV1Schema>;

/**
 * A `canvas` app page's Back: the host takes its own back step for the page (the one its header Back takes), so the
 * page returns to whatever opened it. Offered while `context().page.back` is true.
 */
export const PluginUiPageBackRequestV1Schema = lazyZodSchema(() => z.strictObject({}));
export type PluginUiPageBackRequestV1 = z.infer<typeof PluginUiPageBackRequestV1Schema>;

/** The original null request opens the composer picker. */
export const PluginUiOpenExpressionPickerRequestV1Schema = lazyZodSchema(() => z.nullable(z.strictObject({
    mode: z.literal('react'),
})));
export type PluginUiOpenExpressionPickerRequestV1 = NonNullable<z.infer<typeof PluginUiOpenExpressionPickerRequestV1Schema>>;

/** A pick carries the existing portable reference, or Unicode for insertion into text. */
export const PluginUiExpressionPickV1Schema = lazyZodSchema(() => z.nullable(z.union([
    MessageReactionV1Schema,
    LinkedGifExpressionRefV1Schema,
])));
export type PluginUiExpressionPickV1 = z.infer<typeof PluginUiExpressionPickV1Schema>;

export const PluginUiSuggestExpressionsRequestV1Schema = lazyZodSchema(() => z.strictObject({
    text: z.string(),
    selection: z.strictObject({ start: z.int().check(z.nonnegative()), end: z.int().check(z.nonnegative()) }),
}));
export type PluginUiSuggestExpressionsRequestV1 = z.infer<typeof PluginUiSuggestExpressionsRequestV1Schema>;

export const PluginUiSuggestExpressionsResultV1Schema = lazyZodSchema(() => z.strictObject({
    rows: z.array(z.strictObject({
        key: z.string(),
        label: z.string(),
        choice: MessageReactionV1Schema,
        replacement: z.strictObject({
            start: z.int().check(z.nonnegative()),
            end: z.int().check(z.nonnegative()),
            text: z.string(),
        }),
    })),
}));
export type PluginUiSuggestExpressionsResultV1 = z.infer<typeof PluginUiSuggestExpressionsResultV1Schema>;

export const PluginUiResolveExpressionRequestV1Schema = lazyZodSchema(() => z.strictObject({
    expression: ExpressionRefV1Schema,
    consent: z.optional(z.boolean()),
}));
export type PluginUiResolveExpressionRequestV1 = z.infer<typeof PluginUiResolveExpressionRequestV1Schema>;

export const PluginUiResolveExpressionResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('pack_asset'), mediaType: RegistryAssetMediaTypeV1Schema, contentBase64: z.string() }),
    z.strictObject({ kind: z.literal('linked_gif'), url: z.string(), alt: z.string(), attribution: z.string() }),
    z.strictObject({ kind: z.literal('consent_required') }),
    z.strictObject({ kind: z.literal('unavailable') }),
]));
export type PluginUiResolveExpressionResultV1 = z.infer<typeof PluginUiResolveExpressionResultV1Schema>;

export const PluginUiOpenSideChatRequestV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('existing'), serverId: z.string().check(z.trim(), z.minLength(1)),
    sessionId: asProtocolZod(SessionIdSchema), record: z.optional(SideChatRecordRefV1Schema) }),
  z.strictObject({ kind: z.literal('seed'), seed: PluginUiOpenNewSessionRequestV1Schema, record: z.optional(SideChatRecordRefV1Schema) }),
]));
export type PluginUiOpenSideChatRequestV1 = z.infer<typeof PluginUiOpenSideChatRequestV1Schema>;

/**
 * The source-neutral fact consumed after an admitted review-workspace
 * operation succeeds. The operation's feature protocol remains the owner of
 * every provider-specific result field; New Session reads only this projection.
 */
export const PluginUiPreparedReviewWorkspaceResultV1Schema = lazyZodSchema(() => z.looseObject({
  kind: z.literal('prepared'),
  repositoryPath: z.string().check(z.trim(), z.minLength(1)),
}));
export type PluginUiPreparedReviewWorkspaceResultV1 = z.infer<
  typeof PluginUiPreparedReviewWorkspaceResultV1Schema
>;

export const PluginUiSelectActionInputHostRequestV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('externalActionTarget'), projection: z.literal('machineTarget') }),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal(WORKFLOW_RUN_START_ACTION_ID_V1), projection: z.literal('workflowPlacement') }),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal(ARTIFACT_FOLDER_SET_ACTION_ID_V1), projection: z.literal('artifactFolder') }),
    folderId: z.optional(z.nullable(z.string().check(z.minLength(1)))),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal(ARTIFACT_CREATE_ACTION_ID_V1), projection: z.literal('artifactOwner') }),
    purpose: z.enum(['create', 'copy']),
    owner: z.optional(ArtifactOwnerV1Schema),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('externalActionTarget'), projection: z.literal('projectCheckout') }),
    projectQuery: PluginUiSessionPlacementProjectQueryV1Schema,
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal(SESSION_APPROVAL_PROFILE_SET_ACTION_ID), projection: z.literal('approvalProfile') }),
    approvalProfileId: z.nullable(ApprovalProfileIdV1Schema),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal(NOTIFICATION_NOTIFY_ME_ACTION_ID), projection: z.literal('notificationDestination') }),
    channelId: z.optional(HealthCheckAlertChannelV1Schema.shape.channelId),
    target: z.optional(MachineTargetV1Schema),
  }),
  z.strictObject({
    hostAction: PluginUiSelectActionInputSessionAddressHostActionV1Schema,
    /** Domain-owner eligible addresses; the picker projects these without deciding eligibility. */
    sessionCandidates: z.optional(z.array(ActionSessionAddressV1Schema)),
    /** A submit-input picker reads Home pages under this workspace constraint. */
    sessionCandidateQuery: z.optional(z.discriminatedUnion('workspace', [
      z.strictObject({ workspace: z.literal('any') }),
      z.strictObject({ workspace: z.literal('accepted'), repository: SessionAcceptedWorkspaceV1Schema.shape.repository }),
    ])),
  }).check(z.refine(value => value.sessionCandidates === undefined || value.sessionCandidateQuery === undefined)),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('session.spawn_new'), projection: z.literal('serverStartDraft') }),
    draft: zMini.optional(PluginUiSelectionDraftV1Schema),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('session.spawn_new'), projection: z.literal('sessionPlacement') }),
    projectQuery: PluginUiSessionPlacementProjectQueryV1Schema,
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('review.start'), projection: z.literal('executionRunLaunch') }),
    sessionId: z.string().check(z.minLength(1)),
    serverId: z.optional(z.string().check(z.minLength(1))),
    draft: z.strictObject({
      reviewers: ReviewStartInputFieldsSchema.shape.reviewers,
      instructions: ReviewStartInputFieldsSchema.shape.instructions,
    }),
  }),
  z.strictObject({
    hostAction: z.strictObject({ action: z.literal('review.start'), projection: z.literal('composition') }),
    sessionId: z.string().check(z.minLength(1)),
    serverId: z.optional(z.string().check(z.minLength(1))),
    /** A subject already bound by the caller. The label is display-only and carries no execution authority. */
    capturedSubjectLabel: z.optional(z.string().check(z.trim(), z.minLength(1))),
    /** An incomplete authoring seed; the completed result uses the canonical start schema. */
    draft: PluginUiSelectionDraftV1Schema,
  }),
]));
export type PluginUiSelectActionInputHostRequestV1 =
  z.infer<typeof PluginUiSelectActionInputHostRequestV1Schema>;

/**
 * This two-arm request stays closed: an admitted targeted operation retains
 * its existing contract, while host-owned selections have no Action handle
 * and therefore cannot acquire execution authority.
 */
export const PluginUiSelectActionInputRequestV1Schema = lazyZodSchema(() => z.union([
  PluginUiSelectActionInputTargetedRequestV1Schema,
  PluginUiSelectActionInputHostRequestV1Schema,
]));
export type PluginUiSelectActionInputRequestV1 =
  z.infer<typeof PluginUiSelectActionInputRequestV1Schema>;

function isSelectionDraftFailure(issues: readonly z.core.$ZodIssue[]): boolean {
  // A union lists rejected alternate requests too. Attribute the error to
  // the draft only when a request variant would otherwise have matched.
  return issues.length > 0 && issues.every(issue =>
    issue.path[0] === 'draft'
    || (issue.code === 'invalid_union' && issue.path.length === 0 && issue.errors.some(isSelectionDraftFailure)),
  );
}

export function describePluginUiSelectActionInputRefusalV1(
  issues: readonly z.core.$ZodIssue[],
  requestId: string,
) {
  const details = {
    requestId,
    layer: 'input',
    phase: 'admission',
    ...(isSelectionDraftFailure(issues) ? { field: 'draft' as const } : {}),
  } as const;
  return { code: 'invalid_payload' as const, layer: details.layer, phase: details.phase, requestId, retryable: false, details };
}

/** Session alone projects this no-invoke settlement. */
export const PluginUiSelectActionInputServerStartDraftV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('serverStartDraft'),
  draft: SessionServerStartSpawnDraftV1Schema,
}));
export type PluginUiSelectActionInputServerStartDraftV1 =
  z.infer<typeof PluginUiSelectActionInputServerStartDraftV1Schema>;

/** Credential selection only; the host admits the complete review input before settlement. */
const PluginUiSelectActionInputExecutionRunLaunchV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('executionRunLaunch'),
  input: z.strictObject({
    secretReferenceOverlay: ReviewStartInputFieldsSchema.shape.secretReferenceOverlay,
    teamCredentialModel: ReviewStartInputFieldsSchema.shape.teamCredentialModel,
    teamCredentialSessionBindingConsent: ReviewStartInputFieldsSchema.shape.teamCredentialSessionBindingConsent,
  }),
}));

/** Exact no-invoke settlements, targeted submission, or cancellation. */
export const PluginUiSelectActionInputResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('machineTarget'),
    target: MachineTargetV1Schema,
    machineDisplayName: z.nullable(z.string()),
  }),
  z.strictObject({
    kind: z.literal('approvalProfile'),
    profileId: z.nullable(ApprovalProfileIdV1Schema),
    label: z.string().check(z.trim(), z.minLength(1)),
  }),
  z.strictObject({ kind: z.literal('notificationDestination'), channel: HealthCheckAlertChannelV1Schema }),
  z.strictObject({ kind: z.literal('workflowPlacement'), project: WorkflowProjectTargetV1Schema }),
  z.strictObject({ kind: z.literal('artifactFolder'), folderId: z.nullable(z.string().check(z.minLength(1))) }),
  z.strictObject({ kind: z.literal('artifactOwner'), owner: z.nullable(ArtifactOwnerV1Schema), label: z.string().check(z.minLength(1)) }),
  z.strictObject({ kind: z.literal('sessionPlacement'), candidate: PluginUiSessionPlacementCandidateV1Schema }),
  z.strictObject({ kind: z.literal('projectCheckout'), checkout: WorkspaceAddressV1Schema }),
  z.strictObject({ kind: z.literal('sessionAddress'), session: ActionSessionAddressV1Schema }),
  PluginUiSelectActionInputTargetedSubmittedV1Schema,
  PluginUiSelectActionInputServerStartDraftV1Schema,
  PluginUiSelectActionInputExecutionRunLaunchV1Schema,
  z.strictObject({ kind: z.literal('reviewComposition'), input: ReviewStartInputSchema }),
  z.strictObject({ kind: z.literal('cancelled') }),
]));
export type PluginUiSelectActionInputResultV1 =
  z.infer<typeof PluginUiSelectActionInputResultV1Schema>;

/**
 * A selector is a JSON-pointer-shaped reference into an already admitted
 * declarative document. It names no value itself; evaluating it remains the
 * declarative-document owner's job.
 */
export const PLUGIN_UI_DECLARATIVE_VALUE_PATH_MAX_UTF8_BYTES_V1 = 1_024;
export const PluginUiDeclarativeValuePathV1Schema = lazyZodSchema(() => z.string().check(z.trim(), z.minLength(1), z.superRefine((value, ctx) => {
  if (!value.startsWith('/')) {
    ctx.addIssue({
      code: "custom",
      message: 'Declarative UI value paths must be JSON-pointer-shaped absolute paths.',
    });
  }
  if (new TextEncoder().encode(value).byteLength > PLUGIN_UI_DECLARATIVE_VALUE_PATH_MAX_UTF8_BYTES_V1) {
    ctx.addIssue({
      code: "custom",
      message: `Declarative UI value path exceeds the ${PLUGIN_UI_DECLARATIVE_VALUE_PATH_MAX_UTF8_BYTES_V1}-byte UTF-8 limit.`,
    });
  }
})));
export type PluginUiDeclarativeValuePathV1 =
  z.infer<typeof PluginUiDeclarativeValuePathV1Schema>;

export const PluginUiDeclarativeOpenSurfaceSelectorV1Schema = lazyZodSchema(() => z.strictObject({
  destination: asProtocolZod(PluginUiDestinationReferenceV1Schema),
  inputPath: z.optional(PluginUiDeclarativeValuePathV1Schema),
  subPathPath: z.optional(PluginUiDeclarativeValuePathV1Schema),
  instanceKeyPath: z.optional(PluginUiDeclarativeValuePathV1Schema),
}));
export type PluginUiDeclarativeOpenSurfaceSelectorV1 =
  z.infer<typeof PluginUiDeclarativeOpenSurfaceSelectorV1Schema>;

export const PluginUiDeclarativeExecuteActionSelectorV1Schema = lazyZodSchema(() => z.strictObject({
  action: asProtocolZod(PluginUiQualifiedActionReferenceV1Schema),
  inputPath: z.optional(PluginUiDeclarativeValuePathV1Schema),
}));
export type PluginUiDeclarativeExecuteActionSelectorV1 =
  z.infer<typeof PluginUiDeclarativeExecuteActionSelectorV1Schema>;

export const PluginUiHostApiRequestEnvelopeV1Schema = lazyZodSchema(() => z.strictObject({
  version: z.literal(1),
  requestId: z.string().check(z.trim(), z.minLength(1)),
  surface: PluginUiSurfaceContextV1Schema,
  method: PluginUiHostApiRequestMethodV1Schema,
  payload: zMini.optional(PluginUiJsonValueV1Schema),
}));
export type PluginUiHostApiRequestEnvelopeV1 =
  z.infer<typeof PluginUiHostApiRequestEnvelopeV1Schema>;

/**
 * The one response boundary between a mounted host and its physical
 * transports. `kind`, rather than a member of author-controlled JSON, decides
 * whether a request succeeded or failed.
 */
export const PluginUiHostApiResponseEnvelopeV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({
    version: z.literal(1),
    requestId: z.string().check(z.trim(), z.minLength(1)),
    surface: PluginUiSurfaceContextV1Schema,
    method: PluginUiHostApiRequestMethodV1Schema,
    kind: z.literal('result'),
    payload: PluginUiJsonValueV1Schema,
  }),
  z.strictObject({
    version: z.literal(1),
    requestId: z.string().check(z.trim(), z.minLength(1)),
    surface: PluginUiSurfaceContextV1Schema,
    method: PluginUiHostApiRequestMethodV1Schema,
    kind: z.literal('error'),
    payload: PluginUiHostApiErrorPayloadV1Schema,
  }),
  z.strictObject({
    version: z.literal(1),
    requestId: z.string().check(z.trim(), z.minLength(1)),
    surface: PluginUiSurfaceContextV1Schema,
    method: PluginUiHostApiRequestMethodV1Schema,
    kind: z.literal('ack'),
    payload: zMini.optional(PluginUiJsonValueV1Schema),
  }),
]));
export type PluginUiHostApiResponseEnvelopeV1 =
  z.infer<typeof PluginUiHostApiResponseEnvelopeV1Schema>;
