import { isNextTurnHostInput } from '@/sync/domains/session/input/hostAuthoredInput';
import { SCM_SESSION_REFRESH_INTERVAL_MS } from '@/scm/scmStatusSync';
import { buildTeamCredentialModelPickerSections, retainedTeamModelUnavailableReason } from "@/components/sessions/modelPicker/buildTeamCredentialModelPickerSections";
import { MachineRowMark } from '@/components/sessions/new/components/machineSelection/MachineSelectionRowAccessory';
import { useManagedMachineInventory } from '@/components/settings/machines/managed/useManagedMachineInventory';
import { buildExistingSessionModeActionInput, buildExistingSessionConfigOptionActionInput, buildExistingSessionModelActionInput } from '@happier-dev/protocol/sessions/authoring/existingSessionActionInputs';
import { isSessionModelRefSourceBound, projectSessionModelSelectionV2ToV1, type PersonalSessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import type { QualifiedConnectedAccountPurposeBindingV1 } from '@happier-dev/protocol/connect/connectedAccountPurposeBindings';
import type { SessionRunnerRuntimeRefreshActionInputV1 } from '@happier-dev/protocol/sessions/control/sessionRunnerRestartV2';
import { readProjectedConnectedAccountRoute } from '@/providers/session/resolveSessionRoutePresentation';
import { readSessionConnectedAccountRouteBindings } from '@/providers/session/readSessionConnectedAccountRouteBindings';
import { followSignal } from '@/components/ui/presentation/PluginSurfaceFocusEligibility';
import type { SessionSurfacePresenceSignal } from '@/components/sessions/shell/sessionSurfacePresence';
import { resolveSessionContinuationDaemonGeneration } from '@/components/sessions/agentPicker/resolveSessionAgentContinuationEligibility';
import { providerDeclarationContext, readAccountProviderDeclaration } from '@/providers/catalog/accountProviderDeclarations';
import { openExternalUrlWithFeedback } from '@/hooks/ui/useOpenExternalUrl';
import type { PromptPickerOpenRequest } from '@/components/sessions/agentInput/commandMenu/promptPickerActionPort';
import type { CliAuthStatusData } from "@/sync/api/capabilities/capabilitiesProtocol";
import { createStoredReadSchema } from "@happier-dev/protocol/json/storedReadSchema";
import { resolveEffectiveApiTokenPermissionModeV1 } from "@happier-dev/protocol/auth/apiTokenGrant";
import { createScmDiffSummaryResultOperations } from "@/sync/ops/scmDiffSummary/results";
import { applySavedScmDiffSummaryResult, getScmDiffSummaryState } from "@/sync/ops/scmDiffSummary/generate";
import { isEmbedWindowContext } from "@/embed/isEmbedWindowContext";
import { SessionModelDiscoveryDetail, type SessionModelDiscoveryContext } from "@/components/sessions/modelPicker/SessionModelDiscoveryDetail";
import { getActiveServerAccountScope, selectActiveServerAccountScopeForServer } from "@/sync/domains/scope/activeServerAccountScope";
import { createWorkflowInvocationRoute, createWorkflowRunRoute } from "@/sync/domains/workflows/workflowRunRoute";
import { readCurrentPromptLibraryCatalogValue } from "@/sync/engine/settings/promptLibraryCatalogEngine";
import { areServerAccountScopesEqual } from "@/sync/domains/scope/serverAccountScope";
import { mergeOptionPickerProbes } from "@/components/sessions/pickers/mergeOptionPickerProbes";
import { buildSessionModelDiscoveryContext } from "@/sync/ops/sessionModelDiscovery";
import type { SessionModelOptionsContext } from "@/sync/domains/models/modelOptions";
import { PendingNavigationPill } from "@/components/sessions/pendingNavigation/PendingNavigationPill";
import { PendingNavigationSettledNotice } from "@/components/sessions/pendingNavigation/PendingNavigationSettledNotice";
import { normalizeSessionAddress, type SessionAddress } from "@/sync/domains/session/sessionAddress";
import { resolveWorkspaceTargetForSession } from "@/sync/domains/session/resolveWorkspaceTargetForSession";
import type { AgentInputSendOptions } from "@/components/sessions/agentInput";
import type { ExpressionAttachmentHandler } from "@/components/expressions/ExpressionComposerControl";
import { buildSessionPermissionChoiceActionAnswer, getSessionPermissionChoiceKind, resolveSessionPermissionChoices, selectSessionPermissionChoiceForDecision } from '@/sync/ops/sessionPermissionChoices';
import { resolveSessionPermissionBehavior } from '@/sync/ops/sessionPermissionAnswers';
import { isPermissionAnswerUnconfirmed, markPermissionAnswerUnconfirmed, permissionAnswerRequestKey, readPermissionActionDisposition } from '@/components/tools/shell/permissions/permissionActionFailure';
import { formatPermissionRequestDisplayHeadline, resolveRequestToolLabel } from '@/components/tools/shell/permissions/presentation/permissionRequestDisplaySummary';
import { markTranscriptPromptAnswered } from '@/components/tools/shell/permissions/usePendingPromptPrimaryFocus';
import { NO_PERMISSION_COMPOSER, NO_PERMISSION_REDIRECT_TARGETS, type PermissionComposerPlacement, type PermissionRedirectTarget } from './sessionPermissionComposer';
import { resolveSessionComposerSendActions } from '@/sync/domains/session/control/submitMode';
import { resendNewSessionFirstTurn } from '@/components/sessions/pending/resendNewSessionFirstTurn';
import { readWaitingMessagesForNewSession } from '@/components/sessions/pending/waitingMessagesForNewSession';
import { canDeliverHeldInputByResume, canUseDirectPendingDeliveryActions, findUneditedFirstTurn, isLaunchOwnedPendingMessage, isPendingMessageBlockedUntilRestart, isUnacknowledgedLocalPendingMessage, offersPendingDeliverAndResume, pendingDeliveryWaitsForOwnerInEmbed, readQueuedInputDeliverable, resolvePendingMessageContentPresentation } from '@/components/sessions/pending/pendingMessageVisualState';
import { isPendingMessageInDelivery } from '@/sync/domains/pending/pendingTranscriptProjection';
import { sendPendingMessageWithIntent } from '@/components/sessions/pending/pendingMessageSendActions';
import { useComposerTextStore, type ComposerTextSource } from "@/components/sessions/agentInput/composerTextStore";
import { SessionComposerAgentInput } from "@/components/sessions/composer/SessionComposerAgentInput";
import { readSessionBotFaceFacts } from '@/components/sessions/bots/face/sessionBotFaceFacts';
import { useOpenSessionAgents } from '@/components/sessions/agents/navigation/useOpenSessionAgents';
import { sessionDisplayActions } from '@/sync/ops/sessions/sessionDisplayActions';
import { hasSessionAgentInputAccess, isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { canStartSession, nextMessageStartsSession } from '@/sync/domains/session/control/sessionStartAccess';
import { useProjectDashboardOwner } from '@/components/projects/overview/useProjectDashboardOwner';
import { sessionDisplayTitle } from '@/utils/sessions/sessionDisplayTitle';
import { SessionInstrumentStrip, type SessionInstrumentStripQuota } from "@/components/sessions/agentInput/instrumentStrip";
import type { AgentInputExtraActionChip, AgentInputStatusBadge, AgentInputStatusBadgeLabelSegment } from "@/components/sessions/agentInput/agentInputContracts";
import { projectAgentInputAttachmentRowItems } from "@/components/sessions/agentInput/agentInputContracts";
import { AttachmentFilePicker } from "@/components/sessions/attachments/AttachmentFilePicker";
import { readSessionImageInputAvailability } from '@/sync/domains/session/media/sessionImageInputAvailability';
import type { AttachmentDraft } from "@/components/sessions/attachments/attachmentDraftModel";
import { openAttachmentFilePickerFiles, openAttachmentFilePickerImages, takeAttachmentPhoto } from "@/components/sessions/attachments/attachmentFilePickerActions";
import { useSessionAgentInputExtraActionChips } from "@/components/sessions/agentInput/sessionActions/useSessionAgentInputExtraActionChips";
import { useSessionWorkflowRunChip } from "@/components/sessions/agents/launch/useSessionWorkflowRunChip";
import { useSessionAccessComposerChip } from "@/components/sessions/access/useSessionAccessComposerChip";
import { openPluginContributedAction, openPluginContributedActionSessionReference } from "@/components/plugins/actions/openPluginContributedAction";
import { describeSessionLastTurnFailure } from '@/components/sessions/presentation/sessionRuntimeIssuePresentation';
import { type PluginContributedActionController, type PluginContributedActionDescriptor, type PluginContributedActionOpenOutcome } from "@/components/plugins/actions/pluginContributedActionController";
import { useSessionConnectedServicesAuthSwitch } from "@/components/sessions/agentInput/hooks/useSessionConnectedServicesAuthSwitch";
import { useExistingSessionCapabilitiesChip } from "@/components/sessions/capabilities/useSessionCapabilitiesChip";
import { executeSessionLifecycleAction } from "@/components/sessions/actions/sessionActionExecution";
import { createSessionActionTarget } from '@/components/sessions/actions/sessionActionContext';
import { listVisibleSessionActionIds } from '@/components/sessions/actions/sessionActionAvailability';
import { SESSION_ACTION_STOP_ID } from '@/components/sessions/actions/sessionActionIds';
import { stopSessionAndRunAction, type SessionStopRetryPresentation } from '@/components/sessions/sessionStopArchiveFlow';
import type { CurrentUiContextCommandInvocation } from "@/components/appShell/currentUiContext/CurrentUiContextCommands";
import { type SessionConnectedServiceAuthSwitchResult, readSessionConnectedServiceAuthSwitchActionResult } from "@/sync/ops/connectedServices/sessionAuthSwitch";
import { ACTION_OPTIONS_RESOLVE_ACTION_ID_V1, SESSION_CONFIG_OPTION_SET_ACTION_ID_V1, SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1, SESSION_TURN_CANCEL_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { getActionSpec, type PublicActionInputById, type PublicActionResultById } from '@happier-dev/protocol/actions/actionSpecs';
import { resolveActionSurfaceAvailability } from '@happier-dev/protocol/actions/actionSurfaceAvailability';
import { CONNECTED_SERVICES_QUOTA_RESET_ACTION_ID_V1 } from '@happier-dev/protocol/connect/configurationActionIdsV1';
import { readSessionQuotaResetOffer, type SessionQuotaResetOffer } from '@/sync/domains/connectedServices/connectedServiceQuotaResetOffers';
import { callWorkflowAction } from '@/sync/domains/workflows/callWorkflowAction';
import { SessionConnectedServiceAuthSwitchRoutingSchema } from '@happier-dev/protocol/connect/sessionConnectedServiceAuthSwitch';
import { resolveResumeFailurePresentation, resumeFailureNeedsOwner } from "@/sync/domains/session/resume/resolveResumeFailurePresentation";
import { presentTeamSignInRequired } from '@/components/teams/entry/teamSignInRequirement';
import { presentSessionCredentialReconnectFailure } from "@/sync/ops/actions/sessionSpawnFailurePresentation";
import { buildPluginDetailRoute, storeMachineRouteParams } from "@/components/settings/plugins/model/pluginsSurfaceRoutes";
import { dispatchProviderRecoveryAction } from "@/providers/connection/recovery";
import { readMachineAdministrationTargetRouteParams } from "@/sync/domains/machines/administration/targetSelection";
import { resolvePortableServerIdentityForRoutingId } from "@/sync/domains/server/resolvePortableServerIdentityForRoutingId";
import { alertActionFailure, showActionFailureDetails } from "@/utils/errors/alertActionFailure";
import { readSessionAutoResumeRefusalV1 } from "@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1";
import {
    alertComposerActionResultFailure,
    alertComposerError,
    isComposerHomeUnreachable,
    alertComposerRunnerRestartFailure,
    alertComposerRuntimeStatusUnavailable,
    alertComposerTurnStopFailure,
    type ComposerSessionMachine,
} from "./alertComposerFailure";
import { readRpcErrorCode, RPC_ERROR_CODES } from "@happier-dev/protocol/rpcErrors";
import { isAbortError } from "@/sync/http/abortError";
import { deriveSessionIntentionalRestartSignals, resolveSessionIntentionalRestartRecoveryEvidenceAtMs, type SessionIntentionalRestartSignal } from "@/components/sessions/agentInput/hooks/sessionIntentionalRestartSignal";
import { useSessionIntentionalRestartSourceEvents } from "@/components/sessions/transcript/source/appSessionTranscriptSource";
import { SESSION_COMPOSER_SUGGESTION_KINDS, type ComposerReferenceSearchHost } from "@/components/autocomplete/composerSuggestionKinds";
import { useSessionComposerSuggestions } from "@/components/sessions/agentInput/useSessionComposerSuggestions";
import { resolveReviewCommentDraftAnchorsForPrompt } from "@/components/sessions/reviews/comments/resolveReviewCommentDraftAnchorsForPrompt";
import { CurrentSessionPresentationSurface } from "@/components/sessions/presentation/CurrentSessionPresentationSurface";
import { useComposerScopePluginPresentation } from "@/components/sessions/presentation/useComposerScopePluginPresentation";
import { mergeAbortSignals } from "@/utils/runtime/abortSignals";
import { useComposerPresentationInputEffects } from "@/components/sessions/presentation/useComposerPresentationInputEffects";
import { presentSessionTeamCredentialDenial } from "@/components/sessions/presentation/sessionTeamCredentialDenialPresentation";
import { SESSION_MODEL_PICKER_CHIP_KEY } from "@/components/sessions/presentation/useSessionModelPickerEntry";
import { applyComposerPresentationTransaction, flushPendingRegisteredSessionComposerActionChip, flushPendingRegisteredSessionComposerFocus, notifyComposerPresentationTargetChanged, notifySessionComposerModelFavoritesChanged, notifySessionComposerPresentationTargetChanged, readComposerPresentationSnapshot, readReleasedComposerStagedMediaHandles, readSessionComposerPresentationTargetAtAddress, registerClosedSessionComposer, registerComposerPresentationTarget, registerSessionComposerPresentationTarget, releaseComposerStagedMedia, useStableComposerPresentationTarget, type ComposerPresentationDocumentMutation, type SessionComposerModelFavorite } from "@/components/sessions/presentation/sessionComposerPresentationTargets";
import { COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1, composerRefV1Key } from "@happier-dev/protocol/plugins/ui/composerRef";
import { PluginContextualResourceStoreProvider } from "@/components/plugins/surfaces/PluginContextualResourceStoreProvider";
import { projectComposerAttachmentRowItems } from "@/components/sessions/composer/composerAttachmentProjection";
import { createExistingSessionComposerDocumentOwner } from "@/components/sessions/composer/existingSessionComposerDocumentOwner";
import { insertComposerAttachmentReferences, removeMountedComposerAttachmentReferences } from '@/components/sessions/presentation/sessionComposerPresentationTargets';
import { createPendingMessageComposerDocumentOwner, withdrawPendingMessageToComposerWithActionApproval } from "@/components/sessions/composer/pendingMessageComposerDocumentOwner";
import { executePendingMessageEditWithActionApproval } from "@/components/sessions/composer/pendingMessageEditAction";
import { useActionApprovalContinuation } from "@/components/approvals/useActionApprovalContinuation";
import type { ComposerDraftFieldCurrentness, MutableComposerDocumentOwner } from "@/components/sessions/composer/composerDocumentOwner";
import { createEphemeralComposerDocumentOwner, sameComposerAttachmentViews } from "@/components/sessions/composer/composerDocumentOwner";
import { projectComposerDocumentSnapshot } from "@/components/sessions/composer/composerSnapshotProjection";
import { composerAttachmentDraftToView, composerAttachmentViewToDraft, composerReferencesFromStructuredMentions, composerStructuredMentionsFromReferences, resolveCurrentComposerAttachmentCatalogEntry } from "@/components/sessions/composer/composerScopeAdapters";
import { prepareComposerSubmissionSnapshot, submitComposerSnapshot, type ComposerSubmissionAdmissionHandoff, type ComposerSubmissionAdmissionOutcome, type ComposerSubmissionResult, type ComposerSubmissionSnapshot } from "@/components/sessions/composer/composerSubmissionCoordinator";
import type { PendingMessageEditRequest } from "@/components/sessions/pending/PendingMessagesTranscriptBlock";
import { useDraft } from "@/hooks/session/useDraft";
import { SessionDraftConflictResolution, useSessionDraftConflictComposerBanner } from "@/components/sessions/drafts/SessionDraftConflictResolution";
import { PromptLinkComposerBanner, SessionPromptLinkOfferContext, usePromptLinkComposerBanner } from '@/components/sessions/composerBanners/PromptLinkComposerBanner';
import { buildSessionDraftSyncStatusBadge, selectSessionDraftSyncBadgeStatus } from "@/components/sessions/drafts/sessionDraftStatusPresentation";
import { captureComposerTransientInputStateForOutboundHandoff, clearComposerAfterOutboundHandoff, restoreComposerAfterFailedOutboundHandoff } from "@/hooks/session/sessionComposerSendCoordinator";
import { useSessionAgentInputComposerPersistence } from "@/hooks/session/useSessionAgentInputComposerPersistence";
import { useSessionGuardDraftActivity } from "@/hooks/session/useSessionGuardDraftActivity";
import { useFeatureEnabled } from "@/hooks/server/useFeatureEnabled";
import { useHomeTeamCredentialModelCatalog } from "@/hooks/teams/useHomeTeamCredentialModelCatalog";
import { teamCredentialDetailPath } from "@/components/settings/teams/teamsRoutes";
import type { TeamCredentialProviderModelSelectionV1 } from "@happier-dev/protocol/teams";
import { useFeatureDecision } from "@/hooks/server/useFeatureDecision";
import { useMaterializedTemporaryComputerSessionRecovery } from "@/components/sessions/shell/useMaterializedTemporaryComputerSessionRecovery";
import { useMachineAgent } from "@/agents/machineAgents/useMachineAgents";
import { useEventCallback } from "@/hooks/ui/useEventCallback";
import { createDeferredOnce } from '@/modal/async/createDeferredOnce';
import { Modal } from "@/modal";
import { useSessionModelUnarm } from "@/providers/session/useSessionModelUnarm";
import { resolveActionExecutionErrorMessage, resolveActionExecutionFailureMessage } from "@/sync/ops/actions/resolveActionExecutionFailureMessage";
import { admitTeamCredentialSelection } from "@/components/sessions/teamCredentials/teamCredentialSelection";
import { resourceHasAvailableTeamCredentialProviderModel } from "@/components/sessions/teamCredentials/teamCredentialProviderModelCurrentness";
import { useScmSessionAutoRefresh } from "@/scm/refresh/useScmSessionAutoRefresh";
import { storage, useStorage, useLocalSetting, useMachine, useServerScopedMachine, useSetting, useSocketStatus, useWorkspaceReviewCommentsDrafts } from "@/sync/domains/state/storage";
import { useSettingsValues } from "@/sync/store/settingsReadHooks";
import { PROVIDER_REASONING_EFFORT_OPTION_ID } from "@happier-dev/protocol/providers/catalog/reasoningEffort";
import { readServerAccountScopeOwnerLifetime, serverAccountScopeKeySuffix } from "@/sync/domains/scope/serverAccountScope";
import type { SubmitSessionUserMessageResult } from '@/sync/domains/session/input/types';
import { readMessageDisplayText } from "@happier-dev/session-core/messages";
import { observeSentMessageAtHome, returnUnarrivedSend, selectCanonicalOutboundHandoffForLocalId, settleSentMessageRow, showSentMessage, useAbandonedSends, type SentMessageAddress } from "@/components/sessions/composer/sentMessageCustody";
import { useWorkspaceScopeForSession } from "@/sync/domains/session/resolveWorkspaceScopeForSession";
import { resolveSessionResumeEligibility } from "@/agents/runtime/resumeCapabilities";
import { resolveConnectedServiceProfileActionRoute } from "@/sync/domains/connectedServices/resolveConnectedServiceProfileActionRoute";
import { getConnectedServiceRegistrySnapshot } from "@/sync/domains/connectedServices/connectedServiceRegistry";
import { getAgentCore, isBundledAgentId, resolveAgentIdFromFlavor } from "@/agents/catalog/catalog";
import { formatAgentLikeIdForDisplay } from "@/agents/catalog/formatAgentLikeIdForDisplay";
import { getResolvedBackendCatalogEntries } from "@/agents/backendCatalog/getResolvedBackendCatalogEntries";
import { useAcpCatalogForServer } from "@/sync/store/useAcpCatalog";
import { readBackendTargetKeyV2, resolveBackendTargetKeyV2 } from "@/agents/backendCatalog/backendTargetKeyV2";
import { buildRolesRailPickerOption } from "@/components/roles/rail/buildRolesRailPickerOption";
import { useSessionRolesRailParams } from "@/components/roles/session/sessionRole";
import { useDaemonMergedProjectionInputs } from "@/agents/backendCatalog/useDaemonMergedProjectionInputs";
import { COMPOSER_HOST_PROJECTION_SECTIONS } from '@/sync/domains/plugins/ui/projectionSections';
import { readAgentSessionCompactionAvailability, readAgentSessionUsageLimitRecoveryOperations, readCurrentProjectedAgentCapabilities, supportsAgentLifecycleCapability } from "@/agents/backendCatalog/currentAgentCapabilities";
import { deriveLinkFromHostedMetadata, parsePermissionIntentAlias, readExternalSessionOperationState, resolveAgentIdFromSessionMetadata } from "@happier-dev/agents";
import { useInSessionAgentPickerControls } from "@/components/sessions/agentPicker/useInSessionAgentPickerControls";
import { isAskHappierStatusOfferState } from "@/components/sessions/bots/askHappierEntry";
import { useAskHappierOpener } from "@/components/sessions/bots/useAskHappierOffer";
import { useResumeCapabilityOptions } from "@/agents/hooks/useResumeCapabilityOptions";
import { Session } from "@/sync/domains/state/storageTypes";
import { type Metadata } from "@happier-dev/session-core/state";
import { sessionUsesCloudRuntime } from '@happier-dev/protocol/sessions/metadata/runtime-descriptor-compat';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from "@/sync/domains/session/readSessionOwnerMetadataView";
import { registerSessionPendingMessageEdit } from "@/sync/domains/session/humanPresence/sessionHumanPresenceRuntime";
import { usePendingMessageEditDrainHold } from "./usePendingMessageEditDrainHold";
import { getSessionStorageKind } from "@/sync/domains/session/sessionStorageKind";
import { readSessionPresentationAgentId } from "@/sync/domains/session/presentation/readSessionPresentationAgentId";
import { sync } from "@/sync/sync";
import { filterReviewCommentDraftsIncludedInPrompt } from "@/sync/domains/input/reviewComments/reviewCommentPrompt";
import { buildReviewCommentsOutboundMessage } from "@/sync/domains/input/reviewComments/buildReviewCommentsOutboundMessage";
import { buildReviewCommentsV1MetaPayload } from "@happier-dev/protocol/messages/structured/reviewCommentsInput";
import { parseReviewCommentsV1 } from "@/sync/domains/input/reviewComments/reviewCommentMeta";
import { useOpenExecutionRunLauncherDraft } from '@/components/sessions/runs/launcher/useOpenExecutionRunLauncherDraft';
import { canInvokePromptTemplate, resolveSessionComposerSend } from "@/sync/domains/input/slashCommands/resolveSessionComposerSend";
import { expandPromptTemplateInvocation } from "@/sync/domains/input/slashCommands/expandPromptTemplateInvocation";
import { resolvePromptInvocationComposerSendAction } from "@/sync/domains/input/slashCommands/promptInvocationBehavior";
import type { SessionArmedAgentContinuationSubmission, SessionDraftValueFieldId } from "@/sync/domains/input/draftValues/sessionDraftValueTypes";
import { SESSION_DRAFT_VALUE_SCHEMAS } from "@/sync/domains/input/draftValues/sessionDraftValueTypes";
import { readExecutionRunRequestedAction } from "@/sync/domains/input/participants/executionRunRequestedAction";
import { captureSessionDraftCurrentness, getOrCreateSessionMessagingDraftMutationAttempt, readSessionMessagingDraftMutationAttempt, clearSessionMessagingDraftMutationAttempt, saveSessionDraftsForSend, clearSessionDraftCurrentnessLocal, flushSessionDraft, getSessionDraftSnapshot, readSessionDiscussionSelectionSourceFromDraft, readSessionNextPromptPermissionModeFromDraft, subscribeSessionDraft, writeExistingSessionDraft, type SessionDraftCurrentness } from "@/sync/ops/sessionDrafts/sessionDraftRepository";
import { applyPermissionModeSelection } from "@/sync/domains/permissions/permissionModeApply";
import { t, tLoose } from "@/text";
import { translateUsageLimitRecoveryPresentationKey } from "@/components/sessions/usageLimitRecovery/translateUsageLimitRecoveryPresentationKey";
import { isSessionMachineMissing, useSessionMachineAccessRemoved, useSessionMachineListing } from "@/components/sessions/access/sessionMachineAccessRemoved";
import { isMachineStartedByWaitingInput } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import { trackMessageSent } from "@/track";
import { randomUUID } from "@/platform/randomUUID";
import { shouldShowAbortButtonForSessionState, useSessionStatus } from "@/utils/sessions/sessionUtils";
import { useSessionTranscriptSource } from "@/components/sessions/transcript/source/SessionTranscriptSourceContext";
import { isContextCompactionRunning } from "@/components/sessions/transcript/events/contextCompactionLifecycleProjection";
import { isComposerTrayQuestion } from '@/components/tools/renderers/workflow/askUserQuestionCardState';
import { fireAndForget } from "@/utils/system/fireAndForget";
import type { ModelMode, PermissionMode } from "@/sync/domains/permissions/permissionTypes";
import { getPermissionModeOverrideForSpawn } from "@/sync/domains/permissions/permissionModeOverride";
import { useSessionRecipientState } from "@/components/sessions/agentInput/routing/useSessionRecipientState";
import { resolveParticipantRoutedSend } from "@/sync/domains/input/participants/resolveParticipantRoutedSend";
import { useSessionAgentInputRoutingControls } from "@/components/sessions/agentInput/routing/useSessionAgentInputRoutingControls";
import type { BrowserContextState } from "@/sync/domains/browser/context";
import { hasBrowserContextComposerAttachments, mergeBrowserContextMessageMetaOverrides } from "@/sync/domains/session/input/browserContext";
import { type SessionBrowserContextRuntime } from "@/components/sessions/browser/sessionBrowserContextRuntime";
import { tryBuildWorkspaceCacheKey } from "@/sync/domains/workspaces/workspaceScope";
import { nowServerMs } from "@/sync/runtime/time";
import { decidePendingMessageComposerRotation, derivePendingMessageComposerSuccessorEditState, hasContentOutsideComposer, hydratePendingMessageComposerAttachmentDrafts, readPendingMessageComposerSemanticDraftFieldsToRestore, type PendingMessageComposerEditState, type PendingMessageComposerExposedSuccessor, type PendingMessageComposerSemanticDraftSnapshot as ComposerSemanticDraftSnapshot } from "@/components/sessions/shell/pendingMessageComposerEditSnapshot";
import { resolveHappierReplayConfig } from "@/sync/domains/session/resume/happierReplayPrompt";
import { openNewSessionSourceContextNavigation } from "@/components/sessions/new/navigation/newSessionSourceContextNavigation";
import { buildLiveSessionAuthoringContext } from "@/components/sessions/authoring/context/buildLiveSessionAuthoringContext";
import { resolveSessionComposerStateFromAuthoringContext } from "@/components/sessions/authoring/context/resolveSessionComposerStateFromAuthoringContext";
import { buildArmedAgentContinuationTransitionInput, continueSessionWithArmedAgent, prepareArmedAgentContinuation, reconcileArmedAgentContinuationDisposition, type ArmedAgentContinuationCanonicalFacts, type ArmedAgentContinuationInputCustody, type ArmedAgentContinuationLabels, type ArmedAgentContinuationNotice } from "@/sync/domains/session/input/continueSessionWithArmedAgent";
import { resolveSessionComposerSendDestination, type SessionComposerSendDestination, type SessionComposerSendRoute } from "@/sync/domains/session/input/resolveSessionComposerSendDestination";
import { submitAppSessionComposerMessage } from "@/components/sessions/transcript/source/appSessionTranscriptActions";
import { isWaitingForPersonRefusal } from "@/sync/ops/actions/submitSessionMessage";
import { requireActionSuccess } from "@/sync/ops/actions/frontDoorRuntimeActionExecutor";
import { HappyError } from "@/utils/errors/errors";
import { getErrorMessage } from "@/utils/errors/getErrorMessage";
import { readGoalOperationResult } from "@/sync/ops/sessionGoalOperationResult";
import { resolveNonSteerableSendPlan, type NonSteerableSendPlan } from "@/components/sessions/agentInput/nonSteerableSendPreflight";
import { createSyncBackedSubmitPort } from "@/sync/domains/session/input/syncBackedSubmitPort";
import { normalizeUsageLimitRecoverySettings } from "@/sync/domains/settings/usageLimitRecoverySettings";
import { SESSION_PROVIDER_LIMITS_SETTINGS } from "@/components/settings/session/sessionProviderLimitsSettings";
import { useMountedActionExecution } from "@/components/approvals/useMountedActionExecution";
import { isSessionLocallyAttached } from "@/sync/domains/session/control/sessionLocalControl";
import { resolveSessionNativeGoalOwner } from "@/sync/domains/session/control/sessionGoalExecutionCapabilities";
import { computeSessionModelConfigOptionControls, getModelOptionsForSession, isModelSelectableForSession, readSessionOptionValues, resolveCanonicalNativeModelSelectionRef, resolveSessionModelLabel } from "@/sync/domains/models/modelOptions";
import { isArmedModelOnlySessionChange } from "@/providers/session/resolveSessionRoutePresentation";
import { readArmedRouteContinuationLabel } from "@/components/sessions/agentInput/components/agentContinuationSubmitPresentation";
import { resolveSessionModelSelectionDisposition } from "@/sync/domains/models/resolveSessionModelSelectionDisposition";
import { useDestinationRouter } from "@/components/appShell/workspace/DestinationInstanceHost";
import { admitInternalRouteHref } from "@/utils/path/routeUtils";
import * as React from "react";
import { SessionBotFace } from "@/components/sessions/bots/face/SessionBotFace";
import { useSessionFilePaneNavigation } from "@/components/sessions/panes/useSessionFileDetailsOpener";
import { Platform, View } from "react-native";
import { SessionSupporterAsk, touchSessionSupporterAsk } from "@/components/sessions/shell/view/SessionSupporterAsk";
import { StoppedSessionStartIntent } from "@/components/sessions/composer/StoppedSessionStartIntent";
import { SessionComposerCardStack, SessionComposerColumn } from "@/components/sessions/composer/SessionComposerColumn";
import { useUnistyles } from "react-native-unistyles";
import { shouldRequestRemoteControlAfterPendingEnqueue } from "@/sync/domains/session/control/localControlSwitch";
import { readControlSwitchUiTimeoutMsFromEnv } from "@/sync/domains/session/control/controlSwitchUiTimeout";
import { getActiveServerSnapshot } from "@/sync/domains/server/serverRuntime";
import { resolveVoiceSessionComposerRouting } from "@/voice/binding/voiceSessionComposerRouting";
import { submitVoiceComposerText } from "@/voice/binding/submitVoiceComposerText";
import { createDefaultActionExecutor } from "@/sync/ops/actions/defaultActionExecutor";
import { openSessionAuthoringAction } from '@/sync/ops/actions/sessionAuthoringActions';
import { createFrontDoorActionExecute } from "@/sync/ops/actions/frontDoorRuntimeActionExecutor";
import { ActionApprovalRequestCreatedResultSchema, isActionOutcomeUnknownErrorCodeV1 } from "@happier-dev/protocol/actions/actionExecutionResult";
import { PendingResetStartSetResultV1Schema } from "@happier-dev/protocol/sessions/pending/pendingRequestedActionV1";
import { usageResetStartFailureMessage } from "@/components/settings/usage/widgets/plans/usageResetStartFailure";
import { executeSessionComposerResolution } from "@/sync/domains/input/slashCommands/executeSessionComposerResolution";
import { SESSION_WORK_STATE_STATUS_BADGE_KEY } from "@/components/sessions/workState/sessionWorkStatePresentation";
import { resolveSessionActivityStatusBadgePresentation, shouldRetainSessionActivityStatusBadge, summarizeSessionManagedWorkflowRuns } from "@/components/sessions/workState/sessionActivityPresentation";
import { EMPTY_SESSION_WORKFLOW_ACTIVITY, IDLE_SESSION_MANAGED_WORKFLOW_RUNS, useSessionWorkSources } from "@/components/sessions/work/sessionWorkSources";
import { groupWorkByState, type WorkItem } from "@/components/sessions/work/workProjection";

const NO_WORK_WORKERS: Readonly<{ needsYou: readonly WorkItem[]; running: readonly WorkItem[] }> = Object.freeze({
    needsYou: Object.freeze([]) as readonly WorkItem[],
    running: Object.freeze([]) as readonly WorkItem[],
});

import { describeWorkPaneLine } from "@/components/sessions/work/workPaneLine";
import { joinHappierFacts } from "@happier-dev/plugin-ui/presentation";
import { canManageMachine } from '@/sync/domains/machines/canManageMachine';
import { STALE_SESSION_RUNNER_STATUS_BADGE_KEY, buildStaleSessionRunnerNoticePresentation, type StaleSessionRunnerOperationStatus } from "@/components/sessions/sessionRunner/staleSessionRunnerNoticePresentation";
import { readStaleSessionRunnerRuntimeState } from "@/sync/domains/sessionRunnerRuntime/sessionRunnerRuntimeStatus";
import type { SessionRunnerRuntimeStatusSnapshot } from "@/sync/domains/sessionRunnerRuntime/sessionRunnerRuntimeStatusRetention";
import { RestartSessionRunnerResultV1Schema } from '@happier-dev/protocol/sessions/control/sessionRunnerRestartV1';
import { readSessionWorkStateFromMetadata } from "@/sync/domains/session/workState/readSessionWorkState";
import { SessionWorkStatePopover } from "@/components/sessions/workState/SessionWorkStatePopover";
import type { SessionWorkStateGoalSetRequest, SessionWorkStateOperationResult } from "@/components/sessions/workState/SessionWorkStateContent";
import { isSessionGoalEditingAvailable } from "@/components/sessions/workState/sessionGoalEditingAvailability";
import { createGoalActionChip } from "@/components/sessions/agentInput/definitions/createGoalActionChip";
import { resolveSessionActionDefaultBackend, resolveSessionActionDefaultTarget, resolveSessionActionDefaultTargetKey } from "@/sync/domains/session/resolveSessionActionDefaultBackend";
import { resolveSessionActionDefaultBackendTitle } from "@/sync/domains/session/resolveSessionActionDefaultBackendTitle";
import type { OpenApprovalAttentionArtifactForSession } from "@/sync/domains/artifacts/approvalArtifacts";
import { resolveServerIdForSessionIdFromLocalCache } from "@/sync/runtime/orchestration/serverScopedRpc/resolveServerIdForSessionIdFromLocalCache";
import { narrowSessionModelPickerToAllowedModels, readEffectiveAllowedModelRef, narrowEmbeddedComposerInputLock, resolveEmbeddedComposerControls, type SessionViewEmbeddedPresentation } from "@/components/sessions/shell/embedded/embeddedSessionPresentation";
import { areServerProfileIdentifiersEquivalent, getServerProfileById } from "@/sync/domains/server/serverProfiles";
import { useAttachmentsUploadConfig } from "@/components/sessions/attachments/useAttachmentsUploadConfig";
import { useAttachmentDraftManager } from "@/components/sessions/attachments/useAttachmentDraftManager";
import { SessionDraftAdmissionContext } from "@/components/sessions/drafts/sessionDraftAdmission";
import { sendableAttachmentDrafts } from "@/components/sessions/attachments/attachmentDraftModel";
import { clearSessionAttachmentDrafts, readSessionAttachmentDrafts, resolveSessionAttachmentDraftScope, sessionAttachmentDraftKey, type SessionAttachmentDraftScope, writeSessionAttachmentDrafts } from "@/components/sessions/attachments/sessionAttachmentDraftStore";
import { buildAttachmentUploadWaitingBadge } from '@/components/sessions/attachments/attachmentUploadWaitingBadge';
import {
    AttachmentUploadCancelled,
    buildSessionAttachmentIngressMeta,
    recoverRejectedAttachmentDrafts,
    uploadAttachmentDraftsToSession,
    type IssuedUploadedAttachment,
} from "@/components/sessions/attachments/uploadAttachmentDraftsToSession";
import { describeUploadFailure } from '@/components/transfers/describeUploadFailure';
import { classifyTransferFailure } from '@/sync/domains/transfers/runtime/transferRuntime';
import { MACHINE_RPC_TIMEOUT_ERROR_CODE } from '@/sync/runtime/orchestration/serverScopedRpc/machineRpcTimeoutError';
import { captureSessionMessageAttachmentDrafts } from "@/components/sessions/attachments/uploadSessionMessageAttachmentDrafts";
import { createSessionDraftMessageExecute, submitSessionDraft } from './submitSessionDraft';
import type { ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { describeAttachmentUploadSource } from "@/components/sessions/attachments/uploadAttachmentDraftsToSession";
import { formatAttachmentSelectionSummary } from "@happier-dev/protocol/messages/structured/sessionAttachmentsInputV1";
import { buildScopedSessionRouteHref } from "@/hooks/session/sessionRouteServerScope";
import { useSessionResumeRequestListener } from "@/components/sessions/model/sessionResumeRequests";
import { useExternalSessionTakeover } from "@/components/sessions/model/useExternalSessionTakeover";
import { suggestExternalSessionTakeoverDirectory } from "@/components/sessions/external/takeover/suggestExternalSessionTakeoverDirectory";
import { useExternalSessionRuntime } from "@/components/sessions/model/useExternalSessionRuntime";
import { useEnabledAgentIds } from "@/agents/hooks/useEnabledAgentIds";
import { resolveAgentUiBehavior, resolveSessionGoalActionCapabilityProfile, supportsEditableSessionGoals } from "@/agents/registry/registryUiBehavior";
import { readCloudCredential } from '@/agents/registry/agentCloudDeclarationPresentation';
import { HomeCloudConsentNotice } from '@/components/sessions/new/components/HomeCloudConsentNotice';
import { useHomeCloudConsent } from '@/components/settings/connectedServices/account/useHomeCloudConsent';
import { useQualifiedConnectedAccountTargetPresentations } from '@/hooks/server/connectedServices/useQualifiedConnectedAccountTargetPresentations';
import type { SessionParticipantTarget } from "@/sync/domains/session/participants/participantTargets";
import type { PendingMessage } from "@/sync/domains/state/storageTypes";
import { useManagedWakeRecovery } from "@/components/sessions/pending/useManagedWakeRecovery";
import type { SessionManagedRunPresentation } from "@/components/sessions/pending/ManagedRunTranscriptSurface";
import { useSessionManagedCreation } from '@/components/settings/machines/managed/useSessionManagedCreation';
import { useActionOperationStopControl } from '@/components/inbox/actionOperations/useActionOperationStopControl';
import { formatActiveStepElapsed } from '@/components/projects/deployments/DeploymentStepStrip';
import { submitPendingActivationRequest } from "@/components/sessions/pending/pendingActivationRequest";
import { useSessionPendingActivationPresentation } from "@/components/sessions/pending/useSessionPendingActivationPresentation";
import { pendingActivationLineCopy } from "@/components/sessions/pending/pendingActivationLineCopy";
import { findExchangeCheckInRoot, SessionExchangeCheckInBanner } from "@/components/sessions/pending/ExchangeCheckInBanner";
import type { SessionManagedWakePresentation } from "@/components/sessions/pending/useSessionManagedWakePresentation";
import { ManagedWakePopover, describeManagedWakeLabel } from "@/components/sessions/pending/ManagedWakePopover";
import { getMachineSentenceName, keepHyphenatedNameTogether } from "@/utils/sessions/machineDisplayNames";
import { describeMachinePresenceLine } from "@/utils/sessions/machinePresenceLine";
import { resolveHomeDisplayLabel } from "@/components/settings/server/homeDisplayName";
import { machineCollectionHref } from "@/components/settings/machines/collection/machineCollectionModel";
import { useWaitingMachine } from "@/components/settings/machines/managed/useWaitingMachine";
import { presentMachineAgentStartRefusal } from "@/components/machines/agents/presentMachineAgentStartRefusal";
import { resumeActionExecutionResult } from "@/components/approvals/actionApprovalContinuation";
import { buildApprovalHref } from "@/components/approvals/approvalNavigation";
import { useOpenManagedMachineStartApprovalId } from "@/hooks/inbox/useOpenManagedMachineStartApprovalId";
import type { ComposerStructuredInputMention } from "@/sync/domains/input/draftValues/sessionDraftValueTypes";
import type { StorageState } from "@/sync/store/types";
import type { StorageSubscriptionScope } from "@/sync/domains/state/storageSubscriptions";
import { readSessionWorkStatePrimaryItemV1 } from "@happier-dev/protocol/sessions/work/state/sessionWorkStatePrimary";
import { ConnectedServiceIdSchema, type ConnectedAccountServiceKey } from "@happier-dev/protocol/connect/connected-service-bindings";
import { buildQualifiedPluginContributionKey, parseQualifiedPluginContributionKey, type PluginContributionIdentityV1 } from "@happier-dev/protocol/plugins/contribution-identity";
import { NON_BYPASSING_SESSION_PERMISSION_MODES } from "@happier-dev/protocol/runtime/permissionIntentV1";
import { RawIngressStructuredInputV1Schema, hasRawStructuredInputSemanticContentV1 } from "@happier-dev/protocol/runtime/input/structuredInputV1";
import { SessionUpdatePostOutputV1Schema } from "@happier-dev/protocol/sessions/relations/workerUpdateV1";
import { captureSessionComposerMessageAttachments, readSessionComposerMessageIntent, readSessionComposerMessagingOutcome, submitSessionComposerMessagingAction } from "@/components/sessions/composer/sessionComposerMessaging";
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1 } from "@happier-dev/protocol/runtime/input/structuredInputV1";
import { sanitizeSessionUserMessageSendMeta } from "@happier-dev/protocol/sessions/userMessageRpc";
import type { ComposerAttachmentDraftV1, ComposerAttachmentInputV1 } from "@happier-dev/protocol/runtime/input/composerAttachmentV1";
import type { ComposerRefV1 } from "@happier-dev/protocol/plugins/ui/composerRef";
import type { ComposerSnapshotV1, ComposerTransactionResultV1 } from "@happier-dev/protocol/plugins/ui/composer";
import { SESSION_RUNNER_RUNTIME_METADATA_KEY } from "@happier-dev/protocol/sessions/control/sessionRunnerRuntimeV1";
import { isHiddenSystemSession } from '@happier-dev/protocol/sessions/metadata/systemSessionV1';
import { readSessionProviderBindingMetadataV1 } from "@happier-dev/protocol/providers/sessions/bindingMetadataV1";
import { SessionModelTransitionResultV1Schema, type SessionModelTransitionResultV1 } from "@happier-dev/protocol/sessions/control/modelTransitionV1";
import { sameStrictJsonValue, StrictJsonValueSchema } from "@happier-dev/protocol/json/strictJsonValue";
import { SESSION_MESSAGE_MODEL_SELECTION_V1_META_KEY, withSessionMessageModelSelectionV1, type ProviderBoundModelRef } from "@happier-dev/protocol/providers/model-selection";
import { useProviderSettings } from "@/providers/hooks/useProviderSettings";
import { useProviderBindingStatus } from "@/providers/hooks/useProviderBindingStatus";
import { presentSessionProviderBinding } from "@/providers/session/presentation";
import { useProviderModelProjection } from "@/providers/hooks/useProviderModelProjection";
import { ExistingSessionModelPicker } from "@/components/sessions/modelPicker/ExistingSessionModelPicker";
import { SessionModelRoutingHint } from '@/components/sessions/modelPicker/SessionModelRoutingHint';
import { readSessionConnectedServiceBindings } from '@/sync/domains/connectedServices/readSessionConnectedServiceBindings';
import { SessionModelNativeSourceLabelContext } from "@/components/sessions/modelPicker/SessionModelSourceBrowseHandoff";
import { hiddenModelVisibilityKeys, type SessionModelProjectionGroup } from "@/components/sessions/modelPicker/buildSessionModelPickerSections";
import { isTeamCredentialProviderModelPickerValue, sessionModelPickerValueFromRef, sessionModelSelectionKey, type SessionModelPickerOptionValue } from "@/components/sessions/modelPicker/sessionModelSelectionKey";
import { favoriteModelPickerKey, projectFavoriteModelEntries } from "@/components/sessions/modelPicker/favoriteModelEntries";
import { readFavoriteModelPresentations } from '@/sync/domains/state/favoriteModelPresentationUiState';
import { hapticsLight } from "@/components/ui/theme/haptics";
import { useSessionViewBootstrap } from "@/components/sessions/shell/view/useSessionViewBootstrap";
import { type SessionPresentationIntentApplier } from "@/components/sessions/companion/presentation/SessionCompanionPresentationBridge";
import { ComposerAuxiliaryFrame } from "@/components/sessions/shell/view/ComposerAuxiliaryFrame";
import { COMPOSER_CONTENT_HORIZONTAL_INSET } from "@/components/sessions/agentInput/composerContentInset";
import { WarningActionBanner } from "@/components/sessions/shell/view/WarningActionBanner";
import { resolveSessionCliVersionNotice } from "@/components/sessions/sessionRunner/sessionCliVersionNotice";
import { RowStatusLine } from '@/components/ui/status/RowStatusLine';
import { useComposerBannerCollapse } from "@/components/sessions/composerBanners/ComposerBannerCollapseProvider";
import { useClipboardWrite } from "@/hooks/ui/useClipboardWrite";
import { buildCollapsedComposerBannerBadge, buildComposerBannerHideAction } from "@/components/sessions/composerBanners/composerBannerCollapse";
import { readExternalSessionLink } from "@/sync/domains/session/external/readExternalSessionLink";
import { createExternalSessionTranscriptLiveSourceKeyFromLink, readExternalSessionTranscriptStorageState, resolveExternalSessionTranscriptAuthorityState } from "@/sync/runtime/external/externalSessionTranscriptAuthority";
import { formatShortRelativeTimeAt } from "@/utils/time/formatShortRelativeTime";
import { combineSessionViewExtraActionChips } from "@/components/sessions/shell/view/combineSessionViewExtraActionChips";
import { resolveSessionViewModeOptionIds } from "@/components/sessions/shell/view/resolveSessionViewModeOptionIds";
import { readSessionModelSelectionForComposer, readSessionModesState } from "@/sync/domains/sessionControl/readSessionControlMetadata";
import { computeSessionModePickerControl } from "@/sync/domains/sessionControl/sessionModeControl";
import { useSessionListRuntimeNowMs } from "@/hooks/session/sessionListRuntimeClock";
import { type ServerCredentialAccountScopeBinding } from "@/sync/domains/scope/useServerCredentialAccountScopes";
import { presentExternalSessionOperationShell } from "@/components/sessions/shell/../external/progress/externalSessionOperationShellPresentation";
import { readExternalSessionOperationPresentationFromMetadata } from "@/components/sessions/shell/../transcript/items/externalSessionOperationMetadata";
import { useSessionHomeUnusableNotice } from "@/components/navigation/connectionStatus/HomeReachabilityGate";
import { resolveSessionViewRuntimeDisplayState } from "@/components/sessions/shell/view/resolveSessionViewRuntimeDisplayState";
import { useSessionViewExternalControlFooter } from "@/components/sessions/shell/view/useSessionViewExternalControlFooter";
import type { resolveExternalSessionRuntimePresentation } from "@/components/sessions/presentation/externalSessionRuntimePresentation";
import type { resolveExternalSessionIdentityPresentation } from "@/components/sessions/presentation/externalSessionIdentityPresentation";
import { formatSessionFailureLine } from "@/components/sessions/presentation/sessionRuntimeIssuePresentation";
import { listPermissionRequestsHeldByAwayMachine } from '@/sync/domains/session/pending/listPendingSessionRequests';
import { resolvePermissionRequestWait, resolveSessionComposerNotice, resolveSessionViewConnectionStatus, type SessionViewPendingQueueAction, type SessionViewPendingQueueLine, type SessionViewProviderBindingLine } from "@/components/sessions/shell/view/resolveSessionViewConnectionStatus";
import { isPendingMessageForRecipient } from "@/sync/domains/pending/pendingMessageRecipient";
import { resolveSessionGuardComposerState } from "@/components/sessions/shell/view/resolveSessionGuardComposerState";
import { readSessionListGuardState } from "@/sync/domains/session/listing/sessionListRenderable";
import { keepMachineGuardWorkRunningViaAction } from "@/sync/domains/machines/guard/machineGuardRpc";
import { useSessionReachableMachineTarget } from "@/components/sessions/shell/../model/useSessionMachineReachability";
import { useSessionMachineControlTarget } from "@/components/sessions/shell/../model/useSessionMachineTarget";
import { buildStructuredInputMetaOverrides, mergeMessageMetaOverrides } from "@/components/sessions/agentInput/structuredInputMentions";
import { type SessionAuthSurfaceState } from "@/components/sessions/shell/sessionAuthSurfaceState";
import { selectSessionViewShellSessionForRouteState } from "@/components/sessions/shell/sessionViewStableSession";
import { useSessionRuntimeStatusSource } from "@/components/sessions/shell/useSessionRuntimeStatusSource";
import { SESSION_USAGE_LIMIT_RECOVERY_BADGE_KEY, buildSessionUsageLimitRecoveryPresentation, resolveSessionUsageLimitRecoveryOperationStatus, isSessionUsageLimitRecoveryCheckNowAction, isSessionUsageLimitRecoveryCheckingOperationAction, readSessionUsageLimitRecoveryFromMetadata, type SessionUsageLimitRecoveryActionKind, type SessionUsageLimitRecoveryState, type UsageLimitRecoveryOperationStatus, type UsageLimitRecoverySettings } from "@/components/sessions/usageLimitRecovery/sessionUsageLimitRecoveryPresentation";
import { SessionUsageLimitRecoveryCard } from "@/components/sessions/usageLimitRecovery/SessionUsageLimitRecoveryBanner";
import { buildMultiProviderPoolSettingsRoute } from "@/components/settings/connectedServices/collection/connectedServicesCollectionRoutes";
import { readConversationGoneIssue, resolveSessionStartFailureNotice } from "@/components/sessions/startFailure/sessionStartFailureNotice";
import { buildSessionNearLimitPresentation, dismissSessionNearLimit, readDismissedSessionNearLimitKeys } from "@/components/sessions/usageLimitRecovery/sessionNearLimitPresentation";
import { formatResetAtTime } from "@/utils/time/formatResetAtTime";
import { formatUsageLimitRecoveryOperationError } from "@/components/sessions/usageLimitRecovery/formatUsageLimitRecoveryOperationError";
import { buildSessionUsageLimitRecoveryOperationFailureAlert, isResetCreditNotUsed, readSessionUsageLimitRecoveryLifecycleFailure, type SessionUsageLimitRecoveryOperationFailureResult } from "@/components/sessions/usageLimitRecovery/sessionUsageLimitRecoveryOperationFailureAlert";
import { handleReadyUsageLimitRecoveryResult } from "@/components/sessions/usageLimitRecovery/sessionUsageLimitRecoveryReadyResult";
import { normalizeSessionUsageLimitRecoveryOperationResultV1, SessionUsageLimitRecoveryOperationResultV1Schema, type SessionUsageLimitRecoveryOperationResultV1 as SessionUsageLimitRecoveryOperationResult } from "@happier-dev/protocol/sessions/control/sessionUsageLimitRecoveryOperationResultV1";
import { presentConnectedServiceQuotaFreshness } from '@/sync/domains/connectedServices/presentConnectedServiceQuotaFreshness';
import { buildUsageLimitIssueFingerprint, isSessionUsageLimitRecoveryForIssue, readSessionUsageLimitWaitFromMetadata, readUsageLimitIssueFailureIdentity } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import { readSharedSessionMachineId } from '@/sync/ops/sessionMachineTarget';
import { AccountUsageResetStatus, AccountUsageResetWait } from "@/components/settings/connectedServices/usage/AccountUsageResetStatus";
import { quietQuotaGaugeForSessionFailure } from "@/sync/domains/connectedServices/connectedServiceQuotaGauge";
import {
    getConnectedServiceQuotaRecoveryCreditCheckInput,
    hasNewRecoveryCreditObservation,
    readFreshRecoveryCreditObservationTime,
    readConnectedServiceQuotaRecoveryCreditActionPresentation,
    resolveConnectedServiceQuotaRecoveryCreditReceiptNoticeKey,
    type UnconfirmedAccountUsageReset,
} from "@/sync/domains/connectedServices/connectedServiceQuotaRecoveryCreditReceiptPresentation";
import { useSessionProviderUsage } from "@/components/sessions/usage/useSessionProviderUsage";
import type { ComposerAgentContinuationIntentV1, SessionAgentTransitionResultV1 } from "@happier-dev/protocol/sessions/agentTransition";
import { Icon, type IconName } from "@/components/ui/icons/Icon";
import { useNewSessionDockBlocksComposerFocus } from '@/components/sessions/new/navigation/newSessionEntry';
import type { SessionComposerModel } from "./sessionComposerModel";
import { buildSideQuestionEntryBadge, buildSideQuestionStatusBadge, SIDE_QUESTION_STATUS_BADGE_KEY, useSessionSideQuestion } from "@/components/sessions/sideQuestion/useSessionSideQuestion";
import { openSessionSideQuestionFromComposer } from '@/sync/domains/session/subagents/sideQuestions/sessionSideQuestionActions';

// The open side question mounts the Run's transcript list; a composer without one never loads it.
const SideQuestionSurface = React.lazy(() => import("@/components/sessions/sideQuestion/SideQuestionSurface")
    .then((module) => ({ default: module.SideQuestionSurface })));


const MAX_USAGE_LIMIT_RECOVERY_READY_TIMER_MS = 2_147_483_647;
const EMPTY_SESSION_MODEL_PROJECTION_GROUPS: readonly SessionModelProjectionGroup[] = [];
const EMPTY_TEAM_CREDENTIAL_RESOURCES: readonly never[] = [];
const EMPTY_SESSION_ROUTE_HIDDEN_SOURCES: readonly never[] = [];

const EMPTY_OUTBOUND_HANDOFF_SCOPE: StorageSubscriptionScope = Object.freeze({});

/**
 * The same reader sampled once, for the imperative callers that ask at a single
 * instant (a failed outbound handoff deciding whether restoring the composer is
 * safe). A subscriber must use the selector above instead: this answer is stale
 * the moment the pending row or the transcript row lands.
 */
/** A failed Resume says that it is the Resume that failed; an unconfirmed one keeps its own title. */
function resumeFailureTitle(reason: string, code: string | null): Readonly<{ title?: string }> {
    if (code === RPC_ERROR_CODES.OUTCOME_UNKNOWN) return { title: t('session.resumeOutcomeUnknown') };
    return isActionOutcomeUnknownErrorCodeV1(code) || reason === t('session.resumeFailed') ? {} : { title: t('session.resumeFailed') };
}

function readCanonicalOutboundHandoffForLocalId(
    sessionId: string,
    localId: string | null,
): ArmedAgentContinuationInputCustody {
    return selectCanonicalOutboundHandoffForLocalId(storage.getState(), sessionId, localId);
}

/** The admission half of the reader above, for callers that only ask that. */
function hasCanonicalOutboundHandoffForLocalId(sessionId: string, localId: string | null): boolean {
    return readCanonicalOutboundHandoffForLocalId(sessionId, localId) !== 'absent';
}

/** One press of the model picker: `taken` says whether the Session holds that model once its computer has answered. */
type ModelChoice = Readonly<{ taken: Promise<boolean>; settle: (taken: boolean) => void }> & { carried: boolean };

function createModelChoice(): ModelChoice {
    const { promise: taken, resolve: settle } = createDeferredOnce<boolean>();
    return { taken, settle, carried: false };
}

type ComposerSemanticDraftCurrentnessSnapshot = Readonly<{
    values: ComposerSemanticDraftSnapshot;
    repositoryCurrentness: SessionDraftCurrentness;
    composerCurrentness: ComposerDraftFieldCurrentness;
}>;

/** The routing and next-prompt choices a sent message takes with it, beside its text, references and attachments. */
const SENT_DRAFT_CHOICE_FIELD_IDS = [
    'target.routing.recipient',
    'target.routing.agentContinuation',
    'target.routing.executionRunDelivery',
    'extensions.happier.sessionDiscussionSelectionSourceV1',
    'extensions.happier.nextPromptPermissionModeV1',
] as const;

type ComposerSemanticDraftClearResult = Readonly<{
    clearedFieldIds: readonly SessionDraftValueFieldId[];
    textCleared: boolean;
}>;

function readObjectRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function readFiniteNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readUsageLimitRecoveryResetAtMs(params: Readonly<{
    issue: unknown;
    recoveryState: SessionUsageLimitRecoveryState | null;
}>): number | null {
    const recoveryResetAtMs = readFiniteNumber(params.recoveryState?.resetAtMs);
    if (recoveryResetAtMs !== null) return recoveryResetAtMs;
    const issue = readObjectRecord(params.issue);
    const usageLimit = readObjectRecord(issue?.usageLimit);
    return readFiniteNumber(usageLimit?.resetAtMs);
}

const EMPTY_AGENT_INPUT_STATUS_BADGES: readonly AgentInputStatusBadge[] = Object.freeze([]);

function isUsageLimitRecoverySwitchAction(kind: SessionUsageLimitRecoveryActionKind): boolean {
    return kind === 'switch_fallback_now'
        || kind === 'switch_account_now';
}

function readUsageLimitRecoveryDiagnosticProfileActionRoute(
    result: SessionUsageLimitRecoveryOperationFailureResult,
): ReturnType<typeof resolveConnectedServiceProfileActionRoute> {
    const rawServiceId = typeof result.uxDiagnostic?.serviceId === 'string'
        ? result.uxDiagnostic.serviceId.trim()
        : '';
    const rawProfileId = typeof result.uxDiagnostic?.profileId === 'string'
        ? result.uxDiagnostic.profileId.trim()
        : '';
    return resolveConnectedServiceProfileActionRoute(
        {
            serviceId: rawServiceId,
            ...(rawProfileId ? { profileId: rawProfileId } : {}),
        },
        getConnectedServiceRegistrySnapshot().entries,
    );
}

/**
 * A signed-out Account where no composer shows (the composer's status line says it otherwise). It says
 * what happened in the person's words, never the transport's "Authentication required".
 */
export function SessionAuthRecoveryBanner() {
    const router = useDestinationRouter();

    return (
        <WarningActionBanner
            testID="session-auth-sync-error"
            actionTestID="session-auth-sync-error-restore"
            title={t('session.accountSignedOut.status')}
            body={t('session.accountSignedOut.detail')}
            actionLabel={t('session.accountSignedOut.action')}
            onActionPress={() => router.push('/restore')}
        />
    );
}

/**
 * The Session composer input with its live text. Typing re-renders this leaf, never the loaded
 * Session view: the view reads the text when it acts (send, actions, persistence) and follows
 * only what the text means to it. A pending-message edit shows that edit's own text instead.
 */

export type SessionComposerControllerOptions = Readonly<{
    embedded: SessionViewEmbeddedPresentation | null;
    authSurfaceState: SessionAuthSurfaceState | null;
    sessionId: string;
    routeServerId?: string | null;
    accountBinding: ServerCredentialAccountScopeBinding | null;
    session: Session;
    pane: ReturnType<typeof useSessionViewBootstrap>['pane'];
    isMachineReachable: boolean;
    machineReachability: ReturnType<typeof useSessionViewBootstrap>['machineReachability'];
    /** The word the header uses for a created machine that is asleep, starting or stopping. */
    machinePower?: ReturnType<typeof useSessionViewBootstrap>['machinePower'];
    /** This surface's focus and presentation, read when acting and followed by subscription (never a render input). */
    presence: SessionSurfacePresenceSignal;
    /** This presentation owns the Session's composer seat (the elected one of the route and the panes showing it). */
    ownsComposerSeat: boolean;
    /** The seat's election read when acting, never a render input. */
    readComposerSeatCurrent: () => boolean;
    isEncryptedSessionLocked: boolean;
    executionRunsEnabled: boolean;
    participantTargets: readonly SessionParticipantTarget[];
    approvalRequests: ReadonlyArray<OpenApprovalAttentionArtifactForSession>;
    initialAttachmentDrafts: readonly AttachmentDraft[] | null;
    attachmentsUploadsEnabled: boolean;
    attachmentsUploadsAvailable: boolean;
    browserContextStateForComposer: BrowserContextState | null;
    browserContextComposerContext: SessionBrowserContextRuntime['composerContext'] | null;
    pendingMessages: readonly PendingMessage[];
    pendingMessagesLoaded?: boolean;
    pendingReadState?: 'loading' | 'error';
    showAutomations?: boolean;
    managedWakePresentation: SessionManagedWakePresentation;
    externalSessionRuntime: ReturnType<typeof useExternalSessionRuntime>;
    externalSessionRuntimePresentation: ReturnType<typeof resolveExternalSessionRuntimePresentation> | null;
    externalSessionIdentityPresentation: ReturnType<typeof resolveExternalSessionIdentityPresentation>;
    sessionRunnerRuntimeStatus: SessionRunnerRuntimeStatusSnapshot | null;
    sessionRunnerRuntimeStatusMachineId: string | null;
    onSessionRunnerRuntimeStatusInvalidated: () => void;
    // The focused surface owns the one collaboration availability/target derivation; the loaded
    // view consumes it so the composer access chip cannot resolve a second answer.
    collaborationTarget: SessionAddress | null;
    collaborationAvailable: boolean;
    foldCollaborationHeaderEntry: boolean;
    openSessionAccess: () => void;
    openWorkStateRequestKey: number | null;
}>;

/** One mounted owner for the Session composer; hosts consume its existing subtree and handlers. */
export function useSessionComposerController({
    authSurfaceState,
    sessionId,
    routeServerId,
    accountBinding,
    session,
    pane,
    isMachineReachable,
    machineReachability,
    machinePower,
    presence,
    ownsComposerSeat,
    readComposerSeatCurrent,
    isEncryptedSessionLocked,
    executionRunsEnabled,
    participantTargets,
    approvalRequests,
    initialAttachmentDrafts,
    attachmentsUploadsEnabled,
    attachmentsUploadsAvailable,
    browserContextStateForComposer,
    browserContextComposerContext,
    pendingMessages,
    pendingMessagesLoaded,
    pendingReadState,
    showAutomations,
    managedWakePresentation,
    externalSessionRuntime,
    externalSessionRuntimePresentation,
    externalSessionIdentityPresentation,
    sessionRunnerRuntimeStatus,
    sessionRunnerRuntimeStatusMachineId,
    onSessionRunnerRuntimeStatusInvalidated,
    collaborationTarget,
    collaborationAvailable,
    foldCollaborationHeaderEntry,
    openSessionAccess,
    openWorkStateRequestKey,
    embedded,
}: SessionComposerControllerOptions) {
    const embeddedComposerControls = React.useMemo(() => resolveEmbeddedComposerControls(embedded), [embedded]);
    const sessionAccountLifetime = accountBinding && (isEmbedWindowContext() || accountBinding.isCurrent())
        ? accountBinding
        : null;
    const sessionAccountScope = sessionAccountLifetime?.scope ?? null;
    const sessionManagedCreation = useSessionManagedCreation({ serverId: sessionAccountScope?.serverId ?? routeServerId ?? null,
        accountId: sessionAccountScope?.accountId ?? null, sessionId }, session);
    const managedCreationStop = useActionOperationStopControl(sessionManagedCreation?.operation);
    const acceptedSessionAccountLifetime = sessionAccountLifetime ? readServerAccountScopeOwnerLifetime(sessionAccountLifetime) : null;
    // Set by the status line's Home fact below.
    const reportHomeUnansweredRef = React.useRef<(unanswered: boolean) => boolean>(() => false);
    const presentSessionActionOutcome = React.useCallback((error: unknown, lifetime: typeof sessionAccountLifetime, stopRetry?: SessionStopRetryPresentation,
        machine?: ComposerSessionMachine) => {
        if (!lifetime?.isCurrent() || !composerPresentationMountedRef.current) return;
        const pendingApproval = error instanceof HappyError
            && error.code === 'approval_request_created'
            && ActionApprovalRequestCreatedResultSchema.safeParse(error.details).success;
        if (pendingApproval) Modal.alert(t('approvals.title'), getErrorMessage(error) || t('errors.failedToSendMessage'));
        else if (isComposerHomeUnreachable(error) && reportHomeUnansweredRef.current(true)) return;
        else alertComposerError(error, stopRetry, machine);
    }, []);
    const sessionAccountScopeKey = sessionAccountScope
        ? serverAccountScopeKeySuffix(sessionAccountScope)
        : 'local';
    const companionAddress = React.useMemo(
        () => normalizeSessionAddress(routeServerId ?? null, sessionId),
        [routeServerId, sessionId],
    );
    const [pendingMessageEdit, setPendingMessageEdit] = React.useState<PendingMessageComposerEditState | null>(null);
    const pendingMessageEditRef = React.useRef(pendingMessageEdit);
    const activeComposerRef = React.useMemo<ComposerRefV1>(() => pendingMessageEdit
        ? { kind: 'pendingMessage', sessionId, localId: pendingMessageEdit.localId }
        : { kind: 'session', sessionId }, [pendingMessageEdit?.localId, sessionId]);
    const activeComposerRefRef = React.useRef<ComposerRefV1>(activeComposerRef);
    activeComposerRefRef.current = activeComposerRef;
    const composerPresentationMountedRef = React.useRef(true);
    const sessionPresentationApplierRef = React.useRef<SessionPresentationIntentApplier | null>(null);
    const composerInputFocusedRef = React.useRef(false);
    const composerActionBarLayoutRef = React.useRef<ComposerSnapshotV1['layout']>('wrap');
    const composerFocusRequestRef = React.useRef<(() => void) | null>(null);
    const promptPickerOpenRequestRef = React.useRef<PromptPickerOpenRequest | null>(null);
    const composerPresentationAccountLifetime = sessionAccountLifetime;
    // Focus and presentation only gate what this composer does when it acts, and start or stop its work:
    // they are read at that moment and followed by subscription, so a tab switch renders nothing here.
    const readSurfaceFocused = React.useCallback(() => {
        const current = presence.get();
        return current.visible && current.focused;
    }, [presence]);
    const readSurfacePresented = React.useCallback(() => presence.get().presented, [presence]);
    const surfaceFocusSignal = React.useMemo(() => ({ get: readSurfaceFocused, subscribe: presence.subscribe }),
        [presence, readSurfaceFocused]);
    const surfacePresentationSignal = React.useMemo(() => ({ get: readSurfacePresented, subscribe: presence.subscribe }),
        [presence, readSurfacePresented]);
    const isBoardPresentationUndoCurrent = React.useCallback(() => composerPresentationMountedRef.current
        && readSurfaceFocused()
        && composerPresentationAccountLifetime !== null
        && composerPresentationAccountLifetime.isCurrent(), [composerPresentationAccountLifetime, readSurfaceFocused]);
    const isActiveComposerPresentationCurrent = React.useCallback(() => (
        composerPresentationMountedRef.current
        && composerRefV1Key(activeComposerRefRef.current)
            === composerRefV1Key(activeComposerRef)
        && composerPresentationAccountLifetime !== null
        && composerPresentationAccountLifetime.isCurrent()
    ), [activeComposerRef, composerPresentationAccountLifetime]);
    const ownedComposerInputEffects = useComposerPresentationInputEffects({
        ref: activeComposerRef,
    });
    const reconnectingInputReason = t('connectionStatus.summary.reconnecting');
    const embeddedPresentationRef = React.useRef(embedded);
    embeddedPresentationRef.current = embedded;
    const readComposerInputLock = React.useCallback(() => narrowEmbeddedComposerInputLock(
        ownedComposerInputEffects.readComposerInputLock(), embeddedPresentationRef.current, reconnectingInputReason,
    ), [ownedComposerInputEffects.readComposerInputLock, reconnectingInputReason]);
    const composerInputEffects = {
        ...ownedComposerInputEffects,
        composerInputLock: narrowEmbeddedComposerInputLock(ownedComposerInputEffects.composerInputLock, embedded, reconnectingInputReason),
        readComposerInputLock,
    };
    React.useEffect(() => {
        notifyComposerPresentationTargetChanged(activeComposerRef);
    }, [activeComposerRef, embedded?.composerInputLocked]);
    // The phone cockpit freezes retained Chat without unmounting its Composer.
    // Mount custody follows passive lifetime, not Suspense's layout disconnection.
    React.useEffect(() => {
        composerPresentationMountedRef.current = true;
        return () => {
            composerPresentationMountedRef.current = false;
        };
    }, []);
    React.useEffect(() => {
        const retirement = composerPresentationAccountLifetime?.onRetire(() => {
            composerInputEffects.retire();
        });
        return () => retirement?.dispose();
    }, [composerInputEffects.retire, composerPresentationAccountLifetime]);
    const openExecutionRunDraft = useOpenExecutionRunLauncherDraft();
    const onComposerFocusChange = React.useCallback((focused: boolean) => {
        if (!composerPresentationMountedRef.current) return;
        if (composerInputFocusedRef.current === focused) return;
        composerInputFocusedRef.current = focused;
        notifyComposerPresentationTargetChanged(activeComposerRef);
    }, [activeComposerRef]);
    const onComposerActionBarLayoutChange = React.useCallback((layout: ComposerSnapshotV1['layout']) => {
        if (!composerPresentationMountedRef.current) return;
        if (composerActionBarLayoutRef.current === layout) return;
        composerActionBarLayoutRef.current = layout;
        notifyComposerPresentationTargetChanged(activeComposerRef);
    }, [activeComposerRef]);
    const { theme } = useUnistyles();
    const ownerMetadata = readSessionOwnerMetadataView(session);
    const cloudSession = sessionUsesCloudRuntime(ownerMetadata);
    const composerOptionsInput = session.composerOptionsInput === undefined ? ownerMetadata : session.composerOptionsInput;
    const externalSessionOperationPresentation = React.useMemo(
        () => readExternalSessionOperationPresentationFromMetadata(
            session.metadata,
        ),
        [session.metadata],
    );
    const externalSessionOperationShell = React.useMemo(
        () => presentExternalSessionOperationShell(
            externalSessionOperationPresentation,
        ),
        [externalSessionOperationPresentation],
    );
    const externalTranscriptAuthorityState = React.useMemo(() => {
        const link = readExternalSessionLink(ownerMetadata);
        return resolveExternalSessionTranscriptAuthorityState({
            linked: link !== null,
            agentReachable: link === null
                ? false
                : machineReachability === 'unknown'
                    ? null
                    : machineReachability === 'reachable',
            liveSourceKey: link
                ? createExternalSessionTranscriptLiveSourceKeyFromLink(link)
                : null,
            currentStorageState: readExternalSessionTranscriptStorageState(session.currentStorageState, link !== null),
            acceptedThroughServerSeq: session.acceptedThroughServerSeq ?? null,
            publishedThroughServerSeq: session.publishedThroughServerSeq ?? null,
            materializedThroughSourceAt: session.materializedThroughSourceAt ?? null,
            transcriptShareable: session.transcriptShareable ?? null,
            operationPresentation: externalSessionOperationPresentation,
            operationProgress:
                readExternalSessionOperationState(ownerMetadata ?? {}).value?.progress
                ?? null,
        });
    }, [externalSessionOperationPresentation, machineReachability, ownerMetadata, session]);
    const externalTranscriptAuthority = externalTranscriptAuthorityState.authority;
    const externalTranscriptPresentationNowMs = useSessionListRuntimeNowMs(
        externalTranscriptAuthority.kind === 'server_snapshot',
    );
    const router = useDestinationRouter();
    const draftsAdmitted = React.useContext(SessionDraftAdmissionContext);
    const composerTextStore = useComposerTextStore(() => {
        if (!isEmbedWindowContext() || !sessionAccountScope) return '';
        const draft = getSessionDraftSnapshot(sessionAccountScope, { kind: 'session', sessionId })?.document;
        const text = draft && 'composer' in draft ? draft.composer.text.value : undefined;
        return typeof text === 'string' ? text : '';
    });
    const [composerDocumentRenderEpoch, setComposerDocumentRenderEpoch] = React.useState(0);
    const rawUiFontScale = useLocalSetting('uiFontScale');
    const uiFontScale = typeof rawUiFontScale === 'number' ? rawUiFontScale : undefined;
    const inputComposerPersistence = useSessionAgentInputComposerPersistence({
        sessionId,
        accountLifetime: sessionAccountLifetime,
        textStore: composerTextStore,
        fontScale: uiFontScale,
    });
    const isInputExpanded = inputComposerPersistence.expanded;
    const setInputExpanded = inputComposerPersistence.setExpanded;
    const inputExpansionState = React.useMemo(
        () => ({ expanded: isInputExpanded, setExpanded: setInputExpanded }),
        [isInputExpanded, setInputExpanded],
    );
    const [isComposerSending, setIsComposerSending] = React.useState(false);
    const [permissionRedirectFailure, setPermissionRedirectFailure] = React.useState<Readonly<{
        sessionId: string;
        scopeKey: string;
        declined: readonly PermissionRedirectTarget[];
        retry: readonly PermissionRedirectTarget[];
        withholdRecovery: boolean;
        result: Extract<ActionExecuteResult, { ok: false }>;
    }> | null>(null);
    const [modelAskFailure, setModelAskFailure] = React.useState<Readonly<{
        sessionId: string; scopeKey: string; intentSignature: string; message: string;
    }> | null>(null);
    React.useEffect(() => {
        if (!modelAskFailure) return;
        return composerTextStore.subscribe(() => setModelAskFailure(null));
    }, [composerTextStore, modelAskFailure]);
    const sessionComposerAdmissionReservationsRef = React.useRef(new Set<string>());
    const runWithSessionComposerAdmissionReservation = React.useCallback(<T,>(
        submit: () => Promise<T>,
    ): Promise<T | undefined> => {
        const reservations = sessionComposerAdmissionReservationsRef.current;
        if (reservations.has(sessionId)) return Promise.resolve(undefined);

        reservations.add(sessionId);
        try {
            return submit().finally(() => {
                reservations.delete(sessionId);
            });
        } catch (error) {
            reservations.delete(sessionId);
            throw error;
        }
    }, [sessionId]);
    const transcriptSource = useSessionTranscriptSource();
    const pendingRequestLists = transcriptSource.usePendingRequests();
    const pendingPermissionRequests = pendingRequestLists.permissionRequests;
    const pendingQuestionRequests = React.useMemo(() => pendingRequestLists.userActionRequests.filter(isComposerTrayQuestion),
        [pendingRequestLists.userActionRequests]);
    const intentionalRestartSourceEvents = useSessionIntentionalRestartSourceEvents();
    // One derivation of this Session's Home, used for routing and for every
    // capability/feature scope below. `routeServerId` is already the outer view's
    // resolved `currentSessionRouteServerId` (explicit route > local cache >
    // active Home); the fallbacks here only cover a caller that renders this
    // component without one. A second, shorter derivation beside this one could
    // only disagree about which Home a Session belongs to.
    const sessionRouteServerId = (routeServerId ?? '').trim()
        || resolveServerIdForSessionIdFromLocalCache(sessionId)
        || getActiveServerSnapshot().serverId;
    const reachableMachineTarget = useSessionReachableMachineTarget(sessionId, sessionRouteServerId);
    const controlMachineTarget = useSessionMachineControlTarget(sessionId, sessionRouteServerId);
    const machineId = reachableMachineTarget?.machineId ?? ownerMetadata?.machineId;
    const sessionAgentId = readSessionPresentationAgentId(session);
    // Session metadata is read once per Session record, not on every composer render.
    const liveAuthoringContext = React.useMemo(() => buildLiveSessionAuthoringContext({
        session,
    }), [session]);
    const liveComposerState = React.useMemo(() => resolveSessionComposerStateFromAuthoringContext(liveAuthoringContext, {
        fallbackAgentId: sessionAgentId,
    }), [liveAuthoringContext, sessionAgentId]);
    const agentId = liveComposerState.agentId ?? sessionAgentId;
    // A dynamic Agent's lifecycle identity is persisted with its runtime, not
    // inferred from the presentation/catalog projection used for labels.
    const metadataLifecycleAgentId = React.useMemo(() => resolveAgentIdFromSessionMetadata(ownerMetadata), [ownerMetadata]);
    const lifecycleAgentId = metadataLifecycleAgentId
        ?? (agentId && isBundledAgentId(agentId) ? agentId : null);
    const agentCore = agentId ? getAgentCore(agentId) : null;
    const sessionModeOptionIds = agentId
        ? resolveSessionViewModeOptionIds(
            agentId,
            readSessionModesState(ownerMetadata),
            agentCore?.sessionModes,
        )
        : [];
    const sessionModePickerControl = agentId
        ? computeSessionModePickerControl({ agentId, metadata: ownerMetadata })
        : null;
    const enabledAgentIds = useEnabledAgentIds();
    const sessionActionDefaultBackend = React.useMemo(() => resolveSessionActionDefaultBackend({
        session: {
            metadata: session.metadata,
            metadataLayoutVersion: session.metadataLayoutVersion,
            ownerMetadataView: session.ownerMetadataView,
        },
        enabledAgentIds,
        fallbackAgentId: liveComposerState.agentId && isBundledAgentId(liveComposerState.agentId)
            ? liveComposerState.agentId
            : null,
    }), [session.metadata, session.metadataLayoutVersion, session.ownerMetadataView, enabledAgentIds, liveComposerState.agentId]);
    const agentInputAgentType = agentId ?? sessionActionDefaultBackend?.displayAgentType ?? null;
    const agentInputCore = agentInputAgentType ? getAgentCore(agentInputAgentType) : null;
    const isHiddenSystemSessionSession = isHiddenSystemSession({ metadata: ownerMetadata });
    const modelMode = liveComposerState.modelMode;
    const sessionRuntimeStatusSource = useSessionRuntimeStatusSource(session);
    const sessionStatus = useSessionStatus(sessionRuntimeStatusSource, {
        subscribeToSession: false,
        subscribeToTranscript: false,
    });
    // A compaction between turns has no turn to show as work, but Stop ends it all the same.
    const contextCompactionRunning = useStorage(
        React.useCallback((state: StorageState) => {
            const messages = state.sessionMessages[sessionId];
            return messages !== undefined && isContextCompactionRunning(messages.messageIdsOldestFirst, messages.messagesById);
        }, [sessionId]),
        React.useMemo<StorageSubscriptionScope>(() => ({ sessionMessages: [sessionId] }), [sessionId]),
    );
    const sessionComposerAddress = React.useMemo(() => ({
        serverId: sessionRouteServerId,
        sessionId,
    }), [sessionId, sessionRouteServerId]);
    const onComposerFocusRequestChange = React.useCallback((request: (() => void) | null) => {
        composerFocusRequestRef.current = request;
        if (request) flushPendingRegisteredSessionComposerFocus(sessionComposerAddress);
    }, [sessionComposerAddress]);
    const onPromptPickerOpenRequestChange = React.useCallback((request: PromptPickerOpenRequest | null) => {
        promptPickerOpenRequestRef.current = request;
    }, []);
    const providersFeatureEnabled = useFeatureEnabled('providers', { scopeKind: 'spawn', serverId: sessionRouteServerId });
    const teamCredentialResourcesEnabled = useFeatureEnabled('teams.credentialResources', {
        scopeKind: 'spawn',
        serverId: sessionRouteServerId,
    });
    const providerAgentTargetKey = resolveSessionActionDefaultTargetKey(sessionActionDefaultBackend);
    // Shared Session presentation can name a bundled Agent while its private execution
    // target is withheld (for example a frame). Its catalog still owns model display;
    // this key is picker-only and never supplies execution/discovery authority.
    const modelPickerAgentTargetKey = providerAgentTargetKey
        ?? (agentId && isBundledAgentId(agentId)
            ? readBackendTargetKeyV2({ kind: 'backend', backendId: agentId })
            : null);
    const daemonMergedProjection = useDaemonMergedProjectionInputs({
        // Visible Composer chips/regions need Actions and Composer selections;
        // Settings, Voice, Automation and unrelated catalogues load at their consumers.
        sections: COMPOSER_HOST_PROJECTION_SECTIONS,
        machineId,
        serverId: sessionRouteServerId,
        enabled: Boolean(machineId),
    });
    const declarationProjection = daemonMergedProjection.phase === 'ready'
        ? daemonMergedProjection.inputs?.pluginProjectionV2 ?? null : null;
    // Team discovery reads the exact declaration sections through the shared
    // Machine cache while the rest of the composer catalog is still hydrating.
    const teamCredentialCatalog = useHomeTeamCredentialModelCatalog({
        serverId: sessionRouteServerId,
        machineId,
        agentTargetKey: providerAgentTargetKey,
        enabled: teamCredentialResourcesEnabled,
    });
    const declarationContext = React.useMemo(
        () => teamCredentialResourcesEnabled && providerAgentTargetKey && !embedded
            ? teamCredentialCatalog.declarationContext
            : providerDeclarationContext(machineId, declarationProjection),
        [declarationProjection, embedded, machineId, providerAgentTargetKey, teamCredentialCatalog.declarationContext, teamCredentialResourcesEnabled],
    );
    const teamCredentialSelectionCatalogRef = React.useRef(teamCredentialCatalog);
    teamCredentialSelectionCatalogRef.current = teamCredentialCatalog;
    const teamCredentialConnectedServiceResources = React.useMemo(() => (
        teamCredentialCatalog.resources.filter((resource) => resource.connectedServiceSelections.length > 0)
    ), [teamCredentialCatalog.resources]);
    const providerLaunchBinding = React.useMemo(
        () => readSessionProviderBindingMetadataV1(ownerMetadata),
        [ownerMetadata],
    );
    const providerModelSelectionIntent = composerOptionsInput?.modelSelectionIntentV1 ?? null;
    const currentModelSelection = React.useMemo(() => readSessionModelSelectionForComposer(ownerMetadata, session.composerOptionsInput),
        [ownerMetadata, session.composerOptionsInput]);
    const providerModelSelection = React.useMemo(() => currentModelSelection
        ? projectSessionModelSelectionV2ToV1(currentModelSelection)
        : providerModelSelectionIntent?.selection
        ? { v: 1 as const, updatedAt: providerModelSelectionIntent.updatedAt, ref: providerModelSelectionIntent.selection }
        : null, [currentModelSelection, providerModelSelectionIntent]);
    const providerBindingStatus = useProviderBindingStatus({
        enabled: providersFeatureEnabled,
        // A visible pane that is not focused keeps the status it last showed (P03 ORCH 2026-11-16).
        active: surfaceFocusSignal,
        machineId: typeof machineId === 'string' ? machineId : null,
        serverId: sessionRouteServerId,
        selection: providerModelSelection,
        selectionIntentPresent: currentModelSelection !== undefined || providerModelSelectionIntent !== null,
        launchBinding: providerLaunchBinding,
        declarationContext,
        completedTurnObservedAt: sessionRuntimeStatusSource.latestTurnStatus === 'completed' ? sessionRuntimeStatusSource.latestTurnStatusObservedAt : null,
        bindingRefusalObservedAt: session.lastRuntimeIssue?.code === 'provider_binding_changed' ? session.lastRuntimeIssue.occurredAt : null,
        // A created computer is connected before it has finished starting; the binding is read again once it is ready.
        machineReachable: machineReachability === 'unknown' ? null : machineReachability === 'reachable' && !machinePower,
    });
    const [providerModelPickerDemanded, setProviderModelPickerDemanded] = React.useState(false);
    const boundConnectedServices = React.useMemo(() => agentId
        ? readSessionConnectedServiceBindings({ metadata: ownerMetadata, agentId })
        : null, [agentId, ownerMetadata]);
    const providerModelProjection = useProviderModelProjection({
        enabled: providersFeatureEnabled && providerAgentTargetKey !== null,
        // Demand is the open picker; a hidden surface's picker closes, so focus adds nothing here.
        open: providerModelPickerDemanded,
        machineId: typeof machineId === 'string' ? machineId : null,
        serverId: sessionRouteServerId,
        agentTargetKey: providerAgentTargetKey,
        ...(boundConnectedServices && !embedded?.allowedModels ? {
            connectedServices: boundConnectedServices,
            includeSavedConnections: true as const,
        } : {}),
        ...(providerModelSelection ? { currentSelection: providerModelSelection.ref } : {}),
    });
    const selectedProviderProjectionGroup = providersFeatureEnabled && providerModelSelection?.ref.providerConnectionId
        ? providerModelProjection.data?.groups.find(
            (group) => group.connectionId === providerModelSelection.ref.providerConnectionId,
        ) ?? null
        : null;
    const passiveProviderRecoveryServiceId = React.useMemo<ConnectedAccountServiceKey | null>(() => {
        const errorCode = providerBindingStatus.error?.code;
        if (
            errorCode !== 'provider_machine_unavailable'
            && errorCode !== 'provider_managed_requires_daemon'
            && errorCode !== 'provider_materialization_failed'
        ) {
            return null;
        }
        const target = providerLaunchBinding?.managedPurposeBindings?.bindings[0]?.target;
        if (!target) return null;
        return buildQualifiedPluginContributionKey(
            target.kind === 'account' ? target.account.service : target.service,
        );
    }, [providerBindingStatus.error?.code, providerLaunchBinding?.managedPurposeBindings]);
    const providerBindingPresentation = React.useMemo(() => providerLaunchBinding
        ? presentSessionProviderBinding({
            binding: providerLaunchBinding,
            status: providerBindingStatus.status,
            error: providerBindingStatus.error,
            ...(selectedProviderProjectionGroup ? {
                proposedDisplay: {
                    providerName: selectedProviderProjectionGroup.providerName,
                    connectionName: selectedProviderProjectionGroup.connectionName,
                },
            } : {}),
        })
        : null, [providerBindingStatus.error, providerBindingStatus.status, providerLaunchBinding, selectedProviderProjectionGroup]);
    const providerBindingLaunchLabel = React.useMemo(() => {
        const snapshot = providerLaunchBinding?.displaySnapshot;
        if (!snapshot) return null;
        return snapshot.connectionRole === 'default' && snapshot.connectionDisplayNameMode === 'automatic'
            ? t('session.providerBinding.launchDefaultLabel', { provider: snapshot.providerName })
            : t('session.providerBinding.launchNamedLabel', {
                provider: snapshot.providerName,
                connection: snapshot.connectionName,
            });
    }, [providerLaunchBinding]);
    const [sessionModelPickerRequestKey, setSessionModelPickerRequestKey] = React.useState<string | null>(null);
    const openSessionModelPicker = React.useCallback(() => {
        setSessionModelPickerRequestKey((current) => String((Number.parseInt(current ?? '0', 10) || 0) + 1));
    }, []);
    // Another surface asking this composer to open one of its action chips (the Work tab opening the
    // Goal control through the presentation-target registry). The keys are this render's chips.
    const [composerActionChipOpenRequest, setComposerActionChipOpenRequest] = React.useState<Readonly<{ chipKey: string; key: string; anchorRef?: React.RefObject<View | null> }> | null>(null);
    const composerActionChipKeysRef = React.useRef<ReadonlySet<string>>(new Set());
    /**
     * The one place a selection the Home accepted but the running runner has not
     * adopted is remembered, for personal Provider selections and Team
     * credential selections alike. Both reach the same explicit restart
     * affordance: a committed selection is never silently applied by restarting
     * somebody's running session behind their back, and a runner that cannot be
     * restarted right now is still reported as "restart to use it" rather than
     * as a failed selection.
     */
    const [modelTransitionActionRequired, setModelTransitionActionRequired] = React.useState<Readonly<{
        status: 'armed' | 'restart_required' | 'reconciliation_required';
        /** The computer has not answered this choice, so the next message has to carry it. */
        unanswered?: true;
        requestedSelection: NonNullable<SessionModelPickerOptionValue>;
        connectedAccountBinding?: QualifiedConnectedAccountPurposeBindingV1;
        intentBaselineUpdatedAt: number;
        exactRestart?: Readonly<{
            scopeKey: string;
            sessionId: string;
            model: NonNullable<SessionRunnerRuntimeRefreshActionInputV1['connectedAccountModel']>;
        }>;
        failureCause?: Extract<SessionModelTransitionResultV1, { status: 'reconciliation_required' }>['failureCause'];
        activeSelection?: ProviderBoundModelRef | null;
    }> | null>(null);
    // The newest press, and whether a message already left with it. Only its own answer settles it.
    const modelChoiceRef = React.useRef<ModelChoice | null>(null);
    const replaceModelChoice = React.useCallback((next: ModelChoice | null) => {
        modelChoiceRef.current?.settle(false);
        modelChoiceRef.current = next;
    }, []);
    // A message that waits for that answer: no message can carry the choice, and the old model must not answer it.
    const [modelChoiceHoldsSend, setModelChoiceHoldsSend] = React.useState(false);
    const [modelTransitionFailure, setModelTransitionFailure] = React.useState<Readonly<{
        sessionId: string;
        scopeKey: string;
        status: 'owner_unavailable';
        details: unknown;
    }> | null>(null);
    const presentUnavailableModelTransition = React.useCallback((result: Readonly<{
        errorCode?: unknown;
        details?: unknown;
    }>): boolean => {
        if (result.errorCode !== 'owner_unavailable') return false;
        if (sessionAccountLifetime?.isCurrent() && composerPresentationMountedRef.current) {
            // Keep the typed refusal and its diagnostic reason. Presentation never
            // turns an unavailable runtime owner into a metadata write or a send.
            setModelTransitionFailure({ sessionId, scopeKey: sessionAccountScopeKey,
                status: result.errorCode, details: result.details });
        }
        return true;
    }, [sessionAccountLifetime, sessionAccountScopeKey, sessionId]);
    const activeModelTransitionFailure = modelTransitionFailure?.sessionId === sessionId
        && modelTransitionFailure.scopeKey === sessionAccountScopeKey
        ? modelTransitionFailure : null;
    // The refusal with the owner's own cause. The open picker and the status line both say it.
    const modelTransitionFailureText = React.useMemo(() => activeModelTransitionFailure
        ? formatSessionFailureLine([
            t('session.providerBinding.modelChangeUnavailableTitle'),
            resolveActionExecutionFailureMessage({
                ok: false,
                errorCode: activeModelTransitionFailure.status,
                error: activeModelTransitionFailure.status,
                details: activeModelTransitionFailure.details,
            }, t('session.providerBinding.modelChangeUnavailableBody')),
        ]) : null, [activeModelTransitionFailure]);
    React.useEffect(() => {
        setModelTransitionFailure(null);
    }, [sessionAccountScopeKey, sessionId]);
    const currentSessionRunnerRuntimeStatus = React.useMemo(() => {
        const targetMachineId = typeof sessionRunnerRuntimeStatusMachineId === 'string'
            ? sessionRunnerRuntimeStatusMachineId.trim()
            : '';
        return sessionRunnerRuntimeStatus
            && sessionRunnerRuntimeStatus.serverId === sessionRouteServerId
            && sessionRunnerRuntimeStatus.sessionId === sessionId
            && sessionRunnerRuntimeStatus.machineId === targetMachineId
            ? sessionRunnerRuntimeStatus
            : null;
    }, [
        sessionId,
        sessionRouteServerId,
        sessionRunnerRuntimeStatus,
        sessionRunnerRuntimeStatusMachineId,
    ]);
    const currentRunnerProcessIdentity = currentSessionRunnerRuntimeStatus?.runnerProcessIdentity ?? null;
    const modelSelectionDisposition = React.useMemo(() => (
        agentId && providerAgentTargetKey
            ? resolveSessionModelSelectionDisposition({
                agentId,
                agentTargetKey: providerAgentTargetKey,
                metadata: ownerMetadata,
                sessionActive: session.active === true,
                currentRunnerProcessIdentity,
            })
            : null
    ), [
        agentId,
        currentRunnerProcessIdentity,
        ownerMetadata,
        providerAgentTargetKey,
        session.active,
    ]);
    const selectedTeamCredentialModel = modelSelectionDisposition?.selectedTeamCredentialModel ?? null;
    // The requester-scoped status can name the launch binding before the runner reports its applied model.
    const confirmedProviderRoute = providerBindingStatus.status?.status === 'current' ? providerModelSelection?.ref : null;
    const appliedConnectedAccountBindings = React.useMemo(() => providerLaunchBinding?.managedPurposeBindings?.bindings
        ?? readSessionConnectedAccountRouteBindings({
            selection: modelSelectionDisposition?.activeRouteSelection ?? modelSelectionDisposition?.lastAppliedRouteSelection
                ?? confirmedProviderRoute ?? modelSelectionDisposition?.contextRouteSelection,
            metadata: ownerMetadata, agentId, projection: declarationProjection,
        }), [agentId, confirmedProviderRoute, declarationProjection, modelSelectionDisposition, ownerMetadata, providerLaunchBinding]);
    const durableModelSelectionIntentUpdatedAt = Math.max(
        modelSelectionDisposition?.proposedIntent?.updatedAt ?? 0,
        modelSelectionDisposition?.proposedSelectionV2?.updatedAt ?? 0,
    );
    const persistedModelTransitionActionRequired = React.useMemo(() => {
        const durableRef = modelSelectionDisposition?.proposedSelectionV2?.ref;
        const requestedSelection = selectedTeamCredentialModel
            ?? (durableRef?.source === 'connected_account' ? durableRef : null)
            ?? providerModelSelectionIntent?.selection
            ?? null;
        if (session.active !== true || !requestedSelection) return null;
        if (
            !isTeamCredentialProviderModelPickerValue(requestedSelection)
            && isSessionModelRefSourceBound(requestedSelection)
            && !providersFeatureEnabled
        ) {
            return null;
        }
        if (!modelSelectionDisposition?.selectionTransitionPending) return null;
        return {
            status: 'restart_required' as const,
            requestedSelection,
        };
    }, [
        modelSelectionDisposition,
        providerModelSelectionIntent?.selection,
        providersFeatureEnabled,
        selectedTeamCredentialModel,
        session.active,
    ]);
    // A Team credential selection carries no Provider connection of its own, so
    // the Providers feature never decides whether its pending restart is shown.
    const pendingTransitionSelection = modelTransitionActionRequired?.requestedSelection ?? null;
    const pendingTransitionNeedsProvidersFeature = pendingTransitionSelection === null
        || isTeamCredentialProviderModelPickerValue(pendingTransitionSelection)
        ? false
        : isSessionModelRefSourceBound(pendingTransitionSelection);
    const localExactRestart = modelTransitionActionRequired?.exactRestart;
    const visibleLocalModelTransitionActionRequired =
        (localExactRestart && (localExactRestart.scopeKey !== sessionAccountScopeKey || localExactRestart.sessionId !== sessionId))
            || (pendingTransitionNeedsProvidersFeature && !providersFeatureEnabled)
            ? null
            : modelTransitionActionRequired;
    const effectiveModelTransitionActionRequired =
        visibleLocalModelTransitionActionRequired
        ?? persistedModelTransitionActionRequired;
    const exactConnectedAccountRestart = visibleLocalModelTransitionActionRequired?.exactRestart?.model;
    const modelPublicationRequiresRestart = visibleLocalModelTransitionActionRequired?.status === 'reconciliation_required'
        && visibleLocalModelTransitionActionRequired.failureCause?.retryable === false;
    const observedSelectionAfterPublicationRefusal = modelPublicationRequiresRestart && session.active === true
        ? visibleLocalModelTransitionActionRequired.activeSelection
        : null;
    React.useEffect(() => {
        replaceModelChoice(null);
        setModelTransitionActionRequired(null);
    }, [replaceModelChoice, sessionAccountScopeKey, sessionId]);
    React.useEffect(() => {
        if (!modelTransitionActionRequired || modelTransitionActionRequired.exactRestart) return;
        if (
            durableModelSelectionIntentUpdatedAt
                <= modelTransitionActionRequired.intentBaselineUpdatedAt
        ) {
            return;
        }
        // A durable intent echo cannot settle the active-model publication refusal.
        if (modelPublicationRequiresRestart && modelSelectionDisposition?.selectionTransitionPending) return;
        // Connected Account intents retain only the purpose. While that intent
        // remains, keep its exact target until the runtime publishes the binding.
        if (modelTransitionActionRequired.connectedAccountBinding
            && sessionModelSelectionKey(sessionModelPickerValueFromRef(
                modelSelectionDisposition?.proposedSelectionV2?.ref ?? modelSelectionDisposition?.proposedSelection))
                === sessionModelSelectionKey(modelTransitionActionRequired.requestedSelection) && (
            sessionModelSelectionKey(sessionModelPickerValueFromRef(modelSelectionDisposition?.activeRouteSelection))
                !== sessionModelSelectionKey(modelTransitionActionRequired.requestedSelection)
            || !appliedConnectedAccountBindings.some(binding =>
                sameStrictJsonValue(binding, modelTransitionActionRequired.connectedAccountBinding))
        )) return;
        // Once the durable echo arrives, the disposition owns whether the
        // requested personal or Team route still needs a transition.
        setModelTransitionActionRequired(null);
    }, [durableModelSelectionIntentUpdatedAt, modelPublicationRequiresRestart, modelSelectionDisposition?.selectionTransitionPending,
        modelSelectionDisposition?.activeRouteSelection, modelSelectionDisposition?.proposedSelectionV2,
        modelSelectionDisposition?.proposedSelection, modelTransitionActionRequired, appliedConnectedAccountBindings]);
    // Full Agent Settings belong to deferred details; the retained Session reads its visible policy inputs.
    const settings = useSettingsValues([
        'backendEnabledByTargetKey',
        'favoriteBackendTargetKeysV1',
        'usageLimitRecoverySettingsV1',
        'sessionPermissionModeApplyTiming',
        'connectedServicesDefaultProfileByServiceId',
        'connectedServicesProviderStateSharingSettingsV1',
    ]);
    const currentLifecycleAgentCapabilities = React.useMemo(() => (
        daemonMergedProjection.phase === 'ready'
            ? readCurrentProjectedAgentCapabilities({
                projection: daemonMergedProjection.inputs?.pluginProjectionV2,
                agentId: lifecycleAgentId,
            })
            : null
    ), [
        daemonMergedProjection.inputs?.pluginProjectionV2,
        daemonMergedProjection.phase,
        lifecycleAgentId,
    ]);
    const pendingComposerDocumentOwnerRef = React.useRef<MutableComposerDocumentOwner | null>(null);
    const pendingComposerDocumentOwner = pendingMessageEdit ? pendingComposerDocumentOwnerRef.current : null;
    const pendingComposerTextSource = React.useMemo<ComposerTextSource | null>(() => pendingComposerDocumentOwner ? {
        getPrompt: () => pendingComposerDocumentOwner.read().document.text,
        subscribe: pendingComposerDocumentOwner.observe,
    } : null, [pendingComposerDocumentOwner]);
    const sessionComposerRef = React.useMemo<Extract<ComposerRefV1, { kind: 'session' }>>(
        () => ({ kind: 'session', sessionId }),
        [sessionId],
    );
    const existingSessionComposerOwner = React.useMemo(() => sessionAccountScope && sessionAccountLifetime
        ? createExistingSessionComposerDocumentOwner({
            scope: sessionAccountScope,
            scopeLifetime: sessionAccountLifetime,
            ref: sessionComposerRef,
            isCurrent: sessionAccountLifetime.isCurrent,
        })
        : createEphemeralComposerDocumentOwner({
            ref: sessionComposerRef,
            capabilities: { text: true, references: true, attachments: true, submit: true },
            initialDocument: {
                text: composerTextStore.getPrompt(),
                structuredInputMentions: [],
                composerAttachments: [],
            },
        }), [composerTextStore, sessionAccountLifetime, sessionAccountScope, sessionComposerRef]);
    const readActiveComposerPresentationRevision = React.useCallback(() => {
        const ref = activeComposerRefRef.current;
        const pendingEdit = pendingMessageEditRef.current;
        if (
            ref.kind === 'pendingMessage'
            && ref.sessionId === sessionId
            && pendingEdit?.localId === ref.localId
        ) {
            return pendingComposerDocumentOwnerRef.current?.read().revision
                ?? pendingEdit.document.revision;
        }
        return existingSessionComposerOwner.read().revision;
    }, [existingSessionComposerOwner, sessionId]);
    const actionExecutorOptions = React.useMemo<NonNullable<Parameters<typeof createDefaultActionExecutor>[0]>>(() => ({
        currentAgentCapabilities: currentLifecycleAgentCapabilities,
        ...(sessionAccountScope ? { currentSessionPresentationApply: {
            ...sessionAccountScope,
            sessionId,
            isCurrent: () => composerPresentationMountedRef.current
                && 'sessionId' in activeComposerRefRef.current
                && activeComposerRefRef.current.sessionId === sessionId
                && isBoardPresentationUndoCurrent()
                && sessionAccountLifetime?.isCurrent() === true
                && sessionPresentationApplierRef.current !== null,
            apply: async ({ input, signal }) => {
                signal?.throwIfAborted();
                const composerRef = activeComposerRefRef.current;
                if (!composerPresentationMountedRef.current
                    || !('sessionId' in composerRef) || composerRef.sessionId !== sessionId
                    || !isBoardPresentationUndoCurrent()
                    || !sessionAccountLifetime?.isCurrent()) {
                    return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
                }
                const outcome = sessionPresentationApplierRef.current?.(input.intent);
                if (outcome?.status === 'applied' || outcome?.status === 'unchanged') {
                    return { status: outcome.status, revision: String(readActiveComposerPresentationRevision()) };
                }
                const errorCode = outcome?.status === 'invalidTarget' ? 'current_session_presentation_invalid_target'
                    : outcome?.status === 'notCurrent' ? 'current_session_presentation_not_current'
                    : 'target_unavailable';
                return { ok: false, errorCode, error: errorCode };
            },
        } } : {}),
        resolveServerIdForSessionId: resolveServerIdForSessionIdFromLocalCache,
        openSession: (sid, options) => {
            router.push(buildScopedSessionRouteHref({
                sessionId: sid,
                serverId: options?.serverId
                    ?? (sid === sessionId ? sessionRouteServerId : resolveServerIdForSessionIdFromLocalCache(sid))
                    ?? sessionRouteServerId,
                query: options?.query,
            }) as any);
        },
    }), [
        currentLifecycleAgentCapabilities,
        isBoardPresentationUndoCurrent,
        readActiveComposerPresentationRevision,
        router,
        sessionAccountScope,
        sessionAccountLifetime,
        sessionId,
        sessionRouteServerId,
    ]);
    const actionExecutor = React.useMemo(() => createDefaultActionExecutor(actionExecutorOptions), [actionExecutorOptions]);
    // This device's side question (`/btw`): its chip stands beside the Session's status and opens its surface.
    // Another person's Session is answered on a computer of the asker, so its own computer says nothing here.
    const answersOnSessionMachine = isSessionAccessOwner(session.access, session.accessLevel);
    const sideQuestion = useSessionSideQuestion({
        sessionId, accountLifetime: sessionAccountLifetime, actionExecutor,
        machineOffline: answersOnSessionMachine && machineReachability === 'unreachable',
    });
    const sideQuestionRefusalMachineId = sideQuestion?.kind === 'refused' && answersOnSessionMachine
        ? (controlMachineTarget?.machineId ?? machineId ?? null)
        : null;
    const canWriteSideQuestionAnswer = hasSessionAgentInputAccess(session);
    const sideQuestionEntryScope = !canWriteSideQuestionAnswer && embedded === null && executionRunsEnabled
        ? sessionAccountScope : null;
    const sideQuestionBadge = React.useMemo(() => sideQuestion ? buildSideQuestionStatusBadge(sideQuestion, ({ anchorRef, rowRef, onRequestClose }) => (
        <React.Suspense fallback={null}>
            <SideQuestionSurface
                sideQuestion={sideQuestion}
                sessionId={sessionId}
                serverId={sessionRouteServerId}
                refusalMachineId={sideQuestionRefusalMachineId}
                canWrite={canWriteSideQuestionAnswer}
                anchorRef={rowRef ?? anchorRef}
                chipRef={anchorRef}
                onRequestClose={onRequestClose}
            />
        </React.Suspense>
    )) : sideQuestionEntryScope
        // Without a message field there is no place to type `/btw`, so a reader gets the question itself.
        ? buildSideQuestionEntryBadge(() => openSessionSideQuestionFromComposer({ scope: sideQuestionEntryScope, sessionId }))
        : null, [canWriteSideQuestionAnswer, sideQuestionEntryScope, sessionId, sessionRouteServerId,
        sideQuestion, sideQuestionRefusalMachineId]);
    const resumeActions = useMountedActionExecution(sessionAccountScope ?? sessionRouteServerId, { executorOptions: actionExecutorOptions });
    // Reference search has no Account data, but it is still daemon work scoped to
    // the active Account. Borrow the incumbent lifetime as a currentness fence.
    const composerReferenceAccountLifetime = sessionAccountLifetime;
    // The picker consumes raw lifecycle records only while this mounted composer
    // owns a ready projection. Its query AbortSignal cancels daemon work; this
    // identity fence rejects a result that arrives between projection/focus change
    // and the effect cleanup that supersedes the active query.
    const composerReferenceHostRef = React.useRef<ComposerReferenceSearchHost | null>(null);
    const composerReferenceHost = React.useMemo<ComposerReferenceSearchHost | null>(() => {
        const projection = daemonMergedProjection.inputs?.pluginProjectionV2;
        if (
            daemonMergedProjection.phase !== 'ready'
            || !projection
            || !machineId
        ) {
            return null;
        }
        let host!: ComposerReferenceSearchHost;
        host = {
            machineId,
            serverId: sessionRouteServerId,
            projection,
            pluginUiProjection: daemonMergedProjection.inputs!.pluginUiProjection,
            // Focus is checked when a result arrives: an unfocused surface's results are dropped.
            isCurrent: () => (
                composerReferenceHostRef.current === host
                && readSurfaceFocused()
                && composerReferenceAccountLifetime?.isCurrent() !== false
            ),
        };
        return host;
    }, [
        sessionRouteServerId,
        composerReferenceAccountLifetime,
        daemonMergedProjection.inputs?.pluginProjectionV2,
        daemonMergedProjection.inputs?.pluginUiProjection,
        daemonMergedProjection.phase,
        machineId,
        readSurfaceFocused,
        sessionId,
    ]);
    composerReferenceHostRef.current = composerReferenceHost;
    const composerDropReferenceHostRef = React.useRef<ComposerReferenceSearchHost | null>(null);
    const composerDropReferenceHost = React.useMemo<ComposerReferenceSearchHost | null>(() => {
        const projection = daemonMergedProjection.inputs?.pluginProjectionV2;
        if (daemonMergedProjection.phase !== 'ready' || !projection || !machineId) return null;
        const host: ComposerReferenceSearchHost = {
            machineId, serverId: sessionRouteServerId, projection, pluginUiProjection: daemonMergedProjection.inputs!.pluginUiProjection,
            isCurrent: () => composerDropReferenceHostRef.current === host
                && isActiveComposerPresentationCurrent() && readSurfacePresented(),
        };
        return host;
    }, [daemonMergedProjection.inputs?.pluginProjectionV2, daemonMergedProjection.inputs?.pluginUiProjection, daemonMergedProjection.phase,
        isActiveComposerPresentationCurrent, machineId, readSurfacePresented, sessionRouteServerId]);
    composerDropReferenceHostRef.current = composerDropReferenceHost;
    const isSessionComposerPluginScopeCurrent = React.useCallback(() => (
        composerPresentationMountedRef.current
        && composerRefV1Key(activeComposerRefRef.current)
            === composerRefV1Key(activeComposerRef)
        && readSurfaceFocused()
        && (composerPresentationAccountLifetime === null || composerPresentationAccountLifetime.isCurrent())
    ), [activeComposerRef, composerPresentationAccountLifetime, readSurfaceFocused]);
    const openSessionComposerControlAction = React.useCallback((input: Readonly<{
        controller: PluginContributedActionController;
        action: PluginContributionIdentityV1;
        input?: unknown;
        signal: AbortSignal;
    }>) => {
        fireAndForget(runWithSessionComposerAdmissionReservation(() => (
            openPluginContributedActionSessionReference({
                controller: input.controller,
                action: input.action,
                ...(input.input === undefined ? {} : { input: input.input }),
                signal: input.signal,
            })
        )), { tag: 'SessionView.openComposerControlAction' });
    }, [runWithSessionComposerAdmissionReservation]);
    const openSessionComposerContributedAction = React.useCallback(async (input: Readonly<{
        anchor?: import('@/components/ui/popover').PopoverAnchor;
        controller: PluginContributedActionController;
        action: PluginContributedActionDescriptor;
        signal: AbortSignal;
    }>): Promise<PluginContributedActionOpenOutcome> => {
        const outcome = await runWithSessionComposerAdmissionReservation(() => (
            openPluginContributedAction({
                controller: input.controller,
                action: input.action,
                signal: input.signal,
                anchor: input.anchor,
            })
        ));
        return outcome ?? { kind: 'unavailable', reason: 'submission_in_flight' };
    }, [runWithSessionComposerAdmissionReservation]);
    const composerPluginPresentation = useComposerScopePluginPresentation({
        composer: activeComposerRef,
        physicalTarget: sessionComposerRef,
        resourceContext: sessionComposerRef,
        machineId: machineId ?? null,
        serverId: sessionRouteServerId,
        projectionPhase: daemonMergedProjection.phase,
        projectionInputs: daemonMergedProjection.inputs,
        accountLifetime: composerPresentationAccountLifetime,
        isScopeCurrent: isSessionComposerPluginScopeCurrent,
        attachmentsEnabled: true,
        includeSessionActions: true,
        onOpenControlAction: openSessionComposerControlAction,
        onOpenContributedAction: openSessionComposerContributedAction,
    });
    const composerPluginActionController = composerPluginPresentation.actionController;
    const composerPluginActionScopeSignal = composerPluginPresentation.scopeSignal;
    // Pending drafts retain semantic values only; availability remains projected
    // by the shared current Composer scope.
    const composerAttachmentAvailabilityEntriesById = composerPluginPresentation.attachmentEntriesById;
    const { snapshot: acpCatalog } = useAcpCatalogForServer(sessionRouteServerId);
    const sessionAgentCatalogEntries = React.useMemo(() => {
        return getResolvedBackendCatalogEntries({
            enabledAgentIds,
            acpCatalogSnapshot: acpCatalog?.catalog,
            backendEnabledByTargetKey: settings.backendEnabledByTargetKey,
            discoveredBackendIds: daemonMergedProjection.inputs?.discoveredBackendIds ?? undefined,
            mergedProviderProjectionById: daemonMergedProjection.inputs?.mergedProviderProjectionById ?? null,
            mergedBackendProjectionById: daemonMergedProjection.inputs?.mergedBackendProjectionById ?? null,
        });
    }, [
        daemonMergedProjection.inputs?.discoveredBackendIds,
        daemonMergedProjection.inputs?.mergedBackendProjectionById,
        daemonMergedProjection.inputs?.mergedProviderProjectionById,
        enabledAgentIds,
        acpCatalog,
        settings.backendEnabledByTargetKey,
    ]);
    const currentSessionAgentCatalogEntry = React.useMemo(() => (
        agentId === null
            ? null
            : sessionAgentCatalogEntries.find((entry) => (
                entry.agentId === agentId
                || entry.agentCatalogEntry.qualifiedId === agentId
            ))?.agentCatalogEntry ?? null
    ), [agentId, sessionAgentCatalogEntries]);
    const sessionActionDefaultBackendEntry = React.useMemo(() => {
        const target = resolveSessionActionDefaultTarget(sessionActionDefaultBackend);
        if (!target) return null;
        const selectedTargetKey = resolveBackendTargetKeyV2(target);
        return sessionAgentCatalogEntries.find((entry) => entry.backendTargetKey === selectedTargetKey) ?? null;
    }, [sessionActionDefaultBackend, sessionAgentCatalogEntries]);
    // The embedded arm never mounts a voice surface or affordance, whatever the account enables.
    const reviewCommentsEnabled = useFeatureEnabled('files.reviewComments');
    const usageLimitRecoveryFeatureEnabled = useFeatureEnabled('sessions.usageLimitRecovery', { scopeKind: 'spawn', serverId: sessionRouteServerId });
    // Generalized goal umbrella gate (provider-agnostic). The provider-specific discriminator is the
    // capability gate `supportsEditableSessionGoals` (Codex: app-server mode; Claude: live runner
    // goal-control registration), so this stays a single umbrella flag for all providers.
    const agentGoalsFeatureEnabled = useFeatureEnabled('agents.goals');
    const sessionWorkStateSnapshot = React.useMemo(
        () => readSessionWorkStateFromMetadata(ownerMetadata),
        [ownerMetadata],
    );
    const primaryWorkStateItem = React.useMemo(
        () => readSessionWorkStatePrimaryItemV1(sessionWorkStateSnapshot?.items ?? [], sessionWorkStateSnapshot?.primaryItemId),
        [sessionWorkStateSnapshot],
    );
    const [activeStatusBadgeKey, setActiveStatusBadgeKey] = React.useState<string | null>(null);
    // The side question's open/collapsed state is its own device state, not this local popover key: the strip
    // shows it open by key, and pressing its chip or outside it (or opening another badge) collapses it.
    const sideQuestionRef = React.useRef(sideQuestion);
    sideQuestionRef.current = sideQuestion;
    const changeActiveStatusBadgeKey = React.useCallback((key: string | null) => {
        const current = sideQuestionRef.current;
        if (key === SIDE_QUESTION_STATUS_BADGE_KEY) {
            current?.setOpen(true);
            setActiveStatusBadgeKey(null);
            return;
        }
        if (current?.open) current.setOpen(false);
        setActiveStatusBadgeKey(key);
    }, []);
    const appliedWorkStateRequestKeyRef = React.useRef<number | null>(null);
    React.useEffect(() => {
        if (
            openWorkStateRequestKey === null
            || appliedWorkStateRequestKeyRef.current === openWorkStateRequestKey
        ) return;
        appliedWorkStateRequestKeyRef.current = openWorkStateRequestKey;
        setActiveStatusBadgeKey(SESSION_WORK_STATE_STATUS_BADGE_KEY);
    }, [openWorkStateRequestKey]);
    // Composer banner collapse is owned by ComposerBannerCollapseProvider (mounted above this
    // component) so a banner and the badge that toggles it agree even across subtrees, and so the
    // account-level "remember" preference decides between session-scoped and device-persisted state.
    const usageLimitRecoveryBanner = useComposerBannerCollapse('usageLimitRecovery');
    const staleSessionRunnerBanner = useComposerBannerCollapse('staleSessionRunner');
    const externalTranscriptSnapshotBanner = useComposerBannerCollapse('externalTranscriptSnapshot');
    const agentTransitionOutcomeBanner = useComposerBannerCollapse('agentTransitionOutcome');
    // The last armed-switch outcome that still has something to say.
    //
    // This screen holds the FACT; `continueSessionWithArmedAgent` owns what it
    // MEANS — which recovery is factually safe, whether the draft and the armed
    // row survive, and whether the composer may submit again. A refusal never
    // reaches the daemon at all, so it carries its own already-resolved sentence
    // rather than pretending to be a transition result.
    const [armedContinuationOutcome, setArmedContinuationOutcome] = React.useState<
        | Readonly<{ kind: 'refusal'; message: string; scopeKey: string }>
        | Readonly<{
            kind: 'outcome';
            /**
             * The Session this outcome belongs to. A restored one carries its
             * own, so a screen reused across a route change can never mirror one
             * Session's unsettled switch onto another's composer.
             */
            sessionId: string;
            /** The account/server scope that owned the arm at dispatch time. */
            scopeKey: string;
            result: SessionAgentTransitionResultV1;
            /**
             * The switch that was submitted. Nothing presentational is stored:
             * the labels the banner reads are derived from this and from the
             * Session's current Agent, so a restored outcome cannot come back
             * naming an Agent by a word from an older locale.
             */
            intent: ComposerAgentContinuationIntentV1;
            localId: string;
            /** Canonical Session/message facts have been read since the call returned. */
            reconciled: boolean;
        }>
        | null
    >(null);
    const [resolvedStaleSessionRunnerFingerprint, setResolvedStaleSessionRunnerFingerprint] = React.useState<string | null>(null);
    const [staleSessionRunnerOperationStatus, setStaleSessionRunnerOperationStatus] = React.useState<Readonly<{
        fingerprint: string;
        status: StaleSessionRunnerOperationStatus;
    }> | null>(null);
    const hasWriteAccess = hasSessionAgentInputAccess(session);
    // Changing the model is its own capability: text submission, or an embed credential that grants
    // `session.model.set` on its own (Change model without Send). The server rechecks the exact Action.
    const canSelectModel = hasWriteAccess
        || (!session.historicalContentReadOnly && embedded?.modelSelectionGranted === true && embedded.modelPicker === true);
    // Send keeps its composer, but Resume is offered only to a person who may start this Session; an embed
    // window spends its own grant.
    const canOpenSession = isEmbedWindowContext()
        ? hasWriteAccess && sync.canExecuteEmbedSessionAction(sessionId, 'session.open')
        : canStartSession(session);
    // A visitor's own message starts the chat or waits with Home. A bare Resume fails after the owner stopped the
    // chat, which the frame can't see, so an embed window offers none.
    const offersResume = canOpenSession && !isEmbedWindowContext();
    const sessionMachineRecord = useServerScopedMachine(sessionRouteServerId, typeof machineId === 'string' ? machineId : '');
    const creationManagedRef = sessionManagedCreation && !sessionManagedCreation.ready ? sessionMachineRecord?.managedMachineRef : null;
    const creationMarkHomes = React.useMemo(() => creationManagedRef && sessionRouteServerId ? [sessionRouteServerId] : [],
        [creationManagedRef, sessionRouteServerId]);
    const creationMarkInventory = useManagedMachineInventory(creationMarkHomes, creationManagedRef?.managedId);
    const creationManagedMachine = sessionRouteServerId && creationManagedRef
        ? creationMarkInventory.machinesByServerId[sessionRouteServerId]?.find(row => row.id === creationManagedRef.managedId) : undefined;
    const sessionMachineAccessRemoved = useSessionMachineAccessRemoved(session, sessionRouteServerId);
    const sessionMachineListing = useSessionMachineListing(session, sessionRouteServerId);
    // Reconnect and the existing exact Home AccountChange edge reread native
    // observations; this does not submit Start or introduce a consumer timer.
    const socketConnectionGeneration = useSocketStatus().lastConnectedAt;
    const managedWakeAuthorization = managedWakePresentation.authorization;
    const managedPendingMachine = managedWakePresentation.observation.machine;
    const managedWakeController = useServerScopedMachine(sessionAccountScope?.serverId ?? '',
        managedPendingMachine?.controller?.machineId ?? managedWakeAuthorization?.managedWakeTargetV1?.controller?.machineId ?? '');
    // "Start waiting for you": a stopped Session on a created machine whose Start Ask is open (a Send or Resume filed
    // it). The approval owner decides it; the line names it with Review, and Resume opens it instead of asking again.
    const sessionStartApprovalId = useOpenManagedMachineStartApprovalId(session.active === true ? null
        : managedWakeAuthorization?.managedWakeTargetV1 ?? sessionMachineRecord?.managedMachineRef ?? null);
    const openSessionStartApproval = React.useCallback(() => {
        if (sessionStartApprovalId && sessionRouteServerId) router.push(buildApprovalHref(sessionStartApprovalId, sessionRouteServerId));
    }, [router, sessionRouteServerId, sessionStartApprovalId]);
    // One owner for the managed wake projection, the explicit-stop hold and an in-flight resume: the Inbox's
    // wake row reads the same presentation. A live composer submission owns the moment (`suppressed`).
    const { presentation: pendingActivationPresentation, deliveryFailure: sessionDeliveryFailure, autoResumeAdmission } = useSessionPendingActivationPresentation({
        sessionId, session, ownerMetadata,
        machineReachable: machineReachability === 'unknown' ? null : isMachineReachable,
        canWrite: hasWriteAccess, canStart: canOpenSession, pendingMessages,
        managedWakeProjection: managedWakePresentation.projection,
        suppressed: isComposerSending,
        machineAccessRemoved: sessionMachineAccessRemoved,
    });
    const waitingForOwner = useProjectDashboardOwner(sessionRouteServerId ?? '',
        pendingActivationPresentation?.kind === 'waiting_for_owner' && !pendingActivationPresentation.holdReason ? session.ownerAccountId ?? null : null);
    const waitingForOwnerName = waitingForOwner?.named ? waitingForOwner.displayName : null;
    const [pendingActivationActionBusy, setPendingActivationActionBusy] = React.useState(false);
    const goalControlMachineId = controlMachineTarget?.machineId ?? machineId;
    const goalControlMachineRecord = useMachine(typeof goalControlMachineId === 'string' ? goalControlMachineId : '');
    const daemonGoalControlsSupported = goalControlMachineRecord?.metadata?.daemonSessionGoalControlsSupported === true;
    // Each successful connect stamps a new value, which is exactly the lifetime a
    // continuation inspection may be trusted for.
    const temporaryComputerRecovery = useMaterializedTemporaryComputerSessionRecovery({
        sessionId,
        serverId: sessionRouteServerId,
        sessionPresent: true,
        retrySignal: socketConnectionGeneration,
    });
    // Readable metadata that names no Machine is a settled fact about this Session;
    // unreadable metadata is still resolving and keeps the rows asking.
    const sessionNamesNoMachine = ownerMetadata !== null && !(typeof machineId === 'string' && machineId.length > 0);
    const agentContinuationSource = React.useMemo(() => ({
        currentBackendTargetKey: providerAgentTargetKey,
        // Whether THIS Session's transcript is Happier's or its Agent's own, from
        // the canonical Session-scoped owner. The Agent-level `sessionStorage.direct`
        // capability is a different question — Claude Code and Codex both declare it
        // — so reading it here would block every ordinary Session.
        storageKind: getSessionStorageKind(session),
        canEditSession: hasWriteAccess,
        machinePresence: machineReachability === 'unknown' ? 'unknown' as const
            : machineReachability === 'reachable' ? 'online' as const : 'offline' as const,
        namesNoMachine: sessionNamesNoMachine,
        // The Session's transcript sequence, which only a written transcript
        // record advances. Zero is therefore the one state in which a switch
        // provably carries nothing — and it is read from the Session row the
        // screen already holds rather than from a transcript page that may not
        // be loaded.
        hasConversationToCarry: session.seq > 0,
    }), [hasWriteAccess, machineReachability, providerAgentTargetKey, session, sessionNamesNoMachine]);
    // Reconnects and daemon replacement invalidate continuation answers;
    // unrelated daemon publications and presence heartbeats do not.
    const continuationDaemonGeneration = resolveSessionContinuationDaemonGeneration(sessionMachineRecord);
    const agentContinuationMachine = React.useMemo(() => ({
        machineId: typeof machineId === 'string' && machineId.length > 0 ? machineId : null,
        serverId: sessionRouteServerId,
        connectionGeneration: socketConnectionGeneration,
        daemonGeneration: continuationDaemonGeneration,
    }), [machineId, continuationDaemonGeneration, sessionRouteServerId, socketConnectionGeneration]);
    // What a target Agent's own model/mode/config detail resolves against. Same
    // machine, server and folder as this Session, so the models offered for the
    // target are the models it would actually run with here.
    const agentContinuationTargetDetail = React.useMemo(() => ({
        // The picker's detail contract names this `capabilityServerId`; this
        // Session's Home is the value it takes.
        capabilityServerId: sessionRouteServerId,
        machineId: typeof machineId === 'string' && machineId.length > 0 ? machineId : null,
        cwd: ownerMetadata?.path ?? null,
    }), [sessionRouteServerId, machineId, ownerMetadata?.path]);
    const currentAgentLabel = resolveSessionActionDefaultBackendTitle({
        session,
        fallbackTitle: formatAgentLikeIdForDisplay(agentInputCore?.id ?? agentInputAgentType),
    });
    const managedWakeNames = React.useMemo(() => ({
        controllerName: managedWakeController ? getMachineSentenceName(managedWakeController) : t('common.machine'),
        machineName: managedPendingMachine?.launch?.name ?? (sessionMachineRecord ? getMachineSentenceName(sessionMachineRecord) : t('common.machine')),
        homeName: resolveHomeDisplayLabel(getServerProfileById(sessionAccountScope?.serverId ?? ''), sessionAccountScope?.serverId ?? ''),
        agentName: currentAgentLabel,
    }), [managedWakeController, managedPendingMachine?.launch?.name, sessionMachineRecord, sessionAccountScope?.serverId, currentAgentLabel]);
    // `sessions.agentSwitching` is server-represented and fails closed. The
    // canonical decision runtime reads the server bit as
    // `readServerEnabledBit(...) === true` and applies the catalog's dependency
    // closure, so this is the gate — not a second interpretation beside it. It is
    // read once, here, and handed to the one owner that can arm a switch.
    // Scoped to THIS Session's server, not the sidebar's selection. The switch
    // runs on the Session's machine against its own server; the daemon and
    // server enforce the current decision again before effects. An aggregate
    // over other selected servers would let an
    // unrelated server's setting decide whether this Session may switch Agent.
    const agentSwitchingDecision = useFeatureDecision('sessions.agentSwitching', {
        scopeKind: 'spawn',
        serverId: sessionRouteServerId,
    });
    // Read here rather than beside the composer's other draft work because the
    // armed Agent is a Session draft value like the rest, and the picker below is
    // the one owner that writes it.
    const inSessionAgentPicker = useInSessionAgentPickerControls({
        sessionId,
        accountScope: sessionAccountScope,
        accountScopeRevision: sessionAccountLifetime?.revision ?? null,
        accountScopeIsCurrent: sessionAccountLifetime?.isCurrent ?? null,
        currentAgentId: agentInputAgentType,
        currentAgentLabel,
        currentAgentSessionActive: session.active,
        entries: sessionAgentCatalogEntries,
        favoriteBackendTargetKeys: settings.favoriteBackendTargetKeysV1,
        featureDecision: agentSwitchingDecision,
        source: agentContinuationSource,
        machine: agentContinuationMachine,
        projectionCurrent: daemonMergedProjection.phase === 'ready',
        detail: agentContinuationTargetDetail,
    });
    const onAgentPickerVisibilityChange = React.useCallback((visible: boolean) => {
        inSessionAgentPicker.onAgentPickerVisibilityChange(visible);
        setProviderModelPickerDemanded(visible);
    }, [inSessionAgentPicker.onAgentPickerVisibilityChange]);
    // The Roles rail leads the engine popover: the session's role is a controlled value, and the
    // running Agent decides which roles "Start a new session" (S-5).
    const sessionRolesRail = useSessionRolesRailParams({ sessionId, serverId: sessionRouteServerId, currentAgentTargetKey: providerAgentTargetKey });
    const { composeAgentPickerOptions: composeInSessionAgentPickerOptions } = inSessionAgentPicker;
    const composeAgentPickerOptionsWithRoles = React.useCallback((
        currentAgentOptions: Parameters<typeof composeInSessionAgentPickerOptions>[0],
    ) => [
        buildRolesRailPickerOption(sessionRolesRail),
        ...composeInSessionAgentPickerOptions(currentAgentOptions),
    ], [composeInSessionAgentPickerOptions, sessionRolesRail]);
    const restoredArmedContinuationOutcomeKeyRef = React.useRef<string | null>(null);
    // The sending state paints in a transition, so the live dispatch is named here at the instant it takes custody.
    const liveArmedContinuationLocalIdRef = React.useRef<string | null>(null);
    React.useLayoutEffect(() => {
        const intent = inSessionAgentPicker.armedContinuation
            ?? inSessionAgentPicker.armedContinuationSubmissionIntent;
        const submission = inSessionAgentPicker.armedContinuationSubmission;
        const localId = inSessionAgentPicker.armedContinuationLocalId ?? submission?.localId ?? null;
        if (intent === null || !submission || localId !== submission.localId) {
            restoredArmedContinuationOutcomeKeyRef.current = null;
            return;
        }
        // The live same-mount submission writes its durable snapshot before the
        // transition RPC starts. That ordering protects a remount, but it is not
        // evidence that this mount lost the RPC outcome. While the composer owns
        // the live promise, its spinner is the truthful state; only a later mount
        // with no live submission reconstructs outcome_unknown from the snapshot.
        if (isComposerSending || liveArmedContinuationLocalIdRef.current === submission.localId) return;
        // A nested submission proves a transition left this mount, but carries no
        // daemon result to replay. Establish the same mount-local unknown outcome
        // the RPC path records before this composer can accept input, so the
        // existing disposition/reconciliation owner holds sends until canonical
        // custody has been read.
        const key = `${sessionAccountScopeKey}\u0000${sessionId}\u0000${submission.localId}`;
        const outcome = armedContinuationOutcome;
        const outcomeIsCurrent = outcome !== null
            && outcome.scopeKey === sessionAccountScopeKey
            && (outcome.kind === 'refusal' || outcome.sessionId === sessionId);
        if (outcomeIsCurrent || restoredArmedContinuationOutcomeKeyRef.current === key) return;
        restoredArmedContinuationOutcomeKeyRef.current = key;
        setArmedContinuationOutcome({
            kind: 'outcome',
            sessionId,
            scopeKey: sessionAccountScopeKey,
            result: { type: 'outcome_unknown', localId: submission.localId },
            intent,
            localId: submission.localId,
            reconciled: false,
        });
    }, [
        sessionAccountScopeKey,
        armedContinuationOutcome,
        inSessionAgentPicker.armedContinuation,
        inSessionAgentPicker.armedContinuationLocalId,
        inSessionAgentPicker.armedContinuationSubmission,
        inSessionAgentPicker.armedContinuationSubmissionIntent,
        isComposerSending,
        sessionId,
    ]);
    // The armed target, resolved once against the same catalog the rail offered
    // it from. The send control names it and the send path carries it, so both
    // read one value rather than each deriving its own label.
    const armedContinuationTarget = React.useMemo(() => {
        const intent = inSessionAgentPicker.armedContinuation;
        if (intent === null) return null;
        const entry = sessionAgentCatalogEntries.find((catalogEntry) => (
            catalogEntry.backendTargetKey === inSessionAgentPicker.agentPickerSelectedOptionId
            && catalogEntry.agentId === intent.selection.agentId
        ));
        const agentCatalogEntry = entry?.agentCatalogEntry;
        const identity = agentCatalogEntry?.identity ?? (agentCatalogEntry ? parseQualifiedPluginContributionKey(agentCatalogEntry.qualifiedId) : null);
        return {
            agentId: intent.selection.agentId,
            authoringTarget: agentCatalogEntry && identity ? {
                agentId: agentCatalogEntry.agentId,
                agentIdentity: identity,
                connectedAccounts: agentCatalogEntry.connectedAccounts,
            } : null,
            backendTargetKey: inSessionAgentPicker.agentPickerSelectedOptionId ?? undefined,
            label: entry?.title ?? intent.selection.agentId,
            agentCatalogEntry: entry?.agentCatalogEntry ?? null,
            sessionModeDescriptor: agentCatalogEntry?.sessionModeDescriptor ?? null,
            agentIdentity: entry?.agentCatalogEntry?.identity ?? null,
            connectedAccounts: entry?.agentCatalogEntry?.connectedAccounts ?? [],
            // The picker's own words for the chosen model, so the composer's engine
            // chip names it exactly as the row the reader just tapped did.
            modelLabel: inSessionAgentPicker.armedContinuationModelLabel,
        };
    }, [
        inSessionAgentPicker.armedContinuation,
        inSessionAgentPicker.armedContinuationModelLabel,
        inSessionAgentPicker.agentPickerSelectedOptionId,
        sessionAgentCatalogEntries,
    ]);
    const providerSupportsEditableSessionGoals = React.useMemo(
        () => agentId ? supportsEditableSessionGoals({ agentId, session, daemonGoalControlsSupported }) : false,
        [agentId, daemonGoalControlsSupported, session],
    );
    const canEditSessionGoals = React.useMemo(
        () => !externalSessionOperationShell.blocksNewOperation && isSessionGoalEditingAvailable({
            providerSupportsEditableGoals: providerSupportsEditableSessionGoals,
            goalsFeatureEnabled: agentGoalsFeatureEnabled,
            hasWriteAccess,
        }),
        [agentGoalsFeatureEnabled, externalSessionOperationShell.blocksNewOperation, hasWriteAccess, providerSupportsEditableSessionGoals],
    );
    // Provider goal-action capability profile for the "Set goal" form (no goal item yet). Lets a
    // provider (e.g. Claude) restrict the control surface to edit/clear, hiding the Codex-only budget
    // editor before any native goal exists (QA-CHIP-2). The registry has already intersected
    // provider semantics with runtime reachability.
    const sessionGoalActionCapabilityProfile = React.useMemo(
        () => (agentId
            ? resolveSessionGoalActionCapabilityProfile({ agentId, session, daemonGoalControlsSupported })
            : null),
        [agentId, daemonGoalControlsSupported, session],
    );
    // The Goal control's continuation owner (FIN 04 §5.5): this session, the machine whose daemon owns
    // its triggers, and whether its opened runtime keeps going on its own.
    const sessionNativeGoalOwner = resolveSessionNativeGoalOwner(session);
    const sessionGoalAgentLabel = agentCore ? formatAgentLikeIdForDisplay(agentCore.id) : (agentId ? formatAgentLikeIdForDisplay(agentId) : '');
    const sessionGoalContinuation = React.useMemo(() => ({
        sessionId,
        machineId: typeof goalControlMachineId === 'string' ? goalControlMachineId : null,
        nativeGoalOwner: sessionNativeGoalOwner,
        agentLabel: sessionGoalAgentLabel,
    }), [goalControlMachineId, sessionGoalAgentLabel, sessionId, sessionNativeGoalOwner]);
    // Retained workspace destinations stay mounted while hidden. Their observers retire with presentation,
    // independently of keyboard focus. The caller keeps its identity across a hide and show: hiding aborts
    // its current signal and showing starts a fresh one, so a switch renders nothing here. An operation
    // keeps the signal it started with (`callerSignal`), so a later show never revives it.
    const sessionViewCaller = React.useMemo(() => {
        let controller = new AbortController();
        let retired = false;
        if (!presence.get().presented) controller.abort();
        return {
            get signal(): AbortSignal { return controller.signal; },
            abort: () => { retired = true; controller.abort(); },
            present: (presented: boolean) => {
                if (retired) return;
                if (!presented) controller.abort();
                else if (controller.signal.aborted) controller = new AbortController();
            },
        };
    }, [presence, sessionAccountLifetime, sessionId]);
    React.useEffect(() => {
        const retirement = sessionAccountLifetime?.onRetire(() => sessionViewCaller.abort());
        const unfollow = followSignal(surfacePresentationSignal, sessionViewCaller.present);
        return () => {
            unfollow();
            retirement?.dispose();
            sessionViewCaller.abort();
        };
    }, [sessionAccountLifetime, sessionViewCaller, surfacePresentationSignal]);
    const setSessionGoalForView = React.useCallback(
        async (request: SessionWorkStateGoalSetRequest, signal?: AbortSignal): Promise<SessionWorkStateOperationResult> => {
            if (!sessionAccountScope || !sessionAccountLifetime?.isCurrent()) {
                return {
                    ok: false as const,
                    error: 'Session Account authority is unavailable',
                };
            }
            const cancellation = mergeAbortSignals([sessionViewCaller.signal, signal]);
            try {
                const result = await actionExecutor.execute('session.goal.set', { sessionId, ...request }, {
                    surface: 'ui',
                    defaultSessionId: sessionId,
                    serverId: sessionAccountScope.serverId,
                    signal: cancellation.signal,
                });
                return readGoalOperationResult(result.ok ? result.result : result);
            } finally {
                cancellation.dispose();
            }
        },
        [actionExecutor, sessionAccountLifetime, sessionAccountScope, sessionViewCaller, sessionId],
    );
    const clearSessionGoalForView = React.useCallback(
        async (): Promise<SessionWorkStateOperationResult> => {
            if (!sessionAccountScope || !sessionAccountLifetime?.isCurrent()) {
                return {
                    ok: false as const,
                    error: 'Session Account authority is unavailable',
                };
            }
            // Native Goal removal can retire the editor before this compound
            // Action detaches Keep going. Presentation must not cancel it;
            // the Action owns Account lifetime and the complete mutation.
            const result = await actionExecutor.execute('session.goal.clear', { sessionId }, {
                surface: 'ui',
                defaultSessionId: sessionId,
                serverId: sessionAccountScope.serverId,
            });
            return readGoalOperationResult(result.ok ? result.result : result);
        },
        [actionExecutor, sessionAccountLifetime, sessionAccountScope, sessionId],
    );
    // UIW1 live workflow activity and the managed Workflow Runs whose provenance is this Session
    // (`originSessionId` is the canonical Run-list filter; the Session does not own these Runs and they
    // stay inspectable in Workflows after it ends). Both are read once, by the Work sources owner the
    // focused surface mounts above this view.
    const sessionWorkSources = useSessionWorkSources();
    const sessionWorkflowActivity = sessionWorkSources?.workflowActivity ?? EMPTY_SESSION_WORKFLOW_ACTIVITY;
    const sessionManagedWorkflowRuns = sessionWorkSources?.managedRuns ?? IDLE_SESSION_MANAGED_WORKFLOW_RUNS;
    // The badge's managed half. Observed activity has a headline and managed
    // Runs do not, so a managed-only Session had no badge — and therefore no
    // reachable popover — until this signal existed. The two lifecycles stay
    // two counts; neither owner interprets the other's.
    const sessionManagedWorkflowSignal = React.useMemo(
        () => summarizeSessionManagedWorkflowRuns(sessionManagedWorkflowRuns),
        [sessionManagedWorkflowRuns],
    );
    const openManagedWorkflowRun = React.useCallback((runId: string, invocationId?: string) => {
        if (invocationId !== undefined && sessionAccountLifetime?.isCurrent() !== true) return;
        router.push((invocationId === undefined
            ? createWorkflowRunRoute(runId, sessionRouteServerId)
            : createWorkflowInvocationRoute(runId, invocationId, sessionRouteServerId)) as never);
    }, [router, sessionAccountLifetime, sessionRouteServerId]);
    const botWorkFace = React.useMemo(() => readSessionBotFaceFacts(session, sessionRouteServerId), [session, sessionRouteServerId]);
    const openSessionWork = useOpenSessionAgents({ target: { sessionId, serverId: sessionRouteServerId },
        pane: embedded ? undefined : pane ?? undefined });
    const workProjection = sessionWorkSources?.projection;
    const workSummary = workProjection?.summary;
    // The popover names the workers as Work groups them.
    const workWorkers = React.useMemo(() => {
        if (!workProjection) return NO_WORK_WORKERS;
        const groups = groupWorkByState(workProjection);
        return { needsYou: groups.needsYou, running: groups.working };
    }, [workProjection]);
    const workScheduleAddress = React.useMemo(
        () => showAutomations ? normalizeSessionAddress(sessionRouteServerId, sessionId) ?? undefined : undefined,
        [sessionId, sessionRouteServerId, showAutomations],
    );
    const workOverview = React.useMemo(() => ({
        needsYou: workWorkers.needsYou,
        running: workWorkers.running,
        onOpenWork: openSessionWork,
        scheduleAddress: workScheduleAddress,
    }), [openSessionWork, workScheduleAddress, workWorkers]);
    const canPauseBot = botWorkFace !== null && isSessionAccessOwner(session.access, session.accessLevel);
    const botPaused = botWorkFace?.monochrome === true;
    const toggleBotPause = React.useCallback(() => {
        fireAndForget(sessionDisplayActions.setBotPausedAt(sessionId, botPaused ? null : Date.now(), { serverId: sessionRouteServerId })
            .then(result => {
                if (!result.ok) alertActionFailure({ reason: result.error, code: result.errorCode ?? null });
            }), { tag: 'SessionView.botPause' });
    }, [botPaused, sessionId, sessionRouteServerId]);
    const botWorkHeader = React.useMemo(() => {
        if (!botWorkFace) return undefined;
        const name = sessionDisplayTitle(session, sessionRouteServerId);
        const summary = ownerMetadata?.summary?.text?.trim();
        return { name, face: botWorkFace, paused: botPaused, onOpenWork: openSessionWork,
            ...(summary && summary !== name ? { purpose: summary } : {}),
            ...(canPauseBot ? { onTogglePause: toggleBotPause } : {}) };
    }, [botPaused, botWorkFace, canPauseBot, openSessionWork, ownerMetadata?.summary?.text, session, sessionRouteServerId, toggleBotPause]);
    const hasWorkOverview = botWorkHeader !== undefined || (workSummary?.outstanding ?? 0) > 0;
    // UIW2: the SINGLE compact above-AgentInput badge seam. Goal/task/todo priority is delegated to
    // the protocol resolver inside `resolveSessionActivityStatusBadgePresentation`; workflow headline
    // composition is layered on top. There is no second badge path that recomputes priority.
    const sessionWorkStateBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => {
        const presentation = resolveSessionActivityStatusBadgePresentation({
            workStateSnapshot: sessionWorkStateSnapshot,
            workflowHeadline: sessionWorkflowActivity.headline,
            loadedWorkflowRunsById: sessionWorkflowActivity.loadedRunsById,
            managedWorkflowRuns: sessionManagedWorkflowSignal,
            activeStatusBadgeKey,
            editableGoal: canEditSessionGoals,
            translateWorkState: t,
            translateWorkflow: {
                goalActive: () => t('session.workState.workflow.goalActive'),
                goalLabel: (params) => t('session.workState.workflow.goalLabel', params),
                workflowAgentsFallback: (params) => t('session.workState.workflow.agentsFallback', params),
                workflowBare: () => t('session.workState.workflow.bare'),
                workflowPhaseLabel: (params) => t('session.workState.workflow.phaseLabel', params),
                workflowsPlural: (params) => t('session.workState.workflow.plural', params),
                workflowsPluralWithAgents: (params) => t('session.workState.workflow.pluralWithAgents', params),
                join: (params) => t('session.workState.workflow.join', params),
                // The canonical Workflow attention word, reused verbatim rather
                // than a second phrasing for the same fact.
                managedNeedsYou: () => t('workflows.run.needsYou'),
            },
        });
        if (!presentation && !hasWorkOverview) return [];
        // Work's own line (lab S2 "2 need you · 2 still working"): the fact that needs the person keeps its attention ink.
        const workSegments = workSummary && workSummary.outstanding > 0
            ? describeWorkPaneLine(workSummary).map((segment): AgentInputStatusBadgeLabelSegment => typeof segment === 'string'
                ? segment : 'attention' in segment ? { text: segment.text, attention: true } : segment.text)
            : undefined;
        const workLabel = workSegments
            ? joinHappierFacts(...workSegments.map((segment) => typeof segment === 'string' ? segment : segment.text))
            : undefined;
        const iconName: IconName = presentation?.iconKind === 'goal'
            ? 'crosshair'
            : presentation?.iconKind === 'workflow'
                ? 'graph'
                : presentation?.iconKind === 'permission'
                    ? 'warning-circle'
                    : 'list';
        return [{
            key: SESSION_WORK_STATE_STATUS_BADGE_KEY,
            // A work item stands beside the status on the left, as in 0.2 (owner 2026-11-11).
            placement: 'withStatus',
            label: joinHappierFacts(presentation?.label, workLabel) || t('sessionWork.title'),
            ...(workSegments ? { labelSegments: [...(presentation?.label ? [presentation.label] : []), ...workSegments] } : {}),
            testID: 'session-work-state-status-badge',
            accessibilityLabel: t('session.workState.accessibilityLabel'),
            tone: presentation?.tone,
            // Work's line alone reads as quiet text whose one attention fact speaks (lab S2); a goal or workflow keeps its own emphasis.
            emphasis: presentation?.emphasis ?? (workSegments ? 'quiet' : undefined),
            // A Bot's work line leads with its face (lab session-orchestration S2); other Sessions keep the glyph.
            icon: botWorkHeader
                ? () => <SessionBotFace facts={botWorkHeader.face} size={16} motion={false} />
                : (tint) => <Icon name={iconName} size={14} color={tint} />,
            renderPopover: ({ open, anchorRef, onRequestClose }) => (
                <SessionWorkStatePopover
                    open={open}
                    anchorRef={anchorRef}
                    snapshot={sessionWorkStateSnapshot}
                    workflowActivity={sessionWorkflowActivity}
                    managedWorkflowRuns={sessionManagedWorkflowRuns}
                    onOpenManagedWorkflowRun={openManagedWorkflowRun}
                    editableGoal={canEditSessionGoals}
                    anchorNamesGoalStatus={presentation?.namesGoalStatus === true}
                    bot={botWorkHeader}
                    work={workOverview}
                    goalActionCapabilityProfile={sessionGoalActionCapabilityProfile}
                    onRequestClose={onRequestClose}
                    onSetGoal={canEditSessionGoals ? setSessionGoalForView : undefined}
                    onClearGoal={canEditSessionGoals ? clearSessionGoalForView : undefined}
                />
            ),
        }];
    }, [activeStatusBadgeKey, botWorkHeader, canEditSessionGoals, clearSessionGoalForView, hasWorkOverview, openManagedWorkflowRun, sessionGoalActionCapabilityProfile, sessionManagedWorkflowRuns, sessionManagedWorkflowSignal, sessionWorkStateSnapshot, sessionWorkflowActivity, setSessionGoalForView, workOverview, workSummary]);
    const usageLimitRecoverySettings: UsageLimitRecoverySettings = React.useMemo(() => {
        return normalizeUsageLimitRecoverySettings(settings.usageLimitRecoverySettingsV1);
    }, [settings.usageLimitRecoverySettingsV1]);
    const ownsSession = isSessionAccessOwner(session.access, session.accessLevel);
    // The owner's metadata stays with the owner; a guest reads the wait the Session shares with them.
    const guestWithoutOwnerMetadata = !ownsSession && ownerMetadata == null;
    const usageLimitRecoveryMetadata = guestWithoutOwnerMetadata ? session.metadata : ownerMetadata;
    const usageLimitRecoveryState = React.useMemo(
        () => guestWithoutOwnerMetadata ? readSessionUsageLimitWaitFromMetadata(usageLimitRecoveryMetadata)
            : readSessionUsageLimitRecoveryFromMetadata(usageLimitRecoveryMetadata),
        [guestWithoutOwnerMetadata, usageLimitRecoveryMetadata],
    );
    const guestMayUseSessionComputer = hasWriteAccess && readSharedSessionMachineId(session) !== null;
    const usageLimitRecoveryGuest = React.useMemo(() => guestWithoutOwnerMetadata
        ? { maySteer: hasWriteAccess, mayUseComputer: guestMayUseSessionComputer, sessionActive: session.active === true } : undefined,
    [guestMayUseSessionComputer, guestWithoutOwnerMetadata, hasWriteAccess, session.active]);
    const staleSessionRunnerMachineId = sessionRunnerRuntimeStatusMachineId;
    const staleSessionRunnerMetadata = React.useMemo(() => {
        const targetMachineId = typeof staleSessionRunnerMachineId === 'string'
            ? staleSessionRunnerMachineId.trim()
            : '';
        const fetchedState = sessionRunnerRuntimeStatus
            && sessionRunnerRuntimeStatus.serverId === sessionRouteServerId
            && sessionRunnerRuntimeStatus.sessionId === sessionId
            && sessionRunnerRuntimeStatus.machineId === targetMachineId
            ? sessionRunnerRuntimeStatus.state
            : null;
        if (!fetchedState) return ownerMetadata;
        return {
            ...(ownerMetadata ?? {}),
            [SESSION_RUNNER_RUNTIME_METADATA_KEY]: fetchedState,
        };
    }, [
        ownerMetadata,
        sessionId,
        sessionRouteServerId,
        sessionRunnerRuntimeStatus,
        staleSessionRunnerMachineId,
    ]);
    const staleSessionRunnerRuntimeState = React.useMemo(
        () => readStaleSessionRunnerRuntimeState({
            metadata: staleSessionRunnerMetadata,
            sessionActive: session.active,
            sessionId,
            machineId: staleSessionRunnerMachineId,
        }),
        [session.active, sessionId, staleSessionRunnerMachineId, staleSessionRunnerMetadata],
    );
    const usageLimitRecoveryResetAtMs = React.useMemo(() => readUsageLimitRecoveryResetAtMs({
        issue: session.lastRuntimeIssue ?? null,
        recoveryState: usageLimitRecoveryState,
    }), [session.lastRuntimeIssue, usageLimitRecoveryState]);
    const [usageLimitRecoveryNowMs, setUsageLimitRecoveryNowMs] = React.useState(() => nowServerMs());
    const [usageLimitRecoveryOperationStatus, setUsageLimitRecoveryOperationStatus] = React.useState<Readonly<{
        issueFingerprint: string;
        status: UsageLimitRecoveryOperationStatus;
    }> | null>(null);
    const [usageLimitRecoveryPendingAction, setUsageLimitRecoveryPendingAction] = React.useState<SessionUsageLimitRecoveryActionKind | null>(null);
    const usageLimitRecoveryPendingActionRef = React.useRef(false);
    const usageLimitRecoveryActionsDisabled = usageLimitRecoveryPendingAction !== null;
    const handleUsageLimitRecoveryResumeNowRef = React.useRef<((opts?: { silent?: boolean }) => Promise<boolean>) | null>(null);
    const usageLimitRecoveryOperations = React.useMemo(() => readAgentSessionUsageLimitRecoveryOperations({
        agentId: resolveAgentIdFromFlavor(session.lastRuntimeIssue?.agentId) ?? lifecycleAgentId,
        metadata: usageLimitRecoveryMetadata,
        sessionActive: session.active === true,
        limitedAccount: session.lastRuntimeIssue?.usageLimit?.connectedService,
        currentAgentCapabilities: currentLifecycleAgentCapabilities,
    }), [currentLifecycleAgentCapabilities, lifecycleAgentId, session.active, session.lastRuntimeIssue?.agentId,
        session.lastRuntimeIssue?.usageLimit?.connectedService, usageLimitRecoveryMetadata]);
    // Without its person's sign-in the computer can't open the part of the Session a wait is kept in.
    const keepsNoUsageLimitWait = !usageLimitRecoveryGuest && isMachineStartedByWaitingInput(sessionMachineRecord);
    const canCheckUsageLimitNow = !keepsNoUsageLimitWait && usageLimitRecoveryOperations.includes('checkNow');
    const nativeResetCreditOperationSupported = usageLimitRecoveryOperations.includes('consumeResetCredit');
    const resetCreditMachineCustodianId = useServerScopedMachine(
        sessionRouteServerId,
        hasWriteAccess && ownsSession && nativeResetCreditOperationSupported
            ? controlMachineTarget?.machineId : null,
        machine => machine?.access?.custodian.accountId,
    );
    React.useEffect(() => {
        const refreshNow = () => setUsageLimitRecoveryNowMs(nowServerMs());
        refreshNow();

        if (usageLimitRecoveryResetAtMs === null) return;
        const delayMs = usageLimitRecoveryResetAtMs - nowServerMs();
        if (delayMs <= 0 || delayMs > MAX_USAGE_LIMIT_RECOVERY_READY_TIMER_MS) return;

        const timer = setTimeout(refreshNow, delayMs);
        return () => {
            clearTimeout(timer);
        };
    }, [sessionId, usageLimitRecoveryResetAtMs]);
    const hasInterruptedWorkToResume = session.active !== true;
    // The Session's provider usage (quota source, recovery credits, gauge) has one owner,
    // shared with the Session Companion; the composer consumes its result.
    const sessionProviderUsage = useSessionProviderUsage({
        session,
        serverId: sessionRouteServerId,
        agentId,
        activeModelId: providerModelSelection?.ref.modelId ?? modelMode,
    });
    const {
        quotaProfileIdentity: connectedServiceQuotaProfileIdentity,
        quotaProfileKey: connectedServiceQuotaProfileKey,
        quotaSnapshot: connectedServiceQuotaSnapshot,
        recoveryCredits: usageLimitRecoveryCredits,
        applyRecoveryCreditSnapshot,
    } = sessionProviderUsage;
    const quotaResetActionsSettings = useSetting('actionsSettingsV1');
    const quotaResetActionAvailable = resolveActionSurfaceAvailability({
        actionId: CONNECTED_SERVICES_QUOTA_RESET_ACTION_ID_V1, surface: 'ui', settings: quotaResetActionsSettings,
    }).available;
    const quotaResetMachineId = quotaResetActionAvailable && hasWriteAccess
        && connectedServiceQuotaProfileIdentity && connectedServiceQuotaProfileKey && usageLimitRecoveryCredits
        ? controlMachineTarget?.machineId : undefined;
    const quotaResetMachineIsShared = useServerScopedMachine(
        sessionRouteServerId, quotaResetMachineId, machine => machine?.isShared,
    );
    const connectedQuotaResetOffer = React.useMemo(() => quotaResetMachineId && usageLimitRecoveryCredits
        ? readSessionQuotaResetOffer(usageLimitRecoveryCredits, usageLimitRecoveryNowMs, {
            machineId: quotaResetMachineId, sessionId, isShared: quotaResetMachineIsShared,
        })
        : null, [quotaResetMachineId, quotaResetMachineIsShared, sessionId,
        usageLimitRecoveryCredits, usageLimitRecoveryNowMs]);
    const nativeRecoveryIssue = sessionRuntimeStatusSource.lastRuntimeIssue;
    const currentIssueAuth = resetCreditMachineCustodianId && nativeRecoveryIssue && usageLimitRecoveryState
        && isSessionUsageLimitRecoveryForIssue(nativeRecoveryIssue, usageLimitRecoveryState)
        && 'selectedAuth' in usageLimitRecoveryState ? usageLimitRecoveryState.selectedAuth.kind : null;
    const nativeResetCreditAuth = currentIssueAuth === null || currentIssueAuth === 'native';
    const nativeSessionBinding = sessionProviderUsage.usageAccount.status === 'not_connected'
        // Retained native Sessions may lack a binding. Only use recovery evidence for this exact issue.
        || (sessionProviderUsage.usageAccount.status === 'unknown'
            && ownerMetadata?.connectedServices == null && currentIssueAuth === 'native');
    const canConsumeRuntimeResetCredit = resetCreditMachineCustodianId !== undefined
        && resetCreditMachineCustodianId === sessionAccountScope?.accountId
        && nativeResetCreditAuth && nativeSessionBinding;
    const [presentedAccountUsageReset, setPresentedAccountUsageReset] = React.useState<Readonly<{
        caller: typeof sessionViewCaller;
        profileKey: string;
        machineId: string;
        previousObservationAtMs: number | null;
        outcome: UnconfirmedAccountUsageReset;
    }> | null>(null);
    const lastConnectedQuotaObservationAtMs = connectedServiceQuotaSnapshot?.fetchedAt ?? null;
    const newestConnectedQuotaObservationAtMs = React.useRef(lastConnectedQuotaObservationAtMs);
    React.useLayoutEffect(() => { newestConnectedQuotaObservationAtMs.current = lastConnectedQuotaObservationAtMs; }, [lastConnectedQuotaObservationAtMs]);
    const currentAccountUsageReset = presentedAccountUsageReset?.caller === sessionViewCaller
        && presentedAccountUsageReset.profileKey === connectedServiceQuotaProfileKey ? presentedAccountUsageReset : null;
    const accountUsageResetQuotaUpdated = currentAccountUsageReset !== null && hasNewRecoveryCreditObservation(
        readFreshRecoveryCreditObservationTime({
            ...presentConnectedServiceQuotaFreshness(connectedServiceQuotaSnapshot, Date.now()),
            recoveryCredits: connectedServiceQuotaSnapshot?.recoveryCredits,
        }),
        currentAccountUsageReset.previousObservationAtMs,
    );
    const accountUsageResetOutcome = accountUsageResetQuotaUpdated ? null : currentAccountUsageReset?.outcome ?? null;
    const accountUsageResetUnconfirmed = accountUsageResetOutcome !== null;
    React.useEffect(() => {
        if (accountUsageResetQuotaUpdated) setPresentedAccountUsageReset(null);
    }, [accountUsageResetQuotaUpdated]);
    const [accountUsageResetWait, setAccountUsageResetWait] = React.useState<Readonly<{
        caller: typeof sessionViewCaller;
        controller: AbortController;
    }> | null>(null);
    const activeAccountUsageResetWait = accountUsageResetWait?.caller === sessionViewCaller ? accountUsageResetWait : null;
    const accountUsageResetWaiting = activeAccountUsageResetWait !== null;
    const canConsumeSessionResetCredit = !accountUsageResetUnconfirmed
        && (canConsumeRuntimeResetCredit || connectedQuotaResetOffer !== null);
    // Runtime facts come from the live runtime source: the shell Session keeps its identity across a turn's activity.
    const baseUsageLimitRecoveryPresentation = React.useMemo(() => buildSessionUsageLimitRecoveryPresentation({
        machineReachable: isMachineReachable,
        featureEnabled: usageLimitRecoveryFeatureEnabled,
        lastRuntimeIssue: sessionRuntimeStatusSource.lastRuntimeIssue ?? null,
        latestTurnStatus: sessionRuntimeStatusSource.latestTurnStatus ?? null,
        recoveryState: usageLimitRecoveryState,
        operationStatus: null,
        checkNowSupported: canCheckUsageLimitNow,
        canConsumeResetCredit: canConsumeSessionResetCredit,
        guest: usageLimitRecoveryGuest,
        keepsNoWait: keepsNoUsageLimitWait,
        recoveryCredits: usageLimitRecoveryCredits,
        runtimeWorking: sessionStatus.state === 'thinking',
        hasActivityAfterRuntimeIssue: sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue,
        hasInterruptedWorkToResume,
        nowMs: usageLimitRecoveryNowMs,
        settings: usageLimitRecoverySettings,
        translate: translateUsageLimitRecoveryPresentationKey,
    }), [
        isMachineReachable,
        sessionRuntimeStatusSource.lastRuntimeIssue,
        sessionRuntimeStatusSource.latestTurnStatus,
        sessionRuntimeStatusSource.latestTurnStatusObservedAt,
        sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue,
        sessionStatus.state,
        hasInterruptedWorkToResume,
        canCheckUsageLimitNow,
        canConsumeSessionResetCredit,
        usageLimitRecoveryFeatureEnabled,
        usageLimitRecoveryNowMs,
        usageLimitRecoveryCredits,
        usageLimitRecoverySettings,
        usageLimitRecoveryGuest,
        keepsNoUsageLimitWait,
        usageLimitRecoveryState,
    ]);
    const activeUsageLimitRecoveryOperationStatus = usageLimitRecoveryOperationStatus
        && baseUsageLimitRecoveryPresentation?.issueFingerprint === usageLimitRecoveryOperationStatus.issueFingerprint
        ? usageLimitRecoveryOperationStatus.status
        : null;
    const usageLimitRecoveryPresentation = React.useMemo(() => buildSessionUsageLimitRecoveryPresentation({
        machineReachable: isMachineReachable,
        featureEnabled: usageLimitRecoveryFeatureEnabled,
        lastRuntimeIssue: sessionRuntimeStatusSource.lastRuntimeIssue ?? null,
        latestTurnStatus: sessionRuntimeStatusSource.latestTurnStatus ?? null,
        recoveryState: usageLimitRecoveryState,
        operationStatus: activeUsageLimitRecoveryOperationStatus,
        checkNowSupported: canCheckUsageLimitNow,
        canConsumeResetCredit: canConsumeSessionResetCredit,
        guest: usageLimitRecoveryGuest,
        keepsNoWait: keepsNoUsageLimitWait,
        recoveryCredits: usageLimitRecoveryCredits,
        runtimeWorking: sessionStatus.state === 'thinking',
        hasActivityAfterRuntimeIssue: sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue,
        hasInterruptedWorkToResume,
        nowMs: usageLimitRecoveryNowMs,
        settings: usageLimitRecoverySettings,
        translate: translateUsageLimitRecoveryPresentationKey,
    }), [
        isMachineReachable,
        activeUsageLimitRecoveryOperationStatus,
        sessionRuntimeStatusSource.lastRuntimeIssue,
        sessionRuntimeStatusSource.latestTurnStatus,
        sessionRuntimeStatusSource.latestTurnStatusObservedAt,
        sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue,
        sessionStatus.state,
        hasInterruptedWorkToResume,
        canCheckUsageLimitNow,
        canConsumeSessionResetCredit,
        usageLimitRecoveryFeatureEnabled,
        usageLimitRecoveryNowMs,
        usageLimitRecoveryCredits,
        usageLimitRecoverySettings,
        usageLimitRecoveryGuest,
        keepsNoUsageLimitWait,
        usageLimitRecoveryState,
    ]);
    const visibleUsageLimitRecoveryPresentation = usageLimitRecoveryBanner.collapsed
        ? null
        : usageLimitRecoveryPresentation;
    const nativeResetCreditOffered = canConsumeRuntimeResetCredit
        && usageLimitRecoveryPresentation?.banner.secondaryActions.some(action => action.kind === 'consume_reset_credit') === true;
    const canManageSessionMachine = canManageMachine(sessionMachineRecord);
    const staleSessionRunnerBasePresentation = React.useMemo(() => (
        staleSessionRunnerRuntimeState
            ? buildStaleSessionRunnerNoticePresentation({
                runtimeState: staleSessionRunnerRuntimeState,
                operationStatus: null,
                translate: tLoose,
                canManageMachine: canManageSessionMachine,
            })
            : null
    ), [canManageSessionMachine, staleSessionRunnerRuntimeState]);
    const staleSessionRunnerFingerprint = staleSessionRunnerBasePresentation?.fingerprint ?? null;
    const staleSessionRunnerNoticeResolved = Boolean(
        resolvedStaleSessionRunnerFingerprint
        && resolvedStaleSessionRunnerFingerprint === staleSessionRunnerFingerprint
    );
    React.useEffect(() => {
        if (!resolvedStaleSessionRunnerFingerprint) return;
        if (resolvedStaleSessionRunnerFingerprint === staleSessionRunnerFingerprint) return;
        setResolvedStaleSessionRunnerFingerprint(null);
    }, [resolvedStaleSessionRunnerFingerprint, staleSessionRunnerFingerprint]);
    const activeStaleSessionRunnerOperationStatus = staleSessionRunnerOperationStatus
        && staleSessionRunnerOperationStatus.fingerprint === staleSessionRunnerFingerprint
        ? staleSessionRunnerOperationStatus.status
        : null;
    const staleSessionRunnerPresentation = React.useMemo(() => (
        staleSessionRunnerRuntimeState && !staleSessionRunnerNoticeResolved
            ? buildStaleSessionRunnerNoticePresentation({
                runtimeState: staleSessionRunnerRuntimeState,
                operationStatus: activeStaleSessionRunnerOperationStatus,
                translate: tLoose,
                canManageMachine: canManageSessionMachine,
            })
            : null
    ), [
        activeStaleSessionRunnerOperationStatus,
        canManageSessionMachine,
        staleSessionRunnerNoticeResolved,
        staleSessionRunnerRuntimeState,
    ]);
    // The notice speaks while its Restart can be pressed, and for the person's own press until that settles.
    // Session Info says the rest.
    const offeredStaleSessionRunnerPresentation = staleSessionRunnerPresentation !== null
        && (activeStaleSessionRunnerOperationStatus !== null
            || (hasWriteAccess && !staleSessionRunnerPresentation.banner.disabled))
        ? staleSessionRunnerPresentation
        : null;
    const visibleStaleSessionRunnerPresentation = staleSessionRunnerBanner.collapsed
        ? null
        : offeredStaleSessionRunnerPresentation;
    const staleSessionRunnerBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => {
        if (!offeredStaleSessionRunnerPresentation) return [];
        const badge = buildCollapsedComposerBannerBadge({
            collapsed: staleSessionRunnerBanner.collapsed,
            statusLabel: offeredStaleSessionRunnerPresentation.statusBadge.label,
            expandHint: t('session.staleRunner.actions.showBanner'),
            badge: {
                ...offeredStaleSessionRunnerPresentation.statusBadge,
                icon: (tint) => <Icon name="arrow-clockwise" size={14} color={tint} />,
                onPress: staleSessionRunnerBanner.toggle,
            },
        });
        return badge ? [badge] : [];
    }, [
        staleSessionRunnerBanner.collapsed,
        staleSessionRunnerBanner.toggle,
        offeredStaleSessionRunnerPresentation,
        t,
    ]);
    const machineCliVersion = sessionMachineRecord?.metadata?.happyCliVersion;
    const cliVersionNotice = React.useMemo(() => resolveSessionCliVersionNotice({
        version: staleSessionRunnerPresentation === null ? ownerMetadata?.version : undefined,
        machineVersion: machineCliVersion,
        machineLabel: sessionMachineRecord ? getMachineSentenceName(sessionMachineRecord) : ownerMetadata?.host,
    }), [machineCliVersion, ownerMetadata?.host, ownerMetadata?.version, sessionMachineRecord, staleSessionRunnerPresentation]);
    const cliVersionBanner = useComposerBannerCollapse('cliVersionOutdated');
    const writeCliUpdateCommand = useClipboardWrite(sessionRouteServerId || null, { enabled: cliVersionNotice !== null && !cliVersionBanner.collapsed });
    const cliVersionBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => (cliVersionNotice ? [{
        key: 'cli-version-outdated',
        testID: 'session-cliVersion-status-badge',
        label: cliVersionNotice.title,
        accessibilityState: { expanded: !cliVersionBanner.collapsed },
        tone: 'warning',
        icon: (tint) => <Icon name="arrow-clockwise" size={14} color={tint} />,
        onPress: cliVersionBanner.toggle,
    }] : []), [cliVersionBanner.collapsed, cliVersionBanner.toggle, cliVersionNotice]);
    const usageLimitRecoveryBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => {
        if (!usageLimitRecoveryPresentation) return [];
        const badge = buildCollapsedComposerBannerBadge({
            collapsed: usageLimitRecoveryBanner.collapsed,
            statusLabel: usageLimitRecoveryPresentation.statusBadge.label,
            expandHint: t('session.usageLimitRecovery.actions.showBanner'),
            badge: {
                ...usageLimitRecoveryPresentation.statusBadge,
                icon: (tint) => <Icon name="clock" size={14} color={tint} />,
                onPress: usageLimitRecoveryBanner.toggle,
            },
        });
        return badge ? [badge] : [];
    }, [
        t,
        usageLimitRecoveryBanner.collapsed,
        usageLimitRecoveryBanner.toggle,
        usageLimitRecoveryPresentation,
    ]);
    const {
        gauge: providerUsageGauge,
        quotaReadFailed: providerUsageQuotaReadFailed,
        retryQuotaRead: providerUsageRetryQuotaRead,
        gaugeQuotaSnapshot: providerUsageConnectedServiceQuotaSnapshot,
        gaugeQuotaProfileIdentity: providerUsageConnectedServiceQuotaProfileRef,
    } = sessionProviderUsage;
    React.useEffect(() => {
        if (shouldRetainSessionActivityStatusBadge({
            activeStatusBadgeKey,
            hasPrimaryWorkStateItem: Boolean(primaryWorkStateItem),
            canShowEmptyGoalControls: canEditSessionGoals,
            hasActiveWorkflowRuns: sessionWorkflowActivity.activeRuns.length > 0,
            // Without this the popover the person just opened on a managed-only
            // Session closed under them on the next render.
            hasManagedWorkflowRuns: sessionManagedWorkflowSignal.activeCount > 0
                || sessionManagedWorkflowSignal.attentionCount > 0,
            hasWorkOverview,
        })) return;
        if (usageLimitRecoveryPresentation && activeStatusBadgeKey === SESSION_USAGE_LIMIT_RECOVERY_BADGE_KEY) return;
        if (staleSessionRunnerPresentation && activeStatusBadgeKey === STALE_SESSION_RUNNER_STATUS_BADGE_KEY) return;
        setActiveStatusBadgeKey(null);
    }, [
        activeStatusBadgeKey,
        canEditSessionGoals,
        hasWorkOverview,
        primaryWorkStateItem,
        sessionManagedWorkflowSignal,
        sessionWorkflowActivity.activeRuns.length,
        staleSessionRunnerPresentation,
        usageLimitRecoveryPresentation,
    ]);
    const presentMachineAgentRefusal = useEventCallback((code: unknown, targetMachineId: string | null,
        agentTitle: string = currentAgentLabel,
        failureCause?: Parameters<typeof presentMachineAgentStartRefusal>[0]['failureCause']): boolean => presentMachineAgentStartRefusal({
        code,
        failureCause,
        agentId: resolveSessionActionDefaultBackend({ session })?.displayAgentType,
        agentTitle,
        machineName: getMachineSentenceName(sessionMachineRecord),
        // A Machine this person cannot open, or a frame without app routes, has nowhere to lead.
        setupTarget: targetMachineId && sessionMachineRecord && embedded?.navigation !== 'none'
            ? { machineId: targetMachineId, serverId: sessionRouteServerId }
            : null,
        openSetup: (href) => router.push(admitInternalRouteHref(href)),
    }));
    const handleStaleSessionRunnerRestart = React.useCallback(async () => {
        // This operation keeps the presentation it started under: a later show must not revive it.
        const callerSignal = sessionViewCaller.signal;
        if (callerSignal.aborted) return;
        if (!hasWriteAccess) {
            Modal.alert(t('common.error'), t('session.sharing.noEditPermission'));
            return;
        }
        if (!staleSessionRunnerRuntimeState || !staleSessionRunnerPresentation) return;
        setStaleSessionRunnerOperationStatus({
            fingerprint: staleSessionRunnerPresentation.fingerprint,
            status: { kind: 'pending' },
        });
        let actionResult: ActionExecuteResult;
        try {
            actionResult = await actionExecutor.execute('session.runtime.refresh', {
                sessionId, machineId: staleSessionRunnerRuntimeState.machineId ?? '',
            }, { surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                signal: callerSignal });
        } catch (error) {
            if (callerSignal.aborted) return;
            throw error;
        }
        if (callerSignal.aborted) return;
        if (!actionResult.ok) {
            setStaleSessionRunnerOperationStatus(null);
            if (actionResult.errorCode !== 'cancelled') alertComposerActionResultFailure(actionResult);
            return;
        }
        const result = RestartSessionRunnerResultV1Schema.parse(actionResult.result);
        if (result.status === 'restarted' || result.status === 'already_current') {
            // Resolving the issue removes the banner on its own. Collapse is a remembered user
            // preference per banner kind, so a successful restart must not silently re-expand it.
            setResolvedStaleSessionRunnerFingerprint(staleSessionRunnerPresentation.fingerprint);
            setStaleSessionRunnerOperationStatus(null);
            onSessionRunnerRuntimeStatusInvalidated();
            return;
        }
        if (presentMachineAgentRefusal(result.diagnostics?.errorCode, staleSessionRunnerRuntimeState.machineId ?? null)) {
            setStaleSessionRunnerOperationStatus(null);
            return;
        }
        setStaleSessionRunnerOperationStatus({
            fingerprint: staleSessionRunnerPresentation.fingerprint,
            status: { kind: 'result', result },
        });
    }, [
        actionExecutor,
        hasWriteAccess,
        onSessionRunnerRuntimeStatusInvalidated,
        presentMachineAgentRefusal,
        sessionRouteServerId,
        sessionViewCaller,
        sessionId,
        staleSessionRunnerPresentation,
        staleSessionRunnerRuntimeState,
    ]);
    const markCurrentUsageLimitRecoveryOperationStatus = React.useCallback((status: UsageLimitRecoveryOperationStatus) => {
        if (!usageLimitRecoveryPresentation) return;
        setUsageLimitRecoveryOperationStatus({
            issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
            status,
        });
    }, [usageLimitRecoveryPresentation]);
    const applyUsageLimitRecoveryOperationStatus = React.useCallback((result: SessionUsageLimitRecoveryOperationResult): boolean => {
        const status = resolveSessionUsageLimitRecoveryOperationStatus(result.status);
        if (!status) return false;
        markCurrentUsageLimitRecoveryOperationStatus(status);
        return true;
    }, [markCurrentUsageLimitRecoveryOperationStatus]);
    const executeRecoveryAction = resumeActions.execute;
    const executeUsageLimitRecoveryAction = React.useCallback(async (
        actionId: 'session.usageLimit.checkNow' | 'session.usageLimit.waitResume.enable'
            | 'session.usageLimit.waitResume.cancel' | 'session.usageLimit.consumeResetCredit',
        input: unknown,
    ): Promise<SessionUsageLimitRecoveryOperationResult> => {
        const execution = await executeRecoveryAction(actionId, input, { defaultSessionId: sessionId, signal: sessionViewCaller.signal });
        const failure = !execution.ok ? SessionUsageLimitRecoveryOperationResultV1Schema.safeParse(execution.details) : null;
        return normalizeSessionUsageLimitRecoveryOperationResultV1(execution.ok ? execution.result
            : failure?.success ? failure.data : execution, { sessionId });
    }, [executeRecoveryAction, sessionId, sessionViewCaller]);
    const consumeConnectedServiceRecoveryCreditForProfile = React.useCallback(async (params: Readonly<{
        profileRef: Readonly<{ serviceId: string; profileId: string }>;
        profileKey: string;
        offer: SessionQuotaResetOffer;
        snapshotFetchedAtMs: number | null;
    }>): Promise<boolean> => {
        if (accountUsageResetUnconfirmed || accountUsageResetWaiting) return false;
        // This operation keeps the presentation it started under: a later show must not revive it.
        const callerSignal = sessionViewCaller.signal;
        const serviceId = ConnectedServiceIdSchema.safeParse(params.profileRef.serviceId);
        if (!serviceId.success) {
            await Modal.alert(t('common.error'), t('errors.operationFailed'));
            return false;
        }

        const waiter = new AbortController();
        const cancellation = mergeAbortSignals([callerSignal, waiter.signal]);
        setAccountUsageResetWait({ caller: sessionViewCaller, controller: waiter });
        const execution = await executeRecoveryAction(CONNECTED_SERVICES_QUOTA_RESET_ACTION_ID_V1, {
            ...params.offer,
            serviceId: serviceId.data,
            profileId: params.profileRef.profileId,
            sourceSnapshotFetchedAtMs: params.snapshotFetchedAtMs,
        }, { defaultSessionId: sessionId, signal: cancellation.signal }).finally(() => {
            cancellation.dispose();
            setAccountUsageResetWait(current => current?.controller === waiter ? null : current);
        });
        if (callerSignal.aborted) return false;
        const { outcome, failure, result } = readConnectedServiceQuotaRecoveryCreditActionPresentation(execution);
        setPresentedAccountUsageReset(outcome?.kind === 'unknown' ? {
            caller: sessionViewCaller, profileKey: params.profileKey, machineId: params.offer.machineId,
            previousObservationAtMs: newestConnectedQuotaObservationAtMs.current, outcome,
        } : null);
        if (outcome?.kind === 'unknown') return false;
        if (outcome?.kind === 'used') {
            applyRecoveryCreditSnapshot(params.profileKey, result?.ok ? result.snapshot ?? null : null);
            return true;
        }
        if (failure) {
            if (waiter.signal.aborted && (failure.effectAttempted === false || failure.errorCode === 'cancelled'
                || failure.errorCode === 'action_account_scope_changed')) return false;
            await Modal.alert(t('common.error'), resolveActionExecutionErrorMessage(failure, t('errors.operationFailed')));
            return false;
        }
        if (!result?.ok) {
            await Modal.alert(t('common.error'), t('errors.operationFailed'));
            return false;
        }
        const noticeKey = resolveConnectedServiceQuotaRecoveryCreditReceiptNoticeKey(result.receipt.status);
        if (noticeKey) await Modal.alert(t('common.info'), t(noticeKey));
        applyRecoveryCreditSnapshot(params.profileKey, result.snapshot ?? null);
        return true;
    }, [
        accountUsageResetUnconfirmed,
        accountUsageResetWaiting,
        applyRecoveryCreditSnapshot,
        sessionId,
        sessionViewCaller,
        executeRecoveryAction,
        t,
    ]);
    const handleUsageLimitRecoveryAction = React.useCallback(async (kind: SessionUsageLimitRecoveryActionKind) => {
        // This operation keeps the presentation it started under: a later show must not revive it.
        const callerSignal = sessionViewCaller.signal;
        if (!usageLimitRecoveryPresentation) return;
        if (usageLimitRecoveryPendingActionRef.current) return;
        if (kind === 'consume_reset_credit' && connectedQuotaResetOffer === null
            && !nativeResetCreditOffered) return;
        const showUsageLimitRecoveryOperationFailure = async (
            result: SessionUsageLimitRecoveryOperationFailureResult,
        ): Promise<void> => {
            if (callerSignal.aborted) return;
            const profileActionRoute = readUsageLimitRecoveryDiagnosticProfileActionRoute(
                result,
            );
            const alert = buildSessionUsageLimitRecoveryOperationFailureAlert({
                result,
                fallbackMessage: formatUsageLimitRecoveryOperationError(result, kind),
                translate: t,
                onManagePool: sessionAccountScope && areServerAccountScopesEqual(sessionAccountScope, getActiveServerAccountScope()) ? poolId => {
                    if (sessionAccountLifetime?.isCurrent() && areServerAccountScopesEqual(sessionAccountScope, getActiveServerAccountScope())) {
                        router.push(buildMultiProviderPoolSettingsRoute(poolId) as never);
                    }
                } : undefined,
                actions: {
                    retry: () => {
                        void handleUsageLimitRecoveryAction(kind);
                    },
                    openConnectedAccounts: () => {
                        router.push(admitInternalRouteHref('/settings/connected-services'));
                    },
                    reconnectProfile: () => {
                        if (profileActionRoute) {
                            router.push(admitInternalRouteHref(profileActionRoute));
                            return;
                        }
                        router.push(admitInternalRouteHref('/settings/connected-services'));
                    },
                    enableStateSharing: () => {
                        router.push(admitInternalRouteHref('/settings/connected-services/provider-state-sharing'));
                    },
                    dismiss: () => {},
                },
            });
            await Modal.alert(alert.title, alert.body, alert.buttons);
        };
        // How the Session resumes is its owner's choice: a guest's check leaves the wait's own.
        const ownResumePromptMode = usageLimitRecoveryGuest ? {}
            : { resumePromptMode: usageLimitRecoverySettings.resumePromptMode ?? 'standard' };
        usageLimitRecoveryPendingActionRef.current = true;
        setUsageLimitRecoveryPendingAction(kind);
        try {
            if (isSessionUsageLimitRecoveryCheckingOperationAction(kind)) {
                markCurrentUsageLimitRecoveryOperationStatus('checking');
            }
            if (kind === 'resume_now') {
                if (canCheckUsageLimitNow) {
                    const result = await executeUsageLimitRecoveryAction('session.usageLimit.checkNow', {
                        sessionId,
                        ...(session.lastRuntimeIssue?.agentId ? { agentId: session.lastRuntimeIssue.agentId } : {}),
                        ...ownResumePromptMode,
                    });
                    if (!result.ok) {
                        setUsageLimitRecoveryOperationStatus(null);
                        if (!applyUsageLimitRecoveryOperationStatus(result)) await showUsageLimitRecoveryOperationFailure(result);
                        return;
                    }
                    if (resolveSessionUsageLimitRecoveryOperationStatus(result.status) === 'ready') {
                        await handleReadyUsageLimitRecoveryResult({
                            sessionActive: session.active === true,
                            resumeInactiveSession: async () => (
                                await handleUsageLimitRecoveryResumeNowRef.current?.({ silent: true }) === true
                            ),
                            markReady: () => markCurrentUsageLimitRecoveryOperationStatus('ready'),
                        });
                        return;
                    }
                    if (!applyUsageLimitRecoveryOperationStatus(result)) setUsageLimitRecoveryOperationStatus(null);
                    return;
                }

                const resumed = await handleUsageLimitRecoveryResumeNowRef.current?.({ silent: false });
                if (resumed) {
                    markCurrentUsageLimitRecoveryOperationStatus('waiting');
                } else {
                    setUsageLimitRecoveryOperationStatus(null);
                }
                return;
            }
            if (kind === 'remember') {
                const result = await executeUsageLimitRecoveryAction('session.usageLimit.waitResume.enable', {
                    sessionId,
                    issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
                    resumePromptMode: usageLimitRecoverySettings.resumePromptMode ?? 'standard',
                });
                if (!result.ok) {
                    setUsageLimitRecoveryOperationStatus(null);
                    if (!applyUsageLimitRecoveryOperationStatus(result)) await showUsageLimitRecoveryOperationFailure(result);
                } else {
                    const saved = await executeRecoveryAction('settings.set', {
                        anchor: SESSION_PROVIDER_LIMITS_SETTINGS.settings.autoWait.anchor, value: true,
                    }, { defaultSessionId: sessionId, signal: callerSignal });
                    if (!saved.ok) await showUsageLimitRecoveryOperationFailure(saved);
                    if (!applyUsageLimitRecoveryOperationStatus(result)) setUsageLimitRecoveryOperationStatus(null);
                }
                return;
            }
            if (kind === 'forget') {
                const result = await executeUsageLimitRecoveryAction('session.usageLimit.waitResume.cancel', {
                    sessionId,
                    issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
                    armedAtMs: usageLimitRecoveryPresentation.armedAtMs,
                    ...(usageLimitRecoveryPresentation.runtimeAuthRecoveryAttemptId
                        ? { runtimeAuthRecoveryAttemptId: usageLimitRecoveryPresentation.runtimeAuthRecoveryAttemptId }
                        : {}),
                });
                if (!result.ok) {
                    setUsageLimitRecoveryOperationStatus(null);
                    if (!applyUsageLimitRecoveryOperationStatus(result)) await showUsageLimitRecoveryOperationFailure(result);
                    return;
                }
                const saved = await executeRecoveryAction('settings.set', {
                    anchor: SESSION_PROVIDER_LIMITS_SETTINGS.settings.autoWait.anchor, value: false,
                }, { defaultSessionId: sessionId, signal: callerSignal });
                if (!saved.ok) {
                    setUsageLimitRecoveryOperationStatus(null);
                    await showUsageLimitRecoveryOperationFailure(saved);
                    return;
                }
                if (!applyUsageLimitRecoveryOperationStatus(result)) setUsageLimitRecoveryOperationStatus(null);
                return;
            }

            if (kind === 'consume_reset_credit' && connectedQuotaResetOffer && connectedServiceQuotaProfileIdentity && connectedServiceQuotaProfileKey) {
                await consumeConnectedServiceRecoveryCreditForProfile({
                    profileRef: connectedServiceQuotaProfileIdentity,
                    profileKey: connectedServiceQuotaProfileKey,
                    offer: connectedQuotaResetOffer,
                    snapshotFetchedAtMs: connectedServiceQuotaSnapshot?.fetchedAt ?? null,
                });
                return;
            }

            const result = kind === 'cancel'
                ? await executeUsageLimitRecoveryAction('session.usageLimit.waitResume.cancel', {
                    sessionId,
                    issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
                    armedAtMs: usageLimitRecoveryPresentation.armedAtMs,
                    ...(usageLimitRecoveryPresentation.runtimeAuthRecoveryAttemptId
                        ? { runtimeAuthRecoveryAttemptId: usageLimitRecoveryPresentation.runtimeAuthRecoveryAttemptId }
                        : {}),
                })
                : kind === 'consume_reset_credit'
                    ? await executeUsageLimitRecoveryAction('session.usageLimit.consumeResetCredit', {
                        sessionId,
                        ...(nativeRecoveryIssue?.agentId ? { agentId: nativeRecoveryIssue.agentId } : {}),
                        issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
                    })
                    : isUsageLimitRecoverySwitchAction(kind)
                        ? await executeUsageLimitRecoveryAction('session.usageLimit.checkNow', {
                            sessionId, operation: 'switch_account_now',
                            ...(session.lastRuntimeIssue?.agentId ? { agentId: session.lastRuntimeIssue.agentId } : {}),
                        })
                        : isSessionUsageLimitRecoveryCheckNowAction(kind)
                            ? await executeUsageLimitRecoveryAction('session.usageLimit.checkNow', {
                                sessionId,
                                ...(session.lastRuntimeIssue?.agentId ? { agentId: session.lastRuntimeIssue.agentId } : {}),
                                ...ownResumePromptMode,
                            })
                            : await executeUsageLimitRecoveryAction('session.usageLimit.waitResume.enable', {
                                sessionId,
                                issueFingerprint: usageLimitRecoveryPresentation.issueFingerprint,
                                resumePromptMode: usageLimitRecoverySettings.resumePromptMode ?? 'standard',
                            });
            if (!result.ok) {
                setUsageLimitRecoveryOperationStatus(null);
                if (!applyUsageLimitRecoveryOperationStatus(result) || result.multiProviderPoolRecoveryV1) {
                    await showUsageLimitRecoveryOperationFailure(result);
                }
                return;
            }
            if (usageLimitRecoveryPresentation.banner.temporaryThrottle) {
                // Dispatch/cancellation acknowledgements do not prove provider recovery.
                setUsageLimitRecoveryOperationStatus(null);
            } else if (!applyUsageLimitRecoveryOperationStatus(result)) setUsageLimitRecoveryOperationStatus(null);
            const lifecycleFailure = readSessionUsageLimitRecoveryLifecycleFailure(result);
            if (lifecycleFailure) await showUsageLimitRecoveryOperationFailure(lifecycleFailure);
            else if (kind === 'consume_reset_credit' && isResetCreditNotUsed(result)) {
                await Modal.alert(t('session.usageLimitRecovery.actions.consumeResetCredit'), t('session.usageLimitRecovery.resetCreditNotUsed'));
            }
        } finally {
            setUsageLimitRecoveryOperationStatus((current) => current?.status === 'checking' ? null : current);
            usageLimitRecoveryPendingActionRef.current = false;
            setUsageLimitRecoveryPendingAction(null);
        }
    }, [
        markCurrentUsageLimitRecoveryOperationStatus,
        applyUsageLimitRecoveryOperationStatus,
        connectedQuotaResetOffer,
        connectedServiceQuotaProfileKey,
        connectedServiceQuotaProfileIdentity,
        connectedServiceQuotaSnapshot?.fetchedAt,
        consumeConnectedServiceRecoveryCreditForProfile,
        nativeRecoveryIssue?.agentId,
        nativeResetCreditOffered,
        session.active,
        session.lastRuntimeIssue?.agentId,
        sessionId,
        executeRecoveryAction,
        executeUsageLimitRecoveryAction,
        router,
        sessionAccountLifetime,
        sessionAccountScope,
        sessionViewCaller,
        usageLimitRecoveryCredits,
        canCheckUsageLimitNow,
        usageLimitRecoveryGuest,
        usageLimitRecoveryPresentation,
        usageLimitRecoverySettings.resumePromptMode,
        usageLimitRecoverySettings.customResumePrompt,
    ]);
    const [providerUsageRecoveryCreditPending, setProviderUsageRecoveryCreditPending] = React.useState(false);
    const checkAccountUsageReset = React.useCallback(async () => {
        if (!accountUsageResetUnconfirmed || !currentAccountUsageReset || providerUsageRecoveryCreditPending || !connectedServiceQuotaProfileIdentity) return;
        const signal = sessionViewCaller.signal;
        if (signal.aborted) return;
        const legacyServiceId = ConnectedServiceIdSchema.safeParse(connectedServiceQuotaProfileIdentity.serviceId);
        if (!legacyServiceId.success) return;
        const input = getConnectedServiceQuotaRecoveryCreditCheckInput(
            legacyServiceId.data, connectedServiceQuotaProfileIdentity.profileId, currentAccountUsageReset.machineId,
        );
        if (!input) return;
        setProviderUsageRecoveryCreditPending(true);
        try {
            await executeRecoveryAction('connectedServices.quota.refresh', input, { defaultSessionId: sessionId, signal });
        } finally {
            setProviderUsageRecoveryCreditPending(false);
        }
    }, [
        accountUsageResetUnconfirmed, connectedServiceQuotaProfileIdentity, currentAccountUsageReset, executeRecoveryAction,
        providerUsageRecoveryCreditPending, sessionId, sessionViewCaller,
    ]);
    const handleProviderUsageRecoveryCreditPress = React.useCallback(async () => {
        if (!providerUsageGauge?.recoveryCreditSummary) return;
        if (providerUsageRecoveryCreditPending) return;

        const connectedProfileRef = providerUsageConnectedServiceQuotaProfileRef;
        if (connectedQuotaResetOffer && connectedProfileRef && connectedServiceQuotaProfileKey) {
            setProviderUsageRecoveryCreditPending(true);
            try {
                await consumeConnectedServiceRecoveryCreditForProfile({
                    profileRef: connectedProfileRef,
                    profileKey: connectedServiceQuotaProfileKey,
                    offer: connectedQuotaResetOffer,
                    snapshotFetchedAtMs: providerUsageConnectedServiceQuotaSnapshot?.fetchedAt ?? null,
                });
            } finally {
                setProviderUsageRecoveryCreditPending(false);
            }
            return;
        }

        if (nativeResetCreditOffered) {
            await handleUsageLimitRecoveryAction('consume_reset_credit');
        }
    }, [
        connectedQuotaResetOffer,
        connectedServiceQuotaProfileKey,
        consumeConnectedServiceRecoveryCreditForProfile,
        handleUsageLimitRecoveryAction,
        nativeResetCreditOffered,
        providerUsageConnectedServiceQuotaProfileRef,
        providerUsageConnectedServiceQuotaSnapshot?.fetchedAt,
        providerUsageGauge?.recoveryCreditSummary,
        providerUsageRecoveryCreditPending,
    ]);
    const providerUsageRecoveryCreditAction = !accountUsageResetUnconfirmed && providerUsageGauge?.recoveryCreditSummary
        && ((connectedQuotaResetOffer && providerUsageConnectedServiceQuotaProfileRef) || nativeResetCreditOffered)
        ? handleProviderUsageRecoveryCreditPress
        : undefined;
    const providerUsageRecoveryCreditActionPending =
        providerUsageRecoveryCreditPending
        || usageLimitRecoveryPendingAction === 'consume_reset_credit';
    // Near-limit banner (lab csvc G1): at danger, with a known usage reset to apply, once per window.
    const [nearLimitDismissedKeys, setNearLimitDismissedKeys] = React.useState(readDismissedSessionNearLimitKeys);
    const nearLimitPresentation = buildSessionNearLimitPresentation({
        accountKey: connectedServiceQuotaProfileKey ?? null,
        accountLabel: providerUsageGauge?.activeAccountDisplayLabel ?? null,
        remainingPct: providerUsageGauge?.remainingPct ?? null,
        meter: providerUsageGauge
            ? {
                meterId: providerUsageGauge.effectiveMeter.meterId,
                label: providerUsageGauge.effectiveMeter.label,
                resetsAt: providerUsageGauge.effectiveMeter.resetsAt ?? null,
            }
            : null,
        resetAvailable: Boolean(providerUsageRecoveryCreditAction && providerUsageGauge?.recoveryCreditSummary),
        limitReached: Boolean(usageLimitRecoveryPresentation),
        dismissedKeys: nearLimitDismissedKeys,
    });
    // Quota bundle handed to the session instrument strip. System-B data path is
    // untouched (SessionView still owns the view model + recovery orchestration);
    // the strip restyles the trigger only.
    const instrumentQuota = React.useMemo<SessionInstrumentStripQuota | null>(() => (
        providerUsageGauge
            ? {
                // The usage alarm speaks only for a usage failure: each failure's owner classifies it.
                viewModel: quietQuotaGaugeForSessionFailure(providerUsageGauge,
                    usageLimitRecoveryPresentation ? 'usage' : sessionDeliveryFailure ? 'other' : null),
                onRecoveryCreditPress: providerUsageRecoveryCreditAction,
                recoveryCreditPending: providerUsageRecoveryCreditActionPending,
            }
            // A failed first read is the usage owner's decision, the same one the Session Companion shows.
            : providerUsageQuotaReadFailed ? { readFailed: true, onRetry: providerUsageRetryQuotaRead } : null
    ), [providerUsageGauge, providerUsageQuotaReadFailed, providerUsageRetryQuotaRead, providerUsageRecoveryCreditAction, providerUsageRecoveryCreditActionPending, sessionDeliveryFailure, usageLimitRecoveryPresentation]);
    const reviewScope = useWorkspaceScopeForSession(sessionId, sessionRouteServerId);
    const reviewCommentDrafts = useWorkspaceReviewCommentsDrafts(reviewScope);
    const includedReviewCommentDrafts = React.useMemo(
        () => filterReviewCommentDraftsIncludedInPrompt(reviewCommentDrafts),
        [reviewCommentDrafts],
    );
    const hasIncludedReviewCommentDrafts = reviewCommentsEnabled && includedReviewCommentDrafts.length > 0;
    const reviewWorkspaceCacheKey = React.useMemo(() => (
        reviewScope ? tryBuildWorkspaceCacheKey(reviewScope) : null
    ), [reviewScope]);
    const clearSentReviewCommentDrafts = React.useCallback(() => {
        const store = storage.getState();
        for (const draft of includedReviewCommentDrafts) {
            if (reviewWorkspaceCacheKey) {
                store.deleteWorkspaceReviewCommentDraft(reviewWorkspaceCacheKey, draft.id, draft);
            } else {
                store.deleteSessionReviewCommentDraft(sessionId, draft.id, draft);
            }
        }
    }, [includedReviewCommentDrafts, reviewWorkspaceCacheKey, sessionId]);

    const attachmentsUploadConfig = useAttachmentsUploadConfig();
    const mainAttachmentDraftAccountId = sessionAccountScope
        && areServerProfileIdentifiersEquivalent(sessionAccountScope.serverId, sessionRouteServerId)
        ? sessionAccountScope.accountId
        : null;
    const mainAttachmentDraftScope = React.useMemo<SessionAttachmentDraftScope | null>(() => (
        mainAttachmentDraftAccountId
            ? resolveSessionAttachmentDraftScope({
                serverId: sessionRouteServerId,
                accountId: mainAttachmentDraftAccountId,
                sessionId,
            })
            : null
    ), [mainAttachmentDraftAccountId, sessionId, sessionRouteServerId]);
    const readMainAttachmentDrafts = React.useCallback(() => (
        mainAttachmentDraftScope && sessionAccountLifetime?.isCurrent()
            ? readSessionAttachmentDrafts(mainAttachmentDraftScope)
            : []
    ), [mainAttachmentDraftScope, sessionAccountLifetime]);
    const writeMainAttachmentDrafts = React.useCallback((drafts: readonly AttachmentDraft[]) => {
        if (mainAttachmentDraftScope && sessionAccountLifetime?.isCurrent()) {
            writeSessionAttachmentDrafts(mainAttachmentDraftScope, drafts);
        }
    }, [mainAttachmentDraftScope, sessionAccountLifetime]);
    const clearMainAttachmentDrafts = React.useCallback(() => {
        if (mainAttachmentDraftScope && sessionAccountLifetime?.isCurrent()) {
            clearSessionAttachmentDrafts(mainAttachmentDraftScope);
        }
    }, [mainAttachmentDraftScope, sessionAccountLifetime]);
    const initialSessionAttachmentDrafts = React.useMemo(() => {
        if (initialAttachmentDrafts && initialAttachmentDrafts.length > 0) {
            return initialAttachmentDrafts;
        }
        return readMainAttachmentDrafts();
    }, [initialAttachmentDrafts, readMainAttachmentDrafts]);

    const attachmentDraftManager = useAttachmentDraftManager({
        pictureEditAddress: () => sessionAccountLifetime?.isCurrent()
            ? { scope: sessionAccountLifetime.scope, ref: activeComposerRefRef.current } : null,
        enabled: attachmentsUploadsAvailable,
        maxFileBytes: attachmentsUploadConfig.maxFileBytes,
        initialDrafts: initialSessionAttachmentDrafts,
        memoryKey: mainAttachmentDraftScope && sessionAccountLifetime?.isCurrent() ? sessionAttachmentDraftKey(mainAttachmentDraftScope) : null,
        isCurrent: () => sessionAccountLifetime?.isCurrent() === true,
        eagerUpload: sessionAccountLifetime ? { sessionId, config: attachmentsUploadConfig,
            sessionTarget: { ...sessionAccountLifetime.scope, sessionId } } : undefined,
        onPickedDrafts: (drafts) => {
            if (!sessionAccountLifetime?.isCurrent()) return;
            insertComposerAttachmentReferences({ ref: activeComposerRefRef.current,
                scope: sessionAccountLifetime.scope, items: drafts.map(draft => ({ draft })) });
        },
        onRemoveDraft: (attachmentId) => {
            if (!sessionAccountLifetime?.isCurrent()) return;
            removeMountedComposerAttachmentReferences({ ref: activeComposerRefRef.current,
                scope: sessionAccountLifetime.scope, attachmentId });
        },
    });
    const filePickerRef = attachmentDraftManager.filePickerRef;
    const attachmentDrafts = attachmentDraftManager.drafts;
    const getAttachmentDraftsSnapshot = attachmentDraftManager.getDraftsSnapshot;
    const agentInputAttachments = attachmentDraftManager.agentInputAttachments;
    const addAttachments = attachmentDraftManager.addWebFiles;
    const addPickedAttachments = attachmentDraftManager.addPickedAttachments;
    const patchAttachmentDraft = attachmentDraftManager.applyDraftPatch;
    // Stable callback: feeds the transcript onEditPendingMessage chain, whose identity
    // gates ChatList/view-holder re-renders.
    const replaceAttachmentManagerDrafts = attachmentDraftManager.replaceDrafts;
    const applyAttachmentDraftPatch = patchAttachmentDraft;
    const pasteAttachmentImage = attachmentDraftManager.pasteClipboardImage;
    const [isUploadingAttachments, setIsUploadingAttachments] = React.useState(false);
    const recipientState = useSessionRecipientState({
        targets: participantTargets,
        autoRecipient: null,
        accountLifetime: sessionAccountLifetime,
        draftPersistence: {
            sessionId,
            surface: 'mainComposer',
        },
    });

    useScmSessionAutoRefresh({ sessionId, serverId: sessionRouteServerId, intervalMs: SCM_SESSION_REFRESH_INTERVAL_MS });

    // This view already holds its own Session's exact Home-qualified identity.
    // Only a different, genuinely unqualified target consults the fail-closed
    // bare resolver, which stays ambiguity-safe by returning null.
    const resolveNavigationServerIdForSessionId = React.useCallback((sid: string) => (
        sid === sessionId
            ? sessionRouteServerId
            : resolveServerIdForSessionIdFromLocalCache(sid) ?? sessionRouteServerId
    ), [sessionId, sessionRouteServerId]);
    const buildSessionHref = React.useCallback((sid: string, suffix = '') => {
        return buildScopedSessionRouteHref({
            sessionId: sid,
            serverId: resolveNavigationServerIdForSessionId(sid),
            suffix,
        });
    }, [resolveNavigationServerIdForSessionId]);
    const buildCurrentSessionHref = React.useCallback((suffix = '') => {
        return buildSessionHref(sessionId, suffix);
    }, [buildSessionHref, sessionId]);

    // Inactive session resume state
    // Use `session.active` as the source of truth for whether the provider process is running.
    // `presence` is derived from server snapshots and can drift if a partial update lands.
    const isSessionActive = session.active === true;

    // --- Armed-switch outcome: automatic reconciliation from canonical facts ---
    //
    // An `outcome_unknown` is the only arm the daemon could not establish, and it
    // is the only one worth re-deciding here. Reconciliation reads canonical
    // Session and message truth through the owners that already publish it — no
    // status operation of its own, no polling, and no Check-status control handed
    // to the reader — then feeds those facts back through the SAME disposition
    // owner that decided the daemon's answer.
    // The words the banner uses, derived rather than stored.
    //
    // The source is whatever Agent this Session runs now, which is the truthful
    // subject of every depth that names one: `rejected` and `source_stopped`
    // both leave the Session on the source, and the depths that do not leave it
    // there name only the target. The target is resolved from the submitted
    // intent against the same catalog the rail offered it from, so it survives
    // the arm being spent — and so a restored outcome names it in the reader's
    // CURRENT language instead of a word frozen into storage.
    // Outcomes are mount-local presentation, but they still belong to the same
    // Account/server scope as the arm that produced them. Gate reads during an
    // Account switch so neither a notice nor its custody key can leak across
    // the scope boundary before the cleanup effect below runs.
    const activeArmedContinuationOutcome = armedContinuationOutcome?.scopeKey === sessionAccountScopeKey
        ? armedContinuationOutcome
        : null;
    const armedContinuationOutcomeTargetAgentId = activeArmedContinuationOutcome?.kind === 'outcome'
        ? activeArmedContinuationOutcome.intent.selection.agentId
        : null;
    const armedContinuationOutcomeLabels = React.useMemo<ArmedAgentContinuationLabels>(() => ({
        sourceAgentLabel: currentAgentLabel,
        targetAgentLabel: armedContinuationOutcomeTargetAgentId === null
            ? ''
            : sessionAgentCatalogEntries.find((entry) => (
                entry.agentId === armedContinuationOutcomeTargetAgentId
            ))?.title ?? formatAgentLikeIdForDisplay(armedContinuationOutcomeTargetAgentId),
    }), [armedContinuationOutcomeTargetAgentId, currentAgentLabel, sessionAgentCatalogEntries]);

    // A transition outcome is live presentation state, not a second persisted
    // submission owner. Route reuse must therefore drop an old Session's notice
    // instead of projecting it onto the next composer.
    React.useEffect(() => {
        setArmedContinuationOutcome((current) => {
            if (current === null || current.scopeKey !== sessionAccountScopeKey) return null;
            return current.kind === 'outcome' && current.sessionId !== sessionId ? null : current;
        });
    }, [sessionAccountScopeKey, sessionId]);
    const armedContinuationAwaitingReconcile = activeArmedContinuationOutcome?.kind === 'outcome'
        && activeArmedContinuationOutcome.result.type === 'outcome_unknown'
        && !activeArmedContinuationOutcome.reconciled;
    React.useEffect(() => {
        if (!armedContinuationAwaitingReconcile) return;
        let cancelled = false;
        // A refused refresh settles the window too. The composer is held only for
        // the length of the attempt: staying blocked forever on a fact that may
        // never arrive would be a worse failure than the notice this leaves up.
        void Promise.allSettled([
            sync.ensureSessionVisibleForMessageRoute(sessionId, {
                forceRefresh: true,
                ...(sessionRouteServerId ? { serverId: sessionRouteServerId } : {}),
            }),
            sync.refreshSessionMessages(sessionId),
        ]).then(() => {
            if (cancelled) return;
            setArmedContinuationOutcome((current) => (
                current?.kind === 'outcome'
                    && current.scopeKey === sessionAccountScopeKey
                    && current.sessionId === sessionId
                    && !current.reconciled
                    ? { ...current, reconciled: true }
                    : current
            ));
        });
        return () => { cancelled = true; };
    }, [sessionAccountScopeKey, armedContinuationAwaitingReconcile, sessionId, sessionRouteServerId]);

    // Canonical facts are read at the moment reconciliation reports them settled,
    // which is exactly when they can have changed. Reading canonical admission
    // imperatively keeps this off a transcript-wide subscription that would
    // re-derive on every streamed row for a banner that changes about twice.
    // Canonical custody of the submitted localId is SUBSCRIBED here rather than
    // sampled inside the memo below. Both facts it reads — the pending row and
    // the transcript row — land AFTER the transition call returns, so a
    // disposition memoized on the outcome and the liveness flag alone is decided
    // while custody is still `absent` and is never re-decided when it arrives.
    // That is how the one arm that ends with the reader's message queued behind
    // no runtime reached a real Session and said nothing at all.
    //
    // Selected down to the tri-state so the store's own equality check keeps a
    // per-row transcript update off this render path, and short-circuited to
    // `absent` while neither a live outcome nor a persisted pre-RPC submission
    // exists, so an ordinary Session pays nothing for it.
    const armedContinuationInputLocalId = activeArmedContinuationOutcome?.kind === 'outcome'
        ? activeArmedContinuationOutcome.localId
        : inSessionAgentPicker.armedContinuationSubmission?.localId ?? null;
    const armedContinuationInputCustodyScope = React.useMemo<StorageSubscriptionScope>(
        () => (armedContinuationInputLocalId
            ? { sessionMessages: [sessionId], sessionPending: [sessionId] }
            : EMPTY_OUTBOUND_HANDOFF_SCOPE),
        [armedContinuationInputLocalId, sessionId],
    );
    const armedContinuationInputCustody = useStorage(
        React.useCallback(
            (state: StorageState) => selectCanonicalOutboundHandoffForLocalId(
                state,
                sessionId,
                armedContinuationInputLocalId,
            ),
            [armedContinuationInputLocalId, sessionId],
        ),
        armedContinuationInputCustodyScope,
    );
    const armedContinuationDisposition = React.useMemo(() => {
        if (activeArmedContinuationOutcome === null) return null;
        if (activeArmedContinuationOutcome.kind === 'refusal') return null;
        // A definite arm is the daemon's own account of what it just did, so the
        // Session view beside it is trustworthy. An indeterminate one usually
        // means the transport failed, which is exactly when the local view is
        // suspect — so those facts are withheld until reconciliation refreshed
        // them.
        const factsAreReadable = activeArmedContinuationOutcome.result.type !== 'outcome_unknown'
            || activeArmedContinuationOutcome.reconciled;
        const facts: ArmedAgentContinuationCanonicalFacts | null = factsAreReadable
            ? {
                currentAgentId: agentInputAgentType ?? null,
                sessionActive: isSessionActive,
                input: armedContinuationInputCustody,
            }
            : null;
        return reconcileArmedAgentContinuationDisposition({
            result: activeArmedContinuationOutcome.result,
            labels: armedContinuationOutcomeLabels,
            targetAgentId: activeArmedContinuationOutcome.intent.selection.agentId,
            facts,
        });
    }, [
        agentInputAgentType,
        armedContinuationInputCustody,
        activeArmedContinuationOutcome,
        armedContinuationOutcomeLabels,
        isSessionActive,
    ]);
    // Memoized because it feeds the composer badge list: a fresh object every
    // render would invalidate that memo on every turn commit for a banner that
    // changes about twice in a Session's life.
    const armedContinuationNotice = React.useMemo<ArmedAgentContinuationNotice | null>(() => (
        activeArmedContinuationOutcome?.kind === 'refusal'
            ? { tone: 'warning', message: activeArmedContinuationOutcome.message, recovery: 'none' }
            : armedContinuationDisposition?.notice ?? null
    ), [activeArmedContinuationOutcome, armedContinuationDisposition]);
    // The composer's own gate, owned by the send-destination resolver.
    const pendingTransitionOutcome = armedContinuationDisposition?.send === 'block'
        ? 'unreconciled'
        : 'settled';
    const supportsLocalControl = !isHiddenSystemSessionSession
        && supportsAgentLifecycleCapability({
            agentId: lifecycleAgentId,
            capability: 'surface.terminal',
            metadata: ownerMetadata,
            currentAgentCapabilities: currentLifecycleAgentCapabilities,
        });
    const { resumeCapabilityOptions } = useResumeCapabilityOptions({
        agentId: lifecycleAgentId,
        machineId: typeof machineId === 'string' ? machineId : null,
        serverId: sessionRouteServerId,
        settings,
        enabled: !isSessionActive || supportsLocalControl,
    });

    const resumeEligibility = React.useMemo(
        () => resolveSessionResumeEligibility(ownerMetadata, resumeCapabilityOptions, sessionMachineRecord),
        [ownerMetadata, resumeCapabilityOptions, sessionMachineRecord],
    );
    // A scoped recipient cannot read native identity. Send keeps its composer;
    // the canonical resume Action still admits or refuses the actual resume.
    const isResumable = resumeEligibility === 'eligible' || (resumeEligibility === 'unknown'
        && hasWriteAccess
        && (isEmbedWindowContext() ? sync.canExecuteEmbedSessionAction(sessionId, 'session.message.send')
            : !isSessionAccessOwner(session.access, session.accessLevel)));
    const isResuming = sessionStatus.state === 'resuming';
    const sessionSubmitPort = React.useMemo(() => createSyncBackedSubmitPort(sync), []);
    const readLatestSessionForSubmit = React.useCallback(() => {
        const state = storage.getState();
        return selectSessionViewShellSessionForRouteState({
            sessions: state.sessions,
            sessionListIndexByServerId: state.sessionListIndexByServerId,
            sessionListRowsByServerId: state.sessionListRowsByServerId,
        }, sessionId, routeServerId) ?? session;
    }, [routeServerId, session, sessionId]);
    const persistedVoiceComposerRouting = resolveVoiceSessionComposerRouting({
        conversationSessionId: sessionId,
        sessionMetadata: ownerMetadata,
    });

    const pendingComposerEditExposedSuccessorRef = React.useRef<PendingMessageComposerExposedSuccessor | null>(null);
    const {
        clearDraft,
        clearDraftForSessionIfCurrentValueMatches,
        readLatestDraftValue,
        restoreDraftForSessionIfCurrentValueMatches,
        setDraftValue,
        restoreDraft,
        restoreComposerSnapshot,
    } = useDraft(sessionId, composerTextStore, {
        accountLifetime: sessionAccountLifetime,
        retainProjectionOnAccountRetirement: isEmbedWindowContext(),
        session,
        // Custody (adopting, seeding initial prompts) waits for this Session's own draft read.
        active: draftsAdmitted,
        presented: surfacePresentationSignal,
    });
    const sessionDraftAddress = React.useMemo(() => ({
        kind: 'session' as const,
        sessionId,
    }), [sessionId]);
    const subscribeCurrentSessionDraft = React.useCallback((listener: () => void) => (
        sessionAccountScope && sessionAccountLifetime?.isCurrent()
            ? subscribeSessionDraft(sessionAccountScope, sessionDraftAddress, listener)
            : () => undefined
    ), [sessionAccountLifetime, sessionAccountScope, sessionDraftAddress]);
    const getCurrentSessionDraftSnapshot = React.useCallback(() => (
        sessionAccountScope && sessionAccountLifetime?.isCurrent()
            ? getSessionDraftSnapshot(sessionAccountScope, sessionDraftAddress)
            : null
    ), [sessionAccountLifetime, sessionAccountScope, sessionDraftAddress]);
    // The view shows the draft's sync status and conflict, not its text: select those, so the
    // repository write behind every keystroke does not re-render the whole view.
    const readCurrentSessionDraftConflict = React.useCallback(
        () => getCurrentSessionDraftSnapshot()?.conflict ?? null,
        [getCurrentSessionDraftSnapshot],
    );
    const readCurrentSessionDraftStatus = React.useCallback(
        () => selectSessionDraftSyncBadgeStatus(getCurrentSessionDraftSnapshot()),
        [getCurrentSessionDraftSnapshot],
    );
    const currentSessionDraftConflict = React.useSyncExternalStore(
        subscribeCurrentSessionDraft,
        readCurrentSessionDraftConflict,
        readCurrentSessionDraftConflict,
    );
    const currentSessionDraftStatus = React.useSyncExternalStore(
        subscribeCurrentSessionDraft,
        readCurrentSessionDraftStatus,
        readCurrentSessionDraftStatus,
    );
    const readNextPromptPermissionMode = React.useCallback(() => readSessionNextPromptPermissionModeFromDraft(
        getCurrentSessionDraftSnapshot()?.document,
    ), [getCurrentSessionDraftSnapshot]);
    const nextPromptPermissionMode = React.useSyncExternalStore(
        subscribeCurrentSessionDraft, readNextPromptPermissionMode, readNextPromptPermissionMode,
    );
    const selectedPermissionMode = nextPromptPermissionMode ?? liveComposerState.permissionMode;
    const permissionMode = embedded?.permissionModePicker
        ? resolveEffectiveApiTokenPermissionModeV1({ permissionModes: [...embedded.permissionModePicker] }, selectedPermissionMode)
            ?? selectedPermissionMode
        : selectedPermissionMode;
    const draftConflictBanner = useSessionDraftConflictComposerBanner(currentSessionDraftConflict);
    const routedPromptLink = React.useContext(SessionPromptLinkOfferContext);
    const promptLinkBanner = usePromptLinkComposerBanner(routedPromptLink?.address.sessionId === sessionId
        && routedPromptLink.address.serverId === sessionAccountScope?.serverId ? routedPromptLink.offer : null);
    const draftSyncStatusBadge = React.useMemo(
        () => buildSessionDraftSyncStatusBadge(currentSessionDraftStatus),
        [currentSessionDraftStatus],
    );
    const setComposerDraftValue = React.useCallback((nextValueOrUpdater: React.SetStateAction<string>) => {
        setDraftValue((currentValue) => {
            const nextValue = typeof nextValueOrUpdater === 'function'
                ? (nextValueOrUpdater as (value: string) => string)(currentValue)
                : nextValueOrUpdater;
            if (!sessionAccountScope || !sessionAccountLifetime?.isCurrent()) {
                const snapshot = existingSessionComposerOwner.read();
                existingSessionComposerOwner.apply(snapshot.revision, {
                    text: nextValue,
                    references: composerReferencesFromStructuredMentions({
                        text: nextValue,
                        mentions: snapshot.document.structuredInputMentions,
                    }),
                    attachments: snapshot.document.composerAttachments.map((attachment) => (
                        composerAttachmentDraftToView(attachment, {
                            entriesById: composerAttachmentAvailabilityEntriesById,
                        })
                    )),
                });
            }
            return nextValue;
        });
    }, [
        sessionAccountLifetime,
        sessionAccountScope,
        composerAttachmentAvailabilityEntriesById,
        existingSessionComposerOwner,
        setDraftValue,
    ]);
    const updatePendingMessageComposerDocument = React.useCallback((
        updater: (document: PendingMessageComposerEditState['document']) => PendingMessageComposerEditState['document'],
    ): PendingMessageComposerEditState | null => {
        const current = pendingMessageEditRef.current;
        if (!current) return null;
        const candidate = updater(current.document);
        if (candidate === current.document) return current;
        const owner = pendingComposerDocumentOwnerRef.current;
        const revision = owner?.replaceDocument({
            text: candidate.text,
            structuredInputMentions: candidate.mentions,
            composerAttachments: candidate.attachments,
        }) ?? candidate.revision;
        const document = { ...candidate, revision };
        const next = { ...current, document };
        pendingMessageEditRef.current = next;
        // Text is published by the document owner. The controller presents only
        // the edit lifecycle and its structured fields.
        if (document.mentions !== current.document.mentions || document.attachments !== current.document.attachments) {
            setPendingMessageEdit(next);
        }
        notifyComposerPresentationTargetChanged({
            kind: 'pendingMessage',
            sessionId,
            localId: next.localId,
        });
        return next;
    }, [sessionId]);
    const stoppedStartIntentEdit = React.useRef<((text: string) => void) | null>(null);
    const onUserTextEdit = React.useCallback((text: string) => stoppedStartIntentEdit.current?.(text), []);
    const [voiceSendRefusal, setVoiceSendRefusal] = React.useState<{
        address: typeof sessionComposerAddress; scopeKey: string; message: string;
    } | null>(null);
    const setVisibleComposerDraftValue = React.useCallback((nextValueOrUpdater: React.SetStateAction<string>) => {
        setVoiceSendRefusal(null);
        const pendingEdit = pendingMessageEditRef.current;
        if (!pendingEdit) {
            setComposerDraftValue(nextValueOrUpdater);
            return;
        }
        updatePendingMessageComposerDocument((document) => {
            const text = typeof nextValueOrUpdater === 'function'
                ? (nextValueOrUpdater as (value: string) => string)(document.text)
                : nextValueOrUpdater;
            if (text === document.text) return document;
            return { ...document, text, revision: document.revision + 1 };
        });
    }, [setComposerDraftValue, updatePendingMessageComposerDocument]);
    React.useEffect(() => {
        return existingSessionComposerOwner.observe(() => {
            // useDraft is the single repository-to-text bridge. This observer
            // only invalidates semantic Composer presentations (references,
            // attachments, and transaction revisions).
            notifyComposerPresentationTargetChanged({ kind: 'session', sessionId });
        });
    }, [existingSessionComposerOwner, sessionId]);
    const { publish: publishPendingMessageEditDrainHold, clear: clearPendingMessageEditDrainHold }
        = usePendingMessageEditDrainHold(sessionId, routeServerId);
    const captureComposerSemanticDraftSnapshot = React.useCallback((): ComposerSemanticDraftSnapshot => {
        const snapshot = {} as {
            [FieldId in SessionDraftValueFieldId]: ComposerSemanticDraftSnapshot[FieldId];
        };
        const document = existingSessionComposerOwner.read().document;
        snapshot['structuredInput.mentions'] = document.structuredInputMentions;
        snapshot['structuredInput.composerAttachments'] = document.composerAttachments;
        if (sessionAccountScope && sessionAccountLifetime?.isCurrent()) {
            const stored = getSessionDraftSnapshot(
                sessionAccountScope,
                { kind: 'session', sessionId },
            );
            if (stored?.document.target.kind === 'session') {
                const routing = stored.document.target.routing;
                const recipientValue = routing.recipient.value;
                const recipient = recipientValue && typeof recipientValue === 'object' && !Array.isArray(recipientValue)
                    && 'mode' in recipientValue && recipientValue.mode === 'manual'
                    ? createStoredReadSchema(SESSION_DRAFT_VALUE_SCHEMAS['routing.recipient']).safeParse(recipientValue.recipient)
                    : null;
                if (recipient?.success) snapshot['routing.recipient'] = recipient.data;
                const continuation = createStoredReadSchema(SESSION_DRAFT_VALUE_SCHEMAS['routing.agentContinuation'])
                    .safeParse(routing.agentContinuation.value);
                if (continuation.success) snapshot['routing.agentContinuation'] = continuation.data;
                snapshot['routing.executionRunRequestedAction'] = readExecutionRunRequestedAction(
                    routing.executionRunDelivery.value,
                );
                const selectionSource = readSessionDiscussionSelectionSourceFromDraft(stored.document);
                if (selectionSource && areServerProfileIdentifiersEquivalent(selectionSource.serverId, sessionAccountScope.serverId)) {
                    snapshot['structuredInput.sessionDiscussionSelectionSourceV1'] = selectionSource;
                }
            }
        }
        return snapshot;
    }, [existingSessionComposerOwner, sessionAccountLifetime, sessionAccountScope, sessionId]);
    const captureComposerSemanticDraftCurrentnessSnapshot = React.useCallback((): ComposerSemanticDraftCurrentnessSnapshot => ({
        values: captureComposerSemanticDraftSnapshot(),
        repositoryCurrentness: sessionAccountScope && sessionAccountLifetime?.isCurrent()
            ? captureSessionDraftCurrentness({
                scope: sessionAccountScope,
                address: { kind: 'session', sessionId },
            })
            : { address: { kind: 'session', sessionId }, mutationIds: {} },
        composerCurrentness: existingSessionComposerOwner.captureCurrentness(),
    }), [captureComposerSemanticDraftSnapshot, existingSessionComposerOwner, sessionAccountLifetime, sessionAccountScope, sessionId]);
    const clearSemanticDraftValuesAfterOutboundHandoff = React.useCallback((
        snapshot: ComposerSemanticDraftCurrentnessSnapshot,
        options?: Readonly<{ repositoryFieldIds: readonly string[] }>,
    ): ComposerSemanticDraftClearResult => {
        const composerClear = existingSessionComposerOwner.clearAccepted(snapshot.composerCurrentness);
        const changed = sessionAccountScope && acceptedSessionAccountLifetime?.isCurrent()
            ? clearSessionDraftCurrentnessLocal({
                scope: sessionAccountScope,
                address: { kind: 'session', sessionId },
                currentness: snapshot.repositoryCurrentness,
                fieldIds: options?.repositoryFieldIds ?? SENT_DRAFT_CHOICE_FIELD_IDS,
            })
            : false;
        if (changed && sessionAccountScope && acceptedSessionAccountLifetime?.isCurrent()) {
            fireAndForget(flushSessionDraft({
                scope: sessionAccountScope,
                address: { kind: 'session', sessionId },
            }), { tag: 'composer.clearAcceptedSemanticDraft' });
        }
        const afterValues = captureComposerSemanticDraftSnapshot();
        const cleared: SessionDraftValueFieldId[] = [];
        if (composerClear.changes.structuredInputMentions) cleared.push('structuredInput.mentions');
        if (composerClear.changes.composerAttachments) cleared.push('structuredInput.composerAttachments');
        if (changed) {
            for (const fieldId of [
                'routing.recipient',
                'routing.agentContinuation',
                'routing.executionRunRequestedAction',
                'structuredInput.sessionDiscussionSelectionSourceV1',
            ] as const) {
                if (!sameStrictJsonValue(
                    snapshot.values[fieldId] ?? null,
                    afterValues[fieldId] ?? null,
                )) {
                    cleared.push(fieldId);
                }
            }
        }
        if (composerPresentationMountedRef.current && cleared.includes('structuredInput.composerAttachments')) {
            setComposerDocumentRenderEpoch((current) => current + 1);
        }
        return { clearedFieldIds: cleared, textCleared: composerClear.changes.text };
    }, [acceptedSessionAccountLifetime, captureComposerSemanticDraftSnapshot, existingSessionComposerOwner, sessionAccountScope, sessionId]);
    const restoreSemanticDraftValuesFromSnapshot = React.useCallback((input: Readonly<{
        snapshot: ComposerSemanticDraftCurrentnessSnapshot;
        clearedSnapshot: ComposerSemanticDraftCurrentnessSnapshot;
        clearedFieldIds: readonly SessionDraftValueFieldId[];
    }>): readonly SessionDraftValueFieldId[] => {
        const candidateFields = readPendingMessageComposerSemanticDraftFieldsToRestore(
            input.snapshot.values,
            captureComposerSemanticDraftSnapshot(),
            input.clearedFieldIds,
            input.clearedSnapshot.values,
        );
        if (!sessionAccountScope || !sessionAccountLifetime?.isCurrent()) return [];
        const currentness = captureSessionDraftCurrentness({
            scope: sessionAccountScope,
            address: { kind: 'session', sessionId },
        });
        const pathByField: Readonly<Record<SessionDraftValueFieldId, string>> = {
            'structuredInput.mentions': 'composer.mentions',
            'structuredInput.composerAttachments': 'composer.attachments',
            'routing.recipient': 'target.routing.recipient',
            'routing.agentContinuation': 'target.routing.agentContinuation',
            'routing.executionRunRequestedAction': 'target.routing.executionRunDelivery',
            'structuredInput.sessionDiscussionSelectionSourceV1': 'extensions.happier.sessionDiscussionSelectionSourceV1',
        };
        const fieldsToRestore = candidateFields.filter((fieldId) => {
            const path = pathByField[fieldId];
            return currentness.mutationIds[path] === input.clearedSnapshot.repositoryCurrentness.mutationIds[path];
        });
        const values = input.snapshot.values;
        const restoreMentions = fieldsToRestore.includes('structuredInput.mentions');
        const restoreAttachments = fieldsToRestore.includes('structuredInput.composerAttachments');
        if (restoreMentions || restoreAttachments) {
            const currentOwner = existingSessionComposerOwner.read();
            existingSessionComposerOwner.apply(currentOwner.revision, {
                text: currentOwner.document.text,
                references: restoreMentions
                    ? [...composerReferencesFromStructuredMentions({
                        text: currentOwner.document.text,
                        mentions: (values['structuredInput.mentions'] ?? []) as ComposerStructuredInputMention[],
                    })]
                    : [...composerReferencesFromStructuredMentions({
                        text: currentOwner.document.text,
                        mentions: currentOwner.document.structuredInputMentions,
                    })],
                attachments: (restoreAttachments
                    ? (values['structuredInput.composerAttachments'] ?? [])
                    : currentOwner.document.composerAttachments)
                    .map((attachment) => composerAttachmentDraftToView(attachment as ComposerAttachmentDraftV1, {
                        entriesById: composerAttachmentAvailabilityEntriesById,
                    })),
            });
        }
        writeExistingSessionDraft({
            scope: sessionAccountScope,
            sessionId,
            patch: {
                ...(fieldsToRestore.includes('structuredInput.sessionDiscussionSelectionSourceV1')
                    ? {
                        sessionDiscussionSelectionSourceV1:
                            values['structuredInput.sessionDiscussionSelectionSourceV1'] ?? null,
                    }
                    : {}),
                routing: {
                    ...(fieldsToRestore.includes('routing.recipient')
                        ? {
                            recipient: StrictJsonValueSchema.parse({
                                mode: 'manual',
                                recipient: values['routing.recipient'] ?? null,
                            }),
                        }
                        : {}),
                    ...(fieldsToRestore.includes('routing.agentContinuation')
                        ? {
                            agentContinuation: StrictJsonValueSchema.parse(
                                values['routing.agentContinuation'] ?? null,
                            ),
                        }
                        : {}),
                    ...(fieldsToRestore.includes('routing.executionRunRequestedAction')
                        ? {
                            executionRunRequestedAction: StrictJsonValueSchema.parse(
                                values['routing.executionRunRequestedAction'] ?? null,
                            ),
                        }
                        : {}),
                },
            },
        });
        if (fieldsToRestore.includes('structuredInput.composerAttachments')) {
            setComposerDocumentRenderEpoch((current) => current + 1);
        }
        return fieldsToRestore;
    }, [
        sessionAccountLifetime,
        sessionAccountScope,
        captureComposerSemanticDraftSnapshot,
        sessionId,
    ]);
    const clearSemanticDraftValuesAfterAcceptedComposerClear = React.useCallback(() => {
        // `composerClear` consumes the whole composer decision. The catalog
        // clears the persisted draft; the picker owns the mounted counterpart.
        if (inSessionAgentPicker.armedContinuation !== null) {
            inSessionAgentPicker.clearArmedContinuation();
        }
        existingSessionComposerOwner.clear('discarded');
    }, [
        existingSessionComposerOwner,
        inSessionAgentPicker.armedContinuation,
        inSessionAgentPicker.clearArmedContinuation,
        sessionId,
    ]);
    // A transition input can cross a remount before its canonical custody is
    // visible. This is the one compare-clear path for both a live outcome and
    // the nested pre-RPC snapshot restored by the arm: each composer-facing
    // value is removed only while it still equals what that exact request used.
    const {
        armedContinuationSubmission: liveArmedContinuationSubmission,
        clearArmedContinuationSubmissionIfCurrent: clearPersistedArmedContinuationSubmissionIfCurrent,
    } = inSessionAgentPicker;
    const { clearTransientInputState } = inputComposerPersistence;
    const clearArmedContinuationSubmissionIfCurrent = React.useCallback((
        submission: SessionArmedAgentContinuationSubmission,
    ): boolean => {
        if (!sessionAccountLifetime?.isCurrent()) return false;
        const currentness = submission.currentness;
        let clearedComposerAttachments = false;
        const didClearComposer = clearComposerAfterOutboundHandoff({
            snapshot: {
                sessionId,
                // Older retained arms did not carry the raw composer text. Their
                // expanded wire input is a conservative fallback; new arms always
                // use `currentness.text`.
                text: currentness?.text ?? submission.input.text,
            },
            clearDraftForSessionIfCurrentValueMatches,
            clearTransientInputState,
            ...(currentness
                ? {
                    clearSemanticDraftValuesMatchingSnapshot: () => {
                        const ownerSnapshot = existingSessionComposerOwner.read();
                        const clearMentions = sameStrictJsonValue(
                            ownerSnapshot.document.structuredInputMentions,
                            currentness.mentions,
                        );
                        const clearAttachments = sameStrictJsonValue(
                            ownerSnapshot.document.composerAttachments,
                            currentness.composerAttachments,
                        );
                        const didClear = clearMentions || clearAttachments;
                        if (didClear) {
                            const result = existingSessionComposerOwner.apply(ownerSnapshot.revision, {
                                text: ownerSnapshot.document.text,
                                references: [...composerReferencesFromStructuredMentions({
                                    text: ownerSnapshot.document.text,
                                    mentions: clearMentions ? [] : ownerSnapshot.document.structuredInputMentions,
                                })],
                                attachments: (clearAttachments ? [] : ownerSnapshot.document.composerAttachments)
                                    .map((attachment) => composerAttachmentDraftToView(attachment, {
                                        entriesById: composerAttachmentAvailabilityEntriesById,
                                    })),
                            });
                            clearedComposerAttachments = clearAttachments && result.status === 'applied';
                        }
                        if (clearedComposerAttachments) {
                            setComposerDocumentRenderEpoch((current) => current + 1);
                        }
                        return didClear;
                    },
                }
                : {}),
        });

        const modeMutationId = currentness?.nextPromptPermissionModeMutationId;
        const didClearNextPromptPermissionMode = modeMutationId !== undefined && sessionAccountScope !== null
            ? clearSessionDraftCurrentnessLocal({
                scope: sessionAccountScope,
                address: { kind: 'session', sessionId },
                currentness: {
                    address: { kind: 'session', sessionId },
                    mutationIds: { 'extensions.happier.nextPromptPermissionModeV1': modeMutationId },
                },
                fieldIds: ['extensions.happier.nextPromptPermissionModeV1'],
            })
            : false;
        if (didClearNextPromptPermissionMode && sessionAccountScope) {
            fireAndForget(flushSessionDraft({ scope: sessionAccountScope, address: { kind: 'session', sessionId } }), { tag: 'composer.clearAcceptedPermissionDraft' });
        }

        let didClearAttachmentDrafts = false;
        if (currentness && currentness.attachmentDraftIds.length > 0) {
            const submittedAttachmentDraftIds = new Set(currentness.attachmentDraftIds);
            const currentAttachmentDrafts = getAttachmentDraftsSnapshot();
            const nextAttachmentDrafts = currentAttachmentDrafts.filter((draft) => (
                !submittedAttachmentDraftIds.has(draft.id)
            ));
            if (nextAttachmentDrafts.length !== currentAttachmentDrafts.length) {
                if (nextAttachmentDrafts.length === 0) {
                    clearMainAttachmentDrafts();
                } else {
                    writeMainAttachmentDrafts(nextAttachmentDrafts);
                }
                replaceAttachmentManagerDrafts(nextAttachmentDrafts);
                didClearAttachmentDrafts = true;
            }
        }

        let didClearReviewComments = false;
        const happierEnvelope = readObjectRecord(submission.input.meta.happier);
        const submittedReviewComments = happierEnvelope?.kind === 'review_comments.v1'
            ? parseReviewCommentsV1(happierEnvelope.payload)
            : null;
        if (submittedReviewComments !== null) {
            const currentReviewComments = buildReviewCommentsV1MetaPayload({
                sessionId,
                drafts: includedReviewCommentDrafts,
            });
            if (JSON.stringify(currentReviewComments) === JSON.stringify(submittedReviewComments)) {
                clearSentReviewCommentDrafts();
                didClearReviewComments = true;
            }
        }

        return didClearComposer || didClearNextPromptPermissionMode || didClearAttachmentDrafts || didClearReviewComments;
    }, [
        sessionAccountLifetime,
        sessionAccountScope,
        composerAttachmentAvailabilityEntriesById,
        existingSessionComposerOwner,
        clearDraftForSessionIfCurrentValueMatches,
        clearMainAttachmentDrafts,
        clearSentReviewCommentDrafts,
        clearTransientInputState,
        getAttachmentDraftsSnapshot,
        includedReviewCommentDrafts,
        replaceAttachmentManagerDrafts,
        sessionId,
        writeMainAttachmentDrafts,
    ]);
    const appliedArmedContinuationDraftClearRef = React.useRef<string | null>(null);
    const liveArmedContinuationSubmissionLocalId = liveArmedContinuationSubmission?.localId ?? null;
    const armedContinuationSubmissionCustodyScope = React.useMemo<StorageSubscriptionScope>(
        () => (liveArmedContinuationSubmissionLocalId
            ? { sessionMessages: [sessionId], sessionPending: [sessionId] }
            : EMPTY_OUTBOUND_HANDOFF_SCOPE),
        [liveArmedContinuationSubmissionLocalId, sessionId],
    );
    const armedContinuationSubmissionCustody = useStorage(
        React.useCallback(
            (state: StorageState) => selectCanonicalOutboundHandoffForLocalId(
                state,
                sessionId,
                liveArmedContinuationSubmissionLocalId,
            ),
            [liveArmedContinuationSubmissionLocalId, sessionId],
        ),
        armedContinuationSubmissionCustodyScope,
    );
    React.useEffect(() => {
        // Immediate admission and delayed/remounted custody consume the same
        // exact snapshot. Draft currentness controls which composer values can
        // be removed; the picker spends its matching live and persisted arm.
        const submission = liveArmedContinuationSubmission;
        if (!submission) return;
        const outcome = activeArmedContinuationOutcome;
        const admitted = outcome?.kind === 'outcome'
            && outcome.sessionId === sessionId
            && outcome.localId === submission.localId
            && armedContinuationDisposition?.draft === 'clear';
        if (!admitted && armedContinuationSubmissionCustody === 'absent') return;
        const clearKey = `${sessionAccountScopeKey}\u0000${submission.localId}`;
        if (appliedArmedContinuationDraftClearRef.current === clearKey) return;
        appliedArmedContinuationDraftClearRef.current = clearKey;
        clearArmedContinuationSubmissionIfCurrent(submission);
        clearPersistedArmedContinuationSubmissionIfCurrent(submission);
    }, [
        activeArmedContinuationOutcome,
        sessionAccountScopeKey,
        armedContinuationDisposition,
        armedContinuationSubmissionCustody,
        clearPersistedArmedContinuationSubmissionIfCurrent,
        clearArmedContinuationSubmissionIfCurrent,
        liveArmedContinuationSubmission,
        sessionId,
    ]);
    // A Send's answer can come long after its message stands at the Home (a stopping Session answers once it is awake
    // again), or never reach a page that was closed. The message standing there under the draft's retained Send
    // identity is what empties the box, whichever comes first. Text typed since keeps its own newer revision.
    const readSentDraftAttempt = React.useCallback(() => {
        const attempt = sessionAccountScope && sessionAccountLifetime?.isCurrent()
            ? readSessionMessagingDraftMutationAttempt({ scope: sessionAccountScope, sessionId }) : null;
        return attempt?.intent.kind === 'send' && attempt.intent.target === sessionId ? attempt : null;
    }, [sessionAccountLifetime, sessionAccountScope, sessionId]);
    const sentDraftAttempt = React.useSyncExternalStore(subscribeCurrentSessionDraft, readSentDraftAttempt, readSentDraftAttempt);
    const sentDraftLocalId = sentDraftAttempt?.localId ?? null;
    const sentDraftStandsAtHome = useStorage(
        React.useCallback((state: StorageState) => (
            selectCanonicalOutboundHandoffForLocalId(state, sessionId, sentDraftLocalId) !== 'absent'
        ), [sentDraftLocalId, sessionId]),
        React.useMemo<StorageSubscriptionScope>(() => (sentDraftLocalId
            ? { sessionMessages: [sessionId], sessionPending: [sessionId] }
            : EMPTY_OUTBOUND_HANDOFF_SCOPE), [sentDraftLocalId, sessionId]),
    );
    React.useEffect(() => {
        if (!sentDraftStandsAtHome || !sentDraftAttempt || !sessionAccountScope || !sessionAccountLifetime?.isCurrent()) return;
        const address = { kind: 'session', sessionId } as const;
        const cleared = clearSessionDraftCurrentnessLocal({ scope: sessionAccountScope, address,
            currentness: sentDraftAttempt.currentness, clearComposerReferencesWithCurrentText: true,
            fieldIds: ['composer.text', 'composer.mentions', 'composer.attachments', ...SENT_DRAFT_CHOICE_FIELD_IDS] });
        clearSessionMessagingDraftMutationAttempt({ scope: sessionAccountScope, sessionId, localId: sentDraftAttempt.localId });
        if (!cleared) return;
        if (existingSessionComposerOwner.read().document.text === '') clearTransientInputState();
        setComposerDocumentRenderEpoch((current) => current + 1);
        fireAndForget(flushSessionDraft({ scope: sessionAccountScope, address }), { tag: 'composer.clearSentDraft' });
    }, [clearTransientInputState, existingSessionComposerOwner, sentDraftAttempt, sentDraftStandsAtHome,
        sessionAccountLifetime, sessionAccountScope, sessionId]);
    useAbandonedSends(sessionAccountLifetime, sessionDraftAddress, React.useCallback(() => setComposerDocumentRenderEpoch((current) => current + 1), []));
    const isPendingMessageEditAccountCurrent = React.useCallback((edit: PendingMessageComposerEditState): boolean => {
        if (edit.accountLifetime) return edit.accountLifetime.isCurrent();
        return edit.accountScope === null && sessionAccountScope === null;
    }, [sessionAccountScope]);
    const readSessionComposerSnapshot = React.useCallback((): ComposerSnapshotV1 => {
        return projectComposerDocumentSnapshot({
            owner: existingSessionComposerOwner,
            attachmentCatalog: { entriesById: composerAttachmentAvailabilityEntriesById },
            presentation: {
                layout: composerActionBarLayoutRef.current,
                focused: false,
                editable: true,
                submittable: true,
                submitting: false,
                running: false,
            },
        });
    }, [composerAttachmentAvailabilityEntriesById, existingSessionComposerOwner]);
    const readSessionComposerSubmissionSnapshot = React.useCallback((text: string): ComposerSnapshotV1 => {
        const snapshot = readSessionComposerSnapshot();
        if (snapshot.text === text) return snapshot;
        const mentions = existingSessionComposerOwner.read().document.structuredInputMentions;
        return {
            ...snapshot,
            text,
            references: [...composerReferencesFromStructuredMentions({ text, mentions })],
        };
    }, [existingSessionComposerOwner, readSessionComposerSnapshot]);
    const readPendingMessageComposerSnapshot = React.useCallback((
        edit: PendingMessageComposerEditState,
    ): ComposerSnapshotV1 => {
        const snapshot = readSessionComposerSnapshot();
        return {
            ...snapshot,
            revision: edit.document.revision,
            ref: { kind: 'pendingMessage', sessionId, localId: edit.localId },
            text: edit.document.text,
            references: [...composerReferencesFromStructuredMentions({
                text: edit.document.text,
                mentions: edit.document.mentions,
            })],
            attachments: edit.document.attachments.map((attachment) => composerAttachmentDraftToView(attachment, {
                entriesById: composerAttachmentAvailabilityEntriesById,
            })),
        };
    }, [composerAttachmentAvailabilityEntriesById, readSessionComposerSnapshot, sessionId]);
    const isPendingMessageComposerSubmissionSnapshotCurrent = React.useCallback((
        edit: PendingMessageComposerEditState,
        snapshot: ComposerSubmissionSnapshot,
    ): boolean => {
        if (
            snapshot.ref.kind !== 'pendingMessage'
            || snapshot.ref.sessionId !== sessionId
            || snapshot.ref.localId !== edit.localId
        ) {
            return false;
        }
        const current = readPendingMessageComposerSnapshot(edit);
        return current.revision === snapshot.revision
            && current.ref.kind === snapshot.ref.kind
            && current.ref.sessionId === snapshot.ref.sessionId
            && current.ref.localId === snapshot.ref.localId
            && current.text === snapshot.text
            && sameStrictJsonValue(current.references, snapshot.references)
            && sameComposerAttachmentViews(current.attachments, snapshot.attachments);
    }, [readPendingMessageComposerSnapshot, sessionId]);
    const commitSessionComposerDocument = React.useCallback((
        input: Readonly<{
            expectedRevision: number;
            mutation: ComposerPresentationDocumentMutation;
        }>,
        targetRef: ComposerRefV1 = activeComposerRefRef.current,
    ): ComposerTransactionResultV1 => {
        if (targetRef.kind === 'pendingMessage') {
            const edit = pendingMessageEditRef.current;
            if (
                !edit
                || edit.localId !== targetRef.localId
                || targetRef.sessionId !== sessionId
            ) {
                return { status: 'conflict', currentRevision: 0 };
            }
            const owner = pendingComposerDocumentOwnerRef.current;
            if (!owner) return { status: 'composerUnavailable' };
            const previous = owner.read().document;
            const result = owner.apply(input.expectedRevision, input.mutation);
            if (result.status !== 'applied') return result;
            const next = owner.read().document;
            const attachmentsChanged = !sameStrictJsonValue(
                previous.composerAttachments,
                next.composerAttachments,
            );
            const nextDocument = {
                text: next.text,
                mentions: next.structuredInputMentions,
                attachments: next.composerAttachments,
                revision: result.revision,
            } satisfies PendingMessageComposerEditState['document'];
            updatePendingMessageComposerDocument(() => nextDocument);
            if (attachmentsChanged) {
                setComposerDocumentRenderEpoch((current) => current + 1);
            }
            return result;
        }

        const previous = existingSessionComposerOwner.read().document;
        const result = existingSessionComposerOwner.apply(input.expectedRevision, input.mutation);
        if (result.status !== 'applied') return result;
        const next = existingSessionComposerOwner.read().document;
        if (previous.text !== next.text) {
            composerTextStore.setPrompt(next.text);
        }
        if (!sameStrictJsonValue(previous.structuredInputMentions, next.structuredInputMentions)) {
            inputComposerPersistence.structuredInputPersistence.onMentionsChange(next.structuredInputMentions);
        }
        if (!sameStrictJsonValue(previous.composerAttachments, next.composerAttachments)) {
            setComposerDocumentRenderEpoch((current) => current + 1);
        }
        return result;
    }, [
        composerTextStore,
        existingSessionComposerOwner,
        inputComposerPersistence.structuredInputPersistence,
        sessionId,
        updatePendingMessageComposerDocument,
    ]);
    /** The words in the message box: an open pending-message edit, else the draft. An ended Session's Continue takes them along. */
    const readVisibleComposerText = React.useCallback(
        () => pendingMessageEditRef.current?.document.text ?? composerTextStore.getPrompt(), [composerTextStore]);
    const cancelPendingMessageEdit = React.useCallback(() => {
        const edit = pendingMessageEditRef.current;
        if (!edit) return;
        pendingMessageEditRef.current = null;
        pendingComposerDocumentOwnerRef.current = null;
        setPendingMessageEdit(null);
        clearPendingMessageEditDrainHold(edit);
    }, [clearPendingMessageEditDrainHold]);
    const pendingWithdrawalControllersRef = React.useRef(new Set<AbortController>());
    React.useEffect(() => () => {
        for (const controller of pendingWithdrawalControllersRef.current) controller.abort();
        pendingWithdrawalControllersRef.current.clear();
    }, [activeComposerRef, sessionAccountLifetime, sessionId]);
    const pendingRecoveryApproval = useActionApprovalContinuation({
        scopeKey: `${sessionAccountScopeKey}:${sessionId}`,
        serverId: sessionAccountScope?.serverId ?? sessionRouteServerId ?? '',
        onExecuted: () => {},
    });
    const handleEditPendingMessage = React.useCallback(async (request: PendingMessageEditRequest) => {
        if (externalSessionOperationShell.blocksNewOperation) return;
        // A row its Session reader hasn't opened holds a placeholder; the composer never takes it as text.
        if (request.message.pendingDecryption?.kind === 'loading') return;
        // The composer reopens what the reader SAW. A queued turn that expanded
        // review comments, attachments or a template into its transport text
        // kept the typed sentence in `displayText`, and editing the expansion is
        // editing something the user never wrote. The mention admission below
        // reads the same text, so a chip can never outlive its token.
        let editText = readMessageDisplayText(request);
        const messageMeta = readObjectRecord(request.message.rawRecord)?.meta;
        const attachmentHydration = hydratePendingMessageComposerAttachmentDrafts(messageMeta, editText);
        // An edit in place keeps the message's uploaded files and review comments; the composer can't take them back.
        const losesContent = request.mode === 'withdraw' && hasContentOutsideComposer(messageMeta);
        if (attachmentHydration.status !== 'ready' || losesContent) {
            Modal.alert(
                t('common.error'),
                tLoose('session.pendingMessages.errors.editStructuredInputUnsupported'),
            );
            return;
        }
        editText = attachmentHydration.text ?? editText;

        const accountLifetime = sessionAccountLifetime;
        const hydratedComposerMentions = composerStructuredMentionsFromReferences({
            references: attachmentHydration.mentions ?? [],
            existing: [],
        });
        if (request.mode === 'withdraw') {
            if (!accountLifetime || !accountLifetime.isCurrent()) return;
            const cancellation = new AbortController();
            pendingWithdrawalControllersRef.current.add(cancellation);
            const retirement = accountLifetime.onRetire(() => cancellation.abort());
            let recovery;
            try { recovery = await withdrawPendingMessageToComposerWithActionApproval({
                composer: existingSessionComposerOwner,
                document: {
                    text: editText,
                    structuredInputMentions: hydratedComposerMentions,
                    composerAttachments: attachmentHydration.attachments,
                },
                isCurrent: isActiveComposerPresentationCurrent,
                actionExecutor: request.withdrawalConfirmed ? { execute: actionExecutor.executeConfirmed } : actionExecutor,
                scope: accountLifetime.scope,
                signal: cancellation.signal,
                registerApproval: pendingRecoveryApproval.requestApproval,
                withdrawInput: {
                        sessionId,
                        localId: request.message.localId ?? request.id,
                        ...(sessionRouteServerId ? { serverId: sessionRouteServerId } : {}),
                        ...(request.message.recipient ? { targetExecutionRunId: request.message.recipient.runId } : {}),
                },
                context: {
                        surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                        ...(sessionAccountScope ? { expectedAccountId: sessionAccountScope.accountId } : {}),
                },
            }); } finally {
                retirement.dispose();
                pendingWithdrawalControllersRef.current.delete(cancellation);
            }
            if (recovery.status === 'restored') {
                cancelPendingMessageEdit();
                if (!sessionAccountScope) composerTextStore.setPrompt(existingSessionComposerOwner.read().document.text);
                setComposerDocumentRenderEpoch((current) => current + 1);
                notifyComposerPresentationTargetChanged({ kind: 'session', sessionId });
                composerFocusRequestRef.current?.();
            }
            return recovery;
        }
        const previousEdit = pendingMessageEditRef.current;
        if (!accountLifetime || !accountLifetime.isCurrent()) return;
        const holdId = previousEdit?.pendingId === request.id ? previousEdit.holdId : randomUUID();
        let releasePresence: () => void;
        try {
            releasePresence = previousEdit?.pendingId === request.id ? previousEdit.releasePresence
                : await registerSessionPendingMessageEdit({ serverId: accountLifetime.scope.serverId, sessionId }, holdId, accountLifetime);
        } catch {
            Modal.alert(t('common.error'), t('session.pendingMessages.errors.updateFailed'));
            return;
        }
        if (!accountLifetime.isCurrent() || pendingMessageEditRef.current !== previousEdit) {
            releasePresence();
            return;
        }
        if (previousEdit && previousEdit.pendingId !== request.id) {
            clearPendingMessageEditDrainHold(previousEdit);
        }
        if (previousEdit?.pendingId !== request.id) {
            // A successor identity belongs to the row that exposed it.
            pendingComposerEditExposedSuccessorRef.current = null;
        }
        const localId = request.message.localId ?? request.id;
        const pendingRef = { kind: 'pendingMessage' as const, sessionId, localId };
        const pendingOwner = createPendingMessageComposerDocumentOwner({
            ref: pendingRef,
            initialDocument: {
                text: editText,
                structuredInputMentions: hydratedComposerMentions,
                composerAttachments: attachmentHydration.attachments,
            },
            isCurrent: () => {
                const current = pendingMessageEditRef.current;
                return current?.localId === localId
                    && (accountLifetime === null || accountLifetime.isCurrent());
            },
        });
        const document = {
            text: editText,
            mentions: hydratedComposerMentions,
            attachments: attachmentHydration.attachments,
            revision: pendingOwner.read().revision,
        } satisfies PendingMessageComposerEditState['document'];
        const nextEdit: PendingMessageComposerEditState = {
            pendingId: request.id,
            localId,
            holdId,
            releasePresence,
            accountScope: accountLifetime?.scope ?? null,
            accountLifetime,
            document,
            admittedDocument: document,
        };
        pendingComposerDocumentOwnerRef.current = pendingOwner;
        pendingMessageEditRef.current = nextEdit;
        setPendingMessageEdit(nextEdit);
        notifyComposerPresentationTargetChanged({
            kind: 'pendingMessage',
            sessionId,
            localId: nextEdit.localId,
        });
    }, [
        actionExecutor,
        cancelPendingMessageEdit,
        composerTextStore,
        existingSessionComposerOwner,
        isActiveComposerPresentationCurrent,
        pendingRecoveryApproval.requestApproval,
        sessionAccountLifetime,
        sessionAccountScope,
        sessionRouteServerId,
        clearPendingMessageEditDrainHold,
        externalSessionOperationShell.blocksNewOperation,
        sessionId,
    ]);
    React.useEffect(() => {
        const edit = pendingMessageEditRef.current;
        if (!edit) return;
        const stillQueued = pendingMessages.some((pending) =>
            pending.id === edit.pendingId || pending.localId === edit.pendingId
        );
        if (stillQueued) return;

        pendingMessageEditRef.current = null;
        pendingComposerDocumentOwnerRef.current = null;
        pendingComposerEditExposedSuccessorRef.current = null;
        setPendingMessageEdit(null);
        clearPendingMessageEditDrainHold(edit);
    }, [clearPendingMessageEditDrainHold, pendingMessages]);
    React.useEffect(() => {
        if (!pendingMessageEdit) return;
        publishPendingMessageEditDrainHold(pendingMessageEdit);
    }, [pendingMessageEdit?.holdId, pendingMessageEdit?.pendingId, publishPendingMessageEditDrainHold]);
    React.useEffect(() => () => {
        const edit = pendingMessageEditRef.current;
        if (!edit) return;
        clearPendingMessageEditDrainHold(edit);
    }, [clearPendingMessageEditDrainHold]);
    const preparePendingComposerAdmissionCandidate = React.useCallback((
        edit: PendingMessageComposerEditState,
        snapshot: ComposerSubmissionSnapshot,
    ): Readonly<{
        attachments: readonly ComposerAttachmentDraftV1[];
        localId: string;
        replacementLocalId?: string;
    }> => {
        const attachments = snapshot.attachments.map(composerAttachmentViewToDraft);
        const admittedByInstanceId = new Map(
            edit.admittedDocument.attachments.map((attachment) => [attachment.instanceId, attachment]),
        );
        const requiresPreparation = attachments.some((attachment) => {
            const admitted = admittedByInstanceId.get(attachment.instanceId);
            if (sameStrictJsonValue(admitted, attachment)) return false;
            const entry = resolveCurrentComposerAttachmentCatalogEntry(
                attachment,
                composerAttachmentAvailabilityEntriesById,
            );
            return entry?.definition.runtime?.prepareForSend === true;
        });
        const fingerprint = StrictJsonValueSchema.parse({
            text: snapshot.text,
            references: snapshot.references,
            attachments,
        });
        // One owner decides rotation. Preparation exposes the Message local id to
        // the contributor, so every later differing payload — text-only included —
        // must rotate rather than reuse an identity a plugin already saw.
        const rotation = decidePendingMessageComposerRotation({
            pendingId: edit.pendingId,
            fingerprint,
            requiresPreparation,
            exposed: pendingComposerEditExposedSuccessorRef.current,
            allocateLocalId: () => randomUUID(),
        });
        // Record the identity before any daemon callback; retried identical
        // snapshots keep it, while a changed payload gets a new candidate rather
        // than reusing a potentially admitted one.
        pendingComposerEditExposedSuccessorRef.current = rotation.exposed;
        return {
            localId: rotation.replacementLocalId ?? edit.pendingId,
            ...(rotation.replacementLocalId ? { replacementLocalId: rotation.replacementLocalId } : {}),
            attachments,
        };
    }, [
        composerAttachmentAvailabilityEntriesById,
    ]);

    const homeCloudAccount = React.useMemo(() => {
        // A provider's consent is the owner's to give, never offered to an Embed's visitor.
        if (isEmbedWindowContext() || !ownsSession || !cloudSession || session.runtimePlacement?.kind !== 'home' || !agentId) return null;
        const purpose = readCloudCredential(resolveAgentUiBehavior(agentId).cloud)?.purpose.purpose;
        const service = currentSessionAgentCatalogEntry?.connectedAccounts?.find(account => account.purpose === purpose)?.service;
        const binding = service && boundConnectedServices?.bindingsByServiceId[buildQualifiedPluginContributionKey(service)];
        return service && binding?.source === 'connected' && binding.selection === 'profile'
            ? { service, accountId: binding.profileId } : null;
    }, [agentId, boundConnectedServices, cloudSession, currentSessionAgentCatalogEntry, ownsSession, session.runtimePlacement?.kind]);
    const cloudConsentSessionKey = `${sessionAccountScopeKey}\u0000${sessionId}`;
    const [cloudConsentPrompt, setCloudConsentPrompt] = React.useState<{
        sessionKey: string; reason?: string; dismissedThrough?: number;
    } | null>(null);
    const currentCloudConsentPrompt = cloudConsentPrompt?.sessionKey === cloudConsentSessionKey ? cloudConsentPrompt : null;
    const latestCloudRefusal = homeCloudAccount ? pendingMessages.reduce<number | undefined>((latest, row) => {
        const issue = row.pendingDeliveryRuntimeIssue;
        return issue?.code === 'cloud_credential_missing' && (latest === undefined || issue.occurredAt > latest)
            ? issue.occurredAt : latest;
    }, undefined) : undefined;
    const showCloudConsent = React.useCallback((code: string | null | undefined, reason?: string | null) => {
        if (code !== 'cloud_credential_missing' || !homeCloudAccount || !sessionAccountLifetime?.isCurrent()) return false;
        setCloudConsentPrompt(previous => ({
            ...(previous?.sessionKey === cloudConsentSessionKey ? previous : null),
            sessionKey: cloudConsentSessionKey, reason: reason ?? t('common.requestFailed'),
        }));
        return true;
    }, [cloudConsentSessionKey, homeCloudAccount, sessionAccountLifetime, t]);
    const requestedCloudConsent = currentCloudConsentPrompt?.reason !== undefined
        || (latestCloudRefusal !== undefined
            && (currentCloudConsentPrompt?.dismissedThrough === undefined || latestCloudRefusal > currentCloudConsentPrompt.dismissedThrough));
    const homeCloudConsent = useHomeCloudConsent(sessionAccountScope, requestedCloudConsent ? homeCloudAccount : null, 'start');
    const homeCloudConsentTargets = React.useMemo(() => requestedCloudConsent && homeCloudAccount
        ? [{ key: 'cloud', target: { kind: 'account' as const, account: homeCloudAccount }, serviceTitle: currentAgentLabel }]
        : [], [currentAgentLabel, homeCloudAccount, requestedCloudConsent]);
    const { presentationsByKey: homeCloudConsentLabels } = useQualifiedConnectedAccountTargetPresentations({
        binding: homeCloudConsent.execution.binding, targets: homeCloudConsentTargets,
    });
    const dismissCloudConsent = () => setCloudConsentPrompt({ sessionKey: cloudConsentSessionKey,
        dismissedThrough: latestCloudRefusal });
    // Only the owner can save the Session's mode; anybody else's choice goes with their next message.
    const mayChooseEveryPermissionMode = ownsSession || session.access?.capabilities.approveRuntimePermissions === true;
    // Function to update permission mode
    const updatePermissionMode = React.useCallback((mode: PermissionMode) => {
        fireAndForget(applyPermissionModeSelection({
            sessionId,
            serverId: sessionRouteServerId,
            mode,
            applyTiming: !ownsSession || settings.sessionPermissionModeApplyTiming === 'next_prompt' ? 'next_prompt' : 'immediate',
            executeAction: actionExecutor.execute,
        }).catch((error: unknown) => presentSessionActionOutcome(error, sessionAccountLifetime)), { tag: 'SessionView.updatePermissionMode' });
    }, [actionExecutor, ownsSession, presentSessionActionOutcome, sessionAccountLifetime, sessionId, sessionRouteServerId, settings.sessionPermissionModeApplyTiming]);

    const updateAcpSessionModeOverride = React.useCallback((modeId: string) => {
        fireAndForget(actionExecutor.execute('session.mode.set', buildExistingSessionModeActionInput({
            sessionId,
            modeId,
            availableModeIds: sessionModeOptionIds,
        }), {
            surface: 'ui',
            defaultSessionId: sessionId,
            serverId: sessionRouteServerId,
        }).then(requireActionSuccess).catch((error: unknown) => presentSessionActionOutcome(error, sessionAccountLifetime)), { tag: 'SessionView.updateAcpSessionModeOverride' });
    }, [actionExecutor, presentSessionActionOutcome, sessionAccountLifetime, sessionId, sessionModeOptionIds, sessionRouteServerId]);

    const publishAcpConfigOptionOverride = React.useCallback(async (configId: string, valueId: string) => {
        try {
            requireActionSuccess(await actionExecutor.execute(SESSION_CONFIG_OPTION_SET_ACTION_ID_V1, buildExistingSessionConfigOptionActionInput({
                sessionId,
                configId,
                valueId,
            }), {
                surface: 'ui',
                defaultSessionId: sessionId,
                serverId: sessionRouteServerId,
            }));
            return true;
        } catch (error) {
            presentSessionActionOutcome(error, sessionAccountLifetime);
            return false;
        }
    }, [actionExecutor, presentSessionActionOutcome, sessionAccountLifetime, sessionId, sessionRouteServerId]);
    const updateAcpConfigOptionOverride = React.useCallback((configId: string, valueId: string) => {
        fireAndForget(publishAcpConfigOptionOverride(configId, valueId), { tag: 'SessionView.updateAcpConfigOptionOverride' });
    }, [publishAcpConfigOptionOverride]);

    const readSelectableModelActionInput = React.useCallback((
        ref: PersonalSessionModelRef | null,
        modelOptionsContext?: SessionModelOptionsContext,
        binding?: QualifiedConnectedAccountPurposeBindingV1,
    ) => {
        if (!agentId || !canSelectModel) return null;
        const mode = ref?.modelId ?? 'default';
        if (ref && !('source' in ref) && ref.providerConnectionId === null
            && !isModelSelectableForSession(agentId, composerOptionsInput, mode, modelOptionsContext)) return null;
        return buildExistingSessionModelActionInput({
            sessionId,
            ...(ref && 'source' in ref ? { modelSelection: ref, ...(binding ? { connectedAccountBinding: binding } : {}) }
                : { modelId: mode, providerConnectionId: ref?.providerConnectionId ?? null }),
            applyTiming: session.active === true ? 'next_prompt' : 'immediate',
        });
    }, [agentId, canSelectModel, composerOptionsInput, sessionId, session.active]);

    const requestModelSelection = React.useCallback(async (
        choice: ModelChoice,
        ref: PersonalSessionModelRef | null,
        modelOptionsContext?: SessionModelOptionsContext,
        binding?: QualifiedConnectedAccountPurposeBindingV1,
    ): Promise<boolean> => {
        if (!agentId || !canSelectModel) return false;
        setModelTransitionFailure(null);
        const failureFallback = t(ref && isSessionModelRefSourceBound(ref)
            ? 'settingsProviders.models.connectionUnavailable'
            : 'common.requestFailed');
        const intentBaselineUpdatedAt = durableModelSelectionIntentUpdatedAt;
        const input = readSelectableModelActionInput(ref, modelOptionsContext, binding);
        if (!input) return false;
        replaceModelChoice(choice);
        const requested = ref ?? (providerAgentTargetKey
            ? { agentTargetKey: providerAgentTargetKey, providerConnectionId: null, modelId: 'default' } : null);
        const saved = sessionModelPickerValueFromRef(modelSelectionDisposition?.proposedSelectionV2?.ref
            ?? modelSelectionDisposition?.proposedSelection ?? modelSelectionDisposition?.activeRouteSelection);
        const armsChoice = session.active === true && requested !== null
            && sessionModelSelectionKey(saved) !== sessionModelSelectionKey(requested);
        if (session.active === true && requested) {
            // A computer that is away answers late or never, while Home still shows the Session as
            // running. The choice counts from the press.
            setModelTransitionActionRequired(armsChoice ? {
                status: 'armed', unanswered: true, requestedSelection: requested, intentBaselineUpdatedAt,
                ...(binding ? { connectedAccountBinding: binding } : {}),
            } : null);
        }
        try {
            const result = await actionExecutor.execute('session.model.set', input, {
                surface: 'ui',
                defaultSessionId: sessionId,
                serverId: sessionRouteServerId,
            });
            if (modelChoiceRef.current !== choice) return false;
            if (result.ok) {
                const value = result.result && typeof result.result === 'object' && !Array.isArray(result.result)
                    ? result.result : null;
                const transition = SessionModelTransitionResultV1Schema.safeParse(value && 'status' in value && value.status === 'armed'
                    ? { ok: true, status: value.status,
                        activeSelection: 'activeSelection' in value ? value.activeSelection : null,
                        requestedSelection: 'requestedSelection' in value ? value.requestedSelection : null }
                    : null);
                if (transition.success && transition.data.status === 'armed') {
                    setModelTransitionActionRequired({ status: 'armed',
                        requestedSelection: ref && 'source' in ref ? ref : transition.data.requestedSelection, intentBaselineUpdatedAt,
                        ...(binding ? { connectedAccountBinding: binding } : {}) });
                    return true;
                }
                setModelTransitionActionRequired(null);
                return true;
            }
            const transition = SessionModelTransitionResultV1Schema.safeParse({
                ok: false,
                ...(result.details && typeof result.details === 'object'
                    ? result.details
                    : {}),
            });
            if (
                transition.success
                && (
                    transition.data.status === 'restart_required'
                    || transition.data.status === 'reconciliation_required'
                )
            ) {
                setModelTransitionActionRequired({
                    status: transition.data.status,
                    requestedSelection: ref && 'source' in ref ? ref : transition.data.requestedSelection,
                    intentBaselineUpdatedAt,
                    ...(binding ? { connectedAccountBinding: binding } : {}),
                    ...(transition.data.status === 'restart_required' && ref && 'source' in ref && binding
                        ? { exactRestart: { scopeKey: sessionAccountScopeKey, sessionId, model: { modelRef: ref, binding } } }
                        : {}),
                    ...(transition.data.status === 'reconciliation_required' ? {
                        failureCause: transition.data.failureCause,
                        activeSelection: transition.data.activeSelection,
                    } : {}),
                });
                return true;
            }
            // A message can carry the choice while the computer is away.
            if (choice.carried && result.errorCode === 'owner_unavailable') return true;
            if (armsChoice && requested && !('source' in requested)
                && (result.errorCode === 'server_unreachable'
                    || (result.errorCode === 'owner_unavailable' && machineReachability === 'unreachable'))) return true;
            setModelTransitionActionRequired(null);
            if (presentUnavailableModelTransition(result)) return false;
            Modal.alert(t('common.error'), resolveActionExecutionFailureMessage(result, failureFallback) ?? failureFallback);
            return false;
        } catch (error) {
            if (modelChoiceRef.current !== choice) return false;
            setModelTransitionActionRequired(null);
            Modal.alert(t('common.error'), resolveActionExecutionErrorMessage(error, failureFallback));
            return false;
        }
    }, [
        actionExecutor,
        agentId,
        canSelectModel,
        presentUnavailableModelTransition,
        durableModelSelectionIntentUpdatedAt,
        machineReachability,
        modelSelectionDisposition,
        providerAgentTargetKey,
        session.active,
        sessionAccountScopeKey,
        sessionId,
        sessionRouteServerId,
        readSelectableModelActionInput,
        replaceModelChoice,
    ]);
    // Resolves whether the Session took the model (applied, armed for the next message, or awaiting
    // its restart), so a card's option value is written only for a model the Session holds.
    const publishModelSelection = React.useCallback(async (
        ref: PersonalSessionModelRef | null,
        modelOptionsContext?: SessionModelOptionsContext,
        binding?: QualifiedConnectedAccountPurposeBindingV1,
    ): Promise<boolean> => {
        const choice = createModelChoice();
        try {
            const taken = await requestModelSelection(choice, ref, modelOptionsContext, binding);
            choice.settle(taken);
            return taken;
        } finally { choice.settle(false); }
    }, [requestModelSelection]);
    const publishTeamCredentialModelSelection = React.useCallback(async (
        teamCredentialModel: TeamCredentialProviderModelSelectionV1,
    ): Promise<boolean> => {
        setModelTransitionFailure(null);
        const intentBaselineUpdatedAt = durableModelSelectionIntentUpdatedAt;
        const resourceKey = `${teamCredentialModel.teamId}:${teamCredentialModel.resourceId}`;
        const selectedResource = teamCredentialCatalog.resources.find((resource) => (
            resource.id === teamCredentialModel.resourceId
            && resource.teamId === teamCredentialModel.teamId
            && resource.resourceRevision === teamCredentialModel.expectedResourceRevision
        ));
        if (teamCredentialResourcesEnabled && (!selectedResource
            || !(teamCredentialCatalog.resourceStatusByKey.get(resourceKey)?.kind === 'current')
            || !resourceHasAvailableTeamCredentialProviderModel(selectedResource, teamCredentialModel))) {
            Modal.alert(t('common.error'), t('settingsProviders.models.connectionUnavailable'));
            return false;
        }
        const admitted = selectedResource
            ? admitTeamCredentialSelection({
                resource: selectedResource,
                deliveryMode: teamCredentialModel.deliveryMode,
                selection: teamCredentialModel,
                isCurrent: () => !teamCredentialResourcesEnabled || ((teamCredentialSelectionCatalogRef.current.resourceStatusByKey.get(resourceKey)?.kind === 'current')
                    && teamCredentialSelectionCatalogRef.current.resources.some((resource) => (
                        resource.id === teamCredentialModel.resourceId
                        && resource.teamId === teamCredentialModel.teamId
                        && resourceHasAvailableTeamCredentialProviderModel(resource, teamCredentialModel)
                    ))),
            })
            : undefined;
        if (admitted === null) return false;
        // This press replaces a choice that is still waiting for its answer.
        replaceModelChoice(null);
        try {
            const result = await actionExecutor.execute('session.model.set', buildExistingSessionModelActionInput({
                sessionId,
                teamCredentialModel,
                ...(admitted?.consequence.visibilityRequirement === 'team_visibility_required'
                    ? { teamVisibilityGrantConsent: { teamId: teamCredentialModel.teamId } }
                    : {}),
            }), {
                surface: 'ui',
                defaultSessionId: sessionId,
                serverId: sessionRouteServerId,
            });
            if (result.ok) {
                setModelTransitionActionRequired(null);
                return true;
            }
            const details = result.details && typeof result.details === 'object'
                ? result.details as Record<string, unknown>
                : null;
            if (details?.status === 'restart_required') {
                // The Home committed this Team selection; only the process that
                // is already running has not adopted it. That is the same fact
                // a personal Provider transition reports, so it reaches the same
                // explicit restart affordance instead of silently restarting
                // somebody's running session or being reported as a failure.
                setModelTransitionActionRequired({
                    status: 'restart_required',
                    requestedSelection: teamCredentialModel,
                    intentBaselineUpdatedAt,
                });
                return true;
            }
            setModelTransitionActionRequired(null);
            if (details?.status === 'team_resource_active_transition_unsupported') {
                // Nothing was saved: the session started running between the
                // read and the write. Saying the connection is unavailable would
                // describe a different, unrecoverable problem.
                Modal.alert(t('common.error'), t('teams.credentials.selection.activeTransitionUnsupported'));
                return false;
            }
            Modal.alert(t('common.error'), t('settingsProviders.models.connectionUnavailable'));
        } catch {
            setModelTransitionActionRequired(null);
            Modal.alert(t('common.error'), t('settingsProviders.models.connectionUnavailable'));
        }
        return false;
    }, [actionExecutor, canSelectModel, durableModelSelectionIntentUpdatedAt, sessionId, sessionRouteServerId, teamCredentialCatalog, teamCredentialResourcesEnabled]);

    // Function to update a native model mode (only for agents that expose model selection in the UI).
    const updateModelMode = React.useCallback((mode: ModelMode) => {
        if (!providerAgentTargetKey) return;
        void publishModelSelection(mode === 'default'
            ? null
            : { agentTargetKey: providerAgentTargetKey, providerConnectionId: null, modelId: mode });
    }, [providerAgentTargetKey, publishModelSelection]);
    const existingSessionNativeModels = React.useMemo(() => (
        agentId ? getModelOptionsForSession(agentId, composerOptionsInput) : []
    ), [agentId, composerOptionsInput]);
    // The runner has accepted this intent for the next prompt. Use its receipt
    // until the existing transition bridge yields to the durable metadata echo.
    const armedPickerSelection = visibleLocalModelTransitionActionRequired?.status === 'armed'
        ? visibleLocalModelTransitionActionRequired.requestedSelection
        : null;
    const armedModelRef = armedPickerSelection && !isTeamCredentialProviderModelPickerValue(armedPickerSelection)
        ? armedPickerSelection
        : null;
    const pickerTeamCredentialModel = armedModelRef ? null : selectedTeamCredentialModel;
    const armedConnectedAccountRef = armedModelRef && 'source' in armedModelRef ? armedModelRef : null;
    const appliedRoute = modelSelectionDisposition?.activeRouteSelection ?? modelSelectionDisposition?.lastAppliedRouteSelection;
    const proposedRoute = modelSelectionDisposition?.proposedSelectionV2?.ref;
    const pickerRoute = proposedRoute ?? appliedRoute;
    const selectedConnectedAccount = armedModelRef ? armedConnectedAccountRef
        : !pickerTeamCredentialModel && pickerRoute && 'source' in pickerRoute && pickerRoute.source === 'connected_account'
            ? pickerRoute : null;
    const armedLegacyModelRef = armedModelRef && 'providerConnectionId' in armedModelRef ? armedModelRef : null;
    const existingSessionSelectedModelRef = React.useMemo<ProviderBoundModelRef | null>(() => (
        armedLegacyModelRef
        ?? providerModelSelection?.ref
        ?? (providerAgentTargetKey && modelMode !== 'default'
            ? { agentTargetKey: providerAgentTargetKey, providerConnectionId: null, modelId: modelMode }
            : null)
    ), [armedLegacyModelRef, modelMode, providerAgentTargetKey, providerModelSelection?.ref]);
    const boundProviderModel = modelSelectionDisposition?.boundProviderModel;
    const existingSessionReportedModel = React.useMemo(() => {
        if (observedSelectionAfterPublicationRefusal) {
            return { ref: observedSelectionAfterPublicationRefusal, status: 'running' as const };
        }
        const reportedSelection = modelSelectionDisposition?.reportedSelection ?? null;
        const reportedStatus = modelSelectionDisposition?.reportedSelectionStatus ?? null;
        if (!reportedStatus) return null;
        const reportedRoute = modelSelectionDisposition?.lastAppliedRouteSelection;
        if (reportedRoute && 'source' in reportedRoute && reportedRoute.source === 'connected_account') {
            return { ref: reportedRoute, status: reportedStatus };
        }
        if (!reportedSelection) return null;
        const canonicalReportedSelection = modelSelectionDisposition?.reportedTeamCredentialModel ?? resolveCanonicalNativeModelSelectionRef(
            existingSessionNativeModels,
            reportedSelection,
        );
        return {
            ref: canonicalReportedSelection,
            ...(boundProviderModel && sessionModelSelectionKey(boundProviderModel.ref) === sessionModelSelectionKey(reportedSelection)
                ? { label: boundProviderModel.label }
                : {}),
            status: reportedStatus,
        };
    }, [
        existingSessionNativeModels,
        modelSelectionDisposition,
        boundProviderModel,
        observedSelectionAfterPublicationRefusal,
    ]);
    const providerSettings = useProviderSettings(sessionAccountScope);
    const existingSessionHiddenNativeModelKeys = React.useMemo(() => hiddenModelVisibilityKeys(
        providerSettings,
        { providersFeatureEnabled },
    ), [providersFeatureEnabled, providerSettings]);
    const modelPickerPresentation = React.useMemo(() => (
        providersFeatureEnabled && providerAgentTargetKey && existingSessionSelectedModelRef?.providerConnectionId
            ? {
                agentTargetKey: providerAgentTargetKey,
                declarationContext,
                nativeModels: existingSessionNativeModels,
                providerGroups: providerModelProjection.data?.groups ?? EMPTY_SESSION_MODEL_PROJECTION_GROUPS,
                hiddenNativeModelKeys: existingSessionHiddenNativeModelKeys,
                providerProjectionAuthoritative: providerModelProjection.status === 'success',
                providerProjectionFailed: providerModelProjection.status === 'error',
                providerProjectionOnDemand: true,
                selected: existingSessionSelectedModelRef,
                boundProviderModel,
                currentSelectionRecovery: providerModelProjection.data?.currentSelectionRecovery,
                fallbackLabel: t('agentInput.model.unavailable'),
                fieldLabel: t('newSession.selectModelTitle'),
            }
            : undefined
    ), [boundProviderModel, declarationContext, existingSessionHiddenNativeModelKeys, existingSessionNativeModels, existingSessionSelectedModelRef,
        providerAgentTargetKey, providerModelProjection.data, providerModelProjection.status, providersFeatureEnabled]);
    const resolveSessionModelDiscoveryContext = React.useCallback((settings: Readonly<Record<string, unknown>>): SessionModelDiscoveryContext => {
        const target = resolveSessionActionDefaultTarget(sessionActionDefaultBackend);
        const selectedMachineId = controlMachineTarget?.machineId ?? machineId ?? null;
        return buildSessionModelDiscoveryContext({
            target, agentId, machineId: selectedMachineId, serverId: sessionRouteServerId,
            directory: liveAuthoringContext.snapshot.directory,
            profileId: liveComposerState.profileId,
            metadata: ownerMetadata, settings, accountScope: sessionAccountScope,
            enabled: canSelectModel,
        });
    }, [sessionActionDefaultBackend, agentId, controlMachineTarget?.machineId, machineId, sessionRouteServerId,
        liveAuthoringContext.snapshot.directory, liveComposerState.profileId, canSelectModel, ownerMetadata, sessionAccountScope]);
    const existingSessionModelOptionOverrides = React.useMemo(() => readSessionOptionValues(composerOptionsInput), [composerOptionsInput]);
    const existingSessionSourceBrowse = React.useMemo(() => ({
        machineId: typeof machineId === 'string' ? machineId : null,
        serverId: sessionRouteServerId,
    }), [machineId, sessionRouteServerId]);
    const publishFavoriteModelSelection = React.useCallback(async (
        ref: PersonalSessionModelRef | null,
        effort?: string,
        modelOptionsContext?: SessionModelOptionsContext,
        binding?: QualifiedConnectedAccountPurposeBindingV1,
    ) => {
        hapticsLight();
        if (!await publishModelSelection(ref, modelOptionsContext, binding)) return false;
        return effort === undefined || await publishAcpConfigOptionOverride(PROVIDER_REASONING_EFFORT_OPTION_ID, effort);
    }, [publishAcpConfigOptionOverride, publishModelSelection]);
    const existingSessionModelPicker = React.useMemo(() => {
        if (!agentId || !modelPickerAgentTargetKey) return embedded?.allowedModels ? null : undefined;
        const includeProviderConnectedAccounts = providersFeatureEnabled && !embedded?.allowedModels && boundConnectedServices !== null;
        return <SessionModelDiscoveryDetail
            agentId={agentId}
            machineId={controlMachineTarget?.machineId ?? machineId ?? null}
            accountScope={sessionAccountScope}
            composerOptionsInput={composerOptionsInput}
            discovery={resolveSessionModelDiscoveryContext}
            selectedModelId={pickerTeamCredentialModel || selectedConnectedAccount || existingSessionSelectedModelRef?.providerConnectionId
                ? null : existingSessionSelectedModelRef?.modelId ?? 'default'}
            renderDetail={({ modelOptions: existingSessionNativeModels, modelOptionsContext, canEnterCustomModel, probe, connectedServices }) => {
                const existingSessionSelectedModelOptionControls = (() => {
                    if (!agentId) return null;
                    if (selectedConnectedAccount || existingSessionSelectedModelRef?.providerConnectionId) return null;
                    return computeSessionModelConfigOptionControls({
                        agentId,
                        metadata: composerOptionsInput,
                        modelId: existingSessionSelectedModelRef?.modelId ?? 'default',
                        modelOptions: existingSessionNativeModels,
                    });
                })();
                const savedProjection = providerModelProjection.data?.combinedProjection?.savedConnections;
                const projectedProviderGroups = providersFeatureEnabled
                    ? providerModelProjection.data?.groups ?? EMPTY_SESSION_MODEL_PROJECTION_GROUPS
                    : EMPTY_SESSION_MODEL_PROJECTION_GROUPS;
                // The embedded arm's `allowedModels` narrows the picker through the same model hide
                // keys the picker already applies; it never adds a model.
                const embeddedModelNarrowing = narrowSessionModelPickerToAllowedModels({
                    allowedModels: embedded?.allowedModels,
                    agentTargetKey: modelPickerAgentTargetKey,
                    nativeModels: existingSessionNativeModels,
                    providerGroups: projectedProviderGroups,
                    hiddenNativeModelKeys: existingSessionHiddenNativeModelKeys,
                });
                const providerGroups = embeddedModelNarrowing?.providerGroups ?? projectedProviderGroups;
                const selectedRef = resolveCanonicalNativeModelSelectionRef(
                    existingSessionNativeModels,
                    existingSessionSelectedModelRef,
                );
                const selectModel = (ref: PersonalSessionModelRef | null, effort?: string, binding?: QualifiedConnectedAccountPurposeBindingV1) => (
                    publishFavoriteModelSelection(
                        resolveCanonicalNativeModelSelectionRef(existingSessionNativeModels, ref),
                        effort,
                        modelOptionsContext,
                        binding,
                    )
                );
                return (
                    <ExistingSessionModelPicker
                        notes={modelTransitionFailureText ? [modelTransitionFailureText] : undefined}
                        backend={sessionActionDefaultBackendEntry}
                        sessionAccountScope={sessionAccountScope}
                        canEditFavorites={hasWriteAccess && !embedded}
                        fillAvailableSpace
                        multiColumn
                        agentTargetKey={modelPickerAgentTargetKey}
                        connectedServices={includeProviderConnectedAccounts ? boundConnectedServices : connectedServices}
                        includeProviderConnectedAccounts={includeProviderConnectedAccounts}
                        declarationContext={declarationContext}
                        nativeModels={existingSessionNativeModels}
                        providerGroups={providerGroups}
                        teamCredentialResources={embeddedModelNarrowing ? EMPTY_TEAM_CREDENTIAL_RESOURCES : teamCredentialCatalog.resources}
                        teamCredentialDisplayNames={teamCredentialCatalog.displayNames}
                        teamNameById={teamCredentialCatalog.teamNameById}
                        homeNameByTeamId={teamCredentialCatalog.homeNameByTeamId}
                        teamCredentialResourceStatusByKey={teamCredentialCatalog.resourceStatusByKey}
                        teamCredentialCatalogCondition={teamCredentialCatalog.condition}
                        providerProjectionAuthoritative={providerModelProjection.status === 'success'}
                        providerProjectionResolving={providerModelProjection.status === 'pending'}
                        projectionError={providersFeatureEnabled ? providerModelProjection.error : null}
                        projectionFailures={providersFeatureEnabled ? providerModelProjection.refreshFailures : []}
                        retryProjection={providersFeatureEnabled ? providerModelProjection.refresh : null}
                        projectionApproval={providersFeatureEnabled ? providerModelProjection.pendingApproval : null}
                        combinedProjection={providersFeatureEnabled
                            ? providerModelProjection.data?.combinedProjection
                            : undefined}
                        combinedProjectionRequested={providersFeatureEnabled
                            ? providerModelProjection.combinedProjectionRequested
                            : false}
                        currentSelectionRecovery={providersFeatureEnabled
                            ? savedProjection
                                ? (savedProjection.status === 'success'
                                    ? providerModelProjection.data?.currentSelectionRecovery ?? null
                                    : null)
                                : providerModelProjection.data?.currentSelectionRecovery ?? null
                            : null}
                        hiddenNativeModelKeys={embeddedModelNarrowing?.hiddenNativeModelKeys ?? existingSessionHiddenNativeModelKeys}
                        // A model-restricted embed offers only its allowed models, so it names no other source.
                        hiddenSources={providersFeatureEnabled && !embeddedModelNarrowing
                            ? providerModelProjection.data?.hiddenSources
                            : undefined}
                        sourceBrowse={providersFeatureEnabled && !embeddedModelNarrowing
                            ? existingSessionSourceBrowse
                            : undefined}
                        // A model-restricted embed refuses the automatic choice, so it is not offered, and an
                        // automatic selection shows the first allowed model (plan 04 §4.6).
                        allowAutomatic={embeddedModelNarrowing?.allowAutomatic ?? true}
                        canEnterCustomValue={embeddedModelNarrowing?.canEnterCustomValue}
                        selected={embeddedModelNarrowing && embedded?.allowedModels
                            // The model the next message runs on: the Session's own when allowed, else the
                            // first allowed one (the outgoing record applies the same protocol rule).
                            ? readEffectiveAllowedModelRef(embedded.allowedModels, selectedRef, modelPickerAgentTargetKey)
                            : selectedConnectedAccount ?? selectedRef ?? null}
                        selectedTeamCredentialModel={pickerTeamCredentialModel}
                        reportedModel={existingSessionReportedModel}
                        canEnterCustomNativeValue={canEnterCustomModel}
                        onSelectFavoriteModel={canSelectModel ? selectModel : undefined}
                        // Model options (Thinking, effort) are Session settings, not the model grant.
                        selectedOptionControls={hasWriteAccess ? existingSessionSelectedModelOptionControls ?? undefined : undefined}
                        onSelectOptionControlValue={updateAcpConfigOptionOverride}
                        // The Session's option intent lets the selected card show the values it runs with.
                        // Writing it needs write access, the same as the selected card's live controls.
                        modelOptionOverrides={hasWriteAccess ? existingSessionModelOptionOverrides : undefined}
                        probe={mergeOptionPickerProbes([probe, teamCredentialCatalog.probe, providersFeatureEnabled
                            ? providerModelProjection.loading
                                ? { phase: 'loading' }
                                : { phase: 'idle', onRefresh: () => { void providerModelProjection.refresh(); } }
                            : undefined])}
                        onSelect={(ref, binding) => {
                            if (ref && 'source' in ref) {
                                return binding ? publishModelSelection(ref, modelOptionsContext, binding) : false;
                            }
                            return selectModel(ref);
                        }}
                        onSelectTeamCredentialModel={(selection) => {
                            hapticsLight();
                            return publishTeamCredentialModelSelection(selection);
                        }}
                        onRecoverTeamCredentialResource={(resource) => {
                            router.push(admitInternalRouteHref(teamCredentialDetailPath({
                                serverId: sessionRouteServerId,
                                teamId: resource.teamId,
                            }, resource.id)));
                        }}
                    />
                );
            }}
        />;
    }, [
        agentId,
        boundConnectedServices,
        declarationContext,
        resolveSessionModelDiscoveryContext,
        existingSessionHiddenNativeModelKeys,
        existingSessionNativeModels,
        existingSessionReportedModel,
        existingSessionSelectedModelRef,
        existingSessionSourceBrowse,
        selectedConnectedAccount,
        pickerTeamCredentialModel,
        modelMode,
        modelPickerAgentTargetKey,
        providerAgentTargetKey,
        providerModelProjection.data,
        providerModelProjection.error,
        providerModelProjection.loading,
        providerModelProjection.pendingApproval,
        providerModelProjection.refresh,
        providerModelProjection.refreshFailures,
        providerModelProjection.status,
        providerModelProjection.combinedProjectionRequested,
        providerModelSelection?.ref,
        providersFeatureEnabled,
        router,
        sessionRouteServerId,
        publishTeamCredentialModelSelection,
        teamCredentialCatalog.probe, teamCredentialCatalog.resourceStatusByKey,
        teamCredentialCatalog.homeNameByTeamId,
        teamCredentialCatalog.displayNames, teamCredentialCatalog.resources,
        teamCredentialCatalog.teamNameById,
        updateAcpConfigOptionOverride,
        ownerMetadata,
        embedded,
        composerOptionsInput,
        hasWriteAccess,
        existingSessionModelOptionOverrides,
        canSelectModel,
        publishFavoriteModelSelection,
        publishModelSelection,
        sessionActionDefaultBackendEntry,
        modelTransitionFailureText,
    ]);

    const [directoryRecovery, setDirectoryRecovery] = React.useState<Readonly<{
        scopeKey: string;
        busy: boolean;
        failure: Extract<ReturnType<typeof resolveResumeFailurePresentation>, { kind: 'directory_missing' }>;
        targetHome: ReturnType<typeof resolvePortableServerIdentityForRoutingId>;
        invocation?: CurrentUiContextCommandInvocation;
    }> | null>(null);
    const currentDirectoryRecovery = directoryRecovery?.scopeKey === sessionAccountScopeKey ? directoryRecovery : null;

    // Both explicit Resume and the queue control consume the banner owner's
    // current decision and rearm the same admitted input through its normal owner.
    const handlePendingActivationRequest = React.useCallback(async (action: 'process_when_online' | 'keep_queued',
        invocation?: CurrentUiContextCommandInvocation): Promise<boolean> => {
        const lifetime = sessionAccountLifetime;
        const presentation = pendingActivationPresentation;
        const row = presentation?.row;
        if (!lifetime?.isCurrent() || !presentation || !row?.localId || pendingActivationActionBusy
            || (action === 'process_when_online' ? presentation.primaryAction !== action : presentation.secondaryAction !== action)) return false;
        setPendingActivationActionBusy(true);
        const cancellation = new AbortController();
        const retirement = lifetime.onRetire(() => cancellation.abort());
        try {
            const executor = invocation ? { execute: (actionId: Parameters<typeof actionExecutor.execute>[0], input: unknown) =>
                invocation.execute(resumeActions, actionId, input) } : actionExecutor;
            return await submitPendingActivationRequest({ actionExecutor: executor, lifetime, sessionId, row: { ...row, localId: row.localId },
                action, signal: cancellation.signal, onApprovalPending: pendingRecoveryApproval.requestApproval });
        } catch (error) {
            if (lifetime.isCurrent()) Modal.alert(t('common.error'), error instanceof Error ? error.message
                : t(action === 'keep_queued' ? 'session.pendingMessages.errors.updateFailed' : 'session.pendingMessages.errors.sendFailed'));
            return false;
        } finally {
            retirement.dispose();
            if (lifetime.isCurrent()) setPendingActivationActionBusy(false);
        }
    }, [actionExecutor, pendingActivationActionBusy, pendingActivationPresentation, pendingRecoveryApproval.requestApproval,
        resumeActions.execute, resumeActions.executeForCaller, resumeActions.binding, sessionAccountLifetime, sessionId]);

    // Continue from the transcript: the one replay continuation a stopped Session offers when
    // its native conversation cannot be resumed. The child keeps this Session's approval rows.
    const continueFromTranscript = React.useCallback(async (): Promise<boolean> => {
        const outcome = await openNewSessionSourceContextNavigation({
            sourceSessionId: sessionId,
            forkPoint: { type: 'latest' },
            serverId: sessionRouteServerId ?? null,
            accountLifetime: sessionAccountLifetime,
            continuation: true,
            waitingMessages: readWaitingMessagesForNewSession(storage.getState().sessionPending[sessionId], sessionAccountScope),
            navigateToNewSession: route => router.push(route),
        });
        return outcome.kind === 'opened';
    }, [router, sessionAccountLifetime, sessionAccountScope, sessionId, sessionRouteServerId]);
    // The one tap that continues with history: a failed Resume's alert and a start failure whose
    // conversation is gone both open this same continuation, so its approval rows always move.
    const continueWithHistory = React.useCallback(() => {
        fireAndForget(continueFromTranscript().catch((error: unknown) => {
            Modal.alert(t('common.error'), error instanceof Error ? error.message : t('session.resumeFailed'));
            return false;
        }), { tag: 'SessionComposer.continueWithHistory' });
    }, [continueFromTranscript]);

    // Explicit Resume and accepted input wake failures share the same recovery projection.
    const presentResumeFailureRecovery = React.useCallback((presentation: ReturnType<typeof resolveResumeFailurePresentation>,
        silent = false, targetHome = resolvePortableServerIdentityForRoutingId(sessionRouteServerId),
        agentTitle = currentAgentLabel, invocation?: CurrentUiContextCommandInvocation,
        diagnostic?: Pick<Parameters<typeof alertActionFailure>[0], 'failureCause' | 'requestId'>): boolean => {
        if (presentation.kind === 'directory_missing') {
            setDirectoryRecovery({ scopeKey: sessionAccountScopeKey, busy: false, failure: presentation, targetHome,
                ...(invocation ? { invocation } : {}) });
            return true;
        }
        if (presentation.kind === 'agent_setup') {
            if (!silent) presentMachineAgentRefusal(presentation.errorCode,
                reachableMachineTarget?.machineId ?? ownerMetadata?.machineId ?? null, agentTitle, presentation.failureCause);
            return true;
        }
        if (presentation.kind !== 'alert' || !presentation.recovery) return false;
        // Continue is offered under the person's replay-resume preference, as a stopped Session's Resume offers it.
        const canContinue = presentation.recovery === 'continue_from_transcript'
            && resolveHappierReplayConfig(storage.getState().settings).enabled;
        // Home names the Team, or the Session is shared through only one; otherwise the sentence stands without a step.
        const sharingTeamIds = new Set(session.access?.sources?.flatMap(source => 'teamId' in source ? [source.teamId] : []));
        const signInTeamId = presentation.recovery !== 'team_sign_in' ? null
            : presentation.signInTeamId ?? (sharingTeamIds.size === 1 ? [...sharingTeamIds][0]! : null);
        if (!silent) alertActionFailure({ ...diagnostic, reason: presentation.message, code: presentation.errorCode ?? null,
            ...resumeFailureTitle(presentation.message, presentation.errorCode ?? null),
            context: { phase: 'session.open', targetHome, reasonCode: presentation.reasonCode ?? null },
            ...(presentation.recovery === 'connected_accounts' ? {
                recovery: { label: t('connectedServices.title'), onPress: () => router.push('/(app)/settings/connected-services') },
            } : canContinue ? {
                recovery: { label: t('common.continue'), onPress: continueWithHistory },
            } : signInTeamId && sessionRouteServerId ? {
                recovery: presentTeamSignInRequired({ code: 'team_authentication_required', teamId: signInTeamId,
                    serverId: sessionRouteServerId, accepted: [], navigate: href => router.push(href) }).action,
            } : {}),
        });
        return true;
    }, [continueWithHistory, currentAgentLabel, ownerMetadata?.machineId, presentMachineAgentRefusal, reachableMachineTarget?.machineId,
        router, session.access?.sources, sessionAccountScopeKey, sessionRouteServerId]);

    // A send that could not resume a stopped Session keeps the row queued behind
    // "Stopped by you"; the banner cannot say why, so the true reason is presented here.
    const presentSubmitWakeFailure = React.useCallback((result: Readonly<{
        errorCode?: string; errorMessage?: string; errorDetail?: unknown; stopHoldResumeFailed?: true;
    }>) => {
        if (showCloudConsent(result.errorCode, result.errorMessage)) return;
        const presentation = resolveResumeFailurePresentation(result, t('session.resumeFailed'));
        if (isEmbedWindowContext()) {
            // Home holds the message whatever the reason was.
            if (resumeFailureNeedsOwner(presentation) || result.stopHoldResumeFailed) Modal.alert(t('session.embedded.nobodyCanAnswer'));
            return;
        }
        if (presentResumeFailureRecovery(presentation) || !result.stopHoldResumeFailed
            || presentation.kind !== 'alert' || readSessionAutoResumeRefusalV1(result.errorDetail) === 'held_by_person') return;
        alertActionFailure({ ...resumeFailureTitle(presentation.message, null), reason: presentation.message, code: null });
    }, [presentResumeFailureRecovery, showCloudConsent]);

    // Handle resuming an inactive session
    const handleResumeSession = React.useCallback(async (opts?: { silent?: boolean; approvedNewDirectoryCreation?: boolean;
        invocation?: CurrentUiContextCommandInvocation; heldOriginalLocalId?: string;
        /** An Embed's visitor may not start the stopped computer: a Send lets Home keep the message instead. */
        onWaitsForPerson?: () => void }): Promise<boolean> => {
        const silent = opts?.silent === true;
        const resumeMachineId = reachableMachineTarget?.machineId ?? ownerMetadata?.machineId ?? null;
        const resumeDirectory = reachableMachineTarget?.basePath ?? ownerMetadata?.path ?? null;
        // Capture the attempted Home before asynchronous admission can change the selected profile.
        const targetHome = resolvePortableServerIdentityForRoutingId(sessionRouteServerId);

        const maybeAlert = (message: string, code: string | null = null,
            diagnostic?: Pick<Parameters<typeof alertActionFailure>[0], 'failureCause' | 'requestId'>) => {
            if (silent) return;
            alertActionFailure({ ...diagnostic, ...resumeFailureTitle(message, code), reason: message, code,
                context: { phase: 'session.open', targetHome } });
        };

        if (sessionMachineAccessRemoved || session.historicalContentReadOnly) return false;
        // Its machine's Start already waits for the person: Resume opens that decision rather than leaving it behind.
        if (sessionStartApprovalId && !silent) {
            openSessionStartApproval();
            return false;
        }

        // A cloud Session on the Home has no computer or folder to check; the Home answers for it.
        const needsMachine = resumeEligibility !== 'unknown' && session.runtimePlacement?.kind !== 'home';
        if (needsMachine && (!resumeMachineId || !agentId
            || !resumeDirectory && !isMachineStartedByWaitingInput(sessionMachineRecord))) {
            maybeAlert(t('session.resumeFailed'));
            return false;
        }

        if (!isResumable) {
            if (silent) return false;

            const replayCfg = resolveHappierReplayConfig(storage.getState().settings);
            if (replayCfg.enabled && resumeMachineId) {
                if (!isMachineReachable) {
                    maybeAlert(t(machineReachability === 'unknown' ? 'newSession.machineUnavailableStatus' : 'session.machineOfflineCannotResume'));
                    return false;
                }

                // Continuation is authored through the canonical New Session
                // screen with this Session attached as source context, so the
                // one Replay-seeded creation owner (`session.spawn_new`)
                // creates the child. The legacy `session.continueWithReplay`
                // RPC stays a compatibility ingress with no UI product use.
                // That page says what comes along, and nothing starts before its Send.
                // Opening it does not resume this Session, so the answer stays
                // false and an armed continuation keeps its banner and queued row.
                try {
                    await continueFromTranscript();
                } catch (e) {
                    maybeAlert(e instanceof Error ? e.message : t('session.resumeFailed'));
                }
                return false;
            }

            maybeAlert(t('session.resumeFailed'));
            return false;
        }

        if (needsMachine && !isMachineReachable) {
            if (pendingActivationPresentation?.primaryAction === 'process_when_online') {
                return await handlePendingActivationRequest('process_when_online', opts?.invocation);
            }
            maybeAlert(t(pendingActivationPresentation?.titleKey ?? (machineReachability === 'unknown'
                ? 'newSession.machineUnavailableStatus' : 'session.machineOfflineCannotResume')));
            return false;
        }

        // The Session says "Resuming…" from the press on: the request may first have to load code and read the Session.
        const canPresentResumeResult = () => composerPresentationMountedRef.current && sessionAccountLifetime?.isCurrent();
        const endResuming = () => {
            if (acceptedSessionAccountLifetime?.isCurrent()) storage.getState().clearSessionResuming(sessionId);
        };
        let opened = false;
        try {
            if (!sessionAccountLifetime?.isCurrent() || !sessionRouteServerId) return false;
            storage.getState().markSessionResuming(sessionId);
            const input = {
                sessionId,
                // The child transport already binds the exact Home and Session.
                ...(!isEmbedWindowContext() ? { serverId: sessionRouteServerId } : {}),
                intent: 'resume' as const,
                ...(opts?.approvedNewDirectoryCreation === true ? {
                    approvedNewDirectoryCreation: true,
                } : {}),
            };
            // A held Pending original's resume is that input's own request: its id is the resume's request id,
            // which the resume owner carries as the user-request execution authorization.
            const result = await (opts?.invocation ? opts.invocation.execute(resumeActions, 'session.open', input, { retainEffectResult: true })
                : resumeActions.execute('session.open', input, {
                    retainEffectResult: true,
                    ...(opts?.heldOriginalLocalId ? { actionRequestId: opts.heldOriginalLocalId } : {}),
                    onApprovalPending: endResuming,
                }));

            if (!result.ok) {
                if (result.errorCode === 'cancelled' || !canPresentResumeResult()) return false;
                if (isEmbedWindowContext() && result.errorCode === 'held_by_person') {
                    if (!silent) Modal.alert(t('session.embedded.stoppedByPerson'));
                    return false;
                }
                const presentation = resolveResumeFailurePresentation({ errorCode: result.errorCode, errorMessage: result.error, details: result.details,
                    failureCause: result.failureCause },
                    t('session.resumeFailed'), resolveSessionActionDefaultTarget(sessionActionDefaultBackend), session);
                // Only the owner can go on: Home keeps the visitor's message until then, and the visitor learns no reason.
                if (isEmbedWindowContext() && (isWaitingForPersonRefusal(result) || resumeFailureNeedsOwner(presentation))) {
                    if (opts?.onWaitsForPerson) opts.onWaitsForPerson();
                    else if (!silent) Modal.alert(t('session.embedded.nobodyCanAnswer'));
                    return false;
                }
                if (showCloudConsent(result.errorCode, result.error)) return false;
                const diagnostic = { failureCause: result.failureCause, requestId: result.requestId };
                if (presentResumeFailureRecovery(presentation, silent, targetHome, undefined, opts?.invocation, diagnostic)) return false;
                if (presentation.kind === 'plugin_disabled' && presentation.pluginId) {
                    const pluginId = presentation.pluginId;
                    if (!silent) alertActionFailure({ ...diagnostic, ...resumeFailureTitle(presentation.message, presentation.errorCode ?? null),
                        reason: presentation.message, code: presentation.errorCode,
                        context: { phase: 'session.open', targetHome },
                        recovery: { label: t('settingsPlugins.managePlugin'),
                            onPress: () => {
                                const route = buildPluginDetailRoute('settings', pluginId);
                                router.push({ ...route, params: { ...route.params, ...storeMachineRouteParams(
                                    resumeMachineId ? { serverId: sessionRouteServerId, machineId: resumeMachineId } : null,
                                ) } });
                            } },
                    });
                } else if (presentation.kind !== 'directory_missing' && presentation.kind !== 'agent_setup') {
                    if (!silent && !presentSessionCredentialReconnectFailure(presentation,
                        () => router.push('/(app)/settings/connected-services'), Modal.alert)) {
                        maybeAlert(presentation.message, presentation.errorCode ?? null, diagnostic);
                    }
                }
                return false;
            }
            if (typeof result.result !== 'object' || result.result === null
                || !('status' in result.result) || result.result.status !== 'opened') return false;
            if (canPresentResumeResult()) setDirectoryRecovery((current) => current?.scopeKey === sessionAccountScopeKey ? null : current);
            // On success, the session will become active and UI will update automatically
            opened = true;
            if (acceptedSessionAccountLifetime?.isCurrent()) storage.getState().armSessionResumingFallback(sessionId);
            return true;
        } catch (error) {
            if (!isAbortError(error) && canPresentResumeResult()) maybeAlert(t('session.resumeFailed'), readRpcErrorCode(error));
            return false;
        } finally {
            if (!opened) endResuming();
        }
    }, [resumeActions.execute, resumeActions.executeForCaller, resumeActions.binding, acceptedSessionAccountLifetime, agentId, continueFromTranscript, handlePendingActivationRequest, pendingActivationPresentation, presentResumeFailureRecovery, sessionAccountLifetime, sessionAccountScopeKey, sessionRouteServerId, executionRunsEnabled, isMachineReachable, machineReachability, isResumable, resumeEligibility, reachableMachineTarget, router, session, sessionActionDefaultBackend, sessionId, sessionMachineAccessRemoved, sessionStartApprovalId, openSessionStartApproval, showCloudConsent]);
    handleUsageLimitRecoveryResumeNowRef.current = handleResumeSession;

    const withdrawManagedWakeInput = React.useCallback(async (row: PendingMessage) => {
        await handleEditPendingMessage({ id: row.id, text: row.text,
            displayText: row.displayText, message: row, mode: 'withdraw' });
    }, [handleEditPendingMessage]);
    const handleManagedWakeRecovery = useManagedWakeRecovery({
        accountLifetime: sessionAccountLifetime, authorization: managedWakeAuthorization,
        presentation: pendingActivationPresentation, actionExecutor,
        busy: pendingActivationActionBusy, setBusy: setPendingActivationActionBusy,
        requestApproval: pendingRecoveryApproval.requestApproval,
        onResume: handleResumeSession, onWithdraw: withdrawManagedWakeInput,
    });

    const handleContinueInFreshFolder = React.useCallback(async () => {
        setDirectoryRecovery(current => current?.scopeKey === sessionAccountScopeKey ? { ...current, busy: true } : current);
        try {
            await handleResumeSession({ approvedNewDirectoryCreation: true, invocation: currentDirectoryRecovery?.invocation });
        } finally {
            setDirectoryRecovery((current) => current?.scopeKey === sessionAccountScopeKey ? { ...current, busy: false } : current);
        }
    }, [currentDirectoryRecovery?.invocation, handleResumeSession, sessionAccountScopeKey]);

    // The committed-but-inactive recovery. The banner offers it only once
    // canonical facts say the Session has no live runtime, and it does nothing
    // itself: starting a Session belongs to `handleResumeSession`, which every
    // other inactive-session affordance already uses. A successful start makes
    // the notice untrue, so it goes.
    const handleArmedContinuationResume = React.useCallback(async () => {
        const resumed = await handleResumeSession({ silent: false });
        if (!resumed) return;
        setArmedContinuationOutcome((current) => (
            current?.scopeKey === sessionAccountScopeKey ? null : current
        ));
    }, [sessionAccountScopeKey, handleResumeSession]);

    useSessionResumeRequestListener(
        sessionId,
        React.useCallback((invocation, target) => handleResumeSession({ invocation, heldOriginalLocalId: target?.heldOriginalLocalId }),
            [handleResumeSession]),
        sessionRouteServerId,
    );

    const providerName = sessionActionDefaultBackendEntry?.title
        ?? resolveSessionActionDefaultBackendTitle({
            session,
            sessionActionDefaultBackendEntryTitle: sessionActionDefaultBackendEntry?.title ?? null,
            fallbackTitle: agentCore
                ? t(agentCore.uiConnectedService.labelKey)
                : formatAgentLikeIdForDisplay(agentId),
        })
        ?? t('status.unknown');
    // Once access is withdrawn the Machine record is gone; the Session keeps the host it ran on, which the header
    // names too, so the notices never fall back to "this machine" while the header says which one.
    const retainedSessionHost = typeof ownerMetadata?.host === 'string' ? ownerMetadata.host.trim() : '';
    const machineName = !sessionMachineRecord && retainedSessionHost
        ? keepHyphenatedNameTogether(retainedSessionHost) : getMachineSentenceName(sessionMachineRecord);

    const targetMachinePlatform = typeof ownerMetadata?.platform === 'string'
        ? ownerMetadata.platform
        : null;
    const takeoverSourceSessionTitle = externalSessionRuntime.externalSessionLink
        ? sessionDisplayTitle(session, sessionRouteServerId) : null;
    const takeoverSourceAgentLabel = externalSessionIdentityPresentation.agentLabel;
    const takeoverSourceCheckout = typeof ownerMetadata?.path === 'string' ? ownerMetadata.path : null;
    const takeoverMachineId = externalSessionRuntime.externalSessionLink?.machineId ?? '';
    const takeoverMachineRecord = useServerScopedMachine(sessionRouteServerId, takeoverMachineId);
    const takeoverDirectorySuggestion = React.useMemo(() => suggestExternalSessionTakeoverDirectory({
        metadata: ownerMetadata, targetMachineId: takeoverMachineId, targetMachine: takeoverMachineRecord,
    }), [ownerMetadata, takeoverMachineId, takeoverMachineRecord]);
    // Only a run of ours records where the Agent keeps the conversation.
    const takeoverIsOwnRun = React.useMemo(() => Boolean(
        externalSessionRuntime.externalSessionLink && ownerMetadata
            && deriveLinkFromHostedMetadata(ownerMetadata, { requireExactSource: true }),
    ), [externalSessionRuntime.externalSessionLink, ownerMetadata]);
    const takeoverSourceIdentity = React.useMemo(() => ({
        sessionTitle: takeoverSourceSessionTitle,
        agentLabel: takeoverSourceAgentLabel,
        machineLabel: machineName,
        checkout: takeoverSourceCheckout,
    }), [machineName, takeoverSourceAgentLabel, takeoverSourceCheckout, takeoverSourceSessionTitle]);
    const externalSessionTakeover = useExternalSessionTakeover({
        sessionId,
        accountLifetime: sessionAccountLifetime,
        hasWriteAccess,
        externalSessionRuntime,
        sourceIdentity: takeoverSourceIdentity,
        directorySuggestion: takeoverDirectorySuggestion,
        isOwnRun: takeoverIsOwnRun,
        targetMachinePlatform,
    });
    const externalControlFooter = useSessionViewExternalControlFooter({
        readContinuationDraftText: composerTextStore.getPrompt,
        sessionId,
        session,
        hasWriteAccess,
        externalSessionRuntime,
        externalSessionRuntimePresentation,
        externalSessionIdentityPresentation,
        materializeNeeded: externalTranscriptAuthorityState.sharing.kind === 'requires_persisted_import',
        importPublished: externalTranscriptAuthorityState.sharing.kind === 'published_snapshot',
        externalSessionOperationPresentation,
        externalSessionOperationShell,
        externalSessionTakeover,
        takeoverSourceIdentity,
        isHiddenSystemSessionSession,
        sessionRouteServerId,
        machineId,
        sessionAccountLifetime,
        executionRunsEnabled,
        router,
    });

    const externalSendUnavailableReason = externalControlFooter?.continueInNewSession
        ? t('externalSessions.operationContinueInNewSessionToSend')
        : undefined;

    const localLaunchStarting = React.useMemo(
        () => pendingMessages.some((message) => isLaunchOwnedPendingMessage(message) && message.pendingLaunch?.state === 'starting'),
        [pendingMessages],
    );
    const runtimeDisplayState = resolveSessionViewRuntimeDisplayState({
        session,
        localLaunchStarting,
        isSessionActive,
        isResumable: resumeEligibility === 'unknown' ? null : isResumable,
        isMachineReachable,
        machineReachability,
        allowInputWhileInactive: persistedVoiceComposerRouting?.kind === 'adapter_text'
            || (resumeEligibility === 'unknown' && isResumable),
        embeddedReadOnlyNotice: embedded?.readOnlyNotice,
        externalOperationBlocksNewOperation: externalSessionOperationShell.blocksNewOperation,
        externalControlFooter,
        providerName,
        machineName,
        machineAccessRemoved: sessionMachineAccessRemoved,
        machineListing: sessionMachineListing,
    });
    const inactiveUi = runtimeDisplayState.inactiveUi;
    const bottomNotice = runtimeDisplayState.bottomNotice;

    const isReadOnly = session.access?.capabilities.submitAgentInput !== true;
    // An embedded arm that cannot send but may change the model keeps the composer's controls only:
    // no text field or send that could never succeed.
    const embeddedComposerControlsOnly = embedded !== null && isReadOnly && canSelectModel;
    const shouldShowInput = ownsComposerSeat && inactiveUi.shouldShowInput
        && !sessionMachineAccessRemoved
        && !isEncryptedSessionLocked
        // Register only the input presentation that the render branch actually mounts.
        && (embedded === null || (embedded.composer !== 'none' && (!isReadOnly || embeddedComposerControlsOnly)));
    const dockBlocksComposerFocus = useNewSessionDockBlocksComposerFocus();
    const composerFocusAvailable = shouldShowInput && !dockBlocksComposerFocus;
    React.useLayoutEffect(() => {
        if (!composerFocusAvailable) composerInputFocusedRef.current = false;
    }, [composerFocusAvailable]);
    /**
     * The one Composer mutability rule for this Session screen. Both public
     * snapshots and the host attachment row's mutation affordances read it, so
     * a read-only Session, a blocked external operation, or an `editAndSubmit`
     * lock cannot leave an enabled control whose transaction the owner refuses.
     */
    const isComposerMutationEditable = React.useCallback(
        (inputLock: Readonly<{ mode?: string }> | null): boolean => (
            !isReadOnly
            && !externalSessionOperationShell.blocksNewOperation
            && inputLock?.mode !== 'editAndSubmit'
        ),
        [externalSessionOperationShell.blocksNewOperation, isReadOnly],
    );
    // PEP owns the current-UI command transport; Lane 08 only publishes this
    // mounted Session's local Board/Companion port through the incumbent target.
    const applySessionPresentationIntentFromCommand = React.useCallback(
        (intent: Parameters<SessionPresentationIntentApplier>[0], onCompanionMutation?: Parameters<SessionPresentationIntentApplier>[1]) => (
            sessionPresentationApplierRef.current?.(intent, onCompanionMutation) ?? { status: 'unavailable' as const }
        ),
        [],
    );
    // Opens a chip only on the composer the person is looking at; otherwise the registry keeps the
    // request until this surface is focused and presented again.
    const hasComposerActionChip = (chipKey: string): boolean => chipKey === SESSION_MODEL_PICKER_CHIP_KEY
        ? canSelectModel : composerActionChipKeysRef.current.has(chipKey);
    const readFavoriteModelKey = () => {
        const requested = pickerTeamCredentialModel ?? selectedConnectedAccount
            ?? resolveCanonicalNativeModelSelectionRef(existingSessionNativeModels, existingSessionSelectedModelRef);
        const applied = sessionModelPickerValueFromRef(appliedRoute);
        const sourceBound = [applied, requested].some(ref => isTeamCredentialProviderModelPickerValue(ref)
            || (ref !== null && isSessionModelRefSourceBound(ref)));
        const currentModel = session.active === true && sourceBound
            ? sessionModelPickerValueFromRef(modelSelectionDisposition?.activeRouteSelection)
            : requested;
        return favoriteModelPickerKey(currentModel);
    };
    const readTeamFavoriteRows = () => {
        const input = {
            agentTargetKey: modelPickerAgentTargetKey ?? '',
            declarationContext,
            teamCredentialResources: teamCredentialCatalog.resources,
            teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
            teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
            teamCredentialCatalogCondition: teamCredentialCatalog.condition,
            teamNameById: teamCredentialCatalog.teamNameById,
            homeNameByTeamId: teamCredentialCatalog.homeNameByTeamId,
        };
        const rows = new Map(buildTeamCredentialModelPickerSections(input)
            .flatMap(section => section.options.map(row => [favoriteModelPickerKey(row.value), row] as const)));
        return (key: string, ref: Parameters<typeof retainedTeamModelUnavailableReason>[0]) => {
            const row = rows.get(key);
            const selection = row?.value ?? null;
            const sourceLabel = row?.source?.label ?? t('teams.credentials.title');
            if (isTeamCredentialProviderModelPickerValue(selection) && row?.availability === 'available') {
                return { sourceLabel, selection, reason: undefined, consequence: row.consequence };
            }
            return { sourceLabel, selection: null, consequence: undefined, reason: row?.unavailableReason ?? retainedTeamModelUnavailableReason(ref, input) };
        };
    };

    // A Search row may outlive a catalog refresh or a runner change. Activation
    // reads the same choice from the mounted composer before using it.
    const readLiveTeamFavorite = useEventCallback((
        address: typeof sessionComposerAddress,
        accountLifetime: typeof sessionAccountLifetime,
        key: string,
        ref: Parameters<typeof retainedTeamModelUnavailableReason>[0],
    ) => {
        if (!composerPresentationMountedRef.current || address !== sessionComposerAddress
            || accountLifetime !== sessionAccountLifetime
            || !accountLifetime?.isCurrent() || !canSelectModel) return null;
        const choice = readTeamFavoriteRows()(key, ref);
        return {
            ...choice,
            alreadyActive: session.active === true && key === readFavoriteModelKey()
                && !effectiveModelTransitionActionRequired && !modelSelectionDisposition?.selectionTransitionPending,
            apply: publishTeamCredentialModelSelection,
        };
    });

    // Search reads the Account favorites for this Session's Agent as it opens.
    const readModelFavorites = (): readonly SessionComposerModelFavorite[] => {
        if (!canSelectModel || !modelPickerAgentTargetKey) return [];
        const { settings, settingsScope } = storage.getState();
        if (!areServerAccountScopesEqual(settingsScope, sessionAccountScope)) return [];
        const applied = sessionModelPickerValueFromRef(appliedRoute);
        const selectedKey = readFavoriteModelKey();
        const entries = projectFavoriteModelEntries(settings.currentFavoriteModelSelectionsV1 ?? [],
            { backendTargetKey: modelPickerAgentTargetKey },
            readFavoriteModelPresentations(settingsScope));
        let readTeamFavorite: ReturnType<typeof readTeamFavoriteRows> | undefined;
        return entries.map((entry): SessionComposerModelFavorite => {
            const savedRef = entry.ref;
            if ('source' in savedRef && savedRef.source === 'team_resource') {
                readTeamFavorite ??= readTeamFavoriteRows();
                const choice = readTeamFavorite(entry.key, savedRef);
                const current = entry.key === selectedKey;
                const readLive = () => readLiveTeamFavorite(sessionComposerAddress, sessionAccountLifetime, entry.key, savedRef);
                return {
                    key: entry.key,
                    label: entry.label,
                    sourceLabel: choice.sourceLabel,
                    current,
                    requiresRestart: session.active === true && !current && Boolean(choice.selection),
                    unavailableReason: choice.reason,
                    ...(choice.consequence && !current ? { consequence: choice.consequence } : {}),
                    apply: async () => {
                        const live = readLive();
                        if (!live?.selection) {
                            Modal.alert(t('common.unavailable'), live?.reason ?? t('common.unavailable'));
                            return false;
                        }
                        if (live.alreadyActive) {
                            Modal.alert(entry.label, t('commandPalette.commands.favoriteModelCurrent'));
                            return true;
                        }
                        // The row said something else when Search opened.
                        if (live.consequence !== choice.consequence) {
                            Modal.alert(t('common.error'), t('teams.credentials.edit.conflict'));
                            return false;
                        }
                        return live.apply(live.selection);
                    },
                    invokeAction: async ({ executeOrdinaryChildAction, serverId }) => {
                        if (!executeOrdinaryChildAction || (serverId && serverId !== sessionRouteServerId)) {
                            return { ok: false, errorCode: 'unsupported_action', error: 'command_palette_entry_unavailable' };
                        }
                        const live = readLive();
                        if (!live?.selection) return { ok: false, errorCode: 'target_unavailable', error: live?.reason ?? 'model_selection_unavailable' };
                        if (live.alreadyActive) return { ok: true, result: { status: 'already_active' } };
                        return executeOrdinaryChildAction('session.model.set', buildExistingSessionModelActionInput({
                            sessionId, teamCredentialModel: live.selection,
                        }));
                    },
                };
            }
            const ref = resolveCanonicalNativeModelSelectionRef(existingSessionNativeModels, savedRef);
            const effort = entry.reasoningEffort;
            const current = sessionModelSelectionKey(ref) === selectedKey;
            const requiresRestart = session.active === true && !current && (isTeamCredentialProviderModelPickerValue(applied) || (applied !== null && 'source' in applied) || 'source' in ref);
            return {
                key: entry.key,
                label: entry.label,
                ...(effort ? { reasoningEffort: effort } : {}),
                sourceLabel: entry.sourceLabel ?? (requiresRestart && !isSessionModelRefSourceBound(ref)
                    ? t('settingsProviders.models.builtIn') : null),
                current,
                requiresRestart,
                apply: () => publishFavoriteModelSelection(ref, effort),
                invokeAction: async ({ executeOrdinaryChildAction, serverId }) => {
                    if (!executeOrdinaryChildAction || (serverId && serverId !== sessionRouteServerId)) {
                        return { ok: false, errorCode: 'unsupported_action', error: 'command_palette_entry_unavailable' };
                    }
                    const input = readSelectableModelActionInput(ref);
                    if (!input) return { ok: false, errorCode: 'target_unavailable', error: 'model_selection_unavailable' };
                    const outcome = await executeOrdinaryChildAction('session.model.set', input);
                    if (!outcome.ok || effort === undefined || ActionApprovalRequestCreatedResultSchema.safeParse(outcome.result).success) {
                        return outcome;
                    }
                    return executeOrdinaryChildAction(SESSION_CONFIG_OPTION_SET_ACTION_ID_V1, buildExistingSessionConfigOptionActionInput({
                        sessionId,
                        configId: PROVIDER_REASONING_EFFORT_OPTION_ID,
                        valueId: effort,
                    }));
                },
            };
        });
    };
    const requestComposerActionChipOpen = (chipKey: string, anchorRef?: React.RefObject<View | null>): boolean => {
        if (!readSurfaceFocused() || !readSurfacePresented() || !hasComposerActionChip(chipKey)) return false;
        // The model picker is the status line's own picker; its entry is the one the banner's "Choose another" takes.
        if (chipKey === SESSION_MODEL_PICKER_CHIP_KEY) {
            openSessionModelPicker();
            return true;
        }
        setComposerActionChipOpenRequest((current) => ({
            chipKey,
            ...(anchorRef ? { anchorRef } : {}),
            key: String((Number.parseInt(current?.key ?? '0', 10) || 0) + 1),
        }));
        return true;
    };
    const activeComposerPresentationTarget = useStableComposerPresentationTarget(activeComposerRef, {
        submitDraft: options => activeComposerRefRef.current.kind === 'session' ? agentInputSendRef.current(options)
            : Promise.resolve({ ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable' }),
        readPickedAttachments: () => attachmentDraftManager,
        readScope: () => composerPresentationAccountLifetime?.scope ?? null,
        readReferenceWorkspace: () => companionAddress ? resolveWorkspaceTargetForSession(companionAddress) : null,
        readAttachmentComposition: () => !composerPluginActionScopeSignal.aborted && composerAttachmentAvailabilityEntriesById
            ? { composerAttachmentsById: composerAttachmentAvailabilityEntriesById, localize: composerPluginPresentation.localizePluginText } : null,
        isAttachmentCompositionLoading: () => daemonMergedProjection.phase === 'loading',
        readRevision: readActiveComposerPresentationRevision,
        replace: (text, expectedRevision) => {
            const currentRevision = readActiveComposerPresentationRevision();
            if (currentRevision !== expectedRevision) {
                return currentRevision;
            }
            setVisibleComposerDraftValue(text);
            return readActiveComposerPresentationRevision();
        },
        readSnapshot: () => {
            const edit = pendingMessageEditRef.current;
            const snapshot = activeComposerRef.kind === 'pendingMessage' && edit?.localId === activeComposerRef.localId
                ? readPendingMessageComposerSnapshot(edit)
                : readSessionComposerSnapshot();
            const inputLock = composerInputEffects.readComposerInputLock();
            return {
                ...snapshot,
                state: {
                    focused: composerFocusAvailable && readSurfaceFocused() && composerInputFocusedRef.current,
                    editable: isComposerMutationEditable(inputLock),
                    submittable: !isReadOnly && !externalSessionOperationShell.blocksNewOperation && !isComposerSending && inputLock === null,
                    submitting: isComposerSending,
                    running: isSessionActive,
                    ...(inputLock ? { inputLock } : {}),
                },
            };
        },
        commitDocument: (input) => commitSessionComposerDocument(input, activeComposerRef),
        applySessionPresentationIntent: applySessionPresentationIntentFromCommand,
        applyDraftAgentIntent: inSessionAgentPicker.applyDraftAgentIntent,
        applyDraftModelIntent: inSessionAgentPicker.applyDraftModelIntent,
        commitDocumentEmitsChange: true,
        createAttachmentInstanceId: randomUUID,
        setComposerDecorations: composerInputEffects.setComposerDecorations,
        acquireComposerInputLock: composerInputEffects.acquireComposerInputLock,
        isCurrent: () => shouldShowInput && readComposerSeatCurrent() && isActiveComposerPresentationCurrent(),
        // A retained hidden surface stays registered but yields command targeting to a presented one.
        isPresented: () => composerFocusAvailable && readSurfacePresented(),
        focusComposer: () => {
            if (
                !composerFocusAvailable
                || !readSurfaceFocused()
                || !composerPresentationMountedRef.current
                || composerRefV1Key(activeComposerRefRef.current)
                    !== composerRefV1Key(activeComposerRef)
                || (composerPresentationAccountLifetime !== null && !composerPresentationAccountLifetime.isCurrent())
            ) {
                return false;
            }
            const focus = composerFocusRequestRef.current;
            if (!focus) return false;
            focus();
            return true;
        },
        openActionChip: requestComposerActionChipOpen,
        openPromptPicker: () => promptPickerOpenRequestRef.current?.() ?? false,
        readPromptPicker: () => promptPickerOpenRequestRef.current?.read() ?? null,
        openAttachmentPicker: () => {
            if (!attachmentsUploadsAvailable || isUploadingAttachments || activeComposerRefRef.current.kind !== 'session' || !filePickerRef.current) return false;
            openAttachmentFilePickerFiles(filePickerRef.current);
            return true;
        },
        hasActionChip: hasComposerActionChip,
        readModelFavorites,
    });
    const sessionComposerPresentationTarget = useStableComposerPresentationTarget(sessionComposerRef, {
        submitDraft: options => activeComposerRefRef.current.kind === 'session' ? agentInputSendRef.current(options)
            : Promise.resolve({ ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable' }),
        readPickedAttachments: () => attachmentDraftManager,
        readScope: () => composerPresentationAccountLifetime?.scope ?? null,
        readReferenceWorkspace: () => companionAddress ? resolveWorkspaceTargetForSession(companionAddress) : null,
        readAttachmentComposition: () => !composerPluginActionScopeSignal.aborted && composerAttachmentAvailabilityEntriesById
            ? { composerAttachmentsById: composerAttachmentAvailabilityEntriesById, localize: composerPluginPresentation.localizePluginText } : null,
        isAttachmentCompositionLoading: () => daemonMergedProjection.phase === 'loading',
        readRevision: () => existingSessionComposerOwner.read().revision,
        replace: (text, expectedRevision) => {
            const snapshot = readSessionComposerSnapshot();
            if (snapshot.revision !== expectedRevision) return snapshot.revision;
            const result = commitSessionComposerDocument({
                expectedRevision,
                mutation: {
                    text,
                    references: snapshot.references,
                    attachments: snapshot.attachments,
                },
            }, sessionComposerRef);
            return result.status === 'applied'
                ? result.revision
                : existingSessionComposerOwner?.read().revision ?? snapshot.revision;
        },
        readSnapshot: () => {
            const inputLock = composerInputEffects.readComposerInputLock();
            return {
                ...readSessionComposerSnapshot(),
                state: {
                    focused: composerFocusAvailable && readSurfaceFocused()
                        && activeComposerRefRef.current.kind === 'session'
                        && composerInputFocusedRef.current,
                    editable: isComposerMutationEditable(inputLock),
                    submittable: !isReadOnly && !externalSessionOperationShell.blocksNewOperation && !isComposerSending && inputLock === null,
                    submitting: isComposerSending,
                    running: isSessionActive,
                    ...(inputLock ? { inputLock } : {}),
                },
            };
        },
        commitDocument: (input) => commitSessionComposerDocument(input, sessionComposerRef),
        applySessionPresentationIntent: applySessionPresentationIntentFromCommand,
        applyDraftAgentIntent: inSessionAgentPicker.applyDraftAgentIntent,
        applyDraftModelIntent: inSessionAgentPicker.applyDraftModelIntent,
        commitDocumentEmitsChange: true,
        createAttachmentInstanceId: randomUUID,
        setComposerDecorations: composerInputEffects.setComposerDecorations,
        acquireComposerInputLock: composerInputEffects.acquireComposerInputLock,
        isCurrent: () => (
            composerPresentationMountedRef.current
            && shouldShowInput
            && readComposerSeatCurrent()
            && composerPresentationAccountLifetime !== null
            && composerPresentationAccountLifetime.isCurrent()
        ),
        // The ordinary draft remains writable by its background owner, but it
        // is not the presented input while a queued message is being edited.
        isPresented: () => composerFocusAvailable && readSurfacePresented() && activeComposerRefRef.current.kind === 'session',
        focusComposer: () => {
            if (!composerFocusAvailable || !readSurfaceFocused() || activeComposerRefRef.current.kind !== 'session') return false;
            const focus = composerFocusRequestRef.current;
            if (!focus) return false;
            focus();
            return true;
        },
        openActionChip: requestComposerActionChipOpen,
        openPromptPicker: () => activeComposerRefRef.current.kind === 'session'
            && (promptPickerOpenRequestRef.current?.() ?? false),
        readPromptPicker: () => activeComposerRefRef.current.kind === 'session'
            ? promptPickerOpenRequestRef.current?.read() ?? null : null,
        openAttachmentPicker: () => {
            if (!attachmentsUploadsAvailable || isUploadingAttachments || activeComposerRefRef.current.kind !== 'session' || !filePickerRef.current) return false;
            openAttachmentFilePickerFiles(filePickerRef.current);
            return true;
        },
        hasActionChip: hasComposerActionChip,
        readModelFavorites,
    });
    React.useEffect(() => !shouldShowInput ? undefined : activeComposerRef.kind === 'session'
        ? registerSessionComposerPresentationTarget(sessionComposerAddress, activeComposerPresentationTarget)
        : registerComposerPresentationTarget(activeComposerRef, activeComposerPresentationTarget), [
        activeComposerPresentationTarget,
        activeComposerRef,
        sessionComposerAddress,
        shouldShowInput,
    ]);
    const showsNoticeInsteadOfInput = ownsComposerSeat && !shouldShowInput && (bottomNotice !== null || sessionMachineAccessRemoved);
    React.useEffect(() => showsNoticeInsteadOfInput ? registerClosedSessionComposer(sessionComposerAddress) : undefined,
        [sessionComposerAddress, showsNoticeInsteadOfInput]);
    React.useEffect(() => {
        if (!shouldShowInput || activeComposerRef.kind === 'session') return;
        return registerSessionComposerPresentationTarget(sessionComposerAddress, sessionComposerPresentationTarget);
    }, [activeComposerRef.kind, sessionComposerAddress, sessionComposerPresentationTarget, shouldShowInput]);
    React.useEffect(() => {
        if (shouldShowInput) notifySessionComposerModelFavoritesChanged(sessionComposerAddress);
    }, [canSelectModel, declarationContext, modelPickerAgentTargetKey, sessionComposerAddress, shouldShowInput,
        teamCredentialCatalog.condition, teamCredentialCatalog.displayNames, teamCredentialCatalog.homeNameByTeamId,
        teamCredentialCatalog.resources, teamCredentialCatalog.resourceStatusByKey, teamCredentialCatalog.teamNameById]);
    // Catalog replacement and surface-focus transitions change the derived
    // view without changing the persisted document revision. Notify
    // presentation readers so an external composer transaction cannot observe
    // a stale ready view, and so an observer sees this Composer stop being
    // focused when its mounted surface is no longer the focused one.
    // Focus and presentation transitions reach this by subscription, not as render inputs.
    React.useEffect(() => followSignal(presence, (current) => {
        const focused = current.visible && current.focused;
        notifyComposerPresentationTargetChanged(activeComposerRef);
        if (activeComposerRef.kind === 'pendingMessage') {
            notifyComposerPresentationTargetChanged(sessionComposerRef);
        }
        if (composerFocusAvailable && focused) flushPendingRegisteredSessionComposerFocus(sessionComposerAddress);
        if (composerFocusAvailable && focused && current.presented) flushPendingRegisteredSessionComposerActionChip(sessionComposerAddress);
    }), [activeComposerRef, composerAttachmentAvailabilityEntriesById, composerFocusAvailable, daemonMergedProjection.phase, presence, sessionComposerAddress, sessionComposerRef]);
    const transcriptInteraction = transcriptSource.useInteraction();

    const isLocallyAttached = !isHiddenSystemSessionSession && isSessionLocallyAttached(session);
    const machineAgent = useMachineAgent({
        machineId,
        agentId: agentId ?? '',
        enabled: Boolean(agentId),
        load: isLocallyAttached,
        serverId: sessionRouteServerId,
    });
    const cliAuthState: CliAuthStatusData['state'] | null = machineAgent?.signIn.status === 'signedIn' ? 'logged_in'
        : machineAgent?.signIn.status === 'signedOut' ? 'logged_out'
            : machineAgent ? 'unknown' : null;
    const [controlSwitchTo, setControlSwitchTo] = React.useState<'remote' | null>(null);
    const controlSwitchAttemptIdRef = React.useRef(0);
    const controlSwitchCallerRef = React.useRef<AbortController | null>(null);
    React.useEffect(() => {
        if (controlSwitchTo === 'remote' && !isLocallyAttached) {
            setControlSwitchTo(null);
        }
    }, [controlSwitchTo, isLocallyAttached]);

    React.useEffect(() => {
        if (!controlSwitchTo) return;
        const attemptId = controlSwitchAttemptIdRef.current;
        const timeoutMs = readControlSwitchUiTimeoutMsFromEnv();
        if (timeoutMs <= 0) return;
        const timeoutId = setTimeout(() => {
            if (controlSwitchAttemptIdRef.current !== attemptId) return;
            controlSwitchCallerRef.current?.abort();
            setControlSwitchTo(null);
            controlSwitchAttemptIdRef.current = 0;
            Modal.alert(t('common.error'), t('errors.failedToSwitchControl'));
        }, timeoutMs);
        return () => clearTimeout(timeoutId);
    }, [controlSwitchTo]);

    const [followBottomIntentSeq, setFollowBottomIntentSeq] = React.useState(0);
    const requestMountedTranscriptFollow = React.useCallback(() => {
        // The sync send boundary already established durable own-send tail intent before
        // optimistic projection. This key is only the mounted physical takeover command.
        if (!composerPresentationMountedRef.current) return;
        setFollowBottomIntentSeq((current) => current + 1);
    }, []);

    // Determine the status text to show for inactive sessions
    const inactiveStatusText = inactiveUi.inactiveStatusTextKey ? t(inactiveUi.inactiveStatusTextKey) : null;

        const pendingComposerDocument = pendingMessageEdit?.document ?? null;
        const sessionAccessChip = useSessionAccessComposerChip({
            target: collaborationTarget,
            // Compact summary input only; the roster is loaded by the mounted editor.
            access: session.access ?? null,
            // Anchoring the compact editor to the chip needs pointer geometry the
            // narrow and native hosts do not have, so those hand off to the
            // Collaboration surface instead. A Home whose Collaboration destination
            // is not admitted keeps the anchored editor, which explains why.
            onOpen: collaborationAvailable && (Platform.OS !== 'web' || foldCollaborationHeaderEntry)
                ? openSessionAccess
                : null,
            // The anchored compact editor keeps its own way out to the full
            // Collaboration surface with Access focused.
            onOpenFullSurface: collaborationAvailable ? openSessionAccess : null,
        });
        // Run… (C4): the shared Workflow picker and start composer, started from this Session.
        const sessionWorkflowRunChip = useSessionWorkflowRunChip({
            sessionId,
            serverId: sessionRouteServerId || null,
            disabled: isReadOnly,
        });
        const sessionWorkflowRunChips = React.useMemo(() => [sessionWorkflowRunChip], [sessionWorkflowRunChip]);
        const pickComposerAttachmentFile = React.useCallback(() => {
            openAttachmentFilePickerFiles(filePickerRef.current);
        }, [filePickerRef]);
        const pickComposerAttachmentImage = React.useCallback(() => {
            openAttachmentFilePickerImages(filePickerRef.current);
        }, [filePickerRef]);
        const takeComposerAttachmentPhoto = React.useCallback(() => {
            takeAttachmentPhoto(filePickerRef.current);
        }, [filePickerRef]);
        const appendComposerLinkedPath = React.useCallback((path: string) => {
            setVisibleComposerDraftValue((prev) => {
                const base = prev ?? '';
                const spacer = base.length === 0 || base.endsWith(' ') || base.endsWith('\n') ? '' : ' ';
                return `${base}${spacer}@${path} `;
            });
        }, [setVisibleComposerDraftValue]);
        const imageInputAvailability = readSessionImageInputAvailability(armedContinuationTarget ? null : session);
        const sessionExtraActionPresentation = useSessionAgentInputExtraActionChips({
            sessionId,
            sessionAddress: companionAddress,
            accountScope: sessionAccountScope,
            accountScopeIsCurrent: sessionAccountLifetime?.isCurrent ?? null,
            // Collaboration is a primary-presentation entry; an embedded composer has none.
            sessionAccess: embedded ? null : sessionAccessChip,
            attachmentsUploadsEnabled,
            attachmentsUploadsAvailable,
            imageInputDisabledReason: imageInputAvailability.available
                ? undefined : t('common.imageInputUnsupported', { agent: currentAgentLabel }),
            isReadOnly,
            isUploadingAttachments,
            onPickAttachmentFile: pickComposerAttachmentFile,
            onPickAttachmentImage: pickComposerAttachmentImage,
            onTakeAttachmentPhoto: takeComposerAttachmentPhoto,
            onAttachmentsPicked: addPickedAttachments,
            onPasteAttachmentImage: pasteAttachmentImage,
            onAppendLinkedPath: appendComposerLinkedPath,
            reviewCommentsEnabled,
            reviewScope,
            reviewCommentDrafts,
            defaultBackendTarget: resolveSessionActionDefaultTarget(sessionActionDefaultBackend),
            defaultBackendId: sessionActionDefaultBackend?.defaultBackendId ?? null,
            readInstructionsText: readVisibleComposerText,
            browserContext: browserContextComposerContext,
        });
        const removeComposerAttachment = React.useCallback((instanceId: string) => {
            const ref = activeComposerRef;
            if (ref.kind !== 'session') {
                const snapshot = readComposerPresentationSnapshot(ref);
                if (!snapshot) return;
                applyComposerPresentationTransaction({
                    ref,
                    transaction: {
                        expectedRevision: snapshot.revision,
                        operations: [{ kind: 'attachment.remove', instanceId }],
                    },
                });
                return;
            }
            const exactTarget = sessionRouteServerId
                ? readSessionComposerPresentationTargetAtAddress({
                    serverId: sessionRouteServerId,
                    sessionId: ref.sessionId,
                })
                : null;
            if (!exactTarget) return;
            const snapshot = exactTarget?.readSnapshot?.();
            if (!snapshot) return;
            exactTarget.applyTransaction({
                expectedRevision: snapshot.revision,
                operations: [{ kind: 'attachment.remove', instanceId }],
            });
        }, [activeComposerRef, sessionRouteServerId]);
        const composerAttachmentDrafts = React.useMemo(() => (
            pendingComposerDocument?.attachments
            ?? existingSessionComposerOwner.read().document.composerAttachments
        ), [
            composerDocumentRenderEpoch,
            existingSessionComposerOwner,
            pendingComposerDocument?.attachments,
        ]);
        const composerAttachmentViews = React.useMemo(
            () => composerAttachmentDrafts.map((attachment) => composerAttachmentDraftToView(attachment, {
                entriesById: composerAttachmentAvailabilityEntriesById,
            })),
            [composerAttachmentAvailabilityEntriesById, composerAttachmentDrafts],
        );
        const composerAttachmentRowItems = React.useMemo(() => {
            return projectComposerAttachmentRowItems({
                attachments: composerAttachmentViews,
                // Removal is a Composer mutation; a read-only or locked scope
                // gets preview and picker access without a control the
                // transaction owner would refuse.
                ...(isComposerMutationEditable(composerInputEffects.composerInputLock)
                    ? { onRemove: removeComposerAttachment }
                    : {}),
                entriesById: composerAttachmentAvailabilityEntriesById ?? undefined,
                renderSurface: composerPluginPresentation.renderAttachmentSurface,
                resolveInteraction: composerPluginPresentation.resolveAttachmentInteraction,
            });
        }, [
            composerAttachmentViews,
            composerAttachmentAvailabilityEntriesById,
            composerInputEffects.composerInputLock,
            composerPluginPresentation.renderAttachmentSurface,
            composerPluginPresentation.resolveAttachmentInteraction,
            isComposerMutationEditable,
            removeComposerAttachment,
        ]);
        const openComposerPluginAction = React.useCallback((action: PluginContributedActionDescriptor) => {
            return openSessionComposerContributedAction({
                controller: composerPluginActionController,
                action,
                signal: composerPluginActionScopeSignal,
            });
        }, [composerPluginActionController, composerPluginActionScopeSignal, openSessionComposerContributedAction]);
        const composerPluginActionChips = composerPluginPresentation.extraActionChips;
        const agentInputSendRef = React.useRef<(options?: AgentInputSendOptions) => Promise<ActionExecuteResult>>(async () => ({
            ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable',
        }));
        const handleAgentInputSend = React.useCallback(
            (options?: AgentInputSendOptions) => {
                if (!sessionAccountLifetime) return;
                const submission = activeComposerRefRef.current.kind === 'session' && !options?.permissionRedirect
                    ? submitSessionDraft({ sessionTarget: { ...sessionAccountLifetime.scope, sessionId }, sendOptions: options })
                    : agentInputSendRef.current(options);
                fireAndForget(submission.then(result => {
                    // This failure precedes mounted Send, which presents its own later failures.
                    if (!options?.permissionRedirect && !result.ok && result.errorCode === 'attachment_persistence_failed') {
                        alertComposerActionResultFailure(result);
                    }
                }), { tag: 'SessionView.composer.dispatch' });
            },
            [sessionAccountLifetime, sessionId],
        );
        const canAttachExpression = !isReadOnly
            && !externalSessionOperationShell.blocksNewOperation
            && composerInputEffects.composerInputLock?.mode !== 'editAndSubmit'
            && isComposerMutationEditable(composerInputEffects.composerInputLock);
        const handleExpressionAttachment = React.useCallback<ExpressionAttachmentHandler>(
            (attachment, delivery) => {
                if (!canAttachExpression || !sessionAccountLifetime?.isCurrent()) return;
                const ref = activeComposerRefRef.current;
                if (delivery === 'send' && ref.kind === 'session') {
                    handleAgentInputSend({
                        inputTextOverride: '',
                        preserveDraft: true,
                        composerAttachmentsOverride: [attachment],
                    });
                    return;
                }
                const owner = ref.kind === 'pendingMessage'
                    ? pendingComposerDocumentOwnerRef.current
                    : existingSessionComposerOwner;
                if (!owner) return;
                const snapshot = owner.read();
                const nextAttachments = [...snapshot.document.composerAttachments, attachment].map((item) =>
                    composerAttachmentDraftToView(item, {
                        entriesById: composerAttachmentAvailabilityEntriesById,
                    }),
                );
                commitSessionComposerDocument({
                    expectedRevision: snapshot.revision,
                    mutation: {
                        text: snapshot.document.text,
                        references: composerReferencesFromStructuredMentions({
                            text: snapshot.document.text,
                            mentions: snapshot.document.structuredInputMentions,
                        }),
                        attachments: nextAttachments,
                    },
                }, ref);
            },
            [
                canAttachExpression,
                commitSessionComposerDocument,
                composerAttachmentAvailabilityEntriesById,
                existingSessionComposerOwner,
                handleAgentInputSend,
                sessionAccountLifetime,
            ],
        );
        const currentModelAskFailure = modelAskFailure && modelAskFailure.sessionId === sessionId
            && modelAskFailure.scopeKey === sessionAccountScopeKey
            && modelAskFailure.intentSignature === JSON.stringify(recipientState.sessionMessage) ? modelAskFailure : null;
        const sessionTalk = React.useMemo(() => ({
            sessionId, serverId: sessionRouteServerId ?? null,
            intent: recipientState.sessionMessage, onIntentChange: recipientState.setSessionMessage,
            ...(currentModelAskFailure ? { failure: { busy: isComposerSending, onRetry: handleAgentInputSend } } : {}),
        }), [sessionId, sessionRouteServerId, recipientState.sessionMessage, recipientState.setSessionMessage,
            currentModelAskFailure, isComposerSending, handleAgentInputSend]);
        const routingControls = useSessionAgentInputRoutingControls({
            isReadOnly,
            participantTargets,
            recipientState,
            sessionTalk,
            sessionId,
            serverId: sessionRouteServerId,
        });
        const walkthroughRecipient = routingControls.walkthroughEngine !== undefined;
        const walkthroughEngine = routingControls.walkthroughEngine ?? null;
        const sessionAttachmentRowItems = React.useMemo(() => (
            projectAgentInputAttachmentRowItems({
                items: [
                    ...(pendingComposerDocument ? [] : routingControls.attachmentRowItems),
                    ...(pendingComposerDocument ? [] : sessionExtraActionPresentation.attachmentRowItems),
                    ...composerAttachmentRowItems,
                ],
                transferAttachments: !pendingComposerDocument ? agentInputAttachments : undefined,
            })
        ), [
            agentInputAttachments,
            composerAttachmentRowItems,
            pendingComposerDocument,
            routingControls.attachmentRowItems,
            sessionExtraActionPresentation.attachmentRowItems,
        ]);
        // The attention label also covers blocked input. Only the awareness
        // owner's concurrent work/request facts prevent a route recovery restart.
        const isRuntimeFreshActiveTurn = sessionStatus.awareness.operational.reasons.some(
            reason => reason === 'working' || reason === 'permission_required' || reason === 'action_required',
        );
        // "This session gets" (P8 U8.3): the capabilities chip and its one apply line share one P2 owner.
        const sessionCapabilitiesTarget = React.useMemo(() => ({
            kind: 'session' as const, sessionId, serverId: sessionRouteServerId ?? null, readOnly: isReadOnly,
        }), [sessionId, sessionRouteServerId, isReadOnly]);
        const stopSessionForCapabilities = React.useCallback(async () => (
            await executeSessionLifecycleAction('session.stop', sessionId, { serverId: sessionRouteServerId, stopIntent: 'lifecycle_control' })
        ).success, [sessionId, sessionRouteServerId]);
        const resumeSessionForCapabilities = React.useCallback(() => handleResumeSession({ silent: true }), [handleResumeSession]);
        const sessionCapabilities = useExistingSessionCapabilitiesChip({
            target: sessionCapabilitiesTarget,
            machineName: sessionMachineRecord ? getMachineSentenceName(sessionMachineRecord) : t('common.machine'),
            machineOnline: machineReachability === 'unknown' ? null : isMachineReachable,
            turnSettled: !isRuntimeFreshActiveTurn,
            stop: stopSessionForCapabilities,
            resume: resumeSessionForCapabilities,
        });
        const sessionCapabilitiesChip = agentId ? sessionCapabilities.chip : null;
        const sessionComposerSkillSource = sessionCapabilities.skillSource;
        const intentionalRestartRecoveryEvidenceAtMs = React.useMemo(() => (
            resolveSessionIntentionalRestartRecoveryEvidenceAtMs({
                activeAt: sessionRuntimeStatusSource.activeAt,
                latestReadyEventAt: sessionRuntimeStatusSource.latestReadyEventAt,
                latestTurnStatus: sessionRuntimeStatusSource.latestTurnStatus,
                latestTurnStatusObservedAt: sessionRuntimeStatusSource.latestTurnStatusObservedAt,
            })
        ), [
            sessionRuntimeStatusSource.activeAt,
            sessionRuntimeStatusSource.latestReadyEventAt,
            sessionRuntimeStatusSource.latestTurnStatus,
            sessionRuntimeStatusSource.latestTurnStatusObservedAt,
        ]);
        const intentionalRestartSignals = React.useMemo<ReadonlyArray<SessionIntentionalRestartSignal>>(() => (
            deriveSessionIntentionalRestartSignals({
                runtimeIssue: sessionRuntimeStatusSource.lastRuntimeIssue ?? null,
                events: intentionalRestartSourceEvents,
            })
        ), [
            intentionalRestartSourceEvents,
            sessionRuntimeStatusSource.lastRuntimeIssue,
        ]);
        // The "Runs through" popover names this Agent's Gateways and Providers from the picker's own
        // projection; a model-restricted embed names no other source.
        const sessionRouteSources = React.useMemo(() => providersFeatureEnabled && !embedded?.allowedModels && providerAgentTargetKey ? {
            ...existingSessionSourceBrowse,
            agentTargetKey: providerAgentTargetKey,
            shownSources: providerModelProjection.data?.groups ?? EMPTY_SESSION_MODEL_PROJECTION_GROUPS,
            hiddenSources: providerModelProjection.data?.hiddenSources ?? EMPTY_SESSION_ROUTE_HIDDEN_SOURCES,
        } : undefined, [embedded?.allowedModels, existingSessionSourceBrowse, providerAgentTargetKey, providerModelProjection.data, providersFeatureEnabled]);
        const applySessionConnectedServicesAuthBinding = React.useCallback(async (
            input: PublicActionInputById[typeof SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1],
        ): Promise<SessionConnectedServiceAuthSwitchResult> => {
            const initial = await actionExecutor.execute(SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1, input, {
                surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
                defaultSessionId: sessionId, serverId: sessionRouteServerId,
            });
            if (!sessionAccountScope || !sessionAccountLifetime?.isCurrent()) {
                throw new Error('action_account_scope_changed');
            }
            const settled = await resumeActionExecutionResult({
                result: initial,
                actionId: SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1,
                actionInput: input,
                scope: sessionAccountScope,
                onApprovalPending: pendingRecoveryApproval.requestApproval,
            });
            return readSessionConnectedServiceAuthSwitchActionResult(settled);
        }, [actionExecutor, pendingRecoveryApproval.requestApproval, sessionAccountLifetime, sessionAccountScope, sessionId, sessionRouteServerId]);
        const readSessionConnectedServicesAuthOptions = React.useCallback(async () => {
            const result = await callWorkflowAction({
                actionId: ACTION_OPTIONS_RESOLVE_ACTION_ID_V1,
                input: {
                    actionId: SESSION_CONNECTED_SERVICE_AUTH_SET_ACTION_ID_V1, fieldPath: 'routing',
                    draftInput: { sessionId, machineId: controlMachineTarget?.machineId },
                },
                context: { surface: 'ui', authority: 'present_user', defaultSessionId: sessionId, serverId: sessionRouteServerId },
                execute: createFrontDoorActionExecute(actionExecutor),
                accountLifetime: sessionAccountLifetime,
                parseResult: value => getActionSpec(ACTION_OPTIONS_RESOLVE_ACTION_ID_V1).outputSchema!
                    .parse(value) as PublicActionResultById[typeof ACTION_OPTIONS_RESOLVE_ACTION_ID_V1],
            });
            return result.options.flatMap(option => {
                const routing = SessionConnectedServiceAuthSwitchRoutingSchema.safeParse(option.value);
                return routing.success ? [routing.data] : [];
            });
        }, [actionExecutor, controlMachineTarget?.machineId, sessionAccountLifetime, sessionId, sessionRouteServerId]);
        const requestedRouteSelection = React.useMemo(() => {
            const requested = effectiveModelTransitionActionRequired?.requestedSelection;
            if (!requested) return null;
            if (!isTeamCredentialProviderModelPickerValue(requested)) return requested;
            const { kind: _kind, ...ref } = requested;
            return { source: 'team_resource' as const, ...ref };
        }, [effectiveModelTransitionActionRequired?.requestedSelection]);
        const sessionAuthRoute = React.useMemo<Parameters<typeof useSessionConnectedServicesAuthSwitch>[0]['route']>(() => ({
                phase: session.active === true || (!modelSelectionDisposition?.proposedSelectionV2 && !modelSelectionDisposition?.contextSelection)
                    ? 'running' : 'draft',
                selection: requestedRouteSelection ?? modelSelectionDisposition?.proposedSelectionV2?.ref ?? modelSelectionDisposition?.contextRouteSelection ?? null,
                appliedSelection: modelSelectionDisposition?.activeRouteSelection ?? null,
                // Without applied evidence (before the first answer, or after the vendor changed the model)
                // the published model still says the source; not for a Team or connected choice, which it cannot name.
                reportedSelection: modelSelectionDisposition?.lastAppliedRouteSelection ?? confirmedProviderRoute
                    ?? (modelSelectionDisposition?.proposedSelectionV2 && !modelSelectionDisposition.proposedSelection
                        ? null : modelSelectionDisposition?.reportedSelection ?? null),
                appliedProviderSource: providerLaunchBinding ? {
                    connectionId: providerLaunchBinding.connectionId, ...providerLaunchBinding.displaySnapshot,
                } : null,
                appliedConnectedAccountBindings,
                selectedConnectedAccountBinding: visibleLocalModelTransitionActionRequired?.connectedAccountBinding,
                transitionPending: Boolean(requestedRouteSelection) || (modelSelectionDisposition?.selectionTransitionPending ?? false),
                sources: providerModelProjection.data?.groups,
                teamSources: teamCredentialCatalog.resources.map(resource => ({
                    teamId: resource.teamId, resourceId: resource.id, displayName: teamCredentialCatalog.displayNames[resource.id] ?? t('common.unavailable'),
                })),
        }), [session.active, modelSelectionDisposition, requestedRouteSelection, providerLaunchBinding, appliedConnectedAccountBindings, confirmedProviderRoute,
            visibleLocalModelTransitionActionRequired?.connectedAccountBinding,
            providerModelProjection.data?.groups, teamCredentialCatalog.displayNames, teamCredentialCatalog.resources]);
        const activePoolPin = session[SESSION_OWNER_METADATA_PROJECTION]?.ownerMetadata.connectedServices?.multiProviderPoolPinV1;
        const sessionConnectedServicesAuthSwitch = useSessionConnectedServicesAuthSwitch({
            pinnedPool: activePoolPin && sessionAccountLifetime ? { pin: activePoolPin, lifetime: sessionAccountLifetime } : undefined,
            sessionConfiguration: session,
            routeSources: sessionRouteSources,
            nativeAgentTargetKey: providerAgentTargetKey,
            readRoutingOptions: readSessionConnectedServicesAuthOptions,
            route: sessionAuthRoute,
            sessionId,
            agentId,
            agentTitle: currentAgentLabel,
            machineId: controlMachineTarget?.machineId ?? null,
            serverId: sessionRouteServerId,
            connectedAccounts: currentSessionAgentCatalogEntry?.connectedAccounts ?? [],
            connectedToNativeSwitchUnsupported: currentLifecycleAgentCapabilities?.capabilities.connectedToNativeSwitchUnsupported,
            armedAuthoringTarget: armedContinuationTarget ? armedContinuationTarget.authoringTarget : undefined,
            armedBindings: inSessionAgentPicker.armedContinuation?.selection.connectedServices,
            setArmedBinding: inSessionAgentPicker.armedContinuationSubmission ? undefined : inSessionAgentPicker.setArmedBinding,
            agentIdentity: currentSessionAgentCatalogEntry
                ? parseQualifiedPluginContributionKey(currentSessionAgentCatalogEntry.qualifiedId)
                : null,
            teamCredentialResources: teamCredentialConnectedServiceResources,
            teamCredentialDisplayNames: teamCredentialCatalog.displayNames,
            teamCredentialResourceStatusByKey: teamCredentialCatalog.resourceStatusByKey,
            teamNameById: teamCredentialCatalog.teamNameById,
            sessionMetadata: ownerMetadata,
            settings: {
                connectedServicesDefaultProfileByServiceId: settings.connectedServicesDefaultProfileByServiceId,
                connectedServicesProviderStateSharingSettingsV1: settings.connectedServicesProviderStateSharingSettingsV1,
            },
            switchingDisabledReason: isReadOnly
                ? 'read_only'
                : isRuntimeFreshActiveTurn
                    ? 'active_turn'
                    : null,
            sessionActive: session.active === true,
            intentionalRestartSignals,
            intentionalRestartRecoveryEvidenceAtMs,
            passiveProviderRecoveryServiceId,
            applyBinding: applySessionConnectedServicesAuthBinding,
        });
        const connectedServicesRestartState = sessionConnectedServicesAuthSwitch.restartState;
        const connectedServicesAuthRecoveryChip = sessionConnectedServicesAuthSwitch.connectedServicesAuthChip;
        const sessionStatusResuming = sessionStatus.state === 'resuming';
        const providerBindingBanner = React.useMemo(() => {
            if (modelTransitionFailureText) {
                return {
                    kind: 'unavailable' as const,
                    action: 'choose-model' as const,
                    title: modelTransitionFailureText,
                    body: null,
                    wrapText: true,
                    actionLabel: t('session.providerBinding.chooseModelAction'),
                };
            }
            const requestedTransitionSelection = effectiveModelTransitionActionRequired?.requestedSelection ?? null;
            // A Team resource is named by the Team's own resource, never by the
            // personal Provider connection this session happens to be launched
            // with: naming that connection here would attribute the pending
            // change to a credential nobody chose.
            const requestedTeamSelection = requestedTransitionSelection !== null
                && isTeamCredentialProviderModelPickerValue(requestedTransitionSelection)
                ? requestedTransitionSelection
                : null;
            const requestedProviderSelection = requestedTransitionSelection !== null
                && 'providerConnectionId' in requestedTransitionSelection
                ? requestedTransitionSelection
                : null;
            const requestedProviderGroup = requestedProviderSelection?.providerConnectionId
                ? providerModelProjection.data?.groups.find(
                    (group) => group.connectionId === requestedProviderSelection.providerConnectionId,
                ) ?? null
                : null;
            const requestedTeamResourceName = requestedTeamSelection
                ? teamCredentialCatalog.displayNames[requestedTeamSelection.resourceId] ?? null
                : null;
            const exactRestartSource = exactConnectedAccountRestart
                ? readProjectedConnectedAccountRoute(exactConnectedAccountRestart.modelRef,
                    providerModelProjection.data?.groups, exactConnectedAccountRestart.binding)?.source
                : null;
            const transitionBanner = requestedTransitionSelection && (session.active !== true || modelPublicationRequiresRestart || exactConnectedAccountRestart)
                ? {
                    kind: 'changed' as const,
                    action: 'restart' as const,
                    providerName: requestedTeamSelection
                        ? requestedTeamResourceName ?? requestedTeamSelection.agentTargetKey
                        : exactConnectedAccountRestart
                            ? exactRestartSource?.providerName ?? agentId ?? requestedTransitionSelection.agentTargetKey
                            : requestedProviderGroup?.providerName ?? providerLaunchBinding?.displaySnapshot.providerName
                                ?? agentId ?? requestedTransitionSelection.agentTargetKey,
                    connectionName: requestedTeamSelection
                        ? requestedTeamSelection.modelId
                        : exactConnectedAccountRestart
                            ? exactRestartSource?.connectionName ?? requestedTransitionSelection.modelId
                            : requestedProviderGroup?.connectionName ?? providerLaunchBinding?.displaySnapshot.connectionName
                                ?? requestedTransitionSelection.modelId,
                }
                : null;
            // A shared Team credential that refused this request is the most
            // specific current fact about the binding, so it outranks the
            // binding's own static states — but never a change the person just
            // asked for, which is still waiting on them.
            // Staleness is the usage-limit owner's rule, reused rather than
            // re-decided: once the runtime has done meaningful work after the
            // refusal, the refusal is history and its banner must go.
            if (transitionBanner === null && !sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue) {
                const teamCredentialDenial = presentSessionTeamCredentialDenial({
                    issue: sessionRuntimeStatusSource.lastRuntimeIssue ?? null,
                    resolveResourceDisplayName: (resourceId) => teamCredentialCatalog.displayNames[resourceId] ?? null,
                    resolveSourceOwnerName: (resourceId) => teamCredentialCatalog.resources.find((resource) => resource.id === resourceId)?.sourceOwnerDisplayName ?? null,
                });
                if (teamCredentialDenial) return teamCredentialDenial;
            }
            const bindingBanner = providerBindingPresentation?.banner ?? null;
            const banner = transitionBanner
                // Only a running Session is still on the old connection; a stopped one starts on the changed one.
                // A created computer that sleeps, starts or stops can't answer: that is its own line, not a Provider problem.
                ?? (bindingBanner?.kind === 'changed' && session.active !== true
                    || bindingBanner?.kind === 'status-error' && (machinePower
                        || sessionMachineRecord?.managedMachineRef && providerBindingStatus.unansweredReturn) ? null : bindingBanner);
            if (!banner) return null;
            const params = { provider: banner.providerName, connection: banner.connectionName };
            switch (banner.kind) {
                case 'changed':
                    return {
                        ...banner,
                        title: t('session.providerBinding.changedTitle'),
                        body: t('session.providerBinding.changedBody', params),
                        actionLabel: t('settingsProviders.errors.actions.reviewAndRestart'),
                    };
                case 'unavailable':
                    return {
                        ...banner,
                        title: t('session.providerBinding.unavailableTitle'),
                        body: t('session.providerBinding.unavailableBody', params),
                        actionLabel: t('session.providerBinding.chooseModelAction'),
                    };
                case 'disabled':
                    return {
                        ...banner,
                        title: t('session.providerBinding.disabledTitle'),
                        body: t('session.providerBinding.disabledBody', params),
                        actionLabel: t('settingsProviders.errors.actions.reviewConnection'),
                    };
                case 'incompatible':
                    return {
                        ...banner,
                        title: t('session.providerBinding.incompatibleTitle'),
                        body: t('session.providerBinding.incompatibleBody', params),
                        actionLabel: t('session.providerBinding.chooseModelAction'),
                    };
                case 'status-error':
                    return {
                        ...banner,
                        title: t(banner.errorPresentation.titleKey),
                        body: t(banner.errorPresentation.descriptionKey),
                        actionLabel: t('settingsProviders.errors.actions.retry'),
                    };
            }
        }, [
            modelTransitionFailureText,
            agentId,
            effectiveModelTransitionActionRequired,
            exactConnectedAccountRestart,
            machinePower,
            sessionMachineRecord?.managedMachineRef,
            providerBindingStatus.unansweredReturn,
            modelPublicationRequiresRestart,
            providerBindingPresentation?.banner,
            providerLaunchBinding?.displaySnapshot.connectionName,
            providerLaunchBinding?.displaySnapshot.providerName,
            providerModelProjection.data?.groups,
            session.active,
            sessionRuntimeStatusSource.lastRuntimeIssue,
            sessionRuntimeStatusSource.latestTurnStatus,
            sessionRuntimeStatusSource.latestTurnStatusObservedAt,
            sessionRuntimeStatusSource.hasActivityAfterRuntimeIssue,
            teamCredentialCatalog.displayNames, teamCredentialCatalog.resources,
        ]);
        // The binding family speaks on the composer's one status line, never as a card: its short state,
        // its one recovery when the viewer can take it, and its body as the line's detail.
        const providerBindingLine = React.useMemo<SessionViewProviderBindingLine | null>(() => providerBindingBanner
            ? {
                text: providerBindingBanner.title,
                ...(providerBindingBanner.body ? { detail: providerBindingBanner.body } : {}),
                ...('wrapText' in providerBindingBanner ? { wrapText: true } : {}),
                action: providerBindingBanner.action === 'restart' && (!hasWriteAccess || isRuntimeFreshActiveTurn)
                    ? null
                    : providerBindingBanner.action,
                color: theme.colors.state.attention.textForeground,
            }
            : null, [hasWriteAccess, isRuntimeFreshActiveTurn, providerBindingBanner, theme.colors.state.attention.textForeground]);
        // Queued input waiting on this Session to start speaks on the same line, never as a card: the
        // producer (`resolvePendingActivationBanner`) keeps the fact; the line states it with one recovery.
        // A managed wake keeps its own badge and popover, which own its observed stages.
        const pendingQueueMachineName = getMachineSentenceName(sessionMachineRecord);
        // The main transcript's queue size, said once on the line instead of a header over the queue.
        // Count acknowledged input that is still in the queue. A launch owns its first message
        // and a message already being delivered has a committed transcript slot.
        const mainQueuedMessages = React.useMemo(
            () => pendingMessages.filter((message) => isPendingMessageForRecipient(message, undefined)
                && !isUnacknowledgedLocalPendingMessage(message)
                && !isLaunchOwnedPendingMessage(message) && !isPendingMessageInDelivery(message)),
            [pendingMessages],
        );
        const mainPendingCount = mainQueuedMessages.length;
        const pendingQueueLine = React.useMemo<SessionViewPendingQueueLine | null>(() => {
            if (mainQueuedMessages.some(message =>
                message.pendingDeliveryStatus === 'blocked' && pendingDeliveryWaitsForOwnerInEmbed(message))) {
                return {
                    text: t('session.pendingMessages.indicator', { count: mainPendingCount }),
                    action: null,
                    color: theme.colors.text.tertiary,
                };
            }
            if (pendingActivationPresentation?.holdReason === 'waits_for_person') {
                return { text: t('session.embedded.messageWaits'), wrapText: true, action: null, color: sessionStatus.statusColor };
            }
            // A visitor can't repair a failed start. The message's own row says it when it carries the refusal.
            if (isEmbedWindowContext() && pendingActivationPresentation?.kind === 'failed') {
                return pendingMessages.some(message => message.pendingDeliveryStatus === 'blocked') ? null
                    : { text: t('session.embedded.messageWaits'), wrapText: true, action: null, color: sessionStatus.statusColor };
            }
            // A queued message blocked by the Session's account is the one cause: the presenter's words,
            // with the account chooser as its next action, instead of the activation's own failure title.
            if (sessionDeliveryFailure && !pendingActivationPresentation?.managedWakeProjection) {
                return {
                    text: sessionDeliveryFailure.message,
                    // It says why nothing was sent and what to do next, so it is never cut.
                    wrapText: true,
                    wrapAction: true,
                    ...(sessionDeliveryFailure.detail ? { detail: sessionDeliveryFailure.detail } : {}),
                    action: !hasWriteAccess ? null
                        // A running turn is never cut for this; a closed Session opens again with the message it held.
                        : sessionDeliveryFailure.recovery === 'restart'
                            ? session.active === true ? isRuntimeFreshActiveTurn ? null : 'restart'
                                : canOpenSession && (isMachineReachable || isMachineStartedByWaitingInput(sessionMachineRecord)) ? 'deliver_and_resume' : null
                        : sessionDeliveryFailure.recovery === 'new_session' || sessionDeliveryFailure.recovery === 'sign_in_again'
                            || sessionDeliveryFailure.recovery === 'review_connection' && providerLaunchBinding
                            || sessionDeliveryFailure.recovery === 'choose_model' || connectedServicesAuthRecoveryChip ? sessionDeliveryFailure.recovery : null,
                    color: theme.colors.state.attention.textForeground,
                };
            }
            // The machine's Start waits for the person: that is the one cause, with Review opening that exact approval.
            if (sessionStartApprovalId) {
                return { text: t('managedWake.startWaitingForYou'), action: 'review_start',
                    color: theme.colors.state.attention.textForeground };
            }
            const presentation = pendingActivationPresentation;
            if (!presentation || presentation.managedWakeProjection && presentation.kind !== 'waking') return null;
            const action: SessionViewPendingQueueAction | null = presentation.primaryAction && presentation.row
                ? presentation.primaryAction
                : presentation.secondaryAction && presentation.row?.localId ? 'keep_queued' : null;
            // Offline kinds name the Machine the message waits for.
            const copy = pendingActivationLineCopy(presentation.kind, pendingQueueMachineName, presentation.holdCause, waitingForOwnerName);
            return {
                text: presentation.titleKey ? t(presentation.titleKey) : copy.text,
                // It says why nothing was sent, so it is never cut.
                ...(presentation.detailKey ? { wrapText: true } : {}),
                detail: presentation.detailKey ? t(presentation.detailKey) : copy.detail,
                action,
                color: presentation.kind === 'failed' || presentation.detailKey
                    ? theme.colors.state.attention.textForeground : sessionStatus.statusColor,
            };
        }, [canOpenSession, connectedServicesAuthRecoveryChip, hasWriteAccess, isMachineReachable, isRuntimeFreshActiveTurn, mainPendingCount, mainQueuedMessages, pendingActivationPresentation, pendingMessages, pendingQueueMachineName, providerLaunchBinding, session.active, sessionDeliveryFailure, sessionMachineRecord, sessionStartApprovalId, sessionStatus.statusColor, theme.colors.state.attention.textForeground, theme.colors.text.tertiary, waitingForOwnerName]);
        // An agent exchange paused for the person (lab T1): the held input carries its exact original root.
        const exchangeCheckInRoot = React.useMemo(() => findExchangeCheckInRoot(pendingMessages), [pendingMessages]);
        // Its first message states the launch outcome (a Bot's quiet first-run seed does not).
        const launchOutcomeShown = React.useMemo(
            () => pendingMessages.some((message) => isLaunchOwnedPendingMessage(message)
                && !resolvePendingMessageContentPresentation(message).hostOnboarding),
            [pendingMessages],
        );
        // Only host updates in the queue (a worker's finish, told quietly): they wait for the next turn, not for a send.
        const queuedAreNextTurnUpdates = React.useMemo(
            () => mainQueuedMessages.length > 0 && mainQueuedMessages.every(isNextTurnHostInput),
            [mainQueuedMessages],
        );
        // The account chooser the usage-limit card also opens ("Runs through"), not a second picker.
        const openSessionAccountChooser = useEventCallback(() => {
            if (connectedServicesAuthRecoveryChip) requestComposerActionChipOpen(connectedServicesAuthRecoveryChip.key);
        });
        const mayKeepSessionStopped = React.useMemo(() => !!sessionAccountLifetime && !embedded
            && isSessionAccessOwner(session.access, session.accessLevel)
            && createSessionActionTarget({ session, serverId: sessionRouteServerId ?? null }).canStop,
        [embedded, session, sessionAccountLifetime, sessionRouteServerId]);
        const keepSessionStopped = useEventCallback(async () => {
            const lifetime = sessionAccountLifetime;
            if (!lifetime) return;
            const shouldContinue = () => lifetime.isCurrent() && composerPresentationMountedRef.current;
            const stop = async (): Promise<void> => {
                if (!shouldContinue()) return;
                try {
                    await stopSessionAndRunAction({
                        stopSession: () => executeSessionLifecycleAction('session.stop', sessionId, {
                            serverId: lifetime.scope.serverId, expectedAccountId: lifetime.scope.accountId,
                            stopIntent: 'explicit_stop',
                        }),
                        stopErrorMessage: t('sessionInfo.failedToStopSession'),
                    });
                } catch (error) {
                    presentSessionActionOutcome(error, lifetime, { onRetry: () => { void stop(); }, shouldContinue });
                }
            };
            await stop();
        });
        /** Where the connection this Session runs through is turned on, for the computer it runs on. */
        const openSessionProviderConnection = React.useCallback(async () => {
            if (!providerLaunchBinding) return;
            await dispatchProviderRecoveryAction({ router, recovery: { action: 'review_connection', connectionId: providerLaunchBinding.connectionId,
                machine: readMachineAdministrationTargetRouteParams({ machineId: ownerMetadata?.machineId,
                    serverIdentityId: resolvePortableServerIdentityForRoutingId(session.serverId) ?? undefined }) ?? undefined } });
        }, [ownerMetadata?.machineId, providerLaunchBinding, router, session.serverId]);
        const keyCapRecovery = visibleUsageLimitRecoveryPresentation?.banner.mode === null
            && !visibleUsageLimitRecoveryPresentation.waiting
            && sessionRuntimeStatusSource.lastRuntimeIssue?.usageLimit?.recoveryDecision === 'manual_intervention'
            && ownsSession && providerLaunchBinding && sessionAccountLifetime?.isCurrent()
            && sessionAccountScope && areServerAccountScopesEqual(sessionAccountScope, getActiveServerAccountScope())
            ? (() => {
                const keyUrl = providerLaunchBinding.contributionKey
                    ? readAccountProviderDeclaration(providerLaunchBinding.contributionKey, declarationContext)?.definition.credential?.keyUrl
                    : undefined;
                return {
                    label: t(keyUrl ? 'settingsProvidersCollection.usage.manageKey' : 'settingsProvidersCollection.replace'),
                    onPress: () => {
                        if (!sessionAccountLifetime.isCurrent()) return;
                        if (keyUrl) void openExternalUrlWithFeedback(keyUrl);
                        else void openSessionProviderConnection();
                    },
                };
            })() : null;
        const handlePendingQueueAction = React.useCallback(async (action: Exclude<SessionViewPendingQueueAction, 'restart' | 'deliver_and_resume'>) => {
            if (action === 'review_start') openSessionStartApproval();
            else if (action === 'resume' || action === 'retry') await handleResumeSession();
            else if (action === 'new_session') {
                if (!sessionAccountLifetime?.isCurrent() || !sessionAccountScope) return;
                // The authoring owner shows a refusal or a waiting approval.
                await openSessionAuthoringAction({ sourceSession: { sessionId, serverId: sessionAccountScope.serverId } },
                    sessionAccountLifetime, { executeAction: (_actionId, input, invocation) => actionExecutor.execute('session.authoring.open', input, {
                        serverId: sessionAccountScope.serverId, expectedAccountId: sessionAccountScope.accountId, surface: 'ui',
                        ...(invocation?.signal ? { signal: invocation.signal } : {}) }) });
            }
            else if (action === 'choose_account') openSessionAccountChooser();
            else if (action === 'review_connection') await openSessionProviderConnection();
            else if (action === 'choose_model') openSessionModelPicker();
            // Signing a refused account in again is the existing Connected services recovery.
            else if (action === 'sign_in_again') router.push('/(app)/settings/connected-services');
            else {
                // A computer that answers may have the start under way, and a started Agent takes every queued message.
                const startMayBeRunning = action === 'keep_queued' && isMachineReachable
                    && (pendingActivationPresentation?.kind === 'waiting' || pendingActivationPresentation?.kind === 'waking');
                if (await handlePendingActivationRequest(action) && startMayBeRunning && mayKeepSessionStopped) await keepSessionStopped();
            }
        }, [actionExecutor, handlePendingActivationRequest, handleResumeSession, isMachineReachable, keepSessionStopped, mayKeepSessionStopped,
            openSessionAccountChooser, openSessionModelPicker, openSessionProviderConnection, openSessionStartApproval, pendingActivationPresentation, router,
            sessionAccountLifetime, sessionAccountScope, sessionId]);
        // The machine's guard is about to stop this Session, stopped it, or the next message is waking it.
        const guardPresentationKey = JSON.stringify(ownerMetadata?.sessionGuardStateV1 ?? null);
        // The composer's line is the one place that says the Machine is deleted or its access withdrawn.
        const endedReasonText = inactiveUi.inactiveStatusTextKey === 'session.accessWithdrawn' || inactiveUi.inactiveStatusTextKey === 'session.machineDeleted'
            ? t(inactiveUi.inactiveStatusTextKey) : null;
        // Where a message only waits or is refused, no line may promise that it starts the Session.
        const messageStartsSession = nextMessageStartsSession(session, useSetting('sessionInactiveResumePolicy'), canOpenSession, sessionMachineRecord)
            && endedReasonText === null;
        const guardComposerState = React.useMemo(() => resolveSessionGuardComposerState({
            guard: autoResumeAdmission === 'held_by_person' ? null : readSessionListGuardState(JSON.parse(guardPresentationKey)),
            messageStartsSession,
            sessionActive: session.active === true,
            resuming: sessionStatusResuming,
            nowMs: Date.now(),
        }), [autoResumeAdmission, guardPresentationKey, messageStartsSession, session.active, sessionStatusResuming]);
        const guardMachineId = controlMachineTarget?.machineId ?? null;
        const keepGuardedSessionRunning = React.useCallback(() => {
            if (!guardMachineId || !sessionAccountLifetime?.isCurrent()) return;
            fireAndForget((async () => {
                const kept = await keepMachineGuardWorkRunningViaAction({ machineId: guardMachineId, serverId: sessionRouteServerId || null,
                    expectedAccountId: sessionAccountLifetime.scope.accountId, sessionId });
                if (!kept.ok) Modal.alert(t('machineGuard.session.keepRunning'), t('machineGuard.session.keepRunningFailed'));
            })(), { tag: 'SessionView.guardKeepRunning' });
        }, [guardMachineId, sessionId, sessionRouteServerId, sessionAccountLifetime]);
        useSessionGuardDraftActivity({ textStore: composerTextStore, keepRunning: keepGuardedSessionRunning,
            active: surfaceFocusSignal,
            warningKey: hasWriteAccess && guardMachineId && guardComposerState?.kind === 'warning'
                ? JSON.stringify([sessionAccountScopeKey, sessionId, guardMachineId, guardComposerState.countdownTo]) : null });
        // The approval cards' own source: an open ask there is said by its card, never as "Ready".
        const approvalAskWaiting = approvalRequests.some(request => request.approval.status === 'open');
        const startFailureNotice = React.useMemo(() => {
            // Wait for the queue to settle so the notice points to the appropriate way to retry.
            const queuedInputDeliverable = readQueuedInputDeliverable(pendingMessages, session,
                pendingMessagesLoaded === true || pendingReadState === 'error');
            return queuedInputDeliverable === null ? null : resolveSessionStartFailureNotice({
                issue: session.lastRuntimeIssue,
                sessionActive: session.active === true,
                session,
                appliedProviderBinding: providerLaunchBinding,
                queuedInputDeliverable,
                permissionModeUpdatedAt: session.permissionModeUpdatedAt,
                modelModeUpdatedAt: session.modelModeUpdatedAt,
                conversationGoneIssue: pendingMessages.reduce<ReturnType<typeof readConversationGoneIssue>>((found, message) =>
                    found ?? readConversationGoneIssue(message.pendingDeliveryRuntimeIssue), null),
            });
            // The catalog can bring the name of the person who shares the Session's model.
        }, [pendingMessages, pendingMessagesLoaded, pendingReadState, providerLaunchBinding, session, teamCredentialCatalog.resources]);
        // The account the person chose after the refusal; the Session's own sign-in has no name here.
        const startFailureChosenAccount = startFailureNotice
            && typeof ownerMetadata?.connectedServicesUpdatedAt === 'number'
            && ownerMetadata.connectedServicesUpdatedAt > startFailureNotice.issue.occurredAt
            ? sessionConnectedServicesAuthSwitch.nativeSourceLabel : null;
        // An announced stop and its Keep running outrank the footer's terminal and external Agent lines, which
        // return once the stop is withdrawn. Without a composer there is no status line to say it, so they stay.
        const footerYieldsToGuardStop = shouldShowInput && draftsAdmitted && guardComposerState?.kind === 'warning';
        const composerNotice = resolveSessionComposerNotice({
            blockingQuestionTrayShown: pendingQuestionRequests.length > 0,
            startFailureNoticeShown: startFailureNotice !== null,
            // On a Session of ours the row only offers Import: it says nothing about the work, so the status line still does.
            footerNoticeShown: !footerYieldsToGuardStop
                && ((externalControlFooter !== null && externalSessionRuntime.takeoverRequired) || isLocallyAttached),
        });
        const sessionStatusBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => {
            const badges = [...usageLimitRecoveryBadges, ...staleSessionRunnerBadges, ...cliVersionBadges,
                ...(composerNotice === null ? sessionWorkStateBadges : [])];
            return badges.length > 0 ? badges : EMPTY_AGENT_INPUT_STATUS_BADGES;
        }, [cliVersionBadges, composerNotice, sessionWorkStateBadges, staleSessionRunnerBadges, usageLimitRecoveryBadges]);
        React.useEffect(() => {
            if (composerNotice !== null && activeStatusBadgeKey === SESSION_WORK_STATE_STATUS_BADGE_KEY) setActiveStatusBadgeKey(null);
        }, [activeStatusBadgeKey, composerNotice]);
        const lastTurnFailureText = sessionStatus.awareness.operational.reasons.includes('failed')
            ? describeSessionLastTurnFailure(sessionRuntimeStatusSource.lastRuntimeIssue) : null;
        const { notice: homeNotice, reportUnanswered: reportHomeUnanswered } = useSessionHomeUnusableNotice(sessionRouteServerId);
        reportHomeUnansweredRef.current = reportHomeUnanswered;
        const homeNoticeText = homeNotice?.line ?? null;
        const homeNoticeDetail = homeNotice?.certificate?.body;
        const homeNoticeActionLabel = homeNotice?.action.label ?? null;
        const recoverHome = useEventCallback(() => homeNotice?.action.onPress());
        const permissionRequestsHeldByAwayMachine = React.useMemo(() => transcriptInteraction.machineOffline === true
            && autoResumeAdmission !== 'held_by_person' && session.access?.capabilities.approveRuntimePermissions === true
            ? listPermissionRequestsHeldByAwayMachine(session).length : 0,
        [autoResumeAdmission, session, transcriptInteraction.machineOffline]);
        // The Start the Session's Work pane offers for the same sleeping computer.
        const machineToStart = useWaitingMachine(sessionRouteServerId || null,
            machinePower && permissionRequestsHeldByAwayMachine > 0 ? sessionMachineRecord?.id ?? null : null);
        const machineStartLabel = machineToStart?.action?.label ?? null;
        const machineStartReason = machineToStart?.reason ?? null;
        // Just pressed: the computer says so before its own state does.
        const machinePowerText = machineToStart && !machineToStart.action ? machineToStart.title : machinePower?.word;
        const startSleepingMachine = useEventCallback(() => machineToStart?.action?.onPress());
        const connectionStatus = React.useMemo(() => resolveSessionViewConnectionStatus({
            // The composer's status line is the one place a signed-out Account is said in the composer.
            accountSignedOut: authSurfaceState ? {
                text: t('session.accountSignedOut.status'),
                detail: t('session.accountSignedOut.detail'),
                color: theme.colors.state.attention.textForeground,
            } : null,
            homeUnavailable: homeNoticeText === null ? null
                : { text: homeNoticeText, detail: homeNoticeDetail, color: theme.colors.state.attention.textForeground },
            connectedServicesRestartState,
            restartingText: t('connectedServices.authSwitch.status.restarting'),
            switchFailedText: t('connectedServices.authSwitch.switchFailed'),
            inactiveStatusText,
            endedReasonText,
            inactiveResumeAvailable: !inactiveUi.resumeBlockedWhileStarting && !isSessionActive && isResumable && isMachineReachable
                && offersResume && !sessionMachineAccessRemoved,
            inactiveStop: messageStartsSession && inactiveUi.inactiveStatusTextKey === 'session.inactiveResumable' ? {
                session,
                wakeOnMessageText: t('sessionInfo.inactiveNextMessageCanRestart'),
                canStop: mayKeepSessionStopped,
            } : undefined,
            // The inactive cause's explanation rides the line while the composer shows it.
            inactiveDetail: shouldShowInput ? bottomNotice?.body ?? null : null,
            sessionStatusResuming,
            sessionStatusState: sessionStatus.state,
            sessionStatusText: sessionStatus.statusText,
            waitingForRunSetupAnswer: sessionStatus.waitingForRunSetupAnswer,
            lastTurnFailureText,
            sessionStatusColor: sessionStatus.statusColor,
            sessionStatusDotColor: sessionStatus.statusDotColor,
            sessionStatusPulsing: sessionStatus.isPulsing === true,
            guard: { state: guardComposerState, attentionColor: theme.colors.state.attention.textForeground, quietColor: theme.colors.text.tertiary },
            sessionUnservable: isAskHappierStatusOfferState(sessionStatus.state),
            machineOfflineText: machineReachability === 'unreachable'
                ? machinePower ? `${pendingQueueMachineName} · ${machinePower.word}` : t('session.pendingActivation.queued_offline.title', { machine: pendingQueueMachineName })
                // A created computer that was started is on before anything there answers.
                : providerBindingStatus.awaitingReturn && sessionMachineRecord?.managedMachineRef
                    ? t('managedWake.starting', { machine: pendingQueueMachineName }) : null,
            stoppedByPersonText: !isSessionActive && autoResumeAdmission === 'held_by_person' ? t('sessionWork.states.stopped') : null,
            providerBinding: providerBindingLine,
            pendingQueue: {
                line: pendingQueueLine,
                countText: mainPendingCount > 0
                    ? t(queuedAreNextTurnUpdates ? 'session.pendingMessages.updatesWaiting' : 'session.pendingMessages.indicator', { count: mainPendingCount }) : null,
            },
            usageLimitRecoveryCardShown: visibleUsageLimitRecoveryPresentation !== null,
            // One decision for the approval card and this line (an unknown reachability never claims "offline").
            permissionRequest: resolvePermissionRequestWait({
                statusSaysPermission: sessionStatus.state === 'permission_required',
                waitsForOwner: sessionStatus.awareness.waitsForOwner,
                presentedRequestCount: pendingPermissionRequests.length,
                openRequestCount: permissionRequestsHeldByAwayMachine,
                machineReachable: machineReachability === 'unknown' || isMachineReachable,
            }),
            permissionUnreachableLine: {
                // A computer that sleeps comes back when it's started, so the line says whole what happens to the question.
                ...(machinePower ? {
                    text: [`${t('status.permissionRequired')} · ${machinePowerText}. ${t('session.permissionUnreachable.detail')}`, machineStartReason]
                        .filter(Boolean).join(' '), wrapText: true,
                    ...(machineStartLabel ? { machineAction: 'start' as const } : {}),
                } : { text: t('session.permissionUnreachable.status'), detail: t('session.permissionUnreachable.detail') }),
            },
            approvalAskWaiting,
            composerNotice,
            launchOutcomeShown,
        }), [
            authSurfaceState,
            homeNoticeText,
            homeNoticeDetail,
            composerNotice,
            visibleUsageLimitRecoveryPresentation,
            pendingPermissionRequests.length,
            permissionRequestsHeldByAwayMachine,
            machinePowerText,
            machineStartLabel,
            machineStartReason,
            approvalAskWaiting,
            providerBindingLine,
            pendingQueueLine,
            pendingQueueMachineName,
            machinePower,
            providerBindingStatus.awaitingReturn,
            sessionMachineRecord?.managedMachineRef,
            mainPendingCount,
            queuedAreNextTurnUpdates,
            guardComposerState,
            messageStartsSession,
            theme.colors.state.attention.textForeground,
            theme.colors.text.tertiary,
            connectedServicesRestartState,
            inactiveStatusText,
            endedReasonText,
            inactiveUi.inactiveStatusTextKey,
            session,
            sessionAccountLifetime,
            sessionRouteServerId,
            embedded,
            inactiveUi.resumeBlockedWhileStarting,
            launchOutcomeShown,
            isSessionActive,
            isResumable,
            isMachineReachable,
            machineReachability,
            autoResumeAdmission,
            hasWriteAccess,
            offersResume,
            sessionMachineAccessRemoved,
            shouldShowInput,
            bottomNotice?.body,
            sessionStatus.isPulsing,
            sessionStatus.statusColor,
            sessionStatus.statusDotColor,
            sessionStatusResuming,
            sessionStatus.state,
            sessionStatus.statusText,
            sessionStatus.waitingForRunSetupAnswer,
            lastTurnFailureText,
        ]);
        // A Session in trouble offers one contextual Ask Happier beside its status (D33); the
        // visible screen travels as safe context, and nothing starts before Send.
        const openAskHappier = useAskHappierOpener();
        // It is the status line's own recovery, so it ends that sentence (lab `b-ask E`).
        const askHappierStatusAction = React.useMemo(() => (
            // A closed Session only its owner may start is not in trouble: there is nothing to ask about.
            !embedded && (isSessionActive || canOpenSession) && isAskHappierStatusOfferState(sessionStatus.state)
                ? { label: t('bots.guide.offer'), onPress: () => { openAskHappier(); } }
                : null
        ), [canOpenSession, embedded, isSessionActive, openAskHappier, sessionStatus.state]);
        const askHappierConnectionStatus = React.useMemo(() => (
            connectionStatus && askHappierStatusAction ? { ...connectionStatus, action: askHappierStatusAction } : null
        ), [askHappierStatusAction, connectionStatus]);
        // Applies through the transition owner for the binding banner's explicit Restart.
        // True only once the requested selection is ready; failures are presented.
        // `reopenOnly`: the running Session refuses every model until it opens again, so it isn't asked for one.
        const restartSessionRunnerOnRequestedRoute = React.useCallback(async (opts?: Readonly<{ reopenOnly?: boolean }>): Promise<boolean> => {
            // This operation keeps the presentation it started under: a later show must not revive it.
            const callerSignal = sessionViewCaller.signal;
            if (callerSignal.aborted) return false;
            setModelTransitionFailure(null);
            try {
                // Ask the same transition owner to apply at Send. Live model changes
                // settle here; a restart refusal or a still-armed result needs runner restart.
                const requested = effectiveModelTransitionActionRequired?.requestedSelection;
                if (!opts?.reopenOnly && !exactConnectedAccountRestart && !modelPublicationRequiresRestart && requested && !isTeamCredentialProviderModelPickerValue(requested)) {
                    const result = await actionExecutor.execute('session.model.set', buildExistingSessionModelActionInput({
                        sessionId,
                        ...('source' in requested ? { modelSelection: requested }
                            : { modelId: requested.modelId, providerConnectionId: requested.providerConnectionId }),
                        applyTiming: 'immediate',
                    }), { surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId, signal: callerSignal });
                    if (callerSignal.aborted) return false;
                    if (result.ok) {
                        // An arm is pending application, so empty Continue still needs the restart.
                        if (!(typeof result.result === 'object' && result.result !== null
                            && 'status' in result.result && result.result.status === 'armed')) {
                            setModelTransitionActionRequired(null);
                            return true;
                        }
                    } else {
                        const transition = SessionModelTransitionResultV1Schema.safeParse({ ok: false,
                            ...(result.details && typeof result.details === 'object' ? result.details : {}) });
                        if (!transition.success || transition.data.status !== 'restart_required') {
                            if (presentUnavailableModelTransition(result)) return false;
                            alertComposerActionResultFailure(result);
                            return false;
                        }
                    }
                }
                const restartMachineId = typeof staleSessionRunnerMachineId === 'string'
                    ? staleSessionRunnerMachineId.trim()
                    : '';
                if (!restartMachineId) {
                    if (opts?.reopenOnly || effectiveModelTransitionActionRequired) {
                        alertComposerRuntimeStatusUnavailable();
                    } else {
                        openSessionModelPicker();
                    }
                    return false;
                }
                const actionResult = await actionExecutor.execute('session.runtime.refresh', {
                    sessionId, machineId: restartMachineId, mode: 'force_current_cli',
                    ...(exactConnectedAccountRestart ? { connectedAccountModel: exactConnectedAccountRestart } : {}),
                }, { surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                    signal: callerSignal });
                if (callerSignal.aborted) return false;
                if (!actionResult.ok) {
                    if (actionResult.errorCode !== 'cancelled') alertComposerActionResultFailure(actionResult);
                    return false;
                }
                const result = RestartSessionRunnerResultV1Schema.parse(actionResult.result);
                if (result.status === 'restarted') {
                    setModelTransitionActionRequired(null);
                    return true;
                }
                if (!presentMachineAgentRefusal(result.diagnostics?.errorCode, restartMachineId)) alertComposerRunnerRestartFailure(result);
                return false;
            } catch (error) {
                if (callerSignal.aborted) return false;
                throw error;
            }
        }, [
            actionExecutor,
            effectiveModelTransitionActionRequired,
            exactConnectedAccountRestart,
            modelPublicationRequiresRestart,
            openSessionModelPicker,
            presentMachineAgentRefusal,
            presentUnavailableModelTransition,
            sessionRouteServerId,
            sessionViewCaller,
            sessionId,
            staleSessionRunnerMachineId,
        ]);
        /** Sends held messages as their row's own action would, once the Session can take them. */
        const deliverBlockedMessages = React.useCallback(async (messages: readonly PendingMessage[],
            deliveryIntent: Parameters<typeof sendPendingMessageWithIntent>[0]['deliveryIntent']) => {
            if (!sessionAccountLifetime?.isCurrent()) return;
            for (const message of messages) {
                await sendPendingMessageWithIntent({ sessionId, serverId: sessionRouteServerId ?? undefined,
                    session: storage.getState().sessions[sessionId] ?? session, message,
                    executor: actionExecutor, expectedAccountId: sessionAccountLifetime.scope.accountId,
                    deliveryIntent, isCurrent: () => sessionAccountLifetime.isCurrent() });
            }
        }, [actionExecutor, session, sessionAccountLifetime, sessionId, sessionRouteServerId]);
        /** The message waits for its Session to open again: restart a running one, or start a closed one with it. */
        const reopenForBlockedMessage = React.useCallback(async (action: 'restart' | 'deliver_and_resume') => {
            const blocked = pendingMessages.filter(isPendingMessageBlockedUntilRestart);
            if (action === 'restart') {
                if (await restartSessionRunnerOnRequestedRoute({ reopenOnly: true })) await deliverBlockedMessages(blocked, 'steer_now');
                return;
            }
            await deliverBlockedMessages(blocked.slice(0, 1), canDeliverHeldInputByResume(session) ? 'deliver_and_resume' : 'interrupt_and_send');
        }, [deliverBlockedMessages, pendingMessages, restartSessionRunnerOnRequestedRoute, session]);
        const handleProviderBindingAction = React.useCallback(async () => {
            if (!providerBindingBanner) return;
            if (providerBindingBanner.action === 'retry') {
                await providerBindingStatus.refresh();
                return;
            }
            if (providerBindingBanner.action === 'choose-model') {
                openSessionModelPicker();
                return;
            }
            if (providerBindingBanner.action === 'review-connection') {
                await openSessionProviderConnection();
                return;
            }
            if (!hasWriteAccess) {
                Modal.alert(t('common.error'), t('session.sharing.noEditPermission'));
                return;
            }
            if (!await restartSessionRunnerOnRequestedRoute()) return;
            // The restart answers this refusal, so the message it held goes out as its row's Send now would send it.
            await deliverBlockedMessages(pendingMessages.filter(message => message.pendingDeliveryStatus === 'blocked'
                && message.pendingDeliveryRuntimeIssue?.code === 'provider_binding_changed'), 'steer_now');
        }, [
            deliverBlockedMessages,
            hasWriteAccess,
            openSessionModelPicker,
            openSessionProviderConnection,
            pendingMessages,
            providerBindingBanner,
            providerBindingStatus.refresh,
            restartSessionRunnerOnRequestedRoute,
        ]);
        // One object per set of facts: the composer chrome is memoized, so a fresh line with a fresh
        // action closure on every host render would re-render all of it.
        const agentInputConnectionStatus = React.useMemo(() => (
            connectionStatus
                ? connectionStatus.accountAction === 'sign_in'
                    ? { ...connectionStatus, action: { label: t('session.accountSignedOut.action'), onPress: () => router.push('/restore') } }
                : connectionStatus.homeAction === 'recover' && homeNoticeActionLabel !== null
                    ? { ...connectionStatus, action: { label: homeNoticeActionLabel, onPress: () => { void recoverHome(); } } }
                : connectionStatus.machineAction === 'start' && machineStartLabel !== null
                    ? { ...connectionStatus, action: { label: machineStartLabel, onPress: () => { startSleepingMachine(); } } }
                : connectionStatus.guardAction === 'keep_running' && guardMachineId
                    ? { ...connectionStatus, action: { label: t('machineGuard.session.keepRunning'), onPress: keepGuardedSessionRunning } }
                    : connectionStatus.providerBindingAction && providerBindingBanner
                        ? { ...connectionStatus, action: { label: providerBindingBanner.actionLabel, onPress: handleProviderBindingAction } }
                        : connectionStatus.pendingQueueAction
                            ? { ...connectionStatus, action: {
                                label: connectionStatus.pendingQueueAction === 'review_start' ? t('approvals.review')
                                    : connectionStatus.pendingQueueAction === 'sign_in_again' ? t('connectionStatus.summary.signInAgain')
                                    : connectionStatus.pendingQueueAction === 'new_session' ? t('sessionInfo.newSessionSameSetup')
                                    : connectionStatus.pendingQueueAction === 'review_connection' ? t('settingsProviders.errors.actions.reviewConnection')
                                    : connectionStatus.pendingQueueAction === 'choose_model' ? t('session.providerBinding.chooseModelAction')
                                    : connectionStatus.pendingQueueAction === 'restart' ? t('session.providerBinding.restartAction')
                                    : connectionStatus.pendingQueueAction === 'deliver_and_resume' ? t('session.pendingMessages.actions.deliverAndResume')
                                    : t(`session.pendingActivation.actions.${connectionStatus.pendingQueueAction === 'keep_queued' ? 'keepQueued' : connectionStatus.pendingQueueAction === 'choose_account' ? 'chooseAccount' : connectionStatus.pendingQueueAction}`),
                                onPress: () => fireAndForget(connectionStatus.pendingQueueAction === 'restart' || connectionStatus.pendingQueueAction === 'deliver_and_resume'
                                    ? reopenForBlockedMessage(connectionStatus.pendingQueueAction) : handlePendingQueueAction(connectionStatus.pendingQueueAction!), { tag: 'SessionView.pendingQueueAction' }),
                            } }
                            : connectionStatus.inactiveAction === 'stop'
                                ? { ...connectionStatus, wrapText: true, action: {
                                    label: t('sessionInfo.keepSessionStopped'),
                                    onPress: () => fireAndForget(keepSessionStopped(), { tag: 'SessionView.keepStopped' }),
                                } }
                            : connectionStatus.inactiveAction === 'resume'
                                ? { ...connectionStatus, action: {
                                    label: t('session.pendingActivation.actions.resume'),
                                    onPress: () => fireAndForget(handleResumeSession(), { tag: 'SessionView.resume' }),
                                } }
                                : askHappierConnectionStatus ?? connectionStatus
                : undefined
        ), [askHappierConnectionStatus, connectionStatus, guardMachineId, homeNoticeActionLabel, recoverHome, machineStartLabel, startSleepingMachine, handlePendingQueueAction, reopenForBlockedMessage, handleProviderBindingAction, handleResumeSession, keepGuardedSessionRunning, keepSessionStopped, providerBindingBanner, router]);
        // D15: a route or model picked while the session runs is armed for the next message, exactly
        // like an Agent switch — the send control names it and the send applies it before dispatch.
        // The arm IS the session's pending model selection; its explicit cancel is the un-arm Action below.
        const routeChangeArmed = Boolean(effectiveModelTransitionActionRequired) && session.active === true && !modelPublicationRequiresRestart && !exactConnectedAccountRestart;
        // A model picked from the source the session already runs through changes only the model:
        // the send control names that model, never the unchanged source as if it were switching.
        const armedRequestedSelection = effectiveModelTransitionActionRequired?.requestedSelection ?? null;
        const armedModelOnly = routeChangeArmed
            && sessionConnectedServicesAuthSwitch.routePresentation != null
            && isArmedModelOnlySessionChange(sessionConnectedServicesAuthSwitch.routePresentation);
        const armedModelLabel = React.useMemo(() => {
            if (!routeChangeArmed || !armedRequestedSelection) return null;
            const modelId = armedRequestedSelection.modelId;
            if (isTeamCredentialProviderModelPickerValue(armedRequestedSelection) || 'source' in armedRequestedSelection) return modelId;
            if (armedRequestedSelection.providerConnectionId !== null) {
                return providerModelProjection.data?.groups
                    .find(group => group.connectionId === armedRequestedSelection.providerConnectionId)
                    ?.rows.find(row => row.ref.modelId === modelId)?.descriptor.name || modelId;
            }
            return (agentId ? resolveSessionModelLabel(agentId, composerOptionsInput, modelId) : null) ?? modelId;
        }, [agentId, routeChangeArmed, armedRequestedSelection, composerOptionsInput, providerModelProjection.data?.groups]);
        const armedRouteSourceLabel = routeChangeArmed && !armedModelOnly
            ? sessionConnectedServicesAuthSwitch.armedRouteSourceLabel
            : null;
        const armedRouteContinuation = React.useMemo(
            () => armedRouteSourceLabel ? { sourceLabel: armedRouteSourceLabel }
                : armedModelLabel ? { modelLabel: armedModelLabel } : null,
            [armedModelLabel, armedRouteSourceLabel],
        );
        // D15's explicit cancel: the Session's own un-arm Action restores the applied route and model;
        // nothing is sent and the draft stays. A refusal is said, never swallowed.
        const { unarm: unarmSessionModel } = useSessionModelUnarm({ sessionId, serverId: sessionRouteServerId });
        const [unarmRoutePending, setUnarmRoutePending] = React.useState(false);
        const unarmRoute = React.useCallback(() => {
            setModelTransitionFailure(null);
            if (visibleLocalModelTransitionActionRequired?.unanswered) {
                // Nobody has taken this choice yet, so it is gone at the press.
                replaceModelChoice(null);
                setModelTransitionActionRequired(null);
            }
            setUnarmRoutePending(true);
            void unarmSessionModel().then((result) => {
                if (!result.ok) {
                    if (presentUnavailableModelTransition(result)) return;
                    alertComposerActionResultFailure(result);
                }
            }).finally(() => setUnarmRoutePending(false));
        }, [presentUnavailableModelTransition, replaceModelChoice, unarmSessionModel, visibleLocalModelTransitionActionRequired?.unanswered]);
        // A computer or Home that is known to be away gives no answer to wait for.
        const modelChoiceUnreachable = homeNotice !== null || machineReachability === 'unreachable';
        const refuseHeldModelChoice = useEventCallback(() => {
            replaceModelChoice(null);
            setModelTransitionActionRequired(null);
            presentUnavailableModelTransition({ errorCode: 'owner_unavailable' });
        });
        React.useEffect(() => {
            if (modelChoiceHoldsSend && modelChoiceUnreachable) refuseHeldModelChoice();
        }, [modelChoiceHoldsSend, modelChoiceUnreachable, refuseHeldModelChoice]);
        // The picker is built before this hook resolves the Agent's own account, so its heading reads it here.
        const sessionNativeSourceLabel = sessionConnectedServicesAuthSwitch.nativeSourceLabel;
        const existingSessionModelPickerWithNativeSource = React.useMemo(() => existingSessionModelPicker !== undefined ? (
            <SessionModelNativeSourceLabelContext.Provider value={sessionNativeSourceLabel}>
                {existingSessionModelPicker}
            </SessionModelNativeSourceLabelContext.Provider>
        ) : undefined, [existingSessionModelPicker, sessionNativeSourceLabel]);
        const sessionCapabilitiesApplyBadge = sessionCapabilities.applyBadge;
        const managedWakeStatusBadge = React.useMemo<AgentInputStatusBadge | null>(() => {
            // While its Start waits for the person, the line says so with Review; the wake stage would only repeat it.
            if (sessionManagedCreation || !pendingActivationPresentation?.managedWakeProjection || sessionStartApprovalId) return null;
            return {
                key: 'session-managedWake',
                testID: `session.managedWake.${pendingActivationPresentation.managedWakeProjection.kind}.badge`,
                label: describeManagedWakeLabel(pendingActivationPresentation.managedWakeProjection, managedWakeNames),
                labelNumberOfLines: 0,
                accessibilityLabel: describeManagedWakeLabel(pendingActivationPresentation.managedWakeProjection, managedWakeNames),
                tone: ['agentStartFailed', 'resourceAbsent', 'storageLost', 'unavailable', 'deliveryUnknown'].includes(pendingActivationPresentation.managedWakeProjection.kind)
                    ? 'warning' : 'neutral',
                icon: (tint: string) => <Icon name="desktop" size={14} color={tint} />,
                renderPopover: ({ open, anchorRef, onRequestClose }) => <ManagedWakePopover open={open} anchorRef={anchorRef}
                    onRequestClose={onRequestClose} projection={pendingActivationPresentation.managedWakeProjection!}
                    {...managedWakeNames} busy={pendingActivationActionBusy || pendingRecoveryApproval.approvalPending}
                    controllerPresence={managedWakeController ? describeMachinePresenceLine(managedWakeController, undefined, undefined, sessionAccountScope).label : t('status.unknown')}
                    onOpenMachine={() => { const target = managedWakeAuthorization?.managedWakeTargetV1;
                        if (target && sessionAccountScope) router.push(admitInternalRouteHref(machineCollectionHref({ serverId: sessionAccountScope.serverId,
                            machineId: target.enrolledMachineId }))); }}
                    onOpenController={() => { const controller = managedPendingMachine?.controller ?? managedWakeAuthorization?.managedWakeTargetV1?.controller;
                        if (controller && sessionAccountScope) router.push(admitInternalRouteHref(machineCollectionHref({ serverId: sessionAccountScope.serverId,
                            machineId: controller.machineId }))); }}
                    onCheckNow={() => fireAndForget(handleManagedWakeRecovery('inspect'), { tag: 'SessionView.managedWake.inspect' })}
                    {...(pendingActivationPresentation.primaryAction === 'retry' && pendingActivationPresentation.row
                        ? { onRetry: () => fireAndForget(handleManagedWakeRecovery('retry'), { tag: 'SessionView.managedWake.retry' }) } : {})}
                    {...(pendingActivationPresentation.primaryAction === 'resume' && pendingActivationPresentation.row
                        ? { onResume: () => fireAndForget(handleManagedWakeRecovery('resume'), { tag: 'SessionView.managedWake.resume' }) } : {})}
                    {...(pendingActivationPresentation.managedWakeProjection?.canWithdraw && pendingActivationPresentation.row
                        && pendingActivationPresentation.row.pendingDecryption?.kind !== 'loading'
                        ? { onWithdraw: () => fireAndForget(handleManagedWakeRecovery('withdraw'), { tag: 'SessionView.managedWake.withdraw' }) } : {})}
                />,
            };
        }, [sessionManagedCreation, pendingActivationPresentation, managedWakeNames, pendingActivationActionBusy, pendingRecoveryApproval.approvalPending,
            managedWakeController, sessionAccountScope, managedWakeAuthorization, managedPendingMachine,
            router, handleManagedWakeRecovery, sessionStartApprovalId, t]);
        // One-stage work for the queued message (waking an asleep machine) also stands above that message in the
        // transcript (machine-pick-1204 t-wake), from the same projection and recovery as the badge above.
        const managedWakeProjection = pendingActivationPresentation?.managedWakeProjection;
        const managedWakeRow = pendingActivationPresentation?.row ?? null;
        // The banner and transcript consume the same failed-start recovery. Resume owns retrying the start. It would
        // leave a refused message waiting: once an account was chosen, that message's own Send now is the next step.
        const startFailureRetry = React.useMemo(() => inactiveUi.shouldShowInput && inactiveUi.noticeKind === 'none'
            && !sessionMachineAccessRemoved && offersResume && !offersPendingDeliverAndResume(pendingMessages, session)
            && !(startFailureChosenAccount && pendingMessages.some(message => canUseDirectPendingDeliveryActions(message, undefined, session)))
            ? { busy: sessionStatus.state === 'resuming',
                run: () => fireAndForget(handleResumeSession(), { tag: 'SessionView.startFailure.retry' }) }
            : null, [inactiveUi.shouldShowInput, inactiveUi.noticeKind, sessionMachineAccessRemoved, offersResume,
                pendingMessages, session, startFailureChosenAccount, sessionStatus.state, handleResumeSession]);
        const managedCreationStatusBadge = React.useMemo<AgentInputStatusBadge | null>(() => {
            if (!sessionManagedCreation || sessionManagedCreation.operation.snapshot.state === 'succeeded') return null;
            const presentation = sessionManagedCreation.presentation;
            return { key: 'session-managedCreation', testID: 'session.managedCreation.badge',
                label: presentation.line, accessibilityLabel: presentation.line, labelNumberOfLines: 0,
                tone: presentation.failure ? 'warning' : 'neutral',
                icon: tint => <MachineRowMark machineId={machineId ?? ''}
                    serverId={sessionManagedCreation.operation.serverId} platform={sessionMachineRecord?.metadata?.platform}
                    managedMachine={creationManagedMachine} size={14} color={tint} /> };
        }, [sessionManagedCreation, machineId, sessionMachineRecord?.metadata?.platform, creationManagedMachine]);
        const managedRun = React.useMemo<SessionManagedRunPresentation | null>(() => {
            if (sessionManagedCreation) {
                const { operation, presentation, ready } = sessionManagedCreation;
                const firstTurnLocalId = operation.snapshot.domainRef?.kind === 'spawnAttempt'
                    ? operation.snapshot.domainRef.firstTurnLocalId : undefined;
                const row = pendingMessages.find(message => firstTurnLocalId
                    ? message.localId === firstTurnLocalId : isLaunchOwnedPendingMessage(message));
                if (!row) return null;
                if (ready) return { kind: 'ready', rowId: row.id,
                    text: t('managedMachines.creation.readyIn', { name: ready.machineName,
                        time: formatActiveStepElapsed(ready.durationMs) }) };
                const live = operation.snapshot.state === 'accepted' || operation.snapshot.state === 'running';
                return { kind: 'run', rowId: row.id, ...presentation,
                    mark: <MachineRowMark machineId={machineId ?? ''} serverId={operation.serverId}
                        platform={sessionMachineRecord?.metadata?.platform} managedMachine={creationManagedMachine} size={16} />,
                    busy: managedCreationStop.pending || managedCreationStop.stopRequested,
                    ...(presentation.failure && startFailureRetry ? { onRetry: startFailureRetry.run,
                        busy: startFailureRetry.busy,
                        onChooseAnother: () => fireAndForget(openNewSessionSourceContextNavigation({
                            sourceSessionId: sessionId, forkPoint: { type: 'latest' },
                            serverId: sessionRouteServerId ?? null, accountLifetime: sessionAccountLifetime,
                            restoredDraftText: row.text, openMachinePicker: true,
                            navigateToNewSession: route => router.push(route),
                        }), { tag: 'SessionView.startFailure.chooseMachine' }) } : {}),
                    ...(live && operation.snapshot.cancellation === 'supported'
                        ? { onCancel: managedCreationStop.requestStop } : {}) };
            }
            if (!managedWakeProjection || !managedWakeRow || sessionStartApprovalId) return null;
            if (!['waiting', 'starting', 'connecting', 'resuming'].includes(managedWakeProjection.kind)) return null;
            return {
                kind: 'line',
                rowId: managedWakeRow.id,
                // The line carries its own time, so a start reads "Starting gpu-box · 0:04", without the badge's ellipsis.
                label: managedWakeProjection.kind === 'starting'
                    ? t('managedMachines.creation.starting', { name: managedWakeNames.machineName })
                    : describeManagedWakeLabel(managedWakeProjection, managedWakeNames),
                startedAtMs: managedWakeAuthorization?.requestedAt ?? null,
                busy: pendingActivationActionBusy || pendingRecoveryApproval.approvalPending,
                ...(managedWakeProjection.canWithdraw && managedWakeRow.pendingDecryption?.kind !== 'loading'
                    ? { onCancel: () => fireAndForget(handleManagedWakeRecovery('withdraw'), { tag: 'SessionView.managedWake.withdraw' }) } : {}),
            };
        }, [sessionManagedCreation, pendingMessages, managedCreationStop.pending, managedCreationStop.stopRequested,
            managedCreationStop.requestStop, startFailureRetry,
            router, sessionId, sessionRouteServerId, sessionAccountLifetime,
            machineId, sessionMachineRecord?.metadata?.platform, creationManagedMachine,
            managedWakeProjection, managedWakeRow, sessionStartApprovalId, managedWakeNames, managedWakeAuthorization?.requestedAt,
            pendingActivationActionBusy, pendingRecoveryApproval.approvalPending, handleManagedWakeRecovery]);
        const hasConnectedServicesAuthChip = Boolean(sessionConnectedServicesAuthSwitch.connectedServicesAuthChip);
        const agentInputStatusBadges = React.useMemo<ReadonlyArray<AgentInputStatusBadge>>(() => {
            const agentTransitionOutcomeBadge = armedContinuationNotice
                ? buildCollapsedComposerBannerBadge({
                    collapsed: agentTransitionOutcomeBanner.collapsed,
                    // The collapsed badge stands in for the banner, so it carries the
                    // whole sentence to assistive tech.
                    statusLabel: armedContinuationNotice.message,
                    expandHint: t('session.composerBanners.showBannerAction'),
                    badge: {
                        key: 'session-agentTransition-outcome',
                        testID: 'session.agentTransitionOutcome.badge',
                        label: t('session.agentContinuation.transition.badgeLabel'),
                        tone: armedContinuationNotice.tone === 'warning' ? 'warning' : 'neutral',
                        icon: (tint) => (
                            <Icon
                                name={armedContinuationNotice.tone === 'warning' ? 'warning-circle' : 'info'}
                                size={14}
                                color={tint}
                            />
                        ),
                        onPress: agentTransitionOutcomeBanner.toggle,
                    },
                })
                : null;
            const externalTranscriptSnapshotBadge = externalTranscriptAuthority?.kind === 'server_snapshot'
                ? buildCollapsedComposerBannerBadge({
                    collapsed: externalTranscriptSnapshotBanner.collapsed,
                    statusLabel: t('externalSessions.sharingUpdateSharedCopy'),
                    expandHint: t('session.composerBanners.showBannerAction'),
                    badge: {
                        key: 'session-externalTranscript-snapshot',
                        testID: 'session.externalTranscript.snapshot.badge',
                        label: t('externalSessions.sharingUpdateSharedCopy'),
                        tone: 'neutral',
                        emphasis: 'quiet',
                        icon: (tint) => <Icon name="cloud-arrow-down" size={14} color={tint} />,
                        onPress: externalTranscriptSnapshotBanner.toggle,
                    },
                })
                : null;
            const attachmentUploadBadge = isUploadingAttachments ? buildAttachmentUploadWaitingBadge(attachmentDrafts, machineName) : null;
            const badges: AgentInputStatusBadge[] = [
            ...(attachmentUploadBadge ? [attachmentUploadBadge] : []),
            ...(sessionCapabilitiesApplyBadge ? [sessionCapabilitiesApplyBadge] : []),
            ...sessionConnectedServicesAuthSwitch.statusBadges,
            ...(draftSyncStatusBadge ? [draftSyncStatusBadge] : []),
            ...(draftConflictBanner.statusBadge ? [draftConflictBanner.statusBadge] : []),
            ...(promptLinkBanner.statusBadge ? [promptLinkBanner.statusBadge] : []),
            // The "Runs through" chip already names this Provider; the badge names it only where the Agent
            // has no route chip. A binding problem is the status line's cause, never said again here.
            ...(providerLaunchBinding && providerBindingPresentation
                && !hasConnectedServicesAuthChip
                ? [{
                    key: 'provider-binding',
                    label: providerBindingLaunchLabel ?? providerBindingPresentation.launchLabel,
                    accessibilityLabel: providerBindingLaunchLabel ?? providerBindingPresentation.launchLabel,
                    testID: 'session.providerBinding.badge',
                    tone: 'neutral' as const,
                    emphasis: 'quiet' as const,
                    icon: (tint: string) => <Icon name="cube" size={14} color={tint} />,
                    onPress: openSessionModelPicker,
                } satisfies AgentInputStatusBadge]
                : []),
            ...(managedWakeStatusBadge ? [managedWakeStatusBadge] : []),
            ...(managedCreationStatusBadge ? [managedCreationStatusBadge] : []),
            ...(agentTransitionOutcomeBadge ? [agentTransitionOutcomeBadge] : []),
            ...(externalTranscriptSnapshotBadge ? [externalTranscriptSnapshotBadge] : []),
            ...(sideQuestionBadge ? [sideQuestionBadge] : []),
            ...(pendingMessageEdit
                ? [{
                    key: 'pending-message-edit',
                    label: t('session.pendingMessages.actions.edit'),
                    accessibilityLabel: t('common.cancel'),
                    testID: 'session.pendingMessageEdit.badge',
                    tone: 'active',
                    emphasis: 'prominent',
                    icon: (tint: string) => <Icon name="pencil" size={14} color={tint} />,
                    onPress: cancelPendingMessageEdit,
                } satisfies AgentInputStatusBadge]
                : []),
            ];
            return badges.length > 0 ? [...sessionStatusBadges, ...badges] : sessionStatusBadges;
        }, [
            agentTransitionOutcomeBanner.collapsed,
            agentTransitionOutcomeBanner.toggle,
            attachmentDrafts,
            isUploadingAttachments,
            machineName,
            armedContinuationNotice,
            cancelPendingMessageEdit,
            draftConflictBanner.statusBadge,
            promptLinkBanner.statusBadge,
            draftSyncStatusBadge,
            externalTranscriptAuthority?.kind,
            externalTranscriptSnapshotBanner.collapsed,
            externalTranscriptSnapshotBanner.toggle,
            pendingMessageEdit,
            managedWakeStatusBadge,
            managedCreationStatusBadge,
            openSessionModelPicker,
            providerBindingPresentation,
            providerBindingLaunchLabel,
            providerLaunchBinding,
            hasConnectedServicesAuthChip,
            sessionConnectedServicesAuthSwitch.statusBadges,
            sessionStatusBadges,
            sessionCapabilitiesApplyBadge,
            sideQuestionBadge,
            t,
        ]);
        // AgentInput goal chip (D4): the first-goal entry point on a fresh active goal-capable session
        // (present BEFORE any goal item exists — QA-CHIP-1) and an additional entry point alongside the
        // above-input work-state badge. Capability-gated via `canEditSessionGoals` (which already
        // requires write access — G5/D4 — so read-only sessions get no mutation chip). Stable array
        // reference so the chip-combine cache stays referentially stable.
        const sessionGoalActionChips = React.useMemo<ReadonlyArray<AgentInputExtraActionChip> | undefined>(() => {
            if (!canEditSessionGoals) return undefined;
            const activeGoalItem = sessionWorkStateSnapshot?.items.find(
                (item) => item.kind === 'goal' && item.status === 'active',
            ) ?? null;
            return [createGoalActionChip({
                snapshot: sessionWorkStateSnapshot,
                editableGoal: canEditSessionGoals,
                goalActionCapabilityProfile: sessionGoalActionCapabilityProfile,
                currentObjective: activeGoalItem?.title ?? null,
                onSetGoal: setSessionGoalForView,
                onClearGoal: clearSessionGoalForView,
                continuation: sessionGoalContinuation,
            })];
        }, [
            canEditSessionGoals,
            clearSessionGoalForView,
            sessionGoalContinuation,
            sessionGoalActionCapabilityProfile,
            sessionWorkStateSnapshot,
            setSessionGoalForView,
        ]);
        // Memoized so the chips prop keeps a stable identity across SessionView
        // re-renders (each combine call allocates a fresh array); an unstable
        // array would defeat AgentInput's memo on every turn-state commit (R1).
        const agentInputExtraActionChips = React.useMemo(
            // Plugin/embed mounts stay minimal; the trusted app peek retains the Session's controls.
            () => embedded && embedded.composerControls !== 'session' ? sessionExtraActionPresentation.actionChips : combineSessionViewExtraActionChips(
                combineSessionViewExtraActionChips(
                    combineSessionViewExtraActionChips(
                        combineSessionViewExtraActionChips(
                            combineSessionViewExtraActionChips(
                                combineSessionViewExtraActionChips(sessionExtraActionPresentation.actionChips, sessionWorkflowRunChips),
                                sessionGoalActionChips,
                            ),
                            composerPluginActionChips,
                        ),
                        !armedContinuationTarget && sessionCapabilitiesChip ? [sessionCapabilitiesChip] : undefined,
                    ),
                    sessionConnectedServicesAuthSwitch.connectedServicesAuthChip
                        ? [sessionConnectedServicesAuthSwitch.connectedServicesAuthChip]
                        : undefined,
                ),
                routingControls.extraActionChips,
            ),
            [
                sessionExtraActionPresentation.actionChips,
                sessionWorkflowRunChips,
                sessionGoalActionChips,
                composerPluginActionChips,
                armedContinuationTarget,
                sessionCapabilitiesChip,
                sessionConnectedServicesAuthSwitch.connectedServicesAuthChip,
                routingControls.extraActionChips,
                embedded,
            ],
        );
        // The chips another surface may ask this composer to open (the Goal control). A change wakes
        // the registry's readers ("+" › Keep going until done…) and delivers a waiting request.
        // Keyed by the chip keys, not the chip objects, which change with every work-state update.
        const composerActionChipKeySignature = (agentInputExtraActionChips ?? []).map((chip) => chip.key).join('\n');
        const composerActionChipKeys = React.useMemo(
            () => new Set(composerActionChipKeySignature ? composerActionChipKeySignature.split('\n') : []),
            [composerActionChipKeySignature],
        );
        composerActionChipKeysRef.current = composerActionChipKeys;
        React.useEffect(() => {
            notifySessionComposerPresentationTargetChanged(sessionId);
            return followSignal(presence, (current) => {
                if (current.visible && current.focused && current.presented) flushPendingRegisteredSessionComposerActionChip(sessionComposerAddress);
            });
        }, [canSelectModel, composerActionChipKeys, presence, sessionComposerAddress, sessionId]);

    const { openFiles: openFileViewer } = useSessionFilePaneNavigation({
        scopeId: pane.scopeId,
        sessionId,
        serverId: sessionRouteServerId,
    });

    const publishedRuntimeCapabilities = ownerMetadata?.agentRuntimeCapabilitiesV1;
    const sessionCompactionAvailability = React.useMemo(() => readAgentSessionCompactionAvailability({
        agentId: lifecycleAgentId,
        metadata: { agentRuntimeCapabilitiesV1: publishedRuntimeCapabilities },
        currentAgentCapabilities: currentLifecycleAgentCapabilities,
    }), [lifecycleAgentId, publishedRuntimeCapabilities, currentLifecycleAgentCapabilities]);
    const getAutocompleteSuggestions = useSessionComposerSuggestions({
        sessionId,
        accountLifetime: sessionAccountLifetime,
        kinds: SESSION_COMPOSER_SUGGESTION_KINDS,
        composerReferenceHost,
        actionController: composerPluginActionController,
        skillSource: sessionComposerSkillSource,
        compactionAvailability: sessionCompactionAvailability,
    });

    // Stable identities for the memoized AgentInput (R1 churn fix). SessionView
    // re-renders on every turn-state commit; inline callback props would defeat
    // AgentInput's React.memo and re-execute the 3k-line composer body each time.
    // The send handler closes over a lot of per-render state, so a ref is pointed
    // at the freshest closure (refreshed in render, just below) and AgentInput is
    // handed a permanently stable wrapper that forwards to it.
    const composerSendMode = useSetting('sessionMessageSendMode');
    const composerBusySteerSendPolicy = useSetting('sessionBusySteerSendPolicy');
    // Steer / queue alternatives follow the live turn state (the shell Session does not move with it).
    const composerSendActions = resolveSessionComposerSendActions({
        configuredMode: composerSendMode, busySteerSendPolicy: composerBusySteerSendPolicy, session: sessionRuntimeStatusSource,
    });
    const canChooseComposerSendActions = !pendingMessageEdit && !pendingComposerDocument
        && !recipientState.recipient && !recipientState.scmDiffSummaryDiscussion
        && !armedContinuationTarget && (!armedRouteContinuation || armedModelOnly)
        && resolveVoiceSessionComposerRouting({ conversationSessionId: sessionId, sessionMetadata: ownerMetadata })?.kind !== 'adapter_text';
    const canRedirectPermission = canChooseComposerSendActions && !armedRouteContinuation && !recipientState.sessionMessage
        && !embeddedComposerControlsOnly && !isReadOnly && !isResuming
        && !externalSessionOperationShell.blocksNewOperation && composerInputEffects.composerInputLock === null
        && transcriptInteraction.canApprovePermissions;
    const permissionRedirectTargets = React.useMemo<readonly PermissionRedirectTarget[]>(() => {
        if (!canRedirectPermission || pendingPermissionRequests.length === 0) return NO_PERMISSION_REDIRECT_TARGETS;
        const targets = pendingPermissionRequests.flatMap(request => {
            const turnId = request.turnId?.trim();
            if (!turnId) return [];
            const choices = resolveSessionPermissionChoices({ toolName: request.tool, toolInput: request.arguments,
                source: request.source, nativeChoices: request.nativeChoices,
                nativeChoiceAvailability: request.nativeChoiceAvailability, suggestions: request.permissionSuggestions,
                permissionBehavior: request.nativeChoices === undefined
                    ? resolveSessionPermissionBehavior({ agentId: sessionAgentId, metadata: ownerMetadata, accountScope: sessionAccountScope })
                    : undefined });
            const choice = selectSessionPermissionChoiceForDecision(choices, 'denied');
            if (!choice || getSessionPermissionChoiceKind(choice) !== 'deny') return [];
            const tool = { toolName: request.tool, toolInput: request.arguments, metadata: ownerMetadata };
            const label = formatPermissionRequestDisplayHeadline(tool) ?? resolveRequestToolLabel(tool) ?? request.tool;
            return [{ requestId: request.id, turnId, label, choice }];
        });
        return targets.length > 0 ? targets : NO_PERMISSION_REDIRECT_TARGETS;
    }, [canRedirectPermission, ownerMetadata, pendingPermissionRequests, sessionAccountScope, sessionAgentId]);
    const redirectPermissions = React.useCallback((targets: readonly PermissionRedirectTarget[]) => {
        handleAgentInputSend({ permissionRedirect: targets });
    }, [handleAgentInputSend]);
    const currentPermissionRedirectFailure = permissionRedirectFailure?.sessionId === sessionId
        && permissionRedirectFailure.scopeKey === sessionAccountScopeKey
        ? permissionRedirectFailure : null;
    const hasPermissionRedirectTargets = permissionRedirectTargets.length > 0;
    const hasPermissionRedirectNonTextDraft = hasPermissionRedirectTargets && (attachmentDrafts.length > 0 || hasIncludedReviewCommentDrafts
        || composerAttachmentViews.some(attachment => attachment.availability.status === 'ready'));
    const uploadingPermissionAttachmentCount = hasPermissionRedirectTargets
        ? attachmentDrafts.filter(draft => draft.status === 'uploading' || (isUploadingAttachments && draft.status === 'pending')).length
        : 0;
    const permissionRedirectAttachmentState = !hasPermissionRedirectTargets ? 'ready'
        : uploadingPermissionAttachmentCount > 0 ? 'uploading'
        : attachmentDrafts.length > 0 && (!attachmentsUploadsAvailable || attachmentDrafts.some(draft => draft.status === 'error')) ? 'unavailable' : 'ready';
    const permissionRedirectRecovering = currentPermissionRedirectFailure?.retry.length === 0;
    const permissionComposer = React.useMemo<PermissionComposerPlacement>(() => shouldShowInput && draftsAdmitted && !embeddedComposerControlsOnly && !isReadOnly
        ? { kind: 'mounted', sessionId, targets: permissionRedirectTargets, textSource: composerTextStore,
            hasNonTextDraft: hasPermissionRedirectNonTextDraft, attachmentState: permissionRedirectAttachmentState,
            uploadingAttachmentCount: uploadingPermissionAttachmentCount,
            recoveringDelivery: permissionRedirectRecovering, redirect: redirectPermissions }
        : NO_PERMISSION_COMPOSER, [shouldShowInput, draftsAdmitted, embeddedComposerControlsOnly, isReadOnly, sessionId, permissionRedirectTargets,
            composerTextStore, hasPermissionRedirectNonTextDraft, permissionRedirectAttachmentState, uploadingPermissionAttachmentCount,
            permissionRedirectRecovering, redirectPermissions]);
    const handleAgentInputAbort = useEventCallback(async () => {
        const lifetime = sessionAccountLifetime;
        try {
            requireActionSuccess(await actionExecutor.execute(SESSION_TURN_CANCEL_ACTION_ID_V1, { sessionId }, {
                surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
            }));
        } catch (error) {
            if (!lifetime?.isCurrent() || !composerPresentationMountedRef.current) return;
            if (error instanceof HappyError && (error.code === 'target_unavailable' || error.code === RPC_ERROR_CODES.FORBIDDEN)) {
                const target = createSessionActionTarget({ session, serverId: lifetime.scope.serverId, isConnected: sessionStatus.isConnected });
                const mayStop = listVisibleSessionActionIds({ target, surface: 'sessionInfo' }).includes(SESSION_ACTION_STOP_ID);
                if (mayStop || error.code === 'target_unavailable') {
                    alertComposerTurnStopFailure(error, mayStop ? () => {
                        if (lifetime.isCurrent() && composerPresentationMountedRef.current) void keepSessionStopped();
                    } : null);
                    return;
                }
            }
            presentSessionActionOutcome(error, lifetime);
        }
    });

    const sessionTypingPresence = React.useMemo(() => ({
        serverId: sessionRouteServerId,
        canSubmitAgentInput: session.access?.capabilities.submitAgentInput === true,
    }), [sessionRouteServerId, session.access?.capabilities.submitAgentInput]);
    const agentCatalogMachineId = controlMachineTarget?.machineId ?? machineId ?? null;
    const agentCatalogCurrent = daemonMergedProjection.phase === 'ready';
    const agentCatalogIdentity = React.useMemo(() => currentSessionAgentCatalogEntry ? {
        entry: currentSessionAgentCatalogEntry,
        machineId: agentCatalogMachineId,
        serverId: sessionRouteServerId,
        current: agentCatalogCurrent,
    } : undefined, [currentSessionAgentCatalogEntry, agentCatalogMachineId, sessionRouteServerId, agentCatalogCurrent]);
    const routingHintModelId = selectedConnectedAccount?.modelId
        ?? (existingSessionSelectedModelRef?.providerConnectionId ? null : existingSessionSelectedModelRef?.modelId);
    const modelRoutingHint = React.useMemo(() => currentSessionAgentCatalogEntry && boundConnectedServices
        ? <SessionModelRoutingHint entry={currentSessionAgentCatalogEntry} connectedServices={boundConnectedServices}
            machineId={agentCatalogMachineId} modelId={routingHintModelId} serverId={sessionRouteServerId ?? undefined} accountScope={sessionAccountScope} />
        : undefined, [currentSessionAgentCatalogEntry, boundConnectedServices, agentCatalogMachineId, routingHintModelId, sessionRouteServerId, sessionAccountScope]);
    const hasComposerInput = shouldShowInput && draftsAdmitted;
    const placeSideQuestionInFooter = !hasComposerInput && ownsComposerSeat && !isEncryptedSessionLocked && sideQuestionEntryScope !== null;
    const sideQuestionOpen = sideQuestion?.open === true;
    const footerSideQuestion = React.useMemo(() => placeSideQuestionInFooter && sideQuestionBadge ? (
        <ComposerAuxiliaryFrame>
            <SessionInstrumentStrip
                collapseWhenEmpty
                statusBadges={[sideQuestionBadge]}
                activeStatusBadgeKey={sideQuestionOpen ? SIDE_QUESTION_STATUS_BADGE_KEY : null}
                onActiveStatusBadgeKeyChange={changeActiveStatusBadgeKey}
            />
        </ComposerAuxiliaryFrame>
    ) : null, [placeSideQuestionInFooter, sideQuestionBadge, sideQuestionOpen, changeActiveStatusBadgeKey]);
    const externalTranscriptSnapshotNotice = externalTranscriptAuthority?.kind === 'server_snapshot'
        && (!hasComposerInput || !externalTranscriptSnapshotBanner.collapsed) ? (
        <ComposerAuxiliaryFrame>
            <WarningActionBanner
                testID="session.externalTranscript.snapshot"
                tone="neutral"
                secondaryActions={hasComposerInput ? [buildComposerBannerHideAction({
                    bannerTestID: 'session.externalTranscript.snapshot',
                    accessibilityLabel: t('session.composerBanners.hideBannerAction'),
                    onPress: externalTranscriptSnapshotBanner.toggle,
                })] : undefined}
                title={t('externalSessions.sharingSnapshotFrom', {
                    time: formatShortRelativeTimeAt(
                        externalTranscriptAuthority.materializedThroughSourceAt,
                        externalTranscriptPresentationNowMs,
                    ),
                })}
            />
        </ComposerAuxiliaryFrame>
    ) : null;
    // The editor mounts once this Session's draft is hydrated, so nothing typed can race its first load.
    const input = hasComposerInput ? (
        <PluginContextualResourceStoreProvider>
            <View onTouchStart={Platform.OS !== 'web' && !embedded && !walkthroughRecipient ? touchSessionSupporterAsk : undefined}>
            {/* The cards above the input and the input share the column's room through one owner (SessionComposerColumn). */}
            <SessionComposerColumn expansion={inputExpansionState}>
            <SessionComposerCardStack testID="session-composer-cards">
            {requestedCloudConsent && homeCloudAccount && !isReadOnly ? (
                <HomeCloudConsentNotice
                    consent={homeCloudConsent}
                    account={homeCloudConsentLabels.cloud?.accessibilityLabel ?? homeCloudAccount.accountId}
                    vendor={currentAgentLabel}
                    refusalReason={currentCloudConsentPrompt?.reason ?? t('common.requestFailed')}
                    promptStore={composerTextStore}
                    isHeldDraft={() => false}
                    onAllowed={dismissCloudConsent}
                    onUseComputer={continueWithHistory}
                    onDismiss={dismissCloudConsent}
                />
            ) : null}
            {currentPermissionRedirectFailure ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session-permission-redirect-failure"
                        tone="warning"
                        title={currentPermissionRedirectFailure.declined.length > 0
                            ? t('agentInput.permissionRedirect.declinedRequests', {
                                requests: currentPermissionRedirectFailure.declined.map(request => request.label).join(', '),
                            })
                            : t('agentInput.permissionRedirect.failed')}
                        body={resolveActionExecutionFailureMessage(currentPermissionRedirectFailure.result, t('common.requestFailed'),
                            { closedCodesOnly: true }) ?? undefined}
                        actionLabel={currentPermissionRedirectFailure.retry.length > 0 ? t('common.retry') : t('common.send')}
                        actionAccessibilityLabel={currentPermissionRedirectFailure.retry.length > 0 ? t('common.retry') : t('common.send')}
                        actionTestID={currentPermissionRedirectFailure.withholdRecovery ? undefined : 'session-permission-redirect-recover'}
                        actionBusy={isComposerSending}
                        disabled={isComposerSending || isUploadingAttachments}
                        onActionPress={() => currentPermissionRedirectFailure.retry.length > 0
                            ? redirectPermissions(currentPermissionRedirectFailure.retry)
                            : handleAgentInputSend()}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {currentModelAskFailure ? (
                <ComposerAuxiliaryFrame>
                    <RowStatusLine testID="session-model-ask-failure" tone="bad" text={currentModelAskFailure.message} />
                </ComposerAuxiliaryFrame>
            ) : null}
            {voiceSendRefusal?.address === sessionComposerAddress && voiceSendRefusal.scopeKey === sessionAccountScopeKey ? (
                <ComposerAuxiliaryFrame>
                    <View accessibilityLiveRegion="polite">
                        <RowStatusLine testID="session-voice-send-refusal" tone="bad" text={voiceSendRefusal.message} />
                    </View>
                </ComposerAuxiliaryFrame>
            ) : null}
            {temporaryComputerRecovery.status === 'failed' ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session-temporaryComputer-initialAttachmentRecovery"
                        tone="warning"
                        title={t('newSession.temporaryComputer.status.failed')}
                        body={t('inbox.actionOperations.followUpNeedsAttention')}
                        actionTestID="session-temporaryComputer-initialAttachmentRecovery-retry"
                        actionLabel={t('common.retry')}
                        actionAccessibilityLabel={t('common.retry')}
                        onActionPress={temporaryComputerRecovery.retry}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {exchangeCheckInRoot && sessionRouteServerId && hasWriteAccess ? (
                <ComposerAuxiliaryFrame>
                    <SessionExchangeCheckInBanner serverId={sessionRouteServerId} root={exchangeCheckInRoot} />
                </ComposerAuxiliaryFrame>
            ) : null}
            {currentDirectoryRecovery ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session-directory-missing"
                        tone="warning"
                        title={t('sessionDirectoryRecovery.title', { machine: machineName })}
                        body={t('sessionDirectoryRecovery.body')}
                        actionTestID="session-directory-missing-continue"
                        actionLabel={t('sessionDirectoryRecovery.continue')}
                        actionAccessibilityLabel={t('sessionDirectoryRecovery.continue')}
                        onActionPress={handleContinueInFreshFolder}
                        actionBusy={currentDirectoryRecovery.busy}
                        disabled={currentDirectoryRecovery.busy}
                        secondaryActions={[{
                            key: 'not-now', testID: 'session-directory-missing-not-now',
                            label: t('sessionDirectoryRecovery.notNow'), variant: 'quiet',
                            accessibilityLabel: t('sessionDirectoryRecovery.notNow'),
                            disabled: currentDirectoryRecovery.busy,
                            onPress: () => setDirectoryRecovery(null),
                        }, {
                            key: 'technical-details', testID: 'session-directory-missing-details',
                            label: t('approvals.technicalDetails'), variant: 'quiet',
                            accessibilityLabel: t('approvals.technicalDetails'),
                            onPress: () => showActionFailureDetails({ code: currentDirectoryRecovery.failure.errorCode,
                                context: { phase: 'session.open', targetHome: currentDirectoryRecovery.targetHome } }),
                        }]}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {armedContinuationNotice && !agentTransitionOutcomeBanner.collapsed ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session.agentTransitionOutcome.banner"
                        tone={armedContinuationNotice.tone}
                        title={armedContinuationNotice.message}
                        secondaryActions={[buildComposerBannerHideAction({
                            bannerTestID: 'session.agentTransitionOutcome.banner',
                            accessibilityLabel: t('session.composerBanners.hideBannerAction'),
                            onPress: agentTransitionOutcomeBanner.toggle,
                        })]}
                        {...(armedContinuationNotice.recovery === 'resumeSession' && offersResume
                            ? {
                                actionTestID: 'session.agentTransitionOutcome.resume',
                                actionLabel: t('session.agentContinuation.transition.resumeAction'),
                                actionAccessibilityLabel: t('session.agentContinuation.transition.resumeAction'),
                                actionBusy: isResuming,
                                disabled: isResuming,
                                // Delegated, never re-implemented: this is the same
                                // resume owner every other inactive-session path uses.
                                onActionPress: handleArmedContinuationResume,
                            }
                            : {})}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {visibleUsageLimitRecoveryPresentation ? (
                <ComposerAuxiliaryFrame>
                    <SessionUsageLimitRecoveryCard
                        serverId={sessionRouteServerId}
                        viewerOwnsSession={ownsSession}
                        runtimeIssue={session.lastRuntimeIssue}
                        deliveryRecovery={sessionDeliveryFailure?.recovery ?? null}
                        hasPinnedPool={Boolean(activePoolPin)}
                        onManagePool={visibleUsageLimitRecoveryPresentation.banner.multiProviderPoolId && sessionAccountScope
                            && areServerAccountScopesEqual(sessionAccountScope, getActiveServerAccountScope()) ? () => {
                                if (sessionAccountLifetime?.isCurrent() && areServerAccountScopesEqual(sessionAccountScope, getActiveServerAccountScope())) {
                                    router.push(buildMultiProviderPoolSettingsRoute(visibleUsageLimitRecoveryPresentation.banner.multiProviderPoolId) as never);
                                }
                            } : undefined}
                        onUseAnotherAccount={connectedServicesAuthRecoveryChip && !usageLimitRecoveryGuest
                            ? () => { requestComposerActionChipOpen(connectedServicesAuthRecoveryChip.key); }
                            : undefined}
                        onSwitchAccountNow={usageLimitRecoveryGuest ? undefined
                            : () => { void handleUsageLimitRecoveryAction('switch_account_now'); }}
                        accountRecoveryIsPrimary={visibleUsageLimitRecoveryPresentation.banner.mode === 'switch_account_now'}
                        waiting={visibleUsageLimitRecoveryPresentation.waiting}
                        temporaryThrottle={visibleUsageLimitRecoveryPresentation.banner.temporaryThrottle}
                        quotaRetryAtMs={visibleUsageLimitRecoveryPresentation.banner.quotaRetryAtMs}
                        resetAtMs={visibleUsageLimitRecoveryPresentation.banner.resetAtMs}
                        surfaceFocus={surfaceFocusSignal}
                        testID={visibleUsageLimitRecoveryPresentation.banner.testID}
                        actionTestID={keyCapRecovery ? 'session-usageLimit-recovery-manageKey' : visibleUsageLimitRecoveryPresentation.banner.actionTestID}
                        title={visibleUsageLimitRecoveryPresentation.banner.title}
                        body={visibleUsageLimitRecoveryPresentation.banner.body}
                        actionLabel={keyCapRecovery?.label ?? visibleUsageLimitRecoveryPresentation.banner.actionLabel}
                        actionAccessibilityLabel={keyCapRecovery?.label ?? visibleUsageLimitRecoveryPresentation.banner.actionAccessibilityLabel}
                        disabled={usageLimitRecoveryActionsDisabled || !hasWriteAccess || visibleUsageLimitRecoveryPresentation.banner.actionsDisabled}
                        onActionPress={keyCapRecovery?.onPress ?? (() => visibleUsageLimitRecoveryPresentation.banner.mode
                            ? handleUsageLimitRecoveryAction(visibleUsageLimitRecoveryPresentation.banner.mode) : undefined)}
                        secondaryActions={[
                            // The quiet Hide leads, farthest from the primary action, like "Not now".
                            buildComposerBannerHideAction({
                                bannerTestID: visibleUsageLimitRecoveryPresentation.banner.testID,
                                accessibilityLabel: t('session.usageLimitRecovery.actions.hideBanner'),
                                onPress: usageLimitRecoveryBanner.toggle,
                            }),
                            ...visibleUsageLimitRecoveryPresentation.banner.secondaryActions.map((action) => ({
                                key: action.kind,
                                accessibilityLabel: action.accessibilityLabel,
                                label: action.label,
                                testID: action.testID,
                                disabled: usageLimitRecoveryActionsDisabled || !hasWriteAccess || visibleUsageLimitRecoveryPresentation.banner.actionsDisabled,
                                onPress: () => handleUsageLimitRecoveryAction(action.kind),
                            })),
                        ]}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {activeAccountUsageResetWait ? (
                <ComposerAuxiliaryFrame>
                    <AccountUsageResetWait testID="session-account-usage-reset" onCancel={() => activeAccountUsageResetWait.controller.abort()} />
                </ComposerAuxiliaryFrame>
            ) : accountUsageResetOutcome ? (
                <ComposerAuxiliaryFrame>
                    <AccountUsageResetStatus
                        outcome={accountUsageResetOutcome}
                        pending={providerUsageRecoveryCreditPending}
                        onCheck={checkAccountUsageReset}
                        testID="session-account-usage-reset"
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {nearLimitPresentation && providerUsageRecoveryCreditAction ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session-near-limit-banner"
                        actionTestID="session-near-limit-banner:apply-reset"
                        title={nearLimitPresentation.accountLabel
                            ? t('connectedServicesSettings.nearLimitTitle', {
                                account: nearLimitPresentation.accountLabel,
                                percent: nearLimitPresentation.remainingPct,
                                window: nearLimitPresentation.windowLabel,
                            })
                            : t('connectedServicesSettings.nearLimitTitleNoAccount', {
                                percent: nearLimitPresentation.remainingPct,
                                window: nearLimitPresentation.windowLabel,
                            })}
                        body={nearLimitPresentation.resetsAt !== null
                            ? t('connectedServicesSettings.nearLimitBodyWithReset', {
                                time: formatResetAtTime(nearLimitPresentation.resetsAt),
                            })
                            : t('connectedServicesSettings.nearLimitBody')}
                        actionLabel={t('connectedServicesSettings.nearLimitApplyReset')}
                        actionAccessibilityLabel={t('connectedServicesSettings.nearLimitApplyReset')}
                        actionBusy={providerUsageRecoveryCreditActionPending}
                        disabled={!hasWriteAccess || providerUsageRecoveryCreditActionPending}
                        onActionPress={providerUsageRecoveryCreditAction}
                        secondaryActions={[{
                            key: 'dismiss',
                            label: t('connectedServicesSettings.notNow'),
                            accessibilityLabel: t('connectedServicesSettings.notNow'),
                            testID: 'session-near-limit-banner:dismiss',
                            variant: 'quiet',
                            onPress: () => setNearLimitDismissedKeys(dismissSessionNearLimit(nearLimitPresentation.key)),
                        }]}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {visibleStaleSessionRunnerPresentation ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID={visibleStaleSessionRunnerPresentation.banner.testID}
                        actionTestID={visibleStaleSessionRunnerPresentation.banner.actionTestID}
                        title={visibleStaleSessionRunnerPresentation.banner.title}
                        body={visibleStaleSessionRunnerPresentation.banner.body}
                        actionLabel={visibleStaleSessionRunnerPresentation.banner.actionLabel}
                        actionAccessibilityLabel={visibleStaleSessionRunnerPresentation.banner.actionAccessibilityLabel}
                        actionBusy={visibleStaleSessionRunnerPresentation.banner.actionBusy}
                        disabled={visibleStaleSessionRunnerPresentation.banner.disabled || !hasWriteAccess}
                        onActionPress={handleStaleSessionRunnerRestart}
                        secondaryActions={[buildComposerBannerHideAction({
                            bannerTestID: visibleStaleSessionRunnerPresentation.banner.testID,
                            accessibilityLabel: t('session.staleRunner.actions.hideBanner'),
                            onPress: staleSessionRunnerBanner.toggle,
                        })]}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {cliVersionNotice && !cliVersionBanner.collapsed ? (
                <ComposerAuxiliaryFrame>
                    <WarningActionBanner
                        testID="session-cliVersion-notice"
                        title={cliVersionNotice.title}
                        body={cliVersionNotice.reason}
                        actionLabel={t('common.copy')}
                        actionTestID="session-cliVersion-notice-copy"
                        onActionPress={() => { void writeCliUpdateCommand(cliVersionNotice.command); }}
                        secondaryActions={[buildComposerBannerHideAction({
                            bannerTestID: 'session-cliVersion-notice',
                            accessibilityLabel: t('session.composerBanners.hideBannerAction'),
                            onPress: cliVersionBanner.toggle,
                        })]}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {externalTranscriptSnapshotNotice}
            <CurrentSessionPresentationSurface
                session={session}
                placement="beforeComposer"
                composerRegions={composerPluginPresentation.composerRegions}
                renderComposerRegion={composerPluginPresentation.renderComposerRegion}
            />
            {sessionAccountScope
                && sessionAccountLifetime?.isCurrent()
                && currentSessionDraftConflict
                && !draftConflictBanner.collapsed ? (
                <ComposerAuxiliaryFrame>
                    <SessionDraftConflictResolution
                        scope={sessionAccountScope}
                        address={sessionDraftAddress}
                        conflict={currentSessionDraftConflict}
                        onHide={draftConflictBanner.hide}
                    />
                </ComposerAuxiliaryFrame>
            ) : null}
            {sessionAccountScope && promptLinkBanner.offer && !isReadOnly && activeComposerRef.kind === 'session' ? (
                <PromptLinkComposerBanner
                    key={promptLinkBanner.entryRevision}
                    scope={sessionAccountScope}
                    composerRef={sessionComposerRef}
                    offer={promptLinkBanner.offer}
                    blocked={currentSessionDraftConflict !== null}
                    collapsed={promptLinkBanner.collapsed}
                    onHide={promptLinkBanner.toggle}
                    onDismiss={promptLinkBanner.dismiss}
                />
            ) : null}
            <PendingNavigationSettledNotice address={companionAddress} />
            <PendingNavigationPill address={companionAddress} presentation="composer" composerText={composerTextStore} />
            </SessionComposerCardStack>
            <SessionComposerAgentInput
                composerRef={activeComposerRef}
                composerReferenceHost={composerDropReferenceHost}
                composerFileScope={companionAddress ? reviewScope : null}
                value={pendingComposerTextSource ?? composerTextStore}
                structuredInputPersistence={inputComposerPersistence.structuredInputPersistence}
                placeholder={isReadOnly
                    ? t('session.sharing.viewOnlyMode')
                    : guardComposerState?.kind === 'stopped'
                        ? guardComposerState.placeholder
                    : externalSessionOperationShell.composerPlaceholderKey
                        ? t(externalSessionOperationShell.composerPlaceholderKey)
                        : externalSendUnavailableReason ?? (walkthroughRecipient
                            ? t('agentStart.pane.replyTo', { agent: t('walkthrough.eyebrow') })
                        // A question waits in the tray above: typing here answers it too (lab R6 A1).
                        : pendingQuestionRequests.length > 0
                            ? t('tools.askUserQuestion.replyInOwnWords')
                            // An open Session invites a reply to its agent (calm-shell C2); without a known agent it keeps the open question.
                            : embedded?.composerPlaceholder ?? (agentInputAgentType
                                ? t('agentStart.pane.replyTo', { agent: botWorkHeader?.name ?? currentAgentLabel })
                                : t('session.inputPlaceholder')))}
                submitAccessibilityLabel={externalSendUnavailableReason}
                submitDisabledReason={isReadOnly ? t('session.sharing.viewOnlyMode') : externalSendUnavailableReason}
                onChangeText={setVisibleComposerDraftValue}
                onUserTextEdit={onUserTextEdit}
                onComposerFocusChange={onComposerFocusChange}
                onComposerFocusRequestChange={onComposerFocusRequestChange}
                onPromptPickerOpenRequestChange={onPromptPickerOpenRequestChange}
                onComposerActionBarLayoutChange={onComposerActionBarLayoutChange}
                composerDecorations={composerInputEffects.composerDecorations}
                composerInputLock={composerInputEffects.composerInputLock}
                sessionId={sessionId}
                sessionAddress={companionAddress}
                resetStartEnabled={hasWriteAccess && !pendingComposerDocument
                    && !recipientState.recipient && !recipientState.scmDiffSummaryDiscussion
                    && resolveVoiceSessionComposerRouting({ conversationSessionId: sessionId, sessionMetadata: ownerMetadata })?.kind !== 'adapter_text'}
                surfacePresentation={surfacePresentationSignal}
                sessionTypingPresence={sessionTypingPresence}
                contentPaddingHorizontal={COMPOSER_CONTENT_HORIZONTAL_INSET}
                agentType={agentInputAgentType ?? undefined}
                agentLabel={agentInputAgentType ? resolveSessionActionDefaultBackendTitle({
                    session,
                    sessionActionDefaultBackendEntryTitle: sessionActionDefaultBackendEntry?.title ?? null,
                }) || undefined : undefined}
                agentCatalogIdentity={agentCatalogIdentity}
                modelRoutingHint={modelRoutingHint}
                armedContinuationTarget={armedContinuationTarget}
                sendMenuModes={canChooseComposerSendActions ? composerSendActions.modes : undefined}
                alternateSendMode={composerSendActions.alternateMode}
                canSendNextQueued={canChooseComposerSendActions}
                armedRouteContinuation={armedRouteContinuation}
                onUnarmRoute={armedRouteContinuation && hasWriteAccess ? unarmRoute : null}
                unarmRoutePending={unarmRoutePending || (isComposerSending && !modelChoiceHoldsSend)}
                composeAgentPickerOptions={embedded ? undefined : composeAgentPickerOptionsWithRoles}
                inputPresentation={embeddedComposerControlsOnly ? 'controlsOnly' : undefined}
                {...(embeddedComposerControls ? {
                    voiceAffordance: embeddedComposerControls.voiceAffordance,
                    engineControls: embeddedComposerControls.engineControls,
                    allowPlacementCustomization: embeddedComposerControls.allowPlacementCustomization,
                    hostActionBarLayout: embeddedComposerControls.actionBarLayout,
                    // The library is its owner's; an app host's peek keeps it.
                    ...(isEmbedWindowContext() ? { promptLibrary: 'none' as const } : {}),
                } : {})}
                // A walkthrough question is answered by the Run that wrote it (lab WT3-D1): its model is named, not
                // chosen, and the Session's own engine, permission and mode controls do not apply to it.
                {...(walkthroughRecipient ? {
                    engineControls: 'none' as const,
                    ...(walkthroughEngine ? { engineLabel: walkthroughEngine.label, engineAgentId: walkthroughEngine.agentId } : {}),
                } : {})}
                onAgentPickerVisibilityChange={onAgentPickerVisibilityChange}
                agentPickerSelectedOptionId={inSessionAgentPicker.agentPickerSelectedOptionId}
                onAttachmentsAdded={attachmentsUploadsAvailable && !pendingComposerDocument ? addAttachments : undefined}
                expressionAccountLifetime={sessionAccountLifetime}
                onExpressionAttachment={canAttachExpression ? handleExpressionAttachment : null}
                hasSendableAttachments={
                    (!pendingComposerDocument && hasIncludedReviewCommentDrafts)
                    || (!pendingComposerDocument && sendableAttachmentDrafts(attachmentDrafts).length > 0)
                    || composerAttachmentViews.some((attachment) => attachment.availability.status === 'ready')
                }
                permissionRequests={pendingPermissionRequests}
                permissionRedirect={permissionComposer.kind === 'mounted' ? permissionComposer : undefined}
                questionRequests={pendingQuestionRequests}
                approvalRequests={approvalRequests}
                canApprovePermissions={transcriptInteraction.canApprovePermissions}
                permissionDisabledReason={transcriptInteraction.permissionDisabledReason}
                permissionMode={permissionMode}
                allowedPermissionModes={embedded?.permissionModePicker ?? (mayChooseEveryPermissionMode ? null : NON_BYPASSING_SESSION_PERMISSION_MODES)}
                // Embedded: the mode stays a label unless the embed allows more than one mode (plan 04 §4.6).
                // A controls-only composer offers only the granted model control.
                onPermissionModeChange={!walkthroughRecipient && !embeddedComposerControlsOnly && (!embedded || (embedded.permissionModePicker?.length ?? 0) > 1) ? updatePermissionMode : undefined}
                onAcpSessionModeChange={!walkthroughRecipient && !embedded && sessionModePickerControl ? updateAcpSessionModeOverride : undefined}
                onAcpConfigOptionChange={embeddedComposerControlsOnly ? undefined : updateAcpConfigOptionOverride}
                modelMode={modelMode}
                modelPickerPresentation={modelPickerPresentation}
                sessionActive={isSessionActive}
                agentTargetKey={providerAgentTargetKey}
                currentRunnerProcessIdentity={currentRunnerProcessIdentity}
                onModelModeChange={updateModelMode}
                modelContentOverride={existingSessionModelPickerWithNativeSource}
                openModelPickerRequestKey={sessionModelPickerRequestKey}
                openActionChipRequest={composerActionChipOpenRequest}
                metadata={ownerMetadata}
                composerOptionsInput={composerOptionsInput}
                profileId={liveComposerState.profileId ?? undefined}
                onProfileClick={!embedded && liveComposerState.profileId !== null ? () => {
                    const profileId = liveComposerState.profileId;
                    const profileInfo = (profileId === null || (typeof profileId === 'string' && profileId.trim() === ''))
                        ? t('profiles.noProfile')
                        : (typeof profileId === 'string' ? profileId : t('status.unknown'));
                    Modal.alert(
                        t('profiles.title'),
                        `${t('profiles.sessionUses', { profile: profileInfo })}\n\n${t('profiles.profilesFixedPerSession')}`,
                    );
                } : undefined}
                connectionStatus={agentInputConnectionStatus}
                // Stable wrapper (handleAgentInputSend) so AgentInput's memo holds;
                // the assignment refreshes the latest-send ref with this render's
                // closure, then the expression evaluates to the stable wrapper (R1).
                onSend={(agentInputSendRef.current = async (sendOptions) => {
                    // This operation keeps the presentation it started under: a later show must not revive it.
                    const callerSignal = sessionViewCaller.signal;
                    let submissionResult: ActionExecuteResult = {
                        ok: false, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable',
                    };
                    if (!hasWriteAccess) {
                        Modal.alert(t('common.error'), t('session.sharing.noEditPermission'));
                        return submissionResult;
                    }
                    const outboundAccountLifetime = sessionAccountLifetime;
                    if (!outboundAccountLifetime?.isCurrent()) return submissionResult;
                    const acceptedOutboundAccountLifetime = readServerAccountScopeOwnerLifetime(outboundAccountLifetime);
                    if (externalSessionOperationShell.blocksNewOperation) return submissionResult;
                    if (composerInputEffects.readComposerInputLock() !== null) return submissionResult;
                    reportHomeUnanswered(false);
                    const redirectTargets = sendOptions?.permissionRedirect;
                    if (redirectTargets && (!canRedirectPermission || redirectTargets.length === 0)) return submissionResult;
                    const redirectActionContext = redirectTargets && { expectedAccountId: outboundAccountLifetime.scope.accountId, signal: callerSignal };
                    const declinedRedirectTargets: PermissionRedirectTarget[] = [];
                    let canRetryRedirect = true;
                    let nativeFeedback: Readonly<{
                        target: PermissionRedirectTarget;
                        answer: ReturnType<typeof buildSessionPermissionChoiceActionAnswer>;
                    }> | undefined;
                    let redirectDelivered = false;
                    const readRefusedSessionMachine = (): ComposerSessionMachine => ({
                        sessionMachineMissing: isSessionMachineMissing({ session, serverId: sessionRouteServerId }),
                        ...(sessionMachineRecord && !isEmbedWindowContext() ? { openMachine: () => router.push(admitInternalRouteHref(
                            machineCollectionHref({ serverId: outboundAccountLifetime.scope.serverId, machineId: sessionMachineRecord.id }))) } : {}),
                    });
                    const presentDeliveryRefusal = (result: SubmitSessionUserMessageResult) => {
                        if (!redirectTargets) {
                            if (showCloudConsent(result.errorCode ?? result.type, result.errorMessage)) return;
                            if (isComposerHomeUnreachable(result) && reportHomeUnanswered(true)) return;
                            alertComposerActionResultFailure(result, readRefusedSessionMachine());
                            return;
                        }
                        const errorCode = result.errorCode ?? result.type;
                        submissionResult = { ok: false, errorCode, error: result.errorMessage ?? errorCode,
                            failureCause: result.failureCause, details: result.details, requestId: result.requestId };
                    };
                    const declineRedirectTargets = async (feedback?: typeof nativeFeedback) => {
                        if (!redirectTargets) return true;
                        // Settle the other captured denials before delivering guidance.
                        const targets = feedback && redirectTargets.length > 1
                            ? [...redirectTargets.filter(target => target !== feedback.target), feedback.target]
                            : redirectTargets;
                        for (const target of targets) {
                            if (callerSignal.aborted || !outboundAccountLifetime.isCurrent()) return false;
                            const requestKey = permissionAnswerRequestKey({ originId: `session:${sessionId}`,
                                serverId: transcriptSource.serverId ?? sessionRouteServerId,
                                permissionId: target.requestId, turnId: target.turnId });
                            if (isPermissionAnswerUnconfirmed(requestKey)) {
                                canRetryRedirect = false;
                                return false;
                            }
                            try {
                                const answer = feedback && target === feedback.target
                                    ? feedback.answer : buildSessionPermissionChoiceActionAnswer(target.choice);
                                const result = await actionExecutor.execute('session.permission.respond', {
                                    sessionId, requestId: target.requestId, turnId: target.turnId,
                                    ...answer,
                                }, { surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId, ...redirectActionContext });
                                if (!result.ok) submissionResult = result;
                                requireActionSuccess(result);
                                if (target === feedback?.target) submissionResult = result;
                            } catch (error) {
                                if (readPermissionActionDisposition(error) === 'outcomeUnknown') {
                                    markPermissionAnswerUnconfirmed(requestKey, error);
                                    canRetryRedirect = false;
                                } else if (error instanceof HappyError && error.code === 'approval_request_created') {
                                    canRetryRedirect = false;
                                    submissionResult = { ok: false, errorCode: error.code, error: error.message };
                                }
                                return false;
                            }
                            declinedRedirectTargets.push(target);
                            markTranscriptPromptAnswered(transcriptSource, target.requestId);
                        }
                        return feedback !== undefined || (!callerSignal.aborted && outboundAccountLifetime.isCurrent());
                    };

                    await runWithSessionComposerAdmissionReservation(async () => {
                    const releaseAttachmentDrafts = attachmentDraftManager.retainDraftsForSubmit();
                    try {
                    const activePendingEdit = pendingMessageEditRef.current;
                    if (sendOptions?.resetStart && activePendingEdit) return;
                    const composerMessage = activePendingEdit?.document.text
                        ?? sendOptions?.inputTextOverride
                        ?? readLatestDraftValue();
                    if (sendOptions?.sendNextQueued) {
                        const message = pendingMessages[0];
                        if (!canChooseComposerSendActions || activePendingEdit || composerMessage.trim()
                            || sendableAttachmentDrafts(getAttachmentDraftsSnapshot()).length > 0 || hasIncludedReviewCommentDrafts
                            || !message || !canUseDirectPendingDeliveryActions(message, undefined, session)
                            || (sendOptions.deliveryIntent !== 'agent_queue' && sendOptions.deliveryIntent !== 'interrupt')) return;
                        setIsComposerSending(true);
                        try {
                            await sendPendingMessageWithIntent({ sessionId, serverId: sessionRouteServerId ?? undefined,
                                // Decided at press time against the live row, not the shell Session.
                                session: storage.getState().sessions[sessionId] ?? session, message,
                                executor: actionExecutor, expectedAccountId: outboundAccountLifetime.scope.accountId,
                                deliveryIntent: sendOptions.deliveryIntent === 'interrupt' ? 'interrupt_and_send' : 'steer_now',
                                isCurrent: () => outboundAccountLifetime.isCurrent(),
                            });
                        } finally { if (outboundAccountLifetime.isCurrent()) setIsComposerSending(false); }
                        return;
                    }
                    if (activePendingEdit) {
                        const pendingAccountLifetime = activePendingEdit.accountLifetime;
                        const pendingComposerSnapshot = readPendingMessageComposerSnapshot(activePendingEdit);
                        setIsComposerSending(true);
                        try {
                                let acceptedReplacementLocalId: string | null = null;
                                let acceptedPreparedAttachments: readonly ComposerAttachmentInputV1[] | null = null;
                                let postAcceptanceError: unknown = null;
                                const result = await submitComposerSnapshot({
                                    snapshot: pendingComposerSnapshot,
                                    signal: composerPluginActionScopeSignal,
                                    route: {
                                        kind: 'pendingMessage',
                                        ref: {
                                            kind: 'pendingMessage',
                                            sessionId,
                                            localId: activePendingEdit.localId,
                                        },
                                        readCurrentExecutionTarget: () => (
                                            composerPluginActionScopeSignal.aborted
                                                ? null
                                                : { serverId: sessionRouteServerId, machineId }
                                        ),
                                        admit: async (snapshot) => {
                                            const isStructuredInputCurrent = (): boolean => {
                                                if (composerPluginActionScopeSignal.aborted) return false;
                                                const currentEdit = pendingMessageEditRef.current;
                                                return currentEdit !== null
                                                    && currentEdit.pendingId === activePendingEdit.pendingId
                                                    && currentEdit.localId === activePendingEdit.localId
                                                    && isPendingMessageEditAccountCurrent(activePendingEdit)
                                                    && isPendingMessageComposerSubmissionSnapshotCurrent(currentEdit, pendingComposerSnapshot);
                                            };
                                            if (snapshot.ref.kind !== 'pendingMessage' || !isStructuredInputCurrent()) {
                                                return { status: 'rejected' };
                                            }
                                            const candidate = preparePendingComposerAdmissionCandidate(
                                                activePendingEdit,
                                                snapshot,
                                            );
                                            if (!isStructuredInputCurrent()) {
                                                return { status: 'rejected' };
                                            }
                                            const rawStructuredInput = RawIngressStructuredInputV1Schema.parse({
                                                v: 1,
                                                mentions: snapshot.references,
                                                composerAttachments: candidate.attachments,
                                            });
                                            const edited = await executePendingMessageEditWithActionApproval({
                                                input: {
                                                    sessionId, localId: activePendingEdit.localId,
                                                    text: snapshot.text, structuredInput: rawStructuredInput,
                                                    ...(candidate.replacementLocalId ? { replacementLocalId: candidate.replacementLocalId } : {}),
                                                },
                                                scope: (pendingAccountLifetime ?? outboundAccountLifetime).scope,
                                                context: {
                                                    surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
                                                    serverId: sessionRouteServerId, defaultSessionId: sessionId,
                                                    expectedAccountId: (pendingAccountLifetime ?? outboundAccountLifetime).scope.accountId,
                                                },
                                                isCurrent: isStructuredInputCurrent,
                                                registerApproval: pendingRecoveryApproval.requestApproval,
                                                signal: composerPluginActionScopeSignal,
                                            });
                                            if (edited.status !== 'accepted') return { status: 'rejected' };
                                            acceptedReplacementLocalId = edited.localId === activePendingEdit.localId ? null : edited.localId;
                                            acceptedPreparedAttachments = edited.structuredInput.composerAttachments ?? [];
                                            if (edited.settlement === 'failed') postAcceptanceError = new Error(t('session.pendingMessages.errors.updateFailed'));
                                            return { status: 'accepted' };
                                        },
                                    },
                                    clearAcceptedSnapshot: (snapshot) => {
                                        const currentEdit = pendingMessageEditRef.current;
                                        if (!currentEdit || currentEdit.pendingId !== activePendingEdit.pendingId) return false;
                                        if (pendingAccountLifetime && !pendingAccountLifetime.isCurrent()) return false;
                                        if (isPendingMessageComposerSubmissionSnapshotCurrent(currentEdit, snapshot)) {
                                            pendingMessageEditRef.current = null;
                                            pendingComposerDocumentOwnerRef.current = null;
                                            setPendingMessageEdit(null);
                                            clearPendingMessageEditDrainHold(currentEdit);
                                            return true;
                                        }
                                        if (acceptedReplacementLocalId && acceptedPreparedAttachments) {
                                            // The successor row is a new document owner, so the
                                            // edit state publishes ITS canonical snapshot; carrying
                                            // the retired owner's revision across would make the
                                            // presentation revision, the submission currentness
                                            // compare and the owner's own CAS disagree.
                                            const successor = derivePendingMessageComposerSuccessorEditState({
                                                current: currentEdit,
                                                sessionId,
                                                successorLocalId: acceptedReplacementLocalId,
                                                admitted: {
                                                    text: snapshot.text,
                                                    mentions: composerStructuredMentionsFromReferences({
                                                        references: snapshot.references,
                                                        existing: currentEdit.admittedDocument.mentions,
                                                    }),
                                                    attachments: acceptedPreparedAttachments,
                                                },
                                                readMountedEditLocalId: () => pendingMessageEditRef.current?.localId ?? null,
                                            });
                                            const nextEdit = successor.edit;
                                            pendingComposerDocumentOwnerRef.current = successor.owner;
                                            pendingMessageEditRef.current = nextEdit;
                                            setPendingMessageEdit(nextEdit);
                                            notifyComposerPresentationTargetChanged({
                                                kind: 'pendingMessage',
                                                sessionId,
                                                localId: nextEdit.localId,
                                            });
                                        }
                                        return false;
                                    },
                                });
                                if (result.status === 'blocked') {
                                    Modal.alert(
                                        t('common.error'),
                                        result.reason === 'mediaContentUnavailable'
                                            ? t('common.unavailable')
                                            : tLoose('session.pendingMessages.errors.editStructuredInputUnsupported'),
                                    );
                                } else if (result.status === 'rejected') {
                                    Modal.alert(t('common.error'), t('session.pendingMessages.errors.updateFailed'));
                                } else if (postAcceptanceError) {
                                    Modal.alert(
                                        t('common.error'),
                                        postAcceptanceError instanceof Error
                                            ? postAcceptanceError.message
                                            : t('session.pendingMessages.errors.updateFailed'),
                                    );
                                }
                        } catch (e) {
                            Modal.alert(t('common.error'), e instanceof Error ? e.message : t('session.pendingMessages.errors.updateFailed'));
                        } finally {
                            setIsComposerSending(false);
                        }
                        return;
                    }

                    // The kept, unchanged first message goes out under its original id, exactly as its notice's Send again.
                    const uneditedFirstTurn = redirectTargets || sendOptions?.resetStart || recipientState.recipient
                        || recipientState.sessionMessage || recipientState.scmDiffSummaryDiscussion || hasIncludedReviewCommentDrafts
                        || sendableAttachmentDrafts(getAttachmentDraftsSnapshot()).length > 0 ? null
                        : findUneditedFirstTurn(storage.getState().sessionPending[sessionId]?.messages ?? [],
                            outboundAccountLifetime.scope, composerMessage);
                    if (uneditedFirstTurn) {
                        const { references, attachments } = readSessionComposerSubmissionSnapshot(composerMessage);
                        if (references.length === 0 && attachments.length === 0) {
                            setIsComposerSending(true);
                            try {
                                await resendNewSessionFirstTurn({ sessionId, scope: outboundAccountLifetime.scope,
                                    message: uneditedFirstTurn, executor: actionExecutor });
                            } finally { if (outboundAccountLifetime.isCurrent()) setIsComposerSending(false); }
                            return;
                        }
                    }
                    const sendComposerText = async (
                        messageToSend: string,
                        composerTextBeforeSend: string,
                        sendIntent?: AgentInputSendOptions,
                    ) => {
                        const resetStart = sendIntent?.resetStart;
                        if (resetStart && (recipientState.recipient || recipientState.scmDiffSummaryDiscussion)) {
                            Modal.alert(t('common.error'), t('usage.board.plans.resetStartFailed'));
                            return;
                        }
                        const configuredMode = storage.getState().settings.sessionMessageSendMode;
                        const busySteerSendPolicy = storage.getState().settings.sessionBusySteerSendPolicy;
                        const sessionInactiveResumePolicy = storage.getState().settings.sessionInactiveResumePolicy;
                        const nonSteerableSendPrompt = storage.getState().settings.sessionNonSteerableSendPrompt;
                        const submittedPermissionMode = readSessionNextPromptPermissionModeFromDraft(
                            getCurrentSessionDraftSnapshot()?.document,
                        );
                        const permissionModeApplyTiming = submittedPermissionMode !== null || storage.getState().settings.sessionPermissionModeApplyTiming === 'next_prompt'
                            ? 'next_prompt' as const
                            : 'current_turn' as const;
                        const forceImmediateSend = sendIntent?.forceImmediate === true;
                        const explicitSubmitMode = !forceImmediateSend ? sendIntent?.deliveryIntent : undefined;

                        // Capture all semantic fields before an asynchronous send-choice prompt.
                        // The canonical draft owner later clears only this exact value/revision snapshot.
                        const semanticDraftSnapshot = captureComposerSemanticDraftCurrentnessSnapshot();
                        const clearSubmittedDraft = (options?: Parameters<typeof clearSemanticDraftValuesAfterOutboundHandoff>[1]): ComposerSemanticDraftClearResult =>
                            sendIntent?.preserveDraft ? { clearedFieldIds: [], textCleared: false }
                                : clearSemanticDraftValuesAfterOutboundHandoff(semanticDraftSnapshot, options);
                        const submittedAttachmentDrafts = sendIntent?.preserveDraft
                            ? []
                            : await attachmentDraftManager.prepareDraftsForSubmit();
                        if (submittedAttachmentDrafts.length > 0 && !attachmentsUploadsAvailable) {
                            if (!redirectTargets) {
                                Modal.alert(t('common.error'), describeUploadFailure(
                                    classifyTransferFailure({ errorCode: MACHINE_RPC_TIMEOUT_ERROR_CODE }), t('common.machine'),
                                ));
                            }
                            return;
                        }
                        const sourceComposerSubmissionSnapshot = readSessionComposerSubmissionSnapshot(composerTextBeforeSend);
                        const composerSubmissionSnapshot = prepareComposerSubmissionSnapshot(
                            sourceComposerSubmissionSnapshot, submittedAttachmentDrafts.map(draft => draft.id),
                        );
                        if (messageToSend === sourceComposerSubmissionSnapshot.text) messageToSend = composerSubmissionSnapshot.text;
                        const additionalMessage = messageToSend;
                        const trimmedText = messageToSend.trim();
                        const overrideComposerAttachments = sendIntent?.composerAttachmentsOverride;
                        const composerAttachmentsForSubmit = overrideComposerAttachments
                            ?? (sendIntent?.preserveDraft ? [] : (semanticDraftSnapshot.values['structuredInput.composerAttachments'] ?? []));
                        const hasComposerAttachments = composerAttachmentsForSubmit.length > 0;
                        const scmDiscussion = recipientState.scmDiffSummaryDiscussion;
                        if (scmDiscussion) {
                            // A pending seeded conversation has no Run recipient yet. Its first
                            // message belongs to saved-result admission and can never fall through
                            // to the parent Agent, including slash-command text.
                            if (!trimmedText) return;
                            if (hasComposerAttachments || composerSubmissionSnapshot.references.length > 0
                                || getAttachmentDraftsSnapshot().length > 0 || hasIncludedReviewCommentDrafts) {
                                Modal.alert(t('common.error'), t('session.participants.unsupportedAttachmentsOrReviewComments'));
                                return;
                            }
                            if (!outboundAccountLifetime.isCurrent()) return;
                            const operations = createScmDiffSummaryResultOperations({
                                sessionId, serverId: sessionRouteServerId,
                                accountId: outboundAccountLifetime.scope.accountId,
                                shouldContinue: outboundAccountLifetime.isCurrent,
                                composerDraft: outboundAccountLifetime,
                            });
                            setIsComposerSending(true);
                            try {
                                const response = await operations.discuss({ ...scmDiscussion, message: messageToSend });
                                if (!response.success) {
                                    if (outboundAccountLifetime.isCurrent()) Modal.alert(t('common.error'), response.error);
                                    return;
                                }
                                if (!acceptedOutboundAccountLifetime.isCurrent()) return;
                                const scopeKey = serverAccountScopeKeySuffix(outboundAccountLifetime.scope);
                                for (const entry of Object.values(getScmDiffSummaryState().entriesByKey)) {
                                    if (entry.scopeKey === scopeKey && entry.sessionId === sessionId
                                        && (entry.latestOutput?.resultId ?? entry.finalSummary?.output.resultId) === response.result.resultId) {
                                        applySavedScmDiffSummaryResult(entry.key, response.result);
                                    }
                                }
                                clearSubmittedDraft();
                                trackMessageSent();
                                requestMountedTranscriptFollow();
                            } finally {
                                if (composerPresentationMountedRef.current) setIsComposerSending(false);
                            }
                            return;
                        }
                        const shouldUseComposerSubmissionCoordinator = !sendIntent?.preserveDraft && !overrideComposerAttachments && (
                            composerSubmissionSnapshot.text.trim().length > 0
                            || composerSubmissionSnapshot.references.length > 0
                            || composerSubmissionSnapshot.attachments.length > 0
                        );
                        const buildDetachedComposerSubmissionMetaOverrides = (
                            snapshot: ComposerSubmissionSnapshot,
                        ): Record<string, unknown> | undefined => {
                            const snapshotMetaOverrides = buildStructuredInputMetaOverrides({
                                mentions: composerStructuredMentionsFromReferences({
                                    references: snapshot.references,
                                    existing: semanticDraftSnapshot.values['structuredInput.mentions'] ?? [],
                                }),
                                text: snapshot.text,
                                ...(snapshot.attachments.length > 0
                                    ? { composerAttachments: snapshot.attachments.map(composerAttachmentViewToDraft) }
                                    : {}),
                                ...(semanticDraftSnapshot.values['structuredInput.sessionDiscussionSelectionSourceV1']
                                    ? {
                                        sessionDiscussionSelectionSourceV1:
                                            semanticDraftSnapshot.values['structuredInput.sessionDiscussionSelectionSourceV1'],
                                    }
                                    : {}),
                            });
                            const {
                                // The exact document snapshot owns generic references and attachments.
                                // Do not retain an AgentInput envelope captured from a newer live edit.
                                happierStructuredInputV1: _liveComposerSemanticMeta,
                                ...preservedSendIntentMetaOverrides
                            } = sendIntent?.structuredInputMetaOverrides ?? {};
                            return mergeMessageMetaOverrides(
                                Object.keys(preservedSendIntentMetaOverrides).length > 0
                                    ? preservedSendIntentMetaOverrides
                                    : undefined,
                                {
                                    ...(Object.keys(snapshotMetaOverrides).length > 0 ? snapshotMetaOverrides : {}),
                                    [COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1]: snapshot.ref,
                                },
                            );
                        };
                        const structuredInputMetaOverrides = shouldUseComposerSubmissionCoordinator
                            ? buildDetachedComposerSubmissionMetaOverrides(composerSubmissionSnapshot)
                            : mergeMessageMetaOverrides(
                                sendIntent?.structuredInputMetaOverrides,
                                hasComposerAttachments
                                    ? buildStructuredInputMetaOverrides({ composerAttachments: composerAttachmentsForSubmit })
                                    : undefined,
                            );

                        const shouldSendReviewComments = !sendIntent?.preserveDraft && hasIncludedReviewCommentDrafts;
                        const hasAttachments = submittedAttachmentDrafts.length > 0;
                        const participantRecipient = recipientState.recipient;
                        const sessionMessaging = readSessionComposerMessageIntent(composerSubmissionSnapshot,
                            sendIntent?.sessionMessage ?? recipientState.sessionMessage ?? undefined);
                        if (sessionMessaging) {
                            if (redirectTargets) return;
                            if (resetStart || (sessionMessaging.kind === 'post_update' && (hasAttachments || hasIncludedReviewCommentDrafts))) {
                                Modal.alert(t('common.error'), t('common.unavailable'));
                                return;
                            }
                            const capturedLegacyDrafts = hasAttachments ? captureSessionMessageAttachmentDrafts(submittedAttachmentDrafts) : [];
                            const browserContextMeta = mergeBrowserContextMessageMetaOverrides({
                                state: browserContextStateForComposer, metaOverrides: structuredInputMetaOverrides,
                            });
                            if (!browserContextMeta.ok) {
                                Modal.alert(t('common.error'), t('browserContext.composer.contextUnavailable'));
                                return;
                            }
                            const rawStructuredInput = sanitizeSessionUserMessageSendMeta(browserContextMeta.metaOverrides ?? {}, {
                                text: composerSubmissionSnapshot.text,
                            })[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1];
                            const baseStructuredInput = rawStructuredInput === undefined ? undefined
                                : RawIngressStructuredInputV1Schema.parse(rawStructuredInput);
                            const resolvedReviewDrafts = shouldSendReviewComments
                                ? await resolveReviewCommentDraftAnchorsForPrompt({ drafts: includedReviewCommentDrafts, reviewScope, signal: callerSignal })
                                : null;
                            const structuredInput = resolvedReviewDrafts || hasAttachments ? {
                                v: 1 as const,
                                ...baseStructuredInput,
                                ...(resolvedReviewDrafts ? { reviewComments: buildReviewCommentsV1MetaPayload({ sessionId, drafts: resolvedReviewDrafts }) } : {}),
                                ...(hasAttachments ? { sessionAttachments: [] } : {}),
                            } : baseStructuredInput;
                            const outboundMessage = resolvedReviewDrafts ? buildReviewCommentsOutboundMessage({
                                sessionId, drafts: resolvedReviewDrafts, additionalMessage: composerSubmissionSnapshot.text,
                            }).text : composerSubmissionSnapshot.text;
                            const attachmentSelectionSummary = formatAttachmentSelectionSummary(capturedLegacyDrafts.map(draft => describeAttachmentUploadSource(draft.source)));
                            const reviewedMessage = attachmentSelectionSummary ? [outboundMessage.trim(), attachmentSelectionSummary].filter(Boolean).join('\n\n') : outboundMessage;
                            if (sessionMessaging.kind === 'post_update' && structuredInput && hasRawStructuredInputSemanticContentV1({
                                happierStructuredInputV1: structuredInput,
                            })) {
                                Modal.alert(t('common.error'), t('common.unavailable'));
                                return;
                            }
                            const transient = captureComposerTransientInputStateForOutboundHandoff({
                                captureTransientInputState: inputComposerPersistence.captureTransientInputState,
                                clearTransientInputState: inputComposerPersistence.clearTransientInputState,
                                restoreTransientInputState: inputComposerPersistence.restoreTransientInputState,
                            });
                            setIsComposerSending(true);
                            try {
                                const attempt = sessionMessaging.kind === 'post_update' ? null : getOrCreateSessionMessagingDraftMutationAttempt({
                                    scope: outboundAccountLifetime.scope, sessionId,
                                    currentness: semanticDraftSnapshot.repositoryCurrentness, intent: sessionMessaging,
                                });
                                if (sessionMessaging.kind !== 'post_update' && !attempt) return;
                                await saveSessionDraftsForSend({ scope: outboundAccountLifetime.scope });
                                if (!outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted) return;
                                await submitComposerSnapshot({
                                    snapshot: sourceComposerSubmissionSnapshot,
                                    attachmentDraftIds: submittedAttachmentDrafts.map(draft => draft.id),
                                    signal: composerPluginActionScopeSignal,
                                    additionalSendableContent: hasAttachments || shouldSendReviewComments,
                                    route: { kind: 'session', ref: { kind: 'session', sessionId },
                                        readCurrentExecutionTarget: () => composerPluginActionScopeSignal.aborted
                                            ? null : { serverId: sessionRouteServerId, machineId },
                                        admit: async (snapshot, handoff) => {
                                            if (!outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted) {
                                                return { status: 'rejected' };
                                            }
                                            const captured = attempt ? await captureSessionComposerMessageAttachments({
                                                structuredInput, sourceComposerRef: snapshot.ref, messageLocalId: attempt.localId,
                                                signal: composerPluginActionScopeSignal, isCurrent: outboundAccountLifetime.isCurrent,
                                            }) : null;
                                            if (attempt && !captured) return { status: 'rejected' };
                                            try {
                                            const targetedExecute = hasAttachments || captured?.structuredInput?.composerAttachments?.length
                                                ? createSessionDraftMessageExecute({
                                                    sessionTarget: { ...outboundAccountLifetime.scope, sessionId },
                                                    sourceComposerRef: snapshot.ref, isCurrent: outboundAccountLifetime.isCurrent,
                                                    drafts: hasAttachments ? submittedAttachmentDrafts : [], config: attachmentsUploadConfig,
                                                    originalMessage: outboundMessage, signal: composerPluginActionScopeSignal,
                                                }) : createFrontDoorActionExecute(actionExecutor);
                                            const result = sessionMessaging.kind === 'post_update'
                                                ? await createFrontDoorActionExecute(actionExecutor)('session.update.post', { summary: snapshot.text }, {
                                                    surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                                                    expectedAccountId: outboundAccountLifetime.scope.accountId, signal: composerPluginActionScopeSignal,
                                                })
                                                : await submitSessionComposerMessagingAction({ execute: targetedExecute,
                                                    scope: outboundAccountLifetime.scope, sessionId, localId: attempt!.localId,
                                                    text: snapshot.text, intent: sessionMessaging,
                                                    isCurrent: () => outboundAccountLifetime.isCurrent() && !composerPluginActionScopeSignal.aborted,
                                                    isAccountCurrent: acceptedOutboundAccountLifetime.isCurrent,
                                                    actionInput: {
                                                    ...(sessionMessaging.kind !== 'ask_new_session' ? { sessionId: sessionMessaging.target } : {}), message: reviewedMessage,
                                                    ...(attempt ? { localId: attempt.localId } : {}),
                                                    requestedAction: { v: 1, kind: 'send_now' },
                                                    ...(submittedPermissionMode ? { permissionModeOverride: submittedPermissionMode } : {}),
                                                    ...(captured?.structuredInput ? { structuredInput: captured.structuredInput } : {}),
                                                    ...(sessionMessaging.kind === 'ask' ? {
                                                        reply: sessionMessaging.reply ?? 'return',
                                                        ...((sessionMessaging.reply ?? 'return') === 'return' ? { returnToSessionId: sessionId } : {}),
                                                        ...(sessionMessaging.timeoutSeconds ? { timeoutSeconds: sessionMessaging.timeoutSeconds } : {}),
                                                    } : { reply: 'none' }),
                                                }, context: { surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                                                    expectedAccountId: outboundAccountLifetime.scope.accountId, signal: composerPluginActionScopeSignal } });
                                            submissionResult = result;
                                            const outcome = sessionMessaging.kind === 'post_update' ? null : readSessionComposerMessagingOutcome(result);
                                            const admitted = outcome === null
                                                ? result.ok && SessionUpdatePostOutputV1Schema.safeParse(result.result).success
                                                : outcome.kind === 'accepted';
                                            if (!admitted) {
                                                if (!outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted) return { status: 'rejected' };
                                                // The draft and its retry identity stay; say what actually happened.
                                                if (sessionMessaging.kind === 'ask_new_session' && outcome?.kind !== 'approval_pending') {
                                                    setModelAskFailure({ sessionId, scopeKey: serverAccountScopeKeySuffix(outboundAccountLifetime.scope),
                                                        intentSignature: JSON.stringify(sessionMessaging),
                                                        message: (outcome?.kind === 'unaccepted' ? outcome.error : !result.ok ? result.error : null) ?? t('errors.failedToSendMessage') });
                                                } else if (outcome?.kind === 'partial') {
                                                    Modal.alert(t('session.participants.talk.partialTitle'), t('session.participants.talk.partialBody', {
                                                        accepted: outcome.accepted, total: outcome.total }));
                                                } else if (outcome?.kind === 'approval_pending') {
                                                    Modal.alert(t('session.participants.talk.approvalTitle'), t('session.participants.talk.approvalBody'));
                                                } else {
                                                    if (result.ok) Modal.alert(t('common.error'), t('common.unavailable'));
                                                    else alertComposerActionResultFailure(result);
                                                }
                                                return { status: 'rejected' };
                                            }
                                            if (!acceptedOutboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                            setModelAskFailure(null);
                                            handoff.accept();
                                            if (attempt) clearSessionMessagingDraftMutationAttempt({ scope: outboundAccountLifetime.scope,
                                                sessionId, localId: attempt.localId });
                                            trackMessageSent();
                                            requestMountedTranscriptFollow();
                                            return { status: 'accepted' };
                                            } finally { await captured?.releaseSnapshots(); }
                                        },
                                    },
                                    clearAcceptedSnapshot: (acceptedSnapshot) => {
                                        if (!acceptedOutboundAccountLifetime.isCurrent()) return false;
                                        const cleared = clearSubmittedDraft({
                                            repositoryFieldIds: sessionMessaging.kind !== 'post_update' && submittedPermissionMode !== null
                                                ? ['extensions.happier.nextPromptPermissionModeV1'] : [],
                                        });
                                        if (cleared.clearedFieldIds.includes('structuredInput.composerAttachments')) {
                                            for (const released of readReleasedComposerStagedMediaHandles({
                                                composer: acceptedSnapshot.ref,
                                                previous: acceptedSnapshot.attachments,
                                                next: [],
                                            })) {
                                                releaseComposerStagedMedia(released.handle, released.claimant);
                                            }
                                        }
                                        if (composerPresentationMountedRef.current && cleared.textCleared) transient.clearTransientInputState();
                                        if (shouldSendReviewComments) clearSentReviewCommentDrafts();
                                        let clearedLegacyAttachments = false;
                                        if (hasAttachments) {
                                            const before = getAttachmentDraftsSnapshot();
                                            const remaining = attachmentDraftManager.removeSubmittedDrafts(submittedAttachmentDrafts);
                                            clearedLegacyAttachments = remaining.length !== before.length;
                                        }
                                        return clearedLegacyAttachments || cleared.textCleared || cleared.clearedFieldIds.length > 0;
                                    },
                                });
                            } finally { if (composerPresentationMountedRef.current) setIsComposerSending(false); }
                            return;
                        }

                        const outboundBase = shouldSendReviewComments
                            ? { kind: 'review_comments' as const }
                            : { kind: 'plain' as const };
                        const hasOutboundMessage = trimmedText.length > 0 || hasAttachments
                            || hasComposerAttachments || shouldSendReviewComments;
                        // One destination fact for both the attachment and the plain send path.
                        // Recomputing it per branch is how the attachment branch silently kept
                        // addressing the parent Session's Agent.
                        const executionRunRecipient =
                            participantRecipient?.kind === 'execution_run'
                                ? participantRecipient
                                : null;

                        const voiceComposerRouting =
                            outboundBase.kind === 'plain' && !participantRecipient && !hasComposerAttachments
                                ? resolveVoiceSessionComposerRouting({
                                    conversationSessionId: sessionId,
                                    sessionMetadata: ownerMetadata,
                                })
                                : null;

                        const armedContinuationTargetLabel = armedContinuationTarget?.label
                            ?? (armedRouteContinuation ? readArmedRouteContinuationLabel(armedRouteContinuation) : null)
                            ?? '';
                        const resolveSendDestination = (
                            route: SessionComposerSendRoute,
                        ): SessionComposerSendDestination => resolveSessionComposerSendDestination({
                            route,
                            armedContinuation: inSessionAgentPicker.armedContinuation,
                            armedRoute: armedRouteContinuation ? { turnActive: isRuntimeFreshActiveTurn, modelOnly: armedModelOnly } : null,
                            hasMessage: hasOutboundMessage,
                            armedContinuationLocalId: inSessionAgentPicker.armedContinuationLocalId,
                            machineId: typeof machineId === 'string' ? machineId : null,
                            pendingTransitionOutcome,
                        });
                        const outboundDestination = resolveSendDestination(
                            executionRunRecipient ? 'executionRun'
                                : voiceComposerRouting?.kind === 'adapter_text' ? 'voiceAdapter' : 'sessionAgent',
                        );
                        if (resetStart && (outboundDestination.kind !== 'sessionAgent'
                            || voiceComposerRouting?.kind === 'adapter_text')) {
                            Modal.alert(t('common.error'), t('usage.board.plans.resetStartFailed'));
                            return;
                        }

                        // A model choice that this page's copy of the Session doesn't show yet. A message that named the
                        // copy's model would switch the Session back to it.
                        const newerModelChoice = visibleLocalModelTransitionActionRequired?.status === 'armed'
                            && (outboundDestination.kind === 'sessionAgent' || outboundDestination.kind === 'armedRouteContinuation')
                            && (visibleLocalModelTransitionActionRequired.unanswered
                                || durableModelSelectionIntentUpdatedAt <= visibleLocalModelTransitionActionRequired.intentBaselineUpdatedAt)
                            ? visibleLocalModelTransitionActionRequired : null;
                        const unansweredModelRef = newerModelChoice?.unanswered ? newerModelChoice.requestedSelection : null;
                        const requestedMessageModel = newerModelChoice?.requestedSelection;
                        const messageModelRef = !requestedMessageModel
                            || isTeamCredentialProviderModelPickerValue(requestedMessageModel) || 'source' in requestedMessageModel
                            ? null : requestedMessageModel.providerConnectionId === null
                                ? { source: 'native' as const, agentTargetKey: requestedMessageModel.agentTargetKey, modelId: requestedMessageModel.modelId }
                                : { source: 'account_provider_connection' as const, ...requestedMessageModel };
                        const carriedModelRef = unansweredModelRef && messageModelRef;
                        const withNewerModelChoice = (meta: Record<string, unknown> | null | undefined) => {
                            if (!newerModelChoice) return meta;
                            if (carriedModelRef && modelChoiceRef.current) modelChoiceRef.current.carried = true;
                            return mergeMessageMetaOverrides(meta, messageModelRef
                                ? withSessionMessageModelSelectionV1(null, { v: 2, updatedAt: nowServerMs(), ref: messageModelRef })
                                : { [SESSION_MESSAGE_MODEL_SELECTION_V1_META_KEY]: null });
                        };

                        // Native permission feedback carries the guidance text. Send payloads that also
                        // contain attachments, context, or a staged permission change as messages.
                        if (redirectTargets && trimmedText.length > 0 && !hasAttachments && !hasComposerAttachments
                            && !shouldSendReviewComments && !submittedPermissionMode
                            && !hasBrowserContextComposerAttachments(browserContextStateForComposer)
                            && Object.keys(structuredInputMetaOverrides ?? {}).every(key => key === COMPOSER_SOURCE_REF_PRIVATE_META_FIELD_V1)) {
                            for (const target of redirectTargets) {
                                const answer = buildSessionPermissionChoiceActionAnswer(target.choice, trimmedText);
                                if (answer.nativeChoice?.feedback === undefined) continue;
                                nativeFeedback = { target, answer };
                                break;
                            }
                        }
                        // G4 busy-send honesty: when the payload can't steer the active turn, ask the
                        // user (apply & steer / steer without applying / queue / interrupt) before any
                        // composer state is touched. Explicit intents and the 'off' setting skip this, and so does a
                        // message to a Run, which this Session's turn never delivers.
                        const nonSteerablePlan: NonSteerableSendPlan = nativeFeedback || resetStart || executionRunRecipient || outboundDestination.kind === 'armedAgentContinuation'
                            || outboundDestination.kind === 'armedRouteContinuation'
                            ? { kind: 'proceed' as const }
                            : await resolveNonSteerableSendPlan({
                                // The busy-send prompt is decided at press time against the live row.
                                session: storage.getState().sessions[sessionId] ?? session,
                                agentId,
                                text: trimmedText,
                                configuredMode,
                                busySteerSendPolicy,
                                permissionModeApplyTiming,
                                nonSteerableSendPrompt,
                                forceImmediate: forceImmediateSend,
                                explicitPendingIntent: explicitSubmitMode === 'server_pending',
                                explicitMode: explicitSubmitMode,
                                structuredInputMetaOverrides: structuredInputMetaOverrides ?? null,
                                agentTargetKey: providerAgentTargetKey,
                                currentRunnerProcessIdentity,
                            });
                        if (!outboundAccountLifetime.isCurrent()) return;
                        if (nonSteerablePlan.kind === 'cancelled') {
                            return;
                        }
                        const nonSteerableExplicitMode = nonSteerablePlan.explicitMode;
                        const applyConfigAndSteer = nonSteerablePlan.applyConfigAndSteer === true;
                        const steerWithoutConfig = nonSteerablePlan.steerWithoutConfig === true;
                        const steerWithoutConfigMetaOverrides = nonSteerablePlan.steerWithoutConfigMetaOverrides ?? null;
                        // A Session-owned Execution Run is an ordinary target of canonical Session
                        // input admission, so files reach it through the parent Session's own
                        // encrypted media path with the same upload, meta and settlement owners as
                        // main input. The refusal below existed because the removed direct
                        // `execution.run.send` route had no attachment or metadata channel of its
                        // own. Agent-team recipients stay parent-runtime participant metadata rather
                        // than independent runtime targets and keep their existing refusal.
                        const participantAcceptsContext = participantRecipient?.kind === 'execution_run';

                        if (
                            participantRecipient
                            && (shouldSendReviewComments || hasAttachments)
                            && !participantAcceptsContext
                        ) {
                            Modal.alert(t('common.error'), t('session.participants.unsupportedAttachmentsOrReviewComments'));
                            return;
                        }

                        // A run target does not consume the parent Session's Agent, so parent
                        // liveness is not a precondition for it. Only a main-Session attachment
                        // send still needs a resumable or active Session.
                        if (!resetStart && hasAttachments && !executionRunRecipient && !isSessionActive && !isResumable) {
                            Modal.alert(t('common.error'), t('session.inactiveNotResumableNoticeTitle'));
                            return;
                        }

                        const presentRefusedArmedSend = (
                            refused: Extract<SessionComposerSendDestination, { kind: 'refused' }>,
                        ): ComposerSubmissionAdmissionOutcome => {
                            // A refusal is a rejection before any effect: the draft and
                            // the armed row both survive, and the ordinary send is the
                            // retry once the reader has resolved the conflict. It reaches
                            // the same composer banner as every other outcome instead of
                            // a modal the reader has to dismiss before they can act on it.
                            if (refused.reason !== 'unreconciledTransitionOutcome') {
                                setArmedContinuationOutcome({
                                    kind: 'refusal',
                                    scopeKey: sessionAccountScopeKey,
                                    message: refused.reason === 'conflictingDestination'
                                        ? t('session.agentContinuation.transition.conflictingDestination', {
                                            agent: armedContinuationTargetLabel,
                                        })
                                        : refused.reason === 'sourceNotIdle'
                                            // Applying an armed route restarts the running Agent.
                                            ? t('session.agentContinuation.transition.rejected.sourceNotIdle', {
                                                agent: currentAgentLabel,
                                            })
                                            : t('session.agentContinuation.transition.rejected.targetUnavailable', {
                                                agent: armedContinuationTargetLabel,
                                            }),
                                });
                            }
                            // `unreconciledTransitionOutcome` is the banner already on
                            // screen saying the previous outcome is unestablished.
                            // Overwriting it would replace a live fact with a
                            // restatement — but a refused send has to be visible, so a
                            // collapsed banner is re-expanded through the same collapse
                            // owner rather than given a second announcement channel.
                            if (
                                refused.reason === 'unreconciledTransitionOutcome'
                                && agentTransitionOutcomeBanner.collapsed
                            ) {
                                agentTransitionOutcomeBanner.toggle();
                            }
                            return { status: 'rejected' };
                        };
                        // Keep the route armed until the runner admits its first real input.
                        if (!hasOutboundMessage && armedRouteContinuation && !armedContinuationTarget) {
                            if (outboundDestination.kind === 'refused') presentRefusedArmedSend(outboundDestination);
                            return;
                        }

                        if (
                            outboundBase.kind === 'plain'
                            && trimmedText.length === 0
                            && !hasAttachments
                            && !hasComposerAttachments
                        ) {
                            return;
                        }

                        const mergeBrowserContextMetaForSend = (
                            metaOverrides?: Record<string, unknown>,
                            uploadedAttachments?: Parameters<typeof mergeBrowserContextMessageMetaOverrides>[0]['uploadedAttachments'],
                        ): Record<string, unknown> | undefined | null => {
                            const result = mergeBrowserContextMessageMetaOverrides({
                                state: browserContextStateForComposer,
                                uploadedAttachments,
                                metaOverrides: submittedPermissionMode
                                    ? { ...metaOverrides, permissionMode: submittedPermissionMode }
                                    : metaOverrides,
                            });
                            if (result.ok) {
                                return result.metaOverrides;
                            }
                            Modal.alert(t('common.error'), t('browserContext.composer.contextUnavailable'));
                            return null;
                        };
                        if (mergeBrowserContextMetaForSend() === null) {
                            return;
                        }

                        const awaitedModelChoice = unansweredModelRef && !carriedModelRef && !nativeFeedback ? modelChoiceRef.current : null;
                        let homeKeepsMessage = false;
                        const ensureReadyForComposerSend = async () => {
                            if (awaitedModelChoice) {
                                if (!redirectTargets && trimmedText) showSentMessage(sentMessage, { text: trimmedText });
                                setModelChoiceHoldsSend(true);
                                const taken = await awaitedModelChoice.taken;
                                if (composerPresentationMountedRef.current) setModelChoiceHoldsSend(false);
                                if (!taken || !outboundAccountLifetime.isCurrent()) return false;
                            }
                            if (isEmbedWindowContext() && outboundDestination.kind === 'sessionAgent' && !isSessionActive && resumeEligibility === 'unknown') {
                                // The owner's computer starts an encrypted chat from the waiting message, so a visitor's message goes straight to Home's queue.
                                homeKeepsMessage = session.encryptionMode !== 'plain';
                                if (!homeKeepsMessage) {
                                    const resumed = await handleResumeSession({ onWaitsForPerson: () => { homeKeepsMessage = true; } });
                                    if (!resumed && !homeKeepsMessage) return false;
                                }
                            }
                            return await externalSessionTakeover.ensureReadyForSend({
                                signal: sessionViewCaller.signal,
                                readPresentation: () => readExternalSessionOperationPresentationFromMetadata(readLatestSessionForSubmit().metadata),
                            });
                        };

                        const submittedComposerText = composerTextBeforeSend;
                        const sendSnapshot = { sessionId, text: submittedComposerText };
                        let semanticDraftSnapshotAfterHandoffClear: ComposerSemanticDraftCurrentnessSnapshot | null = null;
                        let semanticDraftFieldsClearedAtHandoff: readonly SessionDraftValueFieldId[] = [];
                        const transientInputStateHandoff = captureComposerTransientInputStateForOutboundHandoff({
                            captureTransientInputState: inputComposerPersistence.captureTransientInputState,
                            clearTransientInputState: inputComposerPersistence.clearTransientInputState,
                            restoreTransientInputState: inputComposerPersistence.restoreTransientInputState,
                        });
                        let didClearAtOutboundHandoff = false;
                        let didClearTextAtOutboundHandoff = false;
                        let outboundHandoffLocalId: string | null = null;
                        let didRecordOutboundAccepted = false;
                        const recordOutboundAccepted = (localId = outboundHandoffLocalId) => {
                            if (localId) submissionResult = { ok: true, result: { status: 'accepted', localId } };
                            if (didRecordOutboundAccepted) return;
                            didRecordOutboundAccepted = true;
                            redirectDelivered = Boolean(redirectTargets);
                            if (currentPermissionRedirectFailure) setPermissionRedirectFailure(null);
                            trackMessageSent();
                            requestMountedTranscriptFollow();
                        };
                        // The draft's retained Send identity (the one `submitSessionDraft` already uses): a resend of the
                        // same draft rejoins its input instead of creating a second one when an acknowledgement was lost.
                        const directSendAttempt = executionRunRecipient || hasAttachments || resetStart
                            || outboundDestination.kind === 'armedAgentContinuation' ? null : getOrCreateSessionMessagingDraftMutationAttempt({
                                scope: outboundAccountLifetime.scope, sessionId,
                                currentness: semanticDraftSnapshot.repositoryCurrentness, intent: { kind: 'send', target: sessionId },
                            });
                        const sentMessage: SentMessageAddress = {
                            lifetime: acceptedOutboundAccountLifetime, sessionId,
                            localId: outboundDestination.kind === 'armedAgentContinuation' ? outboundDestination.localId
                                : directSendAttempt?.localId ?? randomUUID(),
                            ...(executionRunRecipient ? { recipient: executionRunRecipient } : {}),
                        };
                        let submissionStarted = false;
                        const clearAfterOutboundHandoff = () => {
                            if (!acceptedOutboundAccountLifetime.isCurrent()) return false;
                            // Composer admission ends at the durable outbound handoff. Runtime
                            // wake and provider delivery continue through their canonical session/Pending
                            // projections and must not keep the submit button in a local sending state.
                            if (composerPresentationMountedRef.current) setIsComposerSending(false);
                            settleSentMessageRow(sentMessage, true);
                            const clearResult = clearSubmittedDraft();
                            semanticDraftFieldsClearedAtHandoff = clearResult.clearedFieldIds;
                            didClearTextAtOutboundHandoff = clearResult.textCleared;
                            if (composerPresentationMountedRef.current && clearResult.textCleared) {
                                transientInputStateHandoff.clearTransientInputState();
                            }
                            const didClear = clearResult.textCleared
                                || clearResult.clearedFieldIds.length > 0;
                            if (composerPresentationMountedRef.current && didClear) {
                                semanticDraftSnapshotAfterHandoffClear = captureComposerSemanticDraftCurrentnessSnapshot();
                            }
                            didClearAtOutboundHandoff = didClearAtOutboundHandoff || didClear;
                            return didClear;
                        };
                        const admitResetStart = async (
                            outbound: Readonly<{ text: string; displayText?: string; metaOverrides?: Record<string, unknown>; localId?: string }>,
                            onAccepted: () => void,
                        ): Promise<ComposerSubmissionAdmissionOutcome> => {
                            if (!resetStart || !outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted) {
                                return { status: 'rejected' };
                            }
                            const cancellation = new AbortController();
                            // An issued reset-start can settle after this view closes. The
                            // Account owns the receipt and the captured draft it may clear.
                            const retirement = acceptedOutboundAccountLifetime.onRetire(() => cancellation.abort());
                            try {
                                submissionStarted = true;
                                const prepared = await sync.preparePendingResetStartInput(sessionId, outbound.text,
                                    outbound.displayText, outbound.metaOverrides, {
                                        serverId: sessionRouteServerId, accountLifetime: outboundAccountLifetime,
                                        localId: outbound.localId,
                                        allowedModels: embedded?.allowedModels ?? null,
                                        allowedPermissionModes: embedded?.permissionModePicker ?? null,
                                    });
                                if (!outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted
                                    || cancellation.signal.aborted) return { status: 'rejected' };
                                const result = await createFrontDoorActionExecute(actionExecutor)('session.pending.resetStart.set', {
                                    sessionId, localId: prepared.localId, reset: resetStart,
                                    initialInput: prepared.initialInput, serverId: sessionRouteServerId,
                                }, {
                                    surface: 'ui', defaultSessionId: sessionId, serverId: sessionRouteServerId,
                                    expectedAccountId: outboundAccountLifetime.scope.accountId, signal: cancellation.signal,
                                });
                                const applied = result.ok ? PendingResetStartSetResultV1Schema.safeParse(result.result) : null;
                                if (applied?.success && applied.data.requestedAction.kind === 'reset_start'
                                    && sameStrictJsonValue(applied.data.requestedAction.reset, resetStart)) {
                                    if (!acceptedOutboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                    outboundHandoffLocalId = prepared.localId;
                                    onAccepted();
                                    recordOutboundAccepted();
                                    return { status: 'accepted' };
                                }
                                if (!outboundAccountLifetime.isCurrent() || composerPluginActionScopeSignal.aborted
                                    || cancellation.signal.aborted) return { status: 'rejected' };
                                if (result.ok && ActionApprovalRequestCreatedResultSchema.safeParse(result.result).success) {
                                    Modal.alert(t('usage.board.plans.resetStartTitle'), t('usage.board.plans.waitingApproval'));
                                    return { status: 'rejected' };
                                }
                                Modal.alert(t('common.error'), result.ok ? t('usage.board.plans.resetStartFailed') : usageResetStartFailureMessage(result));
                                return { status: 'rejected' };
                            } catch (error) {
                                if (outboundAccountLifetime.isCurrent() && !composerPluginActionScopeSignal.aborted
                                    && !cancellation.signal.aborted) {
                                    Modal.alert(t('common.error'), error instanceof Error ? error.message : t('usage.board.plans.resetStartFailed'));
                                }
                                return { status: 'rejected' };
                            } finally {
                                retirement.dispose();
                            }
                        };
                        const startSessionComposerAdmission = (
                            admit: (
                                snapshot: ComposerSubmissionSnapshot,
                                handoff: ComposerSubmissionAdmissionHandoff,
                            ) => Promise<ComposerSubmissionAdmissionOutcome>,
                        ) => {
                            const directHandoff: ComposerSubmissionAdmissionHandoff = {
                                accept: clearAfterOutboundHandoff,
                            };
                            if (!shouldUseComposerSubmissionCoordinator) {
                                return admit(composerSubmissionSnapshot, directHandoff);
                            }
                            return submitComposerSnapshot({
                                snapshot: sourceComposerSubmissionSnapshot,
                                attachmentDraftIds: submittedAttachmentDrafts.map(draft => draft.id),
                                signal: composerPluginActionScopeSignal,
                                route: {
                                    kind: 'session',
                                    ref: { kind: 'session', sessionId },
                                    readCurrentExecutionTarget: () => (
                                        composerPluginActionScopeSignal.aborted
                                            ? null
                                            : { serverId: sessionRouteServerId, machineId }
                                    ),
                                    admit,
                                },
                                submitted: {
                                    hold: () => {
                                        if (existingSessionComposerOwner.holdSubmitted(semanticDraftSnapshot.composerCurrentness, sentMessage.localId)
                                            && composerPresentationMountedRef.current) setComposerDocumentRenderEpoch((current) => current + 1);
                                    },
                                    restore: (errorCode) => returnUnarrivedSend({
                                        message: sentMessage, started: submissionStarted, errorCode,
                                        clear: clearSubmittedDraft,
                                        restore: () => {
                                            if (existingSessionComposerOwner.restoreSubmitted(semanticDraftSnapshot.composerCurrentness)
                                                && composerPresentationMountedRef.current) setComposerDocumentRenderEpoch((current) => current + 1);
                                        },
                                    }),
                                },
                                clearAcceptedSnapshot: (acceptedSnapshot) => {
                                    if (
                                        acceptedSnapshot.ref.kind !== 'session'
                                        || acceptedSnapshot.ref.sessionId !== sessionId
                                        || acceptedSnapshot.revision !== sourceComposerSubmissionSnapshot.revision
                                        || acceptedSnapshot.text !== sourceComposerSubmissionSnapshot.text
                                        || !sameStrictJsonValue(acceptedSnapshot.references, sourceComposerSubmissionSnapshot.references)
                                        || !sameComposerAttachmentViews(acceptedSnapshot.attachments, sourceComposerSubmissionSnapshot.attachments)
                                    ) {
                                        return false;
                                    }
                                    return clearAfterOutboundHandoff();
                                },
                            });
                        };
                        const presentBlockedSessionComposerSubmission = (
                            result: ComposerSubmissionAdmissionOutcome | ComposerSubmissionResult,
                        ): void => {
                            if (!redirectTargets && result.status === 'rejected' && result.reason?.errorCode) {
                                submissionResult = { ok: false, errorCode: result.reason.errorCode,
                                    error: result.reason.errorMessage ?? result.reason.errorCode };
                            }
                            if (
                                !redirectTargets && result.status === 'blocked'
                                && (result.reason === 'attachmentUnavailable' || result.reason === 'mediaContentUnavailable')
                            ) {
                                Modal.alert(t('common.error'), t('common.unavailable'));
                            }
                        };
                        const restoreAttachmentDraftsFromSnapshot = (drafts: readonly AttachmentDraft[]) => {
                            attachmentDraftManager.replaceDrafts(drafts);
                        };
                        const restoreAfterFailedOutboundHandoff = (attachmentDraftsForRestore?: readonly AttachmentDraft[]) => {
                            const didRestore = restoreComposerAfterFailedOutboundHandoff({
                                snapshot: sendSnapshot,
                                wasClearedAtHandoff: didClearAtOutboundHandoff,
                                isCanonicalOutboundHandoffPresent: () => hasCanonicalOutboundHandoffForLocalId(
                                    sessionId,
                                    outboundHandoffLocalId,
                                ),
                                restoreDraftForSessionIfCurrentValueMatches,
                                restoreDraftText: didClearTextAtOutboundHandoff,
                                restoreTransientInputState: transientInputStateHandoff.restoreTransientInputState,
                                restoreSemanticDraftValuesMatchingClearedSnapshot: () => {
                                    if (!semanticDraftSnapshotAfterHandoffClear) return false;
                                    return restoreSemanticDraftValuesFromSnapshot({
                                        snapshot: semanticDraftSnapshot,
                                        clearedSnapshot: semanticDraftSnapshotAfterHandoffClear,
                                        clearedFieldIds: semanticDraftFieldsClearedAtHandoff,
                                    }).length > 0;
                                },
                            });
                            if (didRestore && attachmentDraftsForRestore) {
                                restoreAttachmentDraftsFromSnapshot(attachmentDraftsForRestore);
                            }
                            return didRestore;
                        };
                        const acceptCanonicalOutboundHandoff = (
                            localId: string | null | undefined,
                            onAdmitted: () => void,
                        ) => {
                            if (!outboundAccountLifetime.isCurrent()
                                || !hasCanonicalOutboundHandoffForLocalId(sessionId, localId ?? null)) {
                                return false;
                            }
                            outboundHandoffLocalId = localId ?? null;
                            onAdmitted();
                            recordOutboundAccepted();
                            return true;
                        };
                        const clearReviewDraftsAfterSubmit = (result: Awaited<ReturnType<typeof submitAppSessionComposerMessage>>, localId: string | undefined) => {
                            // Custody belongs to the Account's accepted submission, even when the phone Ask host
                            // has hidden/frozen its composer before the receipt arrives. Unaccepted drafts stay put.
                            if (shouldSendReviewComments && (result.persistence !== 'none'
                                || hasCanonicalOutboundHandoffForLocalId(sessionId, localId ?? null))) {
                                clearSentReviewCommentDrafts();
                            }
                        };

                        // Destination selection for a true send (section 3.3).
                        //
                        // An ordinary send reaches `submitSessionUserMessage`, the
                        // canonical message owner, and the Session keeps the Agent it
                        // has. When the in-session picker armed another Agent, the very
                        // same submission goes through `session.agentTransition`
                        // instead, which stops the source runtime, commits the target,
                        // and admits this exact localId through that same message owner
                        // on the far side of the cutover. They are alternatives: an
                        // armed send must never quietly reach the current Agent, which
                        // is precisely the failure this decision exists to remove.
                        //
                        // The decision itself lives in
                        // `resolveSessionComposerSendDestination` rather than inline
                        // here, because inline is exactly where it was missing for the
                        // whole program with no test able to see it. This screen keeps
                        // only the routing facts each existing resolver already owns.
                        //
                        // The armed value is produced only behind the
                        // `sessions.agentSwitching` gate, so this inherits that decision
                        // rather than re-deriving it.
                        const dispatchArmedContinuation = async (
                            destination: Extract<
                                SessionComposerSendDestination,
                                { kind: 'armedAgentContinuation' }
                            >,
                            outboundForTransition: Readonly<{
                                text: string;
                                displayText?: string;
                                metaOverrides?: Record<string, unknown>;
                            }>,
                            onAdmitted: () => void,
                        ): Promise<ComposerSubmissionAdmissionOutcome> => {
                            if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                            const transitionSubmission = {
                                machineId: destination.machineId,
                                serverId: sessionRouteServerId,
                                sessionId,
                                localId: destination.localId,
                                intent: destination.intent,
                                input: {
                                    text: outboundForTransition.text,
                                    ...(outboundForTransition.displayText !== undefined
                                        ? { displayText: outboundForTransition.displayText }
                                        : {}),
                                    meta: {
                                        ...outboundForTransition.metaOverrides,
                                        permissionMode: parsePermissionIntentAlias(submittedPermissionMode ?? permissionMode) ?? 'default',
                                    },
                                },
                                sourceAgentLabel: currentAgentLabel,
                                targetAgentLabel: armedContinuationTargetLabel,
                            };
                            // The arm owns this input before the RPC is allowed to
                            // leave the process. A remount can therefore retry the
                            // same logical transition under its original localId,
                            // and compare-clear only these exact composer values if
                            // canonical custody appears later.
                            const existingSubmission = inSessionAgentPicker.armedContinuationSubmission;
                            const transitionInput = existingSubmission?.localId === destination.localId
                                ? existingSubmission.input
                                : buildArmedAgentContinuationTransitionInput(transitionSubmission);
                            // A retry uses the retained input, not newly authored
                            // composer values. Preparation must precede first custody.
                            const submissionForDispatch = existingSubmission?.localId === destination.localId
                                ? {
                                    ...transitionSubmission,
                                    input: {
                                        text: existingSubmission.input.text,
                                        meta: existingSubmission.input.meta,
                                    },
                                }
                                : transitionSubmission;
                            const prepared = await prepareArmedAgentContinuation(submissionForDispatch, readSessionOwnerMetadataView(storage.getState().sessions[sessionId]), { signal: callerSignal });
                            if (!outboundAccountLifetime.isCurrent() || callerSignal.aborted) return { status: 'rejected' };
                            if (prepared.status === 'refused') {
                                setArmedContinuationOutcome({
                                    kind: 'refusal',
                                    scopeKey: sessionAccountScopeKey,
                                    message: prepared.notice.message,
                                });
                                return { status: 'rejected' };
                            }
                            // A matching localId is not content protection: the
                            // server may reconcile it onto a later payload. A
                            // retry therefore dispatches the first exact nested
                            // input rather than an edited composer projection.
                            if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                            const issuedSubmission = existingSubmission?.localId === destination.localId
                                ? existingSubmission
                                : {
                                    localId: destination.localId,
                                    input: transitionInput,
                                    currentness: {
                                        text: submittedComposerText,
                                        mentions: semanticDraftSnapshot.values['structuredInput.mentions'] ?? [],
                                        composerAttachments: semanticDraftSnapshot.values['structuredInput.composerAttachments'] ?? [],
                                        attachmentDraftIds: hasAttachments
                                            ? submittedAttachmentDrafts.map((draft) => draft.id)
                                            : [],
                                        nextPromptPermissionModeMutationId: semanticDraftSnapshot.repositoryCurrentness
                                            .mutationIds['extensions.happier.nextPromptPermissionModeV1'],
                                    },
                                };
                            const { disposition, result } = await continueSessionWithArmedAgent(prepared, {
                                signal: callerSignal,
                                isCurrent: () => outboundAccountLifetime.isCurrent(),
                                onBeforeTransitionDispatch: () => {
                                    liveArmedContinuationLocalIdRef.current = issuedSubmission.localId;
                                    submissionStarted = inSessionAgentPicker.recordArmedContinuationSubmission(issuedSubmission);
                                    return submissionStarted;
                                },
                            }).finally(() => { liveArmedContinuationLocalIdRef.current = null; });
                            if (!outboundAccountLifetime.isCurrent() || callerSignal.aborted) return { status: 'rejected' };
                            if (result === null) {
                                if (disposition.notice) setArmedContinuationOutcome({
                                    kind: 'refusal', scopeKey: sessionAccountScopeKey, message: disposition.notice.message,
                                });
                                return { status: 'rejected' };
                            }
                            if (result.type === 'partially_applied' && result.applied === 'current_view_committed' && result.errorDetail) {
                                presentResumeFailureRecovery(resolveResumeFailurePresentation({ errorDetail: result.errorDetail },
                                    t('session.resumeFailed')), false, undefined, transitionSubmission.targetAgentLabel);
                            }
                            // The armed row is dropped only once it stops being a
                            // truthful promise about the next message.
                            // Where canonical admission also clears the draft, keep
                            // the nested snapshot through the next effect so the one
                            // compare-clear owner can consume it before the arm goes.
                            if (result.type === 'rejected') {
                                inSessionAgentPicker.clearArmedContinuationSubmissionIfCurrent(issuedSubmission, disposition.arm);
                            } else if (disposition.arm === 'clear' && disposition.draft !== 'clear') {
                                inSessionAgentPicker.clearArmedContinuation();
                            }
                            // The outcome itself is recorded, not its rendering: the
                            // banner re-derives what to say (and what is safe to offer)
                            // through the disposition owner as canonical facts arrive.
                            setArmedContinuationOutcome({
                                kind: 'outcome',
                                sessionId,
                                scopeKey: sessionAccountScopeKey,
                                result,
                                intent: destination.intent,
                                localId: destination.localId,
                                reconciled: false,
                            });
                            // Only canonical admission of this exact localId clears
                            // the draft. Every other outcome leaves the composer as
                            // the reader left it and has already said why.
                            if (disposition.draft !== 'clear') return { status: 'rejected' };
                            outboundHandoffLocalId = destination.localId;
                            onAdmitted();
                            return { status: 'accepted' };
                        };

                        if (hasAttachments) {
                            const admit = async (
                                submittedSnapshot: ComposerSubmissionSnapshot,
                                handoff: ComposerSubmissionAdmissionHandoff,
                            ): Promise<ComposerSubmissionAdmissionOutcome> => {
                                if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                setIsComposerSending(true);
                                const admissionStructuredInputMetaOverrides = shouldUseComposerSubmissionCoordinator
                                    ? buildDetachedComposerSubmissionMetaOverrides(submittedSnapshot)
                                    : structuredInputMetaOverrides;
                                const submittedAttachmentDraftIds = new Set(submittedAttachmentDrafts.map((draft) => draft.id));
                                const readSubmittedAttachmentDraftsFromCurrent = () => {
                                    const currentDraftsById = new Map(getAttachmentDraftsSnapshot().map((draft) => [draft.id, draft]));
                                    return submittedAttachmentDrafts.map((draft) => currentDraftsById.get(draft.id) ?? draft);
                                };
                                const canRestoreFailedAttachmentHandoffSnapshot = () => {
                                    const currentDrafts = getAttachmentDraftsSnapshot();
                                    return currentDrafts.length === 0
                                        || currentDrafts.every((draft) => submittedAttachmentDraftIds.has(draft.id));
                                };
                                let attachmentDraftsForRestore: readonly AttachmentDraft[] = readSubmittedAttachmentDraftsFromCurrent();
                                let uploaded: readonly IssuedUploadedAttachment[] | undefined;
                                let didObserveHomeHandoff = false;
                                let stopObservingHomeHandoff: (() => void) | undefined;
                                const recoverAttachmentDraftsAfterRejection = (failure: unknown) => {
                                    if (!uploaded) return;
                                    const recover = recoverRejectedAttachmentDrafts(failure, submittedAttachmentDrafts, uploaded);
                                    if (!recover) return;
                                    attachmentDraftsForRestore = recover(attachmentDraftsForRestore);
                                    const current = getAttachmentDraftsSnapshot();
                                    const recovered = recover(current);
                                    if (recovered !== current) attachmentDraftManager.replaceDrafts(recovered);
                                };
                                try {
                                    const readyForSend = resetStart ? true : await ensureReadyForComposerSend();
                                    if (!readyForSend || !outboundAccountLifetime.isCurrent()) {
                                        return { status: 'rejected' };
                                    }
                                    setIsUploadingAttachments(true);
                                    if (!redirectTargets && !resetStart && trimmedText) showSentMessage(sentMessage, { text: trimmedText });

                                    // The destination is decided before anything can
                                    // start an Agent. Resuming an inactive Session
                                    // starts the SOURCE Agent — the one the reader
                                    // chose to leave — and that is not undoable: it
                                    // spends provider work, can consume queued input,
                                    // and can make the transition fail non-idle. So the
                                    // one decision owner is consulted first and the
                                    // resume is a consequence of it, not a step that
                                    // runs before it and has to be lived with.
                                    const attachmentSendDestination = resolveSendDestination(
                                        executionRunRecipient ? 'executionRun' : 'sessionAgent',
                                    );
                                    if (attachmentSendDestination.kind === 'refused') {
                                        return presentRefusedArmedSend(attachmentSendDestination);
                                    }
                                    if (!resetStart && attachmentSendDestination.kind === 'sessionAgent'
                                        && !isSessionActive && isResumable && resumeEligibility !== 'unknown') {
                                        const resumed = await handleResumeSession();
                                        // Resume already said why it can't start; the text and file stay.
                                        if (!resumed || !outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                    }

                                    const sendUpload = attachmentDraftManager.beginSendUpload(composerPluginActionScopeSignal);
                                    const attachmentUpload = await uploadAttachmentDraftsToSession({
                                        sessionId,
                                        sessionTarget: { ...outboundAccountLifetime.scope, sessionId },
                                        signal: sendUpload.signal,
                                        drafts: submittedAttachmentDrafts,
                                        messageLocalId: attachmentSendDestination.kind === 'armedAgentContinuation'
                                            ? attachmentSendDestination.localId : sentMessage.localId,
                                        config: attachmentsUploadConfig,
                                        applyDraftPatch: (id, patch) => {
                                            const submitted = submittedAttachmentDrafts.find((draft) => draft.id === id);
                                            if (submitted) applyAttachmentDraftPatch(id, patch, submitted.source);
                                        },
                                    }).finally(sendUpload.finish);
                                    uploaded = attachmentUpload.uploaded;
                                    if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                    // Input admission consumes issued handles. The daemon alone
                                    // resolves them into transcript attachment descriptions.
                                    const attachmentsMetaOverrides = buildSessionAttachmentIngressMeta(uploaded);

                                    const outbound = shouldSendReviewComments
                                        ? buildReviewCommentsOutboundMessage({
                                            sessionId,
                                            drafts: await resolveReviewCommentDraftAnchorsForPrompt({
                                                drafts: includedReviewCommentDrafts,
                                                reviewScope,
                                                signal: callerSignal,
                                            }),
                                            additionalMessage,
                                            metaOverrides: attachmentsMetaOverrides,
                                        })
                                        : {
                                            text: trimmedText,
                                            displayText: undefined,
                                            metaOverrides: attachmentsMetaOverrides,
                                        };
                                    // The run destination travels as the canonical `recipient` on
                                    // Session input admission, not as authored `happier` metadata:
                                    // this envelope already carries `attachments.v1`, and the
                                    // recipient's own envelope occupies the same single slot. The
                                    // durable target is the one routing fact, exactly as the
                                    // settlement owner derives sidechain provenance from it.
                                    const outboundMetaOverrides = mergeMessageMetaOverrides(
                                        outbound.metaOverrides,
                                        withNewerModelChoice(admissionStructuredInputMetaOverrides),
                                    );
                                    const outboundMetaOverridesWithBrowserContext = mergeBrowserContextMetaForSend(outboundMetaOverrides, uploaded);
                                    if (outboundMetaOverridesWithBrowserContext === null) {
                                        return { status: 'rejected' };
                                    }

                                    attachmentDraftsForRestore = readSubmittedAttachmentDraftsFromCurrent();
                                    let didClearForAttachmentHandoff = false;
                                    const clearAttachmentsAfterProjectionHandoff = () => {
                                        if (!acceptedOutboundAccountLifetime.isCurrent()) return;
                                        if (didClearForAttachmentHandoff) return;
                                        didClearForAttachmentHandoff = true;
                                        attachmentDraftManager.removeSubmittedDrafts(submittedAttachmentDrafts);
                                        handoff.accept();
                                    };
                                    if (attachmentSendDestination.kind === 'armedAgentContinuation') {
                                        return await dispatchArmedContinuation(
                                            attachmentSendDestination,
                                            {
                                                text: outbound.text,
                                                ...(outbound.displayText !== undefined
                                                    ? { displayText: outbound.displayText }
                                                    : {}),
                                                ...(outboundMetaOverridesWithBrowserContext
                                                    ? { metaOverrides: outboundMetaOverridesWithBrowserContext }
                                                    : {}),
                                            },
                                            () => {
                                                clearAttachmentsAfterProjectionHandoff();
                                                if (shouldSendReviewComments) {
                                                    clearSentReviewCommentDrafts();
                                                }
                                                recordOutboundAccepted();
                                            },
                                        );
                                    }
                                    if (resetStart) {
                                        return await admitResetStart({ ...outbound, metaOverrides: outboundMetaOverridesWithBrowserContext,
                                            localId: attachmentUpload.messageLocalId }, () => {
                                            clearAttachmentsAfterProjectionHandoff();
                                            if (shouldSendReviewComments) clearSentReviewCommentDrafts();
                                        });
                                    }
                                    const callerSurface = shouldSendReviewComments
                                        ? 'session_attachment_review_comment_composer' as const
                                        : 'session_attachment_composer' as const;
                                    if (redirectTargets && !await declineRedirectTargets()) return { status: 'rejected' };
                                    submissionStarted = true;
                                    const sessionForSubmit = readLatestSessionForSubmit();
                                    stopObservingHomeHandoff = observeSentMessageAtHome(sentMessage, () => {
                                        didObserveHomeHandoff = true;
                                        outboundHandoffLocalId = sentMessage.localId;
                                        clearAttachmentsAfterProjectionHandoff();
                                        if (composerPresentationMountedRef.current) setIsUploadingAttachments(false);
                                        if (shouldSendReviewComments) clearSentReviewCommentDrafts();
                                        recordOutboundAccepted();
                                    });
                                    const result = await submitAppSessionComposerMessage(sessionSubmitPort, {
                                        ...(redirectActionContext ? { actionContext: { surface: 'ui', ...redirectActionContext } } : {}),
                                        sessionId,
                                        localId: attachmentUpload.messageLocalId,
                                        session: sessionForSubmit,
                                        ...(homeKeepsMessage ? { homeKeepsMessage: true as const } : {}),
                                        // Omitting the recipient keeps the main Session's exact fast
                                        // path; an attached run is the same canonical admission with
                                        // one extra destination fact.
                                        ...(executionRunRecipient
                                            ? {
                                                recipient: executionRunRecipient,
                                                requestedAction: recipientState.executionRunRequestedAction,
                                            }
                                            : {}),
                                        // A model-restricted arm sends on the first allowed model when the Session is on
                                        // Automatic or a refused model (plan 04 §4.6); the outgoing record owns that choice.
                                        allowedModels: embedded?.allowedModels ?? null,
                                        allowedPermissionModes: embedded?.permissionModePicker ?? null,
                                        inheritSessionExecutionOptions: embedded?.inheritSessionExecutionOptions,
                                        text: outbound.text,
                                        displayText: outbound.displayText,
                                        metaOverrides: steerWithoutConfigMetaOverrides
                                            ? { ...outboundMetaOverridesWithBrowserContext, ...steerWithoutConfigMetaOverrides }
                                            : outboundMetaOverridesWithBrowserContext,
                                        configuredMode,
                                        busySteerSendPolicy,
                                        sessionInactiveResumePolicy,
                                        agentTargetKey: providerAgentTargetKey,
                                        currentRunnerProcessIdentity,
                                        nonSteerableSendPrompt,
                                        permissionModeApplyTiming,
                                        ...(applyConfigAndSteer ? { applyConfigAndSteer: true } : {}),
                                        ...(steerWithoutConfig ? { steerWithoutConfig: true } : {}),
                                        explicitMode: nonSteerableExplicitMode ?? explicitSubmitMode,
                                        forceImmediate: forceImmediateSend,
                                        profileId: liveComposerState.profileId ?? null,
                                        resumeCapabilityOptions: {
                                            ...resumeCapabilityOptions,
                                            accountSettings: storage.getState().settings,
                                        },
                                        resumeTargetOverride: reachableMachineTarget
                                            ? {
                                                machineId: reachableMachineTarget.machineId,
                                                directory: reachableMachineTarget.basePath,
                                            }
                                            : null,
                                        permissionOverride: getPermissionModeOverrideForSpawn(sessionForSubmit),
                                        serverId: sessionRouteServerId,
                                        accountLifetime: acceptedOutboundAccountLifetime,
                                        requestRemoteControlAfterPendingEnqueue: shouldRequestRemoteControlAfterPendingEnqueue(sessionForSubmit, cliAuthState),
                                        callerSurface,
                                        onOutboundHandoff: (handoff) => {
                                            outboundHandoffLocalId = handoff.localId ?? outboundHandoffLocalId;
                                            clearAttachmentsAfterProjectionHandoff();
                                            if (handoff.persistence === 'pending') {
                                                recordOutboundAccepted();
                                            }
                                        },
                                    });
                                    if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                    // A lost confirmation names no message; the composer still knows which one it sent.
                                    const submittedLocalId = result.localId ?? attachmentUpload.messageLocalId;
                                    clearReviewDraftsAfterSubmit(result, submittedLocalId);
                                    if (!composerPresentationMountedRef.current) return { status: 'rejected' };
                                    if (result.type === 'wake_failed') presentSubmitWakeFailure(result);
                                    if (result.type === 'send_failed' || result.type === 'rejected') {
                                        // An unavailable ACK does not revoke custody already
                                        // published by canonical Pending or the transcript.
                                        if (didObserveHomeHandoff
                                            || acceptCanonicalOutboundHandoff(submittedLocalId, clearAttachmentsAfterProjectionHandoff)) {
                                            if (!isActionOutcomeUnknownErrorCodeV1(result.errorCode) && !isEmbedWindowContext()) alertComposerActionResultFailure(result);
                                            return { status: 'accepted' };
                                        }
                                        if (result.persistence === 'none') {
                                            recoverAttachmentDraftsAfterRejection(result);
                                            if (canRestoreFailedAttachmentHandoffSnapshot()) {
                                                restoreAfterFailedOutboundHandoff(attachmentDraftsForRestore);
                                            }
                                        }
                                        presentDeliveryRefusal(result);
                                        return {
                                            status: 'rejected',
                                            reason: {
                                                type: result.type,
                                                ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
                                                ...(result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
                                                callerSurface,
                                                destination: attachmentSendDestination.kind,
                                            },
                                        };
                                    }
                                    clearAttachmentsAfterProjectionHandoff();
                                    recordOutboundAccepted(result.localId ?? undefined);
                                    return { status: 'accepted' };
                                } catch (e) {
                                    if (didObserveHomeHandoff) {
                                        if (!(e instanceof AttachmentUploadCancelled)) {
                                            presentSessionActionOutcome(e, outboundAccountLifetime, undefined, readRefusedSessionMachine());
                                        }
                                        return { status: 'accepted' };
                                    }
                                    if (e instanceof AttachmentUploadCancelled) return { status: 'rejected' };
                                    if (outboundAccountLifetime.isCurrent()
                                        && !hasCanonicalOutboundHandoffForLocalId(sessionId, outboundHandoffLocalId)) {
                                        recoverAttachmentDraftsAfterRejection(e);
                                    }
                                    if (canRestoreFailedAttachmentHandoffSnapshot()) {
                                        restoreAfterFailedOutboundHandoff(attachmentDraftsForRestore);
                                    }
                                    if (redirectTargets) throw e;
                                    presentSessionActionOutcome(e, outboundAccountLifetime, undefined, readRefusedSessionMachine());
                                    const code = readRpcErrorCode(e);
                                    if (code) submissionResult = { ok: false, errorCode: code, error: code };
                                    return { status: 'rejected' };
                                } finally {
                                    stopObservingHomeHandoff?.();
                                    if (!didObserveHomeHandoff) {
                                        setIsUploadingAttachments(false);
                                        setIsComposerSending(false);
                                    }
                                }
                            };
                            const sessionAdmissionResult = await startSessionComposerAdmission(admit);
                            presentBlockedSessionComposerSubmission(sessionAdmissionResult);
                            return;
                        }

                        const admit = async (
                            submittedSnapshot: ComposerSubmissionSnapshot,
                            admissionHandoff: ComposerSubmissionAdmissionHandoff,
                        ): Promise<ComposerSubmissionAdmissionOutcome> => {
                            if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                            // The admission reservation is already held. Painting the sending state can yield to dispatch.
                            React.startTransition(() => setIsComposerSending(true));
                            const admissionStructuredInputMetaOverrides = shouldUseComposerSubmissionCoordinator
                                ? buildDetachedComposerSubmissionMetaOverrides(submittedSnapshot)
                                : structuredInputMetaOverrides;
                            try {
                                let outbound: {
                                    text: string;
                                    displayText?: string;
                                    metaOverrides?: Record<string, unknown>;
                                } | null = shouldSendReviewComments
                                    ? { ...buildReviewCommentsOutboundMessage({
                                        sessionId,
                                        drafts: await resolveReviewCommentDraftAnchorsForPrompt({
                                            drafts: includedReviewCommentDrafts,
                                            reviewScope,
                                            signal: callerSignal,
                                        }),
                                        additionalMessage,
                                    }) }
                                    : (trimmedText.length > 0 || hasComposerAttachments
                                        ? { text: trimmedText, displayText: undefined, metaOverrides: undefined }
                                        : null);

                                if (!outbound) return { status: 'rejected' };

                                const readyForSend = resetStart ? true : await ensureReadyForComposerSend();
                                if (!readyForSend || !outboundAccountLifetime.isCurrent()) {
                                    return { status: 'rejected' };
                                }

                                if (voiceComposerRouting?.kind === 'adapter_text') {
                                    // An armed switch is a promise about where the next
                                    // message goes. A voice adapter is a different
                                    // destination entirely, so sending here would keep
                                    // the promise unkept and silent.
                                    const voiceDestination = resolveSendDestination('voiceAdapter');
                                    if (voiceDestination.kind === 'refused') {
                                        return presentRefusedArmedSend(voiceDestination);
                                    }
                                    setVoiceSendRefusal(null);
                                    const voiceSend = await submitVoiceComposerText({
                                        conversationSessionId: sessionId,
                                        text: outbound.text,
                                        sessionMetadata: ownerMetadata,
                                        accountScope: outboundAccountLifetime.scope,
                                        isCurrent: () => outboundAccountLifetime.isCurrent(),
                                    });
                                    if (voiceSend.status === 'rejected') {
                                        if (voiceSend.message && composerPresentationMountedRef.current) {
                                            setVoiceSendRefusal({ address: sessionComposerAddress, scopeKey: sessionAccountScopeKey, message: voiceSend.message });
                                        }
                                        if (voiceSend.errorCode) {
                                            submissionResult = { ok: false, errorCode: voiceSend.errorCode, error: voiceSend.errorCode };
                                        }
                                        return { status: 'rejected' };
                                    }
                                    admissionHandoff.accept();
                                    recordOutboundAccepted();
                                    if (shouldSendReviewComments) {
                                        clearSentReviewCommentDrafts();
                                    }
                                    return { status: 'accepted' };
                                }

                                // A Session-owned Execution Run is an ordinary target of canonical
                                // Session input admission. It carries the same text, attachments,
                                // browser/source context, delivery selection and permissions as the
                                // main Session; only the destination differs. `executionRunRecipient`
                                // is resolved once for this send so the attachment and plain paths
                                // cannot disagree about the destination.
                                if (participantRecipient) {
                                    const routed = resolveParticipantRoutedSend({
                                        text: outbound.text,
                                        displayText: outbound.displayText,
                                        metaOverrides: outbound.metaOverrides,
                                        recipient: participantRecipient,
                                        ...(executionRunRecipient
                                            ? {
                                                requestedAction: recipientState.executionRunRequestedAction,
                                            }
                                            : {}),
                                    });
                                    outbound.text = routed.text;
                                    outbound.displayText = routed.displayText;
                                    outbound.metaOverrides = routed.metaOverrides;
                                }
                                outbound.metaOverrides = mergeMessageMetaOverrides(
                                    outbound.metaOverrides,
                                    withNewerModelChoice(admissionStructuredInputMetaOverrides),
                                );

                                const outboundMetaOverridesWithBrowserContext = mergeBrowserContextMetaForSend(outbound.metaOverrides);
                                if (outboundMetaOverridesWithBrowserContext === null) {
                                    return { status: 'rejected' };
                                }
                                outbound.metaOverrides = outboundMetaOverridesWithBrowserContext;

                                if (executionRunRecipient) {
                                    // Same reasoning as the voice route above: an
                                    // execution run is not this Session's Agent, so an
                                    // armed switch cannot ride along unremarked.
                                    const executionRunDestination = resolveSendDestination('executionRun');
                                    if (executionRunDestination.kind === 'refused') {
                                        return presentRefusedArmedSend(executionRunDestination);
                                    }
                                }

                                const sendDestination = executionRunRecipient
                                    ? null
                                    : resolveSendDestination('sessionAgent');
                                if (sendDestination?.kind === 'refused') {
                                    return presentRefusedArmedSend(sendDestination);
                                }
                                if (sendDestination?.kind === 'armedAgentContinuation') {
                                    return await dispatchArmedContinuation(
                                        sendDestination,
                                        {
                                            text: outbound.text,
                                            ...(outbound.displayText !== undefined
                                                ? { displayText: outbound.displayText }
                                                : {}),
                                            ...(outbound.metaOverrides ? { metaOverrides: outbound.metaOverrides } : {}),
                                        },
                                        () => {
                                            admissionHandoff.accept();
                                            if (shouldSendReviewComments) {
                                                clearSentReviewCommentDrafts();
                                            }
                                            recordOutboundAccepted();
                                        },
                                    );
                                }

                                if (resetStart) {
                                    return await admitResetStart({ ...outbound, localId: sentMessage.localId }, () => {
                                        admissionHandoff.accept();
                                        if (shouldSendReviewComments) clearSentReviewCommentDrafts();
                                    });
                                }
                                const callerSurface = shouldSendReviewComments
                                    ? 'session_review_comment_composer' as const
                                    : 'session_composer' as const;
                                if (redirectTargets && !await declineRedirectTargets(nativeFeedback)) return { status: 'rejected' };
                                if (nativeFeedback) {
                                    admissionHandoff.accept();
                                    recordOutboundAccepted();
                                    return { status: 'accepted' };
                                }
                                const sessionForSubmit = readLatestSessionForSubmit();
                                if (!redirectTargets) showSentMessage(sentMessage, outbound);
                                submissionStarted = true;
                                const result = await submitAppSessionComposerMessage(sessionSubmitPort, {
                                    ...(redirectActionContext ? { actionContext: { surface: 'ui', ...redirectActionContext } } : {}),
                                    sessionId,
                                    session: sessionForSubmit,
                                    ...(homeKeepsMessage ? { homeKeepsMessage: true as const } : {}),
                                    localId: sentMessage.localId,
                                    // Omitting the recipient keeps the main Session's exact fast
                                    // path: no target object, target query, or capability check.
                                    ...(executionRunRecipient
                                        ? {
                                            recipient: executionRunRecipient,
                                            requestedAction: recipientState.executionRunRequestedAction,
                                        }
                                        : {}),
                                    // A model-restricted arm sends on the first allowed model when the Session is on
                                    // Automatic or a refused model (plan 04 §4.6); the outgoing record owns that choice.
                                    allowedModels: embedded?.allowedModels ?? null,
                                    allowedPermissionModes: embedded?.permissionModePicker ?? null,
                                    inheritSessionExecutionOptions: embedded?.inheritSessionExecutionOptions,
                                    text: outbound.text,
                                    displayText: outbound.displayText,
                                    metaOverrides: steerWithoutConfigMetaOverrides
                                        ? { ...outbound.metaOverrides, ...steerWithoutConfigMetaOverrides }
                                        : outbound.metaOverrides,
                                    configuredMode,
                                    busySteerSendPolicy,
                                    sessionInactiveResumePolicy,
                                    agentTargetKey: providerAgentTargetKey,
                                    currentRunnerProcessIdentity,
                                    nonSteerableSendPrompt,
                                    permissionModeApplyTiming,
                                    ...(applyConfigAndSteer ? { applyConfigAndSteer: true } : {}),
                                    ...(steerWithoutConfig ? { steerWithoutConfig: true } : {}),
                                    explicitMode: nonSteerableExplicitMode ?? explicitSubmitMode,
                                    forceImmediate: forceImmediateSend,
                                    profileId: liveComposerState.profileId ?? null,
                                    resumeCapabilityOptions: {
                                        ...resumeCapabilityOptions,
                                        accountSettings: storage.getState().settings,
                                    },
                                    resumeTargetOverride: reachableMachineTarget
                                        ? {
                                            machineId: reachableMachineTarget.machineId,
                                            directory: reachableMachineTarget.basePath,
                                        }
                                        : null,
                                    permissionOverride: getPermissionModeOverrideForSpawn(sessionForSubmit),
                                    serverId: sessionRouteServerId,
                                    accountLifetime: acceptedOutboundAccountLifetime,
                                    requestRemoteControlAfterPendingEnqueue: shouldRequestRemoteControlAfterPendingEnqueue(sessionForSubmit, cliAuthState),
                                    callerSurface,
                                    onOutboundHandoff: (handoff) => {
                                        outboundHandoffLocalId = handoff.localId ?? outboundHandoffLocalId;
                                        admissionHandoff.accept();
                                        if (handoff.persistence === 'pending') {
                                            recordOutboundAccepted();
                                        }
                                    },
                                });

                                if (!outboundAccountLifetime.isCurrent()) return { status: 'rejected' };
                                // A lost confirmation names no message; the composer still knows which one it sent.
                                const submittedLocalId = result.localId ?? sentMessage.localId;
                                clearReviewDraftsAfterSubmit(result, submittedLocalId);
                                if (!composerPresentationMountedRef.current) return { status: 'rejected' };

                                if (result.type === 'wake_failed') presentSubmitWakeFailure(result);
                                if (result.type === 'send_failed' || result.type === 'rejected') {
                                    if (acceptCanonicalOutboundHandoff(submittedLocalId, () => admissionHandoff.accept())) {
                                        if (directSendAttempt) clearSessionMessagingDraftMutationAttempt({ scope: outboundAccountLifetime.scope,
                                            sessionId, localId: directSendAttempt.localId });
                                        if (!isActionOutcomeUnknownErrorCodeV1(result.errorCode) && !isEmbedWindowContext()) alertComposerActionResultFailure(result);
                                        return { status: 'accepted' };
                                    }
                                    if (result.persistence === 'none') {
                                        restoreAfterFailedOutboundHandoff();
                                    }
                                    presentDeliveryRefusal(result);
                                    return {
                                        status: 'rejected',
                                        reason: {
                                            type: result.type,
                                            ...(result.errorCode !== undefined ? { errorCode: result.errorCode } : {}),
                                            ...(result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
                                            callerSurface,
                                            destination: sendDestination?.kind ?? 'executionRun',
                                        },
                                    };
                                }

                                recordOutboundAccepted(result.localId ?? undefined);
                                if (directSendAttempt) clearSessionMessagingDraftMutationAttempt({ scope: outboundAccountLifetime.scope,
                                    sessionId, localId: directSendAttempt.localId });

                                return { status: 'accepted' };
                            } finally {
                                setIsComposerSending(false);
                            }
                        };
                        const sessionAdmissionResult = await startSessionComposerAdmission(admit);
                        presentBlockedSessionComposerSubmission(sessionAdmissionResult);
                    };

                    // Resolve commands/templates from the cleaned authoring text, before
                    // expansion moves its ranges. Custody still compares the original draft.
                    const composerForResolution = prepareComposerSubmissionSnapshot(
                        readSessionComposerSubmissionSnapshot(composerMessage),
                        getAttachmentDraftsSnapshot().map(draft => draft.id),
                    );
                    const messageForResolution = composerForResolution.text;
                    if (sendOptions?.resetStart || redirectTargets || (sendOptions?.composerAttachmentsOverride?.length ?? 0) > 0) {
                        await sendComposerText(messageForResolution, composerMessage, sendOptions);
                        return;
                    }
                    if (recipientState.scmDiffSummaryDiscussion) {
                        await sendComposerText(messageForResolution, composerMessage, sendOptions);
                        return;
                    }
                    if (!messageForResolution.trim() && armedContinuationTarget === null && armedRouteContinuation !== null
                        && getAttachmentDraftsSnapshot().length === 0
                        && composerForResolution.attachments.length === 0 && !hasIncludedReviewCommentDrafts) {
                        await sendComposerText(messageForResolution, composerMessage, sendOptions);
                        return;
                    }
                    const invocationScope = selectActiveServerAccountScopeForServer(getActiveServerAccountScope(), sessionRouteServerId);
                    // Only a `/token` message reads invocations; the held row serves it until a wake marks it stale.
                    const invocationCatalog = invocationScope && canInvokePromptTemplate(messageForResolution)
                        ? await readCurrentPromptLibraryCatalogValue(invocationScope, 'invocations') : null;
                    if (invocationScope && !areServerAccountScopesEqual(invocationScope, getActiveServerAccountScope())) return;
                    const promptInvocationsV1 = invocationCatalog?.status === 'ready' && !invocationCatalog.stale ? invocationCatalog.value : null;
                    const resolved = resolveSessionComposerSend({
                        input: messageForResolution,
                        emptyInputFallback: armedContinuationTarget !== null
                            && getAttachmentDraftsSnapshot().length === 0
                            && composerForResolution.attachments.length === 0 && !hasIncludedReviewCommentDrafts
                            ? t('common.continue') : undefined,
                        sessionId,
                        executionRunsEnabled,
                        goalControlsAvailable: providerSupportsEditableSessionGoals,
                        promptInvocationsV1,
                    });
                    if (resolved.kind === 'noop') {
                        return;
                    }

                    if (resolved.kind === 'template') {
                        const composerTextBeforeSend = composerMessage;
                        try {
                                const expanded = await expandPromptTemplateInvocation({
                                    targetArtifactId: resolved.targetArtifactId,
                                    argsText: resolved.rest,
                                    serverId: resolved.targetServerId ?? invocationScope?.serverId,
                                });

                                if (resolvePromptInvocationComposerSendAction(resolved.behavior) === 'insert') {
                                    setComposerDraftValue(expanded);
                                    return;
                                }

                                await sendComposerText(expanded, composerTextBeforeSend, sendOptions);
                        } catch (e) {
                            presentSessionActionOutcome(e, outboundAccountLifetime);
                        }
                        return;
                    }

                    if (resolved.kind === 'goal' || resolved.kind === 'action') {
                        if (!agentId && resolved.kind === 'action' && resolved.actionId !== 'ui.pet.choose') {
                            Modal.alert(t('common.error'), t('session.resumeFailed'));
                            return;
                        }
                        const previousMessage = composerMessage;
                        await executeSessionComposerResolution({
                            resolved,
                            sessionId,
                            accountLifetime: sessionAccountLifetime,
                            accountScope: sessionAccountScope,
                            openExecutionRunDraft,
                            agentId: agentId ?? '',
                            backendTarget: resolveSessionActionDefaultTarget(sessionActionDefaultBackend),
                            permissionMode,
                            actionExecutor,
                            previousMessage,
                            isSideQuestionRunning: (runId) => {
                                const current = sideQuestionRef.current;
                                return current?.kind !== 'run' || current.run.runId !== runId || current.status.dismissStops;
                            },
                            setMessage: setComposerDraftValue,
                            clearDraft,
                            clearTransientInputState: inputComposerPersistence.clearTransientInputState,
                            clearSemanticDraftValues: clearSemanticDraftValuesAfterAcceptedComposerClear,
                            restoreDraft,
                            restoreComposerSnapshotIfCurrentValueMatches: restoreDraftForSessionIfCurrentValueMatches,
                            restoreComposerSnapshot,
                            trackMessageSent,
                            navigateToRuns: () => router.push(buildCurrentSessionHref('/runs') as any),
                            openGoalControls: () => setActiveStatusBadgeKey(SESSION_WORK_STATE_STATUS_BADGE_KEY),
                            setSessionGoal: canEditSessionGoals
                                ? (_targetSessionId, request) => setSessionGoalForView(request)
                                : undefined,
                            clearSessionGoal: canEditSessionGoals
                                ? () => clearSessionGoalForView()
                                : undefined,
                            modalAlert: resolved.kind === 'goal'
                                ? Modal.alert
                                : (_title, message) => Modal.alert(t('common.error'), message),
                        });
                        return;
                    }

                    if (resolved.kind !== 'send') return;
                    await sendComposerText(resolved.text, composerMessage, sendOptions);
                    } catch (error) {
                        if (!redirectTargets) throw error;
                        submissionResult = error instanceof HappyError && error.code ? {
                            ok: false, errorCode: error.code, error: error.message, failureCause: error.failureCause,
                            details: error.details, requestId: error.requestId, effectAttempted: error.effectAttempted,
                        } : { ok: false, errorCode: readRpcErrorCode(error) ?? 'session_input_target_unavailable', error: getErrorMessage(error) };
                    } finally {
                        releaseAttachmentDrafts();
                        if (redirectTargets && !redirectDelivered && !submissionResult.ok && outboundAccountLifetime.isCurrent() && !callerSignal.aborted) {
                            const retry = canRetryRedirect && (nativeFeedback || declinedRedirectTargets.length === 0)
                                ? redirectTargets.filter(target => !declinedRedirectTargets.includes(target)) : [];
                            setPermissionRedirectFailure({ sessionId, scopeKey: sessionAccountScopeKey, declined: declinedRedirectTargets,
                                retry, withholdRecovery: nativeFeedback !== undefined && !canRetryRedirect, result: submissionResult });
                        }
                    }
                    }).catch((error: unknown) => presentSessionActionOutcome(error, outboundAccountLifetime));
                    return submissionResult;
                }, handleAgentInputSend)}
                isSendDisabled={
                    !shouldShowInput
                    || isResuming
                    || isReadOnly
                    || isUploadingAttachments
                    || externalSendUnavailableReason !== undefined
                    || externalSessionOperationShell.blocksNewOperation
                    || composerInputEffects.composerInputLock !== null
                }
                onAbort={handleAgentInputAbort}
                showAbortButton={
                    (session.agentState?.capabilities?.explicitTurnCancellationSupported ?? !cloudSession)
                    && (shouldShowAbortButtonForSessionState(sessionStatus.state, sessionStatus.actionRequiredReason)
                        || (session.active && contextCompactionRunning))
                }
                onFileViewerPress={openFileViewer}
                // Autocomplete configuration
                autocompleteKinds={SESSION_COMPOSER_SUGGESTION_KINDS}
                autocompleteSuggestions={getAutocompleteSuggestions}
                onContributedActionSuggestionSelect={openComposerPluginAction}
                disabled={
                    isReadOnly
                    || externalSessionOperationShell.blocksNewOperation
                    || composerInputEffects.composerInputLock?.mode === 'editAndSubmit'
                }
                instrumentQuota={instrumentQuota}
                statusBadges={agentInputStatusBadges}
                statusRegions={composerPluginPresentation.statusRegions}
                activeStatusBadgeKey={sideQuestion?.open ? SIDE_QUESTION_STATUS_BADGE_KEY : activeStatusBadgeKey}
                onActiveStatusBadgeKeyChange={changeActiveStatusBadgeKey}
                extraActionChips={agentInputExtraActionChips}
                attachmentRowItems={sessionAttachmentRowItems}
                attachmentsLoading={!pendingComposerDocument && attachmentDraftManager.draftsLoading}
                isSending={isComposerSending}
                inputPersistence={inputComposerPersistence.inputPersistence}
                structuredInputMentions={pendingComposerDocument?.mentions}
                onStructuredInputMentionsChange={pendingComposerDocument
                    ? (mentions) => {
                        updatePendingMessageComposerDocument((document) => (
                            sameStrictJsonValue(document.mentions, mentions)
                                ? document
                                : { ...document, mentions, revision: document.revision + 1 }
                        ));
                    }
                    : inputComposerPersistence.structuredInputPersistence.onMentionsChange}
            />
            <CurrentSessionPresentationSurface
                session={session}
                placement="afterComposer"
                composerRegions={composerPluginPresentation.composerRegions}
                renderComposerRegion={composerPluginPresentation.renderComposerRegion}
            />
            {attachmentsUploadsEnabled ? (
                <AttachmentFilePicker
                    ref={filePickerRef}
                    onAttachmentsPicked={addPickedAttachments}
                    multiple
                />
            ) : null}
            </SessionComposerColumn>
            {hasComposerInput && !isSessionActive && !isReadOnly && !embedded && !pendingComposerDocument
                && !walkthroughRecipient && !recipientState.recipient && !recipientState.scmDiffSummaryDiscussion
                && offersResume && messageStartsSession && isMachineReachable
                && sessionMachineRecord && sessionMachineRecord.managedInputRuntime?.state !== 'asleep'
                && sessionAccountLifetime ? (
                <StoppedSessionStartIntent key={`${sessionAccountScopeKey}:${sessionId}:${sessionMachineRecord.id}`}
                    textStore={composerTextStore} machineId={sessionMachineRecord.id} binding={sessionAccountLifetime}
                    onEdit={stoppedStartIntentEdit} presentation={surfacePresentationSignal} />
            ) : null}
            </View>
        </PluginContextualResourceStoreProvider>
    ) : null;
    const focusComposer = React.useCallback(() => {
        activeComposerPresentationTarget.focusComposer?.();
    }, [activeComposerPresentationTarget]);
    // The Star Ask floats in the transcript column's corner rather than stacking above the input.
    const corner = shouldShowInput && draftsAdmitted && !embedded && !walkthroughRecipient ? (
        <SessionSupporterAsk sessionId={sessionId} serverId={sessionRouteServerId} presence={presence} textStore={composerTextStore} />
    ) : null;
    const composer: SessionComposerModel = {
        content: input,
        corner,
        ref: activeComposerRef,
        address: sessionComposerAddress,
        sending: isComposerSending,
        focus: focusComposer,
        permissionComposer,
        managedRun,
    };
    const visibleUsageLimitFailure = hasComposerInput && visibleUsageLimitRecoveryPresentation && sessionRuntimeStatusSource.lastRuntimeIssue
        ? readUsageLimitIssueFailureIdentity(buildUsageLimitIssueFingerprint(sessionRuntimeStatusSource.lastRuntimeIssue))
        : null;
    return { composer, visibleUsageLimitFailure, view: {
        companionAddress,
        ownerMetadata,
        machineId,
        sessionRouteServerId,
        sessionAccountLifetime,
        cliAuthState,
        currentSessionAgentCatalogEntry,
        controlSwitchAttemptIdRef,
        controlSwitchTo,
        setControlSwitchTo,
        hasWriteAccess,
        controlSwitchCallerRef,
        sessionViewCaller,
        executeRecoveryAction,
        externalControlFooter,
        footerYieldsToGuardStop,
        footerSideQuestion,
        externalTranscriptSnapshotNotice: hasComposerInput ? null : externalTranscriptSnapshotNotice,
        hasComposerInput,
        startFailureNotice,
        startFailureChosenAccount,
        chooseSessionAccount: hasComposerInput && !isReadOnly && connectedServicesAuthRecoveryChip ? openSessionAccountChooser : undefined,
        startFailureRetry,
        continueWithHistory,
        isHiddenSystemSessionSession,
        sessionAccountScope,
        router,
        sessionMachineAccessRemoved,
        machineName,
        inactiveUi,
        isLocallyAttached,
        shouldShowInput,
        bottomNotice,
        followBottomIntentSeq,
        handleEditPendingMessage,
        readVisibleComposerText,
        isBoardPresentationUndoCurrent,
        actionExecutor,
        presentSessionActionOutcome,
        setActiveStatusBadgeKey,
        sessionPresentationApplierRef,
        sessionStatusState: sessionStatus.state,
        openModelPicker: canSelectModel ? openSessionModelPicker : undefined,
        handleResumeSession: canOpenSession ? handleResumeSession : null
    } };
}
