import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListPageV1';
import { readDeploymentDefinitionSourceKindV1, readDeploymentTargetSourceCheckV1 } from '@happier-dev/protocol/deployments/resolvePublishTargetRecommendation';
import { DEPLOYMENT_RECEIPT_EVENT_REFS_V1 } from '@happier-dev/protocol/deployments/deploymentReceiptEventsV1';
import { createEnvironmentTelemetrySetForHost } from './telemetry/setForHost';
import { executeOwnServerDatabaseOperationForHost } from './targets/ownServer/databaseConnection';
import { ApiClient } from '@/api/api';
import { readDeploymentMachineForHost } from './readDeploymentMachineForHost';
import { isManagedDeploymentDataRoleBindingPatchV1 } from '@happier-dev/protocol/deployments/deploymentBindingPatchV1';
import { DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1, DEPLOYMENT_TELEMETRY_BINDINGS_CHILD_ROLE_V1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { createActionExecuteFailureError, readActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createOwnServerDataRoleBindingsForHost } from './targets/ownServer/dataRoleBindings';
import { createDomainDnsActionsForHost } from './targets/domainDnsActionsForHost';
import { isDeploymentDomainDnsActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { MachineContentKeyUnavailableError } from '@/api/machine/machineDataEncryptionKey';
import { projectDeploymentException, projectDeploymentFailure, refuseDeploymentArtifactRead, stripDurableDeploymentReceiptTextExcerpts } from './deploymentFailure';
import { settleDeploymentCleanup } from './settleDeploymentCleanup';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { PluginError } from '@happier-dev/plugin-sdk/errors';
import { readDeploymentDomainUrlFactsForHost, readExpectedDownDomainReferencesForHost, readTelemetryCollectorDomainForHost,
    readTelemetryCollectorPlacementForHost } from './targets/ownServer/domainRouteSelection';
import { resolvePrivateServiceExportAdmissionForHost } from './targets/ownServer/privateServiceReference';
import { resolveOwnServerDeploymentIdentityForHost } from './targets/ownServer/paths';
import { configuration } from '@/configuration';
import { decodeBase64 } from '@/api/encryption';
import type { TcpTunnelServiceExportBindingV1 } from '@happier-dev/protocol/machines/peer/mediation/directRouteGrantScopesV1';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { ACTION_INVOKE_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { isHomeAdmittedPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { hasResourceContentRoot } from '@/api/encryption/resourceDataKey';
import { isSharedRequesterActionV1 } from '@happier-dev/protocol/actions/actionApprovalPolicy';
import { projectDeploymentFailureRecoveryV1 } from '@happier-dev/protocol/deployments/deploymentFailureRecoveryV1';
import { isRecord } from '@happier-dev/protocol/common/records';
import { normalizeDeploymentTargetLinkOriginV1, readDeploymentTargetLinkSelectionConflictV1 } from '@happier-dev/protocol/deployments/targetLinkInput';
import { createDeploymentBackupActionForHost, createDeploymentBackupRecordedHealthForHost } from './actions/backups';
import { createDeploymentBackupConfigureForHost } from './actions/backupConfigureForHost';
import { prepareBackupAnotherMachineChildrenForHost } from './backups/anotherMachineForHost';
import { DeploymentBackupConfigureInputV1Schema } from '@happier-dev/protocol/deployments/deploymentBackupConfigureV1';
import { DEPLOYMENT_BACKUP_BINDINGS_CHILD_ROLE_V1, DEPLOYMENT_WORKER_BUILDS_SETTINGS_CHILD_ROLE_V1 } from '@happier-dev/protocol/actions/specs/deploymentPreparationScope';
import { DeploymentWorkerBuildsOptionsV1Schema } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { createProjectReadinessActionForHost, projectReadinessEnvironmentFactForHost } from './actions/projectReadiness';
import { readScmHostingProjectReadinessForHost } from '@/scm/hostingProviders/projectReadinessForHost';
import { createHealthCheckSourceInstanceIdV1 } from '@happier-dev/protocol/deployments/healthCheckSubjectV1';
import { readSavedHealthCheckSourcesForHost } from './healthChecks/readSavedHealthCheckSource';
import { readHealthCheckReadiness, readSavedEnvironmentHealthCheckObservation, resolveHealthAlertReadiness } from './healthChecks/readiness';
import { HEALTH_RESULTS_ACTION_REF, healthResultCheckpointKey, healthResultProjectionPageSchema } from '@happier-dev/plugins-machine-services/health-results';
import type { CurrentDomainEdgeObservation } from './healthChecks/currentDomainEdgeObservation';
import { readDeploymentHealthCurrentPlacementFailure } from './healthChecks/currentHealthPlacement';
import { createCliNotificationCatalogForHost } from '@/session/actions/cliActionDeps/notifications';
import { createHostPluginNotificationChannels, readSavedHealthAlertDestinationAvailabilityForHost } from '@/notifications/activity/pluginNotificationChannels';
import { createPlatformFailureEnrollmentForHost } from './platformFailureEnrollment';
import { createPreviewEnrollmentForHost } from './previewEnrollment';
import { deploymentAuthorizationFailure, refuseDeploymentAuthorization } from './deploymentAuthorizationFailure';
import { logger } from '@/ui/logger';
import { closeRemovedEnvironmentNoticesForHost } from './deploymentServiceHealthNotices';
import { mapWithConcurrency } from '@/utils/async/mapWithConcurrency';
import axios from '@/api/client/credentialAxios';
import { readHttpStatus } from '@/api/client/httpStatusError';
import { projectUnsignedHomeAuthorizationHttpFailure } from '@/api/client/homeAuthorizationHttpFailure';
import { deploymentPreparationOperationForActionV1 } from '@happier-dev/protocol/deployments/deploymentPreparationAdmissionV1';
import { createDeploymentPreparationContentArtifactIdV1, createDeploymentRolloutRecoveryPublicationV1 } from '@happier-dev/protocol/deployments/deploymentCandidatePublicationV1';
import { z } from 'zod/mini';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import type { MachineVitalsSampleV1 } from '@happier-dev/protocol/machines/vitals/machineVitalsSampleV1';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { DeploymentActionInputSchemasV1, DeploymentActionOutputSchemasV1, DeploymentEnvironmentGetResultV1Schema, DeploymentReceiptGetResultV1Schema, DeploymentReceiptListResultV1Schema, DeploymentReceiptResultV1Schema, DeploymentTransitionInputV1Schema, computeDeploymentTransitionRequestDigestV1, DeploymentEnvironmentCreateResultV1Schema, DeploymentEnvironmentCreatePreviewV1Schema, DeploymentTargetLinksListResultV1Schema, DeploymentDomainMutationResultV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { hasDeploymentReceiptContentV1 } from '@happier-dev/protocol/deployments/deploymentHeadersV1';
import type { DeploymentNativeCleanupWarningV1 } from '@happier-dev/protocol/deployments/deploymentReceiptResultV1';
import { signMachineInstallationProof } from '@happier-dev/protocol/machines/identity/installationIdentity';
import { DeploymentDeployInputV1Schema } from '@happier-dev/protocol/deployments/deploymentDeployIntentV1';
import { DeploymentTeardownInputV1Schema, DeploymentTeardownPreparedInputV1Schema } from '@happier-dev/protocol/deployments/deploymentTeardownRequestV1';
import { DeploymentEnvironmentCreateInputV1Schema } from '@happier-dev/protocol/deployments/deploymentEnvironmentCreateV1';
import { DeploymentEnvironmentCreateIntentInputV1Schema, DeploymentTemplateInstantiateInputV1Schema } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { DeploymentChildRpcV1Schema } from '@happier-dev/protocol/deployments/deploymentChildRpcV1';
import { isDeploymentDomainChildActionIdV1, deploymentOperationForRootActionV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import type { ActionExecutorContext, ActionExecutorDeps, DeploymentDomainHeaderV1, DeploymentTargetLinkHeaderV1, DeploymentDeployInputV1, DeploymentEnvironmentCreateIntentInputV1, DeploymentTransitionInputV1, DeploymentTeardownInputV1, DeploymentChildRpcV1 } from '@happier-dev/protocol';
import { isActionExecuteFailure, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { DeploymentEnvironmentCreationReviewV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { type HostReviewedChildrenPlanV1, readHostAdmittedReviewedChildV1, readHostAdmittedReviewedParentV1, readHostAdmittedReviewedRootV1, readHostReviewedChildOperationV1, retainHostReviewedChildAdmissionV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { admitForkPreviewDeploymentForHost, prepareForkPreviewCreateForHost, readForkPreviewSourceEnrollmentForHost,
    type ForkCurrentPullRequestReader } from './forkPreviewCreateForHost';
import { readCurrentGithubPreviewSourceForHost } from '@/plugins/runtime/automations/readCurrentGithubPreviewSource';
import { readPreviewDomainForHost, preparePreviewDomainFactForHost } from './previewDomainForHost';
import { createDeploymentCandidatePublicationV1, createDeploymentDomainContentArtifactIdV1, createDeploymentEnvironmentContentArtifactIdV1,
    isDeploymentDomainNativeAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { readDeploymentTargetLinkForHost, type TargetLinkEnvironment } from './readTargetLinkForHost';
import { readDeploymentReceiptArtifactV1,
    DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1,
    DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1,
} from '@happier-dev/deployment-protocol';
import { hasNativeDeploymentCommitStartedV1, readDeploymentReceiptActionFactsV1, type DeploymentEnvironmentDetailV1, type DeploymentReceiptDetailV1, type DeploymentContentV1, type DeploymentMachineResultV1, type DeploymentReceiptHeaderV1, type DeploymentSourceIntentV1, DeploymentContentV1Schema, DeploymentEnvironmentContentV1Schema, DeploymentDataTeardownContentV1Schema, DeploymentOwnServerContentV1Schema, DeploymentPlatformContentV1Schema, DeploymentProviderTeardownContentV1Schema, OwnServerDeploymentInputBasisV1Schema, getDeploymentTargetLinkCustodyLineageV1, getDeploymentTargetLinkLineageV1 } from '@happier-dev/deployments/contracts/v1';
import { createDeploymentReceiptArtifactHeaderV1, resolveStatelessDeploymentMoveSourceV1 } from '@happier-dev/deployments';
import { admitDeploymentSourceIntent } from './deploymentSourceAdmission';
import { findExistingNativeComposeTargetLinkV1, isCurrentManagedDataLinkV1, isManagedPostgresqlDataLinkV1,
    readCreatedPlatformResourceName, selectDeploymentRuntimeTargetLinkV1 } from '@happier-dev/deployments';
import { readDeploymentBackupManagedTargetLinkIdV1 } from '@happier-dev/protocol/deployments/deploymentBackupActionsV1';
import { DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { createDeploymentMemberVersionProjectionV1, deploymentDomainProbeVantageV1,
    projectDeploymentDomainHealthFactsV1 } from '@happier-dev/deployments';
import { normalizeStrictJsonValue, sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode, RPC_ERROR_CODES, RpcError } from '@happier-dev/protocol/rpcErrors';
import { readRpcRequestDisposition } from '@happier-dev/sync-client/rpc/rpcDisposition';
import type { HostActionOperationRuntime } from '@/daemon/actionOperations/createHostActionOperationRuntime';
import { buildDeploymentChildMachineReadProof, callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { createExternalActionAuthorizedRequestHeaders, createExternalActionMachineRpcExecution,
    ExternalActionInstalledMachineUnavailableSchema, isReviewedDeploymentChild,
    readExternalActionInstalledMachineResult } from '@/api/externalActionExecutionAuthorization';
import { retainLocalDeploymentChildContext } from '@/api/deploymentChildExecutionAuthorization';
import { readHostAdmittedReviewedChildHttpProofV1 } from '@happier-dev/protocol/actions/executor/deploymentRoleChild';
import { readRetainedVerifiedExternalActionRequester } from '@/daemon/agentIsolation/verifiedExternalActionRequester';
import { projectDeploymentChildRoutingV1 } from '@happier-dev/protocol/deployments/deploymentChildRoutingV1';
import { readRequesterAccountActionContext, readRequesterAccountActionTransportContext, rebindRequesterAccountActionContext, requesterAccountEncryptionMode } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { captureRequesterCurrentnessRefusal } from '@/daemon/sessionEncryption/requesterCurrentness';
import { ArtifactEncryptionMaterialUnavailableError, createAccountArtifactStore, createCredentialedAccountArtifactStore, type ArtifactRequestAuthorizationHeaders } from '@/api/artifacts/accountArtifactStore';
import { isDeploymentTelemetryCompareAdmissionV1 } from '@happier-dev/protocol/deployments/deploymentReadAdmissionV1';
import { normalizeServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { readInstallationIdentityIfExistsSync } from '@/daemon/identity/store';
import type { StoredCredentials } from '@/persistence';
import { createCliDeploymentActionDeps } from './createCliDeploymentActionDeps';
import { DEPLOYMENT_PREVIEW_ARTIFACT_READ_HEADER_V1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { isDeploymentNativeReadActionIdV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { createOwnServerDeploymentReads } from './targets/ownServer/ownServerDeploymentReads';
import { createPrivateServicePublicationSettlementForHost } from './targets/ownServer/privateServicePublicationHost';
import { tryAcquireAuthoritativePluginRuntimeRegistryLease } from '@/plugins/runtime/reload/runtimeLease';
import { createDataTeardownForHost } from './actions/dataTeardown';
import { createDeploymentRestoreActionForHost } from './actions/restore';
import { createDeploymentTeardownExecutor, resumeDeploymentTeardownReceiptForHost, type DeploymentTeardownBoundary } from './actions/teardown';
import { createOwnServerTeardownForHost } from './targets/ownServer/teardown';
import { readDeploymentUniformTargetLinkRevisionV1 } from './deploymentUniformProof';
import { createPrepareEnvironmentContentForHost } from './prepareEnvironmentContentForHost';
import { admitPromotionArtifactForTarget, readStoredPromotionCandidateForHost, createStoredPromotionReceiptContentForHost, usesCapturedPromotionImages, usesCapturedPromotionSource } from './storedPromotionCandidate';
import { preparePromotionForHost } from './preparePromotionForHost';
import { projectDeploymentReviewRevisionV1, type DeploymentPromotionReviewV1Schema } from '@happier-dev/protocol/deployments/deploymentReviewV1';
import { previewDeploymentFolderOnHost } from './readDeploymentSourceIntentForHost';
import { isDeploymentPromoteActionIdV1, isDeploymentMembershipActionIdV1,
    DEPLOYMENT_TEARDOWN_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_DELETE_ACTION_ID_V1, DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1,
    DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1, DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1,
    DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1,
    DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, DEPLOYMENT_ROLLBACK_ACTION_ID_V1, DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1,
    DEPLOYMENT_DEPLOY_ACTION_ID_V1, DEPLOYMENT_TARGET_LINK_ACTION_ID_V1, isDeploymentRolloutActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { admitStoredComposeDefinition, readStoredComposeMoveStorageFailure } from '@/workspaces/projectSetup/nativeComposeSource';
import { createPrepareDeploymentBindingsForHost } from './secrets/prepareDeploymentBindingsForHost';
import type { SavedSecretOperationContextV1 } from '@/settings/secrets/savedSecretOperationContext';
import { createOwnServerDeploymentTargetForHost, type OwnServerDeploymentRuntime,
    type OwnServerDeploymentTransition, type OwnServerDeploymentTargetHostInput,
    type OwnServerDeploymentReview, type OwnServerDeploymentReviewRequest } from './targets/ownServer/ownServerDeploymentTarget';
import { createManagedPostgresBackupPortForHost } from './targets/managedPostgresBackup';
import { DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE, prepareOwnServerDeploymentCandidate } from './targets/ownServer/prepareCandidate';
import { admitOwnServerDeploymentTargetLink, requireOwnServerDeploymentBuildMachine } from './targets/ownServer/ownServerTargetAdmission';
import { normalizeNativeComposePlatform } from '@/daemon/local/services/launch/nativeComposeImageIdentity';
import { assertReviewedDeploymentSource } from './reviewedSource';
import { createEnvironmentSecretAnchorForHost, deploymentSecretMarkForEnvironment } from './secrets/environmentSecretAnchor';
import { createDaemonDeploymentChildExecutor, readDeploymentChildResult as readChildResult } from './deploymentChild';
import { projectDeploymentTransitionOutcomeUnknownForHost, projectDeploymentTransitionResultForHost } from './deploymentTransitionResult';
import { createDeploymentTemplateInstantiationForHost } from './templates/instantiate';
import { createDeploymentMoveToRepositoryForHost } from './moveToRepository';
import { createAdmittedCheckoutRepositoryFiles } from './admittedCheckoutRepositoryFiles';
import { readProjectAccountRows, createProjectAccountSnapshotMutation } from '@/workspaces/projectAccountRows';
import { materializeWorkspaceRefForMachineRoot } from '@/workspaces/workspaceRefsV1';
import type { CliAdmittedProjectRowsReader } from '@/session/actions/cliActionDeps/projectAdmission';
import type { RepositoryFilesPullRequestHost } from '@/scm/actions/repositoryFilesPullRequest';
import { deploymentMoveToRepositoryReviewedChildrenV1, type DeploymentNativePreviewLinkResultV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentTargetFindPreviewResultV1Schema } from '@happier-dev/protocol/plugins/contributions/deploymentTargetRolesV1';
import { normalizeScmHostingRepositoryIdentity, sameScmHostingRepositoryIdentity } from '@happier-dev/protocol/scm/hostingRepositoryIdentity';
import { executePreviewTemplateCreationForHost, type PreviewTemplateCreationPlanForHost } from './templates/previewCreate';
import type { HostReviewedChildInvocationV1, HostReviewedChildrenPreparationV1 } from '@happier-dev/protocol/actions/executor/types';
import { readDeploymentTemplateDeployIntentV1 } from '@happier-dev/protocol/deployments/deploymentTemplateInstantiationV1';
import { createEnvironmentDatabaseReaderAdmission, explainEnvironmentLockedForAnotherPerson, openEnvironmentArtifactWithCustodianFallback } from './openEnvironmentArtifactForHost';
import { executeOpenedDeploymentEnvironmentGetForHost, readDeploymentEnvironmentContentForHost, readDeploymentEnvironmentForHost, requireOpenedDeploymentEnvironmentForHost, type OpenedDeploymentEnvironmentDetailV1 } from './readEnvironmentForHost';
import {
    readDeploymentEnvironmentListPreviewHeadsForHost,
    readDeploymentPreviewHeadForHost,
    readDeploymentPreviewStatusForHost,
} from './readPreviewStatusForHost';
import { createPlatformVariablesForHost } from './targets/platformVariablesForHost';
import { readDeploymentObservationForHost } from './readObservationForHost';
import { openDeploymentReceiptForHost, readDeploymentReceiptForHost, readDeploymentReceiptHistoryHeadersForHost,
    openSettledDeploymentReceiptPageForHost, readRunningDeploymentForHost,
    readOwnServerDeploymentReceiptHistoryForHost, readUnsettledOwnServerDeploymentReceiptHistoryForHost,
    type DeploymentLiveReferencesForHost } from './readReceiptForHost';
import { readDeploymentCreationDefaultInputsForHost, prepareDeploymentCreationDefaultsForHost, prepareDeploymentEnvironmentDefaultsForHost,
    readDeploymentDefaultsAccountSnapshot, type DeploymentCreationDefaultRequestForHost } from './readCreationDefaultsForHost';
import { HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1 } from '@happier-dev/protocol/deployments/healthCheckV1';
import { prepareNativeDomainHealthEnrollment } from './healthChecks/domainHealthEnrollment';
import { createEnvironmentCreatePlannerForHost, resolveEnvironmentCreateCopyForHost,
    resolveEnvironmentCreatePreviewForHost } from './prepareEnvironmentCreateForHost';
import { COPY_ENVIRONMENT_BINDINGS_ROLE, createEnvironmentWithCopyForHost } from './copyEnvironmentForHost';
import { copyEnvironmentDataProvisionRole, copyEnvironmentDataLinkRole } from './copyEnvironmentDataForHost';
import { readDeploymentTargetV1 } from './targets/deploymentTargetCatalog';
import { readResolvedActionContribution } from '@/plugins/projection/registry/actions';
import { parseQualifiedPluginActionId } from '@happier-dev/protocol/plugins/actions/qualifiedActionId';
import { prepareServiceAdoptionForHost } from './serviceAdoptionForHost';
import { resolveAccountSettingsScopeKey } from '@/settings/accountSettings/accountSettingsScopeKey';
import { cancelPendingDeploymentForHost, preparePendingDeploymentForHost, waitForPendingDeploymentForHost, validatePendingDeploymentInputForHost,
    waitForPlatformDeploymentReceiptForHost,
    combinePlatformObservationSignals,
    readRetainedPlatformDeploymentObservationForHost, retainPlatformDeploymentObservationForHost,
} from './pendingDeploy';
import { readPendingDeploymentRecoveryOperation, readCompactPendingDeploymentRecovery } from './pendingDeploymentRecovery';
import { createDeploymentArtifactForHost } from './createArtifactForHost';
import { readArtifactProjectSourceV1 } from '@happier-dev/protocol/artifacts/artifactProjectSourceV1';
import { newProjectSourceIdV1 } from '@happier-dev/protocol/projects/sources/projectSourceIdentityV1';
import { prepareRollbackForHost } from './prepareRollbackForHost';
import { settleInterruptedDeploymentReceiptForHost } from './receiptRecovery';
import type { PluginRuntimeRegistryLease } from '@/plugins/runtime/reload/controller';
import { createContributedDeploymentTargetForHost, deploymentTeardownDetachPreview } from './targets/contributedDeploymentTargetForHost';
import { createCliProjectSourceActionDeps } from '@/session/actions/projectSourceActionDeps';
import { findExistingTargetLinkForHost, prepareTargetLinkForHost, TargetLinkPreparationError } from './prepareTargetLinkForHost';
import { prepareRuntimeTargetCreateForHost, resolveRuntimeTargetCreateInputForHost, createRuntimeTargetForHost, RuntimeTargetCreationCheckpointError } from './runtimeTargetCreateForHost';
import { DeploymentTargetLinkProvisionedResultV1Schema, type DeploymentTargetLinkProviderIntentInputV1, type DeploymentTargetLinkCreateIntentInputV1 } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { DeploymentInvalidV1Schema } from '@happier-dev/protocol/deployments/deploymentActionsV1';
import { createOwnServerDomainActions, createOwnServerDomainContentWriter,
    prepareOwnServerDomainReviewedChildren, prepareOwnServerTeardownDomainReviewedChildren,
    prepareOwnServerMembershipDomainReviewedChildren } from './targets/ownServer/ownServerDomainActions';
import { createOwnServerDomainNative, createOwnServerStartFirstRoutesForHost } from './targets/ownServer/ownServerDomainNative';
import { createContributedDomainActionsForHost, createDeploymentProviderDomainSettlementForHost } from './targets/contributedDomainActionsForHost';
import { resolveDeploymentDefinitionRoleForHost, admitUseDeploymentDefinition, assertDeploymentHttpAuthorityForHost,
    assertDeploymentContentAuthorityForHost, isAdmittedTelemetryFunnelUpdate } from './deploymentDefinitionAdmission';
import { createDeploymentRestartActionForHost } from './actions/restart';
import { createDeploymentDataSizeActionForHost } from './actions/dataSize';
import { isDeploymentDataSizeActionIdV1 } from '@happier-dev/protocol/deployments/deploymentActionIdsV1';
import { admitPreviewEnvironmentForHost, isPreviewOfPreparedPullRequestForHost, prepareProposedPreviewForkEligibilityForHost,
    refusePreviewForkEligibilityForHost } from './previewAdmissionForHost';

type AdmittedTemplateSource = Readonly<{ id: string; revision: number }>;
export type DaemonDeploymentPreparationRequest = Parameters<NonNullable<ActionExecutorDeps['prepareDeploymentAction']>>[0] & Readonly<{
    /** Same-process Source facts captured by template admission; never Action/RPC input. */
    admittedTemplateSource?: AdmittedTemplateSource;
}>;
export type DaemonDeploymentPreparationResult = Awaited<ReturnType<NonNullable<ActionExecutorDeps['prepareDeploymentAction']>>>;
export type DaemonDeploymentCandidateRequest = Readonly<{
    environmentId: string; targetLinkId?: string; context: ActionExecutorContext;
    sourceIntent?: DeploymentSourceIntentV1; sha?: string; sourceMethod?: 'gitIntegration' | 'upload';
    services?: string[];
    requestKey?: string; whenBusy?: 'refuse' | 'supersede';
    onFailure?: DeploymentDeployInputV1['onFailure'];
    admittedTemplateSource?: AdmittedTemplateSource;
}>;
export type DaemonDeploymentCandidateResult = Readonly<{ ok: true; input: DeploymentDeployInputV1; content: DeploymentContentV1 }> | ActionExecuteFailure;
function refuse(reason: string | ActionExecuteFailure): never {
    const code = typeof reason === 'string' ? reason : reason.errorCode;
    throw Object.assign(new RpcError(code, code), { code, ...(typeof reason === 'string' ? {} : { cause: reason }) });
}
// Home owns completeness and grant coverage; native preparation only consumes that typed fact.
function requireDeploymentSecretScope(environment: DeploymentEnvironmentDetailV1): void {
    const scope = environment.secretScope;
    if (!scope) refuse('secret_scope_requirements_unavailable');
    if (scope.status !== 'ready') refuse(scope.reason);
}
const machineUnavailable = (details: z.infer<typeof ExternalActionInstalledMachineUnavailableSchema>): ActionExecuteFailure => ({
    ok: false, errorCode: 'machine_unavailable', details,
    error: `machine_unavailable (Machine ${details.machineId}: ${details.reason}, HTTP ${details.status})`,
});
const readMachineUnavailable = (error: unknown): ActionExecuteFailure | null => {
    const candidate = error instanceof Error ? error.cause : error;
    if (!candidate || typeof candidate !== 'object' || !('errorCode' in candidate)
        || candidate.errorCode !== 'machine_unavailable' || !('details' in candidate)) return null;
    const details = ExternalActionInstalledMachineUnavailableSchema.safeParse(candidate.details);
    return details.success ? machineUnavailable(details.data) : null;
};
const failure = (errorCode: string, error?: unknown): ActionExecuteFailure =>
    (errorCode === 'machine_unavailable' ? readMachineUnavailable(error) : null)
        ?? projectDeploymentFailure(errorCode, error);
const errorCode = (error: unknown) => {
    // The person's next step is the computer's key, so its own reason stays.
    if (error instanceof MachineContentKeyUnavailableError) return error.code;
    const { errorCode: code } = normalizeActionExecutorThrownError(error);
    const details = error instanceof Error && 'details' in error ? error.details : undefined;
    // Project only the native owner's closed reason. Native stderr, messages
    // and arbitrary PluginError details never enter the public Action result.
    if (code === 'service_admission_unavailable' && details !== null && typeof details === 'object'
        && 'reason' in details && details.reason === 'native_runtime_form_unsupported'
        && 'form' in details && details.form === 'native_config') return 'native_runtime_configuration_failed';
    return code;
};

import { createDaemonDeploymentNativeSnapshot, type ExecuteManagedNativeSnapshot } from './daemonDeploymentNativeSnapshot';
import { openManagedMachineRead } from '@/machines/managed/readManagedMachine';

/** Installed controller storage composition; the target remains the sole native executor. */
export function createDaemonDeploymentActionDeps(host: Readonly<{
    credentials: StoredCredentials;
    /** Native installation authentication remains distinct from requester content custody. */
    installedCredentials?: StoredCredentials;
    executeManagedSnapshot?: ExecuteManagedNativeSnapshot;
    /** Exact requester-owned content custody; transport remains signed by the root. */
    accountArtifacts?: ReturnType<typeof createCredentialedAccountArtifactStore>;
    serverId: string;
    serverHttpBaseUrl: string;
    machineId: string;
    resolveRequesterIdentity: import('./readDeploymentSourceIntentForHost').DeploymentSourceRequesterIdentityResolver;
    readMachineVitals?: () => MachineVitalsSampleV1 | null;
    /** Existing daemon ApiClient machine reader for own-Account telemetry placement (avoids ephemeral ApiClient.create). */
    readMachine?: (machineId: string, options?: Readonly<{ signal?: AbortSignal }>) => Promise<import('@/api/types').Machine | null>;
    ensureServiceObservations?: import('@/plugins/runtime/invocation/services/environmentServiceRecovery').EnsureEnvironmentServices;
    savedSecretOperationContext?: SavedSecretOperationContextV1;
    runtime: OwnServerDeploymentRuntime;
    captureNativeSetup?: () => import('./targets/ownServer/ownServerDomainNative').DomainNativeSetupForHost;
    acquirePluginRuntimeRegistryLease?(): Promise<PluginRuntimeRegistryLease>;
    listActionFormConnectedAccountOptions?: import('@/daemon/connectedServices/purposeBindings/createDaemonConnectedAccountPurposeBindingRuntime').DaemonConnectedAccountPurposeBindingRuntime['listActionFormConnectedAccountOptions'];
    executeSourceReadAction?: import('@/scm/hostingProviders/resolveRefForHost').ExecuteScmSourceReadAction;
    /** The Machine's SCM backends for reviewed checkout work; absent uses the installed runtime. */
    scmRegistry?: import('@/scm/registry').ScmBackendRegistry;
    resolveRepositoryRemovalRuntime?: import('./admittedCheckoutRepositoryFiles').ResolveRepositoryCheckoutRemovalRuntime;
    teardownBoundary?: DeploymentTeardownBoundary;
    /** Re-enters the incumbent executor's policy/review path, not another operation runner. */
    executePreparedPendingDeploy?(input: DeploymentDeployInputV1, context: ActionExecutorContext):
        Promise<import('@happier-dev/protocol/actions').ActionExecuteResult>;
    /** Existing installed operation owner; absence leaves ordinary cold preparation. */
    preparePendingDeploymentObservation?: HostActionOperationRuntime['preparePendingDeploymentObservation'];
    readOperation?(operationId: string, context: ActionExecutorContext): Promise<import('@happier-dev/protocol/actions').ActionOperationSnapshotV1 | null>;
    readBackupOperations?: Parameters<typeof createDeploymentBackupActionForHost>[0]['readBackupOperations'];
    readActiveBackupAutomationIds?(environment: Awaited<ReturnType<typeof readDeploymentEnvironmentForHost>>,
        context: ActionExecutorContext): Promise<readonly string[]>;
    acquireUpload?: Parameters<typeof createDeploymentRestoreActionForHost>[0]['acquireUpload'];
    runActionOperation?: ActionExecutorDeps['runActionOperation'];
}>) {
    const artifacts = host.accountArtifacts ?? createCredentialedAccountArtifactStore(host.credentials);
    const definitionRole = (context: ActionExecutorContext) => resolveDeploymentDefinitionRoleForHost(context, host);
    const copyEnvironmentChildren = (plan: NonNullable<import('@happier-dev/protocol').DeploymentEnvironmentCreateInputV1['copyPlan']>):
        HostReviewedChildrenPreparationV1['children'] => [
        ...(plan.bindings.length ? [{ action: 'deployments.bindings.set' as const, role: COPY_ENVIRONMENT_BINDINGS_ROLE }] : []),
        ...(plan.data ?? []).flatMap(row => [
            { action: row.provision.action, role: copyEnvironmentDataProvisionRole(row.targetLinkId) },
            { action: 'deployments.targets.link' as const, role: copyEnvironmentDataLinkRole(row.targetLinkId) },
        ]),
    ];
    const requireDefinitionManage = async (context: ActionExecutorContext, code = 'action_forbidden') => {
        if (await definitionRole(context) !== 'manage') return refuse(code);
    };
    const atHome = <T>(run: () => T) => runWithServerHttpBaseUrl(host.serverHttpBaseUrl, run);
    const assertHttpAuthority = assertDeploymentHttpAuthorityForHost;
    const assertCurrent = assertDeploymentContentAuthorityForHost;
    const headers = async (context: ActionExecutorContext, actionId: string,
        request: Readonly<{ method: string; path: string; body?: unknown }>) => {
        await assertHttpAuthority(context);
        const projection = context.externalActionExecutionAuthorization?.requesterHttpProjection;
        if (projection) {
            // A retained child spends its admitted root, not a new sub-read
            // Action. The projection and Home still admit the exact purpose.
            const child = readRequesterAccountActionContext(context.externalActionExecutionAuthorization)?.deploymentChild;
            // Create preparation spends its root; a reviewed Create keeps its
            // Action identity so the signer retains the child's role and digest.
            const root = context.externalActionExecutionAuthorization?.binding.actionId;
            const effectActionId = child?.actionId ?? (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 && root
                && readHostAdmittedReviewedChildV1(context)?.actionId !== actionId
                && deploymentPreparationOperationForActionV1(root) === 'create' ? root : actionId);
            const signed = await captureRequesterCurrentnessRefusal(() => projection.createRequestHeaders({
                ...request, effectActionId,
                ...(context.signal ? { signal: context.signal } : {}) }));
            if (!signed.value) return refuseDeploymentAuthorization(signed.branch
                ? `home_request_headers_refused:${signed.branch}` : 'home_request_headers_refused');
            const mode = context.externalActionExecutionAuthorization?.requesterAccountProjection?.accountEncryptionMode
                ?? projection.accountEncryptionMode
                ?? context.externalActionExecutionAuthorization?.binding.accountEncryptionMode;
            return { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                ...(mode === undefined ? {} : { [requesterAccountEncryptionMode]: mode }),
                ...signed.value };
        }
        return { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), Authorization: `Bearer ${host.credentials.token}` };
    };
    const artifactAuthorization = (context: ActionExecutorContext, effectActionId?: string): ArtifactRequestAuthorizationHeaders => request => headers(context,
            effectActionId ?? context.externalActionExecutionAuthorization?.binding.actionId ?? 'deployments.deploy', request);
    const isTemplateDeploymentRoot = (context: ActionExecutorContext) => {
        const binding = context.externalActionExecutionAuthorization?.binding;
        return binding?.actionId === 'deployments.templates.instantiate'
            || binding?.actionId === 'deployments.environments.create'
                && deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission) === 'deploy';
    };
    const candidateArtifactAuthorization = (context: ActionExecutorContext): ArtifactRequestAuthorizationHeaders => request => headers(context,
        readHostAdmittedReviewedChildV1(context)?.role === DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1
            ? DEPLOYMENT_ROLLBACK_ACTION_ID_V1 : isTemplateDeploymentRoot(context)
            ? 'deployments.deploy' : context.externalActionExecutionAuthorization?.binding.actionId ?? 'deployments.deploy', request);
    const readProjectRepository = async (projectSourceId: string, context: ActionExecutorContext) => {
        const read = await publicationSources.projectSourcesRead!({ serverId: host.serverId, sourceId: projectSourceId }, context);
        return read.ok ? read.source.repository : undefined;
    };
    const publicationSources = createCliProjectSourceActionDeps({ serverHttpBaseUrl: host.serverHttpBaseUrl,
        admitAccount: async (serverId, context) => { await assertHttpAuthority(context); return serverId === host.serverId ? null : failure('server_scope_mismatch'); },
        resolveRequestHeaders: headers });
    const candidateIdentity = async (environmentId: string, context: ActionExecutorContext, kind: 'receipt' | 'environment' = 'receipt',
        environment?: DeploymentEnvironmentDetailV1['environment'], admittedTemplateSource?: AdmittedTemplateSource) => {
        const binding = context.externalActionExecutionAuthorization?.binding;
        if (!binding) return {};
        const operation = deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission);
        if (operation === undefined) return {};
        let scope = readHostAdmittedReviewedChildV1(context)?.role === DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1
            ? createDeploymentRolloutRecoveryPublicationV1(binding, environmentId) : binding.deploymentCandidatePublication;
        if (isTemplateDeploymentRoot(context)) {
            const current = environment ?? (await readEnvironmentMetadata({ environmentId, context })).environment;
            // The finite template invocation retains the Source fact its admission read.
            // Other candidate callers still acquire their own Source admission here.
            const source = admittedTemplateSource ?? await (async () => {
                const read = await publicationSources.projectSourcesRead!({ serverId: host.serverId, sourceId: current.projectSourceId }, context);
                if (!read.ok) return refuse('errorCode' in read ? read : read.error);
                return { id: read.source.id, revision: read.source.revision };
            })();
            scope = createDeploymentCandidatePublicationV1({ accountId: binding.accountId,
                serverIdentityId: binding.serverIdentityId, actionId: binding.actionId, requestId: binding.requestId,
                requestEnvelopeDigest: binding.requestEnvelopeDigest, environmentId,
                source });
        }
        if (!scope || scope.environmentId !== environmentId) return refuse('action_forbidden');
        const artifactId = kind === 'receipt' ? scope.contentArtifactId : scope.environmentContentArtifactId;
        if (!artifactId) return refuse('action_forbidden');
        return { artifactId };
    };
    type ReadAdmission = Parameters<typeof openEnvironmentArtifactWithCustodianFallback>[0]['admitOpened'];
    const open = async (id: string | null, context: ActionExecutorContext,
        authorizationHeaders: ArtifactRequestAuthorizationHeaders = artifactAuthorization(context), expectedOwner?: ArtifactOwnerV1,
        admitOpened?: ReadAdmission) => {
        await assertCurrent(context);
        if (id === null) return null;
        const artifact = await atHome(() => artifacts.read(id, { signal: context.signal, prepareRecipients: false,
            includeSharedAudience: false, authorizationHeaders, admitOpened, ...(expectedOwner ? { expectedOwner } : {}),
            allowHostedDeploymentRead: context.authority !== 'account_automation' })).catch((error: unknown) => {
            throw explainEnvironmentLockedForAnotherPerson(error, context, host.installedCredentials);
        });
        return artifact?.encryptionMode === 'e2ee' && !hasResourceContentRoot(host.credentials.encryption)
            ? { ...artifact, finishDeviceUpdate: true as const }
            : artifact;
    };
    const pendingDeploymentContent = (context: ActionExecutorContext) => ({
        // The Environment resource carries the sealed pending intent. Its
        // receipt candidate belongs to the reviewed Deploy effect.
        readResource: (artifactId: string) => atHome(() => artifacts.readForUpdate(artifactId, { signal: context.signal,
            prepareRecipients: false, includeSharedAudience: false, authorizationHeaders: artifactAuthorization(context) })),
        open: (artifactId: string) => open(artifactId, context, candidateArtifactAuthorization(context)),
        assertCurrent: () => assertCurrent(context),
    });
    // Signed deployment purposes admit exact Artifact GETs. The installed Account
    // can use the same Account Artifact owner for selected reads in one request.
    const openMany = async (ids: readonly string[], context: ActionExecutorContext) => {
        await assertCurrent(context);
        return atHome(() => artifacts.readArtifactContents(ids, { signal: context.signal,
            authorizationHeaders: artifactAuthorization(context),
            allowHostedDeploymentRead: context.authority !== 'account_automation' }));
    };
    const openReceipt = async (deployment: DeploymentReceiptHeaderV1, context: ActionExecutorContext): Promise<DeploymentReceiptDetailV1> => {
        return openDeploymentReceiptForHost(deployment, context, { open, assertCurrent });
    };
    const readEnvironmentMetadata = async ({ environmentId, linkCoordinatesForPlugin, context }: Readonly<{
        environmentId: string;
        linkCoordinatesForPlugin?: string;
        context: ActionExecutorContext;
    }>) => {
        const loaded = await storage('deployments.environments.get', {
            serverId: host.serverId,
            environmentId,
            ...(linkCoordinatesForPlugin === undefined ? {} : { linkCoordinatesForPlugin }),
        }, context);
        if ('ok' in loaded && !loaded.ok && 'errorCode' in loaded) return refuse(loaded);
        const detail = DeploymentEnvironmentGetResultV1Schema.parse(loaded);
        if (!detail.ok) return refuse({ ok: false, errorCode: detail.error, error: detail.error, details: detail });
        return detail;
    };
    const sizeAdmissions = new WeakMap<ActionExecutorContext, ReturnType<typeof createEnvironmentDatabaseReaderAdmission>>();
    const custodian = { credentials: host.installedCredentials ?? host.credentials, serverIdentityId: host.serverId };
    const sizeAdmission = (context: ActionExecutorContext) => {
        const binding = context.externalActionExecutionAuthorization?.binding;
        if (!binding || !isDeploymentDataSizeActionIdV1(binding.actionId)) return undefined;
        if (!sizeAdmissions.has(context)) sizeAdmissions.set(context, createEnvironmentDatabaseReaderAdmission({
            credentials: custodian.credentials, serverHttpBaseUrl: host.serverHttpBaseUrl, context,
        }));
        return sizeAdmissions.get(context);
    };
    const openDatabaseContent = (artifactId: string | null, context: ActionExecutorContext, admitOpened?: ReadAdmission) =>
        artifactId === null ? Promise.resolve(null) : openEnvironmentArtifactWithCustodianFallback({
            artifactId, serverId: host.serverId, serverHttpBaseUrl: host.serverHttpBaseUrl, context, admitOpened, custodian,
            openAsRequester: () => open(artifactId, context, undefined, undefined,
                readAccountIdFromToken(host.credentials.token) === context.externalActionExecutionAuthorization?.binding.custodianAccountId
                    ? admitOpened : undefined),
            assertRequesterCurrent: () => assertCurrent(context),
            onAuthorityChanged: () => refuse('authorityChanged'),
        }).then(opened => opened.document);
    const readRetainedBackupOperations: typeof host.readBackupOperations = host.readBackupOperations
        && (async (target, context) => {
            const read = host.readBackupOperations!;
            const detail = await readEnvironmentMetadata({ environmentId: target.environmentId, context });
            const selected = detail.targetLinks.find(link => link.id === detail.environment.runtimeTargetLinkId);
            const current = read(target, context);
            if (!selected || selected.id !== target.targetLinkId || !selected.predecessorTargetLinkId
                || !selected.members.some(member => member.state === 'active' && member.machineId === target.machineId
                    && member.installationId === target.installationId)) return current;
            // Read only exact requester-scoped receipts on this Machine. The
            // Home's retained Link lineage supplies historical capture coordinates.
            const lineage = getDeploymentTargetLinkLineageV1(selected, detail.targetLinks);
            const predecessors = detail.targetLinks.flatMap(link => {
                if (link.id === selected.id || !lineage.has(link.id)) return [];
                const member = link.members.find(candidate => candidate.machineId === target.machineId);
                return member ? [read({ ...target, targetLinkId: link.id, installationId: member.installationId }, context)] : [];
            });
            return (await Promise.all([current, ...predecessors])).flat();
        });
    const readTargetLink = async (targetLink: DeploymentTargetLinkHeaderV1, context: ActionExecutorContext,
        environment: TargetLinkEnvironment, admitOpened?: ReadAdmission) => {
        const document = admitOpened ? await openDatabaseContent(targetLink.contentArtifactId, context, admitOpened)
            : await open(targetLink.contentArtifactId, context);
        const content = readDeploymentTargetLinkForHost(targetLink, document, context, environment);
        if (!content.ok) return refuse(failure(content.error, content));
        return { targetLink, content: content.content, ...(content.savedFor ? { savedFor: content.savedFor } : {}) };
    };
    const readTargetLinks = async (targetLinks: readonly DeploymentTargetLinkHeaderV1[], context: ActionExecutorContext,
        environment: TargetLinkEnvironment) => {
        if (targetLinks.length === 0) return [];
        if (targetLinks.length === 1 || context.externalActionExecutionAuthorization) {
            return Promise.all(targetLinks.map(link => readTargetLink(link, context, environment)));
        }
        const artifactIds = [...new Set(targetLinks.flatMap(link => link.contentArtifactId ?? []))];
        const documentsById = new Map<string, Awaited<ReturnType<typeof open>>>();
        for (let offset = 0; offset < artifactIds.length; offset += ARTIFACT_LIST_PAGE_MAX_ITEMS_V1) {
            const pageIds = artifactIds.slice(offset, offset + ARTIFACT_LIST_PAGE_MAX_ITEMS_V1);
            const opened = await openMany(pageIds, context);
            context.signal?.throwIfAborted();
            for (const [index, id] of pageIds.entries()) {
                const result = opened[index];
                if (!result) return refuse('deployment_content_unavailable');
                if (result.status === 'rejected') throw result.reason;
                documentsById.set(id, result.value);
            }
        }
        await assertCurrent(context);
        return targetLinks.map(targetLink => {
            const content = readDeploymentTargetLinkForHost(targetLink, targetLink.contentArtifactId === null ? null : documentsById.get(targetLink.contentArtifactId) ?? null, context, environment);
            if (!content.ok) return refuse(failure(content.error, content));
            return { targetLink, content: content.content, ...(content.savedFor ? { savedFor: content.savedFor } : {}) };
        });
    };
    const assertEnvironmentContentOwnerCurrent = async (request: Readonly<{ environmentId: string; context: ActionExecutorContext }>,
        owner: DeploymentEnvironmentDetailV1['environment']['owner']) => {
        await assertCurrent(request.context);
        const current = (await readEnvironmentMetadata(request)).environment;
        if (!isDeepStrictEqual(current.owner, owner)) return refuse('deployment_conflict');
    };
    const readReceiptsInProgress = async (environmentId: string, context: ActionExecutorContext) => {
        const result = await storage('deployments.receipts.list', { serverId: host.serverId, environmentId, inProgressOnly: true }, context);
        if ('ok' in result && !result.ok && 'errorCode' in result) return refuse(result);
        const page = DeploymentReceiptListResultV1Schema.parse(result);
        return page.ok ? page.items : refuse(page.error);
    };
    const readReceiptMetadata = async (environmentId: string, deploymentId: string, context: ActionExecutorContext) => {
        const loaded = await storage('deployments.receipts.get', { serverId: host.serverId, environmentId, deploymentId }, context);
        if ('ok' in loaded && !loaded.ok && 'errorCode' in loaded) return refuse(loaded);
        const detail = DeploymentReceiptGetResultV1Schema.parse(loaded);
        if (!detail.ok) return refuse(detail.error);
        return detail;
    };
    const narrowNativeReceipt = (receipt: DeploymentReceiptDetailV1) => ({
        ...receipt, content: DeploymentOwnServerContentV1Schema.parse(receipt.content),
    });
    const targetHostReaders = {
        async readRetentionHeaders(request: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['readRetentionHeaders']>>[0]) {
            const [environment, loaded] = await Promise.all([
                readEnvironmentMetadata(request),
                storage('deployments.receipts.get', { serverId: host.serverId,
                    deploymentId: request.deploymentId }, request.context),
            ]);
            if ('ok' in loaded && !loaded.ok && 'errorCode' in loaded) return refuse(loaded);
            const receipt = DeploymentReceiptGetResultV1Schema.parse(loaded);
            if (!receipt.ok) return refuse(receipt.error);
            const link = environment.targetLinks.find(link => link.id === request.targetLinkId);
            if (!link) return refuse('target_mismatch');
            await assertHttpAuthority(request.context);
            return { environment: environment.environment, deployment: receipt.deployment, link };
        },
        async readEnvironmentMetadata(request: Readonly<{ environmentId: string; context: ActionExecutorContext }>) {
            return (await readEnvironmentMetadata(request)).environment;
        },
        async readEnvironment({ environmentId, targetLinkId, targetLinkScope, context }: Parameters<OwnServerDeploymentTargetHostInput['readEnvironment']>[0],
            metadata?: Awaited<ReturnType<typeof readEnvironmentMetadata>>): Promise<OpenedDeploymentEnvironmentDetailV1> {
            const resolvedMetadata = metadata ?? await readEnvironmentMetadata({ environmentId, context });
            if (resolvedMetadata.environment.id !== environmentId || !resolvedMetadata.environment.capabilities.read) {
                return refuse('deployment_access_denied');
            }
            // Native deployment operations can use the proofs of a removed predecessor. One whose author
            // deleted their Account has no content left; only an operation on exactly that Link refuses.
            const selected = resolvedMetadata.targetLinks.find(link => link.id === (targetLinkId ?? resolvedMetadata.environment.runtimeTargetLinkId));
            const databaseRead = sizeAdmission(context);
            const lineage = selected?.role === 'runtime' && targetLinkScope !== 'selected' && !databaseRead
                ? getDeploymentTargetLinkLineageV1(selected, resolvedMetadata.targetLinks)
                : new Set(selected ? [selected.id] : []);
            const openedEnvironment = openDatabaseContent(resolvedMetadata.environment.contentArtifactId, context,
                databaseRead?.forContent(resolvedMetadata.environment, resolvedMetadata.targetLinks, selected?.id));
            const [detailOutcome, linksOutcome] = await Promise.allSettled([
                readDeploymentEnvironmentForHost({ environmentId, context }, {
                    readMetadata: async () => resolvedMetadata,
                    open: () => openedEnvironment,
                    assertCurrent,
                }),
                Promise.all(resolvedMetadata.targetLinks.filter(link => lineage.has(link.id))
                    .map(async link => {
                        if (link.id !== selected?.id && link.contentArtifactId === null) return { targetLink: link };
                        return readTargetLink(link, context, resolvedMetadata.environment,
                            databaseRead?.forContent(resolvedMetadata.environment, resolvedMetadata.targetLinks, link.id));
                    })),
            ]);
            if (detailOutcome.status === 'rejected') throw detailOutcome.reason;
            if (linksOutcome.status === 'rejected') throw linksOutcome.reason;
            await assertCurrent(context);
            return { ...detailOutcome.value, targetLinks: linksOutcome.value };
        },
        async readAnyReceipt(request: Parameters<OwnServerDeploymentTargetHostInput['readReceipt']>[0]): Promise<DeploymentReceiptDetailV1> {
            const { environmentId, deploymentId, nativeIncumbentSource } = request;
            let context = request.context;
            const authorization = context.externalActionExecutionAuthorization;
            const projection = authorization?.requesterHttpProjection;
            const child = readRequesterAccountActionContext(authorization)?.deploymentChild;
            if (nativeIncumbentSource && child?.kind === 'review') {
                if (!authorization || !projection) return refuse('action_forbidden');
                // Rebind keeps the admitted requester context (and its forwarded child) on the new carrier;
                // a bare spread drops it, so the incumbent read was signed as a receipts.get effect and refused.
                context = { ...context, externalActionExecutionAuthorization: rebindRequesterAccountActionContext({ ...authorization,
                    requesterHttpProjection: { ...projection, createRequestHeaders: request => projection.createRequestHeaders({
                        ...request, nativeIncumbentSource }) } }, authorization) };
            }
            const databaseRead = sizeAdmission(context);
            return readDeploymentReceiptForHost({ environmentId, deploymentId, context }, {
                open: databaseRead ? async (artifactId, current) => {
                    const { environment, targetLinks } = await readEnvironmentMetadata({ environmentId, context: current });
                    return openDatabaseContent(artifactId, current, databaseRead.forContent(environment, targetLinks));
                } : open,
                assertCurrent,
                async readMetadata(request) {
                    return readReceiptMetadata(request.environmentId, request.deploymentId, request.context);
                } });
        },
        async readReceipt(request: Parameters<OwnServerDeploymentTargetHostInput['readReceipt']>[0]): ReturnType<OwnServerDeploymentTargetHostInput['readReceipt']> {
            return narrowNativeReceipt(await targetHostReaders.readAnyReceipt(request));
        },
    };
    /** `trusted`: this Account saved the content itself, or somebody else owns it and answers for it. */
    const readPromotionSourceContent = async ({ environmentId, context }: Readonly<{ environmentId: string; context: ActionExecutorContext }>) => {
        const { environment } = await readEnvironmentMetadata({ environmentId, context });
        const opened = await open(environment.contentArtifactId, context);
        const read = readDeploymentEnvironmentContentForHost(environment, opened, context);
        if (!read.ok) return refuse(failure(read.error, read));
        const { secretAnchor } = read.content;
        const own = createEnvironmentSecretAnchorForHost({ credentials: host.credentials, mode: 'e2ee', owner: environment.owner, environmentId });
        const trusted = environment.owner.kind === 'team' || !own || opened?.encryptionMode === 'plain' || secretAnchor?.value === own.value
            || opened?.authoredBy === 'account' && opened.header.environmentId === environmentId;
        return { secretAnchor, trusted };
    };
    const sendChild = async (job: DeploymentChildRpcV1, context: ActionExecutorContext, effectSignal = context.signal): Promise<unknown> => {
        await assertCurrent(context);
        const authorization = context.externalActionExecutionAuthorization;
        const requester = readRequesterAccountActionTransportContext(authorization);
        const identity = readInstallationIdentityIfExistsSync();
        const originalActionEnvelope = context.originalActionEnvelope;
        const target = context.externalActionTarget;
        const isNativeDeployEffect = job.actionId === DEPLOYMENT_DEPLOY_ACTION_ID_V1
            && (job.kind === 'build' || job.kind === 'member' && job.phase === 'activate');
        const isRetainedCiChild = !requester && authorization
            && readRetainedVerifiedExternalActionRequester(authorization)?.openedCiDeploymentRoot !== undefined
            && (job.kind === 'build' || job.kind === 'member' || job.kind === 'retention');
        // Keep a co-located native effect inside the admitted receipt's operation.
        // Machine socket loss can detach observers without dropping its result.
        if (authorization && identity && originalActionEnvelope && target
            && (isNativeDeployEffect && context.operationAcceptance?.actionId === job.actionId || isRetainedCiChild)
            && job.actionOperationId === context.operationAcceptance?.operationId
            && job.machineId === host.machineId && job.machineId === authorization.binding.machineId
            && job.installationId === identity.installationId && job.installationId === authorization.binding.installationId) {
            if (!await isReviewedDeploymentChild({ authorization, envelope: originalActionEnvelope, actionId: job.actionId,
                machineId: job.machineId, params: job, signal: context.signal,
                reviewedChild: readHostAdmittedReviewedChildHttpProofV1(context) })) {
                context.signal?.throwIfAborted();
                return refuseDeploymentAuthorization('child_root_derivation_refused');
            }
            const proof = await buildDeploymentChildMachineReadProof({ child: job, originalActionEnvelope,
                sign: request => {
                    const signedExecution = createExternalActionMachineRpcExecution({ ...request, context, effectActionId: job.actionId,
                        installationId: identity.installationId, privateKey: identity.privateKey,
                        deploymentChildRouting: projectDeploymentChildRoutingV1(job) ?? undefined });
                    if (!signedExecution) throw createActionExecuteFailureError(deploymentAuthorizationFailure('child_dispatch_context_missing'));
                    return signedExecution;
                } });
            // Spend the same Home admission as an RPC child without acquiring socket custody.
            const path = `/v1/machines/${encodeURIComponent(job.machineId)}`;
            const signed = createExternalActionAuthorizedRequestHeaders({ authorization, effectActionId: job.actionId, target,
                installationId: identity.installationId, privateKey: identity.privateKey, method: 'GET', path, deploymentChildExecution: proof });
            const installed = await readExternalActionInstalledMachineResult({ serverHttpBaseUrl: host.serverHttpBaseUrl,
                machineId: job.machineId, headers: signed, signal: context.signal });
            if (!installed.ok) return refuse(machineUnavailable(installed.details));
            if (installed.machine.installationId !== job.installationId) return refuseDeploymentAuthorization('installed_target_not_current');
            effectSignal?.throwIfAborted();
            return deploymentChild(job, retainLocalDeploymentChildContext({ ...context, signal: effectSignal,
                externalActionExecutionAuthorization: authorization }, job, proof));
        }
        if (!authorization || !requester || !identity || !originalActionEnvelope) {
            logger.warn('[Deployment] child dispatch refused', {
                rpc: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD,
                branch: deploymentAuthorizationFailure('child_dispatch_context_missing').error,
                requesterAvailable: Boolean(requester),
                installationAvailable: Boolean(identity),
                envelopeAvailable: Boolean(context.originalActionEnvelope),
            });
            return refuseDeploymentAuthorization('child_dispatch_context_missing');
        }
        return callExactMachineRpc({ credentials: requester.credentials, serverUrl: requester.serverHttpBaseUrl,
            machineId: job.machineId, method: RPC_METHODS.DAEMON_DEPLOYMENT_CHILD, request: job,
            requireCurrentMachine: true, requiredMachineKind: 'persistent', timeoutMs: null, waitForResultOnCancel: true,
            externalAction: { context, effectActionId: job.actionId, installationId: identity.installationId, privateKey: identity.privateKey },
            ...(context.authority === 'account_automation' ? { authorityCeiling: 'account_automation' as const } : {}),
            ...(effectSignal ? { signal: effectSignal } : {}) });
    };

    // The existing Home stop marker withdraws only the child effect. The admitted
    // Deploy context remains live to read that child's result and sign settlement.
    const sendNativeDeployChild = async (job: Extract<DeploymentChildRpcV1, { kind: 'build' | 'member' }>,
        context: ActionExecutorContext) => {
        if (job.actionId !== DEPLOYMENT_DEPLOY_ACTION_ID_V1 || (job.kind === 'member' && job.phase !== 'activate')) {
            return readChildResult(await sendChild(job, context));
        }
        const stop = new AbortController();
        const signal = context.signal ? AbortSignal.any([context.signal, stop.signal]) : stop.signal;
        const { environmentId } = job.input;
        const cancelled = () => createActionExecuteFailureError(failure('cancelled'));
        const refresh = async () => {
            const receipt = (await readReceiptMetadata(environmentId, job.deploymentId, { ...context, signal })).deployment;
            if (receipt.cancelRequestedAtMs === undefined) return;
            const opened = await openDeploymentReceiptForHost(receipt, { ...context, signal }, { open, assertCurrent });
            // Home can record Stop while the controller is offline. A signed
            // commit step that won the receipt CAS remains committed.
            if (!hasNativeDeploymentCommitStartedV1(opened.content)) stop.abort(cancelled());
        };
        let observed = Promise.resolve();
        let dirty = false;
        let reading = false;
        const invalidate = () => {
            dirty = true;
            if (reading || signal.aborted) return;
            reading = true;
            observed = (async () => {
                while (dirty && !signal.aborted) {
                    dirty = false;
                    await refresh().catch(() => undefined);
                }
            })().finally(() => { reading = false; });
        };
        // CI direct children retain their signed Home admission without a requester socket.
        // They still consume the stop marker before dispatch and under the commit CAS.
        const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
        const unsubscribe = requester?.subscribeEnvironmentAccess(event => {
            if (event.kind === 'reset' || event.kind === 'changes' && event.environmentIds.includes(environmentId)) invalidate();
        });
        try {
            await refresh();
            if (stop.signal.aborted) return failure('cancelled');
            return readChildResult(await sendChild(job, context, signal));
        } catch (error) {
            if (readRpcErrorCode(error) === RPC_ERROR_CODES.OUTCOME_UNKNOWN) return failure(RPC_ERROR_CODES.OUTCOME_UNKNOWN, error);
            if (readRpcRequestDisposition(error) === 'outcomeUnknown') return failure('outcome_unknown', error);
            return stop.signal.aborted ? failure('cancelled') : failure(errorCode(error), error);
        } finally {
            await settleDeploymentCleanup('native_deployment_stop_observation', async () => { unsubscribe?.(); }, 'deployment.cancel');
            await observed;
        }
    };
    const nativeSnapshot = createDaemonDeploymentNativeSnapshot(host, {
        headers,
        sendChild,
        async openManagedRead(read, context) {
            await assertCurrent(context);
            const requester = readRequesterAccountActionContext(context.externalActionExecutionAuthorization);
            if (requester && !await requester.isCurrent()) return null;
            try {
                const machine = await openManagedMachineRead({
                    credentials: requester?.credentials ?? host.credentials,
                    serverHttpBaseUrl: requester?.serverHttpBaseUrl ?? host.serverHttpBaseUrl,
                    read,
                    ...(context.signal ? { signal: context.signal } : {}),
                });
                return requester && !await requester.isCurrent() ? null : machine;
            } catch {
                context.signal?.throwIfAborted();
                return null;
            }
        },
    });
    const readInstallation = async (machineId: string, context: ActionExecutorContext) => {
        if (machineId === host.machineId) {
            const identity = readInstallationIdentityIfExistsSync();
            return identity?.installationId ?? refuse('target_mismatch');
        }
        const path = `/v1/machines/${encodeURIComponent(machineId)}`;
        const installed = await readExternalActionInstalledMachineResult({ serverHttpBaseUrl: host.serverHttpBaseUrl, machineId,
            headers: await headers(context, context.externalActionExecutionAuthorization?.binding.actionId ?? 'deployments.deploy', { method: 'GET', path }),
            ...(context.signal ? { signal: context.signal } : {}) });
        if (!installed.ok) return refuse(machineUnavailable(installed.details));
        return installed.machine.installationId;
    };
    const machineClients = new Map<StoredCredentials, Promise<ApiClient>>();
    const readOwnMachine = (machineId: string, signal?: AbortSignal) => {
        if (host.readMachine) return host.readMachine(machineId, { signal });
        // Bound to a requester, this computer still reads its own record with its own sign-in.
        const credentials = machineId === host.machineId ? host.installedCredentials ?? host.credentials : host.credentials;
        const client = machineClients.get(credentials) ?? ApiClient.create(credentials);
        machineClients.set(credentials, client);
        return client.then(api => api.getMachine(machineId, { signal }));
    };
    const readTelemetryMachine = (machineId: string, context: ActionExecutorContext, effectActionId?: string) =>
        readDeploymentMachineForHost({ ...host, readMachine: (id, options) => readOwnMachine(id, options?.signal) },
            machineId, { authorization: context.externalActionExecutionAuthorization, signal: context.signal, effectActionId });
    const readTelemetryCollectorPlacement: NonNullable<OwnServerDeploymentTargetHostInput['readTelemetryCollectorPlacement']> = async (machineId, context) => {
        const machine = await readTelemetryMachine(machineId, context);
        return machine ? readTelemetryCollectorPlacementForHost(machine) : { kind: 'unavailable', reason: 'collector_unavailable' };
    };
    const receiptHistoryPages = (request: Readonly<{ environmentId: string; context: ActionExecutorContext;
        liveReferences?: DeploymentLiveReferencesForHost;
        requestedAt?: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['readBuildHistory']>>[0]['requestedAt'];
    }>, lineage?: ReadonlySet<string>) => ({
        environmentId: request.environmentId, lineage, ...(request.liveReferences ? { liveReferences: request.liveReferences } : {}),
        async readPage(cursor?: string) {
            const loaded = await storage('deployments.receipts.list', { serverId: host.serverId,
                environmentId: request.environmentId, attemptsOnly: true, ...request.requestedAt, ...(cursor ? { cursor } : {}) }, request.context);
            if ('ok' in loaded && !loaded.ok && 'errorCode' in loaded) return refuse(loaded);
            return loaded;
        },
    });
    const historyLineage = async (request: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['readBuildHistory']>>[0]) => {
        if (request.targetLinkId === undefined) return undefined;
        const environment = request.environment ?? await targetHostReaders.readEnvironment(request);
        const link = environment.targetLinks.find(item => item.targetLink.id === request.targetLinkId)?.targetLink;
        if (!link) return refuse('target_mismatch');
        return getDeploymentTargetLinkLineageV1(link, environment.targetLinks.map(item => item.targetLink));
    };
    const readReceiptHistory = (request: Parameters<typeof receiptHistoryPages>[0] & import('./readReceiptForHost').ReceiptHistoryStopOptions, lineage?: ReadonlySet<string>) =>
        readOwnServerDeploymentReceiptHistoryForHost({ ...receiptHistoryPages(request, lineage),
            ...(request.skip ? { skip: request.skip } : {}),
            ...(request.stopBefore ? { stopBefore: request.stopBefore } : {}),
            ...(request.stopAfter ? { stopAfter: request.stopAfter } : {}),
            ...(request.settledBatchSize !== undefined ? { settledBatchSize: request.settledBatchSize } : {}),
            readCurrent: deploymentId => targetHostReaders.readReceipt({ ...request, deploymentId }),
            open: deployment => openReceipt(deployment, request.context),
            ...(request.context.externalActionExecutionAuthorization ? {} : {
                openSettledPage: (deployments: readonly DeploymentReceiptHeaderV1[]) =>
                    openSettledDeploymentReceiptPageForHost(deployments, request.context, { openMany, assertCurrent }),
            }),
        });
    const pendingMemberResult = (member: DeploymentTargetLinkHeaderV1['members'][number]): DeploymentMachineResultV1 => ({
        machineId: member.machineId, installationId: member.installationId, steps: [], activation: 'pending', health: 'unknown',
    });
    const readMemberVersions = async (request: Parameters<NonNullable<OwnServerDeploymentTargetHostInput['readMemberVersions']>>[0],
        environment: DeploymentEnvironmentDetailV1): Promise<readonly DeploymentMachineResultV1[]> => {
        const link = environment.targetLinks.find(item => item.targetLink.id === request.targetLinkId)?.targetLink;
        if (!link) return refuse('target_mismatch');
        const retainedLinks = environment.targetLinks.map(item => item.targetLink);
        const lineage = getDeploymentTargetLinkCustodyLineageV1(link, retainedLinks);
        const projection = createDeploymentMemberVersionProjectionV1(link, retainedLinks);
        for await (const receipt of readReceiptHistory({ ...request, settledBatchSize: 4 }, lineage)) {
            if (projection.addReceipt(receipt)) break;
        }
        const versions = projection.getVersions();
        return link.members.map(member => {
            const deploymentId = versions[member.machineId]?.deploymentId;
            return { ...pendingMemberResult(member), ...(deploymentId ? { currentDeploymentId: deploymentId } : {}) };
        });
    };
    const targetHost: Omit<OwnServerDeploymentTargetHostInput, 'writeTransition'> & Readonly<{
        writeTransition(request: Omit<OwnServerDeploymentTransition, 'content'> & Readonly<{ content?: DeploymentContentV1 }>):
            ReturnType<OwnServerDeploymentTargetHostInput['writeTransition']>;
    }> = { ...host, ...targetHostReaders,
        readTelemetryCollectorPlacement,
        async readTelemetryCollectorDomain(request) {
            let collector: Awaited<ReturnType<typeof readTelemetryCollectorPlacement>>;
            let observer: Awaited<ReturnType<typeof readTelemetryMachine>>;
            if (request.collectorMachineId === host.machineId) {
                const machine = await readTelemetryMachine(request.collectorMachineId, request.context);
                collector = machine ? readTelemetryCollectorPlacementForHost(machine) : { kind: 'unavailable', reason: 'collector_unavailable' };
                if (collector.kind !== 'ready') return collector;
                observer = machine;
            } else {
                const [collectorResult, observerResult] = await Promise.allSettled([
                    readTelemetryMachine(request.collectorMachineId, request.context),
                    readTelemetryMachine(host.machineId, request.context),
                ]);
                if (collectorResult.status === 'rejected') throw collectorResult.reason;
                collector = collectorResult.value
                    ? readTelemetryCollectorPlacementForHost(collectorResult.value)
                    : { kind: 'unavailable', reason: 'collector_unavailable' };
                if (collector.kind !== 'ready') return collector;
                if (observerResult.status === 'rejected') throw observerResult.reason;
                observer = observerResult.value;
            }
            return await readTelemetryCollectorDomainForHost({ serverId: host.serverId, environmentId: request.environmentId,
                targetLinkId: request.targetLinkId, collectorMachineId: collector.machineId,
                collector: { machineId: request.collectorMachineId, ...(collector.deploymentId ? { deploymentId: collector.deploymentId } : {}) },
                observerMachineId: host.machineId,
                observerNetworks: observer?.daemonState?.reachability?.privateNetworks ?? [], signal: request.context.signal,
                open: id => open(id, request.context),
                ...(request.context.externalActionExecutionAuthorization ? {}
                    : { openMany: (ids: readonly string[]) => openMany(ids, request.context) }),
                list: async (query, signal) => DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(
                    await storage('deployments.domains.list', query, { ...request.context, signal })),
                deployment: request.deployment,
                sendChild: job => sendChild(job, request.context) });
        },
        readPreviewDomain(request) {
            return readPreviewDomainForHost(request, {
                readMetadata: operand => storage('deployments.domains.get', operand, request.context),
                open: id => open(id, request.context),
            });
        },
        settlePrivateWorkloadFirewall: createPrivateServicePublicationSettlementForHost({ ...host,
            readMachine: (machineId, options) => readOwnMachine(machineId, options?.signal) }),
        async enrollMemberRoutes(request, input) {
            const result = await domainActions.reconcileMembership({ environmentId: request.input.environmentId,
                targetLinkId: input.link.id, deploymentId: request.receipt.deploymentId,
                requestKey: request.input.requestKey,
                ...(input.reconcileTunnelConnectorsOnly ? { reconcileTunnelConnectorsOnly: true } : {}),
            }, { ...request.context, signal: input.signal });
            return result ?? request.receipt;
        },
        async reconcileTelemetryDomains(request, input) {
            const result = await domainActions.reconcileTelemetryDomains({ environmentId: request.input.environmentId,
                targetLinkId: input.link.id, deploymentId: request.receipt.deploymentId,
                requestKey: request.input.requestKey,
            }, { ...request.context, signal: input.signal });
            return result ?? request.receipt;
        },
        async readExpectedDownDomains(request) {
            return readExpectedDownDomainReferencesForHost({ serverId: host.serverId, environmentId: request.environmentId,
                targetLinkId: request.targetLinkId, affectedServices: request.affectedServices, signal: request.context.signal,
                open: id => open(id, request.context),
                ...(request.context.externalActionExecutionAuthorization ? {}
                    : { openMany: (ids: readonly string[]) => openMany(ids, request.context) }),
                list: async (query, signal) => DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(
                    await storage('deployments.domains.list', query, { ...request.context, signal })) });
        },
        async readStartFirstRoutes(request, input) {
            return createOwnServerStartFirstRoutesForHost({ ...host, open,
                ...(request.context.externalActionExecutionAuthorization ? {} : { openMany }),
                list: async (query, signal) => DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(
                    await storage('deployments.domains.list', query, { ...request.context, signal })) })(request, input);
        },
        async dispatchBuild(request, receiptHeader) {
            const builder = receiptHeader.acceptedExecution!.builder!;
            const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'build', actionId: request.actionId,
                input: request.input, machineId: builder.machineId, installationId: builder.installationId,
                deploymentId: request.receipt.deploymentId,
                actionOperationId: request.context.operationAcceptance?.operationId });
            if (job.kind !== 'build') return failure('invalid_parameters');
            return sendNativeDeployChild(job, request.context);
        },
        async *readBuildHistory(request) {
            const lineage = await historyLineage(request);
            if (request.unsettledOnly) {
                const readFilteredPage = async (query: Readonly<{ inProgressOnly?: true; state?: 'outcome_unknown'; cursor?: string }>) => {
                    const loaded = await storage('deployments.receipts.list', {
                        serverId: host.serverId,
                        environmentId: request.environmentId,
                        ...query,
                    }, request.context);
                    if ('ok' in loaded && !loaded.ok && 'errorCode' in loaded) return refuse(loaded);
                    return loaded;
                };
                yield* readUnsettledOwnServerDeploymentReceiptHistoryForHost({
                    environmentId: request.environmentId,
                    lineage,
                    ...(request.skip ? { skip: request.skip } : {}),
                    ...(request.stopBefore ? { stopBefore: request.stopBefore } : {}),
                    ...(request.stopAfter ? { stopAfter: request.stopAfter } : {}),
                    ...(request.settledBatchSize !== undefined ? { settledBatchSize: request.settledBatchSize } : {}),
                    readInProgressPage: () => readFilteredPage({ inProgressOnly: true }),
                    readOutcomeUnknownPage: cursor => readFilteredPage({ state: 'outcome_unknown', ...(cursor ? { cursor } : {}) }),
                    readCurrent: deploymentId => targetHostReaders.readReceipt({ ...request, deploymentId }),
                    open: deployment => openReceipt(deployment, request.context),
                    ...(request.context.externalActionExecutionAuthorization ? {} : {
                        openSettledPage: (deployments: readonly DeploymentReceiptHeaderV1[]) =>
                            openSettledDeploymentReceiptPageForHost(deployments, request.context, { openMany, assertCurrent }),
                    }),
                });
                return;
            }
            yield* readReceiptHistory(request, lineage);
        },
        async dispatchMember(member) {
            const { request } = member;
            const job = DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'member', actionId: request.actionId,
                input: request.input, machineId: member.machineId, installationId: member.installationId,
                phase: member.phase, selectedDeploymentId: member.selectedDeploymentId, deploymentId: request.receipt.deploymentId,
                actionOperationId: request.context.operationAcceptance?.operationId });
            if (job.kind !== 'member') return failure('invalid_parameters');
            return sendNativeDeployChild(job, request.context);
        },
        async dispatchRetention(member) {
            const { request } = member;
            return readChildResult(await sendChild(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'retention', actionId: request.actionId,
                input: request.input, machineId: member.machineId, installationId: member.installationId,
                deploymentId: request.receipt.deploymentId, actionOperationId: request.context.operationAcceptance?.operationId,
                settledTargetLinkRevision: member.settledTargetLinkRevision,
                settledDeploymentRevision: member.settledDeploymentRevision, activeDeploymentId: member.activeDeploymentId }), request.context));
        },
        async reviewMember(member): Promise<OwnServerDeploymentReview> {
            if (member.machineId === host.machineId) return target.reviewMember(member);
            const result = await sendChild(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'review', actionId: member.request.actionId,
                input: member.request.input, machineId: member.machineId, installationId: member.installationId }), member.request.context);
            if (!result || typeof result !== 'object') return refuse('invalid_action_transport_output');
            if ('errorCode' in result && typeof result.errorCode === 'string')
                return refuse(projectDeploymentFailure(result.errorCode, result));
            if (!('inputBasis' in result) || !('reviewedEffect' in result) || !('runtimePlatform' in result)
                || typeof result.runtimePlatform !== 'string' || !result.runtimePlatform) return refuse('invalid_action_transport_output');
            return { inputBasis: OwnServerDeploymentInputBasisV1Schema.parse(result.inputBasis),
                reviewedEffect: normalizeStrictJsonValue(result.reviewedEffect), runtimePlatform: result.runtimePlatform };
        },
        readMemberVersions,
        async writeTransition(request) {
            let issued = false;
            try {
                await assertCurrent(request.context);
                const identity = readInstallationIdentityIfExistsSync();
                const accountId = request.context.externalActionExecutionAuthorization?.binding.accountId
                    ?? request.context.runtimeAccountId ?? readAccountIdFromToken(host.credentials.token);
                if (!identity || !accountId) return failure('target_mismatch');
                const receipt = request.receiptHeader;
                if (request.state === 'skipped') return failure('deployment_conflict');
                const content = request.content && !resumesReceipt(request) ? stripDurableDeploymentReceiptTextExcerpts(request.content) : undefined;
                const binding = request.context.externalActionExecutionAuthorization?.binding;
                const restoring = binding?.actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1;
                const settled = ['succeeded', 'running_unverified', 'failed', 'cancelled', 'outcome_unknown'].includes(request.state);
                const needsEnvironmentMetadata = !restoring && receipt.operation !== 'teardown'
                    && (request.state === 'succeeded' || request.state === 'running_unverified');
                if (content && receipt.contentArtifactId === null) return failure('deployment_content_unavailable');
                let contentReference: Pick<DeploymentTransitionInputV1, 'contentArtifactId' | 'contentHeaderVersion' | 'contentBodyVersion'> | undefined;
                // Recovery records its reason through the same atomic receipt
                // Artifact update as ordinary transitions.
                const [preparedOutcome, environmentOutcome] = await Promise.allSettled([
                    content ? (async () => {
                        const artifactId = receipt.contentArtifactId!;
                        const resource = await atHome(() => artifacts.readForUpdate(artifactId, {
                            signal: request.context.signal, prepareRecipients: false, includeSharedAudience: false,
                            authorizationHeaders: artifactAuthorization(request.context) }));
                        if (!resource) return failure('deployment_content_unavailable');
                        const artifact = resource.artifact;
                        const title = artifact.header.title;
                        if (typeof title !== 'string') return failure('deployment_content_unavailable');
                        contentReference = { contentArtifactId: artifact.artifactId, contentHeaderVersion: artifact.revision.headerVersion,
                            contentBodyVersion: artifact.revision.bodyVersion };
                        const retained = readDeploymentReceiptArtifactV1({ contentArtifactId: artifact.artifactId,
                            contentHeaderVersion: artifact.revision.headerVersion, contentBodyVersion: artifact.revision.bodyVersion }, artifact);
                        if (!retained.ok) return failure('deployment_content_unavailable');
                        // Only the admitted root can capture its first execution actor. Later
                        // observation/recovery keeps the historical actor, including unknown.
                        const acceptance = request.context.operationAcceptance;
                        const isFirstExecution = receipt.state === 'queued' && acceptance?.operationId === receipt.actionOperationId
                            && acceptance.actionId !== undefined && deploymentOperationForRootActionV1(acceptance.actionId) === receipt.operation;
                        const actor = retained.content.actor ?? content.actor
                            ?? (isFirstExecution ? acceptance?.actor : undefined);
                        const historicalContent = actor ? { ...content, actor } : content;
                        return atHome(() => resource.prepareJsonUpdate({
                            header: createDeploymentReceiptArtifactHeaderV1(title, historicalContent),
                            body: JSON.stringify(historicalContent), beforeWrite: () => assertCurrent(request.context) }));
                    })() : Promise.resolve(null),
                    needsEnvironmentMetadata ? readEnvironmentMetadata(request) : Promise.resolve(null),
                ]);
                if (preparedOutcome.status === 'rejected') throw preparedOutcome.reason;
                const prepared = preparedOutcome.value;
                if (prepared && !prepared.ok) return prepared;
                if (environmentOutcome.status === 'rejected') throw environmentOutcome.reason;
                const environment = environmentOutcome.value;
                const link = environment?.targetLinks.find(item => item.id === receipt.targetLinkId);
                if (environment && !link) return failure('target_mismatch');
                const uniformProof = link?.source.kind === 'plugin' && content?.platform
                    ? { expectedTargetLinkRevision: request.observedTargetLinkRevision ?? content.platform.targetLinkRevision }
                    : link?.source.kind === 'host' ? readDeploymentUniformTargetLinkRevisionV1({ deploymentId: receipt.id,
                        actionOperationId: receipt.actionOperationId,
                        targetLink: link, content: DeploymentOwnServerContentV1Schema.parse(content) }) : undefined;
                if (link && uniformProof == null) return failure('deployment_conflict');
                const body: Omit<DeploymentTransitionInputV1, 'proof'> = {
                    serverId: request.context.externalActionExecutionAuthorization?.binding.serverIdentityId ?? host.serverId,
                    environmentId: request.environmentId, deploymentId: request.deploymentId,
                    expectedRevision: request.expectedRevision, actionOperationId: receipt.actionOperationId,
                    machineId: host.machineId, installationId: identity.installationId,
                    kind: settled && !request.lateNativeEvidence ? 'settle' : 'stage', state: request.state,
                    ...(request.telemetryMachineId !== undefined ? { telemetryMachineId: request.telemetryMachineId,
                        telemetryTokenHash: request.telemetryTokenHash } : {}),
                    ...contentReference, ...(prepared ? { contentUpdate: prepared.mutation } : {}),
                    ...uniformProof,
                    ...(request.teardownProof ? { teardownProof: request.teardownProof } : {}),
                };
                const proof = signMachineInstallationProof({ payload: { version: 1, machineId: host.machineId,
                    installationId: identity.installationId, accountId,
                    deploymentTransition: { serverId: body.serverId, environmentId: body.environmentId, deploymentId: body.deploymentId,
                        actionOperationId: body.actionOperationId, expectedRevision: body.expectedRevision,
                        requestBodyDigest: computeDeploymentTransitionRequestDigestV1(body) } }, privateKey: identity.privateKey });
                const wire = DeploymentTransitionInputV1Schema.parse({ ...body, proof });
                const path = `/v1/deployments/environments/${encodeURIComponent(request.environmentId)}/deployments/${encodeURIComponent(request.deploymentId)}/transitions`;
                if (prepared) await atHome(() => prepared.assertCurrent());
                const rootOperation = binding && deploymentOperationForRootActionV1(binding.actionId, binding.deploymentPreparationAdmission);
                const recovery = readHostAdmittedReviewedChildV1(request.context)?.role === DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1;
                const effectActionId = restoring || binding?.actionId === 'deployments.receipts.observe' || binding?.actionId === 'deployments.cancel'
                    ? binding.actionId : `deployments.${recovery ? receipt.operation : rootOperation ?? receipt.operation}`;
                const admittedHeaders = await headers(request.context, effectActionId,
                    { method: 'POST', path, body: wire });
                issued = true;
                const response = await axios.request<unknown>({ method: 'POST', url: `${host.serverHttpBaseUrl}${path}`,
                    headers: admittedHeaders, data: wire, signal: request.context.signal, validateStatus: () => true });
                const parsed = DeploymentReceiptResultV1Schema.safeParse(response.data);
                const result = parsed.success ? projectDeploymentTransitionResultForHost(parsed.data, response.status) : null;
                if (!result) return projectDeploymentTransitionOutcomeUnknownForHost({ response });
                if (!result.ok && result.errorCode === 'deployment_conflict') {
                    const current = await takeUpAfterOutage(request);
                    if (current) return targetHost.writeTransition(current);
                }
                if (result.ok && prepared) await atHome(() => prepared.afterCommit());
                if (result.ok && 'environmentRemoved' in result && result.environmentRemoved) {
                    await closeRemovedEnvironmentNoticesForHost(host, request.environmentId, request.context.signal);
                }
                return result;
            } catch (error) { return issued ? projectDeploymentTransitionOutcomeUnknownForHost(error) : failure(errorCode(error), error); }
        },
    };
    // Taking an own-server receipt up again says nothing new about it, so what members recorded meanwhile stays.
    const resumesReceipt = ({ state, receiptHeader }: Pick<TransitionRequest, 'state' | 'receiptHeader'>) => state === 'running'
        && receiptHeader.state === 'outcome_unknown' && receiptHeader.operation !== 'teardown';
    type TransitionRequest = Parameters<typeof targetHost.writeTransition>[0];
    // Home stops waiting while this computer is out of reach, which moves the receipt one revision on and
    // changes nothing else. A write that still holds the revision before takes the receipt up again first.
    // A caller that saw the outage and only resumes may also follow what members recorded since.
    const takeUpAfterOutage = async (request: TransitionRequest): Promise<TransitionRequest | null> => {
        const held = request.receiptHeader;
        const resuming = resumesReceipt(request);
        if (!resuming && (!request.content || held.state !== 'queued' && held.state !== 'running')) return null;
        const latest = await readReceiptMetadata(request.environmentId, request.deploymentId, request.context).catch(() => null);
        if (latest?.deployment.state !== 'outcome_unknown' || latest.deployment.cancelRequestedAtMs !== undefined) return null;
        const passed = latest.deployment.revision - request.expectedRevision;
        if (resuming ? passed < 1 : passed !== 1) return null;
        const at = (revision: number) => ({ ...request, expectedRevision: revision, receiptHeader: { ...held, revision } });
        const current = at(latest.deployment.revision);
        if (request.state === 'running') return current;
        // A provider can report its final result after Home released the effect slot.
        if (held.operation === 'deploy' && request.content?.platform) return { ...current, receiptHeader: latest.deployment };
        const running = await targetHost.writeTransition({ ...current, state: 'running', content: undefined });
        return running.ok && running.state === 'running' ? at(running.deploymentRevision) : null;
    };
    const recoverInterruptedReceipt = async (actionId: string,
        input: Readonly<{ serverId: string; environmentId?: string; requestKey?: string }>,
        context: ActionExecutorContext): Promise<ActionExecuteFailure | null> => {
        const environmentId = input.environmentId;
        const operation = deploymentOperationForRootActionV1(actionId);
        if (host.readOperation && operation !== undefined && environmentId !== undefined) {
            try {
                if (input.serverId !== host.serverId) return failure('server_scope_mismatch');
                const identity = readInstallationIdentityIfExistsSync();
                const accountId = context.externalActionExecutionAuthorization?.binding.accountId
                    ?? context.runtimeAccountId ?? readAccountIdFromToken(host.credentials.token);
                if (identity && accountId) {
                    const recovered = await settleInterruptedDeploymentReceiptForHost({ environmentId,
                        accountId, machineId: host.machineId, installationId: identity.installationId, context,
                        operation, requestKey: input.requestKey }, {
                        readOperation: host.readOperation,
                        readReceipt: (header, context) => openDeploymentReceiptForHost(header, context, { open, assertCurrent }),
                        writeTransition: targetHost.writeTransition,
                        readInProgress: () => readReceiptsInProgress(environmentId, context),
                    });
                    if (recovered) return recovered;
                }
            } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
        }
        return null;
    };
    const target = createOwnServerDeploymentTargetForHost({
        ...targetHost,
        managedPostgresBackup: createManagedPostgresBackupPortForHost({
            credentials: host.credentials,
            serverId: host.serverId,
            serverHttpBaseUrl: host.serverHttpBaseUrl,
            machineId: host.machineId,
            get installationId() { return readInstallationIdentityIfExistsSync()?.installationId; },
            acquirePluginRuntimeRegistryLease: host.acquirePluginRuntimeRegistryLease,
        }),
    });
    const injectedTeardown = createDeploymentTeardownExecutor({ ...targetHost, boundary: host.teardownBoundary });
    const readPreparedDeploymentContent = async (request: Readonly<{ input: DeploymentDeployInputV1; context: ActionExecutorContext }>) => {
        try {
            if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
            await assertCurrent(request.context);
            const opened = readDeploymentReceiptArtifactV1(request.input,
                await open(request.input.contentArtifactId, request.context));
            if (!opened.ok) return failure(opened.error, opened);
            await assertCurrent(request.context);
            return { ok: true as const, content: opened.content };
        } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
    };
    /** What a receipt belongs to. Whose Project it is comes from the opened Environment, never from the Home alone. */
    const readReceiptOf = async ({ owner, contentArtifactId }: DeploymentEnvironmentDetailV1['environment'], targetLinkArtifactId: string | null,
        context: ActionExecutorContext) => {
        if (targetLinkArtifactId === null) return refuse('deployment_content_unavailable');
        const accountId = context.externalActionExecutionAuthorization?.binding.accountId ?? readAccountIdFromToken(host.credentials.token);
        if (owner.kind === 'team' || owner.accountId === accountId) return { targetLinkArtifactId };
        const opened = await open(contentArtifactId, context);
        const projectOwner = opened?.encryptionMode === 'plain' ? owner : readArtifactProjectSourceV1(opened?.header)?.owner;
        return { targetLinkArtifactId, ...(projectOwner ? { projectOwner } : {}) };
    };
    const createReceiptCandidate = async ({ environment, content, context, targetLinkArtifactId, assertCurrent: assertCandidateCurrent }: Readonly<{
        environment: DeploymentEnvironmentDetailV1; content: DeploymentContentV1; context: ActionExecutorContext; targetLinkArtifactId: string;
        assertCurrent(): Promise<void>;
    }>) => {
            const binding = context.externalActionExecutionAuthorization?.binding;
            // This preparer also publishes contributed Deploy candidates. Only native
            // Teardown rebuilds its inventory before reopening the reviewed receipt.
            const teardown = 'teardown' in content && binding?.actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1;
            const reviewed = teardown ? binding.deploymentCandidatePublication?.reviewed : undefined;
            if (reviewed) {
                const opened = readDeploymentReceiptArtifactV1(reviewed,
                    await open(reviewed.contentArtifactId, context, candidateArtifactAuthorization(context)));
                if (!opened.ok) return refuse(opened.error);
                // Only the queued observation timestamp is generated again during provider preparation.
                const facts = (value: DeploymentContentV1) => value.platform ? { ...value,
                    platform: { ...value.platform, observation: { ...value.platform.observation, observedAtMs: 0 } } } : value;
                if (!sameStrictJsonValue(facts(opened.content), facts(content), { omitUndefinedObjectMembers: true }))
                    return refuse('approval_stale');
                return reviewed;
            }
            if (teardown && context.presentUserConfirmation?.actionId === binding.actionId
                && context.presentUserConfirmation.reviewedDeploymentInput !== undefined) return refuse('approval_stale');
            const durableContent = stripDurableDeploymentReceiptTextExcerpts(content);
            const receiptOf = await readReceiptOf(environment.environment, targetLinkArtifactId, context);
            const created = await atHome(async () => createDeploymentArtifactForHost({ artifacts, projectSourceId: environment.environment.projectSourceId, environmentId: environment.environment.id, receiptOf,
                owner: environment.environment.owner, async assertCurrent() {
                    await assertCandidateCurrent();
                    await assertEnvironmentContentOwnerCurrent({ environmentId: environment.environment.id, context }, environment.environment.owner);
                }, content: { prepareRecipients: true,
                    ...await candidateIdentity(environment.environment.id, context, 'receipt', environment.environment),
                    header: createDeploymentReceiptArtifactHeaderV1(requireOpenedDeploymentEnvironmentForHost(environment).content.name, durableContent),
                    body: JSON.stringify(durableContent), signal: context.signal, beforeWrite: assertCandidateCurrent,
                    authorizationHeaders: candidateArtifactAuthorization(context),
                } }));
            return { contentArtifactId: created.artifactId, contentHeaderVersion: created.revision.headerVersion,
                contentBodyVersion: created.revision.bodyVersion };
    };
    const contributedTarget = createContributedDeploymentTargetForHost({ ...host,
        readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readAnyReceipt,
        readEnvironmentMetadata, readTargetLink,
        readPreparedDeploymentContent, assertCurrent, writeTransition: targetHost.writeTransition,
        createCandidate: createReceiptCandidate,
    });
    const findTeardownReceipt: Parameters<typeof createDataTeardownForHost>[0]['findReceipt'] = async (input, context) => {
        const result = await storage('deployments.receipts.list', {
            serverId: host.serverId, environmentId: input.environmentId, teardownRequestKey: input.requestKey,
        }, context);
        if ('ok' in result && !result.ok && 'errorCode' in result) return refuse(result);
        const selection = DeploymentReceiptListResultV1Schema.parse(result);
        if (!selection.ok) return refuse(selection.error);
        const [found] = selection.items;
        if (!found) return null;
        if (found.targetLinkId !== input.targetLinkId || found.requestKey !== input.requestKey
            || found.environmentId !== input.environmentId || found.operation !== 'teardown') return refuse('deployment_conflict');
        return targetHostReaders.readAnyReceipt({ environmentId: input.environmentId, deploymentId: found.id, context });
    };
    const ownServerTeardown = createOwnServerTeardownForHost({ ...targetHost, sendChild, findReceipt: findTeardownReceipt,
        captureNativeSetup: host.captureNativeSetup,
        async *readHistoryHeaders(request) {
            yield* readDeploymentReceiptHistoryHeadersForHost(receiptHistoryPages(request, await historyLineage(request)));
        },
        createCandidate: (environment, content, context, targetLinkArtifactId) => createReceiptCandidate({ environment, content, context, targetLinkArtifactId,
            assertCurrent: () => assertCurrent(context) }),
    });
    const dataTeardown = createDataTeardownForHost({ ...host, assertCurrent,
        readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readAnyReceipt,
        writeTransition: targetHost.writeTransition,
        findReceipt: findTeardownReceipt,
        async readContent(input, context) {
            const artifact = await open(input.contentArtifactId, context);
            if (!artifact) return refuse('deployment_content_unavailable');
            const opened = readDeploymentReceiptArtifactV1({ ...input,
                contentHeaderVersion: artifact.revision.headerVersion, contentBodyVersion: artifact.revision.bodyVersion }, artifact);
            return opened.ok ? opened.content : refuse(failure(opened.error, opened));
        },
        createCandidate: (environment, content, context, targetLinkArtifactId) => createReceiptCandidate({ environment, content, context, targetLinkArtifactId,
            assertCurrent: () => assertCurrent(context) }),
    });
    const creationDefaultsHost = (context: ActionExecutorContext): Parameters<typeof prepareDeploymentCreationDefaultsForHost>[1] => {
        const expectedScopeKey = resolveAccountSettingsScopeKey(host.credentials);
        return {
            ...host, accountId: readAccountIdFromToken(host.credentials.token) ?? refuseDeploymentAuthorization('local_account_subject_missing'),
            expectedScopeKey, open, headers,
            async assertCurrent(admittedContext) {
                await assertCurrent(admittedContext);
                if (host.savedSecretOperationContext && (host.savedSecretOperationContext.credentials.token !== host.credentials.token
                    || !await host.savedSecretOperationContext.isCurrent(admittedContext.signal))) return refuse('action_forbidden');
            },
            readAccountSnapshot: () => readDeploymentDefaultsAccountSnapshot({ ...host, expectedScopeKey, signal: context.signal }),
        };
    };
    const readCreationDefaultInputs = (request: DeploymentCreationDefaultRequestForHost) => atHome(() =>
        readDeploymentCreationDefaultInputsForHost(request, creationDefaultsHost(request.context)));
    type CreatePreparation = Awaited<ReturnType<NonNullable<ActionExecutorDeps['prepareDeploymentEnvironmentCreate']>>>;
    type NativeCreatePreparation = Readonly<{ input: import('@happier-dev/protocol').DeploymentEnvironmentCreateInputV1;
        preview: import('@happier-dev/protocol/json/strictJsonValue').JsonValue }> | ActionExecuteFailure | Readonly<{ existingNative: Readonly<{
        environmentId: string; projectSourceId?: string; revision: number; targetLinkId: string;
    }> }>;
    type CreatePreparationRequest = Readonly<{
        input: DeploymentEnvironmentCreateIntentInputV1; context: ActionExecutorContext;
        creationReview?: import('@happier-dev/protocol').DeploymentEnvironmentCreationReviewV1;
        nativeOrigin?: import('@happier-dev/deployments/contracts/v1').DeploymentNativeComposeOriginV1;
    }>;
    function previewTemplateCreateContinuation(plan: PreviewTemplateCreationPlanForHost,
        prepared: import('@happier-dev/protocol').DeploymentEnvironmentCreateInputV1): HostReviewedChildrenPreparationV1 {
        const children: HostReviewedChildrenPreparationV1['children'][number][] = [];
        if (plan.preparations.length || plan.explicitBindings?.length)
            children.push({ action: 'deployments.bindings.set', role: 'preview.bindings' });
        if (plan.backup) children.push({ action: DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1, role: 'preview.backup' });
        return { children,
            executeAdmittedAction: ({ context }) => executePreviewTemplateCreationForHost({ plan, prepared, context }, { ...host, storage }) };
    }
    const readForkCurrentPullRequest: ForkCurrentPullRequestReader = ({ serverId, provenance, sourceEnrollment, context }) =>
        readCurrentGithubPreviewSourceForHost({ credentials: host.installedCredentials ?? host.credentials,
            serverHttpBaseUrl: host.serverHttpBaseUrl, templateRef: { serverId, environmentId: provenance.templateEnvironmentId },
            enrollment: sourceEnrollment, pullRequest: { id: provenance.pullRequestId, number: provenance.pullRequestNumber },
            context,
            acquirePluginRuntimeRegistryLease: host.acquirePluginRuntimeRegistryLease });
    async function preparePreviewCreateContinuation(preview: import('./prepareEnvironmentCreateForHost').EnvironmentCreatePreviewResolution,
        prepared: import('@happier-dev/protocol').DeploymentEnvironmentCreateInputV1,
        content: import('@happier-dev/deployments/contracts/v1').DeploymentEnvironmentContentV1,
        context: ActionExecutorContext, checkCurrentBeforeReview: boolean): Promise<HostReviewedChildrenPreparationV1 | undefined> {
        if (preview.fork) {
            const plan = preview.nativeTemplate ?? { name: content.name, definition: content.definition,
                data: [], preparations: [], selections: [] };
            const domain = preview.domain && preview.provenance ? await readPreviewDomainForHost({ serverId: prepared.serverId,
                templateEnvironmentId: preview.provenance.templateEnvironmentId, selection: preview.domain,
                pullRequestNumber: preview.provenance.pullRequestNumber }, {
                    readMetadata: input => storage('deployments.domains.get', input, context),
                    open: artifactId => open(artifactId, context),
                }) : undefined;
            return prepareForkPreviewCreateForHost({ prepared, content, context, checkCurrentBeforeReview, bindings: plan.explicitBindings,
                ...(domain ? { domain: { ...domain, domainId: preview.domain!.domainId } } : {}) }, { storage,
                readEnvironment: request => readDeploymentEnvironmentForHost(request, { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
                create: request => executePreviewTemplateCreationForHost({ ...request, plan }, { ...host, storage }),
                readCurrentPullRequest: readForkCurrentPullRequest,
            });
        }
        return preview.nativeTemplate ? previewTemplateCreateContinuation(preview.nativeTemplate, prepared) : undefined;
    }
    function previewCreateHost(context: ActionExecutorContext) {
        const defaultsHost = atHome(() => creationDefaultsHost(context));
        return { ...host, assertCurrent: defaultsHost.assertCurrent, resolveRequestHeaders: headers,
            readPreviewTemplate: (request: Readonly<{ environmentId: string; context: ActionExecutorContext; expectedOwner?: ArtifactOwnerV1 }>) =>
                readDeploymentEnvironmentForHost(request, { readMetadata: readEnvironmentMetadata, assertCurrent,
                    open: (id, current) => open(id, current, undefined, request.expectedOwner) }) };
    }
    function prepareEnvironmentCreate(request: CreatePreparationRequest & { nativeOrigin: import('@happier-dev/deployments/contracts/v1').DeploymentNativeComposeOriginV1 }): Promise<NativeCreatePreparation>;
    function prepareEnvironmentCreate(request: CreatePreparationRequest & { nativeOrigin?: undefined }): Promise<CreatePreparation>;
    async function prepareEnvironmentCreate({ input, context, creationReview, nativeOrigin }: CreatePreparationRequest): Promise<CreatePreparation | NativeCreatePreparation> {
        try {
            await requireDefinitionManage(context, 'deployment_access_denied');
            if (input.serverId !== host.serverId) return failure('server_scope_mismatch');
            const reviewedCommitment = creationReview?.definitionCommitment;
            if (input.definition?.from === 'catalogApp') return reviewedCommitment !== undefined
                ? failure('approval_stale') : getTemplates().prepareCreate(input, context, creationReview);
            const defaultsHost = atHome(() => creationDefaultsHost(context));
            const createHost = previewCreateHost(context);
            const admittedPreview = await resolveEnvironmentCreatePreviewForHost({ input, context }, createHost);
            if ('errorCode' in admittedPreview) return admittedPreview;
            const preview = admittedPreview.fork && admittedPreview.provenance && input.preview
                ? { ...admittedPreview, sourceEnrollment: await readForkPreviewSourceEnrollmentForHost({
                    serverId: input.serverId, provenance: admittedPreview.provenance, sourceEnrollment: input.preview.sourceEnrollment,
                    sha: input.preview.headSha, context }, readForkCurrentPullRequest) }
                : admittedPreview;
            const copy = await resolveEnvironmentCreateCopyForHost({ input: preview.input, context }, {
                ...createHost, readMetadata: readEnvironmentMetadata,
                async readDataProvisionDeclaration(source) {
                    const lease = host.acquirePluginRuntimeRegistryLease
                        ? await host.acquirePluginRuntimeRegistryLease() : tryAcquireAuthoritativePluginRuntimeRegistryLease();
                    if (!lease) return null;
                    try {
                        const target = readDeploymentTargetV1(source, lease.registry.contributes.deploymentTargets);
                        if (!target || target.role !== 'data') return null;
                        const reference = target.dataV1?.projects?.provision;
                        const action = reference?.kind === 'plugin' ? parseQualifiedPluginActionId(reference.actionId) : null;
                        const declaration = action ? readResolvedActionContribution(lease.registry.contributes, action) : null;
                        return action && declaration?.definition.inputSchema
                            ? { target, action, inputSchema: declaration.definition.inputSchema } : null;
                    } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.registry_lease.cleanup'); }
                },
            });
            if ('errorCode' in copy) return copy;
            const authored = copy.input;
            const defaults = await atHome(() => prepareDeploymentCreationDefaultsForHost({
                projectSourceId: authored.projectSourceId, newProject: authored.newProject, actionId: 'deployments.environments.create', context,
                explicit: { ...(authored.controllerMachineId === undefined ? {} : { controllerMachineId: authored.controllerMachineId }),
                    ...(authored.buildMachineId === undefined ? {} : { buildMachineId: authored.buildMachineId }),
                    ...(authored.retainPreviousDeployments === undefined ? {} : { retainPreviousDeployments: authored.retainPreviousDeployments }) },
                target: { kind: 'ownServer', machines: authored.firstTargetLink?.machines.map(machine => machine.machineId) ?? [] },
            }, defaultsHost));
            if (nativeOrigin) {
                const existing = await findExistingNativeComposeTargetLinkV1({ machineId: host.machineId, origin: nativeOrigin }, {
                    async list(selection, cursor) {
                        const path = '/v1/deployments/targets/list';
                        const body = { serverId: host.serverId, scope: defaults.projectOwner, selection, ...(cursor ? { cursor } : {}) };
                        const requestHeaders = await artifactAuthorization(context)({ method: 'POST', path, body });
                        const response = await axios.request({ method: 'POST', url: `${normalizeServerHttpBaseUrl(host.serverHttpBaseUrl)}${path}`,
                            data: body, signal: context.signal, validateStatus: () => true, headers: requestHeaders });
                        // A Home refusal is not a list result; keep its typed authorization reason.
                        if (response.status === 401 || response.status === 403) {
                            return refuse(projectUnsignedHomeAuthorizationHttpFailure(response.status));
                        }
                        return DeploymentTargetLinksListResultV1Schema.parse(response.data);
                    },
                    artifact: targetLink => open(targetLink.contentArtifactId, context),
                    ...(context.externalActionExecutionAuthorization ? {} : {
                        artifacts: targetLinks => openMany(targetLinks.map(link => link.contentArtifactId), context),
                    }),
                });
                if (existing) return { existingNative: { environmentId: existing.environment.id,
                    projectSourceId: existing.environment.projectSourceId ?? undefined,
                    revision: existing.environment.revision, targetLinkId: existing.targetLink.id } };
            }
            if (defaults.values.controllerMachineId === undefined) return {
                ok: false, errorCode: 'invalid_parameters',
                error: 'Select a controller Machine: pass controllerMachineId or set the Project default.',
                details: { requiredFact: 'controller_machine', remedy: 'pass_controllerMachineId_or_set_project_default',
                    issues: [{ code: 'custom', path: ['controllerMachineId'] }] },
            };
            const planCreate = createEnvironmentCreatePlannerForHost(createHost);
            // The person's compact Apply can cross two signed requests for review.
            // Keep its definition plan stable until the receiving executor admits its effect.
            const deferred = input.mode !== 'preview' && !authored.preview && !nativeOrigin
                && context.surface === 'ui' && !isSharedRequesterActionV1(context)
                && isHomeAdmittedPresentUserHostInvocation(context, DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1);
            const { telemetry, ...creationValues } = defaults.values;
            const resolved = { ...authored, ...creationValues };
            const plan = await planCreate({ input: resolved, telemetry, projectOwner: defaults.projectOwner,
                context, copy, nativeOrigin, admittedPreview: preview }, deferred || reviewedCommitment !== undefined);
            if ('errorCode' in plan) return plan;
            const definition = input.mode === 'preview' && authored.definition?.from === 'folder' ? authored.definition : undefined;
            if (definition && (resolved.controllerMachineId !== host.machineId
                || resolved.buildMachineId !== undefined && resolved.buildMachineId !== host.machineId)) return failure('target_mismatch');
            const folder = definition ? await previewDeploymentFolderOnHost({
                kind: 'folder', workspaceId: definition.workspaceId, includeEnvFiles: definition.includeEnvFiles, compose: definition.compose,
            }, context, { ...host, assertAuthority: () => assertCurrent(context) }, copy.review) : undefined;
            if (reviewedCommitment !== undefined && (reviewedCommitment !== plan.definitionCommitment
                || !sameStrictJsonValue(creationReview?.creationDefaultsBasis ?? null, defaults.reviewBasis ?? null)))
                return failure('approval_stale');
            const { controllerMachineId: _controller, buildMachineId: _build, ...otherDefaults } = defaults.values;
            const review = (controllerMachineId: string, buildMachineId: string | undefined, definitionCommitment?: string) =>
                normalizeStrictJsonValue({ environmentName: plan.content.name, creationDefaults: { values: { ...otherDefaults, controllerMachineId,
                    ...(buildMachineId === undefined ? {} : { buildMachineId }) }, sources: defaults.sources },
                    ...(defaults.reviewBasis ? { creationDefaultsBasis: defaults.reviewBasis } : {}),
                    ...(definitionCommitment ? { definitionCommitment } : {}),
                    ...(plan.content.definition.kind === 'repository' && plan.content.definition.railpack !== undefined
                        ? { buildStrategy: { kind: 'railpack', overrides: plan.content.definition.railpack, bindingPhases: [] } } : {}),
                    ...(copy.review ? { copy: copy.review } : {}),
                    ...(folder ? { folder } : {}),
                    ...(preview.provenance && preview.templateEnvironmentName ? { previewCreate: {
                        projectName: defaults.projectName, environmentName: preview.templateEnvironmentName,
                        pullRequestNumber: preview.provenance.pullRequestNumber,
                        ...(authored.preview?.pullRequestTitle ? { pullRequestTitle: authored.preview.pullRequestTitle } : {}),
                    } } : {}) });
            if (deferred) {
                if (!plan.definitionCommitment) return failure('invalid_action_output');
                const preview = review(defaults.values.controllerMachineId, resolved.buildMachineId, plan.definitionCommitment);
                return { input: resolved, preview,
                    hostReviewedChildren: { children: copy.copyPlan ? copyEnvironmentChildren(copy.copyPlan) : [],
                    async executeAdmittedAction({ context }) {
                        const prepared = await plan.publish(context);
                        if ('errorCode' in prepared) return prepared;
                        const result = await deps.deploymentAction!(DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1, prepared,
                            context, DeploymentEnvironmentCreationReviewV1Schema.parse(preview));
                        if (!result) return failure('invalid_action_output');
                        if ('errorCode' in result && 'ok' in result && !result.ok) return result;
                        const created = DeploymentEnvironmentCreateResultV1Schema.parse(result);
                        return created.ok ? { ok: true, result: created } : failure(created.error, created);
                    } } };
            }
            const prepared = await plan.publish(context);
            if ('errorCode' in prepared) return prepared;
            const hostReviewedChildren = await preparePreviewCreateContinuation(preview, prepared, plan.content, context, false);
            const selected = hostReviewedChildren?.input === undefined ? prepared
                : DeploymentEnvironmentCreateInputV1Schema.parse(hostReviewedChildren.input);
            return { input: selected, ...(hostReviewedChildren ? { hostReviewedChildren } : {}),
                preview: review(selected.controllerMachineId, selected.buildMachineId) };
        } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
    }
    const dispatchReceipt: NonNullable<Parameters<typeof createCliDeploymentActionDeps>[0]['dispatchReceipt']> = async request => {
        let providerTeardownReceipt: DeploymentReceiptDetailV1 | undefined;
        let admittedTeardownReceipt: DeploymentReceiptDetailV1 | undefined;
        const domainWarnings: DeploymentNativeCleanupWarningV1[] = [];
        if (request.actionId === 'deployments.teardown') {
            let receipt = await targetHostReaders.readAnyReceipt({ environmentId: request.input.environmentId,
                deploymentId: request.receipt.deploymentId, context: request.context });
            const resumed = await resumeDeploymentTeardownReceiptForHost({ request, receipt, writeTransition: targetHost.writeTransition });
            if (resumed) {
                if (!resumed.ok) return resumed;
                receipt = await targetHostReaders.readAnyReceipt({ environmentId: request.input.environmentId,
                    deploymentId: receipt.deployment.id, context: request.context });
            }
            // Native step proofs are written only after Domain retirement settles.
            // Resume from that recorded progress instead of re-entering its owner.
            if (receipt.deployment.state !== 'succeeded' && receipt.deployment.state !== 'cancelled'
                && !receipt.content.teardown?.proofs.length && receipt.deployment.state !== 'outcome_unknown') {
                request.context.signal?.throwIfAborted();
                const retirement = await domainActions.retireEnvironment({ ...request.input,
                    deploymentId: receipt.deployment.id }, request.context, domainWarnings);
                if (retirement) {
                    const details = projectDeploymentFailureRecoveryV1(isRecord(retirement.details) ? retirement.details : {});
                    const domain = details.domainHostname ?? details.domainId;
                    const saved = await targetHost.writeTransition({ environmentId: request.input.environmentId,
                        deploymentId: receipt.deployment.id, receiptHeader: receipt.deployment,
                        expectedRevision: receipt.deployment.revision, state: 'failed', context: request.context,
                        content: { ...receipt.content, failure: { code: retirement.errorCode, phase: 'cleanup',
                            remedy: `Domain ${domain}: ${details.remedy}`,
                            ...(retirement.failureCause ? { failureCause: retirement.failureCause } : {}),
                            ...(retirement.effectAttempted === undefined ? {} : { effectAttempted: retirement.effectAttempted }) } } });
                    return saved.ok ? retirement : { ...retirement,
                        ...(saved.failureCause ? { failureCause: saved.failureCause } : {}) };
                }
            }
            if (DeploymentDataTeardownContentV1Schema.safeParse(receipt.content).success) return dataTeardown.execute(request, receipt);
            if (DeploymentProviderTeardownContentV1Schema.safeParse(receipt.content).success) providerTeardownReceipt = receipt;
            admittedTeardownReceipt = receipt;
        }
        const environment = await readEnvironmentMetadata({ environmentId: request.input.environmentId, context: request.context });
        const link = environment.targetLinks.find(item => item.id === request.input.targetLinkId);
        if (!link) return failure('target_mismatch');
        if (providerTeardownReceipt && link.role === 'data') return dataTeardown.executeProject(request, providerTeardownReceipt, link);
        if (link.source.kind === 'plugin') {
            const result = await contributedTarget.execute(request, {
                environment: environment.environment, link, receipt: providerTeardownReceipt,
            });
            if (!('pendingPlatformReceipt' in result)) return result;
            const { context } = request;
            const initial = result.pendingPlatformReceipt;
            const serverId = context.externalActionExecutionAuthorization?.binding.serverIdentityId
                ?? context.serverIdentityId ?? host.serverId;
            const observeReceipt = async (callerSignal?: AbortSignal) => {
                const combinedSignal = combinePlatformObservationSignals(context.signal, callerSignal);
                return await result.observePending(combinedSignal ? { ...context, signal: combinedSignal } : context);
            };
            const releaseObservation = retainPlatformDeploymentObservationForHost([
                { serverId: host.serverId, environmentId: initial.environmentId, deploymentId: initial.deploymentId },
                ...(serverId === host.serverId ? [] : [{ serverId, environmentId: initial.environmentId, deploymentId: initial.deploymentId }]),
            ], {
                observerPluginId: DEPLOYMENT_RECEIPT_EVENT_REFS_V1.failed.pluginId,
                context,
                readReceipt: async callerSignal => {
                    const combinedSignal = combinePlatformObservationSignals(context.signal, callerSignal);
                    return await storage('deployments.receipts.get', {
                        serverId: host.serverId, environmentId: initial.environmentId, deploymentId: initial.deploymentId,
                    }, combinedSignal ? { ...context, signal: combinedSignal } : context);
                },
                observeReceipt,
            });
            try {
                return await waitForPlatformDeploymentReceiptForHost({
                    serverId, initial, context, events: result.events, statusIntervalMs: result.statusIntervalMs,
                }, {
                    readReceipt: async signal => (await readReceiptMetadata(initial.environmentId, initial.deploymentId, { ...context, signal })).deployment,
                    readEnvironmentRevision: async () => (await readEnvironmentMetadata({ environmentId: initial.environmentId, context })).environment.revision,
                    observeReceipt,
                });
            } catch (error) {
                return { ...projectDeploymentException(error, { signal: context.signal }), effectAttempted: true as const };
            } finally {
                releaseObservation();
            }
        }
        if (request.actionId !== 'deployments.teardown') {
            return target.execute(request, () => targetHostReaders.readEnvironment({
                environmentId: request.input.environmentId, context: request.context,
            }, environment));
        }
        const openedEnvironment = await targetHostReaders.readEnvironment({ environmentId: request.input.environmentId,
            targetLinkId: request.input.targetLinkId, context: request.context }, environment);
        const nativeReceipt = admittedTeardownReceipt ? narrowNativeReceipt(admittedTeardownReceipt) : undefined;
        const removed = await (host.teardownBoundary ? injectedTeardown(request, openedEnvironment, nativeReceipt)
            : ownServerTeardown.execute(request, openedEnvironment, nativeReceipt));
        return !domainWarnings.length || !removed.ok || 'kind' in removed ? removed
            : { ...removed, nativeCleanupWarnings: [...domainWarnings, ...removed.nativeCleanupWarnings ?? []] };
    };
    const platformVariables = createPlatformVariablesForHost({ withTargetRole: contributedTarget.withTargetRole,
        readEnvironment: targetHostReaders.readEnvironment });
    const dataRoleBindings = createOwnServerDataRoleBindingsForHost({ ...targetHost, open, sendChild,
        assertCurrent: assertHttpAuthority, ensureServiceObservations: host.ensureServiceObservations });
    const storageDeps = createCliDeploymentActionDeps({ serverHttpBaseUrl: host.serverHttpBaseUrl, openLinkArtifact: open,
        admitAccount: async (serverId, context) => {
            if (serverId !== host.serverId) return failure('server_scope_mismatch');
            await assertHttpAuthority(context); return null;
        },
        resolveRequestHeaders: headers,
        prepareEnvironment: createPrepareEnvironmentContentForHost({ ...host, accountArtifacts: artifacts, resolveRequestHeaders: headers,
            listEnvironments: (input, context) => storage('deployments.environments.list', input, context) }),
        prepareBindings: createPrepareDeploymentBindingsForHost({ ...host, resolveRequestHeaders: headers, preparePlatformBindings: platformVariables.sync,
            readProjectRepository,
            readRunningDeployment: ({ environmentId, context }) => readRunningDeploymentForHost({
                readInProgress: () => readReceiptsInProgress(environmentId, context),
                async readActiveDeploymentId() {
                    const { environment, targetLinks } = await readEnvironmentMetadata({ environmentId, context });
                    return targetLinks.find(link => link.id === environment.runtimeTargetLinkId)?.activeDeploymentId;
                },
                readReceipt: deploymentId => targetHostReaders.readReceipt({ environmentId, deploymentId, context }),
            }),
            prepareDataRoleBindings: dataRoleBindings.prepare }),
        async admitTeardown(input: DeploymentTeardownInputV1, context: ActionExecutorContext, onSubject) {
            const dataAdmission = await dataTeardown.admit(input, context);
            if (dataAdmission) return 'errorCode' in dataAdmission ? dataAdmission : null;
            await assertCurrent(context);
            const artifact = await open(input.contentArtifactId, context);
            if (!artifact) return failure('deployment_content_unavailable');
            const initial = artifact.revision.headerVersion === input.contentHeaderVersion
                && artifact.revision.bodyVersion === input.contentBodyVersion;
            const opened = readDeploymentReceiptArtifactV1({ ...input,
                contentHeaderVersion: artifact.revision.headerVersion,
                contentBodyVersion: artifact.revision.bodyVersion }, artifact);
            if (!opened.ok) return failure(opened.error, opened);
            const intent = opened.content.teardown;
            // A changed head is only a retry candidate. Storage must resolve the
            // original requestKey and Artifact identity; new stale references
            // cannot pass storage admission. Execution then reads its pinned ref.
            const environment = await targetHostReaders.readEnvironment({ environmentId: input.environmentId,
                targetLinkId: input.targetLinkId, context });
            onSubject?.(environment.content.name, {
                kind: 'deploymentEnvironment',
                serverId: environment.environment.serverId,
                environmentId: environment.environment.id,
                projectSourceId: environment.environment.projectSourceId,
            });
            const link = environment.targetLinks.find(item => item.targetLink.id === input.targetLinkId)?.targetLink;
            const providerTeardown = link?.source.kind === 'plugin'
                && DeploymentProviderTeardownContentV1Schema.safeParse(opened.content).success;
            const retained = providerTeardown ? null : await findTeardownReceipt(input, context);
            const retainedIntent = retained?.deployment.operation === 'teardown'
                && retained.deployment.contentArtifactId === input.contentArtifactId;
            // Provider receipts have no native completion inventory. Storage
            // resolves their original requestKey without reading native history.
            // Native completion requires the installation-signed transition owner.
            if (initial && intent?.proofs.length && !retainedIntent) return failure('deployment_invalid');
            if (!host.teardownBoundary && !providerTeardown) {
                const denied = await ownServerTeardown.admit(environment, input.targetLinkId, opened.content, input, context, retainedIntent);
                if (denied) return denied;
            }
            if (!intent || !link || intent.reason !== input.reason || intent.targetLinkRevision !== input.expectedTargetLinkRevision
                || !isDeepStrictEqual(intent.machines.map(member => member.machineId), input.machines ?? link.machines)
                || intent.machines.some(member => !link.members.some(current => current.machineId === member.machineId
                    && current.installationId === member.installationId))) return failure('deployment_conflict');
            return null;
        },
        dispatchReceipt,
    });
    async function readRuntimeLinkTarget(source: DeploymentTargetLinkCreateIntentInputV1['source']) {
        const lease = host.acquirePluginRuntimeRegistryLease
            ? await host.acquirePluginRuntimeRegistryLease() : tryAcquireAuthoritativePluginRuntimeRegistryLease();
        if (!lease) return null;
        try { return readDeploymentTargetV1(source, lease.registry.contributes.deploymentTargets); }
        finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.registry_lease.cleanup'); }
    }
    const failureEnrollment = createPlatformFailureEnrollmentForHost({ ...host,
        readEnvironment: targetHostReaders.readEnvironment });
    const previewEnrollment = createPreviewEnrollmentForHost({ ...host,
        async readProjectName(projectSourceId, context) {
            const source = await publicationSources.projectSourcesRead!({ serverId: host.serverId, sourceId: projectSourceId }, context);
            return source.ok ? source.source.name : undefined;
        },
        listEnvironments: (input, context) => storage('deployments.environments.list', input, context),
        readEnvironment: request => readDeploymentEnvironmentForHost(request, {
            readMetadata: readEnvironmentMetadata, open, assertCurrent,
        }) });
    /** Every later step of a preview acts on the Environment Create answered with. A repeated Create answers with the first one,
     * so its content decides, not its id. */
    async function requireCreatedPreview(prepared: import('@happier-dev/protocol').DeploymentEnvironmentCreateInputV1,
        environmentId: string, context: ActionExecutorContext): Promise<void> {
        const artifact = await open(prepared.contentArtifactId, context);
        const created = await readDeploymentEnvironmentForHost({ environmentId, context }, {
            readMetadata: readEnvironmentMetadata, assertCurrent,
            open: async (id, current) => id === prepared.contentArtifactId ? artifact : open(id, current) });
        const authored = readDeploymentEnvironmentContentForHost({ ...prepared, owner: created.environment.owner }, artifact, context);
        if (!authored.ok) return refuseDeploymentArtifactRead(authored);
        if (!isPreviewOfPreparedPullRequestForHost(authored.content, created.content)) return refuse('target_mismatch');
    }
    const storage: NonNullable<ActionExecutorDeps['deploymentAction']> = async (actionId, input, context, creationReview) => {
        const result = await storageDeps.deploymentAction!(actionId, input, context, creationReview);
        // A removal without a teardown receipt settles here; a receipt's removal settles in its transition.
        if ((actionId === DEPLOYMENT_ENVIRONMENT_DELETE_ACTION_ID_V1
            || actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && 'nothingDeployed' in result)
            && 'ok' in result && result.ok && 'environmentId' in result && result.environmentId) {
            await closeRemovedEnvironmentNoticesForHost(host, result.environmentId, context.signal);
        }
        if (actionId === 'deployments.targets.link' && 'ok' in result && result.ok && 'targetLinkId' in result) {
            const linked = DeploymentActionOutputSchemasV1['deployments.targets.link'].parse(result);
            const scope = DeploymentActionInputSchemasV1['deployments.targets.link'].parse(input);
            if (linked.ok) return failureEnrollment.completeLink(linked, scope, context);
        }
        if (actionId === 'deployments.environments.update' && 'ok' in result && result.ok) {
            const updated = DeploymentActionOutputSchemasV1[actionId].parse(result);
            if (updated.ok) return previewEnrollment.completeUpdate(updated, DeploymentActionInputSchemasV1[actionId].parse(input), context);
        }
        if (actionId === 'deployments.environments.create' && 'contentArtifactId' in input && 'preview' in input && input.preview
            && 'ok' in result && result.ok) {
            const created = DeploymentEnvironmentCreateResultV1Schema.parse(result);
            if (created.ok) await requireCreatedPreview(DeploymentEnvironmentCreateInputV1Schema.parse(input), created.environmentId, context);
        }
        return result;
    };
    const domainHost: Parameters<typeof createOwnServerDomainActions>[0] = { ...host,
        storage, headers, dispatch: sendChild,
        open: (id, context, effectActionId) => open(id, context, artifactAuthorization(context, effectActionId)),
        readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readReceipt, readInstallation,
        readTelemetryCollectorPlacement,
        async createContent(content, { owner, projectSourceId }, context) {
            const binding = context.externalActionExecutionAuthorization?.binding;
            const reviewedChild = readHostAdmittedReviewedChildV1(context);
            const native = reviewedChild?.deploymentNativeAdmission ?? binding?.deploymentNativeAdmission;
            if (!binding || !isDeploymentDomainNativeAdmissionV1(native) || !native.authoredMetadataDigest)
                throw createActionExecuteFailureError({ ok: false, errorCode: 'action_forbidden', error: 'action_forbidden' });
            const created = await atHome(() => createDeploymentArtifactForHost({ artifacts, owner, projectSourceId, environmentId: native.environmentId, publication: 'create',
                assertCurrent: async () => { context.signal?.throwIfAborted(); },
                content: { artifactId: createDeploymentDomainContentArtifactIdV1({ ...binding, deploymentNativeAdmission: native,
                    ...(reviewedChild ? { reviewedChild } : {}) }),
                    header: { kind: DEPLOYMENT_DOMAIN_ARTIFACT_KIND_V1, ...(content.hostname ? { title: content.hostname } : {}) }, body: JSON.stringify(content),
                    signal: context.signal, beforeWrite: async () => { context.signal?.throwIfAborted(); },
                    authorizationHeaders: artifactAuthorization(context, native.actionId) } }));
            return { contentArtifactId: created.artifactId, contentHeaderVersion: created.revision.headerVersion,
                contentBodyVersion: created.revision.bodyVersion };
        },
        persistPreparedContent: createOwnServerDomainContentWriter({ serverId: host.serverId,
            serverHttpBaseUrl: host.serverHttpBaseUrl, artifacts, headers }) };
    const prepareContributedDomain = createContributedDomainActionsForHost({ ...domainHost, artifacts,
        readEnvironmentMetadata, target: contributedTarget });
    const domainDnsActions = createDomainDnsActionsForHost(domainHost);
    // Its check can't read a removed address any more, so no later reading closes its alert.
    const settleRemovedDomain = (domain: Readonly<{ id: string; environmentId: string }>, signal: AbortSignal | undefined) =>
        closeRemovedEnvironmentNoticesForHost(host, domain.environmentId, signal, domain.id);
    const domainActions = createOwnServerDomainActions({ ...domainHost, retireProviderDomain: prepareContributedDomain.retire, settleRemovedDomain,
        settleProviderDomain: createDeploymentProviderDomainSettlementForHost({ ...domainHost, artifacts }) });
    const readRepositoryWorkspaceRows: CliAdmittedProjectRowsReader = (selection, signal, context, effectActionId) => atHome(() =>
        readProjectAccountRows(context?.externalActionExecutionAuthorization
            ? { authorization: context.externalActionExecutionAuthorization, effectActionId: effectActionId
                ?? context.externalActionExecutionAuthorization.binding.actionId, serverId: host.serverId, selection, signal }
            : { credentials: host.credentials, serverId: host.serverId, selection, signal }));
    const sharedRepositoryWorkspace = { readWorkspaceRows: readRepositoryWorkspaceRows,
        readSource: publicationSources.projectSourcesRead! };
    // Every repository effect of a reviewed composition stays inside its admitted checkout.
    const repositoryFiles = (cwd: string, context: ActionExecutorContext): RepositoryFilesPullRequestHost =>
        createAdmittedCheckoutRepositoryFiles({ root: cwd, context, ...(host.scmRegistry ? { registry: host.scmRegistry } : {}),
            resolveRemovalRuntime: host.resolveRepositoryRemovalRuntime });
    const createMoveToRepository = () => createDeploymentMoveToRepositoryForHost({ ...host, assertCurrent, requireDefinitionManage,
        ...sharedRepositoryWorkspace, repositoryFiles,
        // A definition Move consumes only Environment content; Home admits no target-link reads for it.
        readEnvironment: request => readDeploymentEnvironmentForHost(request, { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
        updateSource: publicationSources.projectSourcesUpdate,
        async acceptWorkspace(workspace, source, repository, context) {
            const mutate = createProjectAccountSnapshotMutation(context.externalActionExecutionAuthorization
                ? { authorization: context.externalActionExecutionAuthorization,
                    effectActionId: context.externalActionExecutionAuthorization.binding.actionId, serverId: host.serverId }
                : { credentials: host.credentials, serverId: host.serverId });
            const accepted = await atHome(() => mutate(snapshot => ({ ...snapshot,
                workspaceRefs: materializeWorkspaceRefForMachineRoot(snapshot.workspaceRefs, {
                    serverId: workspace.serverId, machineId: workspace.machineId, rootPath: workspace.rootPath,
                    repositoryIdentity: repository, source: { sourceId: source.id, revision: source.revision },
                    nowMs: workspace.createdAtMs, createId: () => workspace.id,
                }).workspaceRefs,
            }), context.signal));
            if (accepted.status !== 'applied' && accepted.status !== 'unchanged')
                throw createActionExecuteFailureError({ ok: false, errorCode: `project_account_rows_${accepted.status}`, error: `project_account_rows_${accepted.status}` });
        },
        async createContent(content, kind, context, { owner, projectSourceId, id: environmentId }) {
            const binding = context.externalActionExecutionAuthorization?.binding;
            const created = await atHome(() => createDeploymentArtifactForHost({ artifacts, owner, projectSourceId, environmentId, publication: 'create',
                assertCurrent: async () => { context.signal?.throwIfAborted(); }, content: {
                    ...(binding ? { artifactId: createDeploymentEnvironmentContentArtifactIdV1({ ...binding, environmentId }) } : {}), header: { kind,
                    title: DeploymentEnvironmentContentV1Schema.parse(content).name }, body: JSON.stringify(content),
                    signal: context.signal, beforeWrite: async () => { context.signal?.throwIfAborted(); },
                    authorizationHeaders: artifactAuthorization(context) } }));
            return { contentArtifactId: created.artifactId, contentHeaderVersion: created.revision.headerVersion,
                contentBodyVersion: created.revision.bodyVersion };
        } });
    let templates: ReturnType<typeof createDeploymentTemplateInstantiationForHost> | undefined;
    const getTemplates = (): ReturnType<typeof createDeploymentTemplateInstantiationForHost> =>
        templates ??= createDeploymentTemplateInstantiationForHost({ ...host, storage, headers, assertCurrent, readInstallation,
        sharedRepositoryWorkspace, repositoryFiles,
        async deploy(input, context, admittedTemplateSource) {
            const prepared = await deps.prepareDeploymentAction({ actionId: 'deployments.deploy', input, context, admittedTemplateSource });
            if ('errorCode' in prepared) return prepared;
            if ('observePendingOperation' in prepared) {
                const observed = await prepared.observePendingOperation(context);
                return observed.ok ? DeploymentReceiptResultV1Schema.parse(observed.result) : observed;
            }
            if (!context.hostReviewedChild) return failure('credential_scope_denied');
            const deployed = await context.hostReviewedChild.invoke({ action: 'deployments.deploy', role: 'template.deploy',
                input: normalizeStrictJsonValue(prepared.input) });
            return deployed.ok ? DeploymentReceiptResultV1Schema.parse(deployed.result) : deployed;
        },
        readEnvironment: targetHostReaders.readEnvironment,
        readCreationDefaultInputs,
        createSecretAnchor: async (owner, environmentId, context) => createEnvironmentSecretAnchorForHost({ credentials: host.credentials, owner, environmentId,
            mode: await atHome(() => artifacts.readCreateMode({ signal: context.signal, authorizationHeaders: artifactAuthorization(context) })) }),
        async createContent(content, kind, context, authority, slot, environmentId) {
            // A signed Template Apply or Environment Create root publishes create-only ids bound to its invocation.
            const binding = context.externalActionExecutionAuthorization?.binding;
            const operation = binding ? deploymentPreparationOperationForActionV1(binding.actionId) : undefined;
            const artifactId = binding && (operation === 'template' || operation === 'create')
                ? createDeploymentPreparationContentArtifactIdV1(binding, slot) : undefined;
            const created = await atHome(() => createDeploymentArtifactForHost({ artifacts, owner: authority.owner, environmentId,
                projectSourceId: authority.projectSourceId ?? newProjectSourceIdV1(environmentId),
                ...(artifactId === undefined ? {} : { publication: 'create' as const }),
                assertCurrent: async () => { context.signal?.throwIfAborted(); }, content: {
                    ...(artifactId === undefined ? {} : { artifactId }), header: { kind,
                    title: kind === DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 ? DeploymentEnvironmentContentV1Schema.parse(content).name : 'Deployment content' },
                    body: JSON.stringify(content), signal: context.signal, beforeWrite: authority.assertCurrent,
                    authorizationHeaders: artifactAuthorization(context) } }));
            return { contentArtifactId: created.artifactId, contentHeaderVersion: created.revision.headerVersion,
                contentBodyVersion: created.revision.bodyVersion };
        } });
    const domainNative = createOwnServerDomainNative({ ...host,
        readMachine: (machineId, options) => readOwnMachine(machineId, options?.signal),
        open, readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readReceipt });
    const deploymentChild = createDaemonDeploymentChildExecutor(targetHost, { target, open, storage, assertCurrent, domainNative,
        async prepareEnvironmentRead(request) {
            const metadata = await readEnvironmentMetadata(request);
            return () => targetHostReaders.readEnvironment(request, metadata);
        },
        snapshot: nativeSnapshot.executeChild,
        dataRole: dataRoleBindings.executeChild,
        teardown: ownServerTeardown.executeNative,
        prepareCandidate: (request, observedEnvironment): Promise<DaemonDeploymentCandidateResult> => deps.prepareDeployCandidate(request, observedEnvironment) });
    const nativeReads = createOwnServerDeploymentReads({ ...targetHost, readEnvironmentMetadata,
        readRetentionHeaders: targetHostReaders.readRetentionHeaders,
        referenceReads: {
            host: { credentials: host.credentials, machineId: host.machineId, serverId: host.serverId,
                serverHttpBaseUrl: host.serverHttpBaseUrl, readMachine: (machineId, options) => readOwnMachine(machineId, options?.signal) },
            async readEnvironment(request, admitted) {
                const detail = await readDeploymentEnvironmentForHost(request, {
                    readMetadata: admitted ? async () => ({ ok: true, environment: admitted.environment, targetLinks: [admitted.link] }) : readEnvironmentMetadata,
                    open, async assertCurrent(context) { context.signal?.throwIfAborted(); },
                });
                return { ...detail, targetLinks: detail.targetLinks.map(targetLink => ({ targetLink })) };
            },
        },
        async openReceipt(deployment, context) {
            const receipt = await openReceipt(deployment, context);
            return { ...receipt, content: DeploymentOwnServerContentV1Schema.parse(receipt.content) };
        },
        assertCurrent: assertHttpAuthority,
        ensureServiceObservations: host.ensureServiceObservations });
    const admitPreview = async (rawEnvironment: DeploymentEnvironmentDetailV1, context: ActionExecutorContext, sha?: string) => {
        if (rawEnvironment.environment.purpose !== 'preview') return;
        const environment = requireOpenedDeploymentEnvironmentForHost(rawEnvironment);
        const admittedRoot = readHostAdmittedReviewedParentV1(context.hostReviewedChild) ?? readHostAdmittedReviewedRootV1(context);
        if (admittedRoot?.actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1) {
            await admitForkPreviewDeploymentForHost({ environment, context, sha }, artifactId => open(artifactId, context));
            return;
        }
        const templateEnvironmentId = environment.environment.previewTemplateEnvironmentId;
        if (!templateEnvironmentId) return refuse('deployment_content_unavailable');
        const admission = await admitPreviewEnvironmentForHost({ content: environment.content, templateEnvironmentId }, {
            readTemplate: environmentId => readDeploymentEnvironmentForHost({ environmentId, context }, {
                readMetadata: readEnvironmentMetadata, open, assertCurrent,
            }),
        });
        if (admission.fork) await admitForkPreviewDeploymentForHost({ environment, context, sha }, artifactId => open(artifactId, context));
    };
    const readCompactPending = (input: import('@happier-dev/protocol').DeploymentDeployIntentInputV1,
        context: ActionExecutorContext) => readCompactPendingDeploymentRecovery({ input, context,
        scope: { accountId: context.externalActionExecutionAuthorization?.binding.accountId ?? '', machineId: host.machineId },
        custody: { serverId: host.serverId, installationId: readInstallationIdentityIfExistsSync()?.installationId ?? '' },
        read: () => readEnvironmentMetadata({ environmentId: input.environmentId, context }),
        readResource: artifactId => atHome(() => artifacts.readForUpdate(artifactId, { signal: context.signal,
            prepareRecipients: false, includeSharedAudience: false, authorizationHeaders: artifactAuthorization(context) })),
        assertCurrent: () => assertCurrent(context),
    });
    const hasControllerPreparationAdmission = (context: ActionExecutorContext, environment: DeploymentEnvironmentDetailV1) =>
        readRequesterAccountActionContext(context.externalActionExecutionAuthorization)?.deploymentChild?.kind === 'prepare'
        && context.externalActionExecutionAuthorization?.binding.machineId === environment.environment.controllerMachineId;
    const prepareDeploymentUrlFacts = async (request: Readonly<{ environmentId: string; targetLinkId: string;
        context: ActionExecutorContext; sourceIntent?: DeploymentSourceIntentV1 }>, content: OpenedDeploymentEnvironmentDetailV1['content']) => {
        const selected = request.context.invocationServices;
        const sources = content.bindings.map(binding => binding.source);
        if (content.previewProvenance || selected?.deploymentPreviewDomain) {
            const previewDomain = selected?.deploymentPreviewDomain ?? await preparePreviewDomainFactForHost({
                serverId: host.serverId, provenance: content.previewProvenance, sources,
            }, {
                readTemplate: environmentId => targetHostReaders.readEnvironment({ environmentId, context: request.context }),
                readDomain: input => targetHost.readPreviewDomain!({ ...input, context: request.context }),
            });
            return previewDomain ? { previewDomain } : {};
        }
        const definition = request.sourceIntent ?? content.definition;
        const primaryService = definition.kind === 'repository' || definition.kind === 'folder'
            ? definition.compose?.primaryService : definition.primaryService;
        const domainUrlFacts = selected?.deploymentDomainUrlFacts ?? await readDeploymentDomainUrlFactsForHost({
            serverId: host.serverId, environmentId: request.environmentId, targetLinkId: request.targetLinkId,
            sources, primaryService, signal: request.context.signal,
            open: id => open(id, request.context),
            ...(request.context.externalActionExecutionAuthorization ? {} : { openMany: (ids: readonly string[]) => openMany(ids, request.context) }),
            list: async (query, signal) => {
                const loaded = await storage('deployments.domains.list', query, { ...request.context, signal });
                if (isActionExecuteFailure(loaded)) return refuse(loaded);
                return DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(loaded);
            },
            get: async query => {
                const loaded = await storage('deployments.domains.get', query, request.context);
                if (isActionExecuteFailure(loaded)) return refuse(loaded);
                return DeploymentActionOutputSchemasV1['deployments.domains.get'].parse(loaded);
            },
        });
        return domainUrlFacts ? { domainUrlFacts } : {};
    };
    const admitCandidateRequest = async (request: DaemonDeploymentCandidateRequest,
        observedEnvironment?: OpenedDeploymentEnvironmentDetailV1): Promise<OpenedDeploymentEnvironmentDetailV1 | undefined> => {
        let environment = observedEnvironment;
        if (readRequesterAccountActionContext(request.context.externalActionExecutionAuthorization)?.deploymentChild?.kind === 'prepare') {
            environment ??= await targetHostReaders.readEnvironment(request);
            // Only the Environment controller admitted the requester's source
            // role. Other originating hosts consume the receiver's own grant.
            if (hasControllerPreparationAdmission(request.context, environment)) return environment;
        }
        const role = await definitionRole(request.context);
        if (role === 'use' && (request.sourceIntent !== undefined || request.sha !== undefined
            || request.sourceMethod !== undefined || request.services !== undefined)) return refuse('action_forbidden');
        return environment;
    };
    const prepareAdmittedDeployCandidate = async (originalRequest: DaemonDeploymentCandidateRequest,
        observedEnvironment?: OpenedDeploymentEnvironmentDetailV1): Promise<DaemonDeploymentCandidateResult> => {
        try {
            const sourceIntent = originalRequest.sourceIntent ? structuredClone(originalRequest.sourceIntent) : undefined;
            await assertCurrent(originalRequest.context);
            const environment = observedEnvironment ?? await targetHostReaders.readEnvironment(originalRequest);
            const controllerAdmitted = hasControllerPreparationAdmission(originalRequest.context, environment);
            // Other originating hosts cannot lend the controller's admission.
            if (!controllerAdmitted) {
                requireDeploymentSecretScope(environment);
                await admitPreview(environment, originalRequest.context, originalRequest.sha);
            }
            const targetLinkId = originalRequest.targetLinkId ?? environment.environment.runtimeTargetLinkId;
            if (!targetLinkId) return failure('target_mismatch');
            const request = { ...originalRequest, targetLinkId };
            const selectedLink = environment.targetLinks.find(item => item.targetLink.id === targetLinkId)?.targetLink;
            if (!selectedLink) return failure('target_mismatch');
            if (selectedLink.source.kind === 'plugin') return request.services ? failure('unsupported_action')
                : await contributedTarget.prepareCandidate(request, environment);
            if (!controllerAdmitted && !environment.environment.capabilities.deploy) return failure('deployment_access_denied');
            if (request.sourceMethod !== undefined) return failure('unsupported_action');
            const builder = requireOwnServerDeploymentBuildMachine(environment.environment.buildMachineId);
            const link = selectedLink;
            const machineResults = link.members.map(pendingMemberResult);
            const assertCandidateCurrent = () => assertCurrent(request.context);
            const urlFacts = await prepareDeploymentUrlFacts(request, environment.content);
            if (builder !== host.machineId) {
                const response = await sendChild(DeploymentChildRpcV1Schema.parse({ v: 1, kind: 'prepare',
                    ...urlFacts,
                    actionId: 'deployments.deploy', input: { serverId: host.serverId, environmentId: request.environmentId,
                        targetLinkId: request.targetLinkId,
                        ...(sourceIntent ? { sourceIntent } : {}), ...(request.sha ? { sha: request.sha } : {}),
                        ...(request.requestKey ? { requestKey: request.requestKey } : {}),
                        ...(request.onFailure ? { onFailure: request.onFailure } : {}),
                        ...(request.services ? { services: request.services } : {}),
                        ...(request.whenBusy ? { whenBusy: request.whenBusy } : {}) }, machineId: builder,
                    installationId: await readInstallation(builder, request.context), expectedRevision: environment.environment.revision,
                    expectedTargetLinkRevision: link.revision }), request.context);
                if (response && typeof response === 'object' && 'errorCode' in response && typeof response.errorCode === 'string') return failure(response.errorCode, response);
                const candidate = z.strictObject({ ok: z.literal(true), input: DeploymentDeployInputV1Schema,
                    content: DeploymentContentV1Schema }).parse(response);
                await assertCandidateCurrent();
                if (candidate.input.serverId !== host.serverId || candidate.input.environmentId !== request.environmentId
                    || candidate.input.targetLinkId !== link.id || candidate.input.expectedRevision !== environment.environment.revision
                    || candidate.input.expectedTargetLinkRevision !== link.revision || candidate.content.buildMachineId !== builder
                    || !isDeepStrictEqual(candidate.content.previewDomain, urlFacts.previewDomain)
                    || !isDeepStrictEqual(candidate.content.domainUrlFacts, urlFacts.domainUrlFacts)
                    || !isDeepStrictEqual(candidate.content.machines, link.machines)
                    || !isDeepStrictEqual(candidate.content.machineResults, machineResults)) return failure('target_mismatch');
                if (sourceIntent && !isDeepStrictEqual(candidate.content.sourceIntent, sourceIntent)
                    || request.sha && (candidate.content.sourceIntent?.kind !== 'repository' || candidate.content.sourceIntent.sha !== request.sha)
                    || request.requestKey && candidate.input.requestKey !== request.requestKey
                    || (candidate.input.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE) !== (request.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE)
                    || candidate.content.onFailure !== (request.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE)
                    || !isDeepStrictEqual(candidate.input.services, request.services)
                    || !isDeepStrictEqual(candidate.content.services, request.services)
                    || (candidate.input.whenBusy ?? 'refuse') !== (request.whenBusy ?? 'refuse')) return failure('target_mismatch');
                const opened = readDeploymentReceiptArtifactV1(candidate.input, await open(candidate.input.contentArtifactId,
                    request.context, candidateArtifactAuthorization(request.context)));
                if (!opened.ok) return failure(opened.error, opened);
                if (!isDeepStrictEqual(opened.content, candidate.content)) return failure('target_mismatch');
                return candidate;
            }
            const staging: { artifact?: Awaited<ReturnType<typeof artifacts.create>>; sourceRepository?: import('@happier-dev/deployments/contracts/v1').DeploymentOwnServerContentV1['sourceRepository'] } = {};
            const candidateContext = urlFacts.previewDomain || urlFacts.domainUrlFacts ? { ...request.context, invocationServices: {
                ...request.context.invocationServices, deploymentPreviewDomain: urlFacts.previewDomain,
                deploymentDomainUrlFacts: urlFacts.domainUrlFacts } } : request.context;
            const content = await prepareOwnServerDeploymentCandidate({ ...request, context: candidateContext, sourceIntent, environment, runtime: host.runtime,
                machineId: host.machineId, machineResults, readReferenceEnvironment: targetHostReaders.readEnvironment,
                readPreviewDomain: targetHost.readPreviewDomain,
                async stageContent(sourceIntent, sourceRepository) {
                    staging.sourceRepository = sourceRepository;
                    const initial = DeploymentContentV1Schema.parse({ sourceIntent, machines: link.machines,
                        ...urlFacts,
                        ...(request.services ? { services: request.services } : {}),
                        ...deploymentSecretMarkForEnvironment(environment.content.secretAnchor),
                        buildMachineId: builder, ...(environment.content.ingress ? { ingress: environment.content.ingress } : {}),
                        onFailure: request.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE, images: [], machineResults, steps: [] });
                    const receiptOf = await readReceiptOf(environment.environment, link.contentArtifactId, request.context);
                    const created = await atHome(async () => createDeploymentArtifactForHost({ artifacts, projectSourceId: environment.environment.projectSourceId, environmentId: environment.environment.id, receiptOf,
                        owner: environment.environment.owner,
                        assertCurrent: assertCandidateCurrent, content: { prepareRecipients: true,
                        ...await candidateIdentity(request.environmentId, request.context, 'receipt', environment.environment,
                            request.admittedTemplateSource ?? (sourceIntent.kind === 'repository'
                                ? { id: sourceIntent.projectSourceId, revision: sourceIntent.sourceRevision } : undefined)),
                        header: createDeploymentReceiptArtifactHeaderV1(environment.content.name, initial),
                        body: JSON.stringify(initial), signal: request.context.signal,
                        beforeWrite: assertCandidateCurrent, authorizationHeaders: candidateArtifactAuthorization(request.context),
                    } }));
                    staging.artifact = created;
                    return created.artifactId;
                } });
            await assertCandidateCurrent();
            const staged = staging.artifact;
            if (!staged) return failure('deployment_content_unavailable');
            const durableContent = stripDurableDeploymentReceiptTextExcerpts({ ...content, ...(staging.sourceRepository ? { sourceRepository: staging.sourceRepository } : {}) });
            const updated = await atHome(() => artifacts.update({ artifactId: staged.artifactId, expectedRevision: staged.revision,
                header: createDeploymentReceiptArtifactHeaderV1(environment.content.name, durableContent), body: JSON.stringify(durableContent),
                signal: request.context.signal, beforeWrite: assertCandidateCurrent,
                authorizationHeaders: candidateArtifactAuthorization(request.context) }));
            if (!updated.ok) return failure(updated.errorCode);
            return { ok: true, content: durableContent, input: DeploymentDeployInputV1Schema.parse({ serverId: host.serverId,
                environmentId: request.environmentId, targetLinkId: request.targetLinkId,
                expectedRevision: environment.environment.revision, expectedTargetLinkRevision: link.revision,
                requestKey: request.requestKey ?? randomUUID(), ...(request.whenBusy ? { whenBusy: request.whenBusy } : {}),
                ...(request.onFailure ? { onFailure: request.onFailure } : {}),
                ...(request.services ? { services: request.services } : {}),
                contentArtifactId: staged.artifactId,
                contentHeaderVersion: updated.revision.headerVersion, contentBodyVersion: updated.revision.bodyVersion }) };
        } catch (error) { return failure(errorCode(error), error); }
    };
    // Both finite consumers use the saved-observation owner; readiness lends its already admitted Environment.
    const readCurrentHealth = async (request: z.infer<(typeof DeploymentActionInputSchemasV1)['deployments.health.current']>,
        context: ActionExecutorContext, admitted?: Readonly<{ environment: DeploymentEnvironmentDetailV1['environment'];
            targetLinks: readonly DeploymentEnvironmentDetailV1['targetLinks'][number]['targetLink'][];
            domains?: readonly DeploymentDomainHeaderV1[];
            current?: CurrentDomainEdgeObservation;
            source?: Parameters<CurrentDomainEdgeObservation['readDomainProofs']>[3] }>) => {
    let lease: ReturnType<typeof tryAcquireAuthoritativePluginRuntimeRegistryLease> = null;
    try {
        await assertHttpAuthority(context);
        if (request.serverId !== host.serverId || request.machineId !== host.machineId) return failure('target_mismatch');
        const detail = admitted ?? await readEnvironmentMetadata({ environmentId: request.environmentId, context });
        const environment = detail.environment;
        const placement = readDeploymentHealthCurrentPlacementFailure(request, environment, detail.targetLinks);
        if (placement) return placement;
        const link = detail.targetLinks.find(item => item.id === request.targetLinkId);
        if (!link) return failure('target_mismatch');
        if (!admitted?.current) lease = host.acquirePluginRuntimeRegistryLease
            ? await host.acquirePluginRuntimeRegistryLease() : tryAcquireAuthoritativePluginRuntimeRegistryLease();
        const current = admitted?.current ?? lease?.registry.currentDomainEdgeObservation;
        const proof = current?.readProof(environment.id, link.id);
        const validateEdgeProofWithDomain = (candidate: NonNullable<typeof proof>, domain: DeploymentDomainHeaderV1 | undefined) => {
            let validObservation: typeof candidate.observation | null = candidate.observation;
            if (environment.ingress?.kind !== 'edgeCaddy'
                || candidate.observation.machineId !== environment.ingress.edgeMachineId
                || candidate.observation.targetLinkRevision !== link.revision
                || !domain || domain.id !== candidate.domainId
                || domain.environmentId !== environment.id || domain.targetLinkId !== link.id
                || domain.revision !== candidate.domainRevision
                || domain.deletedAtMs !== undefined) validObservation = null;
            if (!validObservation) current?.withdrawDomain(environment.id, candidate.domainId);
            return { observation: validObservation } as const;
        };
        const validateEdgeProof = async (candidate: NonNullable<typeof proof>) => {
            let validObservation: typeof candidate.observation | null = candidate.observation;
            if (environment.ingress?.kind !== 'edgeCaddy'
                || candidate.observation.machineId !== environment.ingress.edgeMachineId
                || candidate.observation.targetLinkRevision !== link.revision) validObservation = null;
            if (validObservation) {
                const loaded = await storage('deployments.domains.get', { serverId: host.serverId,
                    environmentId: environment.id, domainId: candidate.domainId }, context);
                if ('errorCode' in loaded) { current?.withdrawDomain(environment.id, candidate.domainId); return { error: loaded } as const; }
                const domain = DeploymentDomainMutationResultV1Schema.parse(loaded);
                if (!domain.ok) {
                    if (domain.error !== 'deployment_unavailable') {
                        current?.withdrawDomain(environment.id, candidate.domainId);
                        return { error: failure(domain.error) } as const;
                    }
                    validObservation = null;
                } else if (domain.environmentId !== environment.id) validObservation = null;
                else return validateEdgeProofWithDomain(candidate, domain.domain);
            }
            if (!validObservation) current?.withdrawDomain(environment.id, candidate.domainId);
            return { observation: validObservation } as const;
        };
        if (request.domainIds !== undefined) {
            const readAt = Date.now();
            const domainHealth = [];
            const domainHealthRefusals = [];
            let observation = null;
            let observationUnavailableReason: string | undefined;
            const uniqueDomainIds = [...new Set(request.domainIds)];
            const admittedDomains = admitted?.domains
                ? new Map(admitted.domains.map(domain => [domain.id, domain])) : undefined;
            let listedDomains: Map<string, DeploymentDomainHeaderV1> | undefined;
            let listOutcome: Readonly<{ kind: 'absent' }> | Readonly<{ kind: 'error'; errorCode: string }> | undefined;
            if (!admittedDomains && (uniqueDomainIds.length > 0 || proof !== undefined)) {
                const domains = new Map<string, DeploymentDomainHeaderV1>();
                let cursor: string | undefined;
                do {
                    context.signal?.throwIfAborted();
                    const raw = await storage('deployments.domains.list', { serverId: host.serverId,
                        environmentId: environment.id, ...(cursor ? { cursor } : {}) }, context);
                    if ('errorCode' in raw) {
                        listOutcome = { kind: 'error', errorCode: raw.errorCode };
                        break;
                    }
                    const page = DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(raw);
                    if (!page.ok) {
                        listOutcome = page.error === 'deployment_unavailable'
                            ? { kind: 'absent' }
                            : { kind: 'error', errorCode: failure(page.error).errorCode };
                        break;
                    }
                    if (page.environmentId !== environment.id) {
                        listOutcome = { kind: 'absent' };
                        break;
                    }
                    for (const domain of page.domains) domains.set(domain.id, domain);
                    cursor = page.nextCursor ?? undefined;
                } while (cursor);
                if (!listOutcome) listedDomains = domains;
            }
            const knownDomains = admittedDomains ?? listedDomains;
            const resolvedDomains = listOutcome
                ? uniqueDomainIds.map(domainId => {
                    current?.withdrawDomain(environment.id, domainId);
                    return listOutcome.kind === 'error'
                        ? { kind: 'error' as const, domainId, errorCode: listOutcome.errorCode }
                        : { kind: 'absent' as const, domainId };
                })
                : uniqueDomainIds.map(domainId => {
                    const domain = knownDomains?.get(domainId);
                    return domain ? { kind: 'ok' as const, domainId, domain } : { kind: 'absent' as const, domainId };
                });
            for (const entry of resolvedDomains) {
                if (entry.kind === 'error') {
                    domainHealthRefusals.push({ domainId: entry.domainId, reason: entry.errorCode });
                    if (proof?.domainId === entry.domainId) observationUnavailableReason = entry.errorCode;
                    continue;
                }
                if (entry.kind === 'absent') {
                    current?.withdrawDomain(environment.id, entry.domainId);
                    continue;
                }
                const { domainId, domain } = entry;
                if (domain.id !== domainId
                    || domain.environmentId !== environment.id || domain.targetLinkId !== link.id
                    || domain.deletedAtMs !== undefined) {
                    current?.withdrawDomain(environment.id, domainId);
                    continue;
                }
                // The retained check owner decides provenance; this read
                // matches its evidence to the current Home metadata.
                const retained = current?.readDomainProofs(environment.id, link.id, [domainId], admitted?.source).filter(entry =>
                    entry.domainObservation.domainRevision === domain.revision
                    && entry.domainObservation.targetLinkRevision === link.revision
                    && entry.domainObservation.observerMachineId === environment.controllerMachineId
                    && entry.domainObservation.vantage === deploymentDomainProbeVantageV1(
                        environment, link, entry.domainObservation.observerMachineId)) ?? [];
                const observations = retained.map(entry => entry.domainObservation);
                const tlsKind = retained.find(entry => entry.domainObservation.kind === 'certificate')?.tlsKind;
                domainHealth.push({ domainId, domainRevision: domain.revision, observations,
                    facts: projectDeploymentDomainHealthFactsV1(domain,
                        { ...(tlsKind === undefined ? {} : { tls: { kind: tlsKind } }) },
                        observations, current ? null : 'source_unavailable', readAt) });
                if (proof && retained.includes(proof) && environment.ingress?.kind === 'edgeCaddy'
                    && proof.observation.machineId === environment.ingress.edgeMachineId) observation = proof.observation;
            }
            if (proof && !uniqueDomainIds.includes(proof.domainId)) {
                if (listOutcome) {
                    current?.withdrawDomain(environment.id, proof.domainId);
                    if (listOutcome.kind === 'error') observationUnavailableReason = listOutcome.errorCode;
                } else if (listedDomains) {
                    observation = validateEdgeProofWithDomain(proof, listedDomains.get(proof.domainId)).observation;
                } else {
                    const checked = await validateEdgeProof(proof);
                    if ('error' in checked) observationUnavailableReason = checked.error.errorCode;
                    else observation = checked.observation;
                }
            }
            await assertHttpAuthority(context);
            return DeploymentActionOutputSchemasV1['deployments.health.current'].parse({ ok: true,
                environmentId: environment.id, targetLinkId: link.id, observation, domainHealth,
                ...(observationUnavailableReason ? { observationUnavailableReason } : {}),
                ...(domainHealthRefusals.length ? { domainHealthRefusals } : {}) });
        }
        let observation = null;
        if (proof) {
            const checked = await validateEdgeProof(proof);
            if ('error' in checked) return checked.error;
            observation = checked.observation;
        }
        await assertHttpAuthority(context);
        return DeploymentActionOutputSchemasV1['deployments.health.current'].parse({ ok: true,
            environmentId: environment.id, targetLinkId: link.id, observation });
    } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
    finally {
        const activeLease = lease;
        await settleDeploymentCleanup('plugin_runtime_registry_lease', activeLease ? () => activeLease.release() : undefined, 'deployment.registry_lease.cleanup');
    }
    };
    const createDeploymentRestore = () => createDeploymentRestoreActionForHost({ ...host, assertCurrent,
        readPreparation: host.readOperation, restore: target.restore, nativeSnapshot,
        readBackupOperations: readRetainedBackupOperations,
        async checkData(request, input, context) {
            const environment = await targetHostReaders.readEnvironment({ environmentId: input.environmentId,
                targetLinkId: input.targetLinkId, targetLinkScope: 'selected', context });
            return executeOwnServerDatabaseOperationForHost({ host: { ...host, assertCurrent,
                readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readReceipt },
                environment, installationId: input.installationId, request, context,
                signal: context.signal ?? new AbortController().signal, operationId: context.operationAcceptance!.operationId });
        } });
    const createDeploymentBackupConfigure = () => createDeploymentBackupConfigureForHost({ ...host,
        readMachine: (machineId, options) => readOwnMachine(machineId, options?.signal),
        artifacts, assertCurrent,
        resolveRequestHeaders: headers,
        readEnvironment: request => readDeploymentEnvironmentForHost(request, { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
        async readManagedBackupLink(environment, targetLinkId, context) {
            const link = environment.targetLinks.find(link => link.id === targetLinkId && isCurrentManagedDataLinkV1(link));
            return link !== undefined && isManagedPostgresqlDataLinkV1(await readTargetLink(link, context, { id: environment.environment.id }));
        },
        async resolveCreationDefaults(environment, explicit, context) {
            const defaults = await atHome(() => prepareDeploymentCreationDefaultsForHost({
                projectSourceId: environment.environment.projectSourceId, actionId: DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1,
                context, explicit, target: { kind: 'ownServer', machines: environment.targetLinks.flatMap(link => link.members.map(member => member.machineId)) },
            }, creationDefaultsHost(context)));
            return { values: defaults.values, sources: defaults.sources };
        },
    });
    const deploymentTelemetrySet = createEnvironmentTelemetrySetForHost({ ...host,
        publicCollectorDomain: {
            async get(input, context) {
                const result = await storage('deployments.domains.get', input, context);
                return 'errorCode' in result && 'ok' in result && !result.ok ? result : DeploymentDomainMutationResultV1Schema.parse(result);
            },
            open: (id, context) => open(id, context),
        },
        readEnvironment: request => readDeploymentEnvironmentForHost(request, { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
        async readRuntimeTargetLinkContent(link, context, environmentId) {
            const opened = readDeploymentTargetLinkForHost(link, await open(link.contentArtifactId, context), context, { id: environmentId });
            return opened.ok ? opened.content : null;
        },
        async readProject(environment, context, readDefault) {
            const source = await publicationSources.projectSourcesRead!({ serverId: host.serverId, sourceId: environment.environment.projectSourceId }, context);
            if (!source.ok) return refuse('errorCode' in source ? source.errorCode : source.error);
            const defaults = readDefault ? await readCreationDefaultInputs({ projectSourceId: source.source.id,
                sourceRevision: source.source.revision, projectOwner: source.source.owner,
                actionId: DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1, context }) : undefined;
            const telemetryMachineId = defaults?.projectDefaults?.deploymentDefaults.telemetryMachineId;
            return { name: source.source.name, ...(telemetryMachineId ? { telemetryMachineId } : {}) };
        },
        readMachine: (machineId, context) => readTelemetryMachine(machineId, context, DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1),
    });
    // Provider teardown and Domain removal are one reviewed effect set.
    async function planTeardownChildren(request: Parameters<typeof prepareOwnServerTeardownDomainReviewedChildren>[0],
        environment: DeploymentEnvironmentDetailV1, preparedTargetPlan?: HostReviewedChildrenPlanV1): Promise<HostReviewedChildrenPlanV1 | ActionExecuteFailure | null> {
        const { input, context } = request;
        const link = environment.targetLinks.find(row => row.targetLink.id === input.targetLinkId)?.targetLink;
        if (!link) return failure('target_mismatch');
        const targetPlan = preparedTargetPlan ?? (link.role !== 'data' && link.source.kind === 'plugin'
            ? await contributedTarget.prepareTeardownChildren({ environmentId: input.environmentId,
                targetLinkId: link.id, context }, environment) : null);
        if (isActionExecuteFailure(targetPlan)) return targetPlan;
        const domainPlan = await prepareOwnServerTeardownDomainReviewedChildren(request, { serverId: host.serverId,
            storage, open, dispatch: sendChild, readEnvironment: targetHostReaders.readEnvironment,
            readReceipt: targetHostReaders.readReceipt, readInstallation, prepareProviderDomain: prepareContributedDomain });
        if (isActionExecuteFailure(domainPlan)) return domainPlan;
        const children = [...(targetPlan?.children ?? []), ...(domainPlan?.children ?? [])];
        return children.length ? { children } : null;
    }

    const deps = {
        deploymentTelemetrySet,
        deploymentChild,
        deploymentBackupAction: createDeploymentBackupActionForHost({ ...host, assertCurrent, backup: target.backup,
            readBackupOperations: readRetainedBackupOperations }),
        projectReadinessRead: (async (input, context, executeCanonicalAction) => {
            try {
                if (input.serverId !== host.serverId || input.machineId !== host.machineId) return {
                    ...failure('target_mismatch'), details: { step: 'admission', code: 'target_mismatch' },
                };
                return await createProjectReadinessActionForHost({
                    async readProjectSources(scope, currentContext) {
                        const read = await publicationSources.projectSourcesRead!({ serverId: scope.serverId,
                            sourceId: scope.projectId }, currentContext);
                        if (!read.ok) {
                            const reason = 'errorCode' in read ? read.errorCode : read.error;
                            return { ci: { status: 'unavailable', reason }, security: { status: 'unavailable', reason } };
                        }
                        return readScmHostingProjectReadinessForHost({ repository: read.source.repository, context: currentContext,
                            acquireRuntimeRegistryLease: host.acquirePluginRuntimeRegistryLease,
                            executeSourceReadAction: host.executeSourceReadAction });
                    },
                    async readEnvironment(scope, currentContext) {
                        const metadata = await readEnvironmentMetadata({ environmentId: scope.environment.environmentId,
                            context: currentContext });
                        const detail = await targetHostReaders.readEnvironment({ environmentId: scope.environment.environmentId,
                            context: currentContext }, metadata);
                        const hasManagedData = metadata.targetLinks.some(link => isCurrentManagedDataLinkV1(link));
                        const runtimeLink = selectDeploymentRuntimeTargetLinkV1(detail);
                        let servingReceipt: DeploymentReceiptDetailV1 | undefined;
                        if (!hasManagedData && !detail.content?.template && runtimeLink?.targetKind === 'ownServer' && runtimeLink.activeDeploymentId) {
                            try {
                                const loaded = await readReceiptMetadata(detail.environment.id, runtimeLink.activeDeploymentId, currentContext);
                                servingReceipt = await openReceipt(loaded.deployment, currentContext);
                            } catch (error) {
                                if (currentContext.signal?.aborted) throw error;
                            }
                        }
                        return projectReadinessEnvironmentFactForHost(scope, input.machineId, detail, servingReceipt, hasManagedData);
                    },
                    async readHealthAndAlerts(environments, currentContext) {
                        const signal = currentContext.signal ?? new AbortController().signal;
                        const execute = async (actionId: Parameters<typeof executeCanonicalAction>[0], selected: unknown) => {
                            const result = await executeCanonicalAction(actionId, selected);
                            if (!result.ok) throw createActionExecuteFailureError({ ok: false, errorCode: result.errorCode, error: result.errorCode });
                            return result.result;
                        };
                        const sources = await readSavedHealthCheckSourcesForHost({ sourceInstanceIds: environments.map(({ scope }) =>
                            createHealthCheckSourceInstanceIdV1({ kind: 'environment', environmentId: scope.environment.environmentId })), signal }, {
                            list: query => execute('workflow.trigger.list', query),
                        });
                        const readObservations = async () => {
                            const sourceInstanceIds = [...sources.values()].flatMap(source =>
                                source.kind === 'available' && source.enabled && source.observer ? [source.sourceInstanceId] : []);
                            try {
                                const result = await execute(ACTION_INVOKE_ACTION_ID_V1, { action: HEALTH_RESULTS_ACTION_REF,
                                    input: { sourceInstanceIds } });
                                return { kind: 'available' as const,
                                    rows: new Map(healthResultProjectionPageSchema.parse(result).items.map(row => [row.key, row])) };
                            } catch (error) {
                                signal.throwIfAborted();
                                return { kind: 'unavailable' as const, reason: errorCode(error) };
                            }
                        };
                        let observations: ReturnType<typeof readObservations> | undefined;
                        // This borrowed promise ends with this finite read; destination inspection remains provider-owned.
                        let channelsRead: ReturnType<ReturnType<typeof createCliNotificationCatalogForHost>['readChannels']> | undefined;
                        return await Promise.all(environments.map(async ({ scope, environment: admitted }) => {
                            const subject = { kind: 'environment' as const, environmentId: scope.environment.environmentId };
                            const sourceInstanceId = createHealthCheckSourceInstanceIdV1(subject);
                            const source = sources.get(sourceInstanceId)!;
                            const detail = admitted.detail;
                            const observerMachineId = source.kind === 'available' ? source.observer?.machineId ?? null : null;
                            const controllerOnline = detail.controller?.state === 'available' ? true
                                : detail.controller?.state === 'paused' ? false : null;
                            const observerOnline = observerMachineId === detail.controller?.machineId ? controllerOnline : null;
                            const unavailable = (reason: string) => ({ status: 'unavailable' as const, reason });
                            const bothUnavailable = (reason: string) => ({ health: unavailable(reason), alerts: unavailable(reason) });
                            if (source.kind === 'available' && !isDeepStrictEqual(source.source.subject, subject)) {
                                return bothUnavailable('health_check_source_mismatch');
                            }
                            let lease: PluginRuntimeRegistryLease | null = null;
                            try {
                                if (source.kind === 'available' && source.enabled && source.observer) {
                                    lease = host.acquirePluginRuntimeRegistryLease
                                        ? await host.acquirePluginRuntimeRegistryLease() : tryAcquireAuthoritativePluginRuntimeRegistryLease();
                                    const adopted = lease?.registry.readHealthCheckSource?.(sourceInstanceId, signal);
                                    if (!adopted || adopted.kind !== 'available') return bothUnavailable(adopted?.reason ?? 'source_unavailable');
                                    if (!isDeepStrictEqual(adopted.source, source.source)) return bothUnavailable('source_unavailable');
                                }
                                const readCoverage = async () => {
                                    if (source.kind !== 'available' || !source.enabled || !source.observer) {
                                        return readHealthCheckReadiness({ source, observerMachineId, observerOnline, domains: [] });
                                    }
                                    try {
                                        const domains: DeploymentDomainHeaderV1[] = [];
                                        let cursor: string | undefined;
                                        do {
                                            const raw = await storage('deployments.domains.list', { serverId: scope.serverId,
                                                environmentId: subject.environmentId, ...(cursor ? { cursor } : {}) }, currentContext);
                                            if ('errorCode' in raw) return unavailable(raw.errorCode);
                                            const page = DeploymentActionOutputSchemasV1['deployments.domains.list'].parse(raw);
                                            if (!page.ok) return unavailable(page.error);
                                            domains.push(...page.domains.filter(domain => domain.deletedAtMs === undefined
                                                && (domain.state === 'active' || domain.state === 'warning')));
                                            cursor = page.nextCursor ?? undefined;
                                        } while (cursor);
                                        const link = detail.targetLinks.find(item => item.targetLink.id === detail.environment.runtimeTargetLinkId)?.targetLink;
                                        if (domains.length && !link) return unavailable('health_target_unavailable');
                                        const current = domains.length && link ? await readCurrentHealth({
                                            serverId: scope.serverId, machineId: host.machineId, environmentId: subject.environmentId,
                                            targetLinkId: link.id, domainIds: domains.map(domain => domain.id),
                                        }, currentContext, {
                                            environment: detail.environment, targetLinks: detail.targetLinks.map(item => item.targetLink),
                                            domains, current: lease?.registry.currentDomainEdgeObservation,
                                            source: { sourceInstanceId, observerMachineId: source.observer.machineId, checks: source.source.checks },
                                        }) : undefined;
                                        const coverage = { source, observerMachineId, observerOnline, domains,
                                            ...(!current || 'errorCode' in current ? {} : { current }) };
                                        if (!input.observeHealthChecks || observerOnline !== true || !source.source.checks.length) {
                                            return readHealthCheckReadiness(coverage);
                                        }
                                        const observed = await (observations ??= readObservations());
                                        if (observed.kind === 'unavailable') return readHealthCheckReadiness({ ...coverage, observation: observed });
                                        const retained = observed.rows.get(healthResultCheckpointKey(sourceInstanceId));
                                        const observation = readSavedEnvironmentHealthCheckObservation(source, retained);
                                        return readHealthCheckReadiness({ ...coverage, observation });
                                    } catch (error) {
                                        if (currentContext.signal?.aborted) throw error;
                                        return unavailable(errorCode(error));
                                    }
                                };
                                const readAlerts = async () => {
                                    try {
                                        return await resolveHealthAlertReadiness({
                                            source, controllerMachineId: detail.environment.controllerMachineId,
                                            controllerOnline, observerMachineId, observerOnline,
                                            resolveDestinations: async savedChannels => {
                                                // The Account catalog is read once; each provider decides its own saved destination.
                                                const channels = await (channelsRead ??= createCliNotificationCatalogForHost({ ...host,
                                                    resolvePluginNotifications: createHostPluginNotificationChannels,
                                                }).readChannels(currentContext, { maintainSource: false }));
                                                if ('errorCode' in channels) return { ok: false, errorCode: channels.errorCode };
                                                const destinations = await Promise.all(savedChannels
                                                    .map(channel => readSavedHealthAlertDestinationAvailabilityForHost({ channel, signal: currentContext.signal }, {
                                                        notificationChannelsList: async () => channels.items,
                                                        executeSetup: (action, selected) => execute('action.invoke', { action, input: selected }),
                                                    })));
                                                return { ok: true, destinations };
                                            },
                                        });
                                    } catch (error) {
                                        if (currentContext.signal?.aborted) throw error;
                                        return unavailable(errorCode(error));
                                    }
                                };
                                const [health, alerts] = await Promise.all([readCoverage(), readAlerts()]);
                                return { health, alerts };
                            } catch (error) {
                                if (signal.aborted) throw error;
                                return bothUnavailable(errorCode(error));
                            } finally {
                                const activeLease = lease;
                                await settleDeploymentCleanup('plugin_runtime_registry_lease', activeLease ? () => activeLease.release() : undefined, 'deployment.registry_lease.cleanup');
                            }
                        }));
                    },
                    readRecordedBackups: createDeploymentBackupRecordedHealthForHost(host),
                })(input, context);
            } catch (error) {
                const code = context.signal?.aborted ? 'cancelled' : errorCode(error);
                const result = failure(code, error);
                return { ...result, details: {
                    ...(result.details && typeof result.details === 'object' && !Array.isArray(result.details) ? result.details : {}),
                    step: 'readiness', code,
                } };
            }
        }) satisfies NonNullable<ActionExecutorDeps['projectReadinessRead']>,
        deploymentRestore: (...args: Parameters<ReturnType<typeof createDeploymentRestore>>) => createDeploymentRestore()(...args),
        prepareDeploymentRestore: (...args: Parameters<ReturnType<typeof createDeploymentRestore>['prepare']>) =>
            createDeploymentRestore().prepare(...args),
        async prepareDeploymentTeardown(request: Parameters<NonNullable<ActionExecutorDeps['prepareDeploymentTeardown']>>[0]) {
            if ('detachKeepRunning' in request.input) return { input: request.input, preview: deploymentTeardownDetachPreview };
            if ('dataCreation' in request.input || 'contentArtifactId' in request.input) return dataTeardown.prepare(request);
            try {
                if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
                const environment = await targetHostReaders.readEnvironment({ environmentId: request.input.environmentId,
                    targetLinkId: request.input.targetLinkId, context: request.context });
                const targetLinkId = request.input.targetLinkId ?? environment.environment.runtimeTargetLinkId;
                if (targetLinkId) {
                    const data = await dataTeardown.prepareProject({ ...request, input: { ...request.input, targetLinkId } }, environment);
                    if (data) return data;
                    const contributed = await contributedTarget.prepareTeardown({ ...request.input,
                        environmentId: request.input.environmentId, targetLinkId, context: request.context }, environment);
                    if (contributed && 'hostReviewedChildren' in contributed && 'contentArtifactId' in contributed.input) {
                        const plan = await planTeardownChildren({ actionId: DEPLOYMENT_TEARDOWN_ACTION_ID_V1,
                            input: contributed.input, context: request.context }, environment, contributed.hostReviewedChildren);
                        if (isActionExecuteFailure(plan)) return plan;
                        return { ...contributed, hostReviewedChildren: plan ?? undefined };
                    }
                    if (contributed) return contributed;
                }
                return await ownServerTeardown.prepare(request, environment);
            } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
        },
        async prepareHostReviewedChildren(request: Parameters<NonNullable<ActionExecutorDeps['prepareHostReviewedChildren']>>[0]) {
            if (request.actionId === DEPLOYMENT_ENVIRONMENT_TELEMETRY_SET_ACTION_ID_V1) {
                try {
                    const input = DeploymentActionInputSchemasV1[request.actionId].parse(request.input);
                    const platform = await contributedTarget.prepareVariablesSyncChild({ environmentId: input.environmentId, context: request.context });
                    // The bindings child retains this reviewed sibling plan. Admit its
                    // provider effect before the root creates or rotates any secret.
                    return { children: [
                        { action: 'deployments.bindings.set' as const, role: DEPLOYMENT_TELEMETRY_BINDINGS_CHILD_ROLE_V1 },
                        ...platform?.children ?? [],
                    ] };
                } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 || request.actionId === 'deployments.observation.get') {
                try {
                    if (request.actionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1) {
                        const input = DeploymentActionInputSchemasV1[request.actionId].parse(request.input);
                        // A copy seal writes no provider Variables, so it reviews no sync child.
                        if (isManagedDeploymentDataRoleBindingPatchV1(input) || 'copyRestoreSeal' in input) return null;
                        return await contributedTarget.prepareVariablesSyncChild({ environmentId: input.environmentId,
                            context: request.context });
                    }
                    const input = DeploymentActionInputSchemasV1[request.actionId].parse(request.input);
                    return input.live === true
                        ? await contributedTarget.prepareLiveObservation({ input, context: request.context })
                        : await platformVariables.prepareRead({ input, context: request.context });
                } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1) {
                const input = DeploymentBackupConfigureInputV1Schema.safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                if (input.data.intent === 'markNotNeeded') return null;
                const destinationSetup = 'destinationSetup' in input.data ? input.data.destinationSetup : undefined;
                const setup = destinationSetup ? prepareBackupAnotherMachineChildrenForHost({
                    serverId: input.data.serverId, setup: destinationSetup }) : null;
                const savesBindings = input.data.intent !== 'test' && (input.data.intent === 'rekeyAndSave'
                    || Boolean(input.data.backupBindings?.length) || destinationSetup !== undefined
                    || readDeploymentBackupManagedTargetLinkIdV1(input.data.configuration.sources) !== undefined);
                const children = [...(setup?.children ?? []),
                    ...(savesBindings ? [{ action: 'deployments.bindings.set' as const,
                        role: DEPLOYMENT_BACKUP_BINDINGS_CHILD_ROLE_V1 }] : [])];
                return children.length ? { children } : null;
            }
            if (request.actionId === 'deployments.environments.moveToRepository') {
                const input = DeploymentActionInputSchemasV1[request.actionId].safeParse(request.input);
                return input.success ? deploymentMoveToRepositoryReviewedChildrenV1(input.data) : failure('invalid_parameters');
            }
            if (isDeploymentMembershipActionIdV1(request.actionId) && request.actionId !== DEPLOYMENT_TEARDOWN_ACTION_ID_V1) {
                const input = DeploymentActionInputSchemasV1[request.actionId].parse(request.input);
                if (!('targetLinkId' in input)) return null;
                try { return await prepareOwnServerMembershipDomainReviewedChildren(input, request.context,
                    { serverId: host.serverId, storage, open, dispatch: sendChild,
                        readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readReceipt, readInstallation }); }
                catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === 'machines.services.adopt') return prepareServiceAdoptionForHost(request, {
                ...host, prepareCreate: prepareEnvironmentCreate,
                readInstallation: context => readInstallation(host.machineId, context),
                readEnvironment: request => readDeploymentEnvironmentForHost(request, {
                    readMetadata: readEnvironmentMetadata, open, assertCurrent,
                }),
            });
            if (request.actionId === 'deployments.targets.link') {
                const input = DeploymentActionInputSchemasV1['deployments.targets.link'].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                const enrollment = await failureEnrollment.prepare(input.data, request.context);
                if (!('providerCreate' in input.data)) return enrollment;
                // The Environment's name is review display data: an unreadable name leaves it out of the review rather
                // than becoming a second requirement for the create.
                const [target, environmentRead] = await Promise.all([readRuntimeLinkTarget(input.data.source),
                    targetHostReaders.readEnvironment({ environmentId: input.data.environmentId, context: request.context })
                        .then(environment => ({ ok: true as const, environment }), error => ({ ok: false as const, error }))]);
                request.context.signal?.throwIfAborted();
                const environment = environmentRead.ok ? environmentRead.environment : null;
                const createInput = await resolveRuntimeTargetCreateInputForHost(input.data, target, {
                    context: request.context, acquireRuntimeRegistryLease: host.acquirePluginRuntimeRegistryLease,
                    executeSourceReadAction: host.executeSourceReadAction,
                    async readRepository() {
                        if (!environmentRead.ok) throw environmentRead.error;
                        const source = await publicationSources.projectSourcesRead!({ serverId: host.serverId,
                            sourceId: environmentRead.environment.environment.projectSourceId }, request.context);
                        if (!source.ok) return refuse('errorCode' in source ? source : source.error);
                        return source.source.repository;
                    },
                });
                const creation = prepareRuntimeTargetCreateForHost(createInput, target,
                    environment ? { id: environment.environment.id, name: environment.content.name } : undefined);
                return { ...creation, children: [...creation.children, ...(enrollment?.children ?? [])] };
            }
            if (request.actionId === 'deployments.environments.update') {
                const input = DeploymentActionInputSchemasV1[request.actionId].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                const builds = input.data.cloudflareWorkerBuilds;
                if (!builds) return previewEnrollment.prepare(input.data, request.context);
                try {
                    const { environmentId, expectedRevision, serverId } = input.data;
                    const { context } = request;
                    const detail = await readEnvironmentMetadata({ environmentId, context });
                    const link = detail.targetLinks.find(item => item.id === detail.environment.runtimeTargetLinkId);
                    if (detail.environment.revision !== expectedRevision || link?.id !== builds.targetLinkId
                        || link.revision !== builds.expectedTargetLinkRevision) return failure('deployment_conflict');
                    if (link.targetKind !== 'cloudflare-workers') return failure('target_mismatch');
                    const selected = await readTargetLink(link, context, { id: environmentId, owner: detail.environment.owner });
                    if (selected.content?.sourceMethod === 'upload' || !selected.content?.preparedNative?.triggerUuid)
                        return failure('unsupported_action');
                    return await contributedTarget.withTargetRole({ environmentId, targetLinkId: link.id, context },
                        { environment: detail.environment, targetLinks: [selected] }, 'link', async ({ action, common }) => {
                            const role = DEPLOYMENT_WORKER_BUILDS_SETTINGS_CHILD_ROLE_V1;
                            if (builds.choice !== undefined) return { children: [{ action, role,
                                input: normalizeStrictJsonValue({ ...common, serverId, buildTokenChoice: builds.choice }) }] };
                            const reader = { pluginId: action.pluginId, localId: 'target-options-read' };
                            const credentialPrincipal = { ...common.credentialPrincipal,
                                purpose: { ...common.credentialPrincipal.purpose, consumer: reader } };
                            return { children: [{ action: reader, role, input: normalizeStrictJsonValue({
                                credentialRef: common.credentialRef, credentialPrincipal,
                                providerAccountId: common.providerIdentity.providerAccountId, product: 'workers',
                                fieldPath: 'providerEnvironment.selection.builds.buildTokenChoice',
                                ...(builds.cursor === undefined ? {} : { cursor: builds.cursor }),
                            }) }] };
                        });
                } catch (error) { return failure(errorCode(error), error); }
            }
            if (request.actionId === 'deployments.cancel') {
                const input = DeploymentActionInputSchemasV1[request.actionId].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                const { environmentId, deploymentId } = input.data;
                const { context } = request;
                if (input.data.serverId !== host.serverId) return failure('server_scope_mismatch');
                const openReceipt = (header: DeploymentReceiptHeaderV1) => openDeploymentReceiptForHost(header, context, { open, assertCurrent });
                try {
                    const { deployment } = await readReceiptMetadata(environmentId, deploymentId, context);
                    // Home assigns build custody only to a native receipt.
                    if (deployment.operation !== 'deploy' || !deployment.acceptedExecution?.builder) {
                        return await contributedTarget.prepareCancellation({ input: input.data, context,
                            readReceiptHeader: async () => deployment, openReceipt, stop: context => storageDeps.requestStop(input.data, context) });
                    }
                    if (deployment.state === 'queued' || deployment.state === 'cancelled' || deployment.startedAtMs === undefined) return null;
                    const receipt = await openReceipt(deployment);
                    // The native owner signs this existing step before its first irreversible
                    // effect. Home compares the same revision before accepting the stop.
                    if (hasNativeDeploymentCommitStartedV1(receipt.content)) {
                        return failure('deployment_cancel_too_late');
                    }
                    return null;
                } catch (error) { return failure(errorCode(error), error); }
            }
            if (request.actionId === 'deployments.receipts.observe') {
                const input = DeploymentActionInputSchemasV1['deployments.receipts.observe'].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                if (request.context.surface === 'plugin' && request.context.actionCaller?.kind === 'plugin'
                    && !request.context.externalActionExecutionAuthorization) {
                    const retained = readRetainedPlatformDeploymentObservationForHost(input.data, request.context.actionCaller);
                    if (retained) {
                        return { children: [], executeAdmittedAction: ({ context }: Readonly<{ context: ActionExecutorContext }>) => retained.observeReceipt(context.signal) };
                    }
                }
                return contributedTarget.prepareObservation({ input: input.data, context: request.context });
            }
            if (request.actionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1) {
                const input = DeploymentActionInputSchemasV1[DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                if (input.data.projection !== 'findPreview' || !input.data.previewRepository || !input.data.findPreview) return null;
                if (input.data.serverId !== host.serverId) return failure('server_scope_mismatch');
                const selectedRepository = normalizeScmHostingRepositoryIdentity(input.data.previewRepository);
                if (!selectedRepository) return null;
                try {
                    const preparedLinks: Array<{
                        environmentId: string;
                        targetLinkId: string;
                        child: HostReviewedChildInvocationV1;
                    }> = [];
                    const needsGitAccessResults: DeploymentNativePreviewLinkResultV1[] = [];
                    const seenCursors = new Set<string>();
                    let cursor: string | null = null;
                    while (true) {
                        const rawList = await storage(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, {
                            serverId: input.data.serverId,
                            ...(input.data.projectSourceId ? { projectSourceId: input.data.projectSourceId } : {}),
                            machineId: host.machineId,
                            previewRepository: input.data.previewRepository,
                            previewPullRequestIds: input.data.previewPullRequestIds,
                            projection: 'findPreview',
                            findPreview: input.data.findPreview,
                            ...(cursor ? { cursor } : {}),
                        }, request.context);
                        if (isActionExecuteFailure(rawList)) return rawList;
                        const machinePage = DeploymentActionOutputSchemasV1[DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1].parse(rawList);
                        if (!machinePage.ok) return failure(machinePage.error, machinePage);
                        const runtimeLinkById = new Map((machinePage.runtimeTargetLinks ?? []).map(link => [link.id, link]));
                        for (const envHeader of machinePage.items) {
                            if (envHeader.purpose !== 'standard' || !envHeader.runtimeTargetLinkId) continue;
                            if (input.data.findPreview.environmentId && envHeader.id !== input.data.findPreview.environmentId) continue;
                            const linkHeader = runtimeLinkById.get(envHeader.runtimeTargetLinkId);
                            if (!linkHeader || linkHeader.source.kind !== 'plugin') continue;
                            const linkRow = await readTargetLink(linkHeader, request.context, envHeader);
                            if (!linkRow.content) continue;
                            const access = linkRow.content.repositoryAccess;
                            if (access && !sameScmHostingRepositoryIdentity(access.repository, selectedRepository)) continue;
                            if (access?.status === 'needsGitAccess') {
                                needsGitAccessResults.push({
                                    environmentId: envHeader.id,
                                    targetLinkId: linkHeader.id,
                                    result: { v: 1, kind: 'needs_git_access' },
                                });
                                continue;
                            }
                            const prepared = await contributedTarget.prepareFindPreview({
                                environment: { environment: envHeader, targetLinks: [linkRow] },
                                targetLinkId: linkHeader.id,
                                repository: selectedRepository,
                                ...(input.data.findPreview.pullRequestNumber === undefined ? {} : { pullRequestNumber: input.data.findPreview.pullRequestNumber }),
                                ...(input.data.findPreview.headBranch === undefined ? {} : { headBranch: input.data.findPreview.headBranch }),
                                ...(input.data.findPreview.headSha === undefined ? {} : { headSha: input.data.findPreview.headSha }),
                                ...(input.data.findPreview.pullRequests === undefined ? {} : { pullRequests: input.data.findPreview.pullRequests }),
                                context: request.context,
                            });
                            if (prepared) {
                                preparedLinks.push({ environmentId: envHeader.id, targetLinkId: linkHeader.id, child: prepared.child });
                            }
                        }
                        if (!machinePage.nextCursor || seenCursors.has(machinePage.nextCursor)) break;
                        seenCursors.add(machinePage.nextCursor);
                        cursor = machinePage.nextCursor;
                    }
                    return {
                        children: preparedLinks.map(entry => entry.child),
                        executeAdmittedAction: async ({ context }: Readonly<{ context: ActionExecutorContext }>) => {
                            const rawPage = await storage(DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1, input.data, context);
                            if (isActionExecuteFailure(rawPage)) return rawPage;
                            const page = DeploymentActionOutputSchemasV1[DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1].parse(rawPage);
                            if (!page.ok) return failure(page.error, page);
                            const merged = new Map<string, DeploymentNativePreviewLinkResultV1>(
                                (page.nativePreviews ?? []).map(entry => [entry.targetLinkId, entry]),
                            );
                            for (const entry of needsGitAccessResults) {
                                if (!merged.has(entry.targetLinkId)) merged.set(entry.targetLinkId, entry);
                            }
                            if (preparedLinks.length > 0 && context.hostReviewedChild) {
                                for (const entry of preparedLinks) {
                                    if (merged.has(entry.targetLinkId)) continue;
                                    const outcome = await context.hostReviewedChild.invoke(entry.child);
                                    if (outcome.ok) {
                                        const parsed = DeploymentTargetFindPreviewResultV1Schema.safeParse(outcome.result);
                                        if (parsed.success) {
                                            merged.set(entry.targetLinkId, {
                                                environmentId: entry.environmentId,
                                                targetLinkId: entry.targetLinkId,
                                                result: parsed.data,
                                            });
                                            continue;
                                        }
                                    }
                                    const { automationNotices, ...refusal } = outcome.ok ? failure('provider_response_invalid') : outcome;
                                    merged.set(entry.targetLinkId, {
                                        environmentId: entry.environmentId,
                                        targetLinkId: entry.targetLinkId,
                                        failure: automationNotices ? { ...refusal, automationNotices: [...automationNotices] } : refusal,
                                    });
                                }
                            }
                            return { ok: true as const, result: { ...page, nativePreviews: [...merged.values()] } };
                        },
                    };
                } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === 'deployments.logs.read') {
                const input = DeploymentActionInputSchemasV1['deployments.logs.read'].safeParse(request.input);
                if (!input.success) return failure('invalid_parameters');
                if (input.data.targetLinkId === undefined) {
                    return contributedTarget.prepareLogs({ input: input.data, context: request.context });
                }
                try {
                    // Native runtime log recovery uses public placement without opening Account content.
                    const metadata = await readEnvironmentMetadata({ environmentId: input.data.environmentId, context: request.context });
                    const link = metadata.targetLinks.find(link => link.id === input.data.targetLinkId);
                    if (!link) return failure('target_mismatch');
                    return link.source.kind === 'plugin' ? contributedTarget.prepareLogs({ input: input.data, context: request.context }, metadata) : null;
                } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (isDeploymentDomainDnsActionIdV1(request.actionId)) {
                try { return await domainDnsActions(request); }
                catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (isDeploymentDomainChildActionIdV1(request.actionId)) {
                try { return await prepareContributedDomain(request, observed => prepareOwnServerDomainReviewedChildren(request, {
                    storage, open, dispatch: sendChild, readEnvironment: targetHostReaders.readEnvironment,
                    readReceipt: targetHostReaders.readReceipt, readInstallation, readTelemetryCollectorPlacement,
                    reviewNativeSetup: sendChild,
                    prepareHealthEnrollment(domain, environment, context) {
                        return prepareNativeDomainHealthEnrollment({ domain, environment, machineId: host.machineId,
                            readAlerts: admitted => atHome(async () => {
                                const { environment: header, targetLinks, secretScope } = environment;
                                const preview = await prepareDeploymentEnvironmentDefaultsForHost({
                                    input: { serverId: header.serverId, environmentId: header.id, expectedRevision: header.revision,
                                        contentArtifactId: header.contentArtifactId, contentHeaderVersion: header.contentHeaderVersion,
                                        contentBodyVersion: header.contentBodyVersion, mode: 'preview', defaultsFor: 'alerts' },
                                    environment: { ok: true, environment: header, secretScope, targetLinks: targetLinks.map(row => row.targetLink) },
                                    context: admitted,
                                }, { ...creationDefaultsHost(admitted),
                                    open: (id, current) => open(id, current, artifactAuthorization(current, 'deployments.environments.update')) });
                                return { channels: preview.creationDefaults.values.alertChannels ?? [], phases: ['open', 'recovered'] as ('open' | 'recovered')[] };
                            }),
                            async resolveWatcher() {
                                const lease = host.acquirePluginRuntimeRegistryLease
                                    ? await host.acquirePluginRuntimeRegistryLease() : tryAcquireAuthoritativePluginRuntimeRegistryLease();
                                if (!lease) return null;
                                try {
                                    const resolve = lease.resolveCurrentPluginMaterializationRef ?? lease.registry.resolveCurrentPluginMaterializationRef;
                                    return await resolve?.(HEALTH_CHECK_BUILTIN_PLUGIN_ID_V1) ?? null;
                                } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.registry_lease.cleanup'); }
                            },
                        }, context);
                    },
                }, observed)); }
                catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1) {
                // Existing Environment upgrades also enroll retained Domains during their reviewed deploy child.
                const input = DeploymentTemplateInstantiateInputV1Schema.parse(request.input);
                if (input.mode !== 'apply' || input.environment.kind !== 'existing' || input.target.kind !== 'existing' || !input.deploy) return null;
                try { return await prepareOwnServerMembershipDomainReviewedChildren({
                    environmentId: input.environment.environmentId, targetLinkId: input.target.targetLinkId,
                    requestKey: input.deploy.requestKey }, request.context,
                    { serverId: host.serverId, storage, open, dispatch: sendChild,
                        readEnvironment: targetHostReaders.readEnvironment, readReceipt: targetHostReaders.readReceipt, readInstallation }); }
                catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (request.actionId === 'deployments.environments.create') {
                const copy = DeploymentEnvironmentCreateInputV1Schema.safeParse(request.input);
                if (copy.success && copy.data.preview) {
                    try {
                        const prepared = copy.data;
                        const opened = readDeploymentEnvironmentContentForHost(prepared, await open(prepared.contentArtifactId, request.context), request.context);
                        if (!opened.ok) return failure(opened.error, opened);
                        // Approved replay reconstructs the same invocation-local template continuation.
                        const previewHost = previewCreateHost(request.context);
                        let previewDefinition = opened.content.definition;
                        if (prepared.previewCompanionOfEnvironmentId) {
                            const main = await readDeploymentEnvironmentForHost({
                                environmentId: prepared.previewCompanionOfEnvironmentId, context: request.context },
                            { readMetadata: readEnvironmentMetadata, open, assertCurrent });
                            previewDefinition = main.content.definition;
                            const readTemplate = previewHost.readPreviewTemplate;
                            previewHost.readPreviewTemplate = templateRequest => templateRequest.environmentId === main.environment.id
                                ? Promise.resolve(main) : readTemplate(templateRequest);
                        }
                        if (opened.content.previewProvenance && previewDefinition.kind === 'repository') {
                            const input = DeploymentEnvironmentCreateIntentInputV1Schema.parse({ serverId: prepared.serverId,
                                projectSourceId: prepared.projectSourceId, newProject: prepared.newProject, requestKey: prepared.requestKey,
                                protection: prepared.protection, purpose: prepared.purpose, deployerMode: prepared.deployerMode,
                                ...(prepared.previewCompanionOfEnvironmentId === undefined ? {} : {
                                    previewCompanionOfEnvironmentId: prepared.previewCompanionOfEnvironmentId }),
                                preview: { ...prepared.preview, provenance: opened.content.previewProvenance,
                                    templateOwner: opened.content.previewTemplateOwner,
                                    headSha: previewDefinition.ref } });
                            const preview = await resolveEnvironmentCreatePreviewForHost({ input, context: request.context }, previewHost);
                            if ('errorCode' in preview) return preview;
                            return await preparePreviewCreateContinuation(preview, prepared, opened.content,
                                request.context, !request.approvalReplay) ?? null;
                        }
                    } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
                }
                if (!copy.success || !copy.data.copyPlan) return null;
                const children = copyEnvironmentChildren(copy.data.copyPlan);
                return children.length ? { children } : null;
            }
            if (request.actionId !== DEPLOYMENT_TEARDOWN_ACTION_ID_V1) return null;
            // The Action owner classifies volume inventory as a preview. It has
            // no destructive child effects or prepared receipt to review.
            if (getActionSpec(request.actionId).safetyForInput?.(request.input) === 'safe') return null;
            try {
                const input = DeploymentTeardownPreparedInputV1Schema.parse(request.input);
                if (input.serverId !== host.serverId) return failure('server_scope_mismatch');
                if ('detachKeepRunning' in input || 'nothingDeployed' in input) return null;
                const environment = await targetHostReaders.readEnvironment({ environmentId: input.environmentId, targetLinkId: input.targetLinkId, context: request.context });
                return await planTeardownChildren({ ...request, input }, environment);
            } catch (error) { return failure(request.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
        },
        deploymentAction: (async (actionId, input, context, creationReview = undefined) => {
            if (actionId === DEPLOYMENT_ENVIRONMENT_GET_ACTION_ID_V1) {
                const opened = await executeOpenedDeploymentEnvironmentGetForHost(input, context, {
                    expectedServerId: host.serverId,
                    readMetadata: request => readEnvironmentMetadata(request),
                    open,
                    assertCurrent,
                });
                if (opened) return opened;
            }
            if (actionId === DEPLOYMENT_BACKUP_CONFIGURE_ACTION_ID_V1) {
                const selected = DeploymentBackupConfigureInputV1Schema.safeParse(input);
                return selected.success ? createDeploymentBackupConfigure()(selected.data, context) : failure('invalid_parameters');
            }
            if (actionId === DEPLOYMENT_ENVIRONMENT_LIST_ACTION_ID_V1 && 'projection' in input && input.projection === 'previewHead') {
                const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!selected.success) return failure('invalid_parameters');
                if (selected.data.serverId !== host.serverId) return failure('server_scope_mismatch');
                const { projection: _projection, ...requested } = selected.data;
                try {
                    const signedPage = context.externalActionExecutionAuthorization?.binding.actionId === actionId
                        ? await storageDeps.readSignedPreviewPage(selected.data, context) : undefined;
                    const result = signedPage?.result ?? await storage(actionId, requested, context);
                    if ('ok' in result && !result.ok && 'errorCode' in result) return result;
                    const page = DeploymentActionOutputSchemasV1['deployments.environments.list'].parse(result);
                    if (!page.ok) return page;
                    const admissions = signedPage?.admissions && new Map(signedPage.admissions.map(row => [row.artifactId, row.admission]));
                    return await readDeploymentEnvironmentListPreviewHeadsForHost(page, context, {
                        open: admissions === undefined ? open : (id, current) => {
                            const admission = admissions.get(id);
                            if (!admission) return Promise.resolve(null);
                            const authorize = artifactAuthorization(current, actionId);
                            return open(id, current, async request => {
                                const signed = await authorize(request);
                                return signed && request.method === 'GET' && request.path === `/v1/artifacts/${encodeURIComponent(id)}`
                                    ? { ...signed, [DEPLOYMENT_PREVIEW_ARTIFACT_READ_HEADER_V1]: admission } : signed;
                            });
                        },
                        ...(context.externalActionExecutionAuthorization ? {} : { openMany }),
                        assertCurrent,
                    });
                } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (actionId === 'deployments.receipts.get') {
                const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!selected.success) return failure('invalid_parameters');
                const { projection, ...requested } = selected.data;
                // A receipt read by its own id reads within the Environment Home bound at issuance.
                const boundEnvironmentId = context.externalActionExecutionAuthorization?.binding.environmentId;
                const address = requested.environmentId === undefined && boundEnvironmentId !== undefined
                    ? { ...requested, environmentId: boundEnvironmentId } : requested;
                try {
                    let result: unknown = await storage(actionId, address, context);
                    if (context.surface === 'plugin' && context.actionCaller?.kind === 'plugin'
                        && !context.externalActionExecutionAuthorization && address.environmentId !== undefined
                        && isRecord(result) && result.ok === false
                        && (result.error === 'deployment_unavailable' || result.errorCode === 'deployment_unavailable')) {
                        const retained = readRetainedPlatformDeploymentObservationForHost({
                            serverId: address.serverId, environmentId: address.environmentId, deploymentId: address.deploymentId,
                        }, context.actionCaller);
                        if (retained) result = await retained.readReceipt(context.signal);
                    }
                    if (isActionExecuteFailure(result)) return result;
                    const detail = DeploymentReceiptGetResultV1Schema.parse(result);
                    if (!detail.ok) return detail;
                    if (projection === 'previewHead') {
                        return await readDeploymentPreviewHeadForHost(detail, context, {
                            readEnvironment: environmentId => readDeploymentEnvironmentForHost({ environmentId, context },
                                { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
                            open, assertCurrent,
                        });
                    }
                    if (projection === 'previewStatus') {
                        return await readDeploymentPreviewStatusForHost(address, detail, context, {
                            readEnvironment: environmentId => readDeploymentEnvironmentForHost({ environmentId, context },
                                { readMetadata: readEnvironmentMetadata, open, assertCurrent }),
                            open, assertCurrent,
                            listDomains: (environmentId, cursor) => storage('deployments.domains.list', {
                                serverId: address.serverId, environmentId, ...(cursor ? { cursor } : {}),
                            }, context),
                        });
                    }
                    const binding = context.externalActionExecutionAuthorization?.binding;
                    const comparison = projection === 'investigation' && isDeploymentTelemetryCompareAdmissionV1(binding?.deploymentReadAdmission);
                    if (comparison && binding?.accountEncryptionMode && !context.externalActionExecutionAuthorization?.requesterAccountProjection) {
                        const mode = binding.accountEncryptionMode;
                        // The comparison has an exact signed Receipt read. Only the original Account's
                        // local E2EE custody can open its envelope. Plain reads need no credentials.
                        const encryption = mode === 'e2ee' && binding.accountId === readAccountIdFromToken(host.credentials.token)
                            ? host.credentials.encryption : null;
                        const store = createAccountArtifactStore({ accountContent: { accountId: binding.accountId, encryption },
                            getAccountEncryptionMode: async () => mode });
                        return await readDeploymentReceiptActionFactsV1(detail, { ...address, projection }, deployment =>
                            openDeploymentReceiptForHost(deployment, context, { assertCurrent: assertHttpAuthority,
                                open: id => atHome(() => store.readKeyholdingContent(id, { signal: context.signal,
                                    authorizationHeaders: artifactAuthorization(context) })) }));
                    }
                    return await readDeploymentReceiptActionFactsV1(detail, { ...address, projection }, deployment => openReceipt(deployment, context));
                } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (actionId === 'deployments.observation.get') {
                const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!selected.success) return failure('invalid_parameters');
                if (selected.data.serverId !== host.serverId) return failure('target_mismatch');
                try {
                    return await readDeploymentObservationForHost(selected.data, context, { open, assertCurrent,
                        ...(context.externalActionExecutionAuthorization ? {} : { openMany }),
                        readEnvironment: (environmentId, context) => readEnvironmentMetadata({ environmentId, context }),
                        readReceipt: readReceiptMetadata });
                } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && 'mode' in input && input.mode === 'preview') {
                const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!selected.success || !('mode' in selected.data)) return failure('invalid_parameters');
                return ownServerTeardown.preview(selected.data, context);
            }
            if (actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && context.resumeActionRequest
                && context.operationAcceptance?.actionId === actionId) {
                const prepared = DeploymentTeardownInputV1Schema.safeParse(input);
                if (!prepared.success || prepared.data.serverId !== host.serverId) return failure('deployment_conflict');
                const operation = await host.readOperation?.(context.operationAcceptance.operationId, context);
                const reference = operation?.domainRef;
                if (!operation || operation.actionId !== actionId || reference?.kind !== 'deployment'
                    || reference.serverId !== prepared.data.serverId || reference.environmentId !== prepared.data.environmentId) {
                    return failure('deployment_conflict');
                }
                // The retained invocation already admitted this exact receipt. It
                // resumes through dispatch without repeating Home begin or review.
                const [environment, receipt] = await Promise.all([
                    readEnvironmentMetadata({ environmentId: reference.environmentId, context }),
                    readReceiptMetadata(reference.environmentId, reference.deploymentId, context),
                ]);
                return dispatchReceipt({ actionId, input: prepared.data, context, receipt: { ok: true,
                    environmentId: reference.environmentId, revision: environment.environment.revision,
                    deploymentId: receipt.deployment.id, deploymentRevision: receipt.deployment.revision,
                    state: receipt.deployment.state } });
            }
            const recovery = actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1 && ('detachKeepRunning' in input || 'nothingDeployed' in input)
                ? null : await recoverInterruptedReceipt(actionId, input, context);
            if (recovery) return recovery;
            if (actionId === 'deployments.restart') {
                const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!parsed.success) return failure('invalid_parameters');
                return createDeploymentRestartActionForHost({ ...host, assertCurrent: assertHttpAuthority })(parsed.data, context);
            }
            if (isDeploymentDataSizeActionIdV1(actionId)) {
                const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!parsed.success) return failure('invalid_parameters');
                return createDeploymentDataSizeActionForHost({ ...targetHost, assertCurrent: assertHttpAuthority,
                    ensureServiceObservations: host.ensureServiceObservations })(parsed.data, context);
            }
            if (actionId === 'deployments.environments.update' || (actionId === 'deployments.environments.create'
                && ('contentArtifactId' in input || !('mode' in input) || input.mode !== 'preview'))) {
                try {
                    if (await definitionRole(context) !== 'manage'
                        && !(actionId === 'deployments.environments.update' && isAdmittedTelemetryFunnelUpdate(context, input))) {
                        return refuse(actionId === 'deployments.environments.create' ? 'deployment_access_denied' : 'action_forbidden');
                    }
                }
                catch (error) { return failure(errorCode(error), error); }
            }
            if (actionId === 'deployments.environments.update' && 'cloudflareWorkerBuilds' in input) {
                const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                if (!parsed.success) return failure('invalid_parameters');
                const port = context.hostReviewedChild;
                const child = port?.preparedChildren?.find(item => item.role === DEPLOYMENT_WORKER_BUILDS_SETTINGS_CHILD_ROLE_V1);
                if (!port || !child) return failure('action_forbidden');
                try {
                    if (parsed.data.mode === 'preview') {
                        const result = await port.invoke(child);
                        return result.ok ? { ok: true, environmentId: parsed.data.environmentId, revision: parsed.data.expectedRevision,
                            workerBuildsOptions: DeploymentWorkerBuildsOptionsV1Schema.parse(result.result) } : result;
                    }
                    const result = await storage(actionId, parsed.data, context, creationReview);
                    if (!('ok' in result) || !result.ok) return result;
                    const updated = await port.invoke(child);
                    return updated.ok ? result : updated;
                } catch (error) { return failure(errorCode(error), error); }
            }
            if (actionId === 'deployments.health.current') {
                const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                return selected.success ? readCurrentHealth(selected.data, context) : failure('invalid_parameters');
            }
            if (isDeploymentDomainDnsActionIdV1(actionId)) {
                try {
                    const result = await domainDnsActions.execute(actionId, input, context);
                    return result ? result.ok ? DeploymentActionOutputSchemasV1[actionId].parse(result.result) : result : failure('action_forbidden');
                } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (isDeploymentDomainChildActionIdV1(actionId)) {
                if (actionId === 'deployments.domains.verify' && 'projection' in input
                    && input.projection === 'certificateRenewal') return await domainActions(actionId, input, context);
                const provider = await prepareContributedDomain.execute(actionId, input, context);
                const result = provider ? provider.ok ? DeploymentActionOutputSchemasV1[actionId].parse(provider.result) : provider
                    : await domainActions(actionId, input, context);
                if ('ok' in result && result.ok && 'environmentId' in result && 'domain' in result) {
                    const lease = tryAcquireAuthoritativePluginRuntimeRegistryLease();
                    try { lease?.registry.currentDomainEdgeObservation?.withdrawDomain(result.environmentId, result.domain.id); }
                    finally {
        const activeLease = lease;
        await settleDeploymentCleanup('plugin_runtime_registry_lease', activeLease ? () => activeLease.release() : undefined, 'deployment.registry_lease.cleanup');
    }
                    if (result.domain.deletedAtMs !== undefined) await settleRemovedDomain(result.domain, context.signal);
                }
                return result;
            }
            if (actionId === 'deployments.targets.link') {
                let recovery: DeploymentTargetLinkProviderIntentInputV1 | undefined;
                try {
                    let intent = DeploymentActionInputSchemasV1[actionId].parse(input);
                    // Only the private, exact child issued by the Create parent can carry a data Create acknowledgment.
                    const createdByParent = readHostReviewedChildOperationV1(context, actionId, input)?.parent.actionId === 'deployments.environments.create';
                    let acknowledgedCreate = createdByParent && 'provider' in intent
                        && (intent.provider.providerResourceOrigin === 'created' || intent.provider.providerResourceOrigin === 'createdBranch');
                    if ('provider' in intent && intent.provisioned === true) recovery = { ...intent,
                        provider: normalizeDeploymentTargetLinkOriginV1(intent.provider) };
                    if ('providerCreate' in intent && (!context.operationOwnerUpdate || !context.hostReviewedChild)) {
                        return failure('source_unavailable');
                    }
                    let readLinkMetadata = readEnvironmentMetadata;
                    let target = null;
                    if ('statelessMove' in intent && intent.statelessMove) {
                        const { statelessMove, ...replacement } = intent;
                        try {
                            const selected = { environmentId: replacement.environmentId, context };
                            const metadata = await readEnvironmentMetadata(selected);
                            const previous = metadata.targetLinks.find(link => link.id === replacement.replacesLinkId
                                && link.deletedAtMs === undefined && link.detachedAtMs === undefined);
                            if (readDeploymentTargetLinkSelectionConflictV1(replacement, metadata.environment, previous)
                                || previous?.source.kind !== 'host' || previous.source.id !== replacement.targetId
                                || previous.activeDeploymentId !== statelessMove.sourceDeploymentId) {
                                return { ...failure('deployment_conflict'), effectAttempted: false };
                            }
                            readLinkMetadata = async () => metadata;
                            const [environment, receipt] = await Promise.all([
                                readDeploymentEnvironmentForHost(selected, { readMetadata: readLinkMetadata, open, assertCurrent }),
                                targetHostReaders.readAnyReceipt({ ...selected, deploymentId: statelessMove.sourceDeploymentId }),
                            ]);
                            const source = resolveStatelessDeploymentMoveSourceV1(receipt, environment.content);
                            if (!source) return { ...failure('deployment_source_unavailable'), effectAttempted: false };
                            if ('errorCode' in source) return { ok: false, ...source,
                                error: 'The serving app has local data. Review its storage before moving.', effectAttempted: false };
                            if (!isDeepStrictEqual(source.sourceIntent, statelessMove.sourceIntent)) {
                                return { ...failure('deployment_conflict'), effectAttempted: false };
                            }
                            admitDeploymentSourceIntent(environment, source.sourceIntent);
                            if (source.sourceIntent.kind === 'stored') {
                                const localData = await readStoredComposeMoveStorageFailure(source.sourceIntent.document, source.services);
                                if (localData) {
                                    const details = localData.details;
                                    let error = 'Move could not verify the serving Compose storage. Review the stored definition before retrying.';
                                    if (details) {
                                        if (details.reason === 'writable_host_bind') {
                                            error = `Service ${details.service} uses a writable host bind at ${details.mount}. If it holds no app data, mark it :ro or read_only: true, deploy, and retry Move.`;
                                        } else if (details.reason === 'anonymous_volume') {
                                            error = `Service ${details.service} uses an anonymous volume at ${details.mount}. Review its data before moving.`;
                                        } else {
                                            error = `Move could not verify mount ${details.mount} for service ${details.service}. Review the stored definition before retrying.`;
                                        }
                                    }
                                    return { ok: false, ...localData, error, effectAttempted: false };
                                }
                            }
                        } catch (error) {
                            return { ...failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error), effectAttempted: false };
                        }
                        intent = replacement;
                    }
                    if (intent.role === 'runtime' && intent.source?.kind === 'plugin') {
                        target = await readRuntimeLinkTarget(intent.source);
                        if (!target || target.role !== 'runtime' || target.targetKind !== intent.targetKind) {
                            return failure('deployment_target_role_unavailable');
                        }
                        const checkSource = readDeploymentTargetSourceCheckV1(target);
                        if (checkSource || 'providerCreate' in intent) {
                            const selected = { environmentId: intent.environmentId, context };
                            const metadata = await readEnvironmentMetadata(selected);
                            readLinkMetadata = async () => metadata;
                            if ('providerCreate' in intent) {
                                const replaces = intent.replacesLinkId;
                                const previous = metadata.targetLinks.find(link => link.id === replaces
                                    && link.deletedAtMs === undefined && link.detachedAtMs === undefined);
                                const conflict = readDeploymentTargetLinkSelectionConflictV1(intent, metadata.environment, previous);
                                if (conflict) {
                                    const remedy = conflict === 'runtime_target_link'
                                        ? 'The current runtime Link must match the exact Link selected for replacement. Choose that Link or an Environment with no runtime Link.'
                                        : 'The Environment or reviewed Link has changed. Refresh it before creating the provider project.';
                                    return { ok: false, errorCode: 'deployment_conflict', effectAttempted: false, error: remedy,
                                        details: { requiredFact: 'deploymentActionResult', remedy } };
                                }
                            }
                            if (checkSource) {
                                const environment = await readDeploymentEnvironmentForHost(selected, { readMetadata: readLinkMetadata, open, assertCurrent });
                                const sourceRefusal = checkSource(environment.content.definition.kind === 'folder' ? null : readDeploymentDefinitionSourceKindV1(environment.content.definition));
                                if (sourceRefusal) return failure(sourceRefusal);
                            }
                        }
                    }
                    if ('providerCreate' in intent) {
                        // An existing resource already linked elsewhere gets no provider write.
                        const existingIdentity = intent.providerCreate.existingResource ? intent.providerCreate.providerIdentity : undefined;
                        const linked = existingIdentity ? await findExistingTargetLinkForHost({ context, input: {
                            serverId: intent.serverId, source: intent.source, targetKind: intent.targetKind, environmentId: intent.environmentId,
                            ...(intent.replacesLinkId ? { replacesLinkId: intent.replacesLinkId } : {}),
                            provider: { providerIdentity: existingIdentity } } },
                        { serverHttpBaseUrl: host.serverHttpBaseUrl, artifacts, readMetadata: readLinkMetadata, assertCurrent, artifactAuthorization })
                            : undefined;
                        if (linked) return linked;
                        const created = await createRuntimeTargetForHost(intent, context);
                        if (!created.ok) return created;
                        recovery = created.recovery;
                        intent = recovery;
                        acknowledgedCreate = true;
                    }
                    const prepared = await prepareTargetLinkForHost({ input: intent, context, acknowledgedCreate }, {
                        serverHttpBaseUrl: host.serverHttpBaseUrl, artifacts,
                        readMetadata: readLinkMetadata, assertCurrent, artifactAuthorization,
                    });
                    if ('contentArtifactId' in prepared) {
                        const linked = await storage(actionId, prepared, context);
                        if (recovery && 'ok' in linked && linked.ok === false) return DeploymentTargetLinkProvisionedResultV1Schema.parse({
                            ok: false, error: 'deployment_link_incomplete', recovery,
                            failure: 'errorCode' in linked ? linked : { ok: false, errorCode: linked.error, error: linked.error, details: linked,
                                failureCause: readActionFailureCauseV1({ phase: 'deployment.target_link.associate',
                                    errorClass: 'UnknownThrownValue', errorCode: linked.error, httpStatus: null }) },
                        });
                        if ('ok' in linked && linked.ok === false && ('errorCode' in linked ? linked.errorCode : linked.error) === 'deployment_content_unavailable') {
                            return { ...failure('deployment_content_unavailable'),
                                error: 'deployment_content_unavailable (target_link.content_associate: storage_refused)' };
                        }
                        const productionBranchOutcome = recovery?.provider.preparedNative?.productionBranchOutcome;
                        const createdResourceName = readCreatedPlatformResourceName(recovery?.provider);
                        return 'ok' in linked && linked.ok
                            ? { ...linked, ...(productionBranchOutcome ? { productionBranchOutcome } : {}),
                                ...(createdResourceName ? { createdResourceName } : {}) }
                            : linked;
                    }
                    return prepared;
                } catch (error) {
                    if (error instanceof RuntimeTargetCreationCheckpointError) recovery = error.recovery;
                    const cause = error instanceof TargetLinkPreparationError || error instanceof RuntimeTargetCreationCheckpointError ? error.cause : error;
                    const refused = failure(context.signal?.aborted ? 'cancelled'
                        : cause instanceof ArtifactEncryptionMaterialUnavailableError ? 'client_required' : errorCode(cause), cause);
                    const httpStatus = readHttpStatus(cause);
                    // A Home read refused before this Link carries its typed failure as the cause.
                    const readDetails = (value: unknown) => value !== null && typeof value === 'object' && 'details' in value ? value.details : undefined;
                    const invalid = DeploymentInvalidV1Schema.safeParse(readDetails(cause) ?? (cause instanceof Error ? readDetails(cause.cause) : undefined));
                    const preparedFailure = error instanceof TargetLinkPreparationError
                        ? { ...refused, ...(invalid.success && invalid.data.error === refused.errorCode ? { details: invalid.data } : {}),
                            error: `${refused.error} (target_link.${error.step}: ${error.reason}${httpStatus === null ? '' : `, http_status=${httpStatus}`})` } : refused;
                    if (recovery) return DeploymentTargetLinkProvisionedResultV1Schema.parse({
                        ok: false, error: 'deployment_link_incomplete', recovery, failure: preparedFailure,
                    });
                    return preparedFailure;
                }
            }
            if (actionId === 'deployments.environments.create' && !('contentArtifactId' in input)) {
                const { actionInputValidationFailure, actionInputIssueFailure } = await import('@happier-dev/protocol/actions/executor/actionInputValidation');
                const intent = DeploymentEnvironmentCreateIntentInputV1Schema.safeParse(input);
                if (!intent.success) return actionInputValidationFailure(intent.error);
                if (intent.data.mode !== 'preview') return intent.data.definition?.from === 'catalogApp'
                    ? getTemplates().instantiateCreate(intent.data, context, creationReview)
                    : actionInputIssueFailure({ code: 'invalid_value', path: ['mode'], acceptedValues: ['preview'] });
                const prepared = await prepareEnvironmentCreate({ input: intent.data, context });
                return 'errorCode' in prepared ? prepared : DeploymentEnvironmentCreatePreviewV1Schema.parse({
                    kind: 'preview', input: prepared.input, review: prepared.preview });
            }
            if (actionId === 'deployments.environments.update' && 'mode' in input && input.mode === 'preview') {
                // A preview writes nothing, so a refused or failed read is a typed refusal, never an unknown outcome.
                try {
                    const selected = DeploymentActionInputSchemasV1[actionId].safeParse(input);
                    if (!selected.success) return failure('invalid_parameters');
                    const request = selected.data;
                    const detail = await readEnvironmentMetadata({ environmentId: request.environmentId, context });
                    const proposed = request.patch?.previewTemplate;
                    if (proposed) {
                        if (detail.environment.revision !== request.expectedRevision) return failure('deployment_conflict');
                        if (request.previewWatcher === 'options') {
                            if (proposed.forkPreviews === 'approveEachCommit') {
                                const eligibility = await prepareProposedPreviewForkEligibilityForHost(request, detail,
                                    proposed.runtimeTargetLinkId, input => storage('deployments.environments.list', input, context));
                                if (eligibility.kind !== 'eligible') return refusePreviewForkEligibilityForHost(eligibility);
                            }
                            if (detail.environment.controllerMachineId !== host.machineId) return failure('machine_unavailable');
                            const options = await previewEnrollment.watchOptions(proposed, context);
                            if (!options) return failure('source_unavailable');
                            if ('ok' in options) return options;
                            return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision, previewWatcher: options };
                        }
                        const forkEligibility = await prepareProposedPreviewForkEligibilityForHost(request, detail,
                            proposed.runtimeTargetLinkId,
                            input => storage('deployments.environments.list', input, context));
                        return { ok: true, environmentId: detail.environment.id, revision: detail.environment.revision, forkEligibility };
                    }
                    const defaultsHost = atHome(() => creationDefaultsHost(context));
                    const preview = await atHome(() => prepareDeploymentEnvironmentDefaultsForHost({
                        input: request, environment: detail, context,
                    }, defaultsHost));
                    const backupSourceChoices = request.defaultsFor === 'backups' ? await atHome(async () => {
                        if (!host.runtime.prepareBackupSourceChoices) throw new PluginError({ code: 'unsupported_action',
                            message: 'Backup source preparation is unavailable on this host' });
                        const environment = await readDeploymentEnvironmentForHost({ environmentId: request.environmentId, context }, {
                            readMetadata: async () => detail, open, assertCurrent,
                        });
                        const targetLinks = await readTargetLinks(environment.targetLinks.filter(isCurrentManagedDataLinkV1), context,
                            environment.environment);
                        return host.runtime.prepareBackupSourceChoices({ environment: { ...environment, targetLinks }, context });
                    }) : undefined;
                    return { ...preview,
                        ...(backupSourceChoices ? { backupSourceChoices } : {}) };
                } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
            }
            if (actionId === 'deployments.environments.create') {
                const prepared = DeploymentEnvironmentCreateInputV1Schema.safeParse(input);
                if (!prepared.success) {
                    const { actionInputValidationFailure } = await import('@happier-dev/protocol/actions/executor/actionInputValidation');
                    return actionInputValidationFailure(prepared.error);
                }
                if (prepared.data.copyFrom) return createEnvironmentWithCopyForHost({ input: prepared.data, context, creationReview }, {
                    create: storage,
                    readEnvironment: request => readDeploymentEnvironmentForHost(request, {
                        readMetadata: readEnvironmentMetadata, open, assertCurrent,
                    }),
                });
            }
            if (actionId === 'deployments.publish.prepare') return getTemplates().preparePublishEntry(DeploymentActionInputSchemasV1[actionId].parse(input), context);
            if (isDeploymentNativeReadActionIdV1(actionId)) return nativeReads(actionId, input, context);
            if (actionId !== 'deployments.deploy') return storage(actionId, input, context, creationReview);
            const parsed = DeploymentDeployInputV1Schema.safeParse(input);
            if (!parsed.success || parsed.data.whenBusy !== 'supersede') return storage(actionId, input, context);
            try {
                if (parsed.data.serverId !== host.serverId) return failure('server_scope_mismatch');
                const prepared = await preparePendingDeploymentForHost({ input: parsed.data, context }, {
                    readEnvironment: () => readEnvironmentMetadata({ environmentId: parsed.data.environmentId, context }),
                    ...pendingDeploymentContent(context),
                });
                const reviewedPreview = readHostAdmittedReviewedChildV1(context)?.role === 'preview.deploy';
                // Carry the pending owner's sealed operand in the same reviewed proof.
                const pendingContext = reviewedPreview
                    ? retainHostReviewedChildAdmissionV1(context, actionId, parsed.data, prepared.input) : context;
                if (!pendingContext) return failure('action_forbidden');
                const result = await storage(actionId, prepared.input, pendingContext);
                if ('errorCode' in result || !('ok' in result) || !result.ok || !('kind' in result) || result.kind !== 'pending') return result;
                if (result.environmentId !== prepared.input.environmentId
                    || result.actionOperationId !== prepared.intent.actionOperationId) return failure('deployment_conflict');
                return await waitForPendingDeploymentForHost({ ...prepared, result, context }, {
                    credentials: host.credentials, serverHttpBaseUrl: host.serverHttpBaseUrl,
                    readEnvironment: () => readEnvironmentMetadata({ environmentId: prepared.input.environmentId, context }),
                    readReceipts: () => storage('deployments.receipts.list', { serverId: prepared.input.serverId,
                        environmentId: prepared.input.environmentId, inProgressOnly: true }, context),
                    assertCurrent: () => assertCurrent(context),
                    async cancel(fresh) {
                        await fresh.assertCurrent();
                        const authorization = fresh.callerInputAuthorization;
                        // Never substitute the accepted Deploy root or the
                        // machine custodian's bearer for this fresh requester.
                        if (!authorization?.requesterHttpProjection) return refuse('action_forbidden');
                        const ownerAccountId = context.externalActionExecutionAuthorization?.binding.accountId
                            ?? context.runtimeAccountId ?? readAccountIdFromToken(host.credentials.token);
                        const installationId = readInstallationIdentityIfExistsSync()?.installationId;
                        if (!ownerAccountId || !installationId) return refuse('action_forbidden');
                        await cancelPendingDeploymentForHost({
                            context: fresh,
                            operationId: prepared.intent.actionOperationId,
                            scope: { accountId: ownerAccountId, machineId: host.machineId },
                            custody: { serverId: host.serverId, installationId },
                        });
                    },
                    async resume(): Promise<ReturnType<typeof DeploymentReceiptResultV1Schema.parse> | ActionExecuteFailure> {
                        if (!host.executePreparedPendingDeploy) return failure('unsupported_action');
                        await definitionRole(context);
                        const sourceIntent = prepared.intent.sourceIntent;
                        const fresh = await prepareAdmittedDeployCandidate({ environmentId: prepared.input.environmentId,
                            targetLinkId: prepared.input.targetLinkId, sourceIntent,
                            ...(reviewedPreview && sourceIntent.kind === 'repository' ? { sha: sourceIntent.sha } : {}),
                            ...(prepared.intent.sourceMethod ? { sourceMethod: prepared.intent.sourceMethod } : {}),
                            ...(prepared.intent.onFailure ? { onFailure: prepared.intent.onFailure } : {}),
                            requestKey: prepared.intent.requestKey, whenBusy: 'supersede', context });
                        if (!fresh.ok) return fresh;
                        if (!sameStrictJsonValue(fresh.content.sourceIntent, prepared.intent.sourceIntent)
                            || fresh.content.sourceMethod !== prepared.intent.sourceMethod
                            || (fresh.content.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE)
                                !== (prepared.intent.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE)) return failure('target_mismatch');
                        const resumedInput = { ...fresh.input, pendingDeploy: prepared.input.pendingDeploy };
                        const resumedContext = reviewedPreview
                            ? retainHostReviewedChildAdmissionV1(context, actionId, parsed.data, resumedInput) : context;
                        if (!resumedContext) return failure('action_forbidden');
                        const resumed = await host.executePreparedPendingDeploy(resumedInput, resumedContext);
                        return resumed.ok ? DeploymentReceiptResultV1Schema.parse(resumed.result) : resumed;
                    },
                });
            } catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
        }) satisfies NonNullable<ActionExecutorDeps['deploymentAction']>,
        async deploymentTemplateInstantiate(...args: Parameters<ReturnType<typeof getTemplates>['instantiate']>) {
            try { await requireDefinitionManage(args[1]); return await getTemplates().instantiate(...args); }
            catch (error) { return failure(errorCode(error), error); }
        },
        deploymentMoveToRepository: (...args: Parameters<ReturnType<typeof createMoveToRepository>>) => createMoveToRepository()(...args),
        prepareDeploymentEnvironmentCreate: prepareEnvironmentCreate,
        async prepareDeploymentTemplateInstantiation({ input, context, executeCanonicalAction }: Parameters<NonNullable<ActionExecutorDeps['prepareDeploymentTemplateInstantiation']>>[0]) {
            try { await requireDefinitionManage(context); return await getTemplates().prepare(input, context, executeCanonicalAction); }
            catch (error) { return failure(errorCode(error), error); }
        },
        resolveEnvironmentApprovalScope: storageDeps.resolveEnvironmentApprovalScope,
        async resolveServiceExportBinding(binding: TcpTunnelServiceExportBindingV1, signal: AbortSignal) {
            const identity = readInstallationIdentityIfExistsSync();
            if (!identity || !host.acquirePluginRuntimeRegistryLease) return null;
            signal.throwIfAborted();
            await host.ensureServiceObservations?.({ environmentId: binding.service.environmentId, serviceId: binding.service.serviceId });
            const lease = await host.acquirePluginRuntimeRegistryLease();
            try {
                const { homeServerIdentityId } = await resolveOwnServerDeploymentIdentityForHost({
                    happierHomeDir: configuration.happyHomeDir, serverId: host.serverId, environmentId: binding.service.environmentId });
                const owner = lease.registry.projectManagedServices;
                const handle = owner.resolveEnvironmentService(homeServerIdentityId, binding.service);
                if (!handle) return null;
                const admission = await resolvePrivateServiceExportAdmissionForHost({
                    kind: 'applied', exportKey: binding.exportKey, machineId: host.machineId, installationId: identity.installationId,
                    exports: handle.appliedServiceExports ?? [], row: owner.machineServiceRows.read(handle), signal,
                });
                return admission.kind === 'iroh' ? { binding: admission.serviceExport, retirementSignal: handle.retirementSignal } : null;
            } catch (error) {
                signal.throwIfAborted();
                if (error instanceof Error && 'code' in error && error.code === 'reference_unavailable') return null;
                throw error;
            } finally { await settleDeploymentCleanup('plugin_runtime_registry_lease', () => lease.release(), 'deployment.registry_lease.cleanup'); }
        },
        readDeploymentEnvironment: targetHostReaders.readEnvironment,
        readPreparedDeploymentContent,
        readSetupAppArtifact: (input: Readonly<{ contentArtifactId: string }>, context: ActionExecutorContext) => open(input.contentArtifactId, context),
        async readPendingDeploymentRecovery(input: unknown, context: ActionExecutorContext) {
            const parsed = DeploymentDeployInputV1Schema.safeParse(input);
            if (!parsed.success || parsed.data.whenBusy !== 'supersede') return undefined;
            const authorization = context.externalActionExecutionAuthorization;
            const identity = readInstallationIdentityIfExistsSync();
            if (!authorization || !identity) return refuse('action_forbidden');
            return readPendingDeploymentRecoveryOperation({ input: parsed.data, context,
                scope: { accountId: authorization.binding.accountId, machineId: host.machineId },
                custody: { serverId: host.serverId, installationId: identity.installationId },
                read: () => readEnvironmentMetadata({ environmentId: parsed.data.environmentId, context }),
                async validate(currentInput, current, operationId) {
                    await validatePendingDeploymentInputForHost({ input: currentInput, current, operationId, context }, pendingDeploymentContent(context));
                },
            });
        },
        async prepareDeployCandidate(originalRequest: DaemonDeploymentCandidateRequest,
            observedEnvironment?: DeploymentEnvironmentDetailV1): Promise<DaemonDeploymentCandidateResult> {
            try {
                const environment = await admitCandidateRequest(originalRequest,
                    observedEnvironment ? requireOpenedDeploymentEnvironmentForHost(observedEnvironment) : undefined);
                return await prepareAdmittedDeployCandidate(originalRequest, environment);
            } catch (error) { return failure(errorCode(error), error); }
        },
        async prepareDeploymentAction(originalRequest: DaemonDeploymentPreparationRequest): Promise<DaemonDeploymentPreparationResult> {
            try {
                const originalInput = originalRequest.input;
                const recoveryChild = readHostAdmittedReviewedChildV1(originalRequest.context)?.role === DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1;
                const reviewedReentry = recoveryChild ? undefined
                    : originalRequest.context.externalActionExecutionAuthorization?.binding.deploymentCandidatePublication?.reviewed;
                if (!reviewedReentry && !recoveryChild) {
                    const recovery = await recoverInterruptedReceipt(originalRequest.actionId, originalInput, originalRequest.context);
                    if (recovery) return recovery;
                }
                const parent = originalRequest.context.hostReviewedChild?.parent;
                const reviewedCreate = readHostAdmittedReviewedParentV1(originalRequest.context.hostReviewedChild);
                const forkDeployment = reviewedCreate?.actionId === 'deployments.environments.create'
                    && DeploymentEnvironmentCreateInputV1Schema.safeParse(reviewedCreate.input).success
                    && 'preview' in reviewedCreate.input;
                const template = parent?.actionId === 'deployments.templates.instantiate'
                    ? DeploymentTemplateInstantiateInputV1Schema.safeParse(parent.input) : null;
                // The template parent reviews its explicit deploy effect before
                // creating the definition. It does not carry a pre-built Deploy candidate.
                const templateDeployment = template?.success && template.data.mode === 'apply'
                    && readDeploymentTemplateDeployIntentV1(template.data)?.requestKey === originalInput.requestKey
                    || parent?.actionId === 'deployments.environments.create'
                        && isTemplateDeploymentRoot(originalRequest.context)
                        && parent.input.requestKey === originalInput.requestKey;
                const replayingDeployment = originalRequest.context.approvedActionReplay && !templateDeployment && !forkDeployment && !recoveryChild;
                const authorsCandidate = !('contentArtifactId' in originalInput);
                if (reviewedReentry && authorsCandidate) return failure('approval_stale');
                let preparationEnvironment: OpenedDeploymentEnvironmentDetailV1 | undefined;
                let preparationPromotion: Awaited<ReturnType<typeof readStoredPromotionCandidateForHost>> | undefined;
                let retainedSource: DeploymentReceiptDetailV1 | undefined;
                let preparedCandidate: Readonly<{ title: string; content: DeploymentContentV1 }> | undefined;
                let input: OwnServerDeploymentReviewRequest['input'];
                const createCandidate = async (environment: DeploymentEnvironmentDetailV1, rawContent: DeploymentContentV1, targetLinkArtifactId: string) => {
                    const openedEnvironment = requireOpenedDeploymentEnvironmentForHost(environment);
                    const context = originalRequest.context;
                    const content = stripDurableDeploymentReceiptTextExcerpts(rawContent);
                    const header = createDeploymentReceiptArtifactHeaderV1(openedEnvironment.content.name, content);
                    const receiptOf = await readReceiptOf(environment.environment, targetLinkArtifactId, context);
                    const created = await atHome(async () => createDeploymentArtifactForHost({ artifacts, projectSourceId: environment.environment.projectSourceId, environmentId: environment.environment.id, receiptOf,
                        owner: environment.environment.owner,
                        assertCurrent: () => assertEnvironmentContentOwnerCurrent({ environmentId: environment.environment.id, context }, environment.environment.owner),
                        content: { prepareRecipients: true,
                            ...await candidateIdentity(environment.environment.id, context, 'receipt', environment.environment),
                            header,
                            body: JSON.stringify(content), signal: context.signal,
                            beforeWrite: () => assertCurrent(context), authorizationHeaders: candidateArtifactAuthorization(context),
                        } }));
                    preparedCandidate = { title: header.title, content };
                    return { contentArtifactId: created.artifactId, contentHeaderVersion: created.revision.headerVersion,
                        contentBodyVersion: created.revision.bodyVersion };
                };
                if ('contentArtifactId' in originalInput) input = originalInput;
                else if (isDeploymentPromoteActionIdV1(originalRequest.actionId) && 'sourceDeploymentId' in originalInput) {
                    if (originalInput.serverId !== host.serverId) return failure('server_scope_mismatch');
                    if (replayingDeployment) return failure('invalid_parameters');
                    const prepared = await preparePromotionForHost({ input: originalInput, context: originalRequest.context }, {
                        ...targetHostReaders, readReceipt: targetHostReaders.readAnyReceipt, readSourceContent: readPromotionSourceContent, readProjectRepository,
                        async createCandidate(environment, content, targetLinkArtifactId) {
                            if (usesCapturedPromotionSource(originalRequest.actionId, environment.environment.protection)) {
                                await definitionRole(originalRequest.context);
                            } else {
                                await requireDefinitionManage(originalRequest.context);
                            }
                            await admitPreview(environment, originalRequest.context);
                            return createCandidate(environment, content, targetLinkArtifactId);
                        },
                    });
                    input = prepared.input;
                    preparationPromotion = prepared.promotion;
                    retainedSource = prepared.sourceReceipt;
                    preparationEnvironment = requireOpenedDeploymentEnvironmentForHost(prepared.environment);
                }
                else if (originalRequest.actionId === 'deployments.rollback' && 'deploymentId' in originalInput) {
                    await definitionRole(originalRequest.context);
                    if (originalInput.serverId !== host.serverId) return failure('server_scope_mismatch');
                    if (replayingDeployment) return failure('invalid_parameters');
                    const request = { environmentId: originalInput.environmentId, context: originalRequest.context };
                    const prepared = await prepareRollbackForHost({ input: originalInput, context: request.context }, {
                        ...targetHostReaders, readReceipt: targetHostReaders.readAnyReceipt, createCandidate,
                    });
                    input = prepared.input;
                    retainedSource = prepared.retained;
                    preparationEnvironment = requireOpenedDeploymentEnvironmentForHost(prepared.environment);
                }
                else {
                    if (originalRequest.actionId !== 'deployments.deploy' || 'deploymentId' in originalInput || 'sourceDeploymentId' in originalInput || 'hostedCredential' in originalInput) return failure('invalid_parameters');
                    if (originalInput.serverId !== host.serverId) return failure('server_scope_mismatch');
                    preparationEnvironment = await admitCandidateRequest({ environmentId: originalInput.environmentId, context: originalRequest.context,
                        ...(originalInput.sourceIntent ? { sourceIntent: originalInput.sourceIntent } : {}),
                        ...(originalInput.sha ? { sha: originalInput.sha } : {}),
                        ...(originalInput.sourceMethod ? { sourceMethod: originalInput.sourceMethod } : {}),
                        ...(originalInput.services ? { services: originalInput.services } : {}) });
                    const pending = await readCompactPending(originalInput, originalRequest.context);
                    const captured = pending?.captured;
                    if (pending && host.preparePendingDeploymentObservation) {
                        const observe = await host.preparePendingDeploymentObservation({ input: originalInput,
                            admission: pending.admission, pendingDeploy: pending.pendingDeploy, context: originalRequest.context,
                            async validateOriginalInput(original, context) {
                                const current = await readCompactPending(originalInput, context);
                                if (!current || !isDeepStrictEqual(current.admission, pending.admission)
                                    || !isDeepStrictEqual(current.pendingDeploy, pending.pendingDeploy)) return refuse('deployment_conflict');
                                // This is observation, not a new receipt claim. The original
                                // runner input intentionally retains its pre-pending CAS.
                                await validatePendingDeploymentInputForHost({ input: { ...original, pendingDeploy: current.pendingDeploy },
                                    current: current.current, operationId: pending.admission.actionOperationId, context }, pendingDeploymentContent(context));
                            },
                        });
                        if (observe) return { observePendingOperation: async context => {
                            try { return await observe(context); }
                            catch (error) { return failure(context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
                        } };
                    }
                    // An approved compact replay may only observe an already
                    // active invocation; it never authors a replacement candidate.
                    if (replayingDeployment) return failure('invalid_parameters');
                    preparationEnvironment ??= await targetHostReaders.readEnvironment({ environmentId: originalInput.environmentId,
                        context: originalRequest.context }, pending?.current);
                    const candidate = await prepareAdmittedDeployCandidate({ environmentId: originalInput.environmentId,
                        admittedTemplateSource: originalRequest.admittedTemplateSource,
                        targetLinkId: captured?.targetLinkId ?? originalInput.targetLinkId, context: originalRequest.context,
                        ...(captured ? { sourceIntent: captured.sourceIntent } : originalInput.sourceIntent ? { sourceIntent: originalInput.sourceIntent } : {}),
                        ...(!captured && originalInput.sha ? { sha: originalInput.sha } : {}),
                        ...(captured?.sourceMethod ? { sourceMethod: captured.sourceMethod }
                            : originalInput.sourceMethod ? { sourceMethod: originalInput.sourceMethod } : {}),
                        ...(captured?.onFailure ? { onFailure: captured.onFailure }
                            : originalInput.onFailure ? { onFailure: originalInput.onFailure } : {}),
                        ...((captured?.services ?? originalInput.services) ? { services: captured?.services ?? originalInput.services } : {}),
                        ...(originalInput.requestKey ? { requestKey: originalInput.requestKey } : {}),
                        ...(originalInput.whenBusy ? { whenBusy: originalInput.whenBusy } : {}) }, preparationEnvironment);
                    if (!candidate.ok) return candidate;
                    preparedCandidate = { title: createDeploymentReceiptArtifactHeaderV1(preparationEnvironment.content.name,
                        candidate.content).title, content: candidate.content };
                    if (captured && (!sameStrictJsonValue(candidate.content.sourceIntent, captured.sourceIntent)
                        || candidate.content.sourceMethod !== captured.sourceMethod
                        || !isDeepStrictEqual(candidate.content.services, captured.services)
                        || (candidate.content.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE)
                            !== (captured.onFailure ?? DEFAULT_OWN_SERVER_DEPLOYMENT_ON_FAILURE))) return failure('target_mismatch');
                    input = pending ? { ...candidate.input, pendingDeploy: pending.pendingDeploy } : candidate.input;
                }
                const request = { ...originalRequest, input };
                if (request.input.serverId !== host.serverId) return failure('server_scope_mismatch');
                await assertCurrent(request.context);
                let candidate: { ok: true; title: string; content: DeploymentContentV1 } | ReturnType<typeof readDeploymentReceiptArtifactV1>;
                let environment: DeploymentEnvironmentDetailV1;
                if (!preparedCandidate && !preparationEnvironment) {
                    const [openedCandidate, loadedEnvironment] = await Promise.allSettled([
                        open(request.input.contentArtifactId, request.context, candidateArtifactAuthorization(request.context)),
                        targetHostReaders.readEnvironment({ environmentId: request.input.environmentId, context: request.context }),
                    ]);
                    if (openedCandidate.status === 'rejected') throw openedCandidate.reason;
                    candidate = readDeploymentReceiptArtifactV1(request.input, openedCandidate.value);
                    if (!candidate.ok) return reviewedReentry && candidate.error === 'deployment_conflict'
                        ? failure('approval_stale', candidate) : failure(candidate.error, candidate);
                    if (loadedEnvironment.status === 'rejected') throw loadedEnvironment.reason;
                    environment = loadedEnvironment.value;
                } else {
                    candidate = preparedCandidate ? { ok: true as const, ...preparedCandidate }
                        : readDeploymentReceiptArtifactV1(request.input, await open(request.input.contentArtifactId,
                            request.context, candidateArtifactAuthorization(request.context)));
                    if (!candidate.ok) return reviewedReentry && candidate.error === 'deployment_conflict'
                        ? failure('approval_stale', candidate) : failure(candidate.error, candidate);
                    environment = preparationEnvironment ?? await targetHostReaders.readEnvironment({
                        environmentId: request.input.environmentId, context: request.context });
                }
                if (!authorsCandidate) {
                    if (request.actionId === 'deployments.deploy') requireDeploymentSecretScope(environment);
                    await admitPreview(environment, request.context, candidate.content.sourceIntent?.kind === 'repository'
                        ? candidate.content.sourceIntent.sha : undefined);
                    const role = await definitionRole(request.context);
                    if (role === 'use') {
                        if (request.actionId === 'deployments.promote') {
                            if (!usesCapturedPromotionSource(request.actionId, environment.environment.protection)) return failure('action_forbidden');
                        } else {
                            retainedSource = request.actionId === 'deployments.rollback' && 'deploymentId' in request.input
                                ? await targetHostReaders.readReceipt({ environmentId: request.input.environmentId,
                                    deploymentId: request.input.deploymentId, context: request.context }) : undefined;
                            admitUseDeploymentDefinition(environment, candidate.content, request.input.targetLinkId, retainedSource?.content);
                        }
                    }
                }
                const metadata = { environment: environment.environment, targetLinks: environment.targetLinks.map(item => item.targetLink) };
                const selectedLink = metadata.targetLinks.find(link => link.id === request.input.targetLinkId);
                if (reviewedReentry && (environment.environment.revision !== request.input.expectedRevision
                    || selectedLink?.revision !== request.input.expectedTargetLinkRevision)) return failure('approval_stale');
                if (!selectedLink) return failure('target_mismatch');
                if (selectedLink.source.kind === 'plugin') {
                    if (!authorsCandidate && request.actionId === 'deployments.promote' && 'artifact' in request.input) {
                        admitPromotionArtifactForTarget(request.input, selectedLink);
                    }
                    if (request.actionId === 'deployments.deploy' && 'services' in request.input && request.input.services)
                        return failure('unsupported_action');
                    const platform = DeploymentPlatformContentV1Schema.safeParse(candidate.content);
                    if (!platform.success) return failure('invalid_parameters');
                    return await contributedTarget.prepareAction(request, platform.data, environment,
                        preparedCandidate !== undefined || Boolean(reviewedReentry), retainedSource);
                }
                const nativeCandidate = DeploymentOwnServerContentV1Schema.parse(candidate.content);
                const reviewedRecovery = (basis: OwnServerDeploymentReview['inputBasis']): Readonly<{ hostReviewedChildren?: HostReviewedChildrenPlanV1 }> =>
                    isDeploymentRolloutActionIdV1(request.actionId) && request.actionId !== DEPLOYMENT_ROLLBACK_ACTION_ID_V1
                    && basis.ownServer?.migration && (basis.ownServer.migrationFailurePolicy === 'restoreBackupAndRollbackCode'
                        || basis.ownServer.migrationFailurePolicy === 'rollbackCodeOnly')
                        ? { hostReviewedChildren: { children: [{ action: DEPLOYMENT_ROLLBACK_ACTION_ID_V1,
                            role: DEPLOYMENT_ROLLOUT_RECOVERY_CHILD_ROLE_V1 }] } }
                        : {};
                if (reviewedReentry && !nativeCandidate.ownServer) return failure('approval_stale');
                if (request.actionId === 'deployments.deploy') {
                    assertReviewedDeploymentSource({ intent: request.input, content: nativeCandidate });
                }
                if (replayingDeployment && !nativeCandidate.ownServer) return failure('invalid_parameters');
                let effectInput = request.input;
                let content = nativeCandidate;
                let contentOwner: DeploymentEnvironmentDetailV1['environment']['owner'] | undefined = environment.environment.owner;
                const contentEnvironmentRequest = { environmentId: request.input.environmentId, context: request.context };
                const readContentOwner = async () => contentOwner ??= (await readEnvironmentMetadata(contentEnvironmentRequest)).environment.owner;
                const assertContentOwnerCurrent = async () => originalRequest.admittedTemplateSource
                    ? assertCurrent(request.context) : assertEnvironmentContentOwnerCurrent(contentEnvironmentRequest, await readContentOwner());
                let candidateEnvironmentContent: NonNullable<DeploymentEnvironmentDetailV1['content']> | undefined;
                let sourceImageArchives: NonNullable<DeploymentContentV1['ownServer']>['imageArchives'];
                let promotionReview: z.infer<typeof DeploymentPromotionReviewV1Schema> | undefined;
                if (request.actionId === 'deployments.promote') {
                    if (!('sourceDeploymentId' in request.input)) return failure('deployment_invalid');
                    const promotion = preparationPromotion ?? await readStoredPromotionCandidateForHost({ input: request.input, context: request.context }, targetHostReaders);
                    const { sourceReceipt, destination } = promotion;
                    contentOwner = destination.environment.owner;
                    sourceImageArchives = request.input.artifact === 'image' ? sourceReceipt.content.ownServer?.imageArchives : undefined;
                    candidateEnvironmentContent = promotion.candidateEnvironmentContent;
                    const definition = candidateEnvironmentContent.definition;
                    const incumbent = destination.content.definition;
                    const capturedProduction = usesCapturedPromotionSource(request.actionId, destination.environment.protection);
                    if (!capturedProduction && definition.kind === 'stored' && incumbent.kind === 'stored') {
                        await admitStoredComposeDefinition(definition);
                        promotionReview = { artifact: request.input.artifact, previousDocument: incumbent.document, candidateDocument: definition.document,
                            sourceRevision: projectDeploymentReviewRevisionV1(sourceReceipt.content.sourceIntent, sourceReceipt.content.commitSubject) };
                    } else if (capturedProduction && request.input.artifact === 'rebuild') {
                        promotionReview = { artifact: 'rebuild',
                            sourceRevision: projectDeploymentReviewRevisionV1(sourceReceipt.content.sourceIntent, sourceReceipt.content.commitSubject) };
                    }
                    const { ownServer: _review, ...unreviewed } = nativeCandidate;
                    content = createStoredPromotionReceiptContentForHost(promotion, nativeCandidate.onFailure);
                    // Only the preparation that checked where the deployment came from marks it for this Environment.
                    if (content.secretMark !== nativeCandidate.secretMark) return failure('target_mismatch');
                    if (nativeCandidate.ownServer) {
                        if (nativeCandidate.previewDomain) content = { ...content, previewDomain: nativeCandidate.previewDomain };
                        if (nativeCandidate.domainUrlFacts) content = { ...content, domainUrlFacts: nativeCandidate.domainUrlFacts };
                        if (!isDeepStrictEqual(unreviewed, content)) return failure('target_mismatch');
                        if (!isDeepStrictEqual(nativeCandidate.ownServer.imageArchives, sourceImageArchives)) return failure('target_mismatch');
                        if (capturedProduction) {
                            if (request.input.destinationContent.contentArtifactId !== destination.environment.contentArtifactId
                                || request.input.destinationContent.contentHeaderVersion !== destination.environment.contentHeaderVersion
                                || request.input.destinationContent.contentBodyVersion !== destination.environment.contentBodyVersion) {
                                return failure(reviewedReentry ? 'approval_stale' : 'target_mismatch');
                            }
                        } else {
                            const retained = readDeploymentEnvironmentContentForHost({ ...request.input.destinationContent,
                                environmentId: destination.environment.id, owner: destination.environment.owner },
                                await open(request.input.destinationContent.contentArtifactId, request.context,
                                    reviewedReentry ? candidateArtifactAuthorization(request.context) : undefined), request.context);
                            if (!retained.ok) return failure(reviewedReentry && retained.error === 'deployment_conflict'
                                ? 'approval_stale' : 'target_mismatch', retained);
                            if (!isDeepStrictEqual(retained.content, candidateEnvironmentContent)) return failure('target_mismatch');
                        }
                        content = nativeCandidate;
                    } else if (promotionReview && 'candidateDocument' in promotionReview) {
                        const created = await atHome(async () => createDeploymentArtifactForHost({ artifacts,
                            owner: destination.environment.owner, projectSourceId: destination.environment.projectSourceId, environmentId: destination.environment.id,
                            assertCurrent: assertContentOwnerCurrent, content: {
                            ...await candidateIdentity(request.input.environmentId, request.context, 'environment', metadata.environment, request.admittedTemplateSource),
                            header: { kind: DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, title: destination.content.name },
                            body: JSON.stringify(candidateEnvironmentContent), signal: request.context.signal,
                            beforeWrite: () => assertCurrent(request.context), authorizationHeaders: candidateArtifactAuthorization(request.context) } }));
                        effectInput = { ...request.input, destinationContent: { contentArtifactId: created.artifactId,
                            contentHeaderVersion: created.revision.headerVersion, contentBodyVersion: created.revision.bodyVersion } };
                    }
                }
                if (!content.previewDomain && !content.domainUrlFacts && !nativeCandidate.ownServer) {
                    const urlFacts = await prepareDeploymentUrlFacts({ environmentId: request.input.environmentId,
                        targetLinkId: selectedLink.id, context: request.context, sourceIntent: content.sourceIntent },
                    candidateEnvironmentContent ?? requireOpenedDeploymentEnvironmentForHost(environment).content);
                    if (urlFacts.previewDomain || urlFacts.domainUrlFacts) content = { ...content, ...urlFacts };
                }
                if (!isDeepStrictEqual(content, candidate.content)) {
                    const durableContent = stripDurableDeploymentReceiptTextExcerpts(content);
                    const owner = await readContentOwner();
                    const receiptOf = await readReceiptOf(metadata.environment, selectedLink.contentArtifactId, request.context);
                    const effective = await atHome(async () => createDeploymentArtifactForHost({ artifacts, owner, projectSourceId: metadata.environment.projectSourceId, environmentId: metadata.environment.id, receiptOf,
                        assertCurrent: assertContentOwnerCurrent, content: { prepareRecipients: true, header: createDeploymentReceiptArtifactHeaderV1(candidate.title, durableContent),
                        ...await candidateIdentity(request.input.environmentId, request.context, 'receipt', metadata.environment, request.admittedTemplateSource),
                        body: JSON.stringify(durableContent), signal: request.context.signal, beforeWrite: () => assertCurrent(request.context),
                        authorizationHeaders: candidateArtifactAuthorization(request.context) } }));
                    effectInput = { ...effectInput, contentArtifactId: effective.artifactId,
                        contentHeaderVersion: effective.revision.headerVersion, contentBodyVersion: effective.revision.bodyVersion };
                }
                if (replayingDeployment && nativeCandidate.ownServer) {
                    if (!reviewedReentry && (environment.environment.revision !== request.input.expectedRevision
                        || selectedLink.revision !== request.input.expectedTargetLinkRevision)) {
                        const conflict = failure('deployment_conflict', new Error('deployment_conflict'));
                        return { ...conflict, effectAttempted: false,
                            details: { serverId: host.serverId, environmentId: request.input.environmentId,
                                targetLinkId: request.input.targetLinkId, requiredFact: 'currentEnvironmentRevision',
                                currentEnvironmentRevision: environment.environment.revision,
                                remedy: 'Review again against the current Environment revision before approving the deployment.' } };
                    }
                    admitOwnServerDeploymentTargetLink(selectedLink, host.machineId, environment.environment.controllerMachineId);
                    const replay = request.context.approvedActionReplay;
                    const basis = nativeCandidate.ownServer.approvedInputBasis;
                    const effectiveEnvironmentContent = candidateEnvironmentContent ?? requireOpenedDeploymentEnvironmentForHost(environment).content;
                    const expectedBuildMachineId = environment.environment.buildMachineId
                        ?? (request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1 ? environment.environment.controllerMachineId ?? undefined : undefined);
                    const carriedReview = replay?.deploymentReview;
                    const reviewRecord = isRecord(carriedReview) ? carriedReview : null;
                    const matchesCarriedReview = carriedReview !== undefined
                        && (promotionReview
                            ? reviewRecord !== null && 'deployment' in reviewRecord
                                && isDeepStrictEqual(reviewRecord.promotion, normalizeStrictJsonValue(promotionReview))
                            : request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1
                                ? reviewRecord !== null && reviewRecord.rollbackData === ('restoreBackupId' in request.input && request.input.restoreBackupId ? 'restoreBackup' : 'keep')
                                : true);
                    const matchesBasis = basis.environmentId === environment.environment.id
                        && basis.environmentRevision === request.input.expectedRevision
                        && basis.targetLinkId === selectedLink.id
                        && basis.targetLinkRevision === selectedLink.revision
                        && isDeepStrictEqual(basis.sourceIntent, content.sourceIntent)
                        && isDeepStrictEqual(basis.images, content.images)
                        && isDeepStrictEqual(basis.bindings, effectiveEnvironmentContent.bindings)
                        && isDeepStrictEqual(basis.ownServer, effectiveEnvironmentContent.ownServer)
                        && isDeepStrictEqual(basis.members, selectedLink.members.map(({ machineId, installationId }) => ({ machineId, installationId })))
                        && isDeepStrictEqual(content.machines, selectedLink.machines)
                        && content.buildMachineId === expectedBuildMachineId
                        && (!content.services || basis.services.every(service => content.services!.includes(service)))
                        && (!usesCapturedPromotionImages(request.actionId, environment.environment.protection, request.input)
                            || (basis.servicePlatforms !== undefined
                                && basis.servicePlatforms.every(pair => content.images.some(image => image.service === pair.service
                                    && normalizeNativeComposePlatform(image.platform) === normalizeNativeComposePlatform(pair.platform)))));
                    if (typeof replay?.artifactId === 'string' && replay.artifactId.length > 0
                        && (replay.deploymentRolloutIdentity === undefined || replay.deploymentRolloutIdentity.actionId === request.actionId)
                        && matchesCarriedReview && matchesBasis) {
                        return { input: effectInput, preview: carriedReview, ...reviewedRecovery(basis) };
                    }
                }
                const retainedRollbackReceipt = request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1
                    && retainedSource && retainedSource.content.platform === undefined
                    ? { ...retainedSource, content: retainedSource.content } : undefined;
                const reviewed = await target.review({ ...request, input: effectInput, content, environment,
                    ...(retainedRollbackReceipt ? { retainedRollbackReceipt } : {}),
                    ...(candidateEnvironmentContent ? { candidateEnvironmentContent } : {}) });
                const preview = promotionReview ? { deployment: reviewed.reviewedEffect, promotion: promotionReview }
                    : request.actionId === DEPLOYMENT_ROLLBACK_ACTION_ID_V1
                        ? normalizeStrictJsonValue({ ...readRecord(reviewed.reviewedEffect),
                            rollbackData: 'restoreBackupId' in request.input && request.input.restoreBackupId ? 'restoreBackup' : 'keep' })
                        : reviewed.reviewedEffect;
                if (nativeCandidate.ownServer) {
                    return { input: effectInput, preview, ...reviewedRecovery(reviewed.inputBasis) };
                }
                const reviewedContent = stripDurableDeploymentReceiptTextExcerpts({ ...content, ownServer: { approvedInputBasis: reviewed.inputBasis,
                    ...(sourceImageArchives === undefined ? {} : { imageArchives: sourceImageArchives }) } });
                const reviewedBody = JSON.stringify(reviewedContent);
                if (authorsCandidate || request.context.externalActionExecutionAuthorization?.binding.deploymentCandidatePublication
                    && effectInput.contentArtifactId === request.context.externalActionExecutionAuthorization.binding.deploymentCandidatePublication.contentArtifactId) {
                    // This invocation owns the fresh candidate. Retain the same
                    // identity P42 admitted; supplied/approved heads remain immutable.
                    const updated = await atHome(() => artifacts.update({ artifactId: effectInput.contentArtifactId,
                        expectedRevision: { headerVersion: effectInput.contentHeaderVersion, bodyVersion: effectInput.contentBodyVersion },
                        header: createDeploymentReceiptArtifactHeaderV1(candidate.title, reviewedContent), body: reviewedBody,
                        signal: request.context.signal, beforeWrite: () => assertCurrent(request.context),
                        authorizationHeaders: candidateArtifactAuthorization(request.context) }));
                    if (!updated.ok) return failure(updated.errorCode);
                    return { input: { ...effectInput, contentHeaderVersion: updated.revision.headerVersion,
                        contentBodyVersion: updated.revision.bodyVersion }, preview, ...reviewedRecovery(reviewed.inputBasis) };
                }
                const owner = await readContentOwner();
                const receiptOf = await readReceiptOf(metadata.environment, selectedLink.contentArtifactId, request.context);
                const created = await atHome(async () => createDeploymentArtifactForHost({ artifacts, owner, projectSourceId: metadata.environment.projectSourceId, environmentId: metadata.environment.id, receiptOf,
                    assertCurrent: assertContentOwnerCurrent, content: { prepareRecipients: true, header: createDeploymentReceiptArtifactHeaderV1(candidate.title, reviewedContent),
                    ...await candidateIdentity(request.input.environmentId, request.context, 'receipt', metadata.environment, request.admittedTemplateSource),
                    body: reviewedBody,
                    signal: request.context.signal, beforeWrite: () => assertCurrent(request.context),
                    authorizationHeaders: candidateArtifactAuthorization(request.context) } }));
                return { input: { ...effectInput, contentArtifactId: created.artifactId,
                    contentHeaderVersion: created.revision.headerVersion, contentBodyVersion: created.revision.bodyVersion },
                    preview, ...reviewedRecovery(reviewed.inputBasis) };
            } catch (error) { return failure(originalRequest.context.signal?.aborted ? 'cancelled' : errorCode(error), error); }
        },
    };
    return deps;
}
