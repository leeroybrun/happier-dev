import { AutomationRunNowBodyV1Schema } from '@happier-dev/protocol/automations/automationApiV3';
import {
    SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1, isSharedArtifactFolderActionIdV1,
} from '@happier-dev/protocol/prompts/library/artifactFolderActionIdsV1';
import { ARTIFACT_SHARED_FOLDER_ACTION_OPERATIONS_V1 } from '@happier-dev/protocol/artifacts/artifactSharedFolderV1';
import { readExternalSessionCloudActionScopeV1, createDeploymentEnvironmentContentArtifactIdV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ACCOUNT_UPGRADE_REQUIRED_REASON, PRESET_NEEDS_MANAGING_COMPUTER_REASON, PQ_ACCOUNT_FOREIGN_MACHINE, createAccountUpgradeRequiredFailure, createPqAccountForeignMachineFailure } from '@happier-dev/protocol/sessions/creation/sessionMachineEncryptionAdmission';
import { manifest as klipyManifest } from '@happier-dev/plugins-klipy';
import { readKlipyHomeMediaRequestV1 } from '@happier-dev/protocol/plugins/contributions/media-source';
import type { ArtifactContentReadAdmission, ArtifactFullReadResult } from '@/app/artifacts/artifactAccessService';
import { findActionSpec, isWorkflowStepActionSpecV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { requestsNotificationChannelOptionsV1 } from '@happier-dev/protocol/actions/notificationChannelOptions';
import { isWidgetSessionBoardRootActionIdV1, WIDGET_CATALOG_LIST_ACTION_ID_V1, WIDGET_SNAPSHOT_POST_ACTION_ID_V1 } from '@happier-dev/protocol/widgets/instanceIdsV1';
import { PluginAvailabilityActionHttpPathsV1, PluginAvailabilityMaterializationsReadActionInputV1Schema } from '@happier-dev/protocol/plugins/availability/actions';
import { ACTION_OPTIONS_RESOLVE_ACTION_ID_V1, isPersonSignedSessionControlActionIdV1, isWorkspaceSyncConflictInspectActionIdV1, isWorkspaceSyncConflictResolveActionIdV1, MACHINE_LIST_ACTION_ID_V1, EXTERNAL_SESSION_CANDIDATES_LIST_ACTION_ID_V1, SESSION_TURN_CANCEL_ACTION_ID_V1, STORE_ADOPT_ACTION_ID_V1, isLiveAgentInventoryActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { TELEMETRY_FUNNEL_SET_ACTION_ID_V1, TELEMETRY_REGRESSIONS_COMPARE_COLLECTOR_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { HOSTED_ANALYTICS_QUERY_PATH_V1, HostedAnalyticsQueryInputV1Schema } from '@happier-dev/protocol/deployments/hostedAnalyticsQueryV1';
import { readContributedActionMachineAdmissionV1 } from '@happier-dev/protocol/actions/contributedActionMachineAdmissionV1';
import { isContributedActionRoot, formatQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { MACHINE_REMOVE_ACTION_ID_V1, MACHINE_REPLACEMENT_SET_ACTION_ID_V1, MACHINE_REPLACEMENT_CLEAR_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineConnectionActionIdsV1';
import { MACHINE_REBOOT_ACTION_IDS } from '@happier-dev/protocol/machines/rebootActionIdsV1';
import { isManagedReferenceCensusActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { MachineDeploymentReferencesInputV1Schema } from '@happier-dev/protocol/machines/machineReferenceCensusV1';
import { machinePoolActionEndpointPathV1 } from '@happier-dev/protocol/machines/pools/actionsV1';
import { MACHINE_POOL_RESOLVE_ACTION_ID_V1, MACHINE_POOL_CREATE_ACTION_ID_V1, MACHINE_POOL_GET_ACTION_ID_V1, MACHINE_POOL_LIST_ACTION_ID_V1, MACHINE_POOL_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/pools/actionIdsV1';
import { MachinePoolGetInputV1Schema, MachinePoolListInputV1Schema } from '@happier-dev/protocol/machines/pools/v1';
import { isSessionSpawnHomeDefaultsReadEffectV1 } from '@happier-dev/protocol/actions/actionIds';
import { decodeMachineStoredContent } from '@/storage/sessionMachineStoredContent';
import { PLUGIN_COLLECTION_SHARING_ACTION_IDS_BY_OPERATION_V1 as collectionSharingIds,
    isPluginCollectionSharingActionIdV1 } from '@happier-dev/protocol/plugins/data/collectionSharingActionIdsV1';
import { PLUGIN_COLLECTION_CONTRACT_HTTP_PATH_V1, PLUGIN_COLLECTION_FORGET_HTTP_PATH_V1, PLUGIN_COLLECTION_GET_HTTP_PATH_V1,
    PLUGIN_COLLECTION_MUTATION_HTTP_PATH_V1, PLUGIN_COLLECTION_QUERY_HTTP_PATH_V1, PluginCollectionContractReadRequestV1Schema,
    PluginCollectionForgetRequestV1Schema, PluginCollectionGetRequestV1Schema, PluginCollectionMutationRequestV1Schema,
    PluginCollectionQueryRequestV1Schema } from '@happier-dev/protocol/plugins/data/collectionsV1';
import { PluginAccountStorageMutationRequestV1Schema } from '@happier-dev/protocol/plugins/data/accountKvV1';
import { readPluginAccountStorageHttpPathPluginId } from '@/app/api/routes/account/registerPluginAccountStorageRoutes';
import { PLUGIN_COLLECTION_SHARING_HTTP_PATHS_V1 as collectionSharingPaths,
    PluginCollectionSharingAddressV1Schema, PluginCollectionSharingGetRequestV1Schema,
    PluginCollectionSharingListRequestV1Schema, PluginCollectionSharingPutRequestV1Schema,
    PluginCollectionSharingSetGrantRequestV1Schema, PluginCollectionSharingRevokeGrantRequestV1Schema,
    PluginCollectionSharingCensusRequestV1Schema, PluginCollectionSharingCommitKeysRequestV1Schema,
} from '@happier-dev/protocol/plugins/data/collectionSharingV1';
import { readHomeLoginEligibilityEnv } from '@/app/home/settings/homeSettings';
import { isDiscussionRecipientPreparationActionId } from '@/app/discussions/discussionRecipientPreparationActionIds';
import { ReviewCommentActionIdV1Schema } from '@happier-dev/protocol/reviews/comments/actions';
import { ReviewCommentCommitMutationRequestV1Schema, ReviewCommentPrepareMutationRequestV1Schema } from '@happier-dev/protocol/reviews/comments/mutation';
import { isExecutionRunStartRpcPurpose } from '@happier-dev/protocol/actions/actionSpecs';
import { bindHomeDomainActionHttpRequestV1, homeDomainActionHttpWireInputSchemaV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { TEAM_GROUP_CREATE_ACTION_ID_V1, isTeamGroupUpdateActionIdV1 } from '@happier-dev/protocol/teams/actionIdsV1';
import { TEAM_CREDENTIAL_SHARES_KV_KEY_V1 } from '@happier-dev/protocol/teams/credentials/shareRecordV1';
import { buildItemSharesKvKeyV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { TEAM_CREDENTIAL_CREATE_ACTION_ID_V1, TEAM_CREDENTIAL_DELETE_ACTION_ID_V1, TEAM_CREDENTIAL_UPDATE_ACTION_ID_V1, TEAM_CREDENTIAL_GET_ACTION_ID_V1,
    TEAM_CREDENTIAL_ENTITLED_LIST_ACTION_ID_V1, isTeamCredentialRetainedLabelActionIdV1 } from '@happier-dev/protocol/teams/credentials/actionIdsV1';
import { TEAM_CREDENTIAL_ACTION_PATHS_V1 } from '@happier-dev/protocol/teams/credentials/actionsV1';
import { TeamCredentialResourceReadInputV1Schema } from '@happier-dev/protocol/teams/credentials/resourceV1';
import { MachinePresetActionInputSchemasV1, MACHINE_PRESET_PREPARE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/machinePresetActionsV1';
import { isMachinePresetFiniteOperationActionIdV1, MACHINE_PRESET_ARCHIVE_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/machinePresetActionIdsV1';
import { MACHINE_ISOLATION_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineIsolationActionIdsV1';
import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, REVIEW_NEW_ROUND_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1, WORKFLOW_RUN_GET_ACTION_ID_V1, WORKFLOW_DEFINITION_UPDATE_ACTION_ID_V1, isAccountApiTokenLabelActionIdV1, isReviewInitialRunActionIdV1, isReviewRecordWriteActionIdV1, isReviewScmPreparationEffectV1, isWorkflowProjectTrustReadActionIdV1, isWorkflowRunActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { isAccountApiTokenApprovalProfileActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { deriveAdmittedDetachedReviewIdV1 } from '@happier-dev/protocol/reviews/reviewStart';
import { APPROVAL_ARTIFACT_KINDS_V1, isApprovalArtifactSubjectIndexedKindV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { isManagedCreationContinuationRootV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isSessionOrganizationTagDisplayActionIdV1 } from '@happier-dev/protocol/actions/actionIds';
import { ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1, ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1, ACCOUNT_ENCRYPTION_SEAL_RECIPIENT_V1 } from '@happier-dev/protocol/account/encryptionMode';
import { isAccountEncryptionCurrentnessHttpRead } from './accountEncryptionCurrentnessHttpRead';
import { isHomeKeptRunStartV1, isOwnSessionTargetRootV1, isProtectedForeignApiTokenSessionSendV1 } from '@happier-dev/protocol/actions/externalActionBindingAuthority';
import { AUTOMATION_SESSION_SEND_SELECTION_HTTP_PATH_V1 } from '@happier-dev/protocol/automations/automationActionTriggerV1';
import { PRIVATE_LABEL_RECIPIENT_CENSUS_PATH, PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH, PrivateLabelRecipientCensusRequestV1Schema }
    from '@happier-dev/protocol/crypto/privateLabelRecipientCensusV1';
import { readAdmittedManagedCreationChildInTx, hasAdmittedManagedCreationRootInTx, readSelectedManagedCreationChildAdmission, readExternalActionManagedAcquireAdmission, type ManagedCreationChildAdmission } from './externalActionManagedAdmission';
import { readTeamCredentialActionHttpPurposeV1 } from '@happier-dev/protocol/teams/credentials/actionHttpPurposeV1';
import { PROVIDER_BROKER_OPEN_HTTP_PATH_V1, ProviderBrokerQuotaOpenRequestV4Schema, type ProviderBrokerQuotaOpenRequestV4 } from '@happier-dev/protocol/providers/brokerRouteGrantV1';
import { TeamCredentialDirectMaterialOpenRequestV1Schema, TeamCredentialDirectMaterialRouteParamsV1Schema } from '@happier-dev/protocol/teams/credentials/directMaterialV1';
import { isSessionStopChildEffectV1, isSessionStopPhaseRootV1 } from '@happier-dev/protocol/actions/sessionFolders';
import { ExternalActionManagedControlAdmissionV1Schema, isExternalActionRequestVersionAllowedForAccountModeV1,
    projectExternalActionDeploymentMetadataPublicInputV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { personalSavedSecretResourceMutationActionIdV1 } from '@happier-dev/protocol/account/settings/personalSavedSecretActionIdsV1';
import { PROJECT_READINESS_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/projectReadinessActionIdsV1';
import { WORKFLOW_RUN_STORAGE_HTTP_PATH } from '@happier-dev/protocol/workflows/workflowRunStorageV1';
import { isBackupReceiverSetupRunHttpPurpose, isMachineSetupCombinedRunHttpPurpose } from '@/app/auth/externalActionMachineSetupWorkflowPurpose';
import { MACHINE_RESOURCES_OUTCOMES_READ_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/machineResourcesActionIdsV1';
import { MACHINE_OUTCOME_SUMMARY_PREFIX } from '@happier-dev/protocol/machines/resources/machineOutcomeSummaryV1';
import { readManagedBoundSessionHttpPurpose } from './externalActionManagedSessionPurpose';
import { isExternalActionConnectedAccountInventoryHttpPurpose, isManagedProvisionerCatalogHttpPurpose } from './externalActionConnectedAccountInventoryPurpose';
import { isExternalActionConnectedSubscriptionPriceHttpPurpose } from './externalActionConnectedMetadataPurpose';
import { isExternalActionConnectedCredentialPromotionHttpPurpose } from './externalActionConnectedCredentialPromotionPurpose';
import * as z from 'zod/mini';
import { HOME_AUTHORIZATION_FAILURE_PHASE_PREFIX_V1 } from '@happier-dev/protocol/actions/externalActionAuthorizationRefusalPhase';
import type { ExternalActionAuthorizationRefusalPhase } from '@happier-dev/protocol/actions/externalActionHttpError';
import { projectActionFailureCauseV1, type ActionExecuteFailure, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { ArtifactReadBatchHttpInputV1Schema, ArtifactReadHeadersBatchInputV1Schema, ArtifactTemplateAcceptedVersionInputV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ArtifactSignedInLinkCreateRequestV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { MachineReadBatchRequestV1Schema } from '@happier-dev/protocol/machines/machineReadBatchV1';
import { isBotTemplateCopyOrUpdateActionIdV1, isBotTemplateRestrictedPatHttpPurposeRootActionIdV1 } from '@happier-dev/protocol/bots/templates/botTemplateActionIdsV1';
import { hasDeploymentReceiptContentV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { readDeploymentConfigurationDefaultsAdmission } from '@/app/deployments/deploymentConfigurationDefaultsAdmission';
import { openDeploymentPreviewArtifactRead } from '@/app/deployments/deploymentPreviewArtifactAdmission';
import { readDeploymentDatabaseReadAccessBindingChildV1, readDeploymentDatabaseReadAccessSetupV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { isDeploymentReadActionIdV1, isDeploymentPreparationActionIdV1,
    deploymentPreparationOperationForActionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readDeploymentDatabaseEnvironmentControllerInTx, readDeploymentReadAuthorizationInTx, readAdmittedRegistryAppUpdateScopeInTx,
    readAdmittedDeploymentReadScopeInTx, readAdmittedProjectReadinessScopeInTx, readDeploymentTargetAuthorizationInTx } from '@/app/deployments/deploymentReadAuthorization';
import { loadDeploymentEnvironmentInTx } from '@/app/deployments/deploymentEnvironmentService';
import { hasReceiptLinkGrantInTx } from '@/app/artifacts/artifactSourceReaders';
import { liveDeploymentTargetLinkWhere } from '@/app/deployments/deploymentTargetLinkReadService';
import { readDeploymentReviewedSetupHttpPurpose } from '@/app/deployments/deploymentReviewedChildAuthorization';
import { admitDeploymentMachineInTx, canDeployDeploymentEnvironment } from '@/app/deployments/deploymentAdmission';
import { readDeploymentAcceptedExecution, readAcceptedDeploymentReceiptInTx, deploymentInProgressStates, type DeploymentReceiptContinuation } from '@/app/deployments/deploymentAcceptedExecution';
import { isDeploymentEnvironmentRemoval } from '@/app/deployments/deploymentLiveReferences';
import { isDeploymentWorkspaceListHttpPurpose, isDeploymentPreparationHttpPurposeInTx, readDeploymentPreparationSourceHttpPurposeInTx, readAdmittedDeploymentScopeInTx, isDeploymentReadOperandInAdmittedScopeInTx, isDeploymentEnvironmentHttpReadInAdmittedScopeInTx, readDeploymentSourceReadOperands, type DeploymentPreparationSourceRead,
    readDeploymentCreateHttpPurposeInTx, isDeploymentCreateHttpEffect, type DeploymentCreateHttpPurpose,
    readDeploymentTargetRetentionHttpPurpose, type DeploymentTargetRetentionHttpPurpose,
    readDeploymentLinkPreparationHttpPurpose,
    readDeploymentDomainPreparationHttpPurpose,
    readDeploymentDomainMaintenanceSourceInTx,
    readDeploymentEnvironmentContentPreparationHttpPurpose, readDeploymentEnvironmentSetupHttpPurpose,
    readDeploymentDatabaseReadAccessBindingHttpPurpose,
    readDeploymentDatabaseReadAccessCandidateReadHttpPurpose,
    isDeploymentMoveToRepositoryHttpEffect, readDeploymentMoveToRepositoryHttpPurpose,
    readDeclaredDeploymentPreparationHttpRead, readDeploymentPreparationHttpReadPurpose, readDeploymentReferenceHttpPurpose,
    readDeploymentReferenceServiceListInTx,
    isDeploymentCandidateMutationGuardRoute,
    isDeploymentCandidatePublicationHttpPurposeInTx,
    readAdmittedDeploymentCandidatePublicationInTx,
    readReviewedDeploymentCandidateArtifactPurpose,
    isDeploymentCandidatePublicationEffect,
    isSetupDeploymentPreparationReadEffect, readDeploymentPrivateCandidatePublicationHttpPurpose,
    readDeploymentRolloutRecoveryScope, readFailedDeploymentRolloutForRecoveryInTx,
    type DeploymentRolloutRecoveryScope, declaresEnvironmentScopedRead } from '@/app/deployments/deploymentPreparationAuthorization';
import { isScmRefineInputRpcPurposeV1, verifyScmRefineSavedSessionV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { ACTION_OPERATION_CANCEL_ACTION_ID_V1, ACTION_OPERATION_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/operations/actionIdsV1';
import { isProjectCheckoutRemovalActionIdV1, PROJECT_PREPARE_ACTION_ID_V1, PROJECT_SETUP_SET_ACTION_ID_V1, PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1, isProjectSetupSetChildActionIdV1, isProjectWorkspaceSyncOpenActionV1, isProjectWorkspaceSyncPreparationActionV1 } from '@happier-dev/protocol/actions/projectActionIdsV1';
import { ProjectSetupSetInputV1Schema, isProjectSetupSetChildInputV1 } from '@happier-dev/protocol/projects/projectSetupSetV1';
import { PROJECT_SETUP_ARTIFACT_STORED_KIND_V1 } from '@happier-dev/protocol/projects/projectSetupV1';
import { isProjectAccountRowActionIdV1, isSessionSurfaceReadRootActionIdV1, isWorkspaceSyncRelationshipWriteActionId, PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1, readWorkspaceSyncSeedProofKindV1, SESSION_HANDOFF_ACTION_ID_V1, SESSION_STORED_CONVERSATION_READ_ACTION_IDS_V1 } from '@happier-dev/protocol/actions/actionIds';
import { resolveManagedSessionDefaultsTeamId } from '@happier-dev/protocol/teams/managedDefaults';
import { deriveWorkspaceSyncRelationshipId, readWorkspaceSyncSourceAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { isExternalActionSessionBatchBodyBoundV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1 } from '@happier-dev/protocol/sessions/organization/batch';
import { DeploymentDeployStorageInputV1Schema, DeploymentRollbackStorageInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isDeploymentActionIdV1,
    DeploymentDeployInputV1Schema, DeploymentRollbackInputV1Schema, DeploymentPromoteInputV1Schema,
    DeploymentPromoteAdmissionInputV1Schema, DeploymentTeardownActionAdmissionInputV1Schema,
    DeploymentTransitionInputV1Schema,
    DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_STORED_KIND_V1,
    DeploymentEnvironmentGetInputV1Schema, DeploymentReceiptGetInputV1Schema, DeploymentEnvironmentAccessInputV1Schema, DeploymentDeployIntentInputV1Schema, DeploymentActionInputSchemasV1,
    DeploymentChildRoutingV1Schema, readDeploymentChildRpcV1, projectDeploymentChildRoutingV1, doesDeploymentChildInputMatchRootV1,
    readDeploymentArchiveRpcEffectV1, type DeploymentChildRoutingV1 } from '@happier-dev/protocol';
import { deploymentOperationForRootActionV1, deploymentChildEffectActionIdForRootV1, isDeploymentDomainChildActionIdV1, isDeploymentBackupActionIdV1 } from '@happier-dev/protocol';
import { isDeploymentDomainDnsActionIdV1, isDeploymentEnvironmentMetadataReadActionIdV1, isDeploymentApprovalMetadataPreparationActionIdV1, isDeploymentObservationReadActionIdV1, isDeploymentDomainAddActionIdV1,
    isDeploymentDomainMetadataReadActionIdV1, isDeploymentReceiptReadActionIdV1, DEPLOYMENT_RECEIPT_OBSERVE_ACTION_ID_V1, DEPLOYMENT_CANCEL_ACTION_ID_V1,
    DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1,
    isDeploymentMembershipActionIdV1, DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1, DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1,
    DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1, DEPLOYMENT_REFERENCE_READ_CHILD_ROLE_V1, DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1,
    DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1, DEPLOYMENT_DATA_SIZE_ACTION_ID_V1, DEPLOYMENT_PREPARE_ACTION_ID_V1, DEPLOYMENT_PREPARE_SESSION_CHILD_ROLE_V1, DEPLOYMENT_LOGS_READ_ACTION_ID_V1, DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1, DEPLOYMENT_RECEIPT_LIST_ACTION_ID_V1, DEPLOYMENT_DEPLOY_ACTION_ID_V1,
    DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readDeploymentReferenceServiceListEnvironmentIdV1, readDeploymentReviewedChildV1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import { DATABASE_PLUGIN_ID_V1, DATABASE_STATEMENT_RUN_ACTION_ID_V1, DATABASE_TARGETS_LIST_ACTION_ID_V1, TELEMETRY_COSTS_READ_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsDatabaseV1';
import { DATABASE_CONNECTION_COLLECTION_ID_V1, SAVED_DATABASE_QUERY_COLLECTION_ID_V1 } from '@happier-dev/database-protocol/v1';
import { ANALYTICS_VIEWS_PLUGIN_ID, ANALYTICS_VIEW_ACTION_IDS, ARTIFACT_CREATE_ACTION_ID_V1, ARTIFACT_GET_ACTION_ID_V1, ARTIFACT_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1 } from '@happier-dev/protocol/actions/actionIds';
import { DeploymentEnvironmentListInputV1Schema, DeploymentCancelTransitionInputV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { EnvironmentSecretLaunchAdmissionInputV1Schema, EnvironmentSecretAdmissionRequestV1Schema } from '@happier-dev/protocol/deployments/environmentSecretLaunchAdmissionV1';
import { DeploymentEnvironmentUpdateStorageInputV1Schema, DeploymentBindingsSetStorageInputV1Schema } from '@happier-dev/protocol/deployments/deploymentStorageInputsV1';
import { isMachineConnectorSecretGrantHttpPurpose } from '@/app/deployments/machineConnectorSecretGrantAuthorization';
import { ProjectSourcesReadInputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { LOCAL_SERVICE_LAUNCHER_START_ACTION_ID_V1 } from '@happier-dev/protocol/local/services/actionIdsV1';
import { DaemonLocalServiceLauncherStartRequestV1Schema } from '@happier-dev/protocol/local/services/launcher/v1';
import { ExternalActionActionIdV1Schema, bindExternalActionExecutionAuthorizationVerifyHttpPathV1, bindExternalActionExecutionAuthorizationHttpPathV1, EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1, ExternalActionExecutionAuthorizationRequestV1Schema, ExternalActionExecutionAuthorizationVerifyRequestV1Schema, isExternalActionProjectSessionDefaultsReadAdmittedV1, isExternalActionResolvedTargetAllowedV1, isExternalActionWorkflowActionIdV1, isExternalActionMachineWorkflowActionIdV1, type ExternalActionExecutionAuthorizationBindingV1, type ExternalActionExecutionAuthorizationV1, type ExternalActionMachineRpcExecutionV1, type ExternalActionTargetV1, type ExternalActionServerPrincipalV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { decodeExternalActionResolvedTargetV1, encodeExternalActionResolvedTargetV1, verifyExternalActionMachineRpcRequestV1, verifyExternalActionMachineRequestV1, isExternalActionAuthorizationBoundToEnvelope, type ExternalActionMachineRpcEventV1, type DeploymentChildExecutionProofV1 } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { isDeploymentDomainNativeAdmissionV1, isDeploymentBackupConfigureNativeAdmissionV1, isDeploymentTelemetryNativeAdmissionV1, type ReviewedActionChildHttpProofV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { ACTION_POLICY_GET_ACTION_ID } from '@happier-dev/protocol/actions/actionPolicyActionIds';
import { SETTINGS_GET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/settingsDeclarationActionIdsV1';
import { getActionSpec, resolveActionExecutionPlacementForInput, isPluginProvenanceOnlyActionId, isSessionTargetPreparationAction, isScmDiffSummaryRunAction, PublicActionIdSchema, SignedRootActionIdSchema } from '@happier-dev/protocol/actions/actionSpecs';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { ActionIdSchema, SESSION_ORGANIZATION_PIN_SET_ACTION_ID_V1,
    isMachineDeploymentEnvironmentAccessActionIdV1, SESSION_MESSAGE_SEND_ACTION_ID_V1, isReviewApplySessionMessageEffectV1,
    SESSION_SPAWN_NEW_ACTION_ID_V1, SESSION_RUNTIME_REFRESH_ACTION_ID_V1, ACTION_INVOKE_ACTION_ID_V1, SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1, getManagedBoundSetupReportActionIdsV1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { MachineAccessActionIdSchema } from '@happier-dev/protocol/actions';
import { isMachineGrantSetAccessReadV1 } from '@happier-dev/protocol/actions/machineAccessActionFamily';
import { admitSessionSpawnNewTargetedAuthoringInputV2, SessionSpawnNewMachineActionInputV2Schema } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewInputV2';
import { buildSessionProjectFilesSourceOpenInputV1, isSessionProjectFilesSourceOpenChildInputV1, isSessionProjectFilesSourceOpenChildRecipientOperandV1, readManagedWorkflowProjectFilesPlacementV1 } from '@happier-dev/protocol/sessions/creation/sessionProjectFilesOpenV1';
import { readSessionPlacementProjectFilesV1 } from '@happier-dev/protocol/sessions/creation/sessionPlacementSelectionV1';
import { bindApiSessionSpawnNewInput } from '@happier-dev/protocol/actions/specs/session/lifecycle';
import type { MachineOperationRequesterContext } from '@/app/machines/machineOperationSupport';
import type { ActionRequiredAuthority } from "@happier-dev/protocol/actions/metadata";
import { SOCKET_RPC_EVENTS, resolveSocketRpcSessionAuthorization, WorkspaceSyncSourceExecutionV1Schema, type WorkspaceSyncSourceRoutingV1, type WorkspaceSyncSourceWriterTargetRoutingV1,
    type WorkspaceSyncSourceExecutionV1, type WorkspaceSyncTargetRoutingV1, type WorkspaceSyncSeedRoutingV1 } from "@happier-dev/protocol/socketRpc";
import { OpenProjectInputV1Schema } from '@happier-dev/protocol/projects/openProjectV1';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readSignedSessionRpcActionIdV1 } from '@happier-dev/protocol/rpc/socketSessionAuthorization';
import { projectApiTokenSessionSpawnAdmissionV1, readSessionPresetControllerV1, type ApiTokenSessionSpawnAdmissionV1, type ApiTokenGrantDenialReasonV1, API_TOKEN_ENVIRONMENT_ACTION_IDS_V1, evaluateApiTokenGrantV1, hasApiTokenUsageAppCallsScopeV1, isApiTokenGrantWithinV1, isApiTokenGrantTargetMemberV1, isApiTokenGrantRestrictedV1 } from '@happier-dev/protocol/auth/apiTokenGrant';
import { resolveCredentialActionAdmissionV1, computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { MachineSetupResolveInputV1Schema,
    MachineSetupReportInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { ManagedMachineActionIdV1Schema, ManagedMachineActionInputSchemasV1, ManagedResourceTargetV1Schema, managedMachineActionEndpointPathV1, ManagedControllerReportV1Schema, ManagedControllerIntentReportV1Schema, ManagedControllerCredentialDeliveryReportV1Schema, isMachineSetupPlanRpcChildV1, readMachineSetupPlanChildInputV1, type ManagedControllerReportV1, type ManagedControllerIntentReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { isManagedEnrollmentPolicyChildActionIdV1, isOrdinaryMachineSetupNativeActionIdV1, isMachineSetupPlanOrApplyActionIdV1, isManagedEnrollmentRecoveryChildV1, isManagedPowerOrDeleteActionIdV1, readSessionAgentReadinessRoleV1, SESSION_AGENT_READINESS_ROOT_ACTION_ID_V1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { type AuthTokenAuthenticationEvidenceV1 } from '@happier-dev/protocol/auth/authToken';
import { ActionOperationGetV2RequestSchema } from '@happier-dev/protocol/actions/operations/v1';
import { ACTION_OPERATION_RPC_METHODS_V2 } from '@happier-dev/protocol/actions/operations/methodsV1';
import { decodeBase64 } from '@happier-dev/protocol/crypto/base64';
import { QualifiedConnectedAccountServiceRefSchema, QualifiedConnectedServiceUsageSourceV4Schema } from '@happier-dev/protocol/connect/qualified-connected-account-projections';
import { ProviderAccountUsageRecordIdSchema } from '@happier-dev/protocol/connect/account-usage-primitives';
import { parseQualifiedConnectedAccountV4StructuredQueryValue } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4QueryCodec';
import { CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1 } from '@happier-dev/protocol/connect/connectedAccountConfigurationRowsV1';
import { SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1, SessionPendingEnqueueByMachineRequestV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { SessionPendingTemplateOnboardingRequestV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { SessionLookupByTagsRequestV2Schema } from '@happier-dev/protocol/sessions/control/contract';
import { buildSessionSpawnInitialInputLocalIdV1 } from '@happier-dev/protocol/sessions/messages/spawnedFirstTurn';
import { deriveRestrictedSpawnSessionCreationTagV1, readRestrictedSpawnSessionIdentityV1 } from '@happier-dev/protocol/sessions/creation/sessionCreationAuthorizationV1';
import { deriveWorkflowSessionInputLocalIdV2 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { activeWorkflowRunStates, isWorkflowRunHeldByMachine } from '@/app/workflows/workflowRunHeldByMachine';
import { startsWithoutRequesterAccountKeyV1 } from '@happier-dev/protocol/sessions/creation/enrolledWorkflowRunStepV1';
import { ANALYTICS_VIEW_ARTIFACT_KIND_V1, CREW_ARTIFACT_KIND_V1, decodeArtifactKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { CREW_DELETE_ACTION_ID_V1, isCrewActionIdV1 } from '@happier-dev/protocol/sessions/crews/crewActionIdsV1';
import { WORK_BOARD_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/boards/workBoardArtifactV1';
import { REPORTS_BOARD_DIGEST_ACTION_ID_V1 } from '@happier-dev/protocol/reports/reportDigestActionV1';
import { REPORT_SNAPSHOT_RENDER_PATH_V1, ReportSnapshotRenderRequestV1Schema } from '@happier-dev/protocol/reports/reportRenderV1';
import { REPORT_SNAPSHOT_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/reports/reportSnapshotV1';
import { WIDGET_DEFINITION_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/widgets/widgetDefinitionArtifactV1';
import { buildSessionOrganizationAssignmentSnapshotHttpRequestV1 } from '@happier-dev/protocol/sessions/organization/snapshot';
import { SessionCreateRequestSchema } from '@/app/session/create/sessionCreateRequest';
import { SessionMachineAccessKeyCreateBodySchema } from '@/app/accessKeys/sessionMachineAccessKeyRequest';
import { SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2, SessionPendingExecutionRunEnqueueByMachineRequestV2Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { PET_IMPORT_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIdsPetsV1';
import { PET_DAEMON_RPC_METHODS } from '@happier-dev/protocol/pets/daemonRpc';
import { readSessionAgentReadinessChildActionV1, readSessionOperationGetRpcMethodV1, resolveMachineRpcExternalActionEffectV1, resolveMachineRpcRoutePolicy } from '@happier-dev/protocol/machines/peer/mediation/rpc/routePolicyV1';
import { isBackupReceiverSetupChildOperandV1, isFleetVitalsSummaryChildOperandV1, isSessionWorkspaceReturnCaptureChildOperandV1, readBackupReceiverMachineIdV1,
    readReviewedMachineRpcChildFamilyV1 } from '@happier-dev/protocol/machines/peer/mediation/rpc/reviewedChildFamilyV1';
import { MACHINE_MANAGE_REQUIRED, type MachineAccessClassV1, type MachineAdmission, type SocketRpcMachineAdmissionContextV1 } from '@happier-dev/protocol/machines/machineAccessV1';
import { MANAGED_ACTIVITY_READ_RPC_METHOD, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD,
    ManagedActivityReadRequestV1Schema, ManagedAdmissionDrainConfirmRequestV1Schema,
    type ManagedActivityRpcRequestV1 } from '@happier-dev/protocol/machines/managed/managedIntentV1';

import { classifyMachineAvailabilityState } from "@/app/machines/machineStateGuards";
import { resolveEffectiveAccountEncryptionModeFromAccountRow } from '@/app/encryption/accountEncryptionMode';
import { ManagedControlAdmissionInputV1Schema, ManagedControllerCurrentInputV1Schema, ManagedControllerCurrentnessV1Schema, type ManagedControllerCurrentnessV1, ManagedControllerResizeReportV1Schema, type ManagedControllerResizeReportV1 } from '@happier-dev/protocol/machines/managed/actionsV1';
import { requireActiveManagedResizeInTx, readManagedIntentReportAuthority } from '@/app/machines/managed/managedRows';
import { MANAGED_EXEC_ACTION_ID_V1, MANAGED_POWER_SET_ACTION_ID_V1, MANAGED_ACQUIRE_ACTION_ID_V1, MANAGED_RESIZE_ACTION_ID_V1, isManagedControlAdmissionActionIdV1, isManagedCreationMutationActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isManagedPresetAcquireInputV1, ManagedAdmissionInputV1Schema } from '@happier-dev/protocol/machines/managed/actionsV1';
import { MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1 } from '@happier-dev/protocol/machines/managed/managedMachineV1';
import { isMachineAdmissionDenialAfterAccess, resolveMachineAdmission, resolveMachineAdmissionInTx, type MachineAdmissionInput } from "@/app/machines/machineAccess";
import { ManagedMachineError, hasBoundManagedLifecycle, requireCurrentManagedMachineInTx, requireCurrentManagedMachineRowInTx, sameManagedInput, readManagedMachineInTx, readManagedAdmissionState, readManagedEnrollmentAccountId, projectManagedMachine,
    readMachineDevcontainerWorkspaceSyncRouteInTx, readMachineDevcontainerWorkspaceSyncEndpointInTx,
    managedWorkspaceSyncStorageSelect } from '@/app/machines/managed/managedRows';
import { resolveManagedGuestActivityAdmissionInTx } from '@/app/machines/managed/managedGuestActivity';
import { initializeServerIdentityCache } from "@/app/serverIdentity/serverIdentity";
import { db } from "@/storage/db";
import { readManagedCredentialDeliveryAuthorityInTx, readManagedCredentialDeliverySubmittedAuthorityInTx } from '@/app/machines/managed/credentialDeliveryAdmission';
import { inReadSnapshot, type Tx } from "@/storage/inTx";
import { enforceLoginEligibility } from "./enforceLoginEligibility";
import { hasOtherComputerSignIn } from "./accountSignIns";
import { narrowCredentialAuthority } from './effectiveCredentialAuthority';
import { readExternalActionBindingAuthority } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
export { readExternalActionBindingAuthority } from '@happier-dev/protocol/actions/externalActionExecutionAuthorization';
import { hasCurrentSessionActionRpcSourceBindingInTx,
    hasCurrentSessionScopedMachineAccessInTx, hasCurrentMachineAccessForSessionInTx } from '@/app/api/socket/sessionScopedBinding';
import { PROJECT_ACCOUNT_ROWS_ROUTE_V1, ProjectAccountRowReadRequestV1Schema,
    ProjectAccountRowListRequestV1Schema, ProjectAccountRowMutationRequestV1Schema } from '@happier-dev/protocol/projects/projectAccountRowsV1';
import { ProjectSourcesCreateInputV1Schema, ProjectSourcesUpdateInputV1Schema, ProjectSourcePublicationPatchV1Schema,
    ProjectSourcesDeleteInputV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { PROJECT_STARTER_CHILD_ACTION_IDS_V1, PROJECT_STARTER_CREATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectStartersActionIdsV1';
import { PROJECT_SOURCE_CREATE_ACTION_ID_V1, PROJECT_SOURCE_LIST_ACTION_ID_V1, PROJECT_SOURCE_READ_ACTION_ID_V1, PROJECT_SOURCE_READ_PUBLISHED_SETUP_ROLE_V1, PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1, PROJECT_SOURCE_UPDATE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { PROJECT_DEFINITION_INSPECT_ACTION_ID } from '@happier-dev/protocol/actions/projectDefinitionActionIdsV1';
import { PROJECT_CHECKOUT_TEARDOWN_TRUST_READ_ROLE_V1, PROJECT_TRUST_MIGRATION_LIST_PATH_V1, PROJECT_TRUST_ROUTE_V1,
    ProjectTrustMutationRequestV1Schema, ProjectTrustReadRequestV1Schema, ProjectTrustListRequestV1Schema,
    ProjectWorkflowTrustMutationRequestV1Schema, ProjectWorkflowTrustReadRequestV1Schema,
    createRepositoryWorkflowTrustApprovalHttpProofV1, type ProjectWorkflowTrustMutationRequestV1 } from '@happier-dev/protocol/workspaces/projectSetup/projectTrustRowV1';
import { WORKSPACE_EXECUTION_CONFIG_ROUTE_V1, WorkspaceExecutionConfigReadRequestV1Schema,
    WorkspaceExecutionConfigMutationRequestV1Schema } from '@happier-dev/protocol/workspaces/workspaceExecutionConfigRowV1';
import { isRequesterProjectExecutionActionV1, PROJECT_FINITE_ACTION_RPC_METHODS_V1, PROJECT_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/actions/projectActionFamily';
import { WorkspaceSyncPrepareBetweenRequestV1Schema } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import { MACHINE_TERMINAL_ACTION_IDS, MACHINE_TERMINAL_LIST_ACTION_ID_V1,
    isMachineTerminalOpenOrRestartActionIdV1 } from '@happier-dev/protocol/actions/specs/machineTerminalActionIdsV1';
import { ExternalActionRequestEnvelopeSchema, projectExternalActionContributedActionEnvelopeV1, type ExternalActionRequestEnvelope } from '@happier-dev/protocol/actions/externalActionApi';
import { ProjectServiceRelocateInputV1Schema, isProjectServiceMoveChildInputV1, readProjectServiceMoveChildMachineV1 } from '@happier-dev/protocol/workspaces/projectServiceRelocationV1';
import { readDiscussionSecondOpinionModelChildV1 } from '@happier-dev/protocol/discussions/secondOpinionActions';
import { TargetedActionRpcRequestV1Schema } from '@happier-dev/protocol/actions/actionRpcTransport';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import type { SessionInputSourceSessionV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { readCurrentCommittedSessionInputMachineTargetForSessionInTx, readCurrentCommittedSessionInputMachineTargetInTx } from '@/app/session/messages/sessionInputAdmission';
import { hasFullGuestSignInAccessInTx, readSessionRequesterSignInGrantIdInTx } from '@/app/session/secretGrants/requesterSignInGrant';
import { resolveSessionAccessForOperation } from '@/app/session/access/sessionAccess';
import { isSessionInputSourceCurrentInTx, readSessionMessageReplyInTx } from '@/app/session/messages/sessionMessageReply';

import { auth, type VerifiedApiTokenPrincipal } from "./auth";
import { readExternalActionNativeCredentialSpawnChildInTx } from './externalActionNativeCredentialChild';
import { isAutomationOriginRunPublisherTx } from '@/app/automations/automationTriggerCauseChain';
import { hasCurrentDeploymentWorkflowOriginInTx, readCurrentMachineWorkflowOriginInTx, type DeploymentWorkflowOriginInput, type MachineWorkflowOriginPhase } from './deploymentWorkflowOrigin';
import { QualifiedProviderAccountUsageHistoryRequestV4Schema } from '@happier-dev/protocol/connect/providerAccountUsageHistory';
import { ProviderAccountUsageDaySummaryBatchReadV1Schema, ProviderAccountUsageDaySummaryReadV1Schema } from '@happier-dev/protocol/connect/providerAccountUsageDaySummary';
import { PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH, QualifiedConnectedAccountQuotaQueryV4Schema, QualifiedProviderAccountUsageWriteV4Schema } from '@happier-dev/protocol/connect/qualifiedConnectedAccountsV4';
import { CONNECTED_SERVICES_QUOTA_REFRESH_ACTION_ID_V1 } from '@happier-dev/protocol/connect/configurationActionIdsV1';
import { PENDING_RESET_STARTS_READ_BATCH_PATH, PendingResetStartsReadBatchInputV1Schema, PendingResetStartsReadInputV1Schema } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { readExternalActionPendingResetStartPurpose, isExternalActionPendingResetStartReadPurpose } from './externalActionPendingResetStartPurpose';
import { isExternalActionApprovalReplyPurpose } from './externalActionApprovalReplyPurpose';
import { isExternalActionApprovalArtifactPurpose } from './externalActionApprovalArtifactPurpose';
import { deriveActionChildRequestIdV1, deriveMachineSetupCombinedRunIdV1 } from '@happier-dev/protocol/workflows/workflowInvocationIdentityV1';
import { deriveActionRequestPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { BACKUP_RECEIVER_SETUP_CHILDREN_V1, MACHINE_SETUP_APPLY_ACTION_ID_V1, SESSION_AGENT_READINESS_CHILDREN_V1,
    MACHINE_SETUP_UPDATES_APPLY_ACTION_ID_V1, MACHINE_SETUP_UPDATES_ROLLOUT_ACTION_ID_V1,
    isMachineSetupCombinedActionIdV1, isMachineSetupNativeCodecActionIdV1 } from '@happier-dev/protocol/machines/managed/actionIdsV1';
import { isArtifactSignedInLinkCreateHttpPurpose, readExternalActionArtifactSignedInLinkPurpose } from './externalActionArtifactSignedInLinkPurpose';
import { isExternalActionDeploymentPendingCancelPurpose } from './externalActionDeploymentPendingCancelPurpose';
import { DEPLOYMENT_PENDING_OPERATION_CANCEL_HTTP_PATH_V1 } from '@happier-dev/protocol/deployments/deploymentPendingAdmissionV1';
import { SessionBoardMutationV1Schema } from '@happier-dev/protocol/sessions/board/mutations';
import { SessionSystemRecordAddressSchema } from '@happier-dev/protocol/sessions/system/records/sessionSystemRecordAddress';
import { SessionSystemRecordStoredUpsertRequestSchema } from '@happier-dev/protocol/sessions/system/records/sessionSystemRecordRoutes';
import { isUsageSessionFactRecordAddress } from '@happier-dev/protocol/usage/usageSessionFactKinds';
import { buildSessionMessagesPath } from '@happier-dev/protocol/sessions/messages/sessionMessagesPageV1';
import { isExternalActionHomeRelayAccountEligible, projectExternalActionSessionPluginChildV1, projectExternalActionPendingResetStartAdmissionV1, readForeignSessionCollectorRelaySourceV1, type ExternalActionDaemonDispatchRequest } from '@happier-dev/protocol/actions/externalActionApi';
import { projectExternalActionDeploymentNativeEnvelopeAdmissionV1, projectExternalActionDeploymentReadEnvelopeAdmissionV1, type DeploymentReadAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { isDeploymentReadCarrierAdmissionV1, isEnvironmentDatabaseAdmissionV1, isSelectedDeploymentDatabaseReadV1, isSessionDeploymentTelemetryReadAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { SCM_REVIEWED_MARKS_KV_PREFIX, buildScmReviewedMarksKey } from '@happier-dev/protocol/scm/reviewedMarks';
import { UsageAnalyticsQueryBatchRequestSchema, UsageAnalyticsQueryRequestSchema } from '@happier-dev/protocol/usage/usageAnalyticsContracts';
import { USAGE_SESSION_EVIDENCE_PATH, UsageSessionEvidenceRequestSchema } from '@happier-dev/protocol/usage/usageSessionEvidence';
import { accountUsageRoutePaths } from '@/app/api/routes/account/accountUsageRoutePaths';
import { USAGE_COACH_APPLY_ACTION_ID, USAGE_COACH_DISMISS_ACTION_ID, USAGE_COACH_SNOOZE_ACTION_ID, USAGE_COACH_UNDO_ACTION_ID,
    USAGE_HISTORY_ACTION_IDS, USAGE_PRICE_ACTION_IDS, isUsageAppCallsReadParentActionIdV1, isUsagePriceActionIdV1,
    isUsagePublicRecapActionIdV1, isUsagePrivateRecapActionIdV1 } from '@happier-dev/protocol/usage/usageActionIdsV1';
import { buildUsageSourceDismissalsKvKey, isUsageSourceDismissalsKvKey,
    USAGE_SOURCE_DISCOVER_ACTION_ID, USAGE_SOURCE_DISMISS_ACTION_ID, USAGE_SOURCE_GET_ACTION_ID } from '@happier-dev/protocol/usage/usageSources';
import { KvMutationRequestSchema } from '@/app/kv/kvMutate';
import { USAGE_COACH_SUPPRESSIONS_KV_KEY } from '@happier-dev/protocol/usage/coach/coachActions';
import { bindPublicProfilePreparedHttpRequestV1, isHomeDomainActionIdV1 } from '@happier-dev/protocol/actions/homeDomainActionFamily';
import { bindHomeDomainHttpRequestV1 } from '@happier-dev/protocol/actions/homeDomainHttpBinding';
import { isPublicProfilePreparationActionIdV1 } from '@happier-dev/protocol/account/publicProfileActionIds';
import { PublicProfilePreparedRequestV1Schema } from '@happier-dev/protocol/account/publicProfilePublication';
import { bindDiscussionActionHttpRequestV1, isDiscussionActionIdV1, discussionActionHttpWireInputSchemaV1 } from '@happier-dev/protocol/actions/discussionActionFamily';
import { DISCUSSION_HTTP_PATHS_V1, DiscussionCreateRequestV1Schema, DiscussionListQueryV1Schema, DiscussionRouteDiscussionParamsV1Schema } from '@happier-dev/protocol/discussions/api';
import { internalTaskAddressFromRefV1 } from '@happier-dev/protocol/tasks/entryRefV1';
import { bindTaskResourcePathV1 } from '@happier-dev/protocol/todos/taskResourceClientV1';
import { readAdmittedTaskDiscussionIdForAnchorInTx } from '@/app/discussions/queries';
import { DiscussionListInputV1Schema, DiscussionReadInputV1Schema } from '@happier-dev/protocol/discussions/actions';
import { DiscussionRecipientKeyEnvelopeCommitInputV1Schema } from '@happier-dev/protocol/discussions/access';
import { isSessionFollowActionIdV1 } from '@happier-dev/protocol/sessions/follow/actions';
import { isSessionFollowActionHttpRequestV1, resolveSessionFollowActionRequest } from '@happier-dev/protocol/sessions/follow/actionTransport';
import { SessionOrganizationPinSetInputSchema } from '@happier-dev/protocol/actions/sessionOrganizationMoveAction';
import { decidesSessionSectionProjectV1, isSessionSectionActionIdV1, isSessionSectionArchiveEffectV1, isSessionStopChildV1,
    readSessionSectionActionHttpPurposeV1 } from '@happier-dev/protocol/actions/sessionFolders';
import { SessionArchiveHttpBodyV1Schema } from '@happier-dev/protocol/sessions/control/contract';
import { isSessionStateFieldActionId } from '@happier-dev/protocol/actions/sessionStateFieldActions';
import { SessionMetadataTuplePatchV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataEnvelopesV1';
import { SessionListQueryV1Schema } from '@happier-dev/protocol/sessions/listing/query';
import { SessionReadBatchRequestV1Schema, type SessionReadBatchRequestV1 } from '@happier-dev/protocol/sessions/read/sessionReadBatchV1';
import { isLedSubtreeSessionLifecycleActionId } from '@happier-dev/protocol/actions/executor/sessionListAccess';
import { DOC_EDIT_PROPOSAL_HTTP_PATHS_V1, DocEditAcceptTransportInputV1Schema,
    DocEditDeclineTransportInputV1Schema } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import { DISCUSSION_SECOND_OPINION_PREVIEW_HTTP_PATH_V1, DiscussionSecondOpinionPreviewInputV1Schema } from '@happier-dev/protocol/discussions/secondOpinion';
import { ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1, ARTIFACT_ACCESS_GRANTS_REMOVE_ACTION_ID_V1,
    ArtifactAccessGrantSetInputV1Schema, ArtifactRecipientKeyEnvelopeCommitInputV1Schema,
    TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1, TeamArtifactCreateRecipientsQueryV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { SessionAccessGrantSetActionInputV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessActionsV1';
import { ArtifactJsonUpdateHttpInputV1Schema } from '@/app/artifacts/artifactMutationHttpContract';
import { ArtifactJsonCreateHttpInputV1Schema } from '@happier-dev/protocol';
import { REVIEW_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { bindDiscussionCandidatePeopleReadV1, projectDiscussionCandidateSessionQueryV1 } from '@happier-dev/protocol/actions/discussionActionFamily';
import { UsersSearchQueryV1Schema } from '@happier-dev/protocol/social/friends';
import { SESSION_FOLLOW_RULES_ROUTE_V1 } from '@happier-dev/protocol/sessions/follow/sessionFollowRuleV1';
import { isMemoryWriteActionV1 } from '@happier-dev/protocol/prompts/library/memoryActionsV1';
import { PROMPT_LIBRARY_ROWS_ROUTE_V1, PromptLibraryCatalogKeyV1Schema } from '@happier-dev/protocol/prompts/library/promptLibraryRowsV1';
import { warn } from '@/utils/logging/log';
import { projectHttpRequestAddressForRefusalLog } from '@/utils/logging/redactHttpRequestUrlForLog';
import { readDeploymentChildAdmissionInTx, readDeploymentChildMachineReadInTx, isDeploymentPreparationMachineReadHttpPurposeInTx,
    type DeploymentChildAdmission, type DeploymentChildMachineRead } from '@/app/deployments/deploymentChildAuthorization';
import { projectAcceptedDeploymentDomainSecretLaunchAdmissionInTx } from '@/app/deployments/deploymentDomainService';
import { readDeploymentChildHttpPurposeInTx, readDeploymentChildPeerGrantTarget } from './deploymentChildHttpPurpose';
import { isExternalActionManagedResourceAction, readExternalActionManagedAcquireResourceInTx, resolveManagedActionMachineAdmissionInTx, resolveSessionPresetActionMachineAdmissionInTx } from './externalActionManagedAdmission';
import { resolveManagedNativeCredentialActionMachineAdmissionInTx, type ExternalActionManagedAdmissionContext } from './externalActionManagedNativeAdmission';
import type { Machine, Prisma } from '@prisma/client';
import { withMachineContentSelect } from '@/storage/sessionMachineStoredContent';
import { supportsMachineOperationProtocolCapabilityV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { readActiveMachineAdmissionInTx, resolveMachineAdmissionFromFactsInTx } from '@/app/machines/machineAccess';
import { MACHINE_ACCESS_FACTS_SELECT } from '@/app/machines/machineAccessFactsSelect';
import { hasAdmittedExternalActionHandoffScope, projectAdmittedExternalActionHandoffMachineFromRow, readAdmittedExternalActionHandoffMachineInTx, readAdmittedExternalActionMachineInTx } from './externalActionHandoffAdmission';
import { readExternalActionDeploymentDomainPurpose, type DomainHttpPurpose } from './externalActionDeploymentDomainPurpose';
import { isAcceptedDeploymentDomainTransitionInTx, readAcceptedDeploymentDomainInTx, readAcceptedDeploymentTeardownDomainContentInTx } from '@/app/deployments/deploymentDomainService';
import { MCP_RULES_SET_ACTION_ID_V1 } from '@happier-dev/protocol/actions/capabilityRulesActionIdsV1';
import { isMcpServerActionIdV1 } from '@happier-dev/protocol/mcp/servers/serverActionIdsV1';
import { MCP_SERVER_CATALOG_ROWS_ROUTE_V1,
    McpServerCatalogRowMutationV1Schema } from '@happier-dev/protocol/mcp/servers/serverRowsV1';
import { readRestrictedTargetForAccountCustody, resolveEffectiveMachineAccessClassInTx, resolveEffectiveMachineRoleInTx } from '@/app/machines/machineAccess';
import { readRestrictedRequesterAccountRefusalV1 } from '@happier-dev/protocol/auth/restrictedMachineCredentialScope';

export type VerifiedExternalActionPrincipal = VerifiedApiTokenPrincipal
    | (Extract<ExternalActionServerPrincipalV1, { authentication: unknown }>
        & Readonly<{ authority: ActionRequiredAuthority; authenticationEvidence?: readonly AuthTokenAuthenticationEvidenceV1[] }>);

/** Original Account Project ingress still uses the canonical Action admission policy. */
export function isOriginalAccountProjectAction(actionId: string): boolean {
    return isRequesterProjectExecutionActionV1(actionId)
        || Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId);
}
export function isOriginalAccountHandoffAction(actionId: string): boolean {
    return ActionIdSchema.safeParse(actionId).success
        && (actionId === 'session.handoff' || actionId.startsWith('session.handoff.'));
}

/** Installed Session and Workflow callers propose on the Agent surface; this never grants execution authority.
 * Ingress must verify its installation proof and current source before minting.
 */
export function readExternalActionSessionProposalSurface(
    origin?: Pick<ExternalActionExecutionAuthorizationBindingV1, 'sessionActionOrigin' | 'sessionActionSource' | 'workflowActionOrigin'>,
): 'agent' | undefined {
    return origin?.workflowActionOrigin || origin?.sessionActionOrigin && origin.sessionActionSource ? 'agent' : undefined;
}

function isInstalledSessionClientAction(
    spec: ReturnType<typeof getActionSpec>,
    origin?: Pick<ExternalActionExecutionAuthorizationBindingV1, 'sessionActionOrigin' | 'sessionActionSource' | 'workflowActionOrigin'>,
): boolean {
    if (spec.executionPlacement !== 'client' && !spec.executionPlacements?.includes('client')) return false;
    if (readExternalActionSessionProposalSurface(origin) === undefined) return false;
    const caller = origin?.workflowActionOrigin ? { kind: 'workflowRun' } : origin?.sessionActionOrigin?.caller;
    return resolveActionExecutionPlacementForInput(spec, undefined, caller, 'agent') === 'client';
}

/** Interactive Account execution consumes the canonical signed-root catalog and declaration families. */
export function isOriginalAccountExecutionAction(actionId: string,
    origin?: Pick<ExternalActionExecutionAuthorizationBindingV1, 'sessionActionOrigin' | 'sessionActionSource' | 'workflowActionOrigin'>): boolean {
    const parsed = SignedRootActionIdSchema.safeParse(actionId);
    if (!parsed.success) return false;
    const spec = getActionSpec(parsed.data);
    if (spec.originalExecution?.accountRoot === 'separate') return false;
    // Home cannot open encrypted operands. The declaration names the variants
    // that the receiving daemon resolves after schema admission.
    const placements = spec.executionPlacements ?? [spec.executionPlacement];
    return isPluginProvenanceOnlyActionId(parsed.data)
        || placements.includes('account') || placements.includes('machine') || isInstalledSessionClientAction(spec, origin)
        || spec.executionPlacement === 'session'
            && spec.surfaces[readExternalActionSessionProposalSurface(origin) ?? 'api'] === true
            && resolveCredentialActionAdmissionV1({ spec, authority: 'account_automation', grant: null,
                surface: readExternalActionSessionProposalSurface(origin) }).ok
        || spec.originalExecution?.accountRoot === 'allowed';
}

/** Paired terminal roots consume catalog placement/policy without inventing a Session source. */
export function isOriginalTerminalExecutionAction(actionId: string,
    origin?: Pick<ExternalActionExecutionAuthorizationBindingV1, 'sessionActionOrigin' | 'sessionActionSource' | 'workflowActionOrigin'>): boolean {
    if (isPluginProvenanceOnlyActionId(actionId)) return false;
    const parsed = ActionIdSchema.safeParse(actionId);
    if (!parsed.success) return false;
    const spec = getActionSpec(parsed.data);
    const surface = readExternalActionSessionProposalSurface(origin);
    const placements = spec.executionPlacements ?? [spec.executionPlacement];
    return spec.originalExecution?.accountRoot !== 'separate' && SignedRootActionIdSchema.safeParse(actionId).success
            && (placements.some(placement => placement === 'machine' || placement === 'account' || placement === 'session')
                || isInstalledSessionClientAction(spec, origin))
            && (spec.executionPlacement !== 'session' || spec.surfaces[surface ?? 'api'] === true)
            && resolveCredentialActionAdmissionV1({ spec, authority: 'account_automation', grant: null, surface }).ok
        || spec.originalExecution?.terminalRoot === 'allowed'
            && resolveCredentialActionAdmissionV1({ spec, authority: 'account_automation', grant: null, surface }).ok
        || spec.originalExecution?.terminalRoot === 'host'
            && !origin?.sessionActionOrigin && !origin?.sessionActionSource
            && !origin?.workflowActionOrigin
            && resolveCredentialActionAdmissionV1({ spec, authority: 'account_automation', grant: null, surface }).ok;
}

/** Home-verified retained root, forwarded only after the assigned Run is proved. */
export type WorkflowExternalActionAdmission = Readonly<{
    binding: ExternalActionExecutionAuthorizationBindingV1 & Readonly<{ admittedMachineRole: 'manage' }>;
    principal: ExternalActionServerPrincipalV1 & Pick<VerifiedApiTokenPrincipal, 'authenticationEvidence'>;
    reviewedDeploymentCandidate?: NonNullable<NonNullable<ExternalActionExecutionAuthorizationBindingV1['deploymentCandidatePublication']>['reviewed']>;
}>;

function isReviewedSetupAgentInstall(actionId: string, origin: ExternalActionExecutionAuthorizationBindingV1['workflowActionOrigin']): boolean {
    return actionId === SESSION_AGENT_READINESS_CHILDREN_V1.acquire.action && origin?.reviewedChild?.actionId === actionId;
}

/** Plain input or the public portion of a sealed request for the Home mint. */
export function projectExternalActionMintInput(input: Readonly<{
    actionId: string;
    envelope: ExternalActionRequestEnvelope;
    deploymentMetadataReceiptId: string | undefined;
    deploymentMetadataEnvironmentId: string | undefined;
    presetPreparationAdmission: unknown;
    deploymentNativeAdmission: unknown;
    managedInput: unknown;
}>): unknown {
    const { envelope, deploymentMetadataReceiptId, deploymentMetadataEnvironmentId } = input;
    if (envelope.v === 1) return envelope.input;
    if (envelope.automationId !== undefined) return { automationId: envelope.automationId };
    if (input.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1 && envelope.deploymentStopReceipt)
        return { ...envelope.deploymentStopReceipt, environmentId: deploymentMetadataEnvironmentId };
    if (deploymentMetadataReceiptId !== undefined) {
        return { deploymentId: deploymentMetadataReceiptId, environmentId: deploymentMetadataEnvironmentId };
    }
    if (deploymentMetadataEnvironmentId !== undefined) {
        return projectExternalActionDeploymentMetadataPublicInputV1(input.actionId, deploymentMetadataEnvironmentId);
    }
    return input.presetPreparationAdmission ?? input.deploymentNativeAdmission ?? envelope.sessionSpawnAdmission ?? input.managedInput
        ?? (input.actionId === MANAGED_ACQUIRE_ACTION_ID_V1 ? readExternalActionManagedAcquireAdmission(envelope)?.input : undefined)
        ?? (input.actionId === ACTION_INVOKE_ACTION_ID_V1 && envelope.contributedAction
            ? { action: envelope.contributedAction } : undefined);
}

/** Public spawn operands bind their destination through the existing API owner. */
export function readExternalActionSessionSpawnAdmission(
    envelope: ExternalActionRequestEnvelope,
    context: Readonly<{ serverId: string | null; target: ExternalActionTargetV1 | undefined }>,
): ApiTokenSessionSpawnAdmissionV1 | undefined {
    if (envelope.v !== 1) return envelope.sessionSpawnAdmission;
    const internal = SessionSpawnNewMachineActionInputV2Schema.safeParse(envelope.input);
    // Only public API input binding needs the server identity.
    const canonical = internal.success && internal.data.executionTarget ? internal.data : (() => {
        if (context.serverId === null) throw new Error('Server identity is unavailable for Session spawn input binding');
        return SessionSpawnNewMachineActionInputV2Schema.parse(bindApiSessionSpawnNewInput(envelope.input, {
            actionId: SESSION_SPAWN_NEW_ACTION_ID_V1, surface: 'api', caller: { kind: 'host' },
            serverId: context.serverId, externalActionTarget: context.target,
        }));
    })();
    const projected = projectApiTokenSessionSpawnAdmissionV1(admitSessionSpawnNewTargetedAuthoringInputV2(canonical), {
        managedPresetAcquisition: envelope.sessionSpawnAdmission?.managedPresetAcquisition,
    });
    if (envelope.sessionSpawnAdmission !== undefined && !sameManagedInput(projected, envelope.sessionSpawnAdmission)) {
        throw new Error('Session admission does not match its authored input');
    }
    return projected;
}

/** Native effects consume their existing admission; new work uses C41 policy. */
type ExternalActionExecutionMachineAdmissionInput = ExternalActionManagedAdmissionContext
    & Partial<MachineOperationRequesterContext> & Readonly<{
        actorAccountId: string;
        machineId: string;
        actionId: string;
        requireOnline?: boolean;
        retainDisconnectedDiagnostic?: boolean;
        workflowAdmission?: WorkflowExternalActionAdmission;
        managedCreationAdmission?: ManagedCreationChildAdmission;
        capturedMachineAdmission?: SocketRpcMachineAdmissionContextV1;
        requesterOperationRead?: true;
        telemetryCollectorCodec?: true;
        /** The select route verified the fresh start. A replay takes the signed result from its execution binding. */
        requesterStart?: Exclude<MachineAdmissionInput['requesterStart'], { kind: 'signed' }>;
        nativePurpose?: 'machine_npm_profile_acquisition';
        carrier?: 'select' | 'home_relay';
        driveCallerMachineId?: MachineAdmissionInput['driveCallerMachineId'];
    }>;

export type ExternalActionExecutionMachineAdmissionFacts =
    import('./externalActionManagedAdmission').ManagedActionMachineAdmissionFacts & Readonly<{
        /** Present when select read this key together with the installed carrier's current custody. */
        selectedInstallationPublicKey?: Uint8Array | null;
        selectedInstallationAccessClass?: import('@happier-dev/protocol/machines/machineAccessV1').MachineAccessClassV1;
        /** Where Home places the person's own start on somebody else's Machine. The mint signs this answer. */
        requesterStart?: import('@/app/machines/machineAccess').RequesterStartSelection;
        /** The installed carrier was admitted for this specific deployment read. */
        scopedDeploymentReadCarrier?: true;
    }>;

type InvalidExternalActionMachineEnvelope = Readonly<{
    kind: 'denied';
    code: 'invalid_envelope';
    failureCause: ActionFailureCauseV1;
    diagnostic?: never;
    requiredRole?: never;
}>;
type ExternalActionExecutionMachineAdmission = Awaited<ReturnType<typeof resolveMachineAdmissionInTx>>
    & ExternalActionExecutionMachineAdmissionFacts;

export function resolveExternalActionExecutionMachineAdmissionInTx(
    reader: Tx, input: ExternalActionExecutionMachineAdmissionInput & Required<Pick<ExternalActionExecutionMachineAdmissionInput, 'nativePurpose'>>,
): Promise<ExternalActionExecutionMachineAdmission>;
export function resolveExternalActionExecutionMachineAdmissionInTx(
    reader: Tx, input: ExternalActionExecutionMachineAdmissionInput,
): Promise<ExternalActionExecutionMachineAdmission | InvalidExternalActionMachineEnvelope>;
export async function resolveExternalActionExecutionMachineAdmissionInTx(
    reader: Tx, input: ExternalActionExecutionMachineAdmissionInput,
): Promise<ExternalActionExecutionMachineAdmission | InvalidExternalActionMachineEnvelope> {
    const admission = await resolveExternalActionExecutionMachineAccessInTx(reader, input);
    if (admission.kind !== 'admitted' || !input.carrier) return admission;
    const origin = input.sessionActionOrigin ?? input.executionBinding?.sessionActionOrigin;
    if (isExternalActionHomeRelayAccountEligible({ accountId: input.actorAccountId,
        custodianAccountId: admission.custodianAccountId, sessionActionOrigin: origin,
        telemetryCollectorCodec: input.telemetryCollectorCodec ?? input.executionBinding?.telemetryCollectorCodec,
        sessionPluginChild: input.executionBinding ? input.executionBinding.sessionPluginChild
            : projectExternalActionSessionPluginChildV1({ actionId: input.actionId, envelope: input.envelope, sessionActionOrigin: origin }),
        restrictedReviewStartCodec: input.executionBinding?.restrictedReviewStartCodec
            ?? (input.requesterStart?.kind === 'session' && input.requesterStart.signIn === 'account'
                && input.actionId === REVIEW_START_ACTION_ID_V1 ? true : undefined) })) {
        return admission;
    }
    // Installed Agent lifecycle Actions use the requester's Account custody.
    if (isLedSubtreeSessionLifecycleActionId(input.actionId)) return { kind: 'denied', code: 'custodian_only' };
    if (origin && input.carrier === 'select') {
        const source = input.sessionActionSource;
        const target = input.envelope?.target;
        // Cross-Machine Session Actions can use a different carrier only when
        // the daemon has a registered Action RPC or an existing native port.
        if (!source || target?.kind !== 'machine' || target.machineId !== input.machineId
            || source.machineId === input.machineId || input.actionId === ACTION_OPERATION_CANCEL_ACTION_ID_V1
            || isOriginalAccountProjectAction(input.actionId)) return admission;
        const action = SignedRootActionIdSchema.safeParse(input.actionId);
        const spec = action.success ? getActionSpec(action.data) : null;
        if ((spec?.bindings?.rpcMethod && (spec.surfaces.rpc
            || spec.surfaces.agent && spec.bindings.rpcMethod === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TERMINATE))
            || readSessionOperationGetRpcMethodV1(input.actionId, origin)) return admission;
    }
    return { kind: 'denied', code: 'access_denied' };
}

/**
 * The typed cause a Machine admission refusal shows its requester. None when the
 * requester has no access to that Machine, so the refusal stays identical to a
 * missing Machine; `machine_unavailable` keeps its own unavailability result.
 */
export function projectExternalActionMachineAdmissionRefusalCause(
    denial: Extract<MachineAdmission, { kind: 'denied' }> | InvalidExternalActionMachineEnvelope,
): ActionFailureCauseV1 | undefined {
    if (denial.code === 'invalid_envelope') return denial.failureCause;
    if ('presetNeedsManagingComputer' in denial && denial.presetNeedsManagingComputer) return { phase: 'execution_authorization',
        errorClass: 'Error', httpStatus: null, errorCode: denial.code, nativeErrorReason: PRESET_NEEDS_MANAGING_COMPUTER_REASON };
    if ('presetRefusal' in denial && denial.presetRefusal) return { phase: 'execution_authorization',
        errorClass: 'Error', httpStatus: null, errorCode: denial.code, nativeErrorReason: denial.presetRefusal };
    if (!isMachineAdmissionDenialAfterAccess(denial)) return undefined;
    return { phase: 'execution_authorization', errorClass: 'Error', httpStatus: null,
        errorCode: denial.requiredRole === 'manage' ? MACHINE_MANAGE_REQUIRED : denial.code,
        ...('accountUpgradeRequired' in denial && denial.accountUpgradeRequired ? { nativeErrorReason: ACCOUNT_UPGRADE_REQUIRED_REASON } : {}) };
}

/** A read or write of an Environment's database, or a Link-scoped deployment read whose
 * Environment/Link owner authorizes the requester at mint (never Machine-local database actions). */
function readDeploymentReadCarrierScope(
    input: ExternalActionExecutionMachineAdmissionInput,
): DeploymentReadAdmissionV1 | undefined {
    let admission: DeploymentReadAdmissionV1 | undefined;
    try {
        admission = input.envelope
            ? projectExternalActionDeploymentReadEnvelopeAdmissionV1({ actionId: input.actionId, envelope: input.envelope })
            : input.executionBinding?.actionId === input.actionId ? input.executionBinding.deploymentReadAdmission : undefined;
    } catch {
        return undefined;
    }
    return isDeploymentReadCarrierAdmissionV1(admission) ? admission : undefined;
}

/**
 * Authorize a Link-only Guest for a specific carrier Machine BEFORE reading Machine
 * existence/availability/capabilities, preventing cross-account Machine probing oracles.
 */
async function hasLinkGrantForDeploymentReadCarrierInTx(
    reader: Tx,
    actorAccountId: string,
    machineId: string,
    scope: Exclude<DeploymentReadAdmissionV1, { databaseEnvironment: unknown }>,
    authentication?: Partial<import('@/app/teams/actorContext').TeamOperationAuthenticationContext>,
): Promise<boolean> {
    if ('databaseTarget' in scope) {
        if (!await hasReceiptLinkGrantInTx(reader, scope.targetLinkId, actorAccountId, authentication)) return false;
        if (scope.databaseTarget.kind === 'managed_deployment') {
            return await reader.deploymentEnvironment.findFirst({
                where: {
                    id: scope.environmentId,
                    controllerMachineId: machineId,
                    deletedAt: null,
                    targetLinks: {
                        some: {
                            id: scope.targetLinkId,
                            role: 'data',
                            sourceKind: 'plugin',
                            deletedAt: null,
                            detachedAt: null,
                        },
                    },
                },
                select: { id: true },
            }) !== null;
        }
        return await reader.deploymentTargetLink.findFirst({
            where: {
                id: scope.targetLinkId,
                environmentId: scope.environmentId,
                role: 'runtime',
                deletedAt: null,
                detachedAt: null,
                environment: { deletedAt: null, runtimeTargetLinkId: scope.targetLinkId },
                machines: { some: { machineId, state: 'active' } },
            },
            select: { id: true },
        }) !== null;
    }
    if (scope.actionId === 'deployments.health.current') {
        if (scope.machineId !== machineId) return false;
        if (!await hasReceiptLinkGrantInTx(reader, scope.targetLinkId, actorAccountId, authentication)) return false;
        return await reader.deploymentEnvironment.findFirst({
            where: {
                id: scope.environmentId,
                controllerMachineId: machineId,
                deletedAt: null,
                runtimeTargetLinkId: scope.targetLinkId,
            },
            select: { id: true },
        }) !== null;
    }
    if (!('deploymentId' in scope)) return false;
    const receipt = await reader.deployment.findFirst({
        where: { id: scope.deploymentId, environmentId: scope.environmentId },
        select: { targetLinkId: true, acceptedControllerMachineId: true, acceptedBuildMachineId: true },
    });
    const targetLinkId = 'targetLinkId' in scope && scope.targetLinkId !== undefined ? scope.targetLinkId : receipt?.targetLinkId;
    if (!receipt || !targetLinkId || receipt.targetLinkId !== targetLinkId) return false;
    if (!await hasReceiptLinkGrantInTx(reader, targetLinkId, actorAccountId, authentication)) return false;
    if (scope.actionId === DEPLOYMENT_LOGS_READ_ACTION_ID_V1) {
        if (receipt.acceptedControllerMachineId === machineId || receipt.acceptedBuildMachineId === machineId) return true;
        return await reader.deploymentEnvironment.findFirst({
            where: {
                id: scope.environmentId,
                OR: [
                    { controllerMachineId: machineId },
                    { buildMachineId: machineId },
                    { targetLinks: { some: { id: targetLinkId, machines: { some: { machineId } } } } },
                ],
            },
            select: { id: true },
        }) !== null;
    }
    return await reader.deploymentTargetLink.findFirst({
        where: {
            id: targetLinkId,
            environmentId: scope.environmentId,
            role: 'runtime',
            deletedAt: null,
            detachedAt: null,
            environment: { deletedAt: null, runtimeTargetLinkId: targetLinkId },
            OR: [
                { machines: { some: { machineId, state: 'active' } } },
                ...(scope.actionId === DEPLOYMENT_DATA_SIZE_ACTION_ID_V1 ? [{ environment: { controllerMachineId: machineId } }] : []),
            ],
        },
        select: { id: true },
    }) !== null;
}

/** A stored-Domain maintenance replacement (`deployments.domains.add` carrying `maintenanceSource`),
 * whose Environment manager authority and retained Domain revision are decided by the deployment
 * root admission and Domain owners rather than controller Machine `manage` custody. */
function isDeploymentDomainMaintenanceAction(input: ExternalActionExecutionMachineAdmissionInput): boolean {
    if (input.actionId !== 'deployments.domains.add') return false;
    try {
        const admission = input.envelope
            ? projectExternalActionDeploymentNativeEnvelopeAdmissionV1({ actionId: input.actionId, envelope: input.envelope })
            : input.executionBinding?.actionId === input.actionId ? input.executionBinding.deploymentNativeAdmission : undefined;
        return isDeploymentDomainNativeAdmissionV1(admission)
            && admission.actionId === 'deployments.domains.add'
            && admission.maintenanceSource !== undefined;
    } catch {
        return false;
    }
}

async function resolveExternalActionExecutionMachineAccessInTx(
    reader: Tx, input: ExternalActionExecutionMachineAdmissionInput,
): Promise<ExternalActionExecutionMachineAdmission | InvalidExternalActionMachineEnvelope> {
    if (input.nativePurpose) {
        const action = SignedRootActionIdSchema.safeParse(input.actionId);
        if (!action.success || getActionSpec(action.data).originalExecution?.nativePurpose !== input.nativePurpose) {
            return { kind: 'denied', code: 'access_denied' };
        }
        // A new Machine secret acquisition is its natural admission boundary,
        // including for a retained Account Action. Public reads retain Use.
        return resolveMachineAdmissionInTx(reader, { actorAccountId: input.actorAccountId, machineId: input.machineId,
            requiredRole: 'manage', callerAuthority: input.callerAuthority ?? input.authentication?.authenticationAuthority
                ?? (input.executionBinding ? readExternalActionBindingAuthority(input.executionBinding) : undefined),
            sessionActionOrigin: input.sessionActionOrigin ?? input.executionBinding?.sessionActionOrigin,
            executionBinding: input.executionBinding,
            ...(input.requireOnline === undefined ? {} : { requireOnline: input.requireOnline }) });
    }
    if (input.workflowAdmission) {
        const binding = input.workflowAdmission.binding;
        if (input.actorAccountId !== binding.accountId || input.machineId !== binding.machineId) {
            return { kind: 'denied', code: 'machine_unavailable' };
        }
        const admitted = await readAdmittedExternalActionMachineInTx(reader, binding, input.machineId, binding.installationId);
        return admitted ? { ...admitted, role: binding.admittedMachineRole } : { kind: 'denied', code: 'machine_unavailable' };
    }
    const native = input.executionBinding;
    const requesterOperationRead = input.requesterOperationRead || native?.requesterOperationRead;
    const telemetryRead = input.telemetryCollectorCodec || native?.telemetryCollectorCodec;
    const collectorScope = telemetryRead && (native?.deploymentReadAdmission
        ?? (input.envelope?.v === 2 ? input.envelope.deploymentReadAdmission : undefined));
    const selectInstalledCarrierInTx = async (
        options?: Readonly<{ scopedDeploymentReadCarrier?: true }>,
    ): Promise<ExternalActionExecutionMachineAdmission> => {
        const machine = await reader.machine.findUnique({ where: { id: input.machineId }, select: {
            accountId: true, kind: true, installationId: true, revokedAt: true, replacedByMachineId: true,
            installationPublicKey: true, accessClass: true, account: { select: { encryptionMode: true } },
        } });
        const mode = machine && resolveEffectiveAccountEncryptionModeFromAccountRow(machine.account);
        if ((input.requesterOperationRead || options?.scopedDeploymentReadCarrier) && !machine?.installationPublicKey
            || telemetryRead && (input.actionId !== ACTION_INVOKE_ACTION_ID_V1
                || input.envelope?.target?.kind !== 'machine' || input.envelope.target.machineId !== input.machineId
                || input.envelope.target.project || input.sessionActionOrigin
                    && !(collectorScope && 'savedHealthWatcher' in collectorScope) && (input.envelope.v !== 2
                    || !isSessionDeploymentTelemetryReadAdmissionV1(input.envelope.deploymentReadAdmission)))
            || !machine?.installationId || mode?.status !== 'ready'
            || classifyMachineAvailabilityState(machine) !== 'available'
            || machine.kind === 'ephemeral_session_runner' && machine.accountId !== input.actorAccountId
            || native && (native.actionId !== input.actionId || native.accountId !== input.actorAccountId
                || native.machineId !== input.machineId || native.custodianAccountId !== machine.accountId
                || native.installationId !== machine.installationId)) return { kind: 'denied', code: 'machine_unavailable' };
        // The Machine matches these Teams with its owner's signed share; the signed root carries them from here.
        const admittedTeamIds = requesterOperationRead && !native && machine.accountId !== input.actorAccountId
            ? (await readActiveMachineAdmissionInTx(reader, input))?.admittedTeamIds : undefined;
        return { kind: 'admitted', actorAccountId: input.actorAccountId, machineId: input.machineId, role: 'use',
            custodianAccountId: machine.accountId, installationId: machine.installationId, encryptionMode: mode.mode,
            ...(admittedTeamIds ? { admittedTeamIds } : {}),
            ...(input.requesterOperationRead || input.telemetryCollectorCodec || options?.scopedDeploymentReadCarrier
                ? { selectedInstallationPublicKey: machine.installationPublicKey,
                    selectedInstallationAccessClass: machine.accessClass } : {}),
            ...(options?.scopedDeploymentReadCarrier ? { scopedDeploymentReadCarrier: true as const } : {}) };
    };
    if (requesterOperationRead || telemetryRead) {
        // Select the installed carrier. The deployment Environment or operation
        // owner authorizes access to the exact resource under the original Account.
        return selectInstalledCarrierInTx();
    }
    if (native?.managedContinuation && !isHomeKeptRunStartV1(native) && input.actionId === native.actionId && input.actorAccountId === native.accountId
        && input.machineId === native.machineId) {
        const admitted = input.managedCreationAdmission ? readSelectedManagedCreationChildAdmission(input.managedCreationAdmission, native)
            : (await readAdmittedManagedCreationChildInTx(reader, native))?.machineAdmission;
        return admitted ?? { kind: 'denied', code: 'machine_unavailable' };
    }
    const nativePresetController = readSessionPresetControllerV1(native?.sessionPresetAcquisition);
    if (native?.sessionPresetAcquisition && native.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
        && input.actionId === native.actionId && input.actorAccountId === native.accountId && input.machineId === native.machineId
        && native.target.kind === 'machine' && native.target.machineId === native.machineId
        && native.sessionPresetAcquisition.selection.homeId === native.serverIdentityId
        && (nativePresetController ? nativePresetController.machineId === native.machineId
            && nativePresetController.installationId === native.installationId : native.accountId === native.custodianAccountId)) {
        // The root already admitted this preset carrier; grants are checked at the next root.
        const admitted = await readAdmittedExternalActionMachineInTx(reader, native, native.machineId, native.installationId);
        return admitted ? { ...admitted, role: native.admittedMachineRole ?? admitted.role,
            sessionPresetAcquisition: native.sessionPresetAcquisition } : { kind: 'denied', code: 'machine_unavailable' };
    }
    if (native && native.admittedMachineRole === 'manage'
        && input.actionId === native.actionId && isReviewedSetupAgentInstall(native.actionId, native.workflowActionOrigin)
        && input.actorAccountId === native.accountId && input.machineId === native.machineId
        && native.target.kind === 'machine' && native.target.machineId === native.machineId) {
        const admitted = await readAdmittedExternalActionMachineInTx(reader, native, native.machineId, native.installationId);
        return admitted ? { ...admitted, role: native.admittedMachineRole } : { kind: 'denied', code: 'machine_unavailable' };
    }
    if (native && (isManagedControlAdmissionActionIdV1(native.actionId)
        || isExternalActionManagedResourceAction(native.actionId) && native.actionId !== 'machines.managed.credentials.install')
        && native.managedAdmission?.actionId === native.actionId && input.actionId === native.actionId
        && input.actorAccountId === native.accountId && input.machineId === native.machineId
        && native.target.kind === 'machine' && native.target.machineId === native.machineId) {
        // The signed resource scope admits its carrier. Domain admission still
        // decides new native work; later effects consume that accepted tuple.
        const admitted = await readAdmittedExternalActionMachineInTx(reader, native, native.machineId, native.installationId);
        return admitted ? { ...admitted, role: native.admittedMachineRole ?? admitted.role }
            : { kind: 'denied', code: 'machine_unavailable' };
    }
    // Exact native binding admission is mandatory even for a controller manager.
    if (input.actionId === 'machines.managed.credentials.install') return resolveManagedNativeCredentialActionMachineAdmissionInTx(reader, { ...input, actionId: input.actionId });
    if (input.actionId === MANAGED_EXEC_ACTION_ID_V1) return resolveManagedActionMachineAdmissionInTx(reader, input);
    const deploymentReadScope = readDeploymentReadCarrierScope(input);
    if (deploymentReadScope || isDeploymentDomainMaintenanceAction(input)) {
        // Without Machine Use, authorize the requested deployment scope before selecting its installed carrier.
        const resolvedAuthority = input.callerAuthority ?? input.authentication?.authenticationAuthority
            ?? (input.executionBinding ? readExternalActionBindingAuthority(input.executionBinding) : undefined);
        const isDatabaseScope = deploymentReadScope !== undefined && isEnvironmentDatabaseAdmissionV1(deploymentReadScope);
        const ordinaryCarrier = await resolveMachineAdmissionInTx(reader, { actorAccountId: input.actorAccountId, machineId: input.machineId,
            callerAuthority: resolvedAuthority,
            sessionActionOrigin: input.sessionActionOrigin ?? input.executionBinding?.sessionActionOrigin,
            executionBinding: input.executionBinding, requireOnline: input.requireOnline ?? false,
            ...(deploymentReadScope && !isDatabaseScope ? { actionId: input.actionId } : {}) });
        if (ordinaryCarrier.kind === 'admitted' || !deploymentReadScope) return ordinaryCarrier;
        const authentication = {
            ...input.authentication,
            authenticationAuthority: resolvedAuthority,
            ...(input.authentication?.authenticationEvidence === undefined && input.executionBinding && 'authentication' in input.executionBinding
                ? { authenticationEvidence: input.executionBinding.authentication.evidence }
                : {}),
        };
        const hasScopedAccess = 'databaseEnvironment' in deploymentReadScope
            ? (await readDeploymentDatabaseEnvironmentControllerInTx(reader, {
                accountId: input.actorAccountId, machineId: input.machineId, scope: deploymentReadScope, authentication,
            }))?.ok === true
            : await hasLinkGrantForDeploymentReadCarrierInTx(reader, input.actorAccountId, input.machineId, deploymentReadScope, authentication);
        if (!hasScopedAccess) return ordinaryCarrier;
        return selectInstalledCarrierInTx({ scopedDeploymentReadCarrier: true });
    }
    const action = SignedRootActionIdSchema.safeParse(input.actionId);
    const spec = action.success ? getActionSpec(action.data) : null;
    const placements = spec?.executionPlacements ?? [];
    const accountPlaced = spec?.executionPlacement === 'account' && input.actionId !== SESSION_SPAWN_NEW_ACTION_ID_V1
        && !placements.includes('machine') && !placements.includes('client');
    const clientCarrier = spec?.executionPlacement === 'client' && !spec.bindings?.rpcMethod && !placements.includes('machine');
    // A real Account requester can reach the restart's installed host with Use.
    // The host proves the decrypted Session target before the restart can execute.
    const accountRefreshCarrier = input.actionId === SESSION_RUNTIME_REFRESH_ACTION_ID_V1
        && !input.sessionActionOrigin && !native?.sessionActionOrigin && !native?.workflowActionOrigin
        && (native ? 'authentication' in native && native.authentication.kind === 'account'
            : input.authentication?.authenticationAuthority === 'present_user');
    let contributedMachineRole: ReturnType<typeof readContributedActionMachineAdmissionV1>;
    if (input.actionId === ACTION_INVOKE_ACTION_ID_V1 && input.envelope?.target?.kind === 'machine'
        && input.envelope.target.machineId === input.machineId) {
        try {
            const contribution = projectExternalActionContributedActionEnvelopeV1({ actionId: input.actionId, envelope: input.envelope });
            contributedMachineRole = contribution && readContributedActionMachineAdmissionV1(contribution);
        } catch (error) {
            return { kind: 'denied', code: 'invalid_envelope',
                failureCause: projectActionFailureCauseV1(error, 'external_action.envelope_admission') };
        }
    }
    // This Machine carries an Account Action; it does not execute its domain
    // effect. Use admits the carrier, while the Account route owns the actual
    // Session/resource permission (including managed wake's separate Manage).
    // A pure client Action without a raw RPC likewise only uses this carrier;
    // reverse dispatch selects the invoking Account's App, not the custodian's.
    // Declared RPCs and input-dependent Machine variants retain their own policy.
    let sessionSpawnAdmission: ApiTokenSessionSpawnAdmissionV1 | undefined;
    if (input.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && input.envelope) {
        try { sessionSpawnAdmission = readExternalActionSessionSpawnAdmission(input.envelope, {
            serverId: await initializeServerIdentityCache(), target: input.envelope.target }); }
        catch { return { kind: 'denied', code: 'unsupported_operation' }; }
    }
    // A replay consumes the signed start; only the mint decides it.
    const signedPlacement = native && native.actionId === input.actionId && native.accountId === input.actorAccountId
        && native.machineId === input.machineId
        ? native.restrictedSessionSpawnCodec || native.restrictedReviewStartCodec ? 'scoped'
            : native.fullRequesterStart ? 'full' : undefined
        : undefined;
    const requesterStart: MachineAdmissionInput['requesterStart'] = native ? signedPlacement ? { kind: 'signed', placement: signedPlacement,
        custodianAccountId: native.custodianAccountId, installationId: native.installationId } : undefined
        : input.requesterStart?.kind === 'session' && sessionSpawnAdmission?.managedPresetAcquisition
            ? undefined : input.requesterStart;
    const ordinary = await resolveMachineAdmissionInTx(reader, { actorAccountId: input.actorAccountId, machineId: input.machineId,
        ...(requesterStart ? { requesterStart } : {}),
        driveCallerMachineId: input.driveCallerMachineId,
        callerAuthority: input.callerAuthority ?? input.authentication?.authenticationAuthority
            ?? (input.executionBinding ? readExternalActionBindingAuthority(input.executionBinding) : undefined),
        sessionActionOrigin: input.sessionActionOrigin ?? input.executionBinding?.sessionActionOrigin,
        executionBinding: input.executionBinding, sessionSpawnAdmission,
        externalSessionCloud: input.envelope && readExternalSessionCloudActionScopeV1(input.actionId, input.envelope),
        notificationChannelOptions: input.envelope?.v === 1 && requestsNotificationChannelOptionsV1(input.actionId, input.envelope.input),
        retainDisconnectedDiagnostic: input.retainDisconnectedDiagnostic,
        // These exact inventory reads need the live Agent. Refuse at mint before
        // the requester seals credentials for an installation that cannot answer.
        requireOnline: input.requireOnline ?? (input.carrier === 'select' && isLiveAgentInventoryActionIdV1(input.actionId)),
        ...(input.actionId === 'approval.request.decide'
            ? { rpcMethod: RPC_METHODS.APPROVAL_REQUEST_REPLAY_APPROVED }
            : contributedMachineRole ? { requiredRole: contributedMachineRole, operationRpcMethod: input.actionId }
                : accountPlaced || clientCarrier || accountRefreshCarrier ? {} : { actionId: input.actionId }) });
    if (ordinary.kind === 'denied' && ordinary.code === 'machine_reach_denied') return ordinary;
    if (sessionSpawnAdmission?.managedPresetAcquisition) {
        if (sessionSpawnAdmission.executionTarget.serverId !== sessionSpawnAdmission.managedPresetAcquisition.selection.homeId
            || sessionSpawnAdmission.executionTarget.machineId !== input.machineId) return { kind: 'denied', code: 'access_denied' };
        const started = await resolveSessionPresetActionMachineAdmissionInTx(reader, { ...input,
            acquisition: sessionSpawnAdmission.managedPresetAcquisition,
            ...(ordinary.kind === 'admitted' ? { ordinaryAdmission: ordinary } : {}),
        });
        if (started.kind !== 'admitted' || !started.sessionPresetAcquisition?.admission?.delegated
            || started.custodianAccountId === input.actorAccountId
            || input.requesterStart?.kind !== 'session' || !input.requesterStart.startsWithoutSignIn) return started;
        // The person's Agent brings no sign-in to that computer, even where the person has full access.
        return { ...started, requesterStart: { placement: 'scoped', startsWithoutSignIn: true,
            effectiveAccessClass: await resolveEffectiveMachineAccessClassInTx(reader, { machineId: input.machineId, actorAccountId: input.actorAccountId }) } };
    }
    if (ordinary.kind === 'admitted' && ordinary.custodianAccountId !== input.actorAccountId
        && (input.actionId === 'machines.managed.acquire' || input.actionId === 'machines.managed.cancel' || input.actionId === 'machines.managed.delete')) {
        return resolveManagedActionMachineAdmissionInTx(reader, { ...input, ordinaryAdmission: ordinary });
    }
    return ordinary.kind === 'admitted' || input.actionId !== 'machines.managed.acquire'
        && !isExternalActionManagedResourceAction(input.actionId) && !isManagedControlAdmissionActionIdV1(input.actionId)
        ? ordinary : resolveManagedActionMachineAdmissionInTx(reader, input);
}

/** Existing host-private phases are effects of an accepted root, never public originators. */
function parseExternalActionEffectAction(binding: ExternalActionExecutionAuthorizationBindingV1, actionId: string) {
    return (isDocDiscussionEffect(binding.actionId, actionId) || isDocReadEffect(binding.actionId, actionId)
        || isSecondOpinionEffect(binding.actionId, actionId))
        ? SignedRootActionIdSchema.safeParse(actionId)
        : (binding.handoffContinuation && binding.handoffAdmission && binding.actionId === actionId
            && isOriginalAccountHandoffAction(actionId)
            || binding.actionId === 'session.handoff' && !binding.handoffContinuation && !binding.handoffPreflight
            && binding.handoffAdmission && actionId === 'session.handoff.prepare_target')
        ? ActionIdSchema.safeParse(actionId)
        : 'authentication' in binding && (binding.authentication.kind === 'account'
            || binding.authentication.kind === 'terminal' && isOriginalTerminalExecutionAction(actionId, binding)
            || readExternalActionSessionProposalSurface(binding) !== undefined)
            ? SignedRootActionIdSchema.safeParse(actionId) : PublicActionIdSchema.safeParse(actionId);
}

/** Private phases spend only the original accepted handoff grant, never a fresh spawn grant. */
export function readExternalActionCredentialActionId(binding: ExternalActionExecutionAuthorizationBindingV1): string {
    return binding.handoffContinuation && binding.handoffAdmission
        && (isOriginalAccountHandoffAction(binding.actionId) || binding.actionId === 'session.spawn_new')
        ? 'session.handoff' : binding.actionId;
}

export { isExternalActionAuthorizationBoundToEnvelope };

/** The signed credential owner projects provenance once for admission and principals. */
/** Project the signed root's authority, narrowed only by the authenticated invocation ceiling. */
export function projectExternalActionBoundPrincipal(binding: ExternalActionExecutionAuthorizationBindingV1,
    current: ExternalActionServerPrincipalV1,
    authorityCeiling?: ExternalActionServerPrincipalV1['authority']): (ExternalActionServerPrincipalV1
        & Readonly<{ authority: ActionRequiredAuthority }>) | null {
    if (current.accountId !== binding.accountId) return null;
    if ('authentication' in binding) {
        if (!('authentication' in current) && current.credentialId !== binding.startedByApiTokenId) return null;
        if (binding.workflowActionOrigin) return { accountId: binding.accountId, authentication: binding.authentication,
            authority: 'account_automation', workflowActionOrigin: binding.workflowActionOrigin };
        if (binding.sessionActionOrigin) return { accountId: binding.accountId, authentication: binding.authentication,
            authority: 'account_automation', sessionActionOrigin: binding.sessionActionOrigin };
        const authentication = binding.authentication.kind === 'terminal'
            ? { authentication: binding.authentication } : { authentication: binding.authentication };
        return { accountId: binding.accountId, ...authentication,
            authority: narrowCredentialAuthority(readExternalActionBindingAuthority(binding, current.authority), authorityCeiling) };
    }
    if ('authentication' in current) return null;
    return { accountId: binding.accountId, authority: 'account_automation', principalId: binding.principalId,
        credentialId: binding.credentialId, grant: binding.grant,
        ...(binding.patSurface === undefined ? {} : { patSurface: binding.patSurface }),
        ...(binding.workflowActionOrigin ? { workflowActionOrigin: binding.workflowActionOrigin } : {}) };
}

/** Keep verified private facts while the signed root owns immutable public provenance. */
function projectVerifiedExternalActionBoundPrincipal(binding: ExternalActionExecutionAuthorizationBindingV1,
    current: VerifiedExternalActionPrincipal): VerifiedExternalActionPrincipal | null {
    const bound = projectExternalActionBoundPrincipal(binding, current);
    if (!bound) return null;
    // Signed facts were read from this exact binding by the credential owner.
    if ('authentication' in current) return current;
    return 'authentication' in bound ? null : { ...current, ...bound };
}

/** Attribution for a signature-proved admitted job, never a fresh credential admission. */
function projectAcceptedDeploymentPrincipal(binding: ExternalActionExecutionAuthorizationBindingV1): VerifiedExternalActionPrincipal | null {
    const captured: VerifiedExternalActionPrincipal = 'authentication' in binding
        ? { accountId: binding.accountId,
            ...(binding.authentication.kind === 'terminal'
                ? { authentication: binding.authentication } : { authentication: binding.authentication }),
            authority: readExternalActionBindingAuthority(binding),
            ...(binding.authentication.evidence ? { authenticationEvidence: binding.authentication.evidence } : {}) }
        : { accountId: binding.accountId, principalId: binding.principalId, credentialId: binding.credentialId,
            authority: 'account_automation', grant: binding.grant,
            // These credential-management facts are not consumed by finite deployment effects.
            expiresAt: null, parentTokenId: null, embedConfig: null };
    const bound = projectExternalActionBoundPrincipal(binding, captured);
    return bound ? { ...captured, ...bound } : null;
}

/**
 * Signed steps of an admitted finite native operation retain the mint's identity.
 * Receipt-backed operations consume the existing accepted-job lookup; other native
 * operations retain their signed admission and the executor's local cancel signal.
 * Every daemon-signed or person-presented root relay is new work and re-enters
 * full admission. A Workflow receipt keeps its active-Run lookup in the job owner.
 */
export function readAdmittedFiniteOperationPrincipal(binding: ExternalActionExecutionAuthorizationBindingV1,
    authorityCeiling?: ExternalActionServerPrincipalV1['authority'],
    acceptedDeployment?: NonNullable<Awaited<ReturnType<typeof readAcceptedDeploymentReceiptInTx>>>,
): VerifiedExternalActionPrincipal | null {
    const native = binding.deploymentNativeAdmission;
    const read = binding.deploymentReadAdmission;
    // A database target list keeps its ordinary per-request reads (isContributedRootEnvironmentRead).
    const finiteRead = read?.actionId === binding.actionId && read.actionId !== DEPLOYMENT_LOGS_READ_ACTION_ID_V1
        && !('databaseEnvironment' in read);
    const presetPreparation = binding.presetPreparationAdmission;
    const finitePresetPreparation = isMachinePresetFiniteOperationActionIdV1(binding.actionId) && presetPreparation !== undefined
        && presetPreparation.homeId === binding.serverIdentityId
        && (binding.actionId === MACHINE_PRESET_PREPARE_ACTION_ID_V1
            ? 'machineId' in presetPreparation && presetPreparation.machineId === binding.machineId
            : !('machineId' in presetPreparation));
    if (binding.handoffAdmission
        || presetPreparation && !finitePresetPreparation
        || !acceptedDeployment && !finitePresetPreparation && (binding.workflowActionOrigin || !native && !finiteRead && !(isDeploymentDomainDnsActionIdV1(binding.actionId) && binding.environmentId)
            || deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== undefined)
        || native && (native.environmentId !== binding.environmentId
            || 'actionId' in native && binding.actionId !== native.actionId
            || 'machineId' in native && native.machineId !== binding.machineId
            || 'installationId' in native && native.installationId !== binding.installationId)
        || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId) return null;
    const captured = projectAcceptedDeploymentPrincipal(binding);
    const principal = captured && projectExternalActionBoundPrincipal(binding, captured, authorityCeiling);
    return captured && principal ? { ...captured, ...principal } : null;
}

/** The installed publisher transports an admitted Run; its credential never becomes the requester. */
export async function verifyWorkflowExternalActionRequesterAuthorization(input: Readonly<{
    authorization: ExternalActionExecutionAuthorizationV1;
    actionId: string;
    origin: NonNullable<ExternalActionExecutionAuthorizationBindingV1['workflowActionOrigin']>;
    publisherAccountId: string;
    publisherCustodianAccountId: string;
    publisherMachineId: string;
    publisherInstallationId: string;
    target?: ExternalActionTargetV1;
    preparationAdmission?: ExternalActionExecutionAuthorizationBindingV1['deploymentPreparationAdmission'];
    deploymentNativeAdmission?: ExternalActionExecutionAuthorizationBindingV1['deploymentNativeAdmission'];
    deploymentDeployInput?: unknown;
}>): Promise<WorkflowExternalActionAdmission | null> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(input.authorization.token);
    const reviewedChild = input.origin.reviewedChild;
    const combinedActionId = reviewedChild?.actionId ?? binding?.actionId;
    const declaredAgent = binding?.actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
        && isReviewedSetupAgentInstall(input.actionId, input.origin);
    const fleetUpdateLeaf = binding?.actionId === MACHINE_SETUP_UPDATES_ROLLOUT_ACTION_ID_V1
        && input.actionId === MACHINE_SETUP_UPDATES_APPLY_ACTION_ID_V1
        && reviewedChild?.actionId === input.actionId;
    // The Run is the root's own Run, or a reviewed child's Run. A root's own Run
    // may carry the live Run's exact leaf proof for the receiver; it never names the Run.
    const isAdmittedRun = (actionId: typeof combinedActionId, child?: typeof reviewedChild) => !!binding && !!actionId
        && isMachineSetupCombinedActionIdV1(actionId) && deriveMachineSetupCombinedRunIdV1({ actionId,
            homeId: binding.serverIdentityId, accountId: binding.accountId, requestId: binding.requestId,
            ...(child ? { reviewedChild: child } : {}) }) === input.origin.runId;
    if (!binding || !matchesExternalActionAuthorizationBinding(binding, input.authorization.binding)
        || binding.serverIdentityId !== await initializeServerIdentityCache()
        || binding.custodianAccountId !== input.publisherCustodianAccountId
        || ('authentication' in binding ? binding.accountId : binding.custodianAccountId) !== input.publisherAccountId
        || binding.machineId !== input.publisherMachineId
        || binding.installationId !== input.publisherInstallationId
        || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId
        || binding.admittedMachineRole !== 'manage'
        || !isAdmittedRun(combinedActionId, reviewedChild)
            && !((declaredAgent || fleetUpdateLeaf || reviewedChild?.actionId === binding.actionId)
                && isAdmittedRun(binding.actionId))) return null;
    // A spawn- or template-reviewed Setup parent admitted only its own Machine; its reviewed child digest pins the plan.
    const spawnSetupScope: Extract<NonNullable<ExternalActionExecutionAuthorizationBindingV1['deploymentPreparationAdmission']>,
        { operation: 'setup' }> | undefined = binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
            || isBotTemplateCopyOrUpdateActionIdV1(binding.actionId)
            ? { operation: 'setup', machineTargets: [binding.machineId], deployments: [] } : undefined;
    const scope = binding.deploymentPreparationAdmission ?? spawnSetupScope;
    const target = input.target ?? binding.target;
    if (target.kind !== 'machine') return null;
    if (scope?.operation !== 'setup') return null;
    const child = input.preparationAdmission;
    let reviewedDeploymentCandidate: WorkflowExternalActionAdmission['reviewedDeploymentCandidate'];
    if (declaredAgent) {
        // The receiver opens the leaf against this same digest. Home only
        // matches the proof to an operand the exact Apply Plan admitted.
        if (!scope.machineTargets?.includes(target.machineId)
            || !scope.agentInstalls?.some(selection => selection.machineId === target.machineId
                && selection.inputDigest === reviewedChild?.inputDigest)) return null;
    } else if (input.actionId === DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
        if (child?.operation !== 'template' || child.machineId !== target.machineId
            || !scope.catalogApps?.some(admitted => sameManagedInput(admitted, child))) return null;
    } else if (input.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1) {
        const parsedDeploy = input.deploymentDeployInput !== undefined
            ? DeploymentDeployInputV1Schema.safeParse(input.deploymentDeployInput) : undefined;
        if (input.deploymentDeployInput !== undefined && !parsedDeploy?.success) return null;
        const deploy = parsedDeploy?.success ? parsedDeploy.data : undefined;
        const matchedDeployments = input.deploymentNativeAdmission && !('kind' in input.deploymentNativeAdmission)
            ? scope.deployments.filter(admitted => admitted.machineId === target.machineId
                && admitted.environment.id === input.deploymentNativeAdmission!.environmentId
                && (!deploy || (deploy.environmentId === admitted.environment.id
                    && admitted.environment.revision === deploy.expectedRevision
                    && admitted.target.id === deploy.targetLinkId
                    && admitted.target.revision === deploy.expectedTargetLinkRevision
                    && sameManagedInput(admitted.candidate, {
                        contentArtifactId: deploy.contentArtifactId,
                        contentHeaderVersion: deploy.contentHeaderVersion,
                        contentBodyVersion: deploy.contentBodyVersion,
                    }))))
            : [];
        const admittedDeployment = matchedDeployments.length === 1 ? matchedDeployments[0] : undefined;
        if (!admittedDeployment) return null;
        reviewedDeploymentCandidate = admittedDeployment.candidate;
    } else if (child?.operation !== 'setup'
        || !child.machineTargets?.includes(target.machineId)
        || !child.machineTargets.every(machineId => scope.machineTargets?.includes(machineId))
        || !child.deployments.every(selected => scope.deployments.some(admitted => sameManagedInput(admitted, selected)))
        || !(child.catalogSources ?? []).every(selected => (scope.catalogSources ?? []).some(admitted => sameManagedInput(admitted, selected)))
        || !(child.catalogApps ?? []).every(selected => (scope.catalogApps ?? []).some(admitted => sameManagedInput(admitted, selected)))
        || !(child.connectorGrants ?? []).every(selected => (scope.connectorGrants ?? []).some(admitted => sameManagedInput(admitted, selected)))) return null;
    let receiverBinding = { ...binding, deploymentPreparationAdmission: child };
    if (target.machineId !== binding.machineId) {
        // The root admitted all selected Machines before any child effects.
        // Select this receiver's installation without evaluating its grants again.
        const admitted = await readAdmittedExternalActionMachineInTx(db, binding, target.machineId, undefined);
        if (!admitted) return null;
        receiverBinding = { ...receiverBinding, target, machineId: admitted.machineId,
            installationId: admitted.installationId, custodianAccountId: admitted.custodianAccountId };
    }
    const captured = projectAcceptedDeploymentPrincipal(receiverBinding);
    const principal = captured && projectExternalActionBoundPrincipal({ ...receiverBinding, workflowActionOrigin: input.origin }, captured);
    return principal ? { binding: { ...receiverBinding, admittedMachineRole: binding.admittedMachineRole }, principal,
        ...(reviewedDeploymentCandidate ? { reviewedDeploymentCandidate } : {}) } : null;
}

function readHandoffContinuationIssuanceAction(path: string): string | null {
    if (!path.startsWith(EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1) || !path.endsWith('/execution-authorization')) return null;
    try {
        const actionId = decodeURIComponent(path.slice(EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1.length).split('/')[0]);
        return (isOriginalAccountHandoffAction(actionId) && actionId !== 'session.handoff' || actionId === 'session.spawn_new')
            && path === bindExternalActionExecutionAuthorizationHttpPathV1(actionId) ? actionId : null;
    } catch { return null; }
}

/** The existing Session key and C41 admissions own both sides of one handoff. */
export async function readCurrentExternalActionHandoffBindingInTx(reader: Tx, input: Readonly<{
    accountId: string;
    admitSessionHandoff?: true;
    requireSourceOnline?: true;
    handoffAdmission: NonNullable<ExternalActionExecutionAuthorizationBindingV1['handoffAdmission']>
        | Pick<NonNullable<ExternalActionExecutionAuthorizationBindingV1['handoffAdmission']>, 'sessionId' | 'sourceMachineId' | 'targetMachineId'>;
}> & Partial<MachineOperationRequesterContext>): Promise<NonNullable<ExternalActionExecutionAuthorizationBindingV1['handoffAdmission']> | null> {
    const { handoffAdmission: handoff } = input;
    const source = await resolveMachineAdmissionInTx(reader, { actorAccountId: input.accountId,
        machineId: handoff.sourceMachineId, ...(input.requireSourceOnline ? { requireOnline: true } : {}) });
    const target = await resolveMachineAdmissionInTx(reader, { actorAccountId: input.accountId,
        callerAuthority: input.callerAuthority, sessionActionOrigin: input.sessionActionOrigin,
        machineId: handoff.targetMachineId, actionId: input.admitSessionHandoff ? SESSION_HANDOFF_ACTION_ID_V1 : 'session.open' });
    if (source.kind === 'admitted' && target.kind === 'denied' && target.code === PQ_ACCOUNT_FOREIGN_MACHINE) {
        throw createActionExecuteFailureError(target.accountUpgradeRequired
            ? createAccountUpgradeRequiredFailure() : createPqAccountForeignMachineFailure());
    }
    if (source.kind !== 'admitted' || target.kind !== 'admitted'
        || ('sourceInstallationId' in handoff && handoff.sourceInstallationId !== source.installationId)
        || ('targetInstallationId' in handoff && handoff.targetInstallationId !== target.installationId)
        || !await hasCurrentSessionActionRpcSourceBindingInTx(reader, { accountId: input.accountId,
            machineId: handoff.sourceMachineId, installationId: source.installationId,
            sourceSessionId: handoff.sessionId })) return null;
    // The source daemon reads this signed root as well, so it has to know the target's Team facts too.
    const targetMachineTeamIds = target.admittedTeamIds && supportsMachineOperationProtocolCapabilityV1(
        (await reader.machine.findUnique({ where: { id: handoff.sourceMachineId }, select: { operationProtocolCapabilities: true } }))
            ?.operationProtocolCapabilities, 'ownerShareAdmission') ? target.admittedTeamIds : undefined;
    return { sessionId: handoff.sessionId, sourceMachineId: handoff.sourceMachineId,
        targetMachineId: handoff.targetMachineId, sourceInstallationId: source.installationId,
        targetInstallationId: target.installationId, targetMachineRole: target.role,
        ...(targetMachineTeamIds ? { targetMachineTeamIds } : {}) };
}

type IssuedAcquireNativeFactPurpose = Readonly<{ kind: 'issued-managed-acquire-native-fact'; report: ManagedControllerReportV1 }>;
type IssuedIntentNativeFactPurpose = Readonly<{ kind: 'issued-managed-intent-native-fact'; report: ManagedControllerIntentReportV1 | ManagedControllerResizeReportV1 }>;
type IssuedNativeCredentialFactPurpose = Readonly<{ kind: 'issued-managed-native-credential-fact'; report: ReturnType<typeof ManagedControllerCredentialDeliveryReportV1Schema.parse> }>;
type RetainedDiscussionPublicationPurpose = Readonly<{ kind: 'retained-discussion-publication'; source: SessionInputSourceSessionV1 }>;
type ExternalActionVerificationPurpose = IssuedAcquireNativeFactPurpose | IssuedIntentNativeFactPurpose | IssuedNativeCredentialFactPurpose
    | RetainedDiscussionPublicationPurpose | Readonly<{ kind: 'admitted-managed-power-continuation' }>;

/** Consumption may end after submission; only that installed operation may report its disposition. */
async function isIssuedNativeCredentialFactReportInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    report: IssuedNativeCredentialFactPurpose['report']): Promise<boolean> {
    const accepted = binding.managedAdmission;
    const delivery = report.credentialDelivery;
    if (binding.actionId !== 'machines.managed.credentials.install' || accepted?.actionId !== binding.actionId
        || !('result' in delivery) || !sameManagedInput(accepted.input, delivery.request)
        || binding.serverIdentityId !== report.homeId || accepted.input.homeId !== report.homeId
        || accepted.input.managedId !== report.managedId
        || binding.machineId !== report.controller.machineId || binding.installationId !== report.controller.installationId) return false;
    try {
        const row = await requireCurrentManagedMachineInTx(reader, report,
            { requestAuthority: 'intent', allowInactiveCurrentIntent: true });
        if (row.custodianAccountId !== binding.custodianAccountId) return false;
        const current = await readManagedCredentialDeliverySubmittedAuthorityInTx(reader, {
            actorAccountId: binding.accountId, machineId: binding.machineId, request: accepted.input,
            authentication: { env: process.env, authority: readExternalActionBindingAuthority(binding),
                authenticationEvidence: 'authentication' in binding ? binding.authentication.evidence : undefined },
            continuingRequestId: binding.requestId,
            sessionActionOrigin: binding.sessionActionOrigin, sessionActionSource: binding.sessionActionSource,
        });
        return current !== null && (delivery.result.kind !== 'confirmed'
            || sameManagedInput(delivery.result.binding, current.binding.safeFacet));
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

/** Root verification only: final publication still opens the approved Artifact at its trusted host. */
async function isRetainedDiscussionPublicationSourceCurrentInTx(reader: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, source: SessionInputSourceSessionV1): Promise<boolean> {
    const original = binding.sessionActionOrigin;
    const installation = binding.sessionActionSource;
    if (!('authentication' in binding) || !['discussion.post', 'discussion.reply'].includes(binding.actionId)
        || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId
        || !original || !installation || installation.machineId !== binding.machineId
        || installation.installationId !== binding.installationId
        || !source.sourceInputId || !source.discussionAddressing
        || source.sourceSessionId !== original.caller.sessionId
        || source.sourceInputId !== original.sourceInputId || source.sourceTurnId !== original.sourceTurnId
        || source.discussionAddressing.participantSessionId !== source.sourceSessionId
        || !await isSessionInputSourceCurrentInTx(reader, binding.accountId, source)) return false;
    const retained = await readSessionMessageReplyInTx(reader, { accountId: binding.accountId,
        sessionId: source.sourceSessionId, localId: source.sourceInputId,
        authentication: { env: process.env, authority: 'account_automation', tokenEpoch: binding.authentication.tokenEpoch,
            authenticationEvidence: binding.authentication.evidence } });
    return retained.status === 'available' && retained.progress.mode === 'return' && !retained.progress.workflow
        && retained.progress.acceptedTurnId === source.sourceTurnId
        && sameStrictJsonValue(retained.progress.discussion, source.discussionAddressing);
}

/** The active resize request already admitted its actor; native facts do not re-check access or intent. */
async function isIssuedResizeNativeFactReportInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    report: ManagedControllerResizeReportV1): Promise<boolean> {
    if (binding.actionId !== MANAGED_RESIZE_ACTION_ID_V1 || binding.serverIdentityId !== report.homeId
        || binding.requestId !== report.requestId || binding.managedAdmission?.actionId !== binding.actionId
        || binding.managedAdmission.input.managedId !== report.managedId) return false;
    try {
        const row = await requireActiveManagedResizeInTx(reader, report);
        return row.custodianAccountId === binding.custodianAccountId;
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

/** Retirement closes effects, not facts of the submitted or still-current admitted command. */
async function isIssuedIntentNativeFactReportInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    report: ManagedControllerIntentReportV1): Promise<boolean> {
    if (!isManagedPowerOrDeleteActionIdV1(binding.actionId)
        || binding.serverIdentityId !== report.homeId || binding.requestId !== report.requestId
        || (report.controller !== undefined && (binding.machineId !== report.controller.machineId
            || binding.installationId !== report.controller.installationId))) return false;
    try {
        const row = await readManagedMachineInTx(reader, report);
        const pending = readManagedIntentReportAuthority(row, report);
        return row.custodianAccountId === binding.custodianAccountId && pending !== undefined
            && (binding.actionId === 'machines.managed.delete' ? pending.intent === 'delete' : pending.intent === 'stop' || pending.intent === 'suspend' || pending.intent === 'start' || pending.intent === 'resume');
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

async function isAdmittedManagedPowerContinuationInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    input: ManagedControllerCurrentnessV1): Promise<boolean> {
    const admitted = binding.managedAdmission;
    if (admitted?.actionId !== 'machines.managed.power.set'
        || binding.serverIdentityId !== input.homeId || binding.requestId !== input.requestId
        || admitted.input.homeId !== input.homeId || admitted.input.managedId !== input.managedId
        || (input.controller && (input.controller.machineId !== binding.machineId
            || input.controller.installationId !== binding.installationId))) return false;
    try {
        const row = await requireCurrentManagedMachineInTx(reader, input, { requestAuthority: 'intent' });
        const current = readManagedAdmissionState(row.admittedInput).currentAdmission;
        return row.custodianAccountId === binding.custodianAccountId
            && (input.controller !== undefined || (!!binding.managedAccountExecutor
                && binding.managedAccountExecutor.enrolledMachineId === row.enrolledMachineId))
            && current?.kind === 'control' && current.request.action === admitted.actionId
            && sameManagedInput(current.request.input, admitted.input);
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

/** A submitted purchase may still return its identity after its source stops admitting effects. */
async function isIssuedAcquireNativeFactReportInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    report: ManagedControllerReportV1): Promise<boolean> {
    if ((report.result.kind !== 'bound' && report.result.kind !== 'pending')
        || (binding.actionId !== 'machines.managed.acquire' && binding.actionId !== 'machines.managed.bootstrap.retry')
        || binding.serverIdentityId !== report.homeId
        || (report.controller !== undefined && (binding.machineId !== report.controller.machineId
            || binding.installationId !== report.controller.installationId))
        // Retry keeps its own signed Action correlation; its body addresses
        // the original purchase returned by the existing controller context.
        || (binding.actionId === 'machines.managed.acquire' && binding.requestId !== report.requestId)) return false;
    try {
        const row = await requireCurrentManagedMachineInTx(reader, report,
            { requestAuthority: 'creation', allowCanceledResourceReport: true });
        return row.custodianAccountId === binding.custodianAccountId
            && (row.allocation === 'may-exist' || (report.result.kind === 'bound' && row.allocation === 'bound'));
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

/**
 * A Machine target is placement for opaque Session input, not Session access.
 * The daemon resolves the decrypted selector and signs that Session target;
 * issuance, principal currentness and resolved-effect verification share this
 * owner and the existing exact Session/Machine access proof.
 */
export async function hasCurrentOriginalSessionActionTargetInTx(
    reader: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1,
    target: ExternalActionTargetV1 = binding.target,
): Promise<boolean> {
    const action = SignedRootActionIdSchema.safeParse(binding.actionId);
    const spec = action.success ? getActionSpec(action.data) : null;
    if (spec?.originalExecution?.sessionReceiver === 'linked_source_machine'
        && !binding.handoffAdmission && !binding.sessionActionOrigin
        && target.kind === 'session' && binding.target.kind === 'session') {
        if (target.sessionId !== binding.target.sessionId || binding.custodianAccountId !== binding.accountId) return false;
        // Home proves Account and installation custody. The receiving daemon
        // opens the opaque link and checks its exact Machine and native record.
        return (await reader.session.findFirst({
            where: { id: target.sessionId, accountId: binding.accountId, currentStorageState: 'machine_only',
                account: { Machine: { some: { id: binding.machineId, installationId: binding.installationId,
                    revokedAt: null, replacedByMachineId: null } } } },
            select: { id: true },
        })) !== null;
    }
    if (!('authentication' in binding) || binding.handoffAdmission || spec?.executionPlacement !== 'session') return true;
    // The installed transition coordinator reads ancestry before routing the
    // incumbent. Its exact HTTP/RPC purpose owners retain ordinary Session
    // access; a pre-existing Session/Machine access key is not its root contract.
    if (binding.actionId === 'session.agent.transition' || binding.actionId === 'session.continuation.inspect') return true;
    // A Run's assigned executor signs the call, while another admitted Machine
    // may host the exact target Session. Its existing key owner proves custody.
    if (binding.workflowActionOrigin) return binding.workflowActionOrigin.sessionAuthority !== undefined
        && binding.target.kind === 'session' && target.kind === 'session' && target.sessionId === binding.target.sessionId
        && hasCurrentMachineAccessForSessionInTx({ tx: reader, accountId: binding.accountId, sessionId: target.sessionId });
    if (target.kind === 'machine') return target.machineId === binding.machineId;
    if (binding.actionId === SESSION_RUNTIME_REFRESH_ACTION_ID_V1 && binding.authentication.kind === 'account'
        && !binding.sessionActionOrigin) {
        const host = await readCurrentCommittedSessionInputMachineTargetInTx(reader, target.sessionId);
        if (!host || host.machineId !== binding.machineId || host.installationId !== binding.installationId) return false;
        const access = await resolveSessionAccessForOperation(reader, {
            accountId: binding.accountId, sessionId: target.sessionId, capability: 'submitAgentInput',
            authentication: { env: process.env, authority: readExternalActionBindingAuthority(binding),
                authenticationEvidence: binding.authentication.evidence, tokenEpoch: binding.authentication.tokenEpoch },
        });
        return access.status === 'allowed';
    }
    // An Agent root acts for its requester. The source binding proves this
    // Machine hosts the caller Session, and the source daemon decided Machine
    // reach before Home signed. Like the Session-action RPC source binding, the
    // requester's own Machine may address that Account's Sessions hosted elsewhere.
    if (isAgentRootOnRequesterMachine(binding)) {
        if (!await reader.session.findFirst({ where: { id: target.sessionId, accountId: binding.accountId }, select: { id: true } })
            && !await hasSharedSessionMessageAccessInTx(reader, binding, target.sessionId)) return false;
        return (await reader.machine.findFirst({ where: { id: binding.machineId, accountId: binding.accountId,
            installationId: binding.installationId, revokedAt: null, replacedByMachineId: null }, select: { id: true } })) !== null;
    }
    return hasCurrentSessionScopedMachineAccessInTx({ tx: reader, accountId: binding.accountId,
        machineId: binding.machineId, sessionId: target.sessionId });
}

/** A person who may steer somebody else's Session may let their own Agent write to it. Its other Actions stay with the owner. */
async function hasSharedSessionMessageAccessInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1, sessionId: string,
    capability: 'submitAgentInput' | 'readTranscript' = 'submitAgentInput'): Promise<boolean> {
    if (binding.actionId !== SESSION_MESSAGE_SEND_ACTION_ID_V1 || !('authentication' in binding)) return false;
    return (await resolveSessionAccessForOperation(reader, {
        accountId: binding.accountId, sessionId, capability,
        authentication: { env: process.env, authority: readExternalActionBindingAuthority(binding),
            authenticationEvidence: binding.authentication.evidence, tokenEpoch: binding.authentication.tokenEpoch },
    })).status === 'allowed';
}

/** Who may read a Session but not write to it hears just that. Nobody else learns that the Session exists. */
async function readSharedSessionWriteRefusalInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    target: ExternalActionTargetV1): Promise<ActionExecuteFailure | undefined> {
    if (target.kind !== 'session' || !isAgentRootOnRequesterMachine(binding)
        || await hasSharedSessionMessageAccessInTx(reader, binding, target.sessionId)
        || !await hasSharedSessionMessageAccessInTx(reader, binding, target.sessionId, 'readTranscript')) return undefined;
    return { ok: false, errorCode: 'session_access_forbidden', error: 'session_access_forbidden', failureCause: {
        phase: `${HOME_AUTHORIZATION_FAILURE_PHASE_PREFIX_V1}original_target`, errorClass: 'Error', errorCode: 'session_access_forbidden', httpStatus: 401 } };
}

/** An Agent root signed by the Machine hosting its caller Session, whose custodian is the requester. */
function isAgentRootOnRequesterMachine(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
    return 'authentication' in binding && binding.sessionActionOrigin !== undefined
        && binding.sessionActionSource?.machineId === binding.machineId && binding.custodianAccountId === binding.accountId;
}

/**
 * Whether a verified Agent Session message may enter a Session its signing
 * Machine does not host. The original-target owner decides the receiver exactly
 * as it does for the same root's signed HTTP reads; Pending admission still
 * owns the Session's runtime Machine.
 */
export async function hasCurrentAgentSessionMessageReceiver(
    verified: Pick<VerifiedExternalActionExecutionRequest, 'binding' | 'target'>,
): Promise<boolean> {
    const { binding, target } = verified;
    return binding.actionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && target.kind === 'session'
        && isAgentRootOnRequesterMachine(binding)
        && await hasCurrentOriginalSessionActionTargetInTx(db, binding, target);
}

/** Issuance and currentness share FIN's assigned publisher and retained origin proof. */
function isAdmittedWorkflowOriginAction(input: Pick<DeploymentWorkflowOriginInput, 'actionId' | 'admittedMachineRole' | 'workflowActionOrigin'>): boolean {
    return isExternalActionWorkflowActionIdV1(input.actionId) || input.admittedMachineRole === 'manage'
        && isReviewedSetupAgentInstall(input.actionId, input.workflowActionOrigin);
}

export async function hasCurrentExternalActionWorkflowOriginInTx(reader: Tx, input: DeploymentWorkflowOriginInput,
    continuation?: DeploymentReceiptContinuation, phase: MachineWorkflowOriginPhase = 'admission'): Promise<boolean> {
    const origin = input.workflowActionOrigin;
    if (!origin || origin.requestId !== input.requestId) return false;
    const selectedDatabaseRead = isSelectedDeploymentDatabaseReadV1(input.deploymentReadAdmission);
    if (selectedDatabaseRead) {
        if (input.target.kind !== 'machine' || input.target.machineId !== input.machineId
            || origin.sessionLeaf || origin.sessionAuthority || origin.reviewedChild) return false;
        // Run provenance binds the installed publisher to its starter. The
        // existing Deployment root admission owns Source and database access.
        if (phase === 'admission') return await readCurrentMachineWorkflowOriginInTx(reader, input, phase) !== null;
    } else if (!isAdmittedWorkflowOriginAction(input)) return false;
    if (origin.sessionLeaf || input.admittedMachineRole !== undefined || selectedDatabaseRead) {
        // The exact leaf already passed admission. Later effects only read Run liveness.
        return await reader.automationRun.findFirst({ where: { id: origin.runId, accountId: input.accountId,
            claimedByMachineId: input.publisherMachineId ?? (origin.sessionLeaf || selectedDatabaseRead ? input.machineId : { not: null }),
            workflowAcceptedSnapshotEnvelope: { not: null }, workflowCustodyState: 'pending',
            state: { in: [...activeWorkflowRunStates] } }, select: { id: true } }) !== null;
    }
    const managed = ManagedMachineActionIdV1Schema.safeParse(input.actionId).success;
    if (!managed && isExternalActionMachineWorkflowActionIdV1(input.actionId)) {
        return hasCurrentDeploymentWorkflowOriginInTx(reader, input, continuation, phase);
    }
    if (managed) {
        if (input.target.kind !== 'machine') return false;
        // Preserve ordinary assigned-host effects, including retained FIN scope ends.
        if (input.target.machineId === input.machineId && await isAutomationOriginRunPublisherTx(reader, {
            accountId: input.accountId, machineId: input.machineId, runId: origin.runId, requireCurrentScopeEnd: true })) return true;
        // Reuse Deployment's accepted Run/publisher placement. Home cannot
        // decide child consent from E2EE content; the receiver owns that match.
        const target = await readCurrentMachineWorkflowOriginInTx(reader, input, phase);
        return target?.accountId === input.accountId;
    }
    const catalogAction = ActionIdSchema.safeParse(input.actionId);
    if (catalogAction.success && isInstalledSessionClientAction(getActionSpec(catalogAction.data), { workflowActionOrigin: origin })) {
        return await readCurrentMachineWorkflowOriginInTx(reader, input, phase) !== null;
    }
    const publisher = await isAutomationOriginRunPublisherTx(reader, { accountId: input.accountId, machineId: input.machineId,
        runId: origin.runId, requireCurrentScopeEnd: true });
    if (!publisher || !origin.sessionAuthority || input.target.kind !== 'session') return false;
    const run = await reader.automationRun.findUnique({ where: { id: origin.runId }, select: { originSessionId: true } });
    return run !== null && run.originSessionId === (origin.sessionAuthority.runOriginSessionId ?? null);
}

function projectAdmittedHandoffPrincipal(binding: ExternalActionExecutionAuthorizationBindingV1): VerifiedExternalActionPrincipal {
    // The signed root owns bounded work. Credential/grant withdrawal is
    // observed by the next admission; the daemon owns Stop and cancellation.
    if (!('authentication' in binding)) return { accountId: binding.accountId, principalId: binding.principalId,
        credentialId: binding.credentialId, authority: 'account_automation', grant: binding.grant,
        // These live-bearer fields do not govern a retained signed admission.
        expiresAt: null, parentTokenId: null, embedConfig: null };
    const evidence = binding.authentication.evidence ? { authenticationEvidence: binding.authentication.evidence } : {};
    // Session-origin and terminal bindings are automation by the binding-authority owner's rule.
    if (binding.sessionActionOrigin) return { accountId: binding.accountId, authentication: binding.authentication,
        authority: 'account_automation', sessionActionOrigin: binding.sessionActionOrigin, ...evidence };
    return binding.authentication.kind === 'terminal'
        ? { accountId: binding.accountId, authentication: binding.authentication, authority: 'account_automation', ...evidence }
        : { accountId: binding.accountId, authentication: binding.authentication,
            authority: readExternalActionBindingAuthority(binding), ...evidence };
}

type SignedExecutionCurrentness = Readonly<{
    retainedRestrictedSession?: true;
    requesterSignInId?: string;
    onApiTokenNotCurrent?: () => void;
}>;

async function readResumedSpawnCredentialInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    retainedRestrictedSession?: true): Promise<{ signInId?: string } | null> {
    if (!('authentication' in binding) || binding.authentication.kind !== 'account' || binding.actionId !== 'session.spawn_new'
        || binding.accountEncryptionMode !== 'e2ee' || binding.accountId === binding.custodianAccountId
        || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId
        || binding.sessionActionOrigin || binding.sessionActionSource || binding.workflowActionOrigin || binding.enrolledWorkflowRunStep
        || binding.managedContinuation || binding.managedAdmission || binding.handoffContinuation
        || binding.nativeCredentialSpawnChild || binding.movesSession || !binding.restrictedSessionSpawnCodec) return null;
    const session = await reader.session.findUnique({
        where: { accountId_tag: { accountId: binding.accountId, tag: deriveRestrictedSpawnSessionCreationTagV1(binding) } },
        select: { id: true, accountId: true, archivedAt: true, runtimeMachineTarget: true, encryptionMode: true },
    });
    if (session?.encryptionMode !== binding.accountEncryptionMode) return null;
    const place = await readCurrentCommittedSessionInputMachineTargetForSessionInTx(reader, session);
    if (!place || place.homeId !== binding.serverIdentityId || place.machineId !== binding.machineId
        || place.installationId !== binding.installationId) return null;
    // This Session's installed runtime can use its existing placement under Restricted access.
    if (retainedRestrictedSession && binding.restrictedTarget && binding.sealsRequesterSignIn
        && await resolveEffectiveMachineAccessClassInTx(reader, { machineId: place.machineId, actorAccountId: place.accountId }) === 'restricted') {
        return {};
    }
    if (!await hasFullGuestSignInAccessInTx(reader, place)) return null;
    const signInId = await readSessionRequesterSignInGrantIdInTx(reader, place);
    return signInId ? { signInId } : null;
}

async function readCurrentExternalActionPrincipal(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    reader: Tx,
    purpose?: ExternalActionVerificationPurpose,
    deploymentContinuation?: DeploymentReceiptContinuation,
    retainedCreationAdmission?: Awaited<ReturnType<typeof hasAdmittedManagedCreationRootInTx>>,
    currentness?: SignedExecutionCurrentness,
): Promise<VerifiedExternalActionPrincipal | null> {
    // Fresh reviewer roots obey the replay owner's provenance policy at mint
    // and principal projection; local host approval waivers do not grant replay custody.
    if (binding.actionId === 'approval.request.decide'
        && resolveMachineRpcExternalActionEffectV1(RPC_METHODS.APPROVAL_REQUEST_DECIDE, binding) !== binding.actionId) return null;
    if (binding.workflowActionOrigin) {
        const issuedManagedFact = purpose?.kind === 'issued-managed-intent-native-fact'
            || purpose?.kind === 'issued-managed-native-credential-fact';
        if (issuedManagedFact ? !isAdmittedWorkflowOriginAction(binding)
            : !await hasCurrentExternalActionWorkflowOriginInTx(reader, binding, deploymentContinuation, 'execution')) return null;
        // The assigned Run already admitted its requester. Later effects retain
        // that signed identity and consult the existing active-job owner only.
        return projectAcceptedDeploymentPrincipal(binding);
    }
    if (binding.handoffAdmission) {
        if (!await readAdmittedExternalActionHandoffMachineInTx(reader, binding)) return null;
        return projectAdmittedHandoffPrincipal(binding);
    }
    const hasCurrentAccountMode = async () => {
        if (binding.accountEncryptionMode === undefined) return true;
        const account = await reader.account.findUnique({ where: { id: binding.accountId }, select: { encryptionMode: true } });
        return account?.encryptionMode === binding.accountEncryptionMode;
    };
    // A kept Run is the computer's own start, checked like any other of its sign-in: it outlives the creation it names.
    if (binding.managedContinuation && !isHomeKeptRunStartV1(binding)) {
        if (!await hasCurrentAccountMode()) return null;
        return await readAdmittedManagedCreationChildInTx(reader, binding) ? projectAcceptedDeploymentPrincipal(binding) : null;
    }
    const retainedCreation = retainedCreationAdmission === undefined
        ? await hasAdmittedManagedCreationRootInTx(reader, binding) : retainedCreationAdmission;
    if (retainedCreation !== null) {
        return retainedCreation && await hasCurrentAccountMode() ? projectAcceptedDeploymentPrincipal(binding) : null;
    }
    if (binding.sessionActionOrigin) {
        const nativeReleaseSourceCurrent = await readNativeCredentialReleaseSourceCurrentInTx(reader, binding);
        if (!('authentication' in binding) || !binding.sessionActionSource
            || binding.sessionActionOrigin.requestId !== binding.requestId
            || (purpose?.kind !== 'issued-managed-acquire-native-fact' && purpose?.kind !== 'issued-managed-native-credential-fact'
                && !(nativeReleaseSourceCurrent ?? await hasCurrentSessionActionRpcSourceBindingInTx(reader, { accountId: binding.accountId,
                    ...binding.sessionActionSource, sourceSessionId: binding.sessionActionOrigin.caller.sessionId })))) return null;
        const action = ActionIdSchema.safeParse(binding.actionId);
        if (action.success && getActionSpec(action.data).originalExecution?.nativePurpose === 'session_board_write' && (binding.target.kind !== 'session'
            || binding.target.sessionId !== binding.sessionActionOrigin.caller.sessionId
            || binding.machineId !== binding.sessionActionSource.machineId)) return null;
    }
    if ('authentication' in binding) {
        if (!isOriginalAccountExecutionAction(binding.actionId, binding)
            && !(binding.authentication.kind === 'terminal' && isOriginalTerminalExecutionAction(binding.actionId, binding))
            && !(MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1.some(id => id === binding.actionId) && binding.managedContinuation)
            && !(binding.actionId === 'session.spawn_new' && binding.handoffContinuation)
            && !(binding.handoffContinuation && isOriginalAccountHandoffAction(binding.actionId))) return null;
        if (!await hasCurrentOriginalSessionActionTargetInTx(reader, binding)) return null;
        const credential = {
            accountId: binding.accountId,
            tokenEpoch: binding.authentication.tokenEpoch,
            expectedAccountMode: binding.accountEncryptionMode,
            signInId: currentness?.requesterSignInId,
        };
        if (!await auth.isSignedCredentialCurrent(reader, credential)) {
            const resumed = credential.signInId && await readResumedSpawnCredentialInTx(reader, binding, currentness?.retainedRestrictedSession);
            if (!resumed || !await auth.isSignedCredentialCurrent(reader, { ...credential, signInId: resumed.signInId })) return null;
        }
        const authority = readExternalActionBindingAuthority(binding);
        const base = { accountId: binding.accountId, authentication: binding.authentication,
            ...(binding.authentication.evidence ? { authenticationEvidence: binding.authentication.evidence } : {}) };
        if (binding.authentication.kind === 'terminal') {
            if (!isOriginalTerminalExecutionAction(binding.actionId, binding)) return null;
            return { ...base, authentication: binding.authentication, authority,
                ...(binding.sessionActionOrigin ? { sessionActionOrigin: binding.sessionActionOrigin } : {}) };
        }
        return authority === 'account_automation' && binding.sessionActionOrigin
            ? { ...base, authority, sessionActionOrigin: binding.sessionActionOrigin }
            : { ...base, authentication: binding.authentication, authority: 'present_user' };
    }
    if (!await hasCurrentAccountMode()) return null;
    const principal = await auth.verifyCurrentApiTokenPrincipal(binding, undefined, reader);
    if (!principal) {
        currentness?.onApiTokenNotCurrent?.();
        return null;
    }
    if (!isApiTokenGrantWithinV1(binding.grant, principal.grant)) return null;
    const qualifiedAction = parseQualifiedPluginActionId(binding.actionId);
    const contributedQualifiedId = qualifiedAction ? binding.actionId : binding.contributedActionId;
    if (!binding.usageCollectorParent && !evaluateApiTokenGrantV1({
        grant: principal.grant,
        actionId: qualifiedAction ? "action.invoke" : readExternalActionCredentialActionId(binding),
        contributedActionAdmission: 'pre_open',
        automationAdmission: 'pre_open',
        ...(contributedQualifiedId ? { contributedQualifiedId } : {}),
        target: binding.target,
        targetMachineId: binding.machineId,
        automationId: binding.automationId,
        ...(binding.environmentId ? { environmentId: binding.environmentId,
            ...(API_TOKEN_ENVIRONMENT_ACTION_IDS_V1.some(id => id === binding.actionId) ? { environmentAdmission: 'pre_open' as const } : {}) } : {}),
    }).ok) return null;
    if (binding.target.kind === 'session' && !await hasCurrentOriginalSessionActionTargetInTx(reader, binding)) return null;
    if (binding.actionId === 'action.operations.get' && binding.environmentId) {
        const environment = await loadDeploymentEnvironmentInTx(reader, binding.accountId, binding.serverIdentityId,
            binding.environmentId, { authenticationAuthority: 'account_automation', authenticationEvidence: principal.authenticationEvidence });
        if (!environment.ok) return null;
    }
    return principal;
}

async function verifyCurrentExternalActionPrincipalForPurpose(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    purpose?: ExternalActionVerificationPurpose,
    deploymentContinuation?: DeploymentReceiptContinuation,
    retainedCreationAdmission?: Awaited<ReturnType<typeof hasAdmittedManagedCreationRootInTx>>,
    currentness?: SignedExecutionCurrentness,
): Promise<VerifiedExternalActionPrincipal | null> {
    if (binding.handoffAdmission || binding.workflowActionOrigin?.sessionLeaf) {
        return readCurrentExternalActionPrincipal(binding, db, purpose, deploymentContinuation, retainedCreationAdmission);
    }
    const principal = await readCurrentExternalActionPrincipal(binding, db, purpose, deploymentContinuation,
        retainedCreationAdmission, currentness);
    if (!principal) return null;
    const eligibility = await enforceLoginEligibility({ accountId: principal.accountId, readEnv: readHomeLoginEligibilityEnv });
    if (!eligibility.ok && eligibility.statusCode === 503) {
        // Unavailable eligibility evidence is not a revoked signed credential.
        throw Object.assign(new Error(eligibility.error), { statusCode: 503, code: eligibility.error });
    }
    return eligibility.ok ? principal : null;
}

export async function verifyCurrentExternalActionPrincipal(
    binding: ExternalActionExecutionAuthorizationBindingV1,
): Promise<VerifiedExternalActionPrincipal | null> {
    return verifyCurrentExternalActionPrincipalForPurpose(binding);
}

/**
 * Transaction-only current-row recheck for a host invocation already admitted
 * by verifyCurrentExternalActionPrincipal before entering the transaction.
 * Never accepts a raw header as proof and never repeats provider/network I/O.
 */
export async function verifyCurrentExternalActionPrincipalInTx(
    tx: Tx,
    alreadyVerifiedInvocation: ExternalActionExecutionAuthorizationBindingV1,
    requesterSignInId?: string,
    options?: Readonly<{ retainedRestrictedSession: true }>,
): Promise<VerifiedExternalActionPrincipal | null> {
    return readCurrentExternalActionPrincipal(alreadyVerifiedInvocation, tx, undefined, undefined, undefined, { requesterSignInId, ...options });
}

export type WorkspaceSyncSeedAdmission = Readonly<{
    writer: Pick<SocketRpcMachineAdmissionContextV1, 'machineId' | 'installationId' | 'custodianAccountId' | 'encryptionMode'>;
    physicalTarget: Pick<SocketRpcMachineAdmissionContextV1, 'machineId' | 'installationId' | 'custodianAccountId'>;
    sourceMachineAdmission: SocketRpcMachineAdmissionContextV1;
    receivingMachineAdmission?: SocketRpcMachineAdmissionContextV1;
    carrierPublicKey?: WorkspaceSyncSeedRoutingV1['carrierPublicKey'];
}>;

export type VerifiedExternalActionExecutionRequest = Readonly<{
    /** The verifier matched this Action's own deterministic approval Artifact. */
    approvalArtifactAuthorized?: true;
    /** Home-private revocation selector verified with the scoped worker proof. */
    requesterSignInId?: string;
    /** This exact installed seed was admitted at Home ingress. */
    workspaceSyncSeedAdmission?: WorkspaceSyncSeedAdmission;
    /** Cached target-bootstrap writer/target admission for reuse within the same socket RPC invocation. */
    workspaceSyncWriterTargetAdmission?: WorkspaceSyncHandoffWriterTargetAdmission;
    /** Cached project-source admission for reuse within the same socket RPC invocation. */
    workspaceSyncProjectSourceAdmission?: WorkspaceSyncProjectSourceAdmission;
    /** The router selects the publisher and relays Home-admitted aborts as ordinary Session writes. */
    sessionRpcTarget?: Readonly<
        { sessionId: string; machineId?: string; homeAdmittedControl?: never }
        | { sessionId: string; machineId?: never; homeAdmittedControl: true }
    >;
    /** Response facts from the same authorized Home verification. */
    currentnessResponse?: Readonly<{ nativePurpose?: 'machine_npm_profile_acquisition' }>;
    /** One private acquisition admission; HTTP authentication consumes its typed result. */
    machineNpmProfileAdmission?: Awaited<ReturnType<typeof resolveMachineAdmissionInTx>>;
    /** The ordinary child Action's admission, consumed by the RPC router once. */
    sessionAgentReadinessAdmission?: Extract<Awaited<ReturnType<typeof resolveMachineAdmissionInTx>>, { kind: 'admitted' }>;
    /** The signed Session child input carrier; the Pending owner admits its runtime target. */
    sessionMessageChildInput?: Readonly<{ sessionId: string; targetMachineId: string }>;
    /** The signer sent this Session input as a present person. */
    verifiedPresentSessionInput?: true;
    /** A signed present-person Start authorized this exact committed first Pending row. */
    verifiedPresentSessionSpawnFirstInput?: true;
    /** The computer of an enrolled Run gives a step's Session its task. No person typed it. */
    enrolledWorkflowStepInput?: true;
    /** Service inventory admitted for this installed runtime Machine. */
    deploymentReferenceServiceList?: Readonly<{ machineId: string; installationId: string }>;
    binding: ExternalActionExecutionAuthorizationBindingV1;
    effectActionId: string;
    target: ExternalActionTargetV1;
    principal: VerifiedExternalActionPrincipal;
    /** Request-local ceiling; never rewrites verified credential provenance. */
    effectiveAuthority: VerifiedExternalActionPrincipal['authority'];
    /** Home-derived private phase, never a caller-authored guest grant. */
    managedGuestActivity?: Readonly<{ machineId: string; installationId: string; encryptionMode: 'plain' | 'e2ee' }>;
    /** Exact controller qualified by the installed post-approval spawn child. */
    nativeCredentialSpawnChildAdmission?: Readonly<{ machineId: string; installationId: string; custodianAccountId: string }>;
    /** Exact snapshot operands passed the captured grant and this root's read-purpose admission. */
    sessionSnapshotBatchAdmitted?: true;
    /** The verifier admitted this private Connected Account Save promotion on the requester's installed Machine. */
    ownedPrivateCredentialPromotionAdmitted?: true;
    /** The receiver spends the exact controller-signed packet, retaining the original credential. */
    deploymentChildRouting?: DeploymentChildRoutingV1;
    /** Actual finite byte requester; the original deployment principal remains separate. */
    deploymentChildSigner?: Readonly<{ machineId: string; installationId: string; custodianAccountId: string }>;
    /** Private original-requester codec authority, not the actual finite actor. */
    deploymentChildCodecAdmission?: DeploymentChildMachineRead['codecAdmission'];
    deploymentChildMachineRead?: DeploymentChildMachineRead;
    deploymentChildAdmission?: DeploymentChildAdmission;
    /** The receipt owner accepted this exact root and installed controller. */
    acceptedDeploymentReceipt?: Readonly<{ platformMaterial?: NonNullable<ReturnType<typeof readDeploymentPlatformMaterialHttpPurpose>>;
        /** The accepted receipt's Environment, which joins the admitted deployment scope. */
        environmentId?: string;
        read?: Readonly<{ environmentId?: string; deploymentId?: string;
        /** Exact finite native read, including its captured content custody. */
        contentCustody?: true;
        /** Exact Environment bindings action already admitted by database read-access setup. */
        manageBindings?: true;
        /** Archive retirement (retention or Environment Delete) of this Environment reads live references. */
        liveReferences?: true;
        /** Readiness consumes controller availability and secret-scope coverage. */
        readinessFacts?: true }> }>;
    quotaBrokerAdmission?: Readonly<{ resourceId: string; machineId: string }>;
    actionBrokerAdmission?: NonNullable<ReturnType<typeof readActionBrokerHttpPurpose>> & Readonly<{ rootActionId: string; machineId: string; admittedReviewedChildActionId?: string; acceptedDeployment?: Readonly<{ deploymentId: string; environmentId: string }> }>;
    /** Exact signed requester Action; Team admission decides declaration and source before disclosure. */
    actionMaterialAdmission?: NonNullable<ReturnType<typeof readActionMaterialHttpPurpose>> & Readonly<{ rootActionId: string; machineId: string; admittedReviewedChildActionId?: string }>;
    /** Exact Environment selected by an admitted finite registry update check. */
    registryAppUpdateRead?: Readonly<{ environmentId: string }>;
    deploymentChildArtifactRead?: ArtifactContentReadAdmission | Extract<ArtifactFullReadResult, { ok: true }>;
    deploymentDomainPurpose?: DomainHttpPurpose;
    /** One signed create-purpose result; consumers never infer scope from a raw header. */
    createPreparationAdmission?: DeploymentCreateHttpPurpose;
    /** Exact Source read produced once by the signed preparation owner. */
    deploymentPreparationSourceRead?: DeploymentPreparationSourceRead;
    /** The target-enable purpose owner consumed this exact signed managed operation. */
    deploymentTargetRetentionAdmission?: DeploymentTargetRetentionHttpPurpose;
    /** The setup role consumed only its root's admitted Environment or Link Artifact read purpose. */
    deploymentReviewedSetupRead?: true;
    reviewedChildAdmission?: ReviewedActionChildHttpProofV1;
    /** Pure deterministic failed-rollout recovery scope derived from the signed root + reviewed child (0 SQL). */
    rolloutRecoveryScope?: DeploymentRolloutRecoveryScope;
    /** Operation identity already proven for the managed exec root's exact wake child. */
    managedExecWakeRequestId?: string;
    /** Setup catalog target that signed this read; it spends only its paired operands. */
    setupReceiverMachineId?: string;
    /** The bound Machine's own (or custody) key signed this request, not a captured Session or handoff source. */
    boundMachineSigned?: true;
    /** Current recorded sign-in of the exact bound Machine that signed this own-Account request. */
    boundMachineSignInId?: string;
    /** The verified root is a foreign spawn on a Restricted Machine. */
    restrictedMachineSpawn?: true;
    /** A physically Restricted installation must also present its scoped sign-in. */
    restrictedMachineSpawnPhysical?: true;
    /** This request presented the exact Home-signed relay envelope. */
    admittedRootRelay?: true;
    /**
     * The controller of a start admitted with a Team's delegated Preset acts on that Preset's computer: it acquires it
     * through the managed controller routes, sets it up and hands the start over to it.
     */
    admittedPresetCreation?: true;
    sessionCollectorSource?: ExternalActionDaemonDispatchRequest['sessionCollectorSource'];
}>;

type ExternalActionExecutionRequestProof = Readonly<{
    authorizationToken: string;
    machineSignature: string;
    effectActionId: string;
    encodedTarget: string;
    method: string;
    path: string;
    body: unknown;
    deploymentChildExecution?: DeploymentChildExecutionProofV1;
    reviewedChild?: ReviewedActionChildHttpProofV1;
    deploymentPreviewArtifactAdmission?: string;
    idempotencyKey?: string;
    /** Recognized transport. The HTTP route owner admits its scope after proof verification. */
    restrictedMachineSessionRoute?: import('@/app/api/utils/apiTokenRouteAdmission').RestrictedMachineSessionRoute;
    /** The daemon's replay of a stored, allowed Ask marked this root verification as the replay's admission. */
    approvedAskReplay?: true;
    /** The Run whose step asks, as its computer names it. Only `isWorkflowStepEffect` relies on it. */
    workflowRunId?: string;
    /** Validated HTTP route operands, used only to compare with the canonical Action binding. */
    routeInput?: unknown;
    /** Session selected by the HTTP route's incumbent operation/target policy, never by a header. */
    sessionRouteTarget?: Extract<ExternalActionTargetV1, { kind: 'session' }>
        & Readonly<{ actionId?: ActionId; additionalSessionIds?: readonly string[] }>;
    resolveCurrentSessionMachine?: (input: Readonly<{ accountId: string; sessionId: string }>) => Promise<string | null>;
    /** Project the owner's existing refusal; never repeat authorization at the adapter. */
    onRefusal?: (phase: ExternalActionAuthorizationRefusalPhase, failure?: ActionExecuteFailure) => void;
}>;

/** An owning installed lifetime may remove its exact rule after its ingress ends. */
async function readNativeCredentialReleaseSourceCurrentInTx(reader: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1): Promise<boolean | null> {
    const native = binding.managedAdmission;
    if (binding.sessionActionOrigin && binding.actionId === 'machines.managed.credentials.install'
        && native?.actionId === binding.actionId && native.input.operation === 'release') {
        if (!binding.sessionActionSource) return false;
        return await readManagedCredentialDeliveryAuthorityInTx(reader, { actorAccountId: binding.accountId,
            machineId: binding.machineId, request: native.input,
            authentication: { env: process.env, authority: 'account_automation',
                authenticationEvidence: 'authentication' in binding ? binding.authentication.evidence : undefined },
            continuingRequestId: binding.requestId,
            sessionActionOrigin: binding.sessionActionOrigin, sessionActionSource: binding.sessionActionSource }) !== null;
    }
    return null;
}

/**
 * A Session's request was admitted while it ran; stopping it later does not undo that request, so a
 * person can still approve it. A deleted Session, or a Machine that no longer has it, ends the request.
 */
export async function hasCurrentExternalActionSessionSource(binding: ExternalActionExecutionAuthorizationBindingV1,
    retainedCreationAdmission?: Awaited<ReturnType<typeof hasAdmittedManagedCreationRootInTx>>): Promise<boolean> {
    const nativeReleaseSourceCurrent = await readNativeCredentialReleaseSourceCurrentInTx(db, binding);
    if (nativeReleaseSourceCurrent !== null) return nativeReleaseSourceCurrent;
    if (binding.handoffAdmission) return hasAdmittedExternalActionHandoffScope(binding);
    if (binding.managedContinuation && !isHomeKeptRunStartV1(binding)) return Boolean(await readAdmittedManagedCreationChildInTx(db, binding));
    if (retainedCreationAdmission === undefined
        ? await hasAdmittedManagedCreationRootInTx(db, binding) : retainedCreationAdmission) return true;
    return !binding.sessionActionOrigin || Boolean(binding.sessionActionSource
        && await hasCurrentSessionActionRpcSourceBindingInTx(db, { accountId: binding.accountId,
            ...binding.sessionActionSource, sourceSessionId: binding.sessionActionOrigin.caller.sessionId }));
}

async function hasCurrentExecutionMachineAdmission(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    admittedMachine?: Readonly<{ accountId: string; kind: string; installationId: string | null;
        revokedAt: Date | null; replacedByMachineId: string | null }> | null,
): Promise<boolean> {
    const machine = admittedMachine !== undefined ? admittedMachine : await db.machine.findFirst({
        where: { id: binding.machineId, accountId: binding.custodianAccountId, installationId: binding.installationId },
        select: { accountId: true, kind: true, installationId: true, revokedAt: true, replacedByMachineId: true },
    });
    if (!machine || classifyMachineAvailabilityState(machine) !== 'available'
        || machine.accountId !== binding.custodianAccountId || machine.installationId !== binding.installationId) return false;
    // This signed leaf already owns admission. The principal check reads its
    // active Run; the installation check above authenticates this later call.
    if (binding.workflowActionOrigin) return true;
    // Handoff-bound calls retain requester attribution through the authenticated
    // handoff tuple; other signed calls use their existing admission.
    if (binding.handoffAdmission) {
        return await readAdmittedExternalActionHandoffMachineInTx(db, binding) !== null;
    }
    // Restricted Runner admission is Session/credential-owned, not a persistent Machine grant.
    if (machine.kind === 'ephemeral_session_runner') return binding.accountId === machine.accountId;
    return true;
}

function hasMatchingExecutionEffectFamily(rootActionId: string, effectActionId: string): boolean {
    const managedRoot = ManagedMachineActionIdV1Schema.safeParse(rootActionId);
    const managedEffect = ManagedMachineActionIdV1Schema.safeParse(effectActionId);
    if (managedRoot.success || managedEffect.success) return managedRoot.success && managedEffect.success
        && managedRoot.data === managedEffect.data;
    const root = MachineAccessActionIdSchema.safeParse(rootActionId);
    const effect = MachineAccessActionIdSchema.safeParse(effectActionId);
    return !root.success && !effect.success
        || root.success && effect.success && root.data === effect.data;
}

function readUsageAppCallsTokenGrant(binding: ExternalActionExecutionAuthorizationBindingV1) {
    return !('authentication' in binding) && hasApiTokenUsageAppCallsScopeV1(binding.grant)
        && isUsageAppCallsReadParentActionIdV1(binding.actionId) ? binding.grant : undefined;
}

/**
 * Account-wide facts outside any named Machine or Session (Project rows, a
 * plugin's Account Data) are a target-scope fact: they stay with a token whose
 * grant names no targets. Its Action allow-list was decided once at admission.
 */
function isTargetRestrictedTokenBinding(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
    return !('authentication' in binding) && binding.grant.targets !== null;
}

function refuseScopedTokenGrant(proof: ExternalActionExecutionRequestProof, reason: ApiTokenGrantDenialReasonV1): false {
    proof.onRefusal?.('credential_action_admission', {
        ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied',
        details: { reason, actionId: proof.effectActionId },
    });
    return false;
}

/** The signed HTTP purpose owns the finite collector mint and relay of an admitted Usage parent. */
function isUsageCollectorHttpPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    proof: ExternalActionExecutionRequestProof): boolean {
    const grant = readUsageAppCallsTokenGrant(binding);
    if (!grant || proof.method.toUpperCase() !== 'POST') return false;
    const request = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(proof.body);
    if (!request.success) return false;
    const { machineId, envelope, executionAuthorization, ...issuance } = request.data;
    if (envelope.v !== 2 || !envelope.telemetryCollectorCodec || envelope.pluginInvocation
        || Object.keys(issuance).some(key => key !== 'v')) return false;
    const target = envelope.target;
    if (target?.kind !== 'machine' || target.project || target.machineId !== machineId) return false;
    const read = envelope.deploymentReadAdmission;
    if (read?.actionId !== ACTION_INVOKE_ACTION_ID_V1 || !('telemetryCollector' in read)
        || formatQualifiedPluginActionId(read.action) !== TELEMETRY_COSTS_READ_ACTION_ID_V1
        || read.telemetryCollector.serverId !== binding.serverIdentityId) return false;
    if (proof.path === bindExternalActionExecutionAuthorizationHttpPathV1(ACTION_INVOKE_ACTION_ID_V1)) {
        if (executionAuthorization !== undefined) return false;
        if (!isApiTokenGrantTargetMemberV1(grant, target)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        if (grant.targets && !read.telemetryCollector.environmentIds.every(id => grant.targets?.environments?.includes(id))) {
            return refuseScopedTokenGrant(proof, 'environment_not_granted');
        }
        return true;
    }
    // The relay verifies the Home-issued child token against this exact binding
    // and envelope. Its Environment membership was decided at mint.
    const child = executionAuthorization?.binding;
    return proof.path === `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${ACTION_INVOKE_ACTION_ID_V1}`
        && child?.usageCollectorParent?.requestId === binding.requestId
        && child.usageCollectorParent.requestEnvelopeDigest === binding.requestEnvelopeDigest
        && !('authentication' in child) && !('authentication' in binding)
        && child.credentialId === binding.credentialId && child.principalId === binding.principalId
        && sameManagedInput(child.grant, grant)
        && isExternalActionAuthorizationBoundToEnvelope(child, { actionId: ACTION_INVOKE_ACTION_ID_V1, machineId, envelope });
}

/** Both read Actions spend the existing Environment inventory under their original signed requester. */
function isRequesterEnvironmentInventoryEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string): boolean {
    return effectActionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1
        && (isUsageAppCallsReadParentActionIdV1(binding.actionId)
            || binding.actionId === ACTION_INVOKE_ACTION_ID_V1
                && binding.contributedActionId === DATABASE_TARGETS_LIST_ACTION_ID_V1
                && binding.deploymentReadAdmission === undefined);
}

/** Private Usage evidence reads retain their original signed Action root. */
function isPersonalUsageReadEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string): boolean {
    const rootActionId = binding.actionId;
    if (effectActionId === USAGE_PRICE_ACTION_IDS.get) {
        return isUsageAppCallsReadParentActionIdV1(rootActionId);
    }
    if (effectActionId === ACTION_INVOKE_ACTION_ID_V1) return readUsageAppCallsTokenGrant(binding) !== undefined;
    if (rootActionId === 'usage.calendar.export') return effectActionId === 'connectedServices.quota.get';
    return (rootActionId === 'usage.query' || rootActionId === 'usage.export'
        || isUsagePrivateRecapActionIdV1(rootActionId)
        || rootActionId === USAGE_COACH_DISMISS_ACTION_ID || rootActionId === USAGE_COACH_SNOOZE_ACTION_ID
        || rootActionId === USAGE_COACH_APPLY_ACTION_ID || rootActionId === USAGE_COACH_UNDO_ACTION_ID)
        && (effectActionId === 'usage.query' || effectActionId === 'connectedServices.quota.get');
}

/** Public preparation reads its owner, eligible Usage and selected private definitions before review. */
function isPublicProfilePreparationEffect(rootActionId: string, effectActionId: string): boolean {
    if (!isPublicProfilePreparationActionIdV1(rootActionId)) return false;
    return effectActionId === 'account.public_profile.get'
        || effectActionId === 'usage.query'
        || effectActionId === 'artifact.get' && (rootActionId === 'account.public_profile.preview'
            || rootActionId === 'account.public_profile.publish' || rootActionId === 'account.public_profile.update');
}

/** The retained control admission is the only producer of a guest observation scope. */
export async function readCurrentManagedGuestActivityInTx(reader: Tx,
    binding: ExternalActionExecutionAuthorizationBindingV1, machineId: string,
    target?: ManagedActivityRpcRequestV1): Promise<VerifiedExternalActionExecutionRequest['managedGuestActivity'] | null> {
    if (!isManagedPowerOrDeleteActionIdV1(binding.actionId)
        || binding.target.kind !== 'machine' || binding.target.machineId !== binding.machineId) return null;
    try {
        if (!await verifyCurrentExternalActionPrincipalInTx(reader, binding)) return null;
        const enrolled = await reader.managedMachine.findUnique({
            where: { enrolledMachineId: machineId },
            select: {
                id: true,
                homeId: true,
                custodianAccountId: true,
                controllerMachineId: true,
                controllerInstallationId: true,
                admittedActionRequestId: true,
                admittedInput: true,
                presetId: true,
                launch: true,
                allocation: true,
                creationState: true,
                resource: true,
                enrolledMachineId: true,
                desired: true,
                desiredWhen: true,
                intentRevision: true,
                archivedAt: true,
            },
        });
        if (!enrolled || enrolled.homeId !== binding.serverIdentityId || enrolled.custodianAccountId !== binding.custodianAccountId) return null;
        if (target && (target.homeId !== enrolled.homeId || target.managedId !== enrolled.id)) return null;
        const currentTarget = target ?? { homeId: enrolled.homeId, managedId: enrolled.id, expectedRevision: enrolled.intentRevision,
            ...(enrolled.controllerMachineId === null ? {} : {
                controller: { machineId: binding.machineId, installationId: binding.installationId } }) };
        const row = await requireCurrentManagedMachineRowInTx(reader, enrolled, { ...currentTarget,
            expectedIntentRevision: currentTarget.expectedRevision, requestId: binding.requestId });
        const admission = readManagedAdmissionState(row.admittedInput).currentAdmission;
        const accountExecutor = row.controllerMachineId === null && row.custodianAccountId === binding.accountId
            && binding.managedAccountExecutor?.enrolledMachineId === row.enrolledMachineId
            && binding.managedAdmission?.actionId === binding.actionId && admission?.kind === 'control'
            && sameManagedInput(binding.managedAdmission.input, admission.request.input);
        const guestOwner = readManagedEnrollmentAccountId(row);
        if (target === undefined && guestOwner !== row.custodianAccountId) return null;
        if (row.id !== enrolled.id || row.enrolledMachineId !== machineId || !hasBoundManagedLifecycle(row)
            || row.desiredWhen !== 'after-idle'
            || !(accountExecutor || row.controllerMachineId === binding.machineId && row.controllerInstallationId === binding.installationId)
            || admission?.kind !== 'control' || admission.request.action !== binding.actionId
            || !isManagedPowerOrDeleteActionIdV1(admission.request.action)
            || admission.request.requestId !== binding.requestId
            || admission.request.input.homeId !== row.homeId || admission.request.input.managedId !== row.id
            || admission.request.input.when !== 'after-idle'
            || admission.request.input.intent !== row.desired) return null;
        // The proved controller uses its custodian's transport for this exact
        // retained guest. The signed scope admits only this carrier; the guest
        // activity owner retains its exact bound-operation policy.
        const guest = await resolveManagedGuestActivityAdmissionInTx(reader, { actorAccountId: binding.accountId,
            machineId, rpcMethod: 'action' in currentTarget ? MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD : MANAGED_ACTIVITY_READ_RPC_METHOD,
            target: currentTarget });
        return guest?.kind === 'admitted' && guest.custodianAccountId === guestOwner && guest.installationId
            ? { machineId, installationId: guest.installationId, encryptionMode: guest.encryptionMode } : null;
    } catch (error) {
        if (error instanceof ManagedMachineError) return null;
        throw error;
    }
}

/** An admitted continuation retains its captured source signer, never its private key. */
async function readCurrentExternalActionSourceSigningPublicKey(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    targetMachineRead?: Promise<Pick<Machine, 'installationId' | 'installationPublicKey' | 'revokedAt' | 'replacedByMachineId'> | null>,
): Promise<Uint8Array | null> {
    let source: Readonly<{ machineId: string; installationId: string }> | undefined;
    if (binding.handoffContinuation || binding.handoffPreflight) {
        const handoff = binding.handoffAdmission;
        if (!handoff || !hasAdmittedExternalActionHandoffScope(binding)) return null;
        source = { machineId: handoff.sourceMachineId, installationId: handoff.sourceInstallationId };
    } else if ('authentication' in binding && binding.sessionActionOrigin && binding.sessionActionSource) {
        source = binding.sessionActionSource;
        if (!await hasCurrentSessionActionRpcSourceBindingInTx(db, { accountId: binding.accountId,
            ...source, sourceSessionId: binding.sessionActionOrigin.caller.sessionId })) return null;
    }
    if (!source) return null;
    const targetMachine = source.machineId === binding.machineId ? await targetMachineRead : undefined;
    const machine = targetMachine ?? await db.machine.findUnique({ where: { id: source.machineId }, select: {
        installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true,
    } });
    return machine?.installationId === source.installationId
        && classifyMachineAvailabilityState(machine) === 'available' ? machine.installationPublicKey : null;
}

function isTeamCredentialUsageExportReadEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'teams.credentials.usage.export' && effectActionId === 'teams.credentials.usage.query';
}

/** Doc posting composes C3, and reads how its Session may speak there; proposal decisions and Artifact writes are never children. */
function isDocDiscussionEffect(rootActionId: string, effectActionId: string): boolean {
    return (rootActionId === 'doc.comment.reply' || rootActionId === 'doc.edit.propose')
        && (effectActionId === 'discussion.read' || effectActionId === 'discussion.post' || effectActionId === 'discussion.reply'
            || effectActionId === 'discussion.participants.list'
            || rootActionId === 'doc.comment.reply' && effectActionId === 'discussion.create');
}

/** Doc reads consume their Artifact codec and one source-scoped, batched count list. */
function isDocReadEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'doc.read' && (effectActionId === 'artifact.get' || effectActionId === 'discussion.list');
}

/** The installed composition signs these consumed owners; this is no sibling management grant. */
function isSecondOpinionEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'discussion.second_opinion.start' && [
        'discussion.create', 'discussion.post', 'discussion.invite', 'discussion.participants.list',
        'artifact.get', 'artifact.access.grants.set', 'session.access.grant.set',
    ].includes(effectActionId);
}

/** Only acceptance opens a stored proposal and its exact source before person-authorized submission. */
function isDocDecisionPreparationEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'doc.edit.accept' && (effectActionId === 'discussion.read' || effectActionId === 'artifact.get');
}

/** Run admission opens its committed C3 question through the installed requester codec. */
function isWorkflowDiscussionPreparationEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'workflow.run.start' && effectActionId === 'discussion.read';
}

/**
 * A person-started Run's steps use the accepted workflow.run.start authorization as their carrier
 * (buildWorkflowActionContext). Before each deployment step, the approval-scope owner
 * (createDeploymentApprovalScopeResolverV1) reads that step's Environment or receipt metadata as the
 * requester. Only those two metadata reads cross; a foreign custodian Machine gains no requester read.
 */
// Not the admitted read-root rule: the read effect differs from its Run root, so it crosses the effect family here.
function isWorkflowDeploymentApprovalScopeReadEffect(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string): boolean {
    return binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && 'authentication' in binding
        && binding.custodianAccountId === binding.accountId
        && (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 || effectActionId === DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1);
}

/** Memory admission inspects existing exposure before proposing or performing a write. */
function isMemoryExposureReadEffect(rootActionId: string, effectActionId: string): boolean {
    return (rootActionId === 'approval.request.create' || isMemoryWriteActionV1(rootActionId))
        && effectActionId === 'artifact.access.grants.list';
}

/** The first fact a Bot's Agent keeps attaches the new memory document to the Session that keeps it, and to no other. */
function isMemoryAttachmentEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    target: ExternalActionTargetV1): boolean {
    const caller = binding.sessionActionOrigin?.caller;
    return (binding.actionId === 'memory.remember' || binding.actionId === 'memory.decision.save')
        && effectActionId === 'session.context.update' && target.kind === 'session'
        && caller?.kind === 'session' && caller.sessionId === target.sessionId;
}

/** Native storage phases use their existing closed admission contract. */
function deploymentNativeAdmissionInputSchema(actionId: string) {
    if (actionId === 'deployments.deploy') return DeploymentDeployStorageInputV1Schema;
    if (actionId === 'deployments.rollback') return DeploymentRollbackStorageInputV1Schema;
    if (actionId === 'deployments.promote') return DeploymentPromoteAdmissionInputV1Schema;
    if (actionId === 'deployments.teardown') return DeploymentTeardownActionAdmissionInputV1Schema;
    return null;
}

function isRegistryAppUpdateReadEffect(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string): boolean {
    return binding.actionId === 'registries.updates.check' && binding.registryAppUpdateAdmission !== undefined
        && effectActionId === 'deployments.environments.get';
}

/** The catalog supplies transports; the mint's purposes and operand scope retain authority. */
export function isDeploymentReadPreparation(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string): boolean {
    if (binding.actionId === effectActionId) return false;
    if (binding.deploymentPreparationAdmission && isDeploymentReceiptReadActionIdV1(effectActionId)
        && binding.deploymentChildRoot !== true) return false;
    // A database target list keeps only its own contributed-root reads.
    const deploymentRoot = isDeploymentActionIdV1(binding.actionId)
        || binding.deploymentReadAdmission?.actionId === binding.actionId && !('databaseEnvironment' in binding.deploymentReadAdmission);
    if (deploymentRoot && effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) return true;
    if (deploymentRoot && isDeploymentActionIdV1(effectActionId)) {
        const spec = getActionSpec(effectActionId);
        if (spec.sideEffectClass === 'read' && spec.serverTransport !== undefined) return true;
    }
    // A declared Environment read spends only the Environment mint admitted for this requester.
    if (declaresEnvironmentScopedRead(binding, effectActionId)) return true;
    // Template writes retain their existing exact preparation/child purpose checks.
    const root = ActionIdSchema.safeParse(binding.actionId);
    return root.success && getActionSpec(root.data).deploymentPreparationScope?.(binding).storageEffects.includes(effectActionId) === true;
}

/** Archive's existing report cascade may stop an active report under its unchanged root. */
function isSessionArchiveStopEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === 'session.archive' && effectActionId === 'session.stop';
}

/** The distinct predicates that share the caller-visible `deployment_child_http` phase. */
export type DeploymentChildHttpRefusalReason = 'packet_decode' | 'reviewed_child_read' | 'authorization_token'
    | 'reference_review_continuation' | 'root_execution' | 'child_root' | 'effect_action' | 'resolved_target'
    | 'receiver_installation' | 'receiver_signature' | 'controller_signature' | 'child_purpose'
    | 'platform_material_receipt' | 'continuation_receipt';

/** Log only the refusal branch and redacted request address, never proofs or content. */
export function refuseExternalActionExecutionRequest(phase: ExternalActionAuthorizationRefusalPhase,
    request: Pick<ExternalActionExecutionRequestProof, 'method' | 'path' | 'onRefusal'>
        | Readonly<{ rpc: typeof RPC_METHODS.DAEMON_DEPLOYMENT_CHILD; onRefusal?: ExternalActionExecutionRequestProof['onRefusal'] }>,
    failure?: ActionExecuteFailure,
    /**
     * Public catalog ids for attribution: rootActionId comes from the verified authorization token's binding;
     * effectActionId is the caller-supplied effect header, only schema-parsed (bounded catalog id shape) and not
     * yet covered by the machine-signature check. Neither carries tokens, inputs or content.
     */
    actionIds?: Readonly<{ rootActionId: string; effectActionId: string }>,
    /** Log-only predicate name inside one phase; the caller-visible refusal stays `phase`. */
    reason?: DeploymentChildHttpRefusalReason,
): null {
    warn({ module: 'external-action-authorization-refusal', phase,
        ...('rpc' in request ? { rpc: request.rpc } : { method: request.method, ...projectHttpRequestAddressForRefusalLog(request.path) }),
        ...(actionIds ? { rootActionId: actionIds.rootActionId, effectActionId: actionIds.effectActionId } : {}),
        ...(reason ? { reason } : {}) });
    if ('onRefusal' in request) request.onRefusal?.(phase, failure);
    return null;
}

/** Reviewed readiness spends only a child permitted by the original credential. */
function readGrantedSessionAgentReadinessChild(binding: ExternalActionExecutionAuthorizationBindingV1,
    child: ReviewedActionChildHttpProofV1 | undefined,
    selectedTarget?: Readonly<{ machineId: string; installationId: string }>) {
    const actionId = readSessionAgentReadinessChildActionV1(binding, child, selectedTarget);
    return actionId && ('authentication' in binding || evaluateApiTokenGrantV1({ grant: binding.grant,
        actionId, target: binding.target, targetMachineId: binding.machineId }).ok) ? actionId : null;
}

/**
 * A step of a signed Run does its own Action from the computer that holds the Run it names, while that Run is active. On
 * another person's computer that takes a start by the signed-in person that isn't Restricted. Which Actions a step may be
 * is decided once, by the step catalog; one that needs the person in front of it stays theirs.
 * A token keeps its Action and target limits. The request's transport is checked independently.
 */
async function isWorkflowStepEffect(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, target: ExternalActionTargetV1, workflowRunId: string | undefined): Promise<boolean> {
    if (!workflowRunId || binding.actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 || effectActionId === binding.actionId
        || binding.accountId !== binding.custodianAccountId && (binding.restrictedTarget === true || !('authentication' in binding))) return false;
    const spec = findActionSpec(effectActionId);
    if (!spec || !isWorkflowStepActionSpecV1(spec) || spec.requiredAuthority === 'present_user') return false;
    if (!('authentication' in binding) && !evaluateApiTokenGrantV1({ grant: binding.grant,
        actionId: effectActionId, surface: binding.patSurface ?? 'api', target, targetMachineId: binding.machineId }).ok) return false;
    const run = await db.automationRun.findFirst({ where: { id: workflowRunId, accountId: binding.accountId,
        claimedByMachineId: binding.machineId, workflowCustodyState: 'pending',
        state: { in: [...activeWorkflowRunStates] } }, select: { createdAt: true } });
    // Another person's computer acts there with the sign-in it got for this Run, and no longer than that sign-in stands.
    return run !== null && (binding.accountId === binding.custodianAccountId
        || await hasOtherComputerSignIn(db, binding.accountId, binding.machineId, run.createdAt));
}

/** The computer's message connection acts for its own Account, so the requester's access to the Session is asked here. */
async function maySendWorkflowStepMessage(binding: ExternalActionExecutionAuthorizationBindingV1, sessionId: string): Promise<boolean> {
    const principal = projectAcceptedDeploymentPrincipal(binding);
    return principal !== null && (await resolveSessionAccessForOperation(db, { accountId: binding.accountId, sessionId,
        capability: 'submitAgentInput', authentication: { env: process.env, authority: principal.authority,
            authenticationEvidence: principal.authenticationEvidence,
            ...('authentication' in principal ? { tokenEpoch: principal.authentication.tokenEpoch } : { apiTokenGrant: principal.grant }) },
    })).status === 'allowed';
}

/** The installed root resolves its message child; Session owners retain access decisions. */
function isAdmittedSessionMessageChild(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, target: ExternalActionTargetV1): boolean {
    // Prepare's declared Session child names the one message Action it may send.
    return (effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && readDeploymentReviewedChildV1(binding,
            { actionId: effectActionId, role: DEPLOYMENT_PREPARE_SESSION_CHILD_ROLE_V1 }, effectActionId) !== undefined
            || isReviewApplySessionMessageEffectV1(binding.actionId, effectActionId))
        && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
        && target.kind === 'session' && 'authentication' in binding;
}

function readSessionMessageChildHttpPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, target: ExternalActionTargetV1, proof: ExternalActionExecutionRequestProof):
    Readonly<{ machineId: string } | { sessionId: string }> | null {
    if ((!isReviewApplySessionMessageEffectV1(binding.actionId, effectActionId)
            && readDeploymentReviewedChildV1(binding, proof.reviewedChild, effectActionId, proof)?.entry.role
                !== DEPLOYMENT_PREPARE_SESSION_CHILD_ROLE_V1)
        || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return null;
    // The ordinary birth owner binds the reviewed recipe and creates the Session.
    // Its preceding codec read needs only the root's selected Machine.
    if ('authentication' in binding && binding.target.kind === 'machine'
        && binding.target.machineId === binding.machineId && target.kind === 'machine' && target.machineId === binding.machineId
        && effectActionId === SESSION_SPAWN_NEW_ACTION_ID_V1
        && proof.path === `/v1/machines/${encodeURIComponent(binding.machineId)}`) return { machineId: binding.machineId };
    if (!isAdmittedSessionMessageChild(binding, effectActionId, target) || target.kind !== 'session') return null;
    const path = `/v2/sessions/${encodeURIComponent(target.sessionId)}`;
    // Prepare's single send can rejoin its own committed input after a retry.
    const prepareInputId = binding.actionId === DEPLOYMENT_PREPARE_ACTION_ID_V1 && effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1
        ? deriveActionRequestPendingLocalId(deriveActionChildRequestIdV1({ parentRequestId: binding.requestId,
            parentActionId: binding.actionId, childActionId: effectActionId, position: 0 }))
        : undefined;
    const sessionRead = proof.sessionRouteTarget?.sessionId === target.sessionId
        && (proof.path === path || proof.path === `${path}?accessProjectionVersion=1`
            || proof.path === `${path}/pending`
            || prepareInputId !== undefined && proof.path === `${path}/messages/by-local-id/${encodeURIComponent(prepareInputId)}`
            || binding.sessionActionOrigin !== undefined && proof.path === `${path}/delivery-mutes`);
    return isAccountEncryptionCurrentnessHttpRead(proof) || sessionRead ? { sessionId: target.sessionId } : null;
}

/** The installed issuer attests the exact placement child beneath its admitted creation root. */
async function isReviewedManagedAcquirePurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const session = binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1;
    const workflow = binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1;
    if ((!session && !workflow) || effectActionId !== MANAGED_ACQUIRE_ACTION_ID_V1
        || proof.method.toUpperCase() !== 'POST'
        || !/^\/v1\/machines\/managed\/controller\/[^/]+$/u.test(proof.path)
        || proof.reviewedChild?.actionId !== MANAGED_ACQUIRE_ACTION_ID_V1
        || proof.reviewedChild.role !== (session ? 'acquire-session-sandbox' : 'acquire-workflow-placement')) return false;
    if (proof.path !== '/v1/machines/managed/controller/admit') {
        const body = proof.body !== null && typeof proof.body === 'object' && !Array.isArray(proof.body)
            ? proof.body as Readonly<Record<string, unknown>> : null;
        if (body?.homeId !== binding.serverIdentityId || typeof body.managedId !== 'string'
            || body.requestId !== undefined && typeof body.requestId !== 'string') return false;
        return await readExternalActionManagedAcquireResourceInTx(db, binding, {
            managedId: body.managedId, ...(typeof body.requestId === 'string' ? { requestId: body.requestId } : {}),
            inputDigest: proof.reviewedChild.inputDigest,
        }) !== null;
    }
    const parsed = ManagedAdmissionInputV1Schema.safeParse(proof.body);
    if (!parsed.success) return false;
    const { input, originalActionEnvelope: root } = parsed.data;
    const selectedPreset = session ? binding.sessionPresetAcquisition : undefined;
    const presetController = readSessionPresetControllerV1(selectedPreset);
    // Signed without a controller, the Home makes this one computer itself; nothing else may leave the controller out.
    const madeByHome = selectedPreset !== undefined && !presetController;
    if (!isManagedPresetAcquireInputV1(input) || input.selection.homeId !== binding.serverIdentityId
        || (madeByHome ? input.controller !== undefined || parsed.data.acquisitionMode !== undefined
            : input.controller?.machineId !== binding.machineId || input.controller.installationId !== binding.installationId)
        || root === undefined
        || !isExternalActionAuthorizationBoundToEnvelope(binding, { actionId: binding.actionId, machineId: binding.machineId, envelope: root })
        || proof.reviewedChild.inputDigest !== computeActionInputApprovalDigestV1(MANAGED_ACQUIRE_ACTION_ID_V1, input)) return false;
    if (session) {
        const exactPreset = selectedPreset !== undefined && sameManagedInput(selectedPreset.selection, input.selection)
            && sameManagedInput(presetController, input.controller);
        if (parsed.data.acquisitionMode === 'resource-bound') {
            return !parsed.data.continuationPresent && (selectedPreset === undefined || exactPreset);
        }
        return exactPreset && selectedPreset?.admission !== undefined
            && parsed.data.continuationPresent && parsed.data.requestId === binding.requestId;
    }
    const placement = binding.target.kind === 'machine' ? binding.target.project?.sessionPlacement : undefined;
    if (parsed.data.acquisitionMode !== undefined || !parsed.data.continuationPresent
        || placement?.kind !== 'preset' || placement.homeId !== input.selection.homeId || placement.presetId !== input.selection.id
        || binding.accountEncryptionMode === undefined || !isExternalActionRequestVersionAllowedForAccountModeV1({
            accountEncryptionMode: binding.accountEncryptionMode, envelopeVersion: root.v,
        })) return false;
    // Encrypted operands are opened and compared once by the installed host.
    // Plain roots also expose their exact retained Run and bound operand here.
    return root.v === 2 || root.input !== null && typeof root.input === 'object' && !Array.isArray(root.input)
        && 'runId' in root.input && (root.input as Record<string, unknown>).runId === parsed.data.requestId
        && sameManagedInput(root.workflowPreparation?.acquisition, input);
}

/** Preparation reads its retained review under the containing Action's authority. */
function isProjectPrepareReviewEffect(rootActionId: string, effectActionId: string): boolean {
    return rootActionId === PROJECT_PREPARE_ACTION_ID_V1 && effectActionId === ACTION_OPERATION_GET_ACTION_ID_V1;
}

/** Finite Project execution verifies worker pool membership under its containing Action's authority. */
function isProjectExecutionPoolReadEffect(rootActionId: string, effectActionId: string,
    proof: ExternalActionExecutionRequestProof): boolean {
    return (rootActionId === 'projects.compute.exec'
        || rootActionId === 'projects.script.run'
        || rootActionId === LOCAL_SERVICE_LAUNCHER_START_ACTION_ID_V1)
        && effectActionId === 'machines.pools.get'
        && proof.method.toUpperCase() === 'POST'
        && proof.path === machinePoolActionEndpointPathV1('machines.pools.get')
        && MachinePoolGetInputV1Schema.safeParse(proof.body).success
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
}

/** An installed exec controller can spend one exact reviewed wake before native command IO. */
function readManagedExecWakePurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, proof: ExternalActionExecutionRequestProof) {
    const target = binding.managedAdmission;
    const child = proof.reviewedChild;
    if (binding.actionId !== MANAGED_EXEC_ACTION_ID_V1 || target?.actionId !== binding.actionId
        || effectActionId !== MANAGED_POWER_SET_ACTION_ID_V1 || child?.actionId !== effectActionId
        || child.role !== 'managed-wake' || proof.method.toUpperCase() !== 'POST') return;
    const requestId = deriveActionChildRequestIdV1({ parentRequestId: binding.requestId,
        parentActionId: binding.actionId, childActionId: effectActionId, position: 0 });
    if (proof.path === '/v1/machines/managed/controller/admit-control') {
        const admission = ManagedControlAdmissionInputV1Schema.safeParse(proof.body);
        if (!admission.success || admission.data.action !== effectActionId || admission.data.requestId !== requestId) return;
        const { input } = admission.data;
        if (input.homeId !== target.input.homeId || input.managedId !== target.input.managedId || input.when !== 'now'
            || (input.intent !== 'start' && input.intent !== 'resume')
            || child.inputDigest !== computeActionInputApprovalDigestV1(effectActionId, input)) return;
        return { requestId, phase: 'admit' as const };
    }
    const report = proof.path === '/v1/machines/managed/controller/report-intent';
    if (!report && proof.path !== '/v1/machines/managed/controller/current'
        && proof.path !== '/v1/machines/managed/controller/submit-intent') return;
    const correlation = (report ? ManagedControllerIntentReportV1Schema
        : proof.path.endsWith('/current') ? ManagedControllerCurrentInputV1Schema : ManagedControllerCurrentnessV1Schema).safeParse(proof.body);
    if (!correlation.success) return;
    const { data } = correlation;
    if (data.homeId !== target.input.homeId || data.managedId !== target.input.managedId || data.requestId !== requestId
        || data.controller?.machineId !== binding.machineId || data.controller.installationId !== binding.installationId) return;
    return { requestId, phase: report ? 'report' as const : 'continue' as const, correlation: data, inputDigest: child.inputDigest };
}

async function isAdmittedManagedExecWakeInTx(reader: Tx, binding: ExternalActionExecutionAuthorizationBindingV1,
    wake: Extract<NonNullable<ReturnType<typeof readManagedExecWakePurpose>>, { correlation: unknown }>): Promise<boolean> {
    try {
        const row = wake.phase === 'report' ? await readManagedMachineInTx(reader, wake.correlation)
            : await requireCurrentManagedMachineInTx(reader, wake.correlation, { requestAuthority: 'intent' });
        if (row.custodianAccountId !== binding.custodianAccountId) return false;
        if (wake.phase === 'report') {
            const pending = readManagedIntentReportAuthority(row, wake.correlation);
            return pending?.intent === 'start' || pending?.intent === 'resume';
        }
        const current = readManagedAdmissionState(row.admittedInput).currentAdmission;
        return current?.kind === 'control' && current.request.action === MANAGED_POWER_SET_ACTION_ID_V1
            && wake.inputDigest === computeActionInputApprovalDigestV1(current.request.action, current.request.input);
    } catch (error) {
        if (!(error instanceof ManagedMachineError)) throw error;
        return false;
    }
}

function isSpawnTeamCredentialCatalogRead(
    binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string, proof: ExternalActionExecutionRequestProof,
): boolean {
    const teamId = binding.projectSessionDefaultsAdmission?.primaryTeamId;
    if (!teamId || binding.actionId !== SESSION_SPAWN_NEW_ACTION_ID_V1
        || effectActionId !== TEAM_CREDENTIAL_ENTITLED_LIST_ACTION_ID_V1
        || proof.method.toUpperCase() !== 'POST'
        || proof.path !== TEAM_CREDENTIAL_ACTION_PATHS_V1[TEAM_CREDENTIAL_ENTITLED_LIST_ACTION_ID_V1]) return false;
    const request = TeamCredentialResourceReadInputV1Schema.safeParse(proof.body);
    return request.success && request.data.teamId === teamId
        && request.data.executionMachineId === binding.machineId
        && request.data.resourceId === undefined;
}

/** The installed Review owner consumes selected visibility consent before detaching reviewers. */
// A Review on another person's Restricted placement reaches only its own Review, sealed or plain.
function isRestrictedDetachedReviewStart(binding: ExternalActionExecutionAuthorizationBindingV1): boolean {
    return binding.actionId === REVIEW_START_ACTION_ID_V1 && binding.restrictedTarget === true
        && binding.accountId !== binding.custodianAccountId;
}

function isReviewedReviewTeamVisibilityPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, proof: ExternalActionExecutionRequestProof): boolean {
    if (binding.actionId !== REVIEW_START_ACTION_ID_V1 || effectActionId !== 'session.access.grant.set'
        || proof.reviewedChild?.actionId !== effectActionId || proof.reviewedChild.role !== effectActionId
        || proof.method.toUpperCase() !== 'POST' || proof.path !== '/v2/sessions/access-grants/set') return false;
    const grant = SessionAccessGrantSetActionInputV1Schema.safeParse(proof.body);
    return grant.success && grant.data.subject.kind === 'team' && grant.data.accessLevel === 'edit'
        && !grant.data.canApprovePermissions && grant.data.requiredTeamCredential !== undefined
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, grant.data))
        && proof.reviewedChild.inputDigest === computeActionInputApprovalDigestV1(effectActionId, grant.data);
}

/** Carry the Starter's reviewed Source save to its canonical Account route. */
function isReviewedProjectStarterSourceSave(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: ExternalActionExecutionRequestProof,
): boolean {
    const actionId = PROJECT_STARTER_CHILD_ACTION_IDS_V1.saveSource;
    const child = proof.reviewedChild;
    if (binding.actionId !== PROJECT_STARTER_CREATE_ACTION_ID_V1 || effectActionId !== actionId
        || child?.actionId !== actionId || child.role !== actionId || isTargetRestrictedTokenBinding(binding)) return false;
    const source = ProjectSourcesCreateInputV1Schema.safeParse(proof.body);
    return source.success && source.data.serverId === binding.serverIdentityId
        && child.inputDigest === computeActionInputApprovalDigestV1(actionId, source.data)
        && isAccountActionHttpOperation(actionId, proof);
}

/** One signed binding decides sibling eligibility and the credential ceiling together. */
async function readSignedChildPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, target: ExternalActionTargetV1, proof: ExternalActionExecutionRequestProof, signerAccountId: string,
    referenceReceiverMachineId?: string) {
    const machineGrantSetRead = binding.target.kind === 'machine' && target.kind === 'machine'
        && isMachineGrantSetAccessReadV1({ rootActionId: binding.actionId, effectActionId,
            serverId: binding.serverIdentityId, machineId: binding.target.machineId, request: proof });
    const reviewedManagedAcquirePurpose = await isReviewedManagedAcquirePurpose(binding, effectActionId, proof);
    const domainPurpose = readExternalActionDeploymentDomainPurpose(binding, effectActionId, proof, () => readArtifactGetHttpPurpose(proof));
    // A teardown's reviewed Domain removal settles its transition and reads back the Domain content it changes.
    const teardownDomainContinuation = binding.actionId === 'deployments.teardown'
        && (domainPurpose?.kind === 'transition' || domainPurpose?.kind === 'domain-content-read');
    const membershipDomainContinuation = isDeploymentMembershipActionIdV1(binding.actionId, binding.deploymentPreparationAdmission)
        && effectActionId === 'deployments.domains.add' && domainPurpose !== null;
    const setupPreparationRead = isSetupDeploymentPreparationReadEffect(binding, effectActionId);
    const rolloutRecoveryScope = readDeploymentRolloutRecoveryScope(binding, effectActionId,
        proof.reviewedChild ?? proof.deploymentChildExecution?.externalActionExecution.reviewedChild);
    const candidatePublication = isDeploymentCandidatePublicationEffect(binding, effectActionId, rolloutRecoveryScope);
    const templateDeployEffect = binding.actionId === 'deployments.templates.instantiate' && candidatePublication
        && (proof.reviewedChild === undefined
            || readDeploymentReviewedChildV1(binding, proof.reviewedChild, DEPLOYMENT_DEPLOY_ACTION_ID_V1) !== undefined);
    const reviewedDomainEffect = isDeploymentDomainAddActionIdV1(effectActionId)
        && readDeploymentReviewedChildV1(binding, proof.reviewedChild, effectActionId) !== undefined
        && isDeploymentDomainNativeAdmissionV1(proof.reviewedChild?.deploymentNativeAdmission)
        && proof.reviewedChild.deploymentNativeAdmission.actionId === effectActionId
        && proof.reviewedChild.deploymentNativeAdmission.authoredMetadataDigest !== undefined;
    const createPreparationEffect = isDeploymentCreateHttpEffect(binding, effectActionId);
    const movePreparationEffect = isDeploymentMoveToRepositoryHttpEffect(binding, effectActionId, proof.reviewedChild);
    const targetRetentionPurpose = await readDeploymentTargetRetentionHttpPurpose(db, binding, effectActionId, proof);
    const deploymentReferenceRead = await readDeploymentReferenceHttpPurpose(db, binding, effectActionId, proof, {
        isEnvironmentRead: () => isAccountActionHttpOperation(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, proof),
        isCurrentnessRead: () => isAccountEncryptionCurrentnessHttpRead(proof),
        readArtifactId: () => readArtifactGetHttpPurpose(proof),
    }, signerAccountId, referenceReceiverMachineId);
    const deploymentReferenceServices = deploymentReferenceRead === true
        && readDeploymentReferenceServiceListEnvironmentIdV1(binding, effectActionId, proof.reviewedChild) !== undefined;
    const machineSetupEffect = isMachineSetupPlanOrApplyActionIdV1(effectActionId)
        || isMachineSetupCombinedActionIdV1(effectActionId) || isMachineSetupNativeCodecActionIdV1(effectActionId);
    const reviewedSessionAgentReadinessChild = readGrantedSessionAgentReadinessChild(binding, proof.reviewedChild) === effectActionId;
    const prepareSession = readSessionMessageChildHttpPurpose(binding, effectActionId, target, proof);
    // A reviewed provider child spends its admitted root's finite workspace
    // preparation purpose. The native owner still decides the exact selection.
    const deploymentWorkspaceRead = proof.reviewedChild?.actionId === effectActionId
        && (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list` || proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`)
        && isDeploymentNativeHttpPurpose({ binding, effectActionId: binding.actionId }, proof);
    const reviewedMachineSetupChild = binding.admittedMachineRole === 'manage'
        && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
        && machineSetupEffect
        && proof.reviewedChild?.actionId === effectActionId
        && ('authentication' in binding || evaluateApiTokenGrantV1({
            grant: binding.grant, actionId: effectActionId, target, targetMachineId: binding.machineId,
        }).ok);
    const reviewedSetupRead = proof.deploymentChildExecution ? false
        : await readDeploymentReviewedSetupHttpPurpose(db, binding, effectActionId, proof,
            actionId => isAccountActionHttpOperation(actionId, proof), () => readArtifactGetHttpPurpose(proof));
    const managedProvisionerCatalog = isManagedProvisionerCatalogHttpPurpose(binding.actionId, effectActionId, proof);
    const sourceSetupRead = isSourceSetupRequirementsHttpPurpose(binding, effectActionId, proof);
    const sibling = {
        sourceSetupRead,
        // The native Connect update reads the current Artifact before it validates and writes the new revision.
        artifactUpdatePreparation: binding.actionId === ARTIFACT_UPDATE_ACTION_ID_V1
            && 'homeMcp' in binding && binding.homeMcp === true
            && effectActionId === ARTIFACT_GET_ACTION_ID_V1 && readArtifactGetHttpPurpose(proof) !== null,
        projectStarterSourceSave: isReviewedProjectStarterSourceSave(binding, effectActionId, proof),
        declaredEffect: findActionSpec(binding.actionId)?.executionChildEffects?.some(actionId => actionId === effectActionId) === true,
        docDecision: isDocDecisionPreparationEffect(binding.actionId, effectActionId),
        docDiscussion: isDocDiscussionEffect(binding.actionId, effectActionId),
        docRead: isDocReadEffect(binding.actionId, effectActionId),
        secondOpinion: isSecondOpinionEffect(binding.actionId, effectActionId),
        workflowDiscussion: isWorkflowDiscussionPreparationEffect(binding.actionId, effectActionId),
        workflowDeploymentRead: isWorkflowDeploymentApprovalScopeReadEffect(binding, effectActionId),
        memory: isMemoryExposureReadEffect(binding.actionId, effectActionId),
        memoryAttachment: isMemoryAttachmentEffect(binding, effectActionId, target),
        environmentInventory: isRequesterEnvironmentInventoryEffect(binding, effectActionId),
        personalUsage: isPersonalUsageReadEffect(binding, effectActionId),
        coachMcp: effectActionId === MCP_RULES_SET_ACTION_ID_V1
            && (binding.actionId === USAGE_COACH_APPLY_ACTION_ID || binding.actionId === USAGE_COACH_UNDO_ACTION_ID),
        personalSavedSecret: personalSavedSecretResourceMutationActionIdV1(binding.actionId) === effectActionId,
        connectedCredentialPromotion: isExternalActionConnectedCredentialPromotionHttpPurpose(binding.actionId, effectActionId, proof),
        publicProfile: isPublicProfilePreparationEffect(binding.actionId, effectActionId),
        teamUsage: isTeamCredentialUsageExportReadEffect(binding.actionId, effectActionId),
        archiveStop: isSessionArchiveStopEffect(binding.actionId, effectActionId),
        deploymentRead: isDeploymentReadPreparation(binding, effectActionId),
        spawnTeamCredentialCatalog: isSpawnTeamCredentialCatalogRead(binding, effectActionId, proof),
        projectPrepareReview: isProjectPrepareReviewEffect(binding.actionId, effectActionId),
        projectExecutionPoolRead: isProjectExecutionPoolReadEffect(binding.actionId, effectActionId, proof),
        reviewScmPreparation: isReviewScmPreparationEffectV1(binding.actionId, effectActionId),
        reviewTeamVisibility: !isRestrictedDetachedReviewStart(binding) && isReviewedReviewTeamVisibilityPurpose(binding, effectActionId, proof),
        reviewWorkflowAction: !isRestrictedDetachedReviewStart(binding) && binding.actionId === REVIEW_START_ACTION_ID_V1 && effectActionId === WORKFLOW_RUN_START_ACTION_ID_V1
            || binding.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1
                && (effectActionId === WORKFLOW_RUN_GET_ACTION_ID_V1 || effectActionId === WORKFLOW_RUN_START_ACTION_ID_V1),
        projectSessionDefaults: isExternalActionProjectSessionDefaultsReadAdmittedV1(binding, effectActionId),
        registryRead: isRegistryAppUpdateReadEffect(binding, effectActionId),
        sectionArchive: isSessionSectionArchiveEffectV1(binding.actionId, effectActionId),
        stopChild: isSessionStopChildEffectV1(binding.actionId, effectActionId),
        // Apply's nested native Plan opens the same admitted setup copies.
        // This grants only that read, under Apply's original credential ceiling.
        machineSetupPlanRead: binding.actionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
            && isMachineSetupPlanRpcChildV1({ rootActionId: binding.actionId, effectActionId,
                method: RPC_METHODS.MACHINE_SETUP_PLAN })
            && proof.method.toUpperCase() === 'POST' && proof.path === '/v1/machines/setup/resolve'
            && readReviewedMachineSetupHttpPurpose({ binding, effectActionId, target }, proof) !== null,
        projectSetupSet: binding.actionId === PROJECT_SETUP_SET_ACTION_ID_V1 && isProjectSetupSetChildActionIdV1(effectActionId),
    };
    // Configure and telemetry roots each declare one bindings child.
    const setupBindingsChild = readDeploymentReviewedChildV1(binding, proof.reviewedChild, effectActionId) !== undefined;
    const configureBindings = setupBindingsChild && binding.actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1
        && isDeploymentBackupConfigureNativeAdmissionV1(binding.deploymentNativeAdmission);
    const telemetryBindings = setupBindingsChild && binding.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1
        && isDeploymentTelemetryNativeAdmissionV1(binding.deploymentNativeAdmission);
    const databaseReadAccessBindings = binding.actionId === ACTION_INVOKE_ACTION_ID_V1 && effectActionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1
        && readDeploymentDatabaseReadAccessBindingChildV1(binding, proof.reviewedChild) !== undefined;
    const telemetryFunnelEnvironmentUpdate = binding.actionId === ACTION_INVOKE_ACTION_ID_V1
        && (effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 || effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)
        && binding.deploymentReadAdmission?.actionId === ACTION_INVOKE_ACTION_ID_V1
        && 'telemetryCollector' in binding.deploymentReadAdmission
        && formatQualifiedPluginActionId(binding.deploymentReadAdmission.action) === TELEMETRY_FUNNEL_SET_ACTION_ID_V1;
    // Adding a first Domain reads the Project's saved alert channels; the reads carry the defaults owner's effect.
    const domainAlertsDefaults = effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined
        && readDeploymentConfigurationDefaultsAdmission(binding)?.root === 'domain';
    const managedExecWake = readManagedExecWakePurpose(binding, effectActionId, proof);
    const klipyMediaPurpose = isInvokedKlipyHttpPurpose({ binding, effectActionId,
        reviewedChildAdmission: proof.reviewedChild }, proof);
    const crossesEffectFamily = managedProvisionerCatalog || managedExecWake !== undefined || deploymentReferenceServices || configureBindings || telemetryBindings || databaseReadAccessBindings || telemetryFunnelEnvironmentUpdate || Boolean(rolloutRecoveryScope)
        || setupPreparationRead || createPreparationEffect || movePreparationEffect || domainAlertsDefaults || Boolean(targetRetentionPurpose)
        || reviewedMachineSetupChild || reviewedSessionAgentReadinessChild || reviewedSetupRead || reviewedDomainEffect
        || teardownDomainContinuation || membershipDomainContinuation || prepareSession !== null || deploymentWorkspaceRead || reviewedManagedAcquirePurpose
        || sibling.projectPrepareReview || sibling.projectExecutionPoolRead || sibling.projectExecutionPoolRead || sibling.sourceSetupRead || sibling.projectSetupSet || sibling.machineSetupPlanRead || sibling.reviewWorkflowAction || sibling.reviewScmPreparation || sibling.reviewTeamVisibility || machineGrantSetRead;
    // A child the Run start already names keeps its own rule.
    const workflowStep = !crossesEffectFamily && !Object.values(sibling).some(Boolean)
        && await isWorkflowStepEffect(binding, effectActionId, target, proof.workflowRunId);
    const effectFamilyAdmitted = workflowStep || (hasMatchingExecutionEffectFamily(binding.actionId, effectActionId) || crossesEffectFamily)
        && (binding.actionId === effectActionId || !binding.handoffContinuation && !binding.handoffPreflight
            && (isContributedActionRoot(binding.actionId)
                || !('authentication' in binding) && binding.actionId === 'approval.request.create'
                || Object.values(sibling).some(Boolean) || crossesEffectFamily || templateDeployEffect));
    const usesRootCredential = klipyMediaPurpose === true || managedProvisionerCatalog || managedExecWake !== undefined || deploymentReferenceServices || databaseReadAccessBindings || telemetryFunnelEnvironmentUpdate || Boolean(rolloutRecoveryScope) || sibling.docDecision || templateDeployEffect || sibling.deploymentRead || sibling.projectSessionDefaults || movePreparationEffect || domainAlertsDefaults
        || reviewedSetupRead || sibling.registryRead || sibling.secondOpinion || sibling.memory || sibling.memoryAttachment || reviewedManagedAcquirePurpose || sibling.machineSetupPlanRead
        || sibling.declaredEffect || sibling.environmentInventory || sibling.personalUsage || sibling.personalSavedSecret || sibling.connectedCredentialPromotion
        || sibling.publicProfile || sibling.artifactUpdatePreparation || prepareSession !== null || deploymentWorkspaceRead
        || sibling.sourceSetupRead || sibling.projectSetupSet || sibling.projectPrepareReview || sibling.reviewWorkflowAction || sibling.reviewScmPreparation || machineGrantSetRead;
    const analyticsWorkbenchRead = isAnalyticsWorkbenchHttpRead(binding, effectActionId, proof);
    const usesPublicRootCredential = sibling.teamUsage || sibling.docDiscussion || sibling.docRead || analyticsWorkbenchRead;
    return { managedProvisionerCatalog, workflowStep, effectFamilyAdmitted, usesRootCredential, klipyMediaPurpose, usesPublicRootCredential, machineGrantSetRead, databaseReadAccessBindings, managedExecWake, analyticsWorkbenchRead,
        createPreparationEffect, domainAlertsDefaults, targetRetentionPurpose, reviewedMachineSetupChild, reviewedSessionAgentReadinessChild, reviewedManagedAcquirePurpose,
        reviewedSetupRead, candidatePublication, rolloutRecoveryScope, prepareSession, deploymentWorkspaceRead, deploymentReferenceRead, deploymentReferenceServices, sibling,
        nativeTransition: readDeploymentNativeTransition(binding, effectActionId, proof, rolloutRecoveryScope),
        domainPurpose };
}

type VerifiedSignedChildRequest = VerifiedExternalActionExecutionRequest & Readonly<{
    currentSessionSignerVerified?: true;
    /** Private request-local result; resource adapters keep consuming the existing public projection. */
    signedChildPurpose: Awaited<ReturnType<typeof readSignedChildPurpose>> & Readonly<{
        preparationRead: Awaited<ReturnType<typeof readDeploymentPreparationHttpReadPurpose>>;
        requesterOperationRead?: 'machineLookup' | 'verify' | 'pendingDeploymentCancel';
        deploymentReadArtifactIds?: readonly string[];
    }>;
}>;

/** One exact signed finite material purpose, before consuming the accepted receipt. */
function readFiniteTeamDirectMaterialHttpPurpose(proof: ExternalActionExecutionRequestProof) {
    if (proof.method.toUpperCase() !== 'POST') return null;
    const path = /^\/v2\/teams\/([^/?#]+)\/credential-resources\/([^/?#]+)\/direct-material$/u.exec(proof.path);
    if (!path) return null;
    const body = TeamCredentialDirectMaterialOpenRequestV1Schema.safeParse(proof.body);
    if (!body.success || body.data.consumer.kind !== 'platform_operation') return null;
    try {
        const params = TeamCredentialDirectMaterialRouteParamsV1Schema.safeParse({ teamId: decodeURIComponent(path[1]!), resourceId: decodeURIComponent(path[2]!) });
        if (!params.success || params.data.resourceId !== body.data.resourceId
            || proof.path !== `/v2/teams/${encodeURIComponent(params.data.teamId)}/credential-resources/${encodeURIComponent(params.data.resourceId)}/direct-material`
            || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, { ...params.data, ...body.data })) return null;
        return { ...params.data, consumer: body.data.consumer, slot: body.data.slot };
    } catch { return null; }
}

function readDeploymentPlatformMaterialHttpPurpose(proof: ExternalActionExecutionRequestProof) {
    const parsed = readFiniteTeamDirectMaterialHttpPurpose(proof);
    return parsed?.consumer.kind === 'platform_operation' ? { ...parsed, consumer: parsed.consumer } : null;
}

function readActionMaterialHttpPurpose(proof: ExternalActionExecutionRequestProof) {
    const parsed = readTeamCredentialActionHttpPurposeV1(proof);
    if (parsed?.kind !== 'direct_material'
        || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, { teamId: parsed.teamId, ...parsed.body })
        || proof.reviewedChild && proof.reviewedChild.actionId !== parsed.consumer.actionId) return null;
    return { teamId: parsed.teamId, resourceId: parsed.resourceId, consumer: parsed.consumer };
}

function readActionBrokerHttpPurpose(proof: ExternalActionExecutionRequestProof) {
    const parsed = readTeamCredentialActionHttpPurposeV1(proof);
    if (parsed?.kind !== 'broker_action') return null;
    const { kind: _kind, ...body } = parsed;
    if (proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, body)
        || proof.reviewedChild && (proof.reviewedChild.inputDigest !== body.inputDigest
            || proof.reviewedChild.actionId !== body.consumer.actionId)) return null;
    return body;
}

function isExactExecutionMachineLookup(machineId: string, proof: ExternalActionExecutionRequestProof): boolean {
    return proof.method.toUpperCase() === 'GET' && proof.body === undefined
        && proof.path === `/v1/machines/${encodeURIComponent(machineId)}`;
}

/** Consume the source-signed child and the exact installed receiver on the existing child HTTP carrier. */
async function verifyBackupReceiverSetupRunHttp(proof: ExternalActionExecutionRequestProof,
    effectActionId: string, target: ExternalActionTargetV1): Promise<VerifiedExternalActionExecutionRequest | null> {
    const packet = proof.deploymentChildExecution;
    const execution = packet?.externalActionExecution;
    const child = execution?.reviewedChild;
    if (!packet || !execution || !child || proof.reviewedChild
        || execution.deploymentChildRouting || !packet.paramsPresent
        || execution.authorization.token !== proof.authorizationToken
        || effectActionId !== BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply.action
        || execution.effectActionId !== effectActionId || !sameStrictJsonValue(target, execution.target)
        || proof.method !== 'POST' || proof.path !== WORKFLOW_RUN_STORAGE_HTTP_PATH) return null;
    const verified = await verifyExternalActionMachineRpcExecution(execution, {
        method: packet.method, requestId: packet.requestId,
        paramsPresent: true, paramsDigest: packet.paramsDigest, backupSetupRunContinuation: true,
        resolveCurrentSessionMachine: proof.resolveCurrentSessionMachine,
    });
    const admission = verified?.binding.deploymentNativeAdmission;
    if (!verified || !isDeploymentBackupConfigureNativeAdmissionV1(admission)
        || !admission.receiverMachineId || !admission.receiverInstallationId) return null;
    const receiver = await db.machine.findUnique({ where: { id: admission.receiverMachineId }, select: {
        accountId: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true,
    } });
    if (!receiver?.installationPublicKey || receiver.installationId !== admission.receiverInstallationId
        || classifyMachineAvailabilityState(receiver) !== 'available'
        || !verifyExternalActionMachineRequestV1({ authorizationToken: proof.authorizationToken, effectActionId,
            target, installationId: admission.receiverInstallationId, requestId: verified.binding.requestId,
            method: proof.method, path: proof.path, body: proof.body, deploymentChildExecution: packet,
            ...(proof.idempotencyKey === undefined ? {} : { idempotencyKey: proof.idempotencyKey }),
            publicKey: receiver.installationPublicKey, signature: proof.machineSignature })
        || !await isBackupReceiverSetupRunHttpPurpose(verified.binding, child, proof)) return null;
    return { ...verified, deploymentChildSigner: { machineId: admission.receiverMachineId,
        installationId: admission.receiverInstallationId, custodianAccountId: receiver.accountId } };
}

async function verifyCommon(
    proof: ExternalActionExecutionRequestProof,
    readCurrentnessBody = () => ExternalActionExecutionAuthorizationVerifyRequestV1Schema.safeParse(proof.body),
): Promise<VerifiedSignedChildRequest | null> {
    const effectActionId = ExternalActionActionIdV1Schema.safeParse(proof.effectActionId);
    const target = decodeExternalActionResolvedTargetV1(proof.encodedTarget);
    if (!effectActionId.success || !target) return refuseExternalActionExecutionRequest('proof_shape', proof);

    if (proof.deploymentChildExecution) {
        const packet = proof.deploymentChildExecution;
        const routing = packet.externalActionExecution.deploymentChildRouting;
        const refuseChildHttp = (reason: DeploymentChildHttpRefusalReason) =>
            refuseExternalActionExecutionRequest('deployment_child_http', proof, undefined, undefined, reason);
        // Review and activation may forward the exact saved-reference read.
        if (proof.reviewedChild && ((routing?.kind !== 'member' && routing?.kind !== 'review')
            || readDeploymentReviewedChildV1(packet.externalActionExecution.authorization.binding, proof.reviewedChild,
                effectActionId.data, proof)?.entry.role !== DEPLOYMENT_REFERENCE_READ_CHILD_ROLE_V1))
            return refuseChildHttp('reviewed_child_read');
        if (packet.externalActionExecution.authorization.token !== proof.authorizationToken) return refuseChildHttp('authorization_token');
        const referenceReview = routing?.kind === 'review' && proof.reviewedChild !== undefined;
        const admittedReadReceiver = routing && (routing.kind === 'dataRole' || routing.kind === 'domainDns' || routing.kind === 'domainTemporary' || referenceReview)
            ? await db.machine.findUnique({ where: { id: routing.machineId }, select: {
                accountId: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true } }) : null;
        // The installed receiver spends the source-signed admitted packet. Its
        // root binding and source signature are verified by the recursive owner.
        const admittedReadContinuation = routing && admittedReadReceiver?.installationPublicKey && admittedReadReceiver.installationId === routing.installationId
            && classifyMachineAvailabilityState(admittedReadReceiver) === 'available'
            && verifyExternalActionMachineRequestV1({ authorizationToken: proof.authorizationToken,
                effectActionId: effectActionId.data, target, installationId: routing.installationId,
                requestId: packet.externalActionExecution.authorization.binding.requestId,
                method: proof.method, path: proof.path, body: proof.body, deploymentChildExecution: packet,
                ...(proof.idempotencyKey === undefined ? {} : { idempotencyKey: proof.idempotencyKey }),
                ...(proof.reviewedChild ? { reviewedChild: proof.reviewedChild } : {}),
                publicKey: admittedReadReceiver.installationPublicKey, signature: proof.machineSignature });
        if (referenceReview && !admittedReadContinuation) return refuseChildHttp('reference_review_continuation');
        const verified = await verifyExternalActionMachineRpcExecution(packet.externalActionExecution, {
            method: packet.method, requestId: packet.requestId, paramsPresent: packet.paramsPresent, paramsDigest: packet.paramsDigest,
            ...(admittedReadContinuation ? { admittedReadContinuation: true } : {}),
            onRefusal: proof.onRefusal,
            resolveCurrentSessionMachine: proof.resolveCurrentSessionMachine });
        if (!verified) return refuseChildHttp('root_execution');
        if (!routing || !(verified.binding.deploymentChildRoot === true)) return refuseChildHttp('child_root');
        if (effectActionId.data !== routing.actionId && !isDeploymentReadPreparation(verified.binding, effectActionId.data)
            && !readDeploymentReferenceServiceListEnvironmentIdV1(verified.binding, effectActionId.data, proof.reviewedChild))
            return refuseChildHttp('effect_action');
        if (!sameStrictJsonValue(target, verified.target)) return refuseChildHttp('resolved_target');
        const receiver = admittedReadReceiver ?? await db.machine.findUnique({ where: { id: routing.machineId }, select: {
            accountId: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true } });
        if (!receiver?.installationPublicKey || receiver.installationId !== routing.installationId
            || classifyMachineAvailabilityState(receiver) !== 'available') return refuseChildHttp('receiver_installation');
        const verifySignature = (installationId: string, publicKey: Uint8Array) => verifyExternalActionMachineRequestV1({
                authorizationToken: proof.authorizationToken, effectActionId: effectActionId.data, target, installationId,
                requestId: verified.binding.requestId, method: proof.method, path: proof.path, body: proof.body,
                deploymentChildExecution: packet, ...(proof.idempotencyKey === undefined ? {} : { idempotencyKey: proof.idempotencyKey }),
                ...(proof.reviewedChild ? { reviewedChild: proof.reviewedChild } : {}),
                publicKey, signature: proof.machineSignature });
        let signer = { machineId: routing.machineId, installationId: routing.installationId, custodianAccountId: receiver.accountId };
        if (!admittedReadContinuation && !verifySignature(routing.installationId, receiver.installationPublicKey)) {
            const domainAdmission = verified.deploymentChildAdmission?.domainAdmission;
            if (!packet.archiveOrigin && effectActionId.data === routing.actionId && domainAdmission
                && proof.method.toUpperCase() === 'POST'
                && verifySignature(domainAdmission.controller.installationId, decodeBase64(domainAdmission.controller.publicKey, 'base64url'))) {
                signer = { machineId: domainAdmission.controller.machineId, installationId: domainAdmission.controller.installationId,
                    custodianAccountId: verified.binding.custodianAccountId };
            } else {
                // Before sealing the child, its already-authorized controller opens
                // only the exact recipient codec. This is not receiver/byte authority.
                if (packet.archiveOrigin || effectActionId.data !== routing.actionId
                    || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
                    || proof.path !== `/v1/machines/${encodeURIComponent(routing.machineId)}`) return refuseChildHttp('receiver_signature');
                const controller = await db.machine.findFirst({ where: { id: verified.binding.machineId,
                    accountId: verified.binding.custodianAccountId, installationId: verified.binding.installationId }, select: {
                    installationPublicKey: true, revokedAt: true, replacedByMachineId: true } });
                if (!controller?.installationPublicKey || classifyMachineAvailabilityState(controller) !== 'available'
                    || !verifySignature(verified.binding.installationId, controller.installationPublicKey)) return refuseChildHttp('controller_signature');
                signer = { machineId: verified.binding.machineId, installationId: verified.binding.installationId,
                    custodianAccountId: verified.binding.custodianAccountId };
            }
        }
        const childPurpose = await readSignedChildPurpose(verified.binding, effectActionId.data, target, proof,
            signer.custodianAccountId, signer.machineId);
        if (proof.reviewedChild && childPurpose.deploymentReferenceRead !== true) return refuseExternalActionExecutionRequest('verification_purpose', proof);
        const preparationRead = childPurpose.deploymentReferenceRead === null
            ? await readDeploymentPreparationHttpReadPurpose(db, verified.binding,
                readDeclaredDeploymentPreparationHttpRead(verified.binding, effectActionId.data, proof,
                    actionId => isAccountActionHttpOperation(actionId, proof))) : null;
        const signedChildPurpose = { ...childPurpose, preparationRead };
        return { ...verified, effectActionId: effectActionId.data, deploymentChildRouting: routing,
            deploymentChildSigner: signer, signedChildPurpose,
            ...(signedChildPurpose.rolloutRecoveryScope ? { rolloutRecoveryScope: signedChildPurpose.rolloutRecoveryScope } : {}) };
    }

    const claims = await auth.verifyExternalActionExecutionAuthorizationClaims(proof.authorizationToken);
    if (!claims) return refuseExternalActionExecutionRequest('authorization_token', proof);
    const { binding, deploymentReadArtifactIds, requesterSignInId } = claims;
    const refuse =(phase: ExternalActionAuthorizationRefusalPhase, reason?: DeploymentChildHttpRefusalReason) => refuseExternalActionExecutionRequest(phase, proof, undefined,
        { rootActionId: binding.actionId, effectActionId: effectActionId.data }, reason);
    let requesterOperationRead: VerifiedSignedChildRequest['signedChildPurpose']['requesterOperationRead'];
    if (binding.requesterOperationRead) {
        if (effectActionId.data !== binding.actionId) return refuse('verification_purpose');
        if (isExactExecutionMachineLookup(binding.machineId, proof)) requesterOperationRead = 'machineLookup';
        else if (proof.method.toUpperCase() === 'POST'
            && proof.path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId)) requesterOperationRead = 'verify';
        else if (proof.path === DEPLOYMENT_PENDING_OPERATION_CANCEL_HTTP_PATH_V1
            && isExternalActionDeploymentPendingCancelPurpose({ ...proof, actionId: binding.actionId,
                effectActionId: effectActionId.data, serverIdentityId: binding.serverIdentityId })) requesterOperationRead = 'pendingDeploymentCancel';
        else return refuse('verification_purpose');
    }
    if (!isExternalActionResolvedTargetAllowedV1({
        authorizedTarget: binding.target,
        resolvedTarget: target,
        selectedMachineId: binding.machineId,
    })) return refuse('resolved_target');
    const sessionRefreshTarget = binding.actionId === SESSION_RUNTIME_REFRESH_ACTION_ID_V1 && target.kind === 'session';
    if (!sessionRefreshTarget && !await hasCurrentOriginalSessionActionTargetInTx(db, binding, target)) {
        return refuseExternalActionExecutionRequest('original_target', proof, await readSharedSessionWriteRefusalInTx(db, binding, target),
            { rootActionId: binding.actionId, effectActionId: effectActionId.data });
    }
    if (binding.actionId === 'session.pending.resetStart.set' && !binding.pendingResetStartAdmission) return refuse('pending_reset_admission');
    const childPurpose = await readSignedChildPurpose(binding, effectActionId.data, target, proof, binding.custodianAccountId);
    const { createPreparationEffect, targetRetentionPurpose, reviewedMachineSetupChild,
        reviewedSetupRead, nativeTransition, domainPurpose } = childPurpose;
    if (!childPurpose.effectFamilyAdmitted) return refuse('effect_family');
    if (childPurpose.deploymentReferenceRead === false) return refuse('verification_purpose');
    if (binding.serverIdentityId !== await initializeServerIdentityCache()) return refuse('server_identity');
    const currentnessBody = readCurrentnessBody();
    const machineNpmProfilePurpose = currentnessBody.success ? currentnessBody.data.nativePurpose : undefined;
    if (machineNpmProfilePurpose && (proof.method.toUpperCase() !== 'POST'
        || proof.path !== bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId)
        || effectActionId.data !== binding.actionId)) return refuse('verification_purpose');
    if (proof.method.toUpperCase() === 'POST'
        && proof.path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId)
        && (!currentnessBody.success || currentnessBody.data.admittedMachineRole !== binding.admittedMachineRole
            || (currentnessBody.data.binding !== undefined
                ? !matchesExternalActionAuthorizationBinding(binding, currentnessBody.data.binding)
                : binding.sessionPresetAcquisition?.admission !== undefined))) {
        return refuse('verification_purpose');
    }
    const retainedDiscussionSource = currentnessBody.success ? currentnessBody.data.retainedDiscussionSource : undefined;
    if (retainedDiscussionSource && (proof.method.toUpperCase() !== 'POST'
        || proof.path !== bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId)
        || effectActionId.data !== binding.actionId
        || !await isRetainedDiscussionPublicationSourceCurrentInTx(db, binding, retainedDiscussionSource))) {
        return refuse('verification_purpose');
    }
    const custodyTarget = currentnessBody.success ? currentnessBody.data.managedFiniteWakeTarget : undefined;
    if (custodyTarget && (proof.method.toUpperCase() !== 'POST'
        || proof.path !== bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId))) return refuse('custody_purpose');
    const custody = custodyTarget ? await (await import('@/app/machines/managed/managedWake')).readCurrentManagedFiniteWakeCustodyInTx(db, {
        actionOrigin: { v: 1, token: proof.authorizationToken, binding }, target: custodyTarget,
    }) : undefined;
    if (custodyTarget && !custody) return refuse('custody_before_principal');
    const managedPowerContinuation = binding.actionId === 'machines.managed.power.set'
        && effectActionId.data === binding.actionId && proof.method.toUpperCase() === 'POST'
        && (proof.path === '/v1/machines/managed/controller/current' || proof.path === '/v1/machines/managed/controller/submit-intent')
        ? ManagedControllerCurrentnessV1Schema.safeParse(proof.body) : null;
    const report = proof.method.toUpperCase() === 'POST' && proof.path.split('?')[0] === '/v1/machines/managed/controller/report'
        ? ManagedControllerReportV1Schema.safeParse(proof.body) : null;
    const intentReport = proof.method.toUpperCase() === 'POST' && proof.path.split('?')[0] === '/v1/machines/managed/controller/report-intent'
        ? ManagedControllerIntentReportV1Schema.safeParse(proof.body) : null;
    const resizeReport = proof.method.toUpperCase() === 'POST' && proof.path.split('?')[0] === '/v1/machines/managed/controller/report-resize'
        ? ManagedControllerResizeReportV1Schema.safeParse(proof.body) : null;
    const nativeReport = proof.method.toUpperCase() === 'POST' && proof.path.split('?')[0] === '/v1/machines/managed/controller/report'
        ? ManagedControllerCredentialDeliveryReportV1Schema.safeParse(proof.body) : null;
    const managedExecWake = childPurpose.managedExecWake;
    const managedExecWakeContinuation = managedExecWake && managedExecWake.phase !== 'admit' ? managedExecWake : undefined;
    const purpose: ExternalActionVerificationPurpose | undefined = managedPowerContinuation || managedExecWakeContinuation
        ? { kind: 'admitted-managed-power-continuation' }
        : report?.success
        && await isIssuedAcquireNativeFactReportInTx(db, binding, report.data)
        ? { kind: 'issued-managed-acquire-native-fact', report: report.data }
        : intentReport?.success && await isIssuedIntentNativeFactReportInTx(db, binding, intentReport.data)
            ? { kind: 'issued-managed-intent-native-fact', report: intentReport.data }
            : resizeReport?.success && await isIssuedResizeNativeFactReportInTx(db, binding, resizeReport.data)
                ? { kind: 'issued-managed-intent-native-fact', report: resizeReport.data }
            : nativeReport?.success && effectActionId.data === binding.actionId
                && await isIssuedNativeCredentialFactReportInTx(db, binding, nativeReport.data)
                ? { kind: 'issued-managed-native-credential-fact', report: nativeReport.data }
            : retainedDiscussionSource ? { kind: 'retained-discussion-publication', source: retainedDiscussionSource } : undefined;
    const domainContinuation = domainPurpose && domainPurpose.kind !== 'admission' && domainPurpose.kind !== 'domain-content-read'
        && binding.actionId !== 'deployments.domains.verify'
        ? domainPurpose : null;
    const machine = await db.machine.findFirst({
        where: { id: binding.machineId, accountId: binding.custodianAccountId, installationId: binding.installationId },
        select: {
            accountId: true,
            signInId: true,
            kind: true,
            accessClass: true,
            revokedAt: true,
            replacedByMachineId: true,
            installationId: true,
            installationPublicKey: true,
            installationXWingPublicKey: true,
        },
    });
    const verifySignature = (publicKey: Uint8Array, installationId = binding.installationId) => verifyExternalActionMachineRequestV1({
        authorizationToken: proof.authorizationToken,
        effectActionId: effectActionId.data,
        target,
        installationId,
        requestId: binding.requestId,
        method: proof.method,
        path: proof.path,
        body: proof.body,
        ...(proof.idempotencyKey === undefined ? {} : { idempotencyKey: proof.idempotencyKey }),
        ...(proof.reviewedChild ? { reviewedChild: proof.reviewedChild } : {}),
        publicKey,
        signature: proof.machineSignature,
    });
    const acquireAdmissionRequest = binding.actionId === 'machines.managed.acquire'
        && proof.method.toUpperCase() === 'POST' && proof.path.split('?')[0] === '/v1/machines/managed/controller/admit';
    // Move the existing accepted-root read before signer selection. Its result
    // also feeds source/principal projection below; an accepted acquire only
    // replays the retained identity and never admits another native effect.
    const retainedCreationAdmission = acquireAdmissionRequest
        ? await hasAdmittedManagedCreationRootInTx(db, binding) : undefined;
    // Receipt and Domain custody require this exact key, even when another signer was accepted.
    let boundMachineKeySigned: boolean | undefined;
    const verifyBoundMachineKey = () => boundMachineKeySigned ??=
        Boolean(machine?.installationPublicKey && verifySignature(machine.installationPublicKey));
    const controllerInstallationId = custody?.target.controller?.installationId;
    let signatureCurrent = custody
        ? controllerInstallationId !== undefined
            && verifySignature(decodeBase64(custody.installationPublicKey, 'base64url'), controllerInstallationId)
        : verifyBoundMachineKey();
    const boundMachineSigned = signatureCurrent;
    if (managedExecWake && !boundMachineSigned) return refuse('machine_signature');
    if (managedExecWakeContinuation && !await isAdmittedManagedExecWakeInTx(db, binding, managedExecWakeContinuation)) {
        return refuse('managed_control_purpose');
    }
    if (binding.requesterOperationRead && !boundMachineSigned) return refuse('machine_signature');
    if (managedPowerContinuation) {
        if (!boundMachineSigned) return refuse('machine_signature');
        if (!managedPowerContinuation.success
            || !await isAdmittedManagedPowerContinuationInTx(db, binding, managedPowerContinuation.data)) {
            return refuse('managed_control_purpose');
        }
    }
    if (acquireAdmissionRequest && !boundMachineSigned) {
        const admission = ManagedAdmissionInputV1Schema.safeParse(proof.body);
        if (admission.success && admission.data.preparedAttachment) return refuse('machine_signature');
    }
    // Target currentness and the captured source both sign the exact destination
    // tuple. Only the accepted continuation survives its publisher stopping.
    const managedGuestMetadata = proof.method.toUpperCase() === 'GET'
        && isManagedPowerOrDeleteActionIdV1(binding.actionId)
        && /^\/v1\/machines\/[^/]+$/u.test(proof.path.split('?')[0]);
    const nativeControllerPurpose = binding.actionId === 'machines.managed.credentials.install'
        && proof.path.split('?')[0].startsWith('/v1/machines/managed/controller/')
        || binding.managedAcquireDelegation === true && proof.method.toUpperCase() === 'POST'
            && proof.path.split('?')[0] === '/v1/machines/managed/controller/admit' && retainedCreationAdmission !== true;
    let currentSessionSignerVerified = false;
    // Guest key publication and delegated policy qualification belong to controller custody.
    if ((!signatureCurrent || binding.handoffPreflight) && !custodyTarget && !managedGuestMetadata && !nativeControllerPurpose && !reviewedMachineSetupChild) {
        const sourceKey = await readCurrentExternalActionSourceSigningPublicKey(binding);
        signatureCurrent = sourceKey !== null && verifySignature(sourceKey);
        currentSessionSignerVerified = signatureCurrent && !binding.handoffContinuation && !binding.handoffPreflight;
    }
    // The minted Setup root pairs each app operand with its target Machine.
    // Its admitted Plan receiver signs only reads of that paired operand.
    const setupReceiver = signatureCurrent || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
        ? undefined : await readSetupReceiverSigner(binding, verifySignature);
    if (setupReceiver) signatureCurrent = true;
    // Retirement closes new effects. The exact purchase this installation
    // already submitted still reports its native identity, so its row can
    // be cleaned up; the retained installation key must still sign it.
    const verifiesRootCustody = currentnessBody.success && effectActionId.data === binding.actionId
        && proof.path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(binding.actionId);
    if (
        !machine
        || (purpose?.kind !== 'issued-managed-acquire-native-fact' && classifyMachineAvailabilityState(machine) !== "available")
        || !machine.installationId
        || !machine.installationPublicKey
    ) {
        return refuse('machine_identity');
    }
    if (!signatureCurrent) return refuse('machine_signature');
    // A deployment receipt must be signed by the computer that carries it out, not by the asking Session's.
    if (nativeTransition && !verifyBoundMachineKey()) return refuse('machine_signature');
    if (custody?.requesterAccountRefusal) return refuseExternalActionExecutionRequest('custody_before_principal', proof, custody.requesterAccountRefusal);
    if (!binding.restrictedTarget && !binding.fullRequesterStart && verifiesRootCustody
        && binding.accountId !== binding.custodianAccountId) {
        const effectiveAccessClass = await inReadSnapshot(tx => resolveEffectiveMachineAccessClassInTx(tx,
            { machineId: binding.machineId, actorAccountId: binding.accountId }));
        const refusal = readRestrictedRequesterAccountRefusalV1({
            ...binding,
            restrictedTarget: readRestrictedTargetForAccountCustody(effectiveAccessClass, machine.accessClass),
        }, 'forwarded_context');
        if (refusal) return refuseExternalActionExecutionRequest('custody_before_principal', proof, refusal);
    }
    if (sessionRefreshTarget) {
        if (!boundMachineSigned) return refuse('machine_signature');
        if (!await hasCurrentOriginalSessionActionTargetInTx(db, binding, target)) return refuse('original_target');
    }

    // Accepted roots retain finite controller custody for every signed call.
    // A transition additionally binds the receipt identity and settlement purpose.
    const platformMaterial = effectActionId.data === binding.actionId ? readDeploymentPlatformMaterialHttpPurpose(proof) : null;
    const actionMaterialPurpose = effectActionId.data === binding.actionId ? readActionMaterialHttpPurpose(proof) : null;
    const actionMaterialAdmission = actionMaterialPurpose?.consumer.operationId === binding.requestId
        ? { ...actionMaterialPurpose, rootActionId: binding.actionId, machineId: binding.machineId,
            ...(proof.reviewedChild ? { admittedReviewedChildActionId: proof.reviewedChild.actionId } : {}) } : undefined;
    const actionBrokerPurpose = effectActionId.data === binding.actionId ? readActionBrokerHttpPurpose(proof) : null;
    const actionBrokerAdmission = binding.actionId !== DEPLOYMENT_RECEIPT_OBSERVE_ACTION_ID_V1
        && actionBrokerPurpose?.consumer.operationId === binding.requestId
        && actionBrokerPurpose.initiatorMachineId === binding.machineId
        ? { ...actionBrokerPurpose, rootActionId: binding.actionId, machineId: binding.machineId,
            ...(proof.reviewedChild ? { admittedReviewedChildActionId: proof.reviewedChild.actionId } : {}) } : undefined;
    const quotaBrokerRequest = binding.teamCredentialResourceId !== undefined && binding.actionId === 'connectedServices.quota.get' && effectActionId.data === binding.actionId
        && !proof.reviewedChild && proof.method.toUpperCase() === 'POST' && proof.path === PROVIDER_BROKER_OPEN_HTTP_PATH_V1
        ? ProviderBrokerQuotaOpenRequestV4Schema.safeParse(proof.body) : null;
    const quotaBrokerAdmission = quotaBrokerRequest?.success && bindsQuotaBrokerRequest(binding, quotaBrokerRequest.data, false)
        ? { resourceId: quotaBrokerRequest.data.resourceId, machineId: binding.machineId } : undefined;
    const stopMaterialRevision = binding.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1
        && binding.deploymentStopReceipt && platformMaterial?.slot.kind === 'connected_service_purpose'
        ? binding.deploymentStopReceipt.expectedReceiptRevision + 1 : undefined;
    const deploymentContinuation: DeploymentReceiptContinuation | undefined = platformMaterial
        && (stopMaterialRevision !== undefined
            || deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== undefined)
        ? { deploymentId: platformMaterial.consumer.deploymentId, environmentId: platformMaterial.consumer.environmentId,
            actionOperationId: platformMaterial.consumer.operationId, installationId: binding.installationId } : nativeTransition
        && (deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== undefined
            || binding.actionId === 'deployments.receipts.observe' || binding.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1) && verifyBoundMachineKey() ? {
        deploymentId: nativeTransition.deploymentId, actionOperationId: nativeTransition.actionOperationId,
        environmentId: nativeTransition.environmentId, installationId: binding.installationId,
        ...(childPurpose.rolloutRecoveryScope ? { recoveryContentArtifactId: childPurpose.rolloutRecoveryScope.contentArtifactId } : {}),
        ...((binding.actionId === 'deployments.receipts.observe' || binding.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1) && nativeTransition.kind === 'settle'
            ? { observedSettlementState: nativeTransition.state } : {}),
        // Unknown-outcome recovery records its private reason atomically. The
        // transition owner binds that update to the existing Artifact and versions.
        ...(nativeTransition.kind === 'settle'
            && ['failed', 'cancelled', 'outcome_unknown'].includes(nativeTransition.state)
            && (nativeTransition.contentUpdate !== undefined ? nativeTransition.state === 'outcome_unknown'
                : nativeTransition.contentArtifactId === undefined && nativeTransition.contentHeaderVersion === undefined
                    && nativeTransition.contentBodyVersion === undefined)
            && nativeTransition.expectedTargetLinkRevision === undefined && nativeTransition.teardownProof === undefined
            ? { interruptedSettlement: true as const } : {}),
    } : undefined;

    // This transport candidate only selects the active-job constraint. It is
    // never returned as custody before the preparation owner binds its operands.
    const declaredPreparationRead = childPurpose.deploymentReferenceRead === null
        ? readDeclaredDeploymentPreparationHttpRead(binding, effectActionId.data, proof,
            actionId => isAccountActionHttpOperation(actionId, proof)) : null;
    const observingRead = binding.actionId === DEPLOYMENT_RECEIPT_OBSERVE_ACTION_ID_V1
        && binding.environmentId !== undefined && binding.deploymentObservationReceiptId !== undefined
        && (effectActionId.data === binding.actionId
            || effectActionId.data === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
            || effectActionId.data === DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1)
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined
        ? isAccountActionHttpOperation('deployments.environments.get', proof)
            ? (() => {
                const read = DeploymentEnvironmentGetInputV1Schema.safeParse(proof.routeInput);
                return read.success && read.data.serverId === binding.serverIdentityId
                    && read.data.environmentId === binding.environmentId
                    ? { actionId: DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, environmentId: read.data.environmentId } as const : null;
            })()
            : isAccountActionHttpOperation('deployments.receipts.get', proof)
                ? (() => {
                    const read = DeploymentActionInputSchemasV1['deployments.receipts.get'].safeParse(proof.routeInput);
                    return read.success && read.data.serverId === binding.serverIdentityId
                        && read.data.environmentId === binding.environmentId
                        && read.data.deploymentId === binding.deploymentObservationReceiptId
                        ? { actionId: DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1, environmentId: read.data.environmentId,
                            deploymentId: read.data.deploymentId } as const : null;
                })()
                : null
        : null;
    const acceptedDeployment = (deploymentContinuation
        || observingRead !== null
        || deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) !== undefined)
        && verifyBoundMachineKey()
        && await readAcceptedDeploymentReceiptInTx(db, binding, deploymentContinuation, {
            // A declared read spends the job principal only while its job runs.
            ...(stopMaterialRevision !== undefined && platformMaterial?.slot.kind === 'connected_service_purpose'
                ? { revision: stopMaterialRevision, state: 'outcome_unknown', operation: 'deploy',
                    targetLink: { sourceKind: 'plugin', pluginId: platformMaterial.slot.purpose.consumer.pluginId } }
                : platformMaterial || actionBrokerAdmission ? { cancelRequestedAt: null, state: { in: deploymentInProgressStates() } }
                : declaredPreparationRead || domainPurpose?.kind === 'domain-content-read'
                    || childPurpose.deploymentWorkspaceRead || childPurpose.deploymentReferenceRead
                    || !deploymentContinuation && !observingRead && isDeclaredReadActionId(effectActionId.data)
                    ? { state: { in: deploymentInProgressStates() } } : {}),
            // Prove the original job is active without constraining a pinned
            // source read to the destination Environment or current receipt.
        });
    const acceptedPreparationRead = observingRead
        ?? (declaredPreparationRead
            ? await readDeploymentPreparationHttpReadPurpose(db, binding, declaredPreparationRead, acceptedDeployment || undefined) : null);
    const signedChildPurpose = { ...childPurpose, preparationRead: acceptedPreparationRead, requesterOperationRead,
        deploymentReadArtifactIds };
    if (isDeploymentMembershipActionIdV1(binding.actionId, binding.deploymentPreparationAdmission)
        && isDeploymentDomainMetadataReadActionIdV1(effectActionId.data)
        && !acceptedPreparationRead) return refuse('deployment_metadata_environment');
    if (platformMaterial && !acceptedDeployment) return refuse('deployment_child_http', 'platform_material_receipt');
    if (domainContinuation?.kind === 'secret-facts') {
        const input = domainContinuation.input;
        const materialization = domainContinuation.materialization;
        if (!verifyBoundMachineKey()) return refuse('machine_signature');
        const domainJob = await readAcceptedDeploymentDomainInTx(db, binding, {
            environmentId: input.environmentId, domainId: materialization.domainId,
            expectedDomainRevision: materialization.expectedDomainRevision,
            actionOperationId: materialization.actionOperationId, capture: materialization.capture,
        });
        if (!domainJob) return refuse('deployment_child_admission');
        const domainAdmission = await projectAcceptedDeploymentDomainSecretLaunchAdmissionInTx(db, domainJob,
            { machineId: binding.machineId, installationId: binding.installationId, publicKey: machine.installationPublicKey,
                xWingPublicKey: machine.installationXWingPublicKey });
        if (!domainAdmission) return refuse('deployment_child_admission');
        const routing = DeploymentChildRoutingV1Schema.safeParse({ v: 1, kind: 'domain', actionId: effectActionId.data,
            input: { serverId: binding.serverIdentityId, environmentId: input.environmentId, domainId: materialization.domainId },
            machineId: domainJob.capture.placement.machineId, installationId: domainJob.capture.placement.installationId,
            expectedDomainRevision: materialization.expectedDomainRevision, actionOperationId: materialization.actionOperationId,
            capture: materialization.capture });
        if (!routing.success) return refuse('deployment_child_routing');
        const principal = projectAcceptedDeploymentPrincipal(binding);
        return principal ? { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal, effectiveAuthority: principal.authority,
            deploymentDomainPurpose: domainContinuation,
            deploymentChildSigner: { machineId: binding.machineId, installationId: binding.installationId,
                custodianAccountId: binding.custodianAccountId },
            deploymentChildAdmission: { binding, routing: routing.data, domainJob, domainAdmission },
            ...(proof.reviewedChild ? { reviewedChildAdmission: proof.reviewedChild } : {}) } : refuse('principal');
    }
    if (domainContinuation) {
        if (!verifyBoundMachineKey()) return refuse('machine_signature');
        // Prepared content spends the accepted binding once, under the Domain CAS lock.
        // A transition continues the Domain owner's accepted native capture or provider custody.
        if (domainContinuation.kind === 'transition'
            && !await isAcceptedDeploymentDomainTransitionInTx(db, binding, domainContinuation.input)) return refuse('deployment_child_admission');
        const principal = projectAcceptedDeploymentPrincipal(binding);
        return principal ? { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal,
            effectiveAuthority: principal.authority, ...(domainPurpose ? { deploymentDomainPurpose: domainPurpose } : {}),
            ...(proof.reviewedChild ? { reviewedChildAdmission: proof.reviewedChild } : {}) } : refuse('principal');
    }

    // The reference owner already approved this exact Machine codec read
    // under the signed Environment child. All other annotations match the effect.
    const mismatchedReviewedChild = proof.reviewedChild && proof.reviewedChild.actionId !== effectActionId.data
        && !childPurpose.deploymentReferenceServices ? proof.reviewedChild : undefined;
    // A Session's collector relay is new work for its requester: it takes the ordinary Session admission
    // below (live source, current principal), never the captured finite-operation principal.
    const admittedFiniteOperation = currentSessionSignerVerified && readForeignSessionCollectorRelaySourceV1(binding)
        ? null : readAdmittedFiniteOperationPrincipal(binding, undefined, acceptedDeployment || undefined);
    if (acceptedDeployment) {
        if (mismatchedReviewedChild
            && actionMaterialAdmission?.admittedReviewedChildActionId !== mismatchedReviewedChild.actionId
            && actionBrokerAdmission?.admittedReviewedChildActionId !== mismatchedReviewedChild.actionId) {
            return refuse('reviewed_child');
        }
        const principal = admittedFiniteOperation;
        return principal ? { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal,
            effectiveAuthority: principal.authority,
            acceptedDeploymentReceipt: { environmentId: acceptedDeployment.environmentId,
                ...(acceptedPreparationRead ? { read: { ...acceptedPreparationRead, contentCustody: true,
                    ...(acceptedPreparationRead.actionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
                        && deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) === 'deploy'
                        ? { readinessFacts: true as const } : {}),
                    ...(acceptedPreparationRead.actionId === DEPLOYMENT_RECEIPT_LIST_ACTION_ID_V1
                        && acceptedPreparationRead.environmentId === acceptedDeployment.environmentId
                        && isDeploymentEnvironmentRemoval(acceptedDeployment) ? { liveReferences: true as const } : {}) } } : {}),
                ...(platformMaterial ? { platformMaterial } : {}) },
            ...(domainPurpose ? { deploymentDomainPurpose: domainPurpose } : {}),
            ...(targetRetentionPurpose ? { deploymentTargetRetentionAdmission: targetRetentionPurpose } : {}),
            ...(actionMaterialAdmission ? { actionMaterialAdmission } : {}),
            ...(actionBrokerAdmission ? { actionBrokerAdmission: { ...actionBrokerAdmission,
                acceptedDeployment: { deploymentId: acceptedDeployment.id, environmentId: acceptedDeployment.environmentId } } } : {}),
            ...(proof.reviewedChild ? { reviewedChildAdmission: proof.reviewedChild } : {}),
            ...(signedChildPurpose.rolloutRecoveryScope ? { rolloutRecoveryScope: signedChildPurpose.rolloutRecoveryScope } : {}) } : refuse('principal');
    }
    // A signed deployment continuation without its accepted receipt, as for platform material above.
    if (deploymentContinuation) return refuse('deployment_child_http', 'continuation_receipt');
    if (!purpose && !nativeTransition && !domainContinuation && !admittedFiniteOperation && !await hasCurrentExternalActionSessionSource(binding, retainedCreationAdmission)) return refuse('source_before_principal');

    // The installed generic issuer carries reviewed child consent on the original
    // credential. Create children consume the allocated Environment; retention
    // consumes its exact reviewed input before the managed owner's ordinary CAS.
    const deploymentPreparationSourceRead = await readDeploymentPreparationSourceHttpPurposeInTx(db, binding, effectActionId.data, proof);
    if (deploymentPreparationSourceRead === false) return refuse('deployment_preparation');
    const createPreparationAdmission: DeploymentCreateHttpPurpose | null = createPreparationEffect
        ? acceptedPreparationRead && isDeploymentDomainMetadataReadActionIdV1(acceptedPreparationRead.actionId)
            ? { rootActionId: 'deployments.environments.create', effectActionId: effectActionId.data }
            : await readDeploymentCreateHttpPurposeInTx(db, binding, effectActionId.data, proof, isReadOnlyArtifactHttpPurpose,
            (_nativeProof, readActionId) => readActionId ? isAccountActionHttpOperation(readActionId, proof)
                : isDeploymentNativeHttpPurpose({ binding, effectActionId: effectActionId.data }, proof)
                || signedChildPurpose.sibling.deploymentRead
                    && isAccountActionHttpOperation(effectActionId.data, proof)) : null;
    // Effect-family admission already decided this relationship. The signed
    // annotation identifies that admitted effect; it does not grant another one.
    if (mismatchedReviewedChild
        && actionMaterialAdmission?.admittedReviewedChildActionId !== mismatchedReviewedChild.actionId
        && actionBrokerAdmission?.admittedReviewedChildActionId !== mismatchedReviewedChild.actionId) {
        return refuse('reviewed_child');
    }
    if (createPreparationAdmission?.child && !proof.reviewedChild) return refuse('reviewed_child');
    if (createPreparationAdmission || deploymentPreparationSourceRead || targetRetentionPurpose) {
        const principal = projectAcceptedDeploymentPrincipal(binding);
        return principal ? { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal,
            effectiveAuthority: principal.authority,
            ...(createPreparationAdmission ? { createPreparationAdmission } : {}),
            ...(deploymentPreparationSourceRead ? { deploymentPreparationSourceRead }
                : createPreparationAdmission?.source ? { deploymentPreparationSourceRead: { source: createPreparationAdmission.source, canManage: false } } : {}),
            ...(targetRetentionPurpose ? { deploymentTargetRetentionAdmission: targetRetentionPurpose } : {}),
            ...(actionMaterialAdmission ? { actionMaterialAdmission } : {}),
            ...(actionBrokerAdmission ? { actionBrokerAdmission } : {}),
            ...(proof.reviewedChild ? { reviewedChildAdmission: proof.reviewedChild } : {}),
            ...(signedChildPurpose.rolloutRecoveryScope ? { rolloutRecoveryScope: signedChildPurpose.rolloutRecoveryScope } : {}) } : refuse('principal');
    }


    const reviewedAdmission = {
        ...(managedExecWake ? { managedExecWakeRequestId: managedExecWake.requestId } : {}),
        ...(domainPurpose ? { deploymentDomainPurpose: domainPurpose } : {}),
        ...(actionMaterialAdmission ? { actionMaterialAdmission } : {}),
        ...(actionBrokerAdmission ? { actionBrokerAdmission } : {}),
        ...(quotaBrokerAdmission ? { quotaBrokerAdmission } : {}),
        ...(proof.reviewedChild ? { reviewedChildAdmission: proof.reviewedChild } : {}),
        ...(signedChildPurpose.rolloutRecoveryScope ? { rolloutRecoveryScope: signedChildPurpose.rolloutRecoveryScope } : {}),
        ...(reviewedSetupRead ? { deploymentReviewedSetupRead: true as const } : {}),
    };

    // An admitted power intent can submit, and a submitted native effect can
    // report its result, using the installed controller's retained authority.
    if (purpose?.kind === 'admitted-managed-power-continuation'
        || purpose?.kind === 'issued-managed-acquire-native-fact' || purpose?.kind === 'issued-managed-intent-native-fact') {
        const principal = projectAcceptedDeploymentPrincipal(binding);
        return principal ? { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal,
            effectiveAuthority: principal.authority, ...reviewedAdmission }
            : refuse('principal');
    }

    // A step of an admitted finite native operation spends its signed admission;
    // the native operation owner stops it through the executor's local signal.
    if (admittedFiniteOperation && !machineNpmProfilePurpose) return { binding, signedChildPurpose, effectActionId: effectActionId.data,
        target, principal: admittedFiniteOperation, effectiveAuthority: admittedFiniteOperation.authority, ...reviewedAdmission,
        ...(isDeploymentDomainDnsActionIdV1(binding.actionId) && acceptedPreparationRead
            ? { acceptedDeploymentReceipt: { read: acceptedPreparationRead } } : {}) };

    const { restrictedMachineSessionRoute } = proof;
    const retainedRestrictedSession = boundMachineSigned && effectActionId.data === binding.actionId
        && restrictedMachineSessionRoute !== undefined && restrictedMachineSessionRoute !== 'birth'
        && restrictedMachineSessionRoute !== 'session_key';

    // One signed request admits each fact once. A change after this point applies
    // at the next request; the holder stops already-admitted work on its local signal.
    let apiTokenNotCurrent = false;
    const currentPrincipal = signedChildPurpose.workflowStep && boundMachineSigned && 'grant' in binding
        ? projectAcceptedDeploymentPrincipal(binding)
        : await verifyCurrentExternalActionPrincipalForPurpose(binding, purpose, deploymentContinuation, retainedCreationAdmission,
            { requesterSignInId, ...(retainedRestrictedSession ? { retainedRestrictedSession: true } : {}),
                ...(proof.approvedAskReplay ? { onApiTokenNotCurrent: () => { apiTokenNotCurrent = true; } } : {}) });
    const principal = currentPrincipal && projectVerifiedExternalActionBoundPrincipal(binding, currentPrincipal);
    if (!principal) return apiTokenNotCurrent
        ? refuseExternalActionExecutionRequest('principal', proof, {
            ok: false, errorCode: 'invalid_token', error: 'invalid_token', details: { reason: 'credential_not_current' },
        }, { rootActionId: binding.actionId, effectActionId: effectActionId.data })
        : refuse('principal');
    const machineNpmProfileAdmission = machineNpmProfilePurpose
        ? await resolveExternalActionExecutionMachineAdmissionInTx(db, { actorAccountId: binding.accountId,
            callerAuthority: principal.authority, sessionActionOrigin: binding.sessionActionOrigin,
            machineId: binding.machineId, actionId: binding.actionId, executionBinding: binding,
            nativePurpose: machineNpmProfilePurpose }) : undefined;
    if (!machineNpmProfileAdmission && !reviewedMachineSetupChild
        && !await hasCurrentExecutionMachineAdmission(binding, machine)) return refuse('machine_admission_after_principal');
    // A transition without accepted custody skipped the Session source check above.
    if (!purpose && nativeTransition && !await hasCurrentExternalActionSessionSource(binding, retainedCreationAdmission)) return refuse('source_after_principal');
    return { binding, signedChildPurpose, effectActionId: effectActionId.data, target, principal,
        // A step acts by itself, also in a Run the person started.
        effectiveAuthority: signedChildPurpose.workflowStep
            ? narrowCredentialAuthority(principal.authority, 'account_automation') : principal.authority,
        ...(requesterSignInId ? { requesterSignInId } : {}),
        ...(machineNpmProfileAdmission ? { machineNpmProfileAdmission } : {}),
        ...reviewedAdmission,
        ...(setupReceiver ? { setupReceiverMachineId: setupReceiver } : {}),
        ...(boundMachineSigned ? { boundMachineSigned: true as const } : {}),
        ...(currentSessionSignerVerified ? { currentSessionSignerVerified: true as const } : {}),
        ...(boundMachineSigned && binding.accountId === binding.custodianAccountId && machine.signInId
            ? { boundMachineSignInId: machine.signInId } : {}),
        ...((binding.restrictedTarget || machine.accessClass === 'restricted') && binding.actionId === 'session.spawn_new'
            && startsWithoutRequesterAccountKeyV1(binding) ? { restrictedMachineSpawn: true as const,
            ...(machine.accessClass === 'restricted' ? { restrictedMachineSpawnPhysical: true as const } : {}) } : {}) };
}

/** Only a current installation of a Machine named by the Setup app admission. */
async function readSetupReceiverSigner(binding: ExternalActionExecutionAuthorizationBindingV1,
    verifySignature: (publicKey: Uint8Array, installationId: string) => boolean): Promise<string | undefined> {
    const admission = binding.deploymentPreparationAdmission;
    if (deploymentPreparationOperationForActionV1(binding.actionId) !== 'setup' || admission?.operation !== 'setup') return undefined;
    const ids = [...new Set([...admission.deployments, ...(admission.catalogSources ?? [])]
        .map(selected => selected.machineId))].filter(id => id !== binding.machineId);
    if (ids.length === 0) return undefined;
    const receivers = await db.machine.findMany({ where: { id: { in: ids } }, select: {
        id: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true } });
    const receiver = receivers.find(candidate => candidate.installationId && candidate.installationPublicKey
        && classifyMachineAvailabilityState(candidate) === 'available'
        && verifySignature(candidate.installationPublicKey, candidate.installationId));
    if (!receiver) return undefined;
    // Mint admitted Manage for every selected receiver. This signed finite
    // preparation retains that admission and the receiver's current installation.
    return receiver.id;
}

/** Managed reference reads retain the admitted Home and requester custody. */
function isMachineDeploymentReferenceHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const { binding, effectActionId } = verified;
    if (effectActionId !== binding.actionId || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const url = new URL(proof.path, 'http://localhost');
    if (url.pathname !== '/v1/deployments/machine-references') return false;
    const selection = MachineDeploymentReferencesInputV1Schema.safeParse(Object.fromEntries(url.searchParams));
    if (!selection.success || selection.data.homeId !== binding.serverIdentityId) return false;
    if (isManagedReferenceCensusActionIdV1(binding.actionId)) {
        return isRequesterOwnMachineRequest(verified);
    }
    return MACHINE_REBOOT_ACTION_IDS.some(id => id === binding.actionId)
        && binding.target.kind === 'machine' && selection.data.machineId === binding.target.machineId;
}

/** The transcript reader prepares only its source detail and committed messages. */
function isSessionTranscriptSourceHttpRead(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
        || proof.sessionRouteTarget?.actionId !== 'session.transcript.get') return false;
    const sourcePath = encodeURIComponent(proof.sessionRouteTarget.sessionId);
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    // Query filters retain the transcript route's canonical parser and Session access.
    return url.pathname === `/v1/sessions/${sourcePath}/messages`
        || url.pathname === `/v2/sessions/${sourcePath}`
            && (url.search === '' || url.search === '?accessProjectionVersion=1');
}

/** Machines a reviewed Setup reads: the root Machine and the Setup targets its own review admitted
 * (Deployment preparation targets, a Backup's receiver). Derived from the root, never a purpose list. */
function readReviewedSetupMachineIds(binding: ExternalActionExecutionAuthorizationBindingV1): readonly string[] {
    const scope = binding.deploymentPreparationAdmission;
    const receiver = readBackupReceiverMachineIdV1(binding);
    return [binding.machineId, ...(scope?.operation === 'setup' ? scope.machineTargets ?? [] : []), ...(receiver ? [receiver] : [])];
}

/** A reviewed Setup spends its root at its original Home and admitted Machines. */
function readReviewedMachineSetupHttpPurpose(verified: Pick<VerifiedExternalActionExecutionRequest,
    'binding' | 'effectActionId' | 'target' | 'reviewedChildAdmission'>,
    proof: ExternalActionExecutionRequestProof): Readonly<{ machineId?: string }> | null {
    if (isMachineSetupCombinedRunHttpPurpose(verified, proof)) return {};
    // The reviewed Setup's admitted connector grants; the route keeps proof and target access.
    if (isMachineConnectorSecretGrantHttpPurpose(verified.binding, verified.effectActionId, proof)) return {};
    if (proof.method.toUpperCase() === 'GET' && proof.body === undefined) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return {};
        const machineId = readReviewedSetupMachineIds(verified.binding).find(machineId =>
            proof.path === `/v1/machines/${encodeURIComponent(machineId)}`);
        return machineId ? { machineId } : null;
    }
    if (proof.method.toUpperCase() !== 'POST') return null;
    const input = proof.path === '/v1/machines/setup/resolve' ? MachineSetupResolveInputV1Schema.safeParse(proof.body)
        : verified.effectActionId === MACHINE_SETUP_APPLY_ACTION_ID_V1
            && proof.path === '/v1/machines/setup/report' ? MachineSetupReportInputV1Schema.safeParse(proof.body) : null;
    return input?.success === true && input.data.homeId === verified.binding.serverIdentityId
        && 'machineId' in input.data && readReviewedSetupMachineIds(verified.binding).includes(input.data.machineId) ? {} : null;
}

/** Canonical Artifact detail/header reads retain the Artifact owner's per-record access checks. */
function isReadOnlyArtifactHttpPurpose(proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>): boolean {
    return isAccountEncryptionCurrentnessHttpRead(proof) || readArtifactBatchHttpPurpose(proof) !== null
        || readArtifactGetHttpPurpose(proof) !== null;
}

function readArtifactBatchHttpPurpose(proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>) {
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/artifacts/read') return null;
    const read = ArtifactReadBatchHttpInputV1Schema.safeParse(proof.body);
    return read.success && sameManagedInput(proof.body, read.data)
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, read.data)) ? read.data : null;
}

function readArtifactGetHttpPurpose(proof: Readonly<{ method: string; path: string; body?: unknown; routeInput?: unknown }>): string | null {
    const match = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
    if (!match || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return null;
    try {
        const artifactId = decodeURIComponent(match[1]);
        return getActionSpec('artifact.get').inputSchema.safeParse({ artifactId }).success
            && match[1] === encodeURIComponent(artifactId)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: artifactId })) ? artifactId : null;
    } catch { return null; }
}

/** One exact retained body revision, as artifact.get reads it for `revision.bodyVersion`. */
function isArtifactRevisionGetHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    const match = /^\/v1\/artifacts\/([^/?#]+)\/revisions\/([1-9][0-9]*)$/u.exec(proof.path);
    if (!match || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    try {
        const artifactId = decodeURIComponent(match[1]);
        const bodyVersion = Number(match[2]);
        return getActionSpec('artifact.get').inputSchema.safeParse({ artifactId, revision: { bodyVersion } }).success
            && match[1] === encodeURIComponent(artifactId)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: artifactId, bodyVersion }));
    } catch { return false; }
}

/** The artifact.get transport: current detail or header reads, or one exact retained body revision. */
function isArtifactGetHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    return isReadOnlyArtifactHttpPurpose(proof) || isArtifactRevisionGetHttpPurpose(proof);
}

/** The artifact.list transport: one header page (never bodies) or the selected-header batch. */
function isArtifactListHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (isAccountEncryptionCurrentnessHttpRead(proof) || isArtifactHeadersBatchHttpPurpose(proof)) return true;
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    // The Artifact inventory route validates the signed filters and lists for the requester.
    const url = new URL(proof.path, 'http://home.invalid');
    return url.pathname === '/v1/artifacts' && !url.searchParams.has('includeBody');
}

function isArtifactHeadersBatchHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/artifacts/read') return false;
    const read = ArtifactReadHeadersBatchInputV1Schema.safeParse(proof.body);
    return read.success && sameManagedInput(proof.body, read.data)
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, read.data));
}

/** The incumbent Artifact codec prepares only its admitted recipient keys. */
function isArtifactRecipientKeyPreparationHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    const match = /^\/v1\/artifacts\/([^/?#]+)\/access\/(recipients|key-envelopes)$/u.exec(proof.path);
    if (!match) return false;
    try {
        const artifactId = decodeURIComponent(match[1]);
        if (!artifactId || match[1] !== encodeURIComponent(artifactId)) return false;
        if (match[2] === 'recipients') return proof.method.toUpperCase() === 'GET' && proof.body === undefined
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: artifactId }));
        if (proof.method.toUpperCase() !== 'POST') return false;
        const commit = ArtifactRecipientKeyEnvelopeCommitInputV1Schema.safeParse(proof.body);
        return commit.success && commit.data.artifactId === artifactId && (proof.routeInput === undefined
            || sameManagedInput(proof.routeInput, { id: artifactId, ...commit.data }));
    } catch { return false; }
}

/** The grant executor opens the stored Artifact and prepares its recipient keys under the same signed effect. */
function isArtifactGrantPreparationHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    return isAccountEncryptionCurrentnessHttpRead(proof)
        || readArtifactGetHttpPurpose(proof) !== null || isArtifactRecipientKeyPreparationHttpPurpose(proof);
}

/** Match the exact grant effect and wire address. The Artifact service owns current requester access. */
function isArtifactGrantMutationHttpPurpose(actionId: typeof ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1 | typeof ARTIFACT_ACCESS_GRANTS_REMOVE_ACTION_ID_V1,
    proof: ExternalActionExecutionRequestProof): boolean {
    // The existing Artifact route names the URL parameter id and repeats it as artifactId in the body.
    const body = proof.body;
    if (body === null || typeof body !== 'object' || !('artifactId' in body)) return false;
    if (proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, { id: body.artifactId, ...body })) return false;
    try {
        return isAccountActionHttpOperation(actionId, { ...proof, routeInput: body });
    } catch { return false; }
}

/** Exact roster reads share the Artifact grant-list transport grammar. */
function isArtifactGrantsReadHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    const match = /^\/v1\/artifacts\/([^/?#]+)\/access\/grants$/u.exec(url.pathname);
    if (!match || url.hash !== '' || url.searchParams.size > 1
        || (url.searchParams.size === 1 && !url.searchParams.has('requestedAudience'))) return false;
    try {
        const artifactId = decodeURIComponent(match[1]);
        const audienceQuery = url.searchParams.get('requestedAudience');
        const input = { artifactId, ...(audienceQuery === null ? {} : { requestedAudience: JSON.parse(audienceQuery) }) };
        const parsed = getActionSpec('artifact.access.grants.list').inputSchema.safeParse(input);
        return parsed.success
            && match[1] === encodeURIComponent(artifactId)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: artifactId,
                ...(parsed.data.requestedAudience === undefined ? {} : { requestedAudience: parsed.data.requestedAudience }) }));
    } catch { return false; }
}

/** Owner-filtered anonymous-publication roster used by the existing exposure reader. */
function isArtifactPublicShareListHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.pathname !== '/v1/public-shares') return false;
    const artifactId = url.searchParams.get('subjectId');
    return url.hash === '' && url.searchParams.size === 2
        && url.searchParams.get('subjectKind') === 'artifact'
        && url.searchParams.getAll('subjectId').length === 1
        && getActionSpec('artifact.access.grants.list').inputSchema.safeParse({ artifactId }).success
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { subjectKind: 'artifact', subjectId: artifactId }));
}

async function isStoredBotTemplateArtifact(artifactId: string): Promise<boolean> {
    const artifact = await db.artifact.findUnique({ where: { id: artifactId }, select: { kind: true } });
    return artifact !== null && decodeArtifactKindV1(artifact.kind).kindHint === 'bot_template.v1';
}

/** A Crew root names Crews only. The Artifact routes still answer for an unknown id and for whose Crew it is. */
async function namesOnlyStoredCrews(artifactIds: readonly string[]): Promise<boolean> {
    const stored = await db.artifact.findMany({ where: { id: { in: [...artifactIds] } }, select: { kind: true } });
    return stored.every(artifact => decodeArtifactKindV1(artifact.kind).kindHint === CREW_ARTIFACT_KIND_V1);
}

/** The Artifact calls a Crew Action's spec declares, each on its own transport and on Crews alone. */
async function readCrewHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): Promise<boolean | null> {
    if (!isCrewActionIdV1(verified.binding.actionId) || !verified.signedChildPurpose.sibling.declaredEffect) return null;
    if (!verified.boundMachineSigned) return false;
    if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const isCrewKind = (kind: unknown) => decodeArtifactKindV1(kind).kindHint === CREW_ARTIFACT_KIND_V1;
    const url = new URL(proof.path, 'http://home.invalid');
    const [, encodedId, leaf = ''] = /^\/v1\/artifacts\/([^/]+)(\/.*)?$/u.exec(url.pathname) ?? [];
    const namesStoredCrew = async () => {
        try { return encodedId !== undefined && await namesOnlyStoredCrews([decodeURIComponent(encodedId)]); }
        catch (error) { if (error instanceof URIError) return false; throw error; }
    };
    switch (verified.effectActionId) {
        case 'artifact.list': {
            // Delete reads the header of the Crew it removes; List reads the Crew page.
            if (verified.binding.actionId === CREW_DELETE_ACTION_ID_V1) {
                const headers = isArtifactHeadersBatchHttpPurpose(proof) ? ArtifactReadHeadersBatchInputV1Schema.parse(proof.body) : null;
                return headers !== null && await namesOnlyStoredCrews(headers.artifactIds);
            }
            const kinds = url.searchParams.getAll('kinds');
            return proof.method.toUpperCase() === 'GET' && isArtifactListHttpPurpose(proof)
                && kinds.length === 1 && kinds[0] === JSON.stringify([CREW_ARTIFACT_KIND_V1]);
        }
        case 'artifact.get':
            return (readArtifactGetHttpPurpose(proof) !== null || isArtifactRecipientKeyPreparationHttpPurpose(proof)) && await namesStoredCrew();
        case 'artifact.create': {
            if (!isOrdinaryArtifactCreateHttpPurpose(proof)) return false;
            if (proof.method.toUpperCase() === 'GET') return true;
            // The caller chooses the id, and a create on a stored id answers as a retry with that Artifact's revision.
            const create = ArtifactJsonCreateHttpInputV1Schema.parse(proof.body);
            return isCrewKind(create.kind) && await namesOnlyStoredCrews([create.id]);
        }
        case 'artifact.update': {
            if (isArtifactRecipientKeyPreparationHttpPurpose(proof)) return await namesStoredCrew();
            // An update without a kind can clear the stored one.
            return isArtifactJsonUpdateHttpPurpose(proof, true)
                && isCrewKind(ArtifactJsonUpdateHttpInputV1Schema.parse(proof.body).kind) && await namesStoredCrew();
        }
        case 'artifact.delete':
            return proof.method.toUpperCase() === 'DELETE' && proof.body === undefined && url.search === ''
                && /^\/revision\/[0-9]+\/[0-9]+$/u.test(leaf) && await namesStoredCrew();
        default: return false;
    }
}

/** The text Artifact writer signs its revision CAS and resulting recipient-envelope commit. */
function isArtifactJsonUpdateHttpPurpose(proof: ExternalActionExecutionRequestProof, ordinaryContentOnly = false): boolean {
    if (proof.method.toUpperCase() !== 'POST') return false;
    if (isArtifactRecipientKeyPreparationHttpPurpose(proof)) return true;
    const match = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
    if (!match) return false;
    try {
        const artifactId = decodeURIComponent(match[1]);
        if (!artifactId || match[1] !== encodeURIComponent(artifactId)) return false;
        const update = ArtifactJsonUpdateHttpInputV1Schema.safeParse(proof.body);
        return update.success && (!ordinaryContentOnly || update.data.reviewMetadata === undefined
            && update.data.approvalState === undefined && update.data.approvalSessionId === undefined
            && update.data.transcriptVisualPublication === undefined) && (proof.routeInput === undefined
            || sameManagedInput(proof.routeInput, { id: artifactId, ...update.data }));
    } catch { return false; }
}

/** A share or placement saves the header of an item that doesn't name itself yet, and nothing else of it. */
function isArtifactNameSaveHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (!isArtifactJsonUpdateHttpPurpose(proof, true)) return false;
    const update = ArtifactJsonUpdateHttpInputV1Schema.safeParse(proof.body);
    return update.success && update.data.header !== undefined && update.data.body === undefined && update.data.expectedMetadataRevision !== undefined;
}

/** Template transport phases retain their exact root and execution Machine. */
async function readBotTemplateHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean | null> {
    const root = verified.binding.actionId;
    if (!isBotTemplateRestrictedPatHttpPurposeRootActionIdV1(root)) return null;
    const method = proof.method.toUpperCase();
    // Native Account requester HTTP signs this same preparation read; it does
    // not substitute the installed Account bearer used by other local callers.
    if ((root === 'template.instantiate' || root === 'template.updates.apply')
        && verified.effectActionId === root && !proof.reviewedChild
        && isExactExecutionMachineLookup(verified.binding.machineId, proof)) {
        return proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: verified.binding.machineId });
    }
    const restrictedPat = !('authentication' in verified.binding)
        && isApiTokenGrantRestrictedV1(verified.binding.grant);
    if (!restrictedPat) return null;
    if (verified.signedChildPurpose.sibling.projectSessionDefaults)
        return isProjectSessionDefaultsHttpPurpose(verified, proof);
    if (verified.effectActionId !== root || proof.reviewedChild) return false;
    if (root === 'template.instantiate' && method === 'POST' && proof.path === '/v1/sessions') {
        const birth = SessionCreateRequestSchema.safeParse(proof.body);
        return birth.success && !('creationAuthorizationProof' in birth.data)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, birth.data));
    }
    if (root === 'template.instantiate' && method === 'POST' && proof.path === '/v2/sessions/lookup-by-tags') {
        const lookup = SessionLookupByTagsRequestV2Schema.safeParse(proof.body);
        return lookup.success && lookup.data.tags.length === 1
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, lookup.data));
    }
    if (root === 'template.instantiate' && method === 'GET' && proof.body === undefined
        && proof.path.startsWith('/v2/session-organization?')) {
        try {
            const url = new URL(proof.path, 'https://home.invalid');
            const sessionId = url.searchParams.get('assignmentSessionIds');
            if (!sessionId || sessionId.includes(',')) return false;
            const request = buildSessionOrganizationAssignmentSnapshotHttpRequestV1([sessionId]);
            return proof.path === request.path && (proof.routeInput === undefined
                || sameManagedInput(proof.routeInput, request.query));
        } catch { return false; }
    }
    if (root === 'template.instantiate') {
        const accessKeyPath = /^\/v1\/access-keys\/([^/?#]+)\/([^/?#]+)$/u.exec(proof.path);
        if (accessKeyPath) {
            try {
                const sessionId = decodeURIComponent(accessKeyPath[1]);
                const machineId = decodeURIComponent(accessKeyPath[2]);
                if (!sessionId || machineId !== verified.binding.machineId
                    || proof.path !== `/v1/access-keys/${encodeURIComponent(sessionId)}/${encodeURIComponent(machineId)}`) return false;
                if (method === 'GET' && proof.body === undefined) return proof.routeInput === undefined
                    || sameManagedInput(proof.routeInput, { sessionId, machineId });
                const key = method === 'POST' ? SessionMachineAccessKeyCreateBodySchema.safeParse(proof.body) : null;
                return !!key?.success && (proof.routeInput === undefined
                    || sameManagedInput(proof.routeInput, { sessionId, machineId, ...key.data }));
            } catch { return false; }
        }
        const onboardingPath = /^\/v2\/sessions\/([^/?#]+)\/pending\/template-onboarding$/u.exec(proof.path);
        if (onboardingPath) {
            try {
                const sessionId = decodeURIComponent(onboardingPath[1]);
                const onboarding = method === 'POST' ? SessionPendingTemplateOnboardingRequestV1Schema.safeParse(proof.body) : null;
                if (!onboarding?.success || onboardingPath[1] !== encodeURIComponent(sessionId)) return false;
                const session = await db.session.findUnique({ where: { id: sessionId }, select: { accountId: true, tag: true } });
                return session?.accountId === verified.binding.accountId
                    && onboarding.data.request.sessionId === sessionId
                    && onboarding.data.request.targetMachineId === verified.binding.machineId
                    && onboarding.data.request.localId === buildSessionSpawnInitialInputLocalIdV1({ sessionCreationTag: session.tag })
                    && onboarding.data.request.requestedAction.kind === 'send_now'
                    && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { sessionId, ...onboarding.data }));
            } catch { return false; }
        }
    }
    if (method === 'GET' && proof.path === '/v1/account/encryption' && proof.body === undefined) {
        return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
    }
    const recipientRoot = root === 'template.instantiate' || root === 'template.updates.apply';
    if (recipientRoot) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        if (method === 'GET' && proof.body === undefined) {
            if (proof.path === '/v2/account/settings' || proof.path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1
                || proof.path === PROMPT_LIBRARY_ROWS_ROUTE_V1) {
                return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
            }
            const prefix = `${PROMPT_LIBRARY_ROWS_ROUTE_V1}/`;
            const key = proof.path.slice(prefix.length);
            if (proof.path.startsWith(prefix) && PromptLibraryCatalogKeyV1Schema.safeParse(key).success) {
                return proof.routeInput === undefined || sameManagedInput(proof.routeInput, { key });
            }
        }
        if (method === 'POST' && proof.path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1) {
            const mutation = McpServerCatalogRowMutationV1Schema.safeParse(proof.body);
            return mutation.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, mutation.data));
        }
        if (isReadOnlyArtifactHttpPurpose(proof) || isArtifactRecipientKeyPreparationHttpPurpose(proof)) return true;
        if (method === 'POST' && proof.path === '/v1/artifacts') {
            const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
            return create.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, create.data));
        }
        if (isArtifactJsonUpdateHttpPurpose(proof)) return true;
    }
    if (root !== 'template.updates.skip' && root !== 'template.follow.stop'
        && (isReadOnlyArtifactHttpPurpose(proof) || isArtifactGrantsReadHttpPurpose(proof)
        || root === 'template.instantiate' && isArtifactPublicShareListHttpPurpose(proof)
        || isArtifactRecipientKeyPreparationHttpPurpose(proof))) return true;
    if ((root === 'template.instantiate' || root === 'template.updates.apply')
        && method === 'POST' && proof.path === '/v1/machines/read-batch') {
        const batch = MachineReadBatchRequestV1Schema.safeParse(proof.body);
        return batch.success && batch.data.machineIds.every(id => id === verified.binding.machineId)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, batch.data));
    }
    if ((root === 'template.instantiate' || root === 'template.updates.apply')
        && method === 'PUT') {
        const reportPath = /^\/v1\/artifacts\/([^/?#]+)\/access\/accepted-version$/u.exec(proof.path);
        if (reportPath) {
            try {
                const artifactId = decodeURIComponent(reportPath[1]);
                const report = ArtifactTemplateAcceptedVersionInputV1Schema.safeParse(proof.body);
                return artifactId.length > 0 && reportPath[1] === encodeURIComponent(artifactId)
                    && report.success && report.data.artifactId === artifactId
                    && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id: artifactId, ...report.data }));
            } catch { return false; }
        }
    }
    if (method === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated') {
        return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
    }
    if (root === 'template.preview' || root === 'template.export_file') return false;
    if (root !== 'template.updates.diff' && root !== 'template.updates.skip' && root !== 'template.follow.stop'
        && method === 'POST' && proof.path === '/v1/artifacts') {
        const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
        return create.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, create.data));
    }
    if ((root === 'template.draft' || root === 'template.release') && isArtifactJsonUpdateHttpPurpose(proof)) return true;
    if (root === 'template.release' && isArtifactSignedInLinkCreateHttpPurpose(proof)) {
        const link = ArtifactSignedInLinkCreateRequestV1Schema.safeParse(proof.body);
        return link.success && await isStoredBotTemplateArtifact(link.data.artifactId);
    }
    if (root === 'template.updates.apply' && method === 'DELETE') {
        const match = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
        if (match && proof.body === undefined) {
            try {
                const id = decodeURIComponent(match[1]);
                return id.length > 0 && match[1] === encodeURIComponent(id)
                    && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id }));
            } catch { return false; }
        }
    }
    if (root === 'template.release') {
        if (!isArtifactGrantMutationHttpPurpose(ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1, proof)) return false;
        try {
            const grant = ArtifactAccessGrantSetInputV1Schema.parse(proof.body);
            return grant.accessLevel === 'view' && await isStoredBotTemplateArtifact(grant.artifactId);
        } catch { return false; }
    }
    // Draft's source pointer and the recipient's private instance use the incumbent metadata tuple CAS.
    // Session routes retain owner access, mode admission and revision fencing.
    if (method === 'POST' && proof.path === '/v2/sessions/read-batch') {
        const batch = readSessionSnapshotBatchHttpDemand(proof);
        return batch !== null && batch.underSessionId === undefined;
    }
    if (!proof.sessionRouteTarget) return false;
    if (isExactSessionDetailHttpRead(proof, proof.sessionRouteTarget.sessionId)) return true;
    const path = `/v2/sessions/${encodeURIComponent(proof.sessionRouteTarget.sessionId)}`;
    if (root === 'template.updates.diff' || method !== 'PATCH' || proof.path !== path) return false;
    const patch = SessionMetadataTuplePatchV1Schema.safeParse(proof.body);
    return patch.success && (patch.data.mode === 'owner' || patch.data.mode === 'owner_migration');
}

/** Which of the named Sessions its own Session leads: any Action may ask before it acts. The route answers for nothing else. */
function isOwnSubtreeObservationHttpRead(verified: VerifiedSignedChildRequest, snapshotBatch: SessionReadBatchRequestV1 | null): boolean {
    const caller = verified.binding.sessionActionOrigin?.caller;
    return caller?.kind === 'session' && snapshotBatch?.underSessionId === caller.sessionId
        && verified.effectActionId === verified.binding.actionId;
}

/** Lifecycle preparation names its subtree. The listing route authorizes the requester and root. */
function readInstalledLifecycleObservationHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof, snapshotBatch: SessionReadBatchRequestV1 | null): boolean | null {
    const origin = verified.binding.sessionActionOrigin;
    const actionId = verified.binding.actionId;
    if (!origin || !isLedSubtreeSessionLifecycleActionId(actionId) && actionId !== 'session.open'
        || !snapshotBatch && proof.path !== '/v2/sessions/query') return null;
    if (verified.effectActionId !== actionId
            && !verified.signedChildPurpose.sibling.archiveStop
        || proof.method.toUpperCase() !== 'POST') return false;
    const query = proof.path === '/v2/sessions/query' ? SessionListQueryV1Schema.safeParse(proof.body) : null;
    const underSessionId = snapshotBatch?.underSessionId ?? (query?.success ? query.data.underSessionId : undefined);
    if (!underSessionId) return false;
    return actionId !== 'session.open' || underSessionId === origin.caller.sessionId;
}

/** Stop retires its control projection through the canonical owner tuple writer. */
function isSessionOwnerMetadataHttpPatch(proof: ExternalActionExecutionRequestProof, sessionId: string): boolean {
    if (proof.method.toUpperCase() !== 'PATCH' || proof.path !== `/v2/sessions/${encodeURIComponent(sessionId)}`) return false;
    const patch = SessionMetadataTuplePatchV1Schema.safeParse(proof.body);
    return patch.success && patch.data.mode === 'owner';
}

/**
 * A Session-target Stop phase (a Stop root, or the admitted Stop sibling of Archive,
 * Delete or Section Archive) retires its exact Session's control projection through the
 * owner tuple writer. Archive's sibling also reads that Session; the route owns access.
 */
function isSessionStopRetirementHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const { sibling } = verified.signedChildPurpose;
    if (verified.effectActionId !== 'session.stop' || verified.target.kind !== 'session'
        || !isSessionStopPhaseRootV1(verified.binding.actionId)) return false;
    const path = `/v2/sessions/${encodeURIComponent(verified.target.sessionId)}`;
    return isSessionOwnerMetadataHttpPatch(proof, verified.target.sessionId) || sibling.archiveStop
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined
        && (proof.path === path || proof.path === `${path}?accessProjectionVersion=1`);
}

/** Binds installed lifecycle HTTP to its native operand route and requester. */
async function isInstalledSessionLifecycleHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const actionId = verified.effectActionId;
    if (!isLedSubtreeSessionLifecycleActionId(actionId) && actionId !== 'session.open' && actionId !== 'session.delete'
        || actionId !== verified.binding.actionId && !verified.signedChildPurpose.sibling.archiveStop
        || !proof.sessionRouteTarget
        || verified.binding.target.kind !== 'machine' || verified.target.kind !== 'machine') return false;
    const sessionId = proof.sessionRouteTarget.sessionId;
    const path = `/v2/sessions/${encodeURIComponent(sessionId)}`;
    const reads = proof.method.toUpperCase() === 'GET' && proof.body === undefined
        && (proof.path === path || proof.path === `${path}?accessProjectionVersion=1`);
    const origin = verified.binding.sessionActionOrigin;
    if (actionId === 'session.delete') {
        // Native deletion resolves its owned Session before Stop and directory cleanup.
        // Absence reaches the existing idempotent Delete recovery; foreign content and tuple writes stay closed.
        if (!reads) return false;
        const session = await db.session.findUnique({ where: { id: sessionId }, select: { accountId: true } });
        return session === null || session.accountId === verified.binding.accountId;
    }
    if (actionId === 'session.open' || actionId === 'session.stop') {
        if (!reads && !isSessionOwnerMetadataHttpPatch(proof, sessionId)) return false;
        const session = await db.session.findUnique({ where: { id: sessionId }, select: { accountId: true } });
        if (session?.accountId !== verified.binding.accountId) return false;
        if (!origin) return verified.effectiveAuthority === 'present_user';
        if (actionId === 'session.open') return sessionId === origin.caller.sessionId;
    } else {
        const op = actionId === 'session.archive' ? 'archive' : 'unarchive';
        const mutation = proof.method.toUpperCase() === 'POST' && proof.path === `${path}/${op}`
            && proof.body !== null && typeof proof.body === 'object' && !Array.isArray(proof.body)
            && Object.keys(proof.body).length === 0;
        if (!reads && !mutation) return false;
    }
    return origin !== undefined;
}

/** Post-commit preparation signs its operand read; the Session route retains access admission. */
function isSessionSourceKeyTransportHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!['session.spawn_new', 'session.manager.set'].includes(verified.binding.actionId)
        || verified.effectActionId !== verified.binding.actionId
        || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    // Operands may be encrypted and may name two Sessions on different Machines.
    // As with transition ancestry reads, the installed owner signs the exact
    // selected path under the original root; it cannot mint a new Session root.
    if (!proof.sessionRouteTarget) return false;
    if (verified.target.kind === 'session' && proof.sessionRouteTarget.sessionId !== verified.target.sessionId) return false;
    return isExactSessionDetailHttpRead(proof, proof.sessionRouteTarget.sessionId);
}

function bindsQuotaBrokerRequest(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    request: ProviderBrokerQuotaOpenRequestV4,
    allowPersonalUsageShares: boolean,
): boolean {
    return (allowPersonalUsageShares || request.resourceId === binding.teamCredentialResourceId)
        && request.initiatorMachineId === binding.machineId
        && request.consumer.sessionId === binding.sessionActionOrigin?.caller.sessionId;
}

/** Quota reads consume the canonical request schemas for their admitted purpose. */
function isQuotaReadHttpPurpose(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    proof: ExternalActionExecutionRequestProof,
    allowPersonalUsageShares = false,
): boolean {
    const url = new URL(proof.path, 'http://home.invalid');
    const method = proof.method.toUpperCase();
    if (method === 'POST') {
        if (proof.path === PROVIDER_ACCOUNT_USAGE_DAY_SUMMARY_BATCH_PATH) {
            const batch = ProviderAccountUsageDaySummaryBatchReadV1Schema.safeParse(proof.body);
            return batch.success && !proof.reviewedChild && batch.data.queries.every(query => {
                if ('teamQuota' in query) return bindsQuotaBrokerRequest(binding, query.teamQuota, allowPersonalUsageShares);
                if (binding.teamCredentialResourceId !== undefined) return false;
                if ('teamQuotaForSession' in query) {
                    const origin = binding.sessionActionOrigin;
                    return allowPersonalUsageShares && 'authentication' in binding
                        && query.teamQuotaForSession.initiatorMachineId === binding.machineId
                        && (!origin || query.teamQuotaForSession.sessionId === origin.caller.sessionId);
                }
                // Personal scalar reads still admit current head and historical coverage.
                // Page projections and maintenance stay private.
                return 'quota' in query || !query.projection && !Object.hasOwn(query, 'maintenance');
            });
        }
        if (url.search !== '') return false;
        if (url.pathname === PENDING_RESET_STARTS_READ_BATCH_PATH) return PendingResetStartsReadBatchInputV1Schema.safeParse(proof.body).success;
        return url.pathname === '/v2/pending/reset-starts/read' && PendingResetStartsReadInputV1Schema.safeParse(proof.body).success;
    }
    if (method !== 'GET' || proof.body !== undefined) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (['/v1/account/encryption', '/v2/account/settings'].includes(url.pathname)) {
        return url.search === '';
    }
    const field = url.pathname === '/v4/connect/qualified/provider-account-usage/sources/resolve' ? 'source'
        : url.pathname === '/v4/connect/qualified/provider-account-usage/record' ? 'recordId'
        : url.pathname === '/v4/connect/qualified/provider-account-usage/history'
            || url.pathname === '/v4/connect/qualified/provider-account-usage/day-summaries' ? 'query' : null;
    if (!field || Array.from(url.searchParams.keys()).length !== 1 || !url.searchParams.has(field)) return false;
    try {
        const value = url.searchParams.get(field);
        if (field === 'recordId') return ProviderAccountUsageRecordIdSchema.safeParse(value).success;
        if (field === 'source') parseQualifiedConnectedAccountV4StructuredQueryValue(QualifiedConnectedServiceUsageSourceV4Schema, value);
        else if (url.pathname === '/v4/connect/qualified/provider-account-usage/day-summaries') {
            parseQualifiedConnectedAccountV4StructuredQueryValue(ProviderAccountUsageDaySummaryReadV1Schema, value);
        } else parseQualifiedConnectedAccountV4StructuredQueryValue(QualifiedProviderAccountUsageHistoryRequestV4Schema, value);
        return true;
    } catch {
        return false;
    }
}

/** Personal review Actions use the existing Account currentness and KV owners. */
function isScmReviewedMarksHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.search !== '' || url.hash !== '') return false;
    const isReviewedKey = (key: string): boolean => {
        if (!key.startsWith(SCM_REVIEWED_MARKS_KV_PREFIX)) return false;
        try {
            return buildScmReviewedMarksKey(decodeURIComponent(key.slice(SCM_REVIEWED_MARKS_KV_PREFIX.length))) === key;
        } catch { return false; }
    };
    const method = proof.method.toUpperCase();
    if (method === 'POST' && url.pathname === '/v1/kv') {
        const request = (<T extends z.ZodMiniObject>(schema: T) => z.core.clone(schema, { ...schema._zod.def, catchall: z.never() }) as z.ZodMiniObject<T['shape'], z.core.$strict>)(KvMutationRequestSchema).safeParse(proof.body);
        return request.success && request.data.mutations.every(mutation => isReviewedKey(mutation.key));
    }
    if (method !== 'GET' || proof.body !== undefined) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const prefix = '/v1/kv/';
    if (!url.pathname.startsWith(prefix)) return false;
    try {
        const key = decodeURIComponent(url.pathname.slice(prefix.length));
        return url.pathname === prefix + encodeURIComponent(key) && isReviewedKey(key);
    } catch { return false; }
}

/** The original requester spends this root on its own private Sources disposition record. */
function isUsageSourceDismissalsHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const { binding } = verified;
    if (verified.effectActionId !== binding.actionId || binding.accountId !== binding.custodianAccountId) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const dismiss = binding.actionId === USAGE_SOURCE_DISMISS_ACTION_ID;
    if (dismiss && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
        && isExactExecutionMachineLookup(binding.machineId, proof)) return true;
    const method = proof.method.toUpperCase();
    if (dismiss && method === 'POST' && proof.path === '/v1/kv') {
        const mutation = KvMutationRequestSchema.safeParse(proof.body);
        return mutation.success && mutation.data.mutations.length === 1
            && mutation.data.mutations[0]?.value !== null
            && isUsageSourceDismissalsKvKey(mutation.data.mutations[0]!.key);
    }
    const prefix = '/v1/kv/';
    if (method !== 'GET' || proof.body !== undefined || !proof.path.startsWith(prefix)) return false;
    try {
        const key = decodeURIComponent(proof.path.slice(prefix.length));
        if (proof.path !== prefix + encodeURIComponent(key)) return false;
        // Dismiss runs on the Session host. Its input can select a different
        // Machine's row in the same requester's Account.
        return dismiss ? isUsageSourceDismissalsKvKey(key)
            : binding.target.kind === 'machine' && key === buildUsageSourceDismissalsKvKey(binding.target.machineId);
    } catch {
        return false;
    }
}

/** Native resource observers read only their retained Account-mode projection. */
function isMachineOutcomeSummaryHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    if (url.pathname === '/v1/kv') {
        const keys = [...url.searchParams.keys()];
        return new Set(keys).size === keys.length
            && keys.every(key => key === 'prefix' || key === 'limit' || key === 'afterKey')
            && url.searchParams.get('prefix') === MACHINE_OUTCOME_SUMMARY_PREFIX;
    }
    if (url.search !== '' || !url.pathname.startsWith('/v1/kv/')) return false;
    try {
        const key = decodeURIComponent(url.pathname.slice('/v1/kv/'.length));
        return url.pathname === '/v1/kv/' + encodeURIComponent(key)
            && key.startsWith(MACHINE_OUTCOME_SUMMARY_PREFIX)
            && key.length > MACHINE_OUTCOME_SUMMARY_PREFIX.length;
    } catch { return false; }
}

function isSelectedProjectSourceReadHttpPurpose(homeId: string, proof: ExternalActionExecutionRequestProof, expectedSourceId?: string): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    const match = /^\/v1\/projects\/sources\/([^/]+)$/u.exec(url.pathname);
    if (!match || url.hash !== '' || url.searchParams.size !== 1) return false;
    try {
        const sourceId = decodeURIComponent(match[1]);
        return (expectedSourceId === undefined || sourceId === expectedSourceId)
            && match[1] === encodeURIComponent(sourceId) && ProjectSourcesReadInputV1Schema.safeParse({
            serverId: url.searchParams.get('serverId'), sourceId }).success
            && url.searchParams.get('serverId') === homeId;
    } catch { return false; }
}

/** One signed Setup root can read its selected Source and that Source's reviewed Setup. */
function isSourceSetupRequirementsHttpPurpose(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: ExternalActionExecutionRequestProof): boolean {
    const scope = binding.projectSourceSetupRead;
    if (binding.actionId !== PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1 || !scope) return false;
    if (effectActionId === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        return isSelectedProjectSourceReadHttpPurpose(scope.serverId, proof, scope.sourceId);
    }
    if (effectActionId !== ARTIFACT_GET_ACTION_ID_V1) return false;
    const child = proof.reviewedChild;
    if (child?.actionId !== effectActionId || child.role !== PROJECT_SOURCE_READ_PUBLISHED_SETUP_ROLE_V1) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '' || url.searchParams.size !== 1 || url.searchParams.get('projectSourceId') !== scope.sourceId) return false;
    const artifactId = readArtifactGetHttpPurpose({ ...proof, path: url.pathname, routeInput: undefined });
    return artifactId !== null && (proof.routeInput === undefined
        || sameManagedInput(proof.routeInput, { id: artifactId, projectSourceId: scope.sourceId }))
        && child.inputDigest === computeActionInputApprovalDigestV1(effectActionId, { artifactId, projectSourceId: scope.sourceId });
}

/** Source publication reuses the Artifact codec's scoped reads and envelope writer, never grants. */
function isProjectSourceSetupPreparationHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    if (proof.method.toUpperCase() === 'POST' && url.search === '') {
        return proof.body !== null && typeof proof.body === 'object'
            && 'projectSourceId' in proof.body && typeof proof.body.projectSourceId === 'string'
            && proof.body.projectSourceId.length > 0 && isArtifactRecipientKeyPreparationHttpPurpose(proof);
    }
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const query = Object.fromEntries(url.searchParams);
    if (Object.keys(query).length !== url.searchParams.size || !query.projectSourceId
        || Object.keys(query).some(key => key !== 'projectSourceId' && key !== 'projectSourcePatch')) return false;
    const census = url.pathname.endsWith('/access/recipients');
    if (query.projectSourcePatch !== undefined) {
        if (!census) return false;
        try { if (!ProjectSourcePublicationPatchV1Schema.safeParse(JSON.parse(query.projectSourcePatch)).success) return false; }
        catch { return false; }
    }
    const match = /^\/v1\/artifacts\/([^/?#]+)(?:\/access\/recipients)?$/u.exec(url.pathname);
    if (!match) return false;
    let artifactId: string;
    try { artifactId = decodeURIComponent(match[1]); } catch { return false; }
    if (proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, { id: artifactId, ...query })) return false;
    const unscoped = { ...proof, path: url.pathname, routeInput: { id: artifactId } };
    return census ? isArtifactRecipientKeyPreparationHttpPurpose(unscoped) : readArtifactGetHttpPurpose(unscoped) !== null;
}

/** The requester's own execution-preference read: its Account currentness and one config row. */
function isWorkspaceExecutionConfigReadHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.search !== '' || url.hash !== '') return false;
    const method = proof.method.toUpperCase();
    if (method === 'GET') return isAccountEncryptionCurrentnessHttpRead(proof)
        || proof.body === undefined && url.pathname === '/v1/account/encryption';
    return method === 'POST' && url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`
        && WorkspaceExecutionConfigReadRequestV1Schema.safeParse(proof.body).success;
}

/** Metadata purposes of an original Project root; domain routes retain row/CAS/audience admission. */
function isProjectAccountMetadataHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (verified.effectActionId !== verified.binding.actionId) return false;
    const actionId = verified.binding.actionId;
    if (actionId === MACHINE_POOL_RESOLVE_ACTION_ID_V1) {
        const selection = ProjectAccountRowListRequestV1Schema.safeParse(proof.body);
        return proof.method.toUpperCase() === 'POST' && proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`
            && selection.success && selection.data.serverId === verified.binding.serverIdentityId
            && selection.data.kinds?.length === 1 && selection.data.kinds[0] === 'workspace-ref'
            && selection.data.includeAuthoringSession === undefined;
    }
    // This read has exact signed selectors; its purpose owner below must bind
    // those operands before the Account row-family transport can admit it.
    if (actionId === PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1) return false;
    // Open and removal read the accepted Setup; the client binds its pointer, kind and revisions,
    // while Artifact ACLs retain access ownership for this single-record detail read.
    if (isProjectCheckoutRemovalActionIdV1(actionId) || isProjectWorkspaceSyncOpenActionV1(actionId)) {
        return readArtifactGetHttpPurpose(proof) !== null;
    }
    const url = new URL(proof.path, 'http://home.invalid');
    const method = proof.method.toUpperCase();
    if (MACHINE_TERMINAL_ACTION_IDS.some(id => id === actionId)) {
        const opensShell = isMachineTerminalOpenOrRestartActionIdV1(actionId);
        // A Project shell or package script reads the requester's accepted Setup
        // under this root; Artifact ACLs retain access for this single-record read.
        if (opensShell && readArtifactGetHttpPurpose(proof) !== null) return true;
        // A package_script runs projects.script.run under this unchanged root and
        // reads the requester's own execution preferences before placement.
        if (opensShell && isWorkspaceExecutionConfigReadHttpPurpose(proof)) return true;
        if (url.search !== '' || url.hash !== '' || method !== 'POST') return false;
        // Terminal discovery and shell admission can read the requester's accepted checkout.
        if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return ProjectAccountRowListRequestV1Schema.safeParse(proof.body).success;
        if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read` && (actionId === MACHINE_TERMINAL_LIST_ACTION_ID_V1 || opensShell)) {
            const read = ProjectAccountRowReadRequestV1Schema.safeParse(proof.body);
            return read.success && read.data.key.kind === 'workspace-ref'
                && read.data.key.serverId === verified.binding.serverIdentityId && read.data.includeAuthoringSession === undefined;
        }
        return opensShell
            && url.pathname === `${PROJECT_TRUST_ROUTE_V1}/read` && ProjectTrustReadRequestV1Schema.safeParse(proof.body).success;
    }
    // Preparation, including an unsigned proposal replayed inside its admitted
    // decision, spends the unchanged signed root. Reads confer no mutation authority.
    const readsExecutionConfig = Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId)
        || actionId === 'localServices.launcher.start' || actionId === 'localServices.actions.restartManaged'
        || actionId === 'approval.request.create' || actionId === 'approval.request.decide';
    if (Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId) || actionId === PROJECT_DEFINITION_INSPECT_ACTION_ID || readsExecutionConfig) {
        if (isAccountEncryptionCurrentnessHttpRead(proof) || readArtifactGetHttpPurpose(proof) !== null) return true;
        if (actionId === PROJECT_DEFINITION_INSPECT_ACTION_ID && (isSelectedProjectSourceReadHttpPurpose(verified.binding.serverIdentityId, proof)
            || /^\/v1\/artifacts\/[^/?#]+\?/u.test(proof.path) && isProjectSourceSetupPreparationHttpPurpose(proof))) return true;
        if (readsExecutionConfig && isWorkspaceExecutionConfigReadHttpPurpose(proof)) return true;
        if (url.search !== '' || url.hash !== '' || method !== 'POST') return false;
        // Finite work and inspection use admitted private requester custody for
        // Account topology. A signed Project root is not a catalog credential.
        const readsAccountRows = !Object.hasOwn(PROJECT_FINITE_ACTION_RPC_METHODS_V1, actionId) && actionId !== PROJECT_DEFINITION_INSPECT_ACTION_ID;
        if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) return readsAccountRows && ProjectAccountRowReadRequestV1Schema.safeParse(proof.body).success;
        if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return readsAccountRows && ProjectAccountRowListRequestV1Schema.safeParse(proof.body).success;
        if (url.pathname === `${PROJECT_TRUST_ROUTE_V1}/read`) return ProjectTrustReadRequestV1Schema.safeParse(proof.body).success;
        // Its daemon may resolve the one Project's consent on a shared Machine; the
        // full Trust catalog stays on the requester's own Machine.
        if (url.pathname === `${PROJECT_TRUST_ROUTE_V1}/list`) return isRequesterOwnMachineRequest(verified)
            && ProjectTrustListRequestV1Schema.safeParse(proof.body).success;
        return false;
    }
    const sourcePath = '/v1/projects/sources';
    if (actionId.startsWith('projects.sources.')) {
        const checkoutId = verified.binding.projectSourceCheckoutId;
        if (checkoutId !== undefined && url.pathname.startsWith(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/`)) {
            if (method !== 'POST' || url.search !== '' || url.hash !== ''
                || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
            const key = { kind: 'workspace-ref', serverId: verified.binding.serverIdentityId, id: checkoutId };
            if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
                const read = ProjectAccountRowReadRequestV1Schema.safeParse(proof.body);
                return read.success && read.data.includeAuthoringSession === undefined && sameManagedInput(read.data.key, key);
            }
            if (url.pathname !== `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/mutate`) return false;
            const write = ProjectAccountRowMutationRequestV1Schema.safeParse(proof.body);
            if (!write.success || write.data.topologyChange || write.data.expectedRefs.length !== 0 || write.data.mutations.length !== 1) return false;
            const mutation = write.data.mutations[0]!;
            return mutation.expectedRevision !== 'absent' && mutation.content !== null && sameManagedInput(mutation.key, key);
        }
        if (actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1 && isProjectSourceSetupPreparationHttpPurpose(proof)) return true;
        if ((actionId === PROJECT_SOURCE_READ_ACTION_ID_V1 || actionId === PROJECT_SOURCE_UPDATE_ACTION_ID_V1)
            && isSelectedProjectSourceReadHttpPurpose(verified.binding.serverIdentityId, proof)) return true;
        if (method === 'GET' && proof.body === undefined
            && url.hash === ''
            && url.searchParams.getAll('serverId').length === 1
            && url.searchParams.get('serverId') === verified.binding.serverIdentityId) {
            return actionId === PROJECT_SOURCE_LIST_ACTION_ID_V1 && url.pathname === sourcePath;
        }
        if (url.search !== '') return false;
        const create = actionId === PROJECT_SOURCE_CREATE_ACTION_ID_V1 && method === 'POST' && url.pathname === sourcePath
            ? ProjectSourcesCreateInputV1Schema.safeParse(proof.body) : null;
        const mutation = actionId === 'projects.sources.update' && method === 'PATCH'
            ? ProjectSourcesUpdateInputV1Schema.safeParse(proof.body)
            : actionId === 'projects.sources.delete' && method === 'DELETE'
                ? ProjectSourcesDeleteInputV1Schema.safeParse(proof.body) : null;
        return Boolean(create?.success && create.data.serverId === verified.binding.serverIdentityId
            || mutation?.success && mutation.data.serverId === verified.binding.serverIdentityId
                && url.pathname === `${sourcePath}/${encodeURIComponent(mutation.data.sourceId)}`);
    }
    if (['projects.worker.preferences.get', 'projects.worker.preferences.set', 'projects.worker.preferences.reset',
        'projects.service.placement.get', 'projects.service.placement.set', 'projects.service.relocate'].includes(actionId)) {
        if (url.search !== '') return false;
        if (method === 'GET' && proof.body === undefined) {
            return isAccountEncryptionCurrentnessHttpRead(proof) || url.pathname === '/v1/account/encryption';
        }
        if (method !== 'POST') return false;
        if (url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/read`) {
            return WorkspaceExecutionConfigReadRequestV1Schema.safeParse(proof.body).success;
        }
        return !actionId.endsWith('.get') && url.pathname === `${WORKSPACE_EXECUTION_CONFIG_ROUTE_V1}/mutate`
            && WorkspaceExecutionConfigMutationRequestV1Schema.safeParse(proof.body).success;
    }
    if (!isProjectAccountRowActionIdV1(actionId) || url.search !== '') return false;
    if (method === 'GET' && proof.body === undefined) return actionId === 'projects.list'
        && (url.pathname === '/v1/account/authoring-memory' || url.pathname === '/v1/machines');
    if (method !== 'POST') return false;
    return url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read` || url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`
        || getActionSpec(actionId).sideEffectClass !== 'read' && url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/mutate`;
}

/** A Session-list body names its Sessions and its own op's single-entity request; any other op is not this Action. */
function readSessionBatchActionInput(opKind: string, body: unknown): Readonly<Record<string, unknown>> | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const op = Reflect.get(body, 'op');
    if (!op || typeof op !== 'object' || Array.isArray(op) || Reflect.get(op, 'kind') !== opKind) return null;
    const request = Reflect.get(op, 'request');
    if (!request || typeof request !== 'object' || Array.isArray(request)) return null;
    return { ...request as Record<string, unknown>, sessionIds: Reflect.get(body, 'sessionIds') };
}

/** Match the canonical schema and transport rather than a parallel route permission. */
function isAccountActionHttpOperation(actionId: string,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (isSessionFollowActionIdV1(actionId) && actionId.startsWith('follow.')) {
        return isSessionFollowActionHttpRequestV1(actionId, { method: proof.method, path: proof.path,
            body: proof.body, routeInput: proof.routeInput, sessionRouteSessionId: proof.sessionRouteTarget?.sessionId });
    }
    // Signed-root admission already decided which Action may run; this binds
    // the request to that Action's own declared Account transport for every
    // family instead of a second hand-listed family permission.
    const action = ActionIdSchema.safeParse(actionId);
    if (!action.success) return false;
    const spec = getActionSpec(action.data);
    const transport = spec.serverTransport;
    if (spec.executionPlacement !== 'account' && !spec.deploymentPreparationScope || !transport
        || proof.method.toUpperCase() !== transport.method.toUpperCase()) return false;
    if (actionId.startsWith('session.delivery.mute.')) {
        if (!isSessionFollowActionIdV1(actionId)) return false;
        const receiver = proof.sessionRouteTarget
            ? { kind: 'session' as const, sessionId: proof.sessionRouteTarget.sessionId }
            : { kind: 'account' as const };
        const body = proof.body && typeof proof.body === 'object' && !Array.isArray(proof.body) ? proof.body : {};
        const parsedMute = spec.inputSchema.safeParse({ ...body, receiver });
        if (!parsedMute.success) return false;
        const expectedMute = resolveSessionFollowActionRequest(actionId, parsedMute.data);
        return expectedMute.path === proof.path && sameManagedInput(expectedMute.body, proof.body);
    }
    const input = transport.sessionBatchOp !== undefined ? readSessionBatchActionInput(transport.sessionBatchOp, proof.body)
        : isUsagePriceActionIdV1(actionId)
        ? (proof.routeInput === undefined ? proof.body ?? {} : proof.routeInput)
        : proof.routeInput ?? proof.body;
    if (input === null) return false;
    if (actionId === 'review.get') {
        // Its sealed record and header are asked for in the query, so a flag arrives here as text. The Action's own binder
        // writes the request to compare with; the Review route still decides what this requester may read.
        const review = getActionSpec(actionId).inputSchema.safeParse(Object.fromEntries(Object.entries(input ?? {})
            .map(([name, value]) => [name, value === 'true' ? true : value])));
        if (!review.success) return false;
        const request = bindHomeDomainActionHttpRequestV1(actionId, review.data);
        return request.path === proof.path && sameManagedInput(request.body, proof.body);
    }
    // GET binding omits the existing domain version marker from its query.
    // Restore only that marker; all values/defaults still pass the Action schema.
    // Discussion content has already been sealed by the installed host. The
    // semantic Action schema is not its strict stored-content HTTP schema.
    const inputSchema = actionId === 'deployments.environments.update' ? DeploymentEnvironmentUpdateStorageInputV1Schema
        : actionId === 'deployments.bindings.set' ? DeploymentBindingsSetStorageInputV1Schema : isDiscussionActionIdV1(actionId)
        ? discussionActionHttpWireInputSchemaV1(actionId) : isHomeDomainActionIdV1(actionId)
        ? homeDomainActionHttpWireInputSchemaV1(actionId)
        : isAccountApiTokenLabelActionIdV1(actionId) || isAccountApiTokenApprovalProfileActionIdV1(actionId)
        ? transport.inputSchema ?? spec.inputSchema : spec.inputSchema;
    const parsed = inputSchema.safeParse(input);
    const versioned = !parsed.success && transport.method.toUpperCase() === 'GET'
        && input && typeof input === 'object' && !Array.isArray(input)
        ? inputSchema.safeParse({ v: 1, ...input }) : parsed;
    if (!versioned.success) return false;
    const expected = bindHomeDomainHttpRequestV1({ transport, inputSchema, input: versioned.data });
    return expected.path === proof.path && sameManagedInput(expected.body, proof.body);
}

function isDeclaredReadActionId(actionId: string): boolean {
    const parsed = ActionIdSchema.safeParse(actionId);
    return parsed.success && getActionSpec(parsed.data).sideEffectClass === 'read';
}

/** Declared read transports consume only the operands admitted with the root. */
async function isAdmittedDeclaredDeploymentReadInScope(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string,
    proof: ExternalActionExecutionRequestProof,
    acceptedEnvironmentId?: string,
): Promise<boolean> {
    if (effectActionId === 'projects.sources.read') {
        const source = readDeploymentSourceReadOperands(binding.serverIdentityId, proof);
        return source ? await isDeploymentReadOperandInAdmittedScopeInTx(db, binding, source, acceptedEnvironmentId, undefined, effectActionId) === true : false;
    }
    if (!isDeclaredReadActionId(effectActionId)) return false;
    // An Artifact read declares no Account transport; only a declaring root's exact GET route names its one operand.
    const artifactId = effectActionId !== ARTIFACT_GET_ACTION_ID_V1 ? undefined
        : declaresEnvironmentScopedRead(binding, effectActionId) ? readArtifactGetHttpPurpose(proof) : null;
    if (artifactId === null || artifactId === undefined && !isAccountActionHttpOperation(effectActionId, proof)) return false;
    return await isDeploymentReadOperandInAdmittedScopeInTx(db, binding, artifactId === undefined ? proof.routeInput ?? proof.body : { artifactId },
        acceptedEnvironmentId, undefined, effectActionId) === true;
}

/**
 * A provider-role admission host (createDeploymentTargetRoleAdmissionHost) reads the Environment a
 * contributed provider read names (a Neon project list), then opens its content Artifact and, for a
 * linked read (Neon branches), the named target link's content Artifact, or (a database target list) the
 * active native receipt and its content on the placed installation, with its
 * admitted contributed root; that root carries no deployment read admission, except a database target list's
 * admitted Environment (`databaseEnvironment`), which confines these reads to that Environment. The Environment and
 * Artifact routes keep the requester's own access, as for the requester's bearer read. A foreign
 * custodian (a Team member's Machine) chose the operand itself, so it names only an Environment its own
 * Account can read, as readDeploymentReferenceHttpPurpose does.
 */
// Not the admitted read-root rule: action.invoke is not a read root, and a foreign custodian reads only its own Environments.
async function isContributedRootEnvironmentRead(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const binding = verified.binding;
    // An Environment database listing carries its admitted Environment; its reads stay inside it.
    const listing = binding.deploymentReadAdmission;
    const contributedRoot = isContributedActionRoot(binding.actionId);
    if (!(contributedRoot || binding.actionId === ACTION_OPTIONS_RESOLVE_ACTION_ID_V1) || verified.effectActionId !== binding.actionId
        || listing !== undefined && !('databaseEnvironment' in listing)) return false;
    const batch = listing ? readArtifactBatchHttpPurpose(proof) : null;
    let environmentId: string;
    if (isAccountActionHttpOperation(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, proof)) {
        const read = DeploymentEnvironmentGetInputV1Schema.safeParse(proof.routeInput);
        if (!read.success || read.data.serverId !== binding.serverIdentityId) return false;
        environmentId = read.data.environmentId;
    } else if (contributedRoot && isAccountActionHttpOperation(DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1, proof)) {
        // A database target list reads its Environment's active receipt metadata; private evidence stays on the host.
        const read = DeploymentReceiptGetInputV1Schema.safeParse(proof.routeInput);
        if (!read.success || read.data.serverId !== binding.serverIdentityId || read.data.projection !== undefined) return false;
        if (binding.custodianAccountId === binding.accountId && !listing) return true;
        const receipt = await db.deployment.findFirst({ where: { id: read.data.deploymentId,
            ...(read.data.environmentId === undefined ? {} : { environmentId: read.data.environmentId }) }, select: { environmentId: true } });
        if (!receipt) return false;
        environmentId = receipt.environmentId;
    } else if (listing && batch && !('projection' in batch)) {
        // An unselected database picker opens only the live managed data links from its admitted Environment.
        const links = await db.deploymentTargetLink.findMany({ where: {
            environmentId: listing.environmentId, contentArtifactId: { in: batch.artifactIds },
            role: 'data', sourceKind: 'plugin', ...liveDeploymentTargetLinkWhere, environment: { deletedAt: null },
        }, select: { contentArtifactId: true } });
        const admittedArtifactIds = new Set(links.map(link => link.contentArtifactId));
        if (batch.artifactIds.some(artifactId => !admittedArtifactIds.has(artifactId))) return false;
        environmentId = listing.environmentId;
    } else {
        // The content Artifact is the Environment's own, or a current target link's that it names.
        const artifactId = readArtifactGetHttpPurpose(proof);
        const content = artifactId === null ? null : await db.deploymentEnvironment.findFirst({ where: {
            contentArtifactId: artifactId, deletedAt: null }, select: { id: true } })
            ?? await db.deploymentTargetLink.findFirst({ where: { contentArtifactId: artifactId, ...liveDeploymentTargetLinkWhere,
                environment: { deletedAt: null } }, select: { environmentId: true } }).then(link => link && { id: link.environmentId });
        if (content) {
            environmentId = content.id;
        } else {
            if (artifactId === null || binding.actionId !== ACTION_INVOKE_ACTION_ID_V1
                || verified.boundMachineSigned !== true || binding.target.kind !== 'machine') return false;
            const receipt = await db.deployment.findFirst({ where: {
                contentArtifactId: artifactId,
                ...(binding.environmentId === undefined ? {} : { environmentId: binding.environmentId }),
                targetLink: { activeDeployment: { contentArtifactId: artifactId } },
            }, select: {
                id: true,
                environmentId: true,
                targetLinkId: true,
                contentArtifactId: true,
                contentHeaderVersion: true,
                contentBodyVersion: true,
                environment: {
                    select: {
                        id: true,
                        deletedAt: true,
                        runtimeTargetLinkId: true,
                        controllerMachineId: true,
                        revision: true,
                        contentArtifactId: true,
                        contentHeaderVersion: true,
                        contentBodyVersion: true,
                    },
                },
            } });
            if (!receipt) return false;
            const scope = await readDeploymentTargetAuthorizationInTx(db, receipt.environment, {
                actionId: ACTION_INVOKE_ACTION_ID_V1, environmentId: receipt.environment.id,
                deploymentId: receipt.id, targetLinkId: receipt.targetLinkId,
                machineId: binding.machineId, installationId: binding.installationId,
            }, undefined, undefined, undefined, receipt);
            if (scope?.ok !== true || !scope.artifactIds.includes(artifactId)) return false;
            environmentId = receipt.environment.id;
        }
    }
    if (listing && environmentId !== listing.environmentId) return false;
    return binding.custodianAccountId === binding.accountId || (await loadDeploymentEnvironmentInTx(db,
        binding.custodianAccountId, binding.serverIdentityId, environmentId)).ok;
}

/**
 * The one foreign-custodian read rule. A Team member's Machine reads a requester resource only where
 * that custodian itself holds access to it (isContributedRootEnvironmentRead checks the custodian's own
 * Environment). A requester read with no custodian access (the requester's own GETs and Machine list)
 * needs the requester's own Machine, signed by that Machine's own key.
 */
function isRequesterOwnMachineRequest(verified: VerifiedExternalActionExecutionRequest): boolean {
    return verified.binding.custodianAccountId === verified.binding.accountId && verified.boundMachineSigned === true;
}

/**
 * The Machine that signed reads its requester's Session only when it is the requester's own receiving
 * Machine or that Session runs on it. A Machine holding a root for another purpose reads none of it.
 */
async function isSessionReadFromItsMachine(verified: VerifiedExternalActionExecutionRequest,
    proof: Pick<ExternalActionExecutionRequestProof, 'resolveCurrentSessionMachine'>, sessionId: string): Promise<boolean> {
    if (isRequesterOwnMachineRequest(verified)) return true;
    // A cross-Machine Session root is also signed by the source Machine that hosts its caller.
    const signerMachineId = verified.boundMachineSigned ? verified.binding.machineId
        : 'authentication' in verified.binding ? verified.binding.sessionActionSource?.machineId : undefined;
    if (!signerMachineId || !proof.resolveCurrentSessionMachine) return false;
    try {
        return await proof.resolveCurrentSessionMachine({ accountId: verified.binding.accountId, sessionId }) === signerMachineId;
    } catch { return false; }
}

/**
 * An Agent Session's admitted root reads its requester's own Machine inventory (the list or one
 * exact row) as that requester, for example the target presence read before a cross-Machine send.
 * The source host decided reach and approval before Home signed the root; Home only signs, and
 * this read is not a second gate (owner ruling 2026-12-04, #1060). It needs the requester's own Machine (isRequesterOwnMachineRequest);
 * the Machine routes apply the requester's own access, so another Account's rows stay hidden.
 */
function isAgentRequesterMachineInventoryRead(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!verified.binding.sessionActionOrigin || verified.effectActionId !== verified.binding.actionId
        || !isRequesterOwnMachineRequest(verified)
        || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    return proof.path === '/v1/machines' || /^\/v1\/machines\/[^/?#]+$/u.test(proof.path);
}

/**
 * A present-user read-only Account root (its ActionSpec declares sideEffectClass 'read' and the
 * effect is the root itself) makes the GET reads its effect needs with the requester's own Account
 * credential. Every route still applies the requester's own access, so this equals the requester's
 * bearer read, decided once here instead of a purpose entry per route. Session, Workflow, terminal,
 * and API-token bindings keep their narrower declared purposes, and a foreign custodian Machine
 * gains no read of the requester's resources here.
 * (A contributed provider read stays isContributedRootEnvironmentRead: action.invoke is not a read
 * root, and that read adds the custodian's own Environment access.)
 */
function isAdmittedReadRootRequesterGet(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const binding = verified.binding;
    const root = ActionIdSchema.safeParse(binding.actionId);
    if (!root.success || verified.effectActionId !== binding.actionId || !('authentication' in binding) || binding.discussionTask !== undefined
        || !isRequesterOwnMachineRequest(verified) || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const spec = getActionSpec(root.data);
    if (spec.sideEffectClass !== 'read' || spec.executionPlacement !== 'account') return false;
    if (verified.effectiveAuthority !== 'present_user') {
        // Admitted Session catalog readers spend their own MCP row only. Retained
        // Settings and catalog maintenance need a separate purpose.
        return binding.sessionActionOrigin !== undefined && isMcpServerActionIdV1(root.data)
            && proof.path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
    }
    // A Deployment metadata root is admitted to one Environment, so its own purpose decides each Deployment
    // read (deployment_metadata_environment). Its content reads stay with the requester's own access.
    return !(isDeploymentEnvironmentMetadataReadActionIdV1(root.data) && proof.path.startsWith('/v1/deployments/'));
}

async function isTaskDiscussionActionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const { actionId, accountId, discussionTask: ref } = verified.binding;
    if (!ref || !isDiscussionActionIdV1(actionId) || verified.effectActionId !== actionId) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    const read = proof.method.toUpperCase() === 'GET' && proof.body === undefined;
    if (read && url.pathname === DISCUSSION_HTTP_PATHS_V1.collection) {
        if (actionId === 'discussion.list') {
            const list = DiscussionListQueryV1Schema.safeParse(proof.routeInput);
            return list.success && sameManagedInput(list.data.anchorTask, ref)
                && isAccountActionHttpOperation(actionId, proof);
        }
        const lookup = bindDiscussionActionHttpRequestV1('discussion.list', { anchorTask: ref });
        return proof.path === lookup.path && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { anchorTask: ref }));
    }
    if (actionId === 'discussion.post') {
        if (read) {
            const address = internalTaskAddressFromRefV1(ref, accountId);
            if (address && proof.path === bindTaskResourcePathV1(address)
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, address))) return true;
            if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        } else if (proof.method.toUpperCase() === 'POST' && proof.path === DISCUSSION_HTTP_PATHS_V1.collection) {
            const create = DiscussionCreateRequestV1Schema.safeParse(proof.body);
            return create.success && create.data.participants === undefined && create.data.recipientKeyEnvelopes === undefined
                && sameManagedInput(create.data.anchor, { kind: 'task', entry: ref })
                && isAccountActionHttpOperation('discussion.create', proof);
        }
    }
    const prefix = DISCUSSION_HTTP_PATHS_V1.discussion.split(':discussionId')[0];
    if (!url.pathname.startsWith(prefix)) return false;
    const segment = url.pathname.slice(prefix.length).split('/')[0] ?? '';
    let requestedDiscussionId: string | undefined;
    try {
        const decoded = decodeURIComponent(segment);
        if (decoded.length > 0 && encodeURIComponent(decoded) === segment) requestedDiscussionId = decoded;
    } catch {
        return false;
    }
    if (!requestedDiscussionId) return false;
    const discussionId = await inReadSnapshot(tx => readAdmittedTaskDiscussionIdForAnchorInTx(tx, {
        actorAccountId: accountId,
        authentication: {
            authority: verified.effectiveAuthority,
            authenticationEvidence: verified.principal.authenticationEvidence,
            env: process.env,
        },
        ref,
        requestedDiscussionId,
    }));
    if (!discussionId || segment !== encodeURIComponent(discussionId)) return false;
    const resolved = { ...verified, binding: { ...verified.binding, discussionId } };
    return isAccountActionHttpOperation(actionId, proof) || isDiscussionActionHttpPreparation(resolved, proof);
}

/** Exact single-Session detail GET (without transcript messages, turns, pending, or changes). */
function isExactSessionDetailHttpRead(proof: ExternalActionExecutionRequestProof, sessionId: string): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    const path = `/v2/sessions/${encodeURIComponent(sessionId)}`;
    return proof.path === path || proof.path === `${path}?accessProjectionVersion=1`;
}

/** A Discussion operation admits only its resource-codec preparation phases. */
function isDiscussionActionHttpPreparation(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const actionId = verified.effectActionId;
    const docChild = verified.signedChildPurpose.sibling.docDiscussion
        || verified.signedChildPurpose.sibling.docDecision;
    if (!isDiscussionActionIdV1(actionId) || verified.binding.actionId !== actionId && !docChild
        && !verified.signedChildPurpose.sibling.secondOpinion
        && !verified.signedChildPurpose.sibling.workflowDiscussion) return false;
    if (actionId === 'discussion.create' && isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    const method = proof.method.toUpperCase();
    if (actionId === 'discussion.create' && method === 'GET' && proof.body === undefined
        && url.pathname === DISCUSSION_HTTP_PATHS_V1.collection) {
        // Recovery is creator-qualified, never an unfiltered collection read.
        const query: Record<string, string> = {};
        for (const [key, value] of url.searchParams) {
            if (Object.hasOwn(query, key)) return false;
            query[key] = value;
        }
        const schema = z.strictObject({
            creationLocalId: DiscussionListQueryV1Schema.shape.creationLocalId,
            state: DiscussionListQueryV1Schema.shape.state,
            cursor: DiscussionListQueryV1Schema.shape.cursor,
        });
        const parsed = schema.safeParse(query);
        const route = proof.routeInput === undefined ? parsed : schema.safeParse(proof.routeInput);
        return parsed.success && route.success && parsed.data.creationLocalId !== undefined
            && parsed.data.state !== undefined && sameManagedInput(parsed.data, route.data);
    }
    const prefix = DISCUSSION_HTTP_PATHS_V1.discussion.split(':discussionId')[0];
    if (!url.pathname.startsWith(prefix)) return false;
    let discussionId: string;
    try { discussionId = decodeURIComponent(url.pathname.slice(prefix.length).split('/')[0]); }
    catch { return false; }
    const params = DiscussionRouteDiscussionParamsV1Schema.safeParse({ discussionId });
    if (!params.success) return false;
    // A direct existing-Discussion root cannot spend its signed preparation
    // authority on another Discussion. Missing metadata from an older signer
    // fails closed for these auxiliary reads and writes.
    if (verified.binding.discussionId !== undefined
        ? verified.binding.discussionId !== params.data.discussionId
        : verified.binding.actionId === actionId && actionId !== 'discussion.create') return false;
    const atDiscussion = (path: string) => path.replace(':discussionId', encodeURIComponent(params.data.discussionId));
    const matchesInput = (body?: unknown) => proof.routeInput === undefined
        || sameManagedInput(proof.routeInput, { ...params.data,
            ...(body && typeof body === 'object' && !Array.isArray(body) ? body : {}) });
    // Download decoding opens the committed reference from one exact message;
    // it does not admit a history page or another Discussion under this root.
    if (actionId === 'discussion.attachment.read' && method === 'GET' && proof.body === undefined
        && url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.messages)) {
        const selection = DiscussionReadInputV1Schema.safeParse(proof.routeInput);
        return selection.success && selection.data.messageId !== undefined
            && isAccountActionHttpOperation('discussion.read', proof);
    }
    if (url.search !== '') return false;
    // Reply policy is an original-root companion read, not a separately
    // authorized participants Action or permission to change the roster.
    if (verified.binding.actionId === actionId && (actionId === 'discussion.post' || actionId === 'discussion.reply')
        && method === 'GET' && proof.body === undefined
        && url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.participants)) return matchesInput();
    if (actionId === 'discussion.owner.transfer') {
        return verified.binding.actionId === actionId && method === 'GET' && proof.body === undefined
            && (url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.discussion)
                || url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.recipientCensus)) && matchesInput();
    }
    const preparesContent = actionId === 'discussion.read' || actionId === 'discussion.attachment.read' || actionId === 'discussion.post'
        || actionId === 'discussion.reply' || actionId === 'discussion.rename'
        || actionId === 'discussion.invite' || actionId === 'discussion.access.grants.set';
    if (preparesContent && method === 'GET' && proof.body === undefined
        && url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.discussion)) return matchesInput();
    // Doc comments create no participants; their root cannot spend C3's
    // separate recipient-key publication authority.
    const preparesRecipients = !docChild && isDiscussionRecipientPreparationActionId(actionId);
    if (!preparesRecipients) return false;
    if (method === 'GET' && proof.body === undefined
        && url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.recipientCensus)) return matchesInput();
    return method === 'PUT' && url.pathname === atDiscussion(DISCUSSION_HTTP_PATHS_V1.recipientEnvelopes)
        && DiscussionRecipientKeyEnvelopeCommitInputV1Schema.safeParse(proof.body).success && matchesInput(proof.body);
}

function isPublicProfilePreparationHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!verified.signedChildPurpose.sibling.publicProfile) return false;
    if (verified.effectActionId === 'artifact.get') return isReadOnlyArtifactHttpPurpose(proof);
    if (verified.effectActionId === 'account.public_profile.get') {
        return isAccountActionHttpOperation(verified.effectActionId, proof);
    }
    const method = proof.method.toUpperCase();
    if (method === 'GET') {
        return proof.body === undefined
            && ['/v1/account/encryption/currentness', '/v2/account/settings', '/v1/account/profile'].includes(proof.path)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
    }
    if (method !== 'POST' || (proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body))) return false;
    if (proof.path === accountUsageRoutePaths.analyticsQuery) {
        const query = UsageAnalyticsQueryRequestSchema.safeParse(proof.body);
        return query.success && query.data.population === 'public_eligible_personal';
    }
    if (proof.path !== accountUsageRoutePaths.analyticsQueryBatch) return false;
    const batch = UsageAnalyticsQueryBatchRequestSchema.safeParse(proof.body);
    return batch.success && batch.data.queries.every(query => query.population === 'public_eligible_personal');
}

function isPublicProfilePreparedMutationHttpPurpose(rootActionId: string,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!isPublicProfilePreparationActionIdV1(rootActionId) || rootActionId === 'account.public_profile.preview') return false;
    const operation = rootActionId.slice('account.public_profile.'.length);
    const prepared = PublicProfilePreparedRequestV1Schema.safeParse({ operation, body: proof.body });
    if (!prepared.success) return false;
    const expected = bindPublicProfilePreparedHttpRequestV1(rootActionId, prepared.data);
    return proof.method.toUpperCase() === expected.method.toUpperCase() && proof.path === expected.path
        && sameManagedInput(proof.body, expected.body)
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, expected.body));
}

/** Author preparation reads spend the binding root; only the incumbent CAS can write grants. */
async function isDeploymentBindingPreparationHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const root = verified.binding.actionId;
    if (root === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 && verified.effectActionId === 'deployments.receipts.get'
        && isAccountActionHttpOperation('deployments.receipts.get', proof)) {
        return isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof);
    }
    if ((root !== DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 && root !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)
        || verified.effectActionId !== root && verified.effectActionId !== 'deployments.environments.get') return false;
    if (isAccountActionHttpOperation('deployments.environments.get', proof)) {
        return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(db, verified.binding, proof);
    }
    if (verified.effectActionId !== root) return false;
    if (isReadOnlyArtifactHttpPurpose(proof)) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (proof.method.toUpperCase() !== 'POST' || url.search !== '' || url.hash !== '') return false;
    const prepared = EnvironmentSecretAdmissionRequestV1Schema.safeParse(proof.body);
    return prepared.success
        && prepared.data.serverId === verified.binding.serverIdentityId
        && prepared.data.environmentId === verified.binding.environmentId
        && ('kind' in prepared.data
            ? root === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1 || prepared.data.buildMachineId === undefined
            : prepared.data.materialization.kind === 'bindings'
                && (root === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1 || prepared.data.materialization.buildMachineId === undefined)
                && prepared.data.machineId === verified.binding.machineId && prepared.data.installationId === verified.binding.installationId)
        && proof.path === `/v1/deployments/environments/${encodeURIComponent(prepared.data.environmentId)}/secret-launch-admission`
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, prepared.data));
}

/** The installed owner signs exact read demand; each returned fact still needs current Source admission. */
function readDeploymentEnvironmentAccessPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof) {
    if (verified.effectActionId !== verified.binding.actionId || proof.method.toUpperCase() !== 'POST'
        || proof.path !== '/v1/deployments/environments/access') return null;
    const parsed = DeploymentEnvironmentAccessInputV1Schema.safeParse(proof.body);
    return parsed.success && !parsed.data.includeTelemetryRoute && parsed.data.serverId === verified.binding.serverIdentityId
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, parsed.data)) ? parsed.data : null;
}

/**
 * The declared read a finite deployment read admission spends. A provider-role admission host
 * (createDeploymentTargetRoleAdmissionHost) signs its Environment and receipt metadata reads with the
 * admitted root, as action.invoke's does; they spend the same declared-read scope as a sibling.
 */
function readDeclaredDeploymentReadActionId(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): string | undefined {
    if (verified.signedChildPurpose.sibling.deploymentRead) return verified.effectActionId;
    if (verified.effectActionId !== verified.binding.actionId) return undefined;
    return isAccountActionHttpOperation(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, proof) ? DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
        : isAccountActionHttpOperation(DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1, proof) ? DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1 : undefined;
}

/** Old Home-issued tokens lack the admitted Artifact list. Keep their Link-only guest boundary. */
async function mayReadLegacyDeploymentEnvironmentArtifactInTx(
    verified: VerifiedSignedChildRequest,
    scope: Readonly<{ environment: Readonly<{ projectSourceId: string; contentArtifactId: string }> }>,
    content: Readonly<{ contentArtifactId: string }>,
): Promise<boolean> {
    if (content.contentArtifactId !== scope.environment.contentArtifactId) return true;
    const { resolveProjectSourceAccessInTx } = await import('@/app/projects/sources/projectSourceService');
    const sourceAccess = await resolveProjectSourceAccessInTx(db, verified.binding.accountId, scope.environment.projectSourceId, {
        authenticationAuthority: verified.effectiveAuthority,
        authenticationEvidence: verified.principal.authenticationEvidence,
    }, { includeDeleted: true });
    return sourceAccess.ok;
}

/** Spend the Artifact list selected at mint, then read the current versions of that exact content. */
async function readFiniteDeploymentArtifactInTx(
    verified: VerifiedSignedChildRequest,
    admission: Parameters<typeof readAdmittedDeploymentReadScopeInTx>[1],
    artifactId: string,
): Promise<Pick<VerifiedExternalActionExecutionRequest, 'deploymentChildArtifactRead'> | false> {
    const admittedIds = verified.signedChildPurpose.deploymentReadArtifactIds;
    const outsideAdmittedArtifacts = admittedIds !== undefined && !admittedIds.includes(artifactId);
    // The reviewed read-only binding can retry preparation after an edit rotates its Environment's content.
    // Only that Environment's current head may replace an Artifact selected at mint.
    if (outsideAdmittedArtifacts && (!('databaseTarget' in admission)
        || !readDeploymentDatabaseReadAccessSetupV1(admission)?.allowsBindingWrite)) return false;
    const scope = await readAdmittedDeploymentReadScopeInTx(db, admission);
    if (!scope || (outsideAdmittedArtifacts && scope.environment.contentArtifactId !== artifactId)) return false;
    const content = scope.artifactContents.find(reference => reference.contentArtifactId === artifactId);
    if (!content || (!admittedIds && !await mayReadLegacyDeploymentEnvironmentArtifactInTx(verified, scope, content))) return false;
    return { deploymentChildArtifactRead: { content, requesterAccountId: verified.binding.accountId } };
}

/** Finite reads consume their signed scope; open logs retain current access admission. */
async function readDeploymentNativeReadHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof, exactTransportPurpose: boolean): Promise<Pick<VerifiedExternalActionExecutionRequest,
        'acceptedDeploymentReceipt' | 'deploymentChildArtifactRead'> | false> {
    const admission = verified.binding.deploymentReadAdmission;
    if (!admission || admission.actionId === PROJECT_READINESS_ACTION_IDS_V1[0]
        || admission.actionId === ACTION_INVOKE_ACTION_ID_V1 || !isDeploymentReadActionIdV1(verified.binding.actionId)) return false;
    const openLogs = admission.actionId === DEPLOYMENT_LOGS_READ_ACTION_ID_V1;
    const current = openLogs ? await readDeploymentReadAuthorizationInTx(db, verified.binding, admission, {
        authenticationAuthority: verified.effectiveAuthority, authenticationEvidence: verified.principal.authenticationEvidence,
    }) : null;
    if ((current && !current.ok) || (openLogs && !current)) return false;
    if (exactTransportPurpose && (admission.actionId !== 'deployments.health.current'
        || verified.effectActionId === verified.binding.actionId)) return {};
    const access = openLogs ? readDeploymentEnvironmentAccessPurpose(verified, proof) : null;
    if (access) return access.environmentIds.length === 1 && access.environmentIds[0] === admission.environmentId ? {} : false;
    const declaredRead = readDeclaredDeploymentReadActionId(verified, proof);
    if (declaredRead) {
        if (!await isAdmittedDeclaredDeploymentReadInScope(verified.binding, declaredRead, proof)) return false;
        return openLogs ? {} : { acceptedDeploymentReceipt: { read: { environmentId: admission.environmentId,
            ...('deploymentId' in admission && declaredRead === DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1
                ? { deploymentId: admission.deploymentId } : {}), contentCustody: true } } };
    }
    if (verified.effectActionId !== verified.binding.actionId) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return {};
    const artifactId = readArtifactGetHttpPurpose(proof);
    if (!artifactId) return false;
    if (current) return current.artifactIds.includes(artifactId) ? {} : false;
    if (!('deploymentId' in admission)) return false;
    return readFiniteDeploymentArtifactInTx(verified, admission, artifactId);
}

async function readDeploymentComparisonReceiptHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof, serverId: string, environmentIds: readonly string[], artifactId: string | null):
    Promise<Pick<VerifiedExternalActionExecutionRequest, 'acceptedDeploymentReceipt' | 'deploymentChildArtifactRead'> | false> {
    if (artifactId) {
        const receipt = await db.deployment.findFirst({ where: { contentArtifactId: artifactId,
            environmentId: { in: [...environmentIds] } }, select: { id: true, environmentId: true } });
        const scope = receipt && await readAdmittedDeploymentReadScopeInTx(db, { environmentId: receipt.environmentId, deploymentId: receipt.id });
        const content = scope?.artifactContents.find(reference => reference.contentArtifactId === artifactId);
        return content ? { deploymentChildArtifactRead: { content, requesterAccountId: verified.binding.accountId } } : false;
    }
    const effect = verified.effectActionId;
    if ((effect !== DEPLOYMENT_RECEIPT_LIST_ACTION_ID_V1 && effect !== DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1)
        || !isAccountActionHttpOperation(effect, proof)) return false;
    const input = DeploymentActionInputSchemasV1[effect].safeParse(proof.routeInput);
    return input.success && input.data.serverId === serverId
        && input.data.environmentId !== undefined && environmentIds.includes(input.data.environmentId)
        && (!('projection' in input.data) || input.data.projection === undefined)
        ? { acceptedDeploymentReceipt: { read: { environmentId: input.data.environmentId,
            ...('deploymentId' in input.data ? { deploymentId: input.data.deploymentId } : {}) } } } : false;
}

function isBoundHostedAnalyticsQueryHttpPurpose(proof: ExternalActionExecutionRequestProof, serverId: string,
    environmentId: string | undefined): boolean {
    if (!isAccountActionHttpOperation(DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1, proof)) return false;
    const query = HostedAnalyticsQueryInputV1Schema.safeParse(proof.routeInput ?? proof.body);
    return query.success && query.data.input.serverId === serverId && query.data.input.environmentId === environmentId;
}

/** Query retains one signed finite read admission, including its exact installed secret acquisition. */
async function readDeploymentDataQueryHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<Pick<VerifiedExternalActionExecutionRequest,
        'acceptedDeploymentReceipt' | 'deploymentChildArtifactRead'> | false> {
    const admission = verified.binding.deploymentReadAdmission;
    if (!admission) return false;
    if ('telemetryComparison' in admission) {
        const { environmentId, serverId } = admission.telemetryComparison;
        const effect = verified.effectActionId;
        if (effect === verified.binding.actionId && isAccountEncryptionCurrentnessHttpRead(proof)) return {};
        if (effect === DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1) {
            return isBoundHostedAnalyticsQueryHttpPurpose(proof, serverId, environmentId) ? {} : false;
        }
        if (effect === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
            if (!isAccountActionHttpOperation(effect, proof)) return false;
            const input = DeploymentEnvironmentGetInputV1Schema.safeParse(proof.routeInput);
            return input.success && input.data.serverId === serverId && input.data.environmentId === environmentId
                ? { acceptedDeploymentReceipt: { read: { environmentId } } } : false;
        }
        const artifactId = effect === ARTIFACT_GET_ACTION_ID_V1 || effect === verified.binding.actionId
            ? readArtifactGetHttpPurpose(proof) : null;
        if (artifactId) {
            const content = await db.deploymentEnvironment.findFirst({ where: { id: environmentId, contentArtifactId: artifactId, deletedAt: null },
                select: { contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } });
            if (content) return { deploymentChildArtifactRead: { content, requesterAccountId: verified.binding.accountId } };
        }
        return readDeploymentComparisonReceiptHttpPurpose(verified, proof, serverId, [environmentId], artifactId);
    }
    if ('telemetryCollector' in admission) {
        const facts = verified.binding.deploymentTelemetryRead;
        if (!facts) return false;
        const qualifiedTelemetryActionId = formatQualifiedPluginActionId(admission.action);
        const funnelSet = qualifiedTelemetryActionId === TELEMETRY_FUNNEL_SET_ACTION_ID_V1;
        if (funnelSet && (verified.effectActionId === verified.binding.actionId
            || verified.effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)
            && isAccountEncryptionCurrentnessHttpRead(proof)) return {};
        const artifactId = (verified.effectActionId === verified.binding.actionId
            || funnelSet && verified.effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)
            ? readArtifactGetHttpPurpose(proof) : null;
        const environmentContent = artifactId && facts.find(fact => fact.environmentContent?.contentArtifactId === artifactId)?.environmentContent;
        if (environmentContent) {
            return { deploymentChildArtifactRead: { content: environmentContent, requesterAccountId: verified.binding.accountId } };
        }
        if (funnelSet) {
            if (admission.telemetryCollector.environmentIds.length !== 1) return false;
            const environmentId = admission.telemetryCollector.environmentIds[0]!;
            const serverId = admission.telemetryCollector.serverId;
            // The reviewed writer signs its preparation GET with the admitted parent purpose.
            const isParentRead = verified.effectActionId === verified.binding.actionId;
            if ((isParentRead || verified.effectActionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1
                || verified.effectActionId === DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1)
                && isAccountActionHttpOperation(DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1, proof)) {
                const input = DeploymentEnvironmentGetInputV1Schema.safeParse(proof.routeInput);
                return input.success && input.data.serverId === serverId && input.data.environmentId === environmentId
                    && (!isParentRead || sameManagedInput(input.data, { serverId, environmentId })) ? {} : false;
            }
            if (verified.effectActionId !== DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1) return false;
            const candidateId = createDeploymentEnvironmentContentArtifactIdV1({
                ...verified.binding, actionId: DEPLOYMENT_ENVIRONMENT_UPDATE_ACTION_ID_V1, environmentId,
            });
            if (proof.method.toUpperCase() === 'PATCH'
                && proof.path === `/v1/deployments/environments/${encodeURIComponent(environmentId)}`) {
                const parsed = DeploymentEnvironmentUpdateStorageInputV1Schema.safeParse(proof.body);
                if (!parsed.success) return false;
                const body = parsed.data;
                return body.serverId === admission.telemetryCollector.serverId
                    && body.environmentId === environmentId
                    && body.contentArtifactId === candidateId
                    && body.contentHeaderVersion === 1 && body.contentBodyVersion === 1
                    && (!body.patch || Object.keys(body.patch).length === 0)
                    && body.preparedBindings === undefined
                    && body.authoredInputDigest === undefined
                    && body.cloudflareWorkerBuilds === undefined
                    && body.mode === undefined
                    && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, body))
                    ? {} : false;
            }
            return await readDeploymentPrivateCandidatePublicationHttpPurpose(
                db, environmentId, proof, candidateId, DEPLOYMENT_ENVIRONMENT_ARTIFACT_STORED_KIND_V1,
            ) === true ? {} : false;
        }
        // Compare uses settled receipt headers to choose its two sample windows.
        if (qualifiedTelemetryActionId !== TELEMETRY_REGRESSIONS_COMPARE_COLLECTOR_ACTION_ID_V1) return false;
        return readDeploymentComparisonReceiptHttpPurpose(verified, proof, admission.telemetryCollector.serverId,
            admission.telemetryCollector.environmentIds, artifactId);
    }
    if (!('databaseTarget' in admission) && admission.actionId !== DEPLOYMENT_DATA_SIZE_ACTION_ID_V1) return false;
    // Requester Account mode prepares the typed Action response even when database custody was refused.
    if (verified.effectActionId === admission.actionId && isAccountEncryptionCurrentnessHttpRead(proof)) return {};
    const access = verified.binding.deploymentDatabaseAccess?.summary;
    if ('databaseTarget' in admission && !access?.canRead) return false;
    if (verified.signedChildPurpose.databaseReadAccessBindings) {
        const setup = readDeploymentDatabaseReadAccessSetupV1(admission);
        if (setup?.requiresDatabaseWriter && !access?.canWrite) return false;
        return await readDeploymentDatabaseReadAccessBindingHttpPurpose(db, verified.binding, proof) ? {} : false;
    }
    if (verified.effectActionId === admission.actionId && proof.method.toUpperCase() === 'POST'
        && proof.path === `/v1/deployments/environments/${encodeURIComponent(admission.environmentId)}/secret-launch-admission`) {
        const secret = EnvironmentSecretLaunchAdmissionInputV1Schema.safeParse(proof.body);
        if (!secret.success || secret.data.materialization.kind !== 'dataRole') return false;
        const body = secret.data, materialization = secret.data.materialization;
        if ('targetLinkId' in materialization && materialization.role === 'write'
            && (!('databaseTarget' in admission) || admission.access !== 'write')) return false;
        if ('databaseTarget' in admission) {
            const target = admission.databaseTarget;
            const setup = readDeploymentDatabaseReadAccessSetupV1(admission);
            if (setup && !setup.requiresDatabaseWriter
                ? !('targetLinkId' in materialization) || materialization.role === 'write'
                : admission.access === 'write' && !access?.canWrite) return false;
            if (body.serverId !== verified.binding.serverIdentityId || body.environmentId !== admission.environmentId
                || body.targetLinkId !== admission.targetLinkId || body.machineId !== verified.binding.machineId
                || body.installationId !== verified.binding.installationId
                || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, body)) return false;
            return target.kind === 'deployment_service'
                ? !('targetLinkId' in materialization) && materialization.deploymentId === target.deploymentId
                    && materialization.service === target.serviceId ? {} : false
                : 'targetLinkId' in materialization && materialization.targetLinkId === target.targetLinkId ? {} : false;
        }
        if ('targetLinkId' in materialization) return false;
        return body.serverId === verified.binding.serverIdentityId && body.environmentId === admission.environmentId
            && body.targetLinkId === admission.targetLinkId && body.machineId === admission.machineId
            && body.installationId === admission.installationId && materialization.deploymentId === admission.deploymentId
            && materialization.expectedRevision === admission.expectedRevision
            && (!('service' in admission) || materialization.service === admission.service)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, body)) ? {} : false;
    }
    const declaredRead = readDeclaredDeploymentReadActionId(verified, proof);
    if (declaredRead) {
        if (!await isAdmittedDeclaredDeploymentReadInScope(verified.binding, declaredRead, proof)) return false;
        return { acceptedDeploymentReceipt: { read: { environmentId: admission.environmentId,
            ...(declaredRead === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1 && readDeploymentDatabaseReadAccessSetupV1(admission)
                ? { manageBindings: true as const } : {}),
            ...(declaredRead === DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1
                ? 'deploymentId' in admission ? { deploymentId: admission.deploymentId }
                    : 'databaseTarget' in admission && admission.databaseTarget.kind === 'deployment_service'
                        ? { deploymentId: admission.databaseTarget.deploymentId } : {} : {}),
            contentCustody: true } } };
    }
    // Its bindings child's candidate, reopened under the root for Team grant preparation.
    if (verified.effectActionId === admission.actionId && readDeploymentDatabaseReadAccessSetupV1(admission)
        && await readDeploymentDatabaseReadAccessCandidateReadHttpPurpose(db, verified.binding, proof)) return {};
    const artifactId = verified.effectActionId === admission.actionId ? readArtifactGetHttpPurpose(proof) : null;
    return artifactId ? readFiniteDeploymentArtifactInTx(verified, admission, artifactId) : false;
}

/** Backup and restore spend finite native admission; resource readers retain their own content boundary. */
type DeploymentBackupHttpPurpose = Pick<VerifiedExternalActionExecutionRequest,
    'acceptedDeploymentReceipt' | 'deploymentChildArtifactRead' | 'deploymentPreparationSourceRead'>;

/** The Project composite spends its signed finite scope; Source and content were admitted at mint. */
async function readProjectReadinessHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): Promise<DeploymentBackupHttpPurpose | false> {
    const admission = verified.binding.deploymentReadAdmission;
    if (admission?.actionId !== PROJECT_READINESS_ACTION_IDS_V1[0]) return false;
    if (verified.effectActionId === 'projects.sources.read'
        && await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)) {
        const { readProjectSourceCustodyInTx } = await import('@/app/projects/sources/projectSourceService');
        const custody = await readProjectSourceCustodyInTx(db, admission.projectId);
        return custody ? { deploymentPreparationSourceRead: { source: custody.source, canManage: false } } : false;
    }
    if (verified.effectActionId === 'deployments.environments.get'
        || verified.effectActionId === 'deployments.domains.list' || verified.effectActionId === 'deployments.domains.get') {
        const request = DeploymentActionInputSchemasV1[verified.effectActionId].safeParse(proof.routeInput);
        if (!request.success
            || !await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)) return false;
        return { acceptedDeploymentReceipt: { read: { environmentId: request.data.environmentId, contentCustody: true,
            ...(verified.effectActionId === 'deployments.environments.get' ? { readinessFacts: true as const } : {}) } } };
    }
    if (verified.effectActionId === 'deployments.receipts.get') {
        const request = DeploymentActionInputSchemasV1['deployments.receipts.get'].safeParse(proof.routeInput);
        if (!request.success || !request.data.environmentId
            || !await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)) return false;
        const scope = await readAdmittedProjectReadinessScopeInTx(db, admission);
        if (!scope.servingDeploymentIds.includes(request.data.deploymentId)) return false;
        return { acceptedDeploymentReceipt: { read: { environmentId: request.data.environmentId,
            deploymentId: request.data.deploymentId, contentCustody: true } } };
    }
    if (verified.effectActionId !== admission.actionId || !isReadOnlyArtifactHttpPurpose(proof)) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return {};
    const artifact = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
    if (!artifact) return false;
    const scope = await readAdmittedProjectReadinessScopeInTx(db, admission);
    const content = scope.artifactContents.find(reference => encodeURIComponent(reference.contentArtifactId) === artifact[1]);
    return content ? { deploymentChildArtifactRead: { content, requesterAccountId: verified.binding.accountId } } : false;
}

async function readDeploymentBackupHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<DeploymentBackupHttpPurpose | false> {
    const admission = verified.binding.deploymentNativeAdmission;
    if (!admission || !('kind' in admission) || admission.kind !== 'restore' && admission.kind !== 'backup') return false;
    const transition = verified.signedChildPurpose.nativeTransition;
    if (admission.kind === 'restore' && admission.mode !== 'prepare' && transition
        && verified.effectActionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1) {
        // Restore publishes changed volume bindings on the incumbent generation.
        // The receipt owner selects that Link's active generation and retains its lifecycle.
        return admission.deploymentId !== undefined
            && transition.environmentId === admission.environmentId && transition.kind === 'settle'
            && (transition.state === 'succeeded' || transition.state === 'running_unverified')
            && transition.contentUpdate !== undefined && transition.expectedTargetLinkRevision === undefined
            && transition.teardownProof === undefined ? {} : false;
    }
    const copySource = admission.kind === 'restore' && admission.source.kind === 'repository'
        ? admission.source.origin : undefined;
    const destination = { environmentId: admission.environmentId, targetLinkId: admission.targetLinkId,
        secretKind: 'deployment' as const };
    const scopes = copySource ? [{ ...copySource, secretKind: 'copySourceRead' as const }, destination] : [destination];
    if (verified.signedChildPurpose.sibling.deploymentRead) {
        if (!await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)) return false;
        if (!copySource) return {};
        if (verified.effectActionId === 'projects.sources.read') {
            const source = readDeploymentSourceReadOperands(verified.binding.serverIdentityId, proof)!;
            const { readProjectSourceCustodyInTx } = await import('@/app/projects/sources/projectSourceService');
            const custody = await readProjectSourceCustodyInTx(db, source.sourceId);
            return custody ? { deploymentPreparationSourceRead: { source: custody.source, canManage: false } } : false;
        }
        const read = DeploymentActionInputSchemasV1[verified.effectActionId === 'deployments.receipts.get'
            ? 'deployments.receipts.get' : 'deployments.environments.get'].parse(proof.routeInput);
        return { acceptedDeploymentReceipt: { read: { environmentId: read.environmentId!,
            ...('deploymentId' in read ? { deploymentId: read.deploymentId } : {}), contentCustody: true } } };
    }
    if (verified.effectActionId !== verified.binding.actionId) return false;
    const method = proof.method.toUpperCase();
    const isWorkspaceListPost = method === 'POST'
        && (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list` || proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`);
    if (isWorkspaceListPost && !isDeploymentWorkspaceListHttpPurpose(verified.binding.serverIdentityId, proof)) return false;
    let parsedSecret: ReturnType<typeof EnvironmentSecretLaunchAdmissionInputV1Schema.parse> | undefined;
    let candidateScopes = scopes;
    if (method === 'POST' && !isWorkspaceListPost) {
        const secret = EnvironmentSecretLaunchAdmissionInputV1Schema.safeParse(proof.body);
        if (!secret.success) return false;
        const body = secret.data;
        if (body.serverId !== verified.binding.serverIdentityId
            || body.machineId !== admission.machineId
            || body.installationId !== admission.installationId
            || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, body)) return false;
        candidateScopes = scopes.filter(scope =>
            proof.path === `/v1/deployments/environments/${encodeURIComponent(scope.environmentId)}/secret-launch-admission`
            && body.environmentId === scope.environmentId && body.targetLinkId === scope.targetLinkId);
        if (candidateScopes.length === 0) return false;
        parsedSecret = body;
    } else if (method !== 'POST') {
        if (!isReadOnlyArtifactHttpPurpose(proof)) return false;
    }
    const environmentIds = [...new Set(candidateScopes.map(scope => scope.environmentId))];
    const targetLinkIds = [...new Set(candidateScopes.map(scope => scope.targetLinkId))];
    const [environments, links] = await Promise.all([
        environmentIds.length === 1
            ? db.deploymentEnvironment.findUnique({ where: { id: environmentIds[0]! },
                select: { id: true, projectSourceId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } })
                .then(row => (row ? [row] : []))
            : db.deploymentEnvironment.findMany({ where: { id: { in: environmentIds } },
                select: { id: true, projectSourceId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true } }),
        candidateScopes.length === 1
            ? db.deploymentTargetLink.findFirst({ where: { id: candidateScopes[0]!.targetLinkId, environmentId: candidateScopes[0]!.environmentId },
                select: { id: true, environmentId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true, activeDeploymentId: true } })
                .then(row => (row ? [row] : []))
            : db.deploymentTargetLink.findMany({ where: { id: { in: targetLinkIds }, environmentId: { in: environmentIds } },
                select: { id: true, environmentId: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true, activeDeploymentId: true } }),
    ]);
    const environmentsById = new Map(environments.map(row => [row.id, row]));
    const linksByKey = new Map(links.map(row => [`${row.environmentId}\0${row.id}`, row]));
    const loadReceipts = async (scope: (typeof scopes)[number], activeDeploymentId: string | null) => {
        if (admission.deploymentId === undefined) return [];
        // The root admitted this exact capture. Only its source Environment can
        // read it; secret delivery for the incumbent still uses its selected Link.
        const readsCapture = !copySource || scope.secretKind === 'copySourceRead';
        const captureLink = admission.kind === 'restore' && admission.source.kind === 'repository'
            ? {} : { targetLinkId: scope.targetLinkId };
        const orConditions = [
            ...(readsCapture ? [{ id: admission.deploymentId, ...captureLink }] : []),
            ...(scope.secretKind !== 'copySourceRead' && activeDeploymentId
                ? [{ id: activeDeploymentId, targetLinkId: scope.targetLinkId }] : []),
        ];
        if (orConditions.length === 0) return [];
        return db.deployment.findMany({ where: { environmentId: scope.environmentId, OR: orConditions },
            select: { id: true, contentArtifactId: true, contentHeaderVersion: true, contentBodyVersion: true, actionOperationId: true } });
    };
    const liveScopes = candidateScopes.flatMap(scope => {
        const environment = environmentsById.get(scope.environmentId);
        const link = linksByKey.get(`${scope.environmentId}\0${scope.targetLinkId}`);
        return environment && link ? [{ scope, environment, link }] : [];
    });
    if (liveScopes.length === 0) return false;
    const isEncryptionCurrentnessRead = method !== 'POST' && isAccountEncryptionCurrentnessHttpRead(proof);
    if (isWorkspaceListPost || isEncryptionCurrentnessRead) return {};
    if (parsedSecret !== undefined) {
        const materialization = parsedSecret.materialization;
        for (const { scope, link } of liveScopes) {
            // Receipt-free work reaches this branch only after Home admitted the exact managed link.
            if (admission.deploymentId === undefined) {
                if (materialization.kind === 'managedBackupRepository') {
                    return materialization.expectedRevision === admission.expectedRevision ? {} : false;
                }
                if (materialization.kind === 'dataRole' && 'targetLinkId' in materialization
                    && materialization.expectedRevision === admission.expectedRevision
                    && (admission.kind === 'restore' || admission.actionId === DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1)) return {};
                continue;
            }
            if (materialization.kind === 'dataRole') {
                if (!(scope.secretKind === 'deployment' && admission.kind === 'restore' && admission.mode === 'confirm'
                    && admission.destination?.kind === 'database' && !('targetLinkId' in materialization)
                    && materialization.service === admission.destination.service)) continue;
                const receipts = await loadReceipts(scope, link.activeDeploymentId);
                if (receipts.some(receipt => receipt.id === link.activeDeploymentId
                    && receipt.id === materialization.deploymentId)) return {};
                continue;
            }
            if (materialization.kind !== scope.secretKind) continue;
            if (materialization.kind !== 'deployment' && materialization.kind !== 'copySourceRead') continue;
            const receipts = await loadReceipts(scope, link.activeDeploymentId);
            const generation = receipts.find(receipt => receipt.id === (scope.secretKind === 'copySourceRead'
                ? admission.deploymentId : link.activeDeploymentId));
            if (generation && materialization.deploymentId === generation.id
                && materialization.actionOperationId === generation.actionOperationId) return {};
        }
        return false;
    }
    const artifact = method !== 'POST' ? /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path) : null;
    if (artifact) {
        for (const { environment, link } of liveScopes) {
            const directContent = [environment, link].find(
                (reference): reference is typeof reference & { contentArtifactId: string } =>
                    hasDeploymentReceiptContentV1(reference) && encodeURIComponent(reference.contentArtifactId) === artifact[1]);
            if (directContent) return copySource ? { deploymentChildArtifactRead: { content: directContent, requesterAccountId: verified.binding.accountId } } : {};
        }
        for (const { scope, link } of liveScopes) {
            const receipts = await loadReceipts(scope, link.activeDeploymentId);
            const receiptContent = receipts.find(
                (reference): reference is typeof reference & { contentArtifactId: string } =>
                    hasDeploymentReceiptContentV1(reference) && encodeURIComponent(reference.contentArtifactId) === artifact[1]);
            if (receiptContent) return copySource ? { deploymentChildArtifactRead: { content: receiptContent, requesterAccountId: verified.binding.accountId } } : {};
            if (!copySource) {
                let artifactId: string;
                try { artifactId = decodeURIComponent(artifact[1]); } catch { return false; }
                const admitted = await readAdmittedDeploymentScopeInTx(db, verified.binding,
                    undefined, undefined, undefined, { artifactId });
                if (admitted?.artifactIds.has(artifactId)) return {};
            }
        }
    }
    return false;
}

function readDeploymentNativeTransition(binding: ExternalActionExecutionAuthorizationBindingV1,
    effectActionId: string, proof: ExternalActionExecutionRequestProof,
    rolloutRecoveryScope?: DeploymentRolloutRecoveryScope) {
    const operation = deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission);
    const recoveryEnvironment = rolloutRecoveryScope?.environmentId;
    const effect = binding.actionId === 'deployments.receipts.observe' || binding.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1
        || binding.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1
        ? binding.actionId : recoveryEnvironment ? 'deployments.rollback' : operation ? `deployments.${operation}` : null;
    if (!effect || effectActionId !== effect
        || proof.method.toUpperCase() !== 'POST') return null;
    const transition = DeploymentTransitionInputV1Schema.safeParse(proof.body);
    if (!transition.success || transition.data.serverId !== binding.serverIdentityId
        || transition.data.machineId !== binding.machineId || transition.data.installationId !== binding.installationId) return null;
    if (recoveryEnvironment && transition.data.environmentId !== recoveryEnvironment) return null;
    if (binding.actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1 && (!binding.deploymentStopReceipt
        || transition.data.deploymentId !== binding.deploymentStopReceipt.deploymentId
        || transition.data.environmentId !== binding.environmentId
        || transition.data.expectedRevision !== binding.deploymentStopReceipt.expectedReceiptRevision + 1
        || transition.data.kind !== 'settle' || transition.data.teardownProof !== undefined
        || !['cancelled', 'succeeded', 'failed', 'outcome_unknown'].includes(transition.data.state))) return null;
    const expectedPath = `/v1/deployments/environments/${encodeURIComponent(transition.data.environmentId)}/deployments/${encodeURIComponent(transition.data.deploymentId)}/transitions`;
    return proof.path === expectedPath && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body))
        ? transition.data : null;
}

function isApiTokenOwnContentAccessHttpPurpose(verified: Pick<VerifiedExternalActionExecutionRequest, 'binding' | 'effectActionId'>,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!('credentialId' in verified.binding) || verified.effectActionId !== verified.binding.actionId) return false;
    const method = proof.method.toUpperCase();
    const exactSelfRead = method === 'GET' && proof.path === '/v1/auth/api-tokens/self' && proof.body === undefined;
    const exactOwnMaterial = method === 'POST' && proof.path === '/v1/auth/api-tokens/encryption-access'
        && sameManagedInput(proof.body, {});
    // Both token handlers resolve only the authenticated token, without a token selector or inventory.
    return (exactSelfRead || exactOwnMaterial)
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
}

export function isDeploymentNativeHttpPurpose(verified: Pick<VerifiedExternalActionExecutionRequest, 'binding' | 'effectActionId' | 'rolloutRecoveryScope'>,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (verified.binding.actionId === DEPLOYMENT_RECEIPT_OBSERVE_ACTION_ID_V1) {
        if (verified.effectActionId !== verified.binding.actionId) return false;
        if (isAccountActionHttpOperation('deployments.environments.get', proof)) {
            const read = DeploymentEnvironmentGetInputV1Schema.safeParse(proof.routeInput);
            return read.success && read.data.serverId === verified.binding.serverIdentityId
                && read.data.environmentId === verified.binding.environmentId;
        }
        if (isAccountActionHttpOperation('deployments.receipts.get', proof)) {
            const read = DeploymentActionInputSchemasV1['deployments.receipts.get'].safeParse(proof.routeInput);
            return read.success && read.data.serverId === verified.binding.serverIdentityId
                && read.data.environmentId === verified.binding.environmentId;
        }
        return isReadOnlyArtifactHttpPurpose(proof)
            || readDeploymentNativeTransition(verified.binding, verified.effectActionId, proof) !== null;
    }
    if (isDeploymentDomainChildActionIdV1(verified.binding.actionId)) {
        return verified.effectActionId === verified.binding.actionId && isReadOnlyArtifactHttpPurpose(proof);
    }
    const recoveryEnvironment = verified.rolloutRecoveryScope?.environmentId;
    const root = recoveryEnvironment ? 'deployments.rollback'
        : (verified.binding.actionId === 'deployments.templates.instantiate' || verified.binding.actionId === 'deployments.environments.create')
        && deploymentOperationForRootActionV1(verified.binding.actionId, verified.binding.deploymentPreparationAdmission) === 'deploy'
        ? 'deployments.deploy' : verified.binding.actionId;
    const schema = deploymentNativeAdmissionInputSchema(root);
    if (!schema || !isDeploymentActionIdV1(root) || verified.effectActionId !== root) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (isReadOnlyArtifactHttpPurpose(proof)) return !recoveryEnvironment;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    const method = proof.method.toUpperCase();
    if (method === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated') return !recoveryEnvironment && root !== 'deployments.teardown';
    if (method !== 'POST' || url.search !== '') return false;
    if (url.pathname === '/v1/artifacts') {
        // Native publication is admitted against its exact shared-mint scope
        // by the existing preparation owner, never by Account/kind ownership.
        return false;
    }
    if (url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list` || url.pathname === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`) {
        return !recoveryEnvironment && root !== 'deployments.teardown' && isDeploymentWorkspaceListHttpPurpose(verified.binding.serverIdentityId, proof);
    }
    const admission = schema.safeParse(proof.body);
    if (admission.success && admission.data.serverId === verified.binding.serverIdentityId) {
        if (recoveryEnvironment && admission.data.environmentId !== recoveryEnvironment) return false;
        const transport = getActionSpec(root).serverTransport;
        if (!transport) return false;
        const bound = bindHomeDomainHttpRequestV1({ transport, inputSchema: schema, input: admission.data });
        return bound.path === proof.path && sameManagedInput(bound.body, proof.body)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
    }
    return readDeploymentNativeTransition(verified.binding, verified.effectActionId, proof, verified.rolloutRecoveryScope) !== null;
}

/** Authorize the private Own Server review for the signed controller or its admitted builder. */
async function readDeploymentNativeReviewHttpPurpose(verified: Pick<VerifiedExternalActionExecutionRequest,
    'binding' | 'effectActionId' | 'rolloutRecoveryScope' | 'deploymentChildRouting'>,
    proof: ExternalActionExecutionRequestProof): Promise<boolean | null> {
    if (proof.method.toUpperCase() !== 'POST'
        || !/^\/v1\/deployments\/environments\/[^/?#]+\/secret-launch-admission$/u.test(proof.path)) return null;
    const { binding, effectActionId, rolloutRecoveryScope, deploymentChildRouting } = verified;
    const operation = deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission);
    if (!operation) return null;
    const builder = deploymentChildRouting?.kind === 'prepare' && operation === 'deploy'
        && deploymentChildRouting.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1 && !proof.deploymentChildExecution?.archiveOrigin
        ? deploymentChildRouting : undefined;
    if (proof.deploymentChildExecution && !builder) return null;
    const review = EnvironmentSecretLaunchAdmissionInputV1Schema.safeParse(proof.body);
    if (!review.success || review.data.materialization.kind !== 'review') return null;
    const recipient = builder ?? binding;
    if (effectActionId !== recipient.actionId && !rolloutRecoveryScope || review.data.serverId !== binding.serverIdentityId
        || review.data.machineId !== recipient.machineId || review.data.installationId !== recipient.installationId
        || builder && review.data.targetLinkId !== builder.input.targetLinkId
        || proof.path !== `/v1/deployments/environments/${encodeURIComponent(review.data.environmentId)}/secret-launch-admission`
        || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, review.data)) return false;
    // Native roots carry their minted candidate. Create and Template can only
    // project it once their already-admitted Environment has been allocated.
    const candidate = rolloutRecoveryScope
        ? (await readFailedDeploymentRolloutForRecoveryInTx(db, binding, proof.reviewedChild))?.scope
        : binding.deploymentCandidatePublication
            ?? (operation === 'deploy' ? (await readAdmittedDeploymentCandidatePublicationInTx(db, binding))?.scope : undefined);
    return candidate !== undefined && review.data.environmentId === candidate.environmentId
        && review.data.materialization.contentArtifactId === candidate.contentArtifactId;
}

/** A signed root spends its declared operation and required preparation reads. */
async function isProjectSessionDefaultsHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const selection = verified.binding.projectSessionDefaultsAdmission;
    const effect = verified.effectActionId;
    if (isSessionSpawnHomeDefaultsReadEffectV1(verified.binding.actionId, effect)) {
        return isAccountActionHttpOperation(effect, proof)
            && sameManagedInput(proof.routeInput ?? proof.body, { projection: 'session_defaults' });
    }
    if (!selection) return false;
    if (effect === PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1 && verified.binding.actionId === PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1) {
        const read = proof.method.toUpperCase() === 'POST' && proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`
            ? ProjectAccountRowReadRequestV1Schema.safeParse(proof.body) : null;
        return Boolean(selection.projectRef && read?.success && sameManagedInput(read.data, {
            key: { kind: 'project-session-defaults', ...selection.projectRef },
        }) && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, read.data)));
    }
    if (effect === PROJECT_SOURCE_READ_ACTION_ID_V1) {
        const source = readDeploymentSourceReadOperands(verified.binding.serverIdentityId, proof);
        return Boolean(selection.sourceRef && source && sameManagedInput(source, selection.sourceRef));
    }
    if (effect === 'home.governance.get') {
        return isAccountActionHttpOperation(effect, proof)
            && sameManagedInput(proof.routeInput ?? proof.body, { projection: 'session_defaults' });
    }
    if (effect !== 'teams.get' || !isAccountActionHttpOperation(effect, proof)) return false;
    const teamRead = getActionSpec(effect).inputSchema.safeParse(proof.routeInput ?? proof.body);
    if (!teamRead.success) return false;
    // Source custody supplies only the linked owner's identity. The Source and
    // Team routes retain their existing requester admission; no policy is read here.
    const { readProjectSourceOwnerInTx } = await import('@/app/projects/sources/projectSourceService');
    const owner = selection.sourceRef && !selection.primaryTeamId
        ? await readProjectSourceOwnerInTx(db, selection.sourceRef.sourceId) : null;
    const teamId = resolveManagedSessionDefaultsTeamId({ primaryTeamId: selection.primaryTeamId,
        sharedTeamIds: selection.sharedTeamIds,
        ...(owner && selection.sourceRef ? { projectSourceDefaults: {
            sourceId: selection.sourceRef.sourceId, owner, defaults: null,
        } } : {}),
    });
    return teamId !== null && teamRead.data.teamId === teamId;
}

/** The keyholding client signs native codec phases; resource routes retain access and CAS. */
function isCollectionSharingHttpPurpose(actionId: string, proof: ExternalActionExecutionRequestProof): boolean {
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (proof.method.toUpperCase() !== 'POST'
        || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
    const readsRow = actionId === collectionSharingIds.get || actionId === collectionSharingIds.put
        || actionId === collectionSharingIds.setGrant;
    const repairsRecipientKeys = actionId === collectionSharingIds.get || actionId === collectionSharingIds.list;
    const schema = proof.path === PLUGIN_COLLECTION_CONTRACT_HTTP_PATH_V1 ? PluginCollectionContractReadRequestV1Schema
        : proof.path === collectionSharingPaths.get && readsRow ? PluginCollectionSharingGetRequestV1Schema
        : proof.path === collectionSharingPaths.sharedWithMe && actionId === collectionSharingIds.list ? PluginCollectionSharingListRequestV1Schema
        : proof.path === collectionSharingPaths.put && actionId === collectionSharingIds.put ? PluginCollectionSharingPutRequestV1Schema
        : proof.path === collectionSharingPaths.grants && actionId === collectionSharingIds.listGrants ? PluginCollectionSharingAddressV1Schema
        : proof.path === collectionSharingPaths.setGrant && actionId === collectionSharingIds.setGrant ? PluginCollectionSharingSetGrantRequestV1Schema
        : proof.path === collectionSharingPaths.revokeGrant && actionId === collectionSharingIds.revokeGrant ? PluginCollectionSharingRevokeGrantRequestV1Schema
        : proof.path === collectionSharingPaths.census && (repairsRecipientKeys || actionId === collectionSharingIds.setGrant)
            ? PluginCollectionSharingCensusRequestV1Schema
        // Existing E2EE editor reads repair missing recipient envelopes; this
        // grants no writer claim or permission to replace row content/shares.
        : proof.path === collectionSharingPaths.commitKeys && repairsRecipientKeys ? PluginCollectionSharingCommitKeysRequestV1Schema
        : null;
    return schema?.safeParse(proof.body).success === true;
}

/** The signed media request spends only its admitted bundled Action role; Home retains the credential. */
function isInvokedKlipyHttpPurpose(execution: Pick<VerifiedExternalActionExecutionRequest, 'binding' | 'effectActionId' | 'reviewedChildAdmission'>, proof: ExternalActionExecutionRequestProof): boolean | null {
    const request = readKlipyHomeMediaRequestV1(proof.path);
    if (!request) return null;
    const { inputSchema, method, reviewedChildRole } = request;
    const actionId = request.actionId(klipyManifest);
    const { binding, effectActionId } = execution;
    const invokedRoot = effectActionId === binding.actionId && binding.contributedActionId === actionId;
    const reviewedChild = effectActionId === actionId && execution.reviewedChildAdmission?.actionId === actionId
        && execution.reviewedChildAdmission.role === reviewedChildRole;
    if (binding.actionId !== ACTION_INVOKE_ACTION_ID_V1 || (!invokedRoot && !reviewedChild)
        || proof.method.toUpperCase() !== method) return false;
    const parsed = inputSchema.safeParse(proof.body);
    return parsed.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, parsed.data));
}

/**
 * A token action.invoke root spends its invoked plugin's own Data on the
 * requester's Account: Collection get/query/mutate/forget, its Account KV
 * row, and the currentness read that keys them. Writer claims stay with the
 * installed Account's declaration owner, which a token root never drives.
 * Mint derived contributedActionId; the Data routes keep Account scope,
 * contract access and CAS. Account-authenticated roots use their bearer.
 * Plugin Account Data is Account-wide, like Project rows, so a
 * target-restricted grant is refused with the typed scope cause; the
 * currentness read is not Account Data and stays admitted. Null when the
 * request is not this purpose.
 */
function isInvokedPluginDataHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): boolean | null {
    const { binding } = verified;
    const invoked = binding.actionId === ACTION_INVOKE_ACTION_ID_V1 && verified.effectActionId === binding.actionId
        && !('authentication' in binding) && binding.contributedActionId !== undefined
        ? parseQualifiedPluginActionId(binding.contributedActionId) : null;
    if (!invoked) return null;
    const method = proof.method.toUpperCase();
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const admitted = isInvokedPluginAccountDataRequest(invoked.pluginId, method, proof);
    if (!admitted) return null;
    return isTargetRestrictedTokenBinding(binding) ? refuseScopedTokenGrant(proof, 'target_not_granted') : true;
}

/** A saved-query run opens its own Workbench revision and connection rows through the Collection access owner. */
function isAnalyticsWorkbenchHttpRead(binding: ExternalActionExecutionAuthorizationBindingV1, effectActionId: string,
    proof: ExternalActionExecutionRequestProof): boolean {
    if ('authentication' in binding || binding.actionId !== ACTION_INVOKE_ACTION_ID_V1
        || effectActionId !== DATABASE_STATEMENT_RUN_ACTION_ID_V1
        || proof.method.toUpperCase() !== 'POST' || proof.path !== PLUGIN_COLLECTION_GET_HTTP_PATH_V1) return false;
    const source = binding.contributedActionId && parseQualifiedPluginActionId(binding.contributedActionId);
    if (!source || source.pluginId !== ANALYTICS_VIEWS_PLUGIN_ID
        || (source.localId !== ANALYTICS_VIEW_ACTION_IDS.read && source.localId !== WORKFLOW_METRIC_SERIES_PLUGIN_ACTION_V1.localId)) return false;
    const get = PluginCollectionGetRequestV1Schema.safeParse(proof.body);
    return get.success && get.data.pluginId === DATABASE_PLUGIN_ID_V1
        && (get.data.collectionId === SAVED_DATABASE_QUERY_COLLECTION_ID_V1 || get.data.collectionId === DATABASE_CONNECTION_COLLECTION_ID_V1)
        && get.data.readerContext.pluginId === get.data.pluginId && get.data.readerContext.collectionId === get.data.collectionId
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, get.data));
}

/**
 * Artifact effects beyond a root's own reads: a person's or token's own admitted create root, held or
 * approved (a remote assistant's OAuth grant is restricted), or a token-invoked plugin's ordinary Artifact
 * child. Tokens keep their target scope; Artifact routes retain access and revision checks.
 */
function isOwnArtifactHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): boolean | null {
    const { binding, effectActionId } = verified;
    if ('authentication' in binding) {
        if (binding.actionId !== ARTIFACT_CREATE_ACTION_ID_V1 || effectActionId !== ARTIFACT_CREATE_ACTION_ID_V1) return null;
        // A shared Session's root is its owner's; a guest who sent the message stands only in the attribution.
        const sender = binding.sessionActionOrigin?.actionRequestAttributionV1?.requester;
        if (sender && sender.accountId !== binding.accountId) return false;
        const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
        const owner = create.success ? create.data.owner : undefined;
        return isOrdinaryArtifactCreateHttpPurpose(proof)
            && (owner === undefined || owner.kind === 'account' && owner.accountId === binding.accountId);
    }
    const read = readTokenArtifactReadHttpPurpose(effectActionId);
    const invokedChild = binding.actionId === ACTION_INVOKE_ACTION_ID_V1 && !!binding.contributedActionId
        && (read !== null || effectActionId === 'artifact.create' || effectActionId === 'artifact.update');
    // An unrestricted PAT keeps its Account route rights below.
    const ownCreate = binding.actionId === 'artifact.create' && effectActionId === 'artifact.create'
        && isApiTokenGrantRestrictedV1(binding.grant);
    if (!invokedChild && !ownCreate) return null;
    // Admission decided this root's grant and target scope (a target-restricted token's create never mints),
    // so no second check. Home holds only the envelope digest (E2EE bodies are ciphertext): the installed
    // daemon executes the create it admitted.
    if (ownCreate) return isOrdinaryArtifactCreateHttpPurpose(proof);
    if (isTargetRestrictedTokenBinding(binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
    // A read spends only its own Artifact transport and needs no grant of its own: a token that may run
    // only this one plugin Action still lets the plugin read the requester's documents. The caller gets
    // only that Action's answer, the Artifact routes keep per-record access, and a write needs its own grant.
    if (read) return read(proof);
    const admission = evaluateApiTokenGrantV1({ grant: binding.grant, actionId: effectActionId });
    if (!admission.ok) return refuseScopedTokenGrant(proof, admission.reason);
    if (verified.reviewedChildAdmission?.role !== 'actions.execute') return false;
    if (effectActionId === 'artifact.update') return proof.method.toUpperCase() === 'GET' && isArtifactRecipientKeyPreparationHttpPurpose(proof)
        || isArtifactJsonUpdateHttpPurpose(proof, true);
    return isOrdinaryArtifactCreateHttpPurpose(proof);
}

/** The Artifact reads an invoked plugin child may sign, each bound to its own Action transport. */
function readTokenArtifactReadHttpPurpose(effectActionId: string): ((proof: ExternalActionExecutionRequestProof) => boolean) | null {
    switch (effectActionId) {
        case 'artifact.get': return isArtifactGetHttpPurpose;
        case 'artifact.list': return isArtifactListHttpPurpose;
        case 'artifact.access.grants.list': return isArtifactGrantsReadHttpPurpose;
        default: return null;
    }
}

/** The request signs the exact Team. The Artifact route owns requester membership and create admission. */
function isTeamArtifactCreateRecipientRead(proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
        || !proof.path.startsWith(`${TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1}?`)) return false;
    const target = new URL(proof.path, 'http://home.invalid');
    const query = TeamArtifactCreateRecipientsQueryV1Schema.safeParse({ teamId: target.searchParams.get('teamId') });
    return query.success && proof.path === `${TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1}?${new URLSearchParams(query.data)}`
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, query.data));
}

/** One ordinary Artifact create: never a Review round or an approval Ask. */
function isOrdinaryArtifactCreateHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    if (isAccountEncryptionCurrentnessHttpRead(proof) || isTeamArtifactCreateRecipientRead(proof)) return true;
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/artifacts') return false;
    const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
    return create.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, create.data))
        && create.data.reviewMetadata === undefined && create.data.approvalState === undefined && create.data.approvalSessionId === undefined;
}

function isAccountSettingsHttpRead(proof: ExternalActionExecutionRequestProof): boolean {
    return proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v2/account/settings';
}

/**
 * Account settings and approval profiles are Account-wide, outside any named Machine or Session. A
 * target-restricted token's policy or settings read gets the typed scope cause; an unrestricted token keeps
 * its ordinary Account route rights below. Null when the request is not this read.
 */
function readTargetRestrictedTokenSettingsReadRefusal(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): false | null {
    const root = verified.binding.actionId;
    if (root !== ACTION_POLICY_GET_ACTION_ID && root !== SETTINGS_GET_ACTION_ID_V1) return null;
    if (verified.effectActionId !== root || !isTargetRestrictedTokenBinding(verified.binding)) return null;
    const method = proof.method.toUpperCase();
    const profileRead = root === ACTION_POLICY_GET_ACTION_ID && (method === 'POST' && proof.path === '/v1/artifacts/read'
        || method === 'GET' && proof.body === undefined && new URL(proof.path, 'http://home.invalid').pathname === '/v1/artifacts');
    return isAccountSettingsHttpRead(proof) || profileRead ? refuseScopedTokenGrant(proof, 'target_not_granted') : null;
}

/** The invoked plugin's own Account KV row or Collection get/query/mutate/forget request. */
function isInvokedPluginAccountDataRequest(pluginId: string, method: string, proof: ExternalActionExecutionRequestProof): boolean {
    const kvPluginId = readPluginAccountStorageHttpPathPluginId(proof.path);
    if (method === 'GET') {
        return proof.body === undefined && kvPluginId === pluginId
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { pluginId: kvPluginId }));
    }
    if (method !== 'POST') return false;
    if (kvPluginId !== null) {
        const write = PluginAccountStorageMutationRequestV1Schema.safeParse(proof.body);
        return kvPluginId === pluginId && write.success
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { ...write.data, pluginId: kvPluginId }));
    }
    if (proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
    const collection = proof.path === PLUGIN_COLLECTION_GET_HTTP_PATH_V1 ? PluginCollectionGetRequestV1Schema.safeParse(proof.body)
        : proof.path === PLUGIN_COLLECTION_QUERY_HTTP_PATH_V1 ? PluginCollectionQueryRequestV1Schema.safeParse(proof.body)
        : proof.path === PLUGIN_COLLECTION_MUTATION_HTTP_PATH_V1 ? PluginCollectionMutationRequestV1Schema.safeParse(proof.body)
        : proof.path === PLUGIN_COLLECTION_FORGET_HTTP_PATH_V1 ? PluginCollectionForgetRequestV1Schema.safeParse(proof.body)
        : null;
    return collection?.success === true && collection.data.pluginId === pluginId;
}

/** The signed History root opens only its evidence and its actor-scoped derived records. */
function isUsageHistoryHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): boolean {
    const { binding, effectActionId } = verified;
    if (effectActionId !== binding.actionId || !('authentication' in binding) || !verified.boundMachineSigned) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    const method = proof.method.toUpperCase();
    if (method === 'POST') {
        const schema = proof.path === USAGE_SESSION_EVIDENCE_PATH ? UsageSessionEvidenceRequestSchema
            : proof.path === accountUsageRoutePaths.analyticsQuery ? UsageAnalyticsQueryRequestSchema : undefined;
        return schema?.safeParse(proof.body).success === true
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
    }
    const sessionId = proof.sessionRouteTarget?.sessionId;
    if (!sessionId) return false;
    if (method === 'PUT' && proof.path === `/v2/sessions/${encodeURIComponent(sessionId)}/system-records`) {
        const record = SessionSystemRecordStoredUpsertRequestSchema.safeParse(proof.body);
        return record.success && isUsageSessionFactRecordAddress(record.data.address);
    }
    if (method !== 'GET' || proof.body !== undefined) return false;
    const beforeSeq = new URLSearchParams(proof.path.split('?')[1]).get('beforeSeq');
    if (!beforeSeq || !/^\d+$/.test(beforeSeq) || !Number.isSafeInteger(Number(beforeSeq))) return false;
    return proof.path === buildSessionMessagesPath({ sessionId, scope: 'all', roles: ['user', 'agent', 'event'], beforeSeq: Number(beforeSeq) });
}

/** The sharer's own encrypted record that a share Action keeps. */
function readShareRecordKvKey(actionId: string): string | null {
    switch (actionId) {
        case TEAM_CREDENTIAL_CREATE_ACTION_ID_V1:
        case TEAM_CREDENTIAL_UPDATE_ACTION_ID_V1:
        case TEAM_CREDENTIAL_DELETE_ACTION_ID_V1: return TEAM_CREDENTIAL_SHARES_KV_KEY_V1;
        case "secrets.shared.create":
        case "secrets.shared.promote":
        case "secrets.shared.grants.set": return buildItemSharesKvKeyV1("saved_secret");
        case ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1:
        case ARTIFACT_ACCESS_GRANTS_REMOVE_ACTION_ID_V1:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.create:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.setGrant:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.removeGrant:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.previewPlacement:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.setPlacement:
        case SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.reparent:
        // A Project's audience reads its setup and deployments, which are Artifacts.
        case "projects.sources.create":
        case "projects.sources.update":
        // Who may deploy an Environment reads its content, which is an Artifact too.
        case "deployments.environments.create":
        case "deployments.environments.update": return buildItemSharesKvKeyV1("artifact");
        case "discussion.create":
        case "discussion.invite":
        case "discussion.participant.remove":
        case "discussion.access.grants.set":
        case "discussion.access.grants.remove": return buildItemSharesKvKeyV1("discussion");
        case collectionSharingIds.list:
        case collectionSharingIds.get:
        case collectionSharingIds.setGrant:
        case collectionSharingIds.revokeGrant: return buildItemSharesKvKeyV1("collection");
        default: return null;
    }
}

/** A share Action, also one that a second opinion or a comment on a Document asks for, keeps the sharer's own encrypted record, and only on their own computer. */
function isShareRecordHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): boolean {
    const { binding, effectActionId } = verified;
    const key = readShareRecordKvKey(effectActionId);
    if (binding.accountId !== binding.custodianAccountId || key === null
        || effectActionId !== binding.actionId && !verified.signedChildPurpose.sibling.secondOpinion
            && !verified.signedChildPurpose.sibling.docDiscussion) return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
    if (proof.method.toUpperCase() === 'GET') return proof.body === undefined && proof.path === `/v1/kv/${encodeURIComponent(key)}`
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { key }));
    // A preview and a delivery to a later Team member only read the record.
    if (binding.actionId === SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.previewPlacement
        || binding.actionId === collectionSharingIds.list || binding.actionId === collectionSharingIds.get) return false;
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/kv'
        || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
    const request = KvMutationRequestSchema.safeParse(proof.body);
    return request.success && request.data.mutations.length === 1 && request.data.mutations[0]!.key === key;
}

function isUsageCoachSuppressionsHttpRead(proof: ExternalActionExecutionRequestProof): boolean {
    const key = USAGE_COACH_SUPPRESSIONS_KV_KEY;
    return proof.method.toUpperCase() === 'GET' && proof.body === undefined
        && proof.path === `/v1/kv/${encodeURIComponent(key)}`
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { key }));
}

/** The Triage create Action can insert a new Task and atomically update its own Account index. */
function isInvokedTriageTaskCreateHttpPurpose(verified: VerifiedSignedChildRequest, proof: ExternalActionExecutionRequestProof): boolean | null {
    const { binding, effectActionId } = verified;
    if (binding.actionId !== ACTION_INVOKE_ACTION_ID_V1 || 'authentication' in binding
        || binding.contributedActionId !== 'happier.triage/actions/tasks/create-v1'
        || effectActionId !== 'tasks.internal.create') return null;
    if (verified.boundMachineSigned !== true) return false;
    if (isTargetRestrictedTokenBinding(binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
    const grant = evaluateApiTokenGrantV1({ grant: binding.grant, actionId: binding.actionId,
        contributedQualifiedId: binding.contributedActionId });
    if (!grant.ok) return refuseScopedTokenGrant(proof, grant.reason);
    if (isAccountEncryptionCurrentnessHttpRead(proof))
        return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
    if (proof.method.toUpperCase() === 'GET' && proof.path === '/v1/kv/todo.index' && proof.body === undefined)
        return proof.routeInput === undefined || sameManagedInput(proof.routeInput, { key: 'todo.index' });
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/kv'
        || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
    const request = KvMutationRequestSchema.safeParse(proof.body);
    if (!request.success || request.data.mutations.length !== 2) return false;
    const [row, index] = request.data.mutations;
    return row!.key.startsWith('todo.') && z.uuid().safeParse(row!.key.slice('todo.'.length)).success
        && row!.value !== null && row!.version === -1
        && index!.key === 'todo.index' && index!.value !== null && Number.isInteger(index!.version) && index!.version >= -1;
}

/** An initial Review resolves its Project across source namespaces; no other row kind or namespace choice crosses. */
function isReviewSourceRowsHttpPurpose(proof: ExternalActionExecutionRequestProof): boolean {
    const rows = ProjectAccountRowListRequestV1Schema.safeParse(proof.body);
    return proof.method.toUpperCase() === 'POST' && rows.success && rows.data.serverId === undefined
        && rows.data.includeAuthoringSession === undefined && rows.data.kinds?.length === 2
        && rows.data.kinds.includes('workspace-ref') && rows.data.kinds.includes('project-organization')
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, rows.data));
}

/** The stored record a path names is a Review. An update may change a kind, so the request's own kind doesn't decide. */
async function isStoredReviewHttpPath(path: string): Promise<boolean> {
    const record = await db.artifact.findUnique({ where: { id: decodeURIComponent(path.split('/')[3]!), deletedAt: null }, select: { kind: true } });
    return record !== null && decodeArtifactKindV1(record.kind).kindHint === REVIEW_ARTIFACT_KIND_V1;
}

/** One Review record write; the Artifact route retains requester access, mode and revision CAS. */
async function isReviewRecordWriteHttpPurpose(proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const body = proof.body !== null && typeof proof.body === 'object' && !Array.isArray(proof.body)
        ? proof.body as Readonly<Record<string, unknown>> : null;
    if (body?.reviewMetadata === undefined || decodeArtifactKindV1(body.kind).kindHint !== REVIEW_ARTIFACT_KIND_V1) return false;
    if (proof.method.toUpperCase() === 'POST' && proof.path === '/v1/artifacts') {
        const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
        return create.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, create.data));
    }
    return isArtifactJsonUpdateHttpPurpose(proof) && await isStoredReviewHttpPath(proof.path);
}

/**
 * A Review comment Action's own calls: the Review whose key opens its comments, the comments, and one change prepared
 * for exactly this Action. A commit carries the receipt of that prepared change. The routes keep the requester's access.
 */
async function isReviewCommentHttpPurpose(actionId: string, proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (readArtifactGetHttpPurpose(proof) !== null) return await isStoredReviewHttpPath(proof.path);
    const { pathname } = new URL(proof.path, 'http://home.invalid');
    if (proof.method.toUpperCase() === 'GET') return proof.body === undefined
        && (/^\/v1\/reviews\/comments\/[^/]+$/u.test(pathname) || actionId === 'reviews.comments.list' && pathname === '/v1/reviews/comments');
    if (proof.method.toUpperCase() !== 'POST') return false;
    if (proof.path === '/v1/reviews/comments/mutations/commit') return ReviewCommentCommitMutationRequestV1Schema.safeParse(proof.body).success;
    if (proof.path !== '/v1/reviews/comments/mutations/prepare') return false;
    const change = ReviewCommentPrepareMutationRequestV1Schema.safeParse(proof.body);
    return change.success && change.data.mutation.actionId === actionId;
}

async function isAccountActionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof, snapshotBatch: SessionReadBatchRequestV1 | null): Promise<boolean | null> {
    if (verified.signedChildPurpose.klipyMediaPurpose !== null) return verified.signedChildPurpose.klipyMediaPurpose;
    const root = verified.binding.actionId;
    if (verified.binding.discussionTask !== undefined) return isTaskDiscussionActionHttpPurpose(verified, proof);
    if (root === USAGE_HISTORY_ACTION_IDS.read) return isUsageHistoryHttpPurpose(verified, proof);
    if (root === CONNECTED_SERVICES_QUOTA_REFRESH_ACTION_ID_V1) {
        if (verified.effectActionId !== root) return false;
        const method = proof.method.toUpperCase();
        if (method === 'POST' && proof.path === '/v4/connect/qualified/quotas/refresh') {
            // The installed executor already qualified the selected Machine.
            // The refresh route still owns the requester's connected record.
            const request = QualifiedConnectedAccountQuotaQueryV4Schema.safeParse(proof.body);
            return request.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, request.data));
        }
        if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        // The root commits to the invocation envelope. The executor opens its scope and connected-account selection.
        // Home scopes each Account route to the signed requester.
        if (proof.path === ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1 && isAccountEncryptionCurrentnessHttpRead(proof)
            || isAccountSettingsHttpRead(proof)) return true;
        if (method === 'POST' && proof.path === '/v4/connect/qualified/provider-account-usage') {
            const request = QualifiedProviderAccountUsageWriteV4Schema.safeParse(proof.body);
            return request.success && request.data.source.bindingKind === 'account'
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, request.data));
        }
        if (method !== 'GET' || proof.body !== undefined) return false;
        const groupQuery = /^\/v4\/connect\/qualified\/groups\?service=[^&#]+$/u;
        if (!groupQuery.test(proof.path)) return false;
        const service = new URLSearchParams(proof.path.slice(proof.path.indexOf('?') + 1)).get('service');
        try {
            parseQualifiedConnectedAccountV4StructuredQueryValue(QualifiedConnectedAccountServiceRefSchema, service);
            return proof.routeInput === undefined || sameManagedInput(proof.routeInput, { service });
        } catch {
            return false;
        }
    }
    if (root === STORE_ADOPT_ACTION_ID_V1) {
        // The bound executor opens the pinned listing. The Artifact route owns the scoped write.
        // Its optional search hint is not part of the signed create purpose.
        if (verified.effectActionId !== ARTIFACT_CREATE_ACTION_ID_V1
            || !verified.signedChildPurpose.sibling.declaredEffect || !verified.boundMachineSigned) return false;
        if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        return isOrdinaryArtifactCreateHttpPurpose(proof);
    }
    const crewPurpose = await readCrewHttpPurpose(verified, proof);
    if (crewPurpose !== null) return crewPurpose;
    if (root === REPORTS_BOARD_DIGEST_ACTION_ID_V1) {
        // The keyholding host follows the admitted Board operand and captures its Widgets.
        // Home restricts the signed purpose to these Artifact kinds. The existing routes
        // still own requester access, publication, and one-time render disclosure.
        // The declared child is how a Data View Widget reads its View, and only that.
        const readsView = verified.effectActionId === ARTIFACT_GET_ACTION_ID_V1 && verified.signedChildPurpose.sibling.declaredEffect;
        if (verified.effectActionId !== root && !readsView || !verified.boundMachineSigned || verified.target.kind !== 'machine') return false;
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        const artifactId = readArtifactGetHttpPurpose(proof);
        if (artifactId) {
            const artifact = await db.artifact.findUnique({ where: { id: artifactId, deletedAt: null }, select: { kind: true } });
            const { kindHint } = decodeArtifactKindV1(artifact?.kind);
            if (readsView) return kindHint === ANALYTICS_VIEW_ARTIFACT_KIND_V1;
            return kindHint === WORK_BOARD_ARTIFACT_KIND_V1 || kindHint === WIDGET_DEFINITION_ARTIFACT_KIND_V1;
        }
        if (readsView || proof.method.toUpperCase() !== 'POST'
            || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, proof.body)) return false;
        if (proof.path === REPORT_SNAPSHOT_RENDER_PATH_V1) return ReportSnapshotRenderRequestV1Schema.safeParse(proof.body).success;
        if (proof.path !== '/v1/artifacts') return false;
        const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
        return create.success && decodeArtifactKindV1(create.data.kind).kindHint === REPORT_SNAPSHOT_ARTIFACT_KIND_V1
            && create.data.reviewMetadata === undefined && create.data.approvalState === undefined
            && create.data.approvalSessionId === undefined;
    }
    // The admitted spawn already bound the Team operand. The catalog route owns
    // requester membership, sign-in qualification and disclosure.
    if (verified.signedChildPurpose.sibling.spawnTeamCredentialCatalog) return true;
    if (verified.signedChildPurpose.sibling.connectedCredentialPromotion) return verified.boundMachineSigned === true;
    if (isPluginCollectionSharingActionIdV1(root))
        return verified.effectActionId === root && (isCollectionSharingHttpPurpose(root, proof) || isShareRecordHttpPurpose(verified, proof));
    if (verified.signedChildPurpose.analyticsWorkbenchRead && !('authentication' in verified.binding)) {
        if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        const admission = evaluateApiTokenGrantV1({ grant: verified.binding.grant, actionId: ACTION_INVOKE_ACTION_ID_V1,
            contributedQualifiedId: DATABASE_STATEMENT_RUN_ACTION_ID_V1 });
        return admission.ok || refuseScopedTokenGrant(proof, admission.reason);
    }
    const invokedTaskCreate = isInvokedTriageTaskCreateHttpPurpose(verified, proof);
    if (invokedTaskCreate !== null) return invokedTaskCreate;
    const invokedPluginData = isInvokedPluginDataHttpPurpose(verified, proof);
    if (invokedPluginData !== null) return invokedPluginData;
    const ownArtifact = isOwnArtifactHttpPurpose(verified, proof);
    if (ownArtifact !== null) return ownArtifact;
    const scopedSettingsRead = readTargetRestrictedTokenSettingsReadRefusal(verified, proof);
    if (scopedSettingsRead !== null) return scopedSettingsRead;
    if (verified.signedChildPurpose.sibling.projectSetupSet) {
        // The keyholding host checked decoded root operands once before issuing
        // this signed child. Home keeps each Source/Artifact access decision.
        const child = verified.effectActionId;
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        if (child === PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1.sourceRead)
            return isSelectedProjectSourceReadHttpPurpose(verified.binding.serverIdentityId, proof);
        if (child === PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1.artifactRead)
            return readArtifactGetHttpPurpose(proof) !== null
                || /^\/v1\/artifacts\/[^/?#]+\?/u.test(proof.path) && isProjectSourceSetupPreparationHttpPurpose(proof);
        if (child === PROJECT_SETUP_SET_CHILD_ACTION_IDS_V1.artifactCreate) {
            if (proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/account/encryption') return true;
            if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v1/artifacts') return false;
            const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
            return create.success && create.data.kind === PROJECT_SETUP_ARTIFACT_STORED_KIND_V1
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
        }
        return false;
    }
    if (root === PROJECT_SESSION_DEFAULTS_GET_ACTION_ID_V1
        || verified.signedChildPurpose.sibling.projectSessionDefaults)
        return isProjectSessionDefaultsHttpPurpose(verified, proof);
    if (isMachinePresetFiniteOperationActionIdV1(root)) {
        const admission = verified.binding.presetPreparationAdmission;
        if (!admission || verified.effectActionId !== root) return false;
        // Archive reads the original private binding's Machine facts using the
        // same requester. The Machine reader retains its ordinary visibility.
        if (root === MACHINE_PRESET_ARCHIVE_ACTION_ID_V1 && proof.method.toUpperCase() === 'GET' && proof.body === undefined) {
            const path = /^\/v1\/machines\/([^/?#]+)$/u.exec(proof.path);
            if (path) {
                try {
                    const id = decodeURIComponent(path[1]);
                    return id.length > 0 && path[1] === encodeURIComponent(id)
                        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, { id }));
                } catch { return false; }
            }
        }
        if (isAccountActionHttpOperation('machines.presets.get', proof)) {
            const read = MachinePresetActionInputSchemasV1['machines.presets.get'].safeParse(proof.body);
            return read.success && read.data.homeId === admission.homeId && read.data.id === admission.id;
        }
        if (isAccountActionHttpOperation('machines.presets.update', proof)) {
            const write = MachinePresetActionInputSchemasV1['machines.presets.update'].safeParse(proof.body);
            return write.success && write.data.homeId === admission.homeId && write.data.id === admission.id;
        }
        if (root !== MACHINE_PRESET_ARCHIVE_ACTION_ID_V1 || !isAccountActionHttpOperation(root, proof)) return false;
        const archive = MachinePresetActionInputSchemasV1[root].safeParse(proof.body);
        return archive.success && archive.data.homeId === admission.homeId && archive.data.id === admission.id;
    }
    if (root === MACHINE_ISOLATION_SET_ACTION_ID_V1) {
        const preset = MachinePresetActionInputSchemasV1['machines.presets.get'].safeParse(proof.body);
        // The receiving installed host opens only its configured references.
        // Preset transport still owns requester Account and content access.
        return verified.effectActionId === root && preset.success
            && preset.data.homeId === verified.binding.serverIdentityId
            && isAccountActionHttpOperation('machines.presets.get', proof);
    }
    if (isShareRecordHttpPurpose(verified, proof)) return true;
    const retainedCredentialLabel = isTeamCredentialRetainedLabelActionIdV1(root);
    const accountTokenLabel = isAccountApiTokenLabelActionIdV1(root);
    const machinePoolLabelWrite = root === MACHINE_POOL_CREATE_ACTION_ID_V1 || root === MACHINE_POOL_UPDATE_ACTION_ID_V1;
    const machinePoolLabelRead = root === MACHINE_POOL_GET_ACTION_ID_V1 || root === MACHINE_POOL_LIST_ACTION_ID_V1;
    const teamLabel = root === TEAM_GROUP_CREATE_ACTION_ID_V1 || isTeamGroupUpdateActionIdV1(root)
        || root === TEAM_CREDENTIAL_CREATE_ACTION_ID_V1 || retainedCredentialLabel;
    const sealLabelCensus = proof.path === PRIVATE_LABEL_SEAL_RECIPIENT_CENSUS_PATH;
    const labelCensus = proof.method.toUpperCase() === 'POST'
        && (sealLabelCensus || proof.path === PRIVATE_LABEL_RECIPIENT_CENSUS_PATH);
    const labelCurrentness = isAccountEncryptionCurrentnessHttpRead(proof);
    if (teamLabel || machinePoolLabelWrite || machinePoolLabelRead && labelCurrentness
        || accountTokenLabel && (labelCensus || labelCurrentness)) {
        if (verified.effectActionId !== root) return false;
        if (labelCurrentness) return true;
        if (retainedCredentialLabel && isAccountActionHttpOperation(TEAM_CREDENTIAL_GET_ACTION_ID_V1, proof)) return true;
        // An authored update opens the existing Pool's audience before preparing its labels.
        if (root === MACHINE_POOL_UPDATE_ACTION_ID_V1 && isAccountActionHttpOperation(MACHINE_POOL_GET_ACTION_ID_V1, proof)) return true;
        if (labelCensus) {
            const census = PrivateLabelRecipientCensusRequestV1Schema.safeParse(proof.body);
            // The installed host derives the Team from encrypted intent; the
            // census route retains its canonical Team membership admission.
            return census.success && (census.data.owner.kind === 'account'
                ? (accountTokenLabel || machinePoolLabelWrite) && census.data.owner.accountId === verified.binding.accountId
                : teamLabel || machinePoolLabelWrite)
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, sealLabelCensus
                    ? { ...census.data, recipient: ACCOUNT_ENCRYPTION_SEAL_RECIPIENT_V1 } : census.data));
        }
        return isAccountActionHttpOperation(root, proof);
    }
    if (root === DEPLOYMENT_CANCEL_ACTION_ID_V1) {
        const stop = verified.binding.deploymentStopReceipt;
        const environmentId = verified.binding.environmentId;
        if (!stop || !environmentId) return false;
        const effect = verified.effectActionId;
        if (effect === root) {
            if (verified.signedChildPurpose.nativeTransition && verified.acceptedDeploymentReceipt) return true;
            if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
            const input = DeploymentCancelTransitionInputV1Schema.safeParse(proof.body);
            if (input.success && proof.method.toUpperCase() === 'POST'
                && input.data.serverId === verified.binding.serverIdentityId
                && input.data.environmentId === environmentId && input.data.deploymentId === stop.deploymentId
                && input.data.expectedReceiptRevision === stop.expectedReceiptRevision
                && proof.path === `/v1/deployments/environments/${encodeURIComponent(environmentId)}/deployments/${encodeURIComponent(stop.deploymentId)}/transitions`
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body))) return true;
        }
        if (effect === root || effect === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
            if (await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(db, verified.binding, proof)) return true;
        }
        if ((effect === root || effect === DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1)
            && isAccountActionHttpOperation(DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1, proof)) {
            const input = DeploymentActionInputSchemasV1[DEPLOYMENT_RECEIPT_GET_ACTION_ID_V1].safeParse(proof.routeInput);
            return input.success && input.data.serverId === verified.binding.serverIdentityId
                && input.data.deploymentId === stop.deploymentId
                && (input.data.environmentId === undefined || input.data.environmentId === environmentId);
        }
        if (effect !== root) return false;
        const artifactId = readArtifactGetHttpPurpose(proof);
        if (artifactId === null) return false;
        const receipt = await db.deployment.findFirst({ where: { id: stop.deploymentId, environmentId },
            select: { contentArtifactId: true, environment: { select: { contentArtifactId: true } },
                targetLink: { select: { contentArtifactId: true } } } });
        return !!receipt && (artifactId === receipt.contentArtifactId || artifactId === receipt.environment.contentArtifactId
            || artifactId === receipt.targetLink.contentArtifactId);
    }
    const movePreparation = await readDeploymentMoveToRepositoryHttpPurpose(db, verified.binding, verified.effectActionId, proof);
    if (movePreparation !== null) return movePreparation;
    if (isExternalActionConnectedAccountInventoryHttpPurpose(verified.binding, verified.effectActionId, proof)) return true;
    const preparationRead = verified.signedChildPurpose.preparationRead;
    if (preparationRead && isDeploymentDomainMetadataReadActionIdV1(preparationRead.actionId)) return true;
    if (isExternalActionConnectedSubscriptionPriceHttpPurpose(verified.binding, verified.effectActionId, proof)) return true;
    // Private Environment headers are a separate projection, outside token App accounting.
    if ((root === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 || isUsageAppCallsReadParentActionIdV1(root)
            && !readUsageAppCallsTokenGrant(verified.binding))
        && verified.effectActionId === root
        && proof.method.toUpperCase() === 'POST' && proof.path === '/v1/artifacts/read')
        return isArtifactHeadersBatchHttpPurpose(proof);
    if (isDeploymentObservationReadActionIdV1(root) && verified.effectActionId === root) {
        // The provider-role reader signs Environment and Receipt GETs as the observation Action.
        // Match their declared transports and keep them inside the admitted Environment.
        const read = readDeclaredDeploymentReadActionId(verified, proof);
        if (read) return await isDeploymentReadOperandInAdmittedScopeInTx(db, verified.binding,
            proof.routeInput, undefined, undefined, read) === true;
        if (isReadOnlyArtifactHttpPurpose(proof)) return true;
    }
    if (root === 'deployments.receipts.get' && verified.effectActionId === root
        && verified.binding.environmentId && isReadOnlyArtifactHttpPurpose(proof)) {
        const artifact = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
        // The receipt reader signs the selected content reference in the root's
        // admitted Environment. Artifact routes retain requester content access.
        return artifact !== null && await db.deployment.findFirst({ where: {
            contentArtifactId: decodeURIComponent(artifact[1]), environmentId: verified.binding.environmentId,
        }, select: { id: true } }) !== null;
    }
    if (isDeploymentEnvironmentMetadataReadActionIdV1(root)
        && (!verified.binding.environmentId || typeof proof.routeInput !== 'object' || proof.routeInput === null
            || !('environmentId' in proof.routeInput) || proof.routeInput.environmentId !== verified.binding.environmentId)) {
        proof.onRefusal?.('deployment_metadata_environment');
        return false;
    }
    if (root === DEPLOYMENT_ENVIRONMENT_ANALYTICS_QUERY_ACTION_ID_V1 && verified.effectActionId === root
        && proof.path === HOSTED_ANALYTICS_QUERY_PATH_V1) {
        return isBoundHostedAnalyticsQueryHttpPurpose(proof, verified.binding.serverIdentityId, verified.binding.environmentId);
    }
    const linkPreparation = await readDeploymentLinkPreparationHttpPurpose(db, verified.binding, verified.effectActionId, proof,
        actionId => isAccountActionHttpOperation(actionId, proof));
    if (linkPreparation !== null) return linkPreparation;
    const environmentContentPreparation = await readDeploymentEnvironmentContentPreparationHttpPurpose(db, verified.binding, verified.effectActionId, proof,
        actionId => isAccountActionHttpOperation(actionId, proof));
    if (environmentContentPreparation !== null) return environmentContentPreparation;
    if (isDeploymentDomainDnsActionIdV1(root) && verified.effectActionId === root && isReadOnlyArtifactHttpPurpose(proof)) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        const artifactId = readArtifactGetHttpPurpose(proof);
        const batch = artifactId === null && proof.method.toUpperCase() === 'POST' && proof.path === '/v1/artifacts/read'
            ? ArtifactReadBatchHttpInputV1Schema.safeParse(proof.body) : undefined;
        const artifactIds = artifactId !== null ? [artifactId] : batch?.success ? batch.data.artifactIds : [];
        if (artifactIds.length === 0) return false;
        const scope = await readAdmittedDeploymentScopeInTx(db, verified.binding, undefined, undefined, undefined,
            { artifactIds });
        return scope !== null && artifactIds.every(id => scope.artifactIds.has(id));
    }
    if (root === 'artifact.get' && verified.effectActionId === root) return isArtifactGetHttpPurpose(proof)
        || isArtifactRecipientKeyPreparationHttpPurpose(proof);
    if (root === ARTIFACT_CREATE_ACTION_ID_V1 && verified.effectActionId === root && isTeamArtifactCreateRecipientRead(proof)) return true;
    if (root === 'action.operations.cancel') return verified.signedChildPurpose.requesterOperationRead === 'pendingDeploymentCancel'
        || isExternalActionDeploymentPendingCancelPurpose({
        actionId: root, effectActionId: verified.effectActionId, serverIdentityId: verified.binding.serverIdentityId,
        method: proof.method, path: proof.path, body: proof.body, routeInput: proof.routeInput,
    });
    if (isMachineDeploymentEnvironmentAccessActionIdV1(root)
        && readDeploymentEnvironmentAccessPurpose(verified, proof)) return true;
    if (root === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1) {
        if (verified.effectActionId === root && isAccountActionHttpOperation(root, proof)) {
            return typeof proof.body === 'object' && proof.body !== null && 'environmentId' in proof.body
                && proof.body.environmentId === verified.binding.environmentId;
        }
        return await isDeploymentBindingPreparationHttpPurpose(verified, proof);
    }
    if ((root === 'deployments.environments.create' || root === 'deployments.environments.update')
        && verified.effectActionId === root) {
        // Definition admission opens private Artifacts; placement-only updates
        // compare current metadata instead. Resource routes retain access/CAS.
        if (isAccountActionHttpOperation(root, proof) || isReadOnlyArtifactHttpPurpose(proof)
            || root === 'deployments.environments.update' && await isDeploymentBindingPreparationHttpPurpose(verified, proof)) return true;
        if (root !== 'deployments.environments.update' || !isAccountActionHttpOperation('deployments.environments.get', proof)) return false;
        return isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(db, verified.binding, proof);
    }
    if (verified.signedChildPurpose.sibling.deploymentRead) {
        // Sibling reads consume only operands inside the root's admitted deployment scope.
        if (!isDeclaredReadActionId(verified.effectActionId) && verified.effectActionId !== 'projects.sources.read') {
            return isAccountActionHttpOperation(verified.effectActionId, proof);
        }
        return isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof,
            verified.acceptedDeploymentReceipt?.environmentId);
    }
    if (deploymentNativeAdmissionInputSchema(root) || isDeploymentDomainChildActionIdV1(root) || root === 'deployments.receipts.observe') {
        return isDeploymentNativeHttpPurpose(verified, proof)
            || await isDeploymentPreparationMachineReadHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof);
    }
    if (root === 'approval.request.decide' && verified.effectActionId === root
        && isExternalActionApprovalReplyPurpose({ actionId: root, method: proof.method, path: proof.path, body: proof.body,
            admission: verified.binding.approvalDecisionAdmission })) return true;
    if (root === 'session.transcript.get' && verified.effectActionId === root
        && verified.binding.sessionActionOrigin && verified.binding.sessionActionSource
        && verified.binding.target.kind === 'machine' && verified.target.kind === 'machine'
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined) {
        // The installed Session host consumes these two reads to prove its
        // protected Discussion's source. They retain the transcript root;
        // Discussion and Session routes still enforce current resource access.
        if (isAccountActionHttpOperation('discussion.get', proof)) return true;
        const read = DiscussionReadInputV1Schema.safeParse(proof.routeInput);
        if (read.success && read.data.messageId !== undefined && read.data.throughSeq !== undefined
            && isAccountActionHttpOperation('discussion.read', proof)) return true;
    }
    if (isPublicProfilePreparationActionIdV1(root)
        && verified.signedChildPurpose.sibling.publicProfile) {
        return isPublicProfilePreparationHttpPurpose(verified, proof);
    }
    if (isPublicProfilePreparationActionIdV1(root) && root !== 'account.public_profile.preview') {
        return verified.effectActionId === root && isPublicProfilePreparedMutationHttpPurpose(root, proof);
    }
    if ((root === USAGE_COACH_DISMISS_ACTION_ID || root === USAGE_COACH_SNOOZE_ACTION_ID) && verified.effectActionId === root) {
        if (isUsageCoachSuppressionsHttpRead(proof)) return true;
        if (proof.method.toUpperCase() === 'GET' && proof.body === undefined
            && ['/v1/account/encryption/currentness', '/v2/account/settings'].includes(proof.path)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}))) return true;
        if (proof.method.toUpperCase() === 'POST' && proof.path === '/v1/kv') {
            const request = KvMutationRequestSchema.safeParse(proof.body);
            return request.success && request.data.mutations.every(item => item.key === USAGE_COACH_SUPPRESSIONS_KV_KEY)
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
        }
    }
    if (verified.signedChildPurpose.sibling.coachMcp) {
        if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        if (proof.path !== MCP_SERVER_CATALOG_ROWS_ROUTE_V1) return false;
        if (proof.method.toUpperCase() === 'GET') return proof.body === undefined
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
        const mutation = proof.method.toUpperCase() === 'POST' ? McpServerCatalogRowMutationV1Schema.safeParse(proof.body) : null;
        return mutation?.success === true && typeof mutation.data.expectedRevision === 'number' && mutation.data.content !== null
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, mutation.data));
    }
    if (verified.signedChildPurpose.sibling.environmentInventory) {
        const tokenGrant = readUsageAppCallsTokenGrant(verified.binding);
        if (tokenGrant) {
            const list = DeploymentEnvironmentListInputV1Schema.safeParse(proof.routeInput);
            if (!list.success || list.data.serverId !== verified.binding.serverIdentityId || !list.data.environmentIds?.length
                || Object.keys(list.data).some(key => !['serverId', 'environmentIds', 'cursor'].includes(key))) return false;
            const scopedTargets = tokenGrant.targets;
            if (scopedTargets && !list.data.environmentIds.every(id => scopedTargets.environments?.includes(id))) {
                return refuseScopedTokenGrant(proof, 'environment_not_granted');
            }
        } else if (verified.binding.actionId === ACTION_INVOKE_ACTION_ID_V1 && isTargetRestrictedTokenBinding(verified.binding)) {
            return refuseScopedTokenGrant(proof, 'target_not_granted');
        }
        return isAccountActionHttpOperation(verified.effectActionId, proof);
    }
    if (verified.signedChildPurpose.sibling.personalUsage) {
        const tokenGrant = readUsageAppCallsTokenGrant(verified.binding);
        const scopedTargets = tokenGrant?.targets;
        if (verified.effectActionId === ACTION_INVOKE_ACTION_ID_V1) return isUsageCollectorHttpPurpose(verified.binding, proof);
        if (verified.effectActionId === USAGE_PRICE_ACTION_IDS.get) return isAccountActionHttpOperation(verified.effectActionId, proof);
        if (verified.effectActionId === 'connectedServices.quota.get') return !scopedTargets
            && isQuotaReadHttpPurpose(verified.binding, proof, !tokenGrant);
        if (proof.method.toUpperCase() === 'POST') {
            if (scopedTargets) return false;
            const admitted = proof.path === accountUsageRoutePaths.analyticsQuery
                ? UsageAnalyticsQueryRequestSchema.safeParse(proof.body).success
                : proof.path === accountUsageRoutePaths.analyticsQueryBatch
                    ? UsageAnalyticsQueryBatchRequestSchema.safeParse(proof.body).success
                    : proof.path === USAGE_SESSION_EVIDENCE_PATH && UsageSessionEvidenceRequestSchema.safeParse(proof.body).success;
            return admitted && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
        }
        if (root === USAGE_COACH_APPLY_ACTION_ID && proof.path === MCP_SERVER_CATALOG_ROWS_ROUTE_V1) {
            if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
            return proof.method.toUpperCase() === 'GET' && proof.body === undefined
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
        }
        return isUsageCoachSuppressionsHttpRead(proof)
            || (proof.method.toUpperCase() === 'GET' && proof.body === undefined
                && ['/v1/account/encryption/currentness', '/v2/account/settings', '/v1/account/profile'].includes(proof.path)
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {})));
    }
    if (isUsagePublicRecapActionIdV1(root)) {
        // The installed executor signs this consumed safe-view read under its
        // unchanged recap root. No owner record or private Usage grant follows.
        return verified.effectActionId === root && proof.method.toUpperCase() === 'GET'
            && proof.body === undefined && proof.path === '/v1/account/public-profile/view'
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, {}));
    }
    if (isSharedArtifactFolderActionIdV1(root)) {
        if (verified.effectActionId !== root) return false;
        // The folder transaction supplies the changed pairs; Artifact routes own key eligibility and currentness.
        if (ARTIFACT_SHARED_FOLDER_ACTION_OPERATIONS_V1[root].prepared
            && (isArtifactRecipientKeyPreparationHttpPurpose(proof) || isArtifactHeadersBatchHttpPurpose(proof))) return true;
        // Placing an item opens it and, when its header doesn't name it yet, saves that name.
        if (root === SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.setPlacement
            && (isArtifactGrantPreparationHttpPurpose(proof) || isArtifactNameSaveHttpPurpose(proof))) return true;
        if (root === SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.previewPlacement && proof.routeInput) {
            // The canonical preview URL carries this fixed query switch, outside the Action intent.
            const { includeAccessDowngrade: _includeAccessDowngrade, ...routeInput } = proof.routeInput as Record<string, unknown>;
            return isAccountActionHttpOperation(root, { ...proof, routeInput });
        }
        return isAccountActionHttpOperation(root, proof);
    }
    if (root === ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1 || root === ARTIFACT_ACCESS_GRANTS_REMOVE_ACTION_ID_V1) {
        return verified.effectActionId === root
            && (isArtifactGrantPreparationHttpPurpose(proof) || isArtifactGrantMutationHttpPurpose(root, proof)
                || root === ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1 && isArtifactNameSaveHttpPurpose(proof));
    }
    if (root === 'artifact.access.grants.list' && verified.effectActionId === root
        || verified.signedChildPurpose.sibling.memory) {
        if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
        if (root !== 'artifact.access.grants.list' && isArtifactPublicShareListHttpPurpose(proof)) return true;
        return isArtifactGrantsReadHttpPurpose(proof);
    }
    if (root === 'doc.read') {
        if (!verified.signedChildPurpose.sibling.docRead) return false;
        // G2 owns original-root discovery; the admitted child still needs its codec discovery.
        if (proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated') return true;
        if (verified.effectActionId === 'artifact.get') return isReadOnlyArtifactHttpPurpose(proof);
        const list = DiscussionListInputV1Schema.safeParse(proof.routeInput ?? proof.body);
        // Home retains the original envelope digest, not its opened Doc ref.
        // The installed host signs that derived filter; C3 owns exact active
        // Doc/source admission and its batched first-root projection.
        return list.success && list.data.state === 'active' && list.data.anchorDocArtifactId !== undefined
            && list.data.anchorSessionId === undefined && list.data.creationLocalId === undefined && list.data.limit === undefined
            && isAccountActionHttpOperation('discussion.list', proof);
    }
    if (isReviewRecordWriteActionIdV1(root) && verified.effectActionId === root) {
        if (isReviewInitialRunActionIdV1(root) && proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) {
            // The status read of a reviewed Session needs workspace refs on the bound Home, whichever target was signed.
            // Other initial Review source reads also resolve organization across source namespaces.
            if (proof.method.toUpperCase() !== 'POST') return false;
            const rows = ProjectAccountRowListRequestV1Schema.safeParse(proof.body);
            if (!rows.success) return false;
            const { kinds, serverId, includeAuthoringSession } = rows.data;
            const attachedStatus = root === REVIEW_START_ACTION_ID_V1
                && kinds?.length === 1 && kinds[0] === 'workspace-ref' && serverId === verified.binding.serverIdentityId;
            const initialSource = isReviewSourceRowsHttpPurpose(proof);
            if (includeAuthoringSession !== undefined || !attachedStatus && !initialSource) return false;
            if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
            return proof.routeInput === undefined || sameManagedInput(proof.routeInput, rows.data);
        }
        // Scoped native detached Review starts confine Artifact storage strictly to the single
        // deterministic Review ID bound to the signed invocation.
        if (isRestrictedDetachedReviewStart(verified.binding)) {
            const scopedReviewId = deriveAdmittedDetachedReviewIdV1(verified.binding);
            const scopedArtifactPath = `/v1/artifacts/${encodeURIComponent(scopedReviewId)}`;
            if (proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === scopedArtifactPath) return true;
            const body = proof.body !== null && typeof proof.body === 'object' && !Array.isArray(proof.body)
                ? proof.body as Readonly<Record<string, unknown>> : null;
            if (proof.method.toUpperCase() === 'POST' && proof.path === '/v1/artifacts'
                && body?.reviewMetadata !== undefined && decodeArtifactKindV1(body.kind).kindHint === REVIEW_ARTIFACT_KIND_V1) {
                const create = ArtifactJsonCreateHttpInputV1Schema.safeParse(proof.body);
                return create.success && create.data.id === scopedReviewId
                    && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, create.data));
            }
            if (proof.path === scopedArtifactPath && isArtifactJsonUpdateHttpPurpose(proof)
                && (body?.kind === undefined || decodeArtifactKindV1(body.kind).kindHint === REVIEW_ARTIFACT_KIND_V1)
                && body?.approvalState === undefined && body?.approvalSessionId === undefined
                && body?.transcriptVisualPublication === undefined) {
                return true;
            }
            return false;
        }
        // The keyholding host signs Review storage requests under the admitted
        // root; Artifact routes retain requester access, mode and revision CAS.
        if (isReadOnlyArtifactHttpPurpose(proof) || isArtifactRecipientKeyPreparationHttpPurpose(proof)) return true;
        // Whose Project a new Review belongs to; the route keeps the requester's own access.
        if (isSelectedProjectSourceReadHttpPurpose(verified.binding.serverIdentityId, proof)) return true;
        if (await isReviewRecordWriteHttpPurpose(proof)) return true;
    }
    if (root === 'review.start' && verified.effectActionId === root && !isRestrictedDetachedReviewStart(verified.binding)
        && proof.sessionRouteTarget?.actionId === 'session.transcript.get') {
        // Source reads spend the original Review admission; Session routes keep
        // requester access. The Review grants no sibling reply/metadata purpose.
        return isSessionTranscriptSourceHttpRead(proof);
    }
    if (root === 'discussion.second_opinion.start') {
        if (verified.effectActionId === root) {
            if (proof.method.toUpperCase() === 'POST' && proof.path === DISCUSSION_SECOND_OPINION_PREVIEW_HTTP_PATH_V1) {
                const parsed = DiscussionSecondOpinionPreviewInputV1Schema.safeParse(proof.body);
                return parsed.success && (proof.routeInput === undefined || sameManagedInput(parsed.data, proof.routeInput));
            }
            // The canonical transcript reader uses the original root while the
            // authenticated route retains its actual Session read admission.
            if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
            return isSessionTranscriptSourceHttpRead(proof);
        }
        if (!verified.signedChildPurpose.sibling.secondOpinion) return false;
        if (verified.effectActionId === 'artifact.get' || verified.effectActionId === 'artifact.access.grants.set') {
            if (proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated') return true;
            return isArtifactGrantPreparationHttpPurpose(proof)
                || (verified.effectActionId === ARTIFACT_ACCESS_GRANTS_SET_ACTION_ID_V1
                    && (isArtifactGrantMutationHttpPurpose(verified.effectActionId, proof) || isArtifactNameSaveHttpPurpose(proof)));
        }
        return isAccountActionHttpOperation(verified.effectActionId, proof)
            || isDiscussionActionHttpPreparation(verified, proof)
            || proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated';
    }
    if (root === 'doc.edit.accept' || root === 'doc.edit.decline') {
        if (verified.effectActionId === root) {
            const path = root === 'doc.edit.accept' ? DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.accept : DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.decline;
            const schema = root === 'doc.edit.accept' ? DocEditAcceptTransportInputV1Schema : DocEditDeclineTransportInputV1Schema;
            return proof.method.toUpperCase() === 'POST' && proof.path === path && schema.safeParse(proof.body).success
                && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, proof.body));
        }
        if (!verified.signedChildPurpose.sibling.docDecision) return false;
        if (verified.effectActionId === 'discussion.read') {
            return isAccountActionHttpOperation(verified.effectActionId, proof) || isDiscussionActionHttpPreparation(verified, proof)
                || proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated';
        }
        return isReadOnlyArtifactHttpPurpose(proof);
    }
    if (verified.signedChildPurpose.sibling.docDiscussion) {
        // As with usage export, Home retains the root envelope digest while
        // the installed host derives and signs the exact child operands.
        // C3 still owns access, source disclosure and encrypted content admission.
        return isAccountActionHttpOperation(verified.effectActionId, proof)
            || isDiscussionActionHttpPreparation(verified, proof)
            || proof.method.toUpperCase() === 'GET' && proof.body === undefined
                && proof.path === '/v1/features/authenticated';
    }
    // verifyCommon owns the root/effect relationship, including admitted plugin
    // children. Here the typed transport binds the exact effect and its bytes;
    // the resource route retains Account isolation and domain authorization.
    if (isDiscussionActionIdV1(verified.binding.actionId)) {
        return verified.effectActionId === verified.binding.actionId
            && (isAccountActionHttpOperation(verified.effectActionId, proof)
                || isDiscussionActionHttpPreparation(verified, proof));
    }
    if (verified.binding.actionId === SESSION_ORGANIZATION_PIN_SET_ACTION_ID_V1
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined) {
        if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
        // Rail admission opens only a Session in the signed Session set. The existing
        // detail route retains access/projection policy; no list or Account
        // content read is granted by the pin's installed-Machine signature.
        const detail = /^\/v2\/sessions\/([^/?#]+)(\?accessProjectionVersion=1)?$/u.exec(proof.path);
        if (detail) {
            try {
                const sessionId = decodeURIComponent(detail[1]);
                const parsed = SessionOrganizationPinSetInputSchema.safeParse({ sessionIds: [sessionId], pinned: true });
                return parsed.success && verified.binding.sessionIds?.includes(sessionId) === true
                    && proof.path === `/v2/sessions/${encodeURIComponent(sessionId)}${detail[2] ?? ''}`;
            } catch { return false; }
        }
        return false;
    }
    if (ReviewCommentActionIdV1Schema.safeParse(root).success && verified.effectActionId === root && verified.boundMachineSigned) {
        if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
        if (await isReviewCommentHttpPurpose(root, proof)) return true;
    }
    if (verified.effectActionId === root && isRequesterMachineActionHttpRead(verified, proof)) return true;
    // An unrestricted token (a remote assistant's full OAuth grant included) carries the same Account route
    // rights on its signed original effect; the route still checks the concrete resource and bytes. A token
    // restricted by Action, target or another grant field keeps its specialized roots only.
    if (!('authentication' in verified.binding) && !isApiTokenGrantRestrictedV1({ ...verified.binding.grant, oauth: undefined })
        && isRequesterOwnMachineRequest(verified)
        && verified.effectActionId === root && !proof.reviewedChild) return true;
    // No specialized root claimed this request. Only an admitted operation
    // consumes it here; null leaves unrelated purposes with their own owner.
    return isAccountActionHttpOperation(verified.effectActionId, proof) ? true : null;
}

/** Candidate reads compose existing directories; the root grants no content or execution effect. */
function isDiscussionCandidateReadHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof, snapshotBatch: SessionReadBatchRequestV1 | null): boolean {
    if (verified.binding.actionId !== 'discussion.candidates.list'
        || verified.effectActionId !== verified.binding.actionId || verified.target.kind !== 'machine'
        || !('authentication' in verified.binding) && verified.binding.grant.targets !== null) return false;
    if (snapshotBatch) return true;
    const url = new URL(proof.path, 'http://home.invalid');
    if (url.hash !== '') return false;
    const method = proof.method.toUpperCase();
    if (method === 'POST' && proof.path === '/v2/sessions/query') {
        const query = SessionListQueryV1Schema.safeParse(proof.body);
        return query.success && sameManagedInput(query.data, projectDiscussionCandidateSessionQueryV1({
            source: 'sessions', ...(query.data.cursor ? { cursor: query.data.cursor } : {}),
        })) && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, query.data));
    }
    if (method !== 'GET' || proof.body !== undefined) return false;
    if (proof.path === '/v1/features/authenticated') return true;
    if (url.pathname === '/v1/user/search') {
        if ([...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1)) return false;
        const query = UsersSearchQueryV1Schema.safeParse(Object.fromEntries(url.searchParams));
        return query.success && query.data.purpose === 'collaboration'
            && proof.path === bindDiscussionCandidatePeopleReadV1({ source: 'people', query: query.data.query,
                ...(query.data.cursor ? { cursor: query.data.cursor } : {}) });
    }
    const match = /^\/v1\/discussions\/([^/?#]+)\/participants$/u.exec(proof.path);
    if (!match) return false;
    try {
        const params = DiscussionRouteDiscussionParamsV1Schema.safeParse({ discussionId: decodeURIComponent(match[1]) });
        return params.success && match[1] === encodeURIComponent(params.data.discussionId)
            && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, params.data));
    } catch { return false; }
}

/**
 * Session status reads the Session's accepted-workspace row by exact id, or the Home/kind-filtered census for
 * path-associated Sessions. The roots that reach that status read are status itself, installed contributed Actions,
 * and an approved PR open, whose Session post-step attaches the PR through Channels. The signed proof names only the
 * root, so the root is matched here. Each spends the root's Account-wide, unrestricted read authority; a
 * target-restricted grant stays refused with the typed `credential_scope_denied` cause, because Project rows are
 * Account-wide and outside any named Machine or Session. Null when the request is not this read.
 */
function readAcceptedWorkspaceStatusRowsHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): boolean | null {
    const rootActionId = verified.binding.actionId;
    if (rootActionId !== 'session.status.get' && rootActionId !== ACTION_INVOKE_ACTION_ID_V1
        && rootActionId !== SCM_PULL_REQUEST_OPEN_OR_REUSE_ACTION_ID_V1) return null;
    if (verified.effectActionId !== rootActionId || proof.method.toUpperCase() !== 'POST' || proof.sessionRouteTarget) return null;
    const rows = proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`
        ? ProjectAccountRowReadRequestV1Schema.safeParse(proof.body)
        : proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`
            ? ProjectAccountRowListRequestV1Schema.safeParse(proof.body) : null;
    if (!rows?.success) return null;
    if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
    return proof.routeInput === undefined || sameManagedInput(proof.routeInput, rows.data);
}

/** Selector preparation spends its declared root, never a Follow or Discussion child Action. */
function isSessionTargetPreparationHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof, snapshotBatch: SessionReadBatchRequestV1 | null): boolean {
    const root = SignedRootActionIdSchema.safeParse(verified.binding.actionId);
    if (!root.success || !isSessionTargetPreparationAction(root.data)
        || verified.effectActionId !== verified.binding.actionId) return false;
    // Exact selector operands retain the same per-Session captured grants as
    // individual detail reads; this does not authorize a collection census.
    if (snapshotBatch) return true;
    const method = proof.method.toUpperCase();
    if (proof.sessionRouteTarget?.actionId === 'session.transcript.get'
        && isExactSessionDetailHttpRead(proof, proof.sessionRouteTarget.sessionId)) {
        // Exact reference/manager facts precede selection and final Action scope.
        // Per-Session grants above and ordinary route access still apply.
        return true;
    }
    if (method === 'GET' && proof.body === undefined && proof.sessionRouteTarget?.actionId === 'follow.list'
        && isSessionFollowActionHttpRequestV1('follow.list', { method, path: proof.path, routeInput: proof.routeInput,
            sessionRouteSessionId: proof.sessionRouteTarget.sessionId })) return true;
    // Native routes retain current actor/resource admission. Collection and
    // private Account facts additionally require the root's Account-wide scope.
    if (!('authentication' in verified.binding) && verified.binding.grant.targets !== null) return false;
    if (method === 'POST' && proof.path === '/v2/sessions/query') {
        const query = SessionListQueryV1Schema.safeParse(proof.body);
        return query.success && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, query.data));
    }
    if (method === 'GET' && proof.body === undefined) {
        if (proof.path === '/v1/account/encryption/currentness' || proof.path === '/v1/features/authenticated') {
            return proof.routeInput === undefined || sameManagedInput(proof.routeInput, {});
        }
        if (isAccountActionHttpOperation('discussion.participants.list', proof)) return true;
        if (proof.path === SESSION_FOLLOW_RULES_ROUTE_V1 && isSessionFollowActionHttpRequestV1('follow.list', {
            method, path: proof.path, routeInput: proof.routeInput,
        })) return true;
    }
    const acceptedWorkspaceRows = readAcceptedWorkspaceStatusRowsHttpPurpose(verified, proof);
    if (acceptedWorkspaceRows !== null) return acceptedWorkspaceRows;
    // Follow's existing transport owns the closed Project/assignment fact reads.
    return isSessionFollowActionHttpRequestV1('follow.preview', { method, path: proof.path, body: proof.body,
        routeInput: proof.routeInput, sessionRouteSessionId: proof.sessionRouteTarget?.sessionId });
}

/** Collection phases have no single Session operand and require captured Account-wide resource access. */
function isSessionListHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof, snapshotBatch: SessionReadBatchRequestV1 | null): boolean {
    const preview = verified.binding.actionId === 'follow.preview';
    if ((verified.binding.actionId !== 'session.list' && !preview) || verified.effectActionId !== verified.binding.actionId
        || verified.target.kind !== 'machine'
        || !('authentication' in verified.binding) && verified.binding.grant.targets !== null) return false;
    if (snapshotBatch) return !preview || verified.binding.sessionActionOrigin === undefined;
    const url = new URL(proof.path, 'http://home.invalid');
    if (proof.method.toUpperCase() === 'POST') return url.pathname === '/v2/sessions/query' && url.search === ''
        && SessionListQueryV1Schema.safeParse(proof.body).success;
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    // Preview consumes the authorized corpus, not Session listing's broader
    // metadata/settings preparation. Its local predicates stay host-owned.
    if (preview) return proof.path === '/v1/account/encryption/currentness';
    return ['/v2/sessions', '/v2/sessions/active', '/v2/sessions/archived'].includes(url.pathname)
        || url.search === '' && ['/v1/account/encryption/currentness', '/v1/account/encryption', '/v2/account/settings'].includes(url.pathname);
}

/** Metadata snapshot preparation cannot spend an admitted root on turns, messages or another POST purpose. */
function readSessionSnapshotBatchHttpDemand(proof: ExternalActionExecutionRequestProof): SessionReadBatchRequestV1 | null {
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== '/v2/sessions/read-batch') return null;
    const batch = SessionReadBatchRequestV1Schema.safeParse(proof.body);
    return batch.success && batch.data.includeSnapshot === true && batch.data.includeTurns === false
        && batch.data.includeMessages === false
        && (proof.routeInput === undefined || sameManagedInput(proof.routeInput, batch.data)) ? batch.data : null;
}

/** Every admitted Session operand retains the captured grant and current Machine relationship. */
async function isExternalActionSessionTargetWithinGrant(binding: ExternalActionExecutionAuthorizationBindingV1,
    sessionId: string): Promise<boolean> {
    if ('authentication' in binding) return true;
    if (isApiTokenGrantTargetMemberV1(binding.grant, { kind: 'session', sessionId })) return true;
    for (const machineId of binding.grant.targets?.machines ?? []) {
        if (await hasCurrentSessionScopedMachineAccessInTx({ tx: db, accountId: binding.accountId, machineId, sessionId })) return true;
    }
    return false;
}

/** The installed coordinator owns decrypted selection; Home admits only its named, signed phases. */
async function isSessionAgentTransitionHttpPurpose(verified: VerifiedExternalActionExecutionRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    if (verified.effectActionId !== verified.binding.actionId) return false;
    const url = new URL(proof.path, 'http://home.invalid');
    const method = proof.method.toUpperCase();
    if (method === 'GET' && proof.body === undefined) {
        if (['/v1/account/encryption/currentness', '/v1/account/encryption', '/v2/account/settings'].includes(url.pathname)) {
            return url.search === '';
        }
        if (url.pathname === `/v1/machines/${encodeURIComponent(verified.binding.machineId)}`) return url.search === '';
        if (verified.target.kind !== 'session') return false;
        const read = /^\/v(?:1\/sessions\/([^/]+)(?:\/messages)?|2\/sessions\/([^/]+)(?:\/messages\/by-local-id\/[^/]+)?)$/u.exec(url.pathname);
        if (!read) return false;
        let sessionId: string;
        try { sessionId = decodeURIComponent(read[1] ?? read[2]); } catch { return false; }
        // Replay follows existing fork ancestry. Ordinary Account Session access
        // remains handler-owned; a PAT must retain its captured scope for each
        // actual requested ancestor, not borrow the child's resolved Machine.
        return isExternalActionSessionTargetWithinGrant(verified.binding, sessionId);
    }
    if (verified.binding.actionId !== 'session.agent.transition' || verified.target.kind !== 'session') return false;
    const transitionPath = `/v2/sessions/${encodeURIComponent(verified.target.sessionId)}/agent-transition`;
    return isSessionOwnerMetadataHttpPatch(proof, verified.target.sessionId)
        || method === 'POST' && url.search === ''
            && (url.pathname === `${transitionPath}/cutover` || url.pathname === `${transitionPath}/team-bindings/validate`);
}

/** No generic descendant grant: first-input custody, the transition fence, stop and same-Session resume only. */
function isSessionAgentTransitionRpcPurpose(binding: ExternalActionExecutionAuthorizationBindingV1,
    execution: ExternalActionMachineRpcExecutionV1,
    request: Readonly<{ method: string; params?: unknown; event?: ExternalActionMachineRpcEventV1 }>): boolean {
    if (binding.actionId !== 'session.agent.transition' || execution.target.kind !== 'session') return false;
    const sessionId = execution.target.sessionId;
    if (execution.effectActionId === 'session.message.send') {
        const v1 = request.event === SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1 && request.method === request.event;
        const v2 = request.event === SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2 && request.method === request.event;
        const pending = v1 ? SessionPendingEnqueueByMachineRequestV1Schema.safeParse(request.params)
            : v2 ? SessionPendingExecutionRunEnqueueByMachineRequestV2Schema.safeParse(request.params) : null;
        return Boolean(pending?.success && pending.data.sessionId === sessionId
            && pending.data.targetMachineId === binding.machineId && pending.data.requestedAction.kind === 'send_now');
    }
    if (execution.effectActionId !== binding.actionId || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL) return false;
    const fence = request.method === `${sessionId}:${SESSION_RPC_METHODS.SESSION_PROVIDER_INPUT_ADMISSION}`;
    const stop = request.method === `${binding.machineId}:${RPC_METHODS.STOP_SESSION}`;
    const resume = [RPC_METHODS.SPAWN_HAPPY_SESSION, RPC_METHODS.SPAWN_HAPPY_SESSION_PROVIDER_SAFE]
        .some(method => request.method === `${binding.machineId}:${method}`);
    if (!fence && !stop && !resume) return false;
    // Home cannot open E2EE RPC params. The installed signature binds the exact
    // Session/method/ciphertext; the incumbent receiver validates the opened request.
    if (typeof request.params === 'string') return true;
    if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params)) return false;
    const params = request.params as Readonly<Record<string, unknown>>;
    if (fence) return params.serviceId === 'session.agentTransition' && (params.action === 'enforce' || params.action === 'clear');
    return params.sessionId === sessionId && (stop || params.type === 'resume-session');
}

/** Metadata writers, including permission intent, spend only their exact Session codec/tuple phases. */
function isSessionStateFieldActionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    const ownWriter = (isSessionStateFieldActionId(verified.binding.actionId) || verified.binding.actionId === 'session.permission_mode.set')
        && verified.effectActionId === verified.binding.actionId;
    if (!ownWriter && !verified.signedChildPurpose.sibling.memoryAttachment || verified.target.kind !== 'session') return false;
    const sessionPath = `/v2/sessions/${encodeURIComponent(verified.target.sessionId)}`;
    if (proof.method.toUpperCase() === 'GET' && proof.body === undefined) {
        return isAccountEncryptionCurrentnessHttpRead(proof)
            || proof.path === sessionPath || proof.path === `${sessionPath}?accessProjectionVersion=1`;
    }
    return proof.method.toUpperCase() === 'PATCH' && proof.path === sessionPath
        && SessionMetadataTuplePatchV1Schema.safeParse(proof.body).success;
}

/** The receiving guest owner admits the exact retained row after this signed relay framing. */
function isManagedCreationChildHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (proof.method.toUpperCase() !== 'POST' || verified.effectActionId !== verified.binding.actionId) return false;
    const continuation = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(proof.body);
    return continuation.success && continuation.data.managedContinuation !== undefined
        && MANAGED_MACHINE_CREATION_CHILD_ACTION_IDS_V1.some(action =>
            isManagedCreationContinuationRootV1(verified.binding.actionId, action)
            && (proof.path === bindExternalActionExecutionAuthorizationHttpPathV1(action)
                || proof.path === `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${action}`));
}

function readWorkflowProjectTrustHttpPurpose(proof: ExternalActionExecutionRequestProof) {
    if (proof.method.toUpperCase() !== 'POST') return null;
    if (proof.path === `${PROJECT_TRUST_ROUTE_V1}/mutate`) {
        const mutation = ProjectWorkflowTrustMutationRequestV1Schema.safeParse(proof.body);
        return mutation.success ? { projectHomeId: mutation.data.project.serverId, mutation: mutation.data } : null;
    }
    if (proof.path !== `${PROJECT_TRUST_ROUTE_V1}/read`) return null;
    const read = ProjectWorkflowTrustReadRequestV1Schema.safeParse(proof.body);
    return read.success ? { projectHomeId: read.data.project.serverId, mutation: null } : null;
}

/** The installed approval owner attests the sealed mutation derived from its executing Start. */
async function isApprovedRepositoryWorkflowTrustMutation(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof, mutation: ProjectWorkflowTrustMutationRequestV1): Promise<boolean> {
    const { binding, effectiveAuthority } = verified;
    const decision = binding.approvalDecisionAdmission;
    if (!proof.reviewedChild || effectiveAuthority !== 'present_user'
        || !('authentication' in binding) || binding.authentication.kind !== 'account'
        || binding.sessionActionOrigin || binding.workflowActionOrigin || decision?.decision !== 'approve'
        || !sameStrictJsonValue(proof.reviewedChild, createRepositoryWorkflowTrustApprovalHttpProofV1({
            accountId: binding.accountId, artifactId: decision.artifactId, mutation,
        }))) return false;
    const artifact = await db.artifact.findFirst({ where: { id: decision.artifactId, accountId: binding.accountId,
        approvalState: 'executing', deletedAt: null }, select: { kind: true } });
    const { kindHint } = decodeArtifactKindV1(artifact?.kind);
    return kindHint !== null && (kindHint === APPROVAL_ARTIFACT_KINDS_V1.builtIn || isApprovalArtifactSubjectIndexedKindV1(kindHint));
}

/**
 * A detached Review step of a signed Run resolves its Project from the requester's own rows and keeps its Review
 * record. Nothing here starts a Review or names a Machine: the computer that opened the signed Start does both.
 */
async function isWorkflowReviewStepHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    if (!verified.boundMachineSigned || proof.sessionRouteTarget) return false;
    if (isTargetRestrictedTokenBinding(verified.binding)) return refuseScopedTokenGrant(proof, 'target_not_granted');
    if (!('authentication' in verified.binding)) {
        const admission = evaluateApiTokenGrantV1({ grant: verified.binding.grant, actionId: REVIEW_START_ACTION_ID_V1 });
        if (!admission.ok) return refuseScopedTokenGrant(proof, admission.reason);
    }
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) return isReviewSourceRowsHttpPurpose(proof);
    if (readArtifactGetHttpPurpose(proof) !== null || isArtifactRecipientKeyPreparationHttpPurpose(proof)) return await isStoredReviewHttpPath(proof.path);
    return await isReviewRecordWriteHttpPurpose(proof);
}

/**
 * A step of a signed Run reads the Session it works on, before any Action of its own. The token's Sessions and
 * computers are checked for every Session route, and the route keeps the requester's own access.
 */
async function isWorkflowStepSessionHttpRead(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    const { binding } = verified;
    const session = proof.sessionRouteTarget;
    if (binding.actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 || verified.effectActionId !== binding.actionId
        || !session?.actionId || !isSessionTranscriptSourceHttpRead(proof)
        || !await isSessionReadFromItsMachine(verified, proof, session.sessionId)) return false;
    // Every step needs the Session itself; its conversation only to a token that may read conversations.
    return isExactSessionDetailHttpRead(proof, session.sessionId) || 'authentication' in binding
        || evaluateApiTokenGrantV1({ grant: binding.grant, actionId: session.actionId,
            target: binding.target, targetMachineId: binding.machineId }).ok;
}

/** Use the same signed requester transport for a direct Action and an admitted Run step. */
function isRequesterMachineActionHttpRead(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!isRequesterOwnMachineRequest(verified) || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    // The existing inventory route projects discovery metadata for this requester.
    if (verified.effectActionId === MACHINE_LIST_ACTION_ID_V1) return proof.path.split('?')[0] === '/v1/machines';
    if (verified.target.kind !== 'machine') return false;
    const spec = findActionSpec(verified.effectActionId);
    const transport = spec?.serverTransport;
    // These reads take their operand from the path. Home identity is already
    // bound by the signature and the route still checks the requester's access.
    return spec?.executionPlacement === 'account' && spec.sideEffectClass === 'read'
        && transport?.method === 'GET' && transport.path.split('/').includes(':machineId')
        && proof.path === transport.path.replace(':machineId', encodeURIComponent(verified.target.machineId));
}

/** A step's own Action: its Session's routes for reading and for exactly that Action, or its one declared Account request. */
function isWorkflowStepActionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (!verified.signedChildPurpose.workflowStep || !verified.boundMachineSigned) return false;
    const route = proof.sessionRouteTarget;
    if (!route) return isAccountEncryptionCurrentnessHttpRead(proof)
        || isRequesterMachineActionHttpRead(verified, proof)
        || (!isTargetRestrictedTokenBinding(verified.binding)
            && (isAccountActionHttpOperation(verified.effectActionId, proof)
                || (verified.target.kind === 'machine' && verified.target.machineId === verified.binding.machineId
                    && isExactExecutionMachineLookup(verified.binding.machineId, proof))));
    return verified.target.kind === 'session' && route.sessionId === verified.target.sessionId
        && (proof.method.toUpperCase() === 'GET' && proof.body === undefined || route.actionId === verified.effectActionId);
}

/** The Run Action owner spends its storage phases without acquiring a worker claim. */
function isWorkflowRunActionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): boolean {
    if (verified.signedChildPurpose.sibling.workflowDiscussion) {
        // Home retains the root envelope digest. Its installed host signs the
        // exact derived read; C3 still owns grants, current keys and disclosure.
        return proof.method.toUpperCase() === 'GET' && proof.body === undefined
            && (isAccountActionHttpOperation('discussion.read', proof)
                || isDiscussionActionHttpPreparation(verified, proof)
                || proof.path === '/v1/features/authenticated');
    }
    if (verified.signedChildPurpose.sibling.workflowDeploymentRead) {
        // The route keeps the requester's own Environment and receipt access; no content custody opens.
        if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
            || !isAccountActionHttpOperation(verified.effectActionId, proof)) return false;
        const operands = proof.routeInput;
        return typeof operands === 'object' && operands !== null && 'serverId' in operands
            && operands.serverId === verified.binding.serverIdentityId;
    }
    if (verified.binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && isManagedCreationChildHttpPurpose(verified, proof)) return true;
    // A Run's Machine service and reboot steps read the requester's Environment access with the Run carrier
    // (machineResources canReadServiceEnvironments). The route answers only the requester's own access.
    if (verified.binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && isRequesterOwnMachineRequest(verified)
        && readDeploymentEnvironmentAccessPurpose(verified, proof)) return true;
    const reads = ['get', 'run-key.census', 'run-key.commit'];
    const invocationReads = [...reads, 'invocations.list', 'invocations.get', 'invocations.current'];
    const purposes: Readonly<Record<string, readonly string[]>> = {
        // Accepted replay / Another round reads the prior Run's exact outcomes
        // before admission. These are Account reads, not worker mutations.
        'workflow.run.start': [...invocationReads, 'admit'],
        'workflow.run.get': invocationReads,
        'workflow.run.list': ['list', 'run-key.commit'],
        'workflow.run.summaries': ['summaries'],
        // Wait reads the same invocation history as Get to reject a wait
        // that would occupy its own target conversation.
        'workflow.run.wait': [...invocationReads, 'wait'],
        'workflow.run.pause': [...reads, 'pause'],
        'workflow.run.cancel': [...reads, 'cancel'],
        'workflow.run.delete': [...reads, 'delete'],
        'workflow.run.resume': [...invocationReads, 'resume', 'invocations.recover'],
        'workflow.run.invocations.list': [...reads, 'invocations.list'],
        'workflow.run.invocations.get': invocationReads,
        'workflow.run.invocations.retry': [...invocationReads, 'invocations.recover'],
        'workflow.run.invocations.publish_draft': [...invocationReads, 'invocations.publish_draft'],
        'workflow.run.invocations.complete_review': [...invocationReads, 'invocations.complete_review'],
    };
    // A Review's declared child keeps the root credential and original target;
    // its storage purposes are exactly those of the child Workflow operation.
    // A Run root's declared read effects keep the root credential and use the effect's own storage purposes.
    const declaredRunRead = verified.binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1
        && verified.signedChildPurpose.sibling.declaredEffect;
    const actionId = verified.signedChildPurpose.sibling.reviewWorkflowAction || declaredRunRead
        ? verified.effectActionId : verified.binding.actionId;
    const allowed = Object.hasOwn(purposes, actionId) ? purposes[actionId] : undefined;
    if (!allowed || verified.effectActionId !== actionId
        || !verified.signedChildPurpose.sibling.reviewWorkflowAction && verified.target.kind !== 'machine') return false;
    if (isAccountEncryptionCurrentnessHttpRead(proof)) return true;
    if (proof.method.toUpperCase() !== 'POST' || proof.path !== WORKFLOW_RUN_STORAGE_HTTP_PATH
        || !proof.body || typeof proof.body !== 'object' || Array.isArray(proof.body)) return false;
    const body = proof.body as Readonly<Record<string, unknown>>;
    const reattachFact = verified.binding.actionId === 'workflow.run.resume' && body.operation === 'invocations.fact'
        && (body.resolution === 'observed_terminal_execution' || body.resolution === 'root_list_progress')
        && Number.isSafeInteger(body.expectedRevision) && Number(body.expectedRevision) >= 0 && body.parentAttempt === undefined;
    // Signed HTTP ingress verifies external Action reads once; storage retains
    // strict parsing, resource, mode and CAS checks. Only executor operations
    // require a separate worker publisher proof.
    return typeof body.operation === 'string' && (allowed.includes(body.operation) || reattachFact)
        && body.publisherMachineId === verified.binding.machineId;
}

/** The installed host derives private operands; domain routes still own current resource access. */
async function isSessionSectionHttpPurpose(verified: VerifiedSignedChildRequest,
    proof: ExternalActionExecutionRequestProof): Promise<boolean> {
    if (verified.binding.actionId === 'session.folder.set' && verified.effectActionId === 'session.folder.set') {
        const batch = readSessionSnapshotBatchHttpDemand(proof);
        if (batch) return batch.sessionIds.length > 0 && batch.sessionIds.length === verified.binding.sessionIds?.length
            && !batch.underSessionId
            && batch.sessionIds.every(sessionId => verified.binding.sessionIds?.includes(sessionId) === true);
    }
    if (isSessionSectionActionIdV1(verified.effectActionId)) {
        const purpose = readSessionSectionActionHttpPurposeV1(verified.effectActionId, {
            ...proof, sessionRouteSessionId: proof.sessionRouteTarget?.sessionId,
        });
        if (!purpose) return false;
        for (const sessionId of purpose.sessionIds) {
            if (!await isExternalActionSessionTargetWithinGrant(verified.binding, sessionId)) return false;
        }
        return true;
    }
    if (!verified.signedChildPurpose.sibling.sectionArchive
        && !verified.signedChildPurpose.sibling.stopChild) return false;
    const sessionId = proof.sessionRouteTarget?.sessionId;
    const sessionPath = sessionId ? `/v2/sessions/${encodeURIComponent(sessionId)}` : null;
    if (verified.effectActionId === 'session.archive' && proof.method.toUpperCase() === 'POST') {
        return sessionPath !== null && proof.sessionRouteTarget?.actionId === 'session.archive'
            && proof.method.toUpperCase() === 'POST' && proof.path === `${sessionPath}/archive`
            && SessionArchiveHttpBodyV1Schema.safeParse(proof.body).success;
    }
    if (isSessionStopRetirementHttpPurpose(verified, proof)) return true;
    if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined) return false;
    // These are the incumbent Stop observations, not a second Stop admission.
    return isAccountEncryptionCurrentnessHttpRead(proof)
        || sessionPath !== null && (proof.path === sessionPath || proof.path === `${sessionPath}?accessProjectionVersion=1`)
        || proof.path === `/v1/machines/${encodeURIComponent(verified.binding.machineId)}`;
}

export async function verifyExternalActionDomainExecutionRequest(
    proof: ExternalActionExecutionRequestProof,
): Promise<VerifiedExternalActionExecutionRequest | null> {
    if (proof.deploymentChildExecution && !proof.deploymentChildExecution.externalActionExecution.deploymentChildRouting) {
        const target = decodeExternalActionResolvedTargetV1(proof.encodedTarget);
        const verified = target && await verifyBackupReceiverSetupRunHttp(proof, proof.effectActionId, target);
        return verified || refuseExternalActionExecutionRequest('deployment_child_http', proof);
    }
    const verified = await verifyCommon(proof);
    if (!verified) return null;
    const refuse = (phase: ExternalActionAuthorizationRefusalPhase, failure?: ActionExecuteFailure, reason?: DeploymentChildHttpRefusalReason) =>
        refuseExternalActionExecutionRequest(phase, proof, failure, { rootActionId: verified.binding.actionId, effectActionId: verified.effectActionId }, reason);
    const snapshotBatch = readSessionSnapshotBatchHttpDemand(proof);
    if (proof.path === '/v2/sessions/read-batch' && !snapshotBatch) return refuse('verification_purpose');
    // All reachable roots spend the same resolved private phase, including
    // approval/invoke wrappers. Finite preview corpus permission is separate.
    if (verified.effectActionId === 'follow.preview' && isSessionFollowActionHttpRequestV1('follow.preview', {
        method: proof.method, path: proof.path, body: proof.body, routeInput: proof.routeInput,
        sessionRouteSessionId: proof.sessionRouteTarget?.sessionId,
    })
        && !('authentication' in verified.binding) && isApiTokenGrantRestrictedV1(verified.binding.grant)) return refuse('credential_action_admission');
    const sessionIds = new Set([
        ...(proof.sessionRouteTarget ? [proof.sessionRouteTarget.sessionId, ...(proof.sessionRouteTarget.additionalSessionIds ?? [])] : []),
        ...(snapshotBatch?.sessionIds ?? []), ...(snapshotBatch?.underSessionId ? [snapshotBatch.underSessionId] : []),
    ]);
    for (const sessionId of sessionIds) {
        if (!await isExternalActionSessionTargetWithinGrant(verified.binding, sessionId)) return refuse('resolved_target');
    }
    // A Session-list root admitted one exact Session set; its batch effect names exactly that set, never a subset or a sibling.
    if (new URL(proof.path, 'http://home.invalid').pathname === SESSION_ORGANIZATION_BATCH_HTTP_PATH_V1
        && !isExternalActionSessionBatchBodyBoundV1(verified.binding, proof.body)) return refuse('resolved_target');
    if (verified.binding.handoffPreflight && (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
        || proof.path !== `/v1/machines/${encodeURIComponent(verified.binding.machineId)}`)) return refuse('verification_purpose');
    const relay = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(proof.body);
    const isAdmittedRootRelay = proof.method.toUpperCase() === 'POST'
        && proof.path === `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${encodeURIComponent(verified.binding.actionId)}`
        && relay.success && relay.data.executionAuthorization?.token === proof.authorizationToken
        && sameManagedInput(relay.data.executionAuthorization.binding, verified.binding)
        && isExternalActionAuthorizationBoundToEnvelope(verified.binding, { actionId: verified.effectActionId,
            machineId: relay.data.machineId, envelope: relay.data.envelope });
    const root = SignedRootActionIdSchema.safeParse(verified.binding.actionId);
    const rootSpec = root.success ? getActionSpec(root.data) : null;
    const templateHttpPurpose = await readBotTemplateHttpPurpose(verified, proof);
    const signedLinkHttpPurpose = readExternalActionArtifactSignedInLinkPurpose(verified.binding.actionId, proof);
    const nativePurpose = rootSpec?.originalExecution?.nativePurpose;
    const widgetBoardPurpose = !('authentication' in verified.binding) && proof.sessionRouteTarget
        && isWidgetSessionBoardRootActionIdV1(verified.binding.actionId);
    const rootMachineAction = MachineAccessActionIdSchema.safeParse(verified.binding.actionId);
    const effectMachineAction = MachineAccessActionIdSchema.safeParse(verified.effectActionId);
    const readsExecutionMachine = verified.binding.requesterOperationRead
        ? verified.signedChildPurpose.requesterOperationRead === 'machineLookup'
        : isExactExecutionMachineLookup(verified.binding.machineId, proof) && root.success
        && (((rootSpec?.executionPlacements ?? [rootSpec?.executionPlacement]).includes('machine')
                || rootSpec?.executionPlacement === 'session'
                || verified.binding.sessionActionOrigin && isLedSubtreeSessionLifecycleActionId(root.data))
            && verified.binding.target.kind === 'machine' && verified.binding.target.machineId === verified.binding.machineId
            || getActionSpec(root.data).executionPlacement === 'session' && verified.target.kind === 'session'
            || root.data === PET_IMPORT_ACTION_ID_V1
            && resolveMachineRpcExternalActionEffectV1(PET_DAEMON_RPC_METHODS.VALIDATE_PACKAGE, verified.binding) === root.data)
        && (verified.effectActionId === verified.binding.actionId
            || isContributedActionRoot(verified.binding.actionId)
            || verified.signedChildPurpose.sibling.archiveStop
            || verified.signedChildPurpose.sibling.reviewScmPreparation
            || verified.signedChildPurpose.sibling.projectPrepareReview)
        // A Session-placed handoff phase is delivered to the one Machine its continuation binds.
        || Boolean(verified.binding.handoffContinuation) && isOriginalAccountHandoffAction(verified.binding.actionId)
        && verified.effectActionId === verified.binding.actionId && verified.binding.target.kind === 'machine'
        && verified.binding.target.machineId === verified.binding.machineId
        && isExactExecutionMachineLookup(verified.binding.machineId, proof);
    const managedRoot = ManagedMachineActionIdV1Schema.safeParse(verified.binding.actionId);
    const admittedReadRootRequesterGet = isAdmittedReadRootRequesterGet(verified, proof);
    const reviewedMachineSetupChild = verified.signedChildPurpose.reviewedMachineSetupChild
        && verified.reviewedChildAdmission?.actionId === verified.effectActionId;
    let managedGuestActivity: VerifiedExternalActionExecutionRequest['managedGuestActivity'];
    let deploymentChildMachineRead: DeploymentChildMachineRead | undefined;
    let setupMachineReadId: string | undefined;
    let managedBoundSessionPurpose: boolean | null;
    let deploymentChildArtifactRead: VerifiedExternalActionExecutionRequest['deploymentChildArtifactRead'];
    let approvalArtifactAuthorized: true | undefined;
    let registryAppUpdateRead: VerifiedExternalActionExecutionRequest['registryAppUpdateRead'];
    let backupHttpPurpose: DeploymentBackupHttpPurpose | undefined;
    const native = verified.binding.deploymentNativeAdmission;
    if (!verified.deploymentChildRouting && verified.effectActionId === verified.binding.actionId
        && isDeploymentDomainNativeAdmissionV1(native) && native.maintenanceSource) {
        const artifactId = readArtifactGetHttpPurpose(proof);
        const source = artifactId === native.maintenanceSource.contentArtifactId
            ? await inReadSnapshot(tx => readDeploymentDomainMaintenanceSourceInTx(tx, verified.binding, verified.effectActionId, artifactId),
                { transactionClass: 'artifact-read' })
            : null;
        if (source === false) return refuse('deployment_domain_preparation',
            { ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied' });
        if (source) deploymentChildArtifactRead = source;
    }
    if (verified.acceptedDeploymentReceipt && verified.binding.actionId === 'deployments.teardown'
        && verified.effectActionId === verified.binding.actionId) {
        const artifactId = readArtifactGetHttpPurpose(proof);
        const content = artifactId ? await readAcceptedDeploymentTeardownDomainContentInTx(db, verified.binding, artifactId) : null;
        if (content) deploymentChildArtifactRead = { content, requesterAccountId: verified.binding.accountId };
    }
    const nativePublication = verified.signedChildPurpose.candidatePublication
        && (proof.path === '/v1/artifacts'
            || /^\/v1\/artifacts\/[^/?#]+(?:\/access\/(?:grants|recipients|key-envelopes))?$/u.test(proof.path)
                && (proof.method.toUpperCase() !== 'GET' || proof.path.includes('/access/')
                    || !verified.deploymentChildRouting && verified.signedChildPurpose.rolloutRecoveryScope !== undefined));
    // An admitted receipt retains the candidate ID as its stages advance.
    // Its child reads use the receipt's custody.
    const reviewedCandidateArtifact = verified.acceptedDeploymentReceipt || verified.deploymentChildAdmission?.acceptedReceipt ? undefined
        : readReviewedDeploymentCandidateArtifactPurpose(verified.binding, verified.effectActionId, proof);
    const domainContentRead = verified.deploymentDomainPurpose?.kind === 'domain-content-read'
        ? verified.deploymentDomainPurpose : undefined;
    const domainPreparation = verified.deploymentChildRouting ? null
        : await readDeploymentDomainPreparationHttpPurpose(db, verified.binding, verified.effectActionId, proof,
        verified.deploymentDomainPurpose?.kind === 'admission' ? verified.deploymentDomainPurpose.input.environmentId : undefined,
        verified.acceptedDeploymentReceipt !== undefined, {
            artifact: isReadOnlyArtifactHttpPurpose(proof),
            environment: isAccountActionHttpOperation('deployments.environments.get', proof),
        }, domainContentRead ? { artifactId: domainContentRead.artifactId,
            environmentId: verified.acceptedDeploymentReceipt?.environmentId } : undefined);
    const nativeReview = await readDeploymentNativeReviewHttpPurpose(verified, proof);
    let lifecycleObservationHttpPurpose: boolean | null;
    let accountHttpPurpose: boolean | null;
    let accountHttpRefusal: ExternalActionAuthorizationRefusalPhase | undefined;
    let accountHttpFailure: ActionExecuteFailure | undefined;
    if (domainPreparation === false) return refuse('deployment_domain_preparation', domainContentRead
        ? { ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied' } : undefined);
    const workflowTrust = readWorkflowProjectTrustHttpPurpose(proof);
    if (proof.path === PROJECT_TRUST_MIGRATION_LIST_PATH_V1) return refuse('verification_purpose');
    if (proof.path.split('?')[0] === AUTOMATION_SESSION_SEND_SELECTION_HTTP_PATH_V1) {
        if (proof.path !== AUTOMATION_SESSION_SEND_SELECTION_HTTP_PATH_V1 || proof.method.toUpperCase() !== 'GET'
            || proof.body !== undefined || proof.reviewedChild !== undefined || !verified.boundMachineSigned
            || verified.effectActionId !== verified.binding.actionId
            || !isProtectedForeignApiTokenSessionSendV1(verified.binding) && !isOwnSessionTargetRootV1(verified.binding)) {
            return refuse('verification_purpose');
        }
    } else if (isOwnSubtreeObservationHttpRead(verified, snapshotBatch)) {
        // The batch route keeps the requester's access and the current managed subtree.
    } else if (proof.deploymentPreviewArtifactAdmission !== undefined) {
        const { binding, effectActionId } = verified;
        const artifactId = readArtifactGetHttpPurpose(proof);
        if (binding.actionId !== DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 || effectActionId !== binding.actionId || !artifactId)
            return refuse('verification_purpose');
        const content = openDeploymentPreviewArtifactRead(binding, artifactId, proof.deploymentPreviewArtifactAdmission);
        if (!content) return refuse('verification_purpose');
        deploymentChildArtifactRead = { content, requesterAccountId: binding.accountId };
    } else if (workflowTrust) {
        const { actionId, serverIdentityId } = verified.binding;
        if (actionId !== verified.effectActionId || !verified.boundMachineSigned || verified.target.kind !== 'machine'
            || workflowTrust.projectHomeId !== serverIdentityId) return refuse('workflow_run_purpose');
        if (actionId === APPROVAL_REQUEST_DECIDE_ACTION_ID_V1) {
            if (!workflowTrust.mutation || !await isApprovedRepositoryWorkflowTrustMutation(verified, proof, workflowTrust.mutation)) {
                return refuse('workflow_run_purpose');
            }
        } else if (!isWorkflowProjectTrustReadActionIdV1(actionId)
            || workflowTrust.mutation && (verified.effectiveAuthority !== 'present_user'
                || actionId !== WORKFLOW_RUN_START_ACTION_ID_V1 && actionId !== WORKFLOW_DEFINITION_UPDATE_ACTION_ID_V1)) {
            return refuse('workflow_run_purpose');
        }
    } else if (proof.reviewedChild?.role === PROJECT_CHECKOUT_TEARDOWN_TRUST_READ_ROLE_V1) {
        // The requester's installation signs the body. The Trust route validates
        // its Project and reads the authenticated requester's Account row.
        if (!isProjectCheckoutRemovalActionIdV1(verified.binding.actionId)
            || proof.reviewedChild.actionId !== verified.binding.actionId || verified.effectActionId !== verified.binding.actionId
            || !isRequesterOwnMachineRequest(verified) || proof.method !== 'POST'
            || proof.path !== `${PROJECT_TRUST_ROUTE_V1}/read`) return refuse('verification_purpose');
    } else if (verified.restrictedMachineSpawn === true && proof.restrictedMachineSessionRoute) {
        // The signed proof carries the root. HTTP route admission binds its installed Session operand.
    } else if (isExternalActionApprovalArtifactPurpose({ binding: verified.binding, effectActionId: verified.effectActionId,
        method: proof.method, path: proof.path, body: proof.body })) {
        approvalArtifactAuthorized = true;
    } else if (isAccountEncryptionCurrentnessHttpRead(proof) && !proof.reviewedChild
            && !('authentication' in verified.binding)
            && (isApiTokenGrantRestrictedV1(verified.binding.grant)
                || verified.binding.actionId === ACTION_OPERATION_CANCEL_ACTION_ID_V1
                    && proof.path === ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1)
            && verified.binding.accountEncryptionMode === 'e2ee' && verified.effectActionId === verified.binding.actionId
            && isRequesterOwnMachineRequest(verified)) {
        // The Action's E2EE Ask writer reads the admitted requester's public seal recipient.
    } else if (isApiTokenOwnContentAccessHttpPurpose(verified, proof)) {
        // The token handlers resolve only the verified root's own content access.
    } else if (isDeploymentApprovalMetadataPreparationActionIdV1(verified.binding.actionId)
        && verified.effectActionId === verified.binding.actionId
        && await isDeploymentEnvironmentHttpReadInAdmittedScopeInTx(db, verified.binding, proof, true)) {
        // Mint admitted this root's exact Environment. This projection opens no content.
    } else if (verified.setupReceiverMachineId !== undefined) {
        // A Setup target's own signature admits no other root purpose.
        if (!await isDeploymentPreparationHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof,
            { authenticationAuthority: verified.effectiveAuthority, authenticationEvidence: verified.principal.authenticationEvidence },
            isReadOnlyArtifactHttpPurpose, undefined, verified.setupReceiverMachineId)) return refuse('deployment_setup_receiver_purpose');
    } else if (reviewedMachineSetupChild) {
        const purpose = readReviewedMachineSetupHttpPurpose(verified, proof);
        if (!purpose) return refuse('machine_setup_purpose');
        setupMachineReadId = purpose.machineId;
    } else if (verified.signedChildPurpose.sibling.machineSetupPlanRead) {
        // The signed-purpose owner already bound this nested Plan read to
        // Apply's exact Home and Machine; the resolve route owns its copies.
    } else if (verified.signedChildPurpose.reviewedSessionAgentReadinessChild) {
        // These finite children need the existing requester Machine codec only.
        // Installation permission is consumed at the install RPC admission.
        if (proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
            || !isAccountEncryptionCurrentnessHttpRead(proof)
                && proof.path !== `/v1/machines/${encodeURIComponent(verified.binding.machineId)}`) return refuse('session_agent_readiness_purpose');
    } else if (verified.signedChildPurpose.prepareSession) {
        // The signed child owner already bound these actual codec/Session reads.
        // Ordinary Session routes retain their access checks; preparation is not re-decided in P.
    } else if (verified.signedChildPurpose.domainAlertsDefaults) {
        if (await readDeploymentEnvironmentContentPreparationHttpPurpose(db, verified.binding, verified.effectActionId, proof) !== true)
            return refuse('deployment_preparation');
    } else if (verified.createPreparationAdmission || verified.deploymentPreparationSourceRead
        || verified.deploymentTargetRetentionAdmission || verified.deploymentReviewedSetupRead
        || verified.acceptedDeploymentReceipt?.read || verified.acceptedDeploymentReceipt?.platformMaterial
        || verified.acceptedDeploymentReceipt && verified.signedChildPurpose.deploymentWorkspaceRead
        || verified.signedChildPurpose.deploymentReferenceRead
        || verified.actionMaterialAdmission || verified.actionBrokerAdmission || verified.quotaBrokerAdmission) {
        // verifyCommon already consumed the one purpose + admitted-job result.
    } else if (domainPreparation === true) {
        // The existing owner matched this exact private candidate or prepared
        // Domain operand, including its reviewed child's root Environment.
    } else if (verified.deploymentDomainPurpose) {
        // The Domain purpose owner admitted these signed bytes; its accepted
        // capture (or prepared-content CAS owner) retains the job relationship.
    } else if (nativeReview !== null) {
        if (!nativeReview) return refuse('verification_purpose');
    } else if (reviewedCandidateArtifact) {
        deploymentChildArtifactRead = { content: reviewedCandidateArtifact, requesterAccountId: verified.binding.accountId };
    } else if (nativePublication) {
        if (verified.deploymentChildRouting && verified.deploymentChildRouting.kind !== 'prepare') return refuse('deployment_publication_child_kind');
        const guardRoute = isDeploymentCandidateMutationGuardRoute(verified.binding, verified.effectActionId, proof, verified.signedChildPurpose.rolloutRecoveryScope);
        if (guardRoute === 'refuse') return refuse('deployment_publication_purpose');
        if (guardRoute === 'check_db'
            && !await isDeploymentCandidatePublicationHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof, verified.deploymentChildAdmission?.rolloutRecovery)) {
            return refuse('deployment_publication_purpose');
        }
    } else if (verified.signedChildPurpose.rolloutRecoveryScope && !verified.deploymentChildRouting) {
        if (!isDeploymentNativeHttpPurpose(verified, proof)) return refuse('deployment_preparation');
    } else if (verified.deploymentChildRouting) {
        const machinePath = /^\/v1\/machines\/([^/?#]+)$/u.exec(proof.path);
        const routing = verified.deploymentChildRouting;
        if (proof.method.toUpperCase() === 'GET' && machinePath) {
            let machineId: string;
            try { machineId = decodeURIComponent(machinePath[1]); } catch { return refuse('deployment_child_machine_path'); }
            if (proof.body !== undefined || encodeURIComponent(machineId) !== machinePath[1]
                || proof.routeInput !== undefined && !sameStrictJsonValue(proof.routeInput, { id: machineId })) return refuse('deployment_child_machine_request');
            if (!verified.deploymentChildAdmission) return refuse('deployment_child_machine_admission');
            deploymentChildMachineRead = await readDeploymentChildMachineReadInTx(db, verified.deploymentChildAdmission, machineId,
                { authenticationAuthority: verified.effectiveAuthority, authenticationEvidence: verified.principal.authenticationEvidence },
                proof.deploymentChildExecution?.archiveOrigin) ?? undefined;
            if (!deploymentChildMachineRead) return refuse('deployment_child_machine_read');
        } else {
            const peerGrantTarget = readDeploymentChildPeerGrantTarget(proof);
            const archiveOrigin = proof.deploymentChildExecution?.archiveOrigin;
            if (peerGrantTarget) {
                if (!archiveOrigin || !verified.deploymentChildSigner) return refuse('deployment_child_peer_proof');
                if (!verified.deploymentChildAdmission) return refuse('deployment_child_peer_admission');
                deploymentChildMachineRead = await readDeploymentChildMachineReadInTx(db, verified.deploymentChildAdmission, peerGrantTarget,
                    { authenticationAuthority: verified.effectiveAuthority, authenticationEvidence: verified.principal.authenticationEvidence }, archiveOrigin) ?? undefined;
                if (!deploymentChildMachineRead) return refuse('deployment_child_peer_read');
            } else {
                if (archiveOrigin) return refuse('deployment_child_archive_purpose');
                const purpose = await readDeploymentChildHttpPurposeInTx(db, routing, { ...proof,
                    nativeIncumbentSource: proof.deploymentChildExecution?.nativeIncumbentSource }, verified.deploymentChildAdmission)
                    // Preparation probes and reopens its issued candidate before
                    // receipt admission. Publication owns that exact identity.
                    || routing.kind === 'prepare' && proof.method.toUpperCase() === 'GET'
                        && await isDeploymentCandidatePublicationHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof, verified.deploymentChildAdmission?.rolloutRecovery);
                if (!purpose) return refuse('deployment_child_http', undefined, 'child_purpose');
                if (typeof purpose === 'object') {
                    if ('artifactContentReference' in purpose) deploymentChildArtifactRead = {
                        content: purpose.artifactContentReference, requesterAccountId: verified.binding.accountId,
                    };
                    else backupHttpPurpose = { acceptedDeploymentReceipt: { read: purpose.metadataRead } };
                }
            }
        }
    } else if (verified.binding.registryAppUpdateAdmission) {
        const environmentId = verified.effectActionId === 'deployments.environments.get'
            && isAccountActionHttpOperation('deployments.environments.get', proof)
            && await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)
            ? DeploymentEnvironmentGetInputV1Schema.parse(proof.routeInput).environmentId : undefined;
        const current = environmentId ? undefined
            : await readAdmittedRegistryAppUpdateScopeInTx(db, verified.binding.registryAppUpdateAdmission);
        const artifact = /^\/v1\/artifacts\/([^/?#]+)$/u.exec(proof.path);
        const artifactContent = artifact === null ? undefined
            : current?.artifactContents.find(reference => encodeURIComponent(reference.contentArtifactId) === artifact[1]);
        const content = verified.effectActionId === verified.binding.actionId && isReadOnlyArtifactHttpPurpose(proof)
            && (isAccountEncryptionCurrentnessHttpRead(proof) || artifactContent !== undefined);
        if (!isAdmittedRootRelay && !readsExecutionMachine && !environmentId && !content) return refuse('deployment_registry_purpose');
        if (environmentId) registryAppUpdateRead = { environmentId };
        if (content && artifactContent) deploymentChildArtifactRead = {
            content: artifactContent, requesterAccountId: verified.binding.accountId,
        };
    } else if (verified.binding.actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1
        || verified.binding.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1) {
        if (!isAdmittedRootRelay && !readsExecutionMachine
            && await readDeploymentEnvironmentSetupHttpPurpose(db, verified.binding, verified.effectActionId, proof) !== true)
            return refuse('deployment_preparation');
    } else if (verified.binding.actionId === 'deployments.backups.restore' || isDeploymentBackupActionIdV1(verified.binding.actionId)) {
        if (!isAdmittedRootRelay && !readsExecutionMachine) {
            const purpose = await readDeploymentBackupHttpPurpose(verified, proof);
            if (!purpose) return refuse('deployment_restore_purpose');
            backupHttpPurpose = purpose;
        }
    } else if (verified.binding.actionId === 'deployments.restart') {
        // Restart consumes its native handle, not Environment, receipt or Artifact
        // content. Only transport of the exact admitted root/codec remains.
        if (!isAdmittedRootRelay && !readsExecutionMachine) return refuse('deployment_restart_purpose');
    } else if (verified.binding.actionId === DEPLOYMENT_DATA_SIZE_ACTION_ID_V1
        || verified.binding.actionId === ACTION_INVOKE_ACTION_ID_V1 && verified.binding.deploymentReadAdmission?.actionId === ACTION_INVOKE_ACTION_ID_V1
            // A database target list reads under isContributedRootEnvironmentRead, confined to its admitted Environment.
            && !('databaseEnvironment' in verified.binding.deploymentReadAdmission)) {
        if (!isAdmittedRootRelay && !readsExecutionMachine) {
            const purpose = await readDeploymentDataQueryHttpPurpose(verified, proof);
            if (!purpose) return refuse('deployment_native_read_purpose');
            backupHttpPurpose = purpose;
        }
    } else if (verified.binding.actionId === PROJECT_READINESS_ACTION_IDS_V1[0]) {
        if (!isAdmittedRootRelay && !readsExecutionMachine) {
            const purpose = await readProjectReadinessHttpPurpose(verified, proof);
            if (!purpose) return refuse('deployment_native_read_purpose');
            backupHttpPurpose = purpose;
        }
    } else if (isDeploymentReadActionIdV1(verified.binding.actionId)) {
        // Not folded into the read-root rule: this sets the read purpose the native deployment route consumes.
        const purpose = await readDeploymentNativeReadHttpPurpose(verified, proof, isAdmittedRootRelay || readsExecutionMachine);
        if (!purpose) return refuse('deployment_native_read_purpose');
        backupHttpPurpose = purpose;
    } else if (verified.signedChildPurpose.preparationRead
        && isDeploymentDomainMetadataReadActionIdV1(verified.signedChildPurpose.preparationRead.actionId)) {
        // The read owner already bound this membership transport to its admitted Home and Environment.
    } else if ((verified.binding.actionId === 'deployments.templates.instantiate' || verified.binding.actionId === 'deployments.environments.create')
        && verified.signedChildPurpose.nativeTransition) {
        // verifyCommon has already admitted this exact installed receipt continuation.
    } else if (verified.acceptedDeploymentReceipt && (isDeploymentPreparationActionIdV1(verified.binding.actionId)
        || verified.binding.deploymentPreparationAdmission?.operation === 'create')) {
        // Preparation finished when this root acquired its receipt. Continue
        // through the native HTTP purpose owner without admitting preparation again.
        const nativeEffect = verified.effectActionId === verified.binding.actionId ? 'deployments.deploy' : verified.effectActionId;
        if (!isAdmittedRootRelay && !readsExecutionMachine
            && !await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof,
                verified.acceptedDeploymentReceipt.environmentId)
            && !isDeploymentNativeHttpPurpose({ binding: verified.binding, effectActionId: nativeEffect }, proof)) return refuse('deployment_preparation');
    } else if (isDeploymentPreparationActionIdV1(verified.binding.actionId)
        || verified.binding.deploymentPreparationAdmission?.operation === 'create') {
        const authentication = { authenticationAuthority: verified.effectiveAuthority,
            authenticationEvidence: verified.principal.authenticationEvidence };
        const effectSpec = ActionIdSchema.safeParse(verified.effectActionId);
        // Declared sibling reads use the admitted read scope; the root's own
        // preparation reads (such as Source defaults) stay with the preparation owner.
        const declaredRead = verified.effectActionId !== verified.binding.actionId
            && effectSpec.success && getActionSpec(effectSpec.data).sideEffectClass === 'read';
        // Mint owns preparation authority. This exact signed relay retains its
        // admitted input; it does not acquire Source, Machine or Environment access again.
        const admitted = isAdmittedRootRelay ? verified.binding.deploymentPreparationAdmission !== undefined
            : declaredRead ? await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)
            : await isDeploymentPreparationHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof, authentication,
                isReadOnlyArtifactHttpPurpose, (_nativeProof, readActionId) => readActionId
                    ? isAccountActionHttpOperation(readActionId, proof)
                    : isDeploymentNativeHttpPurpose(verified, proof)
                    || verified.signedChildPurpose.sibling.deploymentRead
                        && isAccountActionHttpOperation(verified.effectActionId, proof));
        if (!admitted) return refuse('deployment_preparation');
    } else if (readsExecutionMachine) {
        // Native Machine and Session RPC read the exact execution Machine's content codec
        // before delivery. This is not Account read authority or a family grant.
    } else if (verified.effectActionId !== 'session.folders.delete'
        && (isSessionSectionActionIdV1(verified.effectActionId)
            || isSessionOrganizationTagDisplayActionIdV1(verified.effectActionId))
        && proof.path === ACCOUNT_ENCRYPTION_CURRENTNESS_PATH_V1 && isAccountEncryptionCurrentnessHttpRead(proof)) {
        // The display codec reads the admitted requester's Account mode and write floor.
    } else if (decidesSessionSectionProjectV1(verified.binding.actionId) && verified.effectActionId === verified.binding.actionId
        && proof.path === `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`) {
        // Resolve retained checkout tuples inside the requester's encrypted workspace refs.
        const { binding } = verified;
        const rows = ProjectAccountRowListRequestV1Schema.safeParse(proof.body);
        if (proof.method.toUpperCase() !== 'POST' || proof.sessionRouteTarget || proof.reviewedChild
            || !isRequesterOwnMachineRequest(verified) || !rows.success
            || !sameManagedInput(rows.data, { kinds: ['workspace-ref'], serverId: binding.serverIdentityId })
            || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, rows.data)) {
            return refuse('session_section_purpose');
        }
        if (isTargetRestrictedTokenBinding(binding)) {
            refuseScopedTokenGrant(proof, 'target_not_granted');
            return null;
        }
    } else if (isSessionSectionActionIdV1(verified.binding.actionId)
        || isSessionSectionActionIdV1(verified.effectActionId)
        || verified.signedChildPurpose.sibling.sectionArchive
        || verified.signedChildPurpose.sibling.stopChild) {
        if (!await isSessionSectionHttpPurpose(verified, proof)) return refuse('session_section_purpose');
    } else if (verified.signedChildPurpose.sibling.reviewTeamVisibility) {
        // The child digest pins the exact consented grant. The Session access
        // route still owns manager authority and the required Team resource.
    } else if (verified.signedChildPurpose.reviewedManagedAcquirePurpose) {
        // The common signed-child owner binds new admission, then consumes the
        // retained creation's root/input/controller correspondence. The route
        // owns current submission and settlement; preset access is not re-run.
    } else if (verified.binding.actionId === 'workflow.trigger.run_now' && verified.effectActionId === verified.binding.actionId
        && isAccountEncryptionCurrentnessHttpRead(proof)) {
        // The person's own computer reads their Account mode before it starts the saved Workflow.
    } else if (verified.binding.actionId === 'workflow.trigger.run_now') {
        const match = /^\/v3\/automations\/([^/]+)\/run-now$/u.exec(proof.path);
        const selected = AutomationRunNowBodyV1Schema.safeParse(proof.body);
        const approved = verified.binding.scheduledSocialPostId;
        const matchesSelection = proof.body === undefined ? approved === undefined
            : selected.success && selected.data.scheduledSocialPostId === approved;
        if (proof.method.toUpperCase() !== 'POST' || !matchesSelection || !match
            || verified.effectActionId !== verified.binding.actionId
            || proof.idempotencyKey !== verified.binding.idempotencyKey) return refuse('automation_run_now_request');
        let automationId: string;
        try { automationId = decodeURIComponent(match[1]!); } catch { return refuse('automation_run_now_request'); }
        if (verified.binding.automationId !== undefined && verified.binding.automationId !== automationId) return refuse('automation_run_now_target');
        if ('grant' in verified.principal && !evaluateApiTokenGrantV1({ grant: verified.principal.grant,
            actionId: verified.binding.actionId, automationId, target: verified.target,
            targetMachineId: verified.binding.machineId }).ok) return refuse('automation_run_now_grant');
    } else if (verified.binding.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && verified.effectActionId === REVIEW_START_ACTION_ID_V1) {
        if (!await isWorkflowReviewStepHttpPurpose(verified, { ...proof,
            onRefusal: (phase, failure) => { accountHttpRefusal = phase; accountHttpFailure = failure; } })) {
            return refuse(accountHttpRefusal ?? 'workflow_run_purpose', accountHttpFailure);
        }
    } else if ((isWorkflowRunActionIdV1(verified.binding.actionId) || verified.signedChildPurpose.sibling.reviewWorkflowAction)
        && !admittedReadRootRequesterGet) {
        if (!isWorkflowRunActionHttpPurpose(verified, proof) && !isWorkflowStepActionHttpPurpose(verified, proof)
            && !await isWorkflowStepSessionHttpRead(verified, proof)) return refuse('workflow_run_purpose');
        // Direct and Session-origin Runs use the same requester storage port.
        // Automation workers retain their separate installed-publisher path.
    } else if (verified.binding.actionId === 'discussion.candidates.list' && !admittedReadRootRequesterGet) {
        // Its composed directory/roster reads keep this purpose; its own GETs use the read-root rule.
        // Native directory/roster routes still own current actor and resource access.
        if (!isDiscussionCandidateReadHttpPurpose(verified, proof, snapshotBatch)) return refuse('discussion_candidate_purpose');
    } else if ('credentialId' in verified.binding && verified.binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
        && verified.effectActionId === verified.binding.actionId && proof.path.startsWith(`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/`)) {
        // Spend the selected requester row before the general Session preparation reads can admit it.
        const { binding } = verified;
        const read = ProjectAccountRowReadRequestV1Schema.safeParse(proof.body);
        if (!binding.inPlaceWorkspaceId || !verified.boundMachineSigned || proof.sessionRouteTarget
            || proof.method.toUpperCase() !== 'POST' || proof.path !== `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`
            || !read.success || !sameManagedInput(read.data, {
                key: { kind: 'workspace-ref', serverId: binding.serverIdentityId, id: binding.inPlaceWorkspaceId },
            }) || proof.routeInput !== undefined && !sameManagedInput(proof.routeInput, read.data)) {
            return refuse('verification_purpose');
        }
        if (isTargetRestrictedTokenBinding(binding)) {
            refuseScopedTokenGrant(proof, 'target_not_granted');
            return null;
        }
    } else if (isSessionStateFieldActionHttpPurpose(verified, proof) || isSessionStopRetirementHttpPurpose(verified, proof)) {
        // The existing Session routes retain actor access, tuple CAS and publisher policy.
    } else if ((lifecycleObservationHttpPurpose = readInstalledLifecycleObservationHttpPurpose(verified, proof, snapshotBatch)) !== null) {
        if (!lifecycleObservationHttpPurpose) return refuse('session_subtree_observation_purpose');
    } else if (isSessionListHttpPurpose(verified, proof, snapshotBatch)
        || isSessionSourceKeyTransportHttpPurpose(verified, proof)
        || await isInstalledSessionLifecycleHttpPurpose(verified, proof)) {
        // Original-root observations and lifecycle operands (including Archive's
        // named Stop phase) retain signature, currentness and ordinary route access.
    } else if (!verified.binding.actionId.startsWith('follow.')
        && (rootSpec?.originalExecution?.accountEncryptionCurrentness === true
            || rootSpec?.executionPlacement === 'session' || verified.binding.sessionActionOrigin
            || isScmDiffSummaryRunAction(verified.binding.actionId))
        && (verified.effectActionId === verified.binding.actionId
            || verified.signedChildPurpose.sibling.archiveStop)
        && isAccountEncryptionCurrentnessHttpRead(proof)) {
        // The Session transport must admit persisted requester Account mode
        // before opening owner metadata. verifyCommon has already rechecked
        // the signed placement, Machine installation and principal.
    } else if (isAdmittedRootRelay || verified.binding.handoffPreflight
        || verified.binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1 && verified.binding.sessionPresetAcquisition?.admission
            && isManagedCreationChildHttpPurpose(verified, proof)) {
        // Exact root re-entry is not a family grant or a new originator.
    } else if (isManagedEnrollmentPolicyChildActionIdV1(verified.binding.actionId) && verified.binding.managedContinuation
        && verified.effectActionId === verified.binding.actionId
        && proof.method.toUpperCase() === 'POST'
        && proof.path.split('?')[0] === managedMachineActionEndpointPathV1('machines.managed.get')) {
        const request = ManagedResourceTargetV1Schema.safeParse(proof.body);
        if (!request.success || request.data.homeId !== verified.binding.serverIdentityId
            || request.data.managedId !== verified.binding.managedContinuation.managedId) return refuse('managed_enrollment_get_purpose');
    } else if (!managedRoot.success && isMachineConnectorSecretGrantHttpPurpose(verified.binding, verified.effectActionId, proof)) {
        // The signed setup scope names reviewed grants; configure retains its
        // exact-installation scope. The route owns proof and target access.
    } else if ((managedBoundSessionPurpose = await readManagedBoundSessionHttpPurpose(
        verified.binding, verified.effectActionId, proof)) !== null) {
        if (!managedBoundSessionPurpose) return refuse('managed_bound_session_setup');
    } else if (verified.binding.actionId === MACHINE_LIST_ACTION_ID_V1 && !admittedReadRootRequesterGet) {
        // API-token roots keep the list transport; a foreign custodian has no access to the requester's list.
        if (verified.effectActionId !== verified.binding.actionId
            || !isRequesterMachineActionHttpRead(verified, proof)) return refuse('verification_purpose');
    } else if (verified.binding.actionId === MACHINE_REPLACEMENT_SET_ACTION_ID_V1
        || verified.binding.actionId === MACHINE_REPLACEMENT_CLEAR_ACTION_ID_V1
        || verified.binding.actionId === MACHINE_REMOVE_ACTION_ID_V1) {
        const transport = getActionSpec(verified.binding.actionId).serverTransport;
        const target = verified.binding.target;
        const method = verified.binding.actionId === MACHINE_REMOVE_ACTION_ID_V1 ? 'POST' : transport?.method;
        const path = verified.binding.actionId === MACHINE_REMOVE_ACTION_ID_V1
            ? '/v1/machines/:machineId/revoke' : transport?.path;
        if (verified.effectActionId !== verified.binding.actionId || target.kind !== 'machine'
            || proof.method.toUpperCase() !== method
            || proof.path !== path?.replace(':machineId', encodeURIComponent(target.machineId))) return refuse('verification_purpose');
    } else if (verified.binding.actionId === WIDGET_CATALOG_LIST_ACTION_ID_V1
        && verified.effectActionId === verified.binding.actionId
        && proof.method.toUpperCase() === 'POST'
        && proof.path === PluginAvailabilityActionHttpPathsV1['account.plugins.availability.materializations.read']
        && PluginAvailabilityMaterializationsReadActionInputV1Schema.safeParse(proof.body).success) {
        // Materializations is a POST read outside the GET read-root rule. Machine admission
        // already refuses this root on a foreign custodian's Machine (target_unavailable).
    } else if (verified.binding.actionId === EXTERNAL_SESSION_CANDIDATES_LIST_ACTION_ID_V1) {
        const lookup = proof.method.toUpperCase() === 'POST' && proof.path === '/v2/sessions/lookup-by-tags'
            ? SessionLookupByTagsRequestV2Schema.safeParse(proof.body) : null;
        if (verified.effectActionId !== verified.binding.actionId
            || !isAccountEncryptionCurrentnessHttpRead(proof) && !(lookup?.success && lookup.data.matchExternalIdentity === true)) return refuse('verification_purpose');
    } else if (isMachineDeploymentReferenceHttpPurpose(verified, proof)) {
        // The native deployment read route owns requester access to each reference.
    } else if (verified.binding.actionId === MANAGED_EXEC_ACTION_ID_V1 && verified.effectActionId === MANAGED_EXEC_ACTION_ID_V1) {
        const admission = verified.binding.managedAdmission;
        const body = proof.body !== null && typeof proof.body === 'object' ? proof.body : null;
        if (admission?.actionId !== MANAGED_EXEC_ACTION_ID_V1 || proof.method.toUpperCase() !== 'POST'
            || proof.path !== '/v1/machines/managed/controller/context'
                && proof.path !== managedMachineActionEndpointPathV1('machines.managed.get')
            || !body || !('homeId' in body) || !('managedId' in body)
            || body.homeId !== admission.input.homeId || body.managedId !== admission.input.managedId) {
            return refuse('managed_machine_purpose');
        }
    } else if (verified.signedChildPurpose.managedExecWake) {
        // The signed purpose already pinned the exact power child and HTTP phase.
    } else if (verified.signedChildPurpose.managedProvisionerCatalog) {
        // The metadata routes enforce the signed actor's Account and Team visibility.
    } else if (managedRoot.success && !admittedReadRootRequesterGet) {
        const path = proof.path.split('?')[0];
        const method = proof.method.toUpperCase();
        const referencePurpose = isManagedReferenceCensusActionIdV1(verified.binding.actionId)
            && verified.effectActionId === verified.binding.actionId
            && method === 'POST' && path === machinePoolActionEndpointPathV1('machines.pools.list')
            && MachinePoolListInputV1Schema.safeParse(proof.body).success;
        const recovery = isExternalActionManagedResourceAction(verified.binding.actionId) ? verified.binding.managedAdmission : undefined;
        const parsedControl = isManagedControlAdmissionActionIdV1(verified.binding.actionId)
            ? ExternalActionManagedControlAdmissionV1Schema.safeParse(verified.binding.managedAdmission) : undefined;
        const control = parsedControl?.success ? parsedControl.data : undefined;
        const body = proof.body !== null && typeof proof.body === 'object' && !Array.isArray(proof.body)
            ? proof.body as Readonly<Record<string, unknown>> : null;
        const continuation = ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(proof.body);
        const childManagedId = continuation.success ? continuation.data.managedContinuation?.managedId : undefined;
        if (control && !referencePurpose) {
            const admittedControl = method === 'POST' && path === '/v1/machines/managed/controller/admit-control';
            if (admittedControl ? body?.action !== control.actionId || body.requestId !== verified.binding.requestId
                || !sameManagedInput(body.input, control.input)
                : method === 'GET' ? false : body?.homeId !== control.input.homeId || body.managedId !== control.input.managedId) return refuse('managed_control_purpose');
        }
        if (managedRoot.data === 'machines.managed.acquire') {
            if (method === 'POST' && path === '/v1/machines/managed/controller/admit') {
                // Admission creates the row; its canonical route validates the
                // requestId, compute projection and installed controller before spend.
            } else {
                const row = await readExternalActionManagedAcquireResourceInTx(db, verified.binding);
                if (!row || !(body?.homeId === row.homeId && body.managedId === row.id
                    || childManagedId === row.id)) return refuse('managed_acquire_resource');
            }
        }
        if (recovery) {
            // A creator recovery root is not a controller-wide read/effect
            // grant, even when the installed custodian signs the request.
            if (body?.homeId !== recovery.input.homeId || body.managedId !== recovery.input.managedId) {
                if (childManagedId !== recovery.input.managedId) return refuse('managed_recovery_target');
            }
        }
        // The managed controller namespace is the incumbent native-effect
        // owner. Its handlers additionally verify their exact named effect.
        const controllerPurpose = method === 'POST' && /^\/v1\/machines\/managed\/controller\/[^/]+$/u.test(path);
        const readPurpose = method === 'POST' && path === managedMachineActionEndpointPathV1('machines.managed.get');
        const directPurpose = method === 'POST'
            && ['machines.managed.list', 'machines.managed.get', 'machines.managed.birth.get', 'machines.managed.cancel', 'machines.managed.setup.skip'].includes(managedRoot.data)
            && path === managedMachineActionEndpointPathV1(managedRoot.data);
        // A retained controller may execute only the creator's reviewed revision.
        if (directPurpose && isManagedCreationMutationActionIdV1(managedRoot.data)
            && (!recovery || !sameManagedInput(body, recovery.input))) return refuse('managed_direct_revision');
        const childPurpose = isManagedCreationChildHttpPurpose(verified, proof);
        const setupPurpose = method === 'POST' && (managedRoot.data === 'machines.setup.apply'
            && ['/v1/machines/setup/resolve', '/v1/machines/setup/report'].includes(path)
            || managedRoot.data === 'machines.setup.plan' && path === '/v1/machines/setup/resolve');
        const boundSetup = method === 'POST' && path === '/v1/machines/setup/report'
            && getManagedBoundSetupReportActionIdsV1().some(action => action === managedRoot.data)
            ? MachineSetupReportInputV1Schema.safeParse(proof.body) : undefined;
        // Acquisition/recovery above already bound this report to its exact
        // retained resource. Only that root's controller installation can run Setup.
        const boundSetupPurpose = boundSetup?.success === true && 'target' in boundSetup.data
            && boundSetup.data.homeId === verified.binding.serverIdentityId
            && boundSetup.data.target.controller.machineId === verified.binding.machineId
            && boundSetup.data.target.controller.installationId === verified.binding.installationId;
        // Combined Setup uses one finite purpose for Run storage and selected
        // receiver installation publications, including plans without apps.
        const setupWorkflowPurpose = isMachineSetupCombinedActionIdV1(managedRoot.data)
            ? readReviewedMachineSetupHttpPurpose(verified, proof) : null;
        setupMachineReadId = setupWorkflowPurpose?.machineId;
        const setupHostReviewPurpose = (method === 'GET' && proof.body === undefined && path === '/v1/machines'
            || isAccountEncryptionCurrentnessHttpRead(proof))
            && (managedRoot.data === 'machines.setup.plan' || managedRoot.data === 'machines.setup.apply')
            && verified.effectActionId === managedRoot.data;
        const setupAppReadPurpose = deploymentPreparationOperationForActionV1(managedRoot.data) === 'setup'
            && await isDeploymentPreparationHttpPurposeInTx(db, verified.binding, verified.effectActionId, proof,
                { authenticationAuthority: verified.effectiveAuthority, authenticationEvidence: verified.principal.authenticationEvidence },
                isReadOnlyArtifactHttpPurpose);
        const connectorGrantReadPurpose = isMachineConnectorSecretGrantHttpPurpose(
            verified.binding, verified.effectActionId, proof);
        const guestPath = method === 'GET' ? /^\/v1\/machines\/([^/]+)$/u.exec(path) : null;
        const guestPurpose = guestPath && await readCurrentManagedGuestActivityInTx(db, verified.binding, guestPath[1]);
        if (!referencePurpose && !controllerPurpose && !readPurpose && !directPurpose && !childPurpose && !guestPurpose && !setupPurpose && !boundSetupPurpose
            && !setupHostReviewPurpose && !setupWorkflowPurpose && !setupAppReadPurpose && !connectorGrantReadPurpose) return refuse('managed_machine_purpose');
        if (guestPurpose) managedGuestActivity = guestPurpose;
    } else if (verified.signedChildPurpose.machineGrantSetRead) {
        // The signed child purpose bound the read to the admitted Machine.
        // The access route still projects the original requester's current access.
    } else if ((rootMachineAction.success || effectMachineAction.success) && !admittedReadRootRequesterGet) {
        if (!rootMachineAction.success || !effectMachineAction.success
            || rootMachineAction.data !== effectMachineAction.data) return refuse('machine_access_effect');
        const path = proof.path.split('?')[0];
        const method = proof.method.toUpperCase();
        const preparesKeys = rootMachineAction.data === 'machines.access.grant.set'
            || rootMachineAction.data === 'machines.access.prepareKeys';
        const keyPreparationPath = /^\/v1\/machines\/[^/]+\/data-key-envelopes$/u.test(path);
        // Existing C40 routes own original-custodian conversion; Machine
        // audience routes independently own current Manage.
        const custodianPreparationPath = preparesKeys && (
            method === 'GET' && (path === '/v1/account/encryption' || /^\/v1\/machines\/[^/]+(?:\/content-key\/transition)?$/u.test(path))
            || method === 'POST' && /^\/v1\/machines\/[^/]+\/content-key\/transition$/u.test(path)
        );
        if (keyPreparationPath) {
            if (!preparesKeys || (method !== 'GET' && method !== 'PATCH')) return refuse('machine_access_key_preparation');
        } else if (!custodianPreparationPath) {
            const transport = getActionSpec(rootMachineAction.data).serverTransport;
            if (!transport || method !== transport.method
                || !/^\/v1\/machines\/[^/]+\/access$/u.test(path)) return refuse('machine_access_transport');
        }
    } else if (verified.signedChildPurpose.sibling.projectExecutionPoolRead) {
        // The signed child purpose bound this read-only pool lookup to the finite Project root.
        // The Machine Pool route still enforces the original requester's own pool ACL.
    } else if (verified.binding.actionId === PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1) {
        if (!verified.signedChildPurpose.sibling.sourceSetupRead) return refuse('verification_purpose');
    } else if (verified.signedChildPurpose.sibling.projectStarterSourceSave) {
        // The signed child already bound the Source write; the route owns its audience and receipt.
    } else if (isProjectAccountMetadataHttpPurpose(verified, proof)) {
        // The installed signature spends the unchanged root as its original
        // requester, not the daemon's ambient bearer or a new Account grant.
    } else if (isOriginalAccountProjectAction(verified.binding.actionId)) {
        // Not folded into the read-root rule: only projects.open's own purpose may read a selected Source.
        const actionId = verified.binding.actionId;
        const path = proof.path.split('?')[0];
        if (verified.effectActionId !== actionId) return refuse('verification_purpose');
        const readsSource = actionId === 'projects.open' && proof.method.toUpperCase() === 'GET'
            && /^\/v1\/projects\/sources\/[^/]+$/u.test(path)
            && new URL(proof.path, 'http://home.invalid').searchParams.get('serverId') === verified.binding.serverIdentityId;
        const readsTrust = path === `${PROJECT_TRUST_ROUTE_V1}/read`
            || path === `${PROJECT_TRUST_ROUTE_V1}/list` && isRequesterOwnMachineRequest(verified);
        const opensProjectRows = actionId === 'projects.open'
            && [`${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/read`, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/list`, `${PROJECT_ACCOUNT_ROWS_ROUTE_V1}/mutate`].includes(path);
        const revocation = actionId === 'projects.trust.revoke' && path === `${PROJECT_TRUST_ROUTE_V1}/mutate`
            ? ProjectTrustMutationRequestV1Schema.safeParse(proof.body) : null;
        const revokesTrust = revocation?.success && revocation.data.content === null;
        if (!readsSource && (proof.method.toUpperCase() !== 'POST' || !readsTrust && !opensProjectRows && !revokesTrust)) return refuse('verification_purpose');
    } else if (isOriginalAccountHandoffAction(verified.binding.actionId)) {
        const path = proof.path.split('?')[0];
        const managedRead = verified.binding.actionId === SESSION_HANDOFF_ACTION_ID_V1
            && verified.binding.handoffAdmission
            && !verified.binding.handoffPreflight
            && !verified.binding.handoffContinuation
            && verified.effectActionId === SESSION_HANDOFF_ACTION_ID_V1
            && proof.method.toUpperCase() === 'POST'
            && path === managedMachineActionEndpointPathV1('machines.managed.get')
            ? ManagedResourceTargetV1Schema.safeParse(proof.body) : null;
        const managedWakeRead = managedRead?.success === true
            && managedRead.data.homeId === verified.binding.serverIdentityId;
        const child = managedWakeRead ? null : ExternalActionExecutionAuthorizationRequestV1Schema.safeParse(proof.body);
        if (!managedWakeRead && (verified.binding.actionId !== 'session.handoff' || !verified.binding.handoffAdmission
            || verified.binding.handoffPreflight
            || proof.method.toUpperCase() !== 'POST' || !child?.success
            || !(child.data.handoffContinuation && readHandoffContinuationIssuanceAction(path) !== null
                || child.data.handoffPreflight && path === bindExternalActionExecutionAuthorizationHttpPathV1('session.handoff')))) return refuse('verification_purpose');
    } else if (verified.binding.actionId === 'session.agent.transition' || verified.binding.actionId === 'session.continuation.inspect') {
        if (!await isSessionAgentTransitionHttpPurpose(verified, proof)) return refuse('verification_purpose');
    } else if (isUsagePriceActionIdV1(verified.binding.actionId)) {
        // The price read may spend its exact admitted Action input at Home.
        const actionId = verified.binding.actionId;
        if (verified.effectActionId !== actionId) return refuse('verification_purpose');
        if (!isAccountActionHttpOperation(actionId, proof)) {
            if (actionId !== USAGE_PRICE_ACTION_IDS.get || proof.method.toUpperCase() !== 'POST'
                || proof.path !== `${EXTERNAL_ACTION_HTTP_PATH_PREFIX_V1}${encodeURIComponent(actionId)}`) return refuse('verification_purpose');
            const envelope = ExternalActionRequestEnvelopeSchema.safeParse(proof.body);
            if (!envelope.success || envelope.data.v !== 1 || !isExternalActionAuthorizationBoundToEnvelope(verified.binding, {
                actionId, machineId: verified.binding.machineId, envelope: envelope.data,
            })) return refuse('verification_purpose');
        }
    } else if (nativePurpose === 'quota_read') {
        // Not folded into the read-root rule: the captured quota root keeps only its native quota purposes.
        if (verified.effectActionId !== verified.binding.actionId || !isQuotaReadHttpPurpose(verified.binding, proof)) return refuse('verification_purpose');
    } else if (verified.binding.actionId === 'agents.models.list') {
        // Automatic Summary models consume the requester's current default-auth
        // purposes row. Admit only that row and Account-mode currentness under
        // this same root; retained Settings and source maintenance are private.
        if (verified.effectActionId !== verified.binding.actionId
            || proof.method.toUpperCase() !== 'GET' || proof.body !== undefined
            || !['/v1/account/encryption/currentness',
                `${CONNECTED_ACCOUNT_CATALOG_ROWS_ROUTE_V1}/purposes`].includes(proof.path)) return refuse('verification_purpose');
    } else if (verified.binding.actionId === 'scm.diffSummary.reviewed.mark'
        || verified.binding.actionId === 'scm.diffSummary.reviewed.unmark'
        || verified.binding.actionId === 'scm.diffSummary.result.delete'
        || verified.binding.actionId === 'scm.diffSummary.result.clear') {
        // A collaborator cannot borrow the custodian's Account material. The
        // daemon comparison owner validates exact occurrences before this CAS;
        // the Home keeps mode admission and Account isolation authoritative.
        if (verified.effectActionId !== verified.binding.actionId
            || verified.binding.accountId !== verified.binding.custodianAccountId
            || !isScmReviewedMarksHttpPurpose(proof)) return refuse('verification_purpose');
    } else if (verified.binding.actionId === USAGE_SOURCE_DISCOVER_ACTION_ID
        || verified.binding.actionId === USAGE_SOURCE_GET_ACTION_ID
        || verified.binding.actionId === USAGE_SOURCE_DISMISS_ACTION_ID) {
        if (!isUsageSourceDismissalsHttpPurpose(verified, proof)) return refuse('verification_purpose');
    } else if (verified.binding.actionId === MACHINE_RESOURCES_OUTCOMES_READ_ACTION_ID_V1) {
        // Not folded into the read-root rule: its tested contract spends only its own KV prefix, and no flow needs more.
        if (verified.effectActionId !== verified.binding.actionId
            || !isMachineOutcomeSummaryHttpPurpose(proof)) return refuse('verification_purpose');
    } else if (nativePurpose === 'session_board_write' || widgetBoardPurpose) {
        const target = widgetBoardPurpose ? verified.target : verified.binding.target;
        const origin = verified.binding.sessionActionOrigin;
        if (verified.effectActionId !== verified.binding.actionId || target.kind !== 'session') return refuse('verification_purpose');
        // The requester installation signs the resolved Session. The captured PAT
        // scope and the Session routes' current access checks authorize that target.
        const admitsCaller = widgetBoardPurpose
            ? proof.sessionRouteTarget?.sessionId === target.sessionId && isRequesterOwnMachineRequest(verified)
            : origin ? origin.caller.sessionId === target.sessionId
                : 'authentication' in verified.binding && !verified.binding.workflowActionOrigin && isRequesterOwnMachineRequest(verified);
        if (!admitsCaller) return refuse('verification_purpose');
        const url = new URL(proof.path, 'http://home.invalid');
        const sessionPath = `/v2/sessions/${encodeURIComponent(target.sessionId)}`;
        const method = proof.method.toUpperCase();
        const mutation = method === 'PUT' && url.pathname === `${sessionPath}/board` && url.search === ''
            ? SessionBoardMutationV1Schema.safeParse(proof.body) : null;
        const query = Object.fromEntries(url.searchParams);
        const address = method === 'GET' && proof.body === undefined && url.pathname === `${sessionPath}/system-records/record`
            && Object.keys(query).length === Array.from(url.searchParams).length
            ? SessionSystemRecordAddressSchema.safeParse(query) : null;
        const readsSurface = address?.success && address.data.owner === 'host' && address.data.namespace === 'surface'
            && (address.data.kind === 'item.v1' || address.data.kind === 'layout.v1' && address.data.localId === 'layout');
        const readsSession = isExactSessionDetailHttpRead(proof, target.sessionId);
        const upsert = mutation?.success && mutation.data.operation === 'upsert_item' ? mutation.data : null;
        const writesBoard = upsert && (!widgetBoardPurpose || (
            verified.binding.actionId === WIDGET_SNAPSHOT_POST_ACTION_ID_V1
            && upsert.expectedItemRevision === null && upsert.destination === 'board' && upsert.placement !== undefined
            && (upsert.itemContent.t === 'encrypted'
                || upsert.itemContent.v.source.kind === 'declarative'
                    && upsert.itemContent.v.snapshot?.postedByAccountId === verified.binding.accountId)
        ));
        if (!readsSession && !readsSurface && !writesBoard) return refuse('verification_purpose');
    } else if (nativePurpose === 'pending_reset_start') {
        const admission = verified.binding.pendingResetStartAdmission;
        const purpose = readExternalActionPendingResetStartPurpose({ actionId: verified.effectActionId,
            method: proof.method, path: proof.path, body: proof.body });
        const preparesReset = (admission || verified.binding.actionId === 'session.pending.resetStart.cancel')
            && isExternalActionPendingResetStartReadPurpose({ method: proof.method,
            path: proof.path, body: proof.body, admission });
        if (verified.effectActionId !== verified.binding.actionId
            || !preparesReset && (!purpose || (admission ? !purpose.reset || !sameManagedInput(projectExternalActionPendingResetStartAdmissionV1(purpose), admission)
                : verified.binding.target.kind !== 'session' || purpose.sessionId !== verified.binding.target.sessionId))) return refuse('verification_purpose');
    } else if (verified.binding.actionId === 'teams.credentials.usage.export') {
        // The installed executor derives this consumed read from the admitted
        // export input. Home retains only its envelope digest, not the opened
        // query: it cannot independently reconstruct parent/child input equality.
        // The native signature binds the read bytes; the existing route still
        // owns current actor, Team and resource authorization.
        if (!verified.signedChildPurpose.sibling.teamUsage
            || !isAccountActionHttpOperation(verified.effectActionId, proof)) return refuse('verification_purpose');
    } else if (isSessionFollowActionIdV1(verified.binding.actionId) && verified.binding.actionId.startsWith('follow.')
        && !admittedReadRootRequesterGet) {
        // A finite Follow root cannot fall through to generic Session read
        // admission or spend a sibling Follow subaction; its own GETs use the read-root rule.
        if (verified.effectActionId !== verified.binding.actionId
            || !isAccountActionHttpOperation(verified.effectActionId, proof)) return refuse('verification_purpose');
    } else if (templateHttpPurpose !== null && !admittedReadRootRequesterGet) {
        if (!templateHttpPurpose) return refuse('verification_purpose');
    } else if (signedLinkHttpPurpose !== null && !admittedReadRootRequesterGet) {
        if (verified.effectActionId !== verified.binding.actionId
            || !(signedLinkHttpPurpose || verified.binding.actionId !== 'artifact.public_link.join'
                && isReadOnlyArtifactHttpPurpose(proof))) return refuse('verification_purpose');
    } else if (verified.signedChildPurpose.sibling.artifactUpdatePreparation
        || verified.binding.actionId === ARTIFACT_UPDATE_ACTION_ID_V1
            && verified.effectActionId === ARTIFACT_UPDATE_ACTION_ID_V1 && isArtifactJsonUpdateHttpPurpose(proof)) {
        // Artifact routes retain requester access, custody and revision checks for both phases.
    } else if (isSessionTargetPreparationHttpPurpose(verified, proof, snapshotBatch)
        || readAcceptedWorkspaceStatusRowsHttpPurpose(verified, proof) === true) {
        // Specialized roots above retain their narrower native-purpose contract.
        // General Session operands prepare only the signed selector read phases.
        // A PR-open root is no Session-target root; it reaches only the status row read.
    } else if (verified.binding.actionId === 'session.targets.resolve') {
        // Inspection has no final Session effect. A non-preparation read must
        // not borrow the generic read-root admission below (for example messages).
        return refuse('verification_purpose');
    } else if (verified.effectActionId === verified.binding.actionId
        && proof.method.toUpperCase() === 'GET' && proof.body === undefined && proof.path === '/v1/features/authenticated') {
        // Shared transport discovery runs only after each specialized native
        // purpose has enforced its own narrower phase contract.
    } else if (await isAdmittedDeclaredDeploymentReadInScope(verified.binding, verified.effectActionId, proof)) {
        // ActionSpec transport and the one admitted deployment scope own this
        // read; no per-purpose table entry is needed.
    } else if (await isContributedRootEnvironmentRead(verified, proof)) {
        // Environment and Artifact routes retain the requester's access; this opens no content custody.
    } else if (admittedReadRootRequesterGet || isAgentRequesterMachineInventoryRead(verified, proof)) {
        // Every route retains the requester's own access; a read root gains no mutation.
    } else if ((accountHttpPurpose = await isAccountActionHttpPurpose(verified, { ...proof,
        onRefusal: (phase, failure) => { accountHttpRefusal = phase; accountHttpFailure = failure; } }, snapshotBatch)) !== null) {
        // A specialized refusal is terminal before generic Session reads.
        if (!accountHttpPurpose) return refuse(accountHttpRefusal ?? 'verification_purpose', accountHttpFailure);
    } else if (!snapshotBatch && proof.sessionRouteTarget
        && (proof.method.toUpperCase() === 'GET' && proof.body === undefined
            || proof.sessionRouteTarget.actionId !== undefined
                && (proof.sessionRouteTarget.actionId === verified.effectActionId
                    || getActionSpec(proof.sessionRouteTarget.actionId).sideEffectClass === 'read'))
        && (verified.target.kind === 'session'
            && proof.sessionRouteTarget.sessionId === verified.target.sessionId
            && (rootSpec?.executionPlacement === 'session' && verified.effectActionId === verified.binding.actionId
                || !('authentication' in verified.binding))
            || verified.effectActionId === verified.binding.actionId && (rootSpec?.sideEffectClass === 'read'
                        && isRequesterOwnMachineRequest(verified)
                        && (verified.effectiveAuthority === 'present_user'
                            || proof.sessionRouteTarget.actionId === verified.binding.actionId
                            // Every stored-conversation read uses the canonical transcript reader and its normal route access.
                            || SESSION_STORED_CONVERSATION_READ_ACTION_IDS_V1.some(id => id === verified.binding.actionId)
                                && isSessionTranscriptSourceHttpRead(proof)
                            || isSessionSurfaceReadRootActionIdV1(verified.binding.actionId)
                                && (proof.sessionRouteTarget.actionId !== 'session.transcript.get'
                                    || isExactSessionDetailHttpRead(proof, proof.sessionRouteTarget.sessionId)))
                    || isScmDiffSummaryRunAction(verified.binding.actionId)
                        && !verified.binding.sessionActionOrigin && !verified.binding.sessionActionSource
                        && proof.sessionRouteTarget.actionId === 'session.transcript.get'
                    || (verified.binding.actionId === 'action.invoke' || verified.binding.sessionActionOrigin
                        && proof.sessionRouteTarget.sessionId === verified.binding.sessionActionOrigin.caller.sessionId)
                        && await isSessionReadFromItsMachine(verified, proof, proof.sessionRouteTarget.sessionId))
                && verified.binding.target.kind === 'machine' && verified.target.kind === 'machine'
                && proof.method.toUpperCase() === 'GET' && proof.body === undefined)) {
        // The HTTP auth adapter uses the same route operation/selector owner
        // as direct Session admission. Read and installed contributed roots retain domain access checks;
        // SCM analysis also reads accessible Session evidence before admitting its Run.
        // Other mutations may prepare only the source Session the runner already reads.
        // Mutations still declare this root's actual effect on its exact Session.
    } else {
        const path = proof.path.split('?')[0];
        const childPurpose = verified.binding.actionId === 'session.spawn_new' && verified.binding.managedContinuation
            && proof.method.toUpperCase() === 'POST' && path === '/v1/sessions';
        if (!childPurpose) return refuse('verification_purpose');
    }
    // The qualified setup identity was admitted against its root's exact read
    // purpose above; the built-in credential catalog retains its root ceiling.
    const effect = parseExternalActionEffectAction(verified.binding,
        verified.deploymentReviewedSetupRead ? verified.binding.actionId : verified.effectActionId);
    const credentialAction = reviewedMachineSetupChild ? effect
        : verified.signedChildPurpose.usesRootCredential
            || verified.binding.actionId === 'template.instantiate' && verified.reviewedChildAdmission !== undefined
            ? parseExternalActionEffectAction(verified.binding, verified.binding.actionId)
        : verified.signedChildPurpose.usesPublicRootCredential ? PublicActionIdSchema.safeParse(verified.binding.actionId)
        : verified.binding.handoffContinuation
            ? PublicActionIdSchema.safeParse(readExternalActionCredentialActionId(verified.binding)) : effect;
    // All root-credential paths use their admitted root ceiling, including qualified
    // effects absent from the built-in catalog. The signed-child purpose above
    // must pin the effect and HTTP route before selecting that ceiling.
    if (!verified.signedChildPurpose.sibling.spawnTeamCredentialCatalog) {
        if (!credentialAction.success) return refuse('credential_action_admission');
        const admission = resolveCredentialActionAdmissionV1({
            spec: getActionSpec(credentialAction.data),
            authority: verified.effectiveAuthority, grant: 'grant' in verified.binding ? verified.binding.grant : null,
            // Codec preparation retains the admitted Session proposal; it cannot
            // confer the human authority required by the actual mutation route.
            surface: isDiscussionActionHttpPreparation(verified, proof)
                ? readExternalActionSessionProposalSurface(verified.binding) : undefined });
        if (!admission.ok) return refuse('credential_action_admission', {
            ok: false, errorCode: admission.errorCode, error: admission.errorCode,
        });
    }
    if (setupMachineReadId) {
        const admitted = await readAdmittedExternalActionMachineInTx(db, verified.binding, setupMachineReadId,
            setupMachineReadId === verified.binding.machineId ? verified.binding.installationId : undefined);
        if (!admitted) return refuse('deployment_child_machine_read');
        const { kind: _kind, ...codecAdmission } = admitted;
        deploymentChildMachineRead = { machineId: admitted.machineId, installationId: admitted.installationId,
            actorAccountId: admitted.actorAccountId,
            codecAdmission: { ...codecAdmission, role: verified.binding.admittedMachineRole ?? admitted.role } };
    }
    const { signedChildPurpose: _signedChildPurpose, currentSessionSignerVerified, ...publicVerified } = verified;
    const sessionCollectorSource = isAdmittedRootRelay && currentSessionSignerVerified
        ? readForeignSessionCollectorRelaySourceV1(verified.binding) : undefined;
    const ownedPrivateCredentialPromotionAdmitted = verified.signedChildPurpose.sibling.connectedCredentialPromotion
        && 'grant' in verified.binding && isRequesterOwnMachineRequest(verified);
    const result = { ...publicVerified, ...(isAdmittedRootRelay ? { admittedRootRelay: true as const } : {}),
        ...(verified.binding.actionId === SESSION_SPAWN_NEW_ACTION_ID_V1
            && verified.binding.sessionPresetAcquisition?.admission?.delegated === true
            && (verified.effectActionId === MANAGED_ACQUIRE_ACTION_ID_V1 || isManagedCreationChildHttpPurpose(verified, proof))
            ? { admittedPresetCreation: true as const } : {}),
        ...(sessionCollectorSource ? { sessionCollectorSource: { ...sessionCollectorSource, requestId: verified.binding.requestId,
            requestEnvelopeDigest: verified.binding.requestEnvelopeDigest } } : {}),
        ...(ownedPrivateCredentialPromotionAdmitted ? { ownedPrivateCredentialPromotionAdmitted: true as const } : {}),
        ...(deploymentChildMachineRead ? { deploymentChildMachineRead } : {}),
        ...(registryAppUpdateRead ? { registryAppUpdateRead } : {}),
        ...(deploymentChildArtifactRead ? { deploymentChildArtifactRead } : {}),
        ...(approvalArtifactAuthorized ? { approvalArtifactAuthorized } : {}), ...backupHttpPurpose };
    return snapshotBatch ? { ...result, sessionSnapshotBatchAdmitted: true,
        ...(managedGuestActivity ? { managedGuestActivity } : {}) }
        : managedGuestActivity ? { ...result, managedGuestActivity } : result;
}

function matchesExternalActionAuthorizationBinding(binding: ExternalActionExecutionAuthorizationBindingV1,
    supplied: ExternalActionExecutionAuthorizationBindingV1): boolean {
    return sameManagedInput(binding, supplied);
}

/** The installed publisher cannot choose another requester or spend a carrier-only proof. */
export async function verifyExternalActionMachinePublicationRequester(input: Readonly<{
    authorizationToken: string;
    custodianAccountId: string;
    machineId: string;
    installationId: string;
    requestId?: string;
    /** A purpose-specific publisher consumes only a signed effect it can serve. */
    allowsAdmittedAction?: (actionId: string) => boolean;
    previewCreate?: Readonly<{ templateEnvironmentId: string; pullRequestId?: string }>;
    onVerifiedRequesterAuthentication?: (authentication: import('@/app/session/access/sessionAccessAuthentication').SessionAccessAuthentication) => void;
    /** AM3: the Event source owner's proof that the caller's Event completes this admitted root Action. */
    completesAdmittedAction?: (actionId: string) => Promise<boolean>;
}>): Promise<string | null> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(input.authorizationToken);
    // Retained operation access is a transport purpose without requester publication authority.
    if (!binding || binding.requesterOperationRead
        || binding.serverIdentityId !== await initializeServerIdentityCache()
        || binding.custodianAccountId !== input.custodianAccountId
        || binding.machineId !== input.machineId || binding.installationId !== input.installationId
        || input.requestId !== undefined && binding.requestId !== input.requestId) return null;
    if (!await readAdmittedExternalActionMachineInTx(db, binding, input.machineId, input.installationId)) return null;
    // Settlement and a finite read bound to the exact preview Create consume
    // the admitted Machine role. Other publications still need the current role.
    // Contributed Actions routed via `action.invoke` settle under their signed
    // admitted effect identity, never the opaque wrapper `action.invoke`.
    const admittedEffectActionId = binding.actionId === ACTION_INVOKE_ACTION_ID_V1
        ? binding.contributedActionId ?? null : binding.actionId;
    if (input.allowsAdmittedAction && (admittedEffectActionId === null || !input.allowsAdmittedAction(admittedEffectActionId))) return null;
    if (input.previewCreate) {
        const preparation = binding.deploymentPreparationAdmission;
        const preview = preparation?.operation === 'create' ? preparation.preview : undefined;
        if (binding.actionId !== DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
            || preview?.templateEnvironmentId !== input.previewCreate.templateEnvironmentId
            || input.previewCreate.pullRequestId !== undefined && preview.pullRequestId !== input.previewCreate.pullRequestId) return null;
    }
    if (!input.previewCreate && input.completesAdmittedAction && admittedEffectActionId !== null
        && await input.completesAdmittedAction(admittedEffectActionId)) return binding.accountId;
    if (!input.previewCreate
        && !await resolveEffectiveMachineRoleInTx(db, { machineId: input.machineId, actorAccountId: binding.accountId })) return null;
    if (input.onVerifiedRequesterAuthentication) {
        const principal = projectAcceptedDeploymentPrincipal(binding);
        if (!principal) return null;
        input.onVerifiedRequesterAuthentication({ env: process.env, authority: principal.authority,
            authenticationEvidence: principal.authenticationEvidence,
            ...('authentication' in principal ? { tokenEpoch: principal.authentication.tokenEpoch } : { apiTokenGrant: principal.grant }) });
    }
    return binding.accountId;
}

type VerifiedWorkspaceSyncSource = VerifiedExternalActionExecutionRequest & Readonly<{
    sourceMachineAdmission: Extract<MachineAdmission, { kind: 'admitted' }>;
}>;

type WorkspaceSyncParentRoute = Pick<NonNullable<Awaited<ReturnType<typeof readMachineDevcontainerWorkspaceSyncRouteInTx>>>,
    'parentMachineId' | 'parentInstallationId' | 'custodianAccountId'>;

type WorkspaceSyncProjectSourceAdmission = Readonly<{
    verified: VerifiedWorkspaceSyncSource;
    receivingMachineAdmission?: SocketRpcMachineAdmissionContextV1;
    route: WorkspaceSyncParentRoute;
}>;

type WorkspaceSyncHandoffWriterTargetAdmission = Readonly<{
    verified: VerifiedExternalActionExecutionRequest;
    writer: Extract<MachineAdmission, { kind: 'admitted' }>;
    target: Extract<MachineAdmission, { kind: 'admitted' }>;
    physicalTarget: NonNullable<Awaited<ReturnType<typeof readMachineDevcontainerWorkspaceSyncEndpointInTx>>>;
    targetRoute?: WorkspaceSyncParentRoute;
    receivingMachineAdmission?: SocketRpcMachineAdmissionContextV1;
}>;

// Machine Access can reach this module before its facts select is initialized.
function workspaceSyncPrefetchSelect() {
    return withMachineContentSelect({
        ...MACHINE_ACCESS_FACTS_SELECT,
        installationPublicKey: true,
        installationXWingPublicKey: true,
        installationXWingKeySignature: true,
        managedResource: {
            select: {
                ...managedWorkspaceSyncStorageSelect(),
                controllerMachineId: true,
                controllerInstallationId: true,
                observation: true,
            },
        },
    } as const);
}

export type PrefetchedWorkspaceSyncMachineRow = Prisma.MachineGetPayload<{ select: ReturnType<typeof workspaceSyncPrefetchSelect> }>;
export type WorkspaceSyncPrefetchedMachines = ReadonlyMap<string, PrefetchedWorkspaceSyncMachineRow | null>;

/** Loads all Machines involved in one workspace-sync admission in a batched findMany (+ controller closure if managed). */
export async function prefetchWorkspaceSyncMachines(
    machineIds: readonly (string | null | undefined)[],
): Promise<Map<string, PrefetchedWorkspaceSyncMachineRow | null>> {
    const result = new Map<string, PrefetchedWorkspaceSyncMachineRow | null>();
    let pending = [...new Set(machineIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
    const select = workspaceSyncPrefetchSelect();
    while (pending.length > 0) {
        const rows = await db.machine.findMany({
            where: { id: { in: pending } },
            select,
        }).then(decodeMachineStoredContent);
        const found = new Map(rows.map(row => [row.id, row]));
        const nextControllers: string[] = [];
        for (const id of pending) {
            const row = found.get(id) ?? null;
            result.set(id, row);
            const controllerId = row?.managedResource?.controllerMachineId;
            if (controllerId && !result.has(controllerId)) nextControllers.push(controllerId);
        }
        pending = [...new Set(nextControllers.filter(id => !result.has(id)))];
    }
    return result;
}

function resolveMachineAdmissionWithPrefetch(
    input: Parameters<typeof resolveMachineAdmission>[0],
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): ReturnType<typeof resolveMachineAdmission> {
    if (prefetchedMachines?.has(input.machineId)) {
        return resolveMachineAdmissionFromFactsInTx(db, prefetchedMachines.get(input.machineId) ?? null, input);
    }
    return resolveMachineAdmission(input);
}

async function readPrefetchedOrDbMachine(
    machineId: string,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<PrefetchedWorkspaceSyncMachineRow | null> {
    if (prefetchedMachines?.has(machineId)) return prefetchedMachines.get(machineId) ?? null;
    return db.machine.findUnique({ where: { id: machineId }, select: workspaceSyncPrefetchSelect() }).then(decodeMachineStoredContent);
}

/** The installed writer proves transport; only this issuer/currentness owner proves the retained handoff root. */
export async function verifyWorkspaceSyncHandoffSourceAuthorization(
    authorization: ExternalActionExecutionAuthorizationV1,
    routing: WorkspaceSyncSourceRoutingV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<VerifiedWorkspaceSyncSource | null> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(authorization.token);
    const context = routing.sourceContext;
    const claimed = context?.machineAdmission;
    if (!binding || !matchesExternalActionAuthorizationBinding(binding, authorization.binding)
        || binding.actionId !== 'session.handoff' || binding.handoffContinuation || binding.handoffPreflight || !binding.handoffAdmission
        || routing.originalActionEnvelope && !isExternalActionAuthorizationBoundToEnvelope(binding, {
            actionId: binding.actionId, machineId: binding.machineId, envelope: routing.originalActionEnvelope })
        || !context || !claimed
        || binding.serverIdentityId !== await initializeServerIdentityCache()
        || routing.accountServerId !== binding.serverIdentityId
        || routing.operationId !== binding.requestId
        || routing.sourceMachineId !== binding.handoffAdmission.sourceMachineId
        || routing.sourceSessionId !== binding.handoffAdmission.sessionId
        || binding.machineId !== routing.sourceMachineId
        || binding.installationId !== binding.handoffAdmission.sourceInstallationId
        || claimed.installationId !== binding.installationId
        || claimed.custodianAccountId !== binding.custodianAccountId) return null;
    return readCurrentWorkspaceSyncSourceAuthorization(binding, routing, prefetchedMachines);
}

/** Project and handoff retain their admission; normal writes use current Machine admission. */
async function readCurrentWorkspaceSyncSourceAuthorization(binding: ExternalActionExecutionAuthorizationBindingV1,
    routing: WorkspaceSyncSourceRoutingV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines): Promise<VerifiedWorkspaceSyncSource | null> {
    const context = routing.sourceContext;
    const claimed = context?.machineAdmission;
    const action = PublicActionIdSchema.safeParse(binding.actionId);
    if (!action.success || !context || !claimed || claimed.machineId !== routing.sourceMachineId || claimed.actorAccountId !== binding.accountId
        || !sameManagedInput(context.sessionActionOrigin, binding.sessionActionOrigin)
        || ('grant' in binding && !sameManagedInput(context.callerInputConstraints,
            { models: binding.grant.models, permissionModes: binding.grant.permissionModes }))) return null;
    const handoffSource = binding.handoffAdmission
        ? (prefetchedMachines?.has(routing.sourceMachineId)
            ? projectAdmittedExternalActionHandoffMachineFromRow(prefetchedMachines.get(routing.sourceMachineId) ?? null, binding, routing.sourceMachineId, claimed)
            : await readAdmittedExternalActionHandoffMachineInTx(db, binding, routing.sourceMachineId, claimed))
        : null;
    if (binding.handoffAdmission && !handoffSource) return null;
    const current = handoffSource && !binding.workflowActionOrigin
        ? projectAdmittedHandoffPrincipal(binding) : await verifyCurrentExternalActionPrincipal(binding);
    const principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
    const relationshipWrite = isWorkspaceSyncRelationshipWriteActionId(binding.actionId);
    if (!principal || narrowCredentialAuthority(principal.authority, context.callerAuthority) !== context.callerAuthority
        || !handoffSource && !relationshipWrite && !await hasCurrentExecutionMachineAdmission(binding,
            prefetchedMachines?.has(binding.machineId) ? (prefetchedMachines.get(binding.machineId) ?? null) : undefined)
        || !handoffSource && !resolveCredentialActionAdmissionV1({ spec: getActionSpec(action.data), authority: context.callerAuthority,
            grant: 'grant' in binding ? binding.grant : null }).ok) return null;
    if (binding.sessionActionOrigin && ((context.callerPermissionMode != null
        && context.callerPermissionMode !== binding.sessionActionOrigin.callerPermissionMode)
        || (context.causalPermissionAuthority != null
            && !sameManagedInput(context.causalPermissionAuthority, binding.sessionActionOrigin.causalPermissionAuthority))
        || context.workspaceWrites !== binding.sessionActionOrigin.workspaceWrites)) return null;
    const projectSource = !binding.handoffAdmission && binding.workspaceSyncAdmission
        ? readWorkspaceSyncSourceAdmissionV1(binding, { serverId: routing.accountServerId,
            relationshipId: binding.workspaceSyncAdmission.relationshipId, machineId: routing.sourceMachineId }) : null;
    const source = handoffSource ?? (projectSource ? { kind: 'admitted' as const, ...projectSource.source }
        : relationshipWrite ? await resolveExternalActionExecutionMachineAdmissionInTx(db, { actorAccountId: binding.accountId,
            machineId: binding.machineId, actionId: binding.actionId, executionBinding: binding,
            callerAuthority: context.callerAuthority, sessionActionOrigin: binding.sessionActionOrigin }) : null);
    if (!source || source.kind !== 'admitted' || !handoffSource && (source.role !== claimed.role
        || source.custodianAccountId !== claimed.custodianAccountId || source.installationId !== claimed.installationId
        || source.encryptionMode !== claimed.encryptionMode)) return null;
    if (relationshipWrite && (source.machineId !== binding.machineId || source.installationId !== binding.installationId
        || source.custodianAccountId !== binding.custodianAccountId
        || binding.admittedMachineRole === 'manage' && source.role !== 'manage')) return null;
    if (!handoffSource && !await hasCurrentExternalActionSessionSource(binding)) return null;
    return { binding, principal, effectiveAuthority: context.callerAuthority, effectActionId: binding.actionId,
        target: binding.target, sourceMachineAdmission: source };
}

/** Capture the distinct physical role once at routed ingress, never from the child's role. */
export async function resolveReceivingMachineRpcAdmission(input: Readonly<{
    actorAccountId: string; rpcMethod: string;
    receiver: Pick<SocketRpcMachineAdmissionContextV1, 'machineId' | 'installationId'>;
    admitted?: SocketRpcMachineAdmissionContextV1;
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines;
}>): Promise<SocketRpcMachineAdmissionContextV1 | undefined> {
    if (resolveMachineRpcRoutePolicy(input.rpcMethod).requesterExecutionIsolationRequired !== true) return undefined;
    let admission = input.admitted;
    if (!admission || admission.actorAccountId !== input.actorAccountId || admission.machineId !== input.receiver.machineId
        || admission.installationId !== input.receiver.installationId) {
        const current = await resolveMachineAdmissionWithPrefetch({ actorAccountId: input.actorAccountId,
            machineId: input.receiver.machineId, requiredRole: 'use' }, input.prefetchedMachines);
        if (current.kind !== 'admitted') return undefined;
        const { kind: _kind, ...context } = current;
        admission = context;
    }
    if (admission.installationId !== input.receiver.installationId) return undefined;
    return admission;
}

async function readWorkspaceSyncProjectSourceBinding(
    authorization: ExternalActionExecutionAuthorizationV1,
    routing: WorkspaceSyncSourceRoutingV1,
) {
    const binding = await auth.verifyExternalActionExecutionAuthorization(authorization.token);
    const envelope = routing.originalActionEnvelope;
    const relationshipWrite = binding && isWorkspaceSyncRelationshipWriteActionId(binding.actionId);
    if (!binding || !matchesExternalActionAuthorizationBinding(binding, authorization.binding)
        || !relationshipWrite && !readWorkspaceSyncProjectSourceMethod(binding.actionId) || binding.handoffAdmission || binding.handoffContinuation || binding.handoffPreflight
        || routing.phase !== 'prepare' || routing.sourceSessionId !== undefined || !envelope
        || relationshipWrite && (routing.operationId !== binding.requestId || routing.sourceMachineId !== binding.machineId)
        || binding.serverIdentityId !== await initializeServerIdentityCache() || routing.accountServerId !== binding.serverIdentityId
        || !isExternalActionAuthorizationBoundToEnvelope(binding, { actionId: binding.actionId, machineId: binding.machineId, envelope })) return null;
    return { binding, envelope, relationshipWrite };
}

/** The installed source attests its resolved root; Home binds the original purpose and admission. */
export async function readCurrentWorkspaceSyncProjectSourceAuthorization(
    authorization: ExternalActionExecutionAuthorizationV1,
    routing: WorkspaceSyncSourceRoutingV1,
    writerMachineId: string,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<WorkspaceSyncProjectSourceAdmission | null> {
    const root = await readWorkspaceSyncProjectSourceBinding(authorization, routing);
    if (!root) return null;
    const { binding, envelope, relationshipWrite } = root;
    const verified = await readCurrentWorkspaceSyncSourceAuthorization(binding, routing, prefetchedMachines);
    if (!verified) return null;
    if (relationshipWrite) return { verified, route: { parentMachineId: binding.machineId,
        parentInstallationId: binding.installationId, custodianAccountId: binding.custodianAccountId } };
    if (envelope.v === 1 && !matchesWorkspaceSyncProjectSourceInput(envelope.input, binding, routing)) return null;
    const source = binding.workspaceSyncAdmission;
    if (!source) return null;
    const endpoint = source.source;
    if (endpoint.machineId === writerMachineId) return { verified,
        ...(endpoint.machineId === source.source.machineId ? { receivingMachineAdmission: source.source } : {}),
        route: { parentMachineId: endpoint.machineId, parentInstallationId: endpoint.installationId,
            custodianAccountId: source.source.custodianAccountId } };
    // Finite preparation can run at an independently shared hub. The original
    // worker attests the selected controller; its receiver proves the current
    // topology. Home independently requires requester access to this controller.
    const controller = await resolveMachineAdmissionWithPrefetch({ actorAccountId: binding.accountId,
        callerAuthority: verified.effectiveAuthority, sessionActionOrigin: binding.sessionActionOrigin,
        operationRpcMethod: RPC_METHODS.DAEMON_WORKSPACE_SYNC_HANDOFF_SOURCE_PHASE,
        machineId: writerMachineId, requiredRole: 'use' }, prefetchedMachines);
    if (controller.kind !== 'admitted') return null;
    const { kind: _kind, ...receivingMachineAdmission } = controller;
    return { verified, receivingMachineAdmission, route: { parentMachineId: controller.machineId,
        parentInstallationId: controller.installationId, custodianAccountId: controller.custodianAccountId } };
}

function readWorkspaceSyncProjectSourceMethod(actionId: string): string | null {
    return isProjectWorkspaceSyncOpenActionV1(actionId) ? RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN
        : isProjectWorkspaceSyncPreparationActionV1(actionId)
            ? RPC_METHODS.DAEMON_WORKSPACE_SYNC_PREPARE_BETWEEN : null;
}

function matchesWorkspaceSyncProjectSourceInput(value: unknown,
    binding: ExternalActionExecutionAuthorizationBindingV1, routing: WorkspaceSyncSourceRoutingV1): boolean {
    const actionId = binding.actionId;
    if (isProjectWorkspaceSyncOpenActionV1(actionId)) {
        const input = OpenProjectInputV1Schema.safeParse(value);
        if (!input.success || input.data.serverId !== binding.serverIdentityId || input.data.machineId !== binding.machineId
            || input.data.materialization.kind !== 'sync'
            || input.data.source.kind !== 'workspace' && input.data.source.kind !== 'source') return false;
        const checkout = input.data.source.checkout;
        return checkout !== undefined && 'machineId' in checkout
            && checkout.machineId === routing.sourceMachineId && checkout.rootPath === routing.sourceRootPath;
    }
    if (!isProjectWorkspaceSyncPreparationActionV1(actionId)) return false;
    if (actionId === 'projects.service.relocate') {
        const input = ProjectServiceRelocateInputV1Schema.safeParse(value);
        return input.success && input.data.workspace.serverId === binding.serverIdentityId
            && input.data.sourceMachineId === routing.sourceMachineId;
    }
    const input = actionId === 'localServices.launcher.start'
        ? DaemonLocalServiceLauncherStartRequestV1Schema.safeParse(value)
        : PROJECT_ACTION_INPUT_SCHEMAS_V1[actionId].safeParse(value);
    return input.success && !!input.data.workspace && input.data.workspace.serverId === binding.serverIdentityId
        && input.data.workspace.machineId === routing.sourceMachineId && input.data.workspace.rootPath === routing.sourceRootPath;
}

/** The current installed D's original packet attests verified decryption; P1 never signs as D. */
export async function verifyWorkspaceSyncProjectSourceAuthorization(
    authorization: ExternalActionExecutionAuthorizationV1, routing: WorkspaceSyncSourceRoutingV1,
    execution: WorkspaceSyncSourceExecutionV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<Awaited<ReturnType<typeof readCurrentWorkspaceSyncProjectSourceAuthorization>>> {
    const method = readWorkspaceSyncProjectSourceMethod(authorization.binding.actionId);
    if (!method) return null;
    const suffix = `:${method}`;
    if (!execution.method.endsWith(suffix)) return null;
    const admitted = await readCurrentWorkspaceSyncProjectSourceAuthorization(authorization, routing,
        execution.method.slice(0, -suffix.length), prefetchedMachines);
    if (!admitted) return null;
    return await verifyWorkspaceSyncProjectSourcePacket(authorization.token, admitted.verified.binding, routing, execution, prefetchedMachines)
        ? admitted : null;
}

async function verifyWorkspaceSyncProjectSourcePacket(
    token: string, binding: ExternalActionExecutionAuthorizationBindingV1,
    routing: WorkspaceSyncSourceRoutingV1, execution: WorkspaceSyncSourceExecutionV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<boolean> {
    const envelope = routing.originalActionEnvelope;
    const actionId = binding.actionId;
    const packet = execution.externalActionExecution;
    if (!envelope || packet.authorization.token !== token
        || !matchesExternalActionAuthorizationBinding(binding, packet.authorization.binding)
        || packet.effectActionId !== binding.actionId || packet.installationId !== binding.installationId
        || encodeExternalActionResolvedTargetV1(packet.target) !== encodeExternalActionResolvedTargetV1(binding.target)) return false;
    // Plain decoded packets can also be checked against their canonical input.
    // For opaque transport params, the same installed D signature binds the
    // unchanged envelope and exact Source facts after D's verified decryption.
    if (typeof execution.params !== 'string') {
        if (binding.actionId === 'projects.open') {
            if (!matchesWorkspaceSyncProjectSourceInput(execution.params, binding, routing)
                || envelope.v === 1 && !sameManagedInput(envelope.input, execution.params)) return false;
        } else {
            const request = WorkspaceSyncPrepareBetweenRequestV1Schema.safeParse(execution.params);
            if (!request.success) return false;
            if (envelope.v === 1 && binding.actionId === 'projects.service.relocate') {
                const input = ProjectServiceRelocateInputV1Schema.safeParse(envelope.input);
                if (!input.success || request.data.sourceWorkspaceRefId !== input.data.workspace.refId) return false;
            }
            if (envelope.v === 1 && isProjectWorkspaceSyncPreparationActionV1(actionId)
                && actionId !== 'projects.service.relocate') {
                const input = actionId === 'localServices.launcher.start'
                    ? DaemonLocalServiceLauncherStartRequestV1Schema.safeParse(envelope.input)
                    : PROJECT_ACTION_INPUT_SCHEMAS_V1[actionId].safeParse(envelope.input);
                if (!input.success || !input.data.workspace || request.data.sourceWorkspaceRefId !== input.data.workspace.workspaceId) return false;
            }
        }
    }
    const rootMachine = await readPrefetchedOrDbMachine(binding.machineId, prefetchedMachines);
    if (!rootMachine?.installationPublicKey || rootMachine.installationId !== binding.installationId
        || classifyMachineAvailabilityState(rootMachine) !== 'available'
        || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: packet.reviewedChild, authorizationToken: token,
            requesterAccountContext: packet.authorization.requesterAccountContext,
            effectActionId: packet.effectActionId, target: packet.target, installationId: packet.installationId,
            event: SOCKET_RPC_EVENTS.CALL, method: execution.method, requestId: execution.requestId,
            ...(execution.params === undefined ? {} : { params: execution.params }), workspaceSyncSourceRouting: routing,
            publicKey: rootMachine.installationPublicKey, signature: packet.machineSignature })) return false;
    return true;
}

export type ResolvedWorkspaceSyncSourceWriterCleanupDestination = Readonly<{
    writer: Exclude<Awaited<ReturnType<typeof resolveMachineAdmission>>, { kind: 'denied' }>;
    receivingMachineAdmission: SocketRpcMachineAdmissionContextV1;
    destination: Readonly<{
        id: string;
        accountId: string;
        installationId: string;
        installationPublicKey: Uint8Array;
        installationXWingPublicKey: Uint8Array | null;
        installationXWingKeySignature: Uint8Array | null;
        encryptionMode: SocketRpcMachineAdmissionContextV1['encryptionMode'];
    }>;
}>;

/**
 * Canonical authorization owner for workspaceSyncSourceWriterTargetRouting cleanup phases
 * (release | inspect | dependencies | remove) across HTTP admission verification and Socket RPC.
 * Binds method prefix === routing.target.targetMachineId and requires current Machine admission
 * on the destination using ONLY authenticated or Home-signed principals (never unauthenticated
 * sourceContext.machineAdmission.actorAccountId).
 */
export async function resolveWorkspaceSyncSourceWriterCleanupDestination(params: Readonly<{
    routing: WorkspaceSyncSourceWriterTargetRoutingV1;
    method: string;
    authenticatedAccountId?: string;
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines;
}>): Promise<ResolvedWorkspaceSyncSourceWriterCleanupDestination | null> {
    if (!isWorkspaceSyncSourceWriterCleanupPhaseV1(params.routing.target.phase)) return null;
    if (!isWorkspaceSyncSourceWriterTargetMethodV1(params.routing.target.phase, params.method, params.routing.target.targetMachineId)) return null;

    const machines = params.prefetchedMachines ?? await prefetchWorkspaceSyncMachines([
        params.routing.sourceWriter.machineId,
        params.routing.source.sourceMachineId,
        params.routing.target.targetMachineId,
    ]);
    const writerAccountId = params.authenticatedAccountId ?? params.routing.source.sourceContext.machineAdmission.custodianAccountId;
    const writer = await resolveMachineAdmissionWithPrefetch({
        actorAccountId: writerAccountId,
        machineId: params.routing.sourceWriter.machineId,
        requiredRole: 'manage',
    }, machines);
    if (
        writer.kind !== 'admitted'
        || writer.actorAccountId !== writer.custodianAccountId
        || writer.installationId !== params.routing.sourceWriter.installationId
    ) {
        return null;
    }

    const targetAdmission = await resolveMachineAdmissionWithPrefetch({
        actorAccountId: writer.custodianAccountId,
        machineId: params.routing.target.targetMachineId,
        requiredRole: 'use',
    }, machines);
    if (targetAdmission.kind !== 'admitted') return null;

    const destination = await readPrefetchedOrDbMachine(params.routing.target.targetMachineId, machines);
    if (
        !destination?.installationId
        || !destination.installationPublicKey
        || destination.installationId !== targetAdmission.installationId
        || destination.accountId !== targetAdmission.custodianAccountId
        || classifyMachineAvailabilityState(destination) !== 'available'
    ) {
        return null;
    }
    const { kind: _kind, ...receivingMachineAdmission } = targetAdmission;
    return {
        writer,
        receivingMachineAdmission,
        destination: {
            id: destination.id,
            accountId: destination.accountId,
            installationId: destination.installationId,
            installationPublicKey: destination.installationPublicKey,
            installationXWingPublicKey: destination.installationXWingPublicKey,
            installationXWingKeySignature: destination.installationXWingKeySignature,
            encryptionMode: targetAdmission.encryptionMode,
        },
    };
}

/** The current SOURCE root of a linked copy's review or retirement; it admits nothing at the physical target. */
export async function readCurrentWorkspaceSyncCopyAuthorization(
    authorization: ExternalActionExecutionAuthorizationV1,
    routing: WorkspaceSyncSourceWriterTargetRoutingV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<VerifiedExternalActionExecutionRequest | null> {
    const binding = await auth.verifyExternalActionExecutionAuthorization(authorization.token);
    if (!binding || !matchesExternalActionAuthorizationBinding(binding, authorization.binding)
        || binding.serverIdentityId !== await initializeServerIdentityCache()
        || !(isSignedWorkspaceSyncRequesterPhaseV1(routing, authorization)
            ? doesSignedWorkspaceSyncCopyRequestMatchRoutingV1(authorization, routing)
            : doesWorkspaceSyncCopyRetirementRootMatchV1(authorization, routing))
        || !await hasCurrentExternalActionSessionSource(binding)) return null;
    const current = await verifyCurrentExternalActionPrincipal(binding);
    const principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
    const machine = await readPrefetchedOrDbMachine(binding.machineId, prefetchedMachines);
    const action = PublicActionIdSchema.safeParse(binding.actionId);
        if (!principal || !machine || !action.success || !await hasCurrentExecutionMachineAdmission(binding, machine)
        || !resolveCredentialActionAdmissionV1({ spec: getActionSpec(action.data), authority: principal.authority,
            grant: 'grant' in binding ? binding.grant : null }).ok) return null;
    return { binding, effectActionId: binding.actionId, target: binding.target, principal, effectiveAuthority: principal.authority };
}

function matchesWorkspaceSyncWriterTargetOperands(
    binding: ExternalActionExecutionAuthorizationBindingV1,
    routing: WorkspaceSyncSourceWriterTargetRoutingV1, sourceExecution?: WorkspaceSyncSourceExecutionV1,
): boolean {
    const originalEnvelope = routing.source.originalActionEnvelope;
    if (binding.actionId === SESSION_HANDOFF_ACTION_ID_V1 && originalEnvelope
        && !isHandoffTargetNamedByOriginalRequestV1(originalEnvelope, routing.target)) return false;
    if (isWorkspaceSyncRelationshipWriteActionId(binding.actionId) && originalEnvelope?.v === 1) {
        const action = PublicActionIdSchema.safeParse(binding.actionId);
        if (!action.success) return false;
        const input = getActionSpec(action.data).inputSchema.safeParse(originalEnvelope.input);
        if (!input.success || !input.data || typeof input.data !== 'object'
            || !('targetMachineId' in input.data) || input.data.targetMachineId !== routing.target.targetMachineId
            || !('targetPath' in input.data) || input.data.targetPath !== routing.target.targetRootPath) return false;
    }
    if (binding.actionId === 'projects.open' && (originalEnvelope?.v === 1 || sourceExecution && typeof sourceExecution.params !== 'string')) {
        // A readable original Root remains authoritative even when the installed
        // SOURCE packet is sealed. V2 decryption belongs to the actual D owner.
        const input = OpenProjectInputV1Schema.safeParse(originalEnvelope?.v === 1 ? originalEnvelope.input : sourceExecution?.params);
        if (!input.success || input.data.materialization.kind !== 'sync'
            || input.data.materialization.targetPath !== routing.target.targetRootPath) return false;
    }
    return true;
}

/** Compares the admission a computer sends back with the Home's own current reading of it. */
export function isStampedMachineAdmissionCurrent(stamped: SocketRpcMachineAdmissionContextV1,
    current: Extract<MachineAdmission, { kind: 'admitted' }> & Readonly<{ accessClass?: MachineAccessClassV1 }>): boolean {
    // The metadata version only says how fresh the daemon's copy is; saving a computer's details doesn't change who was admitted.
    // The installation's class is the reader's own fact, no part of the strict context the computer sends back.
    const { kind: _kind, metadataVersion: _currentVersion, accessClass: _accessClass, ...currentAdmission } = current;
    const { metadataVersion: _stampedVersion, ...stampedAdmission } = stamped;
    return sameManagedInput(stampedAdmission, currentAdmission);
}

/**
 * A handoff's later calls need the sign-in or API token it was made with. A Workflow step's Run was admitted once, so
 * a link made by such a step doesn't end with "sign out everywhere", only when the person loses access to one of the computers.
 */
async function isHandoffCredentialCurrent(binding: ExternalActionExecutionAuthorizationBindingV1): Promise<boolean> {
    if (binding.workflowActionOrigin) return true;
    if ('authentication' in binding) {
        return Boolean(await auth.isSignedCredentialCurrent(db, { accountId: binding.accountId, tokenEpoch: binding.authentication.tokenEpoch }));
    }
    const principal = await auth.verifyCurrentApiTokenPrincipal(binding, undefined, db);
    return Boolean(principal && isApiTokenGrantWithinV1(binding.grant, principal.grant));
}

/** One currentness decision for the original handoff's installed source writer and chosen target. */
export async function readCurrentWorkspaceSyncHandoffWriterTarget(
    authorization: ExternalActionExecutionAuthorizationV1,
    routing: WorkspaceSyncSourceWriterTargetRoutingV1,
    targetReceiver?: Readonly<{ routing: WorkspaceSyncTargetRoutingV1; machineId?: string }>,
    sourceExecution?: WorkspaceSyncSourceExecutionV1,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<WorkspaceSyncHandoffWriterTargetAdmission | null> {
    const cleanupPhase = isWorkspaceSyncSourceWriterCleanupPhaseV1(routing.target.phase);
    const signedHandoffRelease = routing.target.phase === 'release' && authorization.binding.actionId === SESSION_HANDOFF_ACTION_ID_V1;
    const settlement = routing.target.phase === 'resolve';
    // A linked copy's review or retirement and a settled conflict name their link itself; a release names the operation that made it.
    const copyRequest = settlement || cleanupPhase && routing.target.phase !== 'release';
    // Only a settled conflict lets the target ask for bytes, namely the version the person chose; it has no second hop.
    if ((cleanupPhase || settlement) && (!isSignedWorkspaceSyncRequesterPhaseV1(routing, authorization)
        || targetReceiver && (!settlement || targetReceiver.machineId !== undefined) || sourceExecution
        || (!copyRequest && routing.target.operationId !== routing.source.operationId
            && routing.target.operationId !== deriveWorkspaceSyncRelationshipId(routing.source.operationId)))) return null;
    const machines = prefetchedMachines ?? await prefetchWorkspaceSyncMachines([
        authorization.binding.machineId,
        routing.source.sourceMachineId,
        routing.sourceWriter.machineId,
        routing.target.targetMachineId,
        targetReceiver?.machineId,
    ]);
    const project = authorization.binding.actionId === 'projects.open';
    const relationshipWrite = isWorkspaceSyncRelationshipWriteActionId(authorization.binding.actionId);
    const projectSource = project && sourceExecution
        ? await verifyWorkspaceSyncProjectSourceAuthorization(authorization, routing.source, sourceExecution, machines) : null;
    const relationshipSource = relationshipWrite && !sourceExecution
        ? await readCurrentWorkspaceSyncProjectSourceAuthorization(authorization, routing.source, routing.sourceWriter.machineId,
            machines) : null;
    const verified = project ? projectSource?.verified
        : relationshipWrite ? relationshipSource?.verified
        : copyRequest ? await readCurrentWorkspaceSyncCopyAuthorization(authorization, routing, machines)
        : !sourceExecution && await verifyWorkspaceSyncHandoffSourceAuthorization(authorization, routing.source, machines);
    if (!verified || !relationshipWrite && !copyRequest && (project ? verified.binding.machineId : verified.binding.handoffAdmission?.targetMachineId) !== routing.target.targetMachineId) return null;
    type AdmittedMachine = Extract<Awaited<ReturnType<typeof resolveMachineAdmission>>, { kind: 'admitted' }>;
    let resolvedSourceAccess: AdmittedMachine | undefined;
    let resolvedTargetAccess: AdmittedMachine | undefined;
    if (signedHandoffRelease) {
        const binding = verified.binding;
        const sameMachine = routing.source.sourceMachineId === routing.target.targetMachineId;
        const [credentialCurrent, sourceAccess, targetAccess] = await Promise.all([
            isHandoffCredentialCurrent(binding),
            resolveMachineAdmissionWithPrefetch({ actorAccountId: verified.binding.accountId,
                machineId: routing.source.sourceMachineId, requiredRole: 'use' }, machines),
            sameMachine
                ? Promise.resolve(null)
                : resolveMachineAdmissionWithPrefetch({ actorAccountId: verified.binding.accountId,
                    machineId: routing.target.targetMachineId, requiredRole: 'use' }, machines),
        ]);
        const effectiveTargetAccess = sameMachine ? sourceAccess : targetAccess!;
        if (!credentialCurrent || sourceAccess.kind !== 'admitted' || effectiveTargetAccess.kind !== 'admitted') return null;
        resolvedSourceAccess = sourceAccess;
        resolvedTargetAccess = effectiveTargetAccess;
    } else if (!project && !relationshipWrite && routing.source.originalActionEnvelope && !await isHandoffCredentialCurrent(verified.binding)) return null;
    if (!matchesWorkspaceSyncWriterTargetOperands(verified.binding, routing, sourceExecution)) return null;
    const writerActorAccountId = routing.source.sourceContext.machineAdmission.custodianAccountId;
    const matchesWriter = (candidate: AdmittedMachine | SocketRpcMachineAdmissionContextV1 | undefined): AdmittedMachine | null => (
        candidate && candidate.actorAccountId === writerActorAccountId
        && candidate.machineId === routing.sourceWriter.machineId
        && candidate.role === 'manage'
            ? ('kind' in candidate ? candidate : { kind: 'admitted' as const, ...candidate })
            : null
    );
    const reusedWriter = matchesWriter(resolvedSourceAccess)
        ?? matchesWriter(resolvedTargetAccess)
        ?? (relationshipWrite && routing.sourceWriter.machineId === routing.source.sourceMachineId
            ? matchesWriter(relationshipSource?.verified.sourceMachineAdmission) : null)
        ?? (project ? matchesWriter(projectSource?.receivingMachineAdmission) : null);
    const writer = reusedWriter ?? await resolveMachineAdmissionWithPrefetch({ actorAccountId: writerActorAccountId,
        machineId: routing.sourceWriter.machineId, requiredRole: 'manage' }, machines);
    if (writer.kind !== 'admitted' || writer.installationId !== routing.sourceWriter.installationId) return null;
    if (routing.sourceWriter.machineId !== routing.source.sourceMachineId) {
        const route = project ? projectSource?.route : await readMachineDevcontainerWorkspaceSyncRouteInTx(db, { accountServerId: routing.source.accountServerId,
            operation: { actorAccountId: verified.binding.accountId, callerAuthority: verified.effectiveAuthority,
                sessionActionOrigin: verified.binding.sessionActionOrigin, rpcMethod: RPC_METHODS.DAEMON_WORKSPACE_SYNC_HANDOFF_SOURCE_PHASE },
            childMachineId: routing.source.sourceMachineId, childRootPath: routing.source.sourceRootPath,
            parentMachineId: writer.machineId, releaseOnly: false });
        if (!route || route.parentMachineId !== writer.machineId || route.parentInstallationId !== writer.installationId) return null;
    } else if (writer.installationId !== routing.source.sourceContext.machineAdmission.installationId) return null;
    // The original request names the folder: another person's Machine is then admitted as for a direct Sync link,
    // by what this person may do there now and not by what the handoff was admitted with.
    // A review and settling a conflict need what the link itself needed; ending one's own link needs no more than Can use.
    const review = settlement || copyRequest && (isProjectWorkerCopyInspectActionIdV1(verified.binding.actionId)
        || isWorkspaceSyncConflictInspectActionIdV1(verified.binding.actionId)
        || isWorkspaceSyncConflictResolveActionIdV1(verified.binding.actionId));
    const directLinkTarget = relationshipWrite || review
        || !project && !copyRequest && routing.source.originalActionEnvelope !== undefined && routing.target.phase !== 'release';
    const target = !project && !directLinkTarget && !copyRequest
        ? (machines.has(routing.target.targetMachineId)
            ? projectAdmittedExternalActionHandoffMachineFromRow(machines.get(routing.target.targetMachineId) ?? null, verified.binding,
                routing.target.targetMachineId, targetReceiver?.routing.targetContext.machineAdmission)
            : await readAdmittedExternalActionHandoffMachineInTx(db, verified.binding, routing.target.targetMachineId,
                targetReceiver?.routing.targetContext.machineAdmission))
        : await resolveMachineAdmissionWithPrefetch({ actorAccountId: verified.binding.accountId,
            callerAuthority: verified.effectiveAuthority, sessionActionOrigin: verified.binding.sessionActionOrigin,
            machineId: routing.target.targetMachineId,
            ...(directLinkTarget ? { rpcMethod: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT }
                : { requiredRole: 'use', operationRpcMethod: RPC_METHODS.DAEMON_DIRECT_TRANSFER_IMPORT_PREPARE }) }, machines);
    if (!target || target.kind !== 'admitted' || !relationshipWrite && !copyRequest && target.installationId !== (project
        ? verified.binding.installationId : verified.binding.handoffAdmission?.targetInstallationId)) return null;
    const physicalTarget = await readMachineDevcontainerWorkspaceSyncEndpointInTx(db, { accountServerId: routing.target.accountServerId,
        machineId: target.machineId, rootPath: routing.target.targetRootPath,
        operation: { actorAccountId: verified.binding.accountId, callerAuthority: verified.effectiveAuthority,
            sessionActionOrigin: verified.binding.sessionActionOrigin, rpcMethod: RPC_METHODS.DAEMON_DIRECT_TRANSFER_IMPORT_PREPARE },
        ...(machines.has(target.machineId) ? { prefetchedMachine: machines.get(target.machineId) ?? null } : {}) });
    if (!physicalTarget) return null;
    let targetRoute: NonNullable<Awaited<ReturnType<typeof readMachineDevcontainerWorkspaceSyncRouteInTx>>> | undefined;
    if (targetReceiver) {
        const { targetContext, ...phase } = targetReceiver.routing;
        if (!sameManagedInput(phase, routing.target) || !isStampedMachineAdmissionCurrent(targetContext.machineAdmission, target)
            || !sameManagedInput({ ...targetContext, machineAdmission: routing.source.sourceContext.machineAdmission }, routing.source.sourceContext)) return null;
        if (targetReceiver.machineId !== undefined && physicalTarget.machineId !== targetReceiver.machineId) return null;
        if (physicalTarget.machineId !== target.machineId) targetRoute = { custodianAccountId: physicalTarget.custodianAccountId,
            parentMachineId: physicalTarget.machineId, parentInstallationId: physicalTarget.installationId };
    }
    return { verified, writer, target, physicalTarget, ...(targetRoute ? { targetRoute } : {}),
        ...(projectSource?.receivingMachineAdmission ? { receivingMachineAdmission: projectSource.receivingMachineAdmission } : {}) };
}

/** Installed TARGET proves custody of the retained job before requesting the writer's public key. */
export async function verifyWorkspaceSyncSeedKeyCustody(input: Readonly<{
    authorization: ExternalActionExecutionAuthorizationV1;
    routing: WorkspaceSyncSeedRoutingV1;
    sourceExecution?: WorkspaceSyncSourceExecutionV1;
    method: string | undefined;
    signer: Readonly<{ machineId: string; installationId: string; custodianAccountId: string }>;
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines;
}>): Promise<boolean> {
    const { authorization, routing: { sourceWriterTarget: routing, target }, sourceExecution, method, signer } = input;
    const { source, sourceWriter } = routing;
    const sourceAdmission = source.sourceContext.machineAdmission;
    const targetAdmission = target.targetContext.machineAdmission;
    if (method !== `${sourceWriter.machineId}:${RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE}`
        || signer.machineId !== targetAdmission.machineId || signer.installationId !== targetAdmission.installationId
        || signer.custodianAccountId !== targetAdmission.custodianAccountId) return false;
    // A handoff seed and a settled conflict's version spend the one currentness decision for their writer and chosen TARGET.
    if (authorization.binding.actionId === SESSION_HANDOFF_ACTION_ID_V1 || routing.target.phase === 'resolve') {
        if (sourceExecution) return false;
        const admitted = await readCurrentWorkspaceSyncSeedAuthorization(authorization, input.routing, undefined, input.prefetchedMachines);
        return !!admitted && admitted.physicalTarget.machineId === signer.machineId
            && admitted.physicalTarget.installationId === signer.installationId;
    }
    const root = await readWorkspaceSyncProjectSourceBinding(authorization, source);
    if (!root || sourceAdmission.actorAccountId !== root.binding.accountId
        || !matchesWorkspaceSyncWriterTargetOperands(root.binding, routing, sourceExecution)) return false;
    const { binding } = root;
    if (!sameManagedInput(source.sourceContext.sessionActionOrigin, binding.sessionActionOrigin)
        || ('grant' in binding && !sameManagedInput(source.sourceContext.callerInputConstraints,
            { models: binding.grant.models, permissionModes: binding.grant.permissionModes }))) return false;
    if (root.relationshipWrite) {
        return !sourceExecution && sourceWriter.machineId === binding.machineId && sourceWriter.installationId === binding.installationId
            && sourceAdmission.installationId === binding.installationId && sourceAdmission.custodianAccountId === binding.custodianAccountId;
    }
    return binding.actionId === 'projects.open' && targetAdmission.machineId === binding.machineId
        && targetAdmission.installationId === binding.installationId && targetAdmission.custodianAccountId === binding.custodianAccountId
        && (binding.admittedMachineRole === undefined || targetAdmission.role === binding.admittedMachineRole)
        && sameManagedInput(sourceAdmission, binding.workspaceSyncAdmission?.source)
        && (sourceWriter.machineId !== sourceAdmission.machineId || sourceWriter.installationId === sourceAdmission.installationId)
        && !!sourceExecution && sourceExecution.method === `${sourceWriter.machineId}:${RPC_METHODS.DAEMON_WORKSPACE_SYNC_MATERIALIZE_FOR_OPEN}`
        && await verifyWorkspaceSyncProjectSourcePacket(authorization.token, binding, source, sourceExecution, input.prefetchedMachines);
}

/** Seed transport spends the same admitted source/target root; the source fence owns export effects. */
export async function readCurrentWorkspaceSyncSeedAuthorization(
    authorization: ExternalActionExecutionAuthorizationV1, routing: WorkspaceSyncSeedRoutingV1,
    execution: WorkspaceSyncSourceExecutionV1 | undefined,
    prefetchedMachines?: WorkspaceSyncPrefetchedMachines,
): Promise<Awaited<ReturnType<typeof readCurrentWorkspaceSyncHandoffWriterTarget>>> {
    if (!readWorkspaceSyncSeedProofKindV1(authorization.binding.actionId)
        || routing.target.phase !== 'prepare' && routing.target.phase !== 'resolve') return null;
    const admitted = await readCurrentWorkspaceSyncHandoffWriterTarget(authorization, routing.sourceWriterTarget,
        { routing: routing.target }, execution, prefetchedMachines);
    if (!admitted) return null;
    // A cross-Account Use guest's Git handoff seed is admitted only into a target Machine owned by the guest's own Account.
    if (authorization.binding.actionId === SESSION_HANDOFF_ACTION_ID_V1
        && admitted.verified.binding.custodianAccountId !== admitted.verified.binding.accountId
        && admitted.verified.binding.admittedMachineRole !== 'manage'
        && (admitted.target.custodianAccountId !== admitted.verified.binding.accountId
            || admitted.physicalTarget.custodianAccountId !== admitted.verified.binding.accountId)) {
        return null;
    }
    return admitted;
}

export async function verifyExternalActionMachineRpcExecution(
    execution: ExternalActionMachineRpcExecutionV1,
    request: Readonly<{ method: string; requestId?: string; params?: unknown; event?: ExternalActionMachineRpcEventV1;
        /** Verification-only projection of an already source-signed child, never accepted from generic socket fields. */
        paramsPresent?: boolean; paramsDigest?: string;
        /** Host-only issuer purpose: a spawn proof never directly dispatches a credential effect. */
        nativeCredentialSpawnChildIssuance?: true;
        /** Host-only: verifyCommon authenticated the installed receiver's read continuation signature. */
        admittedReadContinuation?: true;
        /** Host-only: the exact Setup Run HTTP purpose verifies the receiver signature and address. */
        backupSetupRunContinuation?: true;
        workspaceSyncSourceRouting?: WorkspaceSyncSourceRoutingV1;
        workspaceSyncSourceWriterTargetRouting?: WorkspaceSyncSourceWriterTargetRoutingV1;
        workspaceSyncTargetRouting?: WorkspaceSyncTargetRoutingV1;
        workspaceSyncSourceExecution?: WorkspaceSyncSourceExecutionV1;
        workspaceSyncSeedRouting?: WorkspaceSyncSeedRoutingV1;
        prefetchedMachines?: WorkspaceSyncPrefetchedMachines;
        originalActionEnvelope?: ExternalActionRequestEnvelope;
        onRefusal?: ExternalActionExecutionRequestProof['onRefusal'];
        resolveCurrentSessionMachine?: ExternalActionExecutionRequestProof['resolveCurrentSessionMachine'] }>,
): Promise<VerifiedExternalActionExecutionRequest | null> {
    const refuse = (phase: ExternalActionAuthorizationRefusalPhase, failure?: ActionExecuteFailure) => {
        request.onRefusal?.(phase, failure);
        return null;
    };
    if (!request.requestId) return refuse('proof_shape');
    if (execution.authorization.binding.requesterOperationRead) return refuse('verification_purpose');
    if (request.workspaceSyncSeedRouting) {
        if (execution.managedAdmission !== undefined || execution.deploymentChildRouting || execution.deploymentChildExecution
            || request.paramsPresent !== undefined || request.paramsDigest !== undefined || request.originalActionEnvelope
            || request.workspaceSyncSourceRouting || request.workspaceSyncSourceWriterTargetRouting || request.workspaceSyncTargetRouting
            || execution.effectActionId !== execution.authorization.binding.actionId
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL) return null;
        const machines = request.prefetchedMachines ?? await prefetchWorkspaceSyncMachines([
            execution.authorization.binding.machineId,
            request.workspaceSyncSeedRouting.sourceWriterTarget.source.sourceMachineId,
            request.workspaceSyncSeedRouting.sourceWriterTarget.sourceWriter.machineId,
            request.workspaceSyncSeedRouting.target.targetMachineId,
        ]);
        const admitted = await readCurrentWorkspaceSyncSeedAuthorization(execution.authorization, request.workspaceSyncSeedRouting,
            request.workspaceSyncSourceExecution, machines);
        const route = admitted?.physicalTarget;
        if (!admitted || !route || request.method !== `${admitted.writer.machineId}:${RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE}`
            || execution.installationId !== route.installationId) return null;
        const { binding } = admitted.verified;
        if (!isExternalActionResolvedTargetAllowedV1({ authorizedTarget: binding.target,
            resolvedTarget: execution.target, selectedMachineId: binding.machineId })) return null;
        const signer = await readPrefetchedOrDbMachine(route.machineId, machines);
        if (!signer?.installationPublicKey || signer.installationId !== route.installationId
            || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild, authorizationToken: execution.authorization.token,
                requesterAccountContext: execution.authorization.requesterAccountContext,
                effectActionId: execution.effectActionId, target: execution.target, installationId: execution.installationId,
                event: request.event ?? SOCKET_RPC_EVENTS.CALL, method: request.method, requestId: request.requestId,
                ...(request.params === undefined ? {} : { params: request.params }), workspaceSyncSeedRouting: request.workspaceSyncSeedRouting,
                publicKey: signer.installationPublicKey, signature: execution.machineSignature })) return null;
        const { sourceWriterTarget, carrierPublicKey } = request.workspaceSyncSeedRouting;
        const sourceMachineAdmission = sourceWriterTarget.source.sourceContext.machineAdmission;
        const receivingMachineAdmission = await resolveReceivingMachineRpcAdmission({
            actorAccountId: admitted.verified.binding.accountId, rpcMethod: RPC_METHODS.DAEMON_DIRECT_TRANSFER_EXPORT_PREPARE,
            receiver: admitted.writer, admitted: admitted.receivingMachineAdmission ?? sourceMachineAdmission,
            prefetchedMachines: machines,
        });
        return { ...admitted.verified, workspaceSyncSeedAdmission: { writer: admitted.writer, physicalTarget: route, sourceMachineAdmission,
            ...(receivingMachineAdmission ? { receivingMachineAdmission } : {}), ...(carrierPublicKey ? { carrierPublicKey } : {}) } };
    }

    const claims = await auth.verifyExternalActionExecutionAuthorizationClaims(execution.authorization.token);
    if (!claims) return refuse('authorization_token');
    const { binding } = claims;
    if (binding.serverIdentityId !== await initializeServerIdentityCache()) return refuse('server_identity');
    if (!execution.deploymentChildRouting && !execution.deploymentChildExecution
        && !await hasCurrentExternalActionSessionSource(binding)) return refuse('source_before_principal');
    if (!matchesExternalActionAuthorizationBinding(binding, execution.authorization.binding)) return refuse('proof_shape');
    if (!isExternalActionResolvedTargetAllowedV1({ authorizedTarget: binding.target,
        resolvedTarget: execution.target, selectedMachineId: binding.machineId })) return refuse('resolved_target');

    const separator = request.method.indexOf(':');
    if (readDeploymentReferenceServiceListEnvironmentIdV1(binding, execution.effectActionId, execution.reviewedChild)) {
        if (separator < 1 || request.method.slice(separator + 1) !== RPC_METHODS.MACHINES_SERVICE_LIST
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
            || execution.authorization.requesterAccountContext !== undefined || execution.deploymentChildRouting || execution.managedAdmission
            || request.paramsPresent !== undefined || request.paramsDigest !== undefined || request.originalActionEnvelope
            || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting || request.workspaceSyncSourceWriterTargetRouting
            || request.workspaceSyncSeedRouting || request.workspaceSyncSourceExecution) return null;
        const packet = execution.deploymentChildExecution;
        const routing = packet?.externalActionExecution.deploymentChildRouting;
        if (packet && (packet.archiveOrigin || packet.externalActionExecution.authorization.token !== execution.authorization.token
            || !(routing?.kind === 'review' || routing?.kind === 'member' && routing.phase !== 'cleanup'))) return null;
        const signer = await db.machine.findUnique({ where: { id: routing?.machineId ?? binding.machineId }, select: {
            accountId: true, kind: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true } });
        if (!signer?.installationPublicKey || signer.installationId !== (routing?.installationId ?? binding.installationId)
            || signer.installationId !== execution.installationId || classifyMachineAvailabilityState(signer) !== 'available'
            || !routing && signer.accountId !== binding.custodianAccountId
            || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild,
                authorizationToken: execution.authorization.token, effectActionId: execution.effectActionId, target: execution.target,
                installationId: execution.installationId, event: SOCKET_RPC_EVENTS.CALL, method: request.method, requestId: request.requestId,
                params: request.params, ...(packet ? { deploymentChildExecution: packet } : {}),
                publicKey: signer.installationPublicKey, signature: execution.machineSignature })) return null;
        const parent = packet ? await verifyExternalActionMachineRpcExecution(packet.externalActionExecution, {
            method: packet.method, requestId: packet.requestId, paramsPresent: packet.paramsPresent, paramsDigest: packet.paramsDigest,
            ...(routing?.kind === 'review' ? { admittedReadContinuation: true } : {}),
            resolveCurrentSessionMachine: request.resolveCurrentSessionMachine,
        }) : null;
        if (packet && (!parent || !sameStrictJsonValue(execution.target, parent.target))) return null;
        const placement = await readDeploymentReferenceServiceListInTx(db, binding, execution.effectActionId,
            execution.reviewedChild, signer.accountId, request.method.slice(0, separator));
        if (!placement) return null;
        const { installationId, encryptionMode, receipt } = placement;
        // The authenticated installed receiver checks the decoded tuple in both modes.
        if (encryptionMode === 'e2ee' && typeof request.params !== 'string') return null;
        const deploymentReferenceServiceList = { machineId: placement.machineId, installationId };
        if (parent) return { binding, effectActionId: execution.effectActionId, target: execution.target,
            principal: parent.principal, effectiveAuthority: parent.effectiveAuthority, deploymentReferenceServiceList };
        let principal = signer.kind === 'persistent'
            ? readAdmittedFiniteOperationPrincipal(binding, undefined, receipt ?? undefined) : null;
        if (!principal) {
            const current = await verifyCurrentExternalActionPrincipal(binding);
            principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
            const spec = findActionSpec(binding.actionId);
            if (!principal || !spec || !await hasCurrentExecutionMachineAdmission(binding, signer)
                || !resolveCredentialActionAdmissionV1({ spec, authority: principal.authority,
                    grant: 'grant' in binding ? binding.grant : null }).ok) return null;
        }
        return { binding, effectActionId: execution.effectActionId, target: execution.target, principal,
            effectiveAuthority: principal.authority, deploymentReferenceServiceList };
    }
    if (execution.managedAdmission !== undefined) {
        if (request.nativeCredentialSpawnChildIssuance !== true || binding.actionId !== 'session.spawn_new'
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
            || request.paramsPresent !== undefined || request.paramsDigest !== undefined
            || execution.deploymentChildRouting || execution.deploymentChildExecution
            || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting
            || request.workspaceSyncSourceWriterTargetRouting || request.workspaceSyncSeedRouting
            || request.workspaceSyncSourceExecution) return null;
        const current = await verifyCurrentExternalActionPrincipal(binding);
        const principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
        if (!principal || !await hasCurrentExecutionMachineAdmission(binding)
            || !resolveCredentialActionAdmissionV1({ spec: getActionSpec(binding.actionId), authority: principal.authority,
                grant: 'grant' in binding ? binding.grant : null }).ok) return null;
        const native = await readExternalActionNativeCredentialSpawnChildInTx(db, {
            binding, execution, request: { ...request, requestId: request.requestId },
            authentication: { env: process.env, authority: principal.authority,
                authenticationEvidence: principal.authenticationEvidence },
        });
        if (!native) return null;
        return { binding, effectActionId: execution.effectActionId, target: execution.target, principal,
            effectiveAuthority: principal.authority, nativeCredentialSpawnChildAdmission: {
                machineId: native.machineId, installationId: native.installationId, custodianAccountId: native.custodianAccountId,
            } };
    }
    if (execution.deploymentChildExecution) {
        const packet = execution.deploymentChildExecution;
        const method = request.method.slice(separator + 1);
        const effect = readDeploymentArchiveRpcEffectV1(method);
        if (separator < 1 || !effect || effect !== execution.effectActionId || !packet.archiveOrigin
            || method === RPC_METHODS.DAEMON_FILESYSTEM_DOWNLOAD && request.method.slice(0, separator) !== packet.archiveOrigin.holderMachineId
            || execution.deploymentChildRouting || request.paramsPresent !== undefined || request.paramsDigest !== undefined
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
            || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting || request.workspaceSyncSourceWriterTargetRouting
            || request.workspaceSyncSeedRouting || request.workspaceSyncSourceExecution
            || packet.externalActionExecution.authorization.token !== execution.authorization.token) return null;
        const source = await verifyExternalActionMachineRpcExecution(packet.externalActionExecution, {
            method: packet.method, requestId: packet.requestId, paramsPresent: packet.paramsPresent, paramsDigest: packet.paramsDigest,
            resolveCurrentSessionMachine: request.resolveCurrentSessionMachine });
        const routing = packet.externalActionExecution.deploymentChildRouting;
        if (!source || !routing || (routing.kind !== 'member' && routing.kind !== 'build')
            || routing.kind === 'member' && routing.phase === 'cleanup'
            || execution.installationId !== routing.installationId || !sameStrictJsonValue(execution.target, source.target)
            || request.originalActionEnvelope && !isExternalActionAuthorizationBoundToEnvelope(binding, {
                actionId: binding.actionId, machineId: binding.machineId, envelope: request.originalActionEnvelope })) return null;
        const receiver = await db.machine.findUnique({ where: { id: routing.machineId }, select: {
            accountId: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true } });
        if (!receiver?.installationPublicKey || receiver.installationId !== routing.installationId
            || classifyMachineAvailabilityState(receiver) !== 'available'
            || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild, authorizationToken: execution.authorization.token,
                requesterAccountContext: execution.authorization.requesterAccountContext, effectActionId: execution.effectActionId,
                target: execution.target, installationId: execution.installationId, event: request.event ?? SOCKET_RPC_EVENTS.CALL,
                method: request.method, requestId: request.requestId, ...(request.params === undefined ? {} : { params: request.params }),
                deploymentChildExecution: packet, publicKey: receiver.installationPublicKey, signature: execution.machineSignature })) return null;
        // The Source grants this exact holder to the original requester. Installed
        // custody signs the finite phase, without borrowing that requester's identity.
        if (!source.deploymentChildAdmission) return null;
        const destination = await readDeploymentChildMachineReadInTx(db, source.deploymentChildAdmission, request.method.slice(0, separator), {
            authenticationAuthority: source.effectiveAuthority, authenticationEvidence: source.principal.authenticationEvidence }, packet.archiveOrigin);
        if (!destination) return null;
        return { ...source, effectActionId: effect, deploymentChildCodecAdmission: destination.codecAdmission, deploymentChildSigner: { machineId: routing.machineId,
            installationId: routing.installationId, custodianAccountId: receiver.accountId } };
    }
    if (execution.deploymentChildRouting || request.method.slice(separator + 1) === RPC_METHODS.DAEMON_DEPLOYMENT_CHILD) {
        const digestOnly = request.paramsPresent === true && request.paramsDigest !== undefined && request.params === undefined;
        const routing = DeploymentChildRoutingV1Schema.safeParse(execution.deploymentChildRouting);
        const envelope = ExternalActionRequestEnvelopeSchema.safeParse(request.originalActionEnvelope);
        const effect = deploymentChildEffectActionIdForRootV1(binding.actionId, binding.deploymentPreparationAdmission, execution.effectActionId);
        if (!routing.success || !digestOnly && !envelope.success || !(binding.deploymentChildRoot === true)
            || execution.authorization.invocationTransportKey
                && (digestOnly || routing.data.machineId !== binding.machineId || routing.data.installationId !== binding.installationId)
            || !digestOnly && (request.paramsPresent !== undefined || request.paramsDigest !== undefined)
            || execution.effectActionId !== effect || routing.data.actionId !== execution.effectActionId
            || request.method !== `${routing.data.machineId}:${RPC_METHODS.DAEMON_DEPLOYMENT_CHILD}`
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
            || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting || request.workspaceSyncSourceWriterTargetRouting
            || request.workspaceSyncSeedRouting || request.workspaceSyncSourceExecution
            || execution.installationId !== binding.installationId
            || !digestOnly && envelope.success && !isExternalActionAuthorizationBoundToEnvelope(binding, { actionId: binding.actionId,
                machineId: binding.machineId, envelope: envelope.data })) return refuseExternalActionExecutionRequest('deployment_child_routing', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
        // Domain discovery routing contains its exact typed operand even when
        // params stay encrypted. Consume the reviewed input once for every carrier.
        if ((binding.actionId === 'deployments.environments.create' && routing.data.kind === 'domain'
            || routing.data.kind === 'domainDiscover')
            && !doesDeploymentChildInputMatchRootV1({ rootInput: undefined, rootActionId: binding.actionId,
                rootBinding: binding,
                child: routing.data, rootPreparationAdmission: binding.deploymentPreparationAdmission,
                rootReviewedChildPlan: binding.deploymentReviewedChildPlan,
                reviewedChild: execution.reviewedChild })) return refuseExternalActionExecutionRequest('deployment_child_root_input', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
        if (!digestOnly && typeof request.params !== 'string') {
            const job = readDeploymentChildRpcV1({ deploymentChildRoot: binding.deploymentChildRoot, rootActionId: binding.actionId, effectActionId: execution.effectActionId,
                rootPreparationAdmission: binding.deploymentPreparationAdmission, reviewedChild: execution.reviewedChild,
                method: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, params: request.params });
            if (!job || !sameStrictJsonValue(projectDeploymentChildRoutingV1(job), routing.data)) return refuseExternalActionExecutionRequest('deployment_child_routing', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
            if (envelope.success && envelope.data.v === 1 && job.kind !== 'domainDiscover'
                && (binding.actionId !== 'deployments.environments.create' || job.actionId === 'deployments.deploy')
                && !doesDeploymentChildInputMatchRootV1({ rootInput: envelope.data.v === 1 ? envelope.data.input : undefined, rootActionId: binding.actionId, child: job,
                    rootRequestId: binding.requestId, rootBinding: binding, rootReviewedChildPlan: binding.deploymentReviewedChildPlan,
                    rootPreparationAdmission: binding.deploymentPreparationAdmission, reviewedChild: execution.reviewedChild })) return refuseExternalActionExecutionRequest('deployment_child_root_input', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
        }
        const machine = await db.machine.findUnique({ where: { id: binding.machineId }, select: {
            installationId: true, installationPublicKey: true, installationXWingPublicKey: true,
            revokedAt: true, replacedByMachineId: true,
        } });
        // Mint owns root permission admission; this finite child proves the captured installation and exact routing.
        const principal = projectAcceptedDeploymentPrincipal(binding);
        if (!machine?.installationPublicKey || machine.installationId !== binding.installationId
            || classifyMachineAvailabilityState(machine) !== 'available' || !principal
            || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild, authorizationToken: execution.authorization.token,
                requesterAccountContext: execution.authorization.requesterAccountContext, effectActionId: execution.effectActionId,
                target: execution.target, installationId: execution.installationId, event: request.event ?? SOCKET_RPC_EVENTS.CALL,
                method: request.method, requestId: request.requestId,
                ...(digestOnly ? { paramsPresent: request.paramsPresent, paramsDigest: request.paramsDigest } : { params: request.params }),
                deploymentChildRouting: routing.data, publicKey: machine.installationPublicKey, signature: execution.machineSignature })) return refuseExternalActionExecutionRequest('deployment_child_signature', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
        let deploymentChildAdmission = await readDeploymentChildAdmissionInTx(db, binding, routing.data, {
            authenticationAuthority: principal.authority, authenticationEvidence: principal.authenticationEvidence },
        request.admittedReadContinuation, execution.reviewedChild);
        if (!deploymentChildAdmission || 'ok' in deploymentChildAdmission) {
            return refuseExternalActionExecutionRequest('deployment_child_admission', {
                rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, onRefusal: request.onRefusal,
            }, deploymentChildAdmission ?? undefined);
        }
        if (deploymentChildAdmission.domainJob) {
            const domainAdmission = await projectAcceptedDeploymentDomainSecretLaunchAdmissionInTx(db, deploymentChildAdmission.domainJob,
                { machineId: binding.machineId, installationId: binding.installationId, publicKey: machine.installationPublicKey,
                    xWingPublicKey: machine.installationXWingPublicKey });
            if (!domainAdmission) return refuseExternalActionExecutionRequest('deployment_child_routing', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
            deploymentChildAdmission = { ...deploymentChildAdmission, domainAdmission };
        }
        // The reference read spends the receiver's signed continuation. Its
        // Home route owns content access and does not open a destination codec.
        if (routing.data.kind === 'review' && request.admittedReadContinuation) {
            return { binding, effectActionId: execution.effectActionId, target: execution.target, principal,
                effectiveAuthority: principal.authority, deploymentChildAdmission };
        }
        const destinationCodec = deploymentChildAdmission.destinationCodecAdmission
            ?? (await readDeploymentChildMachineReadInTx(db, deploymentChildAdmission, routing.data.machineId))?.codecAdmission;
        if (!destinationCodec) return refuseExternalActionExecutionRequest('deployment_child_destination', { rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD });
        return { binding, effectActionId: execution.effectActionId, target: execution.target, principal,
            effectiveAuthority: principal.authority, deploymentChildAdmission, deploymentChildCodecAdmission: destinationCodec };
    }
    if (request.backupSetupRunContinuation) {
        const admission = binding.deploymentNativeAdmission;
        const child = BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply;
        if (!isDeploymentBackupConfigureNativeAdmissionV1(admission)
            || !admission.receiverMachineId || !admission.receiverInstallationId
            || binding.actionId !== DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1
            || execution.effectActionId !== child.action || execution.reviewedChild?.actionId !== child.action
            || execution.reviewedChild.role !== child.role
            || request.method !== `${admission.receiverMachineId}:${child.action}`
            || execution.authorization.requesterAccountContext?.installationId !== admission.receiverInstallationId
            || execution.installationId !== binding.installationId || execution.managedAdmission || execution.deploymentChildExecution
            || request.paramsPresent !== true || request.paramsDigest === undefined || request.params !== undefined) return null;
        const source = await db.machine.findUnique({ where: { id: binding.machineId }, select: {
            accountId: true, installationId: true, installationPublicKey: true, revokedAt: true, replacedByMachineId: true,
        } });
        const current = await verifyCurrentExternalActionPrincipal(binding);
        const principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
        if (!principal || !source?.installationPublicKey || source.accountId !== binding.custodianAccountId
            || source.installationId !== binding.installationId || classifyMachineAvailabilityState(source) !== 'available'
            || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild,
                requesterAccountContext: execution.authorization.requesterAccountContext, authorizationToken: execution.authorization.token,
                effectActionId: execution.effectActionId, target: execution.target, installationId: execution.installationId,
                event: SOCKET_RPC_EVENTS.CALL, method: request.method, requestId: request.requestId,
                paramsPresent: true, paramsDigest: request.paramsDigest,
                publicKey: source.installationPublicKey, signature: execution.machineSignature })) return null;
        return { binding, effectActionId: execution.effectActionId, target: execution.target,
            principal, effectiveAuthority: principal.authority };
    }
    if (request.paramsPresent !== undefined || request.paramsDigest !== undefined) return null;

    // The one cross-Machine child owner names the family; this verifier keeps its operand checks.
    const childFamily = separator < 1 ? null : readReviewedMachineRpcChildFamilyV1({ binding, effectActionId: execution.effectActionId,
        method: request.method.slice(separator + 1),
        target: { machineId: request.method.slice(0, separator), installationId: execution.installationId },
        reviewedChild: execution.reviewedChild });
    const setupPlanChild = childFamily === 'setup_plan';
    const setupSetChild = childFamily === 'project_setup_set';
    const projectFilesSourceChild = childFamily === 'session_project_files_source';
    const backupReceiverChild = childFamily === 'backup_receiver_setup';
    const returnCaptureChild = childFamily === 'session_workspace_return_capture';
    if ((setupSetChild || projectFilesSourceChild || returnCaptureChild) && !request.originalActionEnvelope) return null;
    // Readiness keeps its own branch below; the deployment family was decided above.
    if (childFamily !== null && childFamily !== 'readiness' && childFamily !== 'deployment' && request.originalActionEnvelope) {
        const envelope = ExternalActionRequestEnvelopeSchema.safeParse(request.originalActionEnvelope);
        const machineId = request.method.slice(0, separator);
        const opinionChild = binding.actionId === 'discussion.second_opinion.start';
        const stopChild = childFamily === 'stop';
        const moveChild = childFamily === 'service_move';
        const effect = stopChild ? isSessionStopChildV1({ rootActionId: binding.actionId,
            effectActionId: execution.effectActionId, method: request.method.slice(separator + 1), target: execution.target,
            params: request.params, ...(envelope.success && envelope.data.v === 1 ? { rootInput: envelope.data.input } : {}) }) ? 'session.stop' : null
            : execution.effectActionId;
        if (!envelope.success || effect !== execution.effectActionId
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
            || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting || request.workspaceSyncSourceWriterTargetRouting
            || request.workspaceSyncSeedRouting || request.workspaceSyncSourceExecution
            || execution.installationId !== binding.installationId
            || !isExternalActionAuthorizationBoundToEnvelope(binding, { actionId: binding.actionId,
                machineId: binding.machineId, envelope: envelope.data })
            || moveChild && envelope.data.v === 1 && readProjectServiceMoveChildMachineV1(envelope.data.input, effect) !== machineId
            || moveChild && envelope.data.v === 1 && typeof request.params !== 'string'
                && !isProjectServiceMoveChildInputV1(envelope.data.input, effect, machineId, request.params)
            || childFamily === 'fleet_vitals' && typeof request.params !== 'string'
                && !isFleetVitalsSummaryChildOperandV1({ binding, machineId, params: request.params })
            || returnCaptureChild && typeof request.params !== 'string' && !isSessionWorkspaceReturnCaptureChildOperandV1({
                reviewedChild: execution.reviewedChild, machineId, params: request.params,
                ...(envelope.data.v === 1 ? { rootInput: envelope.data.input } : {}) })
            // The receiver is named by the root's signed native admission; plaintext operands must be the reviewed child.
            || backupReceiverChild && typeof request.params !== 'string' && !isBackupReceiverSetupChildOperandV1({ binding,
                reviewedChild: execution.reviewedChild, machineId, params: request.params })) return null;
        if (setupSetChild && envelope.data.v === 1) {
            const root = ProjectSetupSetInputV1Schema.safeParse(envelope.data.input);
            const wrapper = TargetedActionRpcRequestV1Schema.safeParse(request.params);
            if (!root.success || root.data.workspace.machineId !== machineId
                || typeof request.params !== 'string' && !isProjectSetupSetChildInputV1(root.data,
                    execution.effectActionId, wrapper.success ? wrapper.data.input : request.params, binding.serverIdentityId)) return null;
        }
        if (projectFilesSourceChild) {
            const workflowPlacement = readManagedWorkflowProjectFilesPlacementV1(binding);
            if (workflowPlacement) {
                const expected = buildSessionProjectFilesSourceOpenInputV1(workflowPlacement);
                if (!expected || expected.machineId !== machineId || expected.serverId !== binding.serverIdentityId
                    || typeof request.params !== 'string' && !isSessionProjectFilesSourceOpenChildInputV1({
                        binding, rootInput: undefined, reviewedChild: execution.reviewedChild, machineId, params: request.params,
                    })) return null;
            } else if (envelope.data.v === 1) {
                const root = SessionSpawnNewMachineActionInputV2Schema.safeParse(envelope.data.input);
                const expected = root.success && root.data.sessionPlacement
                    ? buildSessionProjectFilesSourceOpenInputV1(root.data.sessionPlacement) : null;
                const choice = root.success && root.data.sessionPlacement
                    ? readSessionPlacementProjectFilesV1(root.data.sessionPlacement).projectFiles : undefined;
                if (!root.success || !expected || expected.machineId !== machineId
                    || expected.serverId !== root.data.executionTarget?.serverId
                    || choice?.kind === 'git_clone' && Boolean(choice.source) && Boolean(choice.branch)
                    || typeof request.params !== 'string' && !isSessionProjectFilesSourceOpenChildInputV1({
                        rootInput: envelope.data.input, reviewedChild: execution.reviewedChild, machineId, params: request.params,
                    })) return null;
            } else if (typeof request.params !== 'string' && !isSessionProjectFilesSourceOpenChildRecipientOperandV1({
                reviewedChild: execution.reviewedChild, machineId, params: request.params,
            })) return null;
        }
        if (setupPlanChild && envelope.data.v === 1 && (typeof envelope.data.input !== 'object'
            || envelope.data.input === null || !('homeId' in envelope.data.input)
            || envelope.data.input.homeId !== binding.serverIdentityId
            || typeof request.params !== 'string' && !readMachineSetupPlanChildInputV1({ rootActionId: binding.actionId,
                rootInput: envelope.data.input, machineId, input: request.params }))) return null;
        if (stopChild && (execution.target.kind !== 'session'
            || !await isExternalActionSessionTargetWithinGrant(binding, execution.target.sessionId)
            || !await hasCurrentSessionScopedMachineAccessInTx({ tx: db, accountId: binding.accountId,
                machineId, sessionId: execution.target.sessionId }))) return null;
        if (opinionChild && envelope.data.v === 1 && typeof request.params !== 'string') {
            const wrapper = TargetedActionRpcRequestV1Schema.safeParse(request.params);
            const derived = readDiscussionSecondOpinionModelChildV1(envelope.data.input, machineId,
                wrapper.success ? wrapper.data.input : request.params, request.method.slice(separator + 1));
            if (!derived) return null;
            const discussion = derived.spawn ? null : await db.discussion.findUnique({ where: {
                createdByAccountId_creationLocalId: { createdByAccountId: binding.accountId, creationLocalId: derived.root.retry.creationLocalId } }, select: { id: true } });
            const ref = derived.spawn?.discussionParticipant ?? (discussion ? { discussionId: discussion.id,
                participantSlotId: derived.reviewer.participantSlotId! } : null);
            if (!ref) return null;
            const slot = await db.discussionParticipant.findUnique({ where: { discussionId_participantSlotId: ref },
                include: { discussion: { select: { ownerAccountId: true, creationLocalId: true, archivedAt: true } } } });
            if (!slot || slot.removedAt || slot.answerPolicy !== 'when_addressed'
                || slot.discussion.archivedAt || slot.discussion.ownerAccountId !== binding.accountId
                || slot.discussion.creationLocalId !== derived.root.retry.creationLocalId
                || !derived.matchesLaunch(slot.modelLaunch)) return null;
        }
        const machine = await db.machine.findUnique({ where: { id: binding.machineId }, select: {
            installationId: true, installationPublicKey: true,
            revokedAt: true, replacedByMachineId: true,
        } });
        const destination = await resolveMachineAdmission({ actorAccountId: binding.accountId, machineId,
            requiredRole: setupPlanChild || backupReceiverChild ? 'manage' : 'use' });
        const current = await verifyCurrentExternalActionPrincipal(binding);
        const principal = current && projectVerifiedExternalActionBoundPrincipal(binding, current);
        const bindingAction = ActionIdSchema.safeParse(binding.actionId);
        if (!machine?.installationPublicKey || machine.installationId !== binding.installationId
            || classifyMachineAvailabilityState(machine) !== 'available' || destination.kind !== 'admitted'
            || backupReceiverChild && execution.effectActionId === BACKUP_RECEIVER_SETUP_CHILDREN_V1.apply.action
                && (!isDeploymentBackupConfigureNativeAdmissionV1(binding.deploymentNativeAdmission)
                    || destination.installationId !== binding.deploymentNativeAdmission.receiverInstallationId)
            || !principal || !await hasCurrentExecutionMachineAdmission(binding) || !bindingAction.success) return null;
        const admission = resolveCredentialActionAdmissionV1({ spec: getActionSpec(bindingAction.data), authority: principal.authority,
            grant: 'grant' in binding ? binding.grant : null });
        if (!admission.ok) return refuse('credential_action_admission', {
            ok: false, errorCode: admission.errorCode, error: admission.errorCode,
        });
        if (!verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild, authorizationToken: execution.authorization.token,
                requesterAccountContext: execution.authorization.requesterAccountContext, effectActionId: execution.effectActionId,
                target: execution.target, installationId: execution.installationId, event: request.event ?? SOCKET_RPC_EVENTS.CALL,
                method: request.method, requestId: request.requestId, ...(request.params === undefined ? {} : { params: request.params }),
                publicKey: machine.installationPublicKey, signature: execution.machineSignature })) return null;
        // Opaque original/child input is opened and compared by the admitted receiver;
        // the SOURCE signature attests derivation, never permission on the destination.
        return { binding, effectActionId: effect, target: execution.target, principal, effectiveAuthority: principal.authority };
    }

    if (request.workspaceSyncSourceRouting?.originalActionEnvelope) {
        if (request.workspaceSyncSourceWriterTargetRouting
            || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL) return null;
        const parsed = WorkspaceSyncSourceExecutionV1Schema.safeParse({
            method: request.method, requestId: request.requestId,
            ...(request.params === undefined ? {} : { params: request.params }), externalActionExecution: execution });
        if (!parsed.success) return null;
        const machines = request.prefetchedMachines ?? await prefetchWorkspaceSyncMachines([
            binding.machineId,
            request.workspaceSyncSourceRouting.sourceMachineId,
            separator > 0 ? request.method.slice(0, separator) : null,
        ]);
        const admitted = await verifyWorkspaceSyncProjectSourceAuthorization(execution.authorization,
            request.workspaceSyncSourceRouting, parsed.data, machines);
        return admitted ? { ...admitted.verified, workspaceSyncProjectSourceAdmission: admitted } : null;
    }

    if (request.workspaceSyncSourceWriterTargetRouting) {
        const routing = request.workspaceSyncSourceWriterTargetRouting;
        const machines = request.prefetchedMachines ?? await prefetchWorkspaceSyncMachines([
            binding.machineId,
            routing.source.sourceMachineId,
            routing.sourceWriter.machineId,
            routing.target.targetMachineId,
            request.workspaceSyncTargetRouting?.targetMachineId,
            separator > 0 ? request.method.slice(0, separator) : null,
        ]);
        if ((routing.target.phase === 'inspect' || routing.target.phase === 'remove')
            && !isSignedWorkspaceSyncRequesterPhaseV1(routing, execution.authorization)) {
            if (request.workspaceSyncTargetRouting || request.workspaceSyncSourceExecution
                || execution.effectActionId !== binding.actionId || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
                || !isWorkspaceSyncSourceWriterTargetMethodV1(routing.target.phase, request.method, routing.target.targetMachineId)) return null;
            const verified = await readCurrentWorkspaceSyncCopyAuthorization(execution.authorization, routing, machines);
            const writer = await readPrefetchedOrDbMachine(routing.sourceWriter.machineId, machines);
            if (!verified || !writer?.installationPublicKey || writer.accountId !== routing.source.sourceContext.machineAdmission.custodianAccountId
                || writer.installationId !== routing.sourceWriter.installationId || execution.installationId !== writer.installationId
                || classifyMachineAvailabilityState(writer) !== 'available'
                || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild,
                    authorizationToken: execution.authorization.token, effectActionId: execution.effectActionId, target: execution.target,
                    requesterAccountContext: execution.authorization.requesterAccountContext, installationId: execution.installationId,
                    event: request.event ?? SOCKET_RPC_EVENTS.CALL, method: request.method, requestId: request.requestId,
                    ...(request.params === undefined ? {} : { params: request.params }), workspaceSyncSourceWriterTargetRouting: routing,
                    publicKey: writer.installationPublicKey, signature: execution.machineSignature })) return null;
            return verified;
        }
        const admitted = await readCurrentWorkspaceSyncHandoffWriterTarget(execution.authorization, routing,
            request.workspaceSyncTargetRouting ? { routing: request.workspaceSyncTargetRouting,
                machineId: request.method.slice(0, request.method.indexOf(':')) } : undefined, request.workspaceSyncSourceExecution, machines);
        if (!admitted || execution.effectActionId !== admitted.verified.effectActionId
            || !isWorkspaceSyncSourceWriterTargetMethodV1(routing.target.phase, request.method,
                admitted.targetRoute?.parentMachineId ?? routing.target.targetMachineId)) return null;
        const signer = request.workspaceSyncTargetRouting ? admitted.target : admitted.writer;
        if (execution.installationId !== signer.installationId) return null;
        const writer = await readPrefetchedOrDbMachine(signer.machineId, machines);
        if (!writer?.installationPublicKey || !verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild,
            authorizationToken: execution.authorization.token, effectActionId: execution.effectActionId, target: execution.target,
            requesterAccountContext: execution.authorization.requesterAccountContext,
            installationId: execution.installationId, event: request.event ?? SOCKET_RPC_EVENTS.CALL,
            method: request.method, requestId: request.requestId, ...(request.params === undefined ? {} : { params: request.params }),
            workspaceSyncSourceWriterTargetRouting: routing, publicKey: writer.installationPublicKey,
            signature: execution.machineSignature })) return null;
        if (!await hasCurrentExternalActionSessionSource(admitted.verified.binding)) return null;
        return { ...admitted.verified, workspaceSyncWriterTargetAdmission: admitted };
    }

    const nestedRunStartPurpose = isExecutionRunStartRpcPurpose(binding.actionId, execution.effectActionId, request.method)
        && (request.event === undefined || request.event === SOCKET_RPC_EVENTS.CALL);
    // Any Session-routed method spends its own signed root at the addressed
    // Session; the router admits that Session's access and current publisher.
    const sessionRule = resolveSocketRpcSessionAuthorization(request.method);
    if (sessionRule?.signedSessionEffect
        && (readSignedSessionRpcActionIdV1(sessionRule) !== binding.actionId || binding.target.kind !== 'session' || request.method !== `${binding.target.sessionId}:${sessionRule.method}`
            || execution.effectActionId !== binding.actionId
            || (request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL))) return refuse('resolved_target');
    // The source installation signs Abort or a control switch. Home routes it to the target's current publisher.
    // A Session's Stop may name another Session; a person's own control names only the Session it was issued for.
    const isSignedControl = 'authentication' in binding
        && (binding.actionId === SESSION_TURN_CANCEL_ACTION_ID_V1 && binding.sessionActionOrigin !== undefined
            || binding.sessionActionOrigin === undefined && isPersonSignedSessionControlActionIdV1(binding.actionId)
                && binding.target.kind === 'session' && request.method.slice(0, separator) === binding.target.sessionId);
    const controlSessionId = isSignedControl && separator > 0
        && execution.effectActionId === binding.actionId
        && sessionRule?.actionId === binding.actionId && sessionRule.routeToSessionOwnerDaemon
        && request.method.slice(separator + 1) === sessionRule.method
        && (request.event === undefined || request.event === SOCKET_RPC_EVENTS.CALL)
        ? request.method.slice(0, separator) : null;
    const workflowSessionTarget = 'authentication' in binding && binding.workflowActionOrigin && binding.target.kind === 'session'
        ? binding.target : null;
    const scopedSessionId = !workflowSessionTarget && separator > 0 && request.method.slice(0, separator) !== binding.machineId
        && sessionRule?.routeToSessionOwnerDaemon
        && (binding.actionId === execution.effectActionId || nestedRunStartPurpose)
        && resolveMachineRpcExternalActionEffectV1(sessionRule.method, binding) === execution.effectActionId
        ? request.method.slice(0, separator) : null;
    // The assigned Run executor signs the effect. Home selects the publisher of the signed Session.
    const sessionRpcTarget = controlSessionId ? { sessionId: controlSessionId, homeAdmittedControl: true as const }
        : workflowSessionTarget && sessionRule?.routeToSessionOwnerDaemon ? { sessionId: workflowSessionTarget.sessionId }
        : scopedSessionId ? { sessionId: scopedSessionId, machineId: binding.machineId } : null;
    const isTransitionRoot = binding.actionId === 'session.agent.transition';
    const transitionPurpose = isTransitionRoot && isSessionAgentTransitionRpcPurpose(binding, execution, request);
    if (isTransitionRoot && !transitionPurpose) return null;
    const isRefineInput = binding.actionId === 'scm.diffSummary.refine' && execution.effectActionId === 'session.message.send';
    const refineInputPurpose = isScmRefineInputRpcPurposeV1(execution, request);
    if (isRefineInput && !refineInputPurpose) return null;
    const readinessChild = readGrantedSessionAgentReadinessChild(binding, execution.reviewedChild,
        { machineId: request.method.slice(0, separator), installationId: execution.installationId });
    const readinessPurpose = readinessChild !== null && readinessChild === execution.effectActionId
        && resolveMachineRpcExternalActionEffectV1(request.method.slice(separator + 1), binding,
            { machineId: request.method.slice(0, separator), installationId: execution.installationId }, execution.reviewedChild) === readinessChild;
    if (binding.actionId === SESSION_AGENT_READINESS_ROOT_ACTION_ID_V1 && readSessionAgentReadinessRoleV1(execution.effectActionId)
        && (!readinessPurpose || request.originalActionEnvelope && !isExternalActionAuthorizationBoundToEnvelope(binding, {
            actionId: binding.actionId, machineId: binding.machineId, envelope: request.originalActionEnvelope }))) return null;
    if (readinessChild && (!readinessPurpose || request.event !== undefined && request.event !== SOCKET_RPC_EVENTS.CALL
        || request.workspaceSyncSourceRouting || request.workspaceSyncTargetRouting || request.workspaceSyncSourceWriterTargetRouting
        || request.workspaceSyncSeedRouting || request.workspaceSyncSourceExecution)) return null;
    // Pending input has no general descendant grant, including under PAT roots.
    const pendingEvent = request.event === SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1
        || request.event === SESSION_PENDING_EXECUTION_RUN_ENQUEUE_BY_MACHINE_EVENT_V2;
    const workflowStepMessage = execution.effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && execution.target.kind === 'session'
        && await isWorkflowStepEffect(binding, execution.effectActionId, execution.target, execution.workflowRunId)
        && await isExternalActionSessionTargetWithinGrant(binding, execution.target.sessionId)
        && await maySendWorkflowStepMessage(binding, execution.target.sessionId);
    const preparePending = (workflowStepMessage || isAdmittedSessionMessageChild(binding, execution.effectActionId, execution.target))
        && request.event === SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1 && request.method === request.event
        ? SessionPendingEnqueueByMachineRequestV1Schema.safeParse(request.params) : null;
    // ApiMachine signs this root/effect/Session/payload carrier directly, without an HTTP reviewed-child field.
    const prepareInputPurpose = preparePending?.success && execution.target.kind === 'session'
        && preparePending.data.sessionId === execution.target.sessionId
        && (preparePending.data.requestedAction.kind === 'enqueue'
            || preparePending.data.requestedAction.kind === 'steer_if_active'
            || preparePending.data.requestedAction.kind === 'send_now')
        ? { sessionId: preparePending.data.sessionId, targetMachineId: preparePending.data.targetMachineId } : null;
    const spawnCreationTag = binding.verifiedPresentSessionSpawnCreationTag;
    const firstInput = spawnCreationTag && binding.target.kind === 'machine'
        && binding.target.machineId === binding.machineId && execution.effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1
        && execution.target.kind === 'session' && request.event === SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1
        && request.method === request.event ? SessionPendingEnqueueByMachineRequestV1Schema.safeParse(request.params) : null;
    const spawnInputPurpose = firstInput?.success && spawnCreationTag
        && execution.target.kind === 'session' && firstInput.data.sessionId === execution.target.sessionId
        && firstInput.data.targetMachineId === binding.machineId && firstInput.data.requestedAction.kind === 'send_now'
        && firstInput.data.localId === buildSessionSpawnInitialInputLocalIdV1({ sessionCreationTag: spawnCreationTag })
        ? { sessionId: firstInput.data.sessionId, creationTag: spawnCreationTag } : null;
    // A step's task, from the computer that runs its enrolled Run to the Session it started for that Run.
    const enrolledStep = binding.enrolledWorkflowRunStep;
    const stepInput = enrolledStep && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
        && execution.effectActionId === SESSION_MESSAGE_SEND_ACTION_ID_V1 && execution.target.kind === 'session'
        && request.event === SESSION_PENDING_ENQUEUE_BY_MACHINE_EVENT_V1 && request.method === request.event
        ? SessionPendingEnqueueByMachineRequestV1Schema.safeParse(request.params).data : undefined;
    const stepInputPurpose = enrolledStep && stepInput?.reply?.workflow?.purpose === 'invocation'
        && stepInput.reply.workflow.runId === enrolledStep.runId
        && stepInput.localId === deriveWorkflowSessionInputLocalIdV2(stepInput.reply.workflow)
        && execution.target.kind === 'session' && stepInput.sessionId === execution.target.sessionId
        && stepInput.targetMachineId === binding.machineId
        && (stepInput.requestedAction.kind === 'enqueue' || stepInput.requestedAction.kind === 'send_now')
        ? { sessionId: stepInput.sessionId, runId: enrolledStep.runId } : null;
    const messageChildPurpose = prepareInputPurpose || spawnInputPurpose || stepInputPurpose;
    if (pendingEvent && binding.actionId !== 'session.message.send' && !transitionPurpose && !refineInputPurpose && !messageChildPurpose) return refuse('effect_family');
    const projectPrepareReviewPurpose = isProjectPrepareReviewEffect(binding.actionId, execution.effectActionId)
        && binding.target.kind === 'machine' && binding.target.machineId === binding.machineId
        && execution.target.kind === 'machine' && execution.target.machineId === binding.machineId
        && request.method === `${binding.machineId}:${ACTION_OPERATION_RPC_METHODS_V2.get}`;
    const effect = parseExternalActionEffectAction(binding, execution.effectActionId);
    const reviewScmPreparationPurpose = effect.success && isReviewScmPreparationEffectV1(binding.actionId, effect.data)
        && request.method === `${binding.machineId}:${getActionSpec(effect.data).bindings?.rpcMethod}`
        && (request.event === undefined || request.event === SOCKET_RPC_EVENTS.CALL);
    if (!effect.success
        || binding.actionId === PROJECT_PREPARE_ACTION_ID_V1 && binding.actionId !== execution.effectActionId && !projectPrepareReviewPurpose
        || !hasMatchingExecutionEffectFamily(binding.actionId, execution.effectActionId) && !readinessPurpose && !messageChildPurpose && !projectPrepareReviewPurpose && !reviewScmPreparationPurpose
        || (binding.handoffContinuation || binding.handoffPreflight) && binding.actionId !== execution.effectActionId) return refuse('effect_family');
    if (binding.managedAdmission?.actionId === 'action.operations.get' && typeof request.params !== 'string') {
        // Encrypted input is compared at the reached daemon. Visible ordinary
        // input must also spend the exact operation named by this signed root.
        const operation = ActionOperationGetV2RequestSchema.safeParse(request.params);
        if (!operation.success || operation.data.operationId !== binding.managedAdmission.input.operationId) return null;
    }
    const guestMethod = [MANAGED_ACTIVITY_READ_RPC_METHOD, MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD]
        .find(method => request.method.endsWith(`:${method}`));
    const guestTarget = guestMethod === MANAGED_ACTIVITY_READ_RPC_METHOD
        ? ManagedActivityReadRequestV1Schema.safeParse(request.params)
        : guestMethod === MANAGED_ADMISSION_DRAIN_CONFIRM_RPC_METHOD
            ? ManagedAdmissionDrainConfirmRequestV1Schema.safeParse(request.params) : null;
    const guestMachineId = guestMethod ? request.method.slice(0, -(guestMethod.length + 1)) : null;
    const encryptedGuestParams = typeof request.params === 'string';
    const managedGuestActivity = guestMachineId && (guestTarget?.success || encryptedGuestParams)
        ? await readCurrentManagedGuestActivityInTx(db, binding, guestMachineId, guestTarget?.success ? guestTarget.data : undefined) : null;
    // Home cannot open encrypted payloads. The signed root identifies the
    // exact retained current row; the guest decrypts and validates its target
    // revision/controller before observing activity or beginning a drain.
    if (guestMethod && encryptedGuestParams && managedGuestActivity?.encryptionMode !== 'e2ee') return null;
    // A managed root's ordinary RPC phases stay on its selected controller.
    // Only the proved private guest phase may cross that target boundary.
    if (ManagedMachineActionIdV1Schema.safeParse(binding.actionId).success
        && (guestMethod && !managedGuestActivity || !request.method.startsWith(`${binding.machineId}:`) && !managedGuestActivity)) return null;
    if (!('authentication' in binding) && isOrdinaryMachineSetupNativeActionIdV1(binding.actionId)
        && resolveMachineRpcExternalActionEffectV1(request.method.slice(separator + 1), binding,
            { machineId: binding.machineId, installationId: binding.installationId }) !== execution.effectActionId) return null;
    const handoffTargetBootstrapMethod = separator > 0 && binding.actionId === 'session.handoff'
        && !binding.handoffContinuation && !binding.handoffPreflight && binding.handoffAdmission
        && request.method.slice(0, separator) === binding.handoffAdmission.targetMachineId
        && (request.method.slice(separator + 1) === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_PREPARE
            || request.method.slice(separator + 1) === RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_BOOTSTRAP_RELEASE)
        && (request.event === undefined || request.event === SOCKET_RPC_EVENTS.CALL)
        ? request.method.slice(separator + 1) : null;
    const handoffTargetBootstrapPurpose = handoffTargetBootstrapMethod !== null
        && execution.effectActionId === 'session.handoff.prepare_target'
        && resolveMachineRpcExternalActionEffectV1(handoffTargetBootstrapMethod, binding, {
            machineId: binding.handoffAdmission!.targetMachineId,
            installationId: binding.handoffAdmission!.targetInstallationId,
        }) === execution.effectActionId;
    if (binding.actionId === 'session.handoff' && !binding.handoffContinuation && !binding.handoffPreflight
        && binding.handoffAdmission && execution.effectActionId !== binding.actionId && !handoffTargetBootstrapPurpose) {
        return refuse('effect_family');
    }
    if ('authentication' in binding || binding.handoffContinuation || binding.handoffPreflight) {
        const prefix = `${workflowSessionTarget?.sessionId ?? sessionRpcTarget?.sessionId ?? binding.machineId}:`;
        const method = managedGuestActivity && guestMethod ? guestMethod
            : request.method.startsWith(prefix) ? request.method.slice(prefix.length) : request.method;
        // Pending admission has its own signed socket event, not a Machine RPC
        // method. Preserve both existing epochs and their exact carrier name.
        const effectActionId = controlSessionId ? binding.actionId : workflowSessionTarget
            ? request.method.startsWith(prefix) && (method === binding.actionId
                || binding.actionId === 'session.roles.apply_to_reports' && method === SESSION_RPC_METHODS.SESSION_ROLES_CONFIGURATION_SET)
                ? binding.actionId : null
            : pendingEvent
            ? request.method === request.event ? 'session.message.send' : null
            : method === RPC_METHODS.CAPABILITIES_DETECT
                ? resolveMachineRpcExternalActionEffectV1(method, binding, {
                    machineId: request.method.slice(0, Math.max(separator, 0)), installationId: execution.installationId,
                }, execution.reviewedChild)
                : resolveMachineRpcExternalActionEffectV1(method, binding);
        if (!transitionPurpose && !refineInputPurpose && !readinessPurpose && !messageChildPurpose && !nestedRunStartPurpose && !projectPrepareReviewPurpose && !reviewScmPreparationPurpose && !handoffTargetBootstrapPurpose && (binding.actionId !== execution.effectActionId
                && !isContributedActionRoot(binding.actionId)
                && !isSessionArchiveStopEffect(binding.actionId, execution.effectActionId)
            || effectActionId !== execution.effectActionId)) return refuse('effect_family');
    }
    // Home proves the original Session or accepted handoff source. RPC effects
    // cannot substitute the destination signer for that original authority.
    const requiresSource = !managedGuestActivity && Boolean(binding.handoffContinuation || binding.handoffPreflight
        || 'authentication' in binding && binding.sessionActionOrigin);
    const machineRead = db.machine.findFirst({
        where: { id: binding.machineId, accountId: binding.custodianAccountId, installationId: binding.installationId },
        select: {
            accountId: true,
            kind: true,
            revokedAt: true,
            replacedByMachineId: true,
            installationId: true,
            installationPublicKey: true,
        },
    }).then(machine => machine);
    const [sourceKey, machine] = await Promise.all([
        requiresSource ? readCurrentExternalActionSourceSigningPublicKey(binding, machineRead) : null,
        machineRead,
    ]);
    if (requiresSource && !sourceKey) return refuse('source_before_principal');
    const signingPublicKey = requiresSource ? sourceKey : machine?.installationPublicKey;
    if (refineInputPurpose && (!signingPublicKey
        || !verifyScmRefineSavedSessionV1(execution.authorization, signingPublicKey))) return null;
    if (
        !machine
        || classifyMachineAvailabilityState(machine) !== "available"
        || machine.installationId !== execution.installationId
        || binding.installationId !== execution.installationId
        || !signingPublicKey
    ) return refuse('machine_identity');
    if (!verifyExternalActionMachineRpcRequestV1({ reviewedChild: execution.reviewedChild,
            authorizationToken: execution.authorization.token,
            requesterAccountContext: execution.authorization.requesterAccountContext,
            effectActionId: execution.effectActionId,
            target: execution.target,
            installationId: execution.installationId,
            event: request.event ?? SOCKET_RPC_EVENTS.CALL,
            method: request.method,
            requestId: request.requestId,
            ...(request.params === undefined ? {} : { params: request.params }),
            publicKey: signingPublicKey,
            signature: execution.machineSignature,
    })) return refuse('machine_signature');
    const currentPrincipal = workflowStepMessage && prepareInputPurpose && 'grant' in binding
        ? projectAcceptedDeploymentPrincipal(binding) : await verifyCurrentExternalActionPrincipal(binding);
    const principal = currentPrincipal && projectVerifiedExternalActionBoundPrincipal(binding, currentPrincipal);
    if (!principal) return refuse('principal');
    const credentialAction = isTransitionRoot || refineInputPurpose || messageChildPurpose || nestedRunStartPurpose || projectPrepareReviewPurpose || reviewScmPreparationPurpose ? parseExternalActionEffectAction(binding, binding.actionId) : binding.handoffContinuation
        ? PublicActionIdSchema.safeParse(readExternalActionCredentialActionId(binding)) : effect;
    if (!credentialAction.success) return refuse('credential_action_admission');
    if (!readinessPurpose && !await hasCurrentExecutionMachineAdmission(binding, machine)) return refuse('machine_admission_after_principal');
    if (!binding.handoffAdmission) {
        const admission = resolveCredentialActionAdmissionV1({ spec: getActionSpec(credentialAction.data),
            authority: principal.authority, grant: 'grant' in binding ? binding.grant : null });
        if (!admission.ok) return refuse('credential_action_admission', {
            ok: false, errorCode: admission.errorCode, error: admission.errorCode,
        });
    }
    if (controlSessionId && execution.target.kind === 'session' && execution.target.sessionId !== controlSessionId) {
        return refuse('resolved_target');
    }
    if (spawnInputPurpose) {
        const session = await db.session.findUnique({ where: { id: spawnInputPurpose.sessionId }, select: { id: true, accountId: true, tag: true } });
        // A Start without the person's Account on the Machine is known by this signed request alone.
        const committed = binding.restrictedTarget === true && startsWithoutRequesterAccountKeyV1(binding)
            ? readRestrictedSpawnSessionIdentityV1(binding) : { tag: spawnInputPurpose.creationTag };
        // The signed creation tag proves presence for this exact input.
        if (session?.accountId !== binding.accountId || ('id' in committed ? session.id !== committed.id : session.tag !== committed.tag)) return refuse('resolved_target');
    }
    if (stepInputPurpose) {
        const session = await db.session.findUnique({ where: { id: stepInputPurpose.sessionId }, select: { accountId: true, tag: true } });
        if (session?.accountId !== binding.accountId || session.tag !== deriveRestrictedSpawnSessionCreationTagV1(binding)
            || !await isWorkflowRunHeldByMachine({ accountId: binding.accountId, runId: stepInputPurpose.runId, machineId: binding.machineId })) {
            return refuse('resolved_target');
        }
    }
    const readinessAdmission = readinessPurpose ? await resolveMachineAdmissionInTx(db, {
        actorAccountId: binding.accountId, machineId: binding.machineId, rpcMethod: request.method.slice(separator + 1),
        callerAuthority: principal.authority, executionBinding: binding,
    }) : null;
    if (readinessPurpose && readinessAdmission?.kind !== 'admitted') return null;
    return { binding, effectActionId: execution.effectActionId, target: execution.target, principal, effectiveAuthority: principal.authority,
        ...(sessionRpcTarget ? { sessionRpcTarget } : {}),
        ...(readinessAdmission?.kind === 'admitted' ? { sessionAgentReadinessAdmission: readinessAdmission } : {}),
        ...(prepareInputPurpose ? { sessionMessageChildInput: prepareInputPurpose } : {}),
        ...(binding.verifiedPresentSessionInput || claims.presentOwnMachineSessionInput ? { verifiedPresentSessionInput: true } : {}),
        ...(spawnInputPurpose ? { verifiedPresentSessionSpawnFirstInput: true } : {}),
        ...(stepInputPurpose ? { enrolledWorkflowStepInput: true } : {}),
        ...(managedGuestActivity ? { managedGuestActivity } : {}) };
}

/**
 * A command on a managed Machine is admitted when it starts, not when its Ask was made: no later Home route
 * asks for the guest's access again. The Machine's owner and every other Action are decided elsewhere.
 */
export async function admitsManagedExecRoot(binding: ExternalActionExecutionAuthorizationBindingV1): Promise<boolean> {
    if (binding.actionId !== MANAGED_EXEC_ACTION_ID_V1 || binding.accountId === binding.custodianAccountId) return true;
    return (await resolveManagedActionMachineAdmissionInTx(db, { actorAccountId: binding.accountId,
        machineId: binding.machineId, actionId: binding.actionId, executionBinding: binding })).kind === 'admitted';
}

export async function verifyExternalActionExecutionAuthorizationCurrentness(
    proof: ExternalActionExecutionRequestProof & Readonly<{ outerActionId: string }>,
): Promise<VerifiedExternalActionExecutionRequest | null> {
    // Authentication and the route consume only response facts from this parse.
    // Signature verification still uses the original request body.
    let parsed: ReturnType<typeof ExternalActionExecutionAuthorizationVerifyRequestV1Schema.safeParse> | undefined;
    const readCurrentnessBody = () => parsed ??= ExternalActionExecutionAuthorizationVerifyRequestV1Schema.safeParse(proof.body);
    const verified = await verifyCommon(proof, readCurrentnessBody);
    if (!verified) return null;
    if (verified.binding.actionId !== proof.outerActionId) return refuseExternalActionExecutionRequest('outer_action', proof);
    const verifiesExecution = verified.binding.requesterOperationRead
        ? verified.signedChildPurpose.requesterOperationRead === 'verify'
        : proof.method.toUpperCase() === 'POST'
            && proof.path === bindExternalActionExecutionAuthorizationVerifyHttpPathV1(proof.outerActionId);
    if (!verifiesExecution) {
        return refuseExternalActionExecutionRequest('verification_purpose', proof);
    }
    const effect = parseExternalActionEffectAction(verified.binding, verified.effectActionId);
    const credentialAction = verified.binding.handoffContinuation
        ? PublicActionIdSchema.safeParse(readExternalActionCredentialActionId(verified.binding)) : effect;
    if (!effect.success || !credentialAction.success) return refuseExternalActionExecutionRequest('credential_action_admission', proof);
    const admission = resolveCredentialActionAdmissionV1({
        spec: getActionSpec(credentialAction.data),
        authority: verified.effectiveAuthority, grant: 'grant' in verified.binding ? verified.binding.grant : null,
        // This verifies the admitted proposal, not a native effect. Human
        // execution floors remain enforced by the domain and RPC owners.
        surface: readExternalActionSessionProposalSurface(verified.binding) });
    if (!admission.ok) return refuseExternalActionExecutionRequest('credential_action_admission', proof, {
        ok: false, errorCode: admission.errorCode, error: admission.errorCode,
    });
    // Pressing Allow is new admission, and the root still carries the role its request was admitted with, which later
    // steps spend. A guest who lost that role asks again. The owner's daemon marks only the replay of a stored Ask;
    // running work and an older daemon carry no mark and get the checks above. On managed Machines and delegated presets
    // the root carries the controller owner's role, not the guest's; their own Home routes decide the guest's access.
    // Exec has no such route, so its replay is decided here.
    if (proof.approvedAskReplay && !await admitsManagedExecRoot(verified.binding)) {
        return refuseExternalActionExecutionRequest('credential_action_admission', proof, {
            ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied' });
    }
    const carriesControllerRole = verified.binding.managedAdmission !== undefined || verified.binding.managedAcquireDelegation === true
        || verified.binding.sessionPresetAcquisition?.admission?.delegated === true;
    if (proof.approvedAskReplay && verified.binding.admittedMachineRole === 'manage' && !carriesControllerRole
        && verified.binding.accountId !== verified.binding.custodianAccountId
        && await resolveEffectiveMachineRoleInTx(db, { actorAccountId: verified.binding.accountId,
            machineId: verified.binding.machineId }) !== 'manage') {
        return refuseExternalActionExecutionRequest('credential_action_admission', proof, {
            ok: false, errorCode: 'credential_scope_denied', error: 'credential_scope_denied' });
    }
    const { signedChildPurpose: _signedChildPurpose, ...publicVerified } = verified;
    const verification = readCurrentnessBody();
    return verification.success ? { ...publicVerified, currentnessResponse: {
        ...publicVerified.currentnessResponse,
        ...(verification.data.nativePurpose ? { nativePurpose: verification.data.nativePurpose } : {}),
    } } : publicVerified;
}
import { doesWorkspaceSyncCopyRetirementRootMatchV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncCommittedCopyV1';
import { doesSignedWorkspaceSyncCopyRequestMatchRoutingV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSignedCopyRequestV1';
import { isProjectWorkerCopyInspectActionIdV1 } from '@happier-dev/protocol/actions/specs/projectWorkersActionIdsV1';
import { isHandoffTargetNamedByOriginalRequestV1, isSignedWorkspaceSyncRequesterPhaseV1, isWorkspaceSyncSourceWriterCleanupPhaseV1, isWorkspaceSyncSourceWriterTargetMethodV1 } from '@happier-dev/protocol/socketRpc';
