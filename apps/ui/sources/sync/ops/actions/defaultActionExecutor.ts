import { DISCUSSION_SECOND_OPINION_START_ACTION_ID_V1 } from '@happier-dev/protocol/discussions/idsV1';
import { isCommunityIndexPublisherActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { splitCommunityIndexPublisherRequestV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { readWorkspacePathSpellingV1 } from '@happier-dev/protocol/workspaces/workspaceRefResolutionV1';
import { openReviewGetHeaderV1 } from '@happier-dev/protocol/reviews/reviewListV1';
import { readDemoActionDispatch } from '@/sync/runtime/demoDispatchSlots';
import { DEMO_UNAVAILABLE, demoUnavailableError, demoUnavailableResult } from '@/sync/runtime/demoUnavailable';
import { isSessionAccessOwner } from '@/sync/engine/sessions/normalizeSessionAccessProjection';
import { resolveWorkspaceSyncExecutionMachineIdV1 } from '@happier-dev/protocol/workspaces/workspaceSyncTopology';
import { openSessionAtHome } from './openSessionAtHome';
import { createActionConfirmationPresenter } from './actionConfirmationPresenter';
import { createReviewSessionSetupReader } from './reviewSessionSetup';
import { mayVoiceApproveBySpokenConsent, projectVoiceApprovalGuidance, resolveVoiceApprovalGuidance, type VoiceApprovalGuidance } from './voiceActionApprovalAuthority';
import { supportsAccountPendingForSessionInput } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { createUiPluginCollectionSharingActionDeps } from './pluginCollectionSharingActionDeps';
import { readAgentTargetReadinessV1 } from '@happier-dev/protocol/actions/executor/agents/agentBackendReadiness';
import { requireActionSuccess } from './actionResult';
import { createPrivateLabelActionOpener, createPrivateLabelActionPreparer } from '@/sync/ops/privateLabels/privateLabelClient';
import { openTeamCredentialShareRecord } from '@/sync/ops/teams/teamCredentialShareRecord';
import { openItemShareRecord } from '@/sync/ops/teams/shareRecordTransport';
import { openMachinePoolActionOutputV1 } from '@happier-dev/protocol/machines/pools/actionsV1';
import { createMachinePoolPrivateLabelClientForAccount, openMachinePoolPrivateViewV1 } from '@/sync/ops/machinePoolPrivateLabelProjection';
import { resolveAmbientConnectedAccountModelForModelIntent, resolveAmbientTeamCredentialModelForModelIntent } from '@happier-dev/agents/session/state/metadataReaders';
import { actionInputValidationFailure } from '@happier-dev/protocol/actions/executor/actionInputValidation';
import { readActionOutputDiagnostic, withActionFailureCauseDiagnostic } from '@happier-dev/protocol/actions/executor/actionFailureDiagnostic';
import { logPluginSurfaceDiagnostic } from '@/components/plugins/shared/pluginSurfaceDiagnosticLog';
import { isSessionSpawnNewActionIdV1, keepsReviewedRequestOnConfirmV1, REVIEW_NEW_ROUND_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, SESSION_GOAL_ACTION_IDS_V1, SESSION_MESSAGE_SEND_ACTION_ID_V1, SESSION_OPEN_ACTION_ID_V1, SESSION_ROLLBACK_ACTION_ID_V1, SESSION_SPAWN_NEW_ACTION_ID_V1, SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1, SESSION_USER_ACTION_ANSWER_ACTION_ID_V1, PROJECT_SERVICE_RELOCATE_ACTION_ID_V1, EXTERNAL_SESSION_MATERIALIZE_START_ACTION_ID } from '@happier-dev/protocol/actions/actionIds';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { isComputerRuntimeActionId } from '@happier-dev/protocol/actions/executor/computer';
import { readLocalServiceControlActionRequest, resolveLocalServiceDomainActionRpcBinding } from '@happier-dev/protocol/actions/specs/localServices';
import { LOCAL_SERVICE_ACTION_KINDS_BY_RUNTIME_ACTION } from '@happier-dev/protocol/local/services/actionIdsV1';
import { resolveSessionApprovalProfileReferenceV1 } from '@happier-dev/protocol/actions/approvalProfiles';
import { createUiActionAutomationPortV1 } from './actionAutomations';
import { captureAppActionAutomationPresentation } from './actionAutomationSkipNotice';
import { resolveApprovalReplayRoute } from './approvalReplayRoute';
import { projectExternalSessionReadAfterAddressV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { confirmOwnUiRefusal, executeMachineActionAtDaemon, reissueConfirmedActionRequest, isUiMachineOwnedAdmissionAction as isMachineOwnedAdmissionAction,
  readUiAdmittedActionId as readAdmittedActionId } from './executeMachineActionAtDaemon';
import { createUiPreparedSessionBirthV1 } from './preparedSessionBirth';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { ACCOUNT_MODE_DOWNGRADE_UNVERIFIED, isAccountModeDowngradeUnverifiedError, readRpcRequestDisposition } from '@happier-dev/sync-client';
import { artifactSavedByFromActionContextV1 } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { writeSessionApprovalReviewerOverrideV1 } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { recordReviewCommentReads } from '@/sync/domains/reviews/comments/reviewRunComments';
import type { ReviewCommentListResponseV1, ReviewCommentGetResponseV1 } from '@happier-dev/protocol/reviews/comments/actions';
import type { SessionAddress } from '@/sync/domains/session/sessionAddress';
import { SessionArchiveActionInputV1Schema } from '@happier-dev/protocol/sessions/control/contract';
import { isSessionArchiveOperationCurrent, resolveSessionArchiveAddress, type SessionArchiveOperation } from '@/sync/domains/session/listing/sessionArchiveState';
import { isTransientConnectivityError, readServerUnreachableFetchCode, readServerUnreachableModuleLoadCode, SERVER_UNREACHABLE_ERROR_CODE, ServerReachabilityOfflineError } from '@/sync/runtime/connectivity/transientConnectivityErrors';
import { AccountStorageCurrentnessUnavailableError } from '@/sync/encryption/accountStorageReadFailure';
import type { ApprovalStaleReason } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { executeSessionMessageReplyReview } from './sessionMessageReplyReview';
import { readSessionContinuationOnMachine, readSessionContinuationsOnMachine } from '@/sync/ops/sessionContinuationInspectionRpc';
import { projectAutomationEligibleEventsCatalogV1 } from '@happier-dev/protocol/daemon/contributionRegistryProjection';
import { loadDaemonMergedProjectionCacheEntry } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { readRpcFailureCode } from './rpcFailureCode';
import { MACHINE_RPC_TIMEOUT_ERROR_CODE, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';
import { SESSION_PERMISSION_MODE_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createThemeActionExecute } from './themeActionDeps';
import { getThemeTryOnOwner, bindThemeRegistryLifecycle } from '@/theme/profiles/themeTryOnRuntime';
import { prepareThemeProfileCss } from '@/theme/css/prepareThemeCss';
import { projectThemeSurfacePaintMap } from '@/theme/css/themeSurfacePaintMap';
import { readThemeProfileReferenceSelection } from '@/theme/profiles/themeProfilePersistence';
import { apiSocket } from '@/sync/api/session/apiSocket';
import { isHomeKnownUnreachable } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerAccountRequestContext';
import { replayLiveCliApproval } from './liveCliApprovalReplay';
import { createWidgetInputActionDepsV1 } from './widgetInputActionDeps';
import { createUiProjectWorkerActionV1 } from './projectWorkerAction';
import { createUiRegistryActionExecuteV1, createUiRegistryHostV1 } from '@/registries/registryHostDeps';
import { createUiSkillActionExecuteV1, refreshUiSkillActionAcknowledgements } from './skillActionDeps';
import { readUiPluginSkillV1, readUiSkillLibraryCatalogV1 } from './pluginSkillActionDeps';
import { isPluginSkillIdV1 } from '@happier-dev/protocol/prompts/library/skills/skillLibraryItemV1';
import { readFoundSkillBundle } from '@/sync/domains/transfers/runtime/transferRuntime/families/foundSkillTransfers';
import { SKILL_MACHINE_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/prompts/library/skills/skillActionSchemasV1';
import { createUiProjectContextAction } from './projectContextAction';
import { readUiSessionStatus } from './sessionStatusAction';
import { createUiSessionHandoffRecoveryActionDeps } from './sessionHandoffRecoveryActionDeps';
import { createUiPetChooseAction } from './petChooseAction';
import { createUiPetActionExecute, createUiPetImportPrepare } from './petActionDeps';
import { setClientEncryptionRequirement } from '@/sync/ops/settings/setClientEncryptionRequirement';
import { createUiSessionWaitIdleActionDep } from './sessionWaitIdleActionDeps';
import { createUiSessionCatalogActionDeps } from './sessionCatalogActionDeps';
import { readSessionInputResultForAction } from '@/sync/api/session/sessionInputResultActions';
import { readSessionTranscriptForAction } from '@/sync/api/session/sessionTranscriptActions';
import { readUiMemoryInheritedContext, readUiMemoryScopeContext } from './readUiMemoryInheritedContext';
import { admitProjectWorkspaceCensusForSubject } from '@/sync/domains/workspaces/projectWorkspaceCensusAdmission';
import { createWidgetRefreshActionDepsV1 } from './widgetRefreshActionDeps';
import { createWidgetDefinitionActionDepsV1 } from './widgetDefinitionActionDeps';
import { executeComposerIngressAction } from './composerIngressActionRuntime';
import { composeSessionInputHandoff } from './sessionInputHandoffCompose';
import { createWidgetCompanionActionDepsV1 } from './widgetCompanionActionDeps';
import { readWidgetEntityMovementAdmission } from './widgetEntityMovement';
import { createWidgetAreaReadFailureV1, isSameWidgetDefinitionV1, widgetCandidateDefinitionV1, readWidgetActionSurfacePortV1, flattenWidgetLayoutWidgetsV1, type WidgetInstanceRefV1, type WidgetInstanceV1, type WidgetSurfaceRefV1 } from '@happier-dev/protocol/widgets';
import { WIDGET_GROUP_ADD_ACTION_ID_V1 } from '@happier-dev/protocol/widgets/instanceIdsV1';
import { readWidgetActionSessionTargetV1 } from '@happier-dev/protocol/widgets/actionsV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { createHomeHubArtifactPortV1, projectHomeHubDefaultUsageBasisV1 } from '@happier-dev/protocol/home';
import { createReviewRecordPortV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { setModelFavoriteV1 } from '@happier-dev/protocol/providers/modelFavoritesV1';
import { getCurrentAuth } from '@/auth/context/currentAuth';
import { forgetHistoricalEncryptionKey } from '@/sync/ops/account/forgetHistoricalEncryptionKey';
import { AccountEncryptionModeChangedError, convertAccountEncryptionMode, refuseEncryptionWithoutAccountKey } from '@/sync/ops/account/convertAccountEncryptionMode';
import { ROTATED_E2EE_REENABLE_UNAVAILABLE } from '@happier-dev/protocol/crypto/accountPqEnrollment';
import { ACCOUNT_ENCRYPTION_OPT_OUT_UNAVAILABLE, canChangeAccountEncryptionMode } from '@happier-dev/protocol/encryption/storagePolicyDecisions';
import { fetchAccountEncryptionCurrentness } from '@/sync/api/account/apiAccountEncryptionMode';
import { AccountRecipientKeyUnavailableError } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { assertUiAccountEncryptionModeAllowed } from '@/sync/domains/settings/clientEncryptionRequirement';
import { AccountSettingsHistoryRestoreInvalidError, restoreAccountSettingsFromHistorySnapshot } from '@/sync/engine/settings/accountSettingsHistoryRestore';
import type { SettingOperationResult } from '@/components/settings/catalog/settingDeclarations';
import type { SettingsDeclarationOperationInputV1 } from '@happier-dev/protocol/actions/settingsDeclarationActionFamily';
import { isAccountEncryptionDowngradeSettingsInvocationV1, readAccountEncryptionConversionTargetV1 } from '@happier-dev/protocol/actions/settings/settingsDeclarations';
import { recoverHistoricalAutomationTemplates } from '@/sync/ops/account/recoverHistoricalAutomationTemplates';
import { startAgentSignInRpc, checkAgentSignInRpc } from '@/agents/machineAgents/signIn/api';
import { buildSessionPermissionRespondRpcParamsV1, buildSessionUserActionAnswerDetails, buildSessionUserActionAnswerMap } from '@happier-dev/protocol/sessions/permissions/respondRpcParamsV1';
import { buildMachineAgentInventoryKey, buildMachineAgentsDetectRequest, projectMachineAgentsDetectResponse, projectAcpCatalogForMachineInventory, MachineAgentInventoryUnavailableError } from '@happier-dev/protocol/capabilities/machineAgentInventory';
import { CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1 } from '@happier-dev/protocol/agents/executionTargetV1';
import { agentRoutingIdAddressesContributionIdentityV1 } from '@happier-dev/protocol/plugins/contributionIdentity';
import { approvalArtifactBodyMatchesHeaderV1, buildApprovalRequestArtifactHeaderV1, listApprovalArtifactsV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { StoredApprovalRequestSchema, readApprovalRequesterDecisionV1, readLiveCliApprovalOriginScope, resolveApprovalExecutor, type ApprovalRequest } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { buildApprovalOriginFailure } from '@happier-dev/protocol/approvals/approvalStaleReason';
import { verifyExternalActionApprovalInputV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { bindSessionStateFieldBasisToApprovalInputV1 } from '@happier-dev/protocol/actions/sessionStateFieldActions';
import { readCurrentOwnActionMachine, readOriginalAccountActionMachine, executeOriginalAccountRequesterOperation, type CopiedSessionStart, type MovedSessionStart } from '@/sync/api/externalActionAccountTransport';
import { isRequesterOperationActionIdV1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { buildBackendTargetKeyV2 } from '@happier-dev/protocol/backends/targets/backendTargetRefV2';
import { readSessionModelSelectionFromMetadata } from '@/sync/domains/models/readSessionModelSelectionIntent';
import { sessionGoalGet, sessionGoalSet, sessionGoalClear } from '@/sync/ops/sessionGoals';
import {
  sessionUsageLimitWaitResumeEnable, sessionUsageLimitWaitResumeCancel, sessionUsageLimitCheckNow,
  sessionUsageLimitSwitchAccountNow, sessionUsageLimitConsumeResetCredit,
  type SessionUsageLimitRecoveryOperationResult,
} from '@/sync/ops/sessionUsageLimitRecovery';
import { buildApprovalDecisionResult } from '@happier-dev/protocol/actions/executor/approvalResults';
import { observeSentApprovalDecision } from './observeSentApprovalDecision';
import { requiresReviewWorkflowCompositionV1 } from '@happier-dev/protocol/reviews/reviewStart';
import { buildActionExecuteResultFromRecordedApprovalExecution, completeActionResult, createActionExecutor, prepareVoiceNamedModelSpawn, readConfirmedRequesterDisclosureV1, readHostReviewedChildOperationV1, readHostReviewedParentV1, readRestrictedSpawnBeforeActionSelectionV1, settleActionOutput } from '@happier-dev/protocol/actions/actionExecutor';
import { actionAutomationAdmissionUnavailableV1 } from '@happier-dev/protocol/actions/executor/actionAutomationAdmission';
import { withoutHostReviewedParentV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { completeSpawnActionResult } from '@happier-dev/protocol/actions/executor/resultProjection';
import { hasRuntimeSessionGoalControls } from '@/sync/domains/session/control/sessionGoalExecutionCapabilities';
import { readCrewRunRowSelectorV1, startsRunsFromOwnDeviceV1 } from '@happier-dev/protocol/actions/agentStartActions';
import { projectSessionReferenceFailure, resolveServerIdForSession, resolveSessionIdFromInput } from '@happier-dev/protocol/actions/executor/sessionScope';
import { resolveApprovalResultPublicationMachineIdV1 } from '@happier-dev/protocol/actions/executor/approvalOrigins';
import { readActionFailureEnvelope, readMachineActionRpcResult } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { carriedAskForeignCustodyInput, createUiTargetActionApprovalReplay } from './targetActionApprovalReplay';
import { projectExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { TargetActionApprovalRequestV1Schema, type TargetActionApprovalRequestV1 } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import type { ActionSessionAddress } from '@happier-dev/protocol/actions/executor/types';
import { SessionTargetPreviewV1Schema, type SessionTargetPreviewV1, type SessionTargetSelectorV1 } from '@happier-dev/protocol/actions/sessionTargetV1';
import type { ActionOperationSnapshotV1 } from '@happier-dev/protocol/actions/operations/v1';
import { readPluginInstallApprovalPendingReview } from '@happier-dev/protocol/actions/actionApprovalPresentation';
import type { Machine } from '@/sync/domains/state/storageTypes';
import type { CopiedConversation } from '@/sync/domains/sessionHandoff/moveSessionByRecap';
import { resolveServerScopedMachine } from '@/sync/domains/machines/resolveServerScopedMachine';
import { isMachineRevoked } from '@/sync/domains/machines/identity/resolveReplacementAwareMachineRpcTarget';
import { isMachineStartedByWaitingInput } from '@/sync/domains/session/input/pendingActivationWakeDecision';
import { isActionRefusedWithoutRequesterSignInV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';
import { formatPathRelativeToHome } from '@/utils/sessions/formatPathRelativeToHome';
import { CURRENT_SESSION_PRESENTATION_APPLY_RPC_METHOD, type CurrentSessionPresentationActionResultV1 } from '@happier-dev/protocol/sessions/presentation/currentSessionPresentationV1';
import { projectActionFailureCauseV1, createActionExecuteFailureError, parseActionExecuteFailure, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { HOSTED_DATA_VIEW_REMOVE_ACTION_ID_V1 } from '@happier-dev/protocol/dataViews/hostedDataViewActionIdsV1';
import { HostedDataViewRemoveInputV1Schema } from '@happier-dev/protocol/dataViews/hostedDataViewActionsV1';
import { createUiProviderActionExecuteV1 } from './providerActionDeps';
import { executeActionOperationActionV1 } from '@happier-dev/protocol/actions/executor/actionOperationActions';
import { SessionSpawnNewMachineActionInputV2Schema, admitSessionSpawnNewActionInputV2, projectSessionSpawnNewActionAuthoringInputV2, projectSessionSpawnNewActionInputV2, type SessionSpawnNewActionInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import type { SessionSpawnNewActionAuthoringInputV2 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { materializeSessionCreationActionInput } from '@happier-dev/protocol/actions/executor/sessionSpawn';
import { SessionSpawnNewMachineActionResultV1Schema, projectSessionSpawnNewRefusalFailureV1, readSessionSpawnNewActionResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import { createUiSessionCapabilityActionDeps } from './sessionCapabilityActionDeps';
import { createUiMachineRecipesRead } from './machineRecipeActionDeps';
import { setSessionCapabilityV1 } from '@happier-dev/protocol/actions/executor/sessionCapabilities';
import { readSessionConnectedServiceAuthOptions, setSessionConnectedServiceAuthBinding } from '@/sync/ops/connectedServices/sessionAuthSwitch';
import { MACHINE_VITALS_ACTION_INPUT_SCHEMAS } from '@happier-dev/protocol/actions/specs/machineVitals';
import { MACHINE_RESOURCES_OUTCOMES_READ_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineResourcesActionIdsV1';
import { MACHINE_ROLES_ACTION_INPUT_SCHEMAS } from '@happier-dev/protocol/actions/specs/machineRoles';
import { MACHINE_ISOLATION_ACTION_INPUT_SCHEMAS } from '@happier-dev/protocol/actions/specs/machineIsolation';
import { MACHINE_ISOLATION_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineIsolationActionIdsV1';
import { readSyncedMachineIsolationPolicy } from '@/sync/domains/machines/machineIsolationPolicy';
import { readSyncedMachineRoles, readSyncedMachineRolesList } from '@/sync/domains/machines/roles/machineRoles';
import { resolveMachineGuardOperationTimeoutMs } from '@happier-dev/protocol/machines/guard/actionIdsV1';
import { resolveMachineAgentIsolationOperationTimeoutMs } from '@happier-dev/protocol/actions/specs/machine/agentIsolationActionIdsV1';
import { machineResourcesPolicyGet } from '@/sync/ops/machineResourcesPolicy';
import { listMachineVitalsSummariesV1, readMachineVitalsMonitoringModeV1, readMachineVitalsResourcesProjectionV1 } from '@happier-dev/protocol/machines/vitals/listMachineVitalsSummariesV1';
import { filterVisibleMachines, resolveServerScopedMachineInventoryKeys } from '@/sync/domains/machines/resolveServerScopedMachines';
import { isMachineReachable } from '@/sync/domains/machines/reachability/machineReachability';
import { readDisplayedMachineName, readMachineName } from '@/utils/sessions/machineDisplayNames';
import { formatRequesterDisclosureCopy } from '@/components/machines/managed/requesterDisclosureNotice';
import { isMachineReplaced } from '@happier-dev/protocol/machines/identity/canonicalMachineId';
import { decodeTerminalStreamBytesFrame } from '@happier-dev/protocol/terminal/stream';
import { createTerminalUtf8ProjectionDecoder, TERMINAL_OUTPUT_GAP_MARKER } from '@/sync/domains/terminal/stream/runtime';
import { setClipboardStringSafe } from '@/utils/ui/clipboard';
import { openExternalUrl } from '@/utils/url/openExternalUrl';
import { createPromptDocInLibrary, updatePromptBundleInLibrary, setPromptDocFavorite, listPromptLibrary, readPromptDocInLibrary, updatePromptDocInLibrary, readSkillInLibrary } from '@happier-dev/protocol/prompts/library/promptLibraryActionOperations';
import { SkillReadResultV1Schema, type SkillReadInputV1 } from '@happier-dev/protocol/prompts/library/skills/skillReadV1';
import { resolvePromptDocCreateActionInputV1 } from '@happier-dev/protocol/prompts/library/promptDocV2';
import { readPromptLibraryCatalogRecordV1 } from '@happier-dev/protocol/prompts/library/promptLibraryCatalogV1';
import { readSkillRulesForItemV1 } from '@happier-dev/protocol/prompts/library/skillRulesActionsV1';
import { readSkillUsageCatalogV1 } from '@happier-dev/protocol/prompts/library/skills/skillActionOperations';
import { readPromptLibraryCatalogProjectionInContext, mutatePromptLibraryRoleOverrideInContext, PromptLibraryRowOperationError } from '@/sync/api/account/apiPromptLibraryCatalog';
import { doesExternalActionConsumeRequesterAccountContentV1, getActionContextualDefaults, getActionSpec, hasDeclaredActionDaemonIngress, resolveActionExecutionPlacementForInput, type PublicActionInputById } from '@happier-dev/protocol/actions/actionSpecs';
import { ACTION_INVOKE_ACTION_ID_V1, AGENT_BACKENDS_LIST_ACTION_ID_V1, ActionIdSchema, isWorkspaceSyncRelationshipWriteActionId, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { WorkflowRunStartRequestV1Schema, WorkflowRunStartResultV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { WorkspaceSyncRelationshipWriteActionInputV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { ProjectServiceRelocateInputV1Schema } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { resolveWorkspaceRefById } from '@/sync/domains/workspaces/workspaceRefs';
import type { AutomationTriggerId } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { readTeamCredentialApprovalSources } from '@happier-dev/protocol/actions/specs/teamCredentialApproval';
import { readReviewedWorkflowFilesV1 } from '@happier-dev/protocol/projects/projectRequestRowsV1';
import { openWorkflowFileConsent } from '@/sync/api/projects/projectRequestDevice';
import { resolveActionBackendTargetSelection } from '@happier-dev/protocol/actions/resolveActionBackendTargetSelection';
import { AGENT_CONVERSATION_STAYS_WITH_PROVIDER_REFUSAL } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { readSessionProviderBindingMetadataStateV1 } from '@happier-dev/protocol/providers/sessions/bindingMetadataV1';
import { getResolvedBackendCatalogEntries } from '@/agents/backendCatalog/getResolvedBackendCatalogEntries';
import { refreshMachineAgentsAfterLaunchRefusal } from '@/agents/machineAgents/useMachineAgents';
import { loadDaemonMergedProjectionInputs } from '@/agents/backendCatalog/loadDaemonMergedProjectionInputs';
import { createLaunchProfilePublisherV1 } from '@happier-dev/protocol/launchProfiles/publishLaunchProfile';
import type { ProfileRecordV1 } from '@happier-dev/protocol/profiles/profileRecordV1';
import { readProfileCatalogProjectionInContext, writeProfileRecordInContext } from '@/sync/api/account/apiProfileCatalog';
import { AcpCatalogOperationError, readAcpCatalogInContext, readAcpCatalogRowInContext, updateAcpCatalogInContext } from '@/sync/api/account/apiAcpCatalog';
import { createWorkBoardArtifactPortV1 } from '@happier-dev/protocol/boards/workBoardArtifactV1';
import { createUiSharedArtifactFolderAction } from '@/sync/api/artifacts/apiArtifactSharedFolders';
import { createArtifactAccessActionsV1 } from '@happier-dev/protocol/actions/executor/artifactAccessActions';
import { createAccountRoleActionExecutorV1, createRoleArtifactStoreV1, createRoleSourceReaderV1, prepareSessionCrewRowMetadataEditV1 } from '@happier-dev/protocol/prompts/roles/accountRoleActions';
import { applySessionRoleEditToMetadata, SESSION_ROLE_NOT_SAVED_V1, SESSION_ROLE_SAVED_BY_REQUESTER_V1, SessionRoleEditSchema } from '@happier-dev/protocol/prompts/roles/sessionRoleEditV1';
import { isRoleActionIdV1, isSessionCrewRowActionIdV1 } from '@happier-dev/protocol/prompts/roles/roleActionIdsV1';
import { RoleActionInputSchemasV1, RoleActionOutputSchemasV1 } from '@happier-dev/protocol/prompts/roles/roleActionsV1';
import { readUiPluginRoleSources } from '@/sync/ops/roles/roleSources';
import { isPresentUserHostInvocation, resolveInvocationAuthority } from '@happier-dev/protocol/actions/invocationAuthority';
import { getSharedBlockingApprovalCoordinator } from '@happier-dev/protocol/actions/blockingApprovalCoordinator';
import { resolveExecutorActionsSettingsV1, resolveActionsSettingsV1FromState } from '@/sync/domains/settings/actionsSettings';
import { PluginWebhookActionHttpPathsV1, type PluginWebhookPresentUserActionIdV1 } from '@happier-dev/protocol/plugins/webhooks/endpointV1';
import { projectPluginFailureText } from '@happier-dev/protocol/plugins/failureProjection';
import { SESSION_MODEL_NOT_SAVED_V1, SessionModelTransitionRequestV1Schema, SessionModelTransitionResultV1Schema, projectSessionModelTransitionRequestedSelectionV1, type SessionModelTransitionRequestV1, type SessionModelTransitionResultV1 } from '@happier-dev/protocol/sessions/control/modelTransitionV1';
import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import type { HandoffWorkspaceActionV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { buildManagedSessionDefaultsContext } from '@happier-dev/protocol/teams/managedDefaults';
import { ActionApprovalRequestCreatedResultSchema, ActionExecuteFailureSchema, ActionExecuteResultSchema, isActionOutcomeUnknownErrorCodeV1, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { PendingResetStartWaitingReasonV1Schema } from '@happier-dev/protocol/sessions/pending/pendingResetStartReadinessV1';
import { ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { createAccountCertificateIdentityPort } from './accountCertificateIdentityPort';
import type { ActionId } from '@happier-dev/protocol/actions/actionIds';
import type { AutomationV3Settings } from '@happier-dev/protocol/automations/automationApiV3';
import type { ArtifactPublicLinkIssuedV1 } from '@happier-dev/protocol/actions/executor/artifactPublicLinkActions';
import { searchDaemonMemory } from '@/sync/domains/memory/searchDaemonMemory';
import type { MemoryWindowV1, MemoryWindowRequestV1 } from '@happier-dev/protocol/memory/memoryWindow';
import { clearDaemonMemoryIndex } from '@/sync/domains/memory/clearDaemonMemoryIndex';
import { supportsMachineOperationProtocolCapabilityV1, supportsMachineSessionSpawnProtocolVersionV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { readMachineRows } from '@/sync/api/machines/machineRowsApi';
import { AutonomousExchangeStatusV1Schema } from '@happier-dev/protocol/sessions/messages/autonomousExchangeV1';
import { readSessionExchangeStatus } from '@/sync/api/session/sessionExchangeApi';
import { readSessionManagerSessionIdV1 } from '@happier-dev/protocol/sessions/follow/sessionManagerV1';
import { endSessionStopHold } from './endSessionStopHold';
import { readAccountSealedSessionStart, renewLentConnectedAccountsInContext } from '@/sync/ops/connectedAccounts/renewLentConnectedAccounts';
import { readSessionElsewhere, tellSessionApprovalProfileElsewhere, tellSessionElsewhere } from '@/sync/ops/sessions/tellSessionsElsewhere';
import { createSessionMessageDelivery, deliverSessionMessageToAccountPending, projectSessionMessageTarget, type SessionMessageDelivery, type SessionMessageComposerSubmission } from './sessionMessageDelivery';
import { isEmbedWindowContext } from '@/embed/isEmbedWindowContext';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import { getActionRequiredServerFeatureId } from '@happier-dev/protocol/actions/actionRequiredServerFeature';
import { projectSessionFollowSourceKeyPreparationAfterSetV1, type SessionFollowSourceKeyPreparationResultV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowSourceKeyPreparationV1';
import type { SessionFollowActionInputV1, SessionFollowActionOutputV1 } from '@happier-dev/protocol/sessions/follow/actions';
import { machineContributionRegistryProjectionDescribe } from '@/sync/ops/machineContributionRegistryProjection';
import { machineWorkspaceFileSearch } from '@/sync/ops/machineWorkspaceFileSearch';
import { machineLanguageIntelligenceQuery, machineLanguageIntelligenceRestart } from '@/sync/ops/machineLanguageIntelligence';
import { DaemonWorkspaceFileReplacePreviewResponseSchema } from '@happier-dev/protocol/machines/workspaceFiles';
import { classifyWorkspaceFileRpcError } from '@/sync/ops/machineWorkspaceFileRpcError';
import { randomUUID } from '@/platform/randomUUID';
import { executeCurrentUiContextAction, executeCurrentUiContextContributedAction, listCurrentUiContextContributedActionDefinitions, readCurrentUiContextContributedActionSchemas } from '@/components/appShell/currentUiContext/currentUiContextActionRuntime';
import { createUiAccountAction, isUiAccountActionForeignMachine, readUiAccountActionForeignMachineRole, resolveUiAccountActionFallbackMachineId } from './accountActionDeps';
import { executeAdmittedClientActionChildAtMachine, type AdmittedClientActionParent } from './admittedClientActionChild';
import { isManagedUpdatesParentActionIdV1 } from '@happier-dev/protocol/actions/updatesActionIdsV1';
import { clientActionUnavailable, buildUiActionDispatchRequestV1, parseClientActionDispatchResult, isWorkflowHostAdmittedChildActionIdV1, isWorkflowObservationSetupChildActionV1, isMountedTeamCredentialUsageChildActionV1, isPinnedCurrentUiContributedChildActionV1 } from '@happier-dev/protocol/actions/clientDispatchV1';
import { THEME_ACTION_IDS } from '@happier-dev/protocol/actions/themeActionIdsV1';
import type { ThemeActionOutput } from '@happier-dev/protocol/actions/themeActionFamily';
import { buildMachineAgentInventoryDescriptors } from '@/agents/machineAgents/machineAgentCatalog';
import { DaemonAgentInstallStartResponseSchema, DaemonAgentInstallReadResponseSchema, DaemonAgentInstallCancelResponseSchema } from '@happier-dev/protocol/daemon/agent-install-jobs';
import {
  SESSION_BOARD_ACTION_INPUT_SCHEMAS_V1,
  sessionBoardActionUsesLayoutV1,
  projectSessionBoardAdapterFailureV1,
  projectSessionBoardFeatureDecisionFailureV1,
  type SessionBoardActionIdV1,
  type SessionBoardActionFailureV1,
  type SessionBoardOutcomeUnknownDetailsV1,
} from '@happier-dev/protocol/sessions/board';
import {
    leavesConversationWithProvider,
    resolveAgentIdFromSessionMetadata,
    resolveAmbientProviderConnectionForModelIntent,
    resolveModelSelectionIntentFromSessionMetadata,
} from '@happier-dev/agents';
import {
  createModelIntentMetadataCasCandidate,
  createModelIntentV2MetadataCasCandidate,
  isInactiveModelIntentSessionActiveError,
  runModelIntentAtAuthoritativeDisposition,
} from '@happier-dev/agents/session/state/metadataWriters';
import { projectSessionModelRefToExecutionModelSelection, readSessionModelRefProviderConnectionId, SessionModelSelectionV2Schema, type SessionModelRef } from '@happier-dev/protocol/providers/selection/v2';
import { isModelRefGrantedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import type { AccountApiTokenDeploymentInputV1 } from '@happier-dev/protocol/auth/accountApiTokens';
import type { ApiTokenDeploymentAuthoringHost } from '@happier-dev/protocol/actions/executor/workflowRunActions';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { isSessionChannelActionV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import type { SessionRollbackRpcParams } from '@happier-dev/protocol/sessions/rollback';
import { completeUiProjectOpenResult } from './projectOpenResult';
import { ROLLBACK_RESPONSE_UNAVAILABLE } from './actionResult';
import { executeOriginalAccountActionTransport, executeOriginalAccountMachineAction, projectPortableActionHomeInput, projectSessionSpawnHome,
  readOriginalAccountActionAuthentication, executeAccountHomeCloudAction, type UiActionResponseRecovery } from '@/sync/api/externalActionAccountTransport';
import { projectDeploymentReviewedCandidateV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { createUiLanguageIntelligenceApplyAction, createUiWorkspaceFileReplaceAction } from './workspaceFileReplaceAction';
import { readSpawnSessionRpcTimeoutMsFromEnv } from '@/sync/domains/session/spawn/spawnSessionRpcTimeout';
import { ExternalActionRequesterInvocationV1Schema } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { t } from '@/text';
import { HappyError } from '@/utils/errors/errors';
import { settleTypedAppFailure } from './typedAppFailure';
import { SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { isActionAccountScopeChangedError } from '@/sync/domains/scope/actionAccountScopeError';
import { bindPresentUserActionConfirmation } from './presentUserConfirmation';
import { admitDeploymentHomeInputV1 } from '@happier-dev/protocol/actions/executor/deploymentHomeAdmission';
import { isMachineTerminalActionId } from '@happier-dev/protocol/actions/specs/machineTerminal';
import { isRecord, readNonEmptyString, readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { readActionSessionTargetField } from '@happier-dev/protocol/actions/executor/sessionTargets';
import { resolveServerIdForSessionIdFromLocalCache } from '@/sync/runtime/orchestration/serverScopedRpc/resolveServerIdForSessionIdFromLocalCache';
import { listSessionAddressesForSessionIdFromLocalState } from '@/sync/domains/session/resolveSessionAddressFromLocalState';

import { captureLazyActionAccountContext, captureApprovalSettlementAccount, withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';
import { createUiPendingEditAction } from './pendingEdit';
import { createUiPendingSendNowAction } from './pendingSendNow';
import { projectRequesterSessionSpawnRefusal, readRequesterSessionSpawnDisposition } from './requesterSessionSpawnPreparation';
import { askBeforeFirstMachineUse } from '@/sync/ops/account/requesterMachineNotice';
import { MachineAccessMutationResultV1Schema } from '@happier-dev/protocol/machines/machineAccessV1';
import { requireMachineRequesterCustodyAccessV1 } from '@happier-dev/protocol/sessions/creation/requesterCustodyAccessV1';
import { createUiArtifactAction, type ArtifactSignedInLinkOpenSink, type ArtifactViewCapture } from './artifactActionDeps';
import { createReviewLinkMaterialRegistry, type ReviewLinkMaterialRegistryV1, type ReviewLinkMaterialResolverV1 } from '@happier-dev/protocol/actions/executor/reviewLinkMaterialStore';
import { createUiCloudSocialPostAction } from './cloudSocialPostActionDeps';
import type { ArtifactViewRead } from '@/sync/engine/artifacts/syncArtifacts';
import { createUiArtifactPublicLinkDelivery } from './artifactPublicLinkDelivery';
import { createUiBotTemplateAction, readUiOwnedSessionForAction } from './botTemplateActionDeps';
import { createUiProfileActionExecuteV1 } from './profileActionDeps';
import { createUiMcpServerActionExecuteV1 } from './mcpServerActionDeps';
import { createUiRemoteHostActionExecuteV1 } from '@/sync/ops/remoteHosts/remoteHostOperations';
import { createUiHomeRuntimeActionExecute } from './homeRuntimeActionDeps';
import { createUiAccountErasureReviewReader, createUiAccountLifecycleAction } from './accountLifecycleActionDeps';
import { createUiNpmRegistryProfileAction } from './npmRegistryProfileActionDeps';
import { createPluginAccountAdministrationActionDeps } from './pluginAccountAdministrationActionDeps';
import type { SystemTaskRunner } from '@/components/systemTasks/types';
import { createWidgetCatalogActionDepsV1 } from './widgetCatalogActionDeps';
import { publishHomeAccountChange, subscribeHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { captureMountedDesktopOverlayPresentation } from '@/components/appShell/workspace/desktopOverlayPresentationRuntime';
import { invokeWorkflowAuthoringAction } from './workflowAuthoringAction';
import { openSessionAuthoringDraft } from './sessionAuthoringOpenAction';
import { setSessionSpaceMembership } from '../sessionOrganization/sessionSpaceMembership';
import { invokeSessionListOrganizationAction } from '@/components/sessions/shell/drag/sessionListOrganizationAction';
import { createSessionOrganizationMutationScopeForAccount, writeSessionOrganizationPins, writeSessionOrganizationAppearance, writeSessionOrganizationWorkspaceDisplay } from '@/sync/ops/sessionOrganization/sessionOrganizationMutationOwner';
import { invokeSessionTerminalAction } from '@/components/sessions/terminal/sessionTerminalActions';
import { buildScopedSessionRouteHref } from '@/hooks/session/sessionRouteServerScope';
import { resolveSessionOpenDestinationRoute } from './sessionOpenDestinationRoute';
import { refuseMissingSessionOpenDestination } from './refuseMissingSessionOpenDestination';
import { scmReviewViewUnavailableReason } from '@/sync/domains/scm/diffSummary/selection';
import { readCrewRecipientChoicesForIdV1 } from '@happier-dev/protocol/account/settings/accountSettings';
import { settingsParse } from '@/sync/domains/settings/settings';
import { applyWorkspaceFileViewerPreferenceMutationV1 } from '@happier-dev/protocol/account/settings/workspaceFileViewerPreferencesV1';
import { ScopeActionInputSchemas } from '@happier-dev/protocol/actions/scopeActionFamily';
import { requireOneShotAccountSettingsMutationApplied } from '@/sync/engine/settings/syncSettings';
import { getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { isVoiceHistoryActionId } from '@happier-dev/protocol/actions/voiceConversationActionFamily';
import { admittedAccountActionRequester, areServerAccountScopesEqual, type AdmittedAccountActionRequester, type ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { resolveServerCredentialAccountScope } from '@/sync/domains/scope/serverCredentialAccountScope';
import { resolveAgentIdForPermissionUi } from '@/agents/catalog/resolve';
import { resolveSessionPermissionBehavior } from '@/sync/ops/sessionPermissionAnswers';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { setHostedWorkflowCustody } from '@/sync/ops/settings/hostedWorkflowCustody';
import { createSettingsDeclarationAction, isBuiltInLocalSettingMutation, readSettingsDeclarationOperation } from './settingsDeclarationAction';
import { executeUiApprovalProfileChange, readApprovalProfileCatalog, readBoundApprovalProfile } from '@/sync/engine/settings/approvalProfileCatalog';
import { createAtmosphereSettingServices } from './atmosphereSettingServices';
import { createSettingsOwnerActionExecutor } from './settingsOwnerActionExecutor';
import { getAutomationSettings, updateAutomationSettings } from '@/sync/api/automations/apiAutomations';
import { createScmDiffSummarySettingsCatalogReader } from './scmDiffSummarySettingsCatalog';
import { createAppShellAction } from './appShellAction';
import { executeDesktopAppWindowClientAction } from './desktopAppWindowActionDispatch';
import { isDesktopHost } from '@/utils/platform/desktopHost';
import { createNotificationConfigurationAction } from './notificationConfigurationAction';
import { createBugReportSubmitAction } from './bugReportSubmitAction';
import { executeAppUpdateAction } from '@/updates/appUpdateActionRuntime';
import { createUpdatesAction, readCurrentMachineUpdateItem } from '@/updates/updatesActionRuntime';
import { startMachineAgentItemUpdate } from '@/updates/machineUpdateRuns';
import { observeMachineAgentInstallJobCancellation, startAgentInstallJob } from '@/agents/machineAgents/installJobs/installJobStore';
import { executeExternalSessionBrowseAction, readExternalSessionMaterializeMachine, type ExternalSessionBrowseActionOptions } from './externalSessionBrowseAction';
import { ExternalSessionMaterializeActionInputV1Schema } from '@happier-dev/protocol/sessions/external/operationActionSchemasV1';
import { createUiConnectedServiceAction } from './connectedServiceActionDeps';
import { createUiUsageActionPorts } from './usageActionDeps';
import { createUiPublicProfileActionPorts } from './publicProfileActionDeps';
import { createUiUsageSourceActionPort } from './usageSourceActionDeps';
import { createUiScmAction } from './scmActionDeps';
import { createUiFilesystemAction, resolveUiFilesystemTransferCustodyFailure } from './filesystemActionDeps';
import { createUiProjectDefinitionAction } from './projectDefinitionActionDeps';
import { createUiProjectAction } from './projectActionDeps';
import { resolveSettingsHost, settingsHosts } from '@/components/settings/catalog/settingDeclarations';
import { readSettingsPageGate } from '@/components/settings/catalog/pageCatalog';
import { executeCommandPaletteAction } from '@/components/appShell/commandPalette/commandPaletteActionRuntime';
import { executeFindAction } from '@/keyboard/findActionRuntime';
import { executePromptPickerOpenAction, executePromptPickerAction } from '@/components/sessions/agentInput/commandMenu/promptPickerActionRuntime';
import { executePromptHistoryAction } from '@/components/sessions/agentInput/commandMenu/promptHistoryActionRuntime';
import { executeSessionMessagePinsAction } from './sessionMessagePinsAction';
import { invokeNextPendingRequest } from '@/activity/source/pendingNavigationRuntime';
import { executeApiTokenAction, type ApiTokenActionTransport } from './apiTokenActionTransport';
import { createMachinePoolActionClient, MachinePoolActionError } from '@/sync/api/machines/machinePoolActions';
import { createMachinePresetActionClient, MachinePresetActionError } from '@/sync/api/machines/managedMachinePresets';
import { MANAGED_GET_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { createManagedMachineActionClient, ManagedMachineActionError, type ManagedMachineGetBatchMember } from '@/sync/api/machines/managedMachineActions';
import { executeManagedMachineNativeAction, isManagedMachineRetainedControlAction, prepareUiManagedPresetAcquire } from '@/sync/api/machines/managedMachineOrigination';
import { executeUiManagedMachinePresetCapture, executeUiManagedProvisionerList, prepareUiManagedProvisionerAdmission } from './managedProvisionerAction';
import { readMachinePresetCaptureSetupV1 } from '@happier-dev/cli-common/machines/managed';
import { prepareUiManagedMachineWake } from './managedMachineWakePreparation';
import { executeUiMachinePresetArchive, resolveUiMachinePresetArchiveExecutionTarget } from './machinePresetArchive';
import { MACHINE_PRESET_ARCHIVE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/machinePresetActionIdsV1';
import { readManagedMachineReadForSnapshot } from '@/sync/ops/machines/machinePresetCollectionClient';
import type { ManagedMachineReadSnapshotV1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { subscribeActionOperationByRequestId } from '@/sync/domains/actionOperations/subscribeActionOperationByRequestId';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';
import { createUiManagedMachineReferenceReader, createUiMachineDeploymentReferenceReader } from './managedMachineReferenceDeps';
import { resolveActionOriginationPreferenceFailureV1 } from '@happier-dev/protocol/actions/executor/actionOriginationPreferences';
import { unwrapManagedMachineReadV1, isManagedPresetAcquireInputV1, ManagedMachineActionIdV1Schema, ManagedMachineActionInputSchemasV1, type ManagedMachineActionIdV1, type ManagedMachineActionOutputV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { createUiEphemeralRunnerAction } from './ephemeralRunnerAction';
import { writeUiSessionStateField } from '@/sync/state/engine';
import { admitDeclaredSessionVoicePreferenceV1, readBuiltInSessionVoiceDeclarationV1 } from '@happier-dev/protocol/sessions/instructions/sessionVoicePreferenceV1';
import { createDefaultVoiceProviderRegistry } from '@/voice/registry/defaultRegistry';
import { createUiExecutionRunActionDeps } from './executionRunActionDeps';
import { createUiSessionDeleteAction } from './sessionDeleteAction';
import { createMachineConnectionActionDeps } from './machineConnectionActionDeps';
import {
    forkSession as forkSessionOp,
    rollbackSessionCheckpointCode as rollbackSessionCheckpointCodeOp,
    sessionStopWithServerScope,
    sessionArchiveWithServerScope,
    sessionUnarchiveWithServerScope,
    sessionRespondToPermission,
    sessionRespondToUserAction,
    sessionAbort,
    sessionSwitch,
    resumeSession,
} from '@/sync/ops/sessions';
import { canDeliverHeldInputByResume, canUseDirectPendingDeliveryActions } from '@/components/sessions/pending/pendingMessageVisualState';
import { isSessionHeldByPersonStop } from '@/sync/domains/session/control/sessionStopHold';
import { readSessionAutoResumeRefusalV1, resolveSessionResumeControlIntent } from '@happier-dev/protocol/sessions/metadata/sessionExplicitStopV1';
import { buildResumeSessionBaseOptionsFromSession } from '@/sync/domains/session/resume/resumeSessionBase';
import { resolveConfiguredAcpBackendId } from '@/agents/runtime/resumeCapabilities';
import { buildResumeCapabilityOptionsFromUiState, buildResumeSessionExtrasFromUiState } from '@/agents/registry/registryUiBehavior';
import { getPermissionModeOverrideForSpawn } from '@/sync/domains/permissions/permissionModeOverride';
import { applyPermissionModeSelectionEffect } from '@/sync/domains/permissions/permissionModeApply';
import { isPermissionMode } from '@/sync/domains/permissions/permissionTypes';
import { loadSessionPermissionModes, loadSessionPermissionModeUpdatedAts, saveSessionPermissionModes,
  saveSessionPermissionModeUpdatedAts } from '@/sync/domains/state/sessionPersistence';
import { captureSessionDraftCurrentness, clearSessionDraftCurrentnessLocal, writeExistingSessionDraft } from '@/sync/ops/sessionDrafts/sessionDraftRepository';
import { nowServerMs } from '@/sync/runtime/time';
import { getModelOverrideForSpawn } from '@/sync/domains/models/modelOverride';
import { resolveBackendTargetKeyV2 } from '@/agents/backendCatalog/backendTargetKeyV2';
import { ensureAgentInstallablesBackground } from '@/capabilities/ensureAgentInstallablesBackground';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { readAgentScopedPluginSettingsSnapshot } from '@/agents/registry/agentScopedPluginSettings';
import { readSessionSnapshotForAuthority, SessionSnapshotReadError } from '@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority';
import { getSessionRunnerRuntimeStatusSnapshotResult, restartSessionRunnerForProviderBindingChange, restartSessionRunnerOnCurrentRuntime } from '@/sync/ops/sessionRunnerRestart';
import { runWithServerRequestAuthorityForServerAccountScope } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import {
  preflightWorkspaceDestinationReplacement,
  startSessionHandoff as startSessionHandoffOp,
} from '@/sync/ops/sessionHandoffs';
import { SessionHandoffSourceStoppedV1Schema } from '@happier-dev/protocol/sessions/control/handoff/handoffStatus';
import { createWorkspaceSyncRelationshipOnController, observeWorkspaceSyncRelationshipCreationOnController } from '@/sync/ops/workspaceSyncRelationshipCreateRpc';
import { forwardHandoffTargetReplacementApprovalV1 } from '@happier-dev/protocol/sessions/control/handoff/handoffTargetReplacementApprovalV1';
import { listWorkspaceSyncRelationshipsOnController } from '@/sync/ops/workspaceSyncRelationshipsListRpc';
import { createUiWorkspaceSyncReadActionDeps } from './workspaceSyncReadActionDeps';
import {
  changeSyncOnSharedController,
  disableWorkspaceSyncRelationship,
  enableWorkspaceSyncRelationship,
  flushWorkspaceSyncRelationship,
  settleWorkspaceSyncConflict,
  terminatePersistedWorkspaceSyncRelationship,
} from '@/sync/ops/workspaceSync';
import { sessionRpcWithServerAccountScope, sessionRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedSessionRpc';
import { createApprovalArtifactAccess } from './approvalReading';
import { importBrowserProfileLoginsInContext } from './browserProfileLoginsImport';
import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { projectSessionCreationTargetPreparationFailureV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationTargetPreparationV1';
import { createUiSessionSpawnNewDirectoryApprovalPreflight, dispatchSessionSpawnNewWithManagerPreparation, joinPendingSessionSpawn } from './sessionSpawnNewAction';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import {
  authorizeMemorySessionRange,
  authorizeMemorySearchResult,
  captureMemorySearchSessionReadAuthority,
  readMemorySearchSessionForServerScope,
  readMemorySearchSessionHydrationConcurrencyLimit,
} from '@/sync/domains/memory/hydrateMemorySearchSessionTargets';
import { voiceSessionManager } from '@/voice/session/voiceSession';
import { VOICE_AGENT_GLOBAL_SESSION_ID } from '@/voice/agent/voiceAgentGlobalSessionId';
import { teleportVoiceAgentToSessionRoot } from '@/voice/agent/teleportVoiceAgentToSessionRoot';
import { storage } from '@/sync/domains/state/storage';
import { readRememberedEngineSelection } from '@/sync/domains/session/authoring/rememberedEngineSelections';
import { resolveVisibleMachinesForActiveServerFromState } from '@/sync/store/domains/machines/resolveMachinesForActiveServerFromState';
import { chooseSharedSessionQuestionMachine, resolveSharedSessionQuestionRunner } from './sharedSessionSideQuestion';
import { resolveLocalFeaturePolicyEnabled } from '@/sync/domains/features/featureLocalPolicy';
import { resolveSessionForkReplayOptions } from '@/sync/domains/sessionFork/resolveSessionForkReplayOptions';
import { forksSessionByRecap } from '@/sync/domains/sessionFork/forkUiSupport';
import { resolveForkFromMessageSemantics } from '@/sync/domains/sessionFork/forkFromMessageSemantics';
import { SPAWN_SESSION_ERROR_CODES } from '@happier-dev/protocol/spawnSession';
import { isSessionReplayEnabled } from '@happier-dev/protocol/sessions/fork';
import { resolveSelectedForkMessageBoundary, type SessionForkPoint } from '@happier-dev/protocol/sessions/forkPoint';
import { FIRST_PROMPT_FORK_STRATEGY } from '@happier-dev/protocol/sessions/metadata/sessionForkV1';
import { resetVoiceAgentPersistenceState } from '@/voice/persistence/resetVoiceAgentPersistenceState';
import {
  areServerProfileIdentifiersEquivalent,
  getServerProfileById,
  resolveServerProfileForPortableIdentity,
  resolveServerProfileScopeIdForIdentifier,
} from '@/sync/domains/server/serverProfiles';
import type { ArtifactHeader } from '@/sync/domains/artifacts/artifactTypes';
import { openSessionForVoiceTool } from '@/voice/tools/actionImpl/openSession';
import { resolveVoiceActionSessionReferenceFromAdmittedCorpus } from '@/voice/tools/actionImpl/resolveVoiceActionSessionReference';
import { acquireAdmittedSessionReferenceCorpusOptions } from '@/voice/tools/actionImpl/admittedSessionReferenceCorpus';
import { normalizeSessionAddress } from '@/sync/domains/session/sessionAddress';
import { setPrimaryActionSessionId, setTrackedSessionIds } from '@/voice/tools/actionImpl/sessionTargets';
import { listSessionsForVoiceTool } from '@/voice/tools/actionImpl/sessionList';
import { createUiSessionRead } from './sessionReadAction';
import { getSessionActivityForVoiceTool } from '@/voice/tools/actionImpl/sessionActivity';
import {
  getSessionRecentMessagesForVoiceTool,
  getSessionTranscriptForVoiceTool,
} from '@/voice/tools/actionImpl/sessionRecentMessages';
import { listRecentPathsForVoiceTool } from '@/voice/tools/actionImpl/pathsListRecent';
import { projectProjectListV1 } from '@happier-dev/protocol/workspaces';
import { projectUsageOptionFacts } from '@happier-dev/protocol/usage/usageFilterOptions';
import { listProjectsForActions } from './listProjects';
import { createUiProjectPagesList } from './projectPagesAction';
import { PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1, PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { createProjectSourceActionDeps, type ListedProjectSourceRequirements } from '@/sync/api/projects/projectSourceActions';
import { createUiProjectSourceRecipientDelivery } from '@/sync/api/deployments/deploymentContentRecipients';
import { createUiProjectSessionDefaultsActionDeps, createUiManagedSessionDefaultsContextLoader } from '@/sync/api/projects/projectSessionDefaultsActions';
import { openPersonSessionStartV1, prepareSessionStartActionInvocationV1 } from '@happier-dev/protocol/actions/executor/agentStartAdmission';
import { createUiPrepareSessionSpawnNewInput } from './prepareSessionSpawnNewInput';
import { resolveBundledAgentIdFromContributionIdentity } from '@/agents/catalog/catalog';
import { VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE } from '@/voice/agent/projectVoiceConfiguredAgentTarget';
import { resolveConnectedServicesLaunchAuthWithInventory } from '@happier-dev/protocol/connect/resolveConnectedServicesLaunchAuthV1';
import { resolveSpawnConnectedServicesSelectionInContext, listSpawnConnectedServicesInContext } from './agentInventoryActionDeps';
import { createProjectSourceTeamMoveDeps, type ProjectSourceTeamMoveRevealApiToken } from '@/sync/api/projects/projectSourceTeamMove';
import { createUiDeploymentActionDeps, createUiDeploymentWorkspaceMachineReader, isDeploymentActionFailure, recoverUiDeploymentActionResult, resolveKnownDeploymentDataSizeMachineId } from '@/sync/api/deployments/deploymentActions';
import { DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1, DEPLOYMENT_ROLLBACK_ACTION_ID_V1, isDeploymentAccountMachineTransportActionIdV1, isDeploymentActionIdV1, isDeploymentMembershipActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { isDeploymentEnvironmentPlacementActionV1, resolveDeploymentEnvironmentExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentActionInputSchemasV1, DeploymentEnvironmentGetResultV1Schema, DeploymentMoveToRepositoryInputV1Schema, resolveDeploymentMoveToRepositoryExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTemplateInstantiateInputV1Schema, resolveDeploymentTemplateExecutionMachineIdV1 } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { canUsePrivateProjectAccountAction, createUiProjectAccountRowsClient } from '@/sync/api/projects/projectAccountRowsClient';
import { setProjectVisibilityV1 } from '@happier-dev/protocol/projects/projectVisibilityV1';
import { updateProjectOrganizationV1 } from '@happier-dev/protocol/projects/projectOrganizationV1';
import { setProjectSetupV1 } from '@happier-dev/protocol/projects/projectSetupSetV1';
import {
  listPromptInvocationsForActions,
  resolvePromptInvocationForActions,
} from './resolvePromptInvocations';
import { listSpawnProfilesForActions } from './listSpawnProfiles';
import { readUiProfileCatalogSnapshot } from '@/sync/domains/profiles/aiLaunchProfileCollection';
import {
  listAgentConfigOptionsForActions,
  listAgentSessionModesForActions,
  listSpawnConnectedServicesForActions,
  resolveSessionSpawnAgentInventorySelectionForActions,
  resolveAgentInventoryProbeTarget,
} from './agentInventoryActionDeps';
import { probeAgentModelsForActions, type AgentInventoryProbeTarget } from './agentInventoryProbe';
import { listMachinesForVoiceTool } from '@/voice/tools/actionImpl/machinesList';
import { listServersForVoiceTool } from '@/voice/tools/actionImpl/serversList';
import { resolveHomeDisplayLabel } from '@/components/settings/server/homeDisplayName';
import { listReviewEnginesForVoiceTool } from '@/voice/tools/actionImpl/reviewEnginesList';
import { listAgentBackendsForVoiceTool, listAgentModelsForVoiceTool } from '@/voice/tools/actionImpl/agentCatalogList';
import { createReviewCommentsHttpActionExecutor, resolveReviewCommentEventStorageContext } from '@/sync/domains/reviews/comments/api';
import { createReviewHumanHttpActionExecutor } from '@/sync/domains/reviews/humanApi';
import { isReviewHumanActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { REVIEW_COMMENT_RESOURCE_COMMITMENT_DOMAIN_V1 } from '@happier-dev/protocol/reviews/comments/content';
import { createPluginPermissionGrantHttpActionExecutor } from '@/sync/domains/plugins/permissions/api';
import { createPluginWebhookEndpointHttpActionExecutor } from '@/sync/api/plugins/webhooks/endpointActions';
import { sessionFollowAction } from '@/sync/api/session/sessionFollowApi';
import { readSessionFollowRuleInputs, type SessionFollowReadInputs } from '@/sync/api/session/sessionFollowRulesApi';
import { prepareSessionFollowSourceKey } from '@/components/sessions/follow/prepareSessionFollowSourceKey';
import { sessionReadStateAction } from '@/sync/api/session/sessionReadStateAction';
import { executeSessionAttentionSetAction, setSessionAttentionStandings } from '@/sync/ops/sessionOrganization/setSessionAttentionStanding';
import { createSessionManagerAction } from '@/sync/api/session/sessionManagerAction';
import { createSessionBoardActionAdapter, prepareSessionBoardItemForUi } from '@/sync/api/session/sessionBoardActions';
import { getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { readNewWorkFeatureAdmission } from './newWorkFeatureAdmission';
import { isRuntimeFeatureEnabled } from '@/sync/domains/features/featureDecisionInputs';
import { resolveRuntimeFeatureDecisionFromSnapshot } from '@/sync/domains/features/featureDecisionRuntime';
import { sync } from '@/sync/sync';
import { executeListReorderAction } from './listReorderAction';
import { executeTodoSessionLinkAction } from './todoSessionLinkAction';
import { executeInternalTaskHostAction } from './internalTaskAction';
import { createHomeDomainActionExecutorForScope } from '@/sync/api/home/homeDomainActions';
import { createUiPersonalSavedSecretActionExecute } from '@/sync/ops/settings/personalSavedSecretActionHost';
import { createSessionOrganizationResourceAction, isSessionOrganizationResourceAction } from '@/sync/ops/sessionOrganization/sessionOrganizationAction';
import { createUiTeamCredentialUsageExportAction } from '@/sync/ops/teams/teamCredentialUsageExportAction';
import { createApprovalArtifact, writeApprovalRequestArtifact } from './approvalArtifactWriter';
import { publishUiSessionStateFieldToMetadata } from '@/sync/state/publishField';
import { SESSION_CONTEXT_USAGE_REFRESH_OPTION_ID } from '@happier-dev/protocol/sessions/control/sessionConfigOptionV1';
import { publishAcpSessionModeOverrideToMetadata } from '@/sync/state/acpSessionModeOverridePublish';
import { createUiPromptLibraryArtifactStore, withUiPromptLibraryArtifactStore, withUiPromptLibraryArtifactReader } from '@/sync/ops/promptLibrary/promptLibraryArtifactStore';
import { admitSessionContextIntentV1 } from '@happier-dev/protocol/sessions/context/sessionContextV1';
import { installPromptRegistryItemInLibrary, type PromptLibraryArtifactStore } from '@happier-dev/protocol/prompts/library/promptLibraryActionOperations';
import { REGISTRY_ACTION_OUTPUT_SCHEMAS_V1 } from '@happier-dev/protocol/registries';
import type { CurrentProjectedAgentCapabilities } from '@/agents/backendCatalog/currentAgentCapabilities';
import { completeSessionForkNavigation } from '@/sync/domains/sessionFork/completeSessionForkNavigation';
import { readMachineControlTargetForSession, readMachineControlTargetForSessionAuthority } from '@/sync/ops/sessionMachineTarget';
import { createUiTriggerSessionResolver, createUiWorkflowAction, deferUiWorkflowActionAutomationChecks, readUiWorkflowRoleSelection } from './workflowActionDeps';
import type { WorkflowTriggerArmingPreset } from '@/sync/domains/workflows/triggerArmingCustody';
import { normalizeWorkflowActionThrownError } from '@happier-dev/protocol/actions/executor/workflowAccountActions';
import { getAutomationDefinition } from '@/sync/api/automations/apiAutomations';
import {
  WorkflowTriggerAddRequestV1Schema, WorkflowTriggerUpdateRequestV1Schema,
} from '@happier-dev/protocol/workflows/triggers/workflowTriggerActionsV1';
import { formatMachineAgentExecutionState } from '@/components/machines/agents/machineAgentCopy';
import { createUiOccurrenceAction } from './occurrenceAction';
import { createUiNotificationActionDeps } from './notificationActionDeps';
import { createPlanActionDeps } from './planActionDeps';
import {
  resolveSessionActionDefaultBackend,
  resolveSessionActionDefaultTarget,
} from '@/sync/domains/session/resolveSessionActionDefaultBackend';

import {
  isRequestedSessionModeSupported,
  isSessionModeActionAvailable,
  normalizeRequestedSessionModeId,
  resolveSessionModeActionControl,
  serializeSessionModeActionOptions,
} from './sessionModeActionSupport';
import {
  createDefaultRuntimeActionExecutor,
  type CreateDefaultRuntimeActionExecutorInput,
} from './defaultRuntimeActionExecutor';
import { acknowledgeSessionCrewUpdateV1, hasSessionCrewUpdateSourceV1, readSessionRolesV1 } from '@happier-dev/protocol/prompts/roles/sessionRolesSnapshot';
import { readSessionOwnerMetadataView, SESSION_OWNER_METADATA_PROJECTION } from '@/sync/domains/session/readSessionOwnerMetadataView';
import { projectPickedSessionProviderSecretsV1 } from '@happier-dev/protocol/sessions/creation/restrictedSessionStartValuesV1';
import { selectProviderConnectionForActionV1 } from '@happier-dev/protocol/providers/connections/selectedConnectionV1';
import { readProviderCatalogInContext } from '@/sync/api/account/apiProviderCatalog';
import { createUiActionExecutionOriginContextPreparer } from './prepareActionExecutionOriginContext';
import { executeAccountPluginDataEraseAction } from '@/sync/domains/plugins/settings/accountPluginDataEraseAction';
import { createPluginExecutionOriginActionDeps } from './pluginExecutionOriginActionDeps';
import { createUiPluginSettingsAdministrationAction } from './pluginSettingsAdministrationAction';
import { invokeScopeAction } from './scopeActionFamily';
import { invokeDiagnosticAction } from '@/components/settings/diagnosis/diagnosticsActionRuntime';
import { signOutEverywhere } from '@/sync/api/account/signOutEverywhere';
import { listAccountSignIns, revokeAccountSignIn, revokeLegacyAccountSignIns } from '@/sync/api/account/accountSignIns';
import { DaemonLocalServiceLauncherSnapshotResponseV1Schema } from '@happier-dev/protocol/local/services/launcher/v1';
import { MachineServiceControlResultV1Schema } from '@happier-dev/protocol/actions/specs/machine/services';
import { invalidateLocalServiceLauncherStores } from '@/sync/domains/local/services/launch/sharedStore';
import {
    createCurrentAccountApiToken,
    listCurrentAccountApiTokens,
    revokeAllCurrentAccountApiTokens,
    updateCurrentAccountApiToken,
    revokeCurrentAccountApiToken,
} from '@/sync/api/account/apiTokens';
import {
  enrollAccountPassword,
  fetchAccountSecurity,
  requestAccountSignInEmailChange,
  submitAccountPasswordChange,
  submitAccountPasswordRemove,
} from '@/sync/api/auth/accountSecurity';

/**
 * Scope retirement discards Account-owned result content but cannot undo a sent
 * write, so the invocation reports back the exact packet the adapter froze for
 * this Home and Session before dispatch. Nothing else can be an `outcome_unknown`
 * answer: without that packet there is no ambiguous write to reconcile, and the
 * retirement stays a definite refusal.
 */
export function projectRetiredSessionBoardActionFailure(input: Readonly<{
  actionId: SessionBoardActionIdV1;
  mutationDispatched: boolean;
  retirementStatus: string;
  recoveryDetails: SessionBoardOutcomeUnknownDetailsV1 | null;
}>): SessionBoardActionFailureV1 {
  if (!input.mutationDispatched || !input.recoveryDetails) {
    // The Session read also hides Sessions the caller cannot access. Board Actions report that admission failure as forbidden.
    const code = input.retirementStatus === 'not_found' ? 'session_board_forbidden' : input.retirementStatus;
    return projectSessionBoardAdapterFailureV1({ code }, 'forbidden', input.actionId);
  }
  return {
    ok: false,
    errorCode: 'outcome_unknown',
    error: 'outcome_unknown',
    details: input.recoveryDetails,
  };
}

  type OpenSessionOptions = Readonly<{ serverId?: string | null; query?: Readonly<Record<string, string>> }>;

function canChangeAccountEncryptionModeOnHome(
  { snapshot, settings, mode }: Pick<Parameters<typeof resolveRuntimeFeatureDecisionFromSnapshot>[0], 'snapshot' | 'settings'> & Readonly<{ mode: 'plain' | 'e2ee' }>,
): boolean {
  return canChangeAccountEncryptionMode({
    storagePolicy: snapshot.status === 'ready' ? snapshot.features.capabilities.encryption.storagePolicy : null,
    accountOptOut: resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'encryption.accountOptOut', settings, snapshot })?.state === 'enabled',
    mode,
  });
}

function projectSessionModelTransitionFailure(transition: Extract<SessionModelTransitionResultV1, { ok: false }>) {
  return {
    ok: false as const,
    errorCode: transition.status,
    error: transition.status,
    details: transition,
  };
}

function projectSessionInteractionRpcResult(result: unknown): unknown {
  return result === undefined || result === null ? { ok: true } : result;
}

function projectSessionInteractionRpcFailure(error: unknown) {
  const errorCode = readRpcFailureCode(error);
  if (!errorCode) throw error;
  return { ok: false, errorCode, errorMessage: error instanceof Error ? error.message : errorCode };
}

export { resolveApprovalReplayRoute, type ApprovalReplayRoute } from './approvalReplayRoute';

export function isApprovalExecutionOriginCurrentForAccountContext(input: Readonly<{
  origin: Readonly<{
    serverId: string;
    serverIdentityId?: string;
    accountId?: string;
  }>;
  accountServerId: string;
  accountId: string;
  reportStale?: (reason: ApprovalStaleReason) => void;
}>): boolean {
  const stale = (reason: 'account_changed' | 'home_changed') => { input.reportStale?.(reason); return false; };
  if (input.origin.accountId && input.origin.accountId !== input.accountId) return stale('account_changed');
  const serverIdentityId = input.origin.serverIdentityId?.trim() ?? '';
  if (serverIdentityId) {
    const resolution = resolveServerProfileForPortableIdentity(serverIdentityId);
    return resolution.kind === 'resolved'
      && resolution.profile.serverIdentityId?.trim() === serverIdentityId
      && areServerProfileIdentifiersEquivalent(resolution.profile.id, input.accountServerId) || stale('home_changed');
  }
  return areServerProfileIdentifiersEquivalent(input.origin.serverId, input.accountServerId) || stale('home_changed');
}

export async function replayApprovalRequestAtExactDaemon(input: Readonly<{
  artifactId: string;
  decision: 'approve' | 'reject';
  executionTarget: Readonly<{
    /** Current-device profile id used only to route the RPC transport. */
    serverId: string;
    machineId: string;
    /** Stable Home identity used by the daemon to fail closed on a wrong route. */
    serverIdentityId?: string;
    /** Immutable creator-local profile id retained as replay currentness evidence. */
    originServerId?: string;
  }>;
  signal?: AbortSignal;
}>): Promise<unknown> {
  return readMachineActionRpcResult(await machineRpcWithServerScope({
    serverId: input.executionTarget.serverId,
    machineId: input.executionTarget.machineId,
    method: RPC_METHODS.APPROVAL_REQUEST_DECIDE,
    // The approved Action owns its execution lifetime after bounded setup.
    operationTimeoutMs: null,
    payload: {
      artifactId: input.artifactId,
      decision: input.decision,
      ...(input.executionTarget.serverIdentityId
        ? { serverIdentityId: input.executionTarget.serverIdentityId }
        : {}),
      ...(input.executionTarget.originServerId
        ? { originServerId: input.executionTarget.originServerId }
        : {}),
    },
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  }));
}

/**
 * Routes an already decided built-in Approval Artifact to its exact daemon.
 * No decision or authority crosses this private transport.
 */
export async function replayApprovedApprovalRequestAtExactDaemon(input: Readonly<{
  artifactId: string;
  executionTarget: Readonly<{
    /** Current-device profile id used only to route the RPC transport. */
    serverId: string;
    accountId?: string;
    machineId: string;
    /** Stable Home identity retained by the replay route; not part of this payload. */
    serverIdentityId?: string;
    /** Immutable creator-local profile id retained by the replay route; not part of this payload. */
    originServerId?: string;
  }>;
  signal?: AbortSignal;
}>): Promise<ActionExecuteResult> {
  return readMachineActionRpcResult(await machineRpcWithServerScope<ActionExecuteResult, Readonly<{ artifactId: string }>>({
    serverId: input.executionTarget.serverId,
    ...(input.executionTarget.accountId ? { accountId: input.executionTarget.accountId } : {}),
    machineId: input.executionTarget.machineId,
    method: RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED,
    operationTimeoutMs: null,
    payload: { artifactId: input.artifactId },
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  }));
}

export type UiSessionTargetPreview = SessionTargetPreviewV1;
type UiProtocolActionExecutor = Pick<ReturnType<typeof createActionExecutor>, 'prepare' | 'execute' | 'replayApprovedApprovalRequest' | 'executeAdmittedClientAction'> & Readonly<{
  executeConfirmed: ReturnType<typeof createActionExecutor>['execute'];
  /** Read-only selector preparation; creates neither an effect nor an approval. */
  previewSessionTargets: (target: SessionTargetSelectorV1, context?: ActionExecutorContext) => Promise<UiSessionTargetPreview>;
}>;

type SessionArchiveInvocation = {
  readonly inherited?: SessionArchiveOperation;
  readonly owned: SessionArchiveOperation[];
  readonly includeReportStops: boolean;
  readonly reportLead?: SessionAddress;
};

function createSessionArchiveInvocation(
  actionId: ActionId | undefined,
  input: unknown,
  inherited: SessionArchiveOperation | undefined,
  serverId: string,
  defaultSessionId?: string | null,
): SessionArchiveInvocation | undefined {
  if (actionId !== 'session.archive') return undefined;
  // Archive's canonical input names one lead; its catalog has no selector fanout.
  // Contextual defaults and an enclosing UI flow already carry the same exact target.
  const parsed = SessionArchiveActionInputV1Schema.safeParse(input);
  const sessionId = parsed.success ? parsed.data.sessionId : inherited?.sessionId ?? defaultSessionId;
  return { inherited, owned: [],
    includeReportStops: input !== null && typeof input === 'object' && 'alsoArchiveReports' in input && input.alsoArchiveReports === true,
    reportLead: sessionId ? resolveSessionArchiveAddress({ serverId, sessionId }) ?? undefined : undefined };
}

function finishSessionArchiveInvocation(invocation: SessionArchiveInvocation | undefined): void {
  for (const operation of invocation?.owned ?? []) storage.getState().finishSessionArchive(operation);
}

type VoiceActionExecutorBinding = Readonly<{
  /** Working Session from the Voice host, captured or resolved at admission; null means Home Voice. */
  sessionAddress: SessionAddress | null | (() => Promise<SessionAddress | null>);
  /** Host-owned Voice Run admission; never read from Action input or remote context. */
  readInvocation?: () => import('@happier-dev/protocol/sessions/creation/externalActionRequesterInvocationBaseV1').ExternalActionRequesterInvocationBaseV1 | undefined;
}>;

/** Ports share the invocation's captured Account and open on first use. */
function deferActionPort<T>(create: () => T): () => T {
  let port: T | undefined;
  return () => port ??= create();
}

  function buildDefaultActionExecutor(opts?: Readonly<{
  admittedVoiceBinding?: VoiceActionExecutorBinding;
  /** Mounted draft destination; Action policy and draft settlement remain canonical. */
  sessionAuthoringPresentation?: import('@/components/sessions/new/newSessionSeedNavigation').SessionAuthoringPresentation;
  /** One mounted browser gesture. Only an admitted Action that copies supplies its text. */
  writeReservedClipboardText?: (text: string) => Promise<boolean>;
  /** A mounted draft invokes its children through the ordinary captured Account executor. */
  useCapturedWorkflowDraftChildren?: true;
  /** One captured Voice editor intent; never serialized into Action input or approval. */
  voiceSettingsEdit?: import('@/components/settings/catalog/settingDeclarations').SettingsMutationServices['voiceSettingsEdit'];
  /** One local transcript selection. Message bodies never enter Action input or custody. */
  loadedTranscriptSelection?: Readonly<{
    sessionId: string;
    messages: readonly import('@happier-dev/session-core/messages').Message[];
  }>;
  /** Mounted History delivery; the consumer retains Account binding and delete-wins ownership. */
  voiceHistory?: import('@/voice/history/voiceHistoryActions').VoiceHistoryActionPorts;
  /** Originating message presentation, private to this speech invocation. */
  voiceSpeechSource?: import('@/voice/backends/tts/localVoiceTtsProviderControllers').VoiceReadAloudSource;
  /** Mounted model-pack progress presentation; Action policy owns admission. */
  voiceModelPackPresentation?: import('@/components/settings/catalog/settingDeclarations').SettingsMutationServices['voiceModelPackPresentation'];
  /** Captured profile candidate; Settings admission remains in the shared executor. */
  publicProfileAtmosphereDraft?: import('@/components/settings/catalog/settingDeclarations').SettingsMutationServices['publicProfileAtmosphereDraft'];
  /** One mounted Project intent; the Settings owner applies it to the fresh row after admission. */
  projectAtmosphereEdit?: import('@/components/settings/catalog/settingDeclarations').SettingsMutationServices['projectAtmosphereEdit'];
  /** Fresh invocation's exact Session admission objects; never serialized or shared by cached executors. */
  archiveInvocation?: SessionArchiveInvocation;
  managedMachineGetBatchMember?: ManagedMachineGetBatchMember;
  /** Private HTTP Artifact delivery for the mounted Deployment inventory. */
  deliverDeploymentInventoryArtifacts?: import('@/sync/api/deployments/deploymentActions').DeploymentInventoryArtifactDelivery;
  debounceRegistryQuery?: true;
  workflowTriggerArmingPreset?: WorkflowTriggerArmingPreset;
  newWorkflowTriggerId?: AutomationTriggerId;
  /** Admitted for one preset Save and consumed by its host-only Action preparation. */
  admittedPresetAuthorCensus?: Parameters<typeof prepareUiManagedProvisionerAdmission>[2];
  /** Private presentation leaf for this invocation; never enters Action custody. */
  openRoute?: (route: string) => void | Promise<void>;
  /** Mounted template editor presentation; Action admission remains executor-owned. */
  openBotTemplate?: (input: import('@happier-dev/protocol/bots/templates/botTemplateActionsV1').BotTemplateOpenInputV1) => void | Promise<void>;
  /** Parsed link release retained by this mounted recipient invocation. */
  /** Mounted output host presentation; admission and operation lookup remain Action-owned. */
  actionOperationOpenOutput?: (address: Readonly<{ serverId: string; machineId: string; operationId: string; operation: ActionOperationSnapshotV1 }>) => void | Promise<void>;
  /** Surface-local custody notification, fired only by the admitted Provider RPC transport. */
  onProviderRpcDispatched?: () => void;
  /** Surface-local notification fired by the admitted SCM terminal just before its Machine RPC, after any in-place confirmation. */
  onScmDispatched?: () => void;
  /** Private native presentation; only the canonical Action policy decides whether to ask. */
  presentUserActionConfirmation?: NonNullable<ActionExecutorDeps['presentUserActionConfirmation']>;
  defaultUiConfirmationActionId?: ActionId;
  /** The originating App view presents the destination Setup owner's review. */
  reviewProjectServiceMoveSetup?: import('./moveServiceFromDevice').ReviewProjectServiceMoveSetup;
  /** Retire a mounted native review before decision without interrupting an admitted effect. */
  nativeConfirmationSignal?: AbortSignal;
  presentReissuedApiToken?: ProjectSourceTeamMoveRevealApiToken;
  /** An explicitly admitted API-token transport; Home owns grants and approvals. */
  apiTokenAction?: ApiTokenActionTransport;
  /** Private Machine reverse-RPC continuation: admission/approval happened in the daemon. */
  admittedClientActionId?: ActionId;
  /** Runs a client-local effect after the accepted result has been sent. */
  afterClientActionResponse?: (effect: () => Promise<void>) => void;
  /** The daemon still awaiting that continuation; its Session caller's Workflow children return there. */
  admittedClientActionParent?: AdmittedClientActionParent;
  resolveServerIdForSessionId?: (sessionId: string) => string | null;
  resolveServerNameForSessionId?: (sessionId: string) => string | null;
  openSession?: (sessionId: string, options?: OpenSessionOptions) => void | Promise<void>;
  runtimeActions?: CreateDefaultRuntimeActionExecutorInput;
  /** Source rows from one mounted catalog read, used only by the setup requirements Action. */
  listedProjectSourceRequirements?: ListedProjectSourceRequirements;
  /** Native/process task transport for local client Actions; admission stays with this executor. */
  homeRuntimeRunner?: SystemTaskRunner;
  /** Mounted presentation only; the existing blocking executor retains input and decision custody. */
  onBlockingApprovalPending?: (input: Readonly<{ artifactId: string; scope: ServerAccountScope;
    signal?: AbortSignal; voiceApprovalGuidance?: VoiceApprovalGuidance }>) => void;
  /** A sent message whose answer this call now waits for. */
  onSessionReplyAwaited?: (signal?: AbortSignal) => void;
  /** Exact mounted invocation whose intent must remain live through shared approval. */
  hostActionApprovalLifetime?: Extract<NonNullable<ActionExecutorDeps['hostActionApprovalLifetime']>, { actionId: ActionId }>;
  /** Exact mounted view command target; policy and raw terminal remain canonical. */
  scopeActionOwner?: import('./scopeActionFamily').MountedScopeActionOwner;
  /** Original mounted Pending editor; retained with this executor, never serialized for approval replay. */
  pendingMessageEditIsCurrent?: () => boolean;
  /** Exact local follow intent retained by this factory across blocking approval. */
  isExternalSessionFollowIntentCurrent?: () => boolean;
  /** Private Start receipt for the mounted Continue flow. Shared Action output stays recipient-safe. */
  captureExternalSessionMaterializeProgress?: ExternalSessionBrowseActionOptions['captureMaterializeProgress'];
  /** Private source and Account lifetime captured by the mounted takeover chooser. */
  externalSessionTakeoverIntent?: ExternalSessionBrowseActionOptions['takeoverIntent'];
  listContributedActionDefinitions?: NonNullable<ActionExecutorDeps['listContributedActionDefinitions']>;
  readContributedActionSchemas?: NonNullable<ActionExecutorDeps['readContributedActionSchemas']>;
  /** Optional surface-local policy composed with the canonical Action settings policy. */
  isActionEnabled?: NonNullable<ActionExecutorDeps['isActionEnabled']>;
  readSessionMemoryEnabled?: ActionExecutorDeps['readSessionMemoryEnabled'];
  /** Attempt-local UI port; policy admission remains in the canonical executor. */
  uiCurrentContextAction?: ActionExecutorDeps['uiCurrentContextAction'];
  /** Mounted device-setting lifetime guard, evaluated at the admitted persistence boundary. */
  beforeLocalSettingCommit?: () => void;
  /** Optional delivery leaf used by a surface that needs specialized ingress semantics. */
  sessionSendMessage?: (args: Parameters<SessionMessageDelivery>[0], delivery?: SessionMessageDelivery) => ReturnType<SessionMessageDelivery>;
  /** Session authoring borrows the Account settings already captured for Action admission. */
  sessionMessageAuthoringInput?: (settings?: ActionAdmissionSettings['settings']) => unknown;
  /** Captured host constraint on the resolved recipient, evaluated once before delivery. */
  admitSessionMessageTarget?: (target: Pick<Parameters<NonNullable<ActionExecutorDeps['sessionSendMessage']>>[0],
    'sessionId' | 'serverId'>) => ActionExecuteFailure | null;
  /** Host-only Retry after a capture was staged and Send settled unsuccessfully. */
  screenCaptureSendDraftOnly?: boolean;
  /** Native-verified Capture window press; ordinary UI and automation never supply it. */
  screenCaptureWindowPress?: boolean;
  /** Final discard effect supplied by main; the Capture UI already resolved its shared Undo hold. */
  screenCaptureDiscard?: import('./screenCaptureActions').ScreenCaptureNativePort['discard'];
  /** Exact captured host Composer; never Action input, plugin metadata, or serialized authority. */
  sessionMessageComposerSubmission?: SessionMessageComposerSubmission;
  /** Captured local file sources for this invocation; approval stores descriptors only. */
  discussionAttachmentSources?: readonly import('@/sync/domains/attachments/prepareAttachmentPayloads').PreparedAttachmentSource[];
  /** The mounted Discussion's key envelope, carried only through the immediate UI Action. */
  discussionMutationKeyContext?: import('@/sync/api/discussions/discussionActions').DiscussionMutationKeyContext;
  /** Selected-Machine hook delivery; Action admission and approval stay in this executor. */
  pluginSessionHookManagementAction?: NonNullable<ActionExecutorDeps['pluginSessionHookManagementAction']>;
  /** Mounted host resolver carrying an explicitly complete selected-Home corpus. */
  resolveSessionReference?: NonNullable<ActionExecutorDeps['resolveSessionReference']>;
  /** Current external Agent declaration supplied by a rendered lifecycle control. */
  currentAgentCapabilities?: CurrentProjectedAgentCapabilities | null;
  /** Exact mounted client delivery; Action admission remains in this executor. */
  currentSessionPresentationApply?: Readonly<{
    serverId: string;
    accountId: string;
    sessionId: string;
    isCurrent: () => boolean;
    apply: (args: Parameters<NonNullable<ActionExecutorDeps['currentSessionPresentationApply']>>[0])
      => Promise<CurrentSessionPresentationActionResultV1 | ActionExecuteFailure>;
  }>;
  /**
   * The Session-access family port, supplied by a surface that already knows the
   * exact Account scope, availability and staleness lifetime the request belongs
   * to. Those are per-mount facts the shared executor cannot resolve, so the
   * surface owns reachability while the executor keeps admission and validation.
   */
  sessionAccessAction?: NonNullable<ActionExecutorDeps['sessionAccessAction']>;
  /** Captured SCM transport; Action schemas, eligibility and approval remain host-owned. */
  scmActionExecute?: NonNullable<ActionExecutorDeps['scmActionExecute']>;
  /** One mounted filesystem reader/destination; this executor still owns policy and approval. */
  filesystemActionDelivery?: import('./filesystemActionDeps').UiFilesystemActionDelivery;
  /** Mounted target and credential delivery remain private to the native host. */
  npmRegistryProfileDelivery?: import('./npmRegistryProfileActionDeps').UiNpmRegistryProfileDelivery;
  /** Mounted QR lifecycle remains private while issuance uses ordinary Action admission. */
  homePairingDelivery?: import('./machineConnectionActionDeps').UiHomePairingDelivery;
  /** Home connection prompts and remediation stay with the mounted view. */
  homeAddressDelivery?: import('./machineConnectionActionDeps').UiHomeAddressDelivery;
  homeCertificateDelivery?: import('./machineConnectionActionDeps').UiHomeCertificateDelivery;
  personalHomeSshDraftSecrets?: import('@/components/personalHome/bootstrap/personalHomeCreateAction').PersonalHomeSshDraftSecrets;
  /** Original mounted Account administration intent retained by the incumbent approval waiter. */
  pluginAccountAdministrationIsCurrent?: () => boolean;
  /** Trusted raw projection already owned by the mounted administration surface. */
  pluginAccountAdministrationProjection?: () => import('@happier-dev/protocol/daemon/contributionRegistryProjection').PluginProjectionV2 | null;
  /** Exact mounted byte source; the captured library Account remains the write authority. */
  foundSkillSource?: Readonly<{
    target: import('@happier-dev/protocol/account/settings/machineAdministrationSelectionsV1').MachineAdministrationTargetV1;
    isCurrent: () => boolean;
  }>;
  machineAccessAction?: NonNullable<ActionExecutorDeps['machineAccessAction']>;
  machineWorkSummaryGet?: NonNullable<ActionExecutorDeps['machineWorkSummaryGet']>;
  machineVitalsAction?: NonNullable<ActionExecutorDeps['machineVitalsAction']>;
  machineStorageAction?: NonNullable<ActionExecutorDeps['machineStorageAction']>;
  machineGuardAction?: NonNullable<ActionExecutorDeps['machineGuardAction']>;
  machineScheduledAction?: NonNullable<ActionExecutorDeps['machineScheduledAction']>;
  machineProcessesAction?: NonNullable<ActionExecutorDeps['machineProcessesAction']>;
  machineServiceAction?: NonNullable<ActionExecutorDeps['machineServiceAction']>;
  machineServiceControl?: NonNullable<ActionExecutorDeps['machineServiceControl']>;
  machineServiceLogsRead?: NonNullable<ActionExecutorDeps['machineServiceLogsRead']>;
  machineResourcesPolicyAction?: NonNullable<ActionExecutorDeps['machineResourcesPolicyAction']>;
  machineRolesAction?: NonNullable<ActionExecutorDeps['machineRolesAction']>;
  machineIsolationAction?: NonNullable<ActionExecutorDeps['machineIsolationAction']>;
  machineAdminAccessAction?: NonNullable<ActionExecutorDeps['machineAdminAccessAction']>;
  machineAgentIsolationAction?: NonNullable<ActionExecutorDeps['machineAgentIsolationAction']>;
  machineReboot?: NonNullable<ActionExecutorDeps['machineReboot']>;
  /** A mounted recap preview may provide the same client rasterization boundary. */
  usageRecapRender?: Parameters<typeof createUiUsageActionPorts>[1];
  reviewUsageRecapPreview?: NonNullable<ActionExecutorDeps['usageActions']>['reviewRecapPreview'];
  /** Existing Resource acquisition; the Action still owns input, policy and approval. */
  usageQueryRead?: import('@happier-dev/protocol/actions/executor/usageActions').UsageActionPorts['query'];
  /** Local export document receiver bound to the mounted invocation. */
  usageExportDocument?: import('@happier-dev/protocol/actions/executor/usageActions').UsageActionPorts['receiveExportDocument'];
  connectedServiceQuotaReadOptions?: Parameters<typeof createUiConnectedServiceAction>[1];
  projectWorkerAction?: NonNullable<ActionExecutorDeps['projectWorkerAction']>;
  /** Local keyholding-host delivery; never enters Action input, approval or result. */
  onPublicLinkIssued?: (link: ArtifactPublicLinkIssuedV1) => void | Promise<void>;
  /** Mounted, Account-scoped issued-link material resolver; never enters Action input or result. */
  resolveReviewLinkMaterial?: ReviewLinkMaterialResolverV1;
  /** Internal per-executor Account-scoped registry for links issued in this session. */
  resolveAccountReviewLinkMaterialRegistry?: (account: LazyActionAccountContext) => ReviewLinkMaterialRegistryV1;
  consumeArtifactSignedInLinkSecret?: (lookupId: string) => Promise<string | null>;
  onArtifactSignedInLinkOpened?: ArtifactSignedInLinkOpenSink;
  artifactView?: ArtifactViewCapture;
  /** Mounted key-delivery progress and Retry result; never serialized in an Action. */
  sharedFolderKeyPreparation?: import('@/sync/api/artifacts/apiArtifactSharedFolders').SharedFolderKeyPreparationPresentation;
  hostedArtifactBinary?: import('@/sync/api/plugins/data/hostedWebArtifactBinary').HostedWebArtifactBinary;
  openedReviewCommentListContent?: import('@/sync/engine/artifacts/syncArtifacts').OpenedArtifactViewContent;
  openedReviewHumanState?: Readonly<{ scope: ServerAccountScope; state: import('@happier-dev/protocol/reviews/reviewHumanV1').ReviewHumanStateV1 }>;
  /** Optional Session human-discussion family port bound by a mounted surface. */
  discussionAction?: NonNullable<ActionExecutorDeps['discussionAction']>;
  /** Exact mounted canvas for local pane interactions; external callers use the focused publication. */
  /**
   * The Home family port, bound by the caller to the exact Home and Account.
   * Without it, the shared executor rejects Home and Teams actions as unsupported.
   */
  homeDomainAction?: NonNullable<ActionExecutorDeps['homeDomainAction']>;
  /** Whether an observer still demands the addressed Home Action read. */
  homeDomainReadCurrentness?: () => boolean;
  /** Reports an actual Home domain read response to this invocation's schema consumer. */
  onHomeDomainReadResponse?: (actionId: ActionId) => void;
  teamMembershipHistoryAction?: NonNullable<ActionExecutorDeps['teamMembershipHistoryAction']>;
  savedSecretRevealAction?: NonNullable<ActionExecutorDeps['savedSecretRevealAction']>;
  /** Subordinate target-bound transport for a confirmed workspace conflict Action. */
  workspaceSyncConflictResolve?: NonNullable<ActionExecutorDeps['workspaceSyncConflictResolve']>;
  workflowAction?: NonNullable<ActionExecutorDeps['workflowAction']>;
  /** A mounted WorkBoard binds current UI membership and its existing Account save queue. */
  workBoardArtifacts?: NonNullable<ActionExecutorDeps['workBoardArtifacts']>;
  /** Host-page defaults remain outside Action input and personal persisted copies. */
  resolveWidgetAreaPresets?: Parameters<typeof createWidgetAreaActionDepsV1>[1];
  widgetAreaIsCurrent?: () => boolean;
  }>, captured?: Readonly<{ account: LazyActionAccountContext } & ActionAdmissionSettings>,
  followReadInputs?: SessionFollowReadInputs): UiProtocolActionExecutor & Readonly<{
    executeNativeManagedAction(actionId: ManagedMachineActionIdV1, input: unknown, context?: ActionExecutorContext, confirmInFlow?: boolean,
      retainedMachine?: ManagedMachineActionOutputV1<'machines.managed.get'>, observeApproval?: boolean): Promise<ActionExecuteResult>;
    readWidgetMovementAdmission(ref: WidgetInstanceRefV1, surface: WidgetSurfaceRefV1, context: ActionExecutorContext): ReturnType<typeof readWidgetEntityMovementAdmission>;
    readWidgetInputDescriptor(request: Parameters<NonNullable<ReturnType<typeof createWidgetInputActionDepsV1>['readWidgetInputDescriptor']>>[0]): ReturnType<NonNullable<ReturnType<typeof createWidgetInputActionDepsV1>['readWidgetInputDescriptor']>>;
  }> {
  const accountContext = captured?.account;
  const readAccountSettingsSnapshot = () => captured
    ? (captured.account.readLiveSettings() ?? captured.settings)
    : storage.getState().settings;
  const claimSessionArchive = (sessionId: string, serverId: string | null | undefined) => {
    const home = serverId ?? accountContext?.serverId;
    if (!home) return null;
    const address = resolveSessionArchiveAddress({ serverId: home, sessionId });
    if (!address) return null;
    const state = storage.getState();
    const invocation = opts?.archiveInvocation;
    if (invocation?.inherited) {
      // Account retirement may remove the captured object and admit a successor.
      if (!isSessionArchiveOperationCurrent(state, invocation.inherited)) return null;
      if (isSessionArchiveOperationCurrent(state, invocation.inherited, address)) return invocation.inherited;
    }
    const retained = invocation?.owned.find(operation => {
      const captured = resolveSessionArchiveAddress(operation);
      return captured?.serverId === address.serverId && captured.sessionId === address.sessionId;
    });
    if (retained) return isSessionArchiveOperationCurrent(state, retained, address) ? retained : null;
    const operation = state.beginSessionArchive(address);
    if (operation) invocation?.owned.push(operation);
    return operation;
  };
  const finishOwnedSessionArchive = (operation: SessionArchiveOperation) => {
    const invocation = opts?.archiveInvocation;
    const owned = invocation?.owned;
    const index = owned?.indexOf(operation) ?? -1;
    // The enclosing UI flow, rather than this Action, owns an inherited lead.
    if (owned && index < 0) return;
    if (invocation && (!invocation.reportLead
      || isSessionArchiveOperationCurrent(storage.getState(), operation, invocation.reportLead))) return;
    storage.getState().finishSessionArchive(operation);
    if (owned) owned.splice(index, 1);
  };
  const isSettingsOwnerCurrent = () => accountContext
    ? accountContext.accountLifetime.isCurrent() : getActiveServerAccountScope() === null;
  // Signal-free UI/tool invocations belong to the captured Account; mounted
  // surfaces may retire their own wait earlier. The effect owner retains receipts.
  const withAccountLifetime = <T>(signal: AbortSignal | undefined, run: (signal?: AbortSignal) => Promise<T>): Promise<T> =>
    withActionAccountRequestSignal(accountContext, signal, run);
  // These leaves also serve ports whose protocol inputs do not carry a signal.
  // Their wait still belongs to the captured Action invocation and Account.
  const actionMachineRpc: typeof machineRpcWithServerScope = <R, A>(params: Parameters<typeof machineRpcWithServerScope<R, A>>[0]) =>
    withAccountLifetime(params.signal ?? accountContext?.invocationSignal,
      async signal => readMachineActionRpcResult(await machineRpcWithServerScope<R, A>({ ...params, signal })));
  const actionSessionRpc = <R, A>(params: Parameters<typeof sessionRpcWithServerScope<R, A>>[0],
    scope?: ServerAccountScope) =>
    withAccountLifetime(params.signal ?? accountContext?.invocationSignal,
      signal => scope ? sessionRpcWithServerAccountScope<R, A>({ ...params, scope, signal })
        : sessionRpcWithServerScope<R, A>({ ...params, signal }));
  const invokeMcpAppSessionRpc = async <A extends Readonly<{ sessionId: string }>>(
    method: typeof SESSION_RPC_METHODS.SESSION_MCP_APP_RESOURCE_READ_V1 | typeof SESSION_RPC_METHODS.SESSION_MCP_APP_TOOL_CALL_V1,
    args: A,
    signal?: AbortSignal,
  ): Promise<ActionExecuteResult> => {
    if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
    const raw = await actionSessionRpc<unknown, A>({
      sessionId: args.sessionId, serverId: accountContext.serverId, method, payload: args, signal,
      // The admitted Session and its parked approval own the interactive wait.
      ...(method === SESSION_RPC_METHODS.SESSION_MCP_APP_TOOL_CALL_V1 ? { timeoutMs: null } : {}),
    }, accountContext.accountLifetime.scope);
    const response = ActionExecuteResultSchema.safeParse(raw);
    return response.success ? response.data : { ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' };
  };
  const usageLimitRecoveryOptions = (actionId: ActionId, sessionId: string, serverId: string | null | undefined, signal?: AbortSignal) => {
    const session = storage.getState().sessions[sessionId];
    const throttle = session && (!serverId || areServerProfileIdentifiersEquivalent(session.serverId, serverId))
      ? session.lastRuntimeIssue?.temporaryThrottle : undefined;
    // A live Session can cancel its own daemon retry using the person's Session access.
    const machineOnly = actionId !== SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.waitResumeCancel
      && throttle?.v === 1 && throttle.recoverability === 'retry';
    return { serverId, signal, machineOnly,
      refreshMachineTargets: () => sync.refreshMachinesThrottled({ staleMs: 0, force: true }) };
  };
  const runUsageLimitRecovery = (actionId: ActionId, sessionId: string, serverId: string | null | undefined,
    operation: (options: ReturnType<typeof usageLimitRecoveryOptions>) => Promise<SessionUsageLimitRecoveryOperationResult>) =>
    withAccountLifetime(accountContext?.invocationSignal, async signal => {
      const result = await operation(usageLimitRecoveryOptions(actionId, sessionId, serverId, signal));
      // The shared Action failure envelope retains the typed repair/status facts as details.
      return result.ok ? result : { ...result, details: result };
    });
  const promptLibraryStore = accountContext ? createUiPromptLibraryArtifactStore(accountContext.workflowArtifacts, accountContext) : null;
  const withPromptLibraryStore = <T>(run: (store: PromptLibraryArtifactStore) => Promise<T>, signal?: AbortSignal): Promise<T> =>
    promptLibraryStore ? run(promptLibraryStore) : withUiPromptLibraryArtifactStore(run, { signal });
  const runtimeActionExecute = createDefaultRuntimeActionExecutor({ ...opts?.runtimeActions,
    localServices: { ...opts?.runtimeActions?.localServices,
      ...(accountContext ? { catalogBinding: { lifetime: accountContext.accountLifetime,
        credentialKey: resolveAuthCredentialsScopeKey(accountContext.credentials) },
        isForeignMachine: (machineId: string) => isUiAccountActionForeignMachine(accountContext, machineId),
        moveServiceFromDevice: async (move, context) => {
          const device = await import('./moveServiceFromDevice');
          return await device.movesServiceFromDevice(accountContext, move, context)
            ? device.moveServiceFromDevice(accountContext, move, context, opts?.reviewProjectServiceMoveSetup) : null;
        } } : {}),
    },
  }, accountContext?.accountLifetime, async (args) => {
    if ((isComputerRuntimeActionId(args.actionId) || Object.hasOwn(LOCAL_SERVICE_ACTION_KINDS_BY_RUNTIME_ACTION, args.actionId)
      || resolveLocalServiceDomainActionRpcBinding(args.actionId) || args.actionId === 'localServices.launcher.start') && accountContext) {
      return await createUiAccountAction({ account: accountContext })({ ...args,
        context: { ...args.context, actionCaller: args.context.actionCaller ?? { kind: 'host' } } });
    }
    const target = args.context.externalActionTarget;
    if (!accountContext || target?.kind !== 'machine' || !target.machineId.trim()) return { ok: false, errorCode: 'runtime_action_disabled', error: 'browser_automation_unavailable' };
    const { surface, authority, shareConsentGranted, voiceActionTransport, defaultSessionId, actionCaller } = args.context;
    // The App admitted this step by the tab the person shares with Voice, so it reaches the Machine as the person's own request
    // and isn't asked again. Its payload still says that the agent acts, which keeps the Machine's input rules and record for it.
    const admittedByShare = shareConsentGranted === true && surface === 'voice' && voiceActionTransport === 'mounted_client'
      && !defaultSessionId && (!actionCaller || actionCaller.kind === 'host');
    // The share covers the step but not sending a form with it. A step the person approved by itself never comes this way.
    const input = admittedByShare && (args.actionId === 'browser.automation.tap' || args.actionId === 'browser.automation.press')
      ? { ...readRecord(args.input), payload: { ...readRecord(readRecord(args.input).payload), reviewForm: true } } : args.input;
    const result = await executeOriginalAccountMachineAction({ account: accountContext, actionId: args.actionId,
      requestId: args.context.actionRequestId ?? randomUUID(), machineId: target.machineId, machineTarget: target, input,
      actionCaller,
      authority: admittedByShare ? 'present_user' : authority, signal: args.context.signal });
    return result.ok ? result.result : result;
  });
  const readForwardedSpawnResult = (value: unknown) => {
    const approval = ActionApprovalRequestCreatedResultSchema.safeParse(value);
    return approval.success ? approval.data : readSessionSpawnNewActionResultV1(SessionSpawnNewMachineActionResultV1Schema.parse(value));
  };
  // Public selections are forwarded unchanged to the sole receiving admission owner.
  // Prepared private birth continuations keep their existing host-owned path.
  const forwardSessionSpawnNew = async (
    input: SessionSpawnNewActionAuthoringInputV2,
    context: ActionExecutorContext,
    /** The caller's own dispatch. The core executor omits it: that start is already admitted. */
    press?: Readonly<{ confirmInFlow?: boolean; reviewDigest?: string }>,
    /** The start moves a running Session there or copies one. The person pressed Move or Fork, so those Actions' rules were checked. */
    from: Readonly<{ movesSession?: MovedSessionStart; copiesSession?: CopiedSessionStart }> = {},
  ) => {
    const { movesSession, copiesSession } = from;
    const { confirmInFlow, reviewDigest } = press ?? {};
    const { actionCaller: _actionCaller, actionRequestId, signal } = context;
    const { executionTarget, agentTarget, placementOrigin, ...exactInput } = input;
    if (!executionTarget) return { type: 'error' as const, code: 'invalid_input' as const, retryable: false as const };
    const acquisition = context.sessionCreationDefaults?.managedPresetAcquisition;
    const scopedController = input.sessionPlacement?.kind === 'preset' && acquisition && isManagedPresetAcquireInputV1(acquisition) && acquisition.controller
      && context.sessionCreationDefaults?.managedPresetControllerAccess;
    const serverId = resolveServerProfileScopeIdForIdentifier(executionTarget.serverId);
    const machine = storage.getState().machineListByServerId[serverId]
      ?.find((candidate) => candidate.id === executionTarget.machineId);
    if (!scopedController && input.authoringOrigin && !supportsMachineOperationProtocolCapabilityV1(
      machine?.operationProtocolCapabilities, 'sessionSpawnAuthoringOrigin',
    )) return { type: 'error' as const, code: 'update_required' as const, retryable: false as const,
      details: { kind: 'update_required' as const, operation: 'session.spawn_new' as const,
        component: 'daemon' as const, reason: 'session_spawn_authoring_origin_update_required' as const } };
    if (
      !scopedController && input.secretReferenceOverlay
      && !supportsMachineSessionSpawnProtocolVersionV1(
        machine?.operationProtocolCapabilities,
        2,
      )
    ) {
      return {
        type: 'error' as const,
        code: 'update_required' as const,
        retryable: false as const,
        details: {
          kind: 'update_required' as const,
          operation: 'session.spawn_new' as const,
          component: 'daemon' as const,
          reason: 'session_secret_reference_overlay_update_required',
        },
      };
    }
    const supportsOrigin = Boolean(scopedController) || (!machine?.revokedAt && !machine?.replacedByMachineId
      && supportsMachineOperationProtocolCapabilityV1(machine?.operationProtocolCapabilities, 'sessionSpawnPlacementOrigin'));
    const wireInput = { ...exactInput, executionTarget, ...(agentTarget ? { agentTarget } : {}),
      ...(placementOrigin && supportsOrigin ? { placementOrigin } : {}) };
    if (machine?.isShared && !accountContext) return { type: 'error' as const, code: 'permission_denied' as const, retryable: false as const };
    if (accountContext) {
      accountContext.assertCurrent();
      if (accountContext.serverId !== serverId) return { type: 'error' as const, code: 'permission_denied' as const, retryable: false as const };
      const machineAccessAction = scopedController ? undefined : readMachineAccessAction();
      if (!scopedController && !machineAccessAction) return { type: 'error' as const, code: 'target_unavailable' as const, retryable: true as const };
      const disposition = scopedController ? null : await readRequesterSessionSpawnDisposition({ accountId: accountContext.accountId,
        machineId: executionTarget.machineId, publishedAccess: machine?.access,
        readAccess: () => machineAccessAction!({ actionId: 'machines.access.grants.list',
          input: { serverId, machineId: executionTarget.machineId, includeAccessClass: true, includeGrantAccessClass: true },
          context: context ?? {}, ...(signal ? { signal } : {}) }) });
      if (disposition?.kind === 'refused' && 'failure' in disposition) return disposition.failure;
      accountContext.assertCurrent();
      if (disposition?.kind === 'refused') return disposition.result;
      let startsScoped = disposition?.sessionStart === 'scoped';
      // The first use of another person's Machine is asked about in the app. A start the Home made scoped says what that
      // person can see; a Full use also offers Restrict where the Home has that choice, which narrows the person's own share first.
      const restrictableSources = startsScoped ? [] : disposition?.kind === 'requester' && disposition.accessClass?.effective === 'full'
        ? disposition.accessClass.restrictableSources : null;
      if (disposition?.kind === 'requester' && restrictableSources && context.surface === 'ui') {
        const answer = await askBeforeFirstMachineUse(accountContext, { serverId, machineId: executionTarget.machineId,
          owner: disposition.disclosure.custodian.displayName || disposition.disclosure.custodian.accountId,
          canRestrict: restrictableSources.length > 0 && await isRuntimeFeatureEnabled({ featureId: 'machines.restrictedChoice',
            scope: { scopeKind: 'spawn', serverId }, ...(signal ? { signal } : {}) }), startsScoped,
          fullAccess: disposition.accessClass?.effective === 'full' });
        accountContext.assertCurrent();
        if (answer === 'dismissed') return { type: 'error' as const, code: 'cancelled' as const, retryable: false as const };
        if (answer === 'restrict') for (const principal of restrictableSources) {
          const saved = await machineAccessAction!({ actionId: 'machines.access.grant.set',
            input: { serverId, machineId: executionTarget.machineId, principal, restrictSelf: true }, context: context ?? {}, ...(signal ? { signal } : {}) });
          accountContext.assertCurrent();
          if (MachineAccessMutationResultV1Schema.safeParse(saved).data?.kind !== 'saved') {
            return { type: 'error' as const, code: 'target_unavailable' as const, retryable: true as const };
          }
        }
        startsScoped ||= answer === 'restrict';
      }
      // A scoped start carries no sign-in, so the owner's Machine can't run the person's Before rules. The core
      // executor runs them here, with their Action settings, and calls back without a press; any other start still
      // meets them at its receiver.
      const teamPresetController = scopedController && scopedController.custodian.accountId !== accountContext.accountId;
      const accountMode = startsScoped || teamPresetController ? await accountContext.resolveAccountMode(signal) : undefined;
      // Only an encrypted start tells the Home which rules were checked.
      const signsBeforeRules = startsScoped && accountMode === 'e2ee';
      // A plain Account's start with a Team Preset carries no sign-in to the Preset's controller either.
      const ownRulesHere = startsScoped || teamPresetController && accountMode === 'plain';
      accountContext.assertCurrent();
      if (press && ownRulesHere) {
        const admitted: ActionExecuteResult = await executor.execute('session.spawn_new', input, confirmInFlow
          ? bindPresentUserActionConfirmation('session.spawn_new', input, context) : context);
        return admitted.ok ? readForwardedSpawnResult(admitted.result) : admitted;
      }
      const managedContinuation = context?.invocationServices?.managedContinuation;
      // Home admission owns runtime demand even for an owned guest absent from
      // the warm inventory. It prepares managed wake before dispatching spawn.
      if (accountContext.serverIdentityId || disposition?.kind === 'requester' || managedContinuation || context.surface === 'plugin' || context.surface === 'voice'
        || confirmInFlow || context.presentUserConfirmation || readHostReviewedParentV1(context)) {
        const confirmationInput = accountContext.serverIdentityId
          ? projectSessionSpawnHome(wireInput, { serverId: accountContext.serverIdentityId, machineId: executionTarget.machineId })
          : wireInput;
        // The core executor recorded the person's approval over its local operand; the Machine compares the Home's.
        const approvedHere = ownRulesHere && context.presentUserApproval?.actionId === 'session.spawn_new';
        const confirmedContext = confirmInFlow || approvedHere
          ? bindPresentUserActionConfirmation('session.spawn_new', confirmationInput,
            approvedHere ? { ...context, presentUserConfirmation: undefined } : context, reviewDigest)
          : context;
        const needsInvocation = Boolean(movesSession || copiesSession || confirmedContext.sessionCreationDefaults) || confirmedContext.surface !== 'plugin'
          && (confirmedContext.surface !== 'ui' || readHostReviewedParentV1(confirmedContext)
            || confirmedContext.presentUserConfirmation?.inputDigest || (confirmedContext.presentUserApproval && isSessionSpawnNewActionIdV1(confirmedContext.presentUserApproval.actionId)));
        const invocation = needsInvocation ? projectExternalActionRequesterInvocationV1({ actionId: 'session.spawn_new',
          context: { ...confirmedContext, actionCaller: confirmedContext.actionCaller ?? { kind: 'host' } }, account: accountContext,
          target: { kind: 'machine', machineId: executionTarget.machineId },
        }) : null;
        if (needsInvocation && !invocation) return { ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
        const restrictedSpawnBeforeActionSelection = movesSession || copiesSession ? [] : signsBeforeRules
          ? await readRestrictedSpawnBeforeActionSelectionV1(confirmedContext) : undefined;
        if (signsBeforeRules && !restrictedSpawnBeforeActionSelection) return actionAutomationAdmissionUnavailableV1('selection_unavailable');
        const execution = await executeOriginalAccountMachineAction({ account: accountContext,
          actionId: 'session.spawn_new', requestId: actionRequestId ?? confirmedContext?.actionRequestId ?? randomUUID(),
          machineId: executionTarget.machineId,
          ...(confirmedContext.externalActionTarget?.kind === 'machine' ? { machineTarget: confirmedContext.externalActionTarget } : {}),
          // Requester HTTP and direct Machine RPC consume the same spawn owner's budget.
          timeoutMs: readSpawnSessionRpcTimeoutMsFromEnv(),
          input: wireInput,
          ...((context as UiActionExecutorContext).recoverScopedSessionStart
            ? { recoverScopedSessionStart: (context as UiActionExecutorContext).recoverScopedSessionStart } : {}),
          ...(restrictedSpawnBeforeActionSelection ? { restrictedSpawnBeforeActionSelection } : {}),
          ...from,
          ...(invocation ? { invocation } : {}),
          ...(managedContinuation ? { managedContinuation } : {}),
          actionCaller: _actionCaller, authority: confirmedContext?.authority, ...(signal ? { signal } : {}) });
        accountContext.assertResultCurrent(getActionSpec('session.spawn_new').sideEffectClass);
        if (!execution.ok && isActionOutcomeUnknownErrorCodeV1(execution.errorCode)) {
          return { type: 'pending' as const, retryWithSameCreationKey: true as const, outcome: 'unknown' as const };
        }
        if (!execution.ok) {
          if (agentTarget) await refreshMachineAgentsAfterLaunchRefusal({
            accountLifetime: accountContext.accountLifetime, machineId: executionTarget.machineId,
            target: agentTarget, failureCode: execution.errorCode, signal,
          });
          return execution;
        }
        const result = readForwardedSpawnResult(execution.result);
        if ('type' in result && result.type === 'error' && agentTarget) await refreshMachineAgentsAfterLaunchRefusal({
          accountLifetime: accountContext.accountLifetime, machineId: executionTarget.machineId,
          target: agentTarget, failureCode: 'launchError' in result ? result.launchError?.code ?? result.code : result.code, signal,
        });
        return result;
      }
    }
    accountContext?.assertCurrent();
    if (!agentTarget || typeof input.multiProviderPoolId === 'string') return { type: 'error' as const,
      code: 'target_unavailable' as const, retryable: false as const,
      failureCause: { phase: 'session.multi_provider_pool', errorClass: 'Error',
        errorCode: 'multi_provider_pool_launch_admission_unavailable', httpStatus: null } };
    const rpcInput = SessionSpawnNewMachineActionInputV2Schema.parse(materializeSessionCreationActionInput(
      'session.spawn_new', wireInput, context,
    ));
    const result = await dispatchSessionSpawnNewWithManagerPreparation({
      payload: admitSessionSpawnNewActionInputV2(rpcInput),
      signal,
    });
    if (accountContext) await refreshMachineAgentsAfterLaunchRefusal({
      accountLifetime: accountContext.accountLifetime, machineId: executionTarget.machineId,
      target: agentTarget, signal,
      failureCode: 'ok' in result ? result.errorCode : result.type === 'error'
        ? 'launchError' in result ? result.launchError?.code ?? result.code : result.code : undefined,
    });
    return result;
  };
  const executeMachineOwnedAction = async (args: Readonly<{
    actionId: string; input: unknown; context: UiActionExecutorContext; confirmInFlow?: boolean; reviewDigest?: string;
    reviewedDeploymentInput?: unknown;
    requesterDisclosure?: ReturnType<typeof readConfirmedRequesterDisclosureV1>;
    agreedWorkflowFiles?: Readonly<Record<string, string>>;
    deploymentReview?: Parameters<typeof executeOriginalAccountMachineAction>[0]['deploymentReview'];
    responseRecovery?: UiActionResponseRecovery;
    onDeploymentCandidateAuthorized?: (token: string) => void;
  }>) => {
    if (isDeploymentAccountMachineTransportActionIdV1(args.actionId)) {
      const deploymentActionDeps = readDeploymentActionDeps?.();
      if (!deploymentActionDeps?.deploymentAction) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      const input = DeploymentActionInputSchemasV1[args.actionId].safeParse(args.input);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const context = args.confirmInFlow
        ? bindPresentUserActionConfirmation(args.actionId, input.data, args.context, args.reviewDigest) : args.context;
      // The existing transport selects the controller and preserves creation/read operands.
      // Its receiver compares the confirmed review with its own prepared children.
      return await deploymentActionDeps.deploymentAction(args.actionId, input.data, context);
    }
    if (args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
      const workflowAction = readWorkflowAction();
      if (!workflowAction) return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
      // The Workflow relay owns placement and uncertain admission outcomes.
      // Return its carried review to the Machine confirmation path, without
      // admitting the same request against a second, app-local review digest.
      const start = { actionId: args.actionId, input: WorkflowRunStartRequestV1Schema.parse(args.input), context: args.context,
        ...(args.context.signal ? { signal: args.context.signal } : {}) } as const;
      if (!args.confirmInFlow) return workflowAction(start);
      if (!opts?.workflowAction && readOwnedWorkflowAction) return readOwnedWorkflowAction()(start, { reviewDigest: args.reviewDigest,
        requesterDisclosure: args.requesterDisclosure, ...(args.agreedWorkflowFiles ? { agreedWorkflowFiles: args.agreedWorkflowFiles } : {}) });
      return workflowAction({ ...start, context: bindPresentUserActionConfirmation(args.actionId, start.input, args.context, args.reviewDigest) });
    }
    const recovery = args.responseRecovery;
    const resume = recovery?.resume;
    if (resume) {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const execution = await resume({
        account: accountContext,
        signal: args.context.signal,
        onDeploymentCandidateAuthorized: args.onDeploymentCandidateAuthorized,
        readOperation: (machineId, requestId, execution) => recoverUiDeploymentActionResult({
          account: accountContext, actionId: args.actionId, input: args.input, machineId,
          requestId, context: args.context, execution,
        }),
        readApproval: async (artifactId, originalRequestId) => {
          const current = await approvalArtifacts.read(artifactId).catch(() => ({ kind: 'unavailable' } as const));
          if (current.kind === 'missing') return null;
          const request = current.kind === 'found' ? current.request : null;
          if (!request || request.v !== 2 || !('actionId' in request) || request.actionId !== args.actionId
              || request.executionOriginV1?.requestId !== originalRequestId) {
            return { ok: false, errorCode: ROLLBACK_RESPONSE_UNAVAILABLE, error: ROLLBACK_RESPONSE_UNAVAILABLE };
          }
          return buildActionExecuteResultFromRecordedApprovalExecution(request) ?? {
            ok: true, result: { kind: 'approval_request_created', artifactId, actionId: request.actionId },
          };
        },
      });
      return settleRecoveredRollback(execution);
    }
    // Mounted surfaces supply this target through the admitted controller, not
    // Action input, presence ranking, or the UI's default Machine selection.
    const pluginInput = args.actionId === 'approval.request.create' && args.input !== null && typeof args.input === 'object'
      && 'actionArgs' in args.input ? args.input.actionArgs : args.input;
    const presetArchive = args.actionId === MACHINE_PRESET_ARCHIVE_ACTION_ID_V1;
    const machineOwnedAction = isMachineOwnedAdmissionAction(args.actionId, args.input, args.context) || presetArchive;
    const relationshipWrite = isWorkspaceSyncRelationshipWriteActionId(args.actionId);
    // A person's service Move runs at the SOURCE workspace's Machine, addressed exactly like a Sync write.
    const serviceMove = args.actionId === PROJECT_SERVICE_RELOCATE_ACTION_ID_V1;
    let workspaceSourceMachineId: string | undefined;
    if (relationshipWrite || serviceMove) {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const sourceWorkspaceRefId = serviceMove ? ProjectServiceRelocateInputV1Schema.parse(pluginInput).workspace.refId
        : WorkspaceSyncRelationshipWriteActionInputV1Schema.parse(pluginInput).sourceWorkspaceRefId;
      const rows = await createUiProjectAccountRowsClient(accountContext).read(args.context.signal);
      const source = rows.status === 'ready' && rows.coverage === 'complete'
        ? resolveWorkspaceRefById(rows.workspaceRefs, sourceWorkspaceRefId, accountContext.serverIdentityId ?? accountContext.serverId)
        : null;
      if (source?.kind !== 'resolved') return { ok: false, errorCode: 'workspace_ref_not_ready', error: 'workspace_ref_not_ready' };
      workspaceSourceMachineId = resolveWorkspaceSyncExecutionMachineIdV1(source.ref);
      const target = args.context.externalActionTarget;
      if (target && (target.kind !== 'machine' || target.machineId !== workspaceSourceMachineId)) {
        return { ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' };
      }
    }
    const originalSpec = ActionIdSchema.safeParse(args.actionId);
    const demand = originalSpec.success ? getActionSpec(originalSpec.data).machineRuntimeDemandForInput?.(pluginInput, args.context) : null;
    const serviceRequest = readLocalServiceControlActionRequest(readAdmittedActionId(args.actionId, args.input), pluginInput);
    const presetMachineId = presetArchive && args.context.externalActionTarget?.kind === 'machine'
      ? args.context.externalActionTarget.machineId : undefined;
    let requestedMachineId = presetMachineId ?? workspaceSourceMachineId ?? serviceRequest?.target.machineId ?? (demand?.target.kind === 'machine' ? demand.target.machineId : pluginInput !== null && typeof pluginInput === 'object'
      && 'machineId' in pluginInput && typeof pluginInput.machineId === 'string'
      ? pluginInput.machineId : undefined);
    if (args.actionId === EXTERNAL_SESSION_MATERIALIZE_START_ACTION_ID) {
      const input = ExternalSessionMaterializeActionInputV1Schema.safeParse(args.input);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const owner = readExternalSessionMaterializeMachine(input.data.request.sessionId, accountContext?.serverId ?? args.context.serverId);
      if (!owner) return { ok: false, errorCode: 'session_machine_target_unavailable', error: 'Session owner Machine is unavailable' };
      const target = args.context.externalActionTarget;
      if (target && (target.kind !== 'machine' || target.machineId !== owner.machineId)) {
        return { ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' };
      }
      requestedMachineId = owner.machineId;
    }
    if (readAdmittedActionId(args.actionId, args.input) === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
      const input = DeploymentActionInputSchemasV1[DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1].safeParse(pluginInput);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const deploymentActionDeps = readDeploymentActionDeps?.();
      if (!deploymentActionDeps) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      const selected = await deploymentActionDeps.readEnvironmentCreateController(input.data, args.context);
      if (!selected.ok) return selected;
      requestedMachineId = selected.machineId;
    }
    if (readAdmittedActionId(args.actionId, args.input) === DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
      const input = DeploymentTemplateInstantiateInputV1Schema.safeParse(pluginInput);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const readEnvironment = readDeploymentActionDeps?.()?.deploymentAction;
      if (!readEnvironment) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      const selected = await resolveDeploymentTemplateExecutionMachineIdV1(input.data, async selector => {
        const loaded = await readEnvironment('deployments.environments.get', selector, args.context);
        return isDeploymentActionFailure(loaded) ? loaded : DeploymentEnvironmentGetResultV1Schema.parse(loaded);
      }, async ({ workspace }) => accountContext ? createUiDeploymentWorkspaceMachineReader(accountContext, args.context)(workspace)
        : { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' });
      if (!selected.ok) return selected;
      requestedMachineId = selected.machineId;
    }
    if (readAdmittedActionId(args.actionId, args.input) === DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1) {
      const input = DeploymentMoveToRepositoryInputV1Schema.safeParse(pluginInput);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const selected = await resolveDeploymentMoveToRepositoryExecutionMachineIdV1(input.data,
        createUiDeploymentWorkspaceMachineReader(accountContext, args.context, DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1));
      if (!selected.ok) return selected;
      requestedMachineId = selected.machineId;
    }
    const environmentControllerAction = readAdmittedActionId(args.actionId, args.input);
    if (isDeploymentActionIdV1(environmentControllerAction) && isDeploymentEnvironmentPlacementActionV1(
      environmentControllerAction, pluginInput, resolveActionExecutionPlacementForInput(getActionSpec(environmentControllerAction),
        pluginInput, args.context.actionCaller, args.context.surface ?? 'ui'))) {
      const input = DeploymentActionInputSchemasV1[environmentControllerAction].safeParse(pluginInput);
      if (!input.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const deploymentActionDeps = readDeploymentActionDeps?.();
      if (!deploymentActionDeps) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      const authoredDataSizeMachineId = resolveKnownDeploymentDataSizeMachineId(environmentControllerAction, input.data, args.context);
      const selected = await resolveDeploymentEnvironmentExecutionMachineIdV1(environmentControllerAction, input.data, {
        readEnvironmentController: address => deploymentActionDeps.readEnvironmentController(address, args.context),
        ...(authoredDataSizeMachineId ? { knownControllerMachineId: authoredDataSizeMachineId } : {}),
      });
      if (!selected.ok) return selected;
      requestedMachineId = selected.machineId;
    }
    const reviewStart = args.actionId === REVIEW_START_ACTION_ID_V1;
    const sessionRollback = args.actionId === SESSION_ROLLBACK_ACTION_ID_V1;
    // The addressed Session names the Machine for an Action placed on that Session.
    const actionSpec = originalSpec.success ? getActionSpec(originalSpec.data) : undefined;
    const crewRun = readCrewRunRowSelectorV1(args.actionId, pluginInput) !== undefined;
    const sessionControl = crewRun || !reviewStart && !sessionRollback && actionSpec !== undefined
      && hasDeclaredActionDaemonIngress(actionSpec, 'ui')
      && resolveActionExecutionPlacementForInput(actionSpec, pluginInput, args.context.actionCaller, args.context.surface ?? 'ui') === 'session';
    const mountedMachineId = sessionControl ? undefined : args.context.executionRunTargetMachineId
      ?? (!relationshipWrite && !presetArchive && args.context.surface !== 'plugin' ? args.context.defaultSessionMachineId : undefined);
    const sessionId = crewRun ? demand?.target.kind === 'session' ? demand.target.sessionId : undefined
      : sessionControl ? resolveSessionIdFromInput(pluginInput, args.context) ?? undefined
      : (reviewStart || sessionRollback) && demand?.target.kind === 'session' ? demand.target.sessionId : undefined;
    const requiresSessionTarget = sessionControl || sessionRollback;
    if (requiresSessionTarget && !sessionId) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    const externalTarget = args.context.externalActionTarget;
    const readAfterAddress = projectExternalSessionReadAfterAddressV1(args.actionId, args.input,
      externalTarget, args.context.defaultSessionId);
    if (!readAfterAddress.ok) return { ok: false, errorCode: readAfterAddress.errorCode, error: readAfterAddress.errorCode };
    if (requiresSessionTarget && externalTarget?.kind === 'session' && externalTarget.sessionId !== sessionId) {
      return { ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' };
    }
    if (sessionId && accountContext) {
      try {
        requestedMachineId = (await readAccountSessionControlTarget(accountContext, sessionId, args.context.signal)).target?.machineId;
      } catch (error) {
        if (!(error instanceof SessionSnapshotReadError)) throw error;
        return { ok: false, errorCode: error.errorCode, error: error.errorCode, effectAttempted: false };
      }
      if (!requestedMachineId) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', effectAttempted: false };
    }
    const explicitMachineId = externalTarget?.kind === 'machine' ? externalTarget.machineId : undefined;
    if (requestedMachineId && (mountedMachineId && requestedMachineId !== mountedMachineId
      || requiresSessionTarget && explicitMachineId && requestedMachineId !== explicitMachineId)) {
      return { ok: false, errorCode: 'target_mismatch', error: 'target_mismatch' };
    }
    const machineId = requestedMachineId ?? mountedMachineId;
    if (!accountContext || !machineId) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    const relayInput = projectPortableActionHomeInput(
      sessionId ? { ...readRecord(args.input), sessionId } : args.input,
      accountContext,
    );
    const sessionTarget = readAfterAddress.sessionTarget
      ?? (requiresSessionTarget && sessionId ? { kind: 'session' as const, sessionId } : undefined);
    const address = sessionTarget ?? (externalTarget && !(sessionId && externalTarget.kind === 'session')
      ? externalTarget : { kind: 'machine' as const, machineId });
    const addressedContext = { ...args.context, externalActionTarget: address };
    const spawnInput = isSessionSpawnNewActionIdV1(args.actionId) ? SessionSpawnNewMachineActionInputV2Schema.safeParse(args.input) : null;
    if (spawnInput && !spawnInput.success) return { ok: false as const, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
    if (spawnInput && !spawnInput.data.machineSetupPlanInput) {
      const result = completeSpawnActionResult(await forwardSessionSpawnNew(
        spawnInput.data,
        addressedContext,
        { confirmInFlow: args.confirmInFlow, reviewDigest: args.reviewDigest },
      ));
      return result.ok ? result.result : result;
    }
    // The reviewed Setup travels with portable Home placement. Bind the confirmation to that same wire operand.
    const confirmationInput = args.confirmInFlow && spawnInput?.data.machineSetupPlanInput && accountContext.serverIdentityId
      ? projectSessionSpawnHome(spawnInput.data, { serverId: accountContext.serverIdentityId, machineId }) : relayInput;
    const context = args.confirmInFlow ? bindPresentUserActionConfirmation(ActionIdSchema.parse(args.actionId), confirmationInput, addressedContext,
      args.reviewDigest, args.reviewedDeploymentInput) : addressedContext;
    const confirmation = context.presentUserConfirmation?.inputDigest === undefined ? undefined : context.presentUserConfirmation;
    const reviewedParent = readHostReviewedParentV1(context);
    const mountedPersonPress = args.actionId === ACTION_INVOKE_ACTION_ID_V1 && context.actionRequestId !== undefined
      && args.context.presentedActionControlRequestId === context.actionRequestId && isPresentUserHostInvocation(context);
    // Delegate admission with the original host origin. The receiving daemon
    // owns the retained candidate, Action policy and sole approval Artifact.
    // Mounted plugins have their own sealed pluginInvocation provenance. Do
    // not reinterpret that surface as a host Agent/CLI requester invocation.
    // Credential-free codecs still need caller provenance: an unstamped
    // managed request is automation at the receiver, even after a UI press.
    const needsInvocation = machineOwnedAction && context.surface !== 'plugin'
      && (reviewStart || isMachineTerminalActionId(args.actionId) || requiresSessionTarget || Boolean(context.sessionCreationDefaults) || relationshipWrite || context.surface !== 'ui' || confirmation || reviewedParent || mountedPersonPress
        || originalSpec.success && getActionSpec(originalSpec.data).originalExecution?.requesterCredentials === 'none'
        || context.presentUserApproval?.actionId === args.actionId
        || doesExternalActionConsumeRequesterAccountContentV1({ actionId: args.actionId, input: args.input,
          target: context.externalActionTarget }));
    const invocation = needsInvocation ? projectExternalActionRequesterInvocationV1({ actionId: args.actionId,
      context: { ...context, actionCaller: context.actionCaller ?? { kind: 'host' } }, account: accountContext,
      target: sessionTarget ?? (context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget : { kind: 'machine', machineId }),
    }) : null;
    if (needsInvocation && !invocation) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
    const requestId = context.actionRequestId ?? randomUUID();
    const issued = await executeOriginalAccountMachineAction({ account: accountContext,
      actionId: args.actionId, input: relayInput, machineId,
      ...(recovery ? { responseRecovery: recovery } : {}),
      requestId,
      actionCaller: context.actionCaller,
      machineTarget: context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget : undefined,
      ...(sessionTarget ? { sessionTarget } : {}),
      ...(invocation ? { invocation } : {}),
      ...(args.deploymentReview ? { deploymentReview: args.deploymentReview } : {}),
      ...(args.onDeploymentCandidateAuthorized ? { onDeploymentCandidateAuthorized: args.onDeploymentCandidateAuthorized } : {}),
      ...(context.invocationServices?.managedContinuation ? { managedContinuation: context.invocationServices.managedContinuation } : {}),
      ...(args.actionId === 'machines.services.logs.read' && args.context.machineServiceLogsResource
        ? { machineServiceLogsGeneration: { expectedGeneration: args.context.machineServiceLogsResource.expectedGeneration } }
        : {}),
      authority: context.authority, signal: context.signal,
      ...(context.onTransportIssued ? { onTransportIssued: context.onTransportIssued } : {}) });
    const execution = await recoverUiDeploymentActionResult({ account: accountContext, actionId: args.actionId, input: args.input,
      machineId, requestId, context, execution: issued });
    if (recovery) return settleRecoveredRollback(execution);
    if (execution.ok && args.actionId === 'machines.agents.install.cancel') {
      const cancellation = DaemonAgentInstallCancelResponseSchema.safeParse(execution.result);
      if (cancellation.success && cancellation.data.ok && args.input && typeof args.input === 'object'
          && 'jobId' in args.input && typeof args.input.jobId === 'string') {
        observeMachineAgentInstallJobCancellation({ ...accountContext.accountLifetime.scope, machineId }, args.input.jobId);
      }
    }
    return execution.ok ? args.actionId === 'projects.open'
      ? await completeUiProjectOpenResult(accountContext, execution.result, { signal: context.signal, requestId })
      : execution.result : execution;

    function settleRecoveredRollback(execution: ActionExecuteResult) {
      if (recovery?.resume && !execution.ok && isActionOutcomeUnknownErrorCodeV1(execution.errorCode)) {
        return { ...execution, errorCode: ROLLBACK_RESPONSE_UNAVAILABLE, error: ROLLBACK_RESPONSE_UNAVAILABLE };
      }
      if (recovery && (execution.ok || execution.errorCode !== ROLLBACK_RESPONSE_UNAVAILABLE)) delete recovery.resume;
      return execution.ok ? execution.result : execution;
    }
  };
  type AgentsBackendsListArgs = Parameters<NonNullable<ActionExecutorDeps['agentsBackendsList']>>[0];
  const readAgentCatalogInventory = async (args: AgentsBackendsListArgs) => {
    if (!accountContext) throw new AcpCatalogOperationError('not_authenticated');
    const settings = captured?.rawSettingsBaseline
      ? Promise.resolve(captured.rawSettingsBaseline) : accountContext.readRawSettingsSnapshot();
    const [{ raw }, { catalog }] = await Promise.all([
      settings, readAcpCatalogInContext(accountContext, undefined, undefined, { settings, row: captured?.agentInventoryRow }),
    ]);
    const preferences = captured?.rawSettingsBaseline ? captured.settings : settingsParse(raw);
    accountContext.assertCurrent();
    return listAgentBackendsForVoiceTool({ ...args,
      serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime, acpCatalogSnapshot: catalog,
      backendEnabledByTargetKey: preferences.backendEnabledByTargetKey ?? null });
  };
  const resolveDefaultSessionAgentTarget = async (machineId: string | undefined) => {
    const inventory = await readAgentCatalogInventory({ machineId, sessionCreateOnly: true, catalogOnly: true });
    return inventory.items.find(item => item.targetKey === inventory.defaultTargetKey)?.agentTarget;
  };
  const resolveNativeInventoryProbeTarget = async (args: Readonly<{
    agentId?: string; machineId?: string; serverId?: string; backendTargetKey?: string; signal?: AbortSignal;
  }>): Promise<AgentInventoryProbeTarget | null> => {
    const selected = resolveActionBackendTargetSelection(args);
    if (!selected.ok) return null;
    const target = selected.selection.canonicalBackendTarget;
    if (target?.configuredBackendId || target?.sourceKind === 'configured') {
      if (!accountContext || !args.machineId) return null;
      const { catalog } = await readAcpCatalogInContext(accountContext, args.signal);
      accountContext.assertCurrent();
      if (catalog.status !== 'ready') return null;
      const projection = await loadDaemonMergedProjectionInputs({
        machineId: args.machineId, serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        sections: ['agentsById'],
        signal: args.signal ?? accountContext.invocationSignal,
      });
      accountContext.assertCurrent();
      if (!projection) return null;
      const entry = getResolvedBackendCatalogEntries({
        ...projection, enabledAgentIds: [], acpCatalogSnapshot: catalog,
        backendEnabledByTargetKey: readAccountSettingsSnapshot().backendEnabledByTargetKey,
      }).find(candidate => candidate.backendTargetKey === selected.selection.backendTargetKey);
      return entry ? { agentId: entry.catalogAgentId ?? entry.agentId, backendTargetParam: target } : null;
    }
    const resolved = resolveAgentInventoryProbeTarget(args);
    return resolved.ok ? { ...resolved.target, backendTargetParam: target ?? resolved.target.backendTargetParam } : null;
  };

  const resolveSessionMachineId = (sessionId: string, serverId?: string | null): string => {
    const exactServerId = String(serverId ?? '').trim();
    return readMachineControlTargetForSession(exactServerId
      ? { sessionId, serverId: exactServerId }
      : sessionId)?.machineId ?? '';
  };
  const readAccountSessionControlTarget = async (account: LazyActionAccountContext, sessionId: string, signal?: AbortSignal) => {
    const result = await runWithServerRequestAuthorityForServerAccountScope({
      scope: account.accountLifetime.scope, activeRequest: account.request,
    }, authority => readMachineControlTargetForSessionAuthority({
      authority, sessionId, signal, isCurrent: account.accountLifetime.isCurrent,
    }));
    account.assertCurrent();
    throwIfAborted(signal);
    return result;
  };

  const readOwnedSessionForCrewEdit = async (account: LazyActionAccountContext, sessionId: string, context: ActionExecutorContext) => {
    assertExpectedActionAccount(account, context);
    const opened = await readAccountSessionControlTarget(account, sessionId, context.signal).catch(error => {
      if (!(error instanceof SessionSnapshotReadError) || error.httpStatus !== 403 && error.httpStatus !== 404) throw error;
      return null;
    });
    const session = opened?.session;
    return session && isSessionAccessOwner(session.access, session.accessLevel) ? session : null;
  };
  const ownsSession = (sessionId: string) => {
    const session = storage.getState().sessions[sessionId];
    return session !== undefined && isSessionAccessOwner(session.access, session.accessLevel);
  };
  const modelNotSaved = { ok: false, errorCode: SESSION_MODEL_NOT_SAVED_V1, error: SESSION_MODEL_NOT_SAVED_V1 } as const;
  /** The Session runs where nobody can write this person's record. This device can, so it saves the model choice. */
  const saveModelIntentAsRequester = async (target: Readonly<{ sessionId: string; serverId?: string | null }>, ref: SessionModelRef, updatedAt: number) => {
    const nowMs = () => updatedAt;
    const candidate = 'source' in ref ? createModelIntentV2MetadataCasCandidate({ selection: { v: 2, ref, updatedAt: 0 }, nowMs })
      : createModelIntentMetadataCasCandidate({ selection: ref, nowMs });
    await sync.patchSessionMetadataWithRetry(target.sessionId, candidate.update, { serverId: target.serverId?.trim() || null,
      ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}) });
  };
  const crewSessionUnavailable = { ok: false, errorCode: 'session_crew_unavailable',
    error: 'session_crew_unavailable', effectAttempted: false } as const;

  const deliverSessionMessage = createSessionMessageDelivery({ account: accountContext,
    composerSubmission: opts?.sessionMessageComposerSubmission,
    authoredInApp: opts?.sessionMessageAuthoringInput !== undefined, readTarget: readAccountSessionControlTarget,
    assertExpectedAccount: assertExpectedActionAccount,
    startStoppedSession: (account, stopped, context) => startStoppedSession(account, stopped, context),
    onReplyAwaited: opts?.onSessionReplyAwaited });

  const readAccountAcpCatalog: NonNullable<ActionExecutorDeps['readAccountAcpCatalog']> = async ({ signal }) => {
    if (!accountContext) return { status: 'unavailable', reason: 'unauthorized' };
    const { catalog } = await readAcpCatalogInContext(accountContext, signal);
    accountContext.assertCurrent();
    return catalog;
  };
  const didResumeAfterUnknownReply = async (
    account: LazyActionAccountContext, session: Awaited<ReturnType<typeof readAccountSessionControlTarget>>['session'],
    machineId: string, errorCode: string | undefined, signal?: AbortSignal,
  ): Promise<boolean> => {
    if (session.active !== false || !isActionOutcomeUnknownErrorCodeV1(errorCode)) return false;
    // The transport can lose the start's reply after the exact Session became active at Home.
    const current = await readAccountSessionControlTarget(account, session.id, signal).catch(() => null);
    return current?.session.active === true && projectSessionMessageTarget(current).machineId === machineId;
  };
  const resumeAccountSession = async ({
    account, session, machineTarget, actionRequestId, approvedNewDirectoryCreation, resumeRequest, signal, context, heldOriginal, waitForReady,
  }: Pick<Parameters<NonNullable<ActionExecutorDeps['sessionOpen']>>[0],
    'actionRequestId' | 'approvedNewDirectoryCreation' | 'resumeRequest' | 'signal'> & Readonly<{
    account: LazyActionAccountContext;
    session: Awaited<ReturnType<typeof readAccountSessionControlTarget>>['session'];
    machineTarget: Pick<NonNullable<Awaited<ReturnType<typeof readAccountSessionControlTarget>>['target']>, 'machineId' | 'basePath'>;
    context?: ActionExecutorContext;
    /** A waiting message this start delivers. Dated with `queuedAt`, a later Stop refuses it. */
    heldOriginal?: Readonly<{ queuedAt?: number }>;
    /** The caller talks to the runtime next, so an accepted start is not enough. */
    waitForReady?: true;
  }>) => {
    const sessionId = session.id;
    const target = resolveSessionActionDefaultBackend({ session });
    const settings = readAccountSettingsSnapshot();
    const pluginSettings = await readAgentScopedPluginSettingsSnapshot({
      agentId: target?.defaultAgentId ?? null, machineId: machineTarget.machineId,
      serverId: account.serverId, accountLifetime: account.accountLifetime,
      accountSettings: settings, signal,
    });
    const acpCatalogSnapshot = resolveConfiguredAcpBackendId({ metadata: readSessionOwnerMetadataView(session) })
      ? await readAccountAcpCatalog({ signal })
      : undefined;
    account.assertCurrent();
    const base = buildResumeSessionBaseOptionsFromSession({
      sessionId, session,
      permissionOverride: getPermissionModeOverrideForSpawn(session),
      modelOverride: target?.agentTarget || target?.backendTarget
        ? getModelOverrideForSpawn(session, resolveBackendTargetKeyV2(target.agentTarget ?? target.backendTarget!))
        : null,
      resumeTargetOverride: { machineId: machineTarget.machineId, directory: machineTarget.basePath },
      resumeCapabilityOptions: {
        ...buildResumeCapabilityOptionsFromUiState({ settings, pluginSettings, results: undefined }),
        acpCatalogSnapshot,
        currentAgentCapabilities: opts?.currentAgentCapabilities,
      },
    });
    if (!base) return null;
    const backgroundAccountLifetime = captureActiveServerAccountScopeLifetime();
    if (target?.defaultAgentId && backgroundAccountLifetime
      && areServerAccountScopesEqual(backgroundAccountLifetime.scope, account.accountLifetime.scope)) {
      fireAndForget(ensureAgentInstallablesBackground({
        agentId: target.defaultAgentId, machineId: base.machineId,
        serverId: account.serverId, settings, resumeSessionId: base.resume ?? null,
        accountLifetime: backgroundAccountLifetime,
      }), { tag: `session.open.installables.${target.defaultAgentId}` });
    }
    // Admitted Resume outlives its caller; Account retirement still fences it.
    const resumed = await resumeSession({
      ...base, ...(resumeRequest ? resumeRequest : {}), ...(waitForReady ? { waitForReady, spawnNonce: randomUUID() } : {}), serverId: account.serverId, accountLifetime: account.accountOnlyLifetime,
      actionContext: context,
      executionAuthority: heldOriginal ? 'present_user' : context?.authority ?? 'account_automation',
      executionAuthorization: { provenance: 'user_request', requestId: actionRequestId ?? randomUUID(),
        ...(heldOriginal?.queuedAt !== undefined ? { requestedAt: heldOriginal.queuedAt } : {}) },
      ...(approvedNewDirectoryCreation === true ? { approvedNewDirectoryCreation: true } : {}),
      ...(target?.defaultAgentId ? buildResumeSessionExtrasFromUiState({
        agentId: target.defaultAgentId, settings, pluginSettings, session,
      }) : {}),
    });
    if (resumed.type === 'error'
      && await didResumeAfterUnknownReply(account, session, machineTarget.machineId, resumed.rpcErrorCode ?? resumed.errorCode, signal)) {
      return { type: 'success' as const, sessionId };
    }
    return resumed;
  };
  /** Starts a Session for work only a running one takes. Nothing comes back once it answers; the computer keeps one that runs. */
  const startSession: Parameters<typeof createSessionMessageDelivery>[0]['startStoppedSession'] = async (account, { session, target }, context) => {
    const resumed = target && await resumeAccountSession({ account, session, machineTarget: target,
      signal: context.signal, context, waitForReady: true });
    if (!resumed) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
    return resumed.type === 'error' ? { ok: false, errorCode: resumed.rpcErrorCode ?? resumed.errorCode, error: resumed.errorMessage,
      ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}) } : null;
  };
  const startStoppedSession: typeof startSession = async (account, stopped, context) =>
    stopped.session.active === false ? await startSession(account, stopped, context) : null;
  /** Null when this Session or its computers need no recap: then the computers exchange the Agent's own conversation. With `copy` the Session stays and a new one starts. */
  const moveOwnSessionByRecap = async (account: LazyActionAccountContext, input: Readonly<{
    sessionId: string; targetMachineId: string; targetPath?: string; workspaceAction?: HandoffWorkspaceActionV1; requestId: string; signal?: AbortSignal;
    opened: Awaited<ReturnType<typeof readAccountSessionControlTarget>>; copy?: CopiedConversation; maxSeedChars?: number;
  }>, context: ActionExecutorContext) => {
    const { sessionId, targetMachineId, signal, opened: { session: openedSession, target: openedTarget } } = input;
    const { serverId, accountLifetime } = account;
    const readSession = () => readAccountSessionControlTarget(account, sessionId, signal);
    if (!isSessionAccessOwner(openedSession.access, openedSession.accessLevel)) return null;
    const { moveSessionByRecap } = await import('@/sync/domains/sessionHandoff/moveSessionByRecap');
    const { maxSeedChars, ...move } = input;
    return await moveSessionByRecap({ ...move, serverId, opened: { session: openedSession, machineId: openedTarget?.machineId ?? null }, readSession,
      readForeignMachineRole: machineId => readUiAccountActionForeignMachineRole(account, machineId),
      settings: maxSeedChars === undefined ? readAccountSettingsSnapshot() : { sessionReplayMaxSeedChars: maxSeedChars },
      readDataKey: async () => {
        const { readSessionDataKeyForMove } = await import('@/sync/api/session/sessionDataKeyEnvelopesApi');
        return await readSessionDataKeyForMove({ scope: accountLifetime.scope, sessionId, isCurrent: accountLifetime.isCurrent, signal });
      },
      checkFolder: async (machineId, directory) => {
        const checked = await createUiSessionSpawnNewDirectoryApprovalPreflight(account)({
          input: { executionTarget: { serverId, machineId }, directory }, ...(signal ? { signal } : {}) });
        if (checked.type === 'not_required') return null;
        const refusal = checked.type === 'error' ? checked.result
          : projectSessionCreationTargetPreparationFailureV1({ ok: false, code: 'invalid_directory' });
        const { code } = refusal;
        const launchError = 'launchError' in refusal ? refusal.launchError : undefined;
        return { ok: false, errorCode: launchError?.code ?? code, error: launchError?.message ?? code };
      },
      checkAgent: async (machineId, target) => {
        const [readiness] = await readAgentTargetReadinessV1(deps, machineId, [target], { ...context, serverId, signal }) ?? [];
        if (readiness !== 'notInstalled') return null;
        const code = SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING;
        return { ok: false, errorCode: code, error: 'The Agent is not installed on the destination.', effectAttempted: false };
      },
      stop: async () => {
        const stopped = await sessionStopWithServerScope(sessionId, { serverId, stopIntent: 'lifecycle_control', signal, actionContext: context,
          scope: accountLifetime.scope, isCurrent: accountLifetime.isCurrent, account });
        return stopped.success || stopped.code === 'session_stop_not_found' ? null
          : { ok: false, errorCode: stopped.errorCode ?? stopped.code ?? 'session_stop_failed', error: stopped.message ?? 'session_stop_failed' };
      },
      updateMetadata: (update, sentSecrets) => sync.patchSessionMetadataWithRetry(sessionId, update, { serverId, accountLifetime, sentSecrets }),
      startThere: async (moved, from) => {
        const { executeSessionSpawnNewAction } = await import('./sessionSpawnNewAction');
        const { executionTarget, agentTarget } = moved.start;
        const startContext: ActionExecutorContext = { ...context, ...moved.context, actionRequestId: randomUUID(),
          presentUserConfirmation: undefined, presentUserApproval: undefined, actionAutomationAdmission: undefined,
          // Its settings were chosen when it began; today's defaults for new Sessions don't change them.
          sessionCreationDefaults: { context: buildManagedSessionDefaultsContext({}), authoredChoices: { executionTarget, agentTarget }, multiProviderPool: null } };
        const started = await executeSessionSpawnNewAction(moved.start, startContext, { execute: async (actionId, actionInput, actionContext) => {
          if (actionId !== 'session.spawn_new') return await executor.execute(actionId, actionInput, actionContext);
          return completeSpawnActionResult(await forwardSessionSpawnNew(projectSessionSpawnNewActionAuthoringInputV2(moved.start), startContext, undefined, from));
        } });
        if (!started.ok) return started;
        const { result } = started;
        if (result.type === 'error') return projectSessionSpawnNewRefusalFailureV1(result);
        if (result.type === 'pending' && result.outcome === 'unknown') return { ok: false, errorCode: 'outcome_unknown', error: 'outcome_unknown' };
        return { ok: true, ...(result.sessionId ? { sessionId: result.sessionId } : {}) };
      },
      resumeHere: async (session, machineTarget) => {
        const resumed = await resumeAccountSession({ account, session, machineTarget, signal, context });
        if (!resumed) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
        return resumed.type === 'error' ? { ok: false, errorCode: resumed.rpcErrorCode ?? resumed.errorCode, error: resumed.errorMessage,
          ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}) } : null;
      } });
  };
  /**
   * Null when the computer copies the conversation itself, with its person's sign-in. Without one there, this device starts the
   * copy as it starts a moved Session: the new Agent reads the messages, never the other Agent's own conversation.
   */
  const forkSessionByRecap = async (input: Readonly<{
    sessionId: string; machineId: string; forkPoint: SessionForkPoint; strategy?: string; maxSeedChars?: number; requestId: string; signal?: AbortSignal;
  }>, context: ActionExecutorContext) => {
    const { sessionId, machineId, forkPoint, strategy, maxSeedChars, requestId, signal } = input;
    if (!accountContext || !forksSessionByRecap({ session: storage.getState().sessions[sessionId],
      machine: resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId) })) return null;
    const refuse = (errorCode: string, errorMessage = errorCode) => ({ ok: false as const, errorCode, errorMessage, effectAttempted: false as const });
    if (strategy === 'native') return refuse(SPAWN_SESSION_ERROR_CODES.INVALID_REQUEST, 'Requested fork strategy is not supported');
    const selected = forkPoint.type === 'latest' ? null : Object.values(storage.getState().sessionMessages[sessionId]?.messagesById ?? {})
      .find(message => message.seq === forkPoint.upToSeqInclusive);
    if (forkPoint.type === 'seq' && !selected) return refuse('target_unavailable');
    const boundary = selected && forkPoint.type === 'seq' ? resolveSelectedForkMessageBoundary({ sequence: forkPoint.upToSeqInclusive,
      role: selected.kind === 'user-text' ? 'user' : 'agent', ...(strategy === FIRST_PROMPT_FORK_STRATEGY ? { firstUserSequence: forkPoint.upToSeqInclusive } : {}) }) : null;
    if (!boundary?.firstPrompt && !isSessionReplayEnabled(readAccountSettingsSnapshot().sessionReplayEnabled)) return refuse('action_disabled', 'disabled_by_settings');
    const text = selected && forkPoint.type === 'seq'
      ? resolveForkFromMessageSemantics({ message: selected, messageSeqInclusive: forkPoint.upToSeqInclusive }).restoredDraftText : null;
    const opened = await readAccountSessionControlTarget(accountContext, sessionId, signal);
    const copied = await moveOwnSessionByRecap(accountContext, { sessionId, targetMachineId: machineId, opened, requestId, signal, maxSeedChars,
      copy: { upToSeqInclusive: boundary?.cutoffSeqInclusive ?? opened.session.seq, firstPrompt: boundary?.firstPrompt === true,
        ...(text && selected ? { draft: { text, sourceMessageId: selected.id } } : {}) } }, context);
    if (!copied || !copied.ok) return copied;
    return copied.copySessionId ? { ok: true as const, childSessionId: copied.copySessionId } : refuse('target_unavailable');
  };
  const onPublicLinkIssued = opts?.onPublicLinkIssued
    ?? (accountContext ? createUiArtifactPublicLinkDelivery(accountContext) : undefined);
  const readDeploymentActionDeps = accountContext
    ? deferActionPort(() => createUiDeploymentActionDeps(accountContext, opts?.deliverDeploymentInventoryArtifacts)) : undefined;
  const readProjectSourceRecipients = deferActionPort(() => {
    const deploymentAction = readDeploymentActionDeps?.()?.deploymentAction;
    return accountContext && deploymentAction ? createUiProjectSourceRecipientDelivery(accountContext, deploymentAction) : undefined;
  });
  const privateLabelPrepare = accountContext ? createPrivateLabelActionPreparer(accountContext) : undefined;
  const prepareApiTokenAuthoringHost = (deployment: AccountApiTokenDeploymentInputV1 | null | undefined): ApiTokenDeploymentAuthoringHost => {
    if (deployment && accountContext && !areServerProfileIdentifiersEquivalent(deployment.serverId, accountContext.serverId)) {
      throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
    }
    return { privateLabelPrepare, ...(accountContext ? { nativeAccount: {
      accountId: accountContext.accountId, serverId: accountContext.serverId,
      isCurrent: async () => accountContext.credentialAuthorityKind === 'account' && accountContext.accountLifetime.isCurrent(),
    } } : {}) };
  };
  const executeReviewCommentAction = (opened?: NonNullable<typeof opts>['openedReviewCommentListContent']) => {
    const borrowed = opened && accountContext && areServerAccountScopesEqual(opened.scope, accountContext.accountLifetime.scope)
      ? opened : undefined;
    return createReviewCommentsHttpActionExecutor(accountContext ? {
      request: accountContext.request,
      readTransport: accountContext.readTransport,
      accountId: accountContext.accountId,
      openedReviewId: borrowed?.artifactId,
      resolveReviewResourceContext: async (reviewId, signal) => {
        if (borrowed?.artifactId === reviewId) {
          const artifact = await borrowed.read(signal);
          if (!artifact?.openAssociatedContent || !artifact.sealAssociatedContent || !artifact.associatedContentCommitment) {
            throw Object.assign(new Error('review_comment_encryption_material_unavailable'), { code: 'review_comment_encryption_material_unavailable' });
          }
          return { accountId: accountContext.accountId, resource: {
            reviewId, mode: artifact.storageMode, open: artifact.openAssociatedContent, seal: artifact.sealAssociatedContent,
            commitment: (purpose, canonicalInput) => artifact.associatedContentCommitment!(
              REVIEW_COMMENT_RESOURCE_COMMITMENT_DOMAIN_V1, [purpose, canonicalInput]),
          } };
        }
        const resource = await accountContext.resolveReviewResourceContext(reviewId, signal);
        return { accountId: accountContext.accountId, resource: {
          reviewId, mode: resource.mode, open: resource.open, seal: resource.seal,
          commitment: (purpose, canonicalInput) => resource.associatedContentCommitment(
            REVIEW_COMMENT_RESOURCE_COMMITMENT_DOMAIN_V1, [purpose, canonicalInput]),
        } };
      },
      resolveEventStorageContext: async (usage, signal) => {
        const captured = usage === 'identity' ? await accountContext.resolveAccountEncryption(signal) : undefined;
        const identity = captured?.identity;
        const context = await resolveReviewCommentEventStorageContext(accountContext.accountId, accountContext.credentials, {
          request: accountContext.request, readTransport: accountContext.readTransport,
          serverId: accountContext.serverId, encryption: captured?.encryption, signal, usage,
          ...(identity ? { readIdentity: async () => identity } : {}),
        });
        accountContext.assertCurrent();
        return context;
      },
    } : undefined);
  };
  const executePluginPermissionGrantAction = createPluginPermissionGrantHttpActionExecutor(accountContext ? { request: accountContext.request } : undefined);
  const executePluginWebhookAction = createPluginWebhookEndpointHttpActionExecutor(accountContext ? { request: accountContext.request } : undefined);
  const approvalCoordinator = getSharedBlockingApprovalCoordinator();
  const holdsLiveApprovalWaiter = (artifactId: string) => approvalCoordinator.getLiveWaiterCount(artifactId) > 0;
  const notifyBlockingApprovalPending = (
    { artifactId, request, signal }: Readonly<{ artifactId: string; request: ApprovalRequest; signal?: AbortSignal | undefined }>,
    scope: ServerAccountScope,
    humanDecisionRequired: boolean,
  ) => {
    if (signal?.aborted || !opts?.onBlockingApprovalPending) return;
    const voiceApprovalGuidance = request.v === 2 && humanDecisionRequired
      ? resolveVoiceApprovalGuidance(request.executionOriginV1) : undefined;
    opts.onBlockingApprovalPending({ artifactId, scope,
      ...(signal ? { signal } : {}), ...(voiceApprovalGuidance ? { voiceApprovalGuidance } : {}) });
  };
  const readCapturedFamilyPorts = accountContext ? deferActionPort(() =>
    createCapturedScopeFamilyPorts(accountContext, opts?.discussionAttachmentSources, onPublicLinkIssued, opts)) : undefined;
  const readMachineAccessAction = () => opts?.machineAccessAction ?? readCapturedFamilyPorts?.()?.machineAccessAction;
  const readOwnedWorkflowAction = accountContext ? deferActionPort(() => createUiWorkflowAction({ account: accountContext,
    readAdmittedSettings: readAccountSettingsSnapshot,
    workflowTriggerArmingPreset: opts?.workflowTriggerArmingPreset,
    newWorkflowTriggerId: opts?.newWorkflowTriggerId,
    listContributedActionDefinitions: opts?.listContributedActionDefinitions ?? listCurrentUiContextContributedActionDefinitions,
    resolveDefaultAgentTarget: resolveDefaultSessionAgentTarget,
    homeDomainAction,
  })) : undefined;
  const readWorkflowAction = () => opts?.workflowAction ?? readOwnedWorkflowAction?.();
  const readProjectSourceTeamMove = deferActionPort(() => {
    const machineAccessAction = readMachineAccessAction();
    const workflowAction = readWorkflowAction();
    const deploymentActionDeps = readDeploymentActionDeps?.();
    return accountContext && deploymentActionDeps?.deploymentAction && machineAccessAction && workflowAction
      ? createProjectSourceTeamMoveDeps(accountContext, {
        deploymentAction: deploymentActionDeps.deploymentAction,
        machineAccessAction,
        workflowAction,
        canRevealApiToken: async (context: ActionExecutorContext) =>
          Boolean(opts?.presentReissuedApiToken) || (context.surface === 'ui' && (await import('@/modal')).Modal.hasProvider()),
        revealApiToken: opts?.presentReissuedApiToken ?? (async ({ token, label, apiToken }, context) => {
          if (context.surface !== 'ui') return false;
          const { Modal } = await import('@/modal');
          if (!Modal.hasProvider()) return false;
          const { presentApiTokenRevealModal } = await import('@/components/settings/apiTokens/showApiTokenCreateModal');
          const { t } = await import('@/text');
          return await presentApiTokenRevealModal({
            token,
            apiToken: { ...apiToken, label },
            revealCopy: {
              title: label,
              shownOnce: t('settingsApiTokens.reveal.shownOnce'),
              copy: t('settingsApiTokens.reveal.copy'),
            },
            signal: context.signal,
          });
        }),
      })
      : undefined;
  });
  const settingsHost = resolveSettingsHost();
  const readRoleSourcePorts = deferActionPort(() => accountContext ? {
    accountId: accountContext.accountId,
    readRawAccountSettings: accountContext.readRawSettings,
    artifactStore: createRoleArtifactStoreV1(accountContext.workflowArtifacts),
    readPluginRoles: (signal?: AbortSignal) => readUiPluginRoleSources(accountContext, signal),
  } : null);
  const readAccountRoleAction = deferActionPort(() => accountContext ? createAccountRoleActionExecutorV1({
    ...readRoleSourcePorts()!,
    mutateRawAccountSettings: async (mutate, signal) => { await accountContext.mutateRawSettings(mutate, { signal }); },
    mutateAccountRoleOverrides: async (mutation, context) => {
      try {
        await mutatePromptLibraryRoleOverrideInContext(accountContext, mutation, context.signal);
      } catch (error) {
        if (!(error instanceof PromptLibraryRowOperationError)) throw error;
        throw createActionExecuteFailureError({ ok: false, errorCode: error.code, error: error.message });
      }
    },
    generateId: randomUUID,
  }) : null);

  const readCertificateIdentity = accountContext && deferActionPort(() => createAccountCertificateIdentityPort(accountContext));
  const readConfirmationPresenter = deferActionPort((): ActionExecutorDeps['presentUserActionConfirmation'] => {
    if (!accountContext || !readCertificateIdentity) return undefined;
    const present = createActionConfirmationPresenter(accountContext, {
      presentUserActionConfirmation: opts?.presentUserActionConfirmation, accountRoleAction: readAccountRoleAction(),
    });
    const mountedSignal = opts?.nativeConfirmationSignal;
    return async input => {
      const confirm = input.actionId === ACCOUNT_IDENTITY_CONNECT_ACTION_ID_V1 ? readCertificateIdentity().confirm(present) : present;
      if (!mountedSignal) return await confirm(input);
      const review = mergeAbortSignals([mountedSignal, input.context.signal]);
      try {
        if (review.signal.aborted) return false;
        return await confirm({ ...input, context: { ...input.context, signal: review.signal } });
      } finally {
        review.dispose();
      }
    };
  });
  const readConnectedServiceAction = deferActionPort(() => accountContext
    ? createUiConnectedServiceAction(accountContext, opts?.connectedServiceQuotaReadOptions, homeDomainAction) : undefined);
  const readWorkBoardArtifacts = deferActionPort(() => accountContext
    ? opts?.workBoardArtifacts ?? createWorkBoardArtifactPortV1(accountContext.workflowArtifacts, {
      shouldContinue: accountContext.accountLifetime.isCurrent,
    }) : undefined);
  const approvalArtifacts = createApprovalArtifactAccess({
    read: artifactId => accountContext ? accountContext.fetchArtifact(artifactId, { fresh: true, prepareRecipientKeys: false })
      : sync.fetchArtifactWithBody(artifactId, { fresh: true, prepareRecipientKeys: false }),
    // Scoped executors live for one invocation, unlike the shared fallback.
    reuseWriteBasis: Boolean(accountContext),
    ...(!accountContext ? {
      local: (artifactId: string) => storage.getState().artifacts[artifactId] ?? null,
      publish: (artifact: Parameters<ReturnType<typeof storage.getState>['updateArtifact']>[0]) => storage.getState().updateArtifact(artifact),
    } : {}),
  });
  const updateApprovalArtifact = async ({ artifactId, request, context, expectedStatus }: Readonly<{
    artifactId: string; request: ApprovalRequest | TargetActionApprovalRequestV1; context?: ActionExecutorContext;
    expectedStatus?: ApprovalRequest['status'];
  }>) => {
    // Only the known Home-open ACK and a decided terminal outcome may outlive their
    // invoking presentation/intent; target decisions keep their captured Account lifetime.
    const basis = approvalArtifacts.takeWriteBasis(artifactId);
    let settlement = accountContext && request.v === 2
      ? await captureApprovalSettlementAccount(accountContext, request, basis) : null;
    const acquired = settlement ? null : basis;
    try {
      let writeAttempted = false;
      const attemptWrite = (cachedBasis: typeof acquired, artifactAccount = settlement ?? accountContext) => writeApprovalRequestArtifact({
        artifactId, request, expectedStatus,
        read: async id => cachedBasis ?? (artifactAccount
          ? await artifactAccount.fetchArtifact(id, { fresh: true, prepareRecipientKeys: false })
          : await sync.fetchArtifactWithBody(id, { fresh: true, prepareRecipientKeys: false })),
        write: async (writeBasis, header, body) => {
          writeAttempted = true;
          if (artifactAccount) {
            // A forwarded decision never writes `executing` here. Record custody before
            // the app's CAS so a lost acknowledgement cannot strand the claim.
            const claiming = request.v === 2 && request.status === 'executing';
            const claimHeader = claiming ? await artifactAccount.retainApprovalClaim(artifactId) : undefined;
            const committed = await artifactAccount.updateArtifact(artifactId, claimHeader ? { ...header, ...claimHeader } : header,
              body, writeBasis, undefined, { savedBy: null }).catch(error => {
              if (claimHeader && error instanceof Error && 'writeCommitted' in error && error.writeCommitted === false) {
                artifactAccount.clearApprovalClaim(artifactId);
              }
              throw error;
            });
            if (committed) {
              if (!claiming) accountContext?.clearApprovalClaim(artifactId);
              if (artifactAccount === accountContext) approvalArtifacts.rememberWriteBasis(committed);
            }
            return;
          }
          // Focused Sync borrows this validated read as its expected CAS basis.
          storage.getState().updateArtifact(writeBasis);
          try { await sync.updateArtifactWithHeader(artifactId, header, body, { savedBy: null }); }
          catch (error) {
            const latest = await sync.fetchArtifactWithBody(artifactId, { fresh: true, prepareRecipientKeys: false });
            if (latest) storage.getState().updateArtifact(latest);
            throw error;
          }
        },
      });
      let written: Awaited<ReturnType<typeof attemptWrite>>;
      try {
        written = await attemptWrite(acquired);
        if (acquired && !writeAttempted && !written.ok) written = await attemptWrite(null);
      } catch (error) {
        if (settlement || !accountContext || request.v !== 2
          || !(error instanceof Error && 'code' in error && error.code === 'action_account_scope_changed')) throw error;
        // The incumbent write may be the first to observe external vault replacement.
        // Settle the already executed claim through its CAS, without replaying the Action.
        settlement = await captureApprovalSettlementAccount(accountContext, request, basis, 'after_scope_refusal');
        if (!settlement) throw error;
        written = await attemptWrite(null);
      }
      if (written.ok) {
        approvalCoordinator.notifyApprovalUpdated({ artifactId, request });
        // Background Home readers observe consent through the existing feed.
        const artifactAccount = settlement ?? accountContext;
        if (artifactAccount) publishHomeAccountChange(artifactAccount.serverId, [artifactId], { changeKinds: ['artifact'] });
      }
      return written;
    } finally { settlement?.dispose(); }
  };
  const readUsageActions = deferActionPort(() => accountContext ? { ...createUiUsageActionPorts(accountContext, opts?.usageRecapRender),
    ...(opts?.reviewUsageRecapPreview ? { reviewRecapPreview: opts.reviewUsageRecapPreview } : {}),
    ...(opts?.usageQueryRead ? { query: opts.usageQueryRead, queryPresentation: opts.usageQueryRead } : {}),
    ...(opts?.usageExportDocument ? { receiveExportDocument: opts.usageExportDocument } : {}) } : undefined);
  const readPublicProfileActions = deferActionPort<ActionExecutorDeps['publicProfileActions']>(() => {
    const home = readRawHomeDomainAction();
    const usage = readUsageActions();
    return accountContext && home && usage
      ? createUiPublicProfileActionPorts(accountContext, home, usage,
        (actionId, input, context) => executor.execute(actionId, input, context)) : undefined;
  });
  const scmActionExecute = opts?.scmActionExecute ?? createUiScmAction(accountContext, { onDispatched: opts?.onScmDispatched,
    ...(accountContext ? { readSessionTarget: (sessionId: string, signal?: AbortSignal) => readAccountSessionControlTarget(accountContext, sessionId, signal) } : {}) });
  const readRawHomeDomainAction = () => opts?.homeDomainAction ?? readCapturedFamilyPorts?.()?.homeDomainAction;
  const readReviewHumanAction = deferActionPort(() => {
    if (!accountContext) return undefined;
    const opened = opts?.openedReviewHumanState;
    return createReviewHumanHttpActionExecutor(accountContext,
      opened && areServerAccountScopesEqual(opened.scope, accountContext.accountOnlyLifetime.scope) ? opened.state : undefined);
  });
  const homeDomainAction = opts?.homeDomainAction || readCapturedFamilyPorts
    ? ((args: Parameters<NonNullable<ActionExecutorDeps['homeDomainAction']>>[0]) => {
      if (isReviewHumanActionIdV1(args.actionId)) {
        const reviewHumanAction = readReviewHumanAction();
        if (reviewHumanAction) return reviewHumanAction({ ...args, actionId: args.actionId });
      }
      // Section intents need the opened Account organization owner even when a mounted
      // surface supplies the ordinary Home HTTP transport for the other families.
      const owner = isSessionOrganizationResourceAction(args.actionId)
        ? readCapturedFamilyPorts?.()?.homeDomainAction : undefined;
      return (owner ?? readRawHomeDomainAction()!)(args);
    })
    : undefined;
  const readProviderAction = deferActionPort(() => accountContext
    ? createUiProviderActionExecuteV1(accountContext, { onRpcDispatched: opts?.onProviderRpcDispatched })
    : undefined);
  const readArtifactAction = deferActionPort(() => accountContext
    ? createUiArtifactAction(accountContext, { onPublicLinkIssued,
      resolveReviewLinkMaterial: opts?.resolveReviewLinkMaterial,
      reviewLinkMaterialRegistry: opts?.resolveAccountReviewLinkMaterialRegistry?.(accountContext),
      consumeArtifactSignedInLinkSecret: opts?.consumeArtifactSignedInLinkSecret,
      onArtifactSignedInLinkOpened: opts?.onArtifactSignedInLinkOpened, artifactView: opts?.artifactView,
      hostedArtifactBinary: opts?.hostedArtifactBinary })
    : undefined);
  const readCloudSocialPostAction = deferActionPort(() => accountContext
    ? createUiCloudSocialPostAction(accountContext) : undefined);
  const readThemeAction = deferActionPort(() => accountContext ? createThemeActionExecute({
    customCss: {
      read: async () => (await accountContext.readSettings()).customThemeCss,
      write: async (input, signal) => {
        const result = await accountContext.mutateRawSettings(raw => ({
          ...raw,
          customThemeCss: { ...settingsParse(raw).customThemeCss, ...input },
        }), { signal, observeOutcome: true });
        requireOneShotAccountSettingsMutationApplied(result);
      },
    },
    runtime: {
      preview: getThemeTryOnOwner(),
      coverage: document => prepareThemeProfileCss(document.profile).coverage,
      detailedCoverage: document => prepareThemeProfileCss(document.profile).detailedCoverage,
      surfaceMap: (document, mode) => projectThemeSurfacePaintMap(document, mode, {
        composerSurfaceStyle: storage.getState().settings.composerSurfaceStyle,
      }),
    },
    withRegistryLifecycle: (operation, context) => operation(bindThemeRegistryLifecycle({
      expectedScope: accountContext.accountLifetime.scope, signal: context.signal,
    })),
    withLibrary: (operation, signal) => sync.withThemeProfileLibrary(operation,
      { expectedScope: accountContext.accountLifetime.scope, signal }),
    clientId: () => apiSocket.getSocketId(),
    readSelection: () => readThemeProfileReferenceSelection(storage.getState().localSettings.themeProfileSelection),
    dispatchClientAction: async request => {
      const machineId = resolveUiAccountActionFallbackMachineId(accountContext);
      if (!machineId) return clientActionUnavailable(request.actionId);
      const input = { ...request.input, includeDevices: false };
      try {
        const response = await apiSocket.callClientAction({ machineId,
          request: buildUiActionDispatchRequestV1({ ...request, input }),
          answeringClient: { clientId: apiSocket.getSocketId(), requireSingle: true, includeCandidates: true },
          signal: request.context.signal,
        });
        const execution = parseClientActionDispatchResult(request.actionId, response.result);
        if (!execution) return { ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' };
        if (!execution.ok) return execution;
        // The shared dispatch parser validated this exact Action's output at the network boundary.
        const result = execution.result as ThemeActionOutput;
        return { ...result, devices: response.answeringClients ?? [] };
      } catch (error) {
        if (readRpcFailureCode(error) === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) {
          return clientActionUnavailable(request.actionId);
        }
        throw error;
      }
    },
  }) : undefined);
  const readProfileAction = deferActionPort(() => accountContext
    ? createUiProfileActionExecuteV1(accountContext, { onRpcDispatched: opts?.onProviderRpcDispatched }) : undefined);
  const readRegistryAction = deferActionPort(() => accountContext && promptLibraryStore?.organization
    ? createUiRegistryActionExecuteV1(accountContext, promptLibraryStore.organization, opts?.debounceRegistryQuery) : undefined);
  const readPersonalSavedSecretAction = deferActionPort(() => {
    const home = readRawHomeDomainAction();
    return accountContext && home ? createUiPersonalSavedSecretActionExecute(accountContext, home,
      () => readDeploymentActionDeps?.()?.deploymentAction) : undefined;
  });
  const readMcpServerAction = deferActionPort(() => accountContext ? createUiMcpServerActionExecuteV1(accountContext, readConnectedServiceAction(), {
    registryActionExecute: readRegistryAction(),
    personalSavedSecretActionExecute: readPersonalSavedSecretAction(),
  }) : undefined);
  const readProjectsContextUpdate = deferActionPort(() => createUiProjectContextAction(accountContext));
  const readHomeRuntimeActionExecute = deferActionPort(() => createUiHomeRuntimeActionExecute(accountContext, opts?.homeRuntimeRunner));
  const readSessionWaitIdle = deferActionPort(() => createUiSessionWaitIdleActionDep(accountContext));
  const readUiPetChooseAction = deferActionPort(() => createUiPetChooseAction(accountContext ?? null, opts?.openRoute));
  const readPreparePetImport = deferActionPort(() => createUiPetImportPrepare(accountContext ?? null));
  const readRemoteHostAction = deferActionPort(() => accountContext
    ? createUiRemoteHostActionExecuteV1(accountContext, opts?.openRoute, opts?.homeRuntimeRunner) : undefined);
  const readPetAction = deferActionPort(() => createUiPetActionExecute(accountContext ?? null, async context => {
    if (!accountContext || !promptLibraryStore?.organization) throw new Error('registry_catalog_unavailable');
    return createUiRegistryHostV1(accountContext, promptLibraryStore.organization, context);
  }));
  const readSessionCapabilities = deferActionPort(() => createUiSessionCapabilityActionDeps(accountContext));
  const readSessionHandoffRecovery = deferActionPort(() => createUiSessionHandoffRecoveryActionDeps(actionMachineRpc, accountContext ?? null));
  const readSessionCatalog = deferActionPort(() => createUiSessionCatalogActionDeps(accountContext, actionSessionRpc));
  const readBotTemplateAction = accountContext ? deferActionPort(() => createUiBotTemplateAction(
    accountContext, opts?.openBotTemplate ?? (async input => {
      const { router } = await import('expo-router');
      const { buildBotTemplateEditorRoute } = await import('@/components/sessions/bots/templates/botTemplateEditorDestination');
      router.push(buildBotTemplateEditorRoute(input));
    }), promptLibraryStore?.organization, () => deps, { onPublicLinkIssued },
  )) : undefined;
  const prepareWorkflowRequesterDisclosures = async (actionId: ActionId, context: ActionExecutorContext,
    machineIds: readonly string[]) => {
    const machineAccessAction = readMachineAccessAction();
    if (!accountContext || !machineAccessAction) return [];
    accountContext.assertCurrent();
    const disclosures = [];
    let admittedMode: Awaited<ReturnType<typeof accountContext.resolveAccountMode>> | undefined;
    for (const machineId of new Set(machineIds)) {
      const disposition = await readRequesterSessionSpawnDisposition({ accountId: accountContext.accountId,
        machineId, publishedAccess: undefined, readAccess: () => machineAccessAction({ actionId: 'machines.access.grants.list',
          input: { serverId: accountContext.serverId, machineId, includeAccessClass: true }, context,
          ...(context.signal ? { signal: context.signal } : {}) }) });
      accountContext.assertCurrent();
      if (disposition.kind === 'refused') {
        if (actionId !== 'workflow.run.start' && 'accessRefusal' in disposition
          && disposition.accessRefusal?.code === 'access_denied') {
          const refusal = disposition.accessRefusal;
          return normalizeWorkflowActionThrownError(createActionExecuteFailureError({ ok: false,
            errorCode: refusal.code, error: refusal.code, effectAttempted: false }), undefined, true, actionId);
        }
        return projectRequesterSessionSpawnRefusal(disposition);
      }
      // The class the person reviews is the one their confirmation carries to the Home.
      if (disposition.kind === 'requester') {
        await requireMachineRequesterCustodyAccessV1({ requesterAccountId: accountContext.accountId,
          accountEncryptionMode: async () => admittedMode ??= await accountContext.resolveAccountMode(context.signal),
          scopedStart: actionId === 'workflow.run.start',
          machine: { access: disposition.machineAccess, accessClass: disposition.machineAccess.effectiveAccessClass } });
        // A Workflow acts there as this person, so their sign-in goes along where a Session start carries none.
        disclosures.push({ ...disposition.disclosure, fullSignIn: true,
          ...(disposition.accessClass ? { effectiveAccessClass: disposition.accessClass.effective } : {}) });
      }
    }
    return disclosures;
  };

  const deps: ActionExecutorDeps = {
    browserProfileLoginsImport: ({ input, context }) => importBrowserProfileLoginsInContext(accountContext ?? null, input,
      call => actionMachineRpc({ serverId: accountContext?.serverId, accountId: accountContext?.accountId,
        machineId: call.machineId, method: call.method, payload: call.input,
        signal: context.signal, operationTimeoutMs: null }), context.signal),
    prepareHostReviewedChildren: async request => {
      // Natural Session operands resolve after this dependency graph is built.
      // Machine preparation consumes that exact Home, just as Session delivery does.
      const demand = request.machineRuntimeDemand;
      const targetSessionId = demand?.target.kind === 'session' ? demand.target.sessionId : undefined;
      let serverId = demand?.serverId ?? (targetSessionId
        ? resolveServerIdForSession(deps, request.context, targetSessionId) : request.context.serverId);
      if (!serverId && targetSessionId && deps.resolveSessionReference) {
        // A bare id without a known Home has not selected an Account. Resolve
        // it through the incumbent corpus before Machine preparation, preserving
        // unknown/ambiguous/incomplete targets instead of blaming admission.
        const resolved = await deps.resolveSessionReference({ sessionId: targetSessionId,
          context: request.context, actionId: request.actionId, signal: request.context.signal });
        if (resolved.kind !== 'unique') return projectSessionReferenceFailure(resolved);
        serverId = resolved.address.serverId;
      }
      const ownedAccount = !accountContext && demand && serverId
        ? await captureLazyActionAccountContext(serverId, request.context.signal) : undefined;
      const account = accountContext ?? ownedAccount;
      try {
        if (ownedAccount) assertExpectedActionAccount(ownedAccount, request.context);
        const refusal = await prepareUiManagedProvisionerAdmission(request, account, opts?.admittedPresetAuthorCensus);
        if (refusal) return refusal;
        const wake = await prepareUiManagedMachineWake(request, account, opts?.sessionMessageAuthoringInput !== undefined,
          opts?.sessionMessageComposerSubmission?.legacyAttachments !== undefined);
        if (wake && 'ok' in wake) return wake;
        const execute = wake?.executeAdmittedAction;
        const prepared = ownedAccount && execute ? { ...wake, executeAdmittedAction: (execution: Parameters<typeof execute>[0]) =>
          ownedAccount.runPrepared(() => execute(execution), getActionSpec(request.actionId).sideEffectClass) } : wake;
        // What Voice holds of a shared window leaves only after the person saw where it goes, whatever their message rule says.
        if (request.actionId === 'session.message.send' && opts?.sessionMessageComposerSubmission?.reviewLabel) {
          return { children: [], ...prepared, requiredByPolicy: true };
        }
        if (prepared) return prepared;
        return request.actionId === PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1
          ? await readProjectSourceTeamMove()?.prepareHostReviewedChildren?.(request) ?? null : null;
      } finally {
        ownedAccount?.dispose();
      }
    },
    buildApprovalPreview: async ({ actionId, input, context, defaultPreview }) => {
      const attached = actionId === 'session.message.send' ? opts?.sessionMessageComposerSubmission?.reviewLabel : undefined;
      if (attached) return { ...defaultPreview, summary: attached };
      if (actionId === 'settings.invoke' && accountContext && isAccountEncryptionDowngradeSettingsInvocationV1(input)) {
        accountContext.assertCurrent();
        const currentness = await fetchAccountEncryptionCurrentness(accountContext.credentials, {
          request: accountContext.request, signal: context.signal,
        });
        accountContext.assertCurrent();
        if (currentness.rotatedContentKeyFingerprint) {
          return { ...defaultPreview, accountEncryptionNotice: ROTATED_E2EE_REENABLE_UNAVAILABLE };
        }
      }
      if (actionId === 'settings.invoke' && accountContext && readAccountEncryptionConversionTargetV1(input) === 'e2ee') {
        accountContext.assertCurrent();
        const { credentials, request } = accountContext;
        const currentness = await fetchAccountEncryptionCurrentness(credentials, { request, signal: context.signal });
        accountContext.assertCurrent();
        try {
          await refuseEncryptionWithoutAccountKey({ credentials, currentness, request, signal: context.signal });
        } catch (error) {
          if (!(error instanceof HappyError) || !error.code) throw error;
          return { ok: false, errorCode: error.code, error: error.message };
        }
        const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext.serverId });
        if (snapshot.status === 'ready' && !canChangeAccountEncryptionModeOnHome({ snapshot, settings: readAccountSettingsSnapshot(), mode: 'e2ee' })) {
          return { ...defaultPreview, accountEncryptionNotice: ACCOUNT_ENCRYPTION_OPT_OUT_UNAVAILABLE };
        }
      }
      if (actionId === PROJECT_SOURCE_MOVE_TO_TEAM_ACTION_ID_V1) {
        const projectSourceTeamMove = readProjectSourceTeamMove();
        if (projectSourceTeamMove) return projectSourceTeamMove.buildApprovalPreview(input, context, defaultPreview);
      }
      const machineAccessAction = readMachineAccessAction();
      if (!accountContext || !machineAccessAction) return defaultPreview;
      if (!isSessionSpawnNewActionIdV1(actionId)) {
        try {
          let machineIds: string[] = [];
          if (actionId === 'workflow.run.start') {
            if (context.externalActionTarget?.kind === 'machine') machineIds = [context.externalActionTarget.machineId];
          } else if (actionId === 'workflow.trigger.add') {
            const selected = WorkflowTriggerAddRequestV1Schema.safeParse(input);
            if (selected.success) {
              if (selected.data.project) machineIds = selected.data.project.machineId === undefined ? [] : [selected.data.project.machineId];
              else if ('lifetimeSession' in selected.data && selected.data.lifetimeSession) machineIds = [(await createUiTriggerSessionResolver(accountContext)(
                selected.data.lifetimeSession.sessionId, { signal: context.signal })).project.machineId];
            }
          } else if (actionId === 'workflow.trigger.update') {
            const selected = WorkflowTriggerUpdateRequestV1Schema.safeParse(input);
            if (selected.success) {
              if (selected.data.patch.project) machineIds = selected.data.patch.project.machineId === undefined ? [] : [selected.data.patch.project.machineId];
              else {
                const row = await withAccountLifetime(context.signal, signal => getAutomationDefinition(accountContext.credentials,
                  selected.data.automationId, { ...accountContext, invocationSignal: signal }));
                machineIds = row.assignments.filter(assignment => assignment.enabled).map(assignment => assignment.machineId);
              }
            }
          } else return defaultPreview;
          const disclosures = await prepareWorkflowRequesterDisclosures(actionId, context, machineIds);
          if ('ok' in disclosures) return disclosures;
          const disclosure = disclosures[0];
          if (!disclosure) return defaultPreview;
          const requesterDisclosureSummary = disclosures.map(({ custodian, machineId }) => formatRequesterDisclosureCopy({
            owner: custodian.displayName?.trim() || null, signIn: 'full', retention: actionId === 'workflow.run.start' ? 'run' : 'trigger',
            machine: readDisplayedMachineName(resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId)) ?? machineId,
          }).description).join('\n\n');
          return { ...defaultPreview, requesterCredentialDisclosure: disclosure, requesterDisclosureSummary,
            summary: [defaultPreview.summary, requesterDisclosureSummary].join('\n\n') };
        } catch (error) { return parseActionExecuteFailure(error) ?? normalizeWorkflowActionThrownError(error, undefined, true); }
      }
      const parsed = SessionSpawnNewMachineActionInputV2Schema.safeParse(input);
      if (!parsed.success || !parsed.data.executionTarget || !parsed.data.agentTarget
        || !areServerProfileIdentifiersEquivalent(parsed.data.executionTarget.serverId, accountContext.serverId)) return defaultPreview;
      const { agentTarget, executionTarget: { machineId } } = parsed.data;
      const machine = resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId);
      const disposition = await readRequesterSessionSpawnDisposition({ accountId: accountContext.accountId, machineId,
        publishedAccess: machine?.access, readAccess: () => machineAccessAction({ actionId: 'machines.access.grants.list',
          input: { serverId: accountContext.serverId, machineId }, context, ...(context.signal ? { signal: context.signal } : {}) }) });
      if (disposition.kind === 'refused' && 'failure' in disposition) return disposition.failure;
      accountContext.assertCurrent();
      if (disposition.kind === 'refused') return projectRequesterSessionSpawnRefusal(disposition);
      if (disposition.kind !== 'requester') return defaultPreview;
      const [{ AGENT_IDS }, { projectSessionCredentialSignInPurposes },
        { projectConnectedServiceRegistryEntries }, { resolveQualifiedConnectedServiceRegistryDisplayName },
        routeOwner] = await Promise.all([
        import('@/agents/catalog/catalog'),
        import('@/components/sessions/new/modules/connectedServicesNewSessionBindings'),
        import('@/sync/domains/connectedServices/connectedServiceRegistry'),
        import('@/components/settings/connectedServices/model/resolveConnectedServiceDisplayName'),
        import('@/providers/session/resolveSessionRoutePresentation'),
      ]);
      const projection = await loadDaemonMergedProjectionInputs({ machineId, serverId: accountContext.serverId,
        accountLifetime: accountContext.accountLifetime, signal: context.signal,
        sections: ['agentsById', 'familiesById.connectedAccounts'] });
      accountContext.assertCurrent();
      const agent = getResolvedBackendCatalogEntries({ ...projection, enabledAgentIds: AGENT_IDS })
        .find(entry => entry.backendTargetKey === buildBackendTargetKeyV2(agentTarget))?.agentCatalogEntry;
      const targetRegistry = { entries: projectConnectedServiceRegistryEntries({ scopeKey: accountContext.serverId, status: 'ready',
        descriptors: Object.values(projection?.pluginProjectionV2?.familiesById.connectedAccounts?.entriesById ?? {}),
        conflicts: [], errorReason: null }) };
      const resolveServiceTitle = (service: Parameters<typeof resolveQualifiedConnectedServiceRegistryDisplayName>[1]) =>
        resolveQualifiedConnectedServiceRegistryDisplayName(targetRegistry, service, t);
      const signInPurposes: string[] = [];
      const modelRef = parsed.data.modelSelection?.ref;
      const projectedModel = modelRef && projectSessionModelRefToExecutionModelSelection(modelRef).modelSelection;
      const selection = projectedModel && 'providerConnectionId' in projectedModel ? projectedModel : null;
      const selectedConnectionId = selection?.providerConnectionId;
      let nativePurposesKnown = !selectedConnectionId;
      let suppressedServiceIds: readonly string[] | undefined;
      if (selectedConnectionId && selection) {
        const [{ readProviderCatalogForMutationInContext }, { DaemonProviderModelProjectionResponseV1Schema }] = await Promise.all([
          import('@/sync/api/account/apiProviderCatalog'), import('@happier-dev/protocol/rpc'),
        ]);
        const [catalog, projected] = await Promise.all([
          readProviderCatalogForMutationInContext(accountContext, context.signal),
          deps.providerActionExecute?.({ actionId: 'providers.models.projection', input: {
            machineId, agentTargetKey: buildBackendTargetKeyV2(parsed.data.agentTarget),
            currentSelection: selection, sourceConnectionId: selectedConnectionId, refreshPolicy: 'current_only',
          } }, context),
        ]);
        accountContext.assertCurrent();
        const providerProjection = DaemonProviderModelProjectionResponseV1Schema.safeParse(projected?.ok ? projected.result : null);
        const selectedSource = providerProjection.success && providerProjection.data.status === 'success'
          ? providerProjection.data.groups.find(group => group.connectionId === selectedConnectionId) : null;
        nativePurposesKnown = Boolean(selectedSource);
        suppressedServiceIds = selectedSource?.suppressedConnectedServiceIds;
        const connection = catalog.status === 'ready' ? catalog.catalog.connections.find(connection => connection.id === selectedConnectionId) : null;
        if (connection) {
          const source = routeOwner.readProviderConnectionDisclosureSource({ connection, projection: projection?.pluginProjectionV2,
            machineId, resolveServiceTitle });
          const route = routeOwner.resolveSessionRoutePresentation({ phase: 'draft', selection: parsed.data.modelSelection?.ref ?? null,
            sources: [selectedSource ?? source.source], native: { label: '', authSource: 'unknown', connectedCount: 0 } }).applied;
          signInPurposes.push(...routeOwner.projectProviderRouteSignInPurposes({ route, machineId,
            secretBindings: catalog.status === 'ready' ? catalog.catalog.secretBindingsByConnectionId[selectedConnectionId] : undefined,
            credentialSlotId: source.credentialSlotId, managedSignInPurposes: source.managedSignInPurposes }));
        }
      }
      // A selected Provider may replace native sign-ins only through its actual Agent adapter projection.
      // An unavailable projection supplies no authority to guess which native purposes still materialize.
      if (nativePurposesKnown) signInPurposes.push(...projectSessionCredentialSignInPurposes({ declarations: agent?.connectedAccounts ?? [],
        bindings: parsed.data.connectedServices, resolveServiceTitle, suppressedServiceIds,
        formatNativeTitle: service => t('machineRequester.nativeSignInPurpose', { service }) }));
      return { ...defaultPreview, requesterCredentialDisclosure: disposition.disclosure,
        summary: [t(disposition.disclosure.fullSignIn ? 'machineRequester.fullSignIn' : 'machineRequester.scopedSignIn', { machine: machineId }),
          t('machineRequester.osVisibility', { owner: disposition.disclosure.custodian.displayName
            || disposition.disclosure.custodian.accountId, machine: machineId }),
          ...(signInPurposes.length ? [t('machineRequester.signInPurposes', { purposes: [...new Set(signInPurposes)].join(', ') })] : []),
        ].join('\n\n') };
    },
    ...(promptLibraryStore?.organization ? { artifactFolders: promptLibraryStore.organization, promptStacks: promptLibraryStore.organization,
      ...(accountContext ? { skillRules: { ...promptLibraryStore.organization,
        // A rule intent is applied to the current row. A retained UI projection can
        // miss another device's revision; CAS still refuses a race after this read.
        readCatalog: (signal, key) => key === 'skill-rules'
          ? readPromptLibraryCatalogProjectionInContext(accountContext, signal)
          : promptLibraryStore.organization!.readCatalog(signal, key),
        listSkills: async (signal?: AbortSignal, skillIds?: readonly string[]) => {
          accountContext.assertCurrent(); throwIfAborted(signal);
          const skills = await readUiSkillLibraryCatalogV1(accountContext, signal, skillIds);
          accountContext.assertCurrent(); throwIfAborted(signal);
          return skills;
        }, ruleWriteContext: () => ({ nowMs: Date.now(), newId: randomUUID }),
      } } : {}),
    } : {}),
    ...(accountContext && promptLibraryStore ? { memoryLibrary: {
      serverId: accountContext.serverId, store: promptLibraryStore, randomId: randomUUID,
      isSameServerId: serverId => areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId),
      readExposure: (artifactId, context) => accountContext.readArtifactExposure(artifactId, context.signal),
      readSession: (ref, context) => readUiOwnedSessionForAction(accountContext, ref, context),
      readInheritedContext: (snapshot, context) => readUiMemoryInheritedContext(accountContext, snapshot, context),
      readScopeContext: (target, context) => readUiMemoryScopeContext(accountContext, target, context),
      readArtifactHeaders: async (refs, context) => {
        accountContext.assertCurrent();
        if ((accountContext.credentialAuthorityKind === 'api_token' || context.externalActionCredential
          || context.externalActionExecutionAuthorization)
          && refs.some(ref => ref.serverId && !areServerProfileIdentifiersEquivalent(ref.serverId, accountContext.serverId))) {
          throw Object.assign(new Error('server_target_mismatch'), { code: 'server_target_mismatch' });
        }
        return withUiPromptLibraryArtifactReader(async reader => {
          const results = await reader.readArtifactHeaders(refs);
          return results.map(result => {
            if (result.status === 'rejected') throw result.reason;
            return result.value?.header ?? null;
          });
        }, { serverId: accountContext.serverId, accountContext, signal: context.signal });
      },
    } } : {}),
    filesystemActionExecute: createUiFilesystemAction(accountContext ?? undefined, opts?.filesystemActionDelivery),
    ...(opts?.hostActionApprovalLifetime ? { hostActionApprovalLifetime: opts.hostActionApprovalLifetime }
      : opts?.filesystemActionDelivery ? { hostActionApprovalLifetime: {
      actionId: opts.filesystemActionDelivery.actionId, signal: opts.filesystemActionDelivery.signal, surface: 'ui' as const,
    } } : {}),
    sessionUpdatePost: async ({ context, ...input }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const sessionId = context.defaultSessionId?.trim();
      if (!sessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
      if (context.actionCaller?.kind === 'session' && context.actionCaller.sessionId !== sessionId) {
        return { ok: false, errorCode: 'session_update_source_mismatch', error: 'session_update_source_mismatch' };
      }
      accountContext.assertCurrent();
      throwIfAborted(context.signal);
      const result = await actionSessionRpc<unknown, typeof input>({
        serverId: accountContext.serverId, sessionId, method: 'session.update.post', payload: input,
        ...(context.signal ? { signal: context.signal } : {}),
      });
      accountContext.assertResultCurrent(getActionSpec('session.update.post').sideEffectClass);
      return result;
    },
    currentSessionPresentationApply: async ({ input, context, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const sessionId = context.defaultSessionId?.trim();
      if (!sessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
      accountContext.assertCurrent();
      throwIfAborted(signal);
      const mounted = opts?.currentSessionPresentationApply;
      if (mounted && context.surface === 'ui' && context.authority === 'present_user') {
        if (!areServerProfileIdentifiersEquivalent(mounted.serverId, accountContext.serverId)
          || mounted.accountId !== accountContext.accountId || !mounted.isCurrent()) {
          return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
        }
        if (mounted.sessionId !== sessionId) {
          return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
        }
        const result = await mounted.apply({ input, context, ...(signal ? { signal } : {}) });
        accountContext.assertResultCurrent(getActionSpec('session.presentation.apply').sideEffectClass);
        return result;
      }
      const result = await actionSessionRpc<CurrentSessionPresentationActionResultV1 | ActionExecuteFailure, typeof input>({
        serverId: accountContext.serverId,
        sessionId,
        method: CURRENT_SESSION_PRESENTATION_APPLY_RPC_METHOD,
        payload: input,
        // The existing presentation service owns the command's ACK budget.
        timeoutMs: null,
        ...(signal ? { signal } : {}),
      });
      accountContext.assertResultCurrent(getActionSpec('session.presentation.apply').sideEffectClass);
      return result;
    },
    roleActionExecute: async (args) => {
      const accountRoleAction = readAccountRoleAction();
      if (!accountContext || !accountRoleAction) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      const input = RoleActionInputSchemasV1[args.actionId].parse(args.input);
      if ('sessionId' in input) {
        // The Account socket authenticates a present user; autonomous callers
        // retain the Session host's authenticated provenance path.
        if (args.context.authority !== 'present_user') return { ok: false, errorCode: 'role_rpc_origin_unavailable', error: 'role_rpc_origin_unavailable' };
        if (isSessionCrewRowActionIdV1(args.actionId)) {
          const edit = RoleActionInputSchemasV1[args.actionId].parse(args.input);
          if (!await readOwnedSessionForCrewEdit(accountContext, edit.sessionId, args.context)) return crewSessionUnavailable;
          await sync.patchSessionMetadataWithRetry(edit.sessionId, await prepareSessionCrewRowMetadataEditV1(edit, {
            generateId: randomUUID, readRoleSources: createRoleSourceReaderV1(readRoleSourcePorts()!), signal: args.context.signal,
          }), {
            accountLifetime: accountContext.accountLifetime, shouldContinue: () => !args.context.signal?.aborted,
          });
          return { updated: true };
        }
        const invoke = () => actionSessionRpc<unknown, typeof input>({
          serverId: accountContext.serverId, sessionId: input.sessionId, method: args.actionId,
          payload: input, signal: args.context.signal,
        });
        const result = await invoke().catch(async (error: unknown) => {
          const code = readRpcFailureCode(error);
          if (code !== RPC_ERROR_CODES.METHOD_NOT_AVAILABLE && code !== 'target_unavailable') throw error;
          // The live Session serves these edits. One that stopped to free memory wakes for them, as a message does.
          const stopped = await readAccountSessionControlTarget(accountContext, input.sessionId, args.context.signal).catch(() => null);
          if (!stopped?.target || stopped.session.active !== false) throw error;
          // A person's Stop holds: only they continue it.
          if (isSessionHeldByPersonStop(stopped.session)) return { ok: false as const, errorCode: 'held_by_person', error: 'held_by_person' };
          return await startStoppedSession(accountContext, stopped, args.context) ?? invoke();
        });
        accountContext.assertCurrent();
        if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
          if (!('errorCode' in result) || result.errorCode !== SESSION_ROLE_SAVED_BY_REQUESTER_V1) return result;
          // The Session runs on somebody else's computer, which can't write this person's record. This device can.
          if (!await readOwnedSessionForCrewEdit(accountContext, input.sessionId, args.context)) {
            return { ok: false, errorCode: SESSION_ROLE_NOT_SAVED_V1, error: SESSION_ROLE_NOT_SAVED_V1 };
          }
          const edit = SessionRoleEditSchema.parse({ actionId: args.actionId, input });
          await sync.patchSessionMetadataWithRetry(input.sessionId, metadata => applySessionRoleEditToMetadata(metadata, edit), {
            accountLifetime: accountContext.accountLifetime, shouldContinue: () => !args.context.signal?.aborted,
          });
          return { updated: true };
        }
        return RoleActionOutputSchemasV1[args.actionId].parse(result);
      }
      const result = await accountRoleAction(args);
      accountContext.assertCurrent();
      return result;
    },
    scopeAction: async ({ actionId, input, context }) => {
      throwIfAborted(context.signal);
      accountContext?.assertCurrent();
      if (actionId === 'file.view.preference.set') {
        if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        const requested = ScopeActionInputSchemas[actionId].parse(input);
        const result = await accountContext.mutateRawSettings(raw => ({
          ...applyWorkspaceFileViewerPreferenceMutationV1(raw, requested.mutation),
        }), { signal: context.signal, observeOutcome: true,
          ...(requested.expectedSettingsVersion === undefined ? {} : {
            expectedSettingsVersion: requested.expectedSettingsVersion, rebaseOnConflict: false,
          }),
        });
        try {
          const applied = requireOneShotAccountSettingsMutationApplied(result);
          return { status: 'applied', settingsVersion: applied.settingsVersion };
        } catch (error) {
          if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
            return { ok: false, errorCode: error.code, error: error.message };
          }
          throw error;
        }
      }
      return await invokeScopeAction(actionId, input, context, opts?.scopeActionOwner);
    },
    diagnosticsAction: async ({ actionId, context }) => {
      if (!accountContext) return { status: 'unavailable' };
      return await invokeDiagnosticAction(actionId, {
        context, request: accountContext.request, assertCurrent: accountContext.assertCurrent,
      });
    },
    get connectedServiceAction() { return readConnectedServiceAction(); },
    get usageActions() { return readUsageActions(); },
    get publicProfileActions() { return readPublicProfileActions(); },
    usageSourceAction: accountContext ? createUiUsageSourceActionPort(accountContext) : undefined,
    scmActionExecute,
    appShellAction: createAppShellAction(accountContext),
    clientActionExecute: request => executeDesktopAppWindowClientAction(request, {
      screenCaptureSendDraftOnly: opts?.screenCaptureSendDraftOnly,
      screenCaptureWindowPress: opts?.screenCaptureWindowPress,
    }, {
      clientId: () => apiSocket.getSocketId(),
      dispatch: async (request, clientId) => {
        if (!accountContext) return clientActionUnavailable(request.actionId);
        const machineId = resolveUiAccountActionFallbackMachineId(accountContext, { allowUnreachableFallback: true });
        if (!machineId) return clientActionUnavailable(request.actionId);
        try {
          const response = await apiSocket.callClientAction({ machineId,
            request: buildUiActionDispatchRequestV1(request),
            answeringClient: { clientId, requireSingle: true },
            signal: request.context.signal,
          });
          return parseClientActionDispatchResult(request.actionId, response.result)
            ?? { ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' };
        } catch (error) {
          if (readRpcFailureCode(error) === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE) {
            return clientActionUnavailable(request.actionId);
          }
          throw error;
        }
      },
    }),
    desktopWindowsOpen: async ({ input, context }) => {
      context.signal?.throwIfAborted();
      if (input.target.kind === 'session') {
        const missing = await refuseMissingSessionOpenDestination({ ...input.target, account: accountContext, context, signal: context.signal });
        if (missing) return missing;
      }
      // The native lifecycle producer owns creation, reuse and placement together.
      const { openDesktopAppWindow } = await import('@/desktop/window/appWindowRuntime');
      return await openDesktopAppWindow(input);
    },
    desktopNotchSet: async args => {
      const { createDesktopNotchActionDeps } = await import('./desktopNotchActions');
      return createDesktopNotchActionDeps().desktopNotchSet(args);
    },
    desktopDisplaysList: async args => {
      const { createDesktopDisplayActionDeps } = await import('./desktopDisplayActions');
      return createDesktopDisplayActionDeps().desktopDisplaysList(args);
    },
    screenCaptureAction: async args => {
      const { createNativeScreenCaptureAction } = await import('./screenCaptureActions');
      return createNativeScreenCaptureAction({
        sendDraftOnly: opts?.screenCaptureSendDraftOnly,
        captureWindowPress: opts?.screenCaptureWindowPress,
        discard: opts?.screenCaptureDiscard,
      })(args);
    },
    notificationConfigurationAction: createNotificationConfigurationAction(accountContext ?? null),
    bugReportSubmit: createBugReportSubmitAction(accountContext ?? null),
    appUpdateAction: executeAppUpdateAction,
    updatesAction: createUpdatesAction(accountContext, (parentId, actionId, input, context) => {
      const { actionCaller, executeOrdinaryChildAction, signal } = context;
      if (opts?.admittedClientActionId === parentId && actionCaller?.kind === 'session'
          && context.authority !== 'present_user') {
        const parent = opts.admittedClientActionParent;
        if (parent && accountContext) {
          return executeAdmittedClientActionChildAtMachine({ parent, serverId: accountContext.serverId,
            accountId: accountContext.accountId, sessionId: actionCaller.sessionId, actionId, input, signal });
        }
      } else if (executeOrdinaryChildAction && accountContext) {
        return executeOrdinaryChildAction(actionId, input, { signal, serverId: accountContext.serverId,
          expectedAccountId: accountContext.accountId,
          execute: (childId, childInput, childContext) => {
            const child = createDefaultActionExecutor();
            // The person who confirmed the update has said yes to each step it consists of, on any computer.
            return context.presentUserApproval?.actionId === parentId && isManagedUpdatesParentActionIdV1(parentId)
              ? child.executeConfirmed(childId, childInput, childContext) : child.execute(childId, childInput, childContext);
          } });
      }
      return Promise.resolve({ ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' });
    }),
    saveClientFile: async args => {
      const { saveClientFile } = await import('@/sync/runtime/files/saveFileBytes');
      return saveClientFile(args);
    },
    saveClientBrowserDownload: async args => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const { saveBrowserDownload } = await import('@/sync/runtime/files/browserDownload');
      return saveBrowserDownload(args, accountContext.accountLifetime.scope);
    },
    externalUrlOpen: async ({ url, signal }) => {
      throwIfAborted(signal);
      accountContext?.assertCurrent();
      // Keep the platform open in this invocation: no pre-opened popup on refusal,
      // deferred task, retry, URL publication or second opener.
      return await openExternalUrl(url) ? { status: 'opened' }
        : { ok: false, errorCode: 'external_link_unavailable', error: 'external_link_unavailable' };
    },
    clipboardWrite: async ({ signal, ...content }) => {
      throwIfAborted(signal);
      accountContext?.assertCurrent();
      const copied = opts?.writeReservedClipboardText && content.html === undefined
        ? await opts.writeReservedClipboardText(content.text)
        : await setClipboardStringSafe(content);
      throwIfAborted(signal);
      accountContext?.assertCurrent();
      return copied ? { status: 'copied' } : { ok: false, errorCode: 'clipboard_unavailable', error: 'clipboard_unavailable' };
    },
    hostExternalSessionAction: args => executeExternalSessionBrowseAction(args, {
      isFollowIntentCurrent: opts?.isExternalSessionFollowIntentCurrent,
      captureMaterializeProgress: opts?.captureExternalSessionMaterializeProgress,
      takeoverIntent: opts?.externalSessionTakeoverIntent,
    }),
    settingsDeclarationAction: createSettingsDeclarationAction({
      serverId: accountContext?.serverId,
      approvalProfiles: accountContext ? {
        list: () => readApprovalProfileCatalog(accountContext),
        change: (change, signal) => executeUiApprovalProfileChange(accountContext, change, signal),
      } : undefined,
      sessionApprovalConsents: accountContext ? {
        list: accountContext.workflowArtifacts.list,
        create: async input => {
          const { artifactId, revision } = await accountContext.createArtifactDocument(input);
          return { artifactId, revision };
        },
        update: accountContext.workflowArtifacts.update,
      } : undefined,
      host: settingsHost,
      tauriDesktop: settingsHosts.tauriDesktop(settingsHost),
      readPageGate: readSettingsPageGate,
      canUseRuntimeContributions: () => Boolean(accountContext && accountContext.readLiveSettings() !== null),
      isCurrent: isSettingsOwnerCurrent,
      openHumanInteraction: async (href, signal) => {
        throwIfAborted(signal);
        if (!accountContext || accountContext.readLiveSettings() === null) return false;
        accountContext.assertCurrent();
        const { router } = await import('expo-router');
        throwIfAborted(signal);
        accountContext.assertCurrent();
        if (accountContext.readLiveSettings() === null) return false;
        router.push(href as Parameters<typeof router.push>[0]);
        return true;
      },
      mutationServices: { readAgentCatalog: createVoiceAgentSettingsCatalogReader(accountContext ?? null),
        prepareLegacyAgentSelection: createLegacyVoiceChatSelectionPreparer(accountContext ?? null,
          createVoiceAgentSettingsCatalogReader(accountContext ?? null)),
        ...(accountContext && opts?.voiceSettingsEdit ? { voiceSettingsEdit: opts.voiceSettingsEdit } : {}),
        ...(accountContext && opts?.voiceModelPackPresentation ? { voiceModelPackPresentation: opts.voiceModelPackPresentation } : {}),
        ...(accountContext ? createAtmosphereSettingServices(accountContext) : {}),
        ...(accountContext && opts?.publicProfileAtmosphereDraft ? { publicProfileAtmosphereDraft: opts.publicProfileAtmosphereDraft } : {}),
        ...(accountContext && opts?.projectAtmosphereEdit ? { projectAtmosphereEdit: opts.projectAtmosphereEdit } : {}),
        ...(accountContext ? { readConnectedAccountPurposes: async (signal?: AbortSignal) => {
          const { readAdmittedConnectedAccountCatalogInContext } = await import('@/sync/api/account/apiConnectedAccountCatalog');
          const snapshot = await readAdmittedConnectedAccountCatalogInContext(accountContext, 'purposes', signal);
          accountContext.assertCurrent();
          return snapshot.status === 'ready' && snapshot.record.key === 'purposes' ? snapshot.record.value : null;
        } } : {}),
        readScmDiffSummaryCatalog: createScmDiffSummarySettingsCatalogReader(accountContext ?? null),
        ...(accountContext ? { executeSettingsOwnerAction: createSettingsOwnerActionExecutor(
            request => executor.execute(request.actionId, request.input, request.context), accountContext,
          ) } : {}),
        ...(accountContext ? { purgeAccountSettingsHistory: async (versions: readonly number[], signal?: AbortSignal) => {
          throwIfAborted(signal); accountContext.assertCurrent();
          const { purgeAccountSettingsHistoryVersions } = await import('@/sync/engine/settings/accountSettingsHistoryRestore');
          return accountContext.runPrepared(() => purgeAccountSettingsHistoryVersions({
            credentials: accountContext.credentials, settingsScope: accountContext.accountLifetime.scope, versions, signal,
            requestContext: { request: accountContext.request, isCurrent: () => {
              try { accountContext.assertCurrent(); throwIfAborted(signal); return true; } catch { return false; }
            } },
          }), 'danger');
        } } : {}),
        ...(accountContext ? {
          restoreAccountSettingsHistory: async (input: Extract<SettingsDeclarationOperationInputV1, { kind: 'account_settings_history_restore' }>, signal?: AbortSignal): Promise<SettingOperationResult> => {
            throwIfAborted(signal); accountContext.assertCurrent();
            try {
              return await accountContext.runPrepared(async (): Promise<SettingOperationResult> => {
                const result = await restoreAccountSettingsFromHistorySnapshot({
                  credentials: accountContext.credentials, settingsScope: accountContext.accountLifetime.scope,
                  resolveEncryption: async (identity, restoreSignal) =>
                    (await accountContext.resolveAccountEncryption(restoreSignal, identity)).encryption,
                  historyVersion: input.historyVersion, expectedSettingsVersion: input.expectedSettingsVersion, signal,
                });
                return { status: 'completed', value: result };
              }, 'danger');
            } catch (error) {
              if (isAccountModeDowngradeUnverifiedError(error)) {
                return { status: 'unavailable', reason: ACCOUNT_MODE_DOWNGRADE_UNVERIFIED };
              }
              return { status: 'unavailable', reason: error instanceof AccountSettingsHistoryRestoreInvalidError
                ? 'history_invalid' : 'history_unavailable' };
            }
          },
          convertAccountEncryptionMode: async (toMode: 'plain' | 'e2ee', signal?: AbortSignal): Promise<SettingOperationResult> => {
            throwIfAborted(signal); accountContext.assertCurrent();
            if (accountContext.readLiveSettings() === null) return { status: 'unavailable', reason: 'account_scope_unavailable' };
            try {
              return await accountContext.runPrepared(async (): Promise<SettingOperationResult> => {
                const accountMode = await accountContext.resolveAccountMode();
                accountContext.assertCurrent();
                const result = await convertAccountEncryptionMode({ credentials: accountContext.credentials,
                  profile: storage.getState().profile, settingsScope: accountContext.accountLifetime.scope,
                  accountEncryptionMode: accountMode, toMode, signal,
                  admitSettings: async () => {
                    const settings = await accountContext.readSettings();
                    assertUiAccountEncryptionModeAllowed({ mode: toMode, syncedSettings: settings, localSettings: settings });
                    const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext.serverId });
                    if (toMode !== accountMode && !canChangeAccountEncryptionModeOnHome({ snapshot, settings, mode: accountMode })) {
                      throw new HappyError(toMode === 'plain' ? t('settingsAccount.encryptionStaysOnHere') : 'feature_disabled', false, { code: 'feature_disabled' });
                    }
                  },
                  persistCredentials: async (...args) => {
                    const auth = getCurrentAuth();
                    // A same-sign-in renewal may reach the store before Auth publishes it; a committed conversion still installs.
                    const { isCapturedActiveServerCredentialAdmitted } = await import('@/sync/runtime/orchestration/connectionManager');
                    if (!auth?.credentials || !isCapturedActiveServerCredentialAdmitted(accountContext.serverId, accountContext.credentials, auth.credentials)) {
                      throw new Error('Account credential owner changed');
                    }
                    return await auth.loginWithCredentials(...args);
                  },
                });
                return result === 'interaction_opened' ? { status: 'interaction_opened' }
                  : result ? { status: 'completed', value: result } : { status: 'cancelled' };
              }, 'danger');
            } catch (error) {
              if (error instanceof AccountRecipientKeyUnavailableError) {
                return { status: 'unavailable', reason: error.code, value: { reason: error.reason } };
              }
              return { status: 'unavailable', reason: error instanceof HappyError ? error.code ?? 'encryption_conversion_unavailable'
                : isAccountModeDowngradeUnverifiedError(error) ? ACCOUNT_MODE_DOWNGRADE_UNVERIFIED : 'encryption_conversion_unavailable',
                // Only a HappyError message is user-facing; other failures keep the generic copy.
                value: { ...(error instanceof HappyError ? { message: error.message } : {}),
                  ...(error instanceof AccountEncryptionModeChangedError ? { mode: error.mode } : {}),
                  ...(error instanceof HappyError && error.status !== undefined ? { status: error.status } : {}) } };
            }
          },
        } : {}),
      },
      isFeatureEnabled: async (featureId) => {
        const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext?.serverId });
        const settings = readAccountSettingsSnapshot();
        return resolveRuntimeFeatureDecisionFromSnapshot({ featureId, settings, snapshot })?.state === 'enabled';
      },
      readAccountSettings: async () => {
        if (!accountContext) throw new Error('Account settings context is unavailable');
        return readAccountSettingsSnapshot();
      },
      ...(accountContext ? { setClientEncryptionRequirement: (enabled: boolean) =>
        setClientEncryptionRequirement(accountContext, enabled) } : {}),
      writeAccountSettings: async (delta, actionRequestId) => {
        if (!accountContext) throw new Error('Account settings context is unavailable');
        await sync.sendWaitingAccountSettings(accountContext.accountLifetime.scope);
        await accountContext.mutateRawSettings((raw) => ({ ...raw, ...delta }), { actionRequestId });
      },
      mutateAccountSettings: async (mutate, options) => {
        if (!accountContext) throw new Error('Account settings context is unavailable');
        await sync.sendWaitingAccountSettings(accountContext.accountLifetime.scope);
        return await accountContext.mutateRawSettings(mutate, options);
      },
      ...(accountContext ? { readAccountSettingsSnapshot: accountContext.readRawSettingsSnapshot,
        applyOwnAccountSetting: change => sync.applyOwnAccountSetting(accountContext.accountLifetime.scope, change),
        accountScope: accountContext.accountLifetime.scope } : {}),
      readLocalSettings: () => storage.getState().localSettings,
      writeLocalSettings: (delta) => {
        opts?.beforeLocalSettingCommit?.();
        storage.getState().applyLocalSettings(delta, { source: 'ui' });
      },
      ...(accountContext ? { automationSettings: {
        read: () => accountContext.runPrepared(() => getAutomationSettings(accountContext.credentials, accountContext)),
        write: (settings: AutomationV3Settings) => accountContext.runPrepared(() => updateAutomationSettings(accountContext.credentials, settings, accountContext)),
      } } : {}),
    }),
    get workBoardArtifacts() { return readWorkBoardArtifacts(); },
    ...(accountContext ? { launchProfilePublish: async (input, context) => {
      throwIfAborted(context?.signal);
      let capturedRow: Readonly<{ record: ProfileRecordV1; revision: number }> | null = null;
      return await createLaunchProfilePublisherV1({
        profileStore: {
          read: async (profileId, signal) => {
            accountContext.assertCurrent();
            // Publication keeps private runtime attachments intact. Their migration
            // and historical maintenance belong to the scoped catalog loader.
            const { catalog } = await readProfileCatalogProjectionInContext(accountContext, signal, {
              migrateSkills: false, deferCleanup: true,
            });
            accountContext.assertCurrent();
            if (catalog.status !== 'ready' || catalog.source !== 'destination') {
              throw Object.assign(new Error('profile_catalog_unavailable'), { code: 'profile_catalog_unavailable' });
            }
            capturedRow = catalog.records.find(row => row.record.id === profileId) ?? null;
            return capturedRow;
          },
          updateDefinition: async ({ profileId, expectedRevision, artifactId }, signal) => {
            accountContext.assertCurrent();
            if (!capturedRow || capturedRow.record.id !== profileId || capturedRow.revision !== expectedRevision) {
              throw Object.assign(new Error('profile_revision_conflict'), { code: 'profile_revision_conflict' });
            }
            const result = await writeProfileRecordInContext(accountContext, {
              record: { ...capturedRow.record, definition: { kind: 'artifact', artifactId } },
              expectedRevision, operation: 'update',
            }, signal);
            if (result.status !== 'updated') {
              throw Object.assign(new Error(`profile_row_${result.status}`), { code: `profile_row_${result.status}` });
            }
          },
        },
        artifactStore: { read: (artifactId, signal) => accountContext.workflowArtifacts.read(artifactId, { signal }),
          create: async ({ header, body, signal, savedBy }) => {
            const created = await accountContext.createArtifactDocument({ header, body, signal,
              savedBy });
            return { artifactId: created.artifactId };
          } },
      }).publish(input, { ...context, ...(context?.context ? { context: { ...context.context,
        runtimeAccountId: accountContext.accountId } } : {}) });
    } } : {}),
    ...(accountContext ? createUiNotificationActionDeps({ account: accountContext }) : {}),
    pluginsDevLoopAction: executeMachineOwnedAction,
    pluginSessionHookManagementAction: opts?.pluginSessionHookManagementAction ?? (async ({ actionId, input, serverId, signal }) => {
      if (actionId !== 'plugins.sessionHooks.status.get') {
        return { ok: false, errorCode: 'unsupported_action', error: `unsupported_action:${actionId}` };
      }
      const { machineId, ...request } = input;
      if (!machineId) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      const { machinePluginSessionHookStatusGet } = await import('@/sync/ops/machinePluginSessionHooks');
      return withAccountLifetime(signal, signal => machinePluginSessionHookStatusGet({
        ...request, machineId, serverId, accountId: accountContext?.accountId, signal,
      }));
    }),
    ...(accountContext ? { npmRegistryProfileAction: createUiNpmRegistryProfileAction(accountContext, opts?.npmRegistryProfileDelivery) } : {}),
    ...(accountContext ? createPluginAccountAdministrationActionDeps(accountContext, opts?.pluginAccountAdministrationIsCurrent,
      opts?.pluginAccountAdministrationProjection) : {}),
    ...(accountContext ? createPluginExecutionOriginActionDeps(accountContext) : {}),
    ...(accountContext ? { pluginSettingsAdministrationAction: createUiPluginSettingsAdministrationAction(accountContext) } : {}),
    ...(accountContext ? { automationOccurrenceAction: createUiOccurrenceAction(accountContext) } : {}),
    automationConversationAction: async (args) => args.context
      ? await executeMachineOwnedAction({ actionId: args.actionId, input: args.input, context: args.context })
      : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' },
    prepareCrewUpdateAcknowledgement: accountContext ? async ({ sessionId, crewId }, context) => {
      if (context.authority !== 'present_user') return crewSessionUnavailable;
      const session = await readOwnedSessionForCrewEdit(accountContext, sessionId, context);
      if (!session || !hasSessionCrewUpdateSourceV1(readSessionOwnerMetadataView(session), sessionId, crewId)) return crewSessionUnavailable;
      return { ok: true, acknowledge: saved => sync.patchSessionMetadataWithRetry(sessionId,
        metadata => acknowledgeSessionCrewUpdateV1(metadata, saved), {
          accountLifetime: accountContext.accountLifetime, shouldContinue: () => !context.signal?.aborted,
        }) };
    } : undefined,
    get artifactAction() { return readArtifactAction(); },
    get cloudSocialPostAction() { return readCloudSocialPostAction(); },
    get botTemplateAction() { return readBotTemplateAction?.(); },
    get prepareBotTemplateInstantiation(): ActionExecutorDeps['prepareBotTemplateInstantiation'] { const action = readBotTemplateAction?.(); return action && (request => action.prepareInstantiation(request)); },
    get prepareBotTemplateUpdate(): ActionExecutorDeps['prepareBotTemplateUpdate'] { const action = readBotTemplateAction?.(); return action && (request => action.prepareUpdate(request)); },
    get prepareBotTemplateRelease(): ActionExecutorDeps['prepareBotTemplateRelease'] { const action = readBotTemplateAction?.(); return action && (request => action.prepareRelease(request)); },
    get themeAction() { return readThemeAction(); },
    get profileActionExecute() { return readProfileAction(); },
    randomUUID,
    get registryActionExecute() { return readRegistryAction(); },
    get mcpServerAction() { return readMcpServerAction(); },
    get providerActionExecute() { return readProviderAction(); },
    get remoteHostActionExecute() { return readRemoteHostAction(); },
    ...(accountContext ? {
      sharedArtifactFolderAction: createUiSharedArtifactFolderAction(accountContext, opts?.sharedFolderKeyPreparation),
      artifactAccessAction: createArtifactAccessActionsV1({
      read: (artifactId, options) => accountContext.readArtifactPublicLinkResource(artifactId, options?.signal),
      transport: accountContext.artifactAccessGrants,
      prepareSharing: (resource, signal) => prepareWidgetAreaSharingV1(accountContext, resource, signal),
    }) } : {}),
    get workflowAction() {
      const workflowAction = readWorkflowAction();
      if (!workflowAction) return undefined;
      // A Session asked for this start: it runs on that Session's computer, as this App reaches the Session, and nowhere else.
      const requireAskingSessionComputer = async ({ context }: Parameters<typeof workflowAction>[0]) => {
        const caller = context.approvedActionReplay?.origin?.caller;
        if (caller?.kind !== 'session' || !context.presentUserConfirmation?.requesterDisclosure) return;
        const target = context.externalActionTarget;
        const machineAccessAction = readMachineAccessAction();
        const unavailable = { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable', effectAttempted: false } as const;
        if (!accountContext || !machineAccessAction || target?.kind !== 'machine') throw createActionExecuteFailureError(unavailable);
        const session = await readAccountSessionControlTarget(accountContext, caller.sessionId, context.signal);
        if (session.target?.machineId !== target.machineId) throw createActionExecuteFailureError(unavailable);
        const custody = await readRequesterSessionSpawnDisposition({ accountId: accountContext.accountId, machineId: target.machineId,
          publishedAccess: undefined, readAccess: () => machineAccessAction({ actionId: 'machines.access.grants.list', context,
            input: { serverId: accountContext.serverId, machineId: target.machineId, includeAccessClass: true } }) });
        accountContext.assertCurrent();
        // The person's own computer starts its Sessions' Workflows itself.
        if (custody.kind !== 'requester') throw createActionExecuteFailureError(custody.kind === 'refused'
          ? projectRequesterSessionSpawnRefusal(custody) : unavailable);
      };
      // The computer an approved start reaches can still find something the question couldn't list. The person sees it
      // before their request settles, as after their own press.
      return Object.assign(async (args: Parameters<typeof workflowAction>[0]) => {
        if (args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1) {
          await requireAskingSessionComputer(args);
          const { context } = args;
          const reviewedChild = readHostReviewedChildOperationV1(context, args.actionId, args.input);
          const parentActionId = reviewedChild?.parent.actionId;
          if (!opts?.workflowAction && readOwnedWorkflowAction && context.surface === 'ui'
            && !context.actionRequestAttributionV1 && isPresentUserHostInvocation(context)
            && (parentActionId === REVIEW_START_ACTION_ID_V1 || parentActionId === REVIEW_NEW_ROUND_ACTION_ID_V1
              || parentActionId === DISCUSSION_SECOND_OPINION_START_ACTION_ID_V1)) {
            // The person’s Review or Discussion names its exact Workflow through the usual start port.
            const startContext = await resolveWorkflowStartTarget(args.actionId, args.input, context);
            if ('ok' in startContext) return normalizeWorkflowActionThrownError(createActionExecuteFailureError(startContext), undefined, true);
            const machineIds = startContext.externalActionTarget?.kind === 'machine' ? [startContext.externalActionTarget.machineId] : [];
            const disclosures = await prepareWorkflowRequesterDisclosures(args.actionId, startContext, machineIds);
            if ('ok' in disclosures) return normalizeWorkflowActionThrownError(createActionExecuteFailureError(disclosures), undefined, true);
            const requesterDisclosure = readConfirmedRequesterDisclosureV1({ requesterCredentialDisclosure: disclosures[0] });
            if (requesterDisclosure) return readOwnedWorkflowAction()({ ...args,
              context: startContext,
            }, { requesterDisclosure });
          }
        }
        const result = await workflowAction(args);
        const refused = args.context.approvedActionReplay && args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1
          ? readActionFailureEnvelope(result) : null;
        if (refused?.errorCode !== 'action_interactive_review_required') return result;
        const answered = await confirmCarriedReview(args.actionId, args.input, { ...args.context, requesterReviewRequired: true,
          presentUserConfirmation: undefined }, refused);
        // A cancel only withdraws a request nobody runs yet; this one is running, so closing the review is the person's no.
        if (!answered.ok) throw createActionExecuteFailureError(answered.errorCode === 'approval_canceled'
          ? { ...answered, errorCode: 'approval_rejected', error: 'approval_rejected' } : answered);
        return WorkflowRunStartResultV1Schema.parse(answered.result);
      }, workflowAction);
    },
    ...(accountContext ? {
      readAdmittedInputTypeOptions: async ({ input, context }) => {
        const { consumer } = getActionSpec('action.options.resolve').inputSchema.parse(input) as PublicActionInputById['action.options.resolve'];
        if (consumer?.kind === 'widget') {
          // A Board/Companion or explicitly bound Session supplies the same
          // serving runtime for field metadata and its contributed choices.
          // Consumer admission already hydrated it; do not reread the catalog.
          const session = readWidgetActionSessionTargetV1(consumer.surface, consumer.selectedSession);
          if (session) {
            const target = readMachineControlTargetForSession({ ...session, accountId: accountContext.accountId });
            if (!target) return { ok: false, errorCode: 'input_type_consumer_unavailable', error: 'input_type_consumer_unavailable' };
            context = { ...context, externalActionTarget: { kind: 'machine', machineId: target.machineId } };
          }
        }
        return createUiAccountAction({ account: accountContext })({ actionId: 'action.options.resolve', input, context });
      },
    } satisfies Pick<ActionExecutorDeps, 'readAdmittedInputTypeOptions'> : {}),
    resolveSessionReference: opts?.resolveSessionReference ?? (async ({ sessionId, sessionTitle, context, signal }) => {
      const exact = normalizeSessionAddress(context.serverId, sessionId);
      if (exact) {
        if (!accountContext || !areServerProfileIdentifiersEquivalent(exact.serverId, accountContext.serverId)
          || context.expectedAccountId && context.expectedAccountId !== accountContext.accountId
          || context.runtimeAccountId && context.runtimeAccountId !== accountContext.accountId) return { kind: 'incomplete' };
        try {
          throwIfAborted(signal); accountContext.assertCurrent();
          const hydration = await runWithServerRequestAuthorityForServerAccountScope({
            scope: accountContext.accountLifetime.scope, activeRequest: accountContext.request,
          }, authority => sync.ensureSessionVisibleForMessageRoute(exact.sessionId, {
            serverId: exact.serverId, authority, hydrateMessages: false,
            ...(signal ? { signal } : {}),
            scopeCurrentness: () => !signal?.aborted && accountContext.accountLifetime.isCurrent(),
          }));
          throwIfAborted(signal); accountContext.assertCurrent();
          // The Home answered with this Session; a newer version only overtook its content, as while it starts.
          if (hydration.kind === 'available' || hydration.kind === 'awaiting_push'
            || hydration.kind === 'retryable_failure' && hydration.cause === 'decrypting') {
            if (!sessionTitle) return { kind: 'unique', address: exact };
          } else if (hydration.kind === 'missing' && hydration.cause === 'not_found') {
            if (!sessionTitle) return { kind: 'none' };
            sessionId = undefined;
          } else {
            return { kind: 'incomplete' };
          }
        } catch {
          throwIfAborted(signal);
          return { kind: 'incomplete' };
        }
      }
      // Natural references use the one admitted corpus: mounted membership or
      // the canonical row-only Session listing, with its original coverage.
      return await resolveVoiceActionSessionReferenceFromAdmittedCorpus({
        sessionId, sessionTitle, serverId: context.serverId, signal,
      });
    }),
    prepareApprovalExecutionOriginContext: createUiActionExecutionOriginContextPreparer(accountContext),
    isApprovalExecutionOriginCurrent: async ({ origin, request, signal, reportStale }) => {
      const stale = (reason: ApprovalStaleReason) => { reportStale?.(reason); return false; };
      if (!accountContext) return stale('account_unavailable');
      try { accountContext.assertCurrent(); } catch { return stale('requester_account_unavailable'); }
      if (!isApprovalExecutionOriginCurrentForAccountContext({
        origin,
        accountServerId: accountContext.serverId,
        accountId: accountContext.accountId,
        reportStale,
      })) return false;
      const executor = resolveApprovalExecutor(request);
      // Plugins are trusted code (ruling 2026-10-29): the person approved this exact Action and
      // input, and a genuine plugin update keeps that approval (ruling 2026-11-02), so the plugin's
      // current source is not re-read here.
      // Exact-daemon families verify their signed input at that daemon. For an
      // app-owned Account proposal, verify once against the fresh Home installation
      // identity before the Artifact claim; the claim and effect consume that admission.
      const authorization = origin.externalActionExecutionAuthorization;
      if (!authorization || executor.kind !== 'app') return true;
      if (request.v !== 2 || !origin.machineId || !origin.target || !origin.externalActionInputSignature
        || origin.actionId !== request.actionId
        // Public creation authenticates proposal authoring. Its installed producer
        // signs the reviewed target/input below; the carrier never authorizes the effect.
        || (authorization.binding.actionId !== request.actionId && authorization.binding.actionId !== 'approval.request.create')
        || (origin.caller.kind === 'session' ? request.createdBy.sessionId !== origin.caller.sessionId
          : origin.caller.kind !== 'host')) return stale('credential_changed');
      const source = await readOriginalAccountActionMachine(accountContext, origin.machineId, signal);
      accountContext.assertCurrent();
      return Boolean(source && source.revokedAt === null && source.replacedByMachineId === null
        && source.installationId === authorization.binding.installationId && source.installationPublicKey
        && verifyExternalActionApprovalInputV1({ authorizationToken: authorization.token,
          actionId: request.actionId, target: origin.target,
          input: bindSessionStateFieldBasisToApprovalInputV1(request.actionId, request.actionArgs, request.preview),
          ...(request.v === 2 && request.requesterConfirmation ? { requesterConfirmation: request.requesterConfirmation } : {}),
          ...(request.v === 2 && request.executionOriginV1.sessionTargetsV1 ? { sessionTargetsV1: request.executionOriginV1.sessionTargetsV1 } : {}),
          signature: origin.externalActionInputSignature, publicKey: source.installationPublicKey })) || stale('credential_changed');
    },
    sessionFollowPreview: async (args) => sessionFollowAction({ ...args, serverId: args.serverId ?? args.context.serverId, actionId: 'follow.preview' }, followReadInputs),
    readSessionFollowRules: async ({ context, serverId, signal }) => {
      if (!accountContext || !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)
        || context.expectedAccountId && context.expectedAccountId !== accountContext.accountId
        || context.runtimeAccountId && context.runtimeAccountId !== accountContext.accountId) return { kind: 'unavailable' };
      try {
        const assertCurrent = () => { throwIfAborted(signal); accountContext.assertCurrent(); };
        assertCurrent();
        const snapshot = await readSessionFollowRuleInputs(serverId, signal, {
          expectedAccountId: accountContext.accountId, ...(followReadInputs ? { rules: followReadInputs.rules } : {}),
        });
        assertCurrent();
        return snapshot.status === 'ready' ? { kind: 'complete', rules: snapshot.rules } : { kind: 'unavailable' };
      } catch {
        throwIfAborted(signal);
        return { kind: 'unavailable' };
      }
    },
    sessionFollowAction: async (args) => {
      const result = await sessionFollowAction(args, followReadInputs);
      const failed = typeof result === 'object'
        && result !== null
        && 'ok' in result
        && result.ok === false;
      if (args.actionId !== 'follow.set' || failed) return result;

      const serverId = args.serverId ?? args.context.serverId;
      if (!serverId) return result;
      const relation = args.input as SessionFollowActionInputV1['follow.set'];
      if (relation.receiver.kind !== 'session' || relation.source.kind !== 'session'
        || typeof relation.receiver.sessionId !== 'string') return result;
      let preparation: SessionFollowSourceKeyPreparationResultV1;
      try {
        preparation = await prepareSessionFollowSourceKey({
          serverId,
          sourceSessionId: relation.source.sessionId,
          destinationSessionId: relation.receiver.sessionId,
          signal: args.context.signal,
        });
      } catch {
        preparation = { kind: 'waiting', reason: 'runner_unreachable' };
      }
      return projectSessionFollowSourceKeyPreparationAfterSetV1(
        result as Extract<SessionFollowActionOutputV1['follow.set'], { source: { sourceSessionId: string } }>,
        preparation,
      );
    },
    ...(accountContext ? { reviewRecords: () => createReviewRecordPortV1(accountContext.homeHubArtifactTransport),
      homeHubArtifacts: createHomeHubArtifactPortV1(accountContext.homeHubArtifactTransport, {
      accountId: accountContext.accountId,
      shouldContinue: accountContext.accountLifetime.isCurrent,
      readDefaultUsageBasis: async () => {
        const { readConfirmedUsagePlanCount } = await import('@/sync/api/account/usageQueryInvalidation');
        return projectHomeHubDefaultUsageBasisV1(readConfirmedUsagePlanCount(accountContext));
      },
      readWidgets: async (signal, layout) => {
        accountContext.assertCurrent();
        const { readWidgetActionCandidatesV1, canReadActiveWidgetCatalogV1 } = await import('./widgetCatalogActionDeps');
        const needsInstalledCatalog = canReadActiveWidgetCatalogV1(accountContext)
          || (layout && flattenWidgetLayoutWidgetsV1(layout.items).some(({ instance }) => instance.definition.kind === 'installed')) === true;
        const candidates = needsInstalledCatalog ? await readWidgetActionCandidatesV1({
          serverId: accountContext.serverId, accountId: accountContext.accountId, owner: { kind: 'home' },
        }, accountContext, signal) : [];
        accountContext.assertCurrent();
        if ('ok' in candidates) throw Object.assign(new Error(candidates.error), { code: candidates.errorCode });
        const referenced = new Set(layout ? flattenWidgetLayoutWidgetsV1(layout.items).flatMap(({ instance }) => instance.definition.kind === 'artifact' ? [instance.definition.artifactId] : []) : []);
        if (referenced.size === 0) return candidates;
        const definitions = await readWidgetActionDeps().widgetDefinitionArtifacts?.summaries([...referenced], signal) ?? [];
        accountContext.assertCurrent();
        const { describeWidgetDefinitionSummaryV1 } = await import('@/components/widgets/widgetCatalog');
        return [...candidates, ...definitions.map((summary: Parameters<typeof describeWidgetDefinitionSummaryV1>[0]) => describeWidgetDefinitionSummaryV1(summary,
          summary.sourceDefinition ? candidates.find(candidate => isSameWidgetDefinitionV1(
            widgetCandidateDefinitionV1(candidate), summary.sourceDefinition!)) : null))];
      },
    }), homeHubLayoutAction: async (params: Parameters<NonNullable<ActionExecutorDeps['homeHubLayoutAction']>>[0]) => {
      // Home renderers/projection are needed only by this client-local family,
      // not every executor creation (including headless or Voice startup).
      const { createHomeHubLayoutAction } = await import('@/components/hub/layout/homeHubLayoutAction');
      return createHomeHubLayoutAction({
        isClientTargetCurrent: () => {
          accountContext.assertCurrent();
          return areServerAccountScopesEqual(getActiveServerAccountScope(), accountContext.accountLifetime.scope);
        },
      })(params);
    } } : {}),
    sessionReadStateAction,
    sessionManagerSet: createSessionManagerAction(accountContext ?? null),
    readAgentHtmlNetworkPolicy: async () => {
      if (!accountContext) return 'ask';
      accountContext.assertCurrent();
      return readAccountSettingsSnapshot().agentHtmlNetworkPolicy;
    },
    sessionBoardPrepareItem: prepareSessionBoardItemForUi,
    sessionBoardAction: async (args) => {
      const input = SESSION_BOARD_ACTION_INPUT_SCHEMAS_V1[args.actionId].parse(args.input);
      const sessionId = input.sessionId ?? args.context.defaultSessionId;
      const serverId = args.context.serverId ?? (sessionId ? opts?.resolveServerIdForSessionId?.(sessionId) : null);
      if (!sessionId || !serverId) {
        return { ok: false as const, errorCode: 'unsupported_action' as const, error: 'unsupported_action' as const };
      }
      const address = { serverId, sessionId };
      let mutationDispatched = false;
      let recoveryDetails: SessionBoardOutcomeUnknownDetailsV1 | null = null;
      const executed = await sync.withSessionSystemRecordRuntime(address, async (runtime) => {
        // The store row publishes the already-normalized projection; re-normalizing a raw
        // `effectiveAccess` field the row never carries refused every Board mutation.
        const access = runtime.session.access ?? null;
        if (!access) {
          return { ok: false as const, errorCode: 'session_board_forbidden' as const, error: 'session_board_forbidden' as const };
        }
        const snapshot = await getServerFeaturesSnapshot({ serverId });
        const decision = resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'sessions.board', settings: storage.getState().settings, snapshot });
        if (sessionBoardActionUsesLayoutV1(args.actionId, input) && decision?.state !== 'enabled') {
          return projectSessionBoardFeatureDecisionFailureV1(args.actionId, decision);
        }
        const result = await createSessionBoardActionAdapter({
          scope: runtime.scope, session: address, repository: runtime.repository,
          request: (path, init, options) => runtime.request(path, init, options),
          contentContext: runtime.contentContext,
          boardEnabled: decision?.state === 'enabled',
          ownsSession: access.role === 'owner',
          onMutationPrepared: (details) => {
            recoveryDetails = details;
          },
          onMutationIssued: () => {
            mutationDispatched = true;
          },
          capabilities: { readTranscript: access.capabilities.readTranscript, editSessionRecords: access.capabilities.editSessionRecords },
        })(args);
        return result;
      });
      if (executed.status === 'ok') return executed.value;
      // Retirement discards Account-owned result content, but cannot undo a sent write.
      return projectRetiredSessionBoardActionFailure({
        actionId: args.actionId,
        mutationDispatched,
        retirementStatus: executed.status,
        recoveryDetails,
      });
    },
    listContributedActionDefinitions: opts?.listContributedActionDefinitions ?? listCurrentUiContextContributedActionDefinitions,
    readContributedActionSchemas: opts?.readContributedActionSchemas ?? readCurrentUiContextContributedActionSchemas,
    readSessionMemoryEnabled: opts?.readSessionMemoryEnabled,
    isActionEnabled: (actionId: ActionId, ctx) =>
      {
        if (opts?.isActionEnabled && !opts.isActionEnabled(actionId, ctx)) {
          return false;
        }
        if (actionId !== 'session.mode.set') {
          return true;
        }
        const sessionId = typeof ctx.defaultSessionId === 'string' ? ctx.defaultSessionId.trim() : '';
        if (!sessionId) {
          return true;
        }
        const session = (storage.getState() as any)?.sessions?.[sessionId] ?? null;
        return isSessionModeActionAvailable(session);
      },
    readCrewRecipientChoices: accountContext ? async (crewId, context) => {
      assertExpectedActionAccount(accountContext, context);
      accountContext.assertCurrent();
      const { crewRecipientChoicesV1 } = readAccountSettingsSnapshot();
      return readCrewRecipientChoicesForIdV1(crewRecipientChoicesV1, crewId);
    } : undefined,
    readReviewSessionSetup: accountContext ? createReviewSessionSetupReader({
      readTarget: (sessionId, signal) => readAccountSessionControlTarget(accountContext, sessionId, signal),
      startStoppedSession: (stopped, context) => startStoppedSession(accountContext, stopped, context),
      readRoleSelection: (roleIds, signal) => readUiWorkflowRoleSelection(accountContext, roleIds, signal),
      callSession: request => actionSessionRpc({ ...request, serverId: accountContext.serverId }, accountContext.accountLifetime.scope),
    }) : undefined,
    readPersonSessionCrewStart: accountContext ? async (sessionId, context) => {
      assertExpectedActionAccount(accountContext, context);
      const opened = await readAccountSessionControlTarget(accountContext, sessionId, context.signal).catch(error => {
        if (!(error instanceof SessionSnapshotReadError)) throw error;
        if (error.httpStatus === 403 || error.httpStatus === 404) return undefined;
        return { ok: false as const, errorCode: error.errorCode, error: error.errorCode, effectAttempted: false };
      });
      if (!opened || 'ok' in opened) return opened;
      const { session, target } = opened;
      if (!isSessionAccessOwner(session.access, session.accessLevel)) return undefined;
      const metadata = readSessionOwnerMetadataView(session);
      const roles = readSessionRolesV1(metadata);
      if (!roles?.crew) return undefined;
      const agentTarget = resolveSessionActionDefaultTarget(resolveSessionActionDefaultBackend({ session })) ?? undefined;
      const modelSelection = agentTarget
        && readSessionModelSelectionFromMetadata(metadata, buildBackendTargetKeyV2(agentTarget)) || undefined;
      return { roles, parent: { agentTarget, modelSelection, ...(target ? {
        executionTarget: { serverId: accountContext.serverId, machineId: target.machineId },
      } : {}) } };
    } : undefined,
    readApprovalProfile: accountContext ? (id, context) => readBoundApprovalProfile(accountContext, id, context.signal) : undefined,
    readActionApprovalProfileId: async context => {
      const caller = context.actionCaller;
      const voiceBinding = context.surface === 'voice' ? opts?.admittedVoiceBinding?.sessionAddress : null;
      const voiceAddress = typeof voiceBinding === 'function' ? await voiceBinding() : voiceBinding;
      const sessionId = context.surface === 'voice' && voiceBinding !== undefined
        ? voiceAddress?.sessionId : caller?.kind === 'session' ? caller.sessionId : undefined;
      // Home Voice has no working Session and uses Account rows only.
      if (!sessionId) return undefined;
      if (!accountContext || (voiceAddress && !areServerProfileIdentifiersEquivalent(voiceAddress.serverId, accountContext.serverId))) {
        return { ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable' };
      }
      // An unreadable caller or bound Voice Session leaves its profile selection unknown.
      const session = await runWithServerRequestAuthorityForServerAccountScope({
        scope: accountContext.accountLifetime.scope, activeRequest: accountContext.request,
      }, authority => readSessionSnapshotForAuthority({ authority, sessionId,
        includeTurns: false, signal: context.signal, isCurrent: accountContext.accountLifetime.isCurrent }))
        .then(read => read.session, error => { if (error instanceof SessionSnapshotReadError) return null; throw error; });
      const metadata = session ? readSessionOwnerMetadataView(session) : null;
      if (session && context.surface === 'voice' && !isSessionAccessOwner(session.access, session.accessLevel) && !metadata) {
        // Shared layout-one Sessions keep the owner's profile private; Account rows still apply.
        return { approvalProfileId: null, approvalProfileTeamOrGroupDerived: true };
      }
      if (!session || !metadata) return { ok: false, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable' };
      const approvalProfileId = resolveSessionApprovalProfileReferenceV1(metadata);
      return { approvalProfileId, approvalProfileTeamOrGroupDerived: metadata.approvalProfileTeamOrGroupDerived === true
        || (context.surface === 'voice' && !isSessionAccessOwner(session.access, session.accessLevel)) };
    },
    // Host facts for the shared approval router: the person's settings (with the Source Control
    // preference) and installed Settings declarations' operations, classified like the built-ins.
    readActionsSettings: () => resolveExecutorActionsSettingsV1(readAccountSettingsSnapshot()),
    readSideQuestionLaunchPreferences: async (sessionId, context) => {
      if (!accountContext) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      const { session, target } = await readAccountSessionControlTarget(accountContext, sessionId, context.signal);
      const settings = readAccountSettingsSnapshot();
      const replay = { kind: 'side_question.v1' as const, strategy: settings.sideQuestionReplayStrategy,
        maxSeedChars: settings.sideQuestionReplayMaxSeedChars, transcriptAccess: settings.sideQuestionTranscriptAccess };
      const targetMissing = { ok: false as const, errorCode: 'execution_run_target_not_selected', error: 'execution_run_target_not_selected' };
      if (session && !isSessionAccessOwner(session.access, session.accessLevel)) {
        // Another person's Session: their Agent and account never answer, so the question runs where the asker may run things.
        const state = storage.getState();
        const machineId = chooseSharedSessionQuestionMachine({ session, scope: accountContext.accountLifetime.scope,
          machines: resolveVisibleMachinesForActiveServerFromState(state, { serverId: accountContext.serverId }),
          recentMachinePaths: state.authoringMemory.recentMachinePaths });
        if (!machineId) return targetMissing;
        const answering = await resolveSharedSessionQuestionRunner({ account: accountContext, machineId, session,
          choice: settings.sideQuestionRunnerV1, ...(context.signal ? { signal: context.signal } : {}) });
        return answering.ok ? { machineId, detached: true, runner: answering.runner, replay } : answering;
      }
      if (!target) return targetMissing;
      return { machineId: target.machineId, runner: settings.sideQuestionRunnerV1, replay };
    },
    readSettingsDeclarationOperation: anchor => {
      const settings = accountContext?.readLiveSettings();
      return settings ? readSettingsDeclarationOperation(anchor, settings) : undefined;
    },
    ...createUiExecutionRunActionDeps(accountContext?.accountLifetime.scope, accountContext, accountContext
      // Home can still list a Session as running after its process was lost, so its own word doesn't count here.
      ? async (sessionId, context) => await startSession(accountContext,
        await readAccountSessionControlTarget(accountContext, sessionId, context.signal), context) : undefined),
    sessionDelete: createUiSessionDeleteAction(accountContext),
    resolveSessionSpawnAgentInventorySelection: args => resolveSessionSpawnAgentInventorySelectionForActions({ ...args,
      signal: accountContext?.invocationSignal, accountLifetime: accountContext?.accountLifetime }),
    prepareLocalServiceStartApproval: async ({ input, context }) => {
      const unavailable = { ok: false as const, errorCode: 'approval_context_unavailable', error: 'approval_context_unavailable' };
      if (!accountContext || !context.surface) return unavailable;
      accountContext.assertCurrent();
      const raw = await actionMachineRpc<unknown, unknown>({ serverId: accountContext.serverId, accountId: accountContext.accountId,
        machineId: input.machineId, method: RPC_METHODS.DAEMON_LOCAL_SERVICES_LAUNCHER_SNAPSHOT,
        payload: { machineId: input.machineId, startReview: { request: input, surface: context.surface } },
        ...(context.signal ? { signal: context.signal } : {}) });
      accountContext.assertCurrent();
      const response = DaemonLocalServiceLauncherSnapshotResponseV1Schema.safeParse(raw);
      return response.success && response.data.startReview ? response.data.startReview : unavailable;
    },
    readBrowserNavigationRefusal: runtimeActionExecute.readBrowserNavigationRefusal,
    runtimeActionExecute: async (args) => {
      const featureId = getActionRequiredServerFeatureId(args.actionId, args.context, args.input);
      if (featureId === 'browser.automation') {
        const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext?.serverId ?? args.context.serverId ?? undefined });
        accountContext?.assertCurrent();
        throwIfAborted(args.context.signal);
        const settings = readAccountSettingsSnapshot();
        if (resolveRuntimeFeatureDecisionFromSnapshot({ featureId, settings, snapshot })?.state !== 'enabled') {
          return { ok: false, errorCode: 'runtime_action_disabled', error: 'runtime_action_disabled:browser:browser_automation_unavailable' };
        }
      }
      return await runtimeActionExecute(args);
    },
    uiCommandPaletteAction: executeCommandPaletteAction,
    get uiPetChooseAction() { return readUiPetChooseAction(); },
    get preparePetImport() { return readPreparePetImport(); },
    get petAction() { return readPetAction(); },
    voiceConversationAction: async ({ actionId, input, context }) => {
      throwIfAborted(context.signal);
      if (!accountContext?.readLiveSettings()) return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      accountContext.assertCurrent();
      if (actionId === 'ui.voice_global.conversations.list') {
        const { executeVoiceConversationHistoryListAction } = await import('@/voice/history/voiceHistoryActions');
        return executeVoiceConversationHistoryListAction(input,
          () => accountContext.accountLifetime.isCurrent() && !context.signal?.aborted, {
            scope: accountContext.accountLifetime.scope, lifetime: accountContext.accountLifetime, signal: context.signal,
          });
      }
      if (actionId === 'ui.voice_global.say.start' || actionId === 'ui.voice_global.say.stop') {
        const { executeVoiceSpeechAction } = await import('./voiceSpeechAction');
        accountContext.assertCurrent();
        if (!accountContext.readLiveSettings()) return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
        // The Protocol executor admitted this exact Action's closed input before entering this port.
        return await executeVoiceSpeechAction(actionId, input as Parameters<typeof executeVoiceSpeechAction>[1], context.signal, opts?.voiceSpeechSource);
      }
      if (isVoiceHistoryActionId(actionId)) {
        const [{ executeVoiceHistoryAction }, { getDefaultVoiceHistoryConsumer }, { saveVoiceHistoryExportArtifact }] = await Promise.all([
          import('@/voice/history/voiceHistoryActions'), import('@/voice/history/defaultVoiceHistoryConsumer'),
          import('@/voice/history/voiceHistoryExportTarget'),
        ]);
        const isCurrent = () => accountContext.accountLifetime.isCurrent() && !context.signal?.aborted
          && areServerAccountScopesEqual(getActiveServerAccountScope(), accountContext.accountLifetime.scope);
        accountContext.assertCurrent();
        // The Protocol executor admitted this exact action's input before entering the host port.
        return await executeVoiceHistoryAction({ actionId, input } as Parameters<typeof executeVoiceHistoryAction>[0], opts?.voiceHistory ?? {
          consumer: getDefaultVoiceHistoryConsumer(), saveExportArtifact: saveVoiceHistoryExportArtifact,
        }, isCurrent, async (sessionId: string) => {
          const child = context.hostReviewedChild;
          if (!child) throw new HappyError('credential_scope_denied', false, { code: 'credential_scope_denied' });
          const result = await child.invoke({ action: 'session.delete', role: 'delete', input: { sessionId } });
          requireActionSuccess(result, 'session.delete');
        });
      }
      const opensMicrophone = actionId === 'ui.voice_global.start' || actionId === 'ui.voice_global.recover'
        || actionId === 'ui.voice_global.new_conversation' || actionId === 'ui.voice_global.continue_conversation'
        || (actionId === 'ui.voice_global.set_muted' && input && typeof input === 'object' && 'muted' in input && input.muted === false)
        || actionId === 'ui.voice_global.hold_begin' || actionId === 'ui.voice_global.brief.request'
        || actionId === 'ui.voice_global.brief.retry' || actionId === 'ui.voice_global.dictation.start';
      if (opensMicrophone) {
        const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext.serverId });
        throwIfAborted(context.signal);
        accountContext.assertCurrent();
        const settings = accountContext.readLiveSettings();
        if (!settings || resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'voice', settings, snapshot })?.state !== 'enabled') {
          return { ok: false, errorCode: 'voice_unavailable', error: 'voice_unavailable' };
        }
      }
      if (actionId.startsWith('ui.voice_global.dictation.')) {
        const result = await executeCurrentUiContextAction({ actionId, input, context });
        return result.ok ? result.result : result;
      }
      if (actionId.startsWith('ui.voice_global.brief.')) {
        const { executeVoiceBriefOperationFromUi } = await import('@/components/voice/brief/voiceBriefActionRuntime');
        accountContext.assertCurrent();
        throwIfAborted(context.signal);
        const operation = actionId === 'ui.voice_global.brief.request' ? 'request' : actionId === 'ui.voice_global.brief.retry' ? 'retry'
          : actionId === 'ui.voice_global.brief.close' ? 'close' : 'stop';
        const briefSurface = context.approvedActionReplay?.origin?.surface ?? context.surface;
        const result = await executeVoiceBriefOperationFromUi(operation, input as Readonly<{ expectedAttemptId?: string }>, async () => {
          const [{ router }, { openWorkspaceHrefOrElse }] = await Promise.all([
            import('expo-router'), import('@/components/appShell/workspace/workspaceActionRuntime'),
          ]);
          accountContext.assertCurrent();
          throwIfAborted(context.signal);
          if (opts?.openRoute) { await opts.openRoute('/'); return; }
          await openWorkspaceHrefOrElse('/', () => router.push('/'));
        }, briefSurface === 'voice' ? 'account' : 'sidebar');
        return result.ok ? result.result : { ...result, error: result.errorCode };
      }
      const modules = await Promise.all([
        import('./voiceConversationAction'), import('expo-router'), import('expo-router/build/link/href'),
        import('@/components/appShell/workspace/workspaceActionRuntime'),
      ]).catch((error: unknown) => {
        const errorCode = context.surface === 'ui' ? readServerUnreachableModuleLoadCode(error) : null;
        if (!errorCode) throw error;
        return { ok: false as const, errorCode, error: errorCode, effectAttempted: false,
          failureCause: { ...projectActionFailureCauseV1(error, 'voice.action_load'), errorCode } };
      });
      accountContext.assertCurrent();
      throwIfAborted(context.signal);
      if ('ok' in modules) return modules;
      const [{ executeVoiceConversationAction }, { router }, { resolveHref }, { openWorkspaceHrefOrElse }] = modules;
      const outcome = await executeVoiceConversationAction(actionId, input, { signal: context.signal,
        presentUser: context.surface === 'ui' && context.authority === 'present_user',
        run: { scope: accountContext.accountLifetime.scope, sessionId: context.defaultSessionId ?? null },
        isCurrent: () => accountContext.accountLifetime.isCurrent() && !context.signal?.aborted, navigate: async (href) => {
        accountContext.assertCurrent();
        throwIfAborted(context.signal);
        const destination = href as Parameters<typeof router.push>[0];
        if (opts?.openRoute) { await opts.openRoute(resolveHref(destination)); return; }
        await openWorkspaceHrefOrElse(resolveHref(destination), () => router.push(destination));
      } });
      // Nothing is watched after a refusal, so the caller gets it as one and promises nothing.
      return actionId === 'ui.voice_global.watch.start' && outcome.status === 'unavailable'
        ? { ok: false, errorCode: outcome.code, error: outcome.code } : outcome;
    },
    executeOrdinaryChildAction: ({ actionId, input, context }) => {
      // Mounted commands can return before their modal reads start. Re-enter
      // the ordinary Account lifetime, without the parent's replay admission.
      const { admittedClientActionId: _parentAction, admittedClientActionParent: _parentCustody, ...ordinaryOptions } = opts ?? {};
      return createDefaultActionExecutor(ordinaryOptions).execute(actionId, input, context);
    },
    uiCurrentContextAction: (request) => {
      const { actionCaller, executeOrdinaryChildAction, serverId, runtimeAccountId } = request.context;
      let context = request.context;
      if (opts?.admittedClientActionId === request.actionId && actionCaller?.kind === 'session'
          && context.authority !== 'present_user' && executeOrdinaryChildAction) {
        const parent = opts.admittedClientActionParent;
        context = { ...context, executeOrdinaryChildAction: (actionId, input, operation) => {
          if (!isMountedTeamCredentialUsageChildActionV1(request.actionId, actionId)
              && !isPinnedCurrentUiContributedChildActionV1(request.actionId, actionId, request.context.sideChatUiRouteV1)) {
            return executeOrdinaryChildAction(actionId, input, operation);
          }
          // The answering App can send operands back only to the same Home and
          // Account that supplied its pending Session command.
          if (!parent || !serverId || !runtimeAccountId || !operation || operation.serverId !== serverId
              || operation.expectedAccountId !== runtimeAccountId) {
            return Promise.resolve({ ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' });
          }
          return executeAdmittedClientActionChildAtMachine({ parent, serverId, accountId: runtimeAccountId,
            sessionId: actionCaller.sessionId, actionId, input, signal: operation.signal,
            ...(operation.externalActionTarget?.kind === 'machine' ? { targetMachineId: operation.externalActionTarget.machineId } : {}),
          });
        } };
      }
      return opts?.uiCurrentContextAction
        ? opts.uiCurrentContextAction({ ...request, context })
        : executeCurrentUiContextAction({ ...request, context }, { execute: executor.execute, context });
    },
    accountHomeContinuationAction: (request) => executeCurrentUiContextAction(request),
    sessionAuthoringOpen: args => openSessionAuthoringDraft(args, accountContext ?? undefined, opts?.sessionAuthoringPresentation,
      undefined, opts?.afterClientActionResponse),
    sessionSpaceMembershipSet: args => setSessionSpaceMembership(args, accountContext ?? undefined),
    invokeContributedAction: (request) => {
      // Nested plugin Actions retain their own exact declaration. Enter the
      // UI front door so preparation binds that catalog, rather than borrowing
      // this protocol executor's already-captured parent catalog.
      const host = createDefaultActionExecutor(opts);
      return executeCurrentUiContextContributedAction(request, {
        execute: Object.assign(host.execute, { prepare: host.prepare }), context: request.context,
      }, accountContext?.accountLifetime);
    },
    uiFindAction: executeFindAction,
    uiPromptPickerOpen: executePromptPickerOpenAction,
    uiPromptPickerAction: executePromptPickerAction,
    uiPromptHistory: executePromptHistoryAction,
    sessionMessagePinsAction: async request => {
      if (!accountContext) return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      throwIfAborted(request.context.signal);
      return { ok: true, result: executeSessionMessagePinsAction(accountContext, request.input) };
    },
    nextPendingSession: (context) => invokeNextPendingRequest({
      expectedServerId: context.serverId,
      signal: context.signal,
    }),
    accountEncryptionAutomationTemplatesRecoverAction: async ({ context, signal }) => {
      const scope = accountContext?.accountLifetime.scope ?? getActiveServerAccountScope();
      if (!scope || (context.serverId && !areServerProfileIdentifiersEquivalent(context.serverId, scope.serverId))
        || (context.runtimeAccountId && context.runtimeAccountId !== scope.accountId)) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext?.assertCurrent();
      return await recoverHistoricalAutomationTemplates({ settingsScope: scope, ...(signal ? { signal } : {}) });
    },
    accountHostedWorkflowsSetAction: async ({ input, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      return await accountContext.runPrepared(() => setHostedWorkflowCustody(accountContext, input,
        turnOffSignal => readOwnedWorkflowAction!().turnOffPrivateProvisionWorkflows(turnOffSignal), signal));
    },
    accountHistoricalEncryptionKeyForgetAction: async ({ context, signal }) => {
      const scope = accountContext?.accountLifetime.scope ?? getActiveServerAccountScope();
      if (!scope || (context.serverId && !areServerProfileIdentifiersEquivalent(context.serverId, scope.serverId))
        || (context.runtimeAccountId && context.runtimeAccountId !== scope.accountId)) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext?.assertCurrent();
      return await forgetHistoricalEncryptionKey({ settingsScope: scope, ...(signal ? { signal } : {}) });
    },
    accountPluginDataEraseAction: async ({ input, signal }) => await executeAccountPluginDataEraseAction(
      input,
      { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) },
    ),
    accountSessionsSignOutEverywhereAction: async ({ input, signal }) => await signOutEverywhere(
      input,
      signal ? { signal } : undefined,
    ),
    accountSignInsListAction: async ({ input, signal }) => await listAccountSignIns(input, { accountContext, signal }),
    accountSignInsRevokeAction: async ({ input, signal }) => await revokeAccountSignIn(input, { accountContext, signal }),
    accountSignInsRevokeLegacyAction: async ({ signal }) => await revokeLegacyAccountSignIns({ accountContext, signal }),
    accountApiTokensCreateAction: async ({ input, signal, context }) => {
      const { prepareApiTokenDeploymentAuthoring } = await import('@happier-dev/protocol/actions/executor/workflowRunActions');
      const prepared = await prepareApiTokenDeploymentAuthoring({ actionId: 'account.apiTokens.create', value: input, context,
        host: prepareApiTokenAuthoringHost(input.deployment) });
      const body = prepared.body.deployment && accountContext?.serverIdentityId
        ? { ...prepared.body, deployment: { ...prepared.body.deployment, serverId: accountContext.serverIdentityId } } : prepared.body;
      return await createCurrentAccountApiToken(body, { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) });
    },
    accountApiTokensListAction: async ({ input, signal }) => await listCurrentAccountApiTokens(
      input,
      { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) },
    ),
    accountApiTokensRevokeAction: async ({ input, signal }) => await revokeCurrentAccountApiToken(
      input,
      { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) },
    ),
    accountApiTokensRevokeAllAction: async ({ input, signal }) => await revokeAllCurrentAccountApiTokens(
      input,
      { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) },
    ),
    accountApiTokenApprovalProfileAction: async ({ input, kind, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      const { executeUiApiTokenApprovalProfileAction } = await import('@/sync/engine/settings/approvalProfileConnections');
      return executeUiApiTokenApprovalProfileAction(accountContext, input, kind, signal);
    },
    accountApiTokensUpdateAction: async ({ input, signal, context }) => {
      const { prepareApiTokenDeploymentAuthoring } = await import('@happier-dev/protocol/actions/executor/workflowRunActions');
      const prepared = await prepareApiTokenDeploymentAuthoring({ actionId: 'account.apiTokens.update', value: input, context,
        host: prepareApiTokenAuthoringHost(input.deployment) });
      const body = prepared.body.deployment && accountContext?.serverIdentityId
        ? { ...prepared.body, deployment: { ...prepared.body.deployment, serverId: accountContext.serverIdentityId } } : prepared.body;
      return await updateCurrentAccountApiToken(body, { ...(signal ? { signal } : {}), ...(accountContext ? { accountContext } : {}) });
    },
    ...(accountContext && readCertificateIdentity ? {
      accountIdentityConnectAction: args => readCertificateIdentity().execute(args),
      accountSecurityGetAction: async ({ signal }) => {
        accountContext.assertCurrent();
        const result = await settleTypedAppFailure(() => fetchAccountSecurity(accountContext.request, signal));
        accountContext.assertCurrent();
        return result;
      },
      accountPasswordRequestAction: async ({ input, signal }) => {
        const { presentAccountPasswordApproval } = await import('@/components/settings/account/presentAccountPasswordApproval');
        accountContext.assertCurrent();
        return await presentAccountPasswordApproval(input.operation, accountContext.accountLifetime.scope, signal);
      },
      accountPasswordEnrollAction: async ({ input, signal }) => {
        accountContext.assertCurrent();
        const result = await settleTypedAppFailure(() => enrollAccountPassword(accountContext.request, input, signal));
        accountContext.assertResultCurrent(getActionSpec('account.password.enroll').sideEffectClass);
        return result;
      },
      accountPasswordChangeAction: async ({ input, signal }) => {
        accountContext.assertCurrent();
        const result = await settleTypedAppFailure(() => submitAccountPasswordChange(accountContext.request, input, signal));
        accountContext.assertResultCurrent(getActionSpec('account.password.change').sideEffectClass);
        return result;
      },
      accountPasswordRemoveAction: async ({ input, signal }) => {
        accountContext.assertCurrent();
        const result = await settleTypedAppFailure(() => submitAccountPasswordRemove(accountContext.request, input, signal));
        accountContext.assertResultCurrent(getActionSpec('account.password.remove').sideEffectClass);
        return result;
      },
      accountEmailChangeRequestAction: async ({ input, signal }) => {
        accountContext.assertCurrent();
        const result = await settleTypedAppFailure(() => requestAccountSignInEmailChange(accountContext.request, input, signal));
        accountContext.assertResultCurrent(getActionSpec('account.email.change.request').sideEffectClass);
        return result;
      },
    } : {}),

    workspaceAction: async request => {
      const { invokeWorkspaceAction } = await import('@/components/appShell/workspace/workspaceActionRuntime');
      return invokeWorkspaceAction(request);
    },
    workflowAuthoringAction: request => invokeWorkflowAuthoringAction({ ...request,
      context: { ...request.context,
        // Keep the admitted binding, but enter each child's ordinary captured
        // Account/approval lifecycle rather than the parent's lower-level graph.
        ...(opts?.admittedClientActionId || opts?.useCapturedWorkflowDraftChildren ? {
          executeChildAction: async (actionId: ActionId, input: unknown, context?: ActionExecutorContext) => {
            const parent = opts.admittedClientActionParent;
            const caller = context?.actionCaller;
            // The Machine host admits a non-person caller's Workflow writes; only
            // the daemon holding this Session caller's parent can continue it.
            const observationSetup = isWorkflowObservationSetupChildActionV1(request.actionId, actionId);
            if (parent && caller?.kind === 'session' && context?.authority !== 'present_user'
                && context?.serverId && context.runtimeAccountId
                && (isWorkflowHostAdmittedChildActionIdV1(actionId) || observationSetup)) {
              return executeAdmittedClientActionChildAtMachine({ parent, serverId: context.serverId,
                accountId: context.runtimeAccountId, sessionId: caller.sessionId, actionId, input,
                ...(context.signal ? { signal: context.signal } : {}) });
            }
            if (observationSetup && context?.authority !== 'present_user') {
              return Promise.resolve({ ok: false as const, errorCode: 'admission_unavailable', error: 'admission_unavailable' });
            }
            return createDefaultActionExecutor(opts).execute(actionId, input, context);
          },
        } : {}),
      },
    }),
    sessionOrganizationMove: async request => {
      if (!accountContext) return { status: 'unavailable' as const };
      return await invokeSessionListOrganizationAction({
        ...request,
        mutationScope: createSessionOrganizationMutationScopeForAccount(accountContext),
      });
    },
    sessionOrganizationAppearanceSet: async ({ input, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'action_account_scope_unavailable', error: 'action_account_scope_unavailable' };
      throwIfAborted(signal);
      const scope = createSessionOrganizationMutationScopeForAccount(accountContext);
      return await settleTypedAppFailure(async () => {
        if ('sessionId' in input) await writeSessionOrganizationAppearance({ scope, sessionId: input.sessionId, color: input.color });
        else await writeSessionOrganizationWorkspaceDisplay({ scope, workspaceKey: input.workspaceKey, patch: { color: input.color } });
        return { status: 'applied' as const };
      });
    },
    sessionOrganizationPinSet: async ({ sessionIds, request, serverId, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'action_account_scope_unavailable', error: 'action_account_scope_unavailable' };
      if (!serverId || !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        return { ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      }
      throwIfAborted(signal);
      return await settleTypedAppFailure(() => writeSessionOrganizationPins({
        scope: createSessionOrganizationMutationScopeForAccount(accountContext),
        sessionIds,
        ...request,
      }));
    },
    composerIngress: executeComposerIngressAction,
    sessionInputHandoffCompose: composeSessionInputHandoff,
    sessionInputHandoffPrepareMedia: async request => {
      const { prepareSessionInputHandoffMedia } = await import('./sessionInputHandoffMedia');
      return prepareSessionInputHandoffMedia(request);
    },
    sessionInputHandoffAuthor: async ({ input, context, media }) => {
      const { readSessionInputHandoffMedia } = await import('./sessionInputHandoffMedia');
      const admission = readSessionInputHandoffMedia(media);
      return admission
        ? openSessionAuthoringDraft({ input, context }, accountContext ?? undefined, opts?.sessionAuthoringPresentation, admission)
        : { ok: false, errorCode: 'composerUnavailable', error: 'composerUnavailable' };
    },
    mediaAnnotation: async (args) => {
      const { executeMediaAnnotationAction } = await import('./mediaAnnotationActionRuntime');
      return executeMediaAnnotationAction(args);
    },
    listReorder: executeListReorderAction,
    todoSessionLink: executeTodoSessionLinkAction,
    internalTaskAction: args => executeInternalTaskHostAction(args, accountContext),
    sessionTerminalAction: invokeSessionTerminalAction,
    actionOperationAction: async ({ actionId, input, context, signal }) => {
      try {
        if ((actionId === 'action.operations.list' || actionId === 'action.operations.get') && 'managed' in input && input.managed) {
          if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
          const observe = (observeSignal: AbortSignal | undefined) => executeManagedMachineNativeAction({ account: accountContext,
            actionId, input, context, ...(observeSignal ? { signal: observeSignal } : {}) });
          // The work goes on without this app: a lost connection interrupts the wait, and the reconnected Home is asked again.
          const execution = 'waitForTerminal' in input && input.waitForTerminal
            ? await accountContext.withReconnectableReadRequest(signal, async (_request, readSignal) => {
              const read = await observe(readSignal);
              if (!read.ok && read.errorCode === SERVER_UNREACHABLE_ERROR_CODE && !read.failureCause?.httpStatus) {
                throw new ServerReachabilityOfflineError(read.error);
              }
              return read;
            }) : await observe(signal);
          return execution.ok ? execution.result : execution;
        }
        if (accountContext && isRequesterOperationActionIdV1(actionId) && (!context.actionCaller || context.actionCaller.kind === 'host')) {
          const execution = await executeOriginalAccountRequesterOperation({ account: accountContext, actionId, input,
            requestId: context.actionRequestId ?? randomUUID(), authority: context.authority, context, ...(signal ? { signal } : {}) });
          if (execution) return execution.ok ? execution.result : execution;
        }
        return await executeActionOperationActionV1({
          actionId, input, ...(signal ? { signal } : {}),
          context: { surface: context.surface, expectedAccountId: accountContext?.accountId },
          transport: async request => await actionMachineRpc({
            ...request,
            ...(actionId === 'action.operations.get' && 'waitForTerminal' in input && input.waitForTerminal
              ? { operationTimeoutMs: null } : {}),
          }),
          openOutput: async address => {
            throwIfAborted(signal);
            accountContext?.assertCurrent();
            if (opts?.actionOperationOpenOutput) {
              await opts.actionOperationOpenOutput(address);
              throwIfAborted(signal);
              accountContext?.assertCurrent();
              return;
            }
            const { openActionOperationDetail } = await import('@/components/inbox/actionOperations/openActionOperationDetail');
            throwIfAborted(signal);
            accountContext?.assertCurrent();
            openActionOperationDetail({ serverId: address.serverId, snapshot: address.operation });
          },
          copyOutput: async output => {
            throwIfAborted(signal);
            accountContext?.assertCurrent();
            const decoder = createTerminalUtf8ProjectionDecoder();
            let text = '';
            for (const frame of output.frames) {
              if (frame.t === 'gap') {
                decoder.reset();
                text += TERMINAL_OUTPUT_GAP_MARKER;
              } else if (frame.t === 'bytes') text += decoder.decode(decodeTerminalStreamBytesFrame(frame));
            }
            text += decoder.flush();
            if (!await (opts?.writeReservedClipboardText ?? setClipboardStringSafe)(text)) return { ok: false, errorCode: 'clipboard_unavailable', error: 'clipboard_unavailable' };
            return undefined;
          },
        });
      } catch (error) {
        if (isActionAccountScopeChangedError(error)) return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
        throw error;
      }
    },
    sessionGoalGet: async ({ sessionId, serverId, signal }) => await withAccountLifetime(signal,
      lifetime => sessionGoalGet(sessionId, { serverId, signal: lifetime })),
    sessionGoalSet: async ({ sessionId, objective, status, tokenBudget, resumeInactiveWithInitialGoal, serverId, signal }) =>
      await withAccountLifetime(signal, lifetime => sessionGoalSet(sessionId, {
        ...(objective !== undefined ? { objective } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(tokenBudget !== undefined ? { tokenBudget } : {}),
        ...(resumeInactiveWithInitialGoal !== undefined ? { resumeInactiveWithInitialGoal } : {}),
      }, { serverId, signal: lifetime })),
    sessionGoalClear: async ({ sessionId, serverId, signal }) => await withAccountLifetime(signal,
      lifetime => sessionGoalClear(sessionId, { serverId, signal: lifetime })),
    sessionUsageLimitWaitResumeEnable: async ({ sessionId, serverId, ...input }) =>
      runUsageLimitRecovery(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.waitResumeEnable, sessionId, serverId, options => sessionUsageLimitWaitResumeEnable(sessionId, input, options)),
    sessionUsageLimitWaitResumeCancel: async ({ sessionId, serverId, ...input }) =>
      runUsageLimitRecovery(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.waitResumeCancel, sessionId, serverId, options => sessionUsageLimitWaitResumeCancel(sessionId, input, options)),
    sessionUsageLimitCheckNow: async ({ sessionId, serverId, agentId, resumePromptMode }) =>
      runUsageLimitRecovery(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.checkNow, sessionId, serverId, options => sessionUsageLimitCheckNow(sessionId, {
        provider: agentId, resumePromptMode, ...options,
      })),
    sessionUsageLimitSwitchAccountNow: async ({ sessionId, serverId, agentId }) =>
      runUsageLimitRecovery(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.checkNow, sessionId, serverId, options => sessionUsageLimitSwitchAccountNow(sessionId, {
        provider: agentId, ...options,
      })),
    sessionUsageLimitConsumeResetCredit: async ({ sessionId, serverId, agentId, issueFingerprint }) =>
      runUsageLimitRecovery(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1.consumeResetCredit, sessionId, serverId, options => sessionUsageLimitConsumeResetCredit(sessionId, {
        provider: agentId, issueFingerprint, ...options,
      })),
    sessionOpen: async ({ sessionId, serverId, presentation, intent, resumeRequest, approvedNewDirectoryCreation, actionRequestId, tabId, destination, signal }, context) => {
      if (presentation === 'overlay') {
        const present = captureMountedDesktopOverlayPresentation();
        const accountId = context?.runtimeAccountId;
        // The overlay shows a Session, not a place in it.
        if (!present || !serverId || !accountId || destination) return { ok: false, errorCode: 'unavailable', error: 'desktop_overlay_unavailable' };
        return await present({ sessionId, serverId, accountId });
      }
      const missing = await refuseMissingSessionOpenDestination({ destination, sessionId, serverId, account: accountContext, context, signal });
      if (missing) return missing;
      if (presentation === 'main' && serverId && isDesktopHost()) {
        // The desktop window owner returns a Session window first, or forwards from one to main.
        const { presentDesktopSessionInMain } = await import('@/desktop/window/appWindowRuntime');
        const presented = await presentDesktopSessionInMain({ sessionId, serverId, ...(destination ? { destination } : {}) }, signal);
        if (presented?.ok === false) return presented;
        if (presented) return { ok: true, status: 'opened', sessionId, serverId, address: { serverId, sessionId } } as const;
      }
      const route = destination ? resolveSessionOpenDestinationRoute(destination) : undefined;
      if (route === null) return { ok: false, errorCode: 'invalid_parameters', error: 'comparison_selector_unavailable' };
      const review = destination?.kind === 'scmReview' ? destination : undefined;
      const unavailableReason = review ? scmReviewViewUnavailableReason(review.view, review.comparison) : null;
      if (unavailableReason) return { ok: false, errorCode: unavailableReason, error: unavailableReason };
      const workspace = tabId || review
        ? (await import('@/components/appShell/workspace/workspaceActionRuntime')).captureMountedWorkspaceAction()
        : null;
      if (tabId) {
        if (!workspace) return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.open' };
        const target = await workspace({ actionId: 'workspace.tabs.list', input: {}, ...(signal ? { signal } : {}) });
        if (!target.ok) return target;
        if (!('tabs' in target) || !target.tabs.some((tab) => tab.id === tabId)) return { ok: false, errorCode: 'workspace_tab_not_found', error: 'workspace_tab_not_found' };
      }
      if (intent === 'resume' || approvedNewDirectoryCreation === true) {
        if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'Exact Account scope is unavailable.' };
        accountContext.assertCurrent();
        const { session, target: machineTarget } = await readAccountSessionControlTarget(accountContext, sessionId, signal);
        const admittedTarget = context?.admittedMachineTarget;
        if (admittedTarget && (machineTarget?.machineId !== admittedTarget.machineId
          || admittedTarget.serverId && !areServerProfileIdentifiersEquivalent(admittedTarget.serverId, accountContext.serverId))) {
          return { ok: false, errorCode: 'machine_target_mismatch', error: 'machine_target_mismatch' };
        }
        if (session.runtimePlacement?.kind === 'home') {
          if (resumeRequest || approvedNewDirectoryCreation) {
            return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action:session.open' };
          }
          const input = { sessionId, intent: 'resume' };
          const execution = await executeAccountHomeCloudAction({
            account: accountContext, actionId: SESSION_OPEN_ACTION_ID_V1, input,
            sessionEncryptionMode: session.encryptionMode, requestId: actionRequestId ?? randomUUID(), context, signal,
          });
          return execution.ok ? execution.result : execution;
        }
        if (session.archivedAt != null) {
          const restored = await sessionUnarchiveWithServerScope(sessionId, {
            authority: { scope: accountContext.accountLifetime.scope, request: accountContext.request },
          });
          if (!restored.success) return { ok: false, errorCode: restored.code ?? 'action_failed',
            error: t('sessionInfo.failedToUnarchiveSession'), details: restored };
        }
        // The person can't know a folder that another person's Machine made for their Session; Resume needs only the Machine.
        const messageTarget = projectSessionMessageTarget({ session, target: machineTarget });
        const { machineId, stopHold } = messageTarget;
        if (intent === 'resume' && !tabId && !destination && machineId) {
          // That Machine runs the Session without the person's sign-in, so the request waits for it at the Home.
          const openAtHome = async () => {
            const byPerson = resolveSessionResumeControlIntent({ rawSession: { id: sessionId }, actionContext: context,
              metadata: readSessionOwnerMetadataView(session) }) === 'person';
            await renewLentConnectedAccountsInContext(accountContext, messageTarget, signal);
            const opened = await openSessionAtHome({ account: accountContext, sessionId, machineId,
              onAccepted: () => {
                if (byPerson) endSessionStopHold({ accountLifetime: accountContext.accountOnlyLifetime, sessionId, seen: stopHold });
              },
              readActive: async () => (await readAccountSessionControlTarget(accountContext, sessionId, signal)).session.active === true, ...(signal ? { signal } : {}) });
            return opened.ok ? { ok: true, status: 'opened', sessionId, serverId, address: { serverId, sessionId } } as const : opened;
          };
          if (isMachineStartedByWaitingInput(resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId))) return await openAtHome();
          const execution = await executeOriginalAccountMachineAction({ account: accountContext, actionId: 'session.open',
            requestId: actionRequestId ?? randomUUID(), machineId, foreignTargetOnly: true,
            authority: context.authority,
            input: { sessionId, serverId: accountContext.serverId, intent: 'resume',
              ...(resumeRequest ? { resumeRequest } : {}),
              ...(approvedNewDirectoryCreation === true ? { approvedNewDirectoryCreation: true } : {}) },
            ...(signal ? { signal } : {}) });
          if (execution && isActionRefusedWithoutRequesterSignInV1(execution)) return await openAtHome();
          if (execution && !execution.ok
            && await didResumeAfterUnknownReply(accountContext, session, machineId, execution.errorCode, signal)) {
            return { ok: true, status: 'opened', sessionId, serverId, address: { serverId, sessionId } } as const;
          }
          if (execution) return execution.ok ? execution.result : execution;
        }
        if (!machineTarget) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable:session.open' };
        const resumed = await resumeAccountSession({ account: accountContext, session, machineTarget,
          actionRequestId, approvedNewDirectoryCreation, resumeRequest, signal, context });
        if (!resumed) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable:session.open' };
        if (resumed.type === 'error') return { ok: false, errorCode: resumed.rpcErrorCode ?? resumed.errorCode, error: resumed.errorMessage,
          ...(resumed.errorDetail ? { details: { errorDetail: resumed.errorDetail } } : {}),
          ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}),
          ...(resumed.effectAttempted === undefined ? {} : { effectAttempted: resumed.effectAttempted }) };
        if (intent === 'resume') return { ok: true, status: 'opened', sessionId, serverId, address: { serverId, sessionId } };
        // Resume has settled; caller retirement cannot rewrite its receipt.
        // A remaining open/navigation effect still requires the current caller.
        accountContext.assertCurrent();
      }
      if (workspace) {
        const outcome = await workspace({ actionId: 'workspace.tabs.open',
          input: { href: buildScopedSessionRouteHref({ sessionId, serverId, ...route }), ...(tabId ? { tabId } : {}) }, ...(signal ? { signal } : {}) });
        return outcome.ok ? { ok: true, status: 'opened', sessionId, serverId, ...(tabId ? { tabId } : {}), address: { serverId, sessionId } } : outcome;
      }
      // An exact Run or message goes through the one owner that also switches to its Home.
      return opts?.openSession && (!destination || review)
        ? (
          serverId
            ? await opts.openSession(sessionId, { serverId, ...(route?.query ? { query: route.query } : {}) })
            : await opts.openSession(sessionId),
          {
            ok: true,
            status: 'opened',
            sessionId,
            serverId,
            address: { serverId, sessionId },
          } as const
        )
        : await openSessionForVoiceTool({
          sessionId,
          serverId,
          ...route,
          resolveServerIdForSessionId: serverId
            ? (targetSessionId) => targetSessionId === sessionId ? serverId : opts?.resolveServerIdForSessionId?.(targetSessionId) ?? null
            : opts?.resolveServerIdForSessionId,
          resolveServerNameForSessionId: opts?.resolveServerNameForSessionId,
        });
    },

    sessionFork: async ({ sessionId, serverId, forkPoint, strategy, replaySummaryRunner, replayMaxSeedChars, requestId, signal }, context) => {
      const sid = String(sessionId ?? '').trim();
      if (!sid) return { ok: false, errorCode: 'invalid_parameters', errorMessage: 'invalid_parameters' };
      const resolvedServerId = String(serverId ?? opts?.resolveServerIdForSessionId?.(sid) ?? '').trim();
      const machineId = resolveSessionMachineId(sid, resolvedServerId);
      const settings = storage.getState().settings;
      const replayOptions = resolveSessionForkReplayOptions({
        settings,
        executionRunsEnabled: resolveLocalFeaturePolicyEnabled('execution.runs', settings ?? {}),
      });

      const maxSeedChars = replayMaxSeedChars ?? replayOptions.replayMaxSeedChars;
      const result = await forkSessionByRecap({ sessionId: sid, machineId, forkPoint, requestId: requestId ?? randomUUID(),
        ...(strategy ? { strategy } : {}), ...(maxSeedChars === undefined ? {} : { maxSeedChars }), ...(signal ? { signal } : {}) }, context ?? {}) ?? await forkSessionOp({
        ...(machineId ? { machineId } : {}),
        serverId: resolvedServerId || undefined,
        parentSessionId: sid,
        forkPoint,
        ...(strategy ? { strategy } : {}),
        ...replayOptions,
        ...(replaySummaryRunner ? { replaySummaryRunner } : {}),
        ...(replayMaxSeedChars !== undefined ? { replayMaxSeedChars } : {}),
        ...(requestId ? { requestId } : {}),
      });
      if (!result.ok) return result;

      const childSessionId = result.childSessionId;
      // A strategy chooser owns its child hydration, restored draft and navigation.
      // Returning the exact fork result keeps a second navigation out of that flow.
      if (strategy !== undefined) return result;
      await completeSessionForkNavigation({
        childSessionId,
        parentSessionId: sid,
        ...(resolvedServerId ? { serverId: resolvedServerId } : {}),
        navigate: async (targetSessionId, navigationOptions) => {
          const navigationServerId = navigationOptions?.serverId ?? resolvedServerId;
          if (opts?.openSession) {
            if (navigationServerId) {
              await opts.openSession(targetSessionId, { serverId: navigationServerId });
            } else {
              await opts.openSession(targetSessionId);
            }
            return;
          }
          await openSessionForVoiceTool({
            sessionId: targetSessionId,
            serverId: navigationServerId,
            resolveServerIdForSessionId: navigationServerId
              ? (candidateSessionId) => candidateSessionId === targetSessionId
                ? navigationServerId
                : opts?.resolveServerIdForSessionId?.(candidateSessionId) ?? null
              : opts?.resolveServerIdForSessionId,
            resolveServerNameForSessionId: opts?.resolveServerNameForSessionId,
          });
        },
      });
      return result;
    },

    sessionRuntimeRefresh: async ({ sessionId, machineId, serverId, mode, signal }) => withAccountLifetime(signal, async signal => {
      accountContext?.assertCurrent();
      throwIfAborted(signal);
      const status = await getSessionRunnerRuntimeStatusSnapshotResult({ sessionId, machineId, serverId, signal });
      accountContext?.assertCurrent();
      throwIfAborted(signal);
      if (!('state' in status)) return status;
      const result = mode === 'force_current_cli'
        ? await restartSessionRunnerForProviderBindingChange({ runtimeState: status.state,
          runnerProcessIdentity: status.runnerProcessIdentity, serverId, signal })
        : await restartSessionRunnerOnCurrentRuntime({ runtimeState: status.state,
          ...(status.statusVersion === 2 ? { runnerProcessIdentity: status.runnerProcessIdentity } : {}), serverId, signal });
      return result ?? { ok: false, errorCode: 'cancelled', error: 'cancelled' };
    }),

    sessionStop: async ({ sessionId, stopIntent, serverId, signal, context }) => {
      // Report Stop and Archive form one UI invocation. Keep the same admission
      // across both effects; its invocation finally also covers Stop/approval failure.
      const operation = opts?.archiveInvocation?.includeReportStops ? claimSessionArchive(sessionId, serverId) : null;
      if (opts?.archiveInvocation?.includeReportStops && !operation) {
        return { ok: false, errorCode: 'archive_pending', error: 'archive_pending' };
      }
      try {
        const result = await withAccountLifetime(signal, signal => sessionStopWithServerScope(sessionId, { serverId, stopIntent, signal, actionContext: context,
          ...(accountContext ? { scope: accountContext.accountLifetime.scope,
            isCurrent: accountContext.accountLifetime.isCurrent, account: accountContext } : {}) }));
        if (!result.success && operation) finishOwnedSessionArchive(operation);
        if (result.holdRecorded === false && result.holdFailure) {
          if (result.ok === false) {
            const primaryDetails = 'details' in result ? result.details : undefined;
            return { ...result, details: { ...(isRecord(primaryDetails) ? primaryDetails
              : primaryDetails === undefined ? {} : { primaryDetails }),
            holdRecorded: result.holdRecorded, holdFailure: result.holdFailure } };
          }
          // The Stop owner returns the hold code only when the Stop itself succeeded.
          if (result.code === result.holdFailure) {
            return { ...result, ok: false, errorCode: result.holdFailure, details: result };
          }
        }
        return result;
      } catch (error) {
        if (operation) finishOwnedSessionArchive(operation);
        throw error;
      }
    },

    sessionControlSwitch: async ({ sessionId, to, serverId, signal, context }) => withAccountLifetime(signal, async signal => {
      const switched = await sessionSwitch(sessionId, to, { serverId, signal,
        ...(context.onTransportIssued ? { onIssued: context.onTransportIssued } : {}),
        ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}) });
      return switched === true ? { switched: true } : {
        ok: false, errorCode: 'session_control_unavailable', error: 'session_control_unavailable',
      };
    }),

    sessionArchiveSet: async ({ sessionId, archived, serverId, context }) => {
      const operation = archived ? claimSessionArchive(sessionId, serverId) : null;
      if (archived && !operation) return { ok: false, errorCode: 'archive_pending', error: 'archive_pending' };
      let pendingStop = false;
      try {
        const result = archived
          ? await withAccountLifetime(context?.signal, signal => sessionArchiveWithServerScope(sessionId, { serverId, signal }))
          : await sessionUnarchiveWithServerScope(sessionId, { serverId });
        // The report cascade may now Stop and retry this same Session.
        pendingStop = opts?.archiveInvocation?.includeReportStops === true
          && result.success === false && result.code === 'session_active';
        return result.success ? result : { ok: false, errorCode: result.code ?? 'unknown_error',
          error: result.message ?? 'unknown_error', details: result };
      } finally {
        if (operation && !pendingStop) finishOwnedSessionArchive(operation);
      }
    },

    sessionPermissionModeSet: async ({ sessionId, permissionMode, applyTiming, serverId, context }) => {
      if (!isPermissionMode(permissionMode) || !accountContext) {
        return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      }
      accountContext.assertCurrent();
      const scope = accountContext.accountLifetime.scope;
      if (applyTiming === 'next_prompt') {
        writeExistingSessionDraft({ scope, sessionId, patch: { nextPromptPermissionMode: permissionMode } });
        return { ok: true };
      }
      const address = { kind: 'session' as const, sessionId };
      const currentness = captureSessionDraftCurrentness({ scope, address });
      const isActiveScope = areServerAccountScopesEqual(scope, getActiveServerAccountScope());
      let updatedAt = nowServerMs();
      const cachedSession = isActiveScope ? storage.getState().sessions[sessionId] : undefined;
      const session = cachedSession ?? (await readAccountSessionControlTarget(accountContext, sessionId, context?.signal)).session;
      let hostUpdatedAt: number | undefined;
      // Another person's computer can't write this Session's record: this device saves its person's own choice and tells the Session.
      const savesOwnChoice = session?.active === true && context?.surface === 'ui' && context.authority === 'present_user'
        && isSessionAccessOwner(session.access, session.accessLevel)
        && isMachineStartedByWaitingInput(resolveServerScopedMachine(storage.getState(), accountContext.serverId, readSessionOwnerMetadataView(session)?.machineId ?? ''));
      if (session?.active && !savesOwnChoice) {
        const authentication = readOriginalAccountActionAuthentication(accountContext.credentials.token);
        const homeId = accountContext.serverIdentityId;
        if (!authentication || !homeId) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
        const accountMode = await accountContext.resolveAccountMode(context?.signal);
        const execution = await executeOriginalAccountActionTransport({ account: accountContext, accountMode,
          binding: { serverIdentityId: homeId, accountId: accountContext.accountId, authentication,
            actionId: SESSION_PERMISSION_MODE_SET_ACTION_ID_V1, requestId: context?.actionRequestId ?? randomUUID(), target: address },
          input: { sessionId, permissionMode, applyTiming: 'immediate' }, authority: context?.authority, signal: context?.signal,
        });
        if (!execution.ok) return execution;
        const settled = readRecord(execution.result);
        const timestamp = settled?.updatedAt;
        if (settled?.ok !== true || typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
          return { ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' };
        }
        hostUpdatedAt = timestamp;
        updatedAt = timestamp;
      }
      await applyPermissionModeSelectionEffect({
        sessionId, mode: permissionMode, applyTiming: 'immediate',
        updateSessionPermissionMode: (sid, mode) => {
          accountContext.assertCurrent();
          if (isActiveScope) {
            storage.getState().updateSessionPermissionMode(sid, mode, hostUpdatedAt);
            updatedAt = storage.getState().sessions[sid]?.permissionModeUpdatedAt ?? updatedAt;
          } else {
            saveSessionPermissionModes({ ...loadSessionPermissionModes(scope), [sid]: mode }, scope);
            saveSessionPermissionModeUpdatedAts({ ...loadSessionPermissionModeUpdatedAts(scope), [sid]: updatedAt }, scope);
          }
        },
        getSessionPermissionModeUpdatedAt: () => updatedAt,
        publishSessionPermissionModeToMetadata: async (payload) => {
          accountContext.assertCurrent();
          if (hostUpdatedAt !== undefined) return;
          await sync.publishSessionPermissionModeToMetadata({ ...payload, serverId: serverId ?? scope.serverId,
            accountLifetime: accountContext.accountLifetime });
        },
      });
      clearSessionDraftCurrentnessLocal({ scope, address, currentness,
        fieldIds: ['extensions.happier.nextPromptPermissionModeV1'] });
      if (savesOwnChoice) tellSessionElsewhere(accountContext.accountOnlyLifetime, sessionId);
      return { ok: true };
    },

    sessionCompact: async ({ sessionId, instructions, serverId, signal }) => actionSessionRpc({
      sessionId, serverId, signal, method: SESSION_RPC_METHODS.SESSION_COMPACT,
      payload: { ...(instructions !== undefined ? { instructions } : {}) },
    }),

    sessionTurnCancel: ({ sessionId, serverId, signal }) =>
      withAccountLifetime(signal, ownedSignal => sessionAbort(sessionId, { serverId: serverId ?? undefined, signal: ownedSignal })),

    subagentsControl: ({ sessionId, ...request }, context) => actionSessionRpc({
      sessionId, serverId: accountContext?.serverId ?? context.serverId, signal: context.signal,
      method: SESSION_RPC_METHODS.SESSION_NATIVE_SUBAGENT_CONTROL, payload: request,
    }, accountContext?.accountLifetime.scope),

    manageSessionHooks: ({ sessionId, ...request }, context) => actionSessionRpc({
      sessionId, serverId: accountContext?.serverId ?? context.serverId, signal: context.signal,
      method: SESSION_RPC_METHODS.SESSION_MANAGED_HOOKS, payload: request,
    }, accountContext?.accountLifetime.scope),

    sessionTerminalComposerClear: async ({ sessionId, expectedStateAtMs, serverId }) =>
      await actionSessionRpc({
        sessionId,
        serverId,
        method: SESSION_RPC_METHODS.SESSION_TERMINAL_COMPOSER_CLEAR,
        payload: {
          sessionId,
          ...(typeof expectedStateAtMs === 'number' && Number.isFinite(expectedStateAtMs)
            ? { expectedStateAtMs }
            : {}),
        },
      }),

    sessionPendingRetry: accountContext ? async ({ input, context }) => {
      context.signal?.throwIfAborted();
      return sync.retryPendingMessageSend(input.sessionId, input.localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
      });
    } : undefined,
    sessionPendingEdit: accountContext ? createUiPendingEditAction(accountContext, opts?.pendingMessageEditIsCurrent) : undefined,
    sessionPendingSendNow: accountContext ? createUiPendingSendNowAction(accountContext, async (input, pending) => {
      const { context, sessionId, localId, targetExecutionRunId } = input;
      const isOwnerAgent = context.surface === 'agent' && context.authority === 'account_automation'
        && context.actionCaller?.kind === 'session';
      if (!isOwnerAgent && context.authority !== 'present_user') {
        return { ok: false, errorCode: 'forbidden', error: 'forbidden' };
      }
      if (targetExecutionRunId || pending.recipient?.kind === 'execution_run'
        || pending.source !== 'server_pending' || pending.localId !== localId || 'discardedAt' in pending) {
        return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      }
      const { session, target } = await readAccountSessionControlTarget(accountContext, sessionId, context.signal);
      if (isOwnerAgent && session.access?.role !== 'owner') {
        return { ok: false, errorCode: 'forbidden', error: 'forbidden' };
      }
      if (!canDeliverHeldInputByResume(session) || !canUseDirectPendingDeliveryActions(pending, undefined, session)) {
        return { ok: false, errorCode: 'held_by_person', error: 'held_by_person' };
      }
      const { machineId, stopHold } = projectSessionMessageTarget({ session, target });
      if (machineId && isMachineStartedByWaitingInput(resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId))) {
        // Such a Machine starts the Session for the held message itself, which the Home releases.
        await sync.updatePendingRequestedAction(sessionId, localId, pending.pendingRequestedAction ?? { v: 1, kind: 'enqueue' }, {
          serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime, resumeWhenAvailable: true, signal: context.signal });
        if (!isOwnerAgent) endSessionStopHold({ accountLifetime: accountContext.accountOnlyLifetime, sessionId, seen: stopHold });
        return { type: 'retry_scheduled' };
      }
      if (!target) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      if (pending.pendingDeliveryStatus === 'blocked') {
        // A start leaves a blocked message blocked. This takes the block off and asks for no second start.
        await sync.updatePendingRequestedAction(sessionId, localId, { v: 1, kind: 'send_now' }, {
          serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime, resumeWhenAvailable: false, signal: context.signal });
      }
      const resumed = await resumeAccountSession({ account: accountContext, session, machineTarget: target,
        actionRequestId: localId, signal: context.signal,
        // The person's own press here is a Resume of now. A request sent to this App, or an Agent's that
        // somebody approved, is as old as the message.
        heldOriginal: opts?.admittedClientActionId === undefined && isPresentUserHostInvocation(context)
          && (context.approvedActionReplay?.origin?.caller.kind ?? 'host') === 'host' ? {} : { queuedAt: pending.createdAt },
      });
      if (!resumed) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      if (resumed.type === 'error') {
        const detail = resumed.errorDetail;
        return { ok: false, errorCode: readSessionAutoResumeRefusalV1(detail) ?? resumed.rpcErrorCode ?? resumed.errorCode, error: resumed.errorMessage,
          ...(detail ? { details: { errorDetail: detail } } : {}),
          ...(resumed.failureCause ? { failureCause: resumed.failureCause } : {}),
          ...(resumed.effectAttempted === undefined ? {} : { effectAttempted: resumed.effectAttempted }) };
      }
      return { type: 'retry_scheduled' };
    }) : undefined,
    sessionPendingRequeue: async ({ sessionId, localId, targetExecutionRunId, context }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      context.signal?.throwIfAborted();
      await sync.restoreDiscardedPendingMessage(sessionId, localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        ...(targetExecutionRunId ? { targetExecutionRunId } : {}),
      });
      return { ok: true };
    },
    sessionPendingActionSet: async ({ sessionId, localId, requestedAction, resumeWhenAvailable, serverId, context }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      return await sync.updatePendingRequestedAction(sessionId, localId, requestedAction, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        ...(resumeWhenAvailable !== undefined ? { resumeWhenAvailable } : {}), signal: context.signal,
      });
    },
    sessionPendingWithdraw: async ({ sessionId, localId, serverId, targetExecutionRunId, reason }) => {
      accountContext?.assertCurrent();
      if (accountContext && serverId !== undefined
          && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      return { outcome: await sync.withdrawPendingMessage(sessionId, localId, {
        serverId: accountContext?.serverId ?? serverId, reason,
        ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}),
        ...(targetExecutionRunId ? { targetExecutionRunId } : {}),
      }) };
    },
    sessionPendingMarkHandled: async ({ sessionId, localId, serverId }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      await sync.markPendingDeliveryHandled(sessionId, localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
      });
      return { ok: true };
    },
    sessionPendingDismiss: async ({ sessionId, localId, serverId, targetExecutionRunId }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      await sync.dismissPendingDelivery(sessionId, localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        ...(targetExecutionRunId ? { targetExecutionRunId } : {}),
      });
      return { ok: true };
    },
    sessionPendingSendAsNew: async ({ sessionId, localId, serverId, targetExecutionRunId }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      const newLocalId = await sync.sendPendingDeliveryAsNew(sessionId, localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        ...(targetExecutionRunId ? { targetExecutionRunId } : {}),
      });
      return { newLocalId };
    },
    sessionPendingResetStartSet: async ({ sessionId, localId, serverId, reset, initialInput, context }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      try {
        if (initialInput) return await sync.enqueuePendingResetStartInput({ sessionId, localId,
          serverId: accountContext.serverId, reset, initialInput }, accountContext.accountLifetime, context.signal);
        return await sync.updatePendingRequestedAction(sessionId, localId, { v: 1, kind: 'reset_start', reset }, {
          serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime, signal: context.signal,
        });
      } catch (error) {
        if (error instanceof Error && 'code' in error) {
          if (error.code === 'reset_start_unsupported' || error.code === 'reset_start_unconfirmed') {
            return ActionExecuteFailureSchema.parse({ ok: false, errorCode: error.code, error: error.code });
          }
          if (error.code === 'reset_start_unavailable' && 'reason' in error) {
            const reason = PendingResetStartWaitingReasonV1Schema.safeParse(error.reason);
            if (reason.success) return ActionExecuteFailureSchema.parse({ ok: false, errorCode: 'reset_start_unavailable',
              error: 'reset_start_unavailable', details: { reason: reason.data } });
          }
        }
        throw error;
      }
    },
    sessionPendingResetStartCancel: async ({ sessionId, localId, serverId }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (serverId !== undefined && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        throw new Error('action_account_scope_changed');
      }
      return { outcome: await sync.withdrawPendingMessage(sessionId, localId, {
        serverId: accountContext.serverId, accountLifetime: accountContext.accountLifetime,
      }) };
    },

    sessionPendingInputInterruptAndRun: async ({ sessionId, localId, expectedStateAtMs, serverId }) =>
      await actionSessionRpc({
        sessionId,
        serverId,
        method: SESSION_RPC_METHODS.SESSION_PENDING_INPUT_INTERRUPT_AND_RUN,
        payload: {
          sessionId,
          localId,
          ...(typeof expectedStateAtMs === 'number' && Number.isFinite(expectedStateAtMs)
            ? { expectedStateAtMs }
            : {}),
        },
      }),

    sessionRollback: async ({ sessionId, target, mode, signal }, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const { serverId, accountLifetime } = accountContext;
      const stopped = await readAccountSessionControlTarget(accountContext, sessionId, signal);
      if (stopped.session.active === false) {
        // A person's Stop holds: only they continue it.
        if (isSessionHeldByPersonStop(stopped.session)) return { ok: false, errorCode: 'held_by_person', error: 'held_by_person' };
        const refused = await startStoppedSession(accountContext, stopped, { ...context, ...(signal ? { signal } : {}) });
        if (refused) return refused;
      }
      return await actionSessionRpc<unknown, SessionRollbackRpcParams>({ sessionId, serverId, method: SESSION_RPC_METHODS.SESSION_ROLLBACK,
        payload: { v: 1, target: target ?? { type: 'latest_turn' }, ...(mode ? { mode } : {}) }, ...(signal ? { signal } : {}) },
      accountLifetime.scope);
    },
    checkpointCodeRollback: async ({ request, serverId, signal }) =>
      await withAccountLifetime(signal, ownedSignal => rollbackSessionCheckpointCodeOp({ request, serverId, signal: ownedSignal })),

    sessionHandoffTargetReplacementApprovalPreflight: async ({
      targetMachineId,
      targetPath,
      workspaceAction,
      activatesExactMirror,
      destinationIntent,
      replaceRelationshipId,
      serverId,
      operationId,
      signal,
    }) => await preflightWorkspaceDestinationReplacement({
      targetMachineId,
      targetPath: targetPath ?? '',
      serverId: serverId ?? '',
      operationId,
      workspaceAction: workspaceAction ?? { kind: 'none' },
      ...(activatesExactMirror === undefined ? {} : { activatesExactMirror }),
      ...(destinationIntent ? { destinationIntent } : {}),
      ...(replaceRelationshipId ? { replaceRelationshipId } : {}),
      ...(signal ? { signal } : {}),
    }),

    workspaceSyncRelationshipsList: async ({ input, signal }) => await listWorkspaceSyncRelationshipsOnController({
      input, account: accountContext, ...(signal ? { signal } : {}),
    }),
    ...createUiWorkspaceSyncReadActionDeps(accountContext),
    workspaceSyncRelationshipObserveCreation: request => observeWorkspaceSyncRelationshipCreationOnController({ ...request, account: accountContext }),

    workspaceSyncRelationshipCreate: async ({
      input,
      operationId,
      serverId,
      targetReplacementApproval,
      targetReplacementApprovalReceiptId,
      signal,
    }) => await createWorkspaceSyncRelationshipOnController({
      input,
      operationId,
      serverId: serverId ?? null,
      ...forwardHandoffTargetReplacementApprovalV1({ targetReplacementApproval, targetReplacementApprovalReceiptId }),
      ...(signal ? { signal } : {}),
    }),

    workspaceSyncRelationshipTerminate: async ({ input, serverId, signal, context }) => {
      const scope = accountContext?.accountLifetime.scope;
      if (!scope || (serverId && !areServerProfileIdentifiersEquivalent(serverId, scope.serverId))) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext?.assertCurrent();
      // The Home says this computer was removed for good, so nobody there can stop the link: only the person's list still holds it.
      // A computer that is only off is still asked, and its refusal is the answer.
      if (accountContext && isMachineRevoked(resolveServerScopedMachine(storage.getState(), scope.serverId, input.controllerMachineId))) {
        if (!canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_account_access_denied', error: 'project_account_access_denied' };
        await createUiProjectAccountRowsClient(accountContext).mutateSnapshot(snapshot => ({ ...snapshot,
          relationships: snapshot.relationships.filter(link => link.relationshipId !== input.relationshipId) }), signal);
        return { v: 1 as const, relationshipId: input.relationshipId, terminated: true as const };
      }
      const shared = await changeSyncOnSharedController('workspace.sync.relationship.terminate', input,
        { ...context, serverId: scope.serverId, runtimeAccountId: scope.accountId }, signal);
      if (shared) return shared.result;
      await terminatePersistedWorkspaceSyncRelationship({
        serverId: scope.serverId,
        controllerMachineId: input.controllerMachineId,
        relationshipId: input.relationshipId,
        ...(signal ? { signal } : {}),
      });
      return { v: 1 as const, relationshipId: input.relationshipId, terminated: true as const };
    },

    workspaceSyncRelationshipDisable: async ({ input, serverId, signal, context }) => {
      const scope = accountContext?.accountLifetime.scope;
      if (!scope || (serverId && !areServerProfileIdentifiersEquivalent(serverId, scope.serverId))) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext.assertCurrent();
      const shared = await changeSyncOnSharedController('workspace.sync.relationship.disable', input,
        { ...context, serverId: scope.serverId, runtimeAccountId: scope.accountId }, signal);
      if (shared) return shared.result;
      await disableWorkspaceSyncRelationship({ serverId: scope.serverId, ...input, ...(signal ? { signal } : {}) });
      return { v: 1 as const, relationshipId: input.relationshipId, enabled: false as const };
    },

    workspaceSyncRelationshipEnable: async ({ input, serverId, signal, context }) => {
      const scope = accountContext?.accountLifetime.scope;
      if (!scope || (serverId && !areServerProfileIdentifiersEquivalent(serverId, scope.serverId))) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext.assertCurrent();
      const shared = await changeSyncOnSharedController('workspace.sync.relationship.enable', input,
        { ...context, serverId: scope.serverId, runtimeAccountId: scope.accountId }, signal);
      if (shared) return shared.result;
      await enableWorkspaceSyncRelationship({ serverId: scope.serverId, ...input, ...(signal ? { signal } : {}) });
      return { v: 1 as const, relationshipId: input.relationshipId, enabled: true as const };
    },

    workspaceSyncRelationshipFlush: async ({ input, serverId, signal, context }) => {
      const scope = accountContext?.accountLifetime.scope;
      if (!scope || (serverId && !areServerProfileIdentifiersEquivalent(serverId, scope.serverId))) {
        return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
      }
      accountContext.assertCurrent();
      const shared = await changeSyncOnSharedController('workspace.sync.relationship.flush', input,
        { ...context, serverId: scope.serverId, runtimeAccountId: scope.accountId }, signal);
      if (shared) return shared.result;
      const status = await flushWorkspaceSyncRelationship({ serverId: scope.serverId, ...input, ...(signal ? { signal } : {}) });
      return { v: 1 as const, relationshipId: input.relationshipId, status };
    },

    get sessionHandoffStatusGet() { return readSessionHandoffRecovery().sessionHandoffStatusGet; },
    get sessionHandoffPrepareTargetResume() { return readSessionHandoffRecovery().sessionHandoffPrepareTargetResume; },
    sessionHandoffStart: async ({
      sessionId,
      targetMachineId,
      targetPath,
      targetSessionStorageMode,
      stateTransfer,
      workspaceAction,
      serverId,
      actionRequestId,
      handoffTargetReplacementApproval,
      handoffTargetReplacementApprovalReceiptId,
      handoffTargetReplacementApprovalActionInput,
      signal,
    }, context) => {
      const sid = String(sessionId ?? '').trim();
      const tid = String(targetMachineId ?? '').trim();
      if (!sid || !tid) return { ok: false, errorCode: 'invalid_parameters', errorMessage: 'invalid_parameters' };

      let opened: Awaited<ReturnType<typeof readAccountSessionControlTarget>> | undefined;
      if (accountContext) {
        try {
          opened = await readAccountSessionControlTarget(accountContext, sid, signal);
          const movedByRecap = await moveOwnSessionByRecap(accountContext, { sessionId: sid, targetMachineId: tid, opened,
            targetPath, workspaceAction, requestId: actionRequestId ?? randomUUID(), signal }, context ?? {});
          if (movedByRecap) return movedByRecap;
        } catch (error) {
          if (!(error instanceof SessionSnapshotReadError)) throw error;
          return { ok: false, errorCode: error.errorCode, errorMessage: error.errorCode };
        }
      }
      // What this device kept of the Session may not name its computer; the Home's answer just now does.
      const sourceMachineId = opened?.target?.machineId;
      const result = await startSessionHandoffOp({
        sessionId: sid,
        ...(sourceMachineId ? { sourceMachineId } : {}),
        targetMachineId: tid,
        ...(targetPath ? { targetPath } : {}),
        ...(targetSessionStorageMode ? { targetSessionStorageMode } : {}),
        ...(stateTransfer ? { stateTransfer } : {}),
        ...(workspaceAction ? { workspaceAction } : {}),
        serverId,
        ...(actionRequestId ? { actionRequestId } : {}),
        ...(handoffTargetReplacementApproval ? { handoffTargetReplacementApproval, handoffTargetReplacementApprovalActionInput } : {}),
        ...(handoffTargetReplacementApprovalReceiptId ? { handoffTargetReplacementApprovalReceiptId } : {}),
        ...(signal ? { signal } : {}),
      });
      if (result.ok || result.errorCode !== SPAWN_SESSION_ERROR_CODES.AGENT_CLI_MISSING || !accountContext || !opened?.target) return result;
      const { handoffRecovery, ...details } = readRecord(result.details);
      if (!SessionHandoffSourceStoppedV1Schema.safeParse(handoffRecovery).success) return result;
      // The coordinator has settled the failed cutover and confirmed the source can safely resume.
      const resumed = await resumeAccountSession({ account: accountContext, session: opened.session,
        machineTarget: opened.target, signal, context }).catch(() => null);
      return resumed?.type === 'success' ? { ...result, details } : result;
    },

    ...(accountContext && homeDomainAction ? { prepareSessionSpawnNewInput: createUiPrepareSessionSpawnNewInput({
      createLoader: context => createUiManagedSessionDefaultsContextLoader(accountContext, homeDomainAction, context),
      readSettings: async () => readAccountSettingsSnapshot(),
      readMultiProviderPoolSettings: readAccountSettingsSnapshot,
      readDefaultSubagentsCrewId: () => readAccountSettingsSnapshot().defaultSubagentsCrewId,
      resolveDefaultAgentTarget: async executionTarget => {
        const selected = await resolveDefaultSessionAgentTarget(executionTarget?.machineId);
        if (!selected) throw createActionExecuteFailureError({ ok: false,
          errorCode: VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE, error: VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE,
          details: { reason: VOICE_AGENT_SELECTION_UNAVAILABLE_ERROR_CODE, recoveryAction: 'open_settings' }, effectAttempted: false });
        return selected;
      },
      readRememberedModelSelection: (backendTarget, serverId) => readRememberedEngineSelection({
        enabled: readAccountSettingsSnapshot().rememberLastEngineSelectionsV1 !== false,
        selectionsByScope: storage.getState().authoringMemory.currentRememberedEngineSelectionsByScopeV1,
        serverId, backendTarget,
      })?.modelSelection ?? null,
      bindPreset: async (placement, context) => {
        const bound = await prepareUiManagedPresetAcquire({ account: accountContext,
          selection: { kind: 'preset', homeId: placement.homeId, id: placement.presetId,
            ...(placement.poolId ? { poolId: placement.poolId } : {}) },
          requestId: context.actionRequestId ?? randomUUID(), signal: context.signal,
          resolvePool: async input => {
            const result = await executor.execute('machines.pools.resolve', input, context);
            if (!result.ok) throw createActionExecuteFailureError(result);
            return result.result;
          },
        });
        if (bound.kind === 'refused') throw createActionExecuteFailureError({ ok: false, errorCode: bound.code, error: bound.code, effectAttempted: false });
        return { input: bound.input, ...(bound.controllerAccess ? { controllerAccess: bound.controllerAccess } : {}) };
      },
      readSetupConnectedServiceFacts: async (choices, target, executionTarget, context, overrides) => {
        const { readSessionStartConnectedServiceFactsInContext } = await import('./readSessionStartConnectedServiceFacts');
        return readSessionStartConnectedServiceFactsInContext(accountContext, choices, target, executionTarget, context, overrides);
      },
      resolveConnectedServices: async (intent, target, executionTarget, context) => {
        if (intent.kind === 'default') return undefined;
        const args = { agentId: resolveBundledAgentIdFromContributionIdentity(target.identity) ?? undefined,
          backendTargetKey: buildBackendTargetKeyV2(target), machineId: executionTarget.machineId,
          serverId: accountContext.serverId, signal: context.signal };
        const selection = await resolveSpawnConnectedServicesSelectionInContext(accountContext, args);
        if (!selection) throw createActionExecuteFailureError({ ok: false, errorCode: 'unknown_agent', error: 'unknown_agent', effectAttempted: false });
        return await resolveConnectedServicesLaunchAuthWithInventory({ intent, supportedServiceIds: selection.supportedServiceIds,
          listInventory: () => listSpawnConnectedServicesInContext(accountContext, args, selection) }) ?? undefined;
      },
    }) } : {}),
    sessionSpawnNewDirectoryApprovalPreflight: createUiSessionSpawnNewDirectoryApprovalPreflight(accountContext ?? null),
    ...(accountContext ? { sessionSpawnNewHome: (input, context) => executeAccountHomeCloudAction({
      account: accountContext, actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, input, requestId: context.actionRequestId ?? randomUUID(),
      context, signal: context.signal,
    }) } : {}),
    sessionSpawnNew: async (args, continuation) => {
      const {
        context,
        admittedInput,
        creationKey,
      } = args;
      if (!admittedInput) return { type: 'error' as const, code: 'invalid_input' as const, retryable: false as const };
      if (continuation) {
        if (!accountContext) return { type: 'error' as const, code: 'permission_denied' as const, retryable: false as const };
        // The person asked for this start themselves: the computer gets it as any other of theirs, without the template around it.
        const ordinaryContext = withoutHostReviewedParentV1(context ?? {});
        const result = await createUiPreparedSessionBirthV1(accountContext, args, continuation, {
          start: async input => {
            const spawn = await forwardSessionSpawnNew(projectSessionSpawnNewActionInputV2({ ...input, creationKey }), ordinaryContext);
            // The computer answers as soon as the Session exists; the template goes on once it runs.
            if (!('type' in spawn) || spawn.type !== 'pending' || !spawn.operation) return spawn;
            const settled = await joinPendingSessionSpawn({ spawn, operation: spawn.operation, executionTarget: input.executionTarget,
              execute: executor.execute, context: { ...ordinaryContext, actionRequestId: undefined } });
            return settled.ok ? settled.result : settled;
          },
          workflowAction: async request => {
            const workflowAction = readWorkflowAction();
            if (!workflowAction) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
            return workflowAction({ ...request, context: ordinaryContext, ...(args.signal ? { signal: args.signal } : {}) });
          },
        }).catch((error: unknown) => {
          if (!(error instanceof HappyError) || error.code !== SESSION_CONTENT_ROOT_UPGRADE_PENDING_CODE) throw error;
          return { type: 'error' as const, code: 'target_unavailable' as const, retryable: true, effectAttempted: false,
            failureCause: projectActionFailureCauseV1(error, 'session.create', { allowUnknownErrorCode: true }) };
        });
        if ('type' in result && result.type === 'error') await refreshMachineAgentsAfterLaunchRefusal({
          accountLifetime: accountContext.accountLifetime, machineId: admittedInput.executionTarget.machineId,
          target: admittedInput.agentTarget, failureCode: 'launchError' in result ? result.launchError?.code ?? result.code : result.code,
          signal: args.signal,
        });
        return result;
      }
      // The admitted input is the canonical (folderId) shape; the forwarder consumes the Action shape.
      return forwardSessionSpawnNew(projectSessionSpawnNewActionInputV2({ ...admittedInput, creationKey }), context ?? {});
    },

    get presentUserActionConfirmation() { return readConfirmationPresenter(); },

    admitOpenApprovalDecision: ({ artifactId, request }) => {
      if (!accountContext) return null;
      const executor = resolveApprovalExecutor(request);
      // Its daemon or the window that waits on it takes the answer only from an Account sign-in. Another one
      // is refused before it records consent, so the Ask stays open for the person.
      if (accountContext.credentialAuthorityKind !== 'account' && (executor.kind === 'daemon' || executor.kind === 'live_invocation')
        && !(request.actionId === 'plugins.install' && readPluginInstallApprovalPendingReview(request.preview))) {
        return { ok: false, errorCode: 'present_user_required', error: 'present_user_required', effectAttempted: false };
      }
      // This App holds the original waiter: the decision resolves it here, whichever Machine the Ask names.
      if (holdsLiveApprovalWaiter(artifactId)) return { kind: 'local' };
      if (executor.kind === 'app') return { kind: 'local' };
      // An unsigned blocking Ask that names no Machine is finished only by the window that waits on it (a signed one
      // is held by its daemon; a live terminal has its own route). Another window refuses before it records
      // consent, so the Ask stays open there.
      if (executor.kind === 'live_invocation' && !executor.daemonMachineId && request.approval?.flow === 'blocking'
        && !request.executionOriginV1.externalActionExecutionAuthorization && readLiveCliApprovalOriginScope(request) === null) {
        return { ...buildApprovalOriginFailure('live_invocation_unavailable'), effectAttempted: false };
      }
      return null;
    },

    approvalRequestOutcomePublication: async ({ artifactId, request, context }) => {
      const origin = request.executionOriginV1;
      const machineId = resolveApprovalResultPublicationMachineIdV1(origin);
      if (!machineId || !accountContext || accountContext.credentialAuthorityKind !== 'account'
        || context.externalActionCredential || context.rpcSessionAuthorization) return null;
      // Only finished requests arrive here, with their inputs already cleared. A signed one has no daemon
      // carrier for its answer, so the Session input owner delivers it.
      if (origin.externalActionExecutionAuthorization) return null;
      return withAccountLifetime(context.signal, async signal => {
        if (request.v === 1 && request.kind === 'plugin_target_action') {
          const machine = readCurrentOwnActionMachine(accountContext, machineId)
            ?? await readOriginalAccountActionMachine(accountContext, machineId, signal);
          // The signed decision has returned to the App. A shared computer has no Account material on the private replay RPC.
          if (machine?.access && machine.access.custodian.accountId !== accountContext.accountId) return null;
        }
        return replayApprovedApprovalRequestAtExactDaemon({
          artifactId,
          executionTarget: { serverId: accountContext.serverId, accountId: accountContext.accountId, machineId },
          ...(signal ? { signal } : {}),
        });
      });
    },

    approvalRequestApprovedReplay: async ({ artifactId, request, decision, triggerConsent, narrowedInput, context, requestId, signal, onReplayDispatched }) => {
      try {
      const requesterDecision = readApprovalRequesterDecisionV1(request, decision);
      if (requesterDecision) {
        const { subject, decision } = requesterDecision;
        const route = resolveApprovalReplayRoute(request);
        if (!accountContext || (context.surface !== 'ui' && context.surface !== 'voice') || context.authority !== 'present_user'
          || context.externalActionCredential || context.externalActionExecutionAuthorization || context.rpcSessionAuthorization
          || context.actionCaller && context.actionCaller.kind !== 'host'
          || subject.requesterAccountId !== accountContext.accountId) {
          return { ok: false, errorCode: 'present_user_required', error: 'present_user_required' };
        }
        if (!route || route.serverIdentityId !== accountContext.serverIdentityId) {
          return { ok: false, errorCode: 'approval_stale', error: 'approval_stale' };
        }
        accountContext.assertCurrent();
        onReplayDispatched?.();
        const result = await actionSessionRpc<unknown, { artifactId: string; sessionId: string; decision: 'approve' | 'reject' | 'cancel'; decisionSource?: 'voice' }>({
          serverId: accountContext.serverId, sessionId: subject.personaSessionRef.sessionId,
          method: RPC_METHODS.APPROVAL_REQUEST_DECIDE,
          // Private authenticated transport metadata, not caller-authored Action input.
          payload: { artifactId, sessionId: subject.personaSessionRef.sessionId, decision,
            ...(context.surface === 'voice' ? { decisionSource: 'voice' as const } : {}) }, timeoutMs: null,
          ...(signal ? { signal } : {}),
        });
        accountContext.assertResultCurrent(getActionSpec('approval.request.decide').sideEffectClass);
        const failure = ActionExecuteFailureSchema.safeParse(result);
        if (failure.success) return failure.data;
        const settled = getActionSpec('approval.request.decide').outputSchema?.safeParse(result);
        if (settled?.success) return { ok: true, result: settled.data };
        return { ok: false, errorCode: 'invalid_action_transport_output', error: 'invalid_action_transport_output' };
      }
      if (request.v !== 2) return null;
      const executor = resolveApprovalExecutor(request);
      const decidingOpenRequest = decision === 'approve' && request.status === 'open';
      if (decidingOpenRequest && executor.kind !== 'daemon'
        && !(executor.kind === 'live_invocation' && request.approval?.flow === 'blocking')) return null;
      if (executor.kind === 'unavailable') {
        return { ok: false, errorCode: 'approval_origin_unavailable', error: 'approval_origin_unavailable' };
      }
      if (executor.kind === 'live_invocation') {
        if (decision === 'reject' || decision === 'cancel') return null;
        if (holdsLiveApprovalWaiter(artifactId)
          && accountContext && (context.surface === 'ui' || context.surface === 'voice') && context.authority === 'present_user'
          && !context.externalActionCredential && !context.externalActionExecutionAuthorization
          && !context.rpcSessionAuthorization && (!context.actionCaller || context.actionCaller.kind === 'host')) return null;
        const liveCliReplay = await replayLiveCliApproval({ account: accountContext ?? null, artifactId, request,
          decision, context, requestId, signal, onReplayDispatched });
        if (liveCliReplay) return liveCliReplay;
        // The canonical destination names only an original daemon invocation;
        // an absent app closure cannot transfer its private lifetime to a Machine.
        if (!executor.daemonMachineId) {
          return { ok: false, errorCode: 'approval_origin_unavailable', error: 'approval_origin_unavailable' };
        }
      }
      if (executor.kind === 'app') {
        // Returning null resumes the single Protocol replay owner, including its
        // Artifact CAS and live-only result projection, on this captured app.
        if (request.v === 2 && request.executionOriginV1.externalActionExecutionAuthorization
          && (!accountContext || (context.surface !== 'ui' && context.surface !== 'voice') || context.authority !== 'present_user'
            || context.externalActionCredential || context.externalActionExecutionAuthorization
            || context.rpcSessionAuthorization || context.actionCaller && context.actionCaller.kind !== 'host')) {
          return { ok: false, errorCode: 'present_user_required', error: 'present_user_required' };
        }
        return null;
      }
      const replayRoute = resolveApprovalReplayRoute(request);
      const machineId = executor.kind === 'daemon' ? executor.machineId : executor.daemonMachineId;
      if (!replayRoute || !machineId) {
        return {
          ok: false,
          errorCode: 'approval_origin_unavailable',
          error: 'approval_origin_unavailable',
        };
      }
      if (request.actionId === 'plugins.install'
        && readPluginInstallApprovalPendingReview(request.preview)) {
        // The exact daemon retained and evaluated this install candidate. Replay
        // its approved Artifact there directly; issuing another decision Action
        // would create a second decision boundary and never settle the candidate.
        if (decidingOpenRequest) return null;
        onReplayDispatched?.();
        return await replayApprovedApprovalRequestAtExactDaemon({
          artifactId,
          executionTarget: { ...replayRoute, machineId },
          ...(signal === undefined ? {} : { signal }),
        });
      }
      if (accountContext && request.v === 2 && !context.externalActionCredential
        && !context.externalActionExecutionAuthorization && !context.rpcSessionAuthorization
        && (!context.actionCaller || context.actionCaller.kind === 'host')) {
        // Only the person can carry this decision to the origin daemon; nothing about the request changed.
        if (!requestId || (context.surface !== 'ui' && context.surface !== 'voice') || context.authority !== 'present_user') {
          return { ok: false, errorCode: 'present_user_required', error: 'present_user_required' };
        }
        const decideInput = { artifactId, decision: decision ?? 'approve',
          serverIdentityId: replayRoute.serverIdentityId, originServerId: replayRoute.originServerId,
          ...(triggerConsent ? { triggerConsent } : {}),
          ...(narrowedInput === undefined ? {} : { narrowedInput }) };
        const execution = await executeOriginalAccountMachineAction({ account: accountContext,
          actionId: 'approval.request.decide', requestId, machineId,
          onTransportIssued: () => onReplayDispatched?.(),
          input: decideInput,
          // Another person's Machine cannot open this Account's Ask; own Machines read it as before.
          foreignCustodyInput: carriedAskForeignCustodyInput(accountContext, artifactId, decideInput),
          ...(signal ? { signal } : {}) });
        accountContext.assertResultCurrent(getActionSpec('approval.request.decide').sideEffectClass);
        if (execution && !execution.ok && isActionOutcomeUnknownErrorCodeV1(execution.errorCode)) {
          const recorded = await observeSentApprovalDecision({ artifactId, lifetime: accountContext.accountLifetime, signal,
            readRequest: async () => {
              const current = await approvalArtifacts.read(artifactId);
              return current.kind === 'found' && 'actionId' in current.request ? current.request : null;
            } });
          if (recorded) return buildApprovalDecisionResult(recorded);
        }
        if (execution) return execution;
      }
      if (decidingOpenRequest) return null;
      if (decision === 'approve') {
        onReplayDispatched?.();
        const replay = ActionExecuteResultSchema.safeParse(await replayApprovalRequestAtExactDaemon({
          artifactId, decision, executionTarget: { ...replayRoute, machineId },
          ...(signal === undefined ? {} : { signal }),
        }));
        return replay.success ? replay.data
          : { ok: false, errorCode: 'invalid_action_transport_output', error: 'invalid_action_transport_output' };
      }
      onReplayDispatched?.();
      return await replayApprovedApprovalRequestAtExactDaemon({
        artifactId,
        executionTarget: { ...replayRoute, machineId },
        ...(signal === undefined ? {} : { signal }),
      });
      } catch (error) {
        if (readRpcRequestDisposition(error) === 'notSent') onReplayDispatched?.(false);
        throw error;
      }
    },

    machineRecipesRead: createUiMachineRecipesRead(accountContext),
    pathsListRecent: async ({ machineId, limit }) => await listRecentPathsForVoiceTool({ machineId, limit }),
    projectDefinitionAction: createUiProjectDefinitionAction(accountContext),
    projectAction: createUiProjectAction(accountContext),
    get projectsContextUpdate() { return readProjectsContextUpdate(); },
    projectsWorkspaceUpdate: async (input, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      return createUiProjectAccountRowsClient(accountContext).updateWorkspace({ ...input, signal: context?.signal }, context);
    },
    linkCreatedProjectSource: async ({ checkout, source }, context) => {
      if (!accountContext) return { status: 'unlinked', errorCode: 'not_authenticated' };
      const result = await createUiProjectAccountRowsClient(accountContext).recordWorkspaceSource(checkout,
        { sourceId: source.id, revision: source.revision }, context.signal, context);
      return result.ok ? { status: 'linked', workspaceId: result.workspaceId } : { status: 'unlinked', errorCode: result.errorCode };
    },
    projectsServicesPin: async (input, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const result = await createUiProjectAccountRowsClient(accountContext).setEnvironmentPinned({ ...input, signal: context?.signal }, context);
      return result.ok ? { ok: true, pinnedEnvironmentIds: [...result.pinnedEnvironmentIds] } : result;
    },
    projectsWorkspaceForget: async (input, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      return createUiProjectAccountRowsClient(accountContext).forgetWorkspace({ ...input, signal: context?.signal }, context);
    },
    projectsList: async (args, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      if (!canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_account_access_denied', error: 'project_account_access_denied' };
      if (accountContext && args.serverId !== undefined && args.serverId !== accountContext.serverId) {
        return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
      }
      const projectRows = createUiProjectAccountRowsClient(accountContext);
      const [rows, keywordLists] = await Promise.all([
        projectRows.read(context?.signal),
        args.includeKeywordListIds ? projectRows.readKeywordLists(context?.signal) : undefined,
      ]);
      return listProjectsForActions(args, rows, keywordLists);
    },
    projectsPagesList: createUiProjectPagesList(accountContext),
    projectWorkspaceRefs: async (args, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      if (!canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_account_access_denied', error: 'project_account_access_denied' };
      if (args.serverId !== undefined && !areServerProfileIdentifiersEquivalent(args.serverId, accountContext.serverId)) {
        return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
      }
      const rows = await createUiProjectAccountRowsClient(accountContext).read(context?.signal);
      if (rows.status !== 'ready') return { ok: false, errorCode: 'project_account_rows_unavailable', error: 'project_account_rows_unavailable' };
      const projected = projectProjectListV1({ serverId: accountContext.serverId, workspaceRefs: rows.workspaceRefs,
        organizations: rows.organizations, normalizeServerId: resolveServerProfileScopeIdForIdentifier, includeHidden: args.includeUsageProjects });
      return { workspaceRefs: projected.items.map(item => item.ref), ...(args.includeUsageProjects && {
        usageProjects: projectUsageOptionFacts([...projected.projectGroups, ...projected.hiddenProjectGroups], rows.organizations),
      }) };
    },
    inputHomeLabel: serverId => resolveHomeDisplayLabel(getServerProfileById(serverId), serverId),
    // The Check widget's choices: the Account's saved Checks named as its Checks list names them.
    savedHealthChecksList: async (args, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      if (!areServerProfileIdentifiersEquivalent(args.serverId, accountContext.serverId)) {
        return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
      }
      const { listSavedServiceCheckOptions } = await import('@/components/store/inventory/savedCheckOptions');
      const result = await listSavedServiceCheckOptions(args, context?.signal);
      accountContext.assertCurrent();
      return result;
    },
    projectsSetupSet: async ({ input, context, executeCanonicalAction }) => {
      if (!accountContext || !canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_account_access_denied' };
      const client = createUiProjectAccountRowsClient(accountContext);
      const workspace = await client.readWorkspaceRef(input.workspace, context.signal);
      const { projectWorkspaceRefV1 } = await import('@happier-dev/protocol/workspaces/workspaceRefResolutionV1');
      if (!workspace || projectWorkspaceRefV1(workspace).projectKey !== input.projectRef.projectKey) {
        return { ok: false, errorCode: 'project_workspace_association_mismatch' };
      }
      return setProjectSetupV1({ execute: executeCanonicalAction, mutateOrganization: client.mutateOrganization }, input, context);
    },
    projectsOrganizationUpdate: async (input, context) => {
      if (!accountContext || !canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_organization_access_denied' };
      const rows = createUiProjectAccountRowsClient(accountContext);
      return updateProjectOrganizationV1({
        normalizeServerId: resolveServerProfileScopeIdForIdentifier,
        accountScope: () => {
          try { accountContext.assertCurrent(); return { serverId: accountContext.serverId, accountId: accountContext.accountId }; }
          catch { return null; }
        }, mutateOrganization: rows.mutateOrganization, mutateSessionDefaults: rows.mutateSessionDefaults,
      }, input, context);
    },
    projectsVisibilitySet: async (input, context) => {
      if (!accountContext || !canUsePrivateProjectAccountAction(accountContext, context)) return { ok: false, errorCode: 'project_visibility_access_denied' };
      return setProjectVisibilityV1({
        normalizeServerId: resolveServerProfileScopeIdForIdentifier,
        accountScope: () => {
          try { accountContext.assertCurrent(); return { serverId: accountContext.serverId, accountId: accountContext.accountId }; }
          catch { return null; }
        }, mutateOrganization: createUiProjectAccountRowsClient(accountContext).mutateOrganization,
      }, input, context);
    },
    projectsOpen: async (input, context) => {
      accountContext?.assertCurrent();
      if (accountContext && !context.externalActionCredential && !context.externalActionExecutionAuthorization
        && !context.rpcSessionAuthorization && (!context.actionCaller || context.actionCaller.kind === 'host')) {
        if (!areServerProfileIdentifiersEquivalent(accountContext.serverId, input.serverId)
          || context.surface !== 'ui' || context.authority !== 'present_user'
          || !context.actionRequestId || !canUsePrivateProjectAccountAction(accountContext, context)) {
          return { kind: 'refused', code: 'admission_unavailable' };
        }
        const execution = await executeOriginalAccountMachineAction({ account: accountContext, actionId: 'projects.open',
          input: { ...input, serverId: accountContext.serverId }, machineId: input.machineId,
          requestId: context.actionRequestId, foreignTargetOnly: true, ...(context.signal ? { signal: context.signal } : {}) });
        accountContext.assertResultCurrent(getActionSpec('projects.open').sideEffectClass);
        if (execution) {
          if (!execution.ok) return execution;
          return await completeUiProjectOpenResult(accountContext, execution.result, { signal: context.signal, requestId: context.actionRequestId });
        }
      }
      try {
        const response = await actionMachineRpc({
          serverId: input.serverId,
          machineId: input.machineId,
          accountId: accountContext?.accountId,
          method: RPC_METHODS.PROJECTS_OPEN,
          payload: input,
          requestId: context.actionRequestId ?? undefined,
          signal: context.signal,
          operationTimeoutMs: null,
        });
        return await completeUiProjectOpenResult(accountContext, response, { signal: context.signal, requestId: context.actionRequestId ?? undefined });
      } catch (error) {
        if (readRpcRequestDisposition(error) === 'notSent') {
          const { readProjectOpenUnsentRefusalV1 } = await import('@happier-dev/protocol/projects/openProjectV1');
          return readProjectOpenUnsentRefusalV1(error);
        }
        throw error;
      }
    },
    ...(accountContext ? createProjectSourceActionDeps(accountContext, {
      listedRequirements: opts?.listedProjectSourceRequirements,
      prepareDeploymentRecipients: (input, context) => readProjectSourceRecipients()?.prepareDeploymentRecipients(input, context) ?? Promise.resolve(),
      prepareTelemetryCollectorGrant: (input, context, shares) =>
        readProjectSourceRecipients()?.prepareTelemetryCollectorGrant(input, context, shares) ?? Promise.resolve(undefined),
    }) : {}),
    ...(accountContext && homeDomainAction
      ? createUiProjectSessionDefaultsActionDeps(accountContext, homeDomainAction) : {}),
    get projectSourcesMoveToTeam() { return readProjectSourceTeamMove()?.projectSourcesMoveToTeam; },
    get deploymentAction() { return readDeploymentActionDeps?.()?.deploymentAction; },
    get deploymentReadArtifactHeaders() { return readDeploymentActionDeps?.()?.deploymentReadArtifactHeaders; },
    get deploymentTargetCheck() { return readDeploymentActionDeps?.()?.deploymentTargetCheck; },
    get deploymentBrokerCredential() { return readDeploymentActionDeps?.()?.deploymentBrokerCredential; },
    get deploymentSuggestionTargets() { return readDeploymentActionDeps?.()?.deploymentSuggestionTargets; },
    get deploymentSuggestionForges() { return readDeploymentActionDeps?.()?.deploymentSuggestionForges; },
    get resolveEnvironmentApprovalScope() { return readDeploymentActionDeps?.()?.resolveEnvironmentApprovalScope; },
    get prepareDeploymentEnvironmentCreate() { return readDeploymentActionDeps?.()?.prepareDeploymentEnvironmentCreate; },
    get deploymentPrepare() { return readDeploymentActionDeps?.()?.deploymentPrepare; },
    get deploymentTemplateInstantiate() { return readDeploymentActionDeps?.()?.deploymentTemplateInstantiate; },
    get prepareDeploymentTemplateInstantiation() { return readDeploymentActionDeps?.()?.prepareDeploymentTemplateInstantiation; },
    get deploymentMoveToRepository() { return readDeploymentActionDeps?.()?.deploymentMoveToRepository; },
    promptInvocationsList: async (args) => {
      if (!accountContext) return listPromptInvocationsForActions(args);
      const projection = await readPromptLibraryCatalogProjectionInContext(accountContext);
      const source = readPromptLibraryCatalogRecordV1({ ...projection, key: 'invocations' });
      return listPromptInvocationsForActions(args, { invocations: source.status === 'ready' ? source.record.value : null,
        ...(source.status === 'ready' ? { revision: source.revision } : {}),
        assertCurrent: accountContext.assertCurrent });
    },
    promptInvocationResolve: async (args) => {
      if (!accountContext) return resolvePromptInvocationForActions(args);
      const projection = await readPromptLibraryCatalogProjectionInContext(accountContext, args.signal);
      const source = readPromptLibraryCatalogRecordV1({ ...projection, key: 'invocations' });
      return withUiPromptLibraryArtifactReader((reader) => resolvePromptInvocationForActions(args, {
        invocations: source.status === 'ready' ? source.record.value : null,
        store: createUiPromptLibraryArtifactStore(accountContext.workflowArtifacts), readArtifact: reader.readArtifact,
        assertCurrent: accountContext.assertCurrent,
      }), { accountContext, signal: args.signal });
    },
    spawnProfilesList: async (args) => listSpawnProfilesForActions(args, accountContext
      ? readUiProfileCatalogSnapshot(await readProfileCatalogProjectionInContext(accountContext)) : undefined),
    machineDetail: async ({ machineId }, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const { projectMachineDetail } = await import('@happier-dev/protocol/actions/specs/machine/discovery');
      const [selected] = await readActionMachineRows(accountContext, [machineId], context.signal);
      if (!selected) return { ok: false, errorCode: 'machine_not_found', error: 'machine_not_found' };
      if (selected.availability?.kind === 'locked') return { ok: false, errorCode: 'machine_content_key_unavailable', error: 'machine_content_key_unavailable' };
      return projectMachineDetail(selected);
    },
    machinesList: async (args, context) => {
      accountContext?.assertCurrent();
      const placement = args.refresh === true && context?.surface === 'plugin'
        && context.actionCaller?.kind === 'plugin' && context.actionCaller.originSurface === 'ui';
      const result = await listMachinesForVoiceTool(placement ? { ...args, purpose: 'placement' } : args);
      accountContext?.assertCurrent();
      return result;
    },
    ...(accountContext ? { machineActivityList: async ({ serverId: _serverId, ...query }, context) => {
      accountContext.assertCurrent();
      const { readDeploymentActivityPage } = await import('@/components/projects/deployments/deploymentActivityRead');
      const { resolveServerScopedMachines } = await import('@/sync/domains/machines/resolveServerScopedMachines');
      const state = storage.getState();
      const { scope } = accountContext.accountLifetime;
      const machines = resolveServerScopedMachines({ serverId: scope.serverId, activeServerId: getActiveServerSnapshot().serverId,
        activeMachines: Object.values(state.machines), machineListByServerId: state.machineListByServerId,
        machineListStatusByServerId: state.machineListStatusByServerId });
      if (query.kind !== 'receipt' && !query.machineId && !machines) {
        return { ok: false, errorCode: 'machine_inventory_unavailable', error: 'machine_inventory_unavailable' };
      }
      return readDeploymentActivityPage(accountContext.accountLifetime, query, machines?.map(row => row.id) ?? [],
        { signal: context.signal });
    } } satisfies Pick<ActionExecutorDeps, 'machineActivityList'> : {}),
    ...createMachineConnectionActionDeps({ ...(accountContext ? { account: accountContext } : {}), runner: opts?.homeRuntimeRunner,
      homePairingDelivery: opts?.homePairingDelivery, homeAddressDelivery: opts?.homeAddressDelivery,
      homeCertificateDelivery: opts?.homeCertificateDelivery,
      personalHomeSshDraftSecrets: opts?.personalHomeSshDraftSecrets, afterClientActionResponse: opts?.afterClientActionResponse }),
    serversList: async ({ limit }) => await listServersForVoiceTool({ limit }),
    readAccountAcpCatalog,
    updateAccountAcpCatalogSettings: async (input) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      try {
        const receipt = await updateAcpCatalogInContext(accountContext, input);
        if (!receipt) return { ok: false, errorCode: 'acp_catalog_unavailable', error: 'acp_catalog_unavailable' };
        return { ok: true, ...receipt };
      } catch (error) {
        const code = error instanceof AcpCatalogOperationError ? error.code : 'acp_catalog_unavailable';
        return { ok: false, errorCode: code, error: code,
          ...(error instanceof AcpCatalogOperationError && (code === 'conflict' || code === 'settings-conflict')
            && error.cause !== undefined ? { details: error.cause } : {}) };
      }
    },
    reviewEnginesList: async ({ sessionId, machineId, includeDisabled, engineIds, scope, profileSelections,
      includeExecutionRunProfiles, requireNativeStartReadiness }, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', errorMessage: 'not_authenticated' };
      let targetMachineId = machineId;
      if (sessionId) {
        try {
          targetMachineId = readMachineControlTargetForSession({ ...accountContext.accountLifetime.scope, sessionId })?.machineId
            ?? (await readAccountSessionControlTarget(accountContext, sessionId, context?.signal)).target?.machineId;
        } catch (error) {
          if (error instanceof SessionSnapshotReadError) {
            // A Session the Home does not know, or this Account cannot open, is one typed cause for the person.
            const errorCode = error.errorCode === 'not_found' || error.errorCode === 'forbidden' ? 'session_not_found' : error.errorCode;
            return { ok: false, errorCode, errorMessage: errorCode };
          }
          throw error;
        }
      }
      const result = await listReviewEnginesForVoiceTool({ sessionId, machineId: targetMachineId ?? '', includeDisabled, engineIds,
        scope, profileSelections, includeExecutionRunProfiles, requireNativeStartReadiness, serverId: accountContext.serverId }, accountContext);
      accountContext.assertCurrent();
      return result;
    },
    reviewCommentAction: async ({ actionId, input, signal }) => {
      try {
        const opened = actionId === 'reviews.comments.list' ? opts?.openedReviewCommentListContent : undefined;
        const result = await withActionAccountRequestSignal(accountContext, signal, ownedSignal =>
          executeReviewCommentAction(opened)(actionId, input, ownedSignal ? { signal: ownedSignal } : undefined));
        if (accountContext) {
          accountContext.assertCurrent();
          // The HTTP transport has already opened and validated these exact response schemas.
          // Keep loaded review projections current without a second read or a disposition write.
          if (actionId === 'reviews.comments.list') {
            recordReviewCommentReads((result as ReviewCommentListResponseV1).items, accountContext.accountLifetime.scope);
          } else if (actionId === 'reviews.comments.get') {
            recordReviewCommentReads([(result as ReviewCommentGetResponseV1).comment], accountContext.accountLifetime.scope);
          }
        }
        return result;
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'review_comment_encryption_mode_mismatch') {
          return { ok: false, errorCode: error.code, error: error.code };
        }
        throw error;
      }
    },
    ...(accountContext ? createUiPluginCollectionSharingActionDeps(accountContext) : {}),
    pluginPermissionGrantAction: async ({ actionId, input, signal }) => signal
      ? await executePluginPermissionGrantAction(actionId, input, { signal })
      : await executePluginPermissionGrantAction(actionId, input),
    // Session access, discussions, Home governance and Teams require an exact
    // Account scope; focus can never supply it. A mounted surface supplies its
    // own port (it also owns the staleness lifetime). Without one, the ports
    // come from the captured exact Home/Account scope of this invocation, which
    // an approval replay has matched to its immutable origin before any effect
    // (`isApprovalExecutionOriginCurrent` above) — so Approval Detail, the Prompt
    // Card and the Inbox reach the same family owner as the originating surface.
    get sessionAccessAction() { return opts?.sessionAccessAction ?? readCapturedFamilyPorts?.()?.sessionAccessAction; },
    get machineWorkSummaryGet() { return opts?.machineWorkSummaryGet ?? readCapturedFamilyPorts?.()?.machineWorkSummaryGet; },
    get machineVitalsAction() { return opts?.machineVitalsAction ?? readCapturedFamilyPorts?.()?.machineVitalsAction; },
    get machineStorageAction() { return opts?.machineStorageAction ?? readCapturedFamilyPorts?.()?.machineStorageAction; },
    get machineGuardAction() { return opts?.machineGuardAction ?? readCapturedFamilyPorts?.()?.machineGuardAction; },
    get machineScheduledAction() { return opts?.machineScheduledAction ?? readCapturedFamilyPorts?.()?.machineScheduledAction; },
    get machineProcessesAction() { return opts?.machineProcessesAction ?? readCapturedFamilyPorts?.()?.machineProcessesAction; },
    get machineServiceAction() { return opts?.machineServiceAction ?? readCapturedFamilyPorts?.()?.machineServiceAction; },
    get machineServiceControl() { return opts?.machineServiceControl ?? readCapturedFamilyPorts?.()?.machineServiceControl; },
    get machineServiceLogsRead() { return opts?.machineServiceLogsRead ?? readCapturedFamilyPorts?.()?.machineServiceLogsRead; },
    get machineResourcesPolicyAction() { return opts?.machineResourcesPolicyAction ?? readCapturedFamilyPorts?.()?.machineResourcesPolicyAction; },
    get machineIsolationAction() { return opts?.machineIsolationAction ?? readCapturedFamilyPorts?.()?.machineIsolationAction; },
    get machineAdminAccessAction() { return opts?.machineAdminAccessAction ?? readCapturedFamilyPorts?.()?.machineAdminAccessAction; },
    get machineAgentIsolationAction() { return opts?.machineAgentIsolationAction ?? readCapturedFamilyPorts?.()?.machineAgentIsolationAction; },
    get machineReboot() { return opts?.machineReboot ?? readCapturedFamilyPorts?.()?.machineReboot; },
    get discussionAction() { return opts?.discussionAction ?? readCapturedFamilyPorts?.()?.discussionAction; },
    get machineRolesAction(): ActionExecutorDeps['machineRolesAction'] {
      if (opts?.machineRolesAction) return opts.machineRolesAction;
      const owner = readCapturedFamilyPorts?.()?.machineRolesAction;
      return owner && (args => args.context.invocationServices?.managedContinuation ? executeMachineOwnedAction(args) : owner(args));
    },
    get skillMachineActionExecute() { return readCapturedFamilyPorts?.()?.skillMachineActionExecute; },
    get machineAccessAction() { return readMachineAccessAction(); },
    ...(homeDomainAction ? { homeDomainAction } : {}),
    ...(accountContext ? { teamCredentialShareRecord: (_request: unknown, context: ActionExecutorContext) =>
      openTeamCredentialShareRecord(accountContext, context.signal),
    itemShareRecord: ({ itemKind }: Parameters<NonNullable<ActionExecutorDeps['itemShareRecord']>>[0], context: ActionExecutorContext) =>
      openItemShareRecord(accountContext, itemKind, context.signal),
    privateLabelOpen: createPrivateLabelActionOpener(accountContext),
      privateLabelPrepare } : {}),
    ...(accountContext && homeDomainAction ? {
      teamCredentialUsageExport: createUiTeamCredentialUsageExportAction(accountContext, homeDomainAction),
    } : {}),
    get personalSavedSecretActionExecute() { return readPersonalSavedSecretAction(); },
    get teamMembershipHistoryAction() { return opts?.teamMembershipHistoryAction ?? readCapturedFamilyPorts?.()?.teamMembershipHistoryAction; },
    ...(opts?.savedSecretRevealAction ? { savedSecretRevealAction: opts.savedSecretRevealAction } : {}),
    get savedSecretRepairAction() { return readCapturedFamilyPorts?.()?.savedSecretRepairAction; },
    get savedSecretReadAction() { return readCapturedFamilyPorts?.()?.savedSecretReadAction; },
    homeRuntimeTaskRpc: async ({ machineId, method, request, context }) => {
      if (!accountContext) throw Object.assign(new Error('not_authenticated'), { code: 'not_authenticated' });
      accountContext.assertCurrent();
      try {
        return await actionMachineRpc({ machineId, serverId: accountContext.serverId,
          accountId: accountContext.accountId,
          method: method === 'detect' ? RPC_METHODS.CAPABILITIES_DETECT : RPC_METHODS.CAPABILITIES_INVOKE,
          payload: request, operationTimeoutMs: null, preferScoped: true,
          ...(context.actionRequestId ? { requestId: context.actionRequestId } : {}),
          ...(context.signal ? { signal: context.signal } : {}),
        });
      } catch (error) {
        if (readRpcRequestDisposition(error) === 'notSent') return { ok: false, errorCode: 'request_not_sent', error: 'request_not_sent' };
        throw error;
      }
    },
    get homeRuntimeActionExecute() { return readHomeRuntimeActionExecute(); },
    ...(accountContext ? { readAccountErasureReview: createUiAccountErasureReviewReader(accountContext), accountLifecycleAction: (args: Parameters<NonNullable<ActionExecutorDeps['accountLifecycleAction']>>[0]) =>
      settleTypedAppFailure(() => createUiAccountLifecycleAction(accountContext, async path => {
        if (opts?.openRoute) await opts.openRoute(path);
        else {
          // Account departure replaces the app root before Auth removes credentials. In a browser the workspace owns
          // the address and would undo Expo's own move. A phone's Home sits outside its workspace tabs.
          const [{ router }, { captureMountedWorkspaceAction }] = await Promise.all([
            import('expo-router'), import('@/components/appShell/workspace/workspaceActionRuntime'),
          ]);
          const opened = await captureMountedWorkspaceAction()?.({ actionId: 'workspace.tabs.open', input: { href: path } });
          if (!opened || (!opened.ok && opened.errorCode === 'workspace_destination_unavailable')) router.replace(path as never);
          else if (!opened.ok) throw new Error(opened.errorCode);
        }
      })(args)) } : {}),
    // Also what a tool or terminal asked for: the approving App settles it, as it does its own.
    workspaceSyncConflictResolve: opts?.workspaceSyncConflictResolve ?? (async request =>
      await settleWorkspaceSyncConflict({ ...request, ...(accountContext ? { accountId: accountContext.accountId } : {}) })),
    ...(accountContext ? { managedMachineReferences: createUiManagedMachineReferenceReader(accountContext),
      machineRebootReferences: async ({ input, cursor, signal }) => {
        accountContext.assertCurrent();
        if (!areServerProfileIdentifiersEquivalent(accountContext.serverId, input.serverId)) throw new Error('server_target_mismatch');
        const page = await createUiMachineDeploymentReferenceReader(accountContext)({
          homeId: accountContext.serverIdentityId ?? input.serverId, machineId: input.machineId, ...(cursor ? { cursor } : {}),
        }, signal);
        accountContext.assertCurrent();
        return page;
      },
    } : {}),
    managedMachineAction: async (args) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      if (args.actionId === 'machines.provisioners.list') {
        const input = ManagedMachineActionInputSchemasV1[args.actionId].parse(args.input);
        if (!input.controller) {
          if (input.homeId !== accountContext.serverIdentityId) return { ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
          const { surface, authority, actionCaller } = args.context;
          return await executeUiManagedProvisionerList(accountContext, input, args.signal, { surface, authority, actionCaller });
        }
      }
      if (args.actionId !== 'machines.managed.list' && args.actionId !== 'machines.managed.get'
        && args.actionId !== 'machines.managed.setup.skip' && args.actionId !== 'machines.managed.birth.get') {
        try {
          const execution = await executeManagedMachineNativeAction({ account: accountContext, ...args,
            resolvePresetPool: input => executor.execute('machines.pools.resolve', input, args.context) });
          return execution.ok ? execution.result : execution;
        } catch (error) {
          if (error instanceof ManagedMachineActionError) return { ok: false, errorCode: error.code, error: error.code };
          throw error;
        }
      }
      const input = ManagedMachineActionInputSchemasV1[args.actionId].parse(args.input);
      if (!accountContext.serverIdentityId) return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
      if (input.homeId !== accountContext.serverIdentityId) return { ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      try {
        const client = createManagedMachineActionClient({ request: accountContext.request });
        // Admission, including any in-place Ask, is complete once the read is issued.
        args.context.onTransportIssued?.();
        const result = args.actionId === MANAGED_GET_ACTION_ID_V1 && opts?.managedMachineGetBatchMember
          ? await opts.managedMachineGetBatchMember(client)
          : await client.execute(args.actionId, input, { signal: args.signal });
        accountContext.assertCurrent();
        return result;
      } catch (error) {
        if (error instanceof ManagedMachineActionError) return { ok: false, errorCode: error.code, error: error.code };
        throw error;
      }
    },
    machineSetupPlan: async (args) => await deps.managedMachineAction!({ actionId: 'machines.setup.plan', ...args }),
    machineSetupApply: async (args) => await deps.managedMachineAction!({ actionId: 'machines.setup.apply', ...args }),
    machineSetupRemove: async (args) => await deps.managedMachineAction!({ actionId: 'machines.setup.remove', ...args }),
    machineSetupUpdatesApply: async (args) => await deps.managedMachineAction!({ actionId: 'machines.setup.updates.apply', ...args }),
    machineSetupUpdatesRollout: async (args) => await deps.managedMachineAction!({ actionId: 'machines.setup.updates.rollout', ...args }),
    machinePresetArchive: async (args) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      if (!accountContext.serverIdentityId) return { ok: false, errorCode: 'server_identity_unavailable', error: 'server_identity_unavailable' };
      accountContext.assertCurrent();
      return await executeUiMachinePresetArchive(args, accountContext);
    },
    machinePresetAction: async (args) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      // The local profile routes requests; only its stable Home identity qualifies recipes.
      if (!accountContext.serverIdentityId) return { ok: false, errorCode: 'server_identity_unavailable', error: `server_identity_unavailable:${args.actionId}` };
      if (args.input.homeId !== accountContext.serverIdentityId) {
        return { ok: false, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      }
      try {
        const client = createMachinePresetActionClient({ request: accountContext.request });
        const options = args.signal ? { signal: args.signal } : {};
        if ('capture' in args.input) {
          return await executeUiManagedMachinePresetCapture(args.input, args.context, accountContext, {
            readCaptureMachineSetup: async machineId => {
              const rows = await readActionMachineRows(accountContext, [machineId], args.signal);
              return readMachinePresetCaptureSetupV1(rows.find(machine => machine.id === machineId) ?? null);
            },
            create: body => client.execute('machines.presets.create', body, options),
          });
        }
        return await client.execute(args.actionId, args.input, options);
      } catch (error) {
        if (error instanceof MachinePresetActionError) {
          return { ok: false, errorCode: error.errorCode, error: error.message, details: { httpStatus: error.status } };
        }
        throw error;
      }
    },
    // Personal Machine Pools use the same captured Account/Home transport, feature decision,
    // enablement and approval lifetime as every other immediate scoped Action.
    machinePoolAction: async (args) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext.serverId });
      const settings = readAccountSettingsSnapshot();
      if (resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'machines.pools', settings, snapshot })?.state !== 'enabled') {
        return { ok: false, errorCode: 'machine_pools_unavailable', error: 'machine_pools_unavailable' };
      }
      try {
        const wire = await createMachinePoolActionClient({ request: accountContext.request }).execute(args.actionId, args.input, {
          serverId: accountContext.serverId, ...(args.signal ? { signal: args.signal } : {}),
        });
        const labels = createMachinePoolPrivateLabelClientForAccount(accountContext);
        const opened = await openMachinePoolActionOutputV1(wire, view => openMachinePoolPrivateViewV1({
          view, labels, ...(args.signal ? { signal: args.signal } : {}),
        }));
        accountContext.assertCurrent();
        return opened;
      } catch (error) {
        if (error instanceof MachinePoolActionError) {
          return { ok: false, errorCode: error.detail?.code ?? 'machine_pool_request_failed', error: error.message, details: error.detail };
        }
        throw error;
      }
    },
    ephemeralRunnerAction: createUiEphemeralRunnerAction(accountContext, readAccountSettingsSnapshot),
    pluginWebhookAction: async ({ actionId, input, signal, authorityCeiling }) => {
      if (!Object.hasOwn(PluginWebhookActionHttpPathsV1, actionId)) {
        return {
          ok: false,
          errorCode: 'unsupported_action',
          error: `unsupported_action:${actionId}`,
        } as const;
      }
      const publicEndpointActionId = actionId as PluginWebhookPresentUserActionIdV1;
      return await executePluginWebhookAction(publicEndpointActionId, input, { signal, authorityCeiling });
    },
    formatAgentReadinessDescription: formatMachineAgentExecutionState,
    agentsBackendsList: readAgentCatalogInventory,
    sessionWorkspaceReturn: async ({ actionId, input, context }) => {
      if (!accountContext) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      return await createUiAccountAction({ account: accountContext })({ actionId, input,
        context: { ...context, serverId: accountContext.serverId, runtimeAccountId: accountContext.accountId,
          externalActionTarget: { kind: 'machine', machineId: input.machineId } } });
    },
    workspaceFilesReplacePreview: async ({ machineId, ...request }, context) => {
      try {
        const response = await actionMachineRpc({ machineId, method: RPC_METHODS.DAEMON_WORKSPACE_FILES_REPLACE_PREVIEW,
          payload: request, serverId: context.serverId, accountId: accountContext?.accountId,
          operationTimeoutMs: null, ...(context.signal ? { signal: context.signal } : {}) });
        const parsed = DaemonWorkspaceFileReplacePreviewResponseSchema.safeParse(response);
        return parsed.success ? parsed.data : { ok: false, errorCode: 'workspace_file_replace_unavailable', error: 'invalid_response' };
      } catch (error) {
        if (context.signal?.aborted) throw error;
        const code = classifyWorkspaceFileRpcError(error);
        return { ok: false, errorCode: code === 'transport_failed' ? 'workspace_file_replace_unavailable' : code, error: code };
      }
    },
    workspaceFilesReplace: createUiWorkspaceFileReplaceAction(accountContext),
    languageIntelligenceQuery: ({ machineId, request }, context) => machineLanguageIntelligenceQuery(machineId, request, {
      serverId: context.serverId, accountId: accountContext?.accountId, signal: context.signal,
    }),
    languageIntelligenceApply: createUiLanguageIntelligenceApplyAction(accountContext),
    languageIntelligenceRestart: ({ machineId, request }, context) => machineLanguageIntelligenceRestart(machineId, request, {
      serverId: context.serverId, accountId: accountContext?.accountId, signal: context.signal,
    }),
    workspaceFilesSearch: async ({ machineId, ...request }, context) => {
      const result = await machineWorkspaceFileSearch(machineId, request, {
        serverId: context.serverId,
        accountId: accountContext?.accountId,
        signal: context.signal,
      });
      if (!result.ok && 'errorCode' in result) {
        return { ok: false, errorCode: result.errorCode === 'transport_failed' ? 'workspace_file_search_unavailable' : result.errorCode,
          error: result.errorCode };
      }
      return result;
    },
    workflowEventsList: async (args, context) => {
      const catalog = await loadDaemonMergedProjectionCacheEntry({ machineId: args.machineId,
        serverId: args.serverId, signal: context.signal, accountLifetime: accountContext?.accountLifetime, reuseFreshReady: true,
        sections: ['automationEligibleEvents'],
      });
      const unavailable = (cause: string) => ({ ok: false as const, errorCode: 'workflow_event_catalog_unavailable',
        error: `workflow_event_catalog_unavailable: ${cause}` });
      if (catalog === null) return unavailable('the Machine catalog read ended before it settled.');
      if (catalog.kind === 'unsupported') return unavailable('the Machine daemon does not serve a contribution projection.');
      if (catalog.kind === 'error') {
        if (catalog.reason === 'timeout') return { ok: false, errorCode: MACHINE_RPC_TIMEOUT_ERROR_CODE,
          error: 'The Machine catalog read timed out.' };
        return unavailable(`the Machine catalog read failed (${catalog.reason}).`);
      }
      if (catalog.inputs.automationEligibleEvents === undefined) {
        return unavailable('the Machine daemon does not report an automation Event catalog.');
      }
      return { machineId: args.machineId, events: projectAutomationEligibleEventsCatalogV1(catalog.inputs.automationEligibleEvents) };
    },
    machinePluginProjectionRead: async (args, context) => {
      if (!accountContext) return null;
      const projection = await loadDaemonMergedProjectionInputs({ machineId: args.machineId,
        serverId: args.serverId ?? accountContext.serverId, accountLifetime: accountContext.accountLifetime,
        signal: args.signal ?? context.signal, sections: ['agentsById', 'familiesById.providers'] });
      accountContext.assertCurrent();
      return projection?.pluginProjectionV2 ?? null;
    },
    machinesAgentsList: async (args, context) => {
      const catalog = args.draftDefinitions ? { definitions: args.draftDefinitions }
        : projectAcpCatalogForMachineInventory(await readAccountAcpCatalog({ signal: context.signal }));
      const includesConfiguredDefinitions = !args.agentId
        || agentRoutingIdAddressesContributionIdentityV1(args.agentId, CUSTOM_ACP_AGENT_CONTRIBUTION_IDENTITY_V1);
      const definitions = catalog.definitions?.filter(definition => includesConfiguredDefinitions
        && (!args.definitionId || definition.definitionId === args.definitionId)) ?? [];
      // Executable-only draft probes need no plugin roster and never carry env material.
      const roster = args.draftDefinitions ? { supported: true as const, projection: { agentsById: {} } }
        : await machineContributionRegistryProjectionDescribe(args.machineId, {
        serverId: args.serverId,
        selection: 'agents',
        signal: context.signal,
        accountLifetime: accountContext?.accountLifetime,
      });
      if (!roster.supported) {
        return { ok: false, errorCode: 'machine_agent_inventory_unavailable', error: 'machine_agent_inventory_unavailable' };
      }
      const agents = buildMachineAgentInventoryDescriptors({ pluginProjectionV2: roster.projection, definitions })
        .filter(({ agentId, definitionId }) => (!args.agentId
          || buildMachineAgentInventoryKey({ agentId: args.agentId, definitionId }) === buildMachineAgentInventoryKey({ agentId, definitionId }))
          && (!args.definitionId || args.definitionId === definitionId));
      const inventory = { ...catalog, definitions };
      if (agents.length === 0) return { items: [], ...('definitionCatalog' in inventory
        ? { definitionCatalog: inventory.definitionCatalog } : {}) };
      try {
        const response = await actionMachineRpc({
          machineId: args.machineId,
          serverId: args.serverId,
          method: RPC_METHODS.CAPABILITIES_DETECT,
          payload: buildMachineAgentsDetectRequest({ agents, ...inventory, refresh: args.refresh, sessionSource: args.sessionSource }),
          ...(context.signal ? { signal: context.signal } : {}),
        });
        accountContext?.assertCurrent();
        return projectMachineAgentsDetectResponse({ agents, ...inventory, response });
      } catch (error) {
        if (error instanceof MachineAgentInventoryUnavailableError) {
          return { ok: false, errorCode: error.code, error: error.message };
        }
        throw error;
      }
    },
    machineAgentSignInStart: async ({ machineId, serverId, signal, ...request }, context) => {
      // The present person's review of the prepared launch, when this invocation carries one.
      const { reviewNativeSignInLaunch } = context;
      if (request.method !== 'native' || !accountContext) {
        return await startAgentSignInRpc({ machineId, serverId, signal }, request, undefined, reviewNativeSignInLaunch);
      }
      const { executeAgentSignInLifecycle } = await import('@/agents/machineAgents/signIn/useAgentSignIn');
      return await executeAgentSignInLifecycle({ machineId, serverId: accountContext.serverId, agentId: request.agentId,
        definitionId: request.definitionId, lifetime: accountContext.accountLifetime, launchId: request.launchId, signal,
        ...(reviewNativeSignInLaunch ? { reviewNativeSignInLaunch } : {}) }, 'start');
    },
    machineAgentSignInStatus: async ({ machineId, serverId, signal, agentId, definitionId }) => {
      if (!accountContext) return await checkAgentSignInRpc({ machineId, serverId, signal }, agentId, definitionId);
      const { executeAgentSignInLifecycle } = await import('@/agents/machineAgents/signIn/useAgentSignIn');
      return await executeAgentSignInLifecycle({ machineId, serverId: accountContext.serverId, agentId,
        definitionId, lifetime: accountContext.accountLifetime, signal }, 'status');
    },
    machineAgentSignInCancel: async ({ machineId, signal, agentId, definitionId, terminalId }) => {
      if (!accountContext) return { ok: false, errorCode: 'sign_in_unavailable', error: 'An exact Home Account is required.' };
      const { executeAgentSignInLifecycle } = await import('@/agents/machineAgents/signIn/useAgentSignIn');
      return await executeAgentSignInLifecycle({ machineId, serverId: accountContext.serverId, agentId,
        definitionId, lifetime: accountContext.accountLifetime, signal }, 'cancel', terminalId);
    },
    machineAgentSignInRestart: async ({ machineId, signal, agentId, definitionId, terminalId, launchId }, context) => {
      if (!accountContext) return { ok: false, errorCode: 'sign_in_unavailable', error: 'An exact Home Account is required.' };
      const { reviewNativeSignInLaunch } = context;
      const { executeAgentSignInLifecycle } = await import('@/agents/machineAgents/signIn/useAgentSignIn');
      return await executeAgentSignInLifecycle({ machineId, serverId: accountContext.serverId, agentId,
        definitionId, lifetime: accountContext.accountLifetime, launchId, signal,
        ...(reviewNativeSignInLaunch ? { reviewNativeSignInLaunch } : {}) }, 'restart', terminalId);
    },
    machineAgentInstallStart: async ({ machineId, signal, context, ...request }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      throwIfAborted(signal);
      if (request.waitForTerminal) {
        if (!context) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
        const result = await executeMachineOwnedAction({ actionId: 'machines.agents.install', context,
          input: { machineId, agentId: request.agentId, intent: request.intent, consent: request.consent,
            ...(request.definitionId === undefined ? {} : { definitionId: request.definitionId }),
            ...(request.force === undefined ? {} : { force: request.force }), waitForTerminal: true } });
        return readActionFailureEnvelope(result) ?? DaemonAgentInstallStartResponseSchema.parse(result);
      }
      const scope = accountContext.accountLifetime.scope;
      const item = request.intent === 'update' && request.definitionId === undefined
        ? readCurrentMachineUpdateItem(scope, machineId, { kind: 'agent-cli', agentId: request.agentId }) : null;
      const options = { consent: request.consent, ...(request.force === undefined ? {} : { force: request.force }),
        ...(request.expectedDefinitionVersion === undefined ? {} : { expectedDefinitionVersion: request.expectedDefinitionVersion }) };
      const job = item?.action.kind === 'run' ? await startMachineAgentItemUpdate(item, scope, options)
        : await startAgentInstallJob({ ...scope, machineId, agentId: request.agentId,
            ...(request.definitionId === undefined ? {} : { definitionId: request.definitionId }) }, request.intent, options);
      return { ok: true, jobId: job.jobId };
    },
    machineAgentInstallRead: async ({ machineId, jobId, cursor, waitForTerminal, context }) => {
      if (!context) throw new Error('not_authenticated');
      const result = await executeMachineOwnedAction({ actionId: 'machines.agents.install.status', context,
        input: { machineId, jobId, cursor, ...(waitForTerminal === undefined ? {} : { waitForTerminal }) } });
      return readActionFailureEnvelope(result) ?? DaemonAgentInstallReadResponseSchema.parse(result);
    },
    machineAgentInstallList: async ({ machineId }, context) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      const { listAgentInstallJobsRpc } = await import('@/agents/machineAgents/installJobs/api');
      const result = await listAgentInstallJobsRpc({ ...accountContext.accountLifetime.scope, machineId, signal: context.signal });
      accountContext.assertCurrent();
      return result;
    },
    machineAgentInstallCancel: async ({ machineId, jobId, context }) => {
      if (!context) throw new Error('not_authenticated');
      const result = await executeMachineOwnedAction({ actionId: 'machines.agents.install.cancel', context, input: { machineId, jobId } });
      return readActionFailureEnvelope(result) ?? DaemonAgentInstallCancelResponseSchema.parse(result);
    },
    agentsModelsList: async (args, context) => {
      if (args.purpose === 'llm_task_runner') {
        // A background task's runner is the Machine's answer (its ready Agents); this host only forwards the read.
        if (!accountContext || !args.machineId || !args.task) return { items: [], source: 'unavailable' };
        const { executeLlmTaskRunnerResolutionOnMachine } = await import('./llmTaskRunnerResolution');
        return await executeLlmTaskRunnerResolutionOnMachine(accountContext, { machineId: args.machineId, task: args.task,
          choice: args.choice ?? null, ...(args.sessionAgentTargetKey ? { sessionAgentTargetKey: args.sessionAgentTargetKey } : {}),
          ...(args.signal ? { signal: args.signal } : {}) });
      }
      if (args.purpose === 'scm_diff_summary') {
        if (!accountContext || !args.machineId) return { items: [], source: 'unavailable' };
        const { readScmDiffSummaryModelCatalogForMachine } = await import('./scmDiffSummarySettingsCatalog');
        const catalog = await readScmDiffSummaryModelCatalogForMachine(accountContext, args.machineId, args.signal);
        return catalog ? { items: [], scmDiffSummaryCatalog: catalog } : { items: [], source: 'unavailable' };
      }
      if (args.probe?.runtimeDescriptorV1?.agent.source === 'cloud') {
        if (!accountContext || !context || !args.machineId) {
          return { ok: false, errorCode: 'requester_account_context_unavailable', error: 'requester_account_context_unavailable' };
        }
        const { serverId: _serverId, signal, ...input } = args;
        return await createUiAccountAction({ account: accountContext })({ actionId: 'agents.models.list', input,
          context: { ...context, serverId: accountContext.serverId, runtimeAccountId: accountContext.accountId,
            externalActionTarget: { kind: 'machine', machineId: args.machineId } }, signal });
      }
      if (args.probe) {
        const target = await resolveNativeInventoryProbeTarget(args);
        if (!target || !args.machineId) return { items: [], source: 'unavailable' };
        const result = await probeAgentModelsForActions({ ...args, machineId: args.machineId, probe: args.probe }, target);
        accountContext?.assertCurrent();
        if ('ok' in result && result.ok === false) return result;
        if (args.includeProviderProjection && args.backendTargetKey) {
          const { describeProviderModels } = await import('@/providers/actions/client');
          const projection = await describeProviderModels({ machineId: args.machineId, serverId: args.serverId ?? accountContext?.serverId ?? null,
            agentTargetKey: args.backendTargetKey, mode: 'picker' }).catch(() => null);
          accountContext?.assertCurrent();
          return { ...result, providerProjection: projection?.status === 'success'
            && projection.agentTargetKey === args.backendTargetKey ? projection : null };
        }
        return result;
      }
      const { agentId, machineId, serverId, limit, backendTargetKey, signal } = args;
      return await listAgentModelsForVoiceTool({ agentId, machineId, serverId, limit, backendTargetKey, signal });
    },
    agentsConfigOptionsList: async (args) => {
      const target = args.probe ? await resolveNativeInventoryProbeTarget(args) : undefined;
      if (args.probe && !target) return { items: [], source: 'unavailable' };
      const result = await listAgentConfigOptionsForActions(args, target ?? undefined);
      accountContext?.assertCurrent();
      return result;
    },
    agentsSessionModesList: async (args) => {
      const target = args.probe ? await resolveNativeInventoryProbeTarget(args) : undefined;
      if (args.probe && !target) return { items: [], source: 'unavailable' };
      const result = await listAgentSessionModesForActions(args, target ?? undefined);
      accountContext?.assertCurrent();
      return result;
    },
    spawnConnectedServicesList: async (args, context) => await listSpawnConnectedServicesForActions({ ...args, signal: context?.signal }),

    sessionContinuationInspect: async ({ input, context, serverId }) => {
      const machineId = accountContext
        ? (await readAccountSessionControlTarget(accountContext, input.sessionId, context.signal)).target?.machineId
        : undefined;
      if ('selections' in input) {
        return { status: 'batch', inspections: machineId
          ? await readSessionContinuationsOnMachine({ ...input, machineId, serverId: serverId ?? null, signal: context.signal })
          : input.selections.map(() => ({ status: 'indeterminate' as const })) };
      }
      if (!machineId) return { status: 'indeterminate' };
      return await readSessionContinuationOnMachine({ ...input, machineId, serverId: serverId ?? null, signal: context.signal });
    },
    sessionAgentTransition: async ({ request, context, serverId }) => {
      if (!accountContext) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      const machineId = (await readAccountSessionControlTarget(accountContext, request.sessionId, context.signal)).target?.machineId;
      if (!machineId) return { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
      if (context.externalActionTarget && (context.externalActionTarget.kind !== 'session'
          || context.externalActionTarget.sessionId !== request.sessionId)) {
        return { ok: false, errorCode: 'target_not_local', error: 'target_not_local' };
      }
      const { v: _version, ...input } = request;
      return await createUiAccountAction({ account: accountContext })({ actionId: 'session.agent.transition', input,
        context: { ...context, serverId: accountContext.serverId, runtimeAccountId: accountContext.accountId,
          externalActionTarget: { kind: 'machine', machineId } },
      });
    },
    sessionSendMessage: async (args) => {
      const targetFailure = opts?.admitSessionMessageTarget?.(args);
      if (targetFailure) return targetFailure;
      // Embedded Sessions retain their existing scoped input port. Every Home
      // authoring path uses the same delivery owner, including legacy direct Send.
      const homeDelivery = isEmbedWindowContext() ? undefined : deliverSessionMessage;
      if (opts?.sessionSendMessage) return opts.sessionSendMessage(args, homeDelivery);
      if (homeDelivery || opts?.sessionMessageComposerSubmission
        || args.modelSelection !== undefined || args.modelOverride !== undefined || args.providerConnectionId !== undefined
        || !supportsAccountPendingForSessionInput({
          ...args,
          // Embedded input already has an exact scoped port for native recipients.
          recipient: undefined,
          structuredInput: args.authoredInput && 'message' in args.authoredInput ? args.authoredInput.structuredInput : undefined,
          request: args.inputAdmission?.request,
        })) return deliverSessionMessage(args);
      return await withAccountLifetime(args.signal, signal => deliverSessionMessageToAccountPending({ ...args, signal }));
    },

    sessionAttentionSet: async ({ sessionIds, request, serverId }) => {
      return await settleTypedAppFailure(async () => accountContext
        ? await setSessionAttentionStandings({ ...createSessionOrganizationMutationScopeForAccount(accountContext), sessionIds, ...request })
        : await executeSessionAttentionSetAction({ sessionIds, request, serverId: serverId ?? null }));
    },

    sessionApprovalReviewerSet: async ({ sessionId, enabled, serverId }) => {
      await sync.patchSessionMetadataWithRetry(sessionId, (metadata) => writeSessionApprovalReviewerOverrideV1(metadata, enabled), {
        serverId: serverId ?? null,
        ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}),
      });
      return { updated: true };
    },

    sessionStateFieldSet: async (write) => {
      const { sessionId, fieldId, value, actionId, context, serverId } = write;
      const sid = String(sessionId ?? '').trim();
      if (!sid) {
        return { ok: false, errorCode: 'invalid_parameters', errorMessage: 'invalid_parameters' };
      }
      const updatedAt = Date.now();
      throwIfAborted(context.signal);
      if (fieldId === 'intent.voicePreference' && value !== null) {
        const builtIn = readBuiltInSessionVoiceDeclarationV1(value.providerContributionId);
        const entry = createDefaultVoiceProviderRegistry().get(value.providerContributionId);
        const declaration = builtIn ?? (entry?.kind === 'voice.conversation-provider.v1' ? entry.declaration : undefined);
        const providerConfig = builtIn ? Object.fromEntries((builtIn.settings?.fields ?? []).map(field => [field.id, field.default ?? null]))
          : entry?.providerSettings?.defaultConfig;
        if (!declaration || !providerConfig) return { ok: false, errorCode: 'override_unsupported', error: 'override_unsupported' };
        const admitted = admitDeclaredSessionVoicePreferenceV1({ providerContributionId: value.providerContributionId,
          declaration, providerConfig, preference: value });
        if (admitted.kind === 'unavailable') return { ok: false, errorCode: admitted.reason, error: admitted.reason };
      }
      if (fieldId === 'intent.context') {
        await withUiPromptLibraryArtifactReader(reader => admitSessionContextIntentV1(value, reader.readArtifactHeader), {
          serverId, signal: context.signal, accountContext,
        });
        throwIfAborted(context.signal);
      }
      if (fieldId === 'intent.approvalProfileId' && accountContext
        && readSessionElsewhere(accountContext.accountLifetime.scope, sid)
        && (context.authority !== 'present_user' || (context.actionCaller && context.actionCaller.kind !== 'host')
          || !await tellSessionApprovalProfileElsewhere(accountContext, sid, value, context.signal))) {
        throwIfAborted(context.signal);
        return { ok: false, errorCode: 'approval_context_unavailable',
          error: "Happier couldn't send this Approval Profile to the running Session. Try again when the computer is reachable.",
          effectAttempted: false };
      }
      const result = await writeUiSessionStateField({
        sessionId: sid, fieldId,
        value: fieldId === 'display.title' ? { title: String(value), updatedAt } : value,
        metadataReason: `ui-${actionId}`,
        expectedMetadataRevision: 'expectedMetadataRevision' in write ? write.expectedMetadataRevision : undefined,
        expectedValue: 'expectedValue' in write ? write.expectedValue : undefined,
        expectedFieldBasis: write.expectedFieldBasis,
        updateSessionMetadataWithRetry: async (targetSessionId, updater) => {
          throwIfAborted(context.signal);
          let committedRevision: number | undefined;
          await sync.patchSessionMetadataWithRetry(targetSessionId, (metadata, metadataRevision) => {
            throwIfAborted(context.signal);
            return updater(metadata, metadataRevision);
          }, { serverId: serverId ?? null,
            ...(fieldId === 'display.title' ? { mutationIntent: 'rename_session' as const } : {}),
            botPausedAt: fieldId === 'display.bot' ? write.botPausedAt : undefined,
            ...(accountContext ? { accountLifetime: accountContext.accountLifetime,
              ...(accountContext.prepareRequest ? { prepareRequest: accountContext.prepareRequest } : {}) } : {}),
            onMetadataCommitted: (revision) => { committedRevision = revision; },
            // Field conflict detection lives in the shared registered updater.
          });
          if (committedRevision === undefined) throw new Error('Session metadata acknowledgement is unavailable');
          return { version: committedRevision };
        },
      });
      if (!result.ok) return { ok: false, errorCode: result.reason, error: result.reason,
        ...('effectAttempted' in result && result.effectAttempted === false ? { effectAttempted: false } : {}) };
      return { ok: true, sessionId: sid, ...(fieldId === 'display.title' ? { title: value, updatedAt }
        : fieldId === 'display.statusReason' ? { reason: value }
        : fieldId === 'display.statusProgress' ? { progress: value === 'clear' ? null : value }
        : fieldId === 'display.bot' ? { bot: value, ...(write.botPausedAt !== undefined ? { pausedAt: write.botPausedAt } : {}) } : fieldId === 'display.botFace' ? { face: value }
        : fieldId === 'intent.memoryEnabled' ? { enabled: value }
        : fieldId === 'intent.voicePreference' ? { preference: value }
        : fieldId === 'intent.approvalProfileId' ? { approvalProfileId: value }
        : fieldId === 'intent.context' ? { updated: true } : { toolCalls: value }), version: result.version };
    },

    sessionPermissionRespond: async ({ sessionId, requestId, turnId, decision, nativeChoice, serverId, mode, reason, allowedTools, updatedPermissions, execPolicyAmendment, signal, context }) => {
      const reqId = String(requestId ?? '').trim();
      if (!reqId) {
        return { ok: false, errorCode: 'permission_request_not_found', errorMessage: 'permission_request_not_found', sessionId };
      }
      const request = buildSessionPermissionRespondRpcParamsV1({
        id: reqId, decision, ...(turnId ? { turnId } : {}),
        ...(nativeChoice === undefined ? {} : { nativeChoice }),
        ...(mode === undefined ? {} : { mode }),
        ...(reason === undefined ? {} : { reason }),
        ...(allowedTools === undefined ? {} : { allowedTools: [...allowedTools] }),
        ...(updatedPermissions === undefined ? {} : { updatedPermissions }),
        ...(execPolicyAmendment === undefined ? {} : { execPolicyAmendment }),
      });
      try {
        await withAccountLifetime(signal, ownedSignal => sessionRespondToPermission(sessionId, request, {
          serverId: serverId ?? undefined, signal: ownedSignal,
        }));
      } catch (error) {
        return projectSessionInteractionRpcFailure(error);
      }
      // Native selections settle from the host's validated stored response and its pushed state.
      if (request.nativeChoice) return { ok: true };
      // A received effect receipt stays true for its invoker after retirement;
      // only the local feedback belongs to the still-current Account.
      if (accountContext?.accountLifetime.isCurrent() === false) return { ok: true };
      // Feedback follows the applied response, including approved replay. A
      // deferred approval request must not look like a completed permission edit.
      if (serverId && !areServerProfileIdentifiersEquivalent(serverId, getActiveServerSnapshot().serverId)) return { ok: true };
      if (request.approved && request.mode === 'acceptEdits') storage.getState().updateSessionPermissionMode(sessionId, 'acceptEdits');
      if (request.decision === 'abort') {
        const session = storage.getState().sessions[sessionId];
        const metadata = session ? readSessionOwnerMetadataView(session) : null;
        const resolution = serverId ? await resolveServerCredentialAccountScope(serverId) : null;
        const behavior = resolveSessionPermissionBehavior({
          agentId: resolveAgentIdForPermissionUi({ metadata, flavor: metadata?.flavor, toolName: '' }), metadata,
          accountScope: resolution?.kind === 'bound' ? resolution.scope : serverId ? null : undefined,
        });
        if (accountContext?.accountLifetime.isCurrent() === false) return { ok: true };
        if (behavior?.footer?.forceReadOnlyAfterStop) storage.getState().updateSessionPermissionMode(sessionId, 'read-only');
      }
      return { ok: true };
    },
    sessionPermissionRemoteAction: async (args) => {
      const rejectUnavailable = (
        code: 'canceled' | 'mediationStateUnavailable' | 'ownerMachineUnavailable',
      ) => args.actionId === 'session.permission.remote.pending.list'
        || args.actionId === 'session.permission.remote.grants.list'
        ? { ok: false as const, errorCode: code, error: code }
        : { status: 'rejected' as const, code };
      if (args.signal?.aborted) {
        return rejectUnavailable('canceled');
      }
      try {
        const result = await actionSessionRpc({
          sessionId: args.input.sessionId,
          serverId: args.serverId,
          method: args.actionId,
          payload: args.input,
          signal: args.signal,
        });
        return args.signal?.aborted ? rejectUnavailable('canceled') : result;
      } catch (error) {
        if (args.signal?.aborted) {
          return rejectUnavailable('canceled');
        }
        throw error;
      }
    },
    sessionUserActionAnswer: async ({ sessionId, requestId, turnId, requestCreatedAt, answers, disposition, decision, reason, updatedPermissions, serverId, signal }) => {
      const reqId = String(requestId ?? '').trim();
      if (!reqId) {
        return { ok: false, errorCode: 'permission_request_not_found', errorMessage: 'permission_request_not_found', sessionId };
      }
      const normalizedAnswers = buildSessionUserActionAnswerMap(answers);
      const answerDetails = buildSessionUserActionAnswerDetails(answers);
      if (disposition !== 'pass_up' && !decision && Object.keys(normalizedAnswers).length === 0) {
        return { ok: false, errorCode: 'invalid_parameters', errorMessage: 'invalid_parameters', sessionId };
      }
      const approved = decision ? decision === 'approve' : true;
      try {
        return projectSessionInteractionRpcResult(await withAccountLifetime(signal, ownedSignal => sessionRespondToUserAction(sessionId, disposition === 'pass_up' ? {
          id: reqId, disposition,
          ...(typeof reason === 'string' && reason.trim().length > 0 ? { reason: reason.trim() } : {}),
        } : {
          id: reqId,
          ...(requestCreatedAt === undefined
            ? (approved ? { approved: true as const } : { approved: false as const })
            : { approved, requestCreatedAt }),
          ...(turnId ? { turnId } : {}),
          ...(Object.keys(normalizedAnswers).length > 0 ? { answers: normalizedAnswers } : {}),
          ...(Object.keys(answerDetails).length > 0 ? { answerDetails } : {}),
          ...(typeof reason === 'string' && reason.trim().length > 0 ? { reason: reason.trim() } : {}),
          ...(typeof updatedPermissions !== 'undefined' ? { updatedPermissions } : {}),
        }, { serverId: serverId ?? undefined, signal: ownedSignal,
        })));
      } catch (error) {
        return projectSessionInteractionRpcFailure(error);
      }
    },
    sessionModeSet: async ({ sessionId, modeId }) => {
      const session = (storage.getState() as any)?.sessions?.[sessionId] ?? null;
      const control = resolveSessionModeActionControl(session);
      const normalizedModeId = normalizeRequestedSessionModeId(control, modeId);
      if (!isRequestedSessionModeSupported(control, normalizedModeId)) {
        return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      }
      await publishAcpSessionModeOverrideToMetadata({
        sessionId,
        modeId: normalizedModeId,
        updatedAt: Date.now(),
        updateSessionMetadataWithRetry: sync.patchSessionMetadataWithRetry,
      });
      return { ok: true, sessionId, modeId: normalizedModeId };
    },
    sessionConfigOptionSet: async ({ machineId, serverId, ...request }, context) => {
      // Another person's computer can't write this Session's settings: the app keeps the choice, and the next message carries it.
      if (accountContext && request.configId !== SESSION_CONTEXT_USAGE_REFRESH_OPTION_ID
        && isMachineStartedByWaitingInput(resolveServerScopedMachine(storage.getState(), accountContext.serverId, machineId))) {
        const committed: { metadataVersion?: number } = {};
        await publishUiSessionStateFieldToMetadata({
          sessionId: request.sessionId, fieldId: 'intent.acpConfigOption', reason: 'ui-session-config-option',
          value: { v: 1, configId: request.configId, value: request.valueId, updatedAt: Date.now() },
          updateSessionMetadataWithRetry: (sessionId, updater) => sync.patchSessionMetadataWithRetry(sessionId, updater, {
            serverId, accountLifetime: accountContext.accountLifetime,
            onMetadataCommitted: revision => { committed.metadataVersion = revision; },
          }),
        });
        return { ...request, ...committed };
      }
      return await actionMachineRpc({
        machineId, serverId, method: RPC_METHODS.DAEMON_SESSION_CONFIG_OPTION_SET, payload: request,
        authorization: { kind: 'session.write', sessionId: request.sessionId }, signal: context.signal, onIssued: () => {},
      });
    },
    sessionConfigOptionChoices: async ({ machineId, serverId, sessionId }, context) => actionMachineRpc({
      machineId, serverId, method: RPC_METHODS.DAEMON_SESSION_CONFIG_OPTION_CHOICES, payload: { sessionId },
      authorization: { kind: 'session.read', sessionId }, signal: context.signal,
    }),
    get sessionCapabilities() { return readSessionCapabilities().sessionCapabilities; },
    get sessionCapabilitiesGet() { return readSessionCapabilities().sessionCapabilitiesGet; },
    get spawnCapabilitiesPreview() { return readSessionCapabilities().spawnCapabilitiesPreview; },
    get readPortableSpawnCapabilities() { return readSessionCapabilities().readPortableSpawnCapabilities; },
    sessionConnectedServicesAuthSet: setSessionConnectedServiceAuthBinding,
    sessionConnectedServicesAuthOptions: readSessionConnectedServiceAuthOptions,
    sessionModelUnarm: async ({ sessionId, serverId, context }) => {
      accountContext?.assertCurrent();
      const { unsavedIntent, ...transition } = SessionModelTransitionResultV1Schema.parse(await actionSessionRpc({
        sessionId, serverId, method: SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION,
        payload: { v: 1, unarm: true }, signal: context.signal,
      }));
      if (!transition.ok) return projectSessionModelTransitionFailure(transition);
      if (unsavedIntent) {
        if (!ownsSession(sessionId)) return modelNotSaved;
        await saveModelIntentAsRequester({ sessionId, serverId }, unsavedIntent.ref, unsavedIntent.updatedAt);
      }
      return transition;
    },
    ...(accountContext ? { modelFavoriteSet: (input, context) => accountContext.mutateRawSettings(
      raw => setModelFavoriteV1(raw, input), { signal: context.signal, observeOutcome: true }),
    } : {}),
    sessionModelSet: async (args) => {
      const { sessionId, modelId, providerConnectionId, modelSelection, connectedAccountBinding, serverId } = args;
      if (args.captureBefore || args.expected) accountContext?.assertCurrent();
      if ((modelSelection || args.teamCredentialModel) && (args.captureBefore || args.expected)) {
        return { ok: false, errorCode: 'unsupported', error: 'unsupported' };
      }
      const normalizedSessionId = String(sessionId ?? '').trim();
      const normalizedModelId = readNonBlankOpaqueIdentifier(modelId) ?? '';
      if (!normalizedSessionId || (!normalizedModelId && !modelSelection && args.teamCredentialModel === undefined)) {
        return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      }

      const session = storage.getState().sessions[normalizedSessionId] ?? null;
      if (!session) {
        return { ok: false, errorCode: 'session_not_found', error: 'session_not_found' };
      }
      const teamCredentialModel = args.teamCredentialModel ?? (
        modelSelection || Object.prototype.hasOwnProperty.call(args, 'providerConnectionId') ? null
          : resolveAmbientTeamCredentialModelForModelIntent(readSessionOwnerMetadataView(session), normalizedModelId)
      );
      if (teamCredentialModel) {
        if (args.captureBefore || args.expected) return { ok: false, errorCode: 'unsupported', error: 'unsupported' };
        accountContext?.assertCurrent();
        if (args.callerInputConstraints && !isModelRefGrantedV1(args.callerInputConstraints, 'automatic')) {
          return { ok: false, errorCode: 'model_not_granted', error: 'model_not_granted' };
        }
        const requested = teamCredentialModel;
        const target = resolveSessionActionDefaultTarget(resolveSessionActionDefaultBackend({ session }));
        if (!target || buildBackendTargetKeyV2(target) !== requested.agentTargetKey) {
          return { ok: false, errorCode: 'model_selection_agent_target_unknown', error: 'model_selection_agent_target_unknown' };
        }
        const observedActive = session.active === true;
        const selection = SessionModelSelectionV2Schema.parse({ v: 2, updatedAt: 0, ref: {
          source: 'team_resource', resourceId: requested.resourceId, teamId: requested.teamId,
          expectedResourceRevision: requested.expectedResourceRevision, deliveryMode: requested.deliveryMode,
          agentTargetKey: requested.agentTargetKey, modelId: requested.modelId,
          ...(requested.nativeDelivery ? { nativeDelivery: requested.nativeDelivery } : {}),
        } });
        const candidate = createModelIntentV2MetadataCasCandidate({ selection });
        const uncommitted = () => ({
          ok: false, errorCode: 'team_resource_active_transition_unsupported', error: 'team_resource_active_transition_unsupported',
          details: { status: 'team_resource_active_transition_unsupported', reason: 'session_activated_before_team_resource_commit' },
        });
        try {
          await sync.patchSessionMetadataWithRetry(normalizedSessionId, candidate.update, {
            serverId, ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}),
            ...(observedActive ? {} : { sessionExpectation: { kind: 'inactive_model_intent' } }),
            teamCredentialBinding: {
              operation: 'session.model.set',
              teamCredentialBindings: [{ v: 1, slot: { kind: 'provider_model' }, resourceId: requested.resourceId,
                expectedResourceRevision: requested.expectedResourceRevision, deliveryMode: requested.deliveryMode, teamId: requested.teamId,
                ...(requested.nativeDelivery ? { nativeDelivery: requested.nativeDelivery } : {}) }],
              ...(args.teamVisibilityGrantConsent ? { teamVisibilityGrantConsent: args.teamVisibilityGrantConsent } : {}),
            },
          });
          const state = candidate.readState();
          if (!state.accepted || state.updatedAt === null) return uncommitted();
          const isAmbientBrokeredNextPrompt = args.teamCredentialModel === undefined
            && requested.deliveryMode === 'brokered' && args.applyTiming === 'next_prompt';
          if (observedActive && !isAmbientBrokeredNextPrompt) {
            return { ok: false, errorCode: 'restart_required', error: 'restart_required', details: {
              status: 'restart_required', reason: 'team_resource_binding_changed', requestedTeamSelection: requested,
            } };
          }
          return { ok: true, status: 'intent_updated', sessionId: normalizedSessionId,
            selection: { ...selection, updatedAt: state.updatedAt }, updatedAt: state.updatedAt };
        } catch (error) {
          if (isInactiveModelIntentSessionActiveError(error)) return uncommitted();
          throw error;
        }
      }
      const hasExplicitProviderConnectionId = Object.prototype.hasOwnProperty.call(
        args,
        'providerConnectionId',
      );
      const resolveRequest = (candidateSession: typeof session) => {
        const backend = resolveSessionActionDefaultBackend({
          session: candidateSession,
        });
        const target = resolveSessionActionDefaultTarget(backend);
        if (!target) return null;
        const agentTargetKey = buildBackendTargetKeyV2(target);
        const ownerMetadata = readSessionOwnerMetadataView(candidateSession);
        const currentIntent = resolveModelSelectionIntentFromSessionMetadata(
          ownerMetadata,
          agentTargetKey,
        );
        let resolvedProviderConnectionId: string | null = null;
        const accountSelection = modelSelection ?? (hasExplicitProviderConnectionId ? null
          : resolveAmbientConnectedAccountModelForModelIntent(ownerMetadata, agentTargetKey, normalizedModelId));
        if (accountSelection) {
          if (accountSelection.agentTargetKey !== agentTargetKey) return null;
          if (args.captureBefore || args.expected) return { refusal: 'unsupported' } as const;
        } else if (hasExplicitProviderConnectionId) {
          resolvedProviderConnectionId = providerConnectionId ?? null;
        } else {
          const ambient = resolveAmbientProviderConnectionForModelIntent({
            metadata: ownerMetadata,
            agentTargetKey,
            sessionActive: candidateSession.active === true,
          });
          // Unreadable Session Provider state is not a native selection. Refuse
          // before the transition RPC or the inactive metadata CAS runs.
          if (ambient.status === 'unreadable') return { refusal: ambient.code } as const;
          resolvedProviderConnectionId = ambient.providerConnectionId;
        }
        const parsed = SessionModelTransitionRequestV1Schema.safeParse({
          v: 1,
          ...(args.applyTiming ? { applyTiming: args.applyTiming } : {}),
          ...(args.captureBefore !== undefined ? { captureBefore: args.captureBefore } : {}),
          ...(args.expected ? { expected: args.expected } : {}),
          ...(connectedAccountBinding ? { connectedAccountBinding } : {}),
          selection: accountSelection ?? {
            agentTargetKey,
            providerConnectionId: resolvedProviderConnectionId,
            modelId: normalizedModelId,
          },
        });
        return parsed.success && 'selection' in parsed.data
          ? {
            request: parsed.data,
            currentIntent,
            agentTargetKey,
          }
          : null;
      };
      const initialRequest = resolveRequest(session);
      if (initialRequest && 'refusal' in initialRequest) {
        return {
          ok: false,
          errorCode: initialRequest.refusal,
          error: initialRequest.refusal,
        };
      }
      if (!initialRequest) {
        return {
          ok: false,
          errorCode: 'model_selection_agent_target_unknown',
          error: 'model_selection_agent_target_unknown',
        };
      }
      if (args.callerInputConstraints && !isModelRefGrantedV1(args.callerInputConstraints, initialRequest.request.selection)) {
        return { ok: false, errorCode: 'model_not_granted', error: 'model_not_granted' };
      }
      const requestedSelection = projectSessionModelTransitionRequestedSelectionV1(initialRequest.request.selection);

      const invokeActiveOwner = async (
        request: Extract<SessionModelTransitionRequestV1, { selection: unknown }>,
      ) => {
        if (args.expected?.owner === 'inactive') {
          return { ok: false, errorCode: 'superseded', error: 'superseded' };
        }
        let transition: SessionModelTransitionResultV1;
        try {
          const result = await actionSessionRpc<
            SessionModelTransitionResultV1,
            SessionModelTransitionRequestV1
          >({
            sessionId: normalizedSessionId,
            serverId,
            method: SESSION_RPC_METHODS.SESSION_MODEL_TRANSITION,
            payload: request,
          });
          transition = SessionModelTransitionResultV1Schema.parse(result);
        } catch (error) {
          transition = SessionModelTransitionResultV1Schema.parse({
            ok: false,
            status: 'owner_unavailable',
            activeSelection: null,
            requestedSelection: projectSessionModelTransitionRequestedSelectionV1(request.selection),
            reason: projectPluginFailureText(error),
          });
        }
        const { unsavedIntent, ...settled } = transition;
        if (unsavedIntent && ownsSession(normalizedSessionId)) {
          await saveModelIntentAsRequester({ sessionId: normalizedSessionId, serverId }, request.selection, unsavedIntent.updatedAt);
        }
        if (!settled.ok) {
          return projectSessionModelTransitionFailure(settled);
        }
        if (unsavedIntent && !ownsSession(normalizedSessionId)) return modelNotSaved;
        return {
          ...settled,
          sessionId: normalizedSessionId,
          modelId: settled.activeSelection.modelId,
        };
      };

      return await runModelIntentAtAuthoritativeDisposition({
        observedActive: session.active === true,
        invokeObservedActiveOwner: async () =>
          await invokeActiveOwner(initialRequest.request),
        updateInactiveIntent: async () => {
          // Only its owner's accounts are saved in a Session.
          if (connectedAccountBinding && !ownsSession(normalizedSessionId)) return modelNotSaved;
          if (args.expected?.owner === 'active') {
            return { ok: false, errorCode: 'superseded', error: 'superseded' };
          }
          const ownerMetadata = readSessionOwnerMetadataView(session);
          const initialSelection = initialRequest.request.selection;
          if (leavesConversationWithProvider(resolveAgentIdFromSessionMetadata(ownerMetadata), {
            ranOnProvider: readSessionProviderBindingMetadataStateV1(ownerMetadata).kind !== 'absent',
            hasMessages: session.seq > 0,
            toOwnSignIn: !('source' in initialSelection) && initialSelection.providerConnectionId === null,
          })) {
            return projectSessionModelTransitionFailure({ ok: false, ...AGENT_CONVERSATION_STAYS_WITH_PROVIDER_REFUSAL,
              activeSelection: initialRequest.currentIntent?.selection ?? requestedSelection, requestedSelection });
          }
          const sealed = ownsSession(normalizedSessionId) ? readAccountSealedSessionStart({
            sessionId: normalizedSessionId, start: session[SESSION_OWNER_METADATA_PROJECTION],
          }) : null;
          const roster = sealed?.sentSecrets;
          const connectionId = readSessionModelRefProviderConnectionId(initialSelection);
          const provider = accountContext && roster && roster.machineId === sealed?.machineId && connectionId
            ? selectProviderConnectionForActionV1({ connectionId, machineId: roster.machineId,
              snapshot: await readProviderCatalogInContext(accountContext, args.context?.signal) }) : undefined;
          if (provider && !provider.ok) {
            return { ok: false, errorCode: provider.error.code, error: provider.error.code, details: provider.error };
          }
          const qualifiedSelection = 'source' in initialSelection ? { v: 2 as const, ref: initialSelection, updatedAt: 0 } : null;
          const candidate = qualifiedSelection ? createModelIntentV2MetadataCasCandidate({
            selection: qualifiedSelection, connectedAccountBinding })
            : createModelIntentMetadataCasCandidate({
            selection: requestedSelection,
            captureBefore: args.captureBefore,
            ...(accountContext ? { ownerScope: { serverId: accountContext.serverId, accountId: accountContext.accountId, sessionId: normalizedSessionId } } : {}),
            ...(args.expected ? { expected: args.expected } : {}),
          });
          await sync.patchSessionMetadataWithRetry(
            normalizedSessionId,
            candidate.update,
            {
              serverId:
                typeof serverId === 'string'
                && serverId.trim().length > 0
                  ? serverId.trim()
                  : null,
              sessionExpectation: { kind: 'inactive_model_intent' },
              ...(roster && roster.machineId === sealed?.machineId && (provider || !connectionId) ? {
                sentSecrets: current => candidate.readState().accepted && current?.machineId === roster.machineId
                  && current.installationId === roster.installationId
                  ? projectPickedSessionProviderSecretsV1(current, provider?.selectedProviderConnection) : undefined,
              } : {}),
              ...(accountContext ? { accountLifetime: accountContext.accountLifetime } : {}),
            },
          );
          const candidateState = candidate.readState();
          const refusal = 'refusal' in candidateState && candidateState.refusal === 'unsupported' ? 'unsupported' : 'superseded';
          if (
            !candidateState.accepted
            || candidateState.updatedAt === null
          ) {
            return {
              ok: false,
              errorCode: refusal,
              error: refusal,
              details: {
                status: 'superseded',
                activeSelection:
                  initialRequest.currentIntent?.selection ?? {
                    agentTargetKey: initialRequest.agentTargetKey,
                    providerConnectionId: null,
                    modelId: 'default',
                  },
                requestedSelection,
                reason: 'accepted_intent_was_superseded',
              },
            };
          }
          return {
            ok: true,
            status: 'intent_updated',
            sessionId: normalizedSessionId,
            modelId: initialRequest.request.selection.modelId,
            selection: qualifiedSelection ? { ...qualifiedSelection, updatedAt: candidateState.updatedAt } : requestedSelection,
            updatedAt: candidateState.updatedAt,
            ...('reversal' in candidateState && candidateState.reversal ? { reversal: candidateState.reversal } : {}),
          };
        },
        resolveAndInvokeActiveOwnerAfterConflict: async () => {
          const currentSession =
            storage.getState().sessions[normalizedSessionId] ?? null;
          if (!currentSession || currentSession.active !== true) {
            return {
              ok: false,
              errorCode: 'owner_unavailable',
              error: 'owner_unavailable',
              details: {
                status: 'owner_unavailable',
                activeSelection: null,
                requestedSelection,
                reason: 'session_model_transition_owner_unproven',
              },
            };
          }
          const currentRequest = resolveRequest(currentSession);
          if (currentRequest && 'refusal' in currentRequest) {
            return {
              ok: false,
              errorCode: currentRequest.refusal,
              error: currentRequest.refusal,
            };
          }
          if (!currentRequest) {
            return {
              ok: false,
              errorCode: 'owner_unavailable',
              error: 'owner_unavailable',
              details: {
                status: 'owner_unavailable',
                activeSelection: null,
                requestedSelection,
                reason:
                  'session_model_transition_owner_metadata_unavailable',
              },
            };
          }
          return await invokeActiveOwner(currentRequest.request);
        },
      });
    },
    sessionModesList: async ({ sessionId }) => {
      const session = (storage.getState() as any)?.sessions?.[sessionId] ?? null;
      return {
        items: serializeSessionModeActionOptions(resolveSessionModeActionControl(session)).map((option) => ({
          id: option.value,
          label: option.label,
          ...(typeof option.description === 'string' && option.description.trim().length > 0
            ? { description: option.description }
            : {}),
        })),
      };
    },

    sessionTargetPrimarySet: async ({ sessionId, serverId }) => await setPrimaryActionSessionId({ sessionId, serverId }),
    sessionTargetTrackedSet: async (targets) => await setTrackedSessionIds({
        ...('sessionAddresses' in targets ? { sessionAddresses: targets.sessionAddresses } : { sessionIds: targets.sessionIds }),
        serverId: targets.context.serverId,
        corpus: await acquireAdmittedSessionReferenceCorpusOptions(storage.getState(), { signal: targets.context.signal }) ?? undefined,
    }),
    sessionList: listSessionsForVoiceTool,
    sessionRead: createUiSessionRead(accountContext),
    mcpAppResourceRead: (args, context) => invokeMcpAppSessionRpc(SESSION_RPC_METHODS.SESSION_MCP_APP_RESOURCE_READ_V1, args, context.signal),
    mcpAppToolCall: (args, context) => invokeMcpAppSessionRpc(SESSION_RPC_METHODS.SESSION_MCP_APP_TOOL_CALL_V1, args, context.signal),
    spawnMcpServersPreview: async (input, context) => {
      const current = context?.defaultSessionId ? storage.getState().sessions[context.defaultSessionId] : undefined;
      const metadata = current && accountContext && areServerProfileIdentifiersEquivalent(current.serverId, accountContext.serverId)
        ? current.metadata : null;
      const machineId = input.machineId?.trim() || metadata?.machineId;
      const directory = readWorkspacePathSpellingV1(input.directory) ?? readWorkspacePathSpellingV1(metadata?.path);
      if (!machineId || !input.agentId) return { ok: false, items: [], preview: null };
      const { projectSpawnMcpServersPreviewInventory } = await import('@happier-dev/session-core/state');
      const result = await actionMachineRpc({
        machineId, serverId: accountContext?.serverId ?? context?.serverId, accountId: accountContext?.accountId,
        method: RPC_METHODS.DAEMON_MCP_SERVERS_PREVIEW, operationTimeoutMs: null, signal: context?.signal,
        payload: { machineId, agentId: input.agentId, ...(directory ? { directory } : {}),
          ...(input.selection !== undefined ? { selection: input.selection } : {}) },
      });
      return projectSpawnMcpServersPreviewInventory(result, input.limit);
    },
    sessionStatusGet: readUiSessionStatus.bind(undefined, accountContext),
    get sessionWaitIdle() { return readSessionWaitIdle(); },
    get sessionSkillCatalogList() { return readSessionCatalog().sessionSkillCatalogList; },
    get sessionVendorPluginCatalogList() { return readSessionCatalog().sessionVendorPluginCatalogList; },
    sessionWorkStateGet: ({ sessionId, serverId }) => actionSessionRpc({
      sessionId, serverId, method: SESSION_RPC_METHODS.SESSION_WORK_STATE_GET, payload: {},
    }, accountContext?.accountLifetime.scope),
    readSessionManager: async ({ address, signal }) => {
      if (!accountContext || !areServerProfileIdentifiersEquivalent(address.serverId, accountContext.serverId)) return { kind: 'unavailable' };
      try {
        const { readSessionSnapshotForAuthority } = await import('@/sync/runtime/orchestration/serverScopedRpc/readSessionSnapshotForAuthority');
        const { runWithServerRequestAuthorityForServerAccountScope } = await import('@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope');
        const { session } = await runWithServerRequestAuthorityForServerAccountScope({ scope: accountContext.accountLifetime.scope,
          activeRequest: accountContext.request }, authority => readSessionSnapshotForAuthority({ authority, sessionId: address.sessionId,
            isCurrent: accountContext.accountLifetime.isCurrent }));
        accountContext.assertCurrent();
        throwIfAborted(signal);
        const managerSessionId = readSessionManagerSessionIdV1(session);
        return { kind: 'manager', address: managerSessionId ? { serverId: accountContext.serverId, sessionId: managerSessionId } : null };
      } catch { return { kind: 'unavailable' }; }
    },
    sessionMessageReactionMutate: async ({ input, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const { reactToSessionMessageOnHome } = await import('@/sync/api/session/sessionMessageReactions');
      const outcome = await reactToSessionMessageOnHome({
        sessionId: input.sessionId, messageId: input.messageId, change: input.change, quote: input.quote,
        targetPosition: input.targetPosition,
        home: accountContext.accountLifetime.scope, signal,
      });
      return outcome.kind === 'failed' ? { ok: false, errorCode: outcome.errorCode, error: outcome.errorCode } : outcome;
    },
    sessionMessageReply: async ({ sessionId, requestLocalId, reply, reviewDecision, context, serverId, signal }) => {
      if (!accountContext || (serverId && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId))) {
        return { v: 1, ok: false, error: 'unavailable' };
      }
      accountContext.assertCurrent();
      if (reply) {
        const result = await actionSessionRpc({ sessionId, serverId: accountContext.serverId,
          method: SESSION_RPC_METHODS.SESSION_MESSAGE_REPLY, payload: { sessionId, requestLocalId, reply }, signal });
        accountContext.assertResultCurrent(getActionSpec('session.message.reply').sideEffectClass);
        return result;
      }
      // Review settles the captured original input without publishing an Agent answer.
      if (context.authority !== 'present_user') return { v: 1, ok: false, error: 'forbidden' };
      return executeSessionMessageReplyReview(accountContext, { sessionId, requestLocalId, reviewDecision, signal });
    },
    sessionExchangePrepare: async ({ sessionId, originInputLocalId, serverId, signal }) => {
      if (!accountContext || (serverId && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId))) return null;
      try { return (await readSessionExchangeStatus(accountContext, sessionId, originInputLocalId, signal)).observedRevision; }
      catch { return null; }
    },
    sessionExchangeControl: async ({ sessionId, originInputLocalId, request, serverId, signal }) => {
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      if (serverId && !areServerProfileIdentifiersEquivalent(serverId, accountContext.serverId)) {
        return { ok: false, errorCode: 'server_scope_mismatch', error: 'server_scope_mismatch' };
      }
      const response = await accountContext.request(`/v2/sessions/${encodeURIComponent(sessionId)}/exchanges/${encodeURIComponent(originInputLocalId)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), ...(signal ? { signal } : {}) });
      accountContext.assertCurrent();
      if (!response.ok) {
        const code = response.status === 409 ? 'exchange_revision_conflict' : response.status === 403 ? 'forbidden'
          : response.status === 404 ? 'not_found' : 'exchange_unavailable';
        return { ok: false, errorCode: code, error: code };
      }
      const parsed = AutonomousExchangeStatusV1Schema.safeParse(await response.json());
      accountContext.assertCurrent();
      return parsed.success ? parsed.data : { ok: false, errorCode: 'exchange_unavailable', error: 'exchange_unavailable' };
    },
    sessionActivityGet: async (params) => await getSessionActivityForVoiceTool(params),
    sessionEventsGet: async (_params, invocation) => {
      if (!accountContext) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      return await createUiAccountAction({ account: accountContext })(invocation);
    },
    sessionInputResultGet: async (input) => {
      if (!accountContext || (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, accountContext.serverId))) {
        return { ok: false, code: 'result_read_failed' };
      }
      assertExpectedActionAccount(accountContext, input.context);
      accountContext.assertCurrent();
      const result = await readSessionInputResultForAction(input, { serverId: accountContext.serverId, accountId: accountContext.accountId });
      accountContext.assertCurrent();
      return result;
    },
    sessionExport: async ({ input, context }) => {
      const loadedTranscriptSelection = opts?.loadedTranscriptSelection;
      if (!accountContext) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
      const { exportAccountTranscripts, exportSessionTranscript } = await import('@/sync/api/session/exportAccountTranscripts');
      const { saveFileStream } = await import('@/sync/runtime/files/saveFileBytes');
      const { signal } = context;
      const { format, sessionId, seqs, retrySessionIds } = input;
      const exportOptions = { scope: accountContext.accountLifetime.scope, format, signal, includeSubagents: input.includeSubagents !== false };
      const report = (phase: 'reading' | 'saving', current?: number) =>
        context.operationProgress?.update({ phase, ...(current === undefined ? {} : { current }) });
      const isCurrent = () => {
        accountContext.assertCurrent();
        throwIfAborted(signal);
        return true;
      };
      if (sessionId === undefined) {
        const day = new Date();
        const stamp = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
        const fileName = `happier-export-${stamp}${retrySessionIds ? `-${retrySessionIds.length}-sessions` : ''}.zip`;
        let archive: Awaited<ReturnType<typeof exportAccountTranscripts>> | undefined;
        let byteCount = 0;
        report('reading', 0);
        const status = await saveFileStream({
          fileName, mimeType: 'application/zip', UTI: 'public.zip-archive', action: 'save', isCurrent,
        }, async write => {
          archive = await exportAccountTranscripts({
            ...exportOptions,
            ...(retrySessionIds ? { retrySessionIds } : {}),
            onProgress: ({ done }) => report('reading', done),
            write: async bytes => { byteCount += bytes.byteLength; await write(bytes); },
          });
          // Every transcript is in the archive; what is left is the platform's download or share sheet.
          report('saving');
        });
        return { saved: status === 'saved', ...(status === 'saved' ? { fileName, byteCount } : {}), ...archive };
      }
      report('reading');
      const selection = loadedTranscriptSelection;
      const isLoadedSelection = selection?.sessionId === sessionId;
      isCurrent();
      const transcript: Awaited<ReturnType<typeof exportSessionTranscript>> = isLoadedSelection
        ? { text: (await import('@/sync/api/session/serializeTranscript')).serializeTranscript(
          selection.messages, format, { includeSubagents: input.includeSubagents !== false },
        ) }
        : await exportSessionTranscript({ ...exportOptions, sessionId, seqs });
      if (transcript === null) return { saved: false, skippedExternalCount: 1 };
      report('saving');
      const { saveSessionTranscriptFile } = await import('@/sync/api/session/saveSessionTranscriptFile');
      const saved = await saveSessionTranscriptFile({
        sessionId, selection: isLoadedSelection || seqs !== undefined, format, text: transcript.text, isCurrent,
      });
      if (!saved.saved) return saved;
      return {
        ...saved,
        ...(transcript.historicalToolFallbackUsed ? { historicalToolFallbackUsed: true } : {}),
        ...(transcript.selectedToolContextIncomplete ? { selectedToolContextIncomplete: true } : {}),
      };
    },
    sessionTranscriptGet: async (input) => {
      // Natural Voice references acquire their exact Home at the target resolver,
      // after the outer executor's Account capture. Borrow that resolved Home's
      // canonical lifetime here; focus and attempt-local state confer no authority.
      let captured: LazyActionAccountContext | undefined;
      try {
        if (!accountContext && input.serverId) captured = await captureLazyActionAccountContext(input.serverId, input.signal);
        const account = accountContext ?? captured;
        if (!account) return { ok: false, errorCode: 'admission_unavailable', errorMessage: 'admission_unavailable' };
        assertExpectedActionAccount(account, input.context);
        account.assertCurrent();
        const scope = { serverId: account.serverId, accountId: account.accountId };
        const result = input.context.surface === 'voice'
          ? await getSessionTranscriptForVoiceTool(input, scope)
          : await readSessionTranscriptForAction(input, scope);
        account.assertCurrent();
        return result;
      } catch (error) {
        if (isActionAccountScopeChangedError(error)) return { ok: false, errorCode: 'action_account_scope_changed', errorMessage: 'action_account_scope_changed' };
        if (error instanceof ActionAdmissionHomeUnreachableError) return { ok: false, errorCode: 'server_unreachable', errorMessage: 'server_unreachable' };
        throw error;
      } finally {
        captured?.dispose();
      }
    },
    sessionRecentMessagesGet: async ({ sessionId, serverId, limit, cursor, includeUser, includeAssistant, maxCharsPerMessage }) =>
      await getSessionRecentMessagesForVoiceTool({ sessionId, serverId, limit, cursor, includeUser, includeAssistant, maxCharsPerMessage }),

    resetGlobalVoiceAgent: async () => {
      await resetVoiceAgentPersistenceState({
        stop: async () => await voiceSessionManager.stop(VOICE_AGENT_GLOBAL_SESSION_ID),
      });
    },
    teleportVoiceAgentToSessionRoot: async ({ sessionId }) => await teleportVoiceAgentToSessionRoot({ sessionId }),

    searchConversations: async ({ input: { retryUnreachableMachines, ...input }, context }) => {
      if (!accountContext) throw new Error('Exact Account context is unavailable');
      accountContext.assertCurrent();
      const snapshot = await getServerFeaturesSnapshot({ serverId: accountContext.serverId });
      const settings = readAccountSettingsSnapshot();
      const { resolveConversationSearchProviders } = await import('@/sync/domains/memory/useMemorySearchProvider');
      const providers = resolveConversationSearchProviders({
        homeSearchEnabled: resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'search', settings, snapshot })?.state === 'enabled',
        homeCapability: snapshot.status === 'ready' ? snapshot.features.capabilities.homeSearch : undefined,
        daemonEnabled: resolveRuntimeFeatureDecisionFromSnapshot({ featureId: 'memory.search', settings, snapshot })?.state === 'enabled',
      });
      const { searchConversationsForAccount } = await import('@/sync/ops/searchConversations');
      return await searchConversationsForAccount({ ...input, providers, retryUnreachableMachines,
        accountLifetime: accountContext.accountLifetime, signal: context.signal });
    },

    daemonMemorySettingsSet: async ({ machineId, request, signal }) => {
      if (!accountContext) throw new HappyError('not_authenticated', false, { code: 'not_authenticated' });
      const { serverId, accountId } = accountContext;
      return await actionMachineRpc({
        machineId, serverId, accountId, preferScoped: true,
        method: RPC_METHODS.DAEMON_MEMORY_SETTINGS_SET, payload: request, signal,
      });
    },

    daemonMemorySearch: async ({ machineId, query, serverId, signal }) => {
      const accountLifetime = captureActiveServerAccountScopeLifetime();
      if (!accountLifetime) {
        return { v: 1, ok: false, errorCode: 'memory_invalid_query', error: 'Account scope is unavailable.' };
      }
      const exactServerId = String(serverId ?? accountLifetime.scope.serverId).trim();
      if (!exactServerId || !areServerProfileIdentifiersEquivalent(exactServerId, accountLifetime.scope.serverId)) {
        return { v: 1, ok: false, errorCode: 'memory_invalid_query', error: 'Exact Account scope is unavailable.' };
      }
      const authority = await captureMemorySearchSessionReadAuthority({
        serverId: exactServerId,
        accountId: accountLifetime.scope.accountId,
      });
      try {
        const result = await searchDaemonMemory({
          ...query,
          machineId,
          serverId: exactServerId,
          accountId: accountLifetime.scope.accountId,
          ...(signal ? { signal } : {}),
        });
        if (!result.ok) return result;
        return await authorizeMemorySearchResult({
          result,
          serverId: exactServerId,
          accountId: accountLifetime.scope.accountId,
          authority,
          accountLifetime,
          concurrencyLimit: readMemorySearchSessionHydrationConcurrencyLimit(),
          ...(signal ? { signal } : {}),
        });
      } finally {
        await authority.release();
      }
    },

    daemonMemoryGetWindow: async ({ machineId, serverId, signal, ...request }) => {
      const accountLifetime = accountContext?.accountLifetime ?? captureActiveServerAccountScopeLifetime();
      const exactServerId = String(serverId ?? accountLifetime?.scope.serverId ?? '').trim();
      if (
        !accountLifetime
        || !exactServerId
        || !areServerProfileIdentifiersEquivalent(exactServerId, accountLifetime.scope.serverId)
      ) {
        throw Object.assign(new Error('Exact Account scope is unavailable.'), { code: 'not_authenticated' as const });
      }
      if (request.source !== undefined) {
        if (!accountLifetime.isCurrent()) throw Object.assign(new Error('Exact Account scope is unavailable.'), { code: 'not_authenticated' as const });
        const result = await actionMachineRpc<MemoryWindowV1, MemoryWindowRequestV1>({ machineId, serverId: exactServerId,
          accountId: accountLifetime.scope.accountId, preferScoped: true,
          method: RPC_METHODS.DAEMON_MEMORY_GET_WINDOW, payload: { ...request, v: 1 }, ...(signal ? { signal } : {}),
        });
        if (!accountLifetime.isCurrent()) throw Object.assign(new Error('Exact Account scope is unavailable.'), { code: 'not_authenticated' as const });
        return result;
      }
      const { sessionId, seqFrom, seqTo } = request;
      const authority = await captureMemorySearchSessionReadAuthority({
        serverId: exactServerId,
        accountId: accountLifetime.scope.accountId,
      });
      try {
        const authorized = await authorizeMemorySessionRange({
          target: {
            sessionKey: `${accountLifetime.scope.accountId}:${exactServerId}:${sessionId}`,
            serverId: exactServerId,
            accountId: accountLifetime.scope.accountId,
            sessionId,
          },
          seqFrom,
          seqTo,
          authority,
          accountLifetime,
          readSessionForServerScope: readMemorySearchSessionForServerScope,
          ...(signal ? { signal } : {}),
        });
        if (!authorized) {
          throw Object.assign(new Error('Memory window is outside the current Session projection.'), {
            code: 'not_authenticated' as const,
          });
        }
        return await actionMachineRpc<MemoryWindowV1, MemoryWindowRequestV1>({
          machineId,
          serverId: exactServerId,
          accountId: accountLifetime.scope.accountId,
          preferScoped: true,
          method: RPC_METHODS.DAEMON_MEMORY_GET_WINDOW,
          payload: { v: 1, sessionId, seqFrom, seqTo },
          ...(signal ? { signal } : {}),
        });
      } finally {
        await authority.release();
      }
    },

    daemonMemoryEnsureUpToDate: async ({ machineId, sessionId, serverId }) =>
      await actionMachineRpc({
        machineId,
        serverId,
        method: RPC_METHODS.DAEMON_MEMORY_ENSURE_UP_TO_DATE,
        payload: sessionId ? { sessionId } : {},
      }),

    daemonMemoryClearIndex: async ({ machineId, signal }) => {
      if (!accountContext) throw new Error('Exact Account context is unavailable');
      accountContext.assertCurrent();
      await clearDaemonMemoryIndex({
        machineId,
        serverId: accountContext.serverId,
        accountId: accountContext.accountId,
        ...(signal ? { signal } : {}),
      });
      return { ok: true };
    },

    approvalsList: accountContext ? args => listApprovalArtifactsV1({ ...args,
      readPage: options => accountContext.workflowArtifacts.list(options),
      read: async artifactId => {
        const artifact = await accountContext.fetchArtifact(artifactId, { prepareRecipientKeys: false });
        return artifact?.header ? { header: artifact.rawHeader ?? artifact.header, body: artifact.body, updatedAt: artifact.updatedAt } : null;
      },
    }) : undefined,

    approvalsCreate: async ({ request, prepareNewRequest }) => {
      const scope = accountContext?.accountLifetime.scope ?? getActiveServerAccountScope();
      if (!scope) throw new Error('approval_origin_unavailable');
      const context = accountContext ?? await captureLazyActionAccountContext(scope.serverId);
      const created = await createApprovalArtifact({ request, accountId: scope.accountId, prepareNewRequest,
        read: artifactId => context.readArtifact(artifactId, { fresh: true, ownerOnly: true }),
        create: async (artifactId, header, body, idScope) => (await context.createArtifactDocument({ artifactId, header, body, idScope })).artifact,
      });
      approvalCoordinator.notifyApprovalUpdated(created);
      return created;
    },

    approvalsGet: approvalArtifacts.get,

    approvalsUpdate: updateApprovalArtifact,

    targetActionApprovalReplay: createUiTargetActionApprovalReplay({
      account: accountContext ?? null,
      hasLocalInvocation: holdsLiveApprovalWaiter,
      read: async (artifactId, initialRead) => {
        const parsed = TargetActionApprovalRequestV1Schema.safeParse(initialRead
          ? initialRead.request : await deps.approvalsGet?.({ artifactId, serverId: null }));
        return parsed.success ? parsed.data : null;
      },
      update: updateApprovalArtifact,
    }),

    approvalsResolveBlockingDecision: async ({ artifactId, request, decision, decisionAuthority }) =>
      await approvalCoordinator.resolveBlockingDecision({ artifactId, request, decision, decisionAuthority }),

    observeDeferredActionResult: accountContext ? async args => {
      const { waitForDeferredActionResult } = await import('@/components/approvals/observeActionApprovalContinuation');
      return waitForDeferredActionResult({ ...args, lifetime: accountContext.accountLifetime,
        fetchArtifact: (artifactId, signal) => accountContext.fetchArtifact(artifactId, { signal, prepareRecipientKeys: false }) });
    } : undefined,

    approvalsWaitForDecision: async ({ artifactId, request, serverId, signal }) => {
      const accountLifetime = accountContext?.accountLifetime ?? captureActiveServerAccountScopeLifetime();
      const scopeChanged = () => Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' as const });
      if (!accountLifetime || (serverId && !areServerProfileIdentifiersEquivalent(serverId, accountLifetime.scope.serverId))) {
        throw scopeChanged();
      }
      const assertCurrent = () => {
        if (!accountLifetime.isCurrent()) throw scopeChanged();
      };
      assertCurrent();
      const humanDecisionRequired = request.v === 2 && request.status === 'open'
        && request.automaticChecks?.humanApprovalRequired !== false;
      notifyBlockingApprovalPending({ artifactId, request, signal }, accountLifetime.scope, humanDecisionRequired);
      const decision = await approvalCoordinator.waitForDecision({
        artifactId,
        request,
        serverId,
        signal,
        subscribeChanges: (onChange, onError) => {
          const unsubscribe = subscribeHomeAccountChange((change) => {
            if (!areServerProfileIdentifiersEquivalent(change.serverId, accountLifetime.scope.serverId)
              || (change.entityIds !== undefined && !change.entityIds.includes(artifactId))) return;
            if (!accountLifetime.isCurrent()) onError(scopeChanged());
            else onChange();
          }, { reconnect: 'refresh' });
          const retirement = accountLifetime.onRetire(() => onError(scopeChanged()));
          return { dispose: () => { unsubscribe(); retirement.dispose(); } };
        },
        readRequest: async () => {
          assertCurrent();
          // A wake invalidates the durable Artifact, not the optimistic approval cache.
          const full = await (accountContext ? accountContext.fetchArtifact(artifactId, { prepareRecipientKeys: false })
            : sync.fetchArtifactWithBody(artifactId, { prepareRecipientKeys: false }));
          assertCurrent();
          if (!full?.header || typeof full.body !== 'string') return null;
          const parsed = approvalArtifactBodyMatchesHeaderV1(full.header, full.body);
          return parsed?.family === 'built_in' ? parsed.request : null;
        },
      });
      return { ...decision, request: StoredApprovalRequestSchema.parse(decision.request) };
    },

    approvalsNotifyBlockingPending: accountContext && opts?.onBlockingApprovalPending ? args => {
      const { accountLifetime } = accountContext;
      if (accountLifetime.isCurrent()) notifyBlockingApprovalPending(args, accountLifetime.scope, true);
    } : undefined,

    promptDocGet: async (args) => withPromptLibraryStore((store) => readPromptDocInLibrary({ store, ...args }), args.signal),
    promptDocCreate: async ({ signal, ...request }) => withPromptLibraryStore((store) => createPromptDocInLibrary({ store, request: resolvePromptDocCreateActionInputV1(request), signal }), signal),
    promptDocFavoriteSet: async ({ signal, ...request }) => withPromptLibraryStore((store) => setPromptDocFavorite({ store, request, signal }), signal),
    promptsLibraryList: async ({ signal, ...request }) => withPromptLibraryStore((store) => listPromptLibrary({ store, request, signal }), signal),
    promptDocUpdate: async ({ signal, ...request }, context) => withPromptLibraryStore((store) => updatePromptDocInLibrary({ store, request, signal,
      savedBy: artifactSavedByFromActionContextV1(context) }), signal),

    skillsRead: async ({ signal, ...request }, context) => {
      if (!request.sessionId && 'skillId' in request && accountContext && isPluginSkillIdV1(request.skillId)) {
        return readUiPluginSkillV1(accountContext, request, { ...context, signal });
      }
      if (!request.sessionId) return withPromptLibraryStore(async store => {
        const usage = deps.skillRules ? await readSkillUsageCatalogV1(deps.skillRules, signal) : null;
        const result = await readSkillInLibrary({ store, request, usage: usage?.row, signal });
        if (!('skillId' in result) || !deps.skillRules) return result;
        return { ...result, rules: await readSkillRulesForItemV1(deps.skillRules, result.skillId, signal) };
      }, signal);
      if (!accountContext) return { ok: false, errorCode: 'not_authenticated', error: 'not_authenticated' };
      accountContext.assertCurrent();
      const result = await actionSessionRpc<unknown, SkillReadInputV1>({
        serverId: accountContext.serverId, sessionId: request.sessionId, method: 'skills.read', payload: request,
        timeoutMs: null, ...(signal ? { signal } : {}),
      });
      accountContext.assertCurrent();
      if (result && typeof result === 'object' && 'ok' in result && result.ok === false) return result;
      return SkillReadResultV1Schema.parse(result);
    },
    promptBundleUpdate: async ({ signal, ...request }) => withPromptLibraryStore(
      store => updatePromptBundleInLibrary({ store, request, signal }), signal),

    promptRegistryInstall: async ({ machineId, sourceId, itemId, serverId, signal }, context) => {
      if (accountContext && promptLibraryStore?.organization) {
        const registry = await createUiRegistryHostV1(accountContext, promptLibraryStore.organization, context);
        const source = await registry.readRegistrySource(sourceId);
        if ('token' in source && source.token) {
          const result = await registry.executeOnMachine(machineId, 'prompt_registry.install', {
            machineId, sourceId, itemId,
          });
          const receipt = result.ok ? result.result : result.details;
          if (receipt && typeof receipt === 'object' && 'artifactId' in receipt && typeof receipt.artifactId === 'string') {
            await refreshUiSkillActionAcknowledgements(accountContext, [receipt.artifactId]);
          } else if (receipt && typeof receipt === 'object' && 'skillIds' in receipt && Array.isArray(receipt.skillIds)
            && receipt.skillIds.every((id): id is string => typeof id === 'string')) {
            await refreshUiSkillActionAcknowledgements(accountContext, receipt.skillIds);
          }
          return result.ok ? result.result : result;
        }
      }
      return withPromptLibraryStore(async store => {
        if (!accountContext || !store.organization) throw new Error('registry_sources_unavailable');
        const registry = await createUiRegistryHostV1(accountContext, store.organization, context);
        return installPromptRegistryItemInLibrary({
          request: { sourceId, itemId }, signal,
          fetchItem: async ({ sourceId, itemId }) => REGISTRY_ACTION_OUTPUT_SCHEMAS_V1['registries.items.read'].parse(
            await registry.execute('registries.items.read', { kind: 'skill', sourceId, itemId })).item,
          installLibrary: pointer => {
            if (!deps.skillActionExecute) throw new Error('skills_install_unavailable');
            return deps.skillActionExecute({ actionId: 'skills.install', input: { source: { kind: 'registry', ...pointer } }, context });
          },
        });
      }, signal);
    },

    ...(opts?.resolveServerIdForSessionId ? { resolveServerIdForSessionId: opts.resolveServerIdForSessionId } : {}),

    get skillActionExecute() { return readSkillAction(); },
    planActions: createPlanActionDeps(accountContext),
    get actionAutomations() {
      return accountContext
        ? (actionAutomations ??= createUiActionAutomationPortV1(accountContext,
          !opts?.workflowAction && readOwnedWorkflowAction
            ? deferUiWorkflowActionAutomationChecks(() => readOwnedWorkflowAction().actionAutomationChecks) : undefined))
        : undefined;
    },
    resolveServerProfileScopeId: resolveServerProfileScopeIdForIdentifier,
    get projectWorkerAction() {
      return opts?.projectWorkerAction ?? (accountContext
        ? (projectWorkerAction ??= createUiProjectWorkerActionV1(accountContext)) : undefined);
    },
  };

  const readSkillAction = deferActionPort(() => {
    if (!accountContext || !promptLibraryStore || !deps.skillRules || !deps.sessionCapabilities) return undefined;
    const sessionCapabilities = deps.sessionCapabilities;
    return createUiSkillActionExecuteV1(accountContext, promptLibraryStore, deps.skillRules,
      async (sessionId, skillId, signal) => {
        accountContext.assertCurrent(); throwIfAborted(signal);
        const result = await setSessionCapabilityV1({ port: sessionCapabilities, request: { sessionId, kind: 'skill', id: skillId, state: 'on' },
          context: { surface: 'ui', serverId: accountContext.serverId, signal } });
        return result;
      }, async (machineId, path, signal) => {
        accountContext.assertCurrent(); throwIfAborted(signal);
        const source = opts?.foundSkillSource;
        if (source && (source.target.machineId !== machineId || !source.isCurrent())) {
          throw Object.assign(new Error('machine_target_mismatch'), { code: 'machine_target_mismatch' });
        }
        const result = await readFoundSkillBundle(machineId, path, {
          serverId: source?.target.serverIdentityId ?? accountContext.serverId, signal,
        });
        accountContext.assertCurrent(); throwIfAborted(signal);
        if (source && !source.isCurrent()) throw Object.assign(new Error('machine_target_mismatch'), { code: 'machine_target_mismatch' });
        return result;
      });
  });

  const buildWidgetActionDeps = () => {
    const companion = accountContext ? createWidgetCompanionActionDepsV1(accountContext) : undefined;
    const area = createWidgetAreaActionDepsV1(accountContext, opts?.resolveWidgetAreaPresets, opts?.widgetAreaIsCurrent);
    // Widget options can invoke another Action. Keep all scoped ports visible
    // without forcing unrelated accessors when composing Widget-specific ports.
    const surfaces: ActionExecutorDeps = Object.setPrototypeOf({
      ...area,
      widgetSurfaceActions: { ...companion?.widgetSurfaceActions, ...area.widgetSurfaceActions },
    }, deps);
    const definitions: ActionExecutorDeps = Object.setPrototypeOf(createWidgetDefinitionActionDepsV1(accountContext, surfaces), surfaces);
    const catalog: ActionExecutorDeps = Object.setPrototypeOf(createWidgetCatalogActionDepsV1(accountContext, definitions), definitions);
    const inputs = Object.setPrototypeOf(createWidgetInputActionDepsV1(accountContext, catalog), catalog);
    return Object.setPrototypeOf({ ...inputs, ...createWidgetRefreshActionDepsV1(accountContext, inputs) }, catalog);
  };
  let widgetActionDeps: ReturnType<typeof buildWidgetActionDeps> | undefined;
  const readWidgetActionDeps = () => widgetActionDeps ??= buildWidgetActionDeps();
  let actionAutomations: ActionExecutorDeps['actionAutomations'];
  let projectWorkerAction: ActionExecutorDeps['projectWorkerAction'];
  const executionDeps: ActionExecutorDeps = Object.setPrototypeOf({
    get widgetSurfaceActions() { return readWidgetActionDeps().widgetSurfaceActions; },
    get widgetAreaLayouts() { return readWidgetActionDeps().widgetAreaLayouts; },
    get widgetAreaLayoutSelect() { return readWidgetActionDeps().widgetAreaLayoutSelect; },
    get widgetDefinitionArtifacts() { return readWidgetActionDeps().widgetDefinitionArtifacts; },
    get widgetLayoutFragmentArtifacts() { return readWidgetActionDeps().widgetLayoutFragmentArtifacts; },
    get readSessionWidgetDefinitionSource() { return readWidgetActionDeps().readSessionWidgetDefinitionSource; },
    get describeWidgetDefinitionPlacements() { return readWidgetActionDeps().describeWidgetDefinitionPlacements; },
    get widgetAccountScope() { return readWidgetActionDeps().widgetAccountScope; },
    get widgetCatalog() { return readWidgetActionDeps().widgetCatalog; },
    get widgetInputs() { return readWidgetActionDeps().widgetInputs; },
    get widgetConnectedAccountOptions() { return readWidgetActionDeps().widgetConnectedAccountOptions; },
    get widgetRefresh() { return readWidgetActionDeps().widgetRefresh; },
  } satisfies ActionExecutorDeps, deps);
  const executor = createActionExecutor(executionDeps, {
    ...(opts?.artifactView ? { artifactGetAudience: 'addressed' } : {}),
    environmentListProjection: 'metadata',
    requireExplicitApprovalRequestId: true,
    ...(opts?.defaultUiConfirmationActionId ? { defaultUiConfirmationActionId: opts.defaultUiConfirmationActionId } : {}),
  });

  // Surface attribution is owned by the host that constructs the executor, mirroring
  // `apps/cli/src/session/actions/createCliActionExecutor.ts` (`?? 'cli'`). This factory is the
  // app client's entrypoint, so an unattributed caller is a `ui` caller — a `voice` or `plugin`
  // caller stamps its own surface and still wins. Without this the surface reaches the catalog
  // gate nullish, which now fails closed (INV-1 / DEC-2).
  const resolveContext = (context: Parameters<typeof executor.execute>[2], input: unknown,
    actionId?: ActionId): ActionExecutorContext & AdmittedAccountActionRequester => {
    const voiceInvocation = opts?.admittedVoiceBinding?.readInvocation?.();
    const surface = opts?.admittedVoiceBinding?.readInvocation ? voiceInvocation?.surface ?? 'voice' : context?.surface ?? 'ui';
    const installedAuth = getCurrentAuth();
    const credential = accountContext?.credentialAuthorityKind ?? installedAuth?.credentialAuthorityKind ?? 'none';
    const localUiInteraction = !accountContext && credential === 'none'
      && installedAuth?.credentialAuthorityKind === 'none' && installedAuth.isAuthenticated === false
      && surface === 'ui' && context?.actionCaller?.kind === 'host'
      && !context.externalActionCredential && !context.externalActionExecutionAuthorization && !context.rpcSessionAuthorization
      && !context.signal?.aborted && storage.getState().settingsScope === null && isSettingsOwnerCurrent()
      && (actionId === 'links.openExternal' || isBuiltInLocalSettingMutation(actionId, input));
    const settings = readAccountSettingsSnapshot();
    const voiceCanApproveRequests = surface === 'voice' && credential === 'account'
      && (!context?.actionCaller || context.actionCaller.kind === 'host')
      && !context?.externalActionCredential && !context?.externalActionExecutionAuthorization
      && !context?.rpcSessionAuthorization
      && settings.voice.canApproveRequests === true;
    const credentialAuthority = resolveInvocationAuthority({ credential, surface, localUiInteraction,
      actionId, voiceCanApproveRequests });
    // A fresh Voice Action can use the Run's signed authority only within the
    // Account's current Voice preference. Prepared Actions retain their decision.
    const authority = opts?.admittedVoiceBinding?.readInvocation
      ? credential === 'account'
        ? mayVoiceApproveBySpokenConsent(credentialAuthority === 'present_user' && context?.authority !== 'account_automation',
            voiceInvocation?.authority)
          ? 'present_user' : 'account_automation'
        : credentialAuthority
      : opts?.admittedClientActionId
      ? context?.authority ?? 'account_automation'
      : credentialAuthority === 'present_user' ? context?.authority ?? credentialAuthority : credentialAuthority;
    const actionCaller = voiceInvocation?.caller ?? context?.actionCaller ?? (credential === 'account' && (surface === 'ui' || surface === 'voice' || surface === 'rpc') && !context?.externalActionCredential
      && !context?.externalActionExecutionAuthorization && !context?.rpcSessionAuthorization ? { kind: 'host' as const } : undefined);
    // Ordinary UI callers do not author approval provenance. Retain stronger
    // invocation identities, otherwise bind one attempt at this host before
    // execute/prepare reaches the strict approval-origin owner.
    const creationKey = typeof input === 'object' && input !== null && 'creationKey' in input
      && typeof input.creationKey === 'string' ? input.creationKey.trim() : undefined;
    const resolved: UiActionExecutorContext & AdmittedAccountActionRequester = {
      ...(context ?? {}),
      actionsSettings: resolveActionsSettingsV1FromState({ settings }),
      surface,
      authority,
      ...(actionCaller ? { actionCaller } : {}),
      ...(captured ? {
        managedMachineCreationEnabled: captured.settings.managedMachineCreationEnabled,
        paidAutomaticWorkV1: captured.settings.paidAutomaticWorkV1,
      } : {}),
      ...((surface === 'ui' || surface === 'voice' || surface === 'plugin' || surface === 'agent') && (credential === 'account' || credential === 'terminal')
        ? { actionRequestId: context?.actionRequestId ?? (creationKey || randomUUID()) }
        : {}),
    };
    if (accountContext && !resolved[admittedAccountActionRequester] && !resolved.approvedActionReplay
      && !resolved.actionRequestAttributionV1 && isPresentUserHostInvocation(resolved)) {
      return { ...resolved, [admittedAccountActionRequester]: accountContext.accountLifetime.scope };
    }
    return resolved;
  };

  // A confirmed re-execution after a receiving executor's refusal re-sends the same exact input, bound (at each
  // path's existing binding site) to the review that executor carried back. It is a new invocation unless the
  // Action's review binds a proof to the reviewed request, which the confirm must then replay.
  const confirmationRequest = (actionId: ActionId, context: UiActionExecutorContext): UiActionExecutorContext => {
    return keepsReviewedRequestOnConfirmV1(actionId) ? context : reissueConfirmedActionRequest(context);
  };
  /** The daemon holds a prepared plugin change until its review is answered; a "no" answers it too. */
  const declinePluginInstallReview = async (input: unknown, context: ActionExecutorContext, preview: unknown): Promise<void> => {
    const pendingChangeId = readPluginInstallApprovalPendingReview(preview)?.pendingChangeId;
    if (!pendingChangeId) return;
    const machineId = readRecord(input).machineId;
    try {
      // The person's answer outlives the surface that asked, so it does not travel on that surface's signal.
      await executeMachineAction('plugins.change.decline', { pendingChangeId, ...(typeof machineId === 'string' ? { machineId } : {}) },
        { ...context, signal: undefined, actionRequestId: randomUUID() });
    } catch {
      // The canceled result stands. A change still held reports itself as busy on the next request.
    }
  };
  const executeMachineAction = async (actionId: ActionId, input: unknown,
    context: ActionExecutorContext & Pick<UiActionExecutorContext, 'rollbackResponseRecovery'>, confirmInFlow = false): Promise<ActionExecuteResult> => {
    // Direct Machine ingress shares the canonical Home normalization used by the core executor,
    // before input-bound consent and the signed receiving request are created.
    if (isDeploymentActionIdV1(actionId)) {
      const home = admitDeploymentHomeInputV1(input, context, resolveServerProfileScopeIdForIdentifier);
      if ('errorCode' in home) return home;
      input = home.input;
    }
    let originalDeploymentAuthorization: string | undefined;
    let preparedSpawnInput: SessionSpawnNewActionAuthoringInputV2 | undefined;
    return executeMachineActionAtDaemon(actionId, input, context, async (actionInput, reviewDigest, reviewedDeploymentInput) => {
      // The relay's boundary has admitted the caller and parsed authoring input.
      // Settle omissions once; a carried review reuses these same captured facts.
      if (!reviewDigest && isSessionSpawnNewActionIdV1(actionId)) {
        try {
          const authoring = SessionSpawnNewMachineActionInputV2Schema.parse(actionInput);
          const prepare = deps.prepareSessionSpawnNewInput;
          let opened: Awaited<ReturnType<typeof openPersonSessionStartV1>> | undefined;
          if (prepare && isPresentUserHostInvocation(context) && (authoring.profileId || authoring.roleId
            || authoring.crewId || authoring.crewRowId || authoring.keepRunningAsBot)) {
            opened = await openPersonSessionStartV1(authoring, {
              profileActionExecute: deps.profileActionExecute, roleActionExecute: deps.roleActionExecute, artifactAction: deps.artifactAction,
              readPersonSessionCrewStart: deps.readPersonSessionCrewStart, readCrewRecipientChoices: deps.readCrewRecipientChoices,
            }, context);
          }
          if (opened && !opened.ok) return opened;
          if (opened) context = opened.context;
          const documents = opened?.documents;
          if (authoring.spokenModelName !== undefined) {
            const named = await prepareVoiceNamedModelSpawn(authoring, authoring.spokenModelName,
              context, prepare && ((input, context) => prepareSessionStartActionInvocationV1(prepare, input, context, deps, documents)),
              (options, optionContext) => executor.execute('action.options.resolve', options, optionContext));
            if (!named.ok) return named;
            preparedSpawnInput = named.input;
            context = named.context;
          } else if (prepare) {
            const prepared = await prepareSessionStartActionInvocationV1(prepare, authoring, context, deps, documents);
            preparedSpawnInput = prepared.input;
            context = prepared.context;
          }
        } catch (error) {
          const failure = parseActionExecuteFailure(error);
          if (failure) return failure;
          throw error;
        }
      }
      const dispatchedInput = preparedSpawnInput ?? actionInput;
      if (!reviewDigest) return executeMachineOwnedAction({ actionId, input: dispatchedInput, context, confirmInFlow,
        ...(actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1 && context.rollbackResponseRecovery
          ? { responseRecovery: context.rollbackResponseRecovery } : {}),
        ...(isDeploymentMembershipActionIdV1(actionId) ? {
          onDeploymentCandidateAuthorized: token => { originalDeploymentAuthorization = token; },
        } : {}) });
      const candidate = reviewedDeploymentInput === undefined ? undefined : projectDeploymentReviewedCandidateV1(reviewedDeploymentInput);
      if (candidate && !originalDeploymentAuthorization) {
        return { ok: false, errorCode: 'approval_stale', error: 'approval_stale', effectAttempted: false };
      }
      return executeMachineOwnedAction({ actionId, input: dispatchedInput, context: confirmationRequest(actionId, context), confirmInFlow: true,
        reviewDigest, reviewedDeploymentInput,
        ...(candidate && originalDeploymentAuthorization ? { deploymentReview: { candidate,
          originalAuthorizationToken: originalDeploymentAuthorization } } : {}) });
    }, deps.presentUserActionConfirmation, deps.buildApprovalPreview,
      actionId === 'plugins.install' ? preview => declinePluginInstallReview(input, context, preview) : undefined);
  };

  // Bind review and transport to the same portable Home before terminal approval is prepared.
  const normalizeTerminalHomeInput = (actionId: ActionId, input: unknown): unknown => {
    if (!isMachineTerminalActionId(actionId)) return input;
    const request = readRecord(input);
    if (typeof request.serverId !== 'string') return input;
    const serverId = resolveServerProfileScopeIdForIdentifier(request.serverId);
    return serverId ? { ...request, serverId } : input;
  };

  // The Workflow owner decides a start's effective target once, before placement and review read it,
  // so a Machine inherited from the origin Session gets the same requester review as a named one.
  const resolveWorkflowStartTarget = async (actionId: ActionId, input: unknown, context: ActionExecutorContext):
    Promise<ActionExecutorContext | ActionExecuteFailure> => {
    if (actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 || opts?.workflowAction || !readOwnedWorkflowAction) return context;
    const start = WorkflowRunStartRequestV1Schema.safeParse(input);
    if (!start.success) return context;
    try {
      return await readOwnedWorkflowAction().resolveStartContext({ actionId, input: start.data, context,
        ...(context.signal ? { signal: context.signal } : {}) });
    } catch (error) {
      const failure = parseActionExecuteFailure(error);
      if (failure) return failure;
      throw error;
    }
  };

  // The effective-class owner decides whose Machine this is; an unconfirmed start never reaches it first.
  // A target whose access is not ready refuses with the same typed result a Session spawn gets, before any mint.
  const readRequesterWorkflowStartDisposition = async (context: ActionExecutorContext):
    Promise<'requester' | 'own' | ActionExecuteFailure> => {
    const target = context.externalActionTarget;
    const machineAccessAction = readMachineAccessAction();
    if (target?.kind !== 'machine' || !accountContext || !machineAccessAction
      || context.presentUserConfirmation || context.presentUserApproval) return 'own';
    const machine = resolveServerScopedMachine(storage.getState(), accountContext.serverId, target.machineId);
    const disposition = await readRequesterSessionSpawnDisposition({ accountId: accountContext.accountId, machineId: target.machineId,
      publishedAccess: machine?.access, readAccess: () => machineAccessAction({ actionId: 'machines.access.grants.list',
        input: { serverId: accountContext.serverId, machineId: target.machineId, includeAccessClass: true }, context,
        ...(context.signal ? { signal: context.signal } : {}) }) });
    if (disposition.kind === 'refused' && 'failure' in disposition) return disposition.failure;
    accountContext.assertCurrent();
    return disposition.kind === 'refused' ? projectRequesterSessionSpawnRefusal(disposition) : disposition.kind;
  };

  /** An open Session answers its own Goal and usage-limit controls; its Machine runs them once nothing else can. */
  const isAnsweredByLiveSession = (actionId: ActionId, input: unknown, context: ActionExecutorContext): boolean => {
    const usageLimit = Object.values<string>(SESSION_USAGE_LIMIT_RECOVERY_ACTION_IDS_V1).includes(actionId);
    if (!usageLimit && !Object.values<string>(SESSION_GOAL_ACTION_IDS_V1).includes(actionId)) return false;
    const sessionId = resolveSessionIdFromInput(input, context);
    const session = sessionId ? storage.getState().sessions[sessionId] : undefined;
    if (!usageLimit) return hasRuntimeSessionGoalControls(session ?? { active: false });
    return session?.active !== false && !(sessionId && usageLimitRecoveryOptions(actionId, sessionId, context.serverId).machineOnly);
  };

  const resolveMachineAdmissionContext = async (actionId: ActionId, input: unknown, context: ActionExecutorContext):
    Promise<ActionExecutorContext | ActionExecuteFailure | null> => {
    if (context.surface === 'plugin' && !isSessionSpawnNewActionIdV1(actionId)
      && actionId !== REVIEW_START_ACTION_ID_V1 && actionId !== SESSION_ROLLBACK_ACTION_ID_V1) return null;
    if (isMachineOwnedAdmissionAction(actionId, input, context)) {
      if (isAnsweredByLiveSession(actionId, input, context)) return null;
      if (actionId === REVIEW_START_ACTION_ID_V1 && context.surface === 'ui' && !context.actionRequestAttributionV1
        && isPresentUserHostInvocation(context) && requiresReviewWorkflowCompositionV1(readRecord(input))) {
        // A guest's App composes the Workflow before Home admits its start, including for a detached folder.
        const disposition = await readRequesterWorkflowStartDisposition(context);
        if (disposition !== 'own') return disposition === 'requester' ? null : disposition;
      }
      if (actionId === PROJECT_SERVICE_RELOCATE_ACTION_ID_V1 && accountContext) {
        const move = ProjectServiceRelocateInputV1Schema.safeParse(input);
        const { movesServiceFromDevice } = await import('./moveServiceFromDevice');
        if (move.success && await movesServiceFromDevice(accountContext, move.data, context)) return null;
      }
      // A start on another person's Machine is confirmed here first (P03 12-10 Option 1): the core review
      // carries the requester disclosure, and only the confirmed relay mints and seals requester material.
      if (actionId !== WORKFLOW_RUN_START_ACTION_ID_V1) return context;
      const disposition = await readRequesterWorkflowStartDisposition(context);
      // Only the person's own press can answer that review, including a Board button they press; automation keeps the Home's typed refusal.
      if (disposition === 'requester') return context.surface === 'ui' && isPresentUserHostInvocation(context)
        ? { ...context, requesterReviewRequired: true } : null;
      return disposition === 'own' ? context : disposition;
    }
    if (actionId !== MACHINE_PRESET_ARCHIVE_ACTION_ID_V1 || !accountContext) return null;
    const target = await resolveUiMachinePresetArchiveExecutionTarget(input, accountContext, context.signal);
    return target && 'ok' in target ? target : target ? { ...context, externalActionTarget: target } : null;
  };

  /** Shows the review a receiving executor carried back, and sends it the person's answer. */
  const confirmCarriedReview = async (actionId: ActionId, input: unknown, context: ActionExecutorContext, refused: ActionExecuteResult,
    askAgain = false): Promise<ActionExecuteResult> => {
    // An encrypted person's yes to Workflow files is saved here: the other computer can neither read nor write it.
    const files = actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && context.requesterReviewRequired ? readReviewedWorkflowFilesV1(refused) : null;
    const workspaceRefId = context.externalActionTarget?.kind === 'machine' ? context.externalActionTarget.project?.workspaceRefId : undefined;
    const consent = files && accountContext && workspaceRefId
      ? await openWorkflowFileConsent(accountContext, workspaceRefId, files, context.signal).catch(() => null) : null;
    // A file started by the named one is known only from this review. They aren't asked again about what they agreed to before;
    // a Team sign-in the Run uses is still shown.
    const agreedBefore = consent?.agreed === true && !askAgain
      && readTeamCredentialApprovalSources(readRecord(readRecord(refused.ok ? null : refused.details).review).preview).length === 0;
    return confirmOwnUiRefusal(actionId, input, context, refused,
      agreedBefore && deps.presentUserActionConfirmation ? async () => true : deps.presentUserActionConfirmation,
      async (confirmedInput, reviewDigest, _reviewedDeploymentInput, preview) => {
        if (actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 || !context.requesterReviewRequired) {
          return executor.execute(actionId, confirmedInput, bindPresentUserActionConfirmation(actionId, confirmedInput, confirmationRequest(actionId, context), reviewDigest));
        }
        // Not saved, they are asked again at the next start.
        if (consent && !consent.agreed) await consent.remember().catch(() => undefined);
        // This review belongs to the other person's Machine, which found something the first one here couldn't list.
        const started = completeActionResult(await executeMachineOwnedAction({ actionId, input: confirmedInput,
          context: confirmationRequest(actionId, context), confirmInFlow: true, ...(files ? { agreedWorkflowFiles: files } : { reviewDigest }),
          requesterDisclosure: readConfirmedRequesterDisclosureV1(preview) }));
        if (started.ok) return settleActionOutput(actionId, started);
        // A file changed meanwhile, so that Machine asks about it once more.
        return files ? confirmCarriedReview(actionId, input, context, started, true) : started;
      }, deps.buildApprovalPreview);
  };

  /** That Machine may run the Session without the person's sign-in. What the Session itself serves is then asked of the Session, and a Review is started from here. */
  const executeAtMachineOrSession = async (actionId: ActionId, input: unknown, machineContext: ActionExecutorContext,
    context: ActionExecutorContext, confirmInFlow = false) => {
    const result = await executeMachineAction(actionId, input, machineContext, confirmInFlow);
    return isActionRefusedWithoutRequesterSignInV1(result) && (isSessionChannelActionV1(actionId) || startsRunsFromOwnDeviceV1(actionId, input))
      ? await executor.execute(actionId, input, confirmInFlow ? bindPresentUserActionConfirmation(actionId, input, context) : context) : result;
  };

  const executeAction = async (actionId: ActionId, input: unknown, context?: ActionExecutorContext, confirmInFlow = false) => {
    input = normalizeTerminalHomeInput(actionId, input);
    let resolved = resolveContext(context, input, actionId);
    if (opts?.admittedClientActionId !== actionId && !isSessionSpawnNewActionIdV1(actionId)) {
      const unavailable = await readNewWorkFeatureAdmission(actionId, input, resolved, accountContext?.serverId ?? resolved.serverId ?? undefined,
        readAccountSettingsSnapshot);
      if (unavailable) return unavailable;
    }
    if (opts?.admittedClientActionId === actionId) {
      // A Session shown in its own window answers there, also when the Action came from its Agent.
      return await executeDesktopAppWindowClientAction({ actionId, input,
        context: { ...resolved, surface: resolved.surface ?? 'ui', authority: resolved.authority ?? 'account_automation',
          runtimeAccountId: resolved.runtimeAccountId ?? resolved.expectedAccountId },
        execute: () => executor.executeAdmittedClientAction(actionId, input, resolved) });
    }
    const targeted = await resolveWorkflowStartTarget(actionId, input, resolved);
    if ('ok' in targeted) return targeted;
    resolved = targeted;
    let machineContext = await resolveMachineAdmissionContext(actionId, input, resolved);
    if (machineContext && 'ok' in machineContext) return machineContext;
    if (machineContext?.requesterReviewRequired) { resolved = machineContext; machineContext = null; }
    const result = machineContext
      ? await executeAtMachineOrSession(actionId, input, machineContext, resolved, confirmInFlow)
      : await confirmCarriedReview(actionId, input, resolved,
        await executor.execute(actionId, input, confirmInFlow ? bindPresentUserActionConfirmation(actionId, input, resolved) : resolved));
    return projectVoiceApprovalGuidance(resolved, actionId, result);
  };
  const appExecutor: ReturnType<typeof buildDefaultActionExecutor> = {
    previewSessionTargets: async (target, context) => {
      const input = { target, actionId: 'session.message.send' };
      const result = await executor.execute('session.targets.resolve', input, resolveContext(context, input, 'session.targets.resolve'));
      return result.ok ? SessionTargetPreviewV1Schema.parse(result.result)
        : { coverage: 'unavailable', addresses: [], error: result.errorCode };
    },
    // A genuine present-user native invocation has one installed Action policy
    // and approval owner. Do not create a second local Ask before its relay; a
    // receiving Machine that refuses for want of a presenter carries its review to this executor's confirmation.
    executeNativeManagedAction: async (actionId: ManagedMachineActionIdV1, input: unknown, context?: ActionExecutorContext, confirmInFlow = false,
      retainedMachine?: ManagedMachineActionOutputV1<'machines.managed.get'>, observeApproval = false) => {
      if (!accountContext) return { ok: false as const, errorCode: 'not_authenticated', error: 'not_authenticated' };
      const resolvedContext = resolveContext(context, input, actionId);
      const preferenceFailure = resolveActionOriginationPreferenceFailureV1(actionId, resolvedContext);
      if (preferenceFailure) return preferenceFailure;
      if (deps.isActionEnabled && !deps.isActionEnabled(actionId, resolvedContext)) {
        return { ok: false as const, errorCode: 'action_disabled', error: 'action_disabled' };
      }
      const account = accountContext;
      const native = (nativeInput: unknown, nativeContext: ActionExecutorContext, confirmed: boolean, reviewDigest?: string) =>
        executeManagedMachineNativeAction({ account, actionId, input: nativeInput, context: nativeContext, confirmInFlow: confirmed,
          ...(reviewDigest ? { reviewDigest } : {}), retainedMachine,
          resolvePresetPool: poolInput => executor.execute('machines.pools.resolve', poolInput, nativeContext),
          ...(context?.signal ? { signal: context.signal } : {}) });
      const execute = async () => confirmOwnUiRefusal(actionId, input, resolvedContext, await native(input, resolvedContext, confirmInFlow),
        deps.presentUserActionConfirmation, (confirmedInput, reviewDigest) =>
          native(confirmedInput, confirmationRequest(actionId, resolvedContext), true, reviewDigest), deps.buildApprovalPreview);
      const result = observeApproval && context?.actionRequestId && context.serverId
        ? await executeManagedNativeActionWithApprovalObservation({ actionId, requestId: context.actionRequestId,
          serverId: context.serverId, accountId: account.accountId, execute })
        : await execute();
      return projectVoiceApprovalGuidance(resolvedContext, actionId, result);
    },
    readWidgetInputDescriptor: async request => {
      const widgetInputDeps = readWidgetActionDeps();
      const port = readWidgetActionSurfacePortV1(widgetInputDeps, request.ref.surface);
      if (!port || !widgetInputDeps.readWidgetInputDescriptor) return null;
      const current = await port.read(request.ref.surface, request.context, request.signal);
      if ('ok' in current || !current.instances.some(row => row.instance.id === request.ref.instanceId && sameStrictJsonValue(row.instance, request.instance))) return null;
      return widgetInputDeps.readWidgetInputDescriptor(request);
    },
    readWidgetMovementAdmission: (ref: WidgetInstanceRefV1, surface: WidgetSurfaceRefV1, context: ActionExecutorContext) =>
      readWidgetEntityMovementAdmission(readWidgetActionDeps(), ref, surface, resolveContext(context, { ref })),
    prepare: async (actionId, input, context, options) => {
      input = normalizeTerminalHomeInput(actionId, input);
      let resolved = resolveContext(context, input, actionId);
      const project = (result: ActionExecuteResult) => projectVoiceApprovalGuidance(resolved, actionId, result);
      if (opts?.admittedClientActionId !== actionId && !isSessionSpawnNewActionIdV1(actionId)) {
        const unavailable = await readNewWorkFeatureAdmission(actionId, input, resolved, accountContext?.serverId ?? resolved.serverId ?? undefined,
          readAccountSettingsSnapshot);
        if (unavailable) return { kind: 'settled', result: unavailable };
      }
      const targeted = await resolveWorkflowStartTarget(actionId, input, resolved);
      if ('ok' in targeted) return { kind: 'settled', result: project(targeted) };
      resolved = targeted;
      // The daemon owns implicit and explicit review for its admitted Actions.
      // Preparation must not create an app-local approval before that owner runs.
      let machineContext = await resolveMachineAdmissionContext(actionId, input, resolved);
      if (machineContext && 'ok' in machineContext) return { kind: 'settled', result: machineContext };
      if (machineContext?.requesterReviewRequired) { resolved = machineContext; machineContext = null; }
      if (machineContext) {
        const review = options?.reviewOnly && !isSessionSpawnNewActionIdV1(actionId) ? await executor.prepare(actionId, input, machineContext, options) : null;
        if (review?.kind === 'settled') return { ...review, result: project(review.result) };
        return { kind: 'ready',
          ...(review?.operation ? { operation: review.operation } : {}),
          invocation: { run: async () => project(await executeAtMachineOrSession(actionId, input, machineContext, resolved)) } };
      }
      // A prepared run reaches the same receiving owner as execute, so its refusal gets the same confirmation.
      const prepared = await executor.prepare(actionId, input, resolved, options);
      if (prepared.kind === 'settled') return { ...prepared, result: project(prepared.result) };
      return { ...prepared, invocation: { ...prepared.invocation, run: async () =>
        project(await confirmCarriedReview(actionId, input, resolved, await prepared.invocation.run())) } };
    },
    executeAdmittedClientAction: (actionId, input, context) => executor.executeAdmittedClientAction(actionId, input, context),
    execute: executeAction,
    executeConfirmed: (actionId, input, context) => executeAction(actionId, input, context, true),
    replayApprovedApprovalRequest: async (args) => await executor.replayApprovedApprovalRequest(args),
  };
  const present = (context?: ActionExecutorContext) => captureAppActionAutomationPresentation({
    surface: context?.surface,
    authority: context?.authority,
    serverId: accountContext?.serverId ?? context?.serverId,
    expectedAccountId: context?.expectedAccountId,
    runtimeAccountId: accountContext?.accountId ?? context?.runtimeAccountId,
  });
  return {
    ...appExecutor,
    execute: (actionId, input, context) => {
      const { settled } = present(context);
      return appExecutor.execute(actionId, input, context).then(settled);
    },
    executeConfirmed: (actionId, input, context) => {
      const { settled } = present(context);
      return appExecutor.executeConfirmed(actionId, input, context).then(settled);
    },
    executeNativeManagedAction: (actionId, input, context, ...options) => {
      const { settled } = present(context);
      return appExecutor.executeNativeManagedAction(actionId, input, context, ...options).then(settled);
    },
    prepare: (actionId, input, context, options) => {
      const { prepared } = present(context);
      return appExecutor.prepare(actionId, input, context, options).then(prepared);
    },
  };
}


export type DefaultActionExecutorOptions = Parameters<typeof buildDefaultActionExecutor>[0];
/** UI-only projection qualifier; the captured Account owner enforces it before admission. */
export type UiActionExecutorContext = import('@/components/plugins/surfaces/pluginSurfaceActionDispatch').PluginSurfaceActionExecutorContext & Readonly<{
  expectedAccountId?: string;
  /** Subsequent keystrokes may defer an uncached Open VSX HTTP read inline with Universal Search. */
  debounceRegistryQuery?: true;
  /** Exact-read transport for one inventory refresh. Never serialized. */
  managedMachineGetBatchMember?: ManagedMachineGetBatchMember;
  /** Private HTTP Artifact delivery for the mounted Deployment inventory. */
  deliverDeploymentInventoryArtifacts?: import('@/sync/api/deployments/deploymentActions').DeploymentInventoryArtifactDelivery;
  /** One save's admitted preset projection, private to the native Action executor. */
  workflowTriggerArmingPreset?: WorkflowTriggerArmingPreset;
  /** The added trigger's identity, so its Retry after a lost response finds what the Home saved. Never serialized. */
  newWorkflowTriggerId?: AutomationTriggerId;
  /** Local Session creation copy. The receiving Action's review still owns effects and confirmation. */
  sessionCreationReview?: import('@/sync/domains/state/persistence').NewSessionDraft['creationReview'];
  /** The draft's private recovery read, used only by the encrypted scoped Start transport. */
  recoverScopedSessionStart?: import('@/sync/api/externalActionAccountTransport').RecoverScopedSessionStart;
  /** Local read-aloud presentation only; never serialized into Action custody. */
  voiceSpeechSource?: import('@/voice/backends/tts/localVoiceTtsProviderControllers').VoiceReadAloudSource;
  /** Reviewed Delete routing only; the receiving owner still admits expectedRevision and authority. Never serialized. */
  reviewedManagedMachine?: ManagedMachineReadSnapshotV1;
  /** Exact object admitted by the enclosing UI stop/archive lifecycle. */
  archiveOperation?: SessionArchiveOperation;
  /** One Roll back press owns its lost-response continuation. Never serialized. */
  rollbackResponseRecovery?: UiActionResponseRecovery;
  /** One composer pre-warm can join its issued Acquire after a lost response. Never serialized. */
  managedAcquireResponseRecovery?: import('@/sync/api/machines/managedMachineAccountHome').ManagedAcquireResponseRecovery;
  /** The kept Start's sealed Acquire, so its Retry is the request the Home admitted. Never serialized. */
  managedAcquireSentRequest?: import('@/sync/api/externalActionAccountTransport').UiActionSentRequest;
  /** Destination-owner navigation leaf, consumed only in this invocation. */
  openRoute?: (route: string) => void | Promise<void>;
}>;
type DefaultActionExecutor = Omit<UiProtocolActionExecutor, 'execute' | 'prepare' | 'previewSessionTargets' | 'executeAdmittedClientAction'> & Readonly<{
  previewSessionTargets: (target: SessionTargetSelectorV1, context?: UiActionExecutorContext, readInputs?: SessionFollowReadInputs) => Promise<UiSessionTargetPreview>;
  execute: (actionId: ActionId, input: unknown, context?: UiActionExecutorContext) => ReturnType<ReturnType<typeof createActionExecutor>['execute']>;
  prepare: (actionId: ActionId, input: unknown, context?: UiActionExecutorContext,
    options?: import('@happier-dev/protocol/actions/executor/types').ActionPrepareOptions) => ReturnType<ReturnType<typeof createActionExecutor>['prepare']>;
}>;
type DefaultActionExecuteContext = Pick<UiActionExecutorContext, 'expectedAccountId' | 'externalActionCredential' | 'openRoute' | 'archiveOperation' | 'defaultSessionId' | 'contributedActionInvocation' | 'voiceSpeechSource' | 'managedMachineGetBatchMember'
  | 'deliverDeploymentInventoryArtifacts' | 'workflowTriggerArmingPreset' | 'newWorkflowTriggerId' | 'debounceRegistryQuery'> & Readonly<{
  archiveInput?: unknown;
  serverId: string;
  signal?: AbortSignal;
  /** Synchronously consumes a failure only while this captured Account is still current. */
  onCurrentError?: (error: unknown) => void;
}>;

export { isActionAccountScopeChangedError } from '@/sync/domains/scope/actionAccountScopeError';

function assertExpectedActionAccount(account: Pick<LazyActionAccountContext, 'accountId'>, context?: Pick<UiActionExecutorContext, 'expectedAccountId' | 'externalActionCredential'>): void {
  if ((context?.expectedAccountId !== undefined && account.accountId !== context.expectedAccountId)
    || (context?.externalActionCredential && account.accountId !== context.externalActionCredential.accountId)) {
    throw Object.assign(new Error('action_account_scope_changed'), { code: 'action_account_scope_changed' });
  }
}

/**
 * Runs an immediate Action and its synchronous result consumer inside one captured Account/Home
 * lifetime. Deferred preparation deliberately retains its separate runPrepared custody below.
 */
/**
 * The Session-access, Session-discussion and Home family ports bound to one
 * captured exact Home/Account scope. They reuse each family's existing
 * transport owner — its authorization, feature, encryption and freshness
 * checks stay there — and only add the currentness of the captured scope.
 */
async function readActionMachineRows(account: LazyActionAccountContext, machineIds: readonly string[], signal?: AbortSignal): Promise<Machine[]> {
  const { fetchAndApplyMachines } = await import('@/sync/engine/machines/syncMachines');
  return withActionAccountRequestSignal(account, signal, async ownedSignal => {
    const { accountMode, encryption } = await account.resolveAccountEncryption(ownedSignal);
    let rows: Machine[] = [];
    await fetchAndApplyMachines({
      credentials: account.credentials, encryption, expectedAccountMode: accountMode,
      machineDataKeys: new Map(), machineIds, exactSelection: true,
      sourceServerId: account.serverIdentityId ?? account.serverId,
      request: account.request, readTransport: account.readTransport, signal: ownedSignal, throwOnError: true,
      shouldContinue: () => account.accountLifetime.isCurrent() && !ownedSignal?.aborted,
      applyMachines: machines => { rows = machines; },
    });
    account.assertCurrent();
    throwIfAborted(ownedSignal);
    return rows;
  });
}

function createCapturedScopeFamilyPorts(account: LazyActionAccountContext,
  discussionAttachmentSources?: readonly import('@/sync/domains/attachments/prepareAttachmentPayloads').PreparedAttachmentSource[],
  onPublicLinkIssued?: (link: ArtifactPublicLinkIssuedV1) => void | Promise<void>,
  homeReads?: Pick<NonNullable<DefaultActionExecutorOptions>, 'homeDomainReadCurrentness' | 'onHomeDomainReadResponse' | 'discussionMutationKeyContext'>,
): Readonly<{
  sessionAccessAction: NonNullable<ActionExecutorDeps['sessionAccessAction']>;
  machineAccessAction: NonNullable<ActionExecutorDeps['machineAccessAction']>;
  machineWorkSummaryGet: NonNullable<ActionExecutorDeps['machineWorkSummaryGet']>;
  machineVitalsAction: NonNullable<ActionExecutorDeps['machineVitalsAction']>;
  machineStorageAction: NonNullable<ActionExecutorDeps['machineStorageAction']>;
  machineGuardAction: NonNullable<ActionExecutorDeps['machineGuardAction']>;
  machineScheduledAction: NonNullable<ActionExecutorDeps['machineScheduledAction']>;
  machineProcessesAction: NonNullable<ActionExecutorDeps['machineProcessesAction']>;
  machineServiceAction: NonNullable<ActionExecutorDeps['machineServiceAction']>;
  machineServiceControl: NonNullable<ActionExecutorDeps['machineServiceControl']>;
  machineServiceLogsRead: NonNullable<ActionExecutorDeps['machineServiceLogsRead']>;
  machineResourcesPolicyAction: NonNullable<ActionExecutorDeps['machineResourcesPolicyAction']>;
  machineRolesAction: NonNullable<ActionExecutorDeps['machineRolesAction']>;
  machineIsolationAction: NonNullable<ActionExecutorDeps['machineIsolationAction']>;
  machineAdminAccessAction: NonNullable<ActionExecutorDeps['machineAdminAccessAction']>;
  machineAgentIsolationAction: NonNullable<ActionExecutorDeps['machineAgentIsolationAction']>;
  machineReboot: NonNullable<ActionExecutorDeps['machineReboot']>;
  skillMachineActionExecute: NonNullable<ActionExecutorDeps['skillMachineActionExecute']>;
  discussionAction: NonNullable<ActionExecutorDeps['discussionAction']>;
  homeDomainAction: NonNullable<ActionExecutorDeps['homeDomainAction']>;
  teamMembershipHistoryAction: NonNullable<ActionExecutorDeps['teamMembershipHistoryAction']>;
  savedSecretRepairAction: NonNullable<ActionExecutorDeps['savedSecretRepairAction']>;
  savedSecretReadAction: NonNullable<ActionExecutorDeps['savedSecretReadAction']>;
}> {
  const scope = { serverId: account.serverId, accountId: account.accountId };
  const isCurrent = (): boolean => {
    try {
      account.assertCurrent();
      return true;
    } catch {
      return false;
    }
  };
  const readCollaborationAvailability = async () => {
    const { readHomeCollaborationAvailability } = await import('@/sync/api/discussions/discussionActions');
    return await readHomeCollaborationAvailability(scope.serverId);
  };
  const homeDomainAction = createHomeDomainActionExecutorForScope(scope, undefined, homeReads?.homeDomainReadCurrentness,
    account.requestHomeAction ? {
      request: account.request,
      requestWithResponse: account.requestHomeAction,
      credentials: account.credentials,
      expectedServerUrl: account.endpointUrl,
      ...(account.prepareRequest ? { prepareRequest: account.prepareRequest } : {}),
      ...(account.readTransport ? { readTransport: account.readTransport } : {}),
      assertCurrent: account.assertCurrent,
      isAccountCurrent: account.accountOnlyLifetime.isCurrent,
    } : undefined);
  const organizationResourceAction = createSessionOrganizationResourceAction(account);
  // One captured Machine boundary admits before dispatch and settles from the
  // actual reply. Caller/scope retirement cannot undo an acknowledged effect;
  // reads still require current custody before disclosure.
  const machineActionRpc = async (actionId: ActionId, input: Readonly<Record<string, unknown>> & Readonly<{ machineId: string; serverId?: string }>,
    signal?: AbortSignal, requestId?: string, operationTimeoutMs?: null,
    payload: unknown = { ...input, serverId: account.serverId }) => {
    account.assertCurrent();
    throwIfAborted(signal);
    if (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) {
      return { ok: false as const, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
    }
    const spec = getActionSpec(actionId);
    const method = spec.bindings?.rpcMethod;
    if (!method) return { ok: false as const, errorCode: 'unsupported_action', error: 'unsupported_action' };
    const result = await withActionAccountRequestSignal(account, signal, ownedSignal => machineRpcWithServerScope({ ...scope, machineId: input.machineId, method,
      payload, preferScoped: true,
      ...(spec.sideEffectClass !== 'read' || operationTimeoutMs === null ? { operationTimeoutMs: null } : {}),
      ...(requestId ? { requestId } : {}), signal: ownedSignal }));
    account.assertResultCurrent(spec.sideEffectClass);
    if (spec.sideEffectClass === 'read') throwIfAborted(signal);
    return readMachineActionRpcResult(result);
  };
  return {
    skillMachineActionExecute: async ({ actionId, input, context }) => {
      const request = SKILL_MACHINE_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
      const result = await machineActionRpc(actionId, request, context.signal, context.actionRequestId ?? undefined, undefined, request);
      if (actionId === 'skills.found.list' && !('directory' in request)) {
        const { SkillFoundListResultV1Schema } = await import('@happier-dev/protocol/prompts/library/skills/skillActionSchemasV1');
        const found = SkillFoundListResultV1Schema.safeParse(result);
        if (found.success) {
          const { saveFoundWarmCacheEntry } = await import('@/sync/domains/state/warmCachePersistence');
          account.assertCurrent(); throwIfAborted(context.signal);
          saveFoundWarmCacheEntry(account.serverId, account.accountId, { kind: 'skill', machineId: request.machineId,
            observedAt: found.data.scannedAt, result: found.data });
        }
      }
      return result;
    },
    savedSecretRepairAction: async ({ input }) => {
      account.assertCurrent();
      const { repairApprovedSavedSecretResourceEnvelopesBestEffort } = await import('@/sync/ops/settings/savedSecretResourceOperations');
      const { preparation } = await repairApprovedSavedSecretResourceEnvelopesBestEffort({ scope, ...input });
      return { resourceId: input.resourceId, revision: input.expectedRevision, status: preparation ? 'incomplete' : 'complete' };
    },
    savedSecretReadAction: async ({ actionId, input, context }) => {
      account.assertCurrent();
      const { executeSavedSecretClientRead } = await import('@/sync/ops/settings/savedSecretClientReads');
      return await executeSavedSecretClientRead(account, actionId, input, context.signal);
    },
    teamMembershipHistoryAction: async (args) => {
      account.assertCurrent();
      const { executeMembershipHistoryActionForScope } = await import('@/sync/api/teams/membershipSessionDataKeyEnvelopesApi');
      return await executeMembershipHistoryActionForScope({ scope, isCurrent, actionId: args.actionId, input: args.input,
        availability: await readCollaborationAvailability(), ...(args.signal ? { signal: args.signal } : {}) });
    },
    machineScheduledAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined, null),
    machineProcessesAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined),
    machineServiceAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined),
    machineServiceControl: async ({ input, context, signal }) => {
      const result = await createUiAccountAction({ account })({
        actionId: 'machines.services.control', input, signal, context: { ...context,
          actionCaller: context.actionCaller ?? { kind: 'host' },
          externalActionTarget: context.externalActionTarget ?? { kind: 'machine', machineId: input.machineId },
        },
      });
      const outcome = MachineServiceControlResultV1Schema.safeParse(result);
      if (outcome.success && (outcome.data.kind === 'observed' || outcome.data.kind === 'accepted') && isCurrent()) {
        invalidateLocalServiceLauncherStores({ ...scope, machineId: input.machineId,
          credentialKey: resolveAuthCredentialsScopeKey(account.credentials) });
      }
      return result;
    },
    machineServiceLogsRead: ({ input, context, signal }) => machineActionRpc('machines.services.logs.read', input, signal, context.actionRequestId ?? undefined),
    machineAdminAccessAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined),
    machineAgentIsolationAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined,
      resolveMachineAgentIsolationOperationTimeoutMs(actionId)),
    machineReboot: ({ input, context, signal }) => machineActionRpc('machines.reboot', input, signal, context.actionRequestId ?? undefined),
    // Guard reads, Activity, Undo and Keep running are the target daemon's: Undo re-runs the captured
    // original Action there, through its own approval, so the host only carries the request.
    machineGuardAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined,
      resolveMachineGuardOperationTimeoutMs(actionId)),
    // Preserve Storage's existing operation-owned read completion as well.
    machineStorageAction: ({ actionId, input, context, signal }) => machineActionRpc(actionId, input, signal, context.actionRequestId ?? undefined, null),
    machineResourcesPolicyAction: async ({ actionId, input, signal }) => {
      account.assertCurrent();
      if (actionId === MACHINE_RESOURCES_OUTCOMES_READ_ACTION_ID_V1) {
        const { readMachineResourcesOutcomes } = await import('./readMachineResourcesOutcomes');
        return readMachineResourcesOutcomes(account, input.serverId, input.keys, signal);
      }
      if (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) return actionId === 'machines.resources.policy.get'
        ? { status: 'unavailable' } : { status: 'unavailable', reason: 'server_target_mismatch' };
      if (actionId === 'machines.resources.policy.get') {
        return machineResourcesPolicyGet(input.machineId, { serverId: account.serverId });
      }
      return machineActionRpc(actionId, input, signal);
    },
    machineRolesAction: async ({ actionId, input, signal }) => {
      account.assertCurrent();
      if (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) return { status: 'unavailable' };
      if (actionId === 'machines.roles.set') {
        return machineActionRpc(actionId, MACHINE_ROLES_ACTION_INPUT_SCHEMAS['machines.roles.set'].parse(input), signal);
      }
      // List and Get read synced metadata, so a Machine's roles stay readable while it is offline.
      const machine = resolveServerScopedMachine(storage.getState(), account.serverId, input.machineId);
      return actionId === 'machines.roles.list' ? readSyncedMachineRolesList(machine) : readSyncedMachineRoles(machine);
    },
    machineIsolationAction: async ({ actionId, input, context, signal }) => {
      account.assertCurrent();
      if (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) return { status: 'unavailable' };
      if (actionId === MACHINE_ISOLATION_SET_ACTION_ID_V1) {
        return machineActionRpc(actionId, MACHINE_ISOLATION_ACTION_INPUT_SCHEMAS['machines.isolation.set'].parse(input), signal,
          context.actionRequestId ?? undefined);
      }
      return readSyncedMachineIsolationPolicy(resolveServerScopedMachine(storage.getState(), account.serverId, input.machineId));
    },
    machineVitalsAction: async ({ actionId, input, signal }) => {
      account.assertCurrent();
      if (input.serverId && !areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) return { ok: false as const, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      const read = async (machineId: string, method: string, payload: unknown) => {
        account.assertCurrent();
        const result = await withActionAccountRequestSignal(account, signal, ownedSignal => machineRpcWithServerScope({ serverId: account.serverId, accountId: account.accountId,
          machineId, method, payload, preferScoped: true, signal: ownedSignal }));
        account.assertCurrent();
        return readMachineActionRpcResult(result);
      };
      if (actionId !== 'machines.vitals.summaries.list') {
        const target = actionId === 'machines.vitals.get'
          ? MACHINE_VITALS_ACTION_INPUT_SCHEMAS['machines.vitals.get'].parse(input)
          : MACHINE_VITALS_ACTION_INPUT_SCHEMAS['machines.vitals.history.get'].parse(input);
        return await read(target.machineId, getActionSpec(actionId).bindings!.rpcMethod!, { ...target, serverId: account.serverId });
      }
      const inventory = storage.getState().machineListByServerId;
      const keys = resolveServerScopedMachineInventoryKeys({ serverId: account.serverId, machineListByServerId: inventory });
      const machines = keys.map(key => inventory[key]).find(list => list !== null && list !== undefined);
      if (!machines) return { ok: false as const, errorCode: 'machine_inventory_unavailable', error: 'machine_inventory_unavailable' };
      const visible = filterVisibleMachines(machines).filter(machine => !isMachineReplaced(machine));
      const omitted = visible.filter(machine => machine.offlineDaemonStateOmitted).map(machine => machine.id);
      const opened = omitted.length === 0 ? [] : await readActionMachineRows(account, omitted, signal);
      const openedById = new Map(opened.map(machine => [machine.id, machine]));
      const result = await listMachineVitalsSummariesV1({ machines: visible
        .map(machine => {
          const resolved = openedById.get(machine.id) ?? machine;
          return { machineId: machine.id, name: readMachineName(machine) ?? machine.id,
            online: isMachineReachable(account, machine),
            monitoringMode: readMachineVitalsMonitoringModeV1(resolved.metadata),
            resources: readMachineVitalsResourcesProjectionV1(resolved.daemonState),
            unavailable: machine.availability?.kind === 'locked' };
        }),
        readSummary: machineId => read(machineId, RPC_METHODS.MACHINES_VITALS_GET, { serverId: account.serverId, machineId, view: 'summary' }),
        ...(signal ? { signal } : {}) });
      account.assertCurrent();
      return result;
    },
    machineWorkSummaryGet: async ({ input, signal }) => {
      account.assertCurrent();
      if (!areServerProfileIdentifiersEquivalent(input.serverId, account.serverId)) return { ok: false as const, errorCode: 'server_target_mismatch', error: 'server_target_mismatch' };
      const result = await withActionAccountRequestSignal(account, signal, ownedSignal => machineRpcWithServerScope({ serverId: account.serverId, accountId: account.accountId,
        machineId: input.machineId, method: RPC_METHODS.MACHINES_WORK_SUMMARY_GET, payload: { ...input, serverId: account.serverId }, preferScoped: true,
        signal: ownedSignal }));
      account.assertCurrent();
      return readMachineActionRpcResult(result);
    },
    machineAccessAction: async (args) => {
      account.assertCurrent();
      const { executeMachineAccessHttpAction, MachineAccessApiError } = await import('@/sync/api/machines/machineAccessApi');
      try {
        return await executeMachineAccessHttpAction({ scope, isCurrent, actionId: args.actionId, input: args.input,
          ...(args.signal ? { signal: args.signal } : {}) });
      } catch (error) {
        if (error instanceof MachineAccessApiError) return { ok: false as const, errorCode: error.code, error: error.code };
        throw error;
      }
    },
    homeDomainAction: async (args) => {
      account.assertCurrent();
      if (isSessionOrganizationResourceAction(args.actionId)) return await organizationResourceAction(args);
      if (isCommunityIndexPublisherActionIdV1(args.actionId)) {
        const connected = splitCommunityIndexPublisherRequestV1(args.input);
        if (connected) {
          const { executeConnectedCommunityIndexPublisherAction } = await import('@/sync/api/communityIndex/apiCommunityIndexPublisher');
          return await executeConnectedCommunityIndexPublisherAction(account, connected.destination, { ...args, input: connected.payload });
        }
      }
      if (args.actionId === HOSTED_DATA_VIEW_REMOVE_ACTION_ID_V1 && args.context?.surface === 'ui' && args.context.authority === 'present_user') {
        const { disarmHostedDataViewBrokerForArtifact } = await import('@/sync/domains/workflows/hostedDataViewBroker');
        const { viewArtifactId } = HostedDataViewRemoveInputV1Schema.parse(args.input);
        await disarmHostedDataViewBrokerForArtifact(viewArtifactId, { accountLifetime: account.accountLifetime, signal: args.signal });
      }
      if (getActionSpec(args.actionId).sideEffectClass !== 'read') return await homeDomainAction(args);
      const result = await withActionAccountRequestSignal(account, args.signal, async signal => {
        const settled = await homeDomainAction({ ...args, ...(signal ? { signal } : {}) });
        return args.actionId === 'review.get'
          ? await openReviewGetHeaderV1(settled, artifact => account.openArtifactHeader(artifact, signal))
          : settled;
      });
      homeReads?.onHomeDomainReadResponse?.(args.actionId);
      return result;
    },
    sessionAccessAction: async (args) => {
      account.assertCurrent();
      const { executeSessionAccessHttpAction, SessionAccessApiError } = await import('@/sync/api/session/sessionAccessApi');
      try {
        return await executeSessionAccessHttpAction({
          scope,
          availability: await readCollaborationAvailability(),
          isCurrent,
          actionId: args.actionId,
          input: args.input,
          ...(onPublicLinkIssued ? { onPublicLinkIssued } : {}),
          ...(args.signal ? { signal: args.signal } : {}),
        });
      } catch (error) {
        // The family leaf reports typed refusals by throwing; the executor's
        // port contract is the failure envelope.
        if (error instanceof SessionAccessApiError) {
          return { ok: false as const, errorCode: error.code, error: error.code,
            ...(error.failureCause ? { failureCause: error.failureCause } : {}) };
        }
        throw error;
      }
    },
    discussionAction: async (args) => {
      account.assertCurrent();
      const availability = await readCollaborationAvailability();
      const { executeDiscussionActionInAccountContext } = await import('@/sync/api/discussions/discussionActions');
      const result = await executeDiscussionActionInAccountContext(account, availability, args, discussionAttachmentSources, homeReads?.discussionMutationKeyContext);
      account.assertResultCurrent(getActionSpec(args.actionId).sideEffectClass);
      return result;
    },
  };
}

class ActionAdmissionHomeUnreachableError extends HappyError {
  constructor() {
    super('server_unreachable', true, { code: 'server_unreachable', kind: 'network' });
    Object.setPrototypeOf(this, ActionAdmissionHomeUnreachableError.prototype);
  }
}

type ActionAdmissionSettings = Readonly<{
  settings: Awaited<ReturnType<LazyActionAccountContext['readSettings']>>;
  rawSettingsBaseline?: Awaited<ReturnType<LazyActionAccountContext['readRawSettingsSnapshot']>>;
  agentInventoryRow?: ReturnType<typeof readAcpCatalogRowInContext>;
}>;

/** A failed policy read precedes Action admission: no mutation has entered its transport. */
async function readActionAdmissionSettings(
  account: LazyActionAccountContext,
  actionId?: ActionId,
  signal?: AbortSignal,
): Promise<ActionAdmissionSettings> {
  try {
    // The catalog read can overlap admission. Its content is opened only by the admitted inventory path.
    const agentInventoryRow = actionId === AGENT_BACKENDS_LIST_ACTION_ID_V1 && account.credentialAuthorityKind !== 'api_token'
      ? readAcpCatalogRowInContext(account, signal) : undefined;
    void agentInventoryRow?.catch(() => undefined);
    let rawSettingsBaseline: ActionAdmissionSettings['rawSettingsBaseline'];
    const settings = await account.readSettings(snapshot => { rawSettingsBaseline = snapshot; });
    return { settings, rawSettingsBaseline, agentInventoryRow };
  } catch (error) {
    account.assertCurrent();
    if (isTransientConnectivityError(error) || readServerUnreachableFetchCode(error)) {
      throw new ActionAdmissionHomeUnreachableError();
    }
    // The Home answered and refused this Account's settings: the storage owner's typed refusal, not a thrown HTTP error.
    if (error instanceof HappyError && (error.status === 401 || error.status === 403)) {
      throw new AccountStorageCurrentnessUnavailableError(error, error.status === 401 ? 'unauthorized' : 'forbidden');
    }
    throw error;
  }
}

function readPreCaptureDemoExecutor(opts?: DefaultActionExecutorOptions): DefaultActionExecutor | null {
  const dispatch = readDemoActionDispatch();
  if (!dispatch) return null;
  const execute: DefaultActionExecutor['execute'] = async (actionId, input, context) => {
    context?.signal?.throwIfAborted();
    const author = actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 ? opts?.sessionMessageAuthoringInput : undefined;
    return dispatch(actionId, author ? author() : input, context, opts);
  };
  return {
    execute,
    executeConfirmed: execute,
    previewSessionTargets: async () => ({ coverage: 'unavailable', addresses: [], error: DEMO_UNAVAILABLE }),
    prepare: async (actionId, input, context) => {
      let result: ReturnType<typeof execute> | undefined;
      return { kind: 'ready', invocation: { run: () => result ??= execute(actionId, input, context) } };
    },
    replayApprovedApprovalRequest: async () => ({ ...demoUnavailableResult(), effectAttempted: false }),
  };
}

/** Run the same front door before acquiring custody for a specialized live Action. */
export async function executeBeforeDefaultActionCapture<TResult>(
  actionId: ActionId,
  input: unknown,
  context: UiActionExecutorContext,
  consume: (result: ActionExecuteResult) => TResult | Promise<TResult>,
  live: () => Promise<TResult>,
): Promise<TResult> {
  const facade = readPreCaptureDemoExecutor();
  return facade ? consume(await facade.execute(actionId, input, context)) : live();
}

export async function withDefaultActionExecuteContext<TResult>(
  opts: DefaultActionExecutorOptions,
  context: DefaultActionExecuteContext,
  work: (executor: ReturnType<typeof buildDefaultActionExecutor>, account: LazyActionAccountContext,
    settings: ActionAdmissionSettings['settings']) => Promise<TResult>,
  executedActionId?: ActionId,
  followReadInputs?: SessionFollowReadInputs,
): Promise<TResult> {
  if (readPreCaptureDemoExecutor(opts)) throw demoUnavailableError(executedActionId ?? 'Action Account context');
  // A retained host invocation may withdraw its pending approval after its
  // intent signal ends. Its captured Account still owns that final Artifact
  // CAS; actual credential/Account retirement continues to revoke the carrier.
  const retained = opts?.hostActionApprovalLifetime;
  const account = await captureLazyActionAccountContext(context.serverId,
    retained?.signal === context.signal ? undefined : context.signal);
  const archiveInvocation = createSessionArchiveInvocation(executedActionId, context.archiveInput, context.archiveOperation, context.serverId, context.defaultSessionId);
  try {
    try {
      assertExpectedActionAccount(account, context);
      const admission = await readActionAdmissionSettings(account, executedActionId, context.signal);
      account.assertCurrent();
      throwIfAborted(context.signal);
      const listContributedActionDefinitions = context.contributedActionInvocation?.listContributedActionDefinitions ?? opts?.listContributedActionDefinitions;
      const result = await work(buildDefaultActionExecutor({ ...opts, archiveInvocation,
        managedMachineGetBatchMember: context.managedMachineGetBatchMember,
        deliverDeploymentInventoryArtifacts: context.deliverDeploymentInventoryArtifacts,
        debounceRegistryQuery: context.debounceRegistryQuery,
        workflowTriggerArmingPreset: context.workflowTriggerArmingPreset,
        newWorkflowTriggerId: context.newWorkflowTriggerId,
        listedProjectSourceRequirements: executedActionId === PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1
          ? opts?.listedProjectSourceRequirements : undefined,
        ...(context.voiceSpeechSource ? { voiceSpeechSource: context.voiceSpeechSource } : {}),
        ...(listContributedActionDefinitions ? { listContributedActionDefinitions } : {}),
        ...(context.openRoute ? { openRoute: context.openRoute } : {}) }, { account, ...admission }, followReadInputs), account, admission.settings);
      const effectClass = executedActionId ? getActionSpec(executedActionId).sideEffectClass : undefined;
      // Return an effect's actual disposition to its captured invoker. Retirement
      // suppresses Account projection publication, but cannot rewrite an acknowledgement.
      // Reads still require current custody before disclosing Account content.
      account.assertResultCurrent(effectClass, context.signal);
      return result;
    } catch (error) {
      if (!context.onCurrentError) throw error;
      // Account-currentness failures are custody refusals, not failures belonging to the stale
      // projection. Every other failure may be synchronously projected before this lifetime ends.
      if (isActionAccountScopeChangedError(error)) throw error;
      account.assertCurrent();
      context.onCurrentError(error);
      account.assertCurrent();
      throw error;
    }
  } finally {
    finishSessionArchiveInvocation(archiveInvocation);
    account.dispose();
  }
}

/** Admit an ordinary detail read before preparing its native preview. */
export async function readArtifactViewThroughAction(
  artifactId: string,
  scope: Readonly<{ serverId: string; accountId: string }>,
  signal: AbortSignal,
): Promise<ArtifactViewRead | null> {
  const { serverId, accountId } = scope;
  const opened: { artifact?: ArtifactViewRead['artifact'] | null } = {};
  const options: DefaultActionExecutorOptions = {
    artifactView: { artifactId, capture: artifact => { opened.artifact = artifact; } },
  };
  const local = readPreCaptureDemoExecutor(options);
  if (local) {
    const result = await local.execute('artifact.get', { artifactId }, { surface: 'ui', serverId, runtimeAccountId: accountId, signal });
    if (!result.ok) {
      if (result.errorCode === 'not_found') return null;
      throw createActionExecuteFailureError(result);
    }
    return opened.artifact ? { artifact: opened.artifact } : null;
  }
  return withDefaultActionExecuteContext(options, { serverId, expectedAccountId: accountId, signal }, async (executor, account) => {
    const result = await executor.execute('artifact.get', { artifactId }, { surface: 'ui', serverId, runtimeAccountId: accountId, signal });
    const artifact = opened.artifact;
    if (!result.ok) {
      if (result.errorCode === 'content_unavailable' && artifact?.isDecrypted === false) return { artifact };
      if (result.errorCode === 'not_found') return null;
      const failure = createActionExecuteFailureError(result);
      // The Home opened this row for this person and the read then refused its kind. Only the header leaves, so the
      // page can open the kind's own destination there; a row the Home withholds is `not_found` above.
      if (result.errorCode === 'artifact_kind_internal' && artifact?.isDecrypted) {
        throw Object.assign(failure, { kindHeader: artifact.rawHeader ?? artifact.header });
      }
      throw failure;
    }
    return artifact ? account.prepareArtifactView(artifact, signal) : null;
  }, 'artifact.get');
}

/**
 * Admit `discussion.attachment.read` through the canonical UI Action executor before executing
 * the direct binary preview read on the same captured Account lifetime.
 */
export async function executeAdmittedDiscussionAttachmentDirectRead<TResult>(
  input: Readonly<{ discussionId: string; messageId: string; blobId: string; throughSeq?: number }>,
  scope: Readonly<{ serverId: string; accountId: string }>,
  signal: AbortSignal | undefined,
  read: (account: LazyActionAccountContext) => Promise<TResult>,
): Promise<
  | Readonly<{ kind: 'read'; value: TResult }>
  | Readonly<{ kind: 'settled'; result: ActionExecuteResult }>
  | Readonly<{ kind: 'fallback' }>
> {
  if (readPreCaptureDemoExecutor() || getCurrentAuth()?.credentialAuthorityKind === 'api_token') {
    return { kind: 'fallback' };
  }
  try {
    return await withDefaultActionExecuteContext({}, {
      serverId: scope.serverId,
      expectedAccountId: scope.accountId,
      ...(signal ? { signal } : {}),
    }, async (executor, account) => {
      const capturedContext: ActionExecutorContext = {
        surface: 'ui',
        serverId: scope.serverId,
        ...(account.serverIdentityId ? { serverIdentityId: account.serverIdentityId } : {}),
        runtimeAccountId: account.accountId,
        ...(signal ? { signal } : {}),
      };
      const prepared = await executor.prepare('discussion.attachment.read', input, capturedContext);
      account.assertCurrent();
      throwIfAborted(signal);
      if (prepared.kind === 'settled') return { kind: 'settled' as const, result: prepared.result };
      const value = await read(account);
      account.assertCurrent();
      throwIfAborted(signal);
      return { kind: 'read' as const, value };
    }, 'discussion.attachment.read');
  } catch (error) {
    const failure = isActionAccountScopeChangedError(error)
      ? { ok: false as const, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' }
      : error instanceof AccountStorageCurrentnessUnavailableError
        ? { ok: false as const, errorCode: error.code, error: error.message }
      : error instanceof ActionAdmissionHomeUnreachableError
        ? { ok: false as const, errorCode: 'server_unreachable', error: 'server_unreachable' }
      : null;
    if (failure) return { kind: 'settled', result: failure };
    throw error;
  }
}

/** Trusted native main-to-presenter continuation. The original Action already passed admission. */
export async function executeAdmittedDesktopAppWindowAction(
  actionId: ActionId,
  input: unknown,
  context: UiActionExecutorContext & Readonly<{ serverId: string }>,
  options: import('./desktopAppWindowActionDispatch').DesktopAppWindowActionOptions = {},
): Promise<ActionExecuteResult> {
  const local = readPreCaptureDemoExecutor(options);
  if (local) return local.execute(actionId, input, context);
  return withDefaultActionExecuteContext({ ...options, admittedClientActionId: actionId }, { ...context, serverId: context.serverId },
    (executor, account) => executor.executeAdmittedClientAction(actionId, input,
      { ...context, runtimeAccountId: account.accountId }), actionId);
}

/** Execute through the complete UI Action owner while borrowing an already-captured Account lifetime. */
export async function executeDefaultActionInCapturedAccount(
  account: LazyActionAccountContext,
  actionId: ActionId,
  input: unknown,
  context?: UiActionExecutorContext,
) {
  const local = readPreCaptureDemoExecutor();
  if (local) return local.execute(actionId, input, context);
  const execute = async (signal?: AbortSignal) => {
    assertExpectedActionAccount(account, context);
    const admission = await readActionAdmissionSettings(account, actionId, signal);
    account.assertCurrent();
    throwIfAborted(signal);
    const { archiveOperation, ...actionContext } = context ?? {};
    const archiveInvocation = createSessionArchiveInvocation(actionId, input, archiveOperation, account.serverId, context?.defaultSessionId);
    const admittedContext = {
      ...actionContext,
      signal,
      serverId: account.serverId,
      ...(account.serverIdentityId ? { serverIdentityId: account.serverIdentityId } : {}),
      runtimeAccountId: account.accountId,
    };
    account.assertCurrent();
    throwIfAborted(signal);
    try {
      const result = await buildDefaultActionExecutor({ archiveInvocation }, { account, ...admission }).execute(actionId, input, admittedContext);
      account.assertResultCurrent(getActionSpec(actionId).sideEffectClass);
      return result;
    } finally {
      finishSessionArchiveInvocation(archiveInvocation);
    }
  };
  return execute(context?.signal);
}

/** Read-only drag admission borrows the complete Action dependency composition and exact Account lifetime. */
export async function readDefaultWidgetMovementAdmission(ref: WidgetInstanceRefV1, surface: WidgetSurfaceRefV1, signal?: AbortSignal, widgetAreaContext?: ActionExecutorContext['widgetAreaContext']) {
  // The destination Account owns the layout, not necessarily the signed-in editor.
  // Capture the real invoking Account through the same Action context as execution.
  return withDefaultActionExecuteContext(undefined, { serverId: surface.serverId, signal },
    executor => executor.readWidgetMovementAdmission(ref, surface, { surface: 'ui', serverId: surface.serverId, signal, ...(widgetAreaContext ? { widgetAreaContext } : {}) }));
}

/** Sharing reviews reuse the admitted input descriptor with the same complete host composition. */
export async function readDefaultWidgetShareInputDescriptorV1(input: Readonly<{
  ref: WidgetInstanceRefV1; instance: WidgetInstanceV1; scope: Readonly<{ serverId: string; accountId: string }>; signal?: AbortSignal;
}>) {
  return withDefaultActionExecuteContext(undefined, { ...input.scope, expectedAccountId: input.scope.accountId, signal: input.signal },
    executor => executor.readWidgetInputDescriptor({ ref: input.ref, instance: input.instance, admission: 'configuration',
      context: { surface: 'ui', serverId: input.scope.serverId, signal: input.signal }, signal: input.signal }));
}

/** The Session a caller named without its Home. */
function readActionInvocationSessionId(actionId: ActionId, input: unknown, context?: UiActionExecutorContext): string | null {
    const spec = getActionSpec(actionId);
    const target = spec.sessionTarget;
    const defaultsToSession = getActionContextualDefaults(spec, input)?.sessionId === 'current_session';
    const field = target ? (target.cardinality === 'one' ? target.field : undefined)
        : defaultsToSession ? 'sessionId' : undefined;
    if (!field) return null;
    const record = readRecord(input);
    // A name can resolve on a different Home from an unqualified id.
    if (readNonEmptyString(record.sessionTitle)) return null;
    const operand = readActionSessionTargetField(record, field);
    return readNonEmptyString(operand === undefined && field === 'sessionId' && defaultsToSession
        ? context?.defaultSessionId : operand) ?? null;
}

/** A Session known on several Homes says so, because the caller can choose one; any other unknown Home is unavailable. */
function refuseUnresolvedActionSessionHome(actionId: ActionId, input: unknown, context?: UiActionExecutorContext): ActionExecuteFailure {
    const candidates = listSessionAddressesForSessionIdFromLocalState(storage.getState(),
        readActionInvocationSessionId(actionId, input, context) ?? '');
    return candidates.length > 1 ? projectSessionReferenceFailure({ kind: 'ambiguous', candidates })
        : { ok: false, errorCode: 'target_unavailable', error: 'target_unavailable' };
}

/** A null result means the declared bare Session has no uniquely known Home. */
export function resolveDefaultActionInvocationServerId(
    actionId: ActionId,
    input: unknown,
    context?: UiActionExecutorContext,
    resolveSessionHome = resolveServerIdForSessionIdFromLocalCache,
): string | null | undefined {
    if (context?.serverId) return context.serverId;
    const spec = getActionSpec(actionId);
    const declaredServerId = spec.invocationServerIdForInput?.(input);
    if (declaredServerId !== undefined) return declaredServerId;
    const sessionId = readActionInvocationSessionId(actionId, input, context);
    if (sessionId) return resolveSessionHome(sessionId);
    return (isRoleActionIdV1(actionId) || (context?.surface ?? 'ui') === 'ui')
      ? getActiveServerAccountScope()?.serverId : undefined;
}

async function resolveNativeManagedAction(actionId: ActionId, input: unknown, account: LazyActionAccountContext,
  context?: ActionExecutorContext, opts?: DefaultActionExecutorOptions,
  reviewedManagedMachine?: ManagedMachineReadSnapshotV1): Promise<Readonly<{ actionId: ManagedMachineActionIdV1;
    retainedMachine?: ManagedMachineActionOutputV1<'machines.managed.get'> }> | ActionExecuteFailure | null> {
  // An admitted replay retains its existing strict approval custody. Ordinary
  // relay ingress cannot consume a local Artifact's bypass proof.
  if (opts?.admittedClientActionId) return null;
  // Retained control runs where the resource's controller lives. The static
  // Account placement also covers resources without a controller.
  if (isManagedMachineRetainedControlAction(actionId, input)) {
    // Other surfaces retain their existing Account Action admission path.
    if (context?.surface && context.surface !== 'ui' && context.surface !== 'voice') return null;
    const parsed = ManagedMachineActionInputSchemasV1[actionId].safeParse(input);
    if (!parsed.success) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
    try {
      const reviewed = actionId === 'machines.managed.delete' && reviewedManagedMachine
        ? { read: readManagedMachineReadForSnapshot(reviewedManagedMachine) } : undefined;
      const reviewedRow = reviewed?.read && unwrapManagedMachineReadV1(reviewed.read);
      // A list row never says how to reach somebody else's managing machine; the full read does.
      const lacksControllerAccess = reviewedRow && reviewedRow.custodianAccountId !== account.accountId && !reviewedRow.controllerAccess;
      const readMachine = () => createManagedMachineActionClient({ request: account.request }).execute('machines.managed.get', {
        homeId: parsed.data.homeId,
        managedId: 'managedMachineId' in parsed.data ? parsed.data.managedMachineId : parsed.data.managedId,
      }, { signal: account.invocationSignal });
      const retainedMachine = !reviewed ? await readMachine() : !lacksControllerAccess ? reviewed.read
        : await readMachine().catch((error: unknown) => {
          // Someone who reaches the managing machine from their own list needs only the reviewed row.
          if (account.invocationSignal?.aborted) throw error;
          return reviewed.read;
        });
      account.assertCurrent();
      if (!retainedMachine) return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
      const structural = unwrapManagedMachineReadV1(retainedMachine);
      return structural.controller ? { actionId, retainedMachine } : null;
    } catch (error) {
      if (!(error instanceof ManagedMachineActionError)) throw error;
      // The Account control owner admits power without requiring the public Manage read.
      if (actionId === 'machines.managed.power.set' && error.code === 'permission_denied') return null;
      return { ok: false, errorCode: error.code, error: error.code };
    }
  }
  if (resolveActionExecutionPlacementForInput(getActionSpec(actionId), input, context?.actionCaller, context?.surface ?? 'ui') === 'account') return null;
  const parsed = ManagedMachineActionIdV1Schema.safeParse(actionId);
  return parsed.success && parsed.data !== 'machines.managed.list'
    && parsed.data !== 'machines.managed.birth.get'
    && parsed.data !== 'machines.managed.get' && parsed.data !== 'machines.managed.cancel'
    && parsed.data !== 'machines.managed.setup.skip'
    && parsed.data !== 'machines.managed.references.get' ? { actionId: parsed.data } : null;
}

function executeManagedNativeActionWithApprovalObservation(params: Readonly<{
  actionId: ManagedMachineActionIdV1;
  requestId: string;
  serverId: string;
  accountId: string;
  execute: () => Promise<ActionExecuteResult>;
}>): Promise<ActionExecuteResult> {
  return new Promise<ActionExecuteResult>((resolve, reject) => {
    let settled = false;
    let unsubscribe = () => {};
    const finish = (result: ActionExecuteResult) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      resolve(result);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      reject(error);
    };
    const stop = subscribeActionOperationByRequestId({
      requestId: params.requestId,
      serverId: params.serverId,
      accountId: params.accountId,
      onUpdate: operation => {
        const approval = operation.state === 'running' && operation.actionId === params.actionId
          && operation.progress?.kind === 'phase' ? operation.progress.approval : undefined;
        if (approval?.kind !== 'approval_request_created' || approval.actionId !== params.actionId) return;
        finish({ ok: true, result: approval });
      },
    });
    unsubscribe = stop;
    if (settled) unsubscribe();
    void params.execute().then(finish, fail);
  });
}

export function createDefaultActionExecutor(opts?: DefaultActionExecutorOptions): DefaultActionExecutor {
  const local = readPreCaptureDemoExecutor(opts);
  if (local) return local;
  const reviewLinkRegistries = new Map<string, ReviewLinkMaterialRegistryV1>();
  const resolveAccountReviewLinkMaterialRegistry = (account: LazyActionAccountContext) => {
    const scopeKey = `${account.serverId}\0${account.accountId}`;
    let registry = reviewLinkRegistries.get(scopeKey);
    if (!registry) {
      registry = createReviewLinkMaterialRegistry();
      reviewLinkRegistries.set(scopeKey, registry);
    }
    return registry;
  };
  const executorOpts: DefaultActionExecutorOptions = {
    ...opts,
    resolveAccountReviewLinkMaterialRegistry: opts?.resolveAccountReviewLinkMaterialRegistry ?? resolveAccountReviewLinkMaterialRegistry,
  };
  let unscoped: ReturnType<typeof buildDefaultActionExecutor> | undefined;
  const ordinary = () => unscoped ?? (unscoped = buildDefaultActionExecutor(executorOpts));
  const apiTokenTransport = async (context?: ActionExecutorContext) => {
    if (!opts?.apiTokenAction && getCurrentAuth()?.credentialAuthorityKind !== 'api_token') return null;
    const presentation = captureAppActionAutomationPresentation(context);
    if (opts?.apiTokenAction) return { transport: opts.apiTokenAction, presentation };
    const scoped = (await import('@/sync/sync')).sync.getEmbedSessionRequestContext();
    if (!scoped || !scoped.isCurrent()) throw new Error('action_account_scope_changed');
    const transport: ApiTokenActionTransport = {
      request: scoped.request, target: { kind: 'session', sessionId: scoped.sessionId }, onActionAcknowledged: scoped.onActionAcknowledged,
    };
    return { transport, presentation, scoped };
  };
  const apiTokenComposerSubmissionFailure = (actionId: ActionId) =>
    actionId === 'session.message.send' && opts?.sessionMessageComposerSubmission
      // Session-scoped token transport cannot acquire the Account/Machine
      // source custody required by the private target-preparation adapter.
      ? { ok: false as const, errorCode: 'session_input_target_unavailable', error: 'session_input_target_unavailable',
          failureCause: projectActionFailureCauseV1(undefined, 'session.message.api_token_attachment_custody') }
      : null;
  const accountScopeFailure = (error: unknown) => isActionAccountScopeChangedError(error)
    ? { ok: false as const, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' }
    : error instanceof AccountStorageCurrentnessUnavailableError
      ? { ok: false as const, errorCode: error.code, error: error.message }
    : error instanceof ActionAdmissionHomeUnreachableError
      ? { ok: false as const, errorCode: 'server_unreachable', error: 'server_unreachable' }
      : null;
  const executeAction = async (actionId: ActionId, input: unknown, context?: UiActionExecutorContext, confirmInFlow = false): Promise<ActionExecuteResult> => {
    const authorInput = actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 ? opts?.sessionMessageAuthoringInput : undefined;
    const prepareAuthoredInput = (settings?: ActionAdmissionSettings['settings']) => {
      if (!authorInput) return { ok: true as const, input };
      const value = authorInput(settings);
      if (!confirmInFlow) return { ok: true as const, input: value };
      const parsed = getActionSpec(actionId).inputSchema.safeParse(value);
      return parsed.success ? { ok: true as const, input: parsed.data }
        : actionInputValidationFailure(parsed.error);
    };
    if (confirmInFlow && !authorInput) {
      const parsed = getActionSpec(actionId).inputSchema.safeParse(input);
      if (!parsed.success) return actionInputValidationFailure(parsed.error);
      input = parsed.data;
    }
    const { openRoute, archiveOperation, reviewedManagedMachine, voiceSpeechSource, managedMachineGetBatchMember,
      deliverDeploymentInventoryArtifacts, workflowTriggerArmingPreset, newWorkflowTriggerId, debounceRegistryQuery, ...actionContext } = context ?? {};
    const custodyFailure = opts?.filesystemActionDelivery?.actionId === actionId ? null : resolveUiFilesystemTransferCustodyFailure(actionId, input);
    if (custodyFailure) return custodyFailure;
    const api = await apiTokenTransport(context);
    if (api) {
      if (actionId === SESSION_USER_ACTION_ANSWER_ACTION_ID_V1 && api.scoped?.accountMode === 'e2ee') {
        const { scoped } = api;
        if (resolveSessionIdFromInput(input, actionContext) !== scoped.sessionId || !scoped.isCurrent()) {
          return { ok: false, errorCode: 'action_account_scope_changed', error: 'action_account_scope_changed' };
        }
        // The frame only has its Session key. Home authorizes the child on the Session RPC.
        return await ordinary().execute(actionId, input, { ...actionContext, serverId: scoped.serverId }).then(api.presentation.settled);
      }
      const failure = apiTokenComposerSubmissionFailure(actionId);
      if (failure) return failure;
      const prepared = prepareAuthoredInput();
      return prepared.ok ? await executeApiTokenAction(api.transport, actionId, prepared.input, actionContext).then(api.presentation.settled) : prepared;
    }
    const serverId = resolveDefaultActionInvocationServerId(actionId, input, context, opts?.resolveServerIdForSessionId);
    if (serverId === null) return refuseUnresolvedActionSessionHome(actionId, input, context);
    if (!serverId) {
      const prepared = prepareAuthoredInput();
      return prepared.ok ? await (confirmInFlow ? ordinary().executeConfirmed : ordinary().execute)(actionId, prepared.input, actionContext) : prepared;
    }
    // The stored verdict may be older than the Home's return. A Send asks the Home before it is refused.
    if (actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && isHomeKnownUnreachable(serverId)) {
      await apiSocket.recheckHome();
      if (isHomeKnownUnreachable(serverId)) return { ok: false, errorCode: 'server_unreachable', error: 'server_unreachable' };
    }
    try {
      const execute = (signal?: AbortSignal) => withDefaultActionExecuteContext(executorOpts, { ...actionContext, signal, openRoute, archiveOperation, voiceSpeechSource,
        managedMachineGetBatchMember, deliverDeploymentInventoryArtifacts, workflowTriggerArmingPreset, newWorkflowTriggerId, debounceRegistryQuery,
        archiveInput: input, serverId }, async (executor, account, settings) => {
        if (authorInput) {
          const prepared = prepareAuthoredInput(settings);
          if (!prepared.ok) return prepared;
          input = prepared.input;
        }
        const native = await resolveNativeManagedAction(actionId, input, account, actionContext, opts, reviewedManagedMachine);
        if (native && 'ok' in native) return native;
        const actionRequestId = native || confirmInFlow ? actionContext.actionRequestId ?? randomUUID() : actionContext.actionRequestId;
        const capturedContext = {
          ...actionContext,
          signal,
          serverId,
          ...(actionRequestId ? { actionRequestId } : {}),
          ...(account.serverIdentityId ? { serverIdentityId: account.serverIdentityId } : {}),
          runtimeAccountId: account.accountId,
        };
        account.assertCurrent();
        throwIfAborted(signal);
        if (!native) return await (confirmInFlow ? executor.executeConfirmed : executor.execute)(actionId, input, capturedContext);
        return await executor.executeNativeManagedAction(native.actionId, input, capturedContext, confirmInFlow, native.retainedMachine, true);
      }, actionId);
      return await execute(actionContext.signal);
    } catch (error) {
      const failure = accountScopeFailure(error);
      if (failure) return failure;
      throw error;
    }
  };
  return {
    previewSessionTargets: async (target, context, readInputs) => {
      const serverId = context?.serverId;
      if (!serverId || await apiTokenTransport()) return { coverage: 'unavailable', addresses: [], error: 'session_target_unavailable' };
      try {
        return await withDefaultActionExecuteContext(opts, { ...context, serverId }, (executor, account) =>
          executor.previewSessionTargets(target, { ...context, serverId, runtimeAccountId: account.accountId }), undefined, readInputs);
      } catch (error) {
        const failure = accountScopeFailure(error);
        return { coverage: 'unavailable', addresses: [], error: failure?.errorCode ?? 'session_target_unavailable' };
      }
    },
    execute: executeAction,
    executeConfirmed: (actionId, input, context) => executeAction(actionId, input, context, true),
    prepare: async (actionId, input, context, options) => {
      const { openRoute, archiveOperation, reviewedManagedMachine, voiceSpeechSource, ...actionContext } = context ?? {};
      const custodyFailure = opts?.filesystemActionDelivery?.actionId === actionId ? null : resolveUiFilesystemTransferCustodyFailure(actionId, input);
      if (custodyFailure) return { kind: 'settled', result: custodyFailure };
      const api = await apiTokenTransport(context);
      if (api) {
        const failure = apiTokenComposerSubmissionFailure(actionId);
        let result: Promise<ActionExecuteResult> | undefined;
        return failure ? { kind: 'settled', result: failure }
          : { kind: 'ready', invocation: { run: () => result ??= executeApiTokenAction(api.transport, actionId, input, actionContext).then(api.presentation.settled) } };
      }
      const serverId = resolveDefaultActionInvocationServerId(actionId, input, context, opts?.resolveServerIdForSessionId);
      if (serverId === null) return { kind: 'settled', result: refuseUnresolvedActionSessionHome(actionId, input, context) };
      if (!serverId) return await ordinary().prepare(actionId, input, actionContext, options);
      const account = await captureLazyActionAccountContext(serverId, context?.signal);
      const archiveInvocation = createSessionArchiveInvocation(actionId, input, archiveOperation, account.serverId, context?.defaultSessionId);
      try {
        assertExpectedActionAccount(account, context);
        const { settings } = await readActionAdmissionSettings(account);
        account.assertCurrent();
        throwIfAborted(context?.signal);
        const listContributedActionDefinitions = actionContext.contributedActionInvocation?.listContributedActionDefinitions ?? opts?.listContributedActionDefinitions;
        const executor = buildDefaultActionExecutor({ ...executorOpts, archiveInvocation,
          ...(voiceSpeechSource ? { voiceSpeechSource } : {}),
          ...(listContributedActionDefinitions ? { listContributedActionDefinitions } : {}),
          ...(openRoute ? { openRoute } : {}) }, { account, settings });
        const native = await resolveNativeManagedAction(actionId, input, account, actionContext, opts, reviewedManagedMachine);
        if (native && 'ok' in native) {
          finishSessionArchiveInvocation(archiveInvocation);
          account.dispose();
          return { kind: 'settled', result: native };
        }
        const capturedContext = {
          ...actionContext,
          serverId,
          ...(native ? { actionRequestId: actionContext.actionRequestId ?? randomUUID() } : {}),
          ...(account.serverIdentityId ? { serverIdentityId: account.serverIdentityId } : {}),
          runtimeAccountId: account.accountId,
        };
        const preferenceFailure = resolveActionOriginationPreferenceFailureV1(actionId, {
          managedMachineCreationEnabled: settings.managedMachineCreationEnabled,
        });
        let prepared: import('@happier-dev/protocol/actions/executor/types').ActionPrepareResult;
        if (native) {
          if (preferenceFailure) prepared = { kind: 'settled', result: preferenceFailure };
          else if (options?.reviewOnly) {
            const review = await executor.prepare(actionId, input, capturedContext, options);
            prepared = review.kind === 'ready' ? { ...review, invocation: { run: async () =>
              await executor.executeNativeManagedAction(native.actionId, review.operation?.normalizedInput ?? input, capturedContext, false, native.retainedMachine) } } : review;
          } else prepared = { kind: 'ready', invocation: {
            run: async () => await executor.executeNativeManagedAction(native.actionId, input, capturedContext, false, native.retainedMachine),
          } };
        } else prepared = await executor.prepare(actionId, input, capturedContext, options);
        account.assertCurrent();
        account.dispose();
        if (prepared.kind === 'settled') {
          finishSessionArchiveInvocation(archiveInvocation);
          return prepared;
        }
        let result: ReturnType<typeof prepared.invocation.run> | undefined;
        return {
          kind: 'ready',
          ...(prepared.operation ? { operation: prepared.operation } : {}),
          invocation: {
            run: () => {
              result ??= account.runPrepared(async () => {
                try { return await prepared.invocation.run(); }
                finally { finishSessionArchiveInvocation(archiveInvocation); }
              }, getActionSpec(actionId).sideEffectClass);
              return result;
            },
          },
        };
      } catch (error) {
        finishSessionArchiveInvocation(archiveInvocation);
        account.dispose();
        const failure = accountScopeFailure(error);
        if (failure && options?.reviewOnly && actionId === WIDGET_GROUP_ADD_ACTION_ID_V1
          && (error instanceof ActionAdmissionHomeUnreachableError
            || error instanceof AccountStorageCurrentnessUnavailableError && error.reason === 'unreachable')) {
          return { kind: 'settled', result: createWidgetAreaReadFailureV1(failure.errorCode) };
        }
        if (failure) return { kind: 'settled', result: failure };
        logPluginSurfaceDiagnostic({ pluginId: null, contributionId: null, surfaceId: null }, {
          kind: 'action_prepare_failed', actionId,
          ...(context?.actionRequestId ? { requestId: context.actionRequestId } : {}),
          failureDiagnostic: readActionOutputDiagnostic(withActionFailureCauseDiagnostic({}, error, 'action.prepare')),
        });
        throw error;
      }
    },
    replayApprovedApprovalRequest: async (args) => {
      const api = await apiTokenTransport();
      if (api) return { ok: false, effectAttempted: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
      return await ordinary().replayApprovedApprovalRequest(args);
    },
  };
}
import { createVoiceAgentSettingsCatalogReader } from './voiceAgentSettingsCatalog';
import { createLegacyVoiceChatSelectionPreparer } from '@/sync/ops/settings/legacyVoiceChatImport';
import { createWidgetAreaActionDepsV1, prepareWidgetAreaSharingV1 } from './widgetAreaActionDeps';
