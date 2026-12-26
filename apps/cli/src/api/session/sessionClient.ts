import { isAxiosError } from 'axios';
import { readSessionAccessGrants } from '@/api/sessionAccessGrantEnvelopeHost';
import type { SessionLifecycleStateReason } from '@happier-dev/protocol/sessions/control/sessionLifecycleStateReason';
import { isSessionTranscriptKeptOutsideHomeV1 } from '@happier-dev/protocol/sessions/external/operationV1';
import { updateMetadataWithExternalSessionObservedProgress } from './external/backgroundFollow/externalSessionBackgroundFollowMetadata';
import type { AccountCatalog } from '../client/accountCatalogChangePlan';
import { projectSessionRuntimeIssueMetadataV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueMetadataV1';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { resolveCatalogAgentRequestCoverageOptions } from '@/agent/catalog/registry';
import { bindToHostedSessionScope, onHostedSessionHandover, readHostedSessionScope, sessionProcessEnvironment, sessionWorkingDirectory } from '@/agent/runtime/lifecycle/hostedSessionScope';
import type { ObserveProtectedSessionLiveSettings, ProtectedSessionLiveSettings, SessionHostRequesterSettings } from '@/agent/runtime/lifecycle/sessionHostRequesterSettings';
import { applySessionRoleChange, createPermissionModeIntentFact, type PublishSessionOwnerRuntimeFacts, type SessionOwnerRuntimeFacts } from '@/agent/runtime/identity/metadata/ownerRuntimeFacts';
import { RoleActionRefusalV1 } from '@happier-dev/protocol/prompts/roles/accountRoleActions';
import { SESSION_ROLE_NOT_SAVED_V1, SESSION_ROLE_SAVED_BY_REQUESTER_V1, SessionRoleEditSchema } from '@happier-dev/protocol/prompts/roles/sessionRoleEditV1';
import { SessionRoleConfigurationV1Schema } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { createSessionUsageLimitRecoveryRuntime } from '@/session/usageLimitRecoveryControls/createSessionUsageLimitRecoveryRuntime';
import { createDiscussionActionDeps } from '@/discussions/discussionActionDeps';
import { materializeDiscussionInputAttachments, DiscussionAttachmentPreparationError,
    type DiscussionAttachmentDispatchInput, type DiscussionAttachmentDispatchResult } from '@/discussions/materializeDiscussionInputAttachments';
import { admitSessionStructuredInputV1 } from '@/session/services/admitSessionStructuredInputV1';
import { readSessionAttachmentDescriptorsV1 } from '@happier-dev/protocol/messages/structured/sessionAttachmentsInputV1';
import { resolveSessionTransportContext } from '@/session/services/resolveSessionTransportContext';
import { readProtectedSessionDataKeyScope } from '../client/openSessionDataEncryptionKey';
import { tryDecryptSessionOwnerMetadataView } from '@/session/transport/encryption/sessionEncryptionContext';
import { resolveUsageLimitRecoveryEnabled } from '@/features/usageLimitRecoveryFeatureGate';
import { resolveAccountSettingsScopeKeyForToken } from '@/settings/accountSettings/accountSettingsScopeKey';
import { createSessionTurnBeginPublication } from '@happier-dev/agent-session-host/sessionTurnPublication';
import { SessionTurnPublicationRejectedError } from './client/transport/mutations/deliverSessionTurnMutation';
import { logger } from '@/ui/logger'
import { registerSessionQuestionAnswerDelivery } from '@/agent/permissions/sessionQuestionAnswerDelivery';
import { SessionMessageV1Schema, type SessionMessageV1 } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { decodeBase64, decrypt } from '@/api/encryption';
import { readOrCreateDeviceLocalSecretStorage } from '@/daemon/deviceLocalSecretStorage';
import { AgentStateRequestSettlementSchema, applyAgentStateRequestSettlement, buildAgentStateRequestSettlement } from './agentStateRequestSettlement';
import { registerPersonChoices } from './client/registerPersonChoices';
import { registerPluginCatalogSignal } from './client/registerPluginCatalogSignal';
import { createDaemonPluginToolCatalogReader } from '@/mcp/server/daemonPluginToolCatalogReader';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import { deriveSessionGitIdentityKeyV1 } from '@happier-dev/protocol/scm/sessionGitIdentityV1';
import { createSessionRpcAuthorization } from './client/sessionRpcAuthorization';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readLastStoredOtherSender, readLastStoredTypedSender, readRelayedSender, readTypedSender, readWhetherOthersWrote } from '@/session/services/transcript/typedSender';
import { readActiveForegroundAgentRequests, readForegroundAgentRequestFollowEvent } from '@/agent/permissions/activeForegroundRequests';
import type { SessionActivityChangedResult } from '@/daemon/sessions/sessionActivityChangedContract';
import type { SessionPersonalFollowCommit, SessionProviderInputConsumer } from './sessionClientPort';
import type { CommittedTranscriptOriginal } from './transcriptPort';
import { captureSessionFollowRuleSourceEvidence, captureSemanticSessionFollowRuleSourceEvidence, readSessionFollowSemanticSourceEvent } from '@/agent/runtime/session/follow/sessionFollowRuleSourceEvidence';
import { hasEffectiveSessionGoalChange } from '@/session/goalControls/commitGoalFollowOccurrence';
import { projectSessionAwarenessV1 } from '@happier-dev/protocol/sessions/awareness/projectV1';
import { readSessionWorkStateV1FromMetadata } from '@happier-dev/protocol/sessions/work/state/sessionWorkStateV1';
import type { SessionTurnFactsV1 } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { WORKFLOW_ANSWER_META_KEY_V1 } from '@happier-dev/protocol/sessions/messages/sessionMessageMeta';
import type { FollowEventV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { resolveAgentRequestKind } from '@happier-dev/protocol/activity/agentRequestSummary';
import { registerSensitiveDiagnosticValues } from '@happier-dev/protocol/bugs/reports/redaction';
import { isAgentStateRequestCoveredByCompletedRequests } from '@happier-dev/agents';
import { applyPermissionModeIntentSessionMetadata } from '@happier-dev/agents/session/state/metadataWriters';
import type { SessionPersonChoicesV1 } from '@happier-dev/protocol/sessions/control/sessionPersonChoicesV1';
import { SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1, projectSessionFollowRuleSharedSourceEvidenceV1, readSessionFollowTerminalSourceTurnV1, SessionFollowRuleSourceEvidenceV1Schema, type SessionFollowRuleSourceEvidenceV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowRuleOccurrenceV1';
import type { SessionFollowTerminalTurnV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowFrontierV1';
import type { SessionFollowTerminalAckFactsV1 } from '@happier-dev/protocol/sessions/follow/accountFollow';
import type { QuestionSessionSnapshot } from '@/agent/permissions/sessionQuestionManager';
import { readSessionManagerSessionIdV1 } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { readSessionAnswersWorkerQuestionsV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { resolveSessionAutoResumeAdmissionV1 } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { deriveKey } from '@/utils/deriveKey';
import { createExternalActionAuthorizedRequestHeaders } from '@/api/externalActionExecutionAuthorization';
import { createHash, randomUUID } from 'node:crypto'
import {
    createSessionActionConfirmationAdapter,
    retireRecoveredSessionActionConfirmations,
    type SessionActionConfirmationRuntimeBinding,
} from '@/session/actions/approvals/sessionActionConfirmation';
import { EventEmitter } from 'node:events'
import { isDeepStrictEqual } from 'node:util';
import { Socket } from 'socket.io-client'
import { AgentState, ClientToServerEvents, Metadata, ServerToClientEvents, Session, Update, UserMessage } from '../types'
import { keepSessionStartLimits } from './keepSessionStartLimits';
import type { OwnConversationAddress } from './readOutsideConversation';
import { readReplaySeedV1FromMetadata } from '@/agent/runtime/replaySeed/replaySeedV1';
import { AsyncLock } from '@happier-dev/agent-session-host/asyncLock';
import { RpcHandlerManager } from '../rpc/RpcHandlerManager';
import { readSessionOwnerTupleBasis, shouldSyncSessionSnapshotOnConnect, type AppliedSessionOwnerTuple,
    type OpenedSessionStateSnapshot, type OpenedSessionStateVersions } from './snapshotSync';
import { createSessionTranscriptStoredContentUnavailableError } from './sessionTranscriptStoredContentUnavailable';
import { TranscriptOpenedAgentStateV1Schema, TranscriptOpenedSharedMetadataV1Schema } from '@happier-dev/protocol/actions/actionSpecs';
import { projectSessionSharedMetadataV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import type { TranscriptOpenedSharedMetadataV1 } from '@happier-dev/protocol';
import { isExecutionRunActive, type ExecutionRunSessionUpdateState } from '@happier-dev/protocol/execution/runs/responseSchemas';
import {
    commitSessionMetadataTupleOnSocketWithAck,
    updateSessionRuntimeActivityProjectionWithAck,
} from './stateUpdates';
import {
    readSessionKeyRuntimeTupleSnapshot,
    readSessionMetadataSharedEditorTupleSnapshot,
    readSessionMetadataTupleWriterSnapshot,
    updateSessionMetadataEnvelopeTupleWithRetry,
    type SessionMetadataEnvelopeTupleSnapshot,
    type SessionMetadataSharedEditorSnapshot,
    type SessionMetadataMutationContext,
} from '@/session/metadata/updateSessionMetadataWithRetry';
import { classifyTransportErrorToProbeResult } from '@/api/connection/classifyTransportErrorToProbeResult';
import { REQUESTER_ADMITTED_FACTS_UNAVAILABLE } from '@/agent/runtime/session/process/agentRuntimeDaemonServiceProtocol';
import { PluginError } from '@happier-dev/cli-common/plugins/errors';
import { SessionInputDispatchAdmissionError } from './sessionInputDispatchAdmissionError';
import type { ACPMessageData, ACPProvider, SessionEventMessage } from './sessionMessageTypes';
import {
    DEFAULT_MANAGED_CONNECTION_POLICY,
    readManagedConnectionFailureError,
    type ManagedConnectionState,
    type ManagedConnectionSupervisor,
    type ReadinessProbeResult,
} from '@happier-dev/connection-supervisor';
import type { HappyMcpExecutionRunService } from '@/mcp/startHappyServer';
import { createEventShapeLoggerForLog } from '@/diagnostics/eventShapeForLog';
import { mergeVoiceAgentRunMetadataFromExecutionRun } from './voiceAgentRunMetadataV1';
import {
    createSessionClientTranscriptApi,
    type SessionClientTranscriptApi,
    type SessionInputTransformBeforeCommitResult,
} from './client/transcript/sessionClientTranscriptApi';
import { findPersistedSessionUserMessageAdmission } from './client/transcript/sessionUserMessageAdmissionRejoin';
import { observeSessionFollowHumanInputCommit, prepareSessionFollowHumanInputMetadata } from './client/transcript/sessionFollowHumanInputOccurrence';
import type { SendAgentSessionMediaCommittedRequest } from './client/transcript/sessionMediaBridge';
import type { SessionStructuredInputAdmissionPolicyV1 } from '@/session/services/admitSessionStructuredInputV1';
import type { EphemeralSendOutcome } from './client/transcript/ephemeralSendOutcome';
import type { CommittedTranscriptMessageOptions, CommittedTranscriptUserMessageOptions } from './transcriptPort';
import type { TurnAssistantTextSnapshotStore } from './turns/assistantTextSnapshot';
import { createTurnAssistantTextSnapshotStore } from './turns/assistantTextSnapshotStore';
import { prepareInstalledRequesterAccountActionContext } from '@/daemon/sessionEncryption/requesterAccountActionProjection';
import { createCurrentMachineExecutionOriginContextResolver } from '@/api/machine/resolveCurrentMachineExecutionOriginContext';
import { createCliActionExecutorFromCredentials } from '@/session/actions/createCliActionExecutorFromCredentials';
import {
    registerSessionClientRuntimeHandlers,
} from './client/executionRuns/registerSessionClientRuntimeHandlers';
import type { ExecutionRunHostDisposeReason } from '@/agent/runtime/bridges/executionRun/executionRunBridgeContract';
import type { BrowserDaemonControlRoutes } from '@/daemon/browser/control/routes';
import type { BrowserContextRoutes } from '@/daemon/browser/context/routes';
import type { BrowserAutomationRoutes } from '@/daemon/browser/automation/routes';
import type { BrowserUiAutomationRouteOwner } from '@/daemon/runtimeActionExecutor';
import type { BrowserDiagnosticsActionRoutes } from '@/daemon/browser/diagnostics/actionRoutes';
import type { BrowserRecordingRoutes } from '@/daemon/browser/recording/routes';
import type {
    BrowserRecordingComposerAttachInput,
    BrowserRecordingComposerAttachResult,
} from '../../daemon/recording/attachToComposer';
import type { LocalServicesRuntimeActionRoutes } from '@/daemon/local/services/actions/runtimeActionExecutor';
import type { DaemonPeerMediationObservabilityRuntimeActionContext } from '@/daemon/peer/mediation/observability/runtimeActionExecutor';
import type { SimulatorPreviewRoutes } from '@/daemon/devices/simulator/previewRoutes.types';
import { readServerIdentityIdFromFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import type { SessionRuntimeControls } from '@/rpc/handlers/sessionControls';
import {
    createSessionClientExecutionRunService,
} from './client/executionRuns/createSessionClientExecutionRunService';
import {
    initializeSessionClientConnection,
} from './client/transport/initializeSessionClientConnection';
import type { SessionClientConnectionContractResult } from './client/transport/sessionClientConnectionContract';
import { ensureSessionConnectionSupervisionActive } from './connection/ensureSessionConnectionSupervisionActive';
import { isRetryableHomeOperationError } from '@/api/client/retryHomeOperation';
import {
    createSessionClientInteractionApi,
    type ExecutionRunPendingInputBinding,
    type SessionClientInteractionApi,
} from './client/transport/sessionClientInteractionApi';
import { syncSessionSnapshotFromServer } from './client/transport/syncSessionSnapshotFromServer';
import { createSessionClientUsageObservationPublisher } from './client/createSessionClientUsageObservationPublisher';
import type {
    AccountUpdatesSocket,
    SessionClientServerBinding,
    SessionClientTransport,
} from './client/transport/sessionClientTransport';
import {
    createSessionClientRecoveryRuntime,
    type SessionClientRecoveryRuntime,
} from './client/lifecycle/createSessionClientRecoveryRuntime';
import { accountWakeMayChangeSkillRules, accountWakeNeedsHostChangesRead, registerAccountWakeConsumer, type SessionCatchUpRequest } from './sessionChangesSyncOnConnect';
import { createSessionClientMaterializationRuntime } from './client/lifecycle/createSessionClientMaterializationRuntime';
import { buildDurableOutboundSessionMessagePayload, buildOutboundSessionMessagePayload } from './client/transport/outboundSessionMessagePayload';
import { redactTranscriptSecrets, registerSessionTranscriptSecret } from './client/transport/transcriptSecretRedaction';
import { createSessionClientUpdateRuntime } from './client/transport/createSessionClientUpdateRuntime';
import {
    createRuntimeSessionClientDurableMutationOutbox,
    type AcceptedPendingSettlementAttempt,
    type RuntimeSessionClientDurableMutationOutbox,
    type RuntimeSessionTurnMutationV1,
} from './client/transport/mutations/createRuntimeSessionClientDurableMutationOutbox';
import { applySessionRuntimeControls } from './sessionRuntimeControls';
import { updateAgentStateBestEffort } from './sessionWritesBestEffort';
import {
    createTranscriptMessageAppendMutation,
    createVoiceAgentTranscriptTurnMutation,
    resolveRuntimeActivitySnapshotMutationId,
    type RegisteredSessionStateFieldMutationV1,
    type SessionClientDurableMutationSocket,
} from './client/transport/mutations/sessionClientDurableMutationTypes';
import {
    applyRegisteredSessionStateFieldMutationToMetadata,
    resolveRegisteredSessionStateFieldMutationSettlement,
} from './client/transport/mutations/applyRegisteredSessionStateFieldMutation';
import {
    CommittedUserMessageSeqTracker,
    type CommittedUserMessageSeqListener,
} from './committedUserMessageSeqTracker';
import { fetchCommittedTranscriptIdentitySnapshot, fetchCommittedTranscriptLocalIdBaseline, fetchEarliestCommittedUserMessageLocalId } from './transcriptQueries';
import { getSessionCommittedTranscriptLocalIds } from '@happier-dev/agent-session-host/committedTranscriptLocalIdBaseline';
import { readSidechainId } from './outbound/shared';
import { fetchEncryptedTranscriptMessagesPage } from '@/session/replay/fetchEncryptedTranscriptMessages';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readCommittedLaunchOwnerProof } from '@/agent/runtime/sessionAttachPayload';
import type { AdmittedSessionOwnerRead } from '@/daemon/agentIsolation/agentIsolationAccountCustody';
import { registerLocalSessionRpcTarget } from '@/session/transport/rpc/localSessionRpcChannel';
import { SESSION_CAPABILITY_NOTICE_SIDECAR_KEY } from '@happier-dev/protocol/sessions/messages/sessionCapabilityNoticeV1';
import { hasStoredSessionCredentialProvenance, readPublishedDaemonProcessBirth } from '@/persistence';
import { resolveCliAccountScopedPredecessorMaterial } from '@/auth/accountScopedCryptoMaterial';
import { readStartedByArg } from '@/cli/readStartedByArg';
import { buildSessionRunnerUnavailableRefusal } from '@happier-dev/protocol/rpcErrors';
import { findTranscriptEncryptedMessageByLocalIdV2 } from './transcriptMessageLookup';
import {
    mergeLocallyConsumedUserMessageSeqsV1,
    readLocallyConsumedUserMessageSeqsV1,
} from './deliveredUserMessageSeq';
import {
    catchUpSessionMessagesViaPort,
} from './client/lifecycle/startupCatchUpRuntime';
import {
    AgentStateRequestStore,
    AgentStateResponseTargetDispatcher,
    retireCompletedRequestHistory,
    type PermissionResponseClaim,
} from '@/agent/permissions/agentStateRequestStore';
import { HAPPIER_ACTION_REQUEST_SOURCE } from '@/agent/permissions/requestKind';
import type {
    LegacyHostSessionSystemRecord as SessionSystemRecord,
    LegacyHostSessionSystemRecordUpsertRequest as SessionSystemRecordUpsertRequest,
    SessionTurnMutationV1,
    SessionOwnerMetadataV1,
    SessionMetadataPublisherPreconditionV1,
    AccountEncryptionCurrentnessResponse,
    SessionPermissionMediationRecordIdentityV1,
    SessionPermissionMediationRecordListQuery,
    SessionPermissionMediationRecordPruneRequest,
    SessionPermissionMediationRecordStored,
    SessionPermissionMediationRecordWriteRequest,
    ComposerAttachmentInputV1,
} from '@happier-dev/protocol';
import {
    notifyComposerAttachmentsAfterMessageAccepted,
    type ComposerAttachmentMessageAcceptedNotifier,
} from '@/session/composer/notifyComposerAttachmentsAfterMessageAccepted';
import { AccountSettingsV2GetResponseSchema } from '@happier-dev/protocol/account/settings/accountSettingsApiV2';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { resolveAutonomousExchangeAfterTurnsV1 } from '@happier-dev/protocol/sessions/messages/autonomousExchangeV1';
import type { DiscussionAddressV1 } from '@happier-dev/protocol/discussions/references';
import { SESSION_PUBLISHER_AUTHORITY_CHECK_EVENT, SESSION_RUNTIME_ACTIVITY_CLOSE_EVENT, SessionPublisherAuthorityCheckAckSchema, SessionPublisherAuthorityCheckRequestSchema, SessionRuntimeActivityCloseAckSchema, SessionRuntimeActivityCloseRequestSchema } from '@happier-dev/protocol/sessions/runtime/activity/transport';
import { SESSION_METADATA_LAYOUT_VERSION_V1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { SessionActionConfirmationsV1Schema, SessionActionConfirmationResponseTargetV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionActionConfirmationsV1';
import { SessionMessageAcceptedDeliveryFactsV1StoredSchema, type SessionMessageAcceptedDeliveryContentV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';
import { SessionRuntimeActivitySnapshotSchema, SessionRuntimeScheduledWakeSchema, type SessionRuntimeScheduledWake } from '@happier-dev/protocol/sessions/runtime/activity/sessionRuntimeActivity';
import { SESSION_FOLLOW_OBSERVE_PENDING_EVENT_V1, SESSION_FOLLOW_ACKNOWLEDGE_EVENT_V1, SessionFollowObservePendingRequestV1Schema, SessionFollowObservePendingResponseV1Schema, SessionFollowAcknowledgeRequestV1Schema, SessionFollowAcknowledgeResponseV1Schema, type SessionFollowObservePendingRequestV1, type SessionFollowObservePendingResponseV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowTransportV1';
import { ACCOUNT_VOICE_FOLLOW_OBSERVE_PENDING_EVENT_V1, ACCOUNT_VOICE_FOLLOW_ACKNOWLEDGE_EVENT_V1, AccountVoiceFollowObservePendingRequestV1Schema, AccountVoiceFollowObservePendingResponseV1Schema, AccountVoiceFollowAcknowledgeRequestV1Schema, AccountVoiceFollowAcknowledgeResponseV1Schema } from '@happier-dev/protocol/sessions/follow/accountVoiceFollowTransportV1';
import { DISCUSSION_AGENT_POST_EVENT_V1, DiscussionAgentPublisherPublicationV1Schema, DiscussionAgentPublisherResponseV1Schema, type DiscussionAgentPublisherPublicationInputV1 } from '@happier-dev/protocol/discussions/api';
import type { SessionFollowAcknowledgeRequestV1, AccountVoiceFollowAcknowledgeRequestV1 } from '@happier-dev/protocol';
import { configuration } from '@/configuration';
import type { StoredCredentials } from '@/persistence';
import type {
    SessionStoredContentCryptoContext,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { openSessionStoredContent } from '@/session/transport/encryption/sessionEncryptionContext';
import { SessionStoredMessageContentSchema } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';
import {
    applyAccountSettingsV2Update,
    refreshActiveAccountSettingsFromServer,
} from '@/settings/accountSettings/bootstrapAccountSettingsContext';
import { accountSettingsKeysChanged, getActiveAccountSettingsSnapshot, getActiveAccountSettingsSnapshotLifetimeToken } from '@/settings/accountSettings/activeAccountSettingsSnapshot';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { refreshDemandedSessionPromptLibraryCatalogAfterChange } from '@/settings/prompts/hydratePromptLibraryCatalog';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/hydrateSavedSecretCatalog';
import { refreshDemandedActiveMcpServerCatalog } from '@/settings/mcp/hydrateMcpServerCatalog';
import { refreshDemandedActiveProfileCatalog, refreshDemandedActiveApprovalProfileCatalog } from '@/settings/profiles/hydrateProfileCatalog';
import { refreshDemandedSessionApprovalConsents } from '@/settings/profiles/sessionApprovalConsentsCatalog';
import { refreshDemandedActiveProviderConnectionsCatalog } from '@/providers/settings/hydrate';
import { refreshDemandedActiveNotificationChannelCatalog } from '@/settings/notifications/hydrateNotificationChannelCatalog';
import {
    supportsRuntimeActivityV2,
    supportsSessionPublisherAuthorityCheckV1,
    supportsSessionSyncPendingInputV1,
    type SessionSyncPendingInputServerContractResult,
} from '@/api/clientCompatibility/sessionSyncPendingInputServerContract';
import { countMaterializablePendingRows, readKnownPendingQueueState, readPendingExecutionRunIds, UNKNOWN_PENDING_QUEUE_STATE, type KnownPendingQueueState, type PendingQueueState } from './pendingQueueState';
import type { SessionSnapshotRefreshReason } from './sessionSnapshotRefreshReason';
import type {
    LocallyConsumedUserMessageConfirmation,
    MaterializeNextPendingOptions,
    MaterializeNextPendingResult,
    RuntimeActivitySnapshotTail,
    UserMessageLocalConsumptionQuery,
} from './sessionClientPort';
import { emitSocketWithAck } from '@/session/transport/shared/socketAck';
import { SESSION_DETAIL_FINISHED_TURN_PROJECTION } from '@happier-dev/protocol/sessions/control/contract';
import { readSessionMetadataLayoutVersion } from '@/session/metadata/sessionMetadataLayout';
import { fetchAccountEncryptionCurrentness } from '@/api/client/connectedServiceCredentialApi';
import { holdSessionProjectAccountRows, isProjectAccountRowsAccountWake, type SessionProjectAccountRowsHold } from '@/workspaces/projectAccountRows';
import { createCredentialAccountEncryptionCurrentness, readAccountEncryptionCurrentnessForRead,
    registerConnectedAccountEncryptionCurrentness,
    type CredentialAccountEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentnessObservation';
import type { MetadataEnvelopeTupleInvalidation } from './sessionStateUpdateHandling';
import { holdSessionNotificationFacts, isNotificationFactsAccountWake,
    type SessionNotificationFactsHold } from '@/notifications/activity/heldSessionNotificationFacts';
import {
    fetchSessionByIdCompat,
    fetchSessionTurnsProjection,
    publishSessionRouteModelTransitionDivider,
    readSessionManagerPolicy,
} from '@/session/transport/http/sessionsHttp';
import { buildSessionAgentTransitionDividerPayload } from '@/session/agentTransition/sessionAgentTransitionCutoverPayload';
import type { SessionRouteModelTransitionDividerV2 } from '@happier-dev/protocol/sessions/agentTransitionDivider';
import { buildTrustedHostSessionInputAdmissionV1, readSessionInputAuthority } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { deriveSessionInputActionRequestAttributionV1 } from '@happier-dev/protocol/actions/actionRequestAttributionV1';
import { SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1, SessionMessageReplyMutationV1Schema,
    SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1, SessionMessageReplySourceTurnReleaseV1Schema,
    SessionMessageReplySourceTurnReleaseResultV1Schema,
    SessionMessageReplyMutationResultV1Schema, SessionMessageExplicitReplyV1Schema, deriveSessionMessageReplyAnswerLocalIdV1,
    type SessionMessageReplyOperationV1, type SessionMessageExplicitReplyV1, type SessionMessageReplyMutationResultV1,
    type SessionMessageReplyOutcomeV1, type SessionMessageReplySourceTurnReleaseResultV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { readSessionMessageReply, readSessionMessageReplyCapability } from '@/session/services/sessionMessageReply';
import { openSessionMessageContent } from '@/session/transport/encryption/sessionEncryptionContext';
import { extractAssistantTextSnapshotFromSessionContent } from './turns/extractAssistantTextSnapshot';
import { isPendingDeliveryArchivedUncertaintyReasonV1, isPendingDeliveryProviderEffectPossibleV1, type PendingDeliveryStatusV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import type { SessionTurnsProjectionV1 } from '@happier-dev/protocol';
import {
    fetchSessionSystemRecord as fetchSessionSystemRecordHttp,
    upsertSessionSystemRecord as upsertSessionSystemRecordHttp,
} from '@/session/transport/http/sessionSystemRecordsHttp';
import {
    listPermissionMediationRecordsHttp,
    prunePermissionMediationRecordHttp,
    readPermissionMediationRecordHttp,
    writePermissionMediationRecordHttp,
} from '@/session/transport/http/sessionPermissionMediationRecordsHttp';
import { serializeAxiosErrorForLog } from '../client/serializeAxiosErrorForLog';
import { notifyDaemonConnectedServiceTurnLifecycle as notifyDaemonConnectedServiceTurnLifecycleViaControl } from '@/daemon/controlClient';
import { HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY } from '@/daemon/connectedServices/connectedServiceChildEnvironment';
import { isActiveLatestTurnStatus, readLatestTurnStatusSnapshot } from './sessionTurnStatusSnapshot';
import {
    blockPendingQueueV2Delivery,
    settlePendingQueueV2Admission,
    blockPendingExecutionRunDelivery,
    isAcceptedPendingQueueV2DeliveryAckResponseLoss,
    listPendingQueueV2DeliveryStatusesFromServer,
    PendingQueueAcceptedSettlementError,
    type PendingQueueDeliveryBlockedReason,
    readAcceptedPendingQueueV2DeliveryRetryDirective,
    resolveAcceptedPendingQueueV2Delivery,
    resolveAcceptedPendingExecutionRunDelivery,
    type PendingQueueV2DeliveryStatusEntry,
} from './pendingQueueV2Transport';
import { isPreDispatchInputRejectionCodeV1, type PreDispatchInputRejectionCodeV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import { sendSessionMessage } from '@/session/services/sendSessionMessage';
import type { SessionProviderInputConsumerSession } from '@/agent/runtime/session/input/_types';
import {
    isReversibleSessionProviderInputBlockReason,
    projectSessionProviderInputRuntimeIssue,
    type DurableProviderInputAcceptanceV1,
    type SessionProviderInputOutcome,
    readSessionProviderAcceptedDeliveryFacts,
    resolveSessionProviderInputBlockReason,
} from '@happier-dev/agent-session-host/providerInputOutcome';
import { updateMetadataBestEffort } from './sessionWritesBestEffort';
import { readDurableProviderInputAcceptanceFailure } from './durableProviderInputAcceptanceFailure';
import { runSupervisedRequest } from '@/api/connection/requestSupervision/runSupervisedRequest';
import { projectUsageSessionMessageTimingV1, type UsageTimingBoundsV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import {
    type PendingQueueRuntimeActivityProjection,
} from '@/agent/runtime/session/input/pendingQueueDrainPolicy';

const SESSION_CLIENT_TOOL_CALL_CACHE_MAX_ENTRIES = 1_000;
const SESSION_CLIENT_TRANSCRIPT_OBSERVATION_LOCAL_ID_MAX_ENTRIES = 1_000;

type PendingProviderInputSettlementOperationAuthority = Readonly<{
    sessionConnectionEpoch: number;
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    abortSignal: AbortSignal;
    executionRun?: ExecutionRunPendingInputBinding;
}>;

type RetainedProviderInputSettlement =
    | Readonly<{
        kind: 'accepted';
        acceptedDelivery?: SessionMessageAcceptedDeliveryContentV1;
        usageTimingV1?: UsageTimingBoundsV1 | null;
        acceptedTurn?: { kind: 'newTurn' | 'followUp' | 'steer'; turnId: string };
    }>
    | Readonly<{
        kind: 'rejected_before_effect';
        outcome: Extract<SessionProviderInputOutcome, { kind: 'rejected_before_effect' }> & Readonly<{ retryable: false }>;
    }>;

function isFinalProviderInputRefusal(outcome: SessionProviderInputOutcome): outcome is Extract<SessionProviderInputOutcome,
    { kind: 'rejected_before_effect' }> & Readonly<{ retryable: false }> {
    return outcome.kind === 'rejected_before_effect' && !outcome.retryable
        && !isReversibleSessionProviderInputBlockReason(outcome.reason);
}

function serializeAcceptedPendingSettlementErrorForLog(error: unknown): Record<string, unknown> {
    const serialized = serializeAxiosErrorForLog(error);
    if (!(error instanceof PendingQueueAcceptedSettlementError)) return serialized;
    return {
        ...serialized,
        code: error.code,
        settlementError: error.settlementError,
        ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
        ...(error.correlationId ? { correlationId: error.correlationId } : {}),
    };
}

export type ExecutionRunPendingInputPort = SessionProviderInputConsumerSession & Readonly<{
    observeProviderInputSettlement: (outcome: SessionProviderInputOutcome) => Promise<boolean>;
    readDurableProviderInputAcceptanceV1: (localId: string, runId?: string) => Promise<DurableProviderInputAcceptanceV1>;
    /** The live connection to the Home, or null while there is none. */
    readHomeConnection: () => number | null;
    /** Settles with the next live connection; rejects when this Session won't get one, or on `signal`. */
    waitForHomeConnection: (signal: AbortSignal) => Promise<void>;
    /** Lets go of a claimed message the Agent never got. The Home hands it to this Run's next binding first. */
    releaseUndeliveredInput: (localId: string) => void;
    dispose: () => void;
}>;

type DurableMutationSocketTransport = Readonly<{
    connected: boolean;
    emit(event: string, payload: unknown, callback?: (answer: unknown) => void): unknown;
    emitWithAck?: (event: string, ...args: unknown[]) => Promise<unknown>;
    timeout?: (ms: number) => DurableMutationSocketTransport;
}>;

function adaptDurableMutationSocket(
    socket: Socket<ServerToClientEvents, ClientToServerEvents> | null | undefined,
): SessionClientDurableMutationSocket | null {
    if (!socket) return null;
    const durableSocket = socket as unknown as DurableMutationSocketTransport;
    return {
        get connected() { return durableSocket.connected; },
        emit: (event, payload, callback) => {
            if (callback) {
                durableSocket.emit(event, payload, callback);
                return;
            }
            durableSocket.emit(event, payload);
        },
        emitWithAck: typeof durableSocket.emitWithAck === 'function'
            ? (event, ...args) => durableSocket.emitWithAck!(event, ...args)
            : undefined,
        timeout: typeof durableSocket.timeout === 'function'
            ? (ms) => adaptDurableMutationSocket(durableSocket.timeout!(ms) as unknown as Socket<ServerToClientEvents, ClientToServerEvents>)!
            : undefined,
    };
}

type RuntimeActivityProjectionWrite = Readonly<{
    runtimeActivityState: 'active' | 'idle' | 'unknown';
    runtimeActivityActiveCount: number;
    runtimeActivityScheduledWake?: SessionRuntimeScheduledWake;
}>;
export type StartupSessionPublisherAuthorityClaimResult =
    | Readonly<{ status: 'claimed' }>
    | Readonly<{
        status: 'unsupported';
        reason: 'publisher_authority_check_unsupported';
    }>;
type RuntimeActivityProjectionSettlement = Readonly<{
    disposition: 'applied' | 'unchanged';
    projection: Readonly<{
        runtimeActivityState: 'active' | 'idle' | 'unknown';
        runtimeActivityActiveCount: number;
        runtimeActivityScheduledWake?: SessionRuntimeScheduledWake;
        runtimeActivityObservedAt: number | null;
        runtimeActivityRevision: number;
    }>;
}>;

type RuntimeActivityProjectionForPendingDrain = PendingQueueRuntimeActivityProjection & Readonly<{
    runtimeActivityScheduledWake?: SessionRuntimeScheduledWake;
}>;

function clearRuntimeActivityProjectionWrite(): RuntimeActivityProjectionWrite {
    return {
        runtimeActivityState: 'unknown',
        runtimeActivityActiveCount: 0,
    };
}

function readRuntimeActivityProjectionForPendingDrain(value: unknown): RuntimeActivityProjectionForPendingDrain {
    if (!value || typeof value !== 'object') return {};
    const record = value as Record<string, unknown>;
    const wake = SessionRuntimeScheduledWakeSchema.safeParse(record.runtimeActivityScheduledWake);
    return {
        ...(wake.success ? { runtimeActivityScheduledWake: wake.data } : {}),
        runtimeActivityState: record.runtimeActivityState,
        runtimeActivityActiveCount: record.runtimeActivityActiveCount,
        runtimeActivityObservedAt: record.runtimeActivityObservedAt,
        runtimeActivityRevision: record.runtimeActivityRevision,
    };
}

function readRuntimeActivityProjectionWriteFromRegisteredMutation(
    mutation: RegisteredSessionStateFieldMutationV1,
): RuntimeActivityProjectionWrite | null {
    if (mutation.fieldId !== 'runtime.activity') {
        return null;
    }
    if (mutation.op.kind === 'clear') {
        return clearRuntimeActivityProjectionWrite();
    }

    const parsed = SessionRuntimeActivitySnapshotSchema.safeParse(mutation.op.value);
    if (!parsed.success) {
        throw new Error('Malformed runtime.activity registered session state field mutation');
    }
    return {
        runtimeActivityState: parsed.data.state,
        runtimeActivityActiveCount: parsed.data.activeCount,
        ...(parsed.data.scheduledWake ? { runtimeActivityScheduledWake: parsed.data.scheduledWake } : {}),
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readRecordProperty(value: unknown, key: string): unknown {
    return isRecord(value) ? value[key] : undefined;
}

const SESSION_CONNECTION_STATE_EVENT = 'session-connection-state';
const HOME_SAVED_EVENT = 'home-saved';
const SESSION_SYNC_SERVER_CONTRACT_EVENT = 'session-sync-server-contract';
const SESSION_RUNTIME_CONTROLS_EVENT = 'session-runtime-controls';
const EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT = 'execution-run-worker-update-source';
type SessionSocketAckWriteEvent =
    | 'execution-run-pending-look'
    | 'session-publisher-authority-check'
    | 'session-runtime-activity-snapshot'
    | 'transcript-baseline'
    | 'update-metadata'
    | 'update-state';

type SessionSocketNotReadyError = Error & Readonly<{
    code: 'socket_not_connected' | 'socket_auth_failed' | 'session_closed';
    event: SessionSocketAckWriteEvent;
    retryable: boolean;
}>;

function createSessionSocketNotReadyError(params: Readonly<{
    code: SessionSocketNotReadyError['code'];
    event: SessionSocketAckWriteEvent;
    message: string;
    retryable: boolean;
}>): SessionSocketNotReadyError {
    const error = new Error(params.message) as SessionSocketNotReadyError;
    Object.defineProperty(error, 'code', { value: params.code, enumerable: true });
    Object.defineProperty(error, 'event', { value: params.event, enumerable: true });
    Object.defineProperty(error, 'retryable', { value: params.retryable, enumerable: true });
    return error;
}

/**
 * The explicit Session metadata authority this client was constructed with.
 *
 * `owner` is the ordinary CLI/daemon composition: it holds the Account
 * credentials required to open and reseal the layout-1 owner envelope and to
 * write owner Agent state. `shared_editor` is the restricted runtime
 * composition (Lane 13 Happier Runner): it holds only the Session data key and
 * a Session-scoped runtime token, so it writes the shared projection through
 * the server's `shared_editor` tuple mode, never discovers stored Account
 * credentials, and never reaches owner metadata, owner Agent state, or
 * Account-wide surfaces.
 */
export type SessionMetadataAuthority =
    | Readonly<{
        kind: 'owner';
        credentials: StoredCredentials;
        readCurrentCredentials?: () => Promise<StoredCredentials | null>;
    }>
    | Readonly<{ kind: 'shared_editor' }>;

export class SessionOwnerAuthorityUnavailableError extends Error {
    readonly code = 'session_owner_authority_required' as const;
    readonly retryable = false as const;

    constructor(operation: string) {
        super(`${operation} requires owner Session authority`);
        this.name = 'SessionOwnerAuthorityUnavailableError';
    }
}

export type ApiSessionClientOptions = Readonly<{
    metadataAuthority: SessionMetadataAuthority;
    /** Working directory already prepared by the host for this attach. */
    workingDirectory?: string;
    /** Stable execution Account from a verified restricted-runtime principal. */
    runtimePrincipalAccountId?: string;
    /** That person's own sign-in, when they lent it for this Session. Its work uses it; the connection keeps the Machine's. */
    runtimePrincipalCredentials?: StoredCredentials;
    /** The person of a start on somebody else's computer whose Agent runs as this process's own user: this Session takes their files itself. */
    startAttachmentRequester?: import('@/rpc/handlers/fileSystem/sessionAttachmentIntake').SessionAttachmentRequester;
    /** Account already admitted for this Session client’s exact credential and Home. */
    authenticatedAccountId?: string;
    initialProtectedSessionSettings?: ProtectedSessionLiveSettings;
    observeProtectedSessionSettings?: ObserveProtectedSessionLiveSettings;
    readProtectedSessionSettings?: (minimumVersion: number | null, signal: AbortSignal) => Promise<ProtectedSessionLiveSettings | null>;
    protectedLaunchPlacement?: SessionHostRequesterSettings['launchPlacement'] | null;
    actionsSettingsProvider?: import('@/settings/actionsSettingsProvider').RuntimeActionSettingsProvider;
    transport: SessionClientTransport;
    /** Writes and seals: the fresh witness carrying the Account cursor. */
    getAccountEncryptionCurrentness?: () => Promise<AccountEncryptionCurrentnessResponse>;
    /**
     * Read-only snapshot syncs: the held observation witness (see
     * `readAccountEncryptionCurrentnessForRead`). An injected
     * `getAccountEncryptionCurrentness` serves both usages when this is absent.
     */
    readAccountEncryptionCurrentnessForRead?: () => Promise<AccountEncryptionCurrentnessResponse>;
    getBrowserDaemonControlRoutes?: (() => BrowserDaemonControlRoutes | null) | null;
    getBrowserDaemonContextRoutes?: (() => BrowserContextRoutes | null) | null;
    getBrowserDaemonAutomationRoutes?: (() => BrowserAutomationRoutes | null) | null;
    getBrowserUiAutomation?: (() => BrowserUiAutomationRouteOwner | null) | null;
    getBrowserDiagnosticsActionRoutes?: (() => BrowserDiagnosticsActionRoutes | null) | null;
    getBrowserRecordingRoutes?: (() => BrowserRecordingRoutes | null) | null;
    attachBrowserRecordingToComposer?: (
        input: BrowserRecordingComposerAttachInput,
    ) => Promise<BrowserRecordingComposerAttachResult>;
    getLocalServicesRuntimeActionRoutes?: (() => LocalServicesRuntimeActionRoutes | null) | null;
    getSimulatorPreviewRoutes?: (() => SimulatorPreviewRoutes | null) | null;
    getPeerMediationObservabilityRuntimeActionContext?: (() => DaemonPeerMediationObservabilityRuntimeActionContext | null) | null;
    getServerFeaturesSnapshot?: (() => CliServerFeaturesSnapshot | undefined) | null;
    /** C3's captured-Account settings reader: undefined inherits; null is unavailable. */
    readDiscussionAutonomousCheckIn?: (origin: DiscussionAddressV1) => Promise<Readonly<{ afterTurns: number | null }> | undefined | null>;
    createCapabilitiesApiClient?: NonNullable<
        Parameters<typeof registerSessionClientRuntimeHandlers>[0]
    >['createCapabilitiesApiClient'];
    transformSessionInputBeforeCommit?: (
        payload: Record<string, unknown>,
    ) => Promise<SessionInputTransformBeforeCommitResult> | SessionInputTransformBeforeCommitResult;
    afterComposerAttachmentMessageAccepted?: ComposerAttachmentMessageAcceptedNotifier;
    /** Pending custody can settle before native Agent startup completes. */
    pendingMessageComposerAdmissionControls?: Pick<SessionRuntimeControls,
        'acceptPendingMessageComposerAdmission' | 'abandonPendingMessageComposerAdmission'>;
    machineAdmissionTransport?: NonNullable<
        Parameters<typeof sendSessionMessage>[0]['machineAdmissionTransport']
    >;
    localMachineId?: string | null;
    initialRegisteredSessionStateFieldMutations?: readonly RegisteredSessionStateFieldMutationV1[];
    durableMutationDeliveryInitiallyActive?: boolean;
    /** Exact destination Session update/reconnect hint for the shared host Follow reconciler; names this Session. */
    onSessionFollowInvalidated?: (sessionId: string, workflowOriginMayHaveChanged?: boolean) => void;
    /** Publishes Runner wake support only for the lifetime of the installed Session receiver. */
    installSessionFollowWakeReceiver?: () => () => void;
}>;

const OUTSIDE_CONVERSATION_CONTENT_EVENT = 'outside-conversation-content';

/** What an answer of this turn is, as the transcript's structured meta; null leaves it plain text. */
type DescribeTurnAnswer = (text: string) => Readonly<{ kind: string; payload: unknown }> | null;

export class ApiSessionClient extends EventEmitter {

    private readonly token: string;
    readonly sessionId: string;
    private readonly workDepth: number;
    private projectKey: Session['projectKey'];
    /** Read once, at the start: no flow changes where a running Session's conversation is kept. */
    private readonly transcriptKeptOutsideHome: boolean;
    private ownConversationAddress: OwnConversationAddress | null = null;
    private rolePromptOrganization: Pick<import('@happier-dev/protocol').V2SessionByIdResponse['session'], 'manager' | 'origin'>;
    private hostCurrentTurnFacts: Readonly<{ turnId: string; facts: import('@happier-dev/protocol').SessionTurnFactsV1 }> | null = null;
    /** Describes the current turn's own answer. Kept past the turn's end: its last answer row can follow. */
    private hostTurnAnswer: Readonly<{ turnId: string; describe?: DescribeTurnAnswer; workflowInvocation?: SessionTurnFactsV1['workflowInvocation'] }> | null = null;
    private questionWaitTurnId: string | null = null;
    /** This Session's transcript masker, in the hosted scope its writer uses. */
    private readonly redactOwnTranscriptSecrets = bindToHostedSessionScope((text: string) => redactTranscriptSecrets(text));
    private metadata: Metadata | null;
    private metadataLayoutVersion: number;
    private metadataVersion: number;
    /** Exact recipient-safe component of the incumbent materialized tuple. */
    private openedSharedMetadata: TranscriptOpenedSharedMetadataV1 | null = null;
    private ownerMetadata: SessionOwnerMetadataV1 | null;
    private readonly metadataAuthorityKind: SessionMetadataAuthority['kind'];
    private readonly runtimePrincipalAccountId: string | null;
    private readonly ownerCredentials: StoredCredentials | null;
    private readonly readDiscussionAutonomousCheckIn: ApiSessionClientOptions['readDiscussionAutonomousCheckIn'];
    private readonly transport: SessionClientTransport;
    private readonly serverBinding: SessionClientServerBinding;
    private readonly machineAdmissionTransport: ApiSessionClientOptions['machineAdmissionTransport'];
    private readonly runtimePrincipalCredentials: ApiSessionClientOptions['runtimePrincipalCredentials'];
    private readonly localMachineId: ApiSessionClientOptions['localMachineId'];
    private readonly readServerFeaturesSnapshot: () => CliServerFeaturesSnapshot | undefined;
    private readonly readInjectedOwnerCredentials: (() => Promise<StoredCredentials | null>) | null;
    private mcpRequestAuth: import('@/mcp/runtime/mcpRequestAuth').McpRequestAuthPort | undefined;
    private readonly getAccountEncryptionCurrentness: () => Promise<AccountEncryptionCurrentnessResponse>;
    private readonly readAccountEncryptionCurrentnessForRead: () => Promise<AccountEncryptionCurrentnessResponse>;
    /** Owner Account currentness held on this client's Account update socket (read-only reuse). */
    private heldAccountEncryptionCurrentness: CredentialAccountEncryptionCurrentness | null = null;
    private unregisterConnectedAccountEncryptionCurrentness: (() => void) | null = null;
    private inFlightTupleCommitDepth = 0;
    private deferredTupleInvalidation: { metadataVersion?: number; agentStateVersion?: number; force?: boolean } | null = null;
    private notificationFactsHold: SessionNotificationFactsHold | null = null;
    private projectAccountRowsHold: SessionProjectAccountRowsHold | null = null;
    private agentState: AgentState | null;
    private agentStateRequestStore: AgentStateRequestStore | null = null;
    /** Permissions answered before this (the latest Turn's end, else this runner's start) are history. */
    private answeredRequestHistoryCutoffMs = Date.now();
    private questionAnswerDeliveryRegistered = false;
    private sessionActionConfirmationRequestStore: AgentStateRequestStore | null = null;
    private readonly agentStateResponseTargetDispatcher = new AgentStateResponseTargetDispatcher();
    private agentStateVersion: number;
    /**
     * The owner tuple this client last committed, the CAS seed for its next
     * write while no newer version has been applied. The Home CAS still rejects
     * a seed another writer moved past; the conflict path then re-reads.
     */
    private committedOwnerTuple: Readonly<{
        credentials: StoredCredentials;
        snapshot: SessionMetadataEnvelopeTupleSnapshot;
        basis: AppliedSessionOwnerTuple['basis'] | null;
        accountEncryptionCurrentness: AccountEncryptionCurrentnessResponse;
        acceptedTeamCredentialBinding: NonNullable<Awaited<ReturnType<typeof fetchSessionByIdCompat>>>['acceptedTeamCredentialBinding'];
    }> | null = null;
    // A read witness survives one-shot CAS seed consumption. Every reuse still
    // requires an independently authorized, byte-identical Home tuple.
    private appliedOwnerTuple: AppliedSessionOwnerTuple | undefined;
    readonly hasCommittedLaunchSnapshot: boolean;
    /** The Account this process runs the Session for. */
    readonly ownAccountId: string | null;
    /** This process opened the Session when it was created, so nobody typed in it before. */
    readonly createdHere: boolean;
    private readonly committedLaunchOwnerRead: AdmittedSessionOwnerRead | undefined;
    private committedLaunchTuple: Session['committedLaunchTuple'];
    private acceptedTeamCredentialBindingSnapshot: NonNullable<Awaited<ReturnType<typeof fetchSessionByIdCompat>>>['acceptedTeamCredentialBinding'];
    private admittedMetadataPublisher: Readonly<{
        contract: SessionSyncPendingInputServerContractResult;
        precondition: SessionMetadataPublisherPreconditionV1;
    }> | null = null;
    private socket!: Socket<ServerToClientEvents, ClientToServerEvents>;
    private userSocket: AccountUpdatesSocket | null;
    private providerInputBacklog: UserMessage[] = [];
    private providerInputConsumer: SessionProviderInputConsumer | null = null;
    private providerInputConsumerAttachedAtMs: number | null = null;
    readonly rpcHandlerManager: RpcHandlerManager;
    private metadataLock = new AsyncLock();
    private readonly storedContentCrypto: SessionStoredContentCryptoContext;
    private readonly outboundShapeLogger = createEventShapeLoggerForLog({ logger, scope: 'session-out' });
    private sessionConnectionSupervisor: ManagedConnectionSupervisor | null = null;
    private currentConnectionState: ManagedConnectionState = {
        phase: 'idle',
        reason: null,
        attempt: 0,
        nextRetryAt: null,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastErrorMessage: null,
    };
    private presenceTimer: ReturnType<typeof setTimeout> | null = null;
    private presenceStopped = false;
    private closed = false;
    /** Why the daemon is about to stop this runner, as it said just before its signal. */
    private stopReason: SessionLifecycleStateReason | null = null;
    private stoppedByPerson = false;
    private localSessionRpcRetirement: Promise<(() => Promise<void>) | null> | null = null;
    /** Secrets the daemon served this Session's Agent (request-auth), held until the Session closes. */
    private readonly servedSecretReleases: Array<() => void> = [];
    private releaseSignIn: (() => void) | null = null;
    private isLocalRpcMethodAvailable: ((method: string) => boolean) | null = null;
    private pendingWakeSeq = 0;
    private accountSettingsSyncBarrier: Promise<boolean> | null = null;
    private pendingClaimUsedSettingsBarrier = false;
    private readonly protectedSettingsAccountId: string | undefined;
    private readonly readProtectedSessionSettings: ApiSessionClientOptions['readProtectedSessionSettings'];
    private protectedSessionSettings: ProtectedSessionLiveSettings | null;
    private protectedSettingsCarrier: 'legacy' | 'observed' | 'withdrawn' = 'legacy';
    private releaseProtectedSessionSettings?: () => void;
    private protectedSettingsRefusal?: SessionInputDispatchAdmissionError;
    private protectedPromptLibraryChanged: ((accountChangesCursor?: number) => void) | null = null;
    private protectedSettingsRefreshAbort: AbortController | null = null;
    /** One Home read that confirms disk-started Settings for current-authority readers. */
    private cachedAccountSettingsConfirmation: Promise<boolean> | null = null;
    private accountSettingsEventRevision = 0;
    private accountSettingsHighestObservedVersion = -1;
    private snapshotSyncInFlight: Promise<boolean> | null = null;
    /** Connection epoch whose authoritative snapshot read completed while connected; live updates maintain it. */
    private snapshotReadConnectionEpoch: number | null = null;
    private readonly toolCallCanonicalNameByProviderAndId = new Map<string, { rawToolName: string; canonicalToolName: string }>();
    private readonly permissionToolCallRawInputByProviderAndId = new Map<string, unknown>();
    private readonly toolCallInputByProviderAndId = new Map<string, unknown>();
    private hasConnectedOnce = false;
    /** Bumped on every session socket connect; lets the streamed transcript writer resync after reconnects. */
    private sessionConnectionEpoch = 0;
    /** Latest missed update, or the current connection’s delivery witness, per Run. */
    private readonly executionRunUpdates = new Map<string, string | ExecutionRunSessionUpdateState>();
    private sessionSyncPendingInputServerContractResult: SessionClientConnectionContractResult | null = null;
    private startupMessageCatchUpStarted = false;
    private readonly startupMessageCatchUpExplicitAfterSeq: number | null;
    private readonly environment = sessionProcessEnvironment();
    private readonly startedByDaemonProcess: boolean;
    private readonly usageObservationPublisher: ReturnType<typeof createSessionClientUsageObservationPublisher>;
    private readonly transcriptApi: SessionClientTranscriptApi;
    readonly turnAssistantTextSnapshotStore: TurnAssistantTextSnapshotStore;
    private readonly interactionApi: SessionClientInteractionApi;
    private readonly recoveryRuntime: SessionClientRecoveryRuntime;
    private readonly materializationRuntime: ReturnType<typeof createSessionClientMaterializationRuntime>;
    private readonly updateRuntime: ReturnType<typeof createSessionClientUpdateRuntime>;
    private readonly durableMutationOutbox: RuntimeSessionClientDurableMutationOutbox;
    private durableMutationDeliveryActive: boolean;
    private readonly initialRegisteredSessionStateFieldMutations: readonly RegisteredSessionStateFieldMutationV1[];
    private readonly committedUserMessageSeqTracker = new CommittedUserMessageSeqTracker();
    private readonly locallyConsumedUserMessageSeqs = new Set<number>();
    private runtimeActivityProjection: RuntimeActivityProjectionForPendingDrain = {};
    private readonly activeExecutionRunIds = new Set<string>();
    private readonly executionRunActivityListeners = new Set<(activeCount: number) => void>();
    private executionRunWorkerUpdateSource: Pick<import('@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge').ExecutionRunHostBridge,
        'takeWorkerUpdate' | 'waitForWorkerUpdateChange' | 'prepareWorkerUpdates' | 'setWorkerUpdatePublisher'> | null = null;
    private readonly pendingRequestSettlementAdmissions = new Set<Promise<void>>();
    private readonly pendingSessionTurnMutationUpdates = new Set<Promise<void>>();
    private lastFinishedTurnId: string | null = null;
    private finishedTurnObservation: Readonly<{ turnId: string; onFinished: () => void }> | null = null;
    /** This runner's own Turn begins by Turn id: the readiness event an accepted settlement waits on. */
    private readonly ownTurnBegins = createSessionTurnBeginPublication();
    private readonly pendingTranscriptMessageUpdates = new Set<Promise<unknown>>();
    private readonly locallyAuthoredTranscriptObservationUserLocalIds = new Set<string>();
    private readonly pendingProviderInputSettlementWrites = new Set<Promise<void>>();
    private readonly dispatchedPendingProviderInputLocalIds = new Set<string>();
    private providerInputClosing = false;
    private readonly terminalPendingSettlementWrites = new Set<Promise<void>>();
    // Keep witnessed detail with the existing unresolved settlement custody across reconnects.
    private readonly terminalPendingSettlementLocalIds = new Map<string, RetainedProviderInputSettlement>();
    // Archived uncertainty is no longer eligible for queue materialization, but its exact local
    // provider custody must survive until delayed acceptance can settle the canonical server row.
    private readonly nonBlockingArchivedPendingDeliveryLocalIds = new Set<string>();
    /** Blocked at Home while a late acceptance may still arrive. Home queues such an input again only when a person sends it again. */
    private readonly blockedPendingProviderInputLocalIds = new Set<string>();
    private readonly executionRunPendingBindings = new Map<string, ExecutionRunPendingInputBinding>();
    private readonly executionRunPendingCustody = new Map<string, ExecutionRunPendingInputBinding>();
    private readonly executionRunPendingTargetListeners = new Set<(runId: string) => void | Promise<void>>();
    private readonly initialExecutionRunPendingTargetIds: readonly string[];
    private readonly terminalPendingSettlementLocalIdsInFlight = new Set<string>();
    private readonly terminalPendingSettlementOperationAbortController = new AbortController();
    // Ordinary writes drain during connected close; terminal input custody
    // retires earlier, before that drain begins.
    private readonly socketAckAbortController = new AbortController();
    /** At a planned hand-over a silent Home must not hold up the save: rows stored on this computer are sent by the next host. */
    private readonly handoverSaveAbortController = new AbortController();
    private readonly disposeHandoverSave = onHostedSessionHandover(async () => {
        this.handoverSaveAbortController.abort();
        // A message the Agent never got goes back to the Home, which gives it to the next host.
        this.retireUndispatchedProviderInput();
        if (this.socket?.connected) await Promise.allSettled([...this.pendingProviderInputSettlementWrites]);
    });
    /** The Home refused this process's sign-in, which it keeps to its end: rows stored on this computer are sent by the next host. */
    private readonly homeRefusedAbortController = new AbortController();
    private readonly cancelDisconnectedCloseWrites = () => this.socketAckAbortController.abort();
    private readonly pendingRegisteredSessionStateFieldUpdates = new Set<Promise<void>>();
    private readonly semanticSessionEndMutationId = `session-end:${randomUUID()}`;
    private endSessionAndClosePromise: Promise<void> | null = null;
    private readonly sessionRuntimeControls: Partial<SessionRuntimeControls> = {};
    private readPromptLibraryAccountOperation?: () => SavedSecretOperationContextV1 | undefined;
    private sessionRuntimeControlsSettled = false;
    private readonly usageLimitRecoveryRuntime: ReturnType<typeof createSessionUsageLimitRecoveryRuntime>;
    private ownerRuntimeFactsPublisher: PublishSessionOwnerRuntimeFacts | undefined;
    private followedApprovalProfile: SessionPersonChoicesV1['approvalProfile'];
    /** A Role change from before the daemon could be told; it still keeps the Role of the start. */
    private roleChangedBeforeAgentOpen: SessionOwnerRuntimeFacts['sessionRoles'];
    private nativeUsageLimitReadiness: SessionRuntimeControls['checkUsageLimitRecoveryNow'] | null = null;
    readonly executionRuns: HappyMcpExecutionRunService;
    /** Existing native runtime accessor installed by applyRunnerMcpSessionContext. */
    declare getBackendTarget?: import('@/mcp/startHappyServer').HappyMcpSessionClient['getBackendTarget'];
    private sessionActionConfirmationAdapter: ReturnType<typeof createSessionActionConfirmationAdapter> | null = null;
    private sessionActionConfirmationRecovery: Promise<void> | null = null;
    private archivedAt: number | null | undefined;
    private disposeSessionFollowWakeReceiver: (() => void) | null = null;
    private releaseAccountWakeConsumer: (() => void) | null = null;
    private readonly sessionHandlersRegistration: ReturnType<typeof registerSessionClientRuntimeHandlers>;
    private sessionAttachmentNativeRuntime: import('@/rpc/handlers/fileSystem/sessionAttachmentIntake').SessionAttachmentNativeRuntime | null = null;
    readonly subscribeDaemonPluginCatalogChanges: ReturnType<typeof registerPluginCatalogSignal>;
    readonly readDaemonPluginToolCatalog: ReturnType<typeof createDaemonPluginToolCatalogReader>['read'];

    /** Bound only while the Session's admitted native Agent Exec is installed. */
    bindSessionAttachmentNativeRuntime(runtime: import('@/rpc/handlers/fileSystem/sessionAttachmentIntake').SessionAttachmentNativeRuntime): () => void {
        this.sessionAttachmentNativeRuntime = runtime;
        return () => { if (this.sessionAttachmentNativeRuntime === runtime) this.sessionAttachmentNativeRuntime = null; };
    }

    /**
     * Returns the latest known agentState (may be stale if socket is disconnected).
     * Useful for rebuilding in-memory caches (e.g. permission allowlists) without server changes.
     */
    getAgentStateSnapshot(): AgentState | null {
        return this.agentState;
    }

    getArchivedAtSnapshot(): number | null | undefined {
        return this.archivedAt;
    }

    onArchivedAtChange(listener: (archivedAt: number | null) => void): () => void {
        this.on('archive-state-updated', listener);
        return () => { this.off('archive-state-updated', listener); };
    }

    private applyArchivedAtSnapshot(archivedAt: number | null): void {
        if (this.archivedAt === archivedAt) return;
        this.archivedAt = archivedAt;
        // Archive state is a notification eligibility fact.
        this.notificationFactsHold?.invalidate('session');
        this.emit('archive-state-updated', archivedAt);
    }

    /** Refresh through the incumbent snapshot lifecycle before exposing a versioned follow projection. */
    async readOpenedSessionStateSnapshot(versions: OpenedSessionStateVersions): Promise<OpenedSessionStateSnapshot> {
        if (this.closed) {
            throw createSessionTranscriptStoredContentUnavailableError();
        }
        if (!await this.syncSessionSnapshotFromServer({ reason: 'explicit-drain' }) || this.closed) {
            throw createSessionTranscriptStoredContentUnavailableError();
        }
        const sharedMetadata = this.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1
            ? this.openedSharedMetadata
            : { version: this.metadataVersion, value: projectSessionSharedMetadataV1({ metadata: this.metadata }) };
        return {
            agentState: this.hasOwnerMetadataAuthority() && this.agentStateVersion > versions.agentStateVersion
                ? TranscriptOpenedAgentStateV1Schema.parse({ version: this.agentStateVersion, value: this.agentState }) : null,
            sharedMetadata: sharedMetadata && sharedMetadata.version > versions.sharedMetadataVersion
                ? TranscriptOpenedSharedMetadataV1Schema.parse(sharedMetadata) : null,
        };
    }

    async readSessionTurnsProjection(): Promise<SessionTurnsProjectionV1 | null> {
        return await this.runSessionRequest(async () => fetchSessionTurnsProjection({
            token: this.token,
            sessionId: this.sessionId,
        }));
    }

    getAgentStateResponseTargetDispatcher(): AgentStateResponseTargetDispatcher {
        return this.agentStateResponseTargetDispatcher;
    }

    bindAgentStateRequestStore(store: AgentStateRequestStore): void {
        const previousStore = this.agentStateRequestStore;
        if (previousStore) store.adoptAppliedCompletions(previousStore);
        this.agentStateRequestStore = store;
        if (previousStore === null && this.hasOwnerMetadataAuthority()) {
            this.recoverSessionActionConfirmations(store);
        }
        if (!this.questionAnswerDeliveryRegistered) {
            registerSessionQuestionAnswerDelivery({ store, sessionId: this.sessionId,
                serverUrl: this.transport.serverUrl, readCredentials: () => this.readSessionPersonCredentials(),
                // A lent sign-in opens neither here; the owner's own opens both itself.
                ...(this.runtimePrincipalCredentials ? this.readHeldSessionSendTarget() : {}),
                readAdmittedCause: async source => {
                    // Durable question custody names its own turn, not the currently
                    // active turn or the manager that eventually supplied the answer.
                    // A question whose own person isn't known never gets the owner's rights once somebody else wrote here.
                    const unknown = () => this.readLastOtherSender(this.terminalPendingSettlementOperationAbortController.signal);
                    let original: SessionMessageV1;
                    if (!source.sourceInputId && !source.sourceTurnId) return await unknown();
                    if (source.sourceInputId) {
                        const lookup = await this.readCommittedTranscriptMessageByLocalId(source.sourceInputId,
                            { signal: this.terminalPendingSettlementOperationAbortController.signal });
                        if (lookup.type !== 'found') throw new Error('Question original input custody unavailable');
                        original = SessionMessageV1Schema.parse(lookup.message);
                    } else {
                        const projection = await this.readSessionTurnsProjection();
                        const turn = projection?.turns.find(candidate => candidate.turnId === source.sourceTurnId);
                        if (!turn) throw new Error('Question source turn custody unavailable');
                        // Older/native questions retain only a turn. Do not guess
                        // among multiple inputs (for example after in-flight steering).
                        const seqs = turn.transcriptAnchors?.userMessageSeqs;
                        if (seqs && seqs.length > 1) return await unknown();
                        const seq = turn.transcriptAnchors?.startUserMessageSeq ?? seqs?.[0];
                        if (seq === undefined) return await unknown();
                        const page = await fetchEncryptedTranscriptMessagesPage({ token: this.token, sessionId: this.sessionId,
                            scope: 'all', afterSeq: seq - 1, limit: 1,
                            signal: this.terminalPendingSettlementOperationAbortController.signal });
                        const parsed = SessionMessageV1Schema.safeParse(page.messages.find(row => row.seq === seq));
                        if (!parsed.success) throw new Error('Question original input custody unavailable');
                        original = parsed.data;
                    }
                    if (original.messageRole !== 'user') throw new Error('Question original input custody unavailable');
                    const body = openSessionMessageContent({ ...this.getStoredContentEncryptionContext(), content: original.content });
                    const serverIdentityId = this.getServerIdentityId();
                    if (serverIdentityId === undefined) throw new Error('Question original Home identity unavailable');
                    const persona = serverIdentityId ? { serverId: serverIdentityId, sessionId: this.sessionId } : null;
                    const meta = readRecordProperty(body, 'meta');
                    const actionRequestAttributionV1 = deriveSessionInputActionRequestAttributionV1({ requestRef: original.localId ?? null, persona,
                        messageRole: original.messageRole, inputAdmissionReceipt: original.inputAdmissionReceipt,
                        inputAuthority: readSessionInputAuthority(meta, 'stored'),
                        origin: persona ? { kind: 'session', session: persona, messageId: original.id } : null });
                    const input = { localId: original.localId, meta, inputAdmissionReceipt: original.inputAdmissionReceipt, actionRequestAttributionV1 };
                    if (readRelayedSender(input, this.ownAccountId) || readTypedSender(input, this.ownAccountId)) return actionRequestAttributionV1;
                    // Nobody typed this message, so it doesn't prove the owner's rights; the last other person who wrote counts.
                    return await unknown() ?? actionRequestAttributionV1;
                },
                ...(this.machineAdmissionTransport ? { machineAdmissionTransport: this.machineAdmissionTransport } : {}),
                signal: this.terminalPendingSettlementOperationAbortController.signal });
            this.questionAnswerDeliveryRegistered = true;
        }
    }

    getAgentStateRequestStore(): AgentStateRequestStore | null {
        return this.agentStateRequestStore;
    }

    /** A refused sign-in is the last state of this connection, so a later listener hears it too. */
    subscribeToSessionConnectionState(listener: (state: Readonly<{ phase: string }>) => void): () => void {
        this.on(SESSION_CONNECTION_STATE_EVENT, listener);
        if (this.currentConnectionState.phase === 'auth_failed') listener(this.currentConnectionState);
        return () => { this.off(SESSION_CONNECTION_STATE_EVENT, listener); };
    }

    /**
     * The Home may take a write again that it did not take before: it is connected, or it has just saved one of this
     * Session's queued changes. Its database can come back while the connection never broke.
     */
    subscribeToHomeSaving(listener: () => void): () => void {
        const stopConnectionState = this.subscribeToSessionConnectionState(state => { if (state.phase === 'online') listener(); });
        this.on(HOME_SAVED_EVENT, listener);
        return () => { stopConnectionState(); this.off(HOME_SAVED_EVENT, listener); };
    }

    /** Transport availability belongs here: local publication and Home receipts share this owner. */
    readRpcHandlerAvailability(method: string): boolean {
        return !this.closed && this.rpcHandlerManager.hasHandler(method)
            && (this.isLocalRpcMethodAvailable?.(method) === true
                || this.rpcHandlerManager.isHandlerRegistrationAcknowledged(method));
    }

    subscribeToRpcHandlerAvailability(method: string, onAvailable: () => void): () => void {
        const listener = (changedMethod?: string) => {
            if ((changedMethod === undefined || changedMethod === method) && this.readRpcHandlerAvailability(method)) onAvailable();
        };
        this.on('rpc-handler-availability', listener);
        listener();
        return () => { this.off('rpc-handler-availability', listener); };
    }

    async confirmSessionAction(
        request: Parameters<ReturnType<typeof createSessionActionConfirmationAdapter>['confirm']>[0],
        binding: SessionActionConfirmationRuntimeBinding | null,
    ) {
        await this.sessionActionConfirmationRecovery;
        const adapter = this.initializeSessionActionConfirmation();
        return adapter ? await adapter.confirm(request, binding) : null;
    }

    private initializeSessionActionConfirmation() {
        const store = this.hasOwnerMetadataAuthority()
            ? this.agentStateRequestStore
            : this.getOrCreateScopedSessionActionConfirmationRequestStore();
        if (!store) return null;
        this.sessionActionConfirmationAdapter ??= createSessionActionConfirmationAdapter({
            sessionId: this.sessionId,
            store,
            sessionSignal: this.terminalPendingSettlementOperationAbortController.signal,
            getAuthenticatedAccountId: () => this.getAuthenticatedAccountId(),
        });
        return this.sessionActionConfirmationAdapter;
    }

    private getOrCreateScopedSessionActionConfirmationRequestStore(): AgentStateRequestStore | null {
        if (this.metadataAuthorityKind !== 'shared_editor'
            || this.metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1) return null;
        this.sessionActionConfirmationRequestStore ??= new AgentStateRequestStore({
            target: {
                scopeId: this.sessionId,
                readState: () => {
                    const metadata = this.metadata && typeof this.metadata === 'object'
                        ? this.metadata as Record<string, unknown>
                        : {};
                    const parsed = SessionActionConfirmationsV1Schema.safeParse(
                        metadata.actionConfirmationsV1,
                    );
                    return parsed.success
                        ? {
                            requests: parsed.data.requests as AgentState['requests'],
                            completedRequests: parsed.data.completedRequests as AgentState['completedRequests'],
                        }
                        : { requests: {}, completedRequests: {} };
                },
                updateState: async (updater) => {
                    await this.updateMetadata((metadata) => {
                        const currentMetadata = metadata as Metadata & Record<string, unknown>;
                        const current = SessionActionConfirmationsV1Schema.safeParse(
                            currentMetadata.actionConfirmationsV1,
                        );
                        if (currentMetadata.actionConfirmationsV1 !== undefined && !current.success) {
                            throw Object.assign(new Error('Invalid Session Action confirmation projection'), {
                                code: 'metadata_privacy_upgrade_required' as const,
                                retryable: false as const,
                            });
                        }
                        const next = updater(current.success
                            ? {
                                requests: current.data.requests as AgentState['requests'],
                                completedRequests: current.data.completedRequests as AgentState['completedRequests'],
                            }
                            : { requests: {}, completedRequests: {} });
                        return {
                            ...metadata,
                            actionConfirmationsV1: SessionActionConfirmationsV1Schema.parse({
                                v: 1,
                                requests: next.requests ?? {},
                                completedRequests: next.completedRequests ?? {},
                            }),
                        } as Metadata;
                    });
                },
                getResponseTargetDispatcher: () => this.agentStateResponseTargetDispatcher,
            },
            logPrefix: '[session-action-confirmation]',
        });
        return this.sessionActionConfirmationRequestStore;
    }

    async respondToSessionActionConfirmation(
        response: Readonly<{ id: string; turnId?: string; approved: boolean; decision?: string;
            answeringClientCategory?: import('@happier-dev/protocol/sessions/permissions/respondRpcParamsV1').SessionPermissionAnsweringClientCategoryV1 }>,
        actor: import('@happier-dev/protocol').SessionPermissionAccountUserDecisionActorV1,
    ): Promise<'resolved' | 'not_found' | 'invalid'> {
        const store = this.getOrCreateScopedSessionActionConfirmationRequestStore();
        if (!store) return 'not_found';
        const responseRecord = response as unknown as Readonly<Record<string, unknown>>;
        const hasForbiddenNativeFields = ['allowedTools', 'allowTools', 'updatedPermissions', 'answers'].some(
            (key) => Object.prototype.hasOwnProperty.call(responseRecord, key),
        );
        const decision: Extract<PermissionResponseClaim, { origin: 'presentUser' }>['decision'] | null = response.approved
            ? response.decision === undefined || response.decision === 'approved' ? 'approved' : null
            : response.decision === undefined || response.decision === 'denied' ? 'denied'
                : response.decision === 'abort' ? 'abort' : null;
        const outstanding = store.readOutstandingRequest(response.id);
        if (!outstanding || outstanding.source !== HAPPIER_ACTION_REQUEST_SOURCE) {
            const completedTarget = store.readCompletedResponseTarget(response.id);
            if (!completedTarget) return 'not_found';
            if (!decision || hasForbiddenNativeFields) return 'invalid';
            const completed = store.readCompletedPermissionResponseClaim({
                requestId: response.id,
                claim: {
                    version: 1,
                    origin: 'presentUser',
                    actor,
                    ...(response.turnId ? { turnId: response.turnId } : {}),
                    decision,
                    scope: 'request',
                },
            });
            return completed.status === 'rejoined' ? 'resolved' : 'not_found';
        }
        if (hasForbiddenNativeFields) return 'invalid';
        const target = SessionActionConfirmationResponseTargetV1Schema.safeParse(outstanding.responseTarget);
        if (!target.success || !decision || response.turnId !== target.data.turnId) return 'invalid';
        if (await this.getAuthenticatedAccountId() !== target.data.runtimeAccountId) return 'not_found';
        const claim = {
            version: 1 as const,
            origin: 'presentUser' as const,
            actor,
            turnId: target.data.turnId,
            decision,
            scope: 'request' as const,
        };
        const acquired = await store.acquirePermissionResponseClaim({ requestId: response.id, claim });
        if (acquired.status === 'conflict') return 'not_found';
        if (acquired.status === 'not_pending') {
            return store.readCompletedPermissionResponseClaim({ requestId: response.id, claim }).status === 'rejoined'
                ? 'resolved'
                : 'not_found';
        }
        const runtimeStillCurrent = await this.getAuthenticatedAccountId() === target.data.runtimeAccountId;
        const completed = await store.completeRequest({
            requestId: response.id,
            status: decision === 'approved' ? 'approved' : 'denied',
            decision,
            extraCompletedFields: { permissionDecisionActorV1: actor,
                ...(response.answeringClientCategory ? { answeringClientCategory: response.answeringClientCategory } : {}) },
            isCurrent: () => runtimeStillCurrent,
        });
        if (!completed) {
            await store.releasePermissionResponseClaim({ requestId: response.id, claim });
            return 'not_found';
        }
        return 'resolved';
    }

    // Keep the historical test-touch points wired to the extracted owners on the live snapshot.
    private isSessionSocketOnlineForAckWrite(): boolean {
        return (this.socket as Socket<ServerToClientEvents, ClientToServerEvents> | undefined)?.connected === true
            || this.currentConnectionState.phase === 'online';
    }

    private markLocallyAuthoredTranscriptObservationUserLocalId(localId: string): void {
        this.locallyAuthoredTranscriptObservationUserLocalIds.delete(localId);
        this.locallyAuthoredTranscriptObservationUserLocalIds.add(localId);
        while (
            this.locallyAuthoredTranscriptObservationUserLocalIds.size
            > SESSION_CLIENT_TRANSCRIPT_OBSERVATION_LOCAL_ID_MAX_ENTRIES
        ) {
            const oldest = this.locallyAuthoredTranscriptObservationUserLocalIds.values().next().value;
            if (typeof oldest !== 'string') break;
            this.locallyAuthoredTranscriptObservationUserLocalIds.delete(oldest);
        }
    }

    private async waitForSessionSocketOnlineForAckWrite(
        event: SessionSocketAckWriteEvent,
        operationSignal?: AbortSignal,
        isReady: () => boolean = () => this.isSessionSocketOnlineForAckWrite(),
    ): Promise<void> {
        operationSignal?.throwIfAborted();
        if (isReady()) return;
        const signal = this.terminalPendingSettlementOperationAbortController.signal;
        if (this.closed || signal.aborted) {
            throw createSessionSocketNotReadyError({
                code: 'session_closed',
                event,
                message: `${event} session is closed`,
                retryable: false,
            });
        }

        const supervisor = this.sessionConnectionSupervisor;
        if (!supervisor) return;

        // The transport owns each connect attempt's budget. Offline startup
        // stays with its reconnect supervisor until online, terminal failure
        // or Session disposal; it is not another failed connect attempt.
        await new Promise<void>((resolve, reject) => {
            let settled = false;
            const cleanup = () => {
                this.off(SESSION_CONNECTION_STATE_EVENT, onStateChange);
                signal.removeEventListener('abort', onStateChange);
                operationSignal?.removeEventListener('abort', onStateChange);
            };
            const settle = (fn: () => void) => {
                if (settled) return;
                settled = true;
                cleanup();
                fn();
            };
            const check = () => {
                if (operationSignal?.aborted) {
                    settle(() => reject(operationSignal.reason));
                    return;
                }
                if (isReady()) {
                    settle(() => resolve());
                    return;
                }
                if (this.closed || signal.aborted) {
                    settle(() => reject(createSessionSocketNotReadyError({
                        code: 'session_closed',
                        event,
                        message: `${event} session is closed`,
                        retryable: false,
                    })));
                    return;
                }
                const failure = readManagedConnectionFailureError(this.currentConnectionState);
                if (failure) {
                    settle(() => reject(Object.assign(failure, { event })));
                    return;
                }
                if (this.currentConnectionState.phase === 'auth_failed') {
                    settle(() => reject(createSessionSocketNotReadyError({
                        code: 'socket_auth_failed',
                        event,
                        message: `${event} session socket authentication failed`,
                        retryable: false,
                    })));
                }
            };
            const onStateChange = () => check();

            this.on(SESSION_CONNECTION_STATE_EVENT, onStateChange);
            signal.addEventListener('abort', onStateChange);
            operationSignal?.addEventListener('abort', onStateChange, { once: true });

            void ensureSessionConnectionSupervisionActive(supervisor).catch((error) => {
                settle(() => reject(error));
            });
            check();
        });
    }

    private applyPendingDeliveryActionQueueState(state: KnownPendingQueueState | null | undefined): void {
        if (!state) return;
        if (this.materializationRuntime.applyPendingQueueState(state)) {
            this.emit('metadata-updated');
        }
    }

    hasUserMessageLocalConsumption(query: UserMessageLocalConsumptionQuery): boolean {
        const consumedSeqs = new Set([
            ...readLocallyConsumedUserMessageSeqsV1(this.metadata as unknown as Record<string, unknown> | null),
            ...this.locallyConsumedUserMessageSeqs,
        ]);
        const explicitSeqs = this.normalizeUserMessageDeliverySeqs(query);
        if (explicitSeqs.length > 0) {
            return explicitSeqs.every((seq) => consumedSeqs.has(seq));
        }

        const scalarSeqs = this.normalizeUserMessageDeliverySeqs(query, { includeScalarFallback: true });
        if (scalarSeqs.some((seq) => consumedSeqs.has(seq))) {
            return true;
        }

        const localIds = this.normalizeUserMessageDeliveryLocalIds(query.localIds);
        for (const localId of localIds) {
            const committedSeq = this.committedUserMessageSeqTracker.get(localId);
            if (committedSeq !== null && consumedSeqs.has(committedSeq)) {
                return true;
            }
        }
        return false;
    }

    hasPendingQueueMaterializedLocalId(localId: string): boolean {
        return this.materializationRuntime.hasPendingQueueMaterializedLocalId(localId);
    }

    private trackPendingUpdate<T>(updates: Set<Promise<T>>, update: Promise<T>): void {
        updates.add(update);
        void update.finally(() => {
            updates.delete(update);
        }).catch(() => undefined);
    }

    private get lastObservedMessageSeq(): number {
        return this.updateRuntime?.getLastObservedMessageSeq()
            ?? ((this as unknown as { __legacyLastObservedMessageSeq?: number }).__legacyLastObservedMessageSeq ?? 0);
    }

    private set lastObservedMessageSeq(value: number) {
        if (this.updateRuntime) {
            this.updateRuntime.setLastObservedMessageSeq(value);
            return;
        }
        (this as unknown as { __legacyLastObservedMessageSeq?: number }).__legacyLastObservedMessageSeq = value;
    }

    private get lastObservedUserMessageSeq(): number {
        return this.updateRuntime?.getLastObservedUserMessageSeq()
            ?? ((this as unknown as { __legacyLastObservedUserMessageSeq?: number }).__legacyLastObservedUserMessageSeq ?? 0);
    }

    private deliverUserMessageToAgentQueue(
        prompt: UserMessage,
        providerAction?: import('@happier-dev/protocol').PendingProviderAction | null,
        requestedAction?: import('@happier-dev/protocol').PendingRequestedActionV1,
    ): boolean {
        const localId = readPendingLocalId(prompt.localId);
        const deliveredPrompt = providerAction || requestedAction
            ? {
                ...prompt,
                ...(providerAction ? { pendingProviderAction: providerAction } : {}),
                ...(requestedAction ? { pendingRequestedAction: requestedAction } : {}),
            }
            : prompt;
        if (localId !== null) {
            this.materializationRuntime.markAgentQueueEchoSuppressedLocalId(localId);
        }
        if (this.providerInputConsumer) {
            const delivered = this.providerInputConsumer(deliveredPrompt) !== false;
            if (!delivered && localId !== null) {
                this.materializationRuntime.clearAgentQueueEchoSuppressedLocalId(localId);
            }
            return delivered;
        }
        this.providerInputBacklog.push(deliveredPrompt);
        return true;
    }

	    constructor(token: string, session: Session, options: ApiSessionClientOptions) {
	        super()
	        this.token = token;
	        this.transport = options.transport;
            this.releaseSignIn = options.transport.holdSignIn?.() ?? null;
            this.machineAdmissionTransport = options.machineAdmissionTransport;
            this.runtimePrincipalCredentials = options.runtimePrincipalCredentials;
            this.localMachineId = options.localMachineId;
	        this.serverBinding = Object.freeze({
                serverId: options.transport.serverId,
                serverUrl: options.transport.serverUrl,
            });
	        this.sessionId = session.id;
            this.protectedSettingsAccountId = options.authenticatedAccountId;
            this.readProtectedSessionSettings = options.readProtectedSessionSettings;
            this.protectedSessionSettings = options.initialProtectedSessionSettings ?? null;
            this.archivedAt = session.archivedAt;
            this.workDepth = session.workDepth ?? 0;
            this.projectKey = session.projectKey;
            this.transcriptKeptOutsideHome = isSessionTranscriptKeptOutsideHomeV1(session.currentStorageState);
            this.hasCommittedLaunchSnapshot = session.sessionCreationOutcome?.disposition === 'created'
                && session.committedLaunchTuple?.rawSession.id === session.id;
            this.createdHere = session.sessionCreationOutcome?.disposition === 'created';
            this.committedLaunchTuple = this.hasCommittedLaunchSnapshot ? session.committedLaunchTuple : undefined;
            this.committedLaunchOwnerRead = readCommittedLaunchOwnerProof(this.committedLaunchTuple, {
                token, serverHttpBaseUrl: this.serverBinding.serverUrl, sessionId: this.sessionId,
            });
            this.acceptedTeamCredentialBindingSnapshot = session.acceptedTeamCredentialBinding;
            this.rolePromptOrganization = {
                ...(session.manager ? { manager: session.manager } : {}),
                ...(session.origin ? { origin: session.origin } : {}),
            };
	        this.initialExecutionRunPendingTargetIds = readPendingExecutionRunIds(session) ?? [];
            const protectedLaunch = readHostedSessionScope()?.protectedRequesterLaunch?.projection;
            const launchProfile = protectedLaunch?.settingsWithheld && protectedLaunch.sessionId === session.id
                ? protectedLaunch.approvalProfile : undefined;
            this.metadata = session.metadata && launchProfile !== undefined
                ? { ...session.metadata, approvalProfileId: launchProfile?.id ?? null } : session.metadata;
            this.metadataLayoutVersion = readSessionMetadataLayoutVersion(session.metadataLayoutVersion);
	        this.metadataVersion = session.metadataVersion;
            this.ownerMetadata = session.ownerMetadata ?? null;
            const metadataAuthority = options.metadataAuthority;
            this.metadataAuthorityKind = metadataAuthority.kind;
            this.runtimePrincipalAccountId = metadataAuthority.kind === 'shared_editor'
                ? options.runtimePrincipalAccountId || null
                : null;
            this.ownAccountId = this.runtimePrincipalAccountId ?? readAccountIdFromToken(token);
            this.ownerCredentials = metadataAuthority.kind === 'owner'
                ? metadataAuthority.credentials
                : null;
            this.readInjectedOwnerCredentials = metadataAuthority.kind === 'owner'
                ? metadataAuthority.readCurrentCredentials ?? null
                : null;
            this.readDiscussionAutonomousCheckIn = options.readDiscussionAutonomousCheckIn;
            this.getAccountEncryptionCurrentness = options.getAccountEncryptionCurrentness
                ?? (async () => await this.runSessionRequest(async () => fetchAccountEncryptionCurrentness({ token: this.token })));
            this.readAccountEncryptionCurrentnessForRead = options.readAccountEncryptionCurrentnessForRead
                ?? options.getAccountEncryptionCurrentness
                ?? (async () => await this.runSessionRequest(async () => readAccountEncryptionCurrentnessForRead({
                    token: this.token, held: this.heldAccountEncryptionCurrentness })));
            this.storedContentCrypto = session.encryptionMode === 'plain'
                ? { mode: 'plain', ctx: null }
                : {
                    mode: 'e2ee',
                    ctx: {
                        encryptionKey: session.encryptionKey,
                        encryptionVariant: session.encryptionVariant,
                    },
                };
	        this.agentState = session.agentState;
	        this.agentStateVersion = session.agentStateVersion;
            this.initialRegisteredSessionStateFieldMutations = [
                ...(options.initialRegisteredSessionStateFieldMutations ?? []),
            ];
            this.durableMutationDeliveryActive = options.durableMutationDeliveryInitiallyActive !== false;
            this.applyRuntimeActivityProjectionFromServer(session);
            this.usageObservationPublisher = createSessionClientUsageObservationPublisher({
                token: this.token,
                transport: options.transport,
                getSessionMetadata: () => this.metadata,
                protectedLaunchPlacement: options.protectedLaunchPlacement,
                ...(metadataAuthority.kind === 'owner' && options.localMachineId ? {
                    projectContext: {
                        machineId: options.localMachineId,
                        deviceLocalSecretKeyFile: configuration.deviceLocalSecretKeyFile,
                        signal: this.socketAckAbortController.signal,
                        readCredentials: () => this.readCurrentOwnerCredentials(),
                    },
                } : {}),
                emitUsageEvent: (request, signal) => {
                    const socket = this.socket;
                    if (socket?.connected !== true) return null;
                    return emitSocketWithAck({ socket, event: 'usage-event', payload: request,
                        signal: signal ? AbortSignal.any([signal, this.socketAckAbortController.signal])
                            : this.socketAckAbortController.signal });
                },
            });
            this.executionRuns = createSessionClientExecutionRunService({
            serverUrl: this.transport.serverUrl,
                token: this.token,
                sessionId: this.sessionId,
                getStoredContentCryptoContext: () => this.storedContentCrypto,
                // This host already owns the Session's Run observation.
                invokeWait: (request, signal, localActionContext) => this.rpcHandlerManager.invokeLocal(
                    SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, request,
                    signal || localActionContext ? { signal, localActionContext } : undefined,
                ),
            });
            this.turnAssistantTextSnapshotStore = createTurnAssistantTextSnapshotStore({
                maxTextChars: configuration.readyNotificationAssistantTextMaxChars,
            });
            this.startupMessageCatchUpExplicitAfterSeq =
                typeof session.initialTranscriptAfterSeq === 'number'
                && Number.isFinite(session.initialTranscriptAfterSeq)
                && session.initialTranscriptAfterSeq >= 0
                    ? Math.trunc(session.initialTranscriptAfterSeq)
                    : null;
        const hostedHere = readHostedSessionScope()?.end !== undefined;
        this.startedByDaemonProcess = hostedHere
            || readStartedByArg(process.argv).value === 'daemon';
        this.materializationRuntime = createSessionClientMaterializationRuntime({
            onKeepAliveStateMayHaveChanged: () => this.maybeScheduleUserSocketDisconnect(),
            initialPendingQueueState: readKnownPendingQueueState(session) ?? UNKNOWN_PENDING_QUEUE_STATE,
            initialLatestTurnStatus: readLatestTurnStatusSnapshot((session as { latestTurnStatus?: unknown }).latestTurnStatus),
            initialLatestTurnStatusObservedAt: (() => {
                const value = (session as { latestTurnStatusObservedAt?: unknown }).latestTurnStatusObservedAt;
                return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
            })(),
        });
        this.updateRuntime = createSessionClientUpdateRuntime({
            getServerIdentityId: () => this.getServerIdentityId(),
            sessionId: this.sessionId,
            onArchivedAtFromServer: archivedAt => this.applyArchivedAtSnapshot(archivedAt),
            onProjectKeyFromServer: projectKey => { this.projectKey = projectKey; },
            ...this.storedContentCrypto,
            getMetadataLayoutVersion: () => this.metadataLayoutVersion,
            getMetadata: () => this.metadata,
            setMetadata: (metadata) => {
                this.metadata = metadata;
            },
            getMetadataVersion: () => this.metadataVersion,
            setMetadataVersion: (version) => {
                this.metadataVersion = version;
            },
            getAgentState: () => this.agentState,
            setAgentState: (agentState) => {
                this.agentState = agentState;
            },
            getAgentStateVersion: () => this.agentStateVersion,
            setAgentStateVersion: (version) => {
                this.agentStateVersion = version;
            },
            syncMetadataEnvelopeTupleFromServer: async (invalidation) => {
                if (this.inFlightTupleCommitDepth > 0) {
                    this.recordDeferredTupleInvalidation(invalidation);
                    return;
                }
                if (invalidation && !invalidation.force && !this.isTupleInvalidationBeyondLocal(invalidation)) {
                    return;
                }
                await this.syncSessionSnapshotFromServer({ reason: 'waitForMetadataUpdate' });
            },
            getPendingQueueState: () => this.materializationRuntime.getPendingQueueState(),
            applyPendingQueueState: (state) => this.materializationRuntime.applyPendingQueueState(state),
            onPendingChangedDrainTrigger: (state, recipient) => {
                logger.debug('[pendingQueue] pending-changed drain trigger', {
                    sessionId: this.sessionId,
                    pendingCount: state.pendingCount,
                    pendingBlockedCount: state.pendingBlockedCount,
                    pendingVersion: state.pendingVersion,
                });
                if (!recipient) {
                    void this.reconcilePendingProviderInputCustodyBeforeMaterialization({ pushedPendingVersion: state.pendingVersion });
                    return;
                }
                this.notifyExecutionRunPendingTarget(recipient.runId);
            },
            onConnectedServiceTurnLifecycleEvent: (event) => {
                void this.notifyDaemonConnectedServiceTurnLifecycle(event);
            },
            emit: (event, payload) => this.emit(event, payload),
            markAgentQueueEchoSuppressedLocalId: (localId) => this.materializationRuntime.markAgentQueueEchoSuppressedLocalId(localId),
            turnAssistantTextSnapshotStore: this.turnAssistantTextSnapshotStore,
            observeCommittedUserMessageSeq: ({ localId, seq }) => {
                this.recordCommittedUserMessageSeq(localId, seq);
            },
            consumeLocallyAuthoredTranscriptObservationLocalId: (localId) =>
                this.locallyAuthoredTranscriptObservationUserLocalIds.delete(localId),
            onRuntimeActivityProjectionFromServer: (projection) => {
                this.applyRuntimeActivityProjectionFromServer(projection);
            },
            initialLastObservedMessageSeq:
                typeof session.seq === 'number' && Number.isFinite(session.seq) && session.seq >= 0
                    ? Math.trunc(session.seq)
                    : 0,
        });
        this.recoveryRuntime = createSessionClientRecoveryRuntime({
            ...this.storedContentCrypto,
            env: this.environment,
            token: this.token,
            serverUrl: this.transport.serverUrl,
            accountChangesEnabled: this.hasOwnerMetadataAuthority() && !this.readProtectedSessionSettings,
            authenticatedAccountId: options.authenticatedAccountId,
            sessionId: this.sessionId,
            getClosed: () => this.closed,
            getSessionConnectionSupervisor: () => this.sessionConnectionSupervisor,
            getLastObservedMessageSeq: () => this.updateRuntime.getLastObservedMessageSeq(),
            handleUpdate: (update, opts) => this.updateRuntime.handleUpdate(update, opts),
            syncSessionSnapshotFromServer: (opts) => this.syncSessionSnapshotFromServer(opts),
            applyPendingQueueState: (state) => {
                if (this.materializationRuntime.applyPendingQueueState(state)) {
                    this.emit('metadata-updated');
                }
            },
            reconcilePendingExecutionRunTarget: (runId) => this.notifyExecutionRunPendingTarget(runId),
            refreshDemandedAccountCatalogs: catalogs => this.refreshDemandedAccountCatalogs(catalogs),
            onSessionFollowInvalidated: options.onSessionFollowInvalidated
                ? (workflowOriginMayHaveChanged) => options.onSessionFollowInvalidated!(this.sessionId, workflowOriginMayHaveChanged) : undefined,
        });
        // The predecessor key names the profile owning this journal, even if the active Home changes later.
        const predecessorSettlementScope = {
            serverId: configuration.activeServerId,
            installationIdentityPath: configuration.installationIdentityFile,
        };
        this.durableMutationOutbox = createRuntimeSessionClientDurableMutationOutbox({
            env: this.environment,
            signal: this.socketAckAbortController.signal,
            localCustodySuffices: AbortSignal.any([this.handoverSaveAbortController.signal, this.homeRefusedAbortController.signal]),
            serverUrl: this.transport.serverUrl,
            token: this.token,
            ...(this.transport.sessionDetailProof ? { sessionDetailProof: this.transport.sessionDetailProof } : {}),
            sessionId: this.sessionId,
            initialRegisteredSessionStateFieldMutations: this.initialRegisteredSessionStateFieldMutations,
            flushOnReady: false,
            initiallyActive: options.durableMutationDeliveryInitiallyActive,
            getSocket: () => adaptDurableMutationSocket(this.socket),
            onTranscriptMessageDeliveryAttempt: (mutation) => {
                if (mutation.messageRole === 'user') {
                    this.markLocallyAuthoredTranscriptObservationUserLocalId(mutation.localId);
                }
            },
            onTranscriptMessageCommitted: async (mutation, seq) => {
                // SDK writes and runtime projection share the same actual Home
                // custody, including commits that race an in-flight baseline read.
                getSessionCommittedTranscriptLocalIds(this).add(mutation.localId);
                // Home's ack carries the row's seq: this client never re-reads its own write.
                this.updateRuntime.observeCommittedAck({ seq, localId: mutation.localId });
                // Only host-produced agent/event originals carry this reserved
                // evidence. User metadata and Run sidechains cannot assert a
                // parent Session occurrence. Producers strip authored evidence
                // before sealing; never reconstruct historical facts here.
                if (this.closed || this.metadataAuthorityKind !== 'owner' || mutation.sidechainId
                    || !mutation.provenance || (mutation.messageRole !== 'agent' && mutation.messageRole !== 'event')) return;
                const payload = openSessionStoredContent({ ...this.storedContentCrypto,
                    content: SessionStoredMessageContentSchema.parse(mutation.content) });
                if (!payload || typeof payload !== 'object' || Array.isArray(payload)
                    || !('role' in payload) || payload.role !== 'agent' || !('meta' in payload)) return;
                const meta = payload.meta;
                if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return;
                const evidence = SessionFollowRuleSourceEvidenceV1Schema.safeParse(
                    (meta as Readonly<Record<string, unknown>>)[SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1]);
                if (!evidence.success) return;
                // Successful terminals are announced by their retained commit receipt;
                // failed/stopped terminals by the host lifecycle after Turn persistence.
                // The generic append observer must not announce either a second time.
                if (evidence.data.event.kind === 'finished' || evidence.data.event.kind === 'failed_or_stopped') return;
                await this.notifySessionFollowRuleMessageCommitted({ localId: mutation.localId, seq, evidence: evidence.data });
            },
            onTranscriptMessageBatchCommitted: hostedHere && this.metadataAuthorityKind === 'owner'
                ? async (batch) => {
                    const accountId = readAccountIdFromToken(this.token);
                    if (this.closed || !accountId) return;
                    const rowsForMemory = batch.flatMap(({ mutation, seq, createdAt }) =>
                        mutation.sidechainId || (mutation.messageRole !== 'user' && mutation.messageRole !== 'agent')
                            ? [] : [{ seq, createdAt, content: mutation.content }]);
                    if (!rowsForMemory.length) return;
                    const { decryptTranscriptRows } = await import('@/session/replay/decryptTranscriptRows');
                    const rows = decryptTranscriptRows({ crypto: this.storedContentCrypto, rows: rowsForMemory });
                    if (!rows.length || this.closed) return;
                    const { notifyDaemonMemoryCommittedRows } = await import('@/daemon/controlClient');
                    await notifyDaemonMemoryCommittedRows({
                        sessionId: this.sessionId, accountId, serverId: this.serverBinding.serverId, hostPid: process.pid, rows,
                    });
                }
                : undefined,
            deliverAgentStateRequestSettlement: async (mutation) => {
                let value: unknown;
                if (mutation.content.t === 'device_local_v1') {
                    const storage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
                    value = storage.openJson({ purpose: 'agent_state_request_settlement', ciphertext: mutation.content.c });
                } else if (mutation.content.t === 'installation_encrypted_v1') {
                    // Exact keyless 0.2 journal ingress; recovery never creates a replacement identity.
                    const identity = readInstallationIdentityIfExistsSync(predecessorSettlementScope.installationIdentityPath);
                    if (!identity) throw new Error('Predecessor request settlement requires the original installation identity');
                    const accountId = readAccountIdFromToken(this.token);
                    if (!accountId) throw new Error('Predecessor request settlement requires the bound session account identity');
                    const key = await deriveKey(decodeBase64(identity.privateKey, 'base64url'), 'Happier Session Mutation', [
                        'request-settlement-v1', predecessorSettlementScope.serverId, accountId, this.sessionId,
                    ]);
                    value = decrypt(key, 'dataKey', decodeBase64(mutation.content.c));
                } else {
                    // Exact 0.2 journal ingress uses retained owner material, never a fresh Machine DEK.
                    const credentials = await this.readCurrentOwnerCredentials();
                    const material = credentials ? resolveCliAccountScopedPredecessorMaterial(credentials) : null;
                    if (!material) throw new Error('Predecessor request settlement requires retained owner encryption material');
                    value = decrypt(material.type === 'legacy' ? material.secret : material.machineKey,
                        material.type === 'legacy' ? 'legacy' : 'dataKey', decodeBase64(mutation.content.c));
                }
                if (value === null) throw new Error('Request settlement recovery could not decrypt payload');
                const settlement = AgentStateRequestSettlementSchema.safeParse(value);
                if (!settlement.success) {
                    logger.infoFile('[API] Invalid durable request settlement payload', {
                        sessionId: this.sessionId, mutationId: mutation.mutationId,
                    });
                    return { delivered: false, terminalFailureReason: 'invalid_agent_state_request_settlement' };
                }
                await this.updateAgentState(state => applyAgentStateRequestSettlement(state, settlement.data));
                return { delivered: true };
            },
            deliverRegisteredSessionStateFieldMutation: async (mutation) => {
                const runtimeActivityProjection = readRuntimeActivityProjectionWriteFromRegisteredMutation(mutation);
                if (runtimeActivityProjection) {
                    const settlement =
                        await this.updateRuntimeActivityProjectionExact(
                            runtimeActivityProjection,
                            mutation.mutationId,
                        );
                    return {
                        delivered: true,
                        settlement: {
                            status: settlement.disposition,
                            committedProjection: {
                                state: settlement.projection.runtimeActivityState,
                                activeCount: settlement.projection.runtimeActivityActiveCount,
                                ...(settlement.projection.runtimeActivityScheduledWake
                                    ? { scheduledWake: settlement.projection.runtimeActivityScheduledWake } : {}),
                                observedAt: settlement.projection.runtimeActivityObservedAt,
                                revision: settlement.projection.runtimeActivityRevision,
                            },
                            committedRevision: settlement.projection.runtimeActivityRevision,
                        },
                    };
                }
                const update = (metadata: Metadata) => applyRegisteredSessionStateFieldMutationToMetadata(metadata, mutation);
                if (mutation.fieldId === 'runtime.turnProgress'
                    && this.hasOwnerMetadataAuthority() && !this.canWriteOwnerMetadata()) {
                    // The protected host can publish shared progress with its Session key.
                    // This outbox entry may precede the Turn begin that settles a Pending input.
                    await this.metadataLock.inLock(() => this.updateSharedMetadataLocked(
                        update, undefined, mutation.expectedMetadataRevision,
                    ));
                } else {
                    await this.updateMetadata(update, { expectedMetadataRevision: mutation.expectedMetadataRevision });
                }
                this.emit('metadata-updated');
                return {
                    delivered: true,
                    settlement: resolveRegisteredSessionStateFieldMutationSettlement(
                        this.metadata ?? ({} as Metadata),
                        mutation,
                    ),
                };
            },
            onDelivered: () => { this.emit(HOME_SAVED_EVENT); },
            requestReconnect: (reason) => {
                const supervisor = this.sessionConnectionSupervisor;
                if (!supervisor) return;
                void ensureSessionConnectionSupervisionActive(supervisor).catch((error) => {
                    logger.debug('[API] Failed to activate session socket supervision for queued durable mutation', {
                        reason,
                        error: serializeAxiosErrorForLog(error),
                    });
                });
            },
        });
        const notifyComposerAttachmentsAfterDurableAdmission = (params: Readonly<{
            localId: string;
            attachments: readonly ComposerAttachmentInputV1[];
        }>): void => {
            notifyComposerAttachmentsAfterMessageAccepted({
                sessionId: this.sessionId,
                localId: params.localId,
                attachments: params.attachments,
                notify: options.afterComposerAttachmentMessageAccepted,
                signal: this.terminalPendingSettlementOperationAbortController.signal,
            });
        };
        this.transcriptApi = createSessionClientTranscriptApi({
            env: this.environment,
            serverUrl: this.transport.serverUrl,
            serverId: this.serverBinding.serverId,
            token: this.token,
            sessionId: this.sessionId,
            turnAssistantTextSnapshotStore: this.turnAssistantTextSnapshotStore,
            readRetainedPendingContext: () => this.readUndispatchedRetainedPendingContext(),
            outboundShapeLogger: this.outboundShapeLogger,
            getSocket: () => ({
                connected: this.socket?.connected ?? false,
                emit: (event, payload) => {
                    this.socket?.emit?.(event, payload as never);
                },
                // `in`, not a read: socket.io's `volatile` getter arms a flag that the next emit
                // consumes, which turned live transcript frames into discardable packets.
                volatile: this.socket && 'volatile' in this.socket
                    ? {
                        emit: (event, payload) => {
                            this.socket.volatile?.emit?.(event, payload as never);
                        },
                    }
                    : undefined,
            }),
            getEphemeralStreamConnectionEpoch: () => this.getEphemeralStreamConnectionEpoch(),
            getSessionConnectionSupervisor: () => this.sessionConnectionSupervisor,
            getLatestTurnSnapshot: () => this.materializationRuntime.getLatestTurnSnapshot(),
            onPresence: (presence) => this.emit('local-presence', presence),
            getMetadataSnapshot: () => this.getMetadataSnapshot(),
            updateAgentState: (handler) => this.updateAgentState(handler),
            getAgentStateRequestStore: () => this.getAgentStateRequestStore(),
            updateMetadata: (handler) => this.updateMetadata(handler),
            // The one place that decides whether a message needs a row on the Home. Without one it is settled here:
            // nothing is owed, and it has no position.
            enqueueCommittedTranscriptMessage: (params) => this.transcriptKeptOutsideHome
                ? this.settleOutsideMessage(params.localId)
                : this.durableMutationOutbox.enqueueTranscriptMessage(
                    createTranscriptMessageAppendMutation({
                        sessionId: this.sessionId,
                        localId: params.localId,
                        content: params.message,
                        ...(params.toolOutputPart === undefined ? {} : { toolOutputPart: params.toolOutputPart }),
                        usageTimingV1: params.usageTimingV1,
                        sidechainId: params.sidechainId,
                        messageRole: params.messageRole,
                        sessionEventType: params.sessionEventType,
                        createdAt: params.createdAt,
                        updatedAt: params.updatedAt,
                        provenance: params.provenance,
                        ...(params.surfaceItemReference === undefined ? {} : { surfaceItemReference: params.surfaceItemReference }),
                        ...(params.approvalRequestArtifactId === undefined ? {} : { approvalRequestArtifactId: params.approvalRequestArtifactId }),
                        ...(params.append === undefined ? {} : { append: params.append }),
                    }),
                    params.admission === undefined && params.observeCommitSignal === undefined
                        && params.awaitDelivery === undefined && params.retainOnPersistenceFailure === undefined ? undefined : {
                        admission: params.admission,
                        observeCommitSignal: params.observeCommitSignal,
                        awaitDelivery: params.awaitDelivery,
                        retainOnPersistenceFailure: params.retainOnPersistenceFailure,
                    },
                ),
            enqueueCommittedVoiceAgentTranscriptTurn: (params) => {
                if (this.transcriptKeptOutsideHome) return Promise.resolve({ persisted: true, delivered: true });
                const user = createTranscriptMessageAppendMutation({
                    sessionId: this.sessionId,
                    localId: params.user.localId,
                    content: params.user.message,
                    usageTimingV1: params.user.usageTimingV1,
                    sidechainId: params.user.sidechainId,
                    messageRole: params.user.messageRole,
                    sessionEventType: params.user.sessionEventType,
                    createdAt: params.user.createdAt,
                    updatedAt: params.user.updatedAt,
                    provenance: params.user.provenance,
                });
                const assistant = createTranscriptMessageAppendMutation({
                    sessionId: this.sessionId,
                    localId: params.assistant.localId,
                    content: params.assistant.message,
                    usageTimingV1: params.assistant.usageTimingV1,
                    sidechainId: params.assistant.sidechainId,
                    messageRole: params.assistant.messageRole,
                    sessionEventType: params.assistant.sessionEventType,
                    createdAt: params.assistant.createdAt,
                    updatedAt: params.assistant.updatedAt,
                    provenance: params.assistant.provenance,
                });
                return this.durableMutationOutbox.enqueueVoiceAgentTranscriptTurn(
                    createVoiceAgentTranscriptTurnMutation({
                        sessionId: this.sessionId,
                        turnId: params.turnId,
                        user,
                        assistant,
                        observedAt: params.observedAt,
                    }),
                );
            },
            usageObservationPublisher: this.usageObservationPublisher,
            // Delivery can run from a pooled socket callback; redaction uses this Session's secrets.
            buildOutboundSessionMessagePayload: bindToHostedSessionScope((content: unknown) =>
                buildOutboundSessionMessagePayload(this.storedContentCrypto, content)),
            buildDurableOutboundSessionMessagePayload: bindToHostedSessionScope((input: Parameters<typeof buildDurableOutboundSessionMessagePayload>[1]) =>
                this.sessionSyncPendingInputServerContractResult?.transcriptTransport.mode === 'session_transcript_observation_v2'
                    ? buildDurableOutboundSessionMessagePayload(this.storedContentCrypto, input)
                    : { payload: buildOutboundSessionMessagePayload(this.storedContentCrypto, input.content) }),
            toolCallCanonicalNameByProviderAndId: this.toolCallCanonicalNameByProviderAndId,
            permissionToolCallRawInputByProviderAndId: this.permissionToolCallRawInputByProviderAndId,
            toolCallInputByProviderAndId: this.toolCallInputByProviderAndId,
            maxToolCallCacheEntries: SESSION_CLIENT_TOOL_CALL_CACHE_MAX_ENTRIES,
            transformSessionInputBeforeCommit: options.transformSessionInputBeforeCommit,
            resolveSessionAttachment: handle => this.sessionHandlersRegistration.resolveSessionAttachment(handle),
            findPersistedSessionUserMessageAdmission: ({ localId }) =>
                this.runSessionRequest(async () => findPersistedSessionUserMessageAdmission({
                    token: this.token,
                    sessionId: this.sessionId,
                    localId,
                    queryContext: this.getTranscriptQueryContext(),
                })),
            admitSessionUserMessage: async ({
                callerInputAuthorization,
                localId,
                text,
                meta,
                composerAttachments,
                requestedAction,
                recipient,
                startsExecutionRun,
                settlement,
                inputAdmission,
            }) => {
                const settle = async (
                    phase: 'onAccepted' | 'onDefinitiveAdmissionFailure',
                ): Promise<void> => {
                    const callback = settlement?.[phase];
                    if (!callback) return;
                    try {
                        await callback();
                    } catch (error) {
                        logger.debug('[session-input] Post-admission staged media settlement failed', {
                            localId,
                            phase,
                            error: serializeAxiosErrorForLog(error),
                        });
                    }
                };
                const credentials = await this.readCurrentOwnerCredentials();
                if (!credentials) {
                    // No admission request can be made without the current
                    // Account authority. This is definitive (unlike an
                    // acknowledgement timeout), so release any staged-media
                    // custody before surfacing the failure. A shared editor
                    // never authors Session user input on the Account's behalf.
                    await settle('onDefinitiveAdmissionFailure');
                    if (!this.hasOwnerMetadataAuthority()) {
                        throw new SessionOwnerAuthorityUnavailableError(
                            'Session user-input admission',
                        );
                    }
                    throw new Error('Current Account credentials are required to admit Session user input');
                }
                const installation = callerInputAuthorization ? readInstallationIdentityIfExistsSync() : null;
                if (callerInputAuthorization && !installation) {
                    await settle('onDefinitiveAdmissionFailure');
                    return { status: 'rejected', code: 'session_input_unauthorized' };
                }
                const resolveAuthorizationHeaders = callerInputAuthorization && installation
                    ? (request: Readonly<{ method: string; path: string; body?: unknown }>) =>
                        createExternalActionAuthorizedRequestHeaders({
                            authorization: callerInputAuthorization, effectActionId: 'session.message.send',
                            target: { kind: 'session', sessionId: this.sessionId },
                            installationId: installation.installationId, privateKey: installation.privateKey,
                            ...request,
                        })
                    : undefined;
                const protectedAdmission = inputAdmission ?? buildTrustedHostSessionInputAdmissionV1('ui');
                const protectedHostRun = recipient?.kind === 'execution_run'
                    && protectedLaunch?.sessionId === this.sessionId;
                const sourceEvidence = this.captureSessionFollowRuleEvidence({ kind: 'person_wrote' });
                const sourceMeta = prepareSessionFollowHumanInputMetadata({ meta, admission: protectedAdmission,
                    evidence: sourceEvidence });
                const sourceOccurrence = observeSessionFollowHumanInputCommit({
                    localId, sessionId: this.sessionId, admission: protectedAdmission, evidence: sourceEvidence,
                    ...this.storedContentCrypto,
                    tracker: this.committedUserMessageSeqTracker,
                    signal: this.terminalPendingSettlementOperationAbortController.signal,
                    readOriginal: () => this.readCommittedTranscriptMessageByLocalId(localId, {
                        signal: this.terminalPendingSettlementOperationAbortController.signal,
                    }),
                    notify: async (original) => { await this.notifySessionFollowRuleMessageCommitted(original); },
                    onError: (error) => logger.debug('[session-input] Original human Follow evidence unavailable', { localId, error }),
                });
                const result = await this.runSessionRequest(async () => sendSessionMessage({
                    ...(callerInputAuthorization ? { callerInputAuthorization } : {}),
                    ...(resolveAuthorizationHeaders ? { resolveAuthorizationHeaders } : {}),
                    credentials,
                    idOrPrefix: this.sessionId,
                    ...(protectedHostRun ? this.readHeldSessionSendTarget() : {}),
                    serverId: this.serverBinding.serverId,
                    serverIdentityId: this.getServerIdentityId(),
                    message: text,
                    messageMeta: sourceMeta,
                    localId,
                    requestedAction: requestedAction ?? { v: 1, kind: 'enqueue' },
                    ...(recipient ? { recipient } : {}),
                    ...(startsExecutionRun ? { startsExecutionRun } : {}),
                    inputAdmission: protectedAdmission,
                    wait: false,
                    timeoutMs: 30_000,
                    ...(options.machineAdmissionTransport
                        ? {
                            machineAdmissionTransport:
                                options.machineAdmissionTransport,
                        }
                        : {}),
                    signal:
                        this.terminalPendingSettlementOperationAbortController
                            .signal,
                })).catch((error) => { sourceOccurrence.dispose(); throw error; });
                const admissionResult = result.admissionResult;
                sourceOccurrence.settle((admissionResult.status === 'accepted' || admissionResult.status === 'alreadyAccepted')
                    && admissionResult.localId === localId);
                if (
                    admissionResult.status === 'accepted'
                    || admissionResult.status === 'alreadyAccepted'
                ) {
                    // Durable acceptance is the contractual trigger. The
                    // acceptance notification is best effort and starts here,
                    // ahead of the staged-media settlement round trip whose
                    // budget is minutes; neither failure reverses acceptance.
                    notifyComposerAttachmentsAfterDurableAdmission({
                        localId,
                        attachments: composerAttachments,
                    });
                    // Releasing the transfer stage is cleanup after the
                    // canonical persisted fact. Start it best-effort, but do
                    // not make an already accepted Message wait for the daemon
                    // cleanup round trip before its caller can observe success.
                    void settle('onAccepted');
                    return admissionResult;
                }
                if (admissionResult.status === 'outcomeUnknown') {
                    // The machine may already have admitted this exact local id. Preserve both
                    // the transfer stage and any just-created durable media for reconciliation;
                    // only an explicit rejected result is a safe cleanup boundary.
                    return admissionResult;
                }
                await settle('onDefinitiveAdmissionFailure');
                return admissionResult;
            },
            getTranscriptQueryContext: () =>
                this.getTranscriptQueryContext(),
        });

        // Initialize RPC handler manager
        const rpcTransportConfig = this.storedContentCrypto.mode === 'plain'
            ? { encryptionMode: 'plain' as const }
            : {
                encryptionMode: 'e2ee' as const,
                encryptionKey: this.storedContentCrypto.ctx.encryptionKey,
                encryptionVariant: this.storedContentCrypto.ctx.encryptionVariant,
            };
        const protectedSessionRequester = protectedLaunch?.sessionId === this.sessionId && protectedLaunch.homeServerIdentityId
            ? { accountId: protectedLaunch.accountId, homeServerIdentityId: protectedLaunch.homeServerIdentityId }
            : undefined;
        this.rpcHandlerManager = new RpcHandlerManager({
            onHandlerAvailabilityChanged: method => this.emit('rpc-handler-availability', method),
            scopePrefix: this.sessionId,
            scopeKind: 'session',
            localMachineId: options.localMachineId,
            ...rpcTransportConfig,
            ...(protectedSessionRequester ? { protectedSessionRequester } : {}),
            authorizeRequest: createSessionRpcAuthorization({ sessionId: this.sessionId, localMachineId: options.localMachineId,
                serverUrl: this.serverBinding.serverUrl, isClosed: () => this.closed,
                readHomeServerIdentityId: () => this.getServerIdentityId(),
                readSessionAttachmentRequester: (method, actorAccountId) => this.sessionHandlersRegistration?.readSessionAttachmentRequester(method, actorAccountId) }),
            prepareRequesterAccountContext: async ({ authorization, purpose, signal }) => {
                if (this.closed || !options.localMachineId || !purpose) return null;
                const ownCredentials = await this.readCurrentOwnerCredentials();
                return await prepareInstalledRequesterAccountActionContext({ authorization, purpose,
                    machineId: options.localMachineId, serverId: this.serverBinding.serverId,
                    serverHttpBaseUrl: this.serverBinding.serverUrl,
                    ...(ownCredentials ? { ownCredentials } : {}), signal,
                    resolveCurrentMachineExecutionOriginContext: createCurrentMachineExecutionOriginContextResolver({
                        serverUrl: this.serverBinding.serverUrl,
                        resolveCurrentMachineId: () => this.closed ? null : options.localMachineId ?? null,
                    }),
                    createExecutor: (admitted, installation) => createCliActionExecutorFromCredentials({
                        credentials: admitted.credentials, serverId: this.serverBinding.serverId,
                        admittedAccountEncryptionMode: admitted.accountEncryptionCurrentness?.mode ?? 'unknown',
                        serverApiUrl: this.serverBinding.serverUrl, serverIdentityId: admitted.authorization.binding.serverIdentityId,
                        machineId: options.localMachineId!, externalActionMachineInstallationId: installation.installationId,
                        externalActionMachineRequestPrivateKey: installation.privateKey,
                        readCredentials: async () => await admitted.isCurrent() ? admitted.credentials : null,
                        actionsSettingsProvider: {
                            getActionsSettings: () => admitted.accountSettingsContext!.settings.actionsSettingsV1,
                            getAccountSettings: () => admitted.accountSettingsContext?.settings ?? null,
                        },
                    }),
                });
            },
            logger: (msg, data) => logger.debug(msg, data),
            onRegistrationError: (error) => {
                const probe = classifyTransportErrorToProbeResult(error);
                const supervisor = this.sessionConnectionSupervisor;
                const scope = supervisor?.captureProbeReportScope?.();
                if (probe && scope) {
                    supervisor?.reportProbeResult?.(probe, scope);
                }
            },
        });
        this.subscribeDaemonPluginCatalogChanges = registerPluginCatalogSignal({ rpcHandlerManager: this.rpcHandlerManager, events: this });
        registerPersonChoices({ rpcHandlerManager: this.rpcHandlerManager, sessionId: this.sessionId, follow: choices => this.followPersonChoices(choices) });
        this.readDaemonPluginToolCatalog = createDaemonPluginToolCatalogReader({
            subscribeChanges: this.subscribeDaemonPluginCatalogChanges,
            getConnectionEpoch: () => this.getEphemeralStreamConnectionEpoch(),
            isSignalReady: () => this.isDaemonPluginCatalogSignalReady(),
            getLifetimeSignal: () => this.terminalPendingSettlementOperationAbortController.signal,
        }).read;
        this.usageLimitRecoveryRuntime = createSessionUsageLimitRecoveryRuntime({
            sessionId: this.sessionId,
            currentMachineId: options.localMachineId ?? null,
            ...(options.machineAdmissionTransport ? { machineAdmissionTransport: options.machineAdmissionTransport } : {}),
            getMetadata: () => this.getMetadataSnapshot(),
            updateMetadata: async update => {
                await this.updateMetadata(update);
                // The Home may have held messages for the wait this write ended.
                this.wakePendingMaterialization();
            },
            runRequest: operation => this.runSessionRequest(operation),
            readContext: async () => await this.runSessionRequest(async () => {
                const credentials = await this.readCurrentOwnerCredentials();
                if (!credentials || this.closed) return null;
                const transport = await resolveSessionTransportContext({ credentials, idOrPrefix: this.sessionId, reason: 'session-control' });
                if (!transport.ok) return null;
                const metadata = tryDecryptSessionOwnerMetadataView({ credentials,
                    accountEncryptionMode: transport.accountEncryptionCurrentness.mode, rawSession: transport.rawSession });
                return metadata ? { credentials, rawSession: transport.rawSession, metadata,
                    ...(transport.mode === 'plain' ? { mode: 'plain' as const, ctx: null } : { mode: 'e2ee' as const, ctx: transport.ctx }) } : null;
            }),
            getAccountSettings: () => this.runSessionRequest(() => {
                if (!this.hasOwnerMetadataAuthority()) return null;
                const admitted = options.actionsSettingsProvider?.getAccountSettings;
                if (admitted) return admitted();
                const snapshot = getActiveAccountSettingsSnapshot();
                return snapshot?.scopeKey === resolveAccountSettingsScopeKeyForToken(this.token) ? snapshot.settings : null;
            }),
            isFeatureEnabled: () => resolveUsageLimitRecoveryEnabled({ serverUrl: this.transport.serverUrl }),
            daemonOwner: {
                keepsWait: () => this.hasOwnerMetadataAuthority() && !this.canWriteOwnerMetadata(),
                publish: async fact => {
                    if (!this.ownerRuntimeFactsPublisher) throw new Error('usage_limit_wait_daemon_unavailable');
                    await this.ownerRuntimeFactsPublisher({ usageLimitRecovery: fact });
                    // The Home may have held messages for the wait this write ended.
                    this.wakePendingMaterialization();
                },
            },
            readNativeReadiness: request => this.nativeUsageLimitReadiness?.(request)
                ?? { ok: false, errorCode: 'unsupported_session_runtime_method' },
        });
        Object.assign(this.sessionRuntimeControls, this.usageLimitRecoveryRuntime.controls);
        void this.usageLimitRecoveryRuntime.restore().catch(this.usageLimitRecoveryRuntime.reportError);
        this.sessionHandlersRegistration = registerSessionClientRuntimeHandlers({
            rpcHandlerManager: this.rpcHandlerManager,
            readSessionAttachmentNativeRuntime: () => this.sessionAttachmentNativeRuntime
                ?? (options.startAttachmentRequester ? { requester: options.startAttachmentRequester } : null),
            token: options.runtimePrincipalCredentials?.token ?? this.token,
            ...this.serverBinding,
            ...(this.runtimePrincipalAccountId
                ? { runtimePrincipalAccountId: this.runtimePrincipalAccountId }
                : {}),
            readOwnerAccountCredentials: () => this.readSessionPersonCredentials(),
            ...(options.actionsSettingsProvider ? { actionsSettingsProvider: options.actionsSettingsProvider } : {}),
            metadataPath: options.workingDirectory ?? this.metadata?.path ?? sessionWorkingDirectory(),
            metadata: this.metadata,
            localMachineId: options.localMachineId,
            sessionId: this.sessionId,
            session: this,
            getSessionMetadata: () => this.getMetadataSnapshot(),
            sessionRuntimeControls: this.sessionRuntimeControls,
            revalidateExplicitUserRequest: () => this.sessionRuntimeControls.checkUsageLimitRecoveryNow
                === this.usageLimitRecoveryRuntime.controls.checkUsageLimitRecoveryNow ? { status: 'ready' } : null,
            waitForSessionRuntimeControls: (signal) => this.waitForSessionRuntimeControls(signal),
            waitForAppliedChildSelectionReader: async (signal) => (
                await this.waitForSessionRuntimeControls(signal)
                && typeof this.sessionRuntimeControls.readAppliedChildSelection === 'function'
            ),
            enqueueSessionUserMessage: (request) => this.enqueueSessionUserMessage(request),
            enqueueUserTextMessageCommitted: (text, opts) => this.enqueueUserTextMessageCommitted(text, opts),
            enqueueAgentMessageCommitted: (provider, body, opts) =>
                this.enqueueAgentMessageCommitted(provider, body, opts),
            enqueueVoiceAgentTranscriptTurnCommitted: (provider, params) =>
                this.enqueueVoiceAgentTranscriptTurnCommitted(provider, params),
            sendAgentMessageEphemeral: (provider, body, opts) => this.sendAgentMessageEphemeral(provider, body, opts),
            sendAgentMessageEphemeralDelta: (provider, body, opts) => this.sendAgentMessageEphemeralDelta(provider, body, opts),
            getEphemeralStreamConnectionEpoch: () => this.getEphemeralStreamConnectionEpoch(),
            enqueueRegisteredSessionStateFieldMutation: (mutation) =>
                this.enqueueRegisteredSessionStateFieldMutation(mutation),
            getTranscriptQueryContext: () =>
                this.getTranscriptQueryContext(),
            getAgentStateRequestStore: () => this.getAgentStateRequestStore(),
            getBrowserDaemonControlRoutes: options.getBrowserDaemonControlRoutes ?? null,
            getBrowserDaemonContextRoutes: options.getBrowserDaemonContextRoutes ?? null,
            getBrowserDaemonAutomationRoutes: options.getBrowserDaemonAutomationRoutes ?? null,
            getBrowserUiAutomation: options.getBrowserUiAutomation ?? null,
            getBrowserDiagnosticsActionRoutes: options.getBrowserDiagnosticsActionRoutes ?? null,
            getBrowserRecordingRoutes: options.getBrowserRecordingRoutes ?? null,
            attachBrowserRecordingToComposer: options.attachBrowserRecordingToComposer,
            getLocalServicesRuntimeActionRoutes: options.getLocalServicesRuntimeActionRoutes ?? null,
            getSimulatorPreviewRoutes: options.getSimulatorPreviewRoutes ?? null,
            getPeerMediationObservabilityRuntimeActionContext:
                options.getPeerMediationObservabilityRuntimeActionContext ?? null,
            getServerFeaturesSnapshot: () => this.getServerFeaturesSnapshot(),
            createCapabilitiesApiClient: options.createCapabilitiesApiClient,
            persistVoiceAgentRunMetadataFromPublicRun: (run, welcomedEpoch) =>
                this.persistVoiceAgentRunMetadataFromPublicRun(run, welcomedEpoch),
            observeExecutionRunPublicState: (run) => this.observeExecutionRunPublicState(run),
            socketEmitExecutionRunUpdated: (run) => this.publishExecutionRunUpdate(run),
        });
        // Same-machine callers (the daemon) reach these handlers on the owner-only local channel.
        // Only the Session owner's own runtime serves Session RPC locally: a shared editor's runtime
        // holds another Account's grant that only the server can scope. Every runtime that writes
        // this transcript still takes the daemon's transcript registration (register-then-serve).
        // A process that runs for one person on somebody else's computer also takes their admitted Run starts.
        this.localSessionRpcRetirement = options.localMachineId ? registerLocalSessionRpcTarget({
            sessionId: this.sessionId,
            credentialToken: options.runtimePrincipalCredentials?.token ?? this.token,
            ...(this.metadataAuthorityKind === 'owner' ? {} : { rpcCalls: false as const }),
            ...(options.runtimePrincipalCredentials ? { admittedStarts: true as const } : {}),
            handleRequest: async (request, localActionContext) => this.closed
                ? buildSessionRunnerUnavailableRefusal()
                : await runWithServerHttpBaseUrl(this.transport.serverUrl, () => this.rpcHandlerManager.handleRequest(request, undefined, 'local_session_channel', localActionContext)),
            cancelRequest: requestId => this.rpcHandlerManager.cancelTransportRequest(requestId),
            // The daemon that spawned or adopted this runner publishes its process birth in its own state.
            readTrustedCaller: readPublishedDaemonProcessBirth,
            onPublished: isMethodAvailable => {
                this.isLocalRpcMethodAvailable = isMethodAvailable;
                this.emit('rpc-handler-availability');
            },
            // The daemon registers a credential here before serving it to this Session's Agent.
            registerTranscriptSecrets: bindToHostedSessionScope((values: readonly string[]) => {
                const diagnostic = registerSensitiveDiagnosticValues(values);
                this.servedSecretReleases.push(() => diagnostic.close());
                for (const value of values) this.servedSecretReleases.push(registerSessionTranscriptSecret(value));
            }),
            readLiveWork: bindToHostedSessionScope(async () => await readHostedSessionScope()?.readLiveWork?.() ?? null),
            keepStopReason: (reason, stoppedByPerson) => { this.stopReason = reason; this.stoppedByPerson = stoppedByPerson; },
            publishIdleStopNotice: bindToHostedSessionScope(async notice => {
                if (this.closed) return false;
                const result = await this.runSessionRequest(() => this.rpcHandlerManager.invokeLocal(SESSION_RPC_METHODS.SESSION_GUARD_NOTICE, notice));
                return result !== null && typeof result === 'object' && 'ok' in result && result.ok === true;
            }),
            publishCapabilityNotice: bindToHostedSessionScope(async notice => {
                if (this.closed) return false;
                const result = await this.enqueueSessionEventCommitted({
                    type: 'message',
                    message: notice.items.map(item => `${item.name} couldn't start · ${item.detail ?? item.code}`).join('\n'),
                    [SESSION_CAPABILITY_NOTICE_SIDECAR_KEY]: notice,
                }, undefined, { awaitDelivery: false });
                return result.persisted;
            }),
        }).catch((error: unknown) => {
            logger.warn('[API] Local Session RPC channel unavailable; same-machine calls use the server', {
                error: error instanceof Error ? error.message : String(error),
            });
            return null;
        }) : null;

        this.interactionApi = createSessionClientInteractionApi({
            serverId: this.serverBinding.serverId,
            getServerIdentityId: () => this.getServerIdentityId(),
            signal: this.socketAckAbortController.signal,
            serverUrl: this.transport.serverUrl,
            sessionId: this.sessionId,
            token: this.token,
            readCurrentAutonomousCheckIn: origin => this.readCurrentAutonomousCheckIn(origin),
            getClosed: () => this.closed,
            setClosed: (value) => {
                this.closed = value;
            },
            getSocket: () => this.socket,
            getSessionConnectionEpoch: () => this.sessionConnectionEpoch,
            getSessionSyncPendingInputServerContractResult: () =>
                this.sessionSyncPendingInputServerContractResult,
            getUserSocket: () => this.userSocket,
            getSessionConnectionSupervisor: () => this.sessionConnectionSupervisor,
            getRpcHandlerManager: () => this.rpcHandlerManager,
            getMetadata: () => this.metadata,
            isModeSealed: () => !this.hasOwnerMetadataAuthority(),
            // At 1: newer than a start after a stop, older than whatever their App or terminal says.
            followOwnMode: async mode => {
                await this.followPersonChoices({ v: 1, sessionId: this.sessionId, permissionMode: { mode, updatedAt: 1 } })
                    .catch((error: unknown) => logger.warn('[API] The daemon could not keep the mode of this Session', { sessionId: this.sessionId, error: serializeAxiosErrorForLog(error) }));
            },
            setMetadata: (metadata) => {
                this.metadata = metadata;
            },
            getMetadataVersion: () => this.metadataVersion,
            setMetadataVersion: (version) => {
                this.metadataVersion = version;
            },
            onMetadataUpdated: (handler) => {
                this.on('metadata-updated', handler);
            },
            offMetadataUpdated: (handler) => {
                this.off('metadata-updated', handler);
            },
            onPendingMessageEditHoldIdsChanged: () => this.publishPendingMaterializationWake(),
            getAgentStateVersion: () => this.agentStateVersion,
            getRuntimeActivityRevision: () => typeof this.runtimeActivityProjection.runtimeActivityRevision === 'number'
                ? this.runtimeActivityProjection.runtimeActivityRevision
                : null,
            getPendingWakeSeq: () => this.updateRuntime.getPendingWakeSeq() + this.pendingWakeSeq,
            getProviderInputBacklog: () => this.providerInputBacklog,
            readPendingClaimCustody: () => {
                const custodyLocalIds = this.readPendingProviderInputCustodyLocalIds();
                return {
                    custodyLocalIds,
                    acceptedCustodyLocalIds: custodyLocalIds.filter(localId => this.hasLivePendingAcceptance(localId)),
                };
            },
            applyPendingCustodyDeliveryStatuses: (localIds, statuses) => this.applyPendingProviderInputCustodyStatuses(
                localIds, new Map(statuses.map(entry => [entry.localId, entry.deliveryStatus]))),
            observePendingCustodyStatusesCurrentAt: (pendingVersion, localIds) => this.observePendingCustodyStatusesCurrentAt(pendingVersion, localIds),
            readRetainedContextLocalIds: () => this.readUndispatchedRetainedContextLocalIds(),
            setProviderInputConsumer: (callback) => {
                this.providerInputConsumer = callback;
            },
            getProviderInputConsumerAttachedAtMs: () => this.providerInputConsumerAttachedAtMs,
            setProviderInputConsumerAttachedAtMs: (value) => {
                this.providerInputConsumerAttachedAtMs = value;
            },
            wakePendingMaterialization: () => this.wakePendingMaterialization(),
            kickUserSocketConnect: () => this.kickUserSocketConnect(),
            catchUpSessionMessages: (request) => this.recoveryRuntime.catchUpSessionMessages(request),
            getLastObservedMessageSeq: () => this.updateRuntime.getLastObservedMessageSeq(),
            getStartupMessageCatchUpExplicitAfterSeq: () => this.startupMessageCatchUpExplicitAfterSeq,
            getStartedByDaemonProcess: () => this.startedByDaemonProcess,
            getMetadataStartedBy: () => this.metadata?.startedBy ?? null,
            getMetadataStartedFromDaemon: () => this.metadata?.startedFromDaemon ?? null,
            getStartupMessageCatchUpStarted: () => this.startupMessageCatchUpStarted,
            setStartupMessageCatchUpStarted: (value) => {
                this.startupMessageCatchUpStarted = value;
            },
            enqueueSessionUserMessage: (params) => this.enqueueSessionUserMessage(params),
            syncSessionSnapshotFromServer: (opts) =>
                this.syncSessionSnapshotFromServer(opts),
            reconcileTurnStatusBeforePendingMaterialization: () =>
                this.reconcileTurnStatusBeforePendingMaterializationIfNeeded(),
            logPendingMaterializationSkip: (stage) => this.logPendingMaterializationSkip(stage),
            maybeScheduleUserSocketDisconnect: () => this.maybeScheduleUserSocketDisconnect(),
            handleSessionScopedUpdate: (data) => this.updateRuntime.handleUpdate(data, {
                source: 'session-scoped',
            }),
            onSessionFinished: turnId => this.acceptFinishedTurn(turnId),
            onSessionFinishedReconnect: () => { void this.refreshFinishedTurn(); },
            onSessionFollowInvalidated: () => {
                // A `session-changed` relation push can change responsibility for notifications.
                this.notificationFactsHold?.invalidate('session');
                // The existing exact-Session hint also invalidates its live
                // worker relation. Keep immutable origin, but never use a
                // detached relation while the existing snapshot owner refreshes.
                this.rolePromptOrganization = {
                    ...(this.rolePromptOrganization.origin ? { origin: this.rolePromptOrganization.origin } : {}),
                };
                // Snapshot failures are already logged by the owner. A prompt
                // reader awaiting the in-flight refresh still sees typed
                // privacy failures; the socket hint itself has no awaiter.
                void this.syncSessionSnapshotFromServer({ reason: 'waitForMetadataUpdate' }).catch(() => undefined);
                options.onSessionFollowInvalidated?.(this.sessionId);
            },
            deliverMaterializedUserMessageToAgentQueue: (message, providerAction, requestedAction) =>
                this.deliverUserMessageToAgentQueue(message, providerAction, requestedAction),
            hasPendingProviderInput: (localId) => this.hasPendingProviderInput(localId),
            readBlockedPendingProviderInputLocalIds: () => [...this.blockedPendingProviderInputLocalIds],
            clearPendingMaterializedState: () => {
                this.materializationRuntime.clearPendingMaterializedState();
                this.nonBlockingArchivedPendingDeliveryLocalIds.clear();
            },
            getPendingQueueMaterializedLocalIdsSize: () => [...this.materializationRuntime.pendingQueueMaterializedLocalIds]
                .filter((localId) => !this.executionRunPendingCustody.has(localId)).length,
            markPendingQueueMaterializedLocalId: (localId, providerAction) =>
                this.materializationRuntime.markPendingQueueMaterializedLocalId(localId, providerAction),
            shouldAttemptPendingMaterialization: () => this.materializationRuntime.shouldAttemptPendingMaterialization(),
            getPendingClaimForegroundState: () => this.materializationRuntime.getPendingClaimForegroundState(
                this.agentState?.capabilities?.inFlightSteerAvailable === true,
            ),
            resolvePendingClaimDeliveryTiming: (requested) => {
                if (this.protectedSettingsCarrier === 'observed' && !this.getProtectedSessionSettings()) {
                    this.pendingClaimUsedSettingsBarrier = true;
                    return 'after_runtime_idle';
                }
                if (this.accountSettingsSyncBarrier === null) return requested;
                // The last read failed, for example while the daemon restarted: this waiting input asks for one more.
                if (this.readProtectedSessionSettings && !this.protectedSettingsRefreshAbort) void this.refreshProtectedSessionSettings(null);
                if (requested !== 'after_runtime_idle') this.pendingClaimUsedSettingsBarrier = true;
                return 'after_runtime_idle';
            },
            getPendingQueueState: () => this.materializationRuntime.getPendingQueueState(),
            applyPendingQueueState: (state) => this.materializationRuntime.applyPendingQueueState(state),
            onPendingQueueStateChanged: () => {
                this.emit('metadata-updated');
            },
            getStoredContentCryptoContext: () => this.storedContentCrypto,
        });
        this.sessionRuntimeControls.wakePendingMaterialization = () => this.wakePendingMaterialization();
        Object.assign(this.sessionRuntimeControls, options.pendingMessageComposerAdmissionControls);
        this.sessionRuntimeControls.preparePendingMessageComposerAdmission = async (request) => (
            await this.transcriptApi.preparePendingMessageComposerAdmission(request)
        );

        const { userSocket, sessionConnectionSupervisor, getServerFeaturesSnapshot } = initializeSessionClientConnection({
            token: this.token,
            transport: options.transport,
            sessionId: this.sessionId,
            localMachineId: options.localMachineId,
            userScopedAccountUpdates: this.hasOwnerMetadataAuthority(),
            getMetadataSnapshot: () => this.metadata,
            setSessionSocket: (socket) => {
                if (this.socket !== socket) this.runtimeActivityAcknowledgedConnectionEpoch = undefined;
                this.socket = socket;
            },
            rpcHandlerManager: this.rpcHandlerManager,
            handleUserScopedUpdate: (data, socket) => this.handleUserScopedUpdate(data, socket),
            onUserSocketReconnect: this.readProtectedSessionSettings
                ? () => { void this.refreshProtectedSessionSettings(null); this.protectedPromptLibraryChanged?.(); }
                : undefined,
            // A content-free wake can describe any Session's activity. The
            // existing changes cursor decides whether catalogs actually changed;
            // the wake's routing skips reads this client has no consumer for.
            onAccountCatalogInvalidated: async (wake) => {
                if (this.readProtectedSessionSettings) {
                    if (accountWakeMayChangeSkillRules(wake)) {
                        this.protectedPromptLibraryChanged?.(Number.isSafeInteger(wake.seq) && wake.seq >= 0 ? wake.seq : undefined);
                    }
                    return;
                }
                if (!accountWakeNeedsHostChangesRead({ wake, token: this.token })) return;
                await this.recoveryRuntime.syncChangesOnConnect({ reason: 'live' });
            },
            installSessionSocketEventHandlers: (socket) => this.interactionApi.installSessionSocketEventHandlers(socket),
            classifyTransportErrorToProbeResult,
            onStateChange: (state) => {
                this.currentConnectionState = state;
                if (state.phase === 'auth_failed') this.homeRefusedAbortController.abort();
                this.emit(SESSION_CONNECTION_STATE_EVENT, state);
            },
            shouldKeepUserSocketConnected: () =>
                this.materializationRuntime.shouldKeepUserSocketConnected({
                    hasProviderInputConsumer: this.providerInputConsumer !== null,
                    hasMetadataWaiters: this.interactionApi.hasAccountMetadataWaiters(),
                }),
            kickUserSocketConnect: () => this.kickUserSocketConnect(),
            syncChangesOnConnect: async (opts) => {
                await this.recoveryRuntime.syncChangesOnConnect(opts);
            },
            shouldSyncSessionSnapshotOnConnect: () =>
                shouldSyncSessionSnapshotOnConnect({ metadataVersion: this.metadataVersion, agentStateVersion: this.agentStateVersion }),
            syncSessionSnapshotFromServer: async (opts) => {
                await this.syncSessionSnapshotFromServer(opts);
            },
            flushDurableSessionMutationsOnReconnect: async () => {
                await this.durableMutationOutbox.flush('connect');
                void this.usageLimitRecoveryRuntime.restore().catch(this.usageLimitRecoveryRuntime.reportError);
            },
            recoverAppliedPermissionCompletions: async () => {
                await this.agentStateRequestStore?.recoverAppliedCompletions();
            },
            reofferAcceptedProviderInputSettlementsAfterConnection: () => {
                this.reofferAcceptedProviderInputSettlementsAfterConnection();
            },
            replayLatestSessionPresenceOnReconnect: () => this.transcriptApi.replayLatestPresence(),
            markConnected: () => {
                this.sessionConnectionEpoch += 1;
                for (const [runId, update] of this.executionRunUpdates) {
                    if (typeof update === 'string') this.executionRunUpdates.delete(runId);
                    else this.publishExecutionRunUpdate(update);
                }
                // Relation pushes may have been missed while this Session socket was down.
                this.notificationFactsHold?.invalidate('session');
                const reason = this.hasConnectedOnce ? 'reconnect' : 'connect';
                if (reason === 'reconnect' && this.readProtectedSessionSettings) {
                    void this.refreshProtectedSessionSettings(null);
                }
                this.hasConnectedOnce = true;
                return { reason, epoch: this.sessionConnectionEpoch };
            },
            prepareSessionSyncPendingInputServerContractResult: async (result) => {
                await this.durableMutationOutbox.setSessionSyncPendingInputServerContract(result);
                if (
                    !this.durableMutationDeliveryActive
                    || !supportsRuntimeActivityV2(result)
                    || !supportsSessionSyncPendingInputV1(result)
                ) {
                    return;
                }
                const tail = this.durableMutationOutbox.readRuntimeActivitySnapshotTail();
                const desired = tail.custody?.value ?? tail.settlement?.desiredValue ?? (() => {
                    for (const mutation of this.initialRegisteredSessionStateFieldMutations) {
                        const projection = readRuntimeActivityProjectionWriteFromRegisteredMutation(mutation);
                        if (projection) {
                            return {
                                state: projection.runtimeActivityState,
                                activeCount: projection.runtimeActivityActiveCount,
                                ...(projection.runtimeActivityScheduledWake ? { scheduledWake: projection.runtimeActivityScheduledWake } : {}),
                            } as const;
                        }
                    }
                    return null;
                })();
                if (!desired) return;
                await this.durableMutationOutbox.enqueueRegisteredSessionStateFieldMutation({
                    v: 1,
                    sessionId: this.sessionId,
                    mutationId: resolveRuntimeActivitySnapshotMutationId(this.sessionId),
                    fieldId: 'runtime.activity',
                    deliveryClass: 'durable_best_effort',
                    op: { kind: 'set', value: desired },
                    source: 'runtime',
                    observedAt: Date.now(),
                });
            },
            waitForRuntimeActivityPublisherReadiness: async (abortSignal) => {
                if (!this.durableMutationDeliveryActive) return true;
                while (!abortSignal.aborted) {
                    const tail = this.durableMutationOutbox.readRuntimeActivitySnapshotTail();
                    if (tail.custody === null && tail.settlement !== null) return true;
                    const changed = await this.durableMutationOutbox.waitForRuntimeActivitySnapshotTailChange(
                        tail.sequence,
                        abortSignal,
                    );
                    if (!changed) return false;
                }
                return false;
            },
            setSessionSyncPendingInputServerContractResult: async (result) => {
                this.sessionSyncPendingInputServerContractResult = result;
                this.emit(SESSION_SYNC_SERVER_CONTRACT_EVENT);
                if (
                    result === null
                    || this.sessionSyncPendingInputServerContractResult !== result
                    || result.mode === 'auth_failed'
                    || result.pendingInput === 'indeterminate'
                    || result.pendingInput === 'unsupported'
                ) return;

                // A Run with no Account update demand recovers missed Pending on the renewed Session contract.
                for (const binding of this.executionRunPendingBindings.values()) {
                    if (binding.isCurrent()) binding.wake?.();
                }
                // Reconcile on the renewed contract even if the cached queue was empty before disconnect.
                if (this.providerInputConsumer !== null) {
                    this.wakePendingMaterialization();
                }
            },
            onSessionFollowInvalidated: options.onSessionFollowInvalidated
                ? () => options.onSessionFollowInvalidated!(this.sessionId, this.readProtectedSessionSettings ? true : undefined) : undefined,
        });
        this.userSocket = userSocket;
        if (userSocket) {
            this.releaseAccountWakeConsumer = registerAccountWakeConsumer(this.token, {
                sessionId: this.sessionId,
                receivesWakes: () => !this.closed && this.userSocket === userSocket && userSocket.connected,
                sessionPushesCurrent: () => this.isSnapshotCurrentOnThisConnection(),
            });
        }
        this.holdAccountEncryptionCurrentness(userSocket, options.transport.serverUrl);
        this.sessionConnectionSupervisor = sessionConnectionSupervisor;
        this.readServerFeaturesSnapshot = options.getServerFeaturesSnapshot ?? getServerFeaturesSnapshot;
        this.releaseProtectedSessionSettings = options.observeProtectedSessionSettings?.(settings => {
            this.receiveProtectedSessionSettings(settings);
        });
        // The supervisor publishes a failed construction to Session waiters.
        void this.sessionConnectionSupervisor.start().catch(() => undefined);
        if (!this.hasOwnerMetadataAuthority()) {
            this.recoverSessionActionConfirmations(this.getOrCreateScopedSessionActionConfirmationRequestStore());
        }
        if (options.onSessionFollowInvalidated && options.installSessionFollowWakeReceiver) {
            this.disposeSessionFollowWakeReceiver = options.installSessionFollowWakeReceiver();
        }
    }

    private recoverSessionActionConfirmations(store: AgentStateRequestStore | null): void {
        // Recovered requests have no in-process Action continuation.
        if (!store?.listOutstandingRequests().some((request) => request.source === HAPPIER_ACTION_REQUEST_SOURCE)) return;
        this.sessionActionConfirmationRecovery = retireRecoveredSessionActionConfirmations(store);
        void this.sessionActionConfirmationRecovery.catch((error) => {
            logger.debug('[API] Failed to retire recovered Action confirmations', {
                error: serializeAxiosErrorForLog(error),
            });
        });
    }

    /** The Account socket already pushes identity changes; snapshot reads share its one fresh read. */
    private holdAccountEncryptionCurrentness(userSocket: AccountUpdatesSocket | null, serverBaseUrl: string): void {
        const accountId = readAccountIdFromToken(this.token);
        if (!userSocket || !accountId) return;
        const held = createCredentialAccountEncryptionCurrentness({ accountId, serverBaseUrl, readToken: () => this.token });
        userSocket.on('connect', () => held.connected({ refresh: false }));
        userSocket.on('disconnect', () => held.disconnected());
        userSocket.on('update', (data: Update) => { held.update(data); });
        if (userSocket.connected) held.connected({ refresh: false });
        this.heldAccountEncryptionCurrentness = held;
        this.unregisterConnectedAccountEncryptionCurrentness?.();
        this.unregisterConnectedAccountEncryptionCurrentness = registerConnectedAccountEncryptionCurrentness({
            accountId, token: this.token, serverBaseUrl,
        }, held);
        this.holdNotificationFacts(userSocket);
        this.holdProjectAccountRows(userSocket, serverBaseUrl, accountId);
    }

    /**
     * Private project-row reads (Turn prompt stack, usage attribution) are held only while this
     * owner receives the Account wakes that announce project-row changes on its Account socket.
     */
    private holdProjectAccountRows(userSocket: AccountUpdatesSocket, serverHttpBaseUrl: string, accountId: string): void {
        if (!this.hasOwnerMetadataAuthority()) return;
        const attach = () => {
            if (this.closed || this.projectAccountRowsHold) return;
            this.projectAccountRowsHold = holdSessionProjectAccountRows({ serverHttpBaseUrl, accountId });
        };
        const detach = () => {
            this.projectAccountRowsHold?.release();
            this.projectAccountRowsHold = null;
        };
        userSocket.on('connect', attach);
        userSocket.on('disconnect', detach);
        userSocket.on('update', (data: Update) => {
            if (isProjectAccountRowsAccountWake(data.body)) this.projectAccountRowsHold?.invalidate();
        });
        if (userSocket.connected) attach();
    }

    /**
     * Notification eligibility facts are held only while this owner client receives the pushes
     * that can change them: Account wakes naming `session-follows` (Follow facts and delivery
     * mutes) on this Account socket, and `session-changed` relation pushes on its Session socket.
     */
    private holdNotificationFacts(userSocket: AccountUpdatesSocket): void {
        if (!this.hasOwnerMetadataAuthority()) return;
        const attach = () => {
            if (this.closed || this.notificationFactsHold) return;
            this.notificationFactsHold = holdSessionNotificationFacts(this.token, this.sessionId);
        };
        const detach = () => {
            this.notificationFactsHold?.release();
            this.notificationFactsHold = null;
        };
        userSocket.on('connect', attach);
        userSocket.on('disconnect', detach);
        userSocket.on('update', (data: Update) => {
            if (isNotificationFactsAccountWake(data.body)) this.notificationFactsHold?.invalidate('account');
        });
        if (userSocket.connected) attach();
    }

    private handleUserScopedUpdate(
        data: Update,
        socket: AccountUpdatesSocket,
    ): void {
        if (this.closed || socket !== this.userSocket) return;

        const body = data.body;
        const bodyRecord = body && typeof body === 'object' && !Array.isArray(body)
            ? body as Record<string, unknown>
            : null;
        if (bodyRecord?.t === 'update-session' && bodyRecord.active === false && typeof bodyRecord.id === 'string') {
            this.emit('question-manager-offline', bodyRecord.id);
        }
        const isSettingsEnvelope = bodyRecord?.t === 'update-account'
            && bodyRecord.settingsV2 !== null
            && bodyRecord.settingsV2 !== undefined;
        const isSettingsHint = bodyRecord?.t === 'account-settings-changed';
        if (!isSettingsEnvelope && !isSettingsHint) {
            this.updateRuntime.handleUpdate(data, { source: 'user-scoped' });
            return;
        }

        const rawSettingsVersion = isSettingsEnvelope
            && bodyRecord?.settingsV2
            && typeof bodyRecord.settingsV2 === 'object'
            && !Array.isArray(bodyRecord.settingsV2)
            ? (bodyRecord.settingsV2 as Record<string, unknown>).version
            : bodyRecord?.settingsVersion;
        const settingsVersion = typeof rawSettingsVersion === 'number'
            && Number.isSafeInteger(rawSettingsVersion)
            && rawSettingsVersion >= 0
            ? rawSettingsVersion
            : null;
        if (this.readProtectedSessionSettings) {
            if (isSettingsEnvelope && bodyRecord?.id !== this.protectedSettingsAccountId) return;
            if (this.protectedSettingsCarrier === 'observed') {
                if (this.protectedSessionSettings?.settingsWithheld) return;
                if (settingsVersion === null) this.protectedSessionSettings = null;
                else this.accountSettingsHighestObservedVersion = Math.max(this.accountSettingsHighestObservedVersion, settingsVersion);
                return;
            }
            void this.refreshProtectedSessionSettings(settingsVersion,
                () => socket === this.userSocket && socket.connected === true);
            return;
        }
        const highestKnownSettingsVersion = Math.max(
            getActiveAccountSettingsSnapshot()?.settingsVersion ?? -1,
            this.accountSettingsHighestObservedVersion,
        );
        if (settingsVersion !== null && settingsVersion < highestKnownSettingsVersion) {
            logger.debug('[accountSettings] Ignoring an older live settings version', {
                settingsVersion,
                highestKnownSettingsVersion,
            });
            return;
        }
        if (settingsVersion !== null) {
            this.accountSettingsHighestObservedVersion = Math.max(
                this.accountSettingsHighestObservedVersion,
                settingsVersion,
            );
        }

        const revision = ++this.accountSettingsEventRevision;
        const parsedUpdate = isSettingsEnvelope
            ? AccountSettingsV2GetResponseSchema.safeParse(bodyRecord?.settingsV2)
            : null;
        const parsedSettingsHintVersion = isSettingsHint
            && typeof bodyRecord?.settingsVersion === 'number'
            && Number.isSafeInteger(bodyRecord.settingsVersion)
            && bodyRecord.settingsVersion >= 0
            ? bodyRecord.settingsVersion
            : null;
        if ((parsedUpdate && !parsedUpdate.success) || (isSettingsHint && parsedSettingsHintVersion === null)) {
            logger.debug('[accountSettings] Ignoring malformed live settings envelope; ordinary Pending remains conservative');
            this.accountSettingsSyncBarrier = Promise.resolve(false);
            return;
        }

        const current = (async (): Promise<boolean> => {
            const credentials = await this.readCurrentOwnerCredentials();
            if (!credentials || credentials.token !== this.token) {
                throw new Error('Live account settings require the active session credentials');
            }
            const sourceIsCurrent = (): boolean => (
                !this.closed
                && socket === this.userSocket
                && socket.connected === true
                && revision === this.accountSettingsEventRevision
            );

            if (parsedUpdate?.success && bodyRecord?.t === 'update-account') {
                const accountId = await this.recoveryRuntime.getAccountId();
                if (!accountId || accountId !== bodyRecord.id) {
                    throw new Error('Live account settings do not belong to the authenticated account');
                }
                await applyAccountSettingsV2Update({
                    credentials,
                    update: parsedUpdate.data,
                    shouldCommit: sourceIsCurrent,
                });
            } else if (bodyRecord?.t === 'account-settings-changed') {
                await refreshActiveAccountSettingsFromServer({
                    credentials,
                    minSettingsVersion: parsedSettingsHintVersion,
                    shouldCommit: sourceIsCurrent,
                });
            }
            if (!sourceIsCurrent()) {
                throw new Error('Live account settings source closed before convergence completed');
            }
            return true;
        })().catch((error) => {
            logger.debug('[accountSettings] Live settings convergence failed; ordinary Pending remains conservative', {
                error: serializeAxiosErrorForLog(error),
            });
            return false;
        });

        this.accountSettingsSyncBarrier = current;
        void current.then((didApply) => {
            if (
                !didApply
                || this.closed
                || socket !== this.userSocket
                || socket.connected !== true
                || revision !== this.accountSettingsEventRevision
                || this.accountSettingsSyncBarrier !== current
            ) return;
            this.accountSettingsSyncBarrier = null;
            if (this.pendingClaimUsedSettingsBarrier) {
                this.pendingClaimUsedSettingsBarrier = false;
                this.wakePendingMaterialization();
            }
        });
    }

    /** Undefined for ordinary clients, null while protected settings cannot be used. */
    getProtectedSessionSettings(): ProtectedSessionLiveSettings | null | undefined {
        if (!this.readProtectedSessionSettings) return undefined;
        if (this.protectedSettingsCarrier === 'observed') {
            const settings = this.protectedSessionSettings;
            return settings && settings.settingsVersion >= this.accountSettingsHighestObservedVersion ? settings : null;
        }
        return this.accountSettingsSyncBarrier === null ? this.protectedSessionSettings : null;
    }

    private receiveProtectedSessionSettings(settings: ProtectedSessionLiveSettings | null | undefined): void {
        if (this.closed || settings === undefined && this.protectedSettingsCarrier !== 'observed') return;
        this.protectedSettingsCarrier = settings === undefined ? 'withdrawn' : 'observed';
        this.protectedSettingsRefreshAbort?.abort();
        this.accountSettingsSyncBarrier = null;
        if (!settings) {
            this.protectedSessionSettings = null;
            this.protectedSettingsRefusal = SessionInputDispatchAdmissionError.requesterSettingsUnavailable();
            return;
        }
        if (!settings.settingsWithheld && settings.settingsVersion < this.accountSettingsHighestObservedVersion) return;
        this.protectedSettingsRefusal = undefined;
        const previousTiming = this.protectedSessionSettings?.sessionPendingQueueDeliveryTiming;
        this.protectedSessionSettings = settings;
        this.accountSettingsHighestObservedVersion = settings.settingsVersion;
        const usedBarrier = this.pendingClaimUsedSettingsBarrier;
        this.pendingClaimUsedSettingsBarrier = false;
        if (settings.sessionPendingQueueDeliveryTiming !== 'after_runtime_idle' &&
            (usedBarrier || previousTiming !== settings.sessionPendingQueueDeliveryTiming)) {
            this.wakePendingMaterialization();
        }
    }

    private async refreshProtectedSessionSettings(minimumVersion: number | null, sourceIsCurrent?: () => boolean): Promise<void> {
        const read = this.readProtectedSessionSettings;
        if (!read || this.closed || this.protectedSettingsCarrier === 'observed') return;
        const acceptedVersion = this.protectedSessionSettings?.settingsVersion ?? -1;
        const version = Math.max(acceptedVersion, this.accountSettingsHighestObservedVersion, minimumVersion ?? -1);
        if (minimumVersion !== null && (minimumVersion < version
            || minimumVersion === acceptedVersion && this.accountSettingsSyncBarrier === null)) return;
        this.accountSettingsHighestObservedVersion = version;
        const epoch = this.sessionConnectionEpoch;
        this.protectedSettingsRefreshAbort?.abort();
        // A failed fallback read cannot replace the carrier's established withdrawal.
        if (this.protectedSettingsCarrier !== 'withdrawn') this.protectedSettingsRefusal = undefined;
        const attempt = new AbortController();
        this.protectedSettingsRefreshAbort = attempt;
        const signal = AbortSignal.any([attempt.signal, this.socketAckAbortController.signal]);
        const isCurrent = () => !signal.aborted && !this.closed && this.sessionConnectionEpoch === epoch
            && (sourceIsCurrent?.() ?? true);
        const current = Promise.resolve().then(async () => {
            const settings = await read(version >= 0 ? version : null, signal);
            if (!isCurrent()) return false;
            if (!settings || settings.settingsVersion < version) {
                logger.warnLocalFile('[accountSettings] Protected Session Settings projection is unavailable or below its observed version');
                return false;
            }
            this.protectedSettingsCarrier = 'legacy';
            this.protectedSettingsRefusal = undefined;
            this.protectedSessionSettings = settings;
            this.accountSettingsHighestObservedVersion = settings.settingsVersion;
            return true;
        }).catch((error: unknown) => {
            if (isCurrent()) {
                if (error instanceof PluginError && error.code === REQUESTER_ADMITTED_FACTS_UNAVAILABLE) {
                    this.protectedSettingsRefusal = SessionInputDispatchAdmissionError.requesterSettingsUnavailable(error);
                }
                logger.warnLocalFile('[accountSettings] Protected Session Settings refresh failed');
            }
            return false;
        });
        this.accountSettingsSyncBarrier = current;
        const applied = await current;
        if (this.protectedSettingsRefreshAbort === attempt) this.protectedSettingsRefreshAbort = null;
        if (applied && isCurrent() && this.accountSettingsSyncBarrier === current) {
            this.accountSettingsSyncBarrier = null;
            this.pendingClaimUsedSettingsBarrier = false;
            this.wakePendingMaterialization();
        }
    }

    subscribeProtectedPromptLibraryChange(listener: (accountChangesCursor?: number) => void): () => void {
        this.protectedPromptLibraryChanged = listener;
        return () => { if (this.protectedPromptLibraryChanged === listener) this.protectedPromptLibraryChanged = null; };
    }

    bindPromptLibraryAccountOperation(read: () => SavedSecretOperationContextV1 | undefined): () => void {
        this.readPromptLibraryAccountOperation = read;
        return () => {
            if (this.readPromptLibraryAccountOperation === read) this.readPromptLibraryAccountOperation = undefined;
        };
    }

    private async refreshDemandedAccountCatalogs(catalogs: readonly AccountCatalog[]): Promise<void> {
        if (this.closed || !this.hasOwnerMetadataAuthority()) return;
        // Both socket invalidation and recovery re-observe the admitted Home's
        // existing Account holders. Prompt hydration joins its in-flight read
        // and publishes to the captured host observer used by live selection.
        await runWithServerHttpBaseUrl(this.transport.serverUrl, async () => {
            await Promise.all([
                catalogs.includes('mcpServers') ? this.sessionHandlersRegistration.refreshDemandedMcpCatalog() : undefined,
                (async () => {
                    const account = getActiveAccountSettingsSnapshot();
                    const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
                    const scopeKey = account?.scopeKey;
                    const credentials = await this.readCurrentOwnerCredentials();
                    if (!scopeKey || credentials?.token !== this.token
                        || resolveAccountSettingsScopeKey(credentials) !== scopeKey) return;
                    const refreshers: Record<AccountCatalog, () => Promise<unknown> | undefined> = {
                        promptLibrary: () => refreshDemandedSessionPromptLibraryCatalogAfterChange({ credentials,
                            scopeKey, lifetimeToken,
                            readOperationContext: this.readPromptLibraryAccountOperation }),
                        mcpServers: () => refreshDemandedActiveMcpServerCatalog({ token: this.token }),
                        notificationChannels: () => refreshDemandedActiveNotificationChannelCatalog({ token: this.token }),
                        profiles: () => refreshDemandedActiveProfileCatalog({ token: this.token }),
                        approvalProfiles: () => refreshDemandedActiveApprovalProfileCatalog({ token: this.token }),
                        sessionApprovalConsents: () => refreshDemandedSessionApprovalConsents({ credentials }),
                        providerConnections: () => refreshDemandedActiveProviderConnectionsCatalog({ token: this.token }),
                    };
                    await Promise.all(catalogs.map(catalog => refreshers[catalog]()));
                })(),
            ]);
        });
    }

    private async refreshAccountSettingsForMinimumVersion(settingsVersion: number | null): Promise<void> {
        // Account settings are Account-owner state. A shared editor neither
        // reads nor persists them, so reconnect stays a transport concern.
        if (!this.hasOwnerMetadataAuthority()) {
            throw new SessionOwnerAuthorityUnavailableError('Account settings convergence');
        }
        if (settingsVersion !== null) {
            this.accountSettingsHighestObservedVersion = Math.max(
                this.accountSettingsHighestObservedVersion,
                settingsVersion,
            );
        }
        const revision = ++this.accountSettingsEventRevision;
        const socket = this.socket;
        const connectionEpoch = this.sessionConnectionEpoch;
        let failure: unknown = null;
        const sourceIsCurrent = (): boolean => (
            !this.closed
            && revision === this.accountSettingsEventRevision
            && socket === this.socket
            && socket.connected === true
            && connectionEpoch === this.sessionConnectionEpoch
        );
        const current = (async (): Promise<boolean> => {
            const credentials = await this.readCurrentOwnerCredentials();
            if (!credentials || credentials.token !== this.token) {
                throw new Error('Reconnect account settings require the active session credentials');
            }
            const accountId = await this.recoveryRuntime.getAccountId();
            if (!accountId) {
                throw new Error('Reconnect account settings require an authenticated account');
            }
            await refreshActiveAccountSettingsFromServer({
                credentials,
                minSettingsVersion: settingsVersion,
                shouldCommit: sourceIsCurrent,
            });
            if (!sourceIsCurrent()) {
                throw new Error('Reconnect account settings source became stale');
            }
            return true;
        })().catch((error) => {
            failure = error;
            logger.debug('[accountSettings] Request-only reconnect convergence failed; ordinary Pending remains conservative', {
                settingsVersion,
                error: serializeAxiosErrorForLog(error),
            });
            return false;
        });

        this.accountSettingsSyncBarrier = current;
        const didApply = await current;
        if (!didApply) {
            throw failure instanceof Error ? failure : new Error('Reconnect account settings convergence failed');
        }
        if (!sourceIsCurrent() || this.accountSettingsSyncBarrier !== current) return;
        this.accountSettingsSyncBarrier = null;
        this.pendingClaimUsedSettingsBarrier = false;
        this.accountSettingsHighestObservedVersion = Math.max(
            this.accountSettingsHighestObservedVersion,
            getActiveAccountSettingsSnapshot()?.settingsVersion ?? -1,
        );
        this.wakePendingMaterialization();
    }

    private async waitForSessionRuntimeControls(signal?: AbortSignal): Promise<boolean> {
        const lifetime = signal
            ? AbortSignal.any([signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        if (lifetime.aborted || this.closed) return false;
        if (this.sessionRuntimeControlsSettled) return true;
        return await new Promise<boolean>((resolve) => {
            const finish = (ready: boolean) => {
                this.off(SESSION_RUNTIME_CONTROLS_EVENT, onControls);
                lifetime.removeEventListener('abort', onAbort);
                resolve(ready);
            };
            const onControls = () => finish(true);
            const onAbort = () => finish(false);
            this.on(SESSION_RUNTIME_CONTROLS_EVENT, onControls);
            lifetime.addEventListener('abort', onAbort, { once: true });
            if (lifetime.aborted || this.closed) finish(false);
            else if (this.sessionRuntimeControlsSettled) finish(true);
        });
    }

    setSessionRuntimeControls(controls: SessionRuntimeControls | null): void {
        const hadGoalControls = typeof this.sessionRuntimeControls.setGoal === 'function'
            || typeof this.sessionRuntimeControls.clearGoal === 'function';
        const hadCancellationControl = typeof this.sessionRuntimeControls.cancelActiveTurn === 'function';
        this.nativeUsageLimitReadiness = controls?.checkUsageLimitRecoveryNow ?? null;
        applySessionRuntimeControls(this.sessionRuntimeControls, controls);
        Object.assign(this.sessionRuntimeControls, this.usageLimitRecoveryRuntime.controls);
        void this.usageLimitRecoveryRuntime.restore().catch(this.usageLimitRecoveryRuntime.reportError);
        this.sessionRuntimeControlsSettled = true;
        this.emit(SESSION_RUNTIME_CONTROLS_EVENT);
        this.sessionRuntimeControls.preparePendingMessageComposerAdmission = async (request) => (
            await this.transcriptApi.preparePendingMessageComposerAdmission(request)
        );
        this.publishSessionRuntimeControlCapabilities({ hadGoalControls, hadCancellationControl, runtimeInstalled: controls !== null });
    }

    /** Admit the yield before question publication and dispatch after its acknowledgement. */
    prepareQuestionTurnYield(sourceTurnId: string): (() => Promise<boolean>) | null {
        if (this.hostCurrentTurnFacts?.turnId !== sourceTurnId) return async () => true;
        const cancelActiveTurn = this.sessionRuntimeControls.cancelActiveTurn;
        if (!cancelActiveTurn) return null;
        return async () => {
            if (this.hostCurrentTurnFacts?.turnId !== sourceTurnId) return true;
            if (this.sessionRuntimeControls.cancelActiveTurn !== cancelActiveTurn) return false;
            // The host lifecycle reads this intent before native cancellation can publish a terminal outcome.
            this.questionWaitTurnId = sourceTurnId;
            try {
                await cancelActiveTurn();
            } catch (error) {
                if (this.hostCurrentTurnFacts?.turnId === sourceTurnId
                    && this.questionWaitTurnId === sourceTurnId) this.questionWaitTurnId = null;
                throw error;
            }
            return true;
        };
    }

    readQuestionWaitTurnId(): string | null {
        return this.questionWaitTurnId;
    }

    async clearQuestionWaitTurn(sourceTurnIds: readonly string[] = []): Promise<void> {
        const turnIds = new Set(sourceTurnIds);
        if (this.questionWaitTurnId) turnIds.add(this.questionWaitTurnId);
        this.questionWaitTurnId = null;
        // This is called by explicit question withdrawal, never incidental
        // runtime cleanup. The exact mutation also settles an already ended wait.
        for (const turnId of turnIds) {
            await this.enqueueSessionTurnMutation({ v: 1, sessionId: this.sessionId,
                mutationId: randomUUID(), observedAt: Date.now(), action: 'cancel', turnId,
                reason: 'explicit_stop' });
        }
    }

    private publishSessionRuntimeControlCapabilities(options: Readonly<{
        hadGoalControls: boolean;
        hadCancellationControl: boolean;
        runtimeInstalled: boolean;
    }>): void {
        const sessionGoalSetSupported = typeof this.sessionRuntimeControls.setGoal === 'function';
        const sessionGoalClearSupported = typeof this.sessionRuntimeControls.clearGoal === 'function';
        const explicitTurnCancellationSupported = options.runtimeInstalled || options.hadCancellationControl
            ? typeof this.sessionRuntimeControls.cancelActiveTurn === 'function'
            : undefined;
        const currentCapabilities = this.agentState?.capabilities;
        // A previous control write may still be queued when the runtime withdraws it.
        const cancellationChanged = explicitTurnCancellationSupported !== undefined
            && (currentCapabilities?.explicitTurnCancellationSupported !== explicitTurnCancellationSupported
                || options.hadCancellationControl !== explicitTurnCancellationSupported);
        if (
            !cancellationChanged
            && currentCapabilities?.sessionGoalSetSupported === sessionGoalSetSupported
            && currentCapabilities?.sessionGoalClearSupported === sessionGoalClearSupported
        ) {
            return;
        }
        // Missing Goal fields already mean unsupported. On retirement, publish only when
        // a capability changed or a previous runner left a positive Goal snapshot.
        if (
            !cancellationChanged
            && !sessionGoalSetSupported
            && !sessionGoalClearSupported
            && !options.hadGoalControls
            && currentCapabilities?.sessionGoalSetSupported === undefined
            && currentCapabilities?.sessionGoalClearSupported === undefined
        ) {
            return;
        }
        updateAgentStateBestEffort(
            this,
            (currentState) => ({
                ...currentState,
                capabilities: {
                    ...(currentState.capabilities && typeof currentState.capabilities === 'object'
                        ? currentState.capabilities
                        : {}),
                    sessionGoalSetSupported,
                    sessionGoalClearSupported,
                    ...(explicitTurnCancellationSupported === undefined ? {} : { explicitTurnCancellationSupported }),
                },
            }),
            '[session]',
            'session_runtime_control_capabilities',
        );
    }

    /** The daemon route for owner facts this runner can't write itself; the runtime host provides it once the Agent is open. */
    bindOwnerRuntimeFactsPublisher(publish: PublishSessionOwnerRuntimeFacts): void {
        this.ownerRuntimeFactsPublisher = publish;
        const changed = this.roleChangedBeforeAgentOpen;
        this.roleChangedBeforeAgentOpen = undefined;
        if (changed) void publish({ sessionRoles: changed }).catch(error => logger.warn(
            '[API] The daemon could not drop the Role this Session started with', { sessionId: this.sessionId, error: serializeAxiosErrorForLog(error) }));
    }

    getStopReason(): SessionLifecycleStateReason | null {
        return this.stopReason;
    }

    wasStoppedByPerson(): boolean {
        return this.stoppedByPerson;
    }

    hasOwnerMetadataAuthority(): boolean {
        return this.metadataAuthorityKind === 'owner';
    }

    canWriteOwnerMetadata(): boolean {
        // Exact protected hosts retain the owner principal for Session operations,
        // but launch lends only the Session key and never the owner-envelope key.
        return this.readSessionSnapshotMetadataAuthority() === 'owner';
    }

    private runSessionRequest<T>(request: () => T): T {
        return runWithServerHttpBaseUrl(this.transport.serverUrl, request);
    }

    private async readCurrentOwnerCredentials(): Promise<StoredCredentials | null> {
        // A shared editor must never discover globally stored Account
        // credentials: an unrelated signed-in Account on the endpoint machine
        // is not this Session's owner and cannot retarget this client.
        if (!this.hasOwnerMetadataAuthority()) return null;
        const active = await this.readInjectedOwnerCredentials?.().catch(() => null);
        if (active?.token === this.token) return active;
        return this.ownerCredentials?.token === this.token
            ? this.ownerCredentials
            : null;
    }

    /** The sign-in of the person this Session belongs to: the one a guest lent it, or its owner's. Never the Machine's for a guest. */
    private async readSessionPersonCredentials(): Promise<StoredCredentials | null> {
        return this.runtimePrincipalCredentials ?? await this.readCurrentOwnerCredentials();
    }

    /** This runner's own Session key and Machine, for a send whose sign-in may open neither. */
    private readHeldSessionSendTarget() {
        const crypto = this.storedContentCrypto;
        if (crypto.mode !== 'e2ee' || crypto.ctx.encryptionVariant !== 'dataKey') return {};
        return {
            exactSessionMaterial: { sessionId: this.sessionId, material: { mode: 'e2ee' as const, dataEncryptionKey: crypto.ctx.encryptionKey } },
            ...(this.localMachineId ? { targetMachineId: this.localMachineId } : {}),
        };
    }

    private supportsSessionFollowWakeAdmission(): boolean {
        const serverFeatures = this.getServerFeaturesSnapshot();
        return serverFeatures?.status === 'ready'
            && readServerEnabledBit(serverFeatures.features, 'sessions.autonomousExchange') === true;
    }

    /**
     * A runner started within the cache TTL publishes disk Settings and reads Home
     * only on a live Settings event, so current-authority readers would otherwise
     * wait for an unrelated Settings write. Confirm once through the request-only
     * owner; a failure stays retryable by the caller.
     */
    private confirmCachedAccountSettings(credentials: StoredCredentials, settingsVersion: number): Promise<boolean> {
        this.cachedAccountSettingsConfirmation ??= refreshActiveAccountSettingsFromServer({
            credentials,
            minSettingsVersion: settingsVersion,
            shouldCommit: () => !this.closed && this.accountSettingsSyncBarrier === null,
        }).then(() => true, (error: unknown) => {
            logger.debug('[accountSettings] Cached Settings confirmation failed; Pending stays retryable', {
                error: serializeAxiosErrorForLog(error),
            });
            return false;
        }).finally(() => { this.cachedAccountSettingsConfirmation = null; });
        return this.cachedAccountSettingsConfirmation;
    }

    private async readCurrentAutonomousCheckIn(originatingDiscussion?: DiscussionAddressV1) {
        if (!this.supportsSessionFollowWakeAdmission() || !this.hasOwnerMetadataAuthority()
            || originatingDiscussion && !this.readDiscussionAutonomousCheckIn) return null;
        const readOverride = async () => originatingDiscussion
            ? await this.readDiscussionAutonomousCheckIn?.(originatingDiscussion) : undefined;
        const protectedSettings = this.getProtectedSessionSettings();
        if (protectedSettings !== undefined) {
            const preference = protectedSettings?.coordinationAutonomousCheckIn;
            if (this.closed) return null;
            if (!preference) {
                if (this.protectedSettingsRefusal) throw this.protectedSettingsRefusal;
                if (protectedSettings) throw SessionInputDispatchAdmissionError.requesterSettingsUnavailable();
                return null;
            }
            try {
                const override = await readOverride();
                if (override === null || this.closed || this.getProtectedSessionSettings() !== protectedSettings) return null;
                return { afterTurns: resolveAutonomousExchangeAfterTurnsV1(preference.afterTurns, override) };
            } catch {
                return null;
            }
        }
        const credentials = await this.readCurrentOwnerCredentials();
        let snapshot = getActiveAccountSettingsSnapshot();
        if (credentials && snapshot?.source === 'cache' && this.accountSettingsSyncBarrier === null
            && this.hasOwnerMetadataAuthority() && snapshot.scopeKey === resolveAccountSettingsScopeKey(credentials)) {
            if (!await this.confirmCachedAccountSettings(credentials, snapshot.settingsVersion)) return null;
            snapshot = getActiveAccountSettingsSnapshot();
        }
        if (!credentials || !snapshot || snapshot.source !== 'network'
            || this.accountSettingsSyncBarrier !== null
            || snapshot.scopeKey !== resolveAccountSettingsScopeKey(credentials)) return null;
        const lifetimeToken = getActiveAccountSettingsSnapshotLifetimeToken();
        try {
            const override = await readOverride();
            if (override === null || this.closed || this.accountSettingsSyncBarrier !== null
                || getActiveAccountSettingsSnapshotLifetimeToken() !== lifetimeToken
                || accountSettingsKeysChanged(snapshot, getActiveAccountSettingsSnapshot(), {
                    settings: ['coordinationAutonomousCheckIn'],
                })
                || !(await this.readCurrentOwnerCredentials())) return null;
            return { afterTurns: resolveAutonomousExchangeAfterTurnsV1(
                snapshot.settings.coordinationAutonomousCheckIn.afterTurns, override) };
        } catch {
            return null;
        }
    }

    /** Authenticated owner facts only; the question owner decides manager eligibility. */
    async readQuestionSessionSnapshot(sessionId: string): Promise<QuestionSessionSnapshot | null> {
        try {
            if (this.closed || !sessionId.trim()) return null;
            const credentials = await this.readCurrentOwnerCredentials();
            const accountId = credentials ? readAccountIdFromToken(credentials.token) : null;
            if (!credentials || !accountId) return null;
            const rawSession = await this.runSessionRequest(() => fetchSessionByIdCompat({
                token: this.token, sessionId, reason: 'waitForMetadataUpdate',
            }));
            if (!rawSession || rawSession.id !== sessionId || rawSession.effectiveAccess?.level !== 'owner') return null;
            const accountEncryptionCurrentness = await this.runSessionRequest(() => this.readAccountEncryptionCurrentnessForRead());
            const { value: { metadata } } = await readSessionMetadataTupleWriterSnapshot({
                credentials, rawSession, accountEncryptionCurrentness,
            });
            const managerSessionId = readSessionManagerSessionIdV1(rawSession);
            return {
                sessionId: rawSession.id,
                accountId,
                managerSessionId,
                managerPolicy: managerSessionId === null ? null
                    : await this.runSessionRequest(() => readSessionManagerPolicy({ token: this.token, sessionId })),
                active: rawSession.active,
                // Active is the exact Session runtime's reachability, not a separate Machine presence claim.
                available: resolveSessionAutoResumeAdmissionV1({ metadata, archivedAt: rawSession.archivedAt,
                    machineAvailable: rawSession.active === true, authorityAvailable: true }) === 'eligible',
                answersWorkerQuestions: readSessionAnswersWorkerQuestionsV1(metadata),
            };
        } catch {
            return null;
        }
    }

    subscribeQuestionManagerOffline(listener: (sessionId: string) => Promise<void>): () => void {
        const onOffline = (sessionId: string) => {
            void listener(sessionId).catch(() => logger.debug('[API] Pending question pass-up unavailable'));
        };
        this.on('question-manager-offline', onOffline);
        return () => { this.off('question-manager-offline', onOffline); };
    }

    observeFinishedTurn(turnId: string, onFinished: () => void): () => void {
        const observation = { turnId, onFinished };
        this.finishedTurnObservation = observation;
        if (this.lastFinishedTurnId === turnId) this.acceptFinishedTurn(turnId);
        else void this.refreshFinishedTurn();
        return () => {
            if (this.finishedTurnObservation === observation) this.finishedTurnObservation = null;
        };
    }

    private acceptFinishedTurn(turnId: string): void {
        this.lastFinishedTurnId = turnId;
        const observation = this.finishedTurnObservation;
        if (observation?.turnId !== turnId) return;
        this.finishedTurnObservation = null;
        observation.onFinished();
    }

    private async refreshFinishedTurn(): Promise<void> {
        const observation = this.finishedTurnObservation;
        if (!observation || this.closed || !this.socket?.connected) return;
        try {
            const session = await this.runSessionRequest(() => fetchSessionByIdCompat({
                token: this.token, sessionId: this.sessionId, sessionDetailProof: this.transport.sessionDetailProof, reason: 'primaryTurnRuntimeState', projection: SESSION_DETAIL_FINISHED_TURN_PROJECTION,
            }));
            if (this.finishedTurnObservation === observation && session?.finishedTurnId === observation.turnId) {
                this.acceptFinishedTurn(session.finishedTurnId);
            }
        } catch (error) {
            logger.debug('[API] Failed to read the Session Finished verdict', { error: serializeAxiosErrorForLog(error) });
        }
    }

    private readSessionSnapshotMetadataAuthority(): SessionMetadataAuthority['kind'] {
        const credentials = this.ownerCredentials;
        const scope = readProtectedSessionDataKeyScope(credentials);
        // The admitted Session host can converge its shared snapshot with the
        // Session key even when its launch deliberately withheld the Account root.
        if (scope?.requesterSession?.sessionId === this.sessionId
            && scope.serverId === this.serverBinding.serverId
            && scope.serverHttpBaseUrl === this.serverBinding.serverUrl
            && credentials?.token === this.token) {
            return 'shared_editor';
        }
        return this.metadataAuthorityKind;
    }

    private syncSessionSnapshotFromServer(opts: { reason: SessionSnapshotRefreshReason }): Promise<boolean> {
        if (this.closed) return Promise.resolve(false);
        if (this.snapshotSyncInFlight) return this.snapshotSyncInFlight;

        const p = (async (): Promise<boolean> => {
            try {
                const metadataAuthority = this.readSessionSnapshotMetadataAuthority();
                const credentials = metadataAuthority !== 'owner' ? null
                    : this.metadataLayoutVersion === SESSION_METADATA_LAYOUT_VERSION_V1
                        ? await this.readCurrentOwnerCredentials()
                        : this.ownerCredentials;
                // Read-only snapshot: the held witness opens stored content; writes re-read fresh.
                const accountEncryptionCurrentness = metadataAuthority === 'owner'
                    ? await this.runSessionRequest(() => this.readAccountEncryptionCurrentnessForRead())
                    : null;
                return await this.runSessionRequest(async () => syncSessionSnapshotFromServer({
                    token: this.token,
                    sessionId: this.sessionId,
                    sessionDetailProof: this.transport.sessionDetailProof,
                    credentials,
                    metadataAuthority,
                    accountEncryptionCurrentness,
                    ...this.storedContentCrypto,
                    appliedOwnerTuple: this.appliedOwnerTuple,
                    currentMetadataLayoutVersion: this.metadataLayoutVersion,
                    currentMetadataVersion: this.metadataVersion,
                    currentAgentStateVersion: this.agentStateVersion,
                    currentMetadata: this.metadata,
                    currentAgentState: this.agentState,
                    sessionConnectionSupervisor: this.sessionConnectionSupervisor,
                    isClosed: () => this.closed,
                    setOrganizationSnapshot: (organization) => {
                        this.rolePromptOrganization = organization;
                    },
                    setProjectKeySnapshot: projectKey => { this.projectKey = projectKey; },
                    setArchivedAtSnapshot: async archivedAt => {
                        this.applyArchivedAtSnapshot(archivedAt);
                        await this.agentStateRequestStore?.reconcileSessionArchive();
                    },
                    setMetadataSnapshot: (metadata, version, layoutVersion) => {
                        if (!this.isMetadataSnapshotCurrent(layoutVersion, version)) return;
                        this.openedSharedMetadata = null;
                        this.metadata = metadata;
                        this.metadataLayoutVersion = layoutVersion;
                        this.metadataVersion = version;
                        this.emit('metadata-updated');
                    },
                    setAgentStateSnapshot: (agentState, version) => {
                        if (version < this.agentStateVersion) return;
                        this.agentState = agentState;
                        this.agentStateVersion = version;
                    },
                    setMetadataEnvelopeTupleSnapshot: (snapshot, basis) => {
                        if (!this.isMetadataSnapshotCurrent(snapshot.metadataLayoutVersion, snapshot.metadataVersion)) return;
                        const changed = this.applyMetadataEnvelopeTupleSnapshot(snapshot);
                        this.appliedOwnerTuple = basis ? { basis, snapshot } : undefined;
                        if (changed) this.emit('metadata-updated');
                    },
                    setSharedMetadataTupleSnapshot: (snapshot) => {
                        if (this.applySharedMetadataSnapshot(snapshot)) this.emit('metadata-updated');
                    },
                    applyPendingQueueState: (state) => {
                        if (this.materializationRuntime.applyPendingQueueState(state)) {
                            this.emit('metadata-updated');
                        }
                    },
                    reconcilePendingExecutionRunTarget: (runId) => this.notifyExecutionRunPendingTarget(runId),
                    applyLatestTurnStatus: (status, observedAt) => {
                        this.materializationRuntime.applyLatestTurnStatus(status, observedAt);
                    },
                    reason: opts.reason,
                }));
            } catch (error) {
                logger.debug('[API] Failed to sync session snapshot from server', {
                    reason: opts.reason,
                    error: serializeAxiosErrorForLog(error),
                });
                if (
                    error
                    && typeof error === 'object'
                    && (error as { code?: unknown }).code
                      === 'metadata_privacy_upgrade_required'
                ) {
                    throw error;
                }
                return false;
            }
        })();

        const readEpoch = this.socket?.connected === true ? this.sessionConnectionEpoch : null;
        const inFlight = p.then((synced) => {
            if (synced && readEpoch !== null && readEpoch === this.sessionConnectionEpoch && this.socket?.connected === true) {
                this.snapshotReadConnectionEpoch = readEpoch;
            }
            if (synced && !this.closed) this.agentStateRequestStore?.replayCompletedResponseTargets();
            return synced;
        }).finally(() => {
            if (this.snapshotSyncInFlight === inFlight) {
                this.snapshotSyncInFlight = null;
            }
        });
        this.snapshotSyncInFlight = inFlight;

        return this.snapshotSyncInFlight;
    }

    /**
     * Canonical local turn mutations are the truthful local turn lifecycle: keep the cached
     * latest-turn-status snapshot in sync immediately. Terminal drain/catch-up side effects run
     * only after the matching turn mutation is durable.
     */
    private observeSessionTurnMutationForCachedTurnStatus(mutation: SessionTurnMutationV1): Readonly<{ isTerminal: boolean }> {
        return this.materializationRuntime.observeSessionTurnMutationAction(mutation.action, mutation.observedAt);
    }

    /**
     * On durable terminal turns, wake the pending consumer and run a throttled pending-queue
     * reconcile (recovers lost pending-count nudges). Without this a stale 'in_progress' snapshot
     * can keep blocking pending-queue materialization until a manual "Send now" (fail-safe: a
     * duplicate wake/reconcile is harmless; a missing one strands queued messages).
     */
    private observeDurableTerminalSessionTurnMutationForPendingDrain(mutation: SessionTurnMutationV1): void {
        if (this.closed) return;
        const observed = this.materializationRuntime.observeSessionTurnMutationAction(mutation.action, mutation.observedAt);
        if (!observed.isTerminal) return;
        const pendingQueueState = this.materializationRuntime.getPendingQueueState();
        logger.debug('[pendingQueue] turn-end drain trigger', {
            sessionId: this.sessionId,
            action: mutation.action,
            pendingCount: pendingQueueState.known ? pendingQueueState.pendingCount : null,
        });
        this.emit('metadata-updated');
        void this.reconcilePendingQueueState({ force: false }).catch(() => undefined);
    }

    /**
     * Materialization-skip observability: a known-positive pending count with no materialize
     * attempt is the silent-stuck shape — emit a structured log with the gate inputs.
     */
    private logPendingMaterializationSkip(stage: string): void {
        const pendingQueueState = this.materializationRuntime.getPendingQueueState();
        if (!pendingQueueState.known || pendingQueueState.pendingCount <= 0) return;
        logger.debug('[pendingQueue] materialization skipped', {
            sessionId: this.sessionId,
            stage,
            pendingCount: pendingQueueState.pendingCount,
            pendingVersion: pendingQueueState.pendingVersion,
            latestTurnStatus: this.materializationRuntime.getLatestTurnStatus() ?? null,
            hasActiveLocalTurn: this.materializationRuntime.hasActiveLocalTurn(),
        });
    }

    private async reconcileTurnStatusBeforePendingMaterializationIfNeeded(): Promise<boolean> {
        if (this.materializationRuntime.shouldForceRefreshStaleBlockedTurnStatus()) {
            await this.syncSessionSnapshotFromServer({ reason: 'explicit-drain' });
        }
        if (!this.materializationRuntime.shouldRefreshTurnStatusBeforePendingMaterialization()) {
            return true;
        }
        const refreshed = await this.syncSessionSnapshotFromServer({ reason: 'explicit-drain' });
        if (!refreshed) {
            return false;
        }
        this.materializationRuntime.markTurnStatusRefreshPendingVersion();
        return true;
    }

    private kickUserSocketConnect(): void {
        if (this.closed) return;
        if (
            !this.socket?.connected
            && this.currentConnectionState.phase !== 'online'
            && this.currentConnectionState.phase !== 'connecting'
        ) {
            return;
        }
        if (!this.userSocket || this.userSocket.connected) return;
        try {
            this.userSocket.connect();
        } catch {
            // ignore; transcript recovery will handle missed updates
        }
    }

    private maybeScheduleUserSocketDisconnect(): void {
        if (this.closed) return;
        if (this.materializationRuntime.shouldKeepUserSocketConnected({
            hasProviderInputConsumer: this.providerInputConsumer !== null,
            hasMetadataWaiters: this.interactionApi.hasAccountMetadataWaiters(),
        })) return;
        try {
            this.userSocket?.disconnect();
        } catch {
            // ignore
        }
    }

    private shouldRunStartupTranscriptCatchUp(): boolean {
        return this.startedByDaemonProcess
            || this.metadata?.startedBy === 'daemon'
            || this.metadata?.startedFromDaemon === true;
    }

    private async catchUpSessionMessages(catchUpRequest: SessionCatchUpRequest): Promise<void> {
        await catchUpSessionMessagesViaPort({
            recoveryRuntime: this.recoveryRuntime,
        }, catchUpRequest);
    }

    onUserMessage(callback: SessionProviderInputConsumer) {
        this.interactionApi.onUserMessage(callback);
    }

    waitForMetadataUpdate(abortSignal?: AbortSignal): Promise<boolean> {
        return this.interactionApi.waitForMetadataUpdate(abortSignal);
    }

    /**
     * Ensure we have a decrypted metadata snapshot from the server.
     *
     * Unlike waitForMetadataUpdate(), this does not resolve early just because the socket connected.
     * It resolves only once metadataVersion is >= 0 and metadata is available (or times out).
     */
    async ensureMetadataSnapshot(opts?: { timeoutMs?: number; abortSignal?: AbortSignal }): Promise<Metadata | null> {
        return await this.interactionApi.ensureMetadataSnapshot(opts);
    }

    /**
     * Force a session snapshot sync from the server.
     *
     * This is useful when metadata/agentState may have been updated by another client (e.g. daemon RPC)
     * and this runner needs the latest snapshot before making turn decisions (e.g. replaySeedV1).
     */
    async refreshSessionSnapshotFromServerBestEffort(opts?: { reason?: SessionSnapshotRefreshReason }): Promise<void> {
        // Before a Turn the runtime needs current metadata. A snapshot read on this live
        // connection is kept current by its Session pushes; only a new connection re-reads.
        if (opts?.reason === 'primaryTurnRuntimeState' && this.isSnapshotCurrentOnThisConnection()) return;
        await this.interactionApi.refreshSessionSnapshotFromServerBestEffort(opts);
    }

    /**
     * Force and observe an authoritative session snapshot sync.
     *
     * Startup authority handoff uses this fail-closed surface after the publisher claim. Callers
     * must not substitute the cached `ensureMetadataSnapshot` or the best-effort refresh.
     */
    async refreshSessionSnapshotFromServerRequired(opts?: { reason?: SessionSnapshotRefreshReason; afterCurrentRead?: boolean }): Promise<void> {
        // A caller acting on an already committed external intent cannot use
        // a response captured by an earlier read. After this barrier, the next
        // sync either starts a read or joins one started after this invocation.
        if (opts?.afterCurrentRead && this.snapshotSyncInFlight) await this.snapshotSyncInFlight;
        await this.interactionApi.refreshSessionSnapshotFromServerRequired(opts);
    }

    publishUsageObservation(
        input: Omit<
            Parameters<ReturnType<typeof createSessionClientUsageObservationPublisher>['publish']>[0],
            'sessionId'
        >,
    ): ReturnType<ReturnType<typeof createSessionClientUsageObservationPublisher>['publish']> {
        return this.usageObservationPublisher.publish({
            sessionId: this.sessionId,
            ...input,
        });
    }

    enqueueUserTextMessageCommitted(
        text: string,
        opts: CommittedTranscriptUserMessageOptions,
    ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
        const update = this.transcriptApi.enqueueUserTextMessageCommitted(text, opts);
        this.trackPendingUpdate(this.pendingTranscriptMessageUpdates, update);
        return update;
    }

    private async notifyDaemonConnectedServiceTurnLifecycle(
        event: 'prompt_or_steer' | 'task_started' | 'assistant_message_end' | 'turn_cancelled',
    ): Promise<void> {
        if (!this.startedByDaemonProcess) return;
        try {
            const result = await notifyDaemonConnectedServiceTurnLifecycleViaControl({
                sessionId: this.sessionId,
                event,
                ...(this.environment[HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY]
                    ? {
                        connectedServiceSelectionsEnvRaw:
                            this.environment[HAPPIER_CONNECTED_SERVICE_SELECTIONS_ENV_KEY],
                    }
                    : {}),
            });
            const resultError =
                result
                && typeof result === 'object'
                && 'error' in result
                && typeof result.error === 'string'
                    ? result.error
                    : null;
            if (resultError) {
                logger.debug('[SESSION CLIENT] Failed to notify daemon connected-service turn lifecycle (non-fatal)', {
                    sessionId: this.sessionId,
                    event,
                    error: resultError,
                });
            }
        } catch (error) {
            logger.debug('[SESSION CLIENT] Connected-service turn lifecycle notify threw (non-fatal)', {
                sessionId: this.sessionId,
                event,
                error: serializeAxiosErrorForLog(error),
            });
        }
    }

    async enqueueSessionUserMessage(params: Readonly<{
        callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1;
        text: string;
        localId?: string;
        meta?: Record<string, unknown>;
        requestedAction?: import('@happier-dev/protocol').PendingRequestedActionV1;
        recipient?: import('@happier-dev/protocol').ParticipantRecipientV1;
        structuredInputAdmissionPolicy?: SessionStructuredInputAdmissionPolicyV1;
        inputAdmission?: Readonly<{
            provenance: import('@happier-dev/protocol').SessionMessageProvenance;
            request: import('@happier-dev/protocol').SessionInputRequest;
        }>;
    }>): Promise<void> {
        void this.notifyDaemonConnectedServiceTurnLifecycle('prompt_or_steer');
        await this.transcriptApi.enqueueSessionUserMessage(params);
    }

    async enqueueSessionUserMessageWithDisposition(params: Readonly<{
        callerInputAuthorization?: import('@happier-dev/protocol').ExternalActionExecutionAuthorizationV1;
        text: string;
        localId: string;
        meta?: Record<string, unknown>;
        requestedAction?: import('@happier-dev/protocol').PendingRequestedActionV1;
        recipient?: import('@happier-dev/protocol').ParticipantRecipientV1;
        startsExecutionRun?: true;
        structuredInputAdmissionPolicy?: SessionStructuredInputAdmissionPolicyV1;
        inputAdmission?: Readonly<{
            provenance: import('@happier-dev/protocol').SessionMessageProvenance;
            request: import('@happier-dev/protocol').SessionInputRequest;
        }>;
    }>): Promise<import('@happier-dev/protocol').SessionInputAdmissionResultV1> {
        void this.notifyDaemonConnectedServiceTurnLifecycle('prompt_or_steer');
        return await this.transcriptApi.enqueueSessionUserMessageWithDisposition(params);
    }

    getActiveTurnStartedAtMs(): number | null {
        return isActiveLatestTurnStatus(this.materializationRuntime.getLatestTurnStatus())
            ? this.materializationRuntime.getLatestTurnStatusObservedAt() ?? null : null;
    }

    private readSessionFollowRuleSourceFacts() {
        const ownerAccountId = this.metadataAuthorityKind === 'owner' ? readAccountIdFromToken(this.token) : null;
        if (!ownerAccountId || this.closed) return null;
        const nowMs = Date.now();
        const lifecycle = { latestTurnStatus: this.materializationRuntime.getLatestTurnStatus(),
            latestTurnStatusObservedAtMs: this.materializationRuntime.getLatestTurnStatusObservedAt() };
        const activityState = this.runtimeActivityProjection.runtimeActivityState;
        const activityActiveCount = this.runtimeActivityProjection.runtimeActivityActiveCount;
        const requestCoverage = resolveCatalogAgentRequestCoverageOptions({ metadata: this.metadata });
        const requests = Object.entries(this.agentState?.requests ?? {}).filter(([requestId, request]) => !isAgentStateRequestCoveredByCompletedRequests({
            requestId, request, completedRequests: this.agentState?.completedRequests,
            options: requestCoverage,
        })).map(([, request]) => resolveAgentRequestKind({ toolName: request.tool, requestKind: request.kind }));
        const awareness = projectSessionAwarenessV1({
            sessionId: this.sessionId, nowMs, origin: this.rolePromptOrganization.origin,
            lifecycle,
            runtime: { presence: 'online', active: true, lastObservedAtMs: nowMs,
                workStatus: this.agentState?.workStatus,
                activityState: activityState === 'active' || activityState === 'idle' || activityState === 'unknown'
                    ? activityState : undefined,
                activityActiveCount: typeof activityActiveCount === 'number' ? activityActiveCount : undefined,
                scheduledWake: this.runtimeActivityProjection.runtimeActivityScheduledWake },
            pending: { hasPendingPermissionRequests: requests.includes('permission'), hasPendingUserActionRequests: requests.includes('user_action'),
                pendingRequestObservedAtMs: nowMs },
            work: readSessionWorkStateV1FromMetadata(this.metadata),
            content: this.storedContentCrypto.mode === 'plain' ? { mode: 'plain' } : { mode: 'e2ee', keyState: 'opened' },
            currentness: { lifecycle: lifecycle.latestTurnStatus === undefined ? 'unavailable' : 'observed',
                runtime: 'observed', pending: this.agentState ? 'observed' : 'unavailable', work: 'observed', observedAtMs: nowMs },
        });
        return { serverId: this.serverBinding.serverId, ownerAccountId, origin: this.rolePromptOrganization.origin ?? null,
            awareness };
    }

    /** Host semantic producers capture only allowlisted original facts, never private organization. */
    captureSessionFollowRuleEvidence(event: FollowEventV1) {
        const facts = this.readSessionFollowRuleSourceFacts();
        return facts ? captureSemanticSessionFollowRuleSourceEvidence({ ...facts, event }) : null;
    }

    /** Only the original committed owner supplies this identity; notification does not ACK delivery. */
    async notifySessionFollowRuleMessageCommitted(input: Readonly<{
        localId: string; seq: number; evidence: SessionFollowRuleSourceEvidenceV1;
        /** The host Turn a terminal message closes; this hosting Machine is its authority. */
        sourceTurn?: SessionFollowTerminalTurnV1 | null;
        /** Host-private author from the verified original admission receipt. */
        authorAccountId?: string;
        /** Home's facts from this original's write ack, for the source evaluator in place of its route read. */
        followRoutes?: SessionFollowTerminalAckFactsV1;
    }>): Promise<SessionActivityChangedResult | void> {
        if (this.closed || this.metadataAuthorityKind !== 'owner' || input.evidence.ownerAccountId !== readAccountIdFromToken(this.token)) return;
        const sourcePublisher = await this.readCurrentPublisherPrecondition();
        if (!sourcePublisher || this.closed) return;
        const { notifyDaemonSessionActivityChanged } = await import('@/daemon/controlClient');
        const fallback = input.evidence.event.kind === 'finished' || input.evidence.event.kind === 'needs_you' ? null
            : (await import('@/notifications/activity/personalFollowMessageFallback')).capturePersonalFollowMessageFallback({ credentials: await this.readCurrentOwnerCredentials(),
            server: this.serverBinding, sessionId: this.sessionId, sourceMessage: { localId: input.localId, seq: input.seq },
            evidence: input.evidence, sourcePublisher, authorAccountId: input.authorAccountId,
            signal: this.terminalPendingSettlementOperationAbortController.signal,
            // The admitted source capture above decides publisher authority once; local
            // lifetime stops this work and terminal delivery carries it to the server.
            isCurrent: async () => !this.closed && this.metadataAuthorityKind === 'owner',
        });
        let result: SessionActivityChangedResult | void = undefined;
        try {
            result = await notifyDaemonSessionActivityChanged(this.sessionId, {
                sourceSessionId: this.sessionId, sourcePublisher,
                sourceMessage: { localId: input.localId, seq: input.seq },
                ...(input.sourceTurn ? { hostTurn: input.sourceTurn } : {}), evidence: input.evidence,
                ...(input.followRoutes ? { followRoutes: input.followRoutes } : {}),
            });
        } catch (error) {
            logger.debug('[API] Follow source unavailable; original personal notification retained', serializeAxiosErrorForLog(error));
        }
        if (fallback) await fallback(result);
        return result;
    }

    /** One current committed source map, with every original foreground request kept distinct. */
    async notifySessionFollowRuleRequestCommitted(input: Readonly<{
        requestId: string; createdAt: number; turnId?: string; evidence: SessionFollowRuleSourceEvidenceV1;
    }>): Promise<SessionActivityChangedResult | null | void> {
        if (this.closed || this.metadataAuthorityKind !== 'owner' || input.evidence.ownerAccountId !== readAccountIdFromToken(this.token)) return null;
        const sourcePublisher = await this.readCurrentPublisherPrecondition();
        const state = this.agentState;
        const stateVersion = this.agentStateVersion;
        const current = state?.requests?.[input.requestId];
        if (this.closed || !current || current.createdAt !== input.createdAt || current.turnId !== input.turnId) return null;
        if (!sourcePublisher) {
            // Older Homes cannot attest this source extension; preserve their
            // incumbent explicit alert. A supported publisher rejection is final.
            return this.sessionSyncPendingInputServerContractResult
                && supportsSessionPublisherAuthorityCheckV1(this.sessionSyncPendingInputServerContractResult) ? null : undefined;
        }
        const active = readActiveForegroundAgentRequests(state, resolveCatalogAgentRequestCoverageOptions({ metadata: this.metadata }));
        if (!active.some(([requestId]) => requestId === input.requestId) || stateVersion <= 0) return null;
        const isSameCommittedState = () => {
            if (this.closed || this.agentStateVersion !== stateVersion) return false;
            if (this.agentState === state) return true;
            const latest = this.agentState?.requests?.[input.requestId];
            return Boolean(latest && latest.createdAt === input.createdAt && latest.turnId === input.turnId
                && isDeepStrictEqual(latest.currentHandler ?? null, current.currentHandler ?? null));
        };
        const requestEvidence = active.map(([requestId, request]) => {
            const evidence = SessionFollowRuleSourceEvidenceV1Schema.safeParse(
                (request as Readonly<Record<string, unknown>>)[SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1]);
            const event = readForegroundAgentRequestFollowEvent(request);
            return { requestId, ...(evidence.success && event ? { evidence: { ...evidence.data, event } } : {}) };
        });
        const { notifyDaemonSessionActivityChanged } = await import('@/daemon/controlClient');
        if (!isSameCommittedState()) return null;
        const result = await notifyDaemonSessionActivityChanged(this.sessionId, { sourceSessionId: this.sessionId, sourcePublisher,
            sourceRequests: { agentStateVersion: stateVersion,
                requests: active.map(([requestId, request]) => ({ requestId, createdAt: request.createdAt,
                    ...(request.turnId ? { turnId: request.turnId } : {}) })) }, requestEvidence });
        return isSameCommittedState() ? result : null;
    }

    isWorkflowTurn(turnId: string): boolean {
        return this.hostTurnAnswer?.turnId === turnId && this.hostTurnAnswer.workflowInvocation !== undefined;
    }

    /** Tells the reader of an answer which Workflow input it worked on, without anybody else's word for it. */
    private readWorkflowAnswerMeta(turnId: string) {
        const { workflowInvocation } = this.hostTurnAnswer?.turnId === turnId ? this.hostTurnAnswer : {};
        return workflowInvocation ? { [WORKFLOW_ANSWER_META_KEY_V1]: workflowInvocation } : {};
    }

    enqueueAgentMessageCommitted(
        provider: ACPProvider,
        body: ACPMessageData,
        opts: CommittedTranscriptMessageOptions,
    ): Promise<Readonly<{ persisted: boolean; delivered: boolean; committedSequence?: number;
        whenCommitted?: Promise<SessionPersonalFollowCommit | null> }>> {
        const facts = this.readSessionFollowRuleSourceFacts();
        const evidence = facts ? captureSessionFollowRuleSourceEvidence({ ...facts, body }) : null;
        const { [SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1]: _authoredEvidence, ...metadata } = opts.meta ?? {};
        const nativeForegroundAssistant = body.type === 'message'
            && readSidechainId(body.sidechainId) === null
            && typeof metadata.runtimeTurnId === 'string' && metadata.runtimeTurnId.trim().length > 0;
        const turn = nativeForegroundAssistant && metadata.runtimeTurnId === this.hostTurnAnswer?.turnId ? this.hostTurnAnswer : null;
        const answer = body.type === 'message' ? turn?.describe?.(body.message) : undefined;
        const sourceOptions = { ...opts, meta: { ...metadata, ...(answer ? { happier: answer } : {}),
            ...(turn ? this.readWorkflowAnswerMeta(turn.turnId) : {}),
            ...(evidence ? { [SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1]: projectSessionFollowRuleSharedSourceEvidenceV1(evidence) } : {}) },
            // Terminal Turn anchors need Home's sequence, not journal-only
            // custody. Reuse this Session's delivery/cancellation lifetime.
            ...(nativeForegroundAssistant && opts.admission === undefined ? { admission: {
                signal: this.socketAckAbortController.signal, requireDelivery: true,
                localCustodySuffices: this.homeRefusedAbortController.signal,
            } } : {}),
            ...(body.type === 'task_complete' && evidence?.event.kind === 'finished'
                ? { observeCommitSignal: this.terminalPendingSettlementOperationAbortController.signal } : {}),
        };
        const update = this.transcriptApi.enqueueAgentMessageCommitted(provider, body, sourceOptions).then((result) => {
            if (
                result.persisted
                && body.type === 'output'
                && body.data.type === 'progress'
                && body.data.marker === 'source_fact_consumed'
                && body.data.reason === 'host_prompt_echo'
            ) {
                // Main and Run-sidechain writers share this Session's follow
                // baseline. Retain consumed echoes before native catch-up can
                // try to replace their marker with a user row.
                getSessionCommittedTranscriptLocalIds(this).add(opts.localId);
            }
            return { ...result, ...(result.whenCommitted && evidence ? {
                whenCommitted: result.whenCommitted.then(commit => this.readPersonalFollowCommit(commit, evidence,
                    readSessionFollowTerminalSourceTurnV1({ content: { type: 'acp', data: body }, meta: sourceOptions.meta }))),
            } : {}) };
        });
        this.trackPendingUpdate(this.pendingTranscriptMessageUpdates, update);
        return update;
    }

    async fetchEarliestCommittedUserMessageLocalId(): Promise<string | null> {
        const request = async () => await this.runSessionRequest(async () => fetchEarliestCommittedUserMessageLocalId({
            token: this.token, sessionId: this.sessionId, ...this.getTranscriptQueryContext(),
            signal: this.socketAckAbortController.signal,
        }));
        return this.sessionConnectionSupervisor
            ? await runSupervisedRequest({ supervisor: this.sessionConnectionSupervisor, requireAuth: true, requireOnline: false, request })
            : await request();
    }

    async fetchCommittedTranscriptIdentitySnapshot(opts?: Readonly<{ signal?: AbortSignal }>) {
        const request = async () => await this.runSessionRequest(async () => fetchCommittedTranscriptIdentitySnapshot({
            token: this.token, sessionId: this.sessionId, ...this.getTranscriptQueryContext(),
            ...(opts?.signal ? { signal: opts.signal } : {}),
        }));
        return this.sessionConnectionSupervisor
            ? await runSupervisedRequest({ supervisor: this.sessionConnectionSupervisor, requireAuth: true, requireOnline: false, request })
            : await request();
    }

    /** Reuse original protected-input custody at the final native dispatch boundary. */
    async reconcileSessionInputForProviderDispatch(input: Parameters<SessionClientInteractionApi['reconcileSessionInputForProviderDispatch']>[0]) {
        const result = await this.interactionApi.reconcileSessionInputForProviderDispatch(input);
        if (result === 'withdrawn' && this.hasPendingProviderInput(input.localId)
            && !this.dispatchedPendingProviderInputLocalIds.has(input.localId)) {
            this.deletePendingProviderInputLocalState(input.localId);
            this.emit('pending-provider-input-retired', input.localId);
        }
        return result;
    }

    /** Hydrate only the original Discussion cutoff on the Machine actually dispatching this Session. */
    async materializeDiscussionAttachmentsForDispatch(input: DiscussionAttachmentDispatchInput): Promise<DiscussionAttachmentDispatchResult> {
        const isCurrent = async () => {
            if (this.closed || input.addressing.participantSessionId !== this.sessionId) {
                throw new DiscussionAttachmentPreparationError();
            }
            const admission = await this.reconcileSessionInputForProviderDispatch({ localId: input.localId,
                discussionAddressing: input.addressing, signal: input.signal });
            // Pending already settled this original. Skip its attachment work;
            // the host's final dispatch admission owns the quiet withdrawal.
            if (admission === 'withdrawn') return false;
            if (admission !== 'admitted') throw new DiscussionAttachmentPreparationError();
            return true;
        };
        input.signal.throwIfAborted();
        if (!await isCurrent()) return null;
        const credentials = await this.readCurrentOwnerCredentials();
        if (!credentials) throw new DiscussionAttachmentPreparationError();
        const projected = await this.runSessionFollowSourceRequest({ credentials, request: async () =>
            await materializeDiscussionInputAttachments({ serverId: this.serverBinding.serverId,
                addressing: input.addressing, signal: input.signal,
                discussion: createDiscussionActionDeps({ credentials, serverId: this.serverBinding.serverId,
                    serverHttpBaseUrl: this.serverBinding.serverUrl,
                    resolveServerFeaturesSnapshot: () => this.getServerFeaturesSnapshot() }),
                target: { sessionId: this.sessionId, messageLocalId: input.localId, rpc: this.rpcHandlerManager,
                    resolveSessionAttachment: handle => this.sessionHandlersRegistration.resolveSessionAttachment(handle) },
            }) });
        input.signal.throwIfAborted();
        if (!await isCurrent()) return null;
        if (!projected) return null;
        const admitted = admitSessionStructuredInputV1({ ...projected,
            admissionPolicy: { allowedLocalImagePaths: projected.allowedLocalImagePaths } });
        return { structuredInput: admitted.structuredInput, attachments: readSessionAttachmentDescriptorsV1(admitted.meta) };
    }

    /** Exact committed row lookup for host reply publication and native final outcomes. */
    async readCommittedTranscriptMessageByLocalId(localId: string, options?: Readonly<{ signal?: AbortSignal }>) {
        return findTranscriptEncryptedMessageByLocalIdV2({ token: this.token,
            serverUrl: this.serverBinding.serverUrl, sessionId: this.sessionId, localId,
            ...(options?.signal ? { signal: options.signal } : {}) });
    }

    /** The last person who typed in this Session, from its stored messages. */
    async readLastTypedSender(signal?: AbortSignal) {
        return await this.runSessionRequest(async () => await readLastStoredTypedSender(this.storedSenderQuery(signal)));
    }

    /** Whether anybody but the Session's own Account ever wrote in this Session, from its stored messages. */
    async didOthersWrite(signal?: AbortSignal) {
        return await this.runSessionRequest(async () => await readWhetherOthersWrote(this.storedSenderQuery(signal)));
    }

    /** The Session’s current Home grant roster, using only this Session’s owner connection. */
    async readSessionAccessGrants() {
        if (!this.hasOwnerMetadataAuthority()) return null;
        return await readSessionAccessGrants({
            token: this.token, serverHttpBaseUrl: this.transport.serverUrl, sessionId: this.sessionId,
        });
    }

    private async readLastOtherSender(signal?: AbortSignal) {
        return await this.runSessionRequest(async () => await readLastStoredOtherSender(this.storedSenderQuery(signal)));
    }

    private storedSenderQuery(signal?: AbortSignal): Parameters<typeof readLastStoredTypedSender>[0] {
        return { ...this.getStoredContentEncryptionContext(),
            token: this.token, sessionId: this.sessionId, ownAccountId: this.ownAccountId, ...(signal ? { signal } : {}),
            readServerIdentityId: () => {
                const serverIdentityId = this.getServerIdentityId();
                if (serverIdentityId === undefined) throw new Error('Session Home identity unavailable');
                return serverIdentityId;
            } };
    }

    async fetchCommittedTranscriptLocalIdBaseline(opts?: {
        signal?: AbortSignal;
        deadlineAtMs?: number;
        observeCommittedMeta?: (meta: unknown, seq?: unknown) => void;
        waitForHome?: AbortSignal;
        onWaitingForHome?: () => void;
    }) {
        const request = async () => await this.runSessionRequest(async () => fetchCommittedTranscriptLocalIdBaseline({
            token: this.token, sessionId: this.sessionId, ...this.getTranscriptQueryContext(),
            localIds: getSessionCommittedTranscriptLocalIds(this),
            ...(opts?.observeCommittedMeta ? { observeCommittedMeta: opts.observeCommittedMeta } : {}),
            ...(opts?.signal === undefined ? {} : { signal: opts.signal }),
            ...(opts?.deadlineAtMs === undefined
                ? {}
                : { deadlineAtMs: opts.deadlineAtMs }),
        }));
        const supervisor = this.sessionConnectionSupervisor;
        if (!supervisor) return await request();
        let readAgainOnline = true;
        while (true) {
            const connectedAt = this.currentConnectionState.lastConnectedAt;
            try {
                return await runSupervisedRequest({ supervisor, requireAuth: true, requireOnline: false, request });
            } catch (error) {
                const waitForHome = opts?.waitForHome;
                if (!waitForHome || waitForHome.aborted || opts?.signal?.aborted || !isRetryableHomeOperationError(error)) throw error;
                // HTTP can fail on a live connection: read once more before waiting for the next one.
                if (readAgainOnline && this.isSessionSocketOnlineForAckWrite()) {
                    readAgainOnline = false;
                    continue;
                }
                readAgainOnline = true;
                opts?.onWaitingForHome?.();
                try {
                    await this.waitForSessionSocketOnlineForAckWrite('transcript-baseline',
                        opts?.signal ? AbortSignal.any([waitForHome, opts.signal]) : waitForHome,
                        () => this.isSessionSocketOnlineForAckWrite() && this.currentConnectionState.lastConnectedAt !== connectedAt);
                } catch (waitError) {
                    if (!waitForHome.aborted || opts?.signal?.aborted) throw waitError;
                }
            }
        }
    }

    enqueueSessionEventCommitted(
        event: SessionEventMessage,
        id?: string,
        options?: Readonly<{ awaitDelivery?: boolean }>,
    ): Promise<Readonly<{ persisted: boolean; delivered: boolean; localId?: string; committedSequence?: number;
        whenCommitted?: Promise<SessionPersonalFollowCommit | null> }>> {
        const semantic = readSessionFollowSemanticSourceEvent({ type: 'event', data: event });
        const evidence = semantic ? this.captureSessionFollowRuleEvidence(semantic) : null;
        const update = this.transcriptApi.enqueueSessionEventCommitted(event, id,
            evidence ? { [SESSION_FOLLOW_RULE_EVIDENCE_META_KEY_V1]: projectSessionFollowRuleSharedSourceEvidenceV1(evidence) } : undefined,
            event.type === 'ready' && semantic?.kind === 'finished'
                ? this.terminalPendingSettlementOperationAbortController.signal : undefined,
            options,
        ).then(result => ({ ...result, ...(result.whenCommitted && evidence ? {
            whenCommitted: result.whenCommitted.then(commit => this.readPersonalFollowCommit(commit, evidence,
                readSessionFollowTerminalSourceTurnV1({ content: { type: 'event', data: event } }))),
        } : {}) }));
        this.trackPendingUpdate(this.pendingTranscriptMessageUpdates, update);
        // The Home has no position to be unread at, so a finished answer counts as progress of the outside conversation.
        if (this.transcriptKeptOutsideHome && event.type === 'ready') this.recordOutsideConversationProgress();
        return update;
    }

    private recordOutsideConversationProgress(): void {
        const atMs = Date.now();
        void this.updateMetadata(metadata => updateMetadataWithExternalSessionObservedProgress(metadata, {
            observedProgress: { token: `${atMs}:${randomUUID()}`, atMs }, lastKnownActivityAtMs: atMs })).catch(error => {
            logger.debug('[API] A finished answer could not be recorded as new content', error);
        });
    }

    private async readPersonalFollowCommit(
        commit: CommittedTranscriptOriginal | null,
        evidence: SessionFollowRuleSourceEvidenceV1,
        sourceTurn: SessionFollowTerminalTurnV1 | null,
    ): Promise<SessionPersonalFollowCommit | null> {
        if (!commit || this.closed || this.metadataAuthorityKind !== 'owner') return null;
        const { followRoutes, ...original } = commit;
        if (evidence.event.kind === 'failed_or_stopped') return original;
        let result: SessionActivityChangedResult | void = undefined;
        try {
            result = await this.notifySessionFollowRuleMessageCommitted({
                localId: commit.localId, seq: commit.committedSequence, evidence, sourceTurn,
                ...(followRoutes ? { followRoutes } : {}),
            });
        } catch (error) {
            logger.debug('[API] Follow source unavailable; original personal notification retained', error);
        }
        return this.closed ? null : { ...original, ...(result?.personalFollow ? { personalFollow: result.personalFollow } : {}) };
    }

    enqueueVoiceAgentTranscriptTurnCommitted(
        provider: ACPProvider,
        params: Parameters<SessionClientTranscriptApi['enqueueVoiceAgentTranscriptTurnCommitted']>[1],
    ): Promise<Readonly<{ persisted: boolean; delivered: boolean }>> {
        const update = this.transcriptApi.enqueueVoiceAgentTranscriptTurnCommitted(provider, params);
        this.trackPendingUpdate(this.pendingTranscriptMessageUpdates, update);
        return update;
    }

    async sendAgentSessionMediaCommitted(
        provider: ACPProvider,
        request: SendAgentSessionMediaCommittedRequest,
    ): Promise<void> {
        await this.transcriptApi.sendAgentSessionMediaCommitted(provider, request);
    }

    sendAgentMessageEphemeral(
        provider: ACPProvider,
        body: ACPMessageData,
        opts: Parameters<SessionClientTranscriptApi['sendAgentMessageEphemeral']>[2],
    ): EphemeralSendOutcome {
        return this.transcriptApi.sendAgentMessageEphemeral(provider, body, opts);
    }

    /**
     * Emit a live transcript delta tick: `body` carries ONLY the text appended since the previous
     * live emission for this segment. Full-snapshot checkpoints still flow through
     * `sendAgentMessageEphemeral`; receivers that cannot chain a delta drop it and resync on the
     * next checkpoint.
     */
    sendAgentMessageEphemeralDelta(
        provider: ACPProvider,
        body: ACPMessageData,
        opts: Parameters<SessionClientTranscriptApi['sendAgentMessageEphemeralDelta']>[2],
    ): EphemeralSendOutcome {
        return this.transcriptApi.sendAgentMessageEphemeralDelta(provider, body, opts);
    }

    getEphemeralStreamConnectionEpoch(): number {
        return this.sessionConnectionEpoch;
    }

    isDaemonPluginCatalogSignalReady(): boolean {
        return this.rpcHandlerManager.isHandlerRegistrationAcknowledged(SESSION_RPC_METHODS.SESSION_PLUGIN_CATALOG_INVALIDATE_V1);
    }

    async fetchRecentTranscriptTextItemsForAcpImport(opts?: { take?: number }): Promise<Array<{ role: 'user' | 'agent'; text: string }>> {
        return this.transcriptApi.fetchRecentTranscriptTextItemsForAcpImport(opts);
    }

    async fetchLatestUserPermissionIntentFromTranscript(opts?: { take?: number }): Promise<{ intent: import('../types').PermissionMode; updatedAt: number } | null> {
        return this.transcriptApi.fetchLatestUserPermissionIntentFromTranscript(opts);
    }

    /**
     * Send a ping message to keep the connection alive
     */
    keepAlive(thinking: boolean, mode: 'local' | 'remote') {
        if (this.closed || this.presenceStopped) return;
        this.transcriptApi.keepAlive(thinking, mode);
        if (this.presenceTimer !== null) clearTimeout(this.presenceTimer);
        // Publisher presence must survive Account/native preparation as well as
        // the prompt loop. The exact Session transport owns one renewal lifetime.
        this.presenceTimer = setTimeout(() => {
            this.presenceTimer = null;
            this.keepAlive(thinking, mode);
        }, thinking ? configuration.sessionKeepAliveThinkingMs : configuration.sessionKeepAliveIdleMs);
        // The shared source graph can expose DOM timer types; this CLI boundary is Node.
        (this.presenceTimer as unknown as NodeJS.Timeout).unref();
    }

    /**
     * Update session metadata
     * @param handler - Handler function that returns the updated metadata
     */
    private normalizeUserMessageDeliveryLocalIds(localIds: readonly string[] | null | undefined): string[] {
        const normalized: string[] = [];
        for (const value of localIds ?? []) {
            const localId = readPendingLocalId(value);
            if (!localId || normalized.includes(localId)) continue;
            normalized.push(localId);
        }
        return normalized;
    }

    private normalizeUserMessageDeliverySeqs(
        acceptance: Readonly<{ userMessageSeq?: number | null; userMessageSeqs?: readonly number[] | null }>,
        options?: Readonly<{ includeScalarFallback?: boolean }>,
    ): number[] {
        const normalized: number[] = [];
        const append = (value: unknown) => {
            if (!Number.isSafeInteger(value) || (value as number) < 0) return;
            if (normalized.includes(value as number)) return;
            normalized.push(value as number);
        };
        for (const seq of acceptance.userMessageSeqs ?? []) {
            append(seq);
        }
        if (options?.includeScalarFallback) {
            append(acceptance.userMessageSeq);
        }
        return normalized;
    }

    private recordCommittedUserMessageSeq(localId: unknown, seq: unknown): number | null {
        const normalizedLocalId = readPendingLocalId(localId);
        const committedSeq = this.committedUserMessageSeqTracker.record(normalizedLocalId, seq);
        return committedSeq;
    }
    private persistLocallyConsumedUserMessageSeqs(seqs: readonly number[]): void {
        const normalizedSeqs = this.normalizeUserMessageDeliverySeqs({ userMessageSeqs: seqs });
        if (normalizedSeqs.length === 0) return;
        for (const seq of normalizedSeqs) {
            this.locallyConsumedUserMessageSeqs.add(seq);
        }
        void this.updateMetadata((metadata) =>
            mergeLocallyConsumedUserMessageSeqsV1(metadata, normalizedSeqs).metadata,
        ).catch((error) => {
            logger.debug('[API] Failed to persist locally consumed user-message seqs (best-effort)', error);
        });
    }

    /**
     * Local prompt-loop consumption: the CLI host completed this user row without sending it to
     * the provider. This keeps replayed local slash commands from being handled again while keeping
     * provider-accepted custody metadata reserved for rows accepted by the provider runtime.
     */
    confirmUserMessageLocallyConsumed(confirmation: LocallyConsumedUserMessageConfirmation): void {
        const localIds = this.normalizeUserMessageDeliveryLocalIds(confirmation.localIds);
        const exactSeqs = this.normalizeUserMessageDeliverySeqs(confirmation);
        const seqs = exactSeqs.length > 0
            ? exactSeqs
            : localIds.length === 0
                ? []
                : this.normalizeUserMessageDeliverySeqs(confirmation, { includeScalarFallback: true });

        for (const localId of localIds) {
            const committedSeq = this.committedUserMessageSeqTracker.get(localId);
            if (committedSeq !== null) {
                if (!seqs.includes(committedSeq)) {
                    seqs.push(committedSeq);
                }
            }
        }

        this.persistLocallyConsumedUserMessageSeqs(seqs);
    }


    private async traceMetadataTuplePhase<T>(
        operation: 'metadata' | 'publisher_metadata' | 'agent_state',
        phase: string,
        effect: () => Promise<T>,
    ): Promise<T> {
        const startedAt = performance.now();
        const startedCpu = process.cpuUsage();
        let status = 'failed';
        try {
            const result = await effect();
            status = 'completed';
            return result;
        } finally {
            const cpu = process.cpuUsage(startedCpu);
            logger.infoFile('[API] Session tuple mutation phase', {
                operation, phase, status,
                durationMs: Math.round(performance.now() - startedAt),
                processUserCpuMs: Math.round(cpu.user / 1_000),
                processSystemCpuMs: Math.round(cpu.system / 1_000),
            });
        }
    }

    updateMetadata(handler: (metadata: Metadata, context?: SessionMetadataMutationContext) => Metadata, options?: Readonly<{ expectedMetadataRevision?: number }>): Promise<void> {
        const queuedAt = performance.now();
        return this.metadataLock.inLock(async () => {
            logger.infoFile('[API] Session tuple mutation phase', { operation: 'metadata', phase: 'lock_wait',
                durationMs: Math.round(performance.now() - queuedAt) });
            await this.traceMetadataTuplePhase('metadata', 'locked_mutation', () =>
                this.updateMetadataLocked(handler, undefined, options?.expectedMetadataRevision));
        });
    }

    /**
     * Lets other people of this Session send their Git name to this computer alone (`sessionGitIdentityV1.ts`). Written
     * at every start, so a moved Session or a renewed installation replaces it. Only the daemon opens what is sealed to it.
     */
    async publishGitIdentityKey(): Promise<void> {
        const homeId = this.getServerIdentityId();
        const installation = readInstallationIdentityIfExistsSync();
        if (!homeId || !installation) return;
        const gitIdentityKeyV1 = deriveSessionGitIdentityKeyV1({ homeId, sessionId: this.sessionId,
            installationPrivateKey: decodeBase64(installation.privateKey, 'base64url') });
        if (this.metadata?.gitIdentityKeyV1?.publicKey === gitIdentityKeyV1.publicKey) return;
        const update = (metadata: Metadata): Metadata => ({ ...metadata, gitIdentityKeyV1 });
        // The protected host can publish shared facts with its Session key.
        await (this.hasOwnerMetadataAuthority() && !this.canWriteOwnerMetadata()
            ? this.metadataLock.inLock(() => this.updateSharedMetadataLocked(update)) : this.updateMetadata(update));
    }

    updateMetadataAsCurrentPublisher(
        handler: (metadata: Metadata) => Metadata,
    ): Promise<void> {
        // The current-publisher precondition is an owner tuple-write condition.
        // Refuse before the authority-check round trip rather than emitting it.
        if (!this.hasOwnerMetadataAuthority()) {
            return Promise.reject(new SessionOwnerAuthorityUnavailableError(
                'Current-publisher Session metadata authority',
            ));
        }
        return this.commitMetadataAsCurrentPublisher(handler, this.socketAckAbortController.signal);
    }

    private async commitMetadataAsCurrentPublisher(
        handler: (metadata: Metadata) => Metadata,
        signal: AbortSignal,
    ): Promise<void> {
        const queuedAt = performance.now();
        let admitted = this.admittedMetadataPublisher;
        // A new connection becomes current only after the saved changes were delivered, and those need
        // `metadataLock`. So wait for the connection first, and give the lock back when it is gone again.
        const contract = admitted && this.isCurrentPublisherClaimServerContract(admitted.contract)
            ? admitted.contract
            : await this.waitForPublisherClaimServerContract(signal);
        const written = await this.metadataLock.inLock(async () => {
            logger.infoFile('[API] Session tuple mutation phase', { operation: 'publisher_metadata', phase: 'lock_wait',
                durationMs: Math.round(performance.now() - queuedAt) });
            if (!this.isCurrentPublisherClaimServerContract(contract)) return false;
            // The commit checks the admitted fence. Reconnect/startup owns a
            // new admission; each ordinary metadata write carries its proof.
            admitted = this.admittedMetadataPublisher;
            const publisherPrecondition = admitted?.contract === contract
                ? admitted.precondition
                : await this.traceMetadataTuplePhase('publisher_metadata', 'publisher_authority', () =>
                    this.askCurrentPublisherPrecondition(contract, signal));
            if (publisherPrecondition === undefined) return false;
            if (!publisherPrecondition) {
                throw Object.assign(
                    new Error('Session publisher authority was superseded'),
                    {
                        code: 'session_publisher_authority_lost' as const,
                        retryable: false as const,
                    },
                );
            }
            await this.traceMetadataTuplePhase('publisher_metadata', 'locked_mutation', () =>
                this.updateMetadataLocked(handler, publisherPrecondition));
            return true;
        });
        if (!written) await this.commitMetadataAsCurrentPublisher(handler, signal);
    }

    private async updateMetadataLocked(
        handler: (metadata: Metadata, context?: SessionMetadataMutationContext) => Metadata,
        publisherPrecondition?: SessionMetadataPublisherPreconditionV1,
        expectedMetadataRevision?: number,
    ): Promise<void> {
        let goalChanged = false;
        let goalTransition: Readonly<{
            before: unknown;
            after: unknown;
            updaterStack: string | undefined;
        }> | undefined;
        let changedFields: string[] = [];
        await this.commitMetadataLocked((metadata, context) => {
            // CAS may re-run the updater. Only its final successful application
            // describes the committed transition. The client snapshot can still
            // be stale on an unchanged legacy readback, or advance independently.
            const previousGoal = readSessionWorkStateV1FromMetadata(metadata);
            const updated = handler(metadata, context);
            changedFields = readChangedMetadataFieldNames(metadata, updated);
            const updatedGoal = readSessionWorkStateV1FromMetadata(updated);
            goalChanged = hasEffectiveSessionGoalChange(
                previousGoal,
                updatedGoal,
            );
            // Diagnose the actual final transition without logging objectives,
            // summaries, native payloads or encryption material. A later CAS
            // application replaces this observation along with the decision.
            const describeGoals = (work: typeof previousGoal) => (work?.items ?? [])
                .filter(item => item.kind === 'goal')
                .map(item => ({ id: item.id, status: item.status,
                    tokenBudget: item.tokenBudget ?? null, updatedAt: item.updatedAt }));
            goalTransition = goalChanged ? {
                before: describeGoals(previousGoal),
                after: describeGoals(updatedGoal),
                updaterStack: new Error('Committed Goal updater').stack,
            } : undefined;
            return updated;
        }, publisherPrecondition, expectedMetadataRevision);
        // Field names only (never values): attributes each committed tuple write to its producer.
        logger.infoFile('[API] Session metadata fields changed', {
            sessionId: this.sessionId, publisher: publisherPrecondition !== undefined, fields: changedFields,
        });
        if (goalChanged) {
            logger.debug('[Session Follow] Committed Goal transition', {
                sessionId: this.sessionId,
                ...goalTransition,
            });
            // Existing transcript custody/retry owns this one append. Do not await
            // it inside metadata/outbox delivery: it may share that delivery queue.
            // A crash between the state commit and append can lose this notice.
            void this.enqueueSessionEventCommitted({ type: 'goal-changed' }).catch(error => {
                logger.debug('[Session Follow] Committed Goal notice append unavailable', error);
            });
        }
    }

    private async commitMetadataLocked(
        handler: (metadata: Metadata, context?: SessionMetadataMutationContext) => Metadata,
        publisherPrecondition?: SessionMetadataPublisherPreconditionV1,
        expectedMetadataRevision?: number,
    ): Promise<void> {
        if (this.transport.sessionDetailProof !== undefined && this.metadata) {
            // Only this runner holds the recap a moved Session started with, so what became of it stays here too.
            const recap = readReplaySeedV1FromMetadata(this.metadata);
            const settled = recap && readReplaySeedV1FromMetadata(handler(this.metadata));
            if (settled && settled !== recap) {
                this.metadata = { ...this.metadata, replaySeedV1: settled };
                return;
            }
        }
        if (
            this.metadataLayoutVersion !== 0
            && this.metadataLayoutVersion
                !== SESSION_METADATA_LAYOUT_VERSION_V1
        ) {
            throw Object.assign(new Error('Unsupported session metadata layout'), {
                code: 'metadata_privacy_upgrade_required',
                retryable: false,
            });
        }
        if (!this.hasOwnerMetadataAuthority()) {
            await this.updateSharedMetadataLocked(handler, publisherPrecondition);
            return;
        }
        const operation = publisherPrecondition ? 'publisher_metadata' : 'metadata';
        const credentials = await this.traceMetadataTuplePhase(operation, 'owner_credentials', () =>
            this.readCurrentOwnerCredentials());
        if (!credentials || credentials.token !== this.token) {
            throw Object.assign(
                new Error('Owner session metadata encryption material is unavailable'),
                {
                    code: 'metadata_privacy_upgrade_required',
                    retryable: false,
                },
            );
        }
        let acquired: Awaited<ReturnType<ApiSessionClient['acquireMetadataTupleWriterSnapshot']>> | null = null;
        await this.withInFlightTupleCommit(async () => {
            const updated = await this.runSessionRequest(async () => {
                const cryptoContext = this.getMetadataTupleCryptoContext();
                const admission = await this.acquireMetadataTupleWriterSnapshot(credentials, operation);
                acquired = admission;
                const { initialSnapshot, accountEncryptionCurrentness, acceptedTeamCredentialBinding } = admission;
                return await this.traceMetadataTuplePhase(operation, 'tuple_commit', () => updateSessionMetadataEnvelopeTupleWithRetry({
                    token: this.token,
                    currentness: { signal: this.socketAckAbortController.signal },
                    sessionId: this.sessionId,
                    authority: {
                        kind: 'owner',
                        credentials,
                        accountEncryptionCurrentness,
                    },
                    ...cryptoContext,
                    initialSnapshot,
                    acceptedTeamCredentialBinding,
                    onOwnerSnapshotContextChanged: ({ rawSession, accountEncryptionCurrentness, acceptedTeamCredentialBinding }) => {
                        admission.accountEncryptionCurrentness = accountEncryptionCurrentness;
                        admission.acceptedTeamCredentialBinding = acceptedTeamCredentialBinding;
                        if (rawSession) admission.basis = readSessionOwnerTupleBasis(rawSession, credentials, accountEncryptionCurrentness);
                    },
                    mutation: {
                        kind: 'metadata',
                        ...(expectedMetadataRevision !== undefined ? { expectedMetadataRevision } : {}),
                        update: handler,
                    },
                    ...(publisherPrecondition
                        ? { publisherPrecondition }
                        : {}),
                }));
            });
            if (updated.mode === 'shared_editor') {
                throw Object.assign(
                    new Error('Owner session metadata mutation changed to shared-editor authority'),
                    {
                        code: 'metadata_privacy_upgrade_required',
                        retryable: false,
                    },
                );
            }
            if (updated.metadataLayoutVersion === 1) {
                this.applyMetadataEnvelopeTupleSnapshot(updated);
                this.retainCommittedOwnerTuple(updated, acquired);
            }
        });
    }

    private isTupleInvalidationBeyondLocal(invalidation: MetadataEnvelopeTupleInvalidation): boolean {
        if (invalidation.force) return true;
        if (invalidation.metadataVersion !== undefined && invalidation.metadataVersion > this.metadataVersion) return true;
        if (invalidation.agentStateVersion !== undefined && invalidation.agentStateVersion > this.agentStateVersion) return true;
        return false;
    }

    private recordDeferredTupleInvalidation(invalidation?: MetadataEnvelopeTupleInvalidation): void {
        const next = this.deferredTupleInvalidation ?? {};
        if (!invalidation || invalidation.force) {
            next.force = true;
        }
        if (invalidation?.metadataVersion !== undefined) {
            next.metadataVersion = Math.max(next.metadataVersion ?? -1, invalidation.metadataVersion);
        }
        if (invalidation?.agentStateVersion !== undefined) {
            next.agentStateVersion = Math.max(next.agentStateVersion ?? -1, invalidation.agentStateVersion);
        }
        this.deferredTupleInvalidation = next;
    }

    private async withInFlightTupleCommit<T>(commit: () => Promise<T>): Promise<T> {
        this.inFlightTupleCommitDepth += 1;
        try {
            return await commit();
        } finally {
            this.inFlightTupleCommitDepth -= 1;
            if (this.inFlightTupleCommitDepth === 0 && this.deferredTupleInvalidation !== null) {
                const deferred = this.deferredTupleInvalidation;
                this.deferredTupleInvalidation = null;
                if (!this.closed && this.isTupleInvalidationBeyondLocal(deferred)) {
                    void this.syncSessionSnapshotFromServer({ reason: 'waitForMetadataUpdate' }).catch((error) => {
                        logger.debug('[SOCKET] Failed to refresh deferred owner metadata tuple invalidation', { error });
                    });
                }
            }
        }
    }

    /**
     * Writes the shared projection under the server's `shared_editor` tuple
     * mode. Owner-only metadata fields are rejected by the canonical shared
     * metadata schema rather than being silently dropped or escalated.
     */
    private async updateSharedMetadataLocked(
        handler: (metadata: Metadata) => Metadata,
        publisherPrecondition?: SessionMetadataPublisherPreconditionV1,
        expectedMetadataRevision?: number,
    ): Promise<void> {
        if (publisherPrecondition) {
            throw new SessionOwnerAuthorityUnavailableError(
                'Current-publisher Session metadata authority',
            );
        }
        if (this.metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1) {
            throw Object.assign(
                new Error('Shared-editor Session metadata requires the layout-1 tuple'),
                {
                    code: 'metadata_privacy_upgrade_required',
                    retryable: false,
                },
            );
        }
        const mutation = {
            kind: 'metadata' as const,
            ...(expectedMetadataRevision !== undefined ? { expectedMetadataRevision } : {}),
            update: handler,
        };
        if (this.isSessionKeyRuntime()) {
            await this.commitSessionKeyRuntimeTuple('metadata', mutation);
            return;
        }
        await this.withInFlightTupleCommit(async () => {
            const updated = await this.runSessionRequest(async () => updateSessionMetadataEnvelopeTupleWithRetry({
                token: this.token,
                currentness: { signal: this.socketAckAbortController.signal },
                sessionId: this.sessionId,
                authority: { kind: 'shared_editor' },
                ...this.getMetadataTupleCryptoContext(),
                initialSnapshot: await this.acquireSharedMetadataSnapshot(),
                mutation,
            }));
            if (updated.mode !== 'shared_editor') {
                throw Object.assign(
                    new Error('Shared-editor session metadata mutation changed authority'),
                    {
                        code: 'metadata_privacy_upgrade_required',
                        retryable: false,
                    },
                );
            }
            this.applySharedMetadataSnapshot(updated);
        });
    }

    private async acquireSharedMetadataSnapshot(): Promise<SessionMetadataSharedEditorSnapshot> {
        const rawSession = await this.runSessionRequest(async () => fetchSessionByIdCompat({
            token: this.token,
            sessionId: this.sessionId,
            sessionDetailProof: this.transport.sessionDetailProof,
            reason: 'waitForMetadataUpdate',
        }));
        if (!rawSession) {
            throw Object.assign(new Error('Session not found'), {
                code: 'session_not_found' as const,
                retryable: false as const,
            });
        }
        return readSessionMetadataSharedEditorTupleSnapshot({
            rawSession,
            ...this.getMetadataTupleCryptoContext(),
        });
    }

    private applySharedMetadataSnapshot(
        snapshot: SessionMetadataSharedEditorSnapshot,
    ): boolean {
        if (!this.isMetadataSnapshotCurrent(snapshot.metadataLayoutVersion, snapshot.metadataVersion)) return false;
        const metadata = keepSessionStartLimits(this.metadata, snapshot.value.metadata);
        const changed = this.metadataLayoutVersion !== snapshot.metadataLayoutVersion
            || this.metadataVersion !== snapshot.metadataVersion
            || !isDeepStrictEqual(this.metadata, metadata);
        this.openedSharedMetadata = TranscriptOpenedSharedMetadataV1Schema.parse({ version: snapshot.metadataVersion, value: snapshot.value.sharedMetadata });
        this.metadataLayoutVersion = snapshot.metadataLayoutVersion;
        this.metadata = metadata;
        this.metadataVersion = snapshot.metadataVersion;
        return changed;
    }

    private async acquireMetadataTupleWriterSnapshot(
        credentials: StoredCredentials,
        operation: 'metadata' | 'publisher_metadata' | 'agent_state',
    ) {
        const { admittedSessionDataKey } = this.getMetadataTupleCryptoContext();
        // Reuse this writer's admitted tuple and encryption context. A changed
        // credential or applied version needs admission; CAS owns conflicts.
        const seed = this.committedOwnerTuple;
        this.committedOwnerTuple = null;
        const readSession = () => this.traceMetadataTuplePhase(operation, 'snapshot_read', () =>
            this.runSessionRequest(() => fetchSessionByIdCompat({
                token: this.token,
                sessionId: this.sessionId,
                reason: 'waitForMetadataUpdate',
            })));
        const seedCurrent = seed !== null && isDeepStrictEqual(seed.credentials, credentials)
            && seed.snapshot.metadataLayoutVersion === this.metadataLayoutVersion
            && seed.snapshot.metadataVersion === this.metadataVersion
            && seed.snapshot.agentStateVersion === this.agentStateVersion;
        if (seed && seedCurrent) {
            return { credentials, initialSnapshot: seed.snapshot, basis: seed.basis, accountEncryptionCurrentness: seed.accountEncryptionCurrentness,
                acceptedTeamCredentialBinding: seed.acceptedTeamCredentialBinding };
        }
        const launchTuple = this.committedLaunchTuple;
        this.committedLaunchTuple = undefined;
        // Plugin launch omits the stored sign-in's refresh credential. Compare
        // every other field exactly and never extend this to private custody.
        const launched = this.ownerCredentials;
        const comparable = launchTuple && launched && launched.refreshCredential === undefined
            && credentials.refreshCredential && hasStoredSessionCredentialProvenance(launched)
            && !launched.requesterSessionCredentialScope && !credentials.requesterSessionCredentialScope
            ? { ...launched, refreshCredential: credentials.refreshCredential }
            : launched;
        if (launchTuple && isDeepStrictEqual(comparable, credentials)
            && launchTuple.rawSession.metadataLayoutVersion === this.metadataLayoutVersion
            && launchTuple.rawSession.metadataVersion === this.metadataVersion
            && launchTuple.rawSession.agentStateVersion === this.agentStateVersion) {
            const { accountEncryptionCurrentness, rawSession } = launchTuple;
            return {
                credentials,
                initialSnapshot: await readSessionMetadataTupleWriterSnapshot({
                    credentials, rawSession, accountEncryptionCurrentness, admittedSessionDataKey,
                }),
                basis: readSessionOwnerTupleBasis(rawSession, credentials, accountEncryptionCurrentness),
                accountEncryptionCurrentness,
                acceptedTeamCredentialBinding: this.acceptedTeamCredentialBindingSnapshot,
            };
        }
        const [accountEncryptionCurrentness, readRawSession] = await Promise.all([
            this.traceMetadataTuplePhase(operation, 'account_currentness', () =>
                this.runSessionRequest(() => this.getAccountEncryptionCurrentness())),
            readSession(),
        ]);
        const rawSession = readRawSession;
        if (!rawSession) {
            throw Object.assign(new Error('Session not found'), {
                code: 'session_not_found' as const,
                retryable: false as const,
            });
        }
        const initialSnapshot = await readSessionMetadataTupleWriterSnapshot({
            credentials, admittedSessionDataKey,
            rawSession,
            accountEncryptionCurrentness,
        });
        return { credentials, initialSnapshot, accountEncryptionCurrentness,
            basis: readSessionOwnerTupleBasis(rawSession, credentials, accountEncryptionCurrentness),
            acceptedTeamCredentialBinding: rawSession.acceptedTeamCredentialBinding };
    }

    /**
     * Retains an own commit as the next CAS seed only when it is the newest
     * applied version. The tuple owner carries committed Team binding facts
     * alongside conflict refreshes, so neither needs a per-write re-read.
     */
    private retainCommittedOwnerTuple(
        snapshot: SessionMetadataEnvelopeTupleSnapshot,
        acquired: Awaited<ReturnType<ApiSessionClient['acquireMetadataTupleWriterSnapshot']>> | null,
    ): void {
        if (!acquired) return;
        if (snapshot.metadataLayoutVersion !== this.metadataLayoutVersion
            || snapshot.metadataVersion !== this.metadataVersion
            || snapshot.agentStateVersion !== this.agentStateVersion) return;
        const basis = acquired.basis;
        this.appliedOwnerTuple = basis ? { basis, snapshot } : undefined;
        this.committedOwnerTuple = { credentials: acquired.credentials, snapshot, basis,
            accountEncryptionCurrentness: acquired.accountEncryptionCurrentness,
            acceptedTeamCredentialBinding: acquired.acceptedTeamCredentialBinding };
        this.acceptedTeamCredentialBindingSnapshot = acquired.acceptedTeamCredentialBinding;
    }

    private applyMetadataEnvelopeTupleSnapshot(
        snapshot: SessionMetadataEnvelopeTupleSnapshot,
    ): boolean {
        if (!this.isMetadataSnapshotCurrent(snapshot.metadataLayoutVersion, snapshot.metadataVersion)) return false;
        const metadata = this.isSessionKeyRuntime() || !snapshot.value.ownerMetadata ? keepSessionStartLimits(this.metadata, snapshot.value.metadata) : snapshot.value.metadata;
        // Only a changed input wakes the runner.
        const changed = this.metadataLayoutVersion !== snapshot.metadataLayoutVersion
            || this.metadataVersion !== snapshot.metadataVersion
            || this.agentStateVersion !== snapshot.agentStateVersion
            || !isDeepStrictEqual(this.metadata, metadata)
            || !isDeepStrictEqual(this.ownerMetadata, snapshot.value.ownerMetadata)
            || !isDeepStrictEqual(this.agentState, snapshot.value.agentState);
        this.openedSharedMetadata = TranscriptOpenedSharedMetadataV1Schema.parse({ version: snapshot.metadataVersion, value: snapshot.value.sharedMetadata });
        this.metadataLayoutVersion = snapshot.metadataLayoutVersion;
        this.metadata = metadata;
        this.metadataVersion = snapshot.metadataVersion;
        this.ownerMetadata = snapshot.value.ownerMetadata;
        this.agentState = snapshot.value.agentState;
        this.agentStateVersion = snapshot.agentStateVersion;
        return changed;
    }

    private isMetadataSnapshotCurrent(layoutVersion: number, version: number): boolean {
        // A refresh admitted before a metadata write can finish after its ACK.
        // Keep the acknowledged tuple, including after a layout-0 → layout-1 write.
        // Equal revisions may still repair a missing or incomplete local projection.
        return layoutVersion > this.metadataLayoutVersion
            || (layoutVersion === this.metadataLayoutVersion && version >= this.metadataVersion);
    }

    private getTranscriptQueryContext(): Readonly<
        | { encryptionMode: 'plain' }
        | {
            encryptionMode: 'e2ee';
            encryptionKey: Uint8Array;
            encryptionVariant: 'legacy' | 'dataKey';
        }
    > {
        return this.storedContentCrypto.mode === 'plain'
            ? { encryptionMode: 'plain' }
            : {
                encryptionMode: 'e2ee',
                encryptionKey: this.storedContentCrypto.ctx.encryptionKey,
                encryptionVariant: this.storedContentCrypto.ctx.encryptionVariant,
            };
    }

    getStoredContentEncryptionContext(): SessionStoredContentCryptoContext {
        return this.storedContentCrypto.mode === 'plain'
            ? { mode: 'plain', ctx: null }
            : { mode: 'e2ee', ctx: this.storedContentCrypto.ctx };
    }

    getServerBinding(): SessionClientServerBinding {
        return this.serverBinding;
    }

    /** Portable provenance uses Home identity, never the local routing profile. */
    readCommittedLaunchOwner(): AdmittedSessionOwnerRead | undefined {
        return this.closed ? undefined : this.committedLaunchOwnerRead;
    }

    getServerIdentityId(): string | null | undefined {
        return readServerIdentityIdFromFeaturesSnapshot(this.getServerFeaturesSnapshot());
    }

    getServerFeaturesSnapshot(): CliServerFeaturesSnapshot | undefined {
        return this.readServerFeaturesSnapshot();
    }

    getMachineAdmissionTransport(): ApiSessionClientOptions['machineAdmissionTransport'] {
        return this.machineAdmissionTransport;
    }

    bindMcpRequestAuthPort(port: import('@/mcp/runtime/mcpRequestAuth').McpRequestAuthPort | undefined): void {
        this.mcpRequestAuth = port;
    }

    getMcpRequestAuthPort(): import('@/mcp/runtime/mcpRequestAuth').McpRequestAuthPort | undefined {
        return this.mcpRequestAuth;
    }

    getWorkDepth(): number {
        return this.workDepth;
    }

    /** The Home keeps no conversation of this Session, so no message of it has a position. */
    isTranscriptKeptOutsideHome(): boolean {
        return this.transcriptKeptOutsideHome;
    }

    private settleOutsideMessage(localId: string) {
        this.emit(OUTSIDE_CONVERSATION_CONTENT_EVENT);
        return Promise.resolve({ persisted: true as const, delivered: true as const, localId });
    }

    observeOutsideConversationContent(listener: () => void): () => void {
        this.on(OUTSIDE_CONVERSATION_CONTENT_EVENT, listener);
        return () => { this.off(OUTSIDE_CONVERSATION_CONTENT_EVENT, listener); };
    }

    /** The running Agent names its own conversation; kept in memory only, for as long as this process runs. */
    setOwnConversationAddress(address: OwnConversationAddress): void {
        this.ownConversationAddress = address;
    }

    readOwnConversationAddress(): OwnConversationAddress | null {
        return this.ownConversationAddress;
    }

    /** Accepted Home-local Project identity from this Session's server projection. */
    getProjectKey(): Session['projectKey'] {
        return this.projectKey;
    }

    /** Current server-owned worker/origin projection, never role metadata lineage. */
    async readRolePromptOrganization(signal?: AbortSignal): Promise<Pick<import('@happier-dev/protocol').V2SessionByIdResponse['session'], 'manager' | 'origin'>> {
        signal?.throwIfAborted();
        if (this.snapshotSyncInFlight) await this.snapshotSyncInFlight;
        signal?.throwIfAborted();
        return this.rolePromptOrganization;
    }

    /** Projection of the host lifecycle's exact begin facts for Action/MCP callers. */
    observeHostTurnFacts(input: Readonly<{ turnId: string; facts: SessionTurnFactsV1 | null;
        describeAnswer?: DescribeTurnAnswer }>): void {
        if (input.facts) {
            const { workflowInvocation } = input.facts;
            this.hostTurnAnswer = input.describeAnswer || workflowInvocation ? { turnId: input.turnId,
                ...(input.describeAnswer ? { describe: input.describeAnswer } : {}), ...(workflowInvocation ? { workflowInvocation } : {}) } : null;
            this.questionWaitTurnId = null;
            this.hostCurrentTurnFacts = { turnId: input.turnId, facts: input.facts };
        }
        else if (this.hostCurrentTurnFacts?.turnId === input.turnId) this.hostCurrentTurnFacts = null;
    }

    getHostTurnWorkDepth(turnId: string): number | undefined {
        return this.hostCurrentTurnFacts?.turnId === turnId ? this.hostCurrentTurnFacts.facts.workDepth : undefined;
    }

    async getAuthenticatedAccountId(): Promise<string | null> {
        return this.runtimePrincipalAccountId ?? await this.recoveryRuntime.getAccountId();
    }

    private getMetadataTupleCryptoContext() {
        const crypto = this.getStoredContentEncryptionContext();
        return {
            ...crypto,
            admittedSessionDataKey: crypto.mode === 'e2ee' && crypto.ctx.encryptionVariant === 'dataKey'
                && this.readSessionSnapshotMetadataAuthority() === 'shared_editor'
                && this.hasOwnerMetadataAuthority()
                ? { sessionId: this.sessionId, dataKey: crypto.ctx.encryptionKey }
                : undefined,
        };
    }

    private async updateRuntimeActivityProjectionExact(projection: RuntimeActivityProjectionWrite, mutationId = resolveRuntimeActivitySnapshotMutationId(
        this.sessionId,
    )): Promise<RuntimeActivityProjectionSettlement> {
        await this.waitForSessionSocketOnlineForAckWrite(
            'session-runtime-activity-snapshot',
        );
        const acknowledged =
            await this.updateRuntimeActivityProjectionOnSocketExact(
                projection,
                this.socket,
                { mutationId },
            );
        this.applyRuntimeActivityProjectionFromServer(acknowledged.projection);
        return acknowledged;
    }

    private runtimeActivityAcknowledgedConnectionEpoch: number | undefined;

    private readUndispatchedRetainedContextLocalIds(): string[] {
        if (this.providerInputClosing) return [];
        return (this.providerInputConsumer?.readRetainedContextLocalIds?.() ?? []).filter(localId =>
            this.materializationRuntime.hasPendingQueueMaterializedLocalId(localId)
            && !this.dispatchedPendingProviderInputLocalIds.has(localId)
            && !this.terminalPendingSettlementLocalIds.has(localId));
    }

    /** Claimed main inputs that never crossed the native effect boundary and have no settlement yet. */
    private readUndispatchedProviderInputLocalIds(): string[] {
        return [...this.materializationRuntime.pendingQueueMaterializedLocalIds].filter(localId =>
            !this.executionRunPendingCustody.has(localId)
            && !this.dispatchedPendingProviderInputLocalIds.has(localId)
            && !this.terminalPendingSettlementLocalIds.has(localId));
    }

    holdsOnlyUndispatchedProviderInput(localIds: readonly string[]): boolean {
        const undispatched = this.readUndispatchedProviderInputLocalIds();
        return localIds.length > 0 && localIds.every(localId => undispatched.includes(localId))
            && undispatched.length === this.materializationRuntime.pendingQueueMaterializedLocalIds.size;
    }

    /** Until Home has registered this connection, tell it which claimed inputs cannot have had an effect. */
    private readUndispatchedRetainedPendingContext(): { localIds: string[] } | undefined {
        if (this.providerInputClosing
            || this.runtimeActivityAcknowledgedConnectionEpoch === this.sessionConnectionEpoch) return undefined;
        const localIds = this.readUndispatchedProviderInputLocalIds();
        return localIds.length ? { localIds } : undefined;
    }

    private async updateRuntimeActivityProjectionOnSocketExact(
        projection: RuntimeActivityProjectionWrite,
        socket: Socket<ServerToClientEvents, ClientToServerEvents>,
        options: Readonly<{ mutationId?: string; signal?: AbortSignal }> = {},
    ): Promise<RuntimeActivityProjectionSettlement> {
        const connectionEpoch = this.sessionConnectionEpoch;
        const acknowledged = await updateSessionRuntimeActivityProjectionWithAck({
            signal: options.signal ?? this.socketAckAbortController.signal,
            socket:
                socket as unknown as Parameters<
                    typeof updateSessionRuntimeActivityProjectionWithAck
                >[0]['socket'],
            sessionId: this.sessionId,
            mutationId: options.mutationId ?? resolveRuntimeActivitySnapshotMutationId(this.sessionId),
            state: projection.runtimeActivityState,
            runtimeActivityActiveCount: projection.runtimeActivityActiveCount,
            runtimeActivityScheduledWake: projection.runtimeActivityScheduledWake,
            readRetainedContext: () => this.socket === socket
                ? this.readUndispatchedRetainedPendingContext() : undefined,
        });
        if (this.socket === socket && this.sessionConnectionEpoch === connectionEpoch) {
            this.runtimeActivityAcknowledgedConnectionEpoch = connectionEpoch;
        }
        return acknowledged;
    }

    private isCurrentPublisherClaimServerContract(
        expected: SessionSyncPendingInputServerContractResult,
    ): boolean {
        return (
            this.sessionSyncPendingInputServerContractResult === expected
            && this.sessionConnectionEpoch === expected.sessionConnectionEpoch
            && this.socket === expected.socket
            && expected.socket.connected === true
        );
    }

    private async waitForPublisherClaimServerContract(signal?: AbortSignal): Promise<
        SessionSyncPendingInputServerContractResult
    > {
        while (true) {
            await this.waitForSessionSocketOnlineForAckWrite(
                'session-runtime-activity-snapshot',
                signal,
            );
            signal?.throwIfAborted();
            const result = this.sessionSyncPendingInputServerContractResult;
            if (
                result?.socket === this.socket
                && result.publisherAuthority !== 'indeterminate'
            ) {
                return result;
            }
            if (
                result?.socket === this.socket
                && result.mode === 'auth_failed'
            ) {
                throw createSessionSocketNotReadyError({
                    code: 'socket_auth_failed',
                    event: 'session-runtime-activity-snapshot',
                    message:
                        'Runtime Activity publisher authority requires an authenticated current-server contract',
                    retryable: false,
                });
            }

            await new Promise<void>((resolve) => {
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    signal?.removeEventListener('abort', finish);
                    this.off(
                        SESSION_SYNC_SERVER_CONTRACT_EVENT,
                        onContractResult,
                    );
                    this.off(SESSION_CONNECTION_STATE_EVENT, onStateChange);
                    resolve();
                };
                const onContractResult = () => finish();
                const onStateChange = () => finish();
                this.on(
                    SESSION_SYNC_SERVER_CONTRACT_EVENT,
                    onContractResult,
                );
                this.on(SESSION_CONNECTION_STATE_EVENT, onStateChange);
                signal?.addEventListener('abort', finish, { once: true });

                const currentResult =
                    this.sessionSyncPendingInputServerContractResult;
                if (
                    signal?.aborted
                    || this.closed
                    || this.currentConnectionState.phase !== 'online'
                    || (
                        currentResult?.socket === this.socket
                        && (
                            currentResult.mode === 'auth_failed'
                            || currentResult.publisherAuthority !== 'indeterminate'
                        )
                    )
                ) {
                    finish();
                }
            });
        }
    }

    async claimCurrentSessionPublisherAuthorityForStartup(signal?: AbortSignal): Promise<
        StartupSessionPublisherAuthorityClaimResult
    > {
        const acknowledgementSignal = signal
            ? AbortSignal.any([signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        let projection: RuntimeActivityProjectionWrite | null = null;
        let attempt = 0;
        const recordPhase = (phase: 'server_contract' | 'presence_ack', startedAt: number): void => {
            try {
                logger.infoFile('[API] Startup publisher claim phase', { phase, attempt,
                    durationMs: Math.round(performance.now() - startedAt) });
            } catch { /* Diagnostics cannot change publisher admission. */ }
        };
        while (true) {
            attempt += 1;
            const contractStartedAt = performance.now();
            const contract = await this.waitForPublisherClaimServerContract(signal);
            signal?.throwIfAborted();
            recordPhase('server_contract', contractStartedAt);
            if (!supportsSessionPublisherAuthorityCheckV1(contract)) {
                if (!this.isCurrentPublisherClaimServerContract(contract)) {
                    continue;
                }
                // Released v0.2.1 and the moving session-sync-v2 predecessor
                // predate the exact current-publisher check. Ordinary startup
                // remains compatible, while transition/process effects fail
                // closed before attempting the absent socket operation.
                this.keepAlive(false, 'remote');
                return {
                    status: 'unsupported',
                    reason: 'publisher_authority_check_unsupported',
                };
            }
            if (!this.isCurrentPublisherClaimServerContract(contract)) {
                continue;
            }
            if (!projection) {
                for (
                    const mutation
                    of this.initialRegisteredSessionStateFieldMutations
                ) {
                    const candidate =
                        readRuntimeActivityProjectionWriteFromRegisteredMutation(
                            mutation,
                        );
                    if (candidate) projection = candidate;
                }
                if (!projection) {
                    throw new Error(
                        'Startup publisher authority requires an initial Runtime Activity snapshot',
                    );
                }
            }

            let acknowledged: RuntimeActivityProjectionSettlement;
            const acknowledgementStartedAt = performance.now();
            try {
                acknowledged =
                    await this.updateRuntimeActivityProjectionOnSocketExact(
                        projection,
                        contract.socket as Socket<
                            ServerToClientEvents,
                            ClientToServerEvents
                        >,
                        { signal: acknowledgementSignal },
                    );
            } catch (error) {
                signal?.throwIfAborted();
                if (!this.isCurrentPublisherClaimServerContract(contract)) {
                    continue;
                }
                throw error;
            } finally {
                recordPhase('presence_ack', acknowledgementStartedAt);
            }
            signal?.throwIfAborted();
            if (!this.isCurrentPublisherClaimServerContract(contract)) {
                continue;
            }
            this.applyRuntimeActivityProjectionFromServer(
                acknowledged.projection,
            );
            this.keepAlive(false, 'remote');
            return { status: 'claimed' };
        }
    }

    async updateRuntimeActivityProjection(projection: Readonly<{
        runtimeActivityState: 'active' | 'idle' | 'unknown';
        runtimeActivityActiveCount: number;
    }>): Promise<void> {
        await this.updateRuntimeActivityProjectionExact(projection);
    }

    private publishExecutionRunUpdate(run: ExecutionRunSessionUpdateState): void {
        if (!this.socket?.connected) {
            this.executionRunUpdates.set(run.runId, run);
            return;
        }
        // Keep a compact witness for finished Runs to suppress identical late reports.
        const snapshot = JSON.stringify(run);
        const delivered = run.status === 'running'
            ? snapshot
            : createHash('sha256').update(snapshot).digest('hex');
        if (this.executionRunUpdates.get(run.runId) === delivered) return;
        this.executionRunUpdates.set(run.runId, delivered);
        this.socket.emit('execution-run-updated', { sid: this.sessionId, run } as never);
    }

    private observeExecutionRunPublicState(run: unknown): void {
        if (!run || typeof run !== 'object' || Array.isArray(run)) return;
        const record = run as Record<string, unknown>;
        const runId = typeof record.runId === 'string' ? record.runId.trim() : '';
        if (!runId) return;
        if (isExecutionRunActive({
            status: typeof record.status === 'string' ? record.status : undefined,
            runClass: typeof record.runClass === 'string' ? record.runClass : undefined,
            turnInFlight: typeof record.turnInFlight === 'boolean' ? record.turnInFlight : undefined,
        })) this.activeExecutionRunIds.add(runId);
        else this.activeExecutionRunIds.delete(runId);
        for (const listener of this.executionRunActivityListeners) {
            listener(this.activeExecutionRunIds.size);
        }
    }

    subscribeExecutionRunActivitySnapshots(listener: (activeCount: number) => void): () => void {
        this.executionRunActivityListeners.add(listener);
        listener(this.activeExecutionRunIds.size);
        return () => this.executionRunActivityListeners.delete(listener);
    }

    setExecutionRunWorkerUpdateSource(source: NonNullable<ApiSessionClient['executionRunWorkerUpdateSource']>): void {
        this.executionRunWorkerUpdateSource = source;
        this.emit(EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT);
    }

    subscribeExecutionRunWorkerUpdates(
        publish: (input: Pick<import('@/agent/runtime/session/contextOnly/hostContextOnlyInput').PreparedWorkerContextItem, 'localId' | 'update'>) => Promise<void>,
    ): () => void {
        let releaseSource: (() => void) | undefined;
        const bind = () => {
            releaseSource?.();
            releaseSource = this.executionRunWorkerUpdateSource?.setWorkerUpdatePublisher(this.sessionId, publish);
        };
        const dispose = () => {
            this.off(EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT, bind);
            this.off('local-closed', dispose);
            releaseSource?.();
        };
        this.on(EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT, bind);
        this.on('local-closed', dispose);
        bind();
        return dispose;
    }

    async takeExecutionRunWorkerUpdate(signal: AbortSignal): Promise<Extract<import('@/agent/runtime/session/contextOnly/hostContextOnlyInput').HostContextOnlySourceInput, { kind: 'worker_update' }> | null> {
        return await this.executionRunWorkerUpdateSource?.takeWorkerUpdate(this.sessionId, signal) ?? null;
    }

    async waitForExecutionRunWorkerUpdateChange(signal: AbortSignal): Promise<boolean> {
        if (signal.aborted) return false;
        if (!this.executionRunWorkerUpdateSource) {
            const installed = await new Promise<boolean>((resolve) => {
                const finish = (ready: boolean) => {
                    this.off(EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT, onSource);
                    signal.removeEventListener('abort', onAbort);
                    resolve(ready);
                };
                const onSource = () => finish(true);
                const onAbort = () => finish(false);
                this.on(EXECUTION_RUN_WORKER_UPDATE_SOURCE_EVENT, onSource);
                signal.addEventListener('abort', onAbort, { once: true });
                if (signal.aborted) finish(false);
                else if (this.executionRunWorkerUpdateSource) finish(true);
            });
            if (!installed || signal.aborted) return false;
        }
        return await this.executionRunWorkerUpdateSource?.waitForWorkerUpdateChange(this.sessionId, signal) ?? false;
    }

    async prepareExecutionRunWorkerUpdates(input: Readonly<{ signal: AbortSignal }>): Promise<readonly import('@/agent/runtime/session/contextOnly/hostContextOnlyInput').PreparedWorkerContextItem[]> {
        return await this.executionRunWorkerUpdateSource?.prepareWorkerUpdates(this.sessionId, input) ?? [];
    }

    private applyRuntimeActivityProjectionFromServer(projectionLike: unknown): void {
        const projection = readRuntimeActivityProjectionForPendingDrain(projectionLike);
        const currentRevision = typeof this.runtimeActivityProjection.runtimeActivityRevision === 'number'
            ? this.runtimeActivityProjection.runtimeActivityRevision
            : -1;
        const nextRevision = typeof projection.runtimeActivityRevision === 'number'
            ? projection.runtimeActivityRevision
            : -1;
        if (nextRevision < currentRevision) return;
        this.runtimeActivityProjection = projection;
    }

    readRuntimeActivitySnapshotTail(): RuntimeActivitySnapshotTail {
        return this.durableMutationOutbox.readRuntimeActivitySnapshotTail();
    }

    async waitForRuntimeActivitySnapshotTailChange(
        sequence: number,
        abortSignal?: AbortSignal,
    ): Promise<boolean> {
        return await this.durableMutationOutbox.waitForRuntimeActivitySnapshotTailChange(
            sequence,
            abortSignal,
        );
    }

    async upsertSessionSystemRecord(request: SessionSystemRecordUpsertRequest): Promise<void> {
        await this.runSessionRequest(async () => upsertSessionSystemRecordHttp({
            token: this.token,
            sessionId: this.sessionId,
            namespace: request.namespace,
            kind: request.kind,
            localId: request.localId,
            content: request.content,
        }));
    }

    async fetchSessionSystemRecord(params: Readonly<{
        namespace: SessionSystemRecord['namespace'];
        localId: string;
    }>): Promise<SessionSystemRecord | null> {
        return this.runSessionRequest(async () => fetchSessionSystemRecordHttp({
            token: this.token,
            sessionId: this.sessionId,
            namespace: params.namespace,
            localId: params.localId,
        }));
    }

    async readPermissionMediationRecord(params: Readonly<{
        identity: SessionPermissionMediationRecordIdentityV1;
        signal?: AbortSignal;
    }>): Promise<SessionPermissionMediationRecordStored | null> {
        if (params.identity.sessionId !== this.sessionId) {
            throw new Error("Permission mediation identity session does not match this client");
        }
        return await this.runSessionRequest(async () => readPermissionMediationRecordHttp({
            token: this.token,
            identity: params.identity,
            ...(params.signal ? { signal: params.signal } : {}),
        }));
    }

    async writePermissionMediationRecord(params: Readonly<{
        identity: SessionPermissionMediationRecordIdentityV1;
        request: SessionPermissionMediationRecordWriteRequest;
        signal?: AbortSignal;
    }>): Promise<SessionPermissionMediationRecordStored> {
        if (params.identity.sessionId !== this.sessionId) {
            throw new Error("Permission mediation identity session does not match this client");
        }
        return await this.runSessionRequest(async () => writePermissionMediationRecordHttp({
            token: this.token,
            identity: params.identity,
            request: params.request,
            ...(params.signal ? { signal: params.signal } : {}),
        }));
    }

    async prunePermissionMediationRecord(params: Readonly<{
        identity: SessionPermissionMediationRecordIdentityV1;
        request: SessionPermissionMediationRecordPruneRequest;
        signal?: AbortSignal;
    }>): Promise<void> {
        if (params.identity.sessionId !== this.sessionId) {
            throw new Error("Permission mediation identity session does not match this client");
        }
        await this.runSessionRequest(async () => prunePermissionMediationRecordHttp({
            token: this.token,
            identity: params.identity,
            request: params.request,
            ...(params.signal ? { signal: params.signal } : {}),
        }));
    }

    async listPermissionMediationRecords(params?: Readonly<{
        query?: SessionPermissionMediationRecordListQuery;
        signal?: AbortSignal;
    }>): Promise<Readonly<{
        records: readonly SessionPermissionMediationRecordStored[];
        nextCursor: string | null;
        hasNext: boolean;
    }>> {
        return await this.runSessionRequest(async () => listPermissionMediationRecordsHttp({
            token: this.token,
            sessionId: this.sessionId,
            ...(params?.query ? { query: params.query } : {}),
            ...(params?.signal ? { signal: params.signal } : {}),
        }));
    }

    private persistVoiceAgentRunMetadataFromPublicRun(run: unknown, welcomedEpoch?: number): void {
        if (!run || typeof run !== 'object' || (run as any).intent !== 'voice_agent') {
            return;
        }
        void this.updateMetadata((metadata) => {
            const next = mergeVoiceAgentRunMetadataFromExecutionRun({
                metadata: isRecord(metadata) ? metadata : {},
                run: run as any,
                ...(typeof welcomedEpoch === 'number' ? { welcomedEpoch } : {}),
            });
            return (next ?? {}) as Metadata;
        }).catch((error) => {
            logger.debug('[API] Failed to persist voiceAgentRunV1 metadata (non-fatal)', {
                runId: typeof (run as any)?.runId === 'string' ? (run as any).runId : null,
                error: serializeAxiosErrorForLog(error),
            });
        });
    }

    /**
     * Update session agent state
     * @param handler - Handler function that returns the updated agent state
     */
    updateAgentState(handler: (metadata: AgentState) => AgentState): Promise<void> {
        if (this.isSessionKeyRuntime()) {
            return this.updateSessionKeyRuntimeAgentState(handler).then(() => undefined);
        }
        // Full Agent state is owner-only in every supported layout: the server
        // neither serves nor accepts it for a shared editor. Refuse before any
        // fetch or socket effect instead of emulating owner credentials.
        if (!this.hasOwnerMetadataAuthority()) {
            return Promise.reject(
                new SessionOwnerAuthorityUnavailableError('Session Agent-state write'),
            );
        }
        logger.debugLargeJson('Updating agent state', this.agentState);
        const queuedAt = performance.now();
        return this.metadataLock.inLock(() => this.withInFlightTupleCommit(async () => {
            logger.infoFile('[API] Session tuple mutation phase', { operation: 'agent_state', phase: 'lock_wait',
                durationMs: Math.round(performance.now() - queuedAt) });
            if (
                this.metadataLayoutVersion !== 0
                && this.metadataLayoutVersion
                    !== SESSION_METADATA_LAYOUT_VERSION_V1
            ) {
                throw Object.assign(new Error('Unsupported session metadata layout'), {
                    code: 'metadata_privacy_upgrade_required',
                    retryable: false,
                });
            }
            const credentials = await this.traceMetadataTuplePhase('agent_state', 'owner_credentials', () =>
                this.readCurrentOwnerCredentials());
            if (!credentials || credentials.token !== this.token) {
                throw Object.assign(
                    new Error('Owner session metadata encryption material is unavailable'),
                    {
                        code: 'metadata_privacy_upgrade_required',
                        retryable: false,
                    },
                );
            }
            let acquired: Awaited<ReturnType<ApiSessionClient['acquireMetadataTupleWriterSnapshot']>> | null = null;
            const updated = await this.runSessionRequest(async () => {
                const cryptoContext = this.getMetadataTupleCryptoContext();
                const admission = await this.acquireMetadataTupleWriterSnapshot(credentials, 'agent_state');
                acquired = admission;
                const { initialSnapshot, accountEncryptionCurrentness, acceptedTeamCredentialBinding } = admission;
                return await this.traceMetadataTuplePhase('agent_state', 'tuple_commit', () => updateSessionMetadataEnvelopeTupleWithRetry({
                    token: this.token,
                    currentness: { signal: this.socketAckAbortController.signal },
                    sessionId: this.sessionId,
                    authority: {
                        kind: 'owner',
                        credentials,
                        accountEncryptionCurrentness,
                    },
                    ...cryptoContext,
                    initialSnapshot,
                    acceptedTeamCredentialBinding,
                    onOwnerSnapshotContextChanged: ({ rawSession, accountEncryptionCurrentness, acceptedTeamCredentialBinding }) => {
                        admission.accountEncryptionCurrentness = accountEncryptionCurrentness;
                        admission.acceptedTeamCredentialBinding = acceptedTeamCredentialBinding;
                        if (rawSession) admission.basis = readSessionOwnerTupleBasis(rawSession, credentials, accountEncryptionCurrentness);
                    },
                    mutation: {
                        kind: 'agentState',
                        update: (state: AgentState) => this.projectAgentStateWrite(state, handler),
                    },
                }));
            });
            if (updated.mode === 'shared_editor') {
                throw Object.assign(
                    new Error('Owner session Agent-state mutation changed to shared-editor authority'),
                    {
                        code: 'metadata_privacy_upgrade_required',
                        retryable: false,
                    },
                );
            }
            if (updated.metadataLayoutVersion === 1) {
                this.applyMetadataEnvelopeTupleSnapshot(updated);
                this.retainCommittedOwnerTuple(updated, acquired);
            }
            this.agentStateRequestStore?.confirmAppliedCompletions();
        }));
    }

    /**
     * A restricted Session process runs another person's Session on this
     * Machine: it holds this Session's key and a signed proof for reading this
     * one Session, never the owner's Account credentials.
     */
    private isSessionKeyRuntime(): boolean {
        return this.metadataAuthorityKind === 'shared_editor' && this.transport.sessionDetailProof !== undefined;
    }

    /**
     * Agent state travels whole in every write, so answered permissions leave it after their Turn.
     * Agent-authored request content is redacted once, where the request store builds its entry.
     */
    private projectAgentStateWrite(state: AgentState, handler: (state: AgentState) => AgentState): AgentState {
        const next = retireCompletedRequestHistory(handler(state), {
            settledBeforeMs: this.answeredRequestHistoryCutoffMs,
            published: state,
        });
        return this.agentStateRequestStore?.applyAppliedCompletions(next) ?? next;
    }

    /** Return the version committed by this Session-key write, while it still holds the tuple lock. */
    updateSessionKeyRuntimeAgentState(handler: (state: AgentState) => AgentState): Promise<number> {
        if (!this.isSessionKeyRuntime()) {
            return Promise.reject(new SessionOwnerAuthorityUnavailableError('Session-key Agent-state write'));
        }
        const queuedAt = performance.now();
        return this.metadataLock.inLock(async () => {
            logger.infoFile('[API] Session tuple mutation phase', { operation: 'agent_state', phase: 'lock_wait',
                durationMs: Math.round(performance.now() - queuedAt) });
            const committed = await this.commitSessionKeyRuntimeTuple('agent_state', {
                kind: 'agentState',
                update: (state: AgentState) => this.projectAgentStateWrite(state, handler),
            });
            this.agentStateRequestStore?.confirmAppliedCompletions();
            return committed.agentStateVersion;
        });
    }

    /**
     * Writes the Session-key leaves of the owner tuple: Agent state, or shared
     * metadata such as the title. The owner envelope is re-sent unopened; the
     * commit goes over this Session's bound socket and the snapshot is read
     * through the admitted Session read. Runs inside `metadataLock`.
     */
    private async commitSessionKeyRuntimeTuple(
        operation: 'agent_state' | 'metadata',
        mutation: Parameters<typeof updateSessionMetadataEnvelopeTupleWithRetry>[0]['mutation'],
    ) {
        return await this.withInFlightTupleCommit(async () => {
            const sessionDetailProof = this.transport.sessionDetailProof;
            const cryptoContext = this.getStoredContentEncryptionContext();
            const readSession = (signal?: AbortSignal) => this.runSessionRequest(() => fetchSessionByIdCompat({
                token: this.token,
                sessionId: this.sessionId,
                sessionDetailProof,
                reason: 'waitForMetadataUpdate',
                ...(signal ? { signal } : {}),
            }));
            const signal = this.socketAckAbortController.signal;
            const rawSession = await this.traceMetadataTuplePhase(operation, 'snapshot_read', () => readSession(signal));
            if (!rawSession) {
                throw Object.assign(new Error('Session not found'), {
                    code: 'session_not_found' as const,
                    retryable: false as const,
                });
            }
            const updated = await this.traceMetadataTuplePhase(operation, 'tuple_commit', () => updateSessionMetadataEnvelopeTupleWithRetry({
                token: this.token,
                currentness: { signal },
                sessionId: this.sessionId,
                authority: {
                    kind: 'session_key_runtime',
                    transport: {
                        readSession,
                        commit: async (patch, commitSignal) => {
                            await this.waitForSessionSocketOnlineForAckWrite('update-state');
                            return await commitSessionMetadataTupleOnSocketWithAck({
                                socket: this.socket as unknown as Parameters<
                                    typeof commitSessionMetadataTupleOnSocketWithAck
                                >[0]['socket'],
                                ...(commitSignal ? { signal: commitSignal } : {}),
                                sessionId: this.sessionId,
                                patch,
                            });
                        },
                    },
                },
                ...cryptoContext,
                initialSnapshot: readSessionKeyRuntimeTupleSnapshot({ rawSession, ...cryptoContext }),
                mutation,
            }));
            if (updated.mode !== 'owner') {
                throw Object.assign(
                    new Error('Session-key mutation changed authority'),
                    { code: 'metadata_privacy_upgrade_required', retryable: false },
                );
            }
            this.applyMetadataEnvelopeTupleSnapshot(updated);
            return updated;
        });
    }

    /** Persist exact ordinary cancellation before one canonical delivery attempt. */
    updateAgentStateRequestSettlement(handler: (state: AgentState) => AgentState): Promise<void> {
        let finishAdmission!: () => void;
        const admission = new Promise<void>((resolve) => { finishAdmission = resolve; });
        this.pendingRequestSettlementAdmissions.add(admission);
        void admission.then(() => this.pendingRequestSettlementAdmissions.delete(admission));
        return this.admitAgentStateRequestSettlement(handler, finishAdmission).finally(finishAdmission);
    }

    private async admitAgentStateRequestSettlement(handler: (state: AgentState) => AgentState,
        finishAdmission: () => void): Promise<void> {
        if (!this.hasOwnerMetadataAuthority() && !this.isSessionKeyRuntime()) {
            throw new SessionOwnerAuthorityUnavailableError('Session request settlement');
        }
        const settlement = await this.metadataLock.inLock(async () => {
            const current = this.agentState ?? {};
            return buildAgentStateRequestSettlement(current, handler(current));
        });
        if (settlement.entries.length === 0) return;
        const storage = await readOrCreateDeviceLocalSecretStorage({ path: configuration.deviceLocalSecretKeyFile });
        const result = await this.durableMutationOutbox.enqueueAgentStateRequestSettlement({
            v: 1, sessionId: this.sessionId, mutationId: randomUUID(), source: 'agent_state_request_settlement',
            content: { t: 'device_local_v1', c: storage.sealJson({ purpose: 'agent_state_request_settlement', value: settlement }) },
        }, finishAdmission);
        if (!result.persisted) throw new Error('Request settlement was not durably admitted');
        if (!result.delivered) throw new Error('Request settlement is durably admitted and awaiting acknowledged delivery');
    }

    enqueueSessionTurnMutation(mutation: RuntimeSessionTurnMutationV1): Promise<void> {
        const observed = this.observeSessionTurnMutationForCachedTurnStatus(mutation);
        if (observed.isTerminal) this.answeredRequestHistoryCutoffMs = mutation.observedAt;
        let publication: Promise<void> | undefined;
        const persistedUpdate = mutation.action === 'begin'
            ? new Promise<void>((resolve, reject) => {
                // Local custody still releases the lifecycle. Only consumers that require
                // Home's active Turn witness await the existing exact publication promise.
                publication = this.durableMutationOutbox.enqueueSessionTurnMutation(mutation, {
                    awaitDelivery: true, onPersisted: resolve,
                });
                void publication.catch(reject);
            })
            : this.durableMutationOutbox.enqueueSessionTurnMutation(mutation);
        const update = observed.isTerminal
            ? persistedUpdate.then(async () => {
                await this.durableMutationOutbox.flush('flush');
                if (mutation.action === 'fail') {
                    void this.usageLimitRecoveryRuntime.observeFailure(mutation.issue)
                        .catch(this.usageLimitRecoveryRuntime.reportError);
                } else if (mutation.action === 'complete' || mutation.action === 'cancel') {
                    void this.usageLimitRecoveryRuntime.observeSupersession(mutation)
                        .catch(this.usageLimitRecoveryRuntime.reportError);
                }
            }).finally(() => {
                this.observeDurableTerminalSessionTurnMutationForPendingDrain(mutation);
            })
            : persistedUpdate.then(() => {
                if (mutation.action === 'begin') {
                    void this.usageLimitRecoveryRuntime.observeSupersession(mutation, publication)
                        .catch(this.usageLimitRecoveryRuntime.reportError);
                }
            });
        this.trackPendingUpdate(this.pendingSessionTurnMutationUpdates, update);
        if (mutation.action === 'begin') {
            this.ownTurnBegins.record(mutation.turnId, publication!);
        }
        return update;
    }

    /**
     * Wait for Home's exact acknowledgement of this runner's accepted begin. The
     * lifecycle may admit the begin later, so absence is awaited as an event.
     */
    async awaitTurnPublication(turnId: string, signal: AbortSignal): Promise<void> {
        signal.throwIfAborted();
        let onAbort!: () => void;
        const aborted = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener('abort', onAbort, { once: true });
        });
        try { await Promise.race([this.waitForOwnTurnBeginPublication(turnId, signal), aborted]); }
        finally { signal.removeEventListener('abort', onAbort); }
        signal.throwIfAborted();
    }

    /** Settles once the Home answered this Turn's begin. Undefined for a Turn this runner didn't begin. */
    readTurnStartPublication(turnId: string): Promise<void> | undefined {
        return this.ownTurnBegins.read(turnId);
    }

    private async waitForOwnTurnBeginPublication(turnId: string, signal: AbortSignal): Promise<void> {
        signal.throwIfAborted();
        await this.ownTurnBegins.waitUntilOffered(turnId, signal);
        signal.throwIfAborted();
        const begin = this.ownTurnBegins.read(turnId);
        if (!begin) throw new Error('Accepted Turn publication is unavailable');
        await begin;
        signal.throwIfAborted();
    }

    enqueueRegisteredSessionStateFieldMutation(mutation: RegisteredSessionStateFieldMutationV1): Promise<void> {
        const roleChange = this.canWriteOwnerMetadata() || mutation.op.kind !== 'set' ? null
            : mutation.sessionRoleEdit ? { edit: mutation.sessionRoleEdit }
            : mutation.fieldId === 'intent.role' ? { edit: SessionRoleEditSchema.parse({ actionId: 'session.role.set',
                input: { sessionId: this.sessionId, roleId: mutation.op.value } }) }
            : mutation.fieldId === 'intent.sessionRoles' ? { configuration: SessionRoleConfigurationV1Schema.parse(mutation.op.value) } : null;
        if (roleChange) return this.changeRoleWithoutOwnerKey(roleChange, mutation.source);
        const update = mutation.fieldId === 'runtime.activity'
            ? this.enqueueRuntimeActivityAndWaitForPublisherAuthority(mutation)
            : this.durableMutationOutbox.enqueueRegisteredSessionStateFieldMutation(mutation);
        this.trackPendingUpdate(this.pendingRegisteredSessionStateFieldUpdates, update);
        return update;
    }

    /**
     * The Role is part of the owner's record, which this runner can't write. Its daemon saves it with the owner's key.
     * Where nobody on this computer has that key, the person's own device saves it: the refusal tells it so.
     */
    private async changeRoleWithoutOwnerKey(
        change: NonNullable<SessionOwnerRuntimeFacts['sessionRoles']>,
        source: RegisteredSessionStateFieldMutationV1['source'],
    ): Promise<void> {
        const savedHere = this.hasOwnerMetadataAuthority();
        if (savedHere) {
            if (!this.ownerRuntimeFactsPublisher) throw new RoleActionRefusalV1(SESSION_ROLE_NOT_SAVED_V1);
            await this.ownerRuntimeFactsPublisher({ sessionRoles: change });
        } else if (source !== 'ui') {
            // Only a person's call comes from a device that can save it.
            throw new RoleActionRefusalV1(SESSION_ROLE_NOT_SAVED_V1);
        } else if (this.isSessionKeyRuntime()) {
            // The daemon keeps the Role of the start, to start the Session again. It must not come back after this change.
            if (!this.ownerRuntimeFactsPublisher) this.roleChangedBeforeAgentOpen = change;
            else await this.ownerRuntimeFactsPublisher({ sessionRoles: change }).catch((error: unknown) => {
                logger.warn('[API] The daemon could not drop the Role this Session started with', { sessionId: this.sessionId, error: serializeAxiosErrorForLog(error) });
                throw new RoleActionRefusalV1(SESSION_ROLE_NOT_SAVED_V1);
            });
        }
        await this.metadataLock.inLock(async () => {
            if (this.metadata) this.metadata = applySessionRoleChange(this.metadata, change);
        });
        this.emit('metadata-updated');
        if (!savedHere) throw new RoleActionRefusalV1(SESSION_ROLE_SAVED_BY_REQUESTER_V1);
    }

    /**
     * What the Session's person saved in their record and Settings, which this computer can't read, from their own App or
     * terminal. The Session and its daemon follow the selected profile for this run. False: not all of it arrived.
     */
    private async followPersonChoices({ permissionMode, actionChoices, approvalProfile }: SessionPersonChoicesV1): Promise<boolean> {
        if (this.hasOwnerMetadataAuthority()) return approvalProfile === undefined;
        const before = this.metadata?.permissionModeUpdatedAt;
        if (permissionMode) {
            await this.metadataLock.inLock(async () => {
                if (this.metadata) this.metadata = applyPermissionModeIntentSessionMetadata(this.metadata,
                    { v: 1, permissionMode: permissionMode.mode, updatedAt: permissionMode.updatedAt });
            });
            this.emit('metadata-updated');
        }
        // The daemon keeps the mode for the next start.
        const permissionModeIntent = permissionMode && this.metadata?.permissionModeUpdatedAt !== before
            ? createPermissionModeIntentFact(permissionMode.mode, permissionMode.updatedAt) : null;
        if (!actionChoices && !permissionModeIntent && approvalProfile === undefined) return true;
        if (!this.ownerRuntimeFactsPublisher) return !actionChoices && approvalProfile === undefined;
        await this.ownerRuntimeFactsPublisher({
            ...(actionChoices ? { actionChoices } : {}),
            ...(permissionModeIntent ? { permissionModeIntent } : {}),
            ...(approvalProfile !== undefined ? { approvalProfile } : {}),
        });
        if (approvalProfile !== undefined) {
            await this.metadataLock.inLock(async () => {
                this.followedApprovalProfile = approvalProfile;
                if (this.metadata) this.metadata = { ...this.metadata, approvalProfileId: approvalProfile?.id ?? null };
            });
            this.emit('metadata-updated');
        }
        return true;
    }

    getFollowedApprovalProfile(): SessionPersonChoicesV1['approvalProfile'] {
        return this.followedApprovalProfile;
    }

    private async enqueueRuntimeActivityAndWaitForPublisherAuthority(
        mutation: RegisteredSessionStateFieldMutationV1,
    ): Promise<void> {
        const settlement =
            await this.durableMutationOutbox.enqueueRegisteredSessionStateFieldMutationAndWaitForDelivery(mutation, {
                signal: this.terminalPendingSettlementOperationAbortController.signal,
            });
        if (settlement.status === 'applied' || settlement.status === 'unchanged') {
            return;
        }
        if (
            settlement.status === 'failed'
            && this.sessionSyncPendingInputServerContractResult?.runtimeActivity === 'legacy'
        ) {
            // The immutable server-v0.2.1 adapter has no Runtime Activity publisher contract.
            // Its exact pending ACK + transcript lookup path remains the authority in that mode.
            return;
        }
        throw new Error(`Runtime Activity publisher authority did not settle: ${settlement.status}`);
    }

    async activateDurableMutationDelivery(): Promise<void> {
        await this.durableMutationOutbox.activateDelivery();
        this.durableMutationDeliveryActive = true;
    }

    deactivateDurableMutationDelivery(): void {
        this.durableMutationDeliveryActive = false;
        this.durableMutationOutbox.deactivateDelivery();
    }

    async stageInitialDurableMutationSnapshots(): Promise<void> {
        for (const mutation of this.initialRegisteredSessionStateFieldMutations) {
            await this.durableMutationOutbox.enqueueRegisteredSessionStateFieldMutation(mutation);
        }
    }

    async flushDurableMutationDelivery(): Promise<void> {
        await this.durableMutationOutbox.flush('flush');
    }

    private async drainBestEffortSessionWrites(): Promise<void> {
        await Promise.all([
            ...[...this.pendingRequestSettlementAdmissions].map((update) => update.catch(() => undefined)),
            ...[...this.pendingProviderInputSettlementWrites].map((update) => update.catch(() => undefined)),
            this.durableMutationOutbox.flush('flush').catch(() => undefined),
            ...[...this.pendingSessionTurnMutationUpdates].map((update) => update.catch(() => undefined)),
            ...[...this.pendingTranscriptMessageUpdates].map((update) => update.catch(() => undefined)),
            ...[...this.pendingRegisteredSessionStateFieldUpdates].map((update) => update.catch(() => undefined)),
        ]);
    }

    private async drainPendingLifecycleWritesBeforeClose(): Promise<void> {
        await Promise.all([
            ...[...this.pendingRequestSettlementAdmissions].map((update) => update.catch(() => undefined)),
            ...[...this.pendingProviderInputSettlementWrites].map((update) => update.catch(() => undefined)),
            ...[...this.pendingSessionTurnMutationUpdates].map((update) => update.catch(() => undefined)),
            ...[...this.pendingTranscriptMessageUpdates].map((update) => update.catch(() => undefined)),
            ...[...this.pendingRegisteredSessionStateFieldUpdates].map((update) => update.catch(() => undefined)),
        ]);
    }

    /**
     * Wait for socket buffer to flush
     */
    async flush(): Promise<void> {
        await this.drainBestEffortSessionWrites();
        if (!this.socket.connected) {
            return;
        }
        return new Promise((resolve) => {
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | null = null;
            const finish = () => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timer) {
                    clearTimeout(timer);
                }
                resolve();
            };
            this.socket.emit('ping', () => {
                finish();
            });
            timer = setTimeout(() => {
                finish();
            }, 10000);
            timer.unref?.();
        });
    }

    /**
     * Read-only snapshot of the currently known session metadata (decrypted).
     *
     * This is useful for spawn-time decisions that depend on previous metadata values
     * (e.g. session-scoped feature toggles) without requiring a metadata write.
     */
    getMetadataSnapshot(): Metadata | null {
        return this.metadata;
    }

    /** Last committed source survives CAS seed consumption; reading it never admits a new source. */
    getAcceptedTeamCredentialBinding(): NonNullable<Awaited<ReturnType<typeof fetchSessionByIdCompat>>>['acceptedTeamCredentialBinding'] {
        return this.acceptedTeamCredentialBindingSnapshot;
    }

    getPendingMessageEditHoldIds(): readonly string[] | null {
        return this.interactionApi.getPendingMessageEditHoldIds();
    }

    /**
     * Read-only snapshot of the last transcript message seq observed by this client.
     *
     * Used for provider integrations that need to distinguish "fresh" sessions from sessions that
     * already contain imported history or prior user prompts (e.g. resume history import).
     */
    getLastObservedMessageSeq(): number {
        return this.lastObservedMessageSeq;
    }

    getLastObservedUserMessageSeq(): number {
        return this.lastObservedUserMessageSeq;
    }

    getCommittedUserMessageSeq(localId: string): number | null {
        return this.committedUserMessageSeqTracker.get(localId);
    }

    subscribeCommittedUserMessageSeq(listener: CommittedUserMessageSeqListener): () => void {
        return this.committedUserMessageSeqTracker.subscribe(listener);
    }

    subscribePendingProviderInputRetirement(listener: (localId: string) => void): () => void {
        const observe = (localId: string): void => {
            try {
                listener(localId);
            } catch (error) {
                logger.warn('[pendingQueue] provider-input retirement observer failed', { localId, error });
            }
        };
        this.on('pending-provider-input-retired', observe);
        return () => { this.off('pending-provider-input-retired', observe); };
    }

    getTurnAssistantTextSnapshotStore(): TurnAssistantTextSnapshotStore {
        return this.turnAssistantTextSnapshotStore;
    }

    private async readCurrentPublisherPrecondition(
        signal: AbortSignal = this.terminalPendingSettlementOperationAbortController.signal,
    ):
        Promise<SessionMetadataPublisherPreconditionV1 | null> {
        while (true) {
            const contract = await this.waitForPublisherClaimServerContract(signal);
            // Asking changes nothing. An answer lost with its connection says
            // nothing about this publisher, so ask again on the next one.
            const precondition = await this.askCurrentPublisherPrecondition(contract, signal);
            if (precondition !== undefined) return precondition;
        }
    }

    /** Asks once, on this connection. Undefined: the connection is gone, so nothing was learned. */
    private async askCurrentPublisherPrecondition(
        contract: SessionSyncPendingInputServerContractResult,
        signal: AbortSignal,
    ): Promise<SessionMetadataPublisherPreconditionV1 | null | undefined> {
        if (!this.isCurrentPublisherClaimServerContract(contract)) {
            return undefined;
        }
        if (!supportsSessionPublisherAuthorityCheckV1(contract)) {
            return null;
        }
        const raw = await emitSocketWithAck({
            socket: contract.socket as any,
            event: SESSION_PUBLISHER_AUTHORITY_CHECK_EVENT,
            // The publisher admission lock and inTx own this operation's
            // duration. A shorter control timer can kill a current runner.
            timeoutMs: null,
            // Metadata may drain during connected close. Startup/effect
            // admissions retain the earlier terminal-input retirement.
            signal,
            payload: SessionPublisherAuthorityCheckRequestSchema.parse({
                sessionId: this.sessionId,
            }),
        }).catch((error: unknown) => {
            if (signal.aborted || this.isCurrentPublisherClaimServerContract(contract)) throw error;
        });
        if (!this.isCurrentPublisherClaimServerContract(contract)) {
            return undefined;
        }
        const acknowledgement =
            SessionPublisherAuthorityCheckAckSchema.safeParse(raw);
        const precondition = acknowledgement.success
            && acknowledgement.data.status === 'current'
            && acknowledgement.data.sessionId === this.sessionId
                ? acknowledgement.data.publisherPrecondition
                : null;
        this.admittedMetadataPublisher = precondition ? { contract, precondition } : null;
        return precondition;
    }

    /**
     * Reads the exact current-publisher fence after startup has claimed and
     * refreshed the Session. Transition admissions carry this value to their
     * single server transaction; ordinary runtime work uses the narrower
     * boolean check below.
     */
    async readCurrentPublisherPreconditionForStartup(signal?: AbortSignal):
        Promise<SessionMetadataPublisherPreconditionV1 | null> {
        const operationSignal = signal
            ? AbortSignal.any([signal, this.terminalPendingSettlementOperationAbortController.signal])
            : undefined;
        try {
            return await this.readCurrentPublisherPrecondition(operationSignal);
        } catch (error) {
            signal?.throwIfAborted();
            throw error;
        }
    }

    async commitRouteModelTransitionDivider(
        submittedLocalId: string,
        routeModel: SessionRouteModelTransitionDividerV2,
        signal: AbortSignal,
    ): Promise<void> {
        const contract = await this.waitForPublisherClaimServerContract();
        if (!supportsSessionPublisherAuthorityCheckV1(contract)) return;
        const admitted = this.admittedMetadataPublisher;
        const publisher = admitted && this.isCurrentPublisherClaimServerContract(admitted.contract)
            ? admitted.precondition
            : await this.readCurrentPublisherPrecondition(signal);
        if (!publisher) {
            throw Object.assign(new Error('Session publisher authority was superseded'), {
                code: 'session_publisher_authority_lost',
                retryable: false,
            });
        }
        const credentials = await this.readCurrentOwnerCredentials();
        if (!credentials) throw new SessionOwnerAuthorityUnavailableError('Current-publisher Session transition authority');
        const divider = buildSessionAgentTransitionDividerPayload({
            ...this.storedContentCrypto,
            sessionId: this.sessionId,
            submittedLocalId,
            routeModel,
        });
        await this.runSessionRequest(() => publishSessionRouteModelTransitionDivider({
            serverUrl: this.transport.serverUrl,
            token: credentials.token,
            sessionId: this.sessionId,
            publisher,
            divider,
            signal,
        }));
    }

    /**
     * Checks the cached publisher registration on this exact authenticated
     * session socket against the server's committed DB fence.
     */
    async checkCurrentPublisherAuthority(): Promise<boolean> {
        return (await this.readCurrentPublisherPrecondition()) !== null;
    }

    /** Publish for one original obligation from its actual admitted receiving turn. */
    async publishSessionMessageReply(input: Readonly<{
        requestLocalId: string;
        reply: SessionMessageExplicitReplyV1;
        /** Host-derived Action witness, including a Session-owned Run's native turn. */
        sourceTurnId?: string;
    }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<SessionMessageReplyMutationResultV1> {
        const reply = SessionMessageExplicitReplyV1Schema.parse(input.reply);
        const signal = options?.signal ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        const actorTurnId = input.sourceTurnId ?? this.hostCurrentTurnFacts?.turnId;
        const isCurrent = () => !this.closed && !signal.aborted
            && (input.sourceTurnId !== undefined || this.hostCurrentTurnFacts?.turnId === actorTurnId);
        if (!actorTurnId || !isCurrent()) return { v: 1, ok: false, error: 'conflict' };
        const original = await this.runSessionRequest(() => readSessionMessageReply({ credentials: { token: this.token },
            sessionId: this.sessionId, localId: input.requestLocalId, signal }));
        if (original.status !== 'available') return { v: 1, ok: false, error: 'unavailable' };
        const { progress } = original;
        if (progress.acceptedTurnId !== actorTurnId || !isCurrent()) return { v: 1, ok: false, error: 'conflict' };
        if (original.recipient && !original.sidechainId) return { v: 1, ok: false, error: 'unavailable' };
        let outcome: SessionMessageReplyOutcomeV1;
        if (reply.kind === 'pass') {
            outcome = { kind: 'pass' };
        } else {
            const localId = deriveSessionMessageReplyAnswerLocalIdV1({ sessionId: this.sessionId,
                localId: input.requestLocalId, acceptedTurnId: actorTurnId });
            const lookup = () => this.readCommittedTranscriptMessageByLocalId(localId, { signal });
            let committed = await lookup();
            if (committed.type === 'not_found') {
                if (progress.outcome || !isCurrent()) return { v: 1, ok: false, error: 'conflict' };
                const requestMessage = await this.readCommittedTranscriptMessageByLocalId(input.requestLocalId, { signal });
                if (requestMessage.type !== 'found') return { v: 1, ok: false, error: 'unavailable' };
                const requestContent = openSessionMessageContent({ ...this.getStoredContentEncryptionContext(), content: requestMessage.message.content });
                const requestMeta = readRecordProperty(requestContent, 'meta');
                const serverIdentityId = this.getServerIdentityId();
                if (serverIdentityId === undefined) return { v: 1, ok: false, error: 'unavailable' };
                const persona = serverIdentityId ? { serverId: serverIdentityId, sessionId: this.sessionId } : null;
                const attribution = deriveSessionInputActionRequestAttributionV1({
                    requestRef: requestMessage.message.localId, persona,
                    messageRole: requestMessage.message.messageRole,
                    inputAdmissionReceipt: requestMessage.message.inputAdmissionReceipt,
                    inputAuthority: readSessionInputAuthority(requestMeta, 'stored'),
                    origin: persona ? { kind: 'session', session: persona, messageId: requestMessage.message.id } : null,
                });
                const publication = await this.enqueueAgentMessageCommitted('happier', {
                    type: 'message', message: reply.message,
                    ...(original.sidechainId ? { sidechainId: original.sidechainId } : {}),
                }, { localId, provenance: { kind: 'non_dependent', source: 'external' },
                    meta: { ...this.readWorkflowAnswerMeta(actorTurnId), ...(attribution ? { actionRequestAttributionV1: attribution } : {}) },
                    admission: { signal, requireDelivery: true } });
                if (!publication.persisted || !publication.delivered) return { v: 1, ok: false, error: 'unavailable' };
                committed = await lookup();
            }
            if (committed.type !== 'found') return { v: 1, ok: false, error: 'unavailable' };
            const content = openSessionMessageContent({ ...this.getStoredContentEncryptionContext(), content: committed.message.content });
            const answer = extractAssistantTextSnapshotFromSessionContent(content);
            // The stored row holds the writer's masked text: compare the reply through the same masker.
            if (!answer || answer.text !== this.redactOwnTranscriptSecrets(reply.message).trim() || committed.message.sidechainId !== (original.sidechainId ?? null)) {
                return { v: 1, ok: false, error: 'conflict' };
            }
            outcome = { kind: 'answer', result: { sessionId: this.sessionId, messageId: committed.message.id } };
        }
        if (!isCurrent()) return { v: 1, ok: false, error: 'conflict' };
        return this.mutateSessionMessageReply({ requestSessionId: this.sessionId, requestLocalId: input.requestLocalId,
            operation: { kind: 'fulfill', turnId: actorTurnId, outcome } }, { signal });
    }

    /** Release only obligations admitted from this Session's exact source input and turn. */
    async releaseSessionMessageReplySourceTurn(input: Readonly<{
        sourceTurnId: string;
        sourceInputId: string;
    }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<SessionMessageReplySourceTurnReleaseResultV1> {
        const signal = options?.signal
            ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        if (this.closed || signal.aborted) return { v: 1, ok: false, error: 'unavailable' };
        const capability = await this.runSessionRequest(() => readSessionMessageReplyCapability({
            credentials: { token: this.token }, sessionId: this.sessionId, signal,
        }));
        if (capability !== 'supported' || this.closed || signal.aborted) return { v: 1, ok: false, error: 'unavailable' };
        const raw = await emitSocketWithAck({
            socket: this.socket,
            event: SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1,
            timeoutMs: null,
            signal,
            payload: SessionMessageReplySourceTurnReleaseV1Schema.parse({ ...input, v: 1, sessionId: this.sessionId }),
        });
        return SessionMessageReplySourceTurnReleaseResultV1Schema.parse(raw);
    }

    /** Mutate only the original input through this authenticated Session publisher. */
    async mutateSessionMessageReply(input: Readonly<{
        requestSessionId: string;
        requestLocalId: string;
        operation: SessionMessageReplyOperationV1;
    }>, options?: Readonly<{ signal?: AbortSignal }>): Promise<SessionMessageReplyMutationResultV1> {
        const signal = options?.signal
            ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        if (this.closed || signal.aborted) return { v: 1, ok: false, error: 'unavailable' };
        const capability = await this.runSessionRequest(() => readSessionMessageReplyCapability({
            credentials: { token: this.token }, sessionId: this.sessionId, signal,
        }));
        if (capability !== 'supported' || this.closed || signal.aborted) return { v: 1, ok: false, error: 'unavailable' };
        const raw = await emitSocketWithAck({
            socket: this.socket,
            event: SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1,
            timeoutMs: null,
            signal,
            payload: SessionMessageReplyMutationV1Schema.parse({ ...input, v: 1, sessionId: this.sessionId }),
        });
        return SessionMessageReplyMutationResultV1Schema.parse(raw);
    }

    /** Observe content-free Follow progress for this authenticated destination Session. */
    async observePendingSessionFollow(options?: Readonly<{
        signal?: AbortSignal;
        inputLocalIds?: SessionFollowObservePendingRequestV1['inputLocalIds'];
        wakeAdmission?: Omit<NonNullable<SessionFollowObservePendingRequestV1['wakeAdmission']>, 'autonomousCheckIn'>;
    }>): Promise<SessionFollowObservePendingResponseV1> {
        const supportsWakeAdmission = this.supportsSessionFollowWakeAdmission();
        // Older strict Homes may not understand the new field. Their ordinary
        // Follow observation remains usable, but a wake must hold before effect.
        if (options?.wakeAdmission && !supportsWakeAdmission) {
            throw new Error('session_follow_wake_admission_unavailable');
        }
        const autonomousCheckIn = options?.wakeAdmission
            ? await this.readCurrentAutonomousCheckIn() : null;
        const request = SessionFollowObservePendingRequestV1Schema.parse({
            v: 1,
            sessionId: this.sessionId,
            includeManager: true,
            ...(options?.inputLocalIds?.length ? { inputLocalIds: options.inputLocalIds } : {}),
            ...(supportsWakeAdmission ? { supportsWakeAdmission: true } : {}),
            ...(options?.wakeAdmission ? { wakeAdmission: {
                ...options.wakeAdmission,
                ...(autonomousCheckIn ? { autonomousCheckIn } : {}),
            } } : {}),
        });
        const signal = options?.signal
            ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
            : this.socketAckAbortController.signal;
        const observe = async (payload: SessionFollowObservePendingRequestV1) => {
            const raw = await emitSocketWithAck({
                socket: this.socket,
                event: SESSION_FOLLOW_OBSERVE_PENDING_EVENT_V1,
                timeoutMs: null,
                signal,
                payload,
            });
            return SessionFollowObservePendingResponseV1Schema.parse(raw);
        };
        let response = await observe(request);
        if (!request.wakeAdmission || !response.ok) return response;
        const holdUnavailable = () => ({ ...response, wakeAdmission: {
            status: 'held' as const, code: 'session_input_target_unavailable' as const,
        } });
        // The Home resolves the exact common root from retained input custody.
        // Missing proof must never select the Account default for an unknown origin.
        const origin = response.wakeAdmission?.originatingDiscussion;
        if (origin === undefined) return holdUnavailable();
        if (origin === null || response.wakeAdmission?.status === 'held'
            && response.wakeAdmission.code === 'session_input_cancelled') return response;
        const discussionChoice = await this.readCurrentAutonomousCheckIn(origin);
        if (!discussionChoice) return holdUnavailable();
        response = await observe({ ...request, wakeAdmission: {
            ...request.wakeAdmission, autonomousCheckIn: discussionChoice,
        } });
        if (!response.ok) return response;
        const currentOrigin = response.wakeAdmission?.originatingDiscussion;
        return currentOrigin?.serverId === origin.serverId && currentOrigin.discussionId === origin.discussionId
            ? response : holdUnavailable();
    }

    /**
     * Runs a Follow source read against this exact Session client's Home.
     *
     * The daemon can hold Sessions from several Homes at once, while the
     * legacy HTTP helpers resolve their base URL from async context. Keep that
     * ambient detail inside the Session transport owner and reject credentials
     * that do not belong to this authenticated client before any source read.
     */
    runSessionFollowSourceRequest<T>(input: Readonly<{
        credentials: Pick<StoredCredentials, 'token'>;
        request: () => T;
    }>): T {
        if (input.credentials.token !== this.token) {
            throw new Error('Session Follow source credentials do not belong to the destination Session Home');
        }
        return this.runSessionRequest(input.request);
    }

    /** Acknowledge one exact Follow frontier after provider acceptance. */
    async acknowledgeSessionFollow(input: SessionFollowAcknowledgeRequestV1 extends infer Request
        ? Request extends unknown ? Omit<Request, 'v' | 'destinationSessionId'> : never : never) {
        const request = SessionFollowAcknowledgeRequestV1Schema.parse({
            ...input,
            v: 1,
            destinationSessionId: this.sessionId,
        });
        const raw = await emitSocketWithAck<unknown>({
            socket: this.socket as any,
            event: SESSION_FOLLOW_ACKNOWLEDGE_EVENT_V1,
            timeoutMs: null,
            signal: this.socketAckAbortController.signal,
            payload: request,
        });
        return SessionFollowAcknowledgeResponseV1Schema.parse(raw);
    }

    /** Observe Account Follow sources selected for this bound Voice Session. */
    async observePendingAccountVoiceFollow(input: Readonly<{ executionRunId: string }>, options?: Readonly<{ signal?: AbortSignal }>) {
        const request = AccountVoiceFollowObservePendingRequestV1Schema.parse({
            v: 1,
            voiceSessionId: this.sessionId,
            executionRunId: input.executionRunId,
        });
        const raw = await emitSocketWithAck<unknown>({
            socket: this.socket as any,
            event: ACCOUNT_VOICE_FOLLOW_OBSERVE_PENDING_EVENT_V1,
            timeoutMs: null,
            signal: options?.signal
                ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
                : this.socketAckAbortController.signal,
            payload: request,
        });
        return AccountVoiceFollowObservePendingResponseV1Schema.parse(raw);
    }

    /** Advance one Account Voice frontier after the exact provider input is accepted. */
    async acknowledgeAccountVoiceFollow(input: Omit<AccountVoiceFollowAcknowledgeRequestV1, 'v' | 'voiceSessionId'>) {
        const request = AccountVoiceFollowAcknowledgeRequestV1Schema.parse({
            ...input,
            v: 1,
            voiceSessionId: this.sessionId,
        });
        const raw = await emitSocketWithAck<unknown>({
            socket: this.socket as any,
            event: ACCOUNT_VOICE_FOLLOW_ACKNOWLEDGE_EVENT_V1,
            timeoutMs: null,
            signal: this.socketAckAbortController.signal,
            payload: request,
        });
        return AccountVoiceFollowAcknowledgeResponseV1Schema.parse(raw);
    }

    /**
     * Posts through this exact authenticated current-publisher socket. The
     * server derives Agent provenance after rechecking publisher authority;
     * callers cannot supply a producer projection.
     */
    async postAgentDiscussionMessage(
        input: DiscussionAgentPublisherPublicationInputV1,
        options?: Readonly<{ signal?: AbortSignal }>,
    ) {
        options?.signal?.throwIfAborted();
        const request = DiscussionAgentPublisherPublicationV1Schema.parse({
            ...input,
            v: 1,
            sessionId: this.sessionId,
        });
        const raw = await emitSocketWithAck({
            socket: this.socket,
            event: DISCUSSION_AGENT_POST_EVENT_V1,
            timeoutMs: null,
            payload: request,
            signal: options?.signal
                ? AbortSignal.any([options.signal, this.socketAckAbortController.signal])
                : this.socketAckAbortController.signal,
        });
        options?.signal?.throwIfAborted();
        return DiscussionAgentPublisherResponseV1Schema.parse(raw);
    }

    private async closeRegisteredRuntimeActivityPublisher(): Promise<void> {
        await this.durableMutationOutbox.flush('flush');
        const socket = this.socket;
        if (!socket?.connected) return;
        const contract = this.sessionSyncPendingInputServerContractResult;
        // Reconnect can acknowledge a publication before exposing the prepared contract.
        if (this.runtimeActivityAcknowledgedConnectionEpoch !== this.sessionConnectionEpoch
            && !(contract && this.isCurrentPublisherClaimServerContract(contract) && supportsRuntimeActivityV2(contract))) return;

        const request = SessionRuntimeActivityCloseRequestSchema.parse({ sessionId: this.sessionId });
        let raw: unknown;
        try {
            raw = await emitSocketWithAck({
                socket: socket as any,
                event: SESSION_RUNTIME_ACTIVITY_CLOSE_EVENT,
                payload: request,
            });
        } catch (error) {
            try {
                const authoritativeSession = await this.runSessionRequest(async () => fetchSessionByIdCompat({
                    token: this.token,
                    sessionId: this.sessionId,
                    sessionDetailProof: this.transport.sessionDetailProof,
                    reason: 'close-end-proof',
                }));
                if (authoritativeSession?.active === false) return;
            } catch {
                // Preserve the socket close failure when the authoritative read is unavailable.
            }
            throw error;
        }
        const acknowledgement = SessionRuntimeActivityCloseAckSchema.safeParse(raw);
        if (!acknowledgement.success
            || ('sessionId' in acknowledgement.data && acknowledgement.data.sessionId !== this.sessionId)) {
            throw new Error('Runtime Activity clean-close acknowledgement is invalid');
        }
        if (acknowledgement.data.status !== 'closed'
            && acknowledgement.data.status !== 'already_inactive') {
            throw new Error(`Runtime Activity clean-close was not confirmed (${acknowledgement.data.status})`);
        }
    }

    async endSessionAndClose(): Promise<void> {
        if (this.endSessionAndClosePromise) {
            await this.endSessionAndClosePromise;
            return;
        }
        if (this.closed) {
            throw new Error('Cannot author semantic session end after transport disposal');
        }
        const attempt = (async () => {
            const mutationId = this.semanticSessionEndMutationId;
            await this.durableMutationOutbox.enqueueSessionEnd({
                v: 1,
                sessionId: this.sessionId,
                mutationId,
                source: 'session_end',
                observedAt: Date.now(),
            });
            await this.close();
        })();
        this.endSessionAndClosePromise = attempt;
        try {
            await attempt;
        } catch (error) {
            if (this.endSessionAndClosePromise === attempt) {
                this.endSessionAndClosePromise = null;
            }
            throw error;
        }
    }

    async disposeExecutionRuns(reason?: ExecutionRunHostDisposeReason): Promise<void> {
        await this.sessionHandlersRegistration.disposeExecutionRuns(reason);
    }

    /**
     * Fence the native effect boundary the moment retirement begins. A claim not yet dispatched is
     * handed back as definitely not delivered; the retiring runner can no longer cross the boundary
     * while its runtime disposes. Idempotent, and it leaves settlement of already-dispatched inputs
     * to the normal close path.
     */
    retireUndispatchedProviderInput(): void {
        if (this.providerInputClosing) return;
        this.providerInputClosing = true;
        // Claiming Pending is host custody, not native dispatch. Preserve the
        // exact pre-effect fact before a successor inherits these claims.
        for (const localId of this.readUndispatchedProviderInputLocalIds()) {
            void this.observeProviderInputSettlement({ kind: 'rejected_before_effect', localId,
                userMessageSeq: null, reason: 'host_retired_before_dispatch',
                diagnostic: { code: 'host_retired_before_dispatch', severity: 'warning' }, retryable: true });
        }
    }

    /** Begin close-time write retirement before host lifecycle projections drain. */
    prepareForClose(): void {
        this.retireUndispatchedProviderInput();
        this.terminalPendingSettlementOperationAbortController.abort();
        this.socket?.off('disconnect', this.cancelDisconnectedCloseWrites);
        this.socket?.on('disconnect', this.cancelDisconnectedCloseWrites);
        if (!this.socket?.connected) this.cancelDisconnectedCloseWrites();
    }

    async close() {
        this.releaseProtectedSessionSettings?.();
        this.releaseProtectedSessionSettings = undefined;
        this.usageLimitRecoveryRuntime.dispose();
        this.nativeUsageLimitReadiness = null;
        // Withdraw native controls before asynchronous disposal so startup
        // observers can produce their terminal unsupported response while the
        // reply transport is still available.
        this.agentStateRequestStore?.retireAppliedCompletions();
        applySessionRuntimeControls(this.sessionRuntimeControls, null);
        this.sessionRuntimeControlsSettled = true;
        this.emit(SESSION_RUNTIME_CONTROLS_EVENT);
        this.presenceStopped = true;
        if (this.presenceTimer !== null) clearTimeout(this.presenceTimer);
        this.presenceTimer = null;
        this.unregisterConnectedAccountEncryptionCurrentness?.();
        this.unregisterConnectedAccountEncryptionCurrentness = null;
        this.heldAccountEncryptionCurrentness?.dispose();
        this.notificationFactsHold?.release();
        this.notificationFactsHold = null;
        this.projectAccountRowsHold?.release();
        this.projectAccountRowsHold = null;
        this.releaseAccountWakeConsumer?.();
        this.releaseAccountWakeConsumer = null;
        const closingSocket = this.socket;
        this.prepareForClose();
        try {
            const retireLocalSessionRpc = await this.localSessionRpcRetirement;
            this.localSessionRpcRetirement = null;
            await retireLocalSessionRpc?.();
            for (const release of this.servedSecretReleases.splice(0)) release();
            await this.sessionHandlersRegistration.dispose();
            const disposeSessionFollowWakeReceiver = this.disposeSessionFollowWakeReceiver;
            this.disposeSessionFollowWakeReceiver = null;
            disposeSessionFollowWakeReceiver?.();
            await this.sessionActionConfirmationRecovery;
            await this.sessionActionConfirmationAdapter?.dispose();
            this.agentStateResponseTargetDispatcher.dispose();
            this.committedUserMessageSeqTracker.clear();
            this.executionRunPendingTargetListeners.clear();
            await this.drainPendingLifecycleWritesBeforeClose();
            await this.closeRegisteredRuntimeActivityPublisher().catch((error) => {
                logger.debug('[API] Failed to close registered runtime Activity publisher (non-fatal)', {
                    error: serializeAxiosErrorForLog(error),
                });
            });
            // Runtime withdrawal settles startup controls first. Cancel remaining
            // observers before draining so a long-lived RPC cannot hold close.
            this.closed = true;
            this.rpcHandlerManager.cancelTransportRequests();
            this.socketAckAbortController.abort();
            await this.interactionApi.close();
            await this.durableMutationOutbox.close();
            this.disposeHandoverSave();
            this.emit('local-closed');
        } finally {
            // Last: the closing writes above still go out on the renewed sign-in.
            this.releaseSignIn?.();
            this.releaseSignIn = null;
            this.executionRunUpdates.clear();
            closingSocket?.off('disconnect', this.cancelDisconnectedCloseWrites);
        }
    }

    async listPendingMessageQueueV2LocalIds(): Promise<string[]> {
        return await this.interactionApi.listPendingMessageQueueV2LocalIds();
    }

    async peekPendingMessageQueueV2Count(): Promise<number> {
        return await this.interactionApi.peekPendingMessageQueueV2Count();
    }

    shouldAttemptPendingMaterialization(): boolean {
        return !this.providerInputClosing && this.materializationRuntime.shouldAttemptPendingMaterialization();
    }

    getPendingQueueState(): PendingQueueState {
        return this.materializationRuntime.getPendingQueueState();
    }

    /** An authoritative snapshot was read on the current live connection, whose pushes keep it current. */
    private isSnapshotCurrentOnThisConnection(): boolean {
        return this.socket?.connected === true && this.snapshotReadConnectionEpoch === this.sessionConnectionEpoch;
    }

    /** Pending facts kept current by this socket's pushes. Undefined requires a fresh observation. */
    getCurrentPendingQueueStateForLiveWork(): PendingQueueState | undefined {
        if (this.closed) return UNKNOWN_PENDING_QUEUE_STATE;
        if (this.snapshotSyncInFlight || !this.isSnapshotCurrentOnThisConnection()) return undefined;
        const pending = this.getPendingQueueState();
        if (!pending.known) return undefined;
        // Pending pushes reconcile exact local provider custody separately from the counts.
        return this.hasUnsettledPendingProviderInputCustody() ? UNKNOWN_PENDING_QUEUE_STATE : pending;
    }

    async readPendingQueueStateForLiveWork(): Promise<PendingQueueState> {
        if (this.snapshotSyncInFlight) await this.snapshotSyncInFlight;
        const current = this.getCurrentPendingQueueStateForLiveWork();
        if (current) return current;

        // A new connection may have missed pushes. Establish a new baseline before reporting settlement.
        await this.refreshSessionSnapshotFromServerRequired({ reason: 'explicit-drain' });
        if (!await this.reconcilePendingProviderInputCustodyBeforeMaterialization()) return UNKNOWN_PENDING_QUEUE_STATE;
        return this.getPendingQueueState();
    }

    async reconcilePendingQueueState(opts?: { force?: boolean }): Promise<boolean> {
        // An opportunistic reconcile (e.g. at Turn end) adds nothing while the snapshot read on this
        // live connection is kept current by its `pending-changed` pushes, whose trigger reconciles
        // custody; materialization still reconciles before it claims. Forced reconciles always read.
        if (!opts?.force && this.isSnapshotCurrentOnThisConnection()) return false;
        const changed = await this.interactionApi.reconcilePendingQueueState(opts);
        await this.reconcilePendingProviderInputCustodyBeforeMaterialization();
        return changed;
    }

    async materializeNextPendingMessageSafely(opts: MaterializeNextPendingOptions = {}): Promise<MaterializeNextPendingResult> {
        return await this.interactionApi.materializeNextPendingMessageSafely(opts);
    }

    bindExecutionRunPendingInput(options: ExecutionRunPendingInputBinding): ExecutionRunPendingInputPort {
        const { runId } = options.recipient;
        let disposed = false;
        const binding: ExecutionRunPendingInputBinding = {
            ...options,
            isCurrent: () => !disposed && !this.closed
                && this.executionRunPendingBindings.get(runId) === binding && options.isCurrent(),
        };
        this.executionRunPendingBindings.set(runId, binding);
        const ownsLocalId = (localId: string): boolean => this.executionRunPendingCustody.get(localId) === binding;
        return {
            getMetadataSnapshot: options.getMetadataSnapshot,
            getPendingMessageEditHoldIds: () => this.getPendingMessageEditHoldIds(),
            waitForMetadataUpdate: (signal) => this.interactionApi.waitForMetadataUpdate(signal, 'session-only'),
            shouldAttemptPendingMaterialization: () => binding.isCurrent(),
            reconcilePendingProviderInputCustodyBeforeMaterialization: async () => {
                if (!binding.isCurrent()) return false;
                await this.reofferPendingProviderInputSettlements(binding);
                return binding.isCurrent()
                    && ![...this.materializationRuntime.pendingQueueMaterializedLocalIds].some(ownsLocalId);
            },
            materializeNextPendingMessageSafely: (opts) => this.interactionApi.materializeNextExecutionRunPendingMessageSafely({
                ...binding,
                hasCustody: (localId) => this.hasPendingProviderInput(localId),
                markCustody: (localId) => {
                    const incumbent = this.executionRunPendingCustody.get(localId);
                    if (incumbent && incumbent !== binding) throw new Error('Pending input already belongs to another run binding');
                    this.executionRunPendingCustody.set(localId, binding);
                    this.materializationRuntime.markPendingQueueMaterializedLocalId(localId);
                    this.materializationRuntime.markAgentQueueEchoSuppressedLocalId(localId);
                },
            }, opts),
            observeProviderInputSettlement: (outcome) => ownsLocalId(outcome.localId)
                ? this.observeProviderInputSettlement(outcome) : Promise.resolve(false),
            // Rejoin reads are scoped by the exact current Run binding and the
            // persisted recipient anchor; local in-memory custody is not required
            // after an acknowledgement loss or process restart.
            readDurableProviderInputAcceptanceV1: (localId) => binding.isCurrent()
                ? this.readDurableProviderInputAcceptanceV1(localId, runId) : Promise.resolve('unknown'),
            readHomeConnection: () => this.socket?.connected === true ? this.sessionConnectionEpoch : null,
            waitForHomeConnection: (signal) => this.waitForSessionSocketOnlineForAckWrite(
                'execution-run-pending-look', signal, () => this.socket?.connected === true,
            ),
            releaseUndeliveredInput: (localId) => {
                if (!ownsLocalId(localId)) return;
                this.deletePendingProviderInputLocalState(localId);
                this.executionRunPendingCustody.delete(localId);
            },
            dispose: () => {
                disposed = true;
                if (this.executionRunPendingBindings.get(runId) === binding) this.executionRunPendingBindings.delete(runId);
            },
        };
    }

    /**
     * Only tells the Run host that messages wait; nobody may wait for its work on them. Reopening a Run
     * needs the started Session, while the Session's start and reconnect are what give this notice.
     */
    private notifyExecutionRunPendingTarget(runId: string): void {
        const binding = this.executionRunPendingBindings.get(runId);
        if (binding?.isCurrent()) binding.wake?.();
        for (const listener of this.executionRunPendingTargetListeners) this.tellExecutionRunPendingTarget(listener, runId);
    }

    private tellExecutionRunPendingTarget(listener: (runId: string) => void | Promise<void>, runId: string): void {
        void Promise.resolve().then(() => listener(runId)).catch((error) => {
            // The messages stay queued; the next notice or snapshot names this Run again.
            logger.debug('[pendingQueue] execution-run target reconciliation failed closed', {
                sessionId: this.sessionId,
                runId,
                error: serializeAxiosErrorForLog(error),
            });
        });
    }

    subscribeExecutionRunPendingTarget(
        listener: (runId: string) => void | Promise<void>,
    ): () => void {
        this.executionRunPendingTargetListeners.add(listener);
        for (const runId of this.initialExecutionRunPendingTargetIds) this.tellExecutionRunPendingTarget(listener, runId);
        return () => this.executionRunPendingTargetListeners.delete(listener);
    }

    async listExecutionRunPendingDeliveryStatuses(
        runId: string,
    ): Promise<PendingQueueV2DeliveryStatusEntry[]> {
        return await this.runSessionRequest(async () => listPendingQueueV2DeliveryStatusesFromServer({
            token: this.token,
            sessionId: this.sessionId,
            recipient: { kind: 'execution_run', runId },
        }));
    }

    /** `cause` is why the Run ended, when that is what keeps it from taking the message. */
    async blockExecutionRunPendingDelivery(runId: string, localId: string, cause?: SessionRuntimeIssueV1): Promise<boolean> {
        const result = await blockPendingExecutionRunDelivery({
            signal: this.socketAckAbortController.signal,
            socket: this.socket,
            sessionId: this.sessionId,
            recipient: { kind: 'execution_run', runId },
            localId,
            reason: 'session_input_target_unavailable',
            ...(cause ? { runtimeIssueV1: projectSessionRuntimeIssueMetadataV1(cause) } : {}),
        });
        if (result.pendingQueueState && this.materializationRuntime.applyPendingQueueState(result.pendingQueueState)) {
            this.emit('metadata-updated');
        }
        return result.didUpdate;
    }

    /** Runs one exchange with the Home in the Session's publication order, again after each lost connection. */
    async repeatUntilHomeAnswers(id: string, exchange: () => Promise<void>): Promise<void> {
        await this.durableMutationOutbox.enqueueAcceptedPendingSettlement({
            localId: id,
            signal: this.terminalPendingSettlementOperationAbortController.signal,
            readPrerequisite: () => this.socket.connected ? null : 'connection',
            deliver: async () => {
                const socket = this.socket;
                try {
                    await exchange();
                    return { status: 'finished' };
                } catch (error) {
                    const answered = isAxiosError(error) ? (error.response?.status ?? 500) < 500
                        : socket === this.socket && socket.connected;
                    if (answered) throw error;
                    return { status: 'retry', afterMs: DEFAULT_MANAGED_CONNECTION_POLICY.backoffMinMs };
                }
            },
        });
    }

    hasPendingProviderInput(localId: string): boolean {
        const normalizedLocalId = readPendingLocalId(localId);
        return normalizedLocalId !== null
            && this.materializationRuntime.hasPendingQueueMaterializedLocalId(normalizedLocalId);
    }

    /** Synchronous host effect boundary, including every original represented by a dispatch. */
    markPendingProviderInputDispatched(localIds: readonly string[]): void {
        if (this.providerInputClosing || this.closed) {
            throw Object.assign(new Error('Session input retired before native dispatch'), { name: 'AbortError' });
        }
        for (const localId of localIds) {
            if (this.hasPendingProviderInput(localId)) this.dispatchedPendingProviderInputLocalIds.add(localId);
        }
    }

    private deletePendingProviderInputLocalState(localId: string): void {
        this.materializationRuntime.deleteMaterializedLocalId(localId);
        this.dispatchedPendingProviderInputLocalIds.delete(localId);
        this.nonBlockingArchivedPendingDeliveryLocalIds.delete(localId);
        this.blockedPendingProviderInputLocalIds.delete(localId);
    }

    /** Cancel an obsolete, claimed input through the Home before any native effect. */
    async withdrawSessionInputBeforeProviderDispatch(input: Readonly<{ localId: string; signal?: AbortSignal }>): Promise<boolean> {
        const localId = readPendingLocalId(input.localId);
        if (!localId || this.closed || this.providerInputClosing || !this.hasPendingProviderInput(localId)
            || this.dispatchedPendingProviderInputLocalIds.has(localId)
            || this.terminalPendingSettlementLocalIds.has(localId)) return false;
        const signal = input.signal
            ? AbortSignal.any([input.signal, this.socketAckAbortController.signal]) : this.socketAckAbortController.signal;
        return await this.rejectPendingInputBeforeProviderDispatch(localId, 'session_input_cancelled', this.socket, signal);
    }

    private async rejectPendingInputBeforeProviderDispatch(
        localId: string,
        code: 'session_input_cancelled' | PreDispatchInputRejectionCodeV1,
        socket: ApiSessionClient['socket'],
        signal: AbortSignal,
        runtimeIssueV1?: SessionRuntimeIssueV1,
    ): Promise<boolean> {
        const result = await settlePendingQueueV2Admission({ socket, sessionId: this.sessionId, localId,
            signal, decision: { kind: 'reject', code, ...(runtimeIssueV1 ? { runtimeIssueV1 } : {}) } });
        if (result.status !== 'rejected' || result.code !== code) return false;
        this.deletePendingProviderInputLocalState(localId);
        this.emit('pending-provider-input-retired', localId);
        return true;
    }

    /**
     * The durable, restart-surviving accepted-delivery status for one exact Pending localId.
     *
     * The exact committed row must carry the Pending owner's explicit native settlement,
     * opened under this Session's established encryption mode. Host admission can publish the
     * row earlier, so transcript presence and the process-local sequence tracker prove no
     * acceptance. Pending status can prove a pre-effect refusal; unavailable or ambiguous
     * evidence remains `unknown` across warm reads and restart alike. A refused
     * lookup instead preserves its typed HTTP failure for the caller.
     */
    async readDurableProviderInputAcceptanceV1(
        localId: string,
        runId?: string,
    ): Promise<DurableProviderInputAcceptanceV1> {
        const normalizedLocalId = readPendingLocalId(localId);
        if (!normalizedLocalId) return 'unknown';
        const targetRecipient = runId === undefined
            ? undefined
            : { kind: 'execution_run' as const, runId };
        try {
            const transcriptLookup = await findTranscriptEncryptedMessageByLocalIdV2({
                token: this.token,
                serverUrl: this.transport.serverUrl,
                sessionId: this.sessionId,
                localId: normalizedLocalId,
            });
            if (transcriptLookup.type === 'found') {
                const resolution = transcriptLookup.message.deliveryResolution;
                if (resolution?.kind !== 'provider_accepted') return 'unknown';
                const facts = openSessionMessageContent({
                    ...this.getStoredContentEncryptionContext(),
                    content: resolution.content,
                });
                // Plain facts were admitted by the exact lookup schema; encrypted
                // facts cross their validation boundary only after opening here.
                return (resolution.content.t === 'plain'
                    || SessionMessageAcceptedDeliveryFactsV1StoredSchema.safeParse(facts).success)
                    ? 'accepted' : 'unknown';
            }
            if (transcriptLookup.type !== 'not_found') {
                if (transcriptLookup.type === 'unhealthy') return 'unknown';
                throw transcriptLookup.error;
            }
            // Main pending absence is not evidence about an execution-run row. For the main
            // route, local provider custody also remains ambiguous; target reads use their
            // exact route so a restart/reconnect can recover a definitive pre-effect outcome.
            if (!targetRecipient && this.executionRunPendingCustody.has(normalizedLocalId)) return 'unknown';

            const statuses = await this.runSessionRequest(async () => listPendingQueueV2DeliveryStatusesFromServer({
                token: this.token,
                sessionId: this.sessionId,
                includeDiscarded: true,
                ...(targetRecipient ? { recipient: targetRecipient } : {}),
            }));
            const entry = statuses.find((candidate) => candidate.localId === normalizedLocalId);
            if (!entry) return 'unknown';
            return isPendingDeliveryProviderEffectPossibleV1(entry.deliveryStatus)
                || (entry.deliveryStatus.status === 'discarded'
                    && isPendingDeliveryArchivedUncertaintyReasonV1(entry.deliveryStatus.reason))
                ? 'unknown'
                : 'not_accepted';
        } catch (error) {
            logger.debug('[pendingQueue] durable provider-input acceptance read failed', {
                sessionId: this.sessionId,
                localId: normalizedLocalId,
                error: serializeAxiosErrorForLog(error),
            });
            return readDurableProviderInputAcceptanceFailure(error);
        }
    }

    /** Main-route provider-input custody whose Pending delivery status this host reconciles. */
    private readPendingProviderInputCustodyLocalIds(): string[] {
        return [...this.materializationRuntime.pendingQueueMaterializedLocalIds]
            .filter((localId) => !this.executionRunPendingCustody.has(localId));
    }

    /**
     * Before a claim (`beforeClaim`), settled custody needs no separate list read: the claim
     * request carries these localIds and its reply returns their statuses
     * (`applyPendingProviderInputCustodyStatuses`). Unsettled custody needs a fresh list
     * only when its statuses have yet to be reconciled at the observed Pending version.
     */
    async reconcilePendingProviderInputCustodyBeforeMaterialization(
        opts?: Readonly<{ beforeClaim?: boolean; pushedPendingVersion?: number; retainedFollowWakeLocalIds?: readonly string[] }>,
    ): Promise<boolean> {
        if (this.closed) return false;
        // Rejoin witnessed acceptance before interpreting a Pending snapshot.
        // The server may have committed after a lost reply, or still need the
        // same idempotent settlement. Neither permits provider redelivery.
        await this.reofferPendingProviderInputSettlements(null);
        if (this.closed) return false;
        let localIds = this.readPendingProviderInputCustodyLocalIds();
        if (opts?.pushedPendingVersion !== undefined && !opts.beforeClaim
            && localIds.length > 0 && this.terminalPendingSettlementWrites.size === localIds.length
            && localIds.every(localId => this.hasLivePendingAcceptance(localId))) {
            // Home publishes the terminal version before returning its exact settlement ACK.
            // Let these held inputs settle through that owner before reading any residual custody.
            const connectionEpoch = this.sessionConnectionEpoch;
            await Promise.allSettled(this.terminalPendingSettlementWrites);
            if (this.closed || connectionEpoch !== this.sessionConnectionEpoch) return false;
            localIds = this.readPendingProviderInputCustodyLocalIds();
        }
        if (localIds.length === 0) return true;
        const purpose = opts?.beforeClaim === true ? 'claim' : 'reconcile';
        if (purpose === 'claim' && !this.hasUnsettledPendingProviderInputCustody(opts?.retainedFollowWakeLocalIds, purpose)) return true;
        // A live baseline and monotonic Pending pushes stay current during a tuple refresh.
        let observedPendingVersion = opts?.pushedPendingVersion;
        if (opts?.beforeClaim && this.isSnapshotCurrentOnThisConnection()) {
            const pending = this.getPendingQueueState();
            if (pending.known) observedPendingVersion = pending.pendingVersion;
        }
        // Every delivery-status writer bumps `pendingVersion` (P03 T5). The held statuses
        // already cover this observation if all current local IDs were reconciled.
        const currentAt = this.pendingCustodyStatusesCurrentAt;
        if (observedPendingVersion !== undefined && currentAt !== null && observedPendingVersion <= currentAt.pendingVersion
            && localIds.every(localId => currentAt.localIds.has(localId))) {
            return !this.hasUnsettledPendingProviderInputCustody(undefined, purpose);
        }

        try {
            const statuses = await this.runSessionRequest(async () => listPendingQueueV2DeliveryStatusesFromServer({
                token: this.token,
                sessionId: this.sessionId,
                includeDiscarded: true,
                custodyPendingVersion: observedPendingVersion,
                observePendingVersion: (version) => { this.observePendingCustodyStatusesCurrentAt(version, localIds); },
            }));
            await this.applyPendingProviderInputCustodyStatuses(localIds,
                new Map(statuses.map((entry) => [entry.localId, entry.deliveryStatus])));
        } catch (error) {
            logger.debug('[pendingQueue] exact local provider custody reconciliation failed closed', {
                sessionId: this.sessionId,
                localIds,
                error: serializeAxiosErrorForLog(error),
            });
        }

        return !this.hasUnsettledPendingProviderInputCustody(opts?.retainedFollowWakeLocalIds, purpose);
    }

    /**
     * The Pending version through which the statuses of exactly these held localIds are known (from a
     * list read or this host's own claim reply). Custody held outside that set always reads.
     */
    private pendingCustodyStatusesCurrentAt: Readonly<{ pendingVersion: number; localIds: ReadonlySet<string> }> | null = null;

    private observePendingCustodyStatusesCurrentAt(pendingVersion: number, localIds: readonly string[]): void {
        const current = this.pendingCustodyStatusesCurrentAt;
        if (current !== null && pendingVersion < current.pendingVersion) return;
        this.pendingCustodyStatusesCurrentAt = { pendingVersion, localIds: new Set(localIds) };
    }

    /** Applies exact server delivery statuses (from the Pending list or a claim reply) to held custody. */
    private async applyPendingProviderInputCustodyStatuses(
        localIds: readonly string[],
        statusByLocalId: ReadonlyMap<string, PendingDeliveryStatusV1>,
    ): Promise<void> {
        try {
            for (const localId of localIds) {
                const status = statusByLocalId.get(localId);
                if (
                    status?.status === 'discarded'
                    && isPendingDeliveryArchivedUncertaintyReasonV1(status.reason)
                ) {
                    this.nonBlockingArchivedPendingDeliveryLocalIds.add(localId);
                    continue;
                }
                // Home's final Team refusal ends this input's local custody.
                // Keep the durable refusal visible without fencing fresh input.
                const refused = status?.status === 'blocked' && status.reason === 'team_access_removed';
                const sentAgain = status?.status === 'queued' && this.blockedPendingProviderInputLocalIds.has(localId);
                if (status !== undefined && status.status !== 'discarded' && !refused && !sentAgain) continue;
                if (!this.materializationRuntime.hasPendingQueueMaterializedLocalId(localId)) continue;
                // Provider acceptance may have begun while the Pending snapshot was read.
                if (this.terminalPendingSettlementLocalIdsInFlight.has(localId)) continue;
                if (status === undefined) {
                    // Protected admission commits the user transcript and removes the Pending row
                    // before the provider accepts the input. Absence alone cannot retire its custody.
                    const transcript = await findTranscriptEncryptedMessageByLocalIdV2({
                        token: this.token,
                        serverUrl: this.transport.serverUrl,
                        sessionId: this.sessionId,
                        localId,
                    });
                    // Only a person ends a committed message without the provider: marking it handled or taking it back.
                    const endedByPerson = transcript.type === 'found' && transcript.message.localId === localId
                        && (transcript.message.deliveryResolution?.kind === 'manual_handled' || transcript.message.notDelivered !== undefined);
                    if (transcript.type !== 'not_found' && !endedByPerson) continue;
                }
                if (!this.materializationRuntime.hasPendingQueueMaterializedLocalId(localId)) continue;
                // Acceptance may also start while the transcript lookup is in flight.
                if (this.terminalPendingSettlementLocalIdsInFlight.has(localId)) continue;
                logger.debug('[pendingQueue] exact terminal server truth retired local provider custody', {
                    sessionId: this.sessionId,
                    localId,
                    serverStatus: status?.status ?? 'absent',
                });
                this.deletePendingProviderInputLocalState(localId);
                this.terminalPendingSettlementLocalIds.delete(localId);
                this.emit('pending-provider-input-retired', localId);
            }
        } catch (error) {
            logger.debug('[pendingQueue] exact local provider custody reconciliation failed closed', {
                sessionId: this.sessionId,
                localIds,
                error: serializeAxiosErrorForLog(error),
            });
        }
    }

    /** Session-owned provider input still awaiting acceptance or settlement (local facts only). */
    /**
     * Held provider input that is not yet settled. For a claim decision, a held steer does not count:
     * the provider queues steers natively and the server claim rule decides whether another may follow.
     */
    private hasUnsettledPendingProviderInputCustody(
        retainedFollowWakeLocalIds?: readonly string[],
        purpose: 'claim' | 'reconcile' | 'live_work' = 'live_work',
    ): boolean {
        const retainedContextLocalIds = new Set([
            ...this.providerInputConsumer?.readRetainedContextLocalIds?.() ?? [], ...retainedFollowWakeLocalIds ?? [],
        ]);
        return [...this.materializationRuntime.pendingQueueMaterializedLocalIds]
            .some((localId) => (
                !this.executionRunPendingCustody.has(localId)
                && !this.nonBlockingArchivedPendingDeliveryLocalIds.has(localId)
                && !retainedContextLocalIds.has(localId)
                && !(purpose !== 'live_work' && this.materializationRuntime.isPendingQueueMaterializedSteer(localId))
                && !(purpose === 'claim' && retainedContextLocalIds.size === 0 && this.hasLivePendingAcceptance(localId))
            ));
    }

    private hasLivePendingAcceptance(localId: string): boolean {
        return this.terminalPendingSettlementLocalIdsInFlight.has(localId)
            && this.terminalPendingSettlementLocalIds.get(localId)?.kind === 'accepted';
    }

    /**
     * Persists the host-normalized outcome for one exact claimed Pending row. Provider-specific
     * evidence classification and terminal monotonicity stay in the host normalizer.
     */
    private ownsExecutionRunPendingSettlement(binding: ExecutionRunPendingInputBinding, localId: string, finalRefusal: boolean): boolean {
        // A final before-effect refusal settles the old claim even after the
        // Run stops. The exact local custody must still be held by its binding.
        return this.executionRunPendingCustody.get(localId) === binding && (finalRefusal || binding.isCurrent());
    }

    private isPendingProviderInputSettlementOperationCurrent(
        authority: PendingProviderInputSettlementOperationAuthority,
        localId: string,
        finalRefusal = false,
    ): boolean {
        return !this.closed
            && !authority.abortSignal.aborted
            && authority.socket === this.socket
            && authority.socket.connected === true
            && authority.sessionConnectionEpoch === this.sessionConnectionEpoch
            && (!authority.executionRun || this.ownsExecutionRunPendingSettlement(authority.executionRun, localId, finalRefusal))
            && this.materializationRuntime.hasPendingQueueMaterializedLocalId(localId);
    }

    private async resolvePendingProviderInputSettlementOperation(
        localId: string,
        initialAuthority: PendingProviderInputSettlementOperationAuthority,
    ): Promise<void> {
        if (this.terminalPendingSettlementLocalIdsInFlight.has(localId)) return;
        const settlement = this.terminalPendingSettlementLocalIds.get(localId);
        if (!settlement) return;
        this.terminalPendingSettlementLocalIdsInFlight.add(localId);
        try {
            if (settlement.kind === 'rejected_before_effect') {
                if (!this.isPendingProviderInputSettlementOperationCurrent(initialAuthority, localId, true)) return;
                await this.deliverRejectedPendingProviderInput(localId, initialAuthority, settlement.outcome);
                return;
            }

            // The held claim owns this acceptance even when the input consumer is replaced.
            // Connection retries rejoin its original position in the Session publication queue.
            let awaitingTurn: string | null = null;
            let awaitedOwnTurnPublication = false;
            let turnFailure: unknown;
            let authority = initialAuthority;
            await this.durableMutationOutbox.enqueueAcceptedPendingSettlement({
                localId,
                signal: initialAuthority.abortSignal,
                readPrerequisite: (reconnecting = false) => {
                    if (!this.socket.connected) return 'connection';
                    if (reconnecting) {
                        authority = {
                            ...initialAuthority, socket: this.socket, sessionConnectionEpoch: this.sessionConnectionEpoch,
                        };
                    }
                    if (authority.socket !== this.socket || authority.sessionConnectionEpoch !== this.sessionConnectionEpoch) {
                        return 'connection';
                    }
                    return awaitingTurn === null ? null : { turnId: awaitingTurn };
                },
                deliver: async (attempt) => {
                    if (!this.isPendingProviderInputSettlementOperationCurrent(authority, localId)) {
                        return { status: 'finished' };
                    }
                    if (turnFailure instanceof SessionTurnPublicationRejectedError) {
                        await this.retireInputsAfterRejectedTurnPublication(localId, authority, turnFailure);
                        return { status: 'finished' };
                    }
                    try {
                        return await this.deliverAcceptedPendingProviderInput(localId, authority, settlement);
                    } catch (error) {
                        if (!this.isPendingProviderInputSettlementOperationCurrent(authority, localId)) {
                            return { status: 'retry', afterMs: DEFAULT_MANAGED_CONNECTION_POLICY.backoffMinMs };
                        }
                        const directive = readAcceptedPendingQueueV2DeliveryRetryDirective(error);
                        const turnPending = error instanceof PendingQueueAcceptedSettlementError
                            && error.settlementError === 'turn-publication-pending';
                        if (turnPending && !awaitedOwnTurnPublication && settlement.acceptedTurn?.kind === 'newTurn') {
                            // A transient relay failure can precede the first response that identifies this dependency.
                            awaitedOwnTurnPublication = true;
                            const turnId = settlement.acceptedTurn.turnId;
                            awaitingTurn = turnId;
                            const resumeAfterPublication = (error?: unknown) => {
                                turnFailure = error;
                                awaitingTurn = null;
                                if (authority.abortSignal.aborted) return;
                                void this.durableMutationOutbox.flush('enqueue').catch(failure => {
                                    logger.infoFile('[pendingQueue] failed to resume ordered settlement after Turn publication', {
                                        sessionId: this.sessionId, localId, error: serializeAxiosErrorForLog(failure),
                                    });
                                });
                            };
                            void this.awaitTurnPublication(turnId, authority.abortSignal).then(
                                () => resumeAfterPublication(), resumeAfterPublication,
                            );
                            return { status: 'await_turn' };
                        }
                        const retryable = turnPending || directive || isAcceptedPendingQueueV2DeliveryAckResponseLoss(error)
                            || (error instanceof PendingQueueAcceptedSettlementError && error.settlementError === 'internal');
                        const serializedError = serializeAcceptedPendingSettlementErrorForLog(error);
                        if (!retryable) {
                            logger.infoFile('[pendingQueue] provider-input settlement remains unresolved', {
                                sessionId: this.sessionId, localId, reason: 'settlement_error', attempt, error: serializedError,
                            });
                            return { status: 'finished' };
                        }
                        const retryAfterMs = directive?.retryAfterMs ?? DEFAULT_MANAGED_CONNECTION_POLICY.backoffMinMs;
                        logger.infoFile('[pendingQueue] provider-input settlement retry scheduled', {
                            sessionId: this.sessionId, localId, attempt, retryAfterMs, error: serializedError,
                        });
                        return { status: 'retry', afterMs: retryAfterMs };
                    }
                },
            });
        } finally {
            this.terminalPendingSettlementLocalIdsInFlight.delete(localId);
        }
    }

    private async deliverRejectedPendingProviderInput(
        localId: string,
        authority: PendingProviderInputSettlementOperationAuthority,
        outcome: Extract<SessionProviderInputOutcome, { kind: 'rejected_before_effect' }> & Readonly<{ retryable: false }>,
    ): Promise<void> {
        // A typed pre-dispatch rejection owns the effect decision even after native admission started.
        if (isPreDispatchInputRejectionCodeV1(outcome.reason) && !authority.executionRun) {
            if (await this.rejectPendingInputBeforeProviderDispatch(
                localId, outcome.reason, authority.socket, authority.abortSignal, projectSessionProviderInputRuntimeIssue(outcome, Date.now()),
            )) {
                this.terminalPendingSettlementLocalIds.delete(localId);
                this.wakePendingMaterialization();
            }
            return;
        }
        await this.blockPendingProviderInputDelivery(outcome, authority.executionRun, authority.abortSignal);
    }

    private async retireInputsAfterRejectedTurnPublication(
        localId: string,
        authority: PendingProviderInputSettlementOperationAuthority,
        publicationError: SessionTurnPublicationRejectedError,
    ): Promise<void> {
        // Refusal is final. Native acceptance still needs an exact Pending disposition.
        await this.blockPendingProviderInputDeliveryByReason(localId,
            publicationError.failureCause.providerErrorCode === 'access_removed'
                ? 'team_access_removed' : 'delivery_outcome_uncertain',
            authority.executionRun, authority.abortSignal, {
                v: 1, scope: 'primary_session', status: 'failed', source: 'team_credential',
                code: publicationError.failureCause.code, occurredAt: Date.now(),
                failureCause: publicationError.failureCause,
            });
        if (!this.isPendingProviderInputSettlementOperationCurrent(authority, localId)) return;
        this.deletePendingProviderInputLocalState(localId);
        this.executionRunPendingCustody.delete(localId);
        this.terminalPendingSettlementLocalIds.delete(localId);
        if (!authority.executionRun) this.publishPendingMaterializationWake();
    }

    private async deliverAcceptedPendingProviderInput(
        localId: string,
        authority: PendingProviderInputSettlementOperationAuthority,
        accepted: Extract<RetainedProviderInputSettlement, { kind: 'accepted' }>,
    ): Promise<AcceptedPendingSettlementAttempt> {
        const result = authority.executionRun ? await resolveAcceptedPendingExecutionRunDelivery({
            socket: authority.socket, sessionId: this.sessionId, localId,
            signal: authority.abortSignal,
            recipient: authority.executionRun.recipient, sidechainId: authority.executionRun.sidechainId,
            ...(accepted.acceptedDelivery === undefined ? {} : { acceptedDelivery: accepted.acceptedDelivery }),
            ...(accepted.usageTimingV1 === undefined ? {} : { usageTimingV1: accepted.usageTimingV1 }),
            ...(accepted.acceptedTurn === undefined ? {} : { acceptedTurn: accepted.acceptedTurn }),
        }) : await resolveAcceptedPendingQueueV2Delivery({
            socket: authority.socket,
            sessionId: this.sessionId,
            localId,
            signal: authority.abortSignal,
            ...(accepted.acceptedDelivery === undefined ? {} : { acceptedDelivery: accepted.acceptedDelivery }),
            ...(accepted.usageTimingV1 === undefined ? {} : { usageTimingV1: accepted.usageTimingV1 }),
            ...(accepted.acceptedTurn === undefined ? {} : { acceptedTurn: accepted.acceptedTurn }),
        });
        if (!this.isPendingProviderInputSettlementOperationCurrent(authority, localId)) {
            return { status: 'retry', afterMs: DEFAULT_MANAGED_CONNECTION_POLICY.backoffMinMs };
        }
        if (!authority.executionRun && result.pendingQueueState && this.materializationRuntime.applyPendingQueueState(result.pendingQueueState)) {
            this.emit('metadata-updated');
        }
        const hasExactCommittedMessage = result.message?.localId === localId
            && typeof result.message.seq === 'number'
            && Number.isSafeInteger(result.message.seq)
            && result.message.seq >= 0;
        const hasExactCommittedReplay = result.didResolve === false
            && hasExactCommittedMessage;
        if (result.didResolve !== true && !hasExactCommittedReplay) {
            logger.infoFile('[pendingQueue] accepted provider-input settlement remains unresolved', {
                sessionId: this.sessionId,
                localId,
                reason: 'settlement_noop_without_exact_commit',
            });
            return { status: 'finished' };
        }
        if (hasExactCommittedMessage) {
            this.recordCommittedUserMessageSeq(localId, result.message!.seq);
        }
        this.deletePendingProviderInputLocalState(localId);
        if (authority.executionRun) {
            this.executionRunPendingCustody.delete(localId);
        }
        this.terminalPendingSettlementLocalIds.delete(localId);
        return { status: 'finished' };
    }

    private trackPendingProviderInputSettlement(
        localId: string,
        authority: PendingProviderInputSettlementOperationAuthority,
    ): Promise<void> {
        const settlement = this.resolvePendingProviderInputSettlementOperation(localId, authority)
            .catch((error) => {
                logger.infoFile('[pendingQueue] provider-input settlement resolution crashed', {
                    sessionId: this.sessionId,
                    localId,
                    error: serializeAxiosErrorForLog(error),
                });
                throw error;
            });
        this.pendingProviderInputSettlementWrites.add(settlement);
        this.terminalPendingSettlementWrites.add(settlement);
        return settlement.finally(() => {
            this.pendingProviderInputSettlementWrites.delete(settlement);
            this.terminalPendingSettlementWrites.delete(settlement);
        });
    }

    private reofferAcceptedProviderInputSettlementsAfterConnection(): void {
        const sessionConnectionEpoch = this.sessionConnectionEpoch;
        const socket = this.socket;
        void (async () => {
            if (
                this.closed
                || sessionConnectionEpoch !== this.sessionConnectionEpoch
                || socket !== this.socket
                || socket.connected !== true
            ) {
                return;
            }
            await this.reofferPendingProviderInputSettlements();
        })().catch((error) => {
            logger.debug('[pendingQueue] provider-input settlement reoffer crashed', {
                sessionId: this.sessionId,
                error: serializeAxiosErrorForLog(error),
            });
        });
    }

    private async reofferPendingProviderInputSettlements(target?: ExecutionRunPendingInputBinding | null): Promise<void> {
        const authority: PendingProviderInputSettlementOperationAuthority = {
            sessionConnectionEpoch: this.sessionConnectionEpoch,
            socket: this.socket,
            abortSignal: this.terminalPendingSettlementOperationAbortController.signal,
        };
        const settlements: Promise<void>[] = [];
        for (const localId of this.terminalPendingSettlementLocalIds.keys()) {
            if (!this.hasPendingProviderInput(localId)) {
                this.terminalPendingSettlementLocalIds.delete(localId);
                continue;
            }
            const executionRun = this.executionRunPendingCustody.get(localId);
            if (target !== undefined && (executionRun ?? null) !== target) continue;
            // A normal queue observation may arrive during publication of this
            // very settlement. Leave the current operation with its owner.
            if (this.terminalPendingSettlementLocalIdsInFlight.has(localId)) continue;
            settlements.push(this.trackPendingProviderInputSettlement(localId, {
                ...authority, ...(executionRun ? { executionRun } : {}),
            }).catch((error) => {
                logger.debug('[pendingQueue] provider-input settlement reoffer failed', {
                    sessionId: this.sessionId,
                    localId,
                    error: serializeAxiosErrorForLog(error),
                });
            }));
        }
        await Promise.all(settlements);
    }

    private async blockPendingProviderInputDeliveryByReason(
        localId: string,
        reason: PendingQueueDeliveryBlockedReason,
        executionRun: ExecutionRunPendingInputBinding | undefined,
        signal: AbortSignal,
        runtimeIssueV1?: SessionRuntimeIssueV1,
        finalRefusal = false,
    ): Promise<boolean> {
        const cause = runtimeIssueV1 ? { runtimeIssueV1: projectSessionRuntimeIssueMetadataV1(runtimeIssueV1) } : {};
        const result = executionRun ? await blockPendingExecutionRunDelivery({
            signal,
            socket: this.socket, sessionId: this.sessionId, localId, recipient: executionRun.recipient, reason, ...cause,
        }) : await this.runSessionRequest(async () => blockPendingQueueV2Delivery({
            token: this.token, sessionId: this.sessionId, localId, reason, signal, ...cause,
        }));
        const didRequeueConditionalSteer = reason === 'conditional_steer_unavailable'
            && (!('usedLegacySteeringUnavailableFallback' in result) || result.usedLegacySteeringUnavailableFallback !== true);
        if (executionRun && !this.ownsExecutionRunPendingSettlement(executionRun, localId, finalRefusal)) return false;
        if (!executionRun && result.pendingQueueState && this.materializationRuntime.applyPendingQueueState(result.pendingQueueState)) {
            this.emit('metadata-updated');
        }
        return didRequeueConditionalSteer;
    }

    private async blockPendingProviderInputDelivery(
        outcome: Exclude<SessionProviderInputOutcome, { kind: 'accepted' | 'custody_observed' }>,
        executionRun?: ExecutionRunPendingInputBinding,
        signal: AbortSignal = this.socketAckAbortController.signal,
    ): Promise<void> {
        const localId = outcome.localId;
        const reason = resolveSessionProviderInputBlockReason(outcome);
        const runtimeIssueV1 = projectSessionProviderInputRuntimeIssue(outcome, Date.now());
        const finalRefusal = isFinalProviderInputRefusal(outcome);
        const didRequeueConditionalSteer = await this.blockPendingProviderInputDeliveryByReason(localId, reason, executionRun, signal,
            runtimeIssueV1, finalRefusal);
        if (executionRun && !this.ownsExecutionRunPendingSettlement(executionRun, localId, finalRefusal)) return;
        if (didRequeueConditionalSteer) {
            this.deletePendingProviderInputLocalState(localId);
            if (executionRun) this.executionRunPendingCustody.delete(localId);
            this.terminalPendingSettlementLocalIds.delete(localId);
            this.materializationRuntime.clearAgentQueueEchoSuppressedLocalId(localId);
        }
        // A Run can be reopened with a new binding, so its refused message is new work when it is sent again.
        if (outcome.kind === 'rejected_before_effect' && (
            executionRun !== undefined
            || !isReversibleSessionProviderInputBlockReason(outcome.reason)
            || outcome.retireLocalCustodyAfterDurableBlock === true
        )) {
            this.deletePendingProviderInputLocalState(localId);
            if (executionRun) this.executionRunPendingCustody.delete(localId);
            this.terminalPendingSettlementLocalIds.delete(localId);
        } else if (outcome.kind === 'rejected_before_effect' && this.hasPendingProviderInput(localId)) {
            this.blockedPendingProviderInputLocalIds.add(localId);
        }
    }

    observeProviderInputSettlement(outcome: SessionProviderInputOutcome): Promise<boolean> {
        const localId = readPendingLocalId(outcome.localId);
        if (!localId || this.closed || !this.hasPendingProviderInput(localId)) return Promise.resolve(false);
        if (outcome.kind === 'custody_observed') return Promise.resolve(false);
        if (outcome.kind === 'accepted' || outcome.kind === 'effect_may_have_occurred') {
            this.dispatchedPendingProviderInputLocalIds.add(localId);
        }
        const executionRun = this.executionRunPendingCustody.get(localId);
        if (executionRun && !this.ownsExecutionRunPendingSettlement(executionRun, localId, isFinalProviderInputRefusal(outcome))) {
            return Promise.resolve(false);
        }

        const settlement = (async () => {
            const authority: PendingProviderInputSettlementOperationAuthority = {
                sessionConnectionEpoch: this.sessionConnectionEpoch,
                socket: this.socket,
                abortSignal: this.terminalPendingSettlementOperationAbortController.signal,
                ...(executionRun ? { executionRun } : {}),
            };
            if (outcome.kind === 'accepted') {
                if (!this.terminalPendingSettlementLocalIds.has(localId)) {
                    const facts = readSessionProviderAcceptedDeliveryFacts(outcome);
                    let acceptedDelivery: SessionMessageAcceptedDeliveryContentV1 | undefined;
                    if (facts) {
                        const payload = buildOutboundSessionMessagePayload(this.storedContentCrypto, facts);
                        acceptedDelivery = typeof payload === 'string'
                            ? { t: 'encrypted', c: payload }
                            : { t: 'plain', v: facts };
                    }
                    this.terminalPendingSettlementLocalIds.set(localId, {
                        kind: 'accepted',
                        ...(acceptedDelivery === undefined ? {} : { acceptedDelivery }),
                        ...(facts ? { acceptedTurn: facts.delivery } : {}),
                        ...(facts ? { usageTimingV1: projectUsageSessionMessageTimingV1({ sessionId: this.sessionId,
                            message: { id: localId, localId, acceptedDelivery: facts } }) } : {}),
                    });
                }
                await this.trackPendingProviderInputSettlement(localId, authority);
                return;
            }
            if (isFinalProviderInputRefusal(outcome)) {
                if (!this.terminalPendingSettlementLocalIds.has(localId)) {
                    this.terminalPendingSettlementLocalIds.set(localId, {
                        kind: 'rejected_before_effect', outcome,
                    });
                }
                await this.trackPendingProviderInputSettlement(localId, authority);
                return;
            }
            await this.blockPendingProviderInputDelivery(outcome, executionRun);
        })();
        if (outcome.kind !== 'accepted') {
            this.pendingProviderInputSettlementWrites.add(settlement);
        }
        const observed = settlement
            .then(
                // Home may hand a refused message over again; the caller then takes it as new.
                () => outcome.kind === 'rejected_before_effect' && !this.hasPendingProviderInput(localId),
                (error: unknown) => {
                    logger.debug('[pendingQueue] provider-input settlement failed', {
                        sessionId: this.sessionId,
                        localId,
                        outcomeKind: outcome.kind,
                        error: serializeAxiosErrorForLog(error),
                    });
                    return false;
                },
            )
            .finally(() => {
                if (outcome.kind !== 'accepted') {
                    this.pendingProviderInputSettlementWrites.delete(settlement);
                }
            });
        // Native acceptance still takes its place in the outbox while offline.
        // The outcome promise keeps its existing disconnected return semantics.
        return outcome.kind === 'accepted' && !this.socket.connected ? Promise.resolve(false) : observed;
    }

    private publishPendingMaterializationWake(): void {
        if (this.closed) return;
        this.pendingWakeSeq += 1;
        this.emit('metadata-updated');
    }

    wakePendingMaterialization(): void {
        if (this.closed) return;
        void this.reconcilePendingQueueState({ force: true })
            .catch((error) => {
                logger.debug('[pendingQueue] explicit wake reconciliation failed; publishing the wake with retained state', {
                    sessionId: this.sessionId,
                    error: serializeAxiosErrorForLog(error),
                });
            })
            .finally(() => this.publishPendingMaterializationWake());
    }

    async popPendingMessage(): Promise<boolean> {
        return await this.interactionApi.popPendingMessage();
    }
}

function readChangedMetadataFieldNames(previous: Metadata, next: Metadata): string[] {
    if (previous === next) return [];
    const before = previous as unknown as Readonly<Record<string, unknown>>;
    const after = next as unknown as Readonly<Record<string, unknown>>;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => before[key] !== after[key]
        && JSON.stringify(before[key]) !== JSON.stringify(after[key])).sort();
}
