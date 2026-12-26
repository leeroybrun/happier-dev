import { ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES, ACCOUNT_ML_DSA_65_SIGNATURE_BYTES } from '../crypto/accountMlDsa65.js';
import { InputOptionSchema } from '../inputs/inputFields.js';
import { readRecord } from '../inputs/inputRecords.js';
import { DeploymentRailpackReviewV1Schema } from './deploymentReviewV1.js';
import { DeploymentEnvironmentTelemetrySetInputV1Schema, DeploymentEnvironmentTelemetrySetSuccessV1Schema,
  DeploymentTelemetryTokenHashV1Schema } from './deploymentTelemetryV1.js';
export * from './deploymentTelemetryV1.js';
import {
  DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1, DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1, DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1, DEPLOYMENT_PREPARE_ACTION_ID_V1,
  DEPLOYMENT_ENVIRONMENT_MAINTENANCE_SET_ACTION_ID_V1,
  DEPLOYMENT_CANCEL_ACTION_ID_V1,
  DEPLOYMENT_HEALTH_CURRENT_ACTION_ID_V1,
  DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1, DEPLOYMENT_RESTART_ACTION_ID_V1, DEPLOYMENT_TARGET_CHECK_ACTION_ID_V1,
  DEPLOYMENT_TEARDOWN_ACTION_ID_V1, DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1,
  isDeploymentAccountMachineTransportActionIdV1, isDeploymentActionIdV1,
  isDeploymentBackupActionIdV1, isDeploymentChildRootActionIdV1, isDeploymentNativeReadActionIdV1,
  isDeploymentReadActionIdV1, type DeploymentActionIdV1,
} from './deploymentActionIdsV1.js';
import type { ActionExecutionPlacement } from '../actions/actionSpecs.js';
import { ApprovalProfileIdV1Schema } from '../actions/approvalProfileIdV1.js';
import { DeploymentDomainDnsInputV1Schema, DeploymentDomainDnsResultV1Schema } from './deploymentDomainDnsV1.js';
import { DeploymentDomainIdInUseFailureV1Schema } from './deploymentDomainFailureV1.js';
import { DeploymentDomainTunnelDispositionV1Schema } from './deploymentDomainProviderResultV1.js';
export * from './deploymentDomainDnsV1.js';
export { isDeploymentDomainDnsActionIdV1, isDeploymentDomainDnsVerifyActionIdV1, DEPLOYMENT_DOMAIN_DNS_CREATE_ACTION_ID_V1, DEPLOYMENT_DOMAIN_DNS_VERIFY_ACTION_ID_V1 } from './deploymentActionIdsV1.js';
import { DeploymentBindingsSetInputV1Schema } from './deploymentBindingPatchV1.js';
export { DeploymentBindingsPreparedInputV1Schema, DeploymentBindingsSetInputV1Schema, type DeploymentBindingsPreparedInputV1, type DeploymentBindingsSetInputV1 } from './deploymentBindingPatchV1.js';
import { DeploymentDeployInputV1Schema, DeploymentDeployActionInputV1Schema, DeploymentHostedDeployIntentInputV1Schema, DeploymentHostedRollbackIntentInputV1Schema, DeploymentRollbackInputV1Schema, DeploymentRollbackActionInputV1Schema, isPreparedHostedDeploymentActionV1 } from './deploymentDeployIntentV1.js';
export { DeploymentHostedCredentialPinV1Schema, DeploymentDeployInputV1Schema, DeploymentDeployActionInputV1Schema, DeploymentRollbackInputV1Schema, DeploymentRollbackIntentInputV1Schema, DeploymentRollbackActionInputV1Schema, type DeploymentDeployInputV1, type DeploymentDeployActionInputV1, type DeploymentRollbackInputV1, type DeploymentRollbackIntentInputV1, type DeploymentRollbackActionInputV1 } from './deploymentDeployIntentV1.js';
import { DeploymentPromoteInputV1Schema, DeploymentPromoteActionInputV1Schema } from './deploymentPromoteIntentV1.js';
export { DeploymentPromoteInputV1Schema, DeploymentPromoteActionInputV1Schema, type DeploymentPromoteActionInputV1, type DeploymentPromoteInputV1 } from './deploymentPromoteIntentV1.js';
import { DeploymentTargetUnlinkInputV1Schema, DeploymentTeardownDispositionV1Schema, DeploymentTeardownActionInputV1Schema } from './deploymentTeardownRequestV1.js';
export { DEPLOYMENT_TEARDOWN_STEPS_V1, DeploymentTeardownStepV1Schema, DeploymentTargetUnlinkInputV1Schema, DeploymentTeardownReasonV1Schema, DeploymentTeardownDispositionV1Schema, DeploymentTeardownInputV1Schema, DeploymentDataCreationReferenceV1Schema, DeploymentTeardownIntentInputV1Schema, DeploymentTeardownDetachInputV1Schema, DeploymentTeardownNothingDeployedInputV1Schema, DeploymentTeardownPreparedInputV1Schema, DeploymentTeardownAuthoredInputV1Schema, DeploymentTeardownActionInputV1Schema, DeploymentTeardownAdmissionInputV1Schema, DeploymentTeardownActionAdmissionInputV1Schema, type DeploymentTargetUnlinkInputV1, type DeploymentDataCreationReferenceV1, type DeploymentTeardownIntentInputV1, type DeploymentTeardownNothingDeployedInputV1, type DeploymentTeardownPreparedInputV1, type DeploymentTeardownAuthoredInputV1, type DeploymentTeardownActionInputV1, type DeploymentTeardownInputV1, type DeploymentTeardownAdmissionInputV1 } from './deploymentTeardownRequestV1.js';
import { DeploymentEnvironmentCreateIntentInputV1Schema } from './deploymentTemplateInstantiationV1.js';
export { DeploymentEnvironmentCreateIntentInputV1Schema, type DeploymentEnvironmentCreateIntentInputV1 } from './deploymentTemplateInstantiationV1.js';
import { DeploymentTelemetryFunnelV1Schema } from './deploymentTelemetryV1.js';
import { DeploymentFolderReviewRevisionV1Schema } from './deploymentFolderReviewRevisionV1.js';
import { z } from '../zodRuntimePolicy.js';
import { AlwaysOnLimitFailureV1Schema } from '../plans/accountPlanV1.js';
import { DeploymentTargetVariablesReadResultV1Schema, DeploymentTargetVariablesSyncResultV1Schema } from '../plugins/contributions/deploymentTargetVariablesV1.js';
import { DeploymentCreationDefaultsV1Schema, ResolvedDeploymentCreationDefaultsV1Schema, DeploymentConfigurationDefaultsForV1Schema } from '../projects/deploymentCreationDefaultsV1.js';
import { deploymentControllerMissingFailureV1, DeploymentControllerAvailabilityV1Schema } from './deploymentControllerAvailabilityV1.js';
import { DeploymentPreviewForkEligibilityV1Schema } from './deploymentPreviewTemplateV1.js';
import { DeploymentEnvironmentCopyRestoreV1Schema } from './deploymentEnvironmentCopyV1.js';
import { ConnectedAccountActionFormSelectionV1Schema } from '../connect/connectedAccountPurposeBindings.js';
import { DeploymentTextV1Schema, EnvironmentVariableBindingInputV1Schema } from './storedAppInputV1.js';
export * from './deploymentControllerAvailabilityV1.js';
import { ActionExecuteFailureSchema, ActionFailureCauseV1Schema, type ActionExecuteFailure } from '../actions/actionExecutionResult.js';
export { buildDeploymentTargetLinkInputV1 } from './targetLinkInput.js';
export { buildDeploymentTeardownInputV1, selectDeploymentTeardownDomainScopeV1 } from './teardownInput.js';
import { DeploymentTeardownRequestInputV1Schema } from './deploymentTeardownRequestV1.js';
import { DeploymentTeardownVolumesV1Schema, DeploymentTeardownPreviewV1Schema } from './deploymentTeardownVolumesV1.js';
export * from './deploymentTeardownVolumesV1.js';
export { DeploymentTeardownRequestInputV1Schema, type DeploymentTeardownRequestInputV1 } from './deploymentTeardownRequestV1.js';
import { DeploymentInvalidV1Schema } from './deploymentInvalidV1.js';
export { DeploymentInvalidV1Schema, type DeploymentInvalidV1 } from './deploymentInvalidV1.js';
export { buildDeploymentPromoteInputV1 } from './promoteInput.js';
export * from './deploymentReceiptEventsV1.js';
import { DeploymentReceiptFailureSummaryV1Schema, DeploymentReceiptInvestigationV1Schema, PlatformFailureEnrollmentReadBackV1Schema, PlatformFailureEnrollmentV1Schema } from './deploymentReceiptEventsV1.js';

import { lazyDefinition, lazyZodSchema } from '../lazyZodSchema.js';
import { DeploymentNativeCleanupWarningV1Schema, DeploymentReceiptAcceptedResultV1Schema } from './deploymentReceiptResultV1.js';
import { DeploymentFailureRecoveryV1Schema, DeploymentRuntimeReinstallV1Schema } from './deploymentFailureRecoveryV1.js';
import { DeploymentBackupRestoreInputV1Schema, DeploymentBackupRestoreResultV1Schema } from './deploymentBackupRestoreV1.js';
export * from './deploymentBackupRestoreV1.js';
import { DeploymentBackupActionInputSchemasV1, DeploymentBackupActionResultSchemasV1, DeploymentBackupSourceV1Schema,
  DeploymentBackupPolicyV1Schema, DeploymentBackupRunInputV1Schema } from './deploymentBackupActionsV1.js';
export * from './deploymentBackupActionsV1.js';
import { DeploymentBackupConfigureInputV1Schema, DeploymentBackupConfigureResultV1Schema } from './deploymentBackupConfigureV1.js';
export * from './deploymentBackupConfigureV1.js';
export { DEPLOYMENT_BACKUP_ACTION_IDS_V1, isDeploymentBackupActionIdV1, type DeploymentBackupActionIdV1,
  DEPLOYMENT_BACKUP_HISTORY_ACTION_ID_V1, DEPLOYMENT_BACKUP_INVENTORY_ACTION_ID_V1, DEPLOYMENT_BACKUP_RUN_ACTION_ID_V1,
  DEPLOYMENT_BACKUP_VERIFY_ACTION_ID_V1, DEPLOYMENT_BACKUP_PRUNE_ACTION_ID_V1, DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1,
} from './deploymentActionIdsV1.js';
import { DeploymentRestartInputV1Schema } from './deploymentRestartV1.js';
import { MachineServiceControlResultV1Schema } from '../actions/specs/machine/services.js';
export { DeploymentRestartInputV1Schema, type DeploymentRestartInputV1 } from './deploymentRestartV1.js';
export { DeploymentReceiptAcceptedResultV1Schema, type DeploymentReceiptAcceptedResultV1 } from './deploymentReceiptResultV1.js';
import { projectZodProtocolSchema } from '../plugins/actions/internalProtocolZodAdapter.js';
import { computeCanonicalDomainSeparatedDigest } from '../crypto/canonicalDigest.js';
import { createCanonicalJsonSigningInput } from '../crypto/canonicalJson.js';
import { MachineInstallationProofV1Schema } from '../machines/identity/installationKeySchemas.js';
import { MachineCustodianV1Schema } from '../machines/machineAccessV1.js';
import { DeploymentMachinePlacementDiagnosticV1Schema, type DeploymentMachinePlacementDiagnosticV1 } from './deploymentFailureFactsV1.js';
export { DeploymentMachinePlacementDiagnosticV1Schema, type DeploymentMachinePlacementDiagnosticV1 };
import { PluginIdSchema } from '../plugins/pluginId.js';
import { PluginContributionIdentityV1Schema } from '../plugins/contributionIdentity.js';
import { withStrictJsonInput } from '../json/strictJsonValue.js';
import { asProtocolZod } from '../plugins/actions/internalProtocolZodAdapter.js';
import { ProjectSourceOwnerV1Schema, ProjectSourceV1Schema, ProjectSourcesListInputV1Schema } from '../projects/sources/projectSourceV1.js';
import { ScmHostingRepositoryIdentityV1Schema } from '../scm/hostingRepositoryIdentity.js';
import { ArtifactJsonUpdateHttpInputV1Schema } from '../artifacts/artifactMutationHttpV1.js';
import { ArtifactHttpReadV1Schema } from '../artifacts/artifactAccessV1.js';
import { ArtifactQuotaExceededV1Schema } from '../artifacts/artifactActionsV1.js';
import { isDeploymentChildEffectActionIdV1, isDeploymentTargetLinkActionIdV1, type DeploymentTransportActionIdV1 } from './deploymentActionIdsV1.js';
import { DeploymentEnvironmentRefV1Schema } from './deploymentEnvironmentRefV1.js';
import { DeploymentDeployIntentInputV1Schema } from './deploymentDeployIntentV1.js';

import { DeploymentPromoteIntentInputV1Schema } from './deploymentPromoteIntentV1.js';
export { DeploymentPromoteIntentInputV1Schema, type DeploymentPromoteIntentInputV1 } from './deploymentPromoteIntentV1.js';
import { DeploymentEnvironmentCopyReviewV1Schema } from './deploymentEnvironmentCopyV1.js';
export * from './deploymentEnvironmentCopyV1.js';
export { DeploymentDeployIntentInputV1Schema, type DeploymentDeployIntentInputV1 } from './deploymentDeployIntentV1.js';
export { DeploymentDeploySemanticInputV1Schema, type DeploymentDeploySemanticInputV1 } from './deploymentDeployIntentV1.js';
export { DeploymentEnvironmentRefV1Schema, type DeploymentEnvironmentRefV1 } from './deploymentEnvironmentRefV1.js';
import { DeploymentHostedCredentialPinV1Schema, DeploymentIdentifierV1Schema, DeploymentRevisionV1Schema, DeploymentTimestampV1Schema,
} from './deploymentIdentifiersV1.js';
import { DeploymentArtifactContentReferenceV1Schema, DeploymentEnvironmentContentCasV1Schema } from './deploymentArtifactContentReferenceV1.js';
import { DeploymentPreviewPullRequestIdV1Schema as deploymentPreviewPullRequestIdV1Schema,
  DeploymentPreviewReferenceV1Schema } from './deploymentPreviewReferenceV1.js';


import { DeploymentTargetCredentialPrincipalV1Schema, DeploymentTargetFindPreviewPullRequestRefV1Schema, DeploymentTargetFindPreviewResultV1Schema, DeploymentTargetLinkProviderContentV1Schema, DeploymentTargetCreateInputV1Schema, DeploymentTargetProductionBranchOutcomeV1Schema, DeploymentTargetProviderIdentityV1Schema } from '../plugins/contributions/deploymentTargetRolesV1.js';
import { ScmBranchSourceRefSchema } from '../scm/remoteNormalization.js';
import { ScmCommitOidSchema } from '../scm/commitPublication.js';
import { PrivateBrokerCredentialBindingV1Schema, PrivateBrokerTargetPinV1Schema } from './deploymentBrokerScopeV1.js';
import { SignedPrivateBrokerEffectV1Schema } from './deploymentBrokerEffectV1.js';
import { DeploymentBrokerGrantCloseV1Schema } from './deploymentBrokerGrantV1.js';

export { PrivateBrokerCredentialBindingV1Schema, PrivateBrokerTargetPinV1Schema } from './deploymentBrokerScopeV1.js';
import { DeploymentBindingSavedSecretRevisionsV1Schema, DeploymentEnvironmentSecretScopeV1Schema } from './deploymentBindingPatchV1.js';
export { DeploymentBindingsPatchInputV1Schema, type DeploymentBindingsPatchInputV1,
  DeploymentEnvironmentSecretScopeV1Schema, type DeploymentEnvironmentSecretScopeV1 } from './deploymentBindingPatchV1.js';
export * from './deploymentDomainV1.js';
import { DeploymentDomainHeaderV1Schema, DeploymentDomainAddInputV1Schema, DeploymentDomainRemoveInputV1Schema,
  DeploymentDomainVerifyInputV1Schema, DeploymentDomainDnsPreviewResultV1Schema, DeploymentDomainGetInputV1Schema,
  DeploymentDomainListInputV1Schema, DeploymentDomainAddressOfferResultV1Schema, DeploymentDomainTemporaryOfferResultV1Schema,
  DeploymentDomainDnsComparisonV1Schema, DeploymentDomainCertificateRenewalObservationV1Schema } from './deploymentDomainV1.js';
import { DeploymentPendingAdmissionV1Schema } from './deploymentPendingAdmissionV1.js';
export { DeploymentPendingAdmissionV1Schema, type DeploymentPendingAdmissionV1 } from './deploymentPendingAdmissionV1.js';
export { DeploymentAcceptedExecutionV1Schema, type DeploymentAcceptedExecutionV1 } from './deploymentAcceptedExecutionV1.js';
import { deploymentHostTargetSourceV1Schema, deploymentPluginTargetSourceV1Schema, DeploymentTargetSourceV1Schema,
  DeploymentTargetLinkHeaderV1Schema } from './deploymentTargetLinkHeaderV1.js';
export { DeploymentTargetSourceV1Schema, DeploymentTargetLinkMemberV1Schema, DeploymentTargetLinkMetadataV1Schema,
  DeploymentTargetLinkHeaderV1Schema, type DeploymentTargetLinkHeaderV1 } from './deploymentTargetLinkHeaderV1.js';
import { DeploymentEnvironmentCreateInputV1Schema, DeploymentHostedEnvironmentCreateInputV1Schema, DeploymentTargetMachinesV1Schema, DeploymentTargetLinkMachineV1Schema } from './deploymentEnvironmentCreateV1.js';
export { DeploymentEnvironmentCreateInputV1Schema, DeploymentEnvironmentCreateStorageInputV1Schema, DeploymentHostedEnvironmentCreateInputV1Schema,
  DeploymentTargetLinkMachineV1Schema, DeploymentOwnServerTargetMachinesV1Schema } from './deploymentEnvironmentCreateV1.js';
export type { DeploymentEnvironmentCreateInputV1, DeploymentEnvironmentCreateStorageInputV1, DeploymentHostedEnvironmentCreateInputV1 } from './deploymentEnvironmentCreateV1.js';
import { DatabaseAgentAccessV1Schema, DatabaseAgentLevelV1Schema, DeploymentEnvironmentDataEditorModeV1Schema, DeploymentEnvironmentPeopleModeV1Schema,
  DeploymentEnvironmentPrincipalsV1Schema } from './deploymentEnvironmentDeployerV1.js';
export { DeploymentEnvironmentPeopleModeV1Schema, DeploymentEnvironmentPrincipalsV1Schema, deploymentEnvironmentPrincipalKeyV1,
  DeploymentEnvironmentDataEditorModeV1Schema, DatabaseAgentAccessV1Schema, DatabaseAgentLevelV1Schema,
  type DeploymentEnvironmentPeopleModeV1, type DeploymentEnvironmentDataEditorModeV1, type DatabaseAgentAccessV1,
  type DatabaseAgentLevelV1 } from './deploymentEnvironmentDeployerV1.js';
import { DeploymentPendingDeployV1Schema } from './storedAppInputV1.js';
import { DeploymentStoredDefinitionInputV1Schema, DeploymentNewProjectV1Schema, hasOneDeploymentProjectV1, type DeploymentNewProjectV1 } from './storedAppInputV1.js';
import { DeploymentRetainPreviousDeploymentsV1Schema } from '../projects/deploymentCreationDefaultsV1.js';
import { DeploymentEnvironmentContentPatchV1Schema } from './deploymentEnvironmentContentPatchV1.js';
export {
    DeploymentEnvironmentContentPatchV1Schema, hasDeploymentEnvironmentContentPatchV1,
    deploymentEnvironmentPrivateContentPatchFieldsV1, omitDeploymentEnvironmentPrivateContentPatchV1,
    DeploymentPostgresSharedPreloadLibrariesEditV1Schema, DeploymentComposeServiceMergeEditV1Schema,
    DeploymentServiceDefinitionEditV1Schema, DeploymentEnvironmentProposedServiceEditV1Schema,
    DeploymentEnvironmentOpenProposedServiceEditV1Schema, applyDeploymentServiceDefinitionEditV1,
    type DeploymentPostgresSharedPreloadLibrariesEditV1, type DeploymentComposeServiceMergeEditV1,
    type DeploymentServiceDefinitionEditV1, type DeploymentEnvironmentProposedServiceEditV1,
    type DeploymentEnvironmentOpenProposedServiceEditV1, type DeploymentServiceDefinitionEditResultV1,
} from './deploymentEnvironmentContentPatchV1.js';
export { DeploymentPreviewTemplateV1Schema, DeploymentPreviewDataSelectionV1Schema,
  type DeploymentPreviewTemplateV1, type DeploymentPreviewDataSelectionV1 } from './deploymentPreviewTemplateV1.js';
export { DeploymentIngressV1Schema, type DeploymentIngressV1 } from './storedAppInputV1.js';
import { DeploymentTargetManagedRetentionV1Schema } from './storedAppInputV1.js';
import { DeploymentStoredDefinitionV1Schema, DeploymentSourceMethodV1Schema, DeploymentSourceIntentV1Schema, DeploymentRepositorySourceIntentV1Schema } from './storedAppInputV1.js';
import { DeploymentPrepareInputV1Schema, DeploymentPrepareResultV1Schema } from './deploymentPreparationV1.js';
import { DeploymentMoveToRepositoryInputV1Schema, DeploymentMoveToRepositoryResultV1Schema } from './deploymentMoveToRepositoryV1.js';
export * from './deploymentMoveToRepositoryV1.js';
export { ScmRepositoryFilesPullRequestPartialV1Schema, type ScmRepositoryFilesPullRequestPartialV1,
  ScmRepositoryFilesPullRequestSuccessV1Schema, type ScmRepositoryFilesPullRequestSuccessV1,
  ScmRepositoryFilesPullRequestResultV1Schema, type ScmRepositoryFilesPullRequestResultV1 } from '../scm/repositoryFilesPullRequest.js';
export { deploymentMoveToRepositoryReviewedChildrenV1, deploymentMoveToRepositoryChildRoleV1, DEPLOYMENT_MOVE_DEFINITION_CHILD_ROLE_V1,
  type DeploymentMoveToRepositoryChildActionIdV1 } from '../scm/repositoryFilesPullRequestActionIds.js';
import * as deploymentTemplates from './deploymentTemplateInstantiationV1.js';
import { DeploymentPublishPrepareInputV1Schema, DeploymentPublishPrepareResultV1Schema } from './deploymentPublishPreparationV1.js';
export * from './deploymentPublishPreparationV1.js';
import { DeploymentHealthCurrentInputV1Schema, DeploymentHealthCurrentSuccessV1Schema,
  DeploymentHealthReadInputV1Schema, DeploymentDriftReadInputV1Schema, DeploymentLogsReadInputV1Schema,
  DeploymentHealthReadSuccessV1Schema, DeploymentDriftReadSuccessV1Schema, DeploymentLogsReadSuccessV1Schema } from './deploymentReadsV1.js';
import { DeploymentDataSizeInputV1Schema, DeploymentDataSizeSuccessV1Schema } from './deploymentReadsV1.js';
export * from './deploymentReadsV1.js';
export * from './deploymentPreparationV1.js';
export * from './deploymentPreviewProvenanceV1.js';
export { DeploymentSourceIntentV1ProtocolSchema, type DeploymentSourceIntentV1 } from './storedAppInputV1.js';
export { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1 } from '../artifacts/deploymentArtifactKindsV1.js';
export * from './deploymentTemplateInstantiationV1.js';
export { DeploymentArtifactContentReferenceV1Schema, readDeploymentArtifactHeaderV1, readDeploymentArtifactJsonBodyV1,
  type DeploymentArtifactContentReferenceV1, type OpenedDeploymentArtifactV1, type DeploymentArtifactReadFailureV1 } from './deploymentArtifactContentReferenceV1.js';
export { DeploymentIdentifierV1Schema, DeploymentRevisionV1Schema, DeploymentTimestampV1Schema } from './deploymentIdentifiersV1.js';
export { DEPLOYMENT_ACTION_IDS_V1, isDeploymentActionIdV1, type DeploymentActionIdV1, type DeploymentTransportActionIdV1 } from './deploymentActionIdsV1.js';

import { DeploymentEnvironmentHeaderV1Schema, DeploymentReceiptHeaderV1Schema, DeploymentReceiptMetadataV1Schema,
  type DeploymentEnvironmentHeaderV1 } from './deploymentHeadersV1.js';
import { DeploymentEffectStateV1Schema, DeploymentCancellationConsequenceV1Schema, DeploymentNativeCancellationV1Schema } from './deploymentStateV1.js';
import { DeploymentWorkerBuildsOptionsV1Schema, DeploymentWorkerBuildsSelectionV1Schema } from './deploymentCandidatePublicationV1.js';

/** Storage transport leaves. Private deployment records remain deployment-protocol owned. */
export * from './deploymentHeadersV1.js';
export { DeploymentStateV1Schema, deploymentInProgressStates } from './deploymentStateV1.js';

const home = { serverId: DeploymentIdentifierV1Schema };
const environment = { ...home, environmentId: DeploymentIdentifierV1Schema, expectedRevision: DeploymentRevisionV1Schema };
const intent = { requestKey: DeploymentIdentifierV1Schema };

export const DeploymentEnvironmentCreateActionInputV1Schema: z.ZodMiniUnion<readonly [
    typeof DeploymentEnvironmentCreateInputV1Schema,
    typeof DeploymentEnvironmentCreateIntentInputV1Schema,
    typeof DeploymentHostedEnvironmentCreateInputV1Schema,
]> = lazyZodSchema(() => z.union([
  DeploymentEnvironmentCreateInputV1Schema, DeploymentEnvironmentCreateIntentInputV1Schema, DeploymentHostedEnvironmentCreateInputV1Schema,
]));
/** Who may deploy or edit the Environment's databases, and how far agents may go. */
const deploymentEnvironmentPeoplePatchFields = {
    deployerMode: z.optional(DeploymentEnvironmentPeopleModeV1Schema),
    deployerPrincipals: z.optional(DeploymentEnvironmentPrincipalsV1Schema),
    dataEditorMode: z.optional(DeploymentEnvironmentDataEditorModeV1Schema),
    dataEditors: z.optional(DeploymentEnvironmentPrincipalsV1Schema),
    dataAgentAccess: z.optional(DatabaseAgentLevelV1Schema),
};
export function changesDeploymentEnvironmentPeopleV1(patch: Readonly<Record<string, unknown>>): boolean {
    return Object.keys(deploymentEnvironmentPeoplePatchFields).some(field => patch[field] !== undefined);
}
/** One owning patch shape serves authored inputs and the prepared storage projection. */
export const DeploymentEnvironmentUpdatePatchV1BaseSchema = lazyZodSchema(() => z.strictObject({
    buildMachineId: z.optional(DeploymentIdentifierV1Schema),
    ...DeploymentEnvironmentContentPatchV1Schema.shape,
    protection: z.optional(DeploymentEnvironmentHeaderV1Schema.shape.protection),
    ...deploymentEnvironmentPeoplePatchFields,
}));
export const DeploymentEnvironmentUpdatePatchV1Schema = lazyZodSchema(() => DeploymentEnvironmentUpdatePatchV1BaseSchema.check(
    z.refine(patch => patch.definition === undefined || patch.serviceEdit === undefined, {
        message: 'Choose either a full Compose definition or a single-service edit.',
    }),
));
/** Content CAS and reviewed build/ingress placement share one manager-owned update. */
export const DeploymentEnvironmentUpdateInputV1BaseSchema = lazyZodSchema(() => z.strictObject({
  ...DeploymentEnvironmentContentCasV1Schema.shape,
  patch: z.optional(DeploymentEnvironmentUpdatePatchV1Schema),
  /** First setup reads the same owner preparation for UI and agents; it writes no content. */
  mode: z.optional(z.literal('preview')),
  /** Read the watcher choices, or submit one exact choice. Neither is Environment content. */
  previewWatcher: z.optional(z.union([z.literal('options'), ConnectedAccountActionFormSelectionV1Schema])),
  defaultsFor: z.optional(DeploymentConfigurationDefaultsForV1Schema),
  creationDefaults: z.optional(DeploymentCreationDefaultsV1Schema),
  /** The reviewed update changes an existing provider trigger, without changing Environment content. */
  cloudflareWorkerBuilds: z.optional(DeploymentWorkerBuildsSelectionV1Schema),
}));
export const DeploymentEnvironmentUpdateInputV1Schema = lazyZodSchema(() => DeploymentEnvironmentUpdateInputV1BaseSchema.check(z.refine(input => input.cloudflareWorkerBuilds !== undefined
  ? input.patch === undefined && input.previewWatcher === undefined && input.defaultsFor === undefined && input.creationDefaults === undefined
    && (input.mode === 'preview' ? input.cloudflareWorkerBuilds.choice === undefined
      : input.cloudflareWorkerBuilds.choice !== undefined && input.cloudflareWorkerBuilds.cursor === undefined)
  : input.previewWatcher !== undefined
  && (!input.patch?.previewTemplate?.enabled || (input.mode === 'preview') !== (input.previewWatcher === 'options'))
  ? false : input.mode === 'preview'
  ? input.defaultsFor !== undefined && input.patch === undefined
    || input.defaultsFor === undefined && input.creationDefaults === undefined && input.patch?.previewTemplate != null
      && Object.keys(input.patch).every(key => key === 'previewTemplate' || key === 'buildMachineId')
  : input.defaultsFor === undefined && input.creationDefaults === undefined,
{ message: 'Defaults preparation is a preview without an Environment patch.' })));
/** Manager-owned controller reassignment changes records and future assignments, never workload content. */
export const DeploymentEnvironmentControllerSetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...environment, controllerMachineId: DeploymentIdentifierV1Schema,
}));
export const DeploymentEnvironmentDeleteInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...environment, ...intent,
  detachKeepRunning: z.optional(z.boolean()),
  removeEmptyProject: z.optional(z.boolean()),
  teardownDeploymentIds: z.optional(z.array(DeploymentIdentifierV1Schema).check(
    z.refine(ids => new Set(ids).size === ids.length, { message: 'Teardown receipts must be unique.' }))),
}).check(z.refine(input => input.detachKeepRunning !== true || input.teardownDeploymentIds === undefined,
  { message: 'Choose teardown receipts or explicit detach.' })));
export type DeploymentEnvironmentDeleteInputV1 = z.infer<typeof DeploymentEnvironmentDeleteInputV1Schema>;
export const DeploymentTargetLinkIntentInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...environment, ...intent,
  /** The same reviewed target-enable choice as first-target Create. */
  managedRetention: z.optional(DeploymentTargetManagedRetentionV1Schema),
  targetId: DeploymentIdentifierV1Schema, role: z.enum(['runtime', 'data']),
  /** Native creation was acknowledged before this exact association attempt. */
  provisioned: z.optional(z.literal(true)),
  source: z.optional(DeploymentTargetSourceV1Schema), targetKind: z.optional(DeploymentIdentifierV1Schema),
  machineId: z.optional(DeploymentIdentifierV1Schema), installationId: z.optional(DeploymentIdentifierV1Schema),
  replacesLinkId: z.optional(DeploymentIdentifierV1Schema),
  /** Successful native teardown receipt proving the installations removed by this replacement. */
  drainedDeploymentId: z.optional(DeploymentIdentifierV1Schema),
  expectedTargetLinkRevision: z.optional(DeploymentRevisionV1Schema),
  machines: DeploymentTargetMachinesV1Schema,
}).check(z.refine(link => (link.replacesLinkId === undefined) === (link.expectedTargetLinkRevision === undefined),
{ message: 'Replacing a target link requires its exact current revision.' }),
z.refine(link => link.drainedDeploymentId === undefined || link.replacesLinkId !== undefined,
{ message: 'A drain receipt belongs to a target-link replacement.' }), z.refine(link => link.source?.kind === 'plugin'
  ? link.targetKind !== undefined && link.machines.length === 0
    && (link.machineId === undefined) === (link.installationId === undefined)
  : link.role === 'runtime' && (link.targetKind === undefined || link.targetKind === 'ownServer')
    && link.machines.length > 0 && link.machineId === undefined && link.installationId === undefined
    && (link.source === undefined || link.source.id === link.targetId),
{ message: 'A link selects one host membership or plugin identity and placement arm.' }),
z.refine(link => link.provisioned !== true || link.source?.kind === 'plugin' && link.role === 'runtime',
{ message: 'Only a created runtime provider resource is provisioned.' })));
/** Storage always receives prepared content; the public Action may author it in host custody. */
export const DeploymentTargetLinkInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentTargetLinkIntentInputV1Schema, DeploymentArtifactContentReferenceV1Schema.shape,
));
/** Home can store the explicitly disclosed provider link for a machine-free environment. */
export const DeploymentHostedTargetLinkInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentTargetLinkIntentInputV1Schema, {
    source: deploymentPluginTargetSourceV1Schema,
    targetKind: DeploymentIdentifierV1Schema,
    role: z.literal('runtime'),
    hostedProvider: z.strictObject({ t: z.literal('plain'), v: DeploymentTargetLinkProviderContentV1Schema }),
    title: z.optional(z.string()),
  },
));
export type DeploymentHostedTargetLinkInputV1 = z.infer<typeof DeploymentHostedTargetLinkInputV1Schema>;
export const DeploymentTargetLinkStorageInputV1Schema = lazyZodSchema(() => z.union([
  DeploymentTargetLinkInputV1Schema, DeploymentHostedTargetLinkInputV1Schema,
]));
/** Private provider operands are authored into an Artifact by the admitted Action host. */
export const DeploymentTargetLinkProviderIntentInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentTargetLinkIntentInputV1Schema, {
    source: deploymentPluginTargetSourceV1Schema,
    targetKind: DeploymentIdentifierV1Schema,
    provider: DeploymentTargetLinkProviderContentV1Schema,
    /** Selected resource presentation, written only to the private TargetLink Artifact header. */
    title: z.optional(z.string()),
  },
));
export type DeploymentTargetLinkProviderIntentInputV1 = z.infer<typeof DeploymentTargetLinkProviderIntentInputV1Schema>;
/** A reviewed create has an Account and requested name, never a guessed native resource id. */
export const DeploymentTargetLinkCreateIntentInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentTargetLinkIntentInputV1Schema, {
    source: deploymentPluginTargetSourceV1Schema, targetKind: DeploymentIdentifierV1Schema,
    role: z.literal('runtime'),
    providerCreate: z.omit(DeploymentTargetCreateInputV1Schema, {
      v: true, serverId: true, environmentId: true, expectedRevision: true, requestKey: true,
    }),
    title: z.optional(z.string()),
  },
));
export type DeploymentTargetLinkCreateIntentInputV1 = z.infer<typeof DeploymentTargetLinkCreateIntentInputV1Schema>;
/** Machine-hosted Link authoring can admit a stateless Move before issuing the ordinary storage write. */
const DeploymentNativeTargetLinkIntentInputV1Schema = lazyZodSchema(() => z.safeExtend(DeploymentTargetLinkIntentInputV1Schema, {
  source: z.optional(deploymentHostTargetSourceV1Schema),
  statelessMove: z.optional(z.strictObject({
    sourceDeploymentId: DeploymentIdentifierV1Schema,
    sourceIntent: z.discriminatedUnion('kind', [DeploymentRepositorySourceIntentV1Schema, DeploymentStoredDefinitionV1Schema]),
  })),
}).check(z.refine(input => input.statelessMove === undefined || input.replacesLinkId !== undefined,
  { message: 'A stateless Move requires the exact serving Link selected for replacement.' })));
export const DeploymentTargetLinkActionInputV1Schema: z.ZodMiniUnion<readonly [
    typeof DeploymentTargetLinkStorageInputV1Schema,
    typeof DeploymentNativeTargetLinkIntentInputV1Schema,
    typeof DeploymentTargetLinkProviderIntentInputV1Schema,
    typeof DeploymentTargetLinkCreateIntentInputV1Schema,
]> = lazyZodSchema(() => z.union([
  DeploymentTargetLinkStorageInputV1Schema,
  DeploymentNativeTargetLinkIntentInputV1Schema,
  DeploymentTargetLinkProviderIntentInputV1Schema,
  DeploymentTargetLinkCreateIntentInputV1Schema,
]));
/** Native admission may refuse teardown before a receipt exists. */
export const DeploymentTeardownRefusalDetailsV1Schema = lazyZodSchema(() => z.strictObject({
  reason: DeploymentIdentifierV1Schema,
  remedy: z.string().check(z.minLength(1)),
  requiredFact: z.optional(z.string().check(z.minLength(1))),
}));
export type DeploymentTeardownRefusalDetailsV1 = z.infer<typeof DeploymentTeardownRefusalDetailsV1Schema>;
/** Native retirement completed, but final Home removal failed or is unverified. */
export const DeploymentTeardownEnvironmentPartialDetailsV1Schema = lazyZodSchema(() => z.strictObject({
  environmentId: DeploymentIdentifierV1Schema,
  step: z.literal('removeEnvironment'),
  partial: z.literal(true),
  requiredFact: z.literal('environmentRemoval'),
  remedy: z.string().check(z.minLength(1)),
}));
export type DeploymentTeardownEnvironmentPartialDetailsV1 = z.infer<typeof DeploymentTeardownEnvironmentPartialDetailsV1Schema>;
/** Only the installation-signed settlement writer can assert owned-resource absence. */
export const DeploymentTeardownProofV1Schema = lazyZodSchema(() => z.strictObject({
  removeEnvironment: z.optional(DeploymentTeardownDispositionV1Schema.shape.removeEnvironment),
  targetLinkRevision: DeploymentRevisionV1Schema,
  machines: z.array(DeploymentTargetLinkMachineV1Schema).check(z.minLength(1),
    z.refine(values => new Set(values.map(value => value.machineId)).size === values.length,
      { message: 'Teardown proofs require unique Machines.' })),
  workloadAbsent: z.literal(true), retainedProviderResource: z.boolean(),
  steps: z.tuple([z.literal('admit'), z.literal('settleDeploy'), z.literal('removeTarget'), z.literal('removeDomain'),
    z.literal('removeRelease'), z.literal('withdrawBindings'), z.literal('verify')]),
}));
export type DeploymentTeardownProofV1 = z.infer<typeof DeploymentTeardownProofV1Schema>;
/** Cancellation needs only current receipt custody; it never authors native member facts. */
export const DeploymentCancelInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, environmentId: DeploymentIdentifierV1Schema, deploymentId: DeploymentIdentifierV1Schema,
  expectedReceiptRevision: DeploymentRevisionV1Schema,
}));
export const DEPLOYMENT_STOP_ACCEPTED_HEADER_V1 = "x-happier-deployment-stop-accepted";
export const DeploymentCancelTransitionInputV1Schema = lazyZodSchema(() => z.extend(DeploymentCancelInputV1Schema, {
  kind: z.literal('cancel'),
}));
export type DeploymentCancelInputV1 = z.infer<typeof DeploymentCancelInputV1Schema>;

/** Explicit pre-delivery absence can still record Stop at Home. An uncertain delivered request never re-enters. */
export function canRecordDeploymentStopWithoutControllerV1(result: ActionExecuteFailure): boolean {
  return result.effectAttempted === false && (result.errorCode === 'machine_unavailable'
    || result.errorCode === 'target_unavailable' || result.errorCode === 'machine_offline'
    || result.errorCode === 'machine_not_found' || result.errorCode === 'access_denied'
    || result.errorCode === 'machine_inventory_unavailable');
}
export type DeploymentCancelTransitionInputV1 = z.infer<typeof DeploymentCancelTransitionInputV1Schema>;
/** Private cleanup transport of the existing Action-operation cancellation owner. */
export const DeploymentPendingCancelInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...environment, actionOperationId: DeploymentIdentifierV1Schema, pendingDeploy: DeploymentPendingDeployV1Schema,
}));
export type DeploymentPendingCancelInputV1 = z.infer<typeof DeploymentPendingCancelInputV1Schema>;
function hasDeploymentReceiptOperation(input: { actionOperationId?: string; hostedCredential?: unknown }): boolean {
  return input.actionOperationId !== undefined || input.hostedCredential !== undefined;
}

/** Machine placement supplies its accepted operation. Home placement can use its admitted request key. */
function bindDeploymentReceiptOperation<T extends { requestKey: string; actionOperationId?: string }>(input: T) {
  return { ...input, actionOperationId: input.actionOperationId ?? input.requestKey };
}
export const DeploymentDeployAdmissionInputV1Schema = lazyZodSchema(() => z.pipe(
  z.extend(DeploymentDeployInputV1Schema, {
    actionOperationId: z.optional(DeploymentIdentifierV1Schema),
    approvalProfileId: z.optional(ApprovalProfileIdV1Schema),
  }).check(z.refine(hasDeploymentReceiptOperation),
    z.refine(input => input.pendingDeploy?.t !== 'plain'
      || input.pendingDeploy.v.actionOperationId === input.actionOperationId,
    { message: 'Pending intent belongs to the accepted Action operation.' })),
  z.transform(input => bindDeploymentReceiptOperation(input)),
));
export const DeploymentHostedDeployAdmissionInputV1Schema = lazyZodSchema(() => z.extend(z.omit(DeploymentHostedDeployIntentInputV1Schema, { brokerReview: true }), {
  actionOperationId: z.optional(DeploymentIdentifierV1Schema),
  brokerEffect: z.optional(SignedPrivateBrokerEffectV1Schema),
}));
export type DeploymentHostedDeployAdmissionInputV1 = z.infer<typeof DeploymentHostedDeployAdmissionInputV1Schema>;
export const DeploymentDeployStorageInputV1Schema = lazyZodSchema(() => z.union([
  DeploymentDeployAdmissionInputV1Schema, DeploymentHostedDeployAdmissionInputV1Schema,
]));

export const DeploymentRollbackAdmissionInputV1Schema = lazyZodSchema(() => z.pipe(
  z.extend(DeploymentRollbackInputV1Schema, {
    actionOperationId: z.optional(DeploymentIdentifierV1Schema),
  }).check(z.refine(hasDeploymentReceiptOperation)),
  z.transform(input => bindDeploymentReceiptOperation(input)),
));
export const DeploymentHostedRollbackAdmissionInputV1Schema = lazyZodSchema(() => z.extend(z.omit(DeploymentHostedRollbackIntentInputV1Schema, { brokerReview: true }), {
  actionOperationId: z.optional(DeploymentIdentifierV1Schema),
  brokerEffect: z.optional(SignedPrivateBrokerEffectV1Schema),
}));
export type DeploymentHostedRollbackAdmissionInputV1 = z.infer<typeof DeploymentHostedRollbackAdmissionInputV1Schema>;
export const DeploymentRollbackStorageInputV1Schema = lazyZodSchema(() => z.union([
  DeploymentRollbackAdmissionInputV1Schema, DeploymentHostedRollbackAdmissionInputV1Schema,
]));

export const DeploymentPromoteAdmissionInputV1Schema = lazyZodSchema(() => z.extend(DeploymentPromoteInputV1Schema, {
  actionOperationId: DeploymentIdentifierV1Schema,
}));
export type DeploymentPromoteAdmissionInputV1 = z.infer<typeof DeploymentPromoteAdmissionInputV1Schema>;
export type DeploymentDeployAdmissionInputV1 = z.infer<typeof DeploymentDeployAdmissionInputV1Schema>;
export type DeploymentRollbackAdmissionInputV1 = z.infer<typeof DeploymentRollbackAdmissionInputV1Schema>;
export const DeploymentMachineUnavailableV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(false), error: z.literal('machine_unavailable'),
  role: z.enum(['controller', 'build', 'target', 'telemetry']), machineIds: z.array(DeploymentIdentifierV1Schema).check(z.minLength(1)),
  nextActions: z.array(z.enum(['start', 'chooseAnother', 'removeFromEnvironment'])).check(z.minLength(1)),
  diagnostic: z.optional(DeploymentMachinePlacementDiagnosticV1Schema), effectAttempted: z.optional(z.literal(false)),
}));
export type DeploymentMachineUnavailableV1 = z.infer<typeof DeploymentMachineUnavailableV1Schema>;
export const DeploymentActionFailureV1Schema = lazyZodSchema(() => z.union([
  z.extend(ArtifactQuotaExceededV1Schema, { ok: z.literal(false) }),
  DeploymentInvalidV1Schema,
  z.strictObject({ ...ActionExecuteFailureSchema.shape,
    errorCode: z.literal('unsupported_action'), error: z.literal('unsupported_action'),
    effectAttempted: z.literal(false), details: DeploymentTeardownRefusalDetailsV1Schema,
    failureCause: ActionFailureCauseV1Schema }),
  z.strictObject({ ok: z.literal(false), error: z.enum(['deployment_unavailable',
    'deployment_access_denied', 'deployment_conflict', 'deployment_cancel_too_late', 'telemetry_bearer_in_use', 'deployment_content_unavailable',
    'deployment_teardown_required', 'unsupported_action', 'client_required', 'hosted_analytics_not_included',
    'hosted_analytics_not_configured', 'hosted_analytics_events_limit', 'plan_config_unavailable',
    'account_not_found', 'team_not_found']) }),
  z.strictObject({ ok: z.literal(false), error: z.literal('deployment_in_progress'),
    deploymentId: DeploymentIdentifierV1Schema, href: DeploymentIdentifierV1Schema }),
  DeploymentMachineUnavailableV1Schema,
]));
export type DeploymentActionFailureV1 = z.infer<typeof DeploymentActionFailureV1Schema>;
const DeploymentPlacementCapacityFailureV1Schema = lazyZodSchema(() => z.union([
  AlwaysOnLimitFailureV1Schema,
  z.strictObject({ ok: z.literal(false), error: z.literal('plan_config_unavailable') }),
]));
const result = { ok: z.literal(true), environmentId: DeploymentIdentifierV1Schema, revision: DeploymentRevisionV1Schema };
export const DeploymentEnvironmentMaintenanceSetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, environmentId: DeploymentIdentifierV1Schema, enabled: z.boolean(),
}));
export type DeploymentEnvironmentMaintenanceSetInputV1 = z.infer<typeof DeploymentEnvironmentMaintenanceSetInputV1Schema>;
export const DeploymentEnvironmentMaintenanceSetResultV1Schema = lazyZodSchema(() => z.strictObject({
  ...result,
  outcomes: z.array(z.union([
    z.extend(ActionExecuteFailureSchema, { domainId: DeploymentIdentifierV1Schema }),
    z.strictObject({ domainId: DeploymentIdentifierV1Schema, ok: z.literal(true), state: DeploymentDomainHeaderV1Schema.shape.state }),
    z.strictObject({ domainId: DeploymentIdentifierV1Schema, kind: z.literal('approval_request_created'),
      artifactId: DeploymentIdentifierV1Schema }),
  ])),
}));
const domainMutationSuccess = () => ({ ...result, domain: DeploymentDomainHeaderV1Schema,
  tunnel: z.optional(DeploymentDomainTunnelDispositionV1Schema) });
export const DeploymentDomainHealthCoverageV1Schema = lazyZodSchema(() => z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('enrolled') }),
  z.strictObject({ status: z.literal('choose_controller') }),
  z.strictObject({ status: z.literal('unavailable'), errorCode: z.string().check(z.minLength(1)),
    failureCause: z.optional(ActionFailureCauseV1Schema) }),
]));
export type DeploymentDomainHealthCoverageV1 = z.infer<typeof DeploymentDomainHealthCoverageV1Schema>;
const DeploymentDomainAddResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...domainMutationSuccess(), healthCoverage: z.optional(DeploymentDomainHealthCoverageV1Schema) }),
  DeploymentDomainIdInUseFailureV1Schema, DeploymentActionFailureV1Schema,
]));
export const DeploymentDomainMutationResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject(domainMutationSuccess()),
  DeploymentDomainIdInUseFailureV1Schema, DeploymentActionFailureV1Schema,
]));
/** The address is gone; a port it could not take back is named beside that. */
export const DeploymentDomainRemoveResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...domainMutationSuccess(), nativeCleanupWarnings: z.optional(z.array(DeploymentNativeCleanupWarningV1Schema)) }),
  DeploymentDomainIdInUseFailureV1Schema, DeploymentActionFailureV1Schema,
]));
export const DeploymentDomainAttachedVerifyResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...domainMutationSuccess(), dnsComparison: z.optional(DeploymentDomainDnsComparisonV1Schema),
    certificateRenewal: z.optional(DeploymentDomainCertificateRenewalObservationV1Schema) }),
  DeploymentDomainIdInUseFailureV1Schema, DeploymentActionFailureV1Schema,
]));
export const DeploymentDomainListResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, domains: z.array(DeploymentDomainHeaderV1Schema), nextCursor: z.nullable(DeploymentIdentifierV1Schema) }),
  DeploymentActionFailureV1Schema,
]));
export type DeploymentDomainMutationResultV1 = z.infer<typeof DeploymentDomainMutationResultV1Schema>;
// Broker grant closes Home could not get acknowledged; the requesting client retries them through the credential route.
const pendingBrokerGrantCloses = () => ({
  pendingBrokerGrantCloses: z.optional(z.array(DeploymentBrokerGrantCloseV1Schema).check(z.minLength(1))),
});
export const DeploymentTargetUnlinkResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, targetLinkId: DeploymentIdentifierV1Schema,
    targetLinkRevision: DeploymentRevisionV1Schema, detached: z.boolean(), ...pendingBrokerGrantCloses() }), DeploymentActionFailureV1Schema,
]));
export const DeploymentEnvironmentDeleteResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, detached: z.boolean(), ...pendingBrokerGrantCloses() }), DeploymentActionFailureV1Schema,
]));
export type DeploymentTargetUnlinkResultV1 = z.infer<typeof DeploymentTargetUnlinkResultV1Schema>;
export type DeploymentEnvironmentDeleteResultV1 = z.infer<typeof DeploymentEnvironmentDeleteResultV1Schema>;
export const DeploymentPreviewDataTargetsV1Schema = lazyZodSchema(() => z.array(z.strictObject({
  templateDataTargetLinkId: DeploymentIdentifierV1Schema, targetLinkId: DeploymentIdentifierV1Schema,
  targetLinkRevision: DeploymentRevisionV1Schema,
})));
export const DeploymentEnvironmentCreateResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, projectSourceId: z.optional(DeploymentIdentifierV1Schema),
    replayed: z.optional(z.boolean()),
    runtimeTargetLinkId: z.optional(DeploymentIdentifierV1Schema),
    copyRestores: z.optional(z.array(DeploymentEnvironmentCopyRestoreV1Schema)),
    previewDataTargets: z.optional(DeploymentPreviewDataTargetsV1Schema),
    previewCompanionRequired: z.optional(z.literal(true)),
    // Authored companion bindings; the bindings.set writer assigns grant addresses.
    previewNativeBindings: z.optional(z.array(EnvironmentVariableBindingInputV1Schema)),
    previewNativeData: z.optional(z.array(z.strictObject({ service: DeploymentIdentifierV1Schema,
      database: DeploymentIdentifierV1Schema }))),
  }), DeploymentActionFailureV1Schema,
  DeploymentPlacementCapacityFailureV1Schema,
  z.strictObject({ ok: z.literal(false), error: z.literal('deployment_preview_not_enrolled') }),
]));
export type DeploymentEnvironmentCreateResultV1 = z.infer<typeof DeploymentEnvironmentCreateResultV1Schema>;
export const DeploymentPreviewEnrollmentV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ status: z.literal('enrolled') }),
  z.strictObject({ status: z.literal('disabled') }),
  z.strictObject({ status: z.literal('unavailable'), errorCode: z.string(), failureCause: z.optional(ActionFailureCauseV1Schema) }),
]));
export type DeploymentPreviewEnrollmentV1 = z.infer<typeof DeploymentPreviewEnrollmentV1Schema>;
/** One computer an Environment's secrets were sealed to. `null`: a computer the caller can't see. */
export const DeploymentSecretRecipientV1Schema = lazyZodSchema(() => z.strictObject({
  machineId: DeploymentIdentifierV1Schema, owner: z.nullable(z.union([z.literal('you'), MachineCustodianV1Schema])),
}));
export type DeploymentSecretRecipientV1 = z.infer<typeof DeploymentSecretRecipientV1Schema>;
/** Enrollment follows the persisted edit; a source refusal cannot undo that edit. */
export const DeploymentEnvironmentUpdateResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, projectSourceId: z.optional(DeploymentIdentifierV1Schema),
    preparedArtifact: z.optional(DeploymentArtifactContentReferenceV1Schema),
    creationDefaults: z.optional(ResolvedDeploymentCreationDefaultsV1Schema),
    backupSourceChoices: z.optional(z.array(DeploymentBackupSourceV1Schema)),
    workerBuildsOptions: z.optional(DeploymentWorkerBuildsOptionsV1Schema),
    forkEligibility: z.optional(DeploymentPreviewForkEligibilityV1Schema),
    previewWatcher: z.optional(z.strictObject({
      service: asProtocolZod(PluginContributionIdentityV1Schema),
      options: z.array(z.strictObject({ value: ConnectedAccountActionFormSelectionV1Schema, label: z.string() })),
    })),
    previewEnrollment: z.optional(DeploymentPreviewEnrollmentV1Schema),
    /** The computers this edit sealed values to; see `deployments.bindings.set`. */
    secretRecipients: z.optional(z.array(DeploymentSecretRecipientV1Schema)) }), DeploymentActionFailureV1Schema,
]));
/** The preparing host returns its exact candidate for the Team Move sharing consumer. */
export const DeploymentBindingsSetResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, preparedArtifact: z.optional(DeploymentArtifactContentReferenceV1Schema),
    /** The computers this save sealed values to. Absent when it sealed none, and for a Plain Account. */
    secretRecipients: z.optional(z.array(DeploymentSecretRecipientV1Schema)),
    providerVariables: z.optional(z.strictObject({ v: z.literal(1),
        variables: DeploymentTargetVariablesReadResultV1Schema.shape.variables,
        failures: DeploymentTargetVariablesSyncResultV1Schema.shape.failures,
        telemetryDestination: DeploymentTargetVariablesSyncResultV1Schema.shape.telemetryDestination, persisted: z.boolean() })) }),
  DeploymentActionFailureV1Schema,
]));
export type DeploymentBindingsSetResultV1 = z.infer<typeof DeploymentBindingsSetResultV1Schema>;
export const DeploymentTargetLinkAlreadyLinkedResultV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(false), error: z.literal('provider_scope_already_linked'),
  environment: DeploymentEnvironmentRefV1Schema, targetLinkId: DeploymentIdentifierV1Schema,
}));
export type DeploymentTargetLinkAlreadyLinkedResultV1 = z.infer<typeof DeploymentTargetLinkAlreadyLinkedResultV1Schema>;


const privateBrokerBase64url = z.regex(/^[A-Za-z0-9_-]+$/u);

export const DeploymentBrokerEnrollmentPackageV1Schema = lazyZodSchema(() => z.strictObject({
    v: z.literal(1), binding: PrivateBrokerCredentialBindingV1Schema, target: PrivateBrokerTargetPinV1Schema,
    wrappingKey: z.strictObject({ keyId: DeploymentIdentifierV1Schema, publicKey: z.string().check(privateBrokerBase64url) }),
    proofLifetimeMs: DeploymentRevisionV1Schema,
    accountSigningPublicKey: z.string().check(z.length(Math.ceil(ACCOUNT_ML_DSA_65_PUBLIC_KEY_BYTES * 4 / 3)), privateBrokerBase64url),
}));
export type DeploymentBrokerEnrollmentPackageV1 = z.infer<typeof DeploymentBrokerEnrollmentPackageV1Schema>;

export const PrivateBrokerCredentialEnvelopeV1Schema = lazyZodSchema(() => z.strictObject({
    keyId: DeploymentIdentifierV1Schema, ciphertext: z.string().check(privateBrokerBase64url),
}));

export const PrivateBrokerOperationRequestV1Schema = lazyZodSchema(() => {
    const scope = {
        ...PrivateBrokerCredentialBindingV1Schema.shape, ...PrivateBrokerTargetPinV1Schema.shape,
        issuedAt: DeploymentTimestampV1Schema, expiresAt: DeploymentTimestampV1Schema,
    };
    return z.discriminatedUnion('operation', [
        z.strictObject({ ...scope, operation: z.literal('enroll'), envelope: PrivateBrokerCredentialEnvelopeV1Schema }),
        z.strictObject({ ...scope, operation: z.literal('rotate'), envelope: PrivateBrokerCredentialEnvelopeV1Schema }),
        z.strictObject({ ...scope, operation: z.literal('withdraw') }),
        z.strictObject({ ...scope, operation: z.literal('vercel.inspect'), operationId: z.uuid() }),
    ]);
});

export const SignedPrivateBrokerOperationV1Schema = lazyZodSchema(() => z.strictObject({
    request: PrivateBrokerOperationRequestV1Schema,
    signature: z.string().check(z.length(Math.ceil(ACCOUNT_ML_DSA_65_SIGNATURE_BYTES * 4 / 3)), privateBrokerBase64url),
}));

export type SignedPrivateBrokerOperationV1 = z.infer<typeof SignedPrivateBrokerOperationV1Schema>;
export type PrivateBrokerOperationRequestV1 = z.infer<typeof PrivateBrokerOperationRequestV1Schema>;
export type PrivateBrokerInspectionRequestV1 = Extract<PrivateBrokerOperationRequestV1, { operation: 'vercel.inspect' }>;
export type PrivateBrokerTargetPinV1 = z.infer<typeof PrivateBrokerTargetPinV1Schema>;

export function createBrokerOperationSigningInputV1(request: PrivateBrokerOperationRequestV1): Uint8Array {
    return new TextEncoder().encode(`happier:private-deployment-broker:operation:v1\0${createCanonicalJsonSigningInput(request)}`);
}

export { VERCEL_DEPLOYMENT_PLUGIN_ID_V1 as PRIVATE_VERCEL_BROKER_PLUGIN_ID } from './vercelDeploymentIdentityV1.js';
export const DEPLOYMENT_BROKER_CREDENTIAL_HTTP_PATH_V1 = '/v1/deployments/broker/credential';
export const DEPLOYMENT_BROKER_PRIVATE_INSPECT_HTTP_PATH_V1 = '/v1/private/deployments/inspect';
export const DEPLOYMENT_BROKER_PRIVATE_CREDENTIAL_HTTP_PATH_V1 = '/v1/private/deployments/credential';
export const DeploymentBrokerInspectionInputV1Schema = lazyZodSchema(() => z.strictObject({
    brokerInspection: SignedPrivateBrokerOperationV1Schema,
    environmentId: z.optional(DeploymentIdentifierV1Schema),
}));
export const DeploymentBrokerOptionsInputV1Schema = lazyZodSchema(() => z.strictObject({
    brokerCredential: PrivateBrokerCredentialBindingV1Schema,
    fieldPath: DeploymentIdentifierV1Schema,
}));
export const DeploymentBrokerCredentialResultV1Schema = lazyZodSchema(() => z.strictObject({
    ok: z.literal(true), resourceRevision: DeploymentRevisionV1Schema,
}));
const DeploymentBrokerCredentialActionInputV1Schema = lazyZodSchema(() => z.strictObject({
    serverId: DeploymentIdentifierV1Schema,
    projectSourceId: DeploymentIdentifierV1Schema,
    brokerCredential: SignedPrivateBrokerOperationV1Schema,
}));
export const DeploymentBrokerCredentialSetInputV1Schema = lazyZodSchema(() =>
    DeploymentBrokerCredentialActionInputV1Schema.check(z.refine(({ brokerCredential: { request }, projectSourceId }) =>
        request.projectSourceId === projectSourceId && (request.operation === 'enroll' || request.operation === 'rotate'))));
/** Withdraws a Broker grant by its reference: any signed-in device of the grant's Account, no local enrollment key. */
const DeploymentBrokerGrantWithdrawInputV1Schema = lazyZodSchema(() => z.strictObject({
    serverId: DeploymentIdentifierV1Schema,
    projectSourceId: DeploymentIdentifierV1Schema,
    grantClose: DeploymentBrokerGrantCloseV1Schema,
}).check(z.refine(({ grantClose, projectSourceId }) => grantClose.projectSourceId === projectSourceId)));
export const DeploymentBrokerCredentialWithdrawInputV1Schema = lazyZodSchema(() => z.union([
    DeploymentBrokerCredentialActionInputV1Schema.check(z.refine(({ brokerCredential: { request }, projectSourceId }) =>
        request.projectSourceId === projectSourceId && request.operation === 'withdraw')),
    DeploymentBrokerGrantWithdrawInputV1Schema,
]));
export const DeploymentBrokerCredentialSetResultV1Schema = lazyZodSchema(() => z.strictObject({
    status: z.literal('enrolled'), resourceRevision: DeploymentRevisionV1Schema,
}));
export const DeploymentBrokerCredentialWithdrawResultV1Schema = lazyZodSchema(() => z.strictObject({
    status: z.literal('withdrawn'), resourceRevision: DeploymentRevisionV1Schema,
    localEnrollment: z.enum(['removed', 'unchanged', 'failed']),
}));
export type DeploymentBrokerCredentialActionInputV1 = z.infer<typeof DeploymentBrokerCredentialActionInputV1Schema>
    | z.infer<typeof DeploymentBrokerGrantWithdrawInputV1Schema>;
export type DeploymentBrokerCredentialActionResultV1 = z.infer<typeof DeploymentBrokerCredentialSetResultV1Schema>
    | z.infer<typeof DeploymentBrokerCredentialWithdrawResultV1Schema>;
export type DeploymentBrokerInspectionInputV1 = z.infer<typeof DeploymentBrokerInspectionInputV1Schema>;

export const DEPLOYMENT_TARGET_HOSTED_CHECK_HTTP_PATH_V1 = '/v1/deployments/targets/check';
const deploymentTargetCheckFields = lazyZodSchema(() => z.strictObject({
  serverId: DeploymentIdentifierV1Schema,
  projectSourceId: DeploymentIdentifierV1Schema,
  environmentId: z.optional(DeploymentIdentifierV1Schema),
  target: asProtocolZod(PluginContributionIdentityV1Schema),
  fields: withStrictJsonInput(z.record(z.string(), z.json())),
}));
const machineDeploymentTargetCheck = lazyZodSchema(() => z.extend(deploymentTargetCheckFields, {
  controllerMachineId: z.optional(DeploymentIdentifierV1Schema),
  credentialRef: ConnectedAccountActionFormSelectionV1Schema,
}));
const deploymentTargetHostedCheckBaseFields = lazyZodSchema(() => z.strictObject({
  serverId: DeploymentIdentifierV1Schema,
  projectSourceId: z.optional(DeploymentIdentifierV1Schema),
  newProject: z.optional(DeploymentNewProjectV1Schema),
  environmentId: z.optional(DeploymentIdentifierV1Schema),
  target: asProtocolZod(PluginContributionIdentityV1Schema),
  fields: withStrictJsonInput(z.record(z.string(), z.json())),
  controllerMachineId: z.null(),
  hostedCredential: DeploymentHostedCredentialPinV1Schema,
}));
function isValidHostedTargetProjectSelection(input: Readonly<{
  projectSourceId?: string;
  newProject?: DeploymentNewProjectV1;
  environmentId?: string;
}>): boolean {
  if (!hasOneDeploymentProjectV1(input.projectSourceId, input.newProject)) return false;
  return input.newProject === undefined || (input.environmentId === undefined && input.newProject.repository !== undefined);
}
export const DeploymentTargetHostedCheckInputV1Schema = lazyZodSchema(() =>
  deploymentTargetHostedCheckBaseFields.check(z.refine(isValidHostedTargetProjectSelection,
    { message: 'Select an existing Project or a reviewed new repository Project without an Environment.' })));
export type DeploymentTargetHostedCheckInputV1 = z.infer<typeof DeploymentTargetHostedCheckInputV1Schema>;
export const DeploymentTargetHostedOptionsInputV1Schema = lazyZodSchema(() => z.extend(deploymentTargetHostedCheckBaseFields, {
  fieldPath: DeploymentIdentifierV1Schema,
  query: z.optional(z.string()),
  cursor: z.optional(z.string()),
}).check(z.refine(isValidHostedTargetProjectSelection,
  { message: 'Select an existing Project or a reviewed new repository Project without an Environment.' })));
export type DeploymentTargetHostedOptionsInputV1 = z.infer<typeof DeploymentTargetHostedOptionsInputV1Schema>;
export const DeploymentTargetHostedOptionsResultV1Schema = lazyZodSchema(() => z.strictObject({
  options: z.readonly(z.array(InputOptionSchema)),
  nextCursor: z.optional(z.string()),
}));
export const DeploymentTargetCheckInputV1Schema = lazyZodSchema(() => z.union([
  machineDeploymentTargetCheck, DeploymentTargetHostedCheckInputV1Schema,
  z.extend(deploymentTargetCheckFields, { brokerInspection: SignedPrivateBrokerOperationV1Schema, controllerMachineId: z.null() }),
]));
export type DeploymentTargetCheckInputV1 = z.infer<typeof DeploymentTargetCheckInputV1Schema>;
export const DeploymentTargetCheckResultV1Schema = lazyZodSchema(() => z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('ready'), provider: DeploymentTargetLinkProviderContentV1Schema }),
  z.strictObject({ kind: z.literal('needsGitAccess'), provider: DeploymentTargetLinkProviderContentV1Schema,
    grantUrl: z.nullable(z.string()) }),
  z.strictObject({ kind: z.literal('alreadyLinked'), association: DeploymentTargetLinkAlreadyLinkedResultV1Schema }),
]));
export type DeploymentTargetCheckResultV1 = z.infer<typeof DeploymentTargetCheckResultV1Schema>;

/** The native resource exists; retry only this retained exact association, never create again. */
export const DeploymentTargetLinkProvisionedResultV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(false), error: z.literal('deployment_link_incomplete'),
  recovery: DeploymentTargetLinkProviderIntentInputV1Schema,
  failure: z.optional(ActionExecuteFailureSchema),
}));
export type DeploymentTargetLinkProvisionedResultV1 = z.infer<typeof DeploymentTargetLinkProvisionedResultV1Schema>;

/** Direct execution and retained operation reads expose the same acknowledged-resource recovery. */
export function projectDeploymentTargetLinkFailureV1(actionId: string, value: unknown): ActionExecuteFailure | null {
  if (!isDeploymentTargetLinkActionIdV1(actionId)) return null;
  const retained = DeploymentTargetLinkProvisionedResultV1Schema.safeParse(value);
  if (!retained.success) return null;
  return { ok: false, errorCode: retained.data.error, error: retained.data.error, details: retained.data,
    ...(retained.data.recovery.provider.providerResourceOrigin === 'created' ? { effectAttempted: true } : {}),
    ...(retained.data.failure?.failureCause ? { failureCause: retained.data.failure.failureCause } : {}) };
}

export const DeploymentTargetLinkResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...result, targetLinkId: DeploymentIdentifierV1Schema, targetLinkRevision: DeploymentRevisionV1Schema,
    productionBranchOutcome: z.optional(DeploymentTargetProductionBranchOutcomeV1Schema),
    createdResourceName: z.optional(DeploymentTextV1Schema),
    failureObserver: z.optional(z.union([
      z.strictObject({ status: z.literal('unavailable'),
        errorCode: z.optional(ActionExecuteFailureSchema.shape.errorCode), failureCause: ActionFailureCauseV1Schema,
        requiredFact: z.optional(DeploymentFailureRecoveryV1Schema.shape.requiredFact),
        remedy: z.optional(DeploymentFailureRecoveryV1Schema.shape.remedy),
        readBack: z.optional(PlatformFailureEnrollmentReadBackV1Schema) }),
      PlatformFailureEnrollmentV1Schema,
    ])),
  }),
  DeploymentTargetLinkAlreadyLinkedResultV1Schema,
  DeploymentTargetLinkProvisionedResultV1Schema,
  DeploymentActionFailureV1Schema,
  DeploymentPlacementCapacityFailureV1Schema,
]));
export const DeploymentReceiptResultV1Schema = lazyZodSchema(() => z.union([
  ...DeploymentReceiptAcceptedResultV1Schema._zod.def.options,
  z.strictObject({ ok: z.literal(false), error: z.literal('hosted_ingress_events_limit'),
    limit: z.int().check(z.minimum(0)), current: z.int().check(z.minimum(0)) }),
  z.strictObject({ ok: z.literal(false), error: z.literal('plan_config_unavailable') }),
  z.strictObject({ ...ActionExecuteFailureSchema.shape,
    errorCode: z.enum(['broker_signer_unavailable', 'broker_operation_unavailable']),
    error: z.enum(['broker_signer_unavailable', 'broker_operation_unavailable']) }),
  DeploymentActionFailureV1Schema,
]));
export const DeploymentCancelResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ...DeploymentReceiptAcceptedResultV1Schema._zod.def.options[0].shape,
    state: z.literal('outcome_unknown'), cancellation: z.literal('pending_controller') }),
  DeploymentReceiptResultV1Schema,
]));
export const DeploymentTeardownResultV1Schema = lazyZodSchema(() => z.union([
  DeploymentTeardownPreviewV1Schema,
  z.strictObject({ ...result, nothingDeployed: z.literal(true), environmentRemoved: z.literal(true), ...pendingBrokerGrantCloses() }),
  DeploymentReceiptResultV1Schema, DeploymentTargetUnlinkResultV1Schema,
]));
const deploymentEnvironmentReadAddress = {
  ...home, environmentId: DeploymentIdentifierV1Schema,
};
export const DeploymentEnvironmentGetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...deploymentEnvironmentReadAddress, includeRetainedTargetLinkCleanup: z.optional(z.literal(true)),
  /** Account-host-only demand for the selected plugin's live Links in this Environment. */
  linkCoordinatesForPlugin: z.optional(asProtocolZod(PluginIdSchema)),
  includeTelemetryFunnel: z.optional(z.literal(true)),
  /** Account-host-only: also return the saved backup settings and what a backup would run on. Without one to run on,
   * `true` leaves both out and `required` refuses the read. */
  includeBackupTarget: z.optional(z.union([z.literal(true), z.literal('required')])),
}));
/** Host-private authority projection; no content availability or native-effect authority is implied. */
export const DeploymentEnvironmentAccessInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, environmentIds: z.array(DeploymentIdentifierV1Schema), includeTelemetryRoute: z.optional(z.literal(true)),
}));
export const DeploymentEnvironmentAccessResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), items: z.array(z.strictObject({
    environmentId: DeploymentIdentifierV1Schema, read: z.literal(true), deploy: z.boolean(),
    telemetryRoute: z.optional(z.strictObject({
      projectSourceId: DeploymentIdentifierV1Schema, collectorMachineId: DeploymentIdentifierV1Schema,
    })),
  })) }),
  DeploymentActionFailureV1Schema,
]));
export type DeploymentEnvironmentAccessInputV1 = z.infer<typeof DeploymentEnvironmentAccessInputV1Schema>;
export type DeploymentEnvironmentAccessResultV1 = z.infer<typeof DeploymentEnvironmentAccessResultV1Schema>;
/**
 * Content-free routing for one deploy submission (plan 40 §6.8): the Environment's
 * current controller, read before an encrypted request seals its target. Success
 * also confirms the authenticated Home identity. Home still admits the deploy itself.
 */
export const DEPLOYMENT_ENVIRONMENT_CONTROLLER_HTTP_PATH_TEMPLATE_V1 = '/v1/deployments/environments/:environmentId/controller';
export const DeploymentEnvironmentControllerInputV1Schema = lazyZodSchema(() => z.strictObject({ ...home }));
export const DeploymentEnvironmentControllerResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), serverId: DeploymentIdentifierV1Schema, environmentId: DeploymentIdentifierV1Schema,
    controllerMachineId: DeploymentIdentifierV1Schema }),
  DeploymentActionFailureV1Schema,
]));
export type DeploymentEnvironmentControllerResultV1 = z.infer<typeof DeploymentEnvironmentControllerResultV1Schema>;
export const DeploymentReceiptGetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, environmentId: z.optional(DeploymentIdentifierV1Schema), deploymentId: DeploymentIdentifierV1Schema,
  /** Open exact private evidence on the Account host; never forwarded to metadata storage. */
  projection: z.optional(z.enum(['investigation', 'previewHead', 'previewStatus'])),
}));
/** Observe an already-issued provider deployment; the host reads its retained identity and custody. */
export const DeploymentReceiptObserveInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...deploymentEnvironmentReadAddress, deploymentId: DeploymentIdentifierV1Schema,
}));
/** Native projection of private deployment observation facts; never an Artifact reader. */
export const DeploymentObservationGetInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...deploymentEnvironmentReadAddress, targetLinkId: DeploymentIdentifierV1Schema,
  deploymentId: z.optional(DeploymentIdentifierV1Schema), variables: z.optional(z.literal(true)),
  /** Ask the platform once what this deployment is doing now. The receipt keeps its recorded outcome. */
  live: z.optional(z.literal(true)),
}));
export const DeploymentObservationGetResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), environment: DeploymentEnvironmentHeaderV1Schema,
    targetLink: DeploymentTargetLinkHeaderV1Schema, credentialPrincipal: DeploymentTargetCredentialPrincipalV1Schema,
    providerVariables: z.optional(DeploymentTargetVariablesReadResultV1Schema),
    receipt: z.optional(z.strictObject({ deployment: DeploymentReceiptHeaderV1Schema,
      providerDeploymentId: DeploymentIdentifierV1Schema, liveState: z.optional(DeploymentEffectStateV1Schema) })) }), DeploymentActionFailureV1Schema,
]));
export const DeploymentEnvironmentGetResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), environment: DeploymentEnvironmentHeaderV1Schema,
    backupTarget: z.optional(DeploymentBackupRunInputV1Schema), backupPolicy: z.optional(DeploymentBackupPolicyV1Schema),
    savedSecretRevisions: z.optional(DeploymentBindingSavedSecretRevisionsV1Schema),
    secretScope: z.optional(DeploymentEnvironmentSecretScopeV1Schema),
    /** Present only while a runtime Machine was reinstalled since the Environment last deployed there. */
    runtimeReinstall: z.optional(DeploymentRuntimeReinstallV1Schema),
    controller: z.optional(DeploymentControllerAvailabilityV1Schema),
    targetLinks: z.array(DeploymentTargetLinkHeaderV1Schema), pendingDeploy: z.optional(DeploymentPendingDeployV1Schema),
    /** Opened by the Account host after the exact Environment read. */
    targetLinkCoordinates: z.optional(z.array(z.strictObject({
      targetLinkId: DeploymentIdentifierV1Schema, providerIdentity: DeploymentTargetProviderIdentityV1Schema,
    }))),
    telemetryFunnel: z.optional(z.nullable(DeploymentTelemetryFunnelV1Schema)),
    retainedTargetLinkCleanupCompleteIds: z.optional(z.array(DeploymentIdentifierV1Schema)),
    pendingAdmission: z.optional(DeploymentPendingAdmissionV1Schema) }), DeploymentActionFailureV1Schema,
]));
export const DeploymentEnvironmentGetResultV1ProtocolSchema = lazyDefinition(() => projectZodProtocolSchema(DeploymentEnvironmentGetResultV1Schema));
export type DeploymentEnvironmentGetResultV1 = z.infer<typeof DeploymentEnvironmentGetResultV1Schema>;
/** Person-class Home Environment read transport. Agent Actions continue to use the metadata contract. */
export const DeploymentEnvironmentGetWithArtifactsInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentEnvironmentGetInputV1Schema, { includeArtifacts: z.optional(z.literal(true)) },
));
/** The opted-in Account Environment read returns only this Environment's authorized Artifact bytes. */
export const DeploymentEnvironmentGetWithArtifactsResultV1Schema = lazyZodSchema(() => z.union([
  z.safeExtend(DeploymentEnvironmentGetResultV1Schema.def.options[0], {
    artifacts: z.optional(z.array(ArtifactHttpReadV1Schema)),
  }),
  DeploymentActionFailureV1Schema,
]));
export const DeploymentPreviewHeadV1Schema = lazyZodSchema(() => z.strictObject({
  templateEnvironmentId: DeploymentIdentifierV1Schema,
  repository: ScmHostingRepositoryIdentityV1Schema,
  pullRequestId: DeploymentIdentifierV1Schema,
  pullRequestNumber: z.number().check(z.int(), z.positive()),
  deployedSha: DeploymentRepositorySourceIntentV1Schema.shape.sha,
}));
export type DeploymentPreviewHeadV1 = z.infer<typeof DeploymentPreviewHeadV1Schema>;
export const DeploymentReceiptGetResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), deployment: DeploymentReceiptHeaderV1Schema,
    failureSummary: z.optional(z.nullable(DeploymentReceiptFailureSummaryV1Schema)),
    /** Account-opened native evidence; absent from server metadata reads. */
    investigation: z.optional(DeploymentReceiptInvestigationV1Schema),
    /** Exact live Preview facts opened by the Account host with its admitted read. */
    previewHead: z.optional(DeploymentPreviewHeadV1Schema),
    /** Exact Account-opened publication evidence. Private deployment bodies never leave the host. */
    previewStatus: z.optional(z.strictObject({
      templateEnvironmentId: DeploymentIdentifierV1Schema,
      runtimeTargetLinkId: DeploymentIdentifierV1Schema,
      repository: ScmHostingRepositoryIdentityV1Schema,
      pullRequestId: DeploymentIdentifierV1Schema,
      pullRequestNumber: z.number().check(z.int(), z.positive()),
      deployedSha: DeploymentRepositorySourceIntentV1Schema.shape.sha,
      targetUrl: z.nullable(z.string()),
      /** The serving runtime has no attached Domain. Older hosts omit this fact. */
      domainless: z.optional(z.literal(true)),
      machineId: z.optional(DeploymentIdentifierV1Schema),
      health: z.optional(z.enum(['healthy', 'unhealthy'])),
      services: z.optional(z.array(z.string().check(z.minLength(1))).check(z.minLength(1))),
    })),
    cancellationConsequence: z.optional(DeploymentCancellationConsequenceV1Schema),
    cancellation: z.optional(DeploymentNativeCancellationV1Schema),
    /** Admitted read-time presentation fact. Absent on older readers, never inferred by clients. */
    cancellable: z.optional(z.boolean()) }), DeploymentActionFailureV1Schema,
]));
export const DeploymentNativePreviewLookupInputV1Schema = lazyZodSchema(() => z.strictObject({
  /** Optional Environment scope (e.g. Environment detail view targeting one specific standard Environment). */
  environmentId: z.optional(DeploymentIdentifierV1Schema),
  pullRequestNumber: z.optional(z.number().check(z.int(), z.positive())),
  headBranch: z.optional(ScmBranchSourceRefSchema),
  headSha: z.optional(ScmCommitOidSchema),
  pullRequests: z.optional(z.array(DeploymentTargetFindPreviewPullRequestRefV1Schema).check(z.minLength(1))),
}).check(z.refine(
  input => input.pullRequests !== undefined || (input.headBranch !== undefined && input.headSha !== undefined),
  { message: 'Native preview lookup requires pullRequests or headBranch and headSha.' },
)));
export type DeploymentNativePreviewLookupInputV1 = z.infer<typeof DeploymentNativePreviewLookupInputV1Schema>;
export const DeploymentNativePreviewLinkResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({
    environmentId: DeploymentIdentifierV1Schema,
    targetLinkId: DeploymentIdentifierV1Schema,
    result: DeploymentTargetFindPreviewResultV1Schema,
  }),
  z.strictObject({
    environmentId: DeploymentIdentifierV1Schema,
    targetLinkId: DeploymentIdentifierV1Schema,
    failure: ActionExecuteFailureSchema,
  }),
]));
export type DeploymentNativePreviewLinkResultV1 = z.infer<typeof DeploymentNativePreviewLinkResultV1Schema>;
export const DeploymentEnvironmentListInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, projectSourceId: z.optional(DeploymentIdentifierV1Schema), machineId: z.optional(DeploymentIdentifierV1Schema),
  // Services, Source moves, and exact preview reads can request retained Environments.
  includeDeleted: z.optional(z.literal(true)),
  /** Explicit full-selection header census; ordinary pages do not request it. */
  includeTotal: z.optional(z.literal(true)),
  /** Explicit opt-in for native preview availability; legacy PR-list callers omit it. */
  includeNativePreviewAvailability: z.optional(z.literal(true)),
  /** Account/Source activity, serving preview heads, native preview lookup, or Hosted Insights for the visible inventory page. */
  projection: z.optional(z.enum(['activity', 'previewHead', 'insights', 'findPreview'])),
  /** Move destination choice: the page's live data links this requester may read, admitted like the exact reader. */
  dataTargetLinks: z.optional(z.literal(true)),
  // Exact visible owner headers, not an inventory crawl. All inventory omits
  // this field; an empty public vector must not disappear in GET encoding.
  environmentIds: z.optional(z.array(DeploymentIdentifierV1Schema).check(z.minLength(1))),
  previewRepositoryId: z.optional(DeploymentIdentifierV1Schema),
  previewRepository: z.optional(ScmHostingRepositoryIdentityV1Schema),
  previewPullRequestIds: z.optional(z.array(deploymentPreviewPullRequestIdV1Schema).check(z.minLength(1))),
  previewTemplateEnvironmentId: z.optional(DeploymentIdentifierV1Schema),
  previewCompanionOfEnvironmentId: z.optional(DeploymentIdentifierV1Schema),
  /** Exact PR head coordinates for read-only native provider preview lookup (projection: 'findPreview'). */
  findPreview: z.optional(DeploymentNativePreviewLookupInputV1Schema),
  cursor: ProjectSourcesListInputV1Schema.shape.cursor, limit: ProjectSourcesListInputV1Schema.shape.limit,
}).check(z.refine(input => input.includeDeleted !== true || input.projectSourceId !== undefined
    || input.previewRepository !== undefined && input.previewPullRequestIds !== undefined
    || input.previewCompanionOfEnvironmentId !== undefined
    || (input.machineId === undefined && input.environmentIds === undefined && input.previewRepositoryId === undefined
      && input.previewRepository === undefined && input.previewTemplateEnvironmentId === undefined && input.dataTargetLinks === undefined)),
  z.refine(input => (input.previewRepositoryId !== undefined || input.previewRepository !== undefined) === (input.previewPullRequestIds !== undefined)
    && !(input.previewRepositoryId !== undefined && input.previewRepository !== undefined),
    { message: 'Preview reads select one repository relation or identity and exact pull request ids together.' }),
  z.refine(input => input.projection !== 'activity' || (input.machineId === undefined && input.environmentIds === undefined
    && input.previewRepositoryId === undefined && input.previewRepository === undefined && input.previewTemplateEnvironmentId === undefined
    && input.previewCompanionOfEnvironmentId === undefined && input.findPreview === undefined
    && input.cursor === undefined && input.limit === undefined && input.includeDeleted === undefined && input.includeTotal === undefined
    && input.includeNativePreviewAvailability === undefined
    && input.dataTargetLinks === undefined),
    { message: 'Activity selects one Home or Source, without an inventory page or Machine filter.' }),
  z.refine(input => input.projection !== 'previewHead' || (input.previewTemplateEnvironmentId !== undefined
    && input.environmentIds === undefined && input.includeDeleted === undefined),
    { message: 'Preview head projection selects one preview template inventory page.' }),
  z.refine(input => (input.projection === 'findPreview') === (input.findPreview !== undefined)
    && (input.projection !== 'findPreview' || (input.previewRepository !== undefined && input.previewPullRequestIds !== undefined
      && input.environmentIds === undefined)),
    { message: 'Native preview lookup requires projection: findPreview with exact previewRepository, previewPullRequestIds, and findPreview head coordinates.' })));
/** Person-class Home inventory transport. Agent Actions continue to use the metadata contract. */
export const DeploymentEnvironmentListWithArtifactsInputV1Schema = lazyZodSchema(() => z.safeExtend(
  DeploymentEnvironmentListInputV1Schema, { includeArtifacts: z.optional(z.literal(true)) },
).check(z.refine(input => input.includeArtifacts !== true || input.projection === undefined || input.projection === 'findPreview')));
export const DeploymentReceiptListInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...deploymentEnvironmentReadAddress,
  teardownRequestKey: z.optional(DeploymentReceiptMetadataV1Schema.shape.requestKey),
  state: z.optional(DeploymentReceiptMetadataV1Schema.shape.state),
  actorAccountId: z.optional(DeploymentIdentifierV1Schema),
  requestedAtFromMs: z.optional(DeploymentTimestampV1Schema),
  requestedAtToMs: z.optional(DeploymentTimestampV1Schema),
  operation: z.optional(DeploymentReceiptMetadataV1Schema.shape.operation),
  orderBy: z.optional(z.enum(['requestedAt', 'settledAt'])),
  inProgressOnly: z.optional(z.literal(true)),
  attemptsOnly: z.optional(z.literal(true)),
  cursor: ProjectSourcesListInputV1Schema.shape.cursor, limit: ProjectSourcesListInputV1Schema.shape.limit,
}));
const deploymentProjectSourcePresentationV1Schema = lazyZodSchema(() => z.pick(ProjectSourceV1Schema, { id: true, name: true }));
const deploymentInsightsUnavailableV1Schema = z.strictObject({ status: z.literal('unavailable') });
export const DeploymentEnvironmentInsightsV1Schema = z.strictObject({
    product: z.union([z.strictObject({
        status: z.literal('available'),
        events: z.number().check(z.int(), z.nonnegative()),
        pageviews: z.number().check(z.int(), z.nonnegative()),
    }), deploymentInsightsUnavailableV1Schema]),
    errors: deploymentInsightsUnavailableV1Schema,
    regression: z.null(),
});
export type DeploymentEnvironmentInsightsV1 = z.infer<typeof DeploymentEnvironmentInsightsV1Schema>;
export const DeploymentEnvironmentListResultV1Schema: z.ZodMiniUnion<readonly [
    z.ZodMiniObject<{
        ok: z.ZodMiniLiteral<true>;
        items: z.ZodMiniArray<ReturnType<typeof z.extend<typeof DeploymentEnvironmentHeaderV1Schema, {
            name: z.ZodMiniOptional<z.ZodMiniString<string>>;
            insights: z.ZodMiniOptional<typeof DeploymentEnvironmentInsightsV1Schema>;
        }>>>;
        projectSources: z.ZodMiniOptional<z.ZodMiniArray<typeof deploymentProjectSourcePresentationV1Schema>>;
        totalCount: z.ZodMiniOptional<z.ZodMiniNumber<number>>;
        runtimeTargetLinks: z.ZodMiniOptional<z.ZodMiniArray<typeof DeploymentTargetLinkHeaderV1Schema>>;
        dataTargetLinks: z.ZodMiniOptional<z.ZodMiniArray<typeof DeploymentTargetLinkHeaderV1Schema>>;
        servingDeployments: z.ZodMiniOptional<z.ZodMiniArray<ReturnType<typeof z.extend<typeof DeploymentReceiptHeaderV1Schema, {
            previewHead: z.ZodMiniOptional<typeof DeploymentPreviewHeadV1Schema>;
        }>>>>;
        liveAddressDomains: z.ZodMiniOptional<z.ZodMiniArray<typeof DeploymentDomainHeaderV1Schema>>;
        currentDeployments: z.ZodMiniOptional<z.ZodMiniArray<typeof DeploymentReceiptHeaderV1Schema>>;
        nextCursor: z.ZodMiniNullable<typeof DeploymentIdentifierV1Schema>;
        activity: z.ZodMiniOptional<z.ZodMiniObject<{
            running: z.ZodMiniBoolean<boolean>;
            failed: z.ZodMiniBoolean<boolean>;
            attentionCount: z.ZodMiniOptional<z.ZodMiniNumber<number>>;
            environmentCount: z.ZodMiniOptional<z.ZodMiniNumber<number>>;
        }, z.core.$strict>>;
        coverage: z.ZodMiniOptional<z.ZodMiniEnum<{ "complete": "complete"; "partial": "partial" }>>;
        nativePreviewAvailable: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
        nativePreviews: z.ZodMiniOptional<z.ZodMiniArray<typeof DeploymentNativePreviewLinkResultV1Schema>>;
    }, z.core.$strict>,
    typeof DeploymentActionFailureV1Schema,
]> = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), items: z.array(z.safeExtend(DeploymentEnvironmentHeaderV1Schema, {
    /** Private display title opened by the Action host; never plaintext Home metadata. */
    name: z.optional(z.string()),
    insights: z.optional(DeploymentEnvironmentInsightsV1Schema),
  })),
    /** Exact admitted Source presentation; its existing metadata contract owns name disclosure. */
    projectSources: z.optional(z.array(deploymentProjectSourcePresentationV1Schema)),
    /** Authorized header total for this query, independent of cursor and page size. */
    totalCount: z.optional(z.number().check(z.int(), z.nonnegative())),
    runtimeTargetLinks: z.optional(z.array(DeploymentTargetLinkHeaderV1Schema)),
    /** Present only when demanded: live data links on this page whose content the requester may read. */
    dataTargetLinks: z.optional(z.array(DeploymentTargetLinkHeaderV1Schema)),
    /** Current runtime custody, independent of the latest attempt. Private bytes stay in Artifacts. */
    servingDeployments: z.optional(z.array(z.extend(DeploymentReceiptHeaderV1Schema, {
      /** Exact live Preview facts opened by the Account host when projection: 'previewHead' is requested; never plaintext Home metadata. */
      previewHead: z.optional(DeploymentPreviewHeadV1Schema),
    }))),
    liveAddressDomains: z.optional(z.array(DeploymentDomainHeaderV1Schema)),
    currentDeployments: z.optional(z.array(DeploymentReceiptHeaderV1Schema)), nextCursor: z.nullable(DeploymentIdentifierV1Schema),
    activity: z.optional(z.strictObject({ running: z.boolean(), failed: z.boolean(),
      /** Number of readable Environments whose latest attempt is running or failed. */
      attentionCount: z.optional(z.number().check(z.int(), z.nonnegative())),
      /** Number of readable Environments with at least one deploy attempt (the rail's "has deployments" fact). */
      environmentCount: z.optional(z.number().check(z.int(), z.nonnegative())),
    })),
    coverage: z.optional(z.enum(['complete', 'partial'])),
    /** True when the admitted requester can read at least one standard Environment runtime link supporting findPreview for the exact previewRepository. */
    nativePreviewAvailable: z.optional(z.literal(true)),
    /** Per-link typed findPreview results when projection: 'findPreview' is requested. */
    nativePreviews: z.optional(z.array(DeploymentNativePreviewLinkResultV1Schema)) }),
  DeploymentActionFailureV1Schema,
]));
/** The opted-in Account inventory returns only the selected page's authorized Artifact bytes. */
export const DeploymentEnvironmentListWithArtifactsResultV1Schema = lazyZodSchema(() => z.union([
  z.safeExtend(DeploymentEnvironmentListResultV1Schema.def.options[0], { artifacts: z.array(ArtifactHttpReadV1Schema) }),
  DeploymentActionFailureV1Schema,
]));
export const DEPLOYMENT_PREVIEW_ARTIFACT_READ_HEADER_V1 = 'x-happier-deployment-preview-artifact-read';
export const DeploymentPreviewArtifactReadAdmissionsV1Schema = lazyZodSchema(() => z.array(z.strictObject({
  artifactId: DeploymentIdentifierV1Schema,
  admission: z.string().check(z.minLength(1)),
})));
export const DeploymentEnvironmentListHttpResultV1Schema = lazyZodSchema(() => z.union([
  z.extend(DeploymentEnvironmentListResultV1Schema.def.options[0], {
    previewArtifactReadAdmissions: z.optional(DeploymentPreviewArtifactReadAdmissionsV1Schema),
  }),
  DeploymentActionFailureV1Schema,
]));

/** Select the same live Environment and serving receipt for admission and Account-host projection. */
export function selectDeploymentEnvironmentListPreviewHeadsV1(
  page: Extract<z.infer<typeof DeploymentEnvironmentListResultV1Schema>, { ok: true }>,
) {
  const environments = new Map(page.items.map(row => [row.id, row]));
  const links = new Map(page.runtimeTargetLinks?.map(row => [row.id, row]));
  return (page.servingDeployments ?? []).flatMap((serving, servingIndex) => {
    const child = environments.get(serving.environmentId);
    const link = links.get(serving.targetLinkId);
    if (!child || child.contentRedacted || child.purpose !== 'preview' || child.deletedAtMs !== undefined
      || !child.capabilities.read || child.runtimeTargetLinkId !== serving.targetLinkId
      || !link || link.environmentId !== child.id || link.activeDeploymentId !== serving.id
      || serving.operation === 'teardown' || !serving.contentArtifactId) return [];
    return [{ servingIndex, child, serving: { ...serving, contentArtifactId: serving.contentArtifactId } }];
  });
}
export const DeploymentReceiptListResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true), items: z.array(z.union([
    z.extend(DeploymentReceiptHeaderV1Schema, DeploymentFailureRecoveryV1Schema.shape),
    DeploymentReceiptHeaderV1Schema,
  ])), nextCursor: z.nullable(DeploymentIdentifierV1Schema),
  /** Archive-retirement executor only: page receipts a deployment in another live Environment descends from. */
  liveReferencedDeploymentIds: z.optional(z.array(DeploymentIdentifierV1Schema)) }),
  DeploymentActionFailureV1Schema,
]));

export const DEPLOYMENT_RECEIPTS_READ_BATCH_HTTP_PATH_V1 = '/v1/deployments/environments/deployments/read-batch' as const;
/** Batched newest-first receipt headers across selected Environments without private content. */
export const DeploymentReceiptReadBatchInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home,
  environmentIds: z.array(DeploymentIdentifierV1Schema),
  limitPerEnvironment: z.optional(ProjectSourcesListInputV1Schema.shape.limit),
  state: z.optional(DeploymentReceiptMetadataV1Schema.shape.state),
  actorAccountId: z.optional(DeploymentIdentifierV1Schema),
  requestedAtFromMs: z.optional(DeploymentTimestampV1Schema),
  requestedAtToMs: z.optional(DeploymentTimestampV1Schema),
  operation: z.optional(DeploymentReceiptMetadataV1Schema.shape.operation),
  orderBy: z.optional(z.enum(['requestedAt', 'settledAt'])),
  inProgressOnly: z.optional(z.literal(true)),
  attemptsOnly: z.optional(z.literal(true)),
}));
export const DeploymentReceiptReadBatchItemV1Schema = lazyZodSchema(() => z.strictObject({
  environmentId: DeploymentIdentifierV1Schema,
  items: z.array(DeploymentReceiptHeaderV1Schema),
  nextCursor: z.nullable(DeploymentIdentifierV1Schema),
}));
export const DeploymentReceiptReadBatchResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({
    ok: z.literal(true),
    results: z.array(DeploymentReceiptReadBatchItemV1Schema),
  }),
  DeploymentActionFailureV1Schema,
]));

/** Admit an entire Home history page before a reader consumes any of its rows. */
export function decodeDeploymentReceiptHistoryPageV1(value: unknown, environmentId: string) {
  const parsed = DeploymentReceiptListResultV1Schema.safeParse(value);
  if (!parsed.success) return { ok: false, error: 'invalid_response' } as const;
  const page = parsed.data;
  if (page.ok && page.items.some(row => row.environmentId !== environmentId)) {
    return { ok: false, error: 'deployment_invalid' } as const;
  }
  return page;
}

/** One admitted Account page; private Artifact content remains opaque on the Home. */
const deploymentAccountPageInputShape = () => ({
  ...home, projectSourceId: z.optional(DeploymentIdentifierV1Schema),
  cursor: ProjectSourcesListInputV1Schema.shape.cursor, limit: ProjectSourcesListInputV1Schema.shape.limit,
});
export const DeploymentDomainPageInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...deploymentAccountPageInputShape(),
  domainIds: z.optional(z.array(DeploymentIdentifierV1Schema).check(z.minLength(1))),
}));
export const DeploymentDataPageInputV1Schema = lazyZodSchema(() => z.strictObject(deploymentAccountPageInputShape()));
export type DeploymentDomainPageInputV1 = z.infer<typeof DeploymentDomainPageInputV1Schema>;
export type DeploymentDataPageInputV1 = z.infer<typeof DeploymentDataPageInputV1Schema>;
export const DeploymentDomainPageSuccessV1Schema: z.ZodMiniObject<{
    ok: z.ZodMiniLiteral<true>;
    items: z.ZodMiniArray<z.ZodMiniObject<{
        domain: typeof DeploymentDomainHeaderV1Schema;
        environment: typeof DeploymentEnvironmentHeaderV1Schema;
    }, z.core.$strict>>;
    artifacts: z.ZodMiniArray<typeof ArtifactHttpReadV1Schema>;
    nextCursor: z.ZodMiniNullable<typeof DeploymentIdentifierV1Schema>;
    projectSources: z.ZodMiniOptional<z.ZodMiniArray<typeof deploymentProjectSourcePresentationV1Schema>>;
    coverage: z.ZodMiniOptional<z.ZodMiniEnum<{ "complete": "complete"; "partial": "partial" }>>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  ok: z.literal(true), items: z.array(z.strictObject({
    domain: DeploymentDomainHeaderV1Schema, environment: DeploymentEnvironmentHeaderV1Schema,
  })), artifacts: z.array(ArtifactHttpReadV1Schema), nextCursor: z.nullable(DeploymentIdentifierV1Schema),
  projectSources: z.optional(z.array(deploymentProjectSourcePresentationV1Schema)),
  coverage: z.optional(z.enum(['complete', 'partial'])),
}));
export const DeploymentDataPageSuccessV1Schema = lazyZodSchema(() => z.strictObject({
  ok: z.literal(true), items: z.array(z.strictObject({ environment: DeploymentEnvironmentHeaderV1Schema })),
  artifacts: z.array(ArtifactHttpReadV1Schema), nextCursor: z.nullable(DeploymentIdentifierV1Schema),
  projectSources: z.optional(z.array(deploymentProjectSourcePresentationV1Schema)),
  runtimeTargetLinks: z.optional(z.array(DeploymentTargetLinkHeaderV1Schema)),
  coverage: z.optional(z.enum(['complete', 'partial'])),
}));
export type DeploymentDomainPageSuccessV1 = z.infer<typeof DeploymentDomainPageSuccessV1Schema>;
export type DeploymentDataPageSuccessV1 = z.infer<typeof DeploymentDataPageSuccessV1Schema>;
export const DeploymentDomainPageResultV1Schema: z.ZodMiniUnion<readonly [typeof DeploymentDomainPageSuccessV1Schema, typeof DeploymentActionFailureV1Schema]> = lazyZodSchema(() => z.union([
  DeploymentDomainPageSuccessV1Schema, DeploymentActionFailureV1Schema,
]));
export const DeploymentDataPageResultV1Schema = lazyZodSchema(() => z.union([
  DeploymentDataPageSuccessV1Schema, DeploymentActionFailureV1Schema,
]));
export type DeploymentDomainPageResultV1 = z.infer<typeof DeploymentDomainPageResultV1Schema>;
export type DeploymentDataPageResultV1 = z.infer<typeof DeploymentDataPageResultV1Schema>;
/** Header-only storage demand used by the existing target-link preparation. */
export const DeploymentTargetScopeV1Schema = lazyZodSchema(() => ProjectSourceOwnerV1Schema);
export type DeploymentTargetScopeV1 = z.infer<typeof DeploymentTargetScopeV1Schema>;
export const DeploymentTargetLinksListInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...home, scope: DeploymentTargetScopeV1Schema,
  selection: z.optional(z.strictObject({ source: DeploymentTargetSourceV1Schema, targetKind: DeploymentIdentifierV1Schema })),
  cursor: ProjectSourcesListInputV1Schema.shape.cursor, limit: ProjectSourcesListInputV1Schema.shape.limit,
}));
export type DeploymentTargetLinksListInputV1 = z.infer<typeof DeploymentTargetLinksListInputV1Schema>;
export const DeploymentTargetLinksListResultV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ ok: z.literal(true),
    items: z.array(z.strictObject({ environment: DeploymentEnvironmentHeaderV1Schema,
      targetLink: DeploymentTargetLinkHeaderV1Schema }).check(z.refine(item => item.targetLink.environmentId === item.environment.id,
      { message: 'Readable target links retain their admitted Environment identity.' }))),
    nextCursor: z.nullable(DeploymentIdentifierV1Schema), coverage: z.enum(['complete', 'partial']),
  }), DeploymentActionFailureV1Schema,
]));
export type DeploymentTargetLinksListResultV1 = z.infer<typeof DeploymentTargetLinksListResultV1Schema>;
export const DeploymentHealthCurrentResultV1Schema: z.ZodMiniUnion<readonly [typeof DeploymentHealthCurrentSuccessV1Schema, typeof DeploymentActionFailureV1Schema]> = lazyZodSchema(() => z.union([DeploymentHealthCurrentSuccessV1Schema, DeploymentActionFailureV1Schema]));
export type DeploymentHealthCurrentResultV1 = z.infer<typeof DeploymentHealthCurrentResultV1Schema>;
export const DeploymentHealthReadResultV1Schema = lazyZodSchema(() => z.union([DeploymentHealthReadSuccessV1Schema, DeploymentActionFailureV1Schema]));
export const DeploymentDriftReadResultV1Schema = lazyZodSchema(() => z.union([DeploymentDriftReadSuccessV1Schema, DeploymentActionFailureV1Schema]));
export const DeploymentLogsReadResultV1Schema = lazyZodSchema(() => z.union([DeploymentLogsReadSuccessV1Schema, DeploymentActionFailureV1Schema]));
export type DeploymentHealthReadResultV1 = z.infer<typeof DeploymentHealthReadResultV1Schema>;
export type DeploymentDriftReadResultV1 = z.infer<typeof DeploymentDriftReadResultV1Schema>;
export type DeploymentLogsReadResultV1 = z.infer<typeof DeploymentLogsReadResultV1Schema>;
export const DeploymentDataSizeResultV1Schema = lazyZodSchema(() => z.union([DeploymentDataSizeSuccessV1Schema, DeploymentActionFailureV1Schema]));
export type DeploymentDataSizeResultV1 = z.infer<typeof DeploymentDataSizeResultV1Schema>;
// Domain leaf imports legitimately reach this catalog through installation and
// access-provider contracts. Admit catalog bindings on first use, not ESM load.
// Reading a sibling Action can admit the map while templates are still loading;
// keep their forwarded schemas deferred for that whole cyclic load.
export const DeploymentActionInputSchemasV1 = lazyDefinition(() => ({
  'deployments.environments.telemetry.set': DeploymentEnvironmentTelemetrySetInputV1Schema,
  ...DeploymentBackupActionInputSchemasV1,
  'deployments.backups.configure': DeploymentBackupConfigureInputV1Schema,
  'deployments.domains.dns.create': DeploymentDomainDnsInputV1Schema,
  'deployments.domains.dns.verify': DeploymentDomainDnsInputV1Schema,
  [DEPLOYMENT_ENVIRONMENT_MAINTENANCE_SET_ACTION_ID_V1]: DeploymentEnvironmentMaintenanceSetInputV1Schema,
  'deployments.domains.add': DeploymentDomainAddInputV1Schema,
  'deployments.domains.remove': DeploymentDomainRemoveInputV1Schema,
  'deployments.domains.verify': DeploymentDomainVerifyInputV1Schema,
  'deployments.domains.get': DeploymentDomainGetInputV1Schema,
  'deployments.domains.list': DeploymentDomainListInputV1Schema,
  'deployments.domains.page': DeploymentDomainPageInputV1Schema,
  'deployments.data.page': DeploymentDataPageInputV1Schema,
  'deployments.publish.prepare': DeploymentPublishPrepareInputV1Schema,
  'deployments.templates.instantiate': lazyZodSchema(() => deploymentTemplates.DeploymentTemplateInstantiateInputV1Schema),
  'deployments.environments.moveToRepository': DeploymentMoveToRepositoryInputV1Schema,
  'deployments.health.read': DeploymentHealthReadInputV1Schema,
  'deployments.health.current': DeploymentHealthCurrentInputV1Schema,
  'deployments.drift.read': DeploymentDriftReadInputV1Schema,
  'deployments.logs.read': DeploymentLogsReadInputV1Schema,
  'deployments.data.size': DeploymentDataSizeInputV1Schema,
  'deployments.prepare': DeploymentPrepareInputV1Schema,
  'deployments.environments.create': DeploymentEnvironmentCreateActionInputV1Schema,
  'deployments.environments.update': DeploymentEnvironmentUpdateInputV1Schema,
  'deployments.environments.controller.set': DeploymentEnvironmentControllerSetInputV1Schema,
  'deployments.targets.link': DeploymentTargetLinkActionInputV1Schema,
  'deployments.targets.check': DeploymentTargetCheckInputV1Schema,
  'deployments.targets.unlink': DeploymentTargetUnlinkInputV1Schema,
  'deployments.environments.delete': DeploymentEnvironmentDeleteInputV1Schema,
  'deployments.deploy': DeploymentDeployActionInputV1Schema,
  'deployments.rollback': DeploymentRollbackActionInputV1Schema,
  'deployments.restart': DeploymentRestartInputV1Schema,
  'deployments.backups.restore': DeploymentBackupRestoreInputV1Schema,
  'deployments.teardown': DeploymentTeardownActionInputV1Schema,
  'deployments.cancel': DeploymentCancelInputV1Schema,
  'deployments.promote': DeploymentPromoteActionInputV1Schema,
  'deployments.environments.get': DeploymentEnvironmentGetInputV1Schema,
  'deployments.receipts.get': DeploymentReceiptGetInputV1Schema,
  'deployments.receipts.observe': DeploymentReceiptObserveInputV1Schema,
  'deployments.observation.get': DeploymentObservationGetInputV1Schema,
  'deployments.bindings.set': DeploymentBindingsSetInputV1Schema,
  'deployments.environments.list': DeploymentEnvironmentListInputV1Schema,
  'deployments.receipts.list': DeploymentReceiptListInputV1Schema,
} as const));
/** One-shot values and their review-only origin; no default pointer is saved on the Environment. */
export const DeploymentEnvironmentCreationReviewV1Schema = lazyZodSchema(() => z.extend(z.pick(
  deploymentTemplates.DeploymentTemplateInstantiationReviewV1Schema, { creationDefaultsBasis: true }), {
  environmentName: z.optional(DeploymentTextV1Schema),
  creationDefaults: z.nonoptional(deploymentTemplates.DeploymentTemplateInstantiationReviewV1Schema.shape.creationDefaults),
  definitionCommitment: DeploymentEnvironmentCreateInputV1Schema.shape.copyIntentCommitment,
  buildStrategy: z.optional(DeploymentRailpackReviewV1Schema),
  template: z.optional(deploymentTemplates.DeploymentTemplateInstantiationReviewV1Schema),
  copy: z.optional(DeploymentEnvironmentCopyReviewV1Schema),
  folder: z.optional(DeploymentFolderReviewRevisionV1Schema),
  previewCreate: z.optional(z.strictObject({
    projectName: DeploymentTextV1Schema, environmentName: DeploymentTextV1Schema,
    pullRequestNumber: z.number().check(z.int(), z.positive()),
    pullRequestTitle: z.optional(DeploymentTextV1Schema),
  })),
}));
export type DeploymentEnvironmentCreationReviewV1 = z.infer<typeof DeploymentEnvironmentCreationReviewV1Schema>;
export const DeploymentEnvironmentCreatePreviewV1Schema: z.ZodMiniObject<{
    kind: z.ZodMiniLiteral<"preview">;
    input: z.ZodMiniUnion<readonly [
        typeof DeploymentEnvironmentCreateInputV1Schema,
        typeof DeploymentEnvironmentCreateIntentInputV1Schema,
    ]>;
    review: typeof DeploymentEnvironmentCreationReviewV1Schema;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  kind: z.literal('preview'), input: z.union([DeploymentEnvironmentCreateInputV1Schema, DeploymentEnvironmentCreateIntentInputV1Schema]), review: DeploymentEnvironmentCreationReviewV1Schema,
}));
export type DeploymentEnvironmentCreatePreviewV1 = z.infer<typeof DeploymentEnvironmentCreatePreviewV1Schema>;
export const DeploymentEnvironmentCreateActionResultV1Schema: z.ZodMiniUnion<readonly [typeof DeploymentEnvironmentCreateResultV1Schema, typeof DeploymentEnvironmentCreatePreviewV1Schema]> = lazyZodSchema(() => z.union([
  DeploymentEnvironmentCreateResultV1Schema, DeploymentEnvironmentCreatePreviewV1Schema,
]));
export const DeploymentActionOutputSchemasV1 = lazyDefinition(() => ({
  'deployments.environments.telemetry.set': lazyZodSchema(() => z.union([DeploymentEnvironmentTelemetrySetSuccessV1Schema, DeploymentActionFailureV1Schema])),
  ...DeploymentBackupActionResultSchemasV1,
  'deployments.backups.configure': DeploymentBackupConfigureResultV1Schema,
  'deployments.domains.dns.create': DeploymentDomainDnsResultV1Schema,
  'deployments.domains.dns.verify': DeploymentDomainDnsResultV1Schema,
  [DEPLOYMENT_ENVIRONMENT_MAINTENANCE_SET_ACTION_ID_V1]: DeploymentEnvironmentMaintenanceSetResultV1Schema,
  'deployments.domains.add': DeploymentDomainAddResultV1Schema,
  'deployments.domains.remove': DeploymentDomainRemoveResultV1Schema,
  'deployments.domains.verify': lazyZodSchema(() => z.union([
    DeploymentDomainAttachedVerifyResultV1Schema, DeploymentDomainDnsPreviewResultV1Schema,
    DeploymentDomainAddressOfferResultV1Schema, DeploymentDomainTemporaryOfferResultV1Schema,
  ])),
  'deployments.domains.get': DeploymentDomainMutationResultV1Schema,
  'deployments.domains.list': DeploymentDomainListResultV1Schema,
  'deployments.domains.page': DeploymentDomainPageResultV1Schema,
  'deployments.data.page': DeploymentDataPageResultV1Schema,
  'deployments.publish.prepare': DeploymentPublishPrepareResultV1Schema,
  'deployments.templates.instantiate': lazyZodSchema(() => deploymentTemplates.DeploymentTemplateInstantiateResultV1Schema),
  'deployments.environments.moveToRepository': DeploymentMoveToRepositoryResultV1Schema,
  'deployments.health.read': DeploymentHealthReadResultV1Schema,
  'deployments.health.current': DeploymentHealthCurrentResultV1Schema,
  'deployments.drift.read': DeploymentDriftReadResultV1Schema,
  'deployments.logs.read': DeploymentLogsReadResultV1Schema,
  'deployments.data.size': DeploymentDataSizeResultV1Schema,
  'deployments.prepare': DeploymentPrepareResultV1Schema,
  'deployments.environments.create': DeploymentEnvironmentCreateActionResultV1Schema,
  'deployments.environments.update': DeploymentEnvironmentUpdateResultV1Schema,
  'deployments.environments.controller.set': DeploymentEnvironmentCreateResultV1Schema,
  'deployments.targets.link': DeploymentTargetLinkResultV1Schema,
  'deployments.targets.check': DeploymentTargetCheckResultV1Schema,
  'deployments.targets.unlink': DeploymentTargetUnlinkResultV1Schema,
  'deployments.environments.delete': DeploymentEnvironmentDeleteResultV1Schema,
  'deployments.deploy': DeploymentReceiptResultV1Schema,
  'deployments.rollback': DeploymentReceiptResultV1Schema,
  'deployments.restart': MachineServiceControlResultV1Schema,
  'deployments.backups.restore': DeploymentBackupRestoreResultV1Schema,
  'deployments.teardown': DeploymentTeardownResultV1Schema,
  'deployments.cancel': DeploymentCancelResultV1Schema,
  'deployments.promote': DeploymentReceiptResultV1Schema,
  'deployments.environments.get': DeploymentEnvironmentGetResultV1Schema,
  'deployments.receipts.get': DeploymentReceiptGetResultV1Schema,
  'deployments.receipts.observe': DeploymentReceiptResultV1Schema,
  'deployments.observation.get': DeploymentObservationGetResultV1Schema,
  'deployments.bindings.set': DeploymentBindingsSetResultV1Schema,
  'deployments.environments.list': DeploymentEnvironmentListResultV1Schema,
  'deployments.receipts.list': DeploymentReceiptListResultV1Schema,
} as const));
export type DeploymentEnvironmentCreateActionInputV1 = z.infer<typeof DeploymentEnvironmentCreateActionInputV1Schema>;
export type DeploymentEnvironmentUpdateInputV1 = z.infer<typeof DeploymentEnvironmentUpdateInputV1Schema>;
export type DeploymentEnvironmentControllerSetInputV1 = z.infer<typeof DeploymentEnvironmentControllerSetInputV1Schema>;
export type DeploymentTargetLinkInputV1 = z.infer<typeof DeploymentTargetLinkInputV1Schema>;
export type DeploymentTargetLinkIntentInputV1 = z.infer<typeof DeploymentTargetLinkIntentInputV1Schema>;
export type DeploymentTargetLinkActionInputV1 = z.infer<typeof DeploymentTargetLinkActionInputV1Schema>;
export type DeploymentReceiptResultV1 = z.infer<typeof DeploymentReceiptResultV1Schema>;
export type DeploymentEnvironmentGetInputV1 = z.infer<typeof DeploymentEnvironmentGetInputV1Schema>;
export type DeploymentReceiptGetInputV1 = z.infer<typeof DeploymentReceiptGetInputV1Schema>;
export type DeploymentEnvironmentListInputV1 = z.infer<typeof DeploymentEnvironmentListInputV1Schema>;

/** Read once through the Home inventory's existing page and result contract. */
export async function* readDeploymentEnvironmentInventoryPagesV1(
  input: Omit<DeploymentEnvironmentListInputV1, 'cursor'>,
  read: (input: DeploymentEnvironmentListInputV1) => Promise<unknown>,
): AsyncGenerator<z.infer<typeof DeploymentEnvironmentListResultV1Schema> | z.infer<typeof ActionExecuteFailureSchema>> {
  let cursor: string | null = null;
  do {
    const value = await read({ ...input, ...(cursor ? { cursor } : {}) });
    const failure = ActionExecuteFailureSchema.safeParse(value);
    const page = failure.success ? failure.data : DeploymentEnvironmentListResultV1Schema.parse(value);
    yield page;
    cursor = page.ok ? page.nextCursor : null;
  } while (cursor);
}
/** Metadata selects the existing preview controller before original Action mint.
 * Admission still owns provenance, eligibility and authority on that controller. */
export async function resolveDeploymentPreviewExecutionMachineIdV1(
  input: Pick<z.infer<typeof DeploymentEnvironmentCreateIntentInputV1Schema>,
    'serverId' | 'projectSourceId' | 'preview' | 'controllerMachineId'>,
  read: Readonly<{
    listEnvironments(input: DeploymentEnvironmentListInputV1): Promise<unknown>;
    readTemplateController(): Promise<Readonly<{ ok: true; machineId: string | null }> | ActionExecuteFailure>;
  }>,
): Promise<Readonly<{ ok: true; machineId: string; environment?: DeploymentEnvironmentHeaderV1 }> | ActionExecuteFailure> {
  const failure = (errorCode: string) => ({ ok: false as const, errorCode, error: errorCode });
  const preview = input.preview;
  if (!preview) return failure('invalid_parameters');
  let environment: DeploymentEnvironmentHeaderV1 | undefined;
  let cursor: string | null = null;
  do {
    const loaded = await read.listEnvironments({ serverId: input.serverId,
      ...(input.projectSourceId ? { projectSourceId: input.projectSourceId } : {}),
      previewRepository: preview.provenance.repository,
      previewPullRequestIds: [preview.pullRequestId], previewTemplateEnvironmentId: preview.templateEnvironmentId,
      ...(cursor ? { cursor } : {}) });
    const refused = ActionExecuteFailureSchema.safeParse(loaded);
    if (refused.success) return refused.data;
    const page = DeploymentEnvironmentListResultV1Schema.parse(loaded);
    if (!page.ok) return failure(page.error);
    if (page.coverage !== 'complete') return failure('deployment_access_denied');
    for (const row of page.items) {
      if (row.previewTargetLinkId !== preview.provenance.runtimeTargetLinkId) continue;
      if (environment) return failure('deployment_conflict');
      environment = row;
    }
    cursor = page.nextCursor;
  } while (cursor);
  const selected = environment ? { ok: true as const, machineId: environment.controllerMachineId }
    : await read.readTemplateController();
  if (!selected.ok) return selected;
  if (selected.machineId === null) return failure('unsupported_action');
  if (input.controllerMachineId !== undefined && input.controllerMachineId !== selected.machineId)
    return failure('target_mismatch');
  return { ok: true, machineId: selected.machineId, ...(environment ? { environment } : {}) };
}

/** Data-role writes that change installed credentials prepare on the Environment controller. */
export function isDeploymentDataRoleBindingWriteV1(input: unknown): boolean {
  const parsed = DeploymentActionInputSchemasV1[DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1].safeParse(input);
  return parsed.success && 'set' in parsed.data
    && (parsed.data.set.some(binding => binding.purpose === 'dataRole')
      || parsed.data.remove.some(binding => binding.purpose === 'dataRole' && 'targetLinkId' in binding));
}

/** Environment updates that require controller preparation or native admission. */
export function isDeploymentEnvironmentUpdateControllerPlacedInputV1(input: unknown): boolean {
  const record = readRecord(input);
  const patch = readRecord(record.patch);
  return record.mode === 'preview'
    || record.cloudflareWorkerBuilds !== undefined
    || patch.previewTemplate !== undefined
    || patch.ownServer !== undefined;
}

/** Identifies existing Environment Actions that use installed deployment placement. */
export function isDeploymentEnvironmentPlacementActionV1(
  actionId: string, input: unknown, placement: ActionExecutionPlacement,
  options?: Readonly<{ canPrepareAccountBindings?: boolean }>,
): actionId is DeploymentActionIdV1 {
  if (!isDeploymentActionIdV1(actionId) || !input || typeof input !== 'object'
    || !('environmentId' in input) || typeof input.environmentId !== 'string') return false;
  if (isPreparedHostedDeploymentActionV1(actionId, input)) return false;
  if (isDeploymentTargetLinkActionIdV1(actionId) && 'hostedProvider' in input) return false;
  if (actionId === DEPLOYMENT_TEARDOWN_ACTION_ID_V1) return placement === 'machine';
  if (actionId === DEPLOYMENT_BINDINGS_SET_ACTION_ID_V1 && options?.canPrepareAccountBindings) {
    return isDeploymentDataRoleBindingWriteV1(input);
  }
  // Create and workspace-based roots have their own selectors.
  if (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1 || actionId === DEPLOYMENT_PREPARE_ACTION_ID_V1
    || actionId === DEPLOYMENT_TEMPLATE_INSTANTIATE_ACTION_ID_V1
    || actionId === DEPLOYMENT_ENVIRONMENT_MOVE_TO_REPOSITORY_ACTION_ID_V1) return false;
  return placement === 'machine' || isDeploymentChildRootActionIdV1(actionId) || isDeploymentAccountMachineTransportActionIdV1(actionId)
    || isDeploymentReadActionIdV1(actionId);
}

/** A schema-admitted receiver operand. A linked resource's Machine is not the Action receiver. */
export function readDeploymentExecutionMachineOperandV1(actionId: string, input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined;
  if (actionId === DEPLOYMENT_ENVIRONMENT_CREATE_ACTION_ID_V1
    && 'controllerMachineId' in input && typeof input.controllerMachineId === 'string') {
    return input.controllerMachineId;
  }
  if ((actionId === DEPLOYMENT_PUBLISH_PREPARE_ACTION_ID_V1 || actionId === DEPLOYMENT_RESTART_ACTION_ID_V1
    || actionId === DEPLOYMENT_BACKUP_RESTORE_ACTION_ID_V1 || isDeploymentBackupActionIdV1(actionId)
    || isDeploymentReadActionIdV1(actionId)) && 'machineId' in input && typeof input.machineId === 'string') {
    return input.machineId;
  }
  return undefined;
}

type DeploymentEnvironmentPlacementOptionsV1 = Readonly<{
    readEnvironmentController(input: Readonly<{ serverId: string; environmentId: string }>):
      Promise<Readonly<{ ok: true; machineId: string | null }> | ActionExecuteFailure>;
    explicitMachineId?: string;
    knownControllerMachineId?: string;
}>;

export type DeploymentEnvironmentHomeStopPlacementV1 = Readonly<{ ok: true; machineId: null; environmentId: string }>;

/** Places a validated Action operand. Home still authorizes the selected receiver. */
export async function resolveDeploymentEnvironmentExecutionPlacementV1(
  actionId: string,
  input: unknown,
  options: DeploymentEnvironmentPlacementOptionsV1,
): Promise<Readonly<{ ok: true; machineId: string }> | DeploymentEnvironmentHomeStopPlacementV1 | ActionExecuteFailure> {
  if (options.explicitMachineId) return { ok: true, machineId: options.explicitMachineId };
  if (!input || typeof input !== 'object') return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
  if (options.knownControllerMachineId) return { ok: true, machineId: options.knownControllerMachineId };
  const authoredMachineId = readDeploymentExecutionMachineOperandV1(actionId, input);
  if (authoredMachineId && !isDeploymentReadActionIdV1(actionId)) {
    return { ok: true, machineId: authoredMachineId };
  }
  if (!('serverId' in input) || typeof input.serverId !== 'string'
    || !('environmentId' in input) || typeof input.environmentId !== 'string') {
    return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
  }
  const controller = await options.readEnvironmentController({ serverId: input.serverId, environmentId: input.environmentId });
  if (!controller.ok) return controller;
  // An admitted native read addresses an installed member or its captured builder.
  if (authoredMachineId && isDeploymentNativeReadActionIdV1(actionId)) return { ok: true, machineId: authoredMachineId };
  // Without a controller, Home settles a cancel and a saved Check runs where it was asked.
  if (controller.machineId === null && (actionId === DEPLOYMENT_CANCEL_ACTION_ID_V1 || actionId === DEPLOYMENT_TARGET_CHECK_ACTION_ID_V1)) {
    return { ok: true, machineId: null, environmentId: input.environmentId };
  }
  if (controller.machineId === null) return actionId === DEPLOYMENT_HEALTH_CURRENT_ACTION_ID_V1
    ? deploymentControllerMissingFailureV1() : { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
  return { ok: true, machineId: authoredMachineId ?? controller.machineId };
}

/** For native admission and dispatch receivers that require a Machine. */
export async function resolveDeploymentEnvironmentExecutionMachineIdV1(
  actionId: string,
  input: unknown,
  options: DeploymentEnvironmentPlacementOptionsV1,
): Promise<Readonly<{ ok: true; machineId: string }> | ActionExecuteFailure> {
  const placement = await resolveDeploymentEnvironmentExecutionPlacementV1(actionId, input, options);
  if (!placement.ok) return placement;
  if (placement.machineId === null) return { ok: false, errorCode: 'unsupported_action', error: 'unsupported_action' };
  return placement;
}

export type DeploymentReceiptListInputV1 = z.infer<typeof DeploymentReceiptListInputV1Schema>;
export type DeploymentReceiptReadBatchInputV1 = z.infer<typeof DeploymentReceiptReadBatchInputV1Schema>;
export type DeploymentReceiptReadBatchItemV1 = z.infer<typeof DeploymentReceiptReadBatchItemV1Schema>;
export type DeploymentReceiptReadBatchResultV1 = z.infer<typeof DeploymentReceiptReadBatchResultV1Schema>;
export type DeploymentActionInputV1 = z.infer<typeof DeploymentActionInputSchemasV1[DeploymentTransportActionIdV1]>;
export type DeploymentActionOutputV1 = z.infer<typeof DeploymentActionOutputSchemasV1[DeploymentTransportActionIdV1]>;

export const DeploymentTransitionInputV1Schema = lazyZodSchema(() => z.strictObject({
  ...environment, deploymentId: DeploymentIdentifierV1Schema, actionOperationId: DeploymentIdentifierV1Schema,
  machineId: DeploymentIdentifierV1Schema, installationId: DeploymentIdentifierV1Schema,
  proof: MachineInstallationProofV1Schema,
  kind: z.enum(['stage', 'settle']), state: DeploymentEffectStateV1Schema,
  telemetryTokenHash: z.optional(z.nullable(DeploymentTelemetryTokenHashV1Schema)),
  telemetryMachineId: z.optional(z.nullable(DeploymentIdentifierV1Schema)),
  contentUpdate: z.optional(ArtifactJsonUpdateHttpInputV1Schema),
  contentArtifactId: z.optional(DeploymentIdentifierV1Schema),
  contentHeaderVersion: z.optional(DeploymentRevisionV1Schema), contentBodyVersion: z.optional(DeploymentRevisionV1Schema),
  expectedTargetLinkRevision: z.optional(DeploymentRevisionV1Schema),
  /** Successful membership enrollment may retain the current immutable release. */
  servingDeploymentId: z.optional(DeploymentIdentifierV1Schema),
  teardownProof: z.optional(DeploymentTeardownProofV1Schema),
}).check(z.superRefine((input, context) => {
  if ((input.telemetryTokenHash === undefined) !== (input.telemetryMachineId === undefined)) {
    context.addIssue({ code: 'custom', path: ['telemetryTokenHash'], message: 'Delivered telemetry identifies both collector and token hash.' });
  }
  const content = [input.contentArtifactId, input.contentHeaderVersion, input.contentBodyVersion];
  if (content.some(value => value !== undefined) && !content.every(value => value !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Content transitions require the complete Artifact reference.' });
  }
  const terminal = ['running_unverified', 'succeeded', 'failed', 'cancelled', 'outcome_unknown'].includes(input.state);
  const lateNativeEvidence = input.kind === 'stage' && input.state === 'outcome_unknown' && input.contentUpdate !== undefined;
  if ((input.kind === 'settle') !== terminal && !lateNativeEvidence) {
    context.addIssue({ code: 'custom', path: ['state'], message: 'Transition kind must match settlement.' });
  }
  if (input.expectedTargetLinkRevision !== undefined && (input.kind !== 'settle' || !['succeeded', 'running_unverified'].includes(input.state))) {
    context.addIssue({ code: 'custom', path: ['expectedTargetLinkRevision'], message: 'Only a successful settlement can advance the uniform link.' });
  }
  if (input.servingDeploymentId !== undefined && input.expectedTargetLinkRevision === undefined) {
    context.addIssue({ code: 'custom', path: ['servingDeploymentId'], message: 'Retaining a serving release requires a successful uniform settlement.' });
  }
  if (input.teardownProof && (input.kind !== 'settle' || input.state !== 'succeeded' || input.expectedTargetLinkRevision !== undefined)) {
    context.addIssue({ code: 'custom', path: ['teardownProof'], message: 'Only a complete successful teardown can prove removal.' });
  }
})));
export type DeploymentTransitionInputV1 = z.infer<typeof DeploymentTransitionInputV1Schema>;

/** Native receipt intents retain this identity across distinct HTTP envelopes. */
export function readDeploymentEnvironmentOperationRequestIdV1(input: Readonly<{
  serverId: string; environmentId: string; requestKey?: string;
}>): string | undefined {
  return input.requestKey === undefined ? undefined
    : computeCanonicalDomainSeparatedDigest('happier-deployment-operation-request-v1', [
      input.serverId, input.environmentId, input.requestKey,
    ]);
}

/** The host producer and reconnecting caller observe the same native intent,
 * independently of the transport envelope that carried it. */
export function readDeploymentActionOperationRequestIdV1(actionId: string, input: unknown): string | undefined {
  if (isDeploymentPreviewActionOperationBypassV1(actionId, input)) return undefined;
  if (actionId === 'deployments.targets.link') {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    // Native creation must never replay after response loss. Association already has
    // Home request-key idempotency and each visible retry may make a fresh attempt.
    return parsed.success && 'providerCreate' in parsed.data
      ? computeCanonicalDomainSeparatedDigest('happier-deployment-operation-request-v1', [
        'target-link-create', parsed.data.serverId, parsed.data.environmentId, parsed.data.requestKey,
      ]) : undefined;
  }

  if (actionId === 'deployments.backups.restore') {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    if (!parsed.success || parsed.data.mode !== 'confirm') return undefined;
    return computeCanonicalDomainSeparatedDigest('happier-deployment-operation-request-v1', [
      'restore', parsed.data.prepareOperationId,
    ]);
  }
  if (actionId === 'deployments.templates.instantiate') {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    return parsed.success ? deploymentTemplates.readDeploymentTemplateCreationOperationRequestIdV1(parsed.data) : undefined;
  }
  if (!isDeploymentChildEffectActionIdV1(actionId) && actionId !== 'deployments.teardown') return undefined;
  const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
  if (!parsed.success || !('requestKey' in parsed.data)) return undefined;
  return readDeploymentEnvironmentOperationRequestIdV1(parsed.data);
}

/** Only the catalog Apply continuation owns a finite Create operation on the Machine. */
export function isDeploymentCatalogCreateApplyV1(input: unknown): boolean {
  const parsed = DeploymentEnvironmentCreateIntentInputV1Schema.safeParse(input);
  return parsed.success && parsed.data.mode !== 'preview' && parsed.data.definition?.from === 'catalogApp';
}

/** Preview inputs for operation-backed deployment actions never create a host receipt or claim a requestKey. */
export function isDeploymentPreviewActionOperationBypassV1(actionId: string, input: unknown): boolean {
  if (actionId === 'deployments.templates.instantiate') {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    return parsed.success && parsed.data.mode === 'preview';
  }
  if (actionId === 'deployments.teardown') {
    const parsed = DeploymentActionInputSchemasV1[actionId].safeParse(input);
    return parsed.success && 'mode' in parsed.data && parsed.data.mode === 'preview';
  }
  return false;
}

/** Template preview has an operation declaration but never creates a host receipt. */
export function isDeploymentTemplatePreviewInputV1(actionId: string, input: unknown): boolean {
  return actionId === 'deployments.templates.instantiate'
    && isDeploymentPreviewActionOperationBypassV1(actionId, input);
}

/** The signer and Home derive the same body binding; the proof itself is never part of its digest. */
export function computeDeploymentTransitionRequestDigestV1(input: Omit<DeploymentTransitionInputV1, 'proof'>): string {
  return computeCanonicalDomainSeparatedDigest('happier-deployment-transition-v1', [createCanonicalJsonSigningInput(input)]);
}
