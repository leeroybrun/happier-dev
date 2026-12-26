import { ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1 } from '@happier-dev/protocol/account/encryptionMode';
import { AccountRecipientKeyUnavailableError, isResourceRecipientEnvelopeOwedV1, refreshOwnResourceKeyCopyV1, requireAccountSealCurrentnessProofV1, resolveResourceSealRecipientV1, sealAccountRecipientDataKey } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { AccountEncryptionCurrentnessUnavailableError, fetchAccountSealEncryptionCurrentness } from '@/api/client/accountEncryptionCurrentness';
import { configuration } from '@/configuration';
import { resolveCliAccountScopedPredecessorMaterial } from '@/auth/accountScopedCryptoMaterial';
import { createRecoverySelectedResealHistoryReader } from '@happier-dev/protocol/auth/recoveryHistoryV1';
import { readCliAccountPredecessorHistory } from '@/api/client/accountKvJsonTransport';
import { resolveServerProfileHomeIdentityId } from '@/server/serverProfiles';
import type { ReviewArtifactTransportV1, ReviewMetadataWriteV1, ReviewWorkflowLinkV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import axios from '@/api/client/credentialAxios';
import type { ReviewRunKeyV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { isReviewArtifactHeaderV1, REVIEW_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { prepareCrewArtifactUpdateV1 } from '@happier-dev/protocol/sessions/crews/crewArtifactV1';
import type { ArtifactTemplateAcceptedVersionInputV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { sameArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { artifactAccessUrl as accessUrl, requireArtifactAccessResponse as requireAccessResponse,
  reportArtifactTemplateAcceptedVersion } from './artifactAccessHttp';
import type { ArtifactIdScopeV1 } from '@happier-dev/protocol';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { INBOX_NOTICE_DISMISS_ACTION_ID_V1 } from '@happier-dev/protocol/actions/appShellActionIdsV1';
import type { executeCanvasEditDecisionV1 } from '@happier-dev/protocol/actions/executor/canvasEditDecision';
import { CANVAS_EDIT_PROPOSAL_HTTP_PATHS_V1, type CanvasEditDecisionInputV1,
  type PrepareCanvasEditCandidateV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import type { ArtifactOwnerV1 } from '@happier-dev/protocol/artifacts/artifactOwnerV1';
import { hasResourceAccessLevelV1, type ResourceTeamShareScopeV1 } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { timeWebLatencyPhase } from '@/daemon/externalActions/webLatencyTrace';
import { z } from 'zod/mini';
import { ARTIFACT_UPLOAD_CONTENT_TYPE_V1, ARTIFACT_UPLOAD_PATH_V1, encodeArtifactUploadFrameV1 } from '@happier-dev/transfers';
import { createHash, randomUUID } from 'node:crypto';
import { deriveAccountPrivateArtifactCreateIdentityV1, derivePrivateArtifactSourceIdV1 } from '@happier-dev/protocol/artifacts/idScope';
import { isDeepStrictEqual } from 'node:util';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import { resolveAccountContentSecretKey } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { computeCanonicalDomainSeparatedDigest, computeCanonicalDomainSeparatedKeyedDigest } from '@happier-dev/protocol/crypto/canonicalDigest';
import { resolveInboxItemAttentionV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowPolicyV1';
import { type UsageNoticeArtifactHeaderV1,
  ACCOUNT_NOTICE_ARTIFACT_KIND_V1, AccountNoticeArtifactBodyV1Schema, AccountNoticeArtifactHeaderV1Schema,
  readAccountNoticeArtifactV1, readAccountNoticeArtifactHeaderV1, readUsageNoticeArtifactV1, readUsageNoticeArtifactHeaderV1,
  healthAlertIdentityTupleV1, ServiceHealthNoticeNotificationV1Schema,
  type ServiceHealthNoticeNotificationV1, type AccountNoticeArtifactHeaderV1 } from '@happier-dev/protocol/activity/usageNoticeArtifactV1';

import { ARTIFACT_PLAIN_DATA_KEY_MARKER, decodePlainArtifactStoredContent, encodePlainArtifactStoredContent, isPlainArtifactDataKeyMarker } from '@happier-dev/protocol/storage/artifactStoredContent';
import { DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1, DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1, DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1, SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1,
  isHostedDeploymentArtifactKindV1 } from '@happier-dev/protocol/artifacts/deploymentArtifactKindsV1';
import { PrivateBinaryStorageUnavailableResponseV1Schema } from '@happier-dev/protocol/storage/binaryBlobV1';
import { artifactReadWithoutCurrentCensusV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { createResourceDataKey, hasResourceContentRoot, openResourceDataKey, withResourceContentRoot, readOwnAccountXWingPublicKey, requireOwnAccountSealRecipient,
  requireSavedContentAuthorship, sealOwnResourceDataKey, ResourceDataKeyUnavailableError, type ResourceDataKeyHistory } from '@/api/encryption/resourceDataKey';
import { TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1, TeamArtifactCreateRecipientsResponseV1Schema, ArtifactAccessErrorCodeV1Schema, canWriteArtifactRevisionProvenanceV1, ArtifactAccessGrantsListResponseV1Schema, type ArtifactAccessGrantsListInputV1, type ArtifactAccessGrantsListResponseV1, ArtifactAccessGrantMutationResponseV1Schema, ArtifactAccessRecipientCensusResponseV1Schema, ArtifactBinaryBodyPresenceV1Schema, ArtifactRecipientKeyEnvelopeCommitResponseV1Schema, ArtifactReadBatchInputV1Schema, ArtifactReadBatchResponseV1Schema, ArtifactReadHeadersBatchInputV1Schema, ArtifactReadHeadersBatchResponseV1Schema, ArtifactHttpReadV1Schema, ArtifactPlainRecipientReadRefusalV1Schema, ArtifactHttpLockedListItemV1Schema, ArtifactStoredSizeBytesV1Schema, type ArtifactLockedAvailabilityV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import {
  ARTIFACT_SHARED_FOLDER_ACTION_OPERATIONS_V1,
  ArtifactSharedFolderFailureV1Schema,
  ARTIFACT_SHARED_FOLDER_ACTION_INPUT_SCHEMAS_V1,
  bindArtifactSharedFolderActionV1,
  readGainedAccessV1,
} from '@happier-dev/protocol/artifacts/artifactSharedFolderV1';
import { SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1, type SharedArtifactFolderActionIdV1 } from '@happier-dev/protocol/prompts/library/artifactFolderActionIdsV1';
import { admitArtifactRecipientsV1, completeSharedFolderMutationV1, prepareChangedSharedFolderArtifactKeysV1, completeArtifactAccessMutationPreparationV1, runArtifactRecipientKeyPreparationV1, sealArtifactRecipientKeyEnvelopesV1,
  type OpenedArtifactForSealingV1 } from '@happier-dev/protocol/artifacts/artifactRecipientKeyPreparationV1';
import { openArtifactSealedHeaderV1, sealArtifactHeaderForV1, type ArtifactSealedForV1 } from '@happier-dev/protocol/artifacts/artifactSealedForV1';
import { admitItemRecipientsV1, emptyItemSharesV1, isItemSharedWithTeamV1, editItemShareV1, type ItemSharesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { admitFolderPressRecipientsV1, splitFolderAudienceV1, shareArtifactWithV1 } from '@happier-dev/protocol/actions/executor/artifactShares';
import { keepArtifactProjectSourceV1 } from '@happier-dev/protocol/artifacts/artifactProjectSourceV1';
import { editItemShares, readItemShareAdmissionsIfReadable, readItemShares } from '@/api/client/readShareRecord';
import type { ProjectSourceArtifactReadOptionsV1 } from '@happier-dev/protocol/projects/sources/projectSourceAttachmentAdmissionV1';
import type { ArtifactCallerAccessV1, ArtifactAccessGrantSetInputV1, ArtifactAccessGrantRemoveInputV1, ArtifactPublicLinkActionIdV1, ArtifactPublicLinkIssuedV1, ArtifactSavedByV1, ArtifactWorkspaceSourceV1, ArtifactRevisionProvenanceV1, ArtifactBodyV1, ArtifactBlobWriteV1, ArtifactListSelectionOptionsV1 } from '@happier-dev/protocol';
import { readWorkflowPublicShareCopyMutationFromArtifactUpdateV1 } from '@happier-dev/protocol/sharing/storedContentPublicShareV1';
import { ARTIFACT_APPROVAL_PROFILE_RULES_CHANGE_QUERY_V1, type ApprovalProfileRulesChangeV1, ArtifactJsonUpdateHttpInputV1Schema, bindReviewWorkflowLinkArtifactMutationV1,
  readReviewWorkflowLinkArtifactResultV1, type ArtifactJsonUpdateHttpInputV1 } from '@happier-dev/protocol/artifacts/artifactMutationHttpV1';
import { ScheduledMediaWorkerRecipientSchema } from '@happier-dev/protocol/artifacts/scheduledMediaKeyHandoff';
import { ArtifactHeaderMetadataV1Schema, ArtifactPublicAudienceV1ReadSchema, type ArtifactPublicAudienceV1, ArtifactQuotaExceededV1Schema,
  ArtifactRevisionHeadersResponseV1Schema, ArtifactStoredBodyRevisionV1Schema, ArtifactRevisionListResponseV1Schema, ArtifactRevisionTrimResultV1Schema, readArtifactRevisionTrimHttpFailureV1, createStorageInventoryQueryV1, parseStorageInventoryResultV1, readStorageInventoryHttpRefusalV1, storageInventoryAcceptV1,
  projectArtifactDocumentV1, type StorageInventoryInputV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { canShareArtifactWriteContentV1, prepareArtifactHeaderForRevisionV1, prepareArtifactHeaderForBodyV1 } from '@happier-dev/protocol/artifacts/artifactHeaderRestorationV1';
import { preserveSkillCreatorV1 } from '@happier-dev/protocol/prompts/library/skills/skillCreatorV1';
import { withArtifactExcerptV1 } from '@happier-dev/protocol/artifacts/artifactExcerptV1';
import { artifactKindRequiresSharedAudienceV1, artifactKindRequiresTextBodyV1, isAddressedArtifactReadAllowedV1, readArtifactSharedAudienceV1 } from '@happier-dev/protocol/artifacts/artifactSharingV1';
import { createArtifactPublicLinkActionsV1, readArtifactPublicLinkHttpFailureV1, readArtifactPublicLinksV1, type ArtifactPublicLinkRequestV1 } from '@happier-dev/protocol/actions/executor/artifactPublicLinkActions';
import { createReviewLinkMaterialRegistry, resolveReviewLinkMaterialWithFallback, type ReviewLinkMaterialResolverV1 } from '@happier-dev/protocol/actions/executor/reviewLinkMaterialStore';
import { createCliArtifactSignedInLinkJoinAction } from './artifactSignedInLinkJoin';
import { ArtifactBodyV1Schema, ArtifactBodyEnvelopeV1StoredSchema, ArtifactPrivateRevisionMetadataV1Schema, ArtifactPrivateRevisionMetadataV1StoredSchema, ArtifactBlobReferenceV1Schema, ArtifactBlobReadResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { openResourceBinaryContent, sealResourceBinaryContent } from '@/api/encryption/resourceBinaryContent';
import { isArtifactReadHeaderVersionAvailableV1 } from '@happier-dev/protocol/artifacts/artifactRevisionV1';
import { artifactHtmlBundleFromBodyV1, isArtifactHtmlHeaderV1 } from '@happier-dev/protocol/artifacts/artifactHtmlV1';
import { listArtifactHeadersV1, requireArtifactKindCoverageV1, requireArtifactSharedFolderListScopeV1, type ArtifactListPageOptionsV1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { REPORT_SNAPSHOT_ARTIFACT_KIND_V1 } from '@happier-dev/protocol/reports/reportSnapshotV1';
import { APPROVAL_PROFILE_ARTIFACT_KIND_V1, tryDeriveArtifactStoredKindV1, isWorkflowPublicationHeaderV1, ArtifactKindCoverageV1Schema, deriveArtifactKindWriteItemV1, resolveArtifactDataKeyPurposeV1,
  artifactDataKeyOpeningPurposesV1, isArtifactAuthoredByOwnKeyCopyV1, PLUGIN_UI_ARTIFACT_ARCHIVE_KIND_V1, type ArtifactDataKeyPurposeV1,
  isArtifactKindAlwaysStoredV1, writeArtifactKindBatchesV1, WORKFLOW_DEFINITION_ARTIFACT_KIND_V1, type ArtifactKindCoverageV1, type ArtifactKindWriteBatchInputV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { readServerEnabledBit } from '@happier-dev/protocol/features/serverEnabledBit';
import { fetchServerFeaturesSnapshot, type CliServerFeaturesSnapshot } from '@/features/serverFeaturesClient';
import { approvalArtifactBodyMatchesHeaderV1 } from '@happier-dev/protocol/approvals/approvalArtifactHeaderV1';
import { isApprovalArtifactKindV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { deriveDeploymentReceiptDataKeyV1, deriveWorkflowQuestionDataKeyV1 } from '@happier-dev/protocol/crypto/keyDerivation';
import { isWorkflowQuestionConfirmedV1, keepWorkflowQuestionRunV1, nameWorkflowQuestionRunV1, type WorkflowQuestionRunV1 } from '@happier-dev/protocol/workflows/workflowQuestionKeyV1';
import { readApprovalTranscriptVisualPublicationV1 } from '@happier-dev/protocol/sessions/board/transcriptReference';
import { artifactKindCarriesApprovalSessionHintV1, deriveApprovalArtifactQueryHintsV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { projectTargetActionApprovalInvocationV1, TargetActionApprovalRequestV1Schema } from '@happier-dev/protocol/approvals/targetActionApprovalRequestV1';
import { ApprovalRequestV2Schema } from '@happier-dev/protocol/approvals/approvalRequestV1';
import type { OpenedAskArtifactV1 } from '@happier-dev/protocol/approvals/carriedAskV1';
import { computeOpenedTargetActionAskBodyDigestV1 } from '@happier-dev/protocol/approvals/openedTargetActionAskV1';
import { computeActionInputApprovalDigestV1 } from '@happier-dev/protocol/actions/decisionAuthority';
import { SessionAccessGrantsListResponseV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';

import { appendStoredEncryptionMaterial, type Credentials, type StoredCredentials } from '@/persistence';
import type { AccountEncryptionModeReadOptions, ConnectedServiceAccountEncryptionMode } from '@/api/client/connectedServiceCredentialApi';
import { createConnectedServiceCredentialApi } from '@/api/client/connectedServiceCredentialApi';
import {
  decodeBase64,
  decryptWithDataKey,
  encodeBase64,
  encryptWithDataKey,
  getRandomBytes,
} from '@/api/encryption';
import { captureServerHttpBaseUrl, resolveServerHttpBaseUrl, runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { logger } from '@/ui/logger';
import { observeEventLoopOperation } from '@/utils/diagnostics/eventLoopFreezeWatch';
import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import type { HomeHubArtifactTransportV1 } from '@happier-dev/protocol/home';
import type { CoordinationMessageRefV1 } from '@happier-dev/protocol/discussions/messageRefs';
import { MemoryDecisionSourceErrorCodeV1Schema, type MemoryDecisionSourceErrorCodeV1 } from '@happier-dev/protocol/prompts/library/memoryActionsV1';
import { requesterAccountEncryptionMode, type RequesterAccountAuthorizationHeaders } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import { classifyServerEndpointError } from '@/api/client/classifyServerEndpointError';
import { createHttpStatusError, HttpStatusError, readHttpStatus } from '@/api/client/httpStatusError';
import { projectUnsignedHomeAuthorizationHttpFailure } from '@/api/client/homeAuthorizationHttpFailure';
import { createActionExecuteFailureError, projectActionFailureCauseV1, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectConfirmedActionHttpRefusal } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { createBackoff } from '@/utils/time';
import { PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 } from '@happier-dev/protocol/projects/projectSetupV1';
import { DOC_EDIT_PROPOSAL_HTTP_PATHS_V1, DocEditAcceptHostInputV1Schema, DocEditAcceptTransportInputV1Schema,
  DocEditDeclineTransportInputV1Schema, DocEditDecisionResultV1Schema,
  type DocEditAcceptHostInputV1, type DocEditDeclineInputV1, type DocEditDecisionResultV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';

/** Retain only the HTTP owner's typed diagnostic, never response content or credentials. */
function artifactReadHttpError(status: number, payload?: unknown, authorizationHeaders?: Readonly<Record<string, string>>) {
  const error = createHttpStatusError(status, 'artifact_read_unavailable', 'artifact_read_unavailable');
  const refusal: ActionExecuteFailure = authorizationHeaders && (status === 401 || status === 403)
    ? projectUnsignedHomeAuthorizationHttpFailure(status)
    : { ok: false, errorCode: 'artifact_read_unavailable', error: 'artifact_read_unavailable' };
  const failure = { ...refusal,
    failureCause: refusal.failureCause ?? projectActionFailureCauseV1(error, 'artifacts.read') };
  const cause = status === 503 ? projectConfirmedActionHttpRefusal(failure, status, payload) : failure;
  return Object.assign(createActionExecuteFailureError(cause), { name: error.name, response: error.response, status, cause });
}

export type AccountArtifactRevision = Readonly<{ headerVersion: number; bodyVersion: number }>;
export type ArtifactAssociatedStoredContent = Readonly<{ t: 'plain'; v: unknown } | { t: 'encrypted'; c: string }>;
/** Ephemeral acknowledged output, never a stored delivery queue or grant. */
export type AccountNoticeWriteReceipt = Readonly<{
  artifactId: string; revision?: AccountArtifactRevision; changed: false; opened?: false; pushWorthy?: false;
}> | Readonly<{
  artifactId: string; revision: AccountArtifactRevision; changed: true;
  /** Acknowledged new/recovered opening, never an evidence-only revision. */
  opened?: boolean;
  /** New opening or quiet-to-actionable transition, decided from committed notice facts. */
  pushWorthy?: boolean;
  healthOpening?: ServiceHealthNoticeNotificationV1;
}>;

/** Content projection only; the committed writer alone decides a new opening. */
export function projectServiceHealthNoticeNotification(input: Readonly<{
  accountId: string; artifactId: string; header: AccountNoticeArtifactHeaderV1;
}>): ServiceHealthNoticeNotificationV1 | null {
  const { header, accountId, artifactId } = input;
  const page = header.page;
  if (header.source.kind !== 'host' || header.source.topic !== 'service_health'
    || (header.type !== 'blocked' && header.type !== 'update') || !page || !('kind' in page)) return null;
  return ServiceHealthNoticeNotificationV1Schema.parse({ topic: 'service_health', type: header.type,
    ...(header.healthPhase ? { healthPhase: header.healthPhase } : {}),
    title: header.title, ...(header.body === undefined ? {} : { body: header.body }),
    data: { v: 1, topic: 'account_notice', accountId, artifactId, source: header.source, page,
      serverId: page.page === 'machine_service' ? page.machine.serverId : page.environment.serverId } });
}

function readArtifactStorageFailureCode(value: unknown) {
  return value === 'database_transaction_conflict_exhausted' || value === 'database_transaction_timeout'
    || value === 'database_connection_unavailable' ? value : null;
}

// Only repeat the update's HTTP basis read or its revision-fenced HTTP write.
const retryArtifactUpdateRequest = createBackoff({
  shouldRetry: error => {
    const { kind } = classifyServerEndpointError(error);
    return kind === 'server_error' || kind === 'network' || kind === 'timeout';
  },
  onError: (error, failuresCount) => {
    const { kind, statusCode } = classifyServerEndpointError(error);
    logger.infoFile('[Artifacts] Retrying update request', { failuresCount, kind, statusCode });
  },
});

export type ArtifactRequestAuthorizationHeaders = (request: Readonly<{ method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown }>) => Promise<RequesterAccountAuthorizationHeaders>;
/** A Team-owned Artifact names its Team in `owner` and has no owner Account. Its caller access is never `owner`. */
type ArtifactOwnerAccess = Readonly<{
  ownerAccountId?: string;
  owner?: ArtifactOwnerV1;
  access: ArtifactCallerAccessV1;
  canManageGrants?: boolean;
  canDelete?: boolean;
}>;
export type AccountArtifact = ArtifactOwnerAccess & Readonly<{
  ownerDisplayName?: string | null;
  sharedTeamIds?: readonly string[];
  shared?: boolean;
  publicAudience?: ArtifactPublicAudienceV1;
  artifactId: string;
  header: Readonly<Record<string, unknown>>;
  body: ArtifactBodyV1 | null;
  encryptionMode?: 'plain' | 'e2ee';
  authoredBy?: 'account';
  /** The one Account the Home saw write this content. */
  bodyWrittenBy?: string;
  /** This Account's own mode, read only where an unencrypted item could count as its own. */
  readerAccountMode?: ConnectedServiceAccountEncryptionMode;
  provenance?: ArtifactRevisionProvenanceV1;
  revision: AccountArtifactRevision;
  seq: number;
  createdAt: number;
  updatedAt: number;
}>;
export type AccountArtifactHeader = ArtifactOwnerAccess & Readonly<{
  ownerDisplayName?: string | null;
  sharedTeamIds?: readonly string[];
  publicAudience?: ArtifactPublicAudienceV1;
  availability?: ArtifactLockedAvailabilityV1;
  sharedWithTeamScope?: ResourceTeamShareScopeV1;
  artifactId: string; header: Readonly<Record<string, unknown>>; headerVersion: number;
  seq: number; createdAt: number; updatedAt: number;
  body?: ArtifactBodyV1 | null; bodyVersion?: number;
  hasBinaryBody?: true;
  storedSizeBytes?: number;
  provenance?: ArtifactRevisionProvenanceV1;
}>;
export function encodeAccountArtifactListCursor(item: Pick<AccountArtifactHeader, 'artifactId' | 'updatedAt'>): string {
  return Buffer.from(JSON.stringify({ updatedAt: item.updatedAt, id: item.artifactId }), 'utf8').toString('base64url');
}

type StoredArtifactHeader = ArtifactOwnerAccess & Readonly<{
  ownerDisplayName?: string | null;
  sharedTeamIds?: readonly string[];
  publicAudience: ArtifactPublicAudienceV1;
  encryptionMode: 'plain' | 'e2ee';
  id: string; header: string; headerVersion: number; bodyVersion?: number;
  kindHint?: string;
  dataEncryptionKey: string; seq: number; createdAt: number; updatedAt: number;
  provenance?: string | null; provenanceDataEncryptionKey?: string | null;
  bodyWrittenBy?: string;
}>;
type StoredArtifact = StoredArtifactHeader & Readonly<{ body: string; bodyVersion: number }>;

/** Encrypted content always carries its key; Plain content never has one. */
type Codec = Readonly<{ mode: 'plain'; dataKey: null } | { mode: 'e2ee'; dataKey: Uint8Array }> & Readonly<{
  dataEncryptionKey: string;
  recipientFingerprint?: string;
  /** What the Account's own copy of the key was sealed for. `readAuthoredBy` compares it with the opened header. */
  ownCopyPurpose?: ArtifactDataKeyPurposeV1 | 'artifact-provenance';
  /** Opened with replaced custody. An admitted editor can seal a revision with the existing data key, without distributing key copies. */
  historical?: true;
  encode(value: unknown): string; decode(value: string): unknown | null;
}>;

function readNonnegativeSafeInteger(value: unknown): number | null {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 0
    ? value
    : null;
}

function readAcknowledgedRevision(value: unknown): AccountArtifactRevision {
  const headerVersion = readNonnegativeSafeInteger(value && typeof value === 'object' ? Reflect.get(value, 'headerVersion') : undefined);
  const bodyVersion = readNonnegativeSafeInteger(value && typeof value === 'object' ? Reflect.get(value, 'bodyVersion') : undefined);
  if (headerVersion === null || bodyVersion === null) {
    throw Object.assign(new Error('artifact_content_unavailable'), { code: 'artifact_content_unavailable' });
  }
  return { headerVersion, bodyVersion };
}

function readWriteFailure(response: Readonly<{ status: number; data: unknown }>) {
  if (response.status === 503) {
    const storage = PrivateBinaryStorageUnavailableResponseV1Schema.safeParse(response.data);
    if (storage.success) return { ok: false, errorCode: storage.data.error, error: storage.data.error,
      details: { reason: storage.data.reason } } as const;
  }
  if ((response.status < 200 || response.status >= 300) && response.data && typeof response.data === 'object'
    && 'error' in response.data && response.data.error === 'artifact_account_mode_mismatch') {
    return { ok: false, errorCode: 'artifact_account_mode_mismatch', error: 'artifact_account_mode_mismatch' } as const;
  }
  if (response.status === 403 && response.data && typeof response.data === 'object'
    && 'error' in response.data && response.data.error === 'artifact_access_forbidden') {
    return { ok: false, errorCode: 'artifact_access_forbidden', error: 'artifact_access_forbidden' } as const;
  }
  if (response.status !== 413) return null;
  const parsed = ArtifactQuotaExceededV1Schema.safeParse(response.data);
  if (!parsed.success) return null;
  const { budget, limitBytes, usedBytes } = parsed.data;
  return projectConfirmedActionHttpRefusal({ ok: false, errorCode: 'quota_exceeded', error: 'quota_exceeded',
    details: { budget, limitBytes, usedBytes } } as const, response.status);
}

export const ARTIFACT_ENCRYPTION_MATERIAL_UNAVAILABLE = 'artifact_encryption_material_unavailable' as const;
export type ArtifactQueryHintBackfillResult = ArtifactKindCoverageV1
  | Readonly<{ status: 'unsupported' | 'retired' }>
  | Readonly<{ status: 'unavailable'; reason: 'read_unavailable' | 'write_unavailable' | 'write_refused' }>;
export type ArtifactQueryHintFeatures = () => CliServerFeaturesSnapshot | undefined | Promise<CliServerFeaturesSnapshot | undefined>;
/** The Account Artifact owner's typed, fail-closed refusal. It carries the Action failure
 * shape so the canonical Action normalizer keeps this code instead of `action_failed`. */
export class ArtifactEncryptionMaterialUnavailableError extends Error {
  readonly code = ARTIFACT_ENCRYPTION_MATERIAL_UNAVAILABLE;
  readonly ok = false;
  readonly errorCode = ARTIFACT_ENCRYPTION_MATERIAL_UNAVAILABLE;
  readonly error = ARTIFACT_ENCRYPTION_MATERIAL_UNAVAILABLE;
  constructor() { super('Artifact encryption material is unavailable'); this.name = 'ArtifactEncryptionMaterialUnavailableError'; }
}

type ContentEncryption = Pick<StoredCredentials, 'encryption' | 'accountXWingPublicKey'> & Readonly<{
  /** The admitted content owner may carry its typed unavailable cause without keys. */
  encryptionUnavailable?: ActionExecuteFailure;
}>;
function requireCredentials(credentials: ContentEncryption): Pick<Credentials, 'encryption'> {
  if (!credentials.encryption) {
    if (credentials.encryptionUnavailable) throw createActionExecuteFailureError(credentials.encryptionUnavailable);
    throw new ArtifactEncryptionMaterialUnavailableError();
  }
  return { encryption: credentials.encryption };
}

function usageNoticeOccurrence(params: Readonly<{ accountId: string; notice: UsageNoticeArtifactHeaderV1['notice'] }>): string {
  return JSON.stringify(params.notice.topic === 'resource_limit'
    ? ['happier:machine-vitals-notice-occurrence:v1', params.accountId, params.notice.machineId,
      params.notice.kind, 'volumeId' in params.notice ? params.notice.volumeId : null, params.notice.phase, params.notice.at]
    : ['happier:usage-notice-occurrence:v1', params.accountId,
      params.notice.serviceId, params.notice.profileId, params.notice.kind, params.notice.issueFingerprint]);
}

function accountNoticeOccurrence(accountId: string, notice: Pick<AccountNoticeArtifactHeaderV1, 'source' | 'notice'>): string {
  if (notice.source.kind === 'host' && notice.source.topic === 'service_health') {
    return JSON.stringify(['happier:service-health-notice:v1', accountId, healthAlertIdentityTupleV1(notice.source.subject)]);
  }
  if (notice.source.kind === 'host' && notice.notice) {
    return usageNoticeOccurrence({ accountId, notice: notice.notice });
  }
  return JSON.stringify(['happier:plugin-notice:v1', accountId, notice.source]);
}

/** Account-mode refusals stay typed through Action projection; .code remains for existing readers. */
function accountModeRefusal(code: 'artifact_account_mode_mismatch' | 'account_encryption_mode_unavailable') {
  return createActionExecuteFailureError({ ok: false, errorCode: code, error: code });
}

async function createCodec(params: Readonly<{
  credentials: ContentEncryption; mode: ConnectedServiceAccountEncryptionMode; purpose: ArtifactDataKeyPurposeV1 | 'artifact-provenance';
  sealAsOwner?: boolean;
  dataKey?: Uint8Array;
  readAccountRecipient: () => Promise<Awaited<ReturnType<typeof requireOwnAccountSealRecipient>>>;
}>): Promise<Codec> {
  if (params.mode === 'plain') {
    return { mode: 'plain', dataKey: null, dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
      encode: encodePlainArtifactStoredContent, decode: decodePlainArtifactStoredContent };
  }
  if (params.mode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
  // A request from another person's computer names its Account's public key only. That is enough to seal new content to it.
  const { encryption } = params.credentials.accountXWingPublicKey || params.dataKey ? params.credentials : requireCredentials(params.credentials);
  const accountRecipient = await params.readAccountRecipient();
  const useSelf = params.sealAsOwner && hasResourceContentRoot(encryption);
  const resource = await createResourceDataKey({ credentials: params.credentials, mode: 'e2ee', purpose: params.purpose,
    ...(useSelf ? { suite: 'self' } : { accountRecipient, ...(params.dataKey ? { dataKey: params.dataKey } : {}) }) });
  if (resource.mode !== 'e2ee') throw new ArtifactEncryptionMaterialUnavailableError();
  const key = resource.dataKey;
  return {
    mode: 'e2ee',
    dataKey: key,
    dataEncryptionKey: resource.dataEncryptionKey,
    recipientFingerprint: accountRecipient.recipient.bindingFingerprint,
    encode: (value) => encodeBase64(encryptWithDataKey(value, key), 'base64'),
    decode: (value) => decryptWithDataKey(decodeBase64(value), key),
  };
}

async function openCodec(credentialsInput: ContentEncryption, dataEncryptionKey: string, mode: ConnectedServiceAccountEncryptionMode,
  purposes: readonly (ArtifactDataKeyPurposeV1 | 'artifact-provenance')[] = ['artifact'], history?: ResourceDataKeyHistory): Promise<Codec> {
  if (mode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
  if ((mode === 'plain') !== isPlainArtifactDataKeyMarker(dataEncryptionKey)) {
    throw accountModeRefusal('artifact_account_mode_mismatch');
  }
  if (isPlainArtifactDataKeyMarker(dataEncryptionKey)) return {
    mode: 'plain', dataKey: null, dataEncryptionKey: ARTIFACT_PLAIN_DATA_KEY_MARKER,
    encode: encodePlainArtifactStoredContent, decode: decodePlainArtifactStoredContent,
  };
  requireCredentials(credentialsInput);
  // The current key opens nearly everything, so the recovery history is read only after every purpose failed with it.
  for (const attempt of history ? [undefined, history] : [undefined]) for (const purpose of purposes) {
    try {
      const resource = await openResourceDataKey({ credentials: credentialsInput, mode: 'e2ee', dataEncryptionKey, purpose, history: attempt });
      if (resource.mode !== 'e2ee') throw new ArtifactEncryptionMaterialUnavailableError();
      return { ...codecForArtifactDataKey(resource.dataKey, dataEncryptionKey),
        ...(resource.authoredBy ? { ownCopyPurpose: purpose } : {}),
        ...(resource.historical ? { historical: true } : {}) };
    } catch (error) {
      if (!(error instanceof ResourceDataKeyUnavailableError)) throw error;
    }
  }
  throw new ArtifactEncryptionMaterialUnavailableError();
}

/** The Account saved this item itself: its own copy of the key was sealed for the kind that the opened header names. */
const readAuthoredBy = (codec: Codec, header: Readonly<Record<string, unknown>>): 'account' | undefined =>
  isArtifactAuthoredByOwnKeyCopyV1(codec.ownCopyPurpose, header) ? 'account' : undefined;

function codecForArtifactDataKey(key: Uint8Array, dataEncryptionKey: string): Codec {
  return { mode: 'e2ee', dataKey: key, dataEncryptionKey,
    encode: (value) => encodeBase64(encryptWithDataKey(value, key), 'base64'),
    decode: (value) => decryptWithDataKey(decodeBase64(value), key) };
}

function decode(codec: Codec, value: string): unknown {
  try {
    const decoded = codec.decode(value);
    if (decoded === null) throw new ArtifactEncryptionMaterialUnavailableError();
    return decoded;
  } catch (error) {
    if (error instanceof ArtifactEncryptionMaterialUnavailableError) throw error;
    throw new ArtifactEncryptionMaterialUnavailableError();
  }
}

/** Opens an Artifact's own header. A sealed one that belongs to another item is refused as unreadable. */
function openHeader(codec: Codec, value: string, artifactId: string): NonNullable<ReturnType<typeof openArtifactSealedHeaderV1>> {
  const raw = decode(codec, value);
  const opened = codec.mode === 'e2ee' ? openArtifactSealedHeaderV1(raw, artifactId)
    : raw && typeof raw === 'object' && !Array.isArray(raw) ? { header: raw as Readonly<Record<string, unknown>>, sealedFor: null } : null;
  if (!opened) throw new ArtifactEncryptionMaterialUnavailableError();
  return opened;
}

/** What the item says about itself, opened with the keys that a delivery would seal. Null when it can't be opened or names another item. */
function openForSealing(codec: Codec, provenanceCodec: Codec | null, stored: Pick<StoredArtifactHeader, 'id' | 'header' | 'provenance'>): OpenedArtifactForSealingV1 | null {
  const open = <T>(read: () => T): T | null => {
    try { return read(); }
    catch (error) { if (error instanceof ArtifactEncryptionMaterialUnavailableError) return null; throw error; }
  };
  const opened = open(() => openHeader(codec, stored.header, stored.id));
  const { provenance } = stored;
  return opened && { ...opened, privateDetails: provenanceCodec && provenance ? open(() => decode(provenanceCodec, provenance)) : null };
}

/** `kept` is what the stored header said, so a save carries on whose item it is and which Team it was created for. */
function encodeHeader(codec: Codec, artifactId: string, header: Readonly<Record<string, unknown>>, kept?: Partial<ArtifactSealedForV1> | null): string {
  return codec.encode(codec.mode === 'e2ee' ? sealArtifactHeaderForV1(header, { ...kept, artifactId }) : header);
}

function decodeBody(codec: Codec, value: string): ArtifactBodyV1 | null {
  const decoded = decode(codec, value);
  const parsed = ArtifactBodyEnvelopeV1StoredSchema.safeParse(decoded);
  if (!parsed.success) throw new ArtifactEncryptionMaterialUnavailableError();
  return parsed.data.body;
}

export type ArtifactWriteContent = Readonly<{ body: ArtifactBodyV1; binary?: never } | {
  binary: Readonly<{ bytes: Uint8Array; mime: string }>; body?: never;
}>;

type UpdateInput = Readonly<{ artifactId: string; expectedRevision: AccountArtifactRevision; header: Readonly<Record<string, unknown>>; reviewMetadata?: ReviewMetadataWriteV1; savedBy?: ArtifactSavedByV1 | null; memoryDecisionSource?: CoordinationMessageRefV1; signal?: AbortSignal; beforeWrite?: () => void | Promise<void>; mutationAuthorizationHeaders?: ArtifactRequestAuthorizationHeaders; authorizationHeaders?: ArtifactRequestAuthorizationHeaders; prepareRecipients?: boolean;
  receiptEnvironmentOwner?: ArtifactOwnerV1;
  approvalProfileRulesChange?: ApprovalProfileRulesChangeV1;
  authorityCeiling?: 'account_automation'; crewMutation?: true }> & (ArtifactWriteContent | Readonly<{ body?: never; binary?: never }>);

type ArtifactUpdateNotFound = Readonly<{ ok: false; errorCode: 'not_found'; error: 'artifact_not_found' }>;
type UnsupportedMemoryDecisionSource = Readonly<{
  ok: false; errorCode: 'memory_decision_source_unsupported'; error: 'memory_decision_source_unsupported';
}>;

type AccountArtifactPreparedJsonUpdate =
  | Readonly<{
    ok: true;
    artifactId: string;
    mutation: ArtifactJsonUpdateHttpInputV1;
    assertCurrent: () => Promise<void>;
    afterCommit: () => Promise<void>;
  }>
  | ArtifactUpdateNotFound
  | UnsupportedMemoryDecisionSource
  | Extract<ReturnType<typeof prepareCrewArtifactUpdateV1>, { ok: false }>
  | Readonly<{ ok: false; errorCode: 'unsupported_artifact_update'; error: 'unsupported_artifact_update' }>;

type ArtifactStorageFailureCode = NonNullable<ReturnType<typeof readArtifactStorageFailureCode>>;
type AccountArtifactUpdateFailure =
  | NonNullable<ReturnType<typeof readWriteFailure>>
  | ArtifactUpdateNotFound
  | Extract<ReturnType<typeof prepareCrewArtifactUpdateV1>, { ok: false }>
  | Readonly<{ ok: false; errorCode: 'update_failed'; error: 'artifact_update_failed' }>
  | Readonly<{ ok: false; errorCode: ArtifactStorageFailureCode; error: ArtifactStorageFailureCode }>
  | Readonly<{ ok: false; errorCode: MemoryDecisionSourceErrorCodeV1; error: MemoryDecisionSourceErrorCodeV1 }>
  | Readonly<{
    ok: false;
    errorCode: 'version_mismatch';
    error: 'artifact_version_mismatch';
    details: Readonly<{
      operation: 'artifact.update';
      artifactId: string;
      expectedRevision: AccountArtifactRevision;
      actualRevision: Readonly<{ headerVersion: number | null; bodyVersion: number | null }>;
    }>;
    writeCommitted?: false;
  }>;

type AccountArtifactUpdateResult =
  | Readonly<{ ok: true; revision: AccountArtifactRevision }>
  | AccountArtifactUpdateFailure;

type AccountArtifactCreateResult = {
  artifactId: string;
  revision: AccountArtifactRevision;
  acknowledged?: AccountArtifact;
  acknowledgedUpdate?: (input: UpdateInput) => Promise<AccountArtifactUpdateResult>;
};

/** A successful CAS returns another handle over the newly admitted revision. */
export type AccountArtifactUpdateHandle = Readonly<{
  artifact: AccountArtifact;
  storageMode: Codec['mode'];
  prepareJsonUpdate: (content: Pick<AccountArtifact, 'header'> & Readonly<{ body: ArtifactBodyV1; beforeWrite?: () => void | Promise<void> }>) => Promise<AccountArtifactPreparedJsonUpdate>;
  sealArtifactJsonBody: (body: string) => string;
  openAssociatedContent: (input: Readonly<{ artifactId: string; expectedRevision: AccountArtifactRevision; content: ArtifactAssociatedStoredContent }>) => unknown;
  sealAssociatedContent: (input: Readonly<{ artifactId: string; expectedRevision: AccountArtifactRevision; value: unknown }>) => ArtifactAssociatedStoredContent;
  associatedContentCommitment: (domain: string, components: readonly string[]) => string;
  update: (content: Omit<UpdateInput, keyof ArtifactWriteContent | 'artifactId' | 'expectedRevision'> & ArtifactWriteContent) => Promise<
    | Readonly<{ ok: true; revision: AccountArtifactRevision; next: AccountArtifactUpdateHandle }>
    | AccountArtifactUpdateFailure
  >;
}>;

async function prepareWriteContent(codec: Codec, input: ArtifactWriteContent): Promise<Readonly<{
  body: ArtifactBodyV1; blob?: ArtifactBlobWriteV1;
}>> {
  if (!input.binary) {
    const body = ArtifactBodyV1Schema.parse(input.body);
    return { body, ...(typeof body === 'string' ? {} : { blob: { blobId: body.blobId } }) };
  }
  const { bytes, mime } = input.binary;
  const body = ArtifactBlobReferenceV1Schema.parse({ blobId: randomUUID(), mime, sizeBytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex') });
  const content = await sealResourceBinaryContent(codec, bytes);
  return { body, blob: { blobId: body.blobId, content } };
}

function unavailableBinary(): Error {
  return Object.assign(new Error('artifact_content_unavailable'), { code: 'artifact_content_unavailable' });
}

function requireBodyForArtifactKind(header: Readonly<Record<string, unknown>>, body: ArtifactBodyV1 | null): void {
  if (artifactKindRequiresTextBodyV1(header.kind) && typeof body !== 'string') throw unavailableBinary();
}

function parseStoredArtifactHeader(raw: unknown): StoredArtifactHeader | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || typeof value.header !== 'string' || typeof value.dataEncryptionKey !== 'string') return null;
  const headerVersion = readNonnegativeSafeInteger(value.headerVersion);
  const bodyVersion = readNonnegativeSafeInteger(value.bodyVersion);
  const seq = readNonnegativeSafeInteger(value.seq);
  const createdAt = readNonnegativeSafeInteger(value.createdAt);
  const updatedAt = readNonnegativeSafeInteger(value.updatedAt);
  if (headerVersion === null || (value.bodyVersion !== undefined && bodyVersion === null)
    || seq === null || createdAt === null || updatedAt === null) return null;
  if ((value.provenance != null && typeof value.provenance !== 'string')
    || (value.provenanceDataEncryptionKey != null && typeof value.provenanceDataEncryptionKey !== 'string')) {
    throw new ArtifactEncryptionMaterialUnavailableError();
  }
  return { id: value.id, header: value.header, headerVersion,
    ...(typeof value.kindHint === 'string' ? { kindHint: value.kindHint } : {}),
    ...(value.ownerDisplayName === undefined ? {} : { ownerDisplayName: ArtifactHttpReadV1Schema.shape.ownerDisplayName.parse(value.ownerDisplayName) }),
    ...(value.sharedTeamIds === undefined ? {} : { sharedTeamIds: ArtifactHttpReadV1Schema.shape.sharedTeamIds.parse(value.sharedTeamIds) }),
    publicAudience: ArtifactPublicAudienceV1ReadSchema.parse(value.publicAudience),
    ...(bodyVersion === null ? {} : { bodyVersion }), dataEncryptionKey: value.dataEncryptionKey, seq, createdAt, updatedAt,
    ...(typeof value.provenance === 'string' ? { provenance: value.provenance } : {}),
    ...(typeof value.provenanceDataEncryptionKey === 'string' ? { provenanceDataEncryptionKey: value.provenanceDataEncryptionKey } : {}),
    ...(typeof value.bodyWrittenBy === 'string' ? { bodyWrittenBy: value.bodyWrittenBy } : {}),
    ...readStoredAccess(value) };
}

function parseStoredArtifact(raw: unknown): StoredArtifact | null {
  if (!raw || typeof raw !== 'object') return null;
  const body: unknown = Reflect.get(raw, 'body');
  if (typeof body !== 'string' || readNonnegativeSafeInteger(Reflect.get(raw, 'bodyVersion')) === null) return null;
  const header = parseStoredArtifactHeader(raw);
  return header && header.bodyVersion !== undefined
    ? { ...header, body, bodyVersion: header.bodyVersion } : null;
}

const artifactOwnerAccessSchema = z.pick(ArtifactHttpReadV1Schema, { ownerAccountId: true, owner: true, access: true, canManageGrants: true, canDelete: true });

function readOwnerAccess(value: Readonly<Record<string, unknown>>): ArtifactOwnerAccess {
  const parsed = artifactOwnerAccessSchema.safeParse({ ownerAccountId: value.ownerAccountId, owner: value.owner, access: value.access,
    canManageGrants: value.canManageGrants, canDelete: value.canDelete });
  if (!parsed.success) throw new ArtifactEncryptionMaterialUnavailableError();
  const { owner, ownerAccountId } = parsed.data;
  // Released Homes send the owner Account alone. A second owner fact must agree with it, never replace it.
  if (owner?.kind === 'team' ? ownerAccountId !== undefined
    : ownerAccountId === undefined || owner !== undefined && owner.accountId !== ownerAccountId) throw new ArtifactEncryptionMaterialUnavailableError();
  return projectOwnerAccess(parsed.data);
}

function projectOwnerAccess(row: ArtifactOwnerAccess): ArtifactOwnerAccess {
  return { ...(row.ownerAccountId === undefined ? {} : { ownerAccountId: row.ownerAccountId }), ...(row.owner === undefined ? {} : { owner: row.owner }),
    access: row.access, ...(row.canManageGrants === undefined ? {} : { canManageGrants: row.canManageGrants }),
    ...(row.canDelete === undefined ? {} : { canDelete: row.canDelete }) };
}

function readStoredAccess(value: Record<string, unknown>): ArtifactOwnerAccess & Pick<StoredArtifact, 'encryptionMode'> {
  const encryptionMode = ArtifactHttpReadV1Schema.shape.encryptionMode.safeParse(value.encryptionMode);
  if (!encryptionMode.success) throw new ArtifactEncryptionMaterialUnavailableError();
  return { ...readOwnerAccess(value), encryptionMode: encryptionMode.data };
}

/** Every wire fact one list row needs, checked together before any of its content opens. */
function admitListRow(value: Record<string, unknown>) {
  if ('availability' in value) {
    const row = ArtifactHttpLockedListItemV1Schema.parse(value);
    return { locked: true, row, ownerAccess: readOwnerAccess(row) } as const;
  }
  if ((value.provenance != null && typeof value.provenance !== 'string')
    || (value.provenanceDataEncryptionKey != null && typeof value.provenanceDataEncryptionKey !== 'string')) {
    throw new ArtifactEncryptionMaterialUnavailableError();
  }
  const storedSizeBytes = ArtifactStoredSizeBytesV1Schema.parse(value.storedSizeBytes);
  const hasBinaryBody = ArtifactBinaryBodyPresenceV1Schema.parse(value.hasBinaryBody);
  return { locked: false, access: readStoredAccess(value), facts: {
    ...(storedSizeBytes === undefined ? {} : { storedSizeBytes }),
    ...(hasBinaryBody ? { hasBinaryBody } : {}),
    ...(value.ownerDisplayName === undefined ? {} : { ownerDisplayName: ArtifactHttpReadV1Schema.shape.ownerDisplayName.parse(value.ownerDisplayName) }),
    ...(value.sharedTeamIds === undefined ? {} : { sharedTeamIds: ArtifactHttpReadV1Schema.shape.sharedTeamIds.parse(value.sharedTeamIds) }),
    ...(value.sharedWithTeamScope === undefined ? {} : { sharedWithTeamScope: ArtifactHttpReadV1Schema.shape.sharedWithTeamScope.parse(value.sharedWithTeamScope) }),
    publicAudience: ArtifactPublicAudienceV1ReadSchema.parse(value.publicAudience),
  } } as const;
}

type RetainedNoticeScanResult = Readonly<{
  artifactIdsByOccurrence: ReadonlyMap<string, string>;
  sawUnreadable: boolean;
}>;
type RetainedNoticeScan = {
  /** The credential and Account mode this scan read with. */
  key: string;
  promise: Promise<RetainedNoticeScanResult>;
  abort: AbortController;
  waiters: number;
};
// A notice sits at the id of the Account mode that wrote it, so only a mode change
// leaves one the direct read misses. One complete list per Home and Account names
// those until the mode or the credential changes.
const retainedNoticeScans = new Map<string, RetainedNoticeScan>();

function retainedNoticeScanKey(input: Readonly<{
  baseUrl: string;
  accountId: string;
  token: string;
  encryption: StoredCredentials['encryption'];
  mode: ConnectedServiceAccountEncryptionMode;
  indexed: boolean;
}>): string {
  const hash = createHash('sha256')
    .update(input.baseUrl).update('\0')
    .update(input.accountId).update('\0')
    .update(input.mode).update('\0')
    .update(input.indexed ? 'indexed' : 'full').update('\0')
    .update(input.token).update('\0');
  appendStoredEncryptionMaterial(hash, input.encryption);
  return hash.digest('hex');
}

function raceRetainedNoticeWaiter<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value); },
      error => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

/** Home validates and authorizes these by stored kind, and an encrypted write without one clears it. */
const homeReadKinds: ReadonlySet<unknown> = new Set([APPROVAL_PROFILE_ARTIFACT_KIND_V1, REVIEW_ARTIFACT_KIND_V1,
  SOURCE_TELEMETRY_COLLECTOR_PINS_ARTIFACT_KIND_V1, REPORT_SNAPSHOT_ARTIFACT_KIND_V1, DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1]);

/** The computer's own Account keys, and the Environment whose deployment records they may keep for somebody else. */
type DeploymentReceiptCustody = Readonly<{ accountId: string; encryption: NonNullable<StoredCredentials['encryption']>; environmentId: string }>;

export function createAccountArtifactStore(params: Readonly<{
  /** One admitted Review's or carried Ask's data key, already wrapped by its requester. Never an Account key. */
  reviewKey?: Readonly<{ dataKey: Uint8Array; dataEncryptionKey: string; artifactId?: string;
    /** A carried Ask opens only at the revision and ciphertext its requester's App showed, then at this store's own writes. */
    expected?: Readonly<{ artifactId: string; headerVersion: number; bodyVersion: number; bodySha256: string }> }>;
  /** A guest's Run on this computer keeps its questions with the key their device gave it for them, base64. */
  workflowQuestions?: Readonly<{ key: string; run: WorkflowQuestionRunV1 }>;
  /** A deployment that another person starts on this computer keeps its record with a key only this computer's Account can derive again. */
  deploymentReceipts?: DeploymentReceiptCustody;
  getAccountEncryptionMode: (options?: AccountEncryptionModeReadOptions) => Promise<ConnectedServiceAccountEncryptionMode>;
  readOnlyAccountEncryptionMode?: (signal?: AbortSignal) => Promise<ConnectedServiceAccountEncryptionMode>;
  savedBy?: ArtifactSavedByV1;
  resolveServerFeaturesSnapshot?: ArtifactQueryHintFeatures;
  serverIdentityId?: string;
}> & (Readonly<{ credentials: StoredCredentials; accountContent?: never }>
  | Readonly<{ credentials?: never; accountContent: ContentEncryption & Readonly<{ accountId: string }> }>)) {
  // An admitted signed-request owner may supply content-only custody. It cannot
  // manufacture or fall back to an Account/daemon Authorization credential.
  const contentCredentials: ContentEncryption = params.accountContent ?? params.credentials;
  const contentAccountId = params.accountContent?.accountId ?? readAccountIdFromToken(params.credentials!.token);
  /** This Account's own copies are sealed to the key this computer derives. */
  const sealActor = contentAccountId ? { accountId: contentAccountId, readXWingPublicKey: () => readOwnAccountXWingPublicKey(contentCredentials) } : null;
  /**
   * One operation's lease on the Home's signed recovery history, fetched at most once and only when a record needs it.
   * A store over a requester's projected content has no sign-in to borrow with.
   */
  const withPredecessorHistory = async <T>(
    options: Readonly<{ signal?: AbortSignal; authorizationHeaders?: ArtifactRequestAuthorizationHeaders }> | undefined,
    use: (history: ResourceDataKeyHistory) => Promise<T>,
  ): Promise<T> => {
    const { credentials } = params;
    const history = createRecoverySelectedResealHistoryReader(credentials && (async () => {
      const authorizationHeaders = await options?.authorizationHeaders?.({ method: 'GET', path: '/v1/account/encryption/currentness' });
      return readCliAccountPredecessorHistory({ credentials, ...(authorizationHeaders ? { authorizationHeaders } : {}),
        ...(options?.signal ? { signal: options.signal } : {}) });
    }));
    try { return await use(history); }
    finally { history.dispose(); }
  };
  /**
   * Private source ids are keyed by the Account's original content key, so they stay the same across a
   * recovery-key replacement. Without a local original, this store's own sign-in borrows the Home's signed
   * recovery history once for the whole operation; otherwise the id is refused rather than changed.
   */
  const withSourceIdKey = async <T>(mode: 'plain' | 'e2ee', derive: (key: Uint8Array | null) => T,
    options?: Readonly<{ signal?: AbortSignal; authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>): Promise<T> => {
    if (mode === 'plain') return derive(null);
    const local = resolveCliAccountScopedPredecessorMaterial(requireCredentials(contentCredentials));
    if (local) return derive(resolveAccountContentSecretKey(local));
    return withPredecessorHistory(options, async lease => {
      const history = await lease.read();
      if (!history) throw new ArtifactEncryptionMaterialUnavailableError();
      return derive(history.legacyContentKey);
    });
  };
  // A saved profile holds the Home id only once the Home published its connection descriptor, so the Home
  // names itself to this Account's own credential, as for the Account's other sealed records;
  // requireOwnAccountSealRecipient still verifies the recipient signed with the Account's own key.
  const authenticatedHomeIds = new Map<string, string>();
  const resolveHomeId = async (signal?: AbortSignal) => {
    if (params.serverIdentityId !== undefined) return params.serverIdentityId;
    if (!params.credentials) return resolveServerProfileHomeIdentityId(configuration.activeServerId);
    // A store can serve different invocation URLs. Use the held Session sign-in for this Home only.
    const serverUrl = resolveServerHttpBaseUrl().replace(/\/+$/, '');
    const known = authenticatedHomeIds.get(serverUrl);
    if (known) return known;
    const { readAuthenticatedHomeServerIdentityId } = await import('@/features/authenticatedHomeServerIdentity');
    const homeId = await readAuthenticatedHomeServerIdentityId({ serverUrl, token: params.credentials.token, signal });
    if (homeId) authenticatedHomeIds.set(serverUrl, homeId);
    return homeId;
  };
  const readOwnerSealRecipient = async (signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    const homeId = await resolveHomeId(signal);
    if (!homeId || !contentAccountId) throw new AccountRecipientKeyUnavailableError('encryption_inconsistent');
    const serverBaseUrl = resolveServerHttpBaseUrl().replace(/\/+$/, '');
    const url = `${serverBaseUrl}${ACCOUNT_ENCRYPTION_SEAL_CURRENTNESS_PATH_V1}`;
    const config = await authorizedArtifactRequestConfig(url, 'GET', signal, authorizationHeaders);
    let currentness;
    try {
      currentness = await fetchAccountSealEncryptionCurrentness({
        authorizationHeaders: config.headers,
        serverBaseUrl,
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof AccountEncryptionCurrentnessUnavailableError && error.recipientEnvelopeReadiness?.status === 'unavailable') {
        throw new AccountRecipientKeyUnavailableError(error.recipientEnvelopeReadiness.reason);
      }
      throw error;
    }
    signal?.throwIfAborted();
    const signedXWingRecipient = requireAccountSealCurrentnessProofV1(currentness);
    if (params.deploymentReceipts) {
      // Another person's Account: its key is the one its signed proof names for this Home, as for a share.
      const recipient = await resolveResourceSealRecipientV1({ signedXWingRecipient, recipientEd25519Pk: signedXWingRecipient.binding.ed25519Pk,
        homeId, accountId: contentAccountId, actor: null });
      if (!recipient) throw new AccountRecipientKeyUnavailableError('encryption_inconsistent');
      return { kind: 'other' as const, recipient };
    }
    const recipient = await requireOwnAccountSealRecipient({ credentials: contentCredentials,
      signedXWingRecipient, homeId, accountId: contentAccountId });
    signal?.throwIfAborted();
    return recipient;
  };
  const supportsQueryHints = async () => {
    try {
      const snapshot = await params.resolveServerFeaturesSnapshot?.();
      return snapshot?.status === 'ready' && readServerEnabledBit(snapshot.features, 'artifacts.queryHints') === true;
    } catch { return false; }
  };
  // Other kinds are optional index hints. A save keeps a classification that the Home already serves and that stays the same.
  const writeKind = async (header: Readonly<Record<string, unknown>>, storedKindHint?: string) =>
    ((storedKindHint !== undefined && header.kind === storedKindHint)
      || homeReadKinds.has(header.kind) || isArtifactKindAlwaysStoredV1(header.kind) || resolveArtifactDataKeyPurposeV1(header.kind) === 'account-notice'
      || isWorkflowPublicationHeaderV1(header) || await supportsQueryHints())
    ? tryDeriveArtifactStoredKindV1(header) : undefined;
  // Account-mode conversion retains Artifact ids. A miss at the mode-private
  // digest therefore consults the incumbent private list, not a second index.
  async function scanRetainedNotices(accountId: string, indexed: boolean, scanSignal?: AbortSignal): Promise<RetainedNoticeScanResult> {
    return observeEventLoopOperation('retained_notice_scan', async () => {
      const artifactIdsByOccurrence = new Map<string, string>();
      let cursor: string | undefined;
      let sawUnreadable = false;
      do {
        const page = indexed
          ? await listInternal({ limit: 500, kinds: ['account_notice.v1', 'usage_notice.v1'], ownerAccountId: accountId, cursor, signal: scanSignal },
            undefined, undefined, { includeProvenance: false })
          : await listHeaderPage({ limit: 500, cursor, signal: scanSignal }, undefined, undefined, { includeProvenance: false });
        sawUnreadable ||= page.coverage !== 'complete';
        for (const item of page.items) {
          if (item.ownerAccountId !== accountId || item.access !== 'owner' || item.publicAudience === 'retained') continue;
          const notice = readAccountNoticeArtifactHeaderV1(item.header);
          const legacy = notice ? null : readUsageNoticeArtifactHeaderV1(item.header);
          const identity = notice ? accountNoticeOccurrence(accountId, notice)
            : legacy ? usageNoticeOccurrence({ accountId, notice: legacy.notice }) : null;
          if (identity && !artifactIdsByOccurrence.has(identity)) artifactIdsByOccurrence.set(identity, item.artifactId);
        }
        cursor = page.nextCursor;
      } while (cursor);
      return { artifactIdsByOccurrence, sawUnreadable };
    });
  }
  async function findRetainedNotice(accountId: string, occurrence: string, mode: ConnectedServiceAccountEncryptionMode, signal?: AbortSignal): Promise<AccountArtifact | null> {
    signal?.throwIfAborted();
    const indexed = await supportsQueryHints();
    signal?.throwIfAborted();
    let scan: RetainedNoticeScanResult;
    if (!params.credentials) {
      scan = await scanRetainedNotices(accountId, indexed, signal);
    } else {
      const key = retainedNoticeScanKey({
        baseUrl: resolveServerHttpBaseUrl(),
        accountId,
        token: params.credentials.token,
        encryption: contentCredentials.encryption,
        mode,
        indexed,
      });
      const owner = JSON.stringify([resolveServerHttpBaseUrl(), accountId]);
      let entry = retainedNoticeScans.get(owner);
      if (entry?.key !== key) {
        const abort = new AbortController();
        const created: RetainedNoticeScan = {
          key,
          abort,
          waiters: 0,
          promise: null as unknown as Promise<RetainedNoticeScanResult>,
        };
        // A failed or partly unreadable list proves nothing for the next notice.
        const forget = () => { if (retainedNoticeScans.get(owner) === created) retainedNoticeScans.delete(owner); };
        created.promise = scanRetainedNotices(accountId, indexed, abort.signal);
        created.promise.then(result => { if (result.sawUnreadable) forget(); }, forget);
        retainedNoticeScans.set(owner, created);
        entry = created;
      }
      entry.waiters += 1;
      try {
        scan = await raceRetainedNoticeWaiter(entry.promise, signal);
      } finally {
        entry.waiters -= 1;
        if (entry.waiters === 0 && !entry.abort.signal.aborted && signal?.aborted) {
          entry.abort.abort(signal.reason);
        }
      }
    }
    signal?.throwIfAborted();
    const matchedId = scan.artifactIdsByOccurrence.get(occurrence);
    if (matchedId) {
      const current = await store.read(matchedId, { signal });
      if (!current) return null; // Deleted since the list was read.
      if (current.ownerAccountId !== accountId || current.access !== 'owner' || current.shared
        || current.publicAudience !== 'none'
        || !(readAccountNoticeArtifactV1(current) || readUsageNoticeArtifactV1(current))) {
        throw Object.assign(new Error('notice_owner_mismatch'), { code: 'notice_owner_mismatch' });
      }
      return current;
    }
    // An unresolved private header on any page cannot prove this occurrence absent.
    if (scan.sawUnreadable) throw unavailableBinary();
    return null;
  }
  // Axios chooses the media type from actual request data. Bodyless GET/DELETE
  // requests must not advertise JSON; binary uploads set their own media type.
  const headers = () => {
    if (!params.credentials) throw Object.assign(new Error('artifact_authorization_required'), { code: 'artifact_authorization_required' });
    return { Authorization: `Bearer ${params.credentials.token}` };
  };
  const fetchStoredResponse = async (artifactId: string, signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
    projectSourceId?: string): Promise<Readonly<{ data: unknown }> | null> => {
    signal?.throwIfAborted();
    const path = `/v1/artifacts/${encodeURIComponent(artifactId)}`
      + (projectSourceId ? `?projectSourceId=${encodeURIComponent(projectSourceId)}` : '');
    const config = { headers: authorizationHeaders ? await authorizationHeaders({ method: 'GET', path }) : headers(),
      ...(signal ? { signal } : {}), validateStatus: () => true };
    const response = await axios.get<unknown>(`${resolveServerHttpBaseUrl()}${path}`, config);
    signal?.throwIfAborted();
    if (response.status === 404) return null;
    if (response.status === 409) {
      const refusal = ArtifactPlainRecipientReadRefusalV1Schema.safeParse(response.data);
      if (refusal.success) {
        const { error, reason } = refusal.data;
        throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: error, error, details: { reason } }), { status: response.status });
      }
      if (response.data && typeof response.data === 'object' && Reflect.get(response.data, 'error') === PROJECT_SETUP_REVIEW_UNAVAILABLE_V1) {
        const code = PROJECT_SETUP_REVIEW_UNAVAILABLE_V1;
        throw Object.assign(createActionExecuteFailureError({ ok: false, errorCode: code, error: code }), { status: response.status });
      }
    }
    if (response.data && typeof response.data === 'object' && Reflect.get(response.data, 'error') === 'artifact_content_unavailable') {
      throw new ArtifactEncryptionMaterialUnavailableError();
    }
    if (response.status < 200 || response.status >= 300) throw artifactReadHttpError(response.status, response.data,
      authorizationHeaders ? config.headers : undefined);
    if (!response.data || typeof response.data !== 'object' || Reflect.get(response.data, 'id') !== artifactId) {
      throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    }
    return { data: response.data };
  };
  const fetchStored = async (artifactId: string, signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
    projectSourceId?: string): Promise<StoredArtifact | null> => {
    const response = await fetchStoredResponse(artifactId, signal, authorizationHeaders, projectSourceId);
    if (!response) return null;
    const stored = parseStoredArtifact(response.data);
    if (!stored) throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    return stored;
  };
  const accessConfig = (signal?: AbortSignal) => ({ headers: headers(),
    ...(signal ? { signal } : {}), validateStatus: () => true });
  const authorizedArtifactRequestConfig = async (url: string,
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', signal?: AbortSignal,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders, body?: unknown, authorizationPath?: string) => {
    const target = new URL(url);
    return { headers: authorizationHeaders ? await authorizationHeaders({ method,
      path: authorizationPath ?? `${target.pathname}${target.search}`, ...(body === undefined ? {} : { body }) }) : headers(),
      ...(signal ? { signal } : {}), validateStatus: () => true };
  };
  const authorizedAccessConfig = (artifactId: string, leaf: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders, body?: unknown) =>
    authorizedArtifactRequestConfig(accessUrl(artifactId, leaf), method, signal, authorizationHeaders, body);
  const artifactContentUrl = (artifactId: string, leaf: string) =>
    `${resolveServerHttpBaseUrl()}/v1/artifacts/${encodeURIComponent(artifactId)}/${leaf}`;
  const readAccessGrants = async (input: ArtifactAccessGrantsListInputV1, signal?: AbortSignal,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders): Promise<ArtifactAccessGrantsListResponseV1> => {
    const url = new URL(accessUrl(input.artifactId, 'grants'));
    if (input.requestedAudience !== undefined) {
      url.searchParams.set('requestedAudience', JSON.stringify(input.requestedAudience));
    }
    return ArtifactAccessGrantsListResponseV1Schema.parse(requireAccessResponse(await axios.get(url.href,
      await authorizedArtifactRequestConfig(url.href, 'GET', signal, authorizationHeaders))));
  };
  const requestPublicLink = async (request: ArtifactPublicLinkRequestV1, authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    request.signal?.throwIfAborted();
    const url = `${resolveServerHttpBaseUrl()}${request.path}`;
    const config = await authorizedArtifactRequestConfig(url, request.method, request.signal, authorizationHeaders, request.body, request.path);
    const response = request.method === 'GET' ? await axios.get(url, config)
      : request.method === 'DELETE' ? await axios.delete(url, { ...config, data: request.body })
      : request.method === 'PATCH' ? await axios.patch(url, request.body, config) : await axios.post(url, request.body, config);
    if (response.status < 200 || response.status >= 300) {
      request.signal?.throwIfAborted();
      const refusal = projectConfirmedActionHttpRefusal<ActionExecuteFailure>(
        { ok: false, errorCode: 'action_failed', error: 'action_failed' }, response.status, response.data);
      const failure = refusal.failureCause ? { ...refusal, code: refusal.errorCode }
        : readArtifactPublicLinkHttpFailureV1({ path: request.path, status: response.status, payload: response.data });
      // Each route family keeps its existing error class; only the closed code projection is shared.
      throw request.path.startsWith('/v1/artifact-signed-in-links')
        ? Object.assign(new HttpStatusError(response.status, failure.code), failure, { status: response.status })
        : Object.assign(new Error(failure.code), failure);
    }
    request.signal?.throwIfAborted();
    return response.data;
  };
  const ownRecord = { accountId: contentAccountId ?? undefined };
  type ReadShareAdmissions = Parameters<typeof admitArtifactRecipientsV1>[1]['readRecorded'];
  const namedBy = (shares: ItemSharesV1): ReadShareAdmissions => async () => census => admitItemRecipientsV1(shares, census.artifactId);
  /** This Account's own record of the Artifacts it shared, read once for a whole pass and only when somebody waits for a key. */
  const readRecordedShares = (signal?: AbortSignal) => {
    const { credentials } = params;
    const serverBaseUrl = resolveServerHttpBaseUrl();
    let recorded: ReturnType<ReadShareAdmissions> | undefined;
    // A requester's projected content comes without a sign-in, so it has no record and names nobody.
    return () => recorded ??= credentials
      ? readItemShareAdmissionsIfReadable({ credentials, serverBaseUrl, signal }, 'artifact').then(admissions => admissions && (item => admissions(item.artifactId)))
      : Promise.resolve(() => () => false);
  };
  const prepare = async (stored: Pick<StoredArtifactHeader, 'id' | 'header' | 'encryptionMode' | 'dataEncryptionKey' | 'provenance' | 'provenanceDataEncryptionKey'>, codec: Codec, signal?: AbortSignal,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders, publication?: ProjectSourceArtifactReadOptionsV1,
    readRecorded: ReadShareAdmissions = publication?.shares ? namedBy(publication.shares) : readRecordedShares(signal),
    receiptOwner?: DeploymentReceiptCustody) => {
    // The Environment owner can open a member's new receipt even though the writer has no member share record.
    if (codec.mode === 'plain' || codec.historical || cannotOpenAuthorNote && !receiptOwner) return;
    const provenanceCodec = stored.provenanceDataEncryptionKey
      ? await openCodec(contentCredentials, stored.provenanceDataEncryptionKey, stored.encryptionMode, ['artifact-provenance']) : null;
    const sourceQuery = new URLSearchParams();
    if (publication?.projectSourceId) {
      sourceQuery.set('projectSourceId', publication.projectSourceId);
      if (publication.projectSourcePatch) sourceQuery.set('projectSourcePatch', JSON.stringify(publication.projectSourcePatch));
    }
    const recipientsLeaf = `recipients${sourceQuery.size ? `?${sourceQuery}` : ''}`;
    let ownerWaits = false;
    const delivered = await runArtifactRecipientKeyPreparationV1({
      homeId: await resolveHomeId(signal) ?? undefined, artifactId: stored.id, dataKey: codec.dataKey,
      provenanceDataKey: provenanceCodec?.dataKey, openedProvenanceDataEncryptionKey: stored.provenanceDataEncryptionKey,
      openedDataEncryptionKey: stored.dataEncryptionKey, randomBytes: getRandomBytes, ...(signal ? { signal } : {}),
      actor: receiptOwner ? { accountId: receiptOwner.accountId, readXWingPublicKey: () => readOwnAccountXWingPublicKey(receiptOwner) } : sealActor,
      readAdmission: census => {
        if (receiptOwner) {
          ownerWaits = census.recipients.some(row => row.recipientAccountId === receiptOwner.accountId && isResourceRecipientEnvelopeOwedV1(row));
          return { admits: id => id === receiptOwner.accountId, contentPurpose: resolveArtifactDataKeyPurposeV1(DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1), privateDetails: false };
        }
        return admitArtifactRecipientsV1(census, { ...ownRecord, readRecorded,
          ...(publication?.attaching && publication.projectSourceId ? { publishedTo: publication.projectSourceId } : {}), readOpenedItem: async () => openForSealing(codec, provenanceCodec, stored) });
      },
      readCensus: async () => ArtifactAccessRecipientCensusResponseV1Schema.parse(requireAccessResponse(
        await axios.get(accessUrl(stored.id, recipientsLeaf), await authorizedAccessConfig(stored.id, recipientsLeaf, 'GET', signal, authorizationHeaders)))),
      commit: async (input) => {
        const body = { ...input, ...(publication?.projectSourceId ? { projectSourceId: publication.projectSourceId,
          ...(publication.projectSourcePatch ? { projectSourcePatch: publication.projectSourcePatch } : {}) } : {}) };
        return ArtifactRecipientKeyEnvelopeCommitResponseV1Schema.parse(requireAccessResponse(
          await axios.post(accessUrl(stored.id, 'key-envelopes'), body, await authorizedAccessConfig(stored.id, 'key-envelopes', 'POST', signal, authorizationHeaders, body))));
      },
    });
    // Without its key the owner could neither roll back nor delete what runs, so the deployment stops here; the next try delivers it.
    if (receiptOwner && ownerWaits && !delivered.appliedRecipientAccountIds.includes(receiptOwner.accountId))
      throw new AccountRecipientKeyUnavailableError('encryption_inconsistent');
  };
  /** The Environment's owner, when this computer is theirs and keeps the record of somebody else's deployment. */
  const readReceiptOwner = (owner: ArtifactOwnerV1 | undefined) => owner?.kind === 'account'
    && owner.accountId === params.deploymentReceipts?.accountId ? params.deploymentReceipts : undefined;
  const readAccountMode = async (options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
    signal?: AbortSignal }>): Promise<ConnectedServiceAccountEncryptionMode> => {
    if (!params.accountContent && options?.authorizationHeaders) {
      const authorization = await options.authorizationHeaders({ method: 'GET', path: '/v1/account/encryption/currentness' });
      const requesterMode = authorization[requesterAccountEncryptionMode];
      if (requesterMode !== undefined) return requesterMode;
      // Only this store's own bearer may borrow its Account observation.
      // A transported signed proof without the host-local admission fails closed.
      const bearer = Object.entries(authorization).find(([key]) => key.toLowerCase() === 'authorization')?.[1];
      if (bearer !== `Bearer ${params.credentials!.token}`) return 'unknown';
    }
    return params.getAccountEncryptionMode({ ...options, usage: 'identity', throwOnTransportError: true });
  };
  const readPassiveAccountMode = (options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
    signal?: AbortSignal }>) => params.readOnlyAccountEncryptionMode && !options?.authorizationHeaders
      ? params.readOnlyAccountEncryptionMode(options?.signal)
      : readAccountMode(options);
  const isHostedDisclosedPlainDeploymentArtifact = (stored: Pick<StoredArtifactHeader, 'encryptionMode' | 'dataEncryptionKey' | 'header'>) => {
    if (stored.encryptionMode !== 'plain' || !isPlainArtifactDataKeyMarker(stored.dataEncryptionKey)) return false;
    const decoded = decodePlainArtifactStoredContent(stored.header);
    return Boolean(decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      && isHostedDeploymentArtifactKindV1(Reflect.get(decoded, 'kind')));
  };
  const assertOwnerAccountMode = async (stored: Pick<StoredArtifact, 'access' | 'encryptionMode'>
    & Partial<Pick<StoredArtifactHeader, 'dataEncryptionKey' | 'header'>>,
    timing?: { accountModeMs: number; codecMs: number },
    options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders; signal?: AbortSignal; allowHostedDeploymentRead?: boolean }>,
    admittedMode?: Promise<ConnectedServiceAccountEncryptionMode>) => {
    // Personal Artifact reads/writes follow the persisted Account mode. Shared
    // recipients instead open the owner's content mode, which may differ from theirs.
    // Previously disclosed hosted deployment content stays readable on an encrypted Account after a controller is assigned.
    if (stored.access === 'owner') {
      const startedAt = performance.now();
      const accountMode = await (admittedMode ?? readAccountMode(options));
      if (timing) timing.accountModeMs += performance.now() - startedAt;
      if (accountMode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
      if (accountMode !== stored.encryptionMode) {
        if (options?.allowHostedDeploymentRead && accountMode === 'e2ee'
          && stored.dataEncryptionKey !== undefined && stored.header !== undefined
          && isHostedDisclosedPlainDeploymentArtifact({
            encryptionMode: stored.encryptionMode,
            dataEncryptionKey: stored.dataEncryptionKey,
            header: stored.header,
          })) return;
        throw accountModeRefusal('artifact_account_mode_mismatch');
      }
    }
  };
  const deriveQuestionDataKey = (runQuestionKey: string, artifactId: string) => {
    const runKey = decodeBase64(runQuestionKey);
    try { return deriveWorkflowQuestionDataKeyV1(runKey, artifactId); }
    finally { runKey.fill(0); }
  };
  /** Everybody can seal a question to this Account's public key. A Run's on another person's computer counts only with the key derived for it. */
  const requireOwnWorkflowQuestion = (codec: Codec, artifactId: string, header: Readonly<Record<string, unknown>>, body?: ArtifactBodyV1 | null) => {
    if (codec.mode === 'plain' || params.reviewKey || params.workflowQuestions) return;
    const { encryption } = contentCredentials;
    const confirm = (contentRoot: Uint8Array | null) => isWorkflowQuestionConfirmedV1({ contentRoot, artifactId, header, body, dataKey: codec.dataKey });
    if (!(encryption && hasResourceContentRoot(encryption) ? withResourceContentRoot(encryption, confirm) : confirm(null)))
      throw new ArtifactEncryptionMaterialUnavailableError();
  };
  const deriveReceiptDataKey = ({ encryption, environmentId }: DeploymentReceiptCustody, artifactId: string) =>
    withResourceContentRoot(encryption, root => deriveDeploymentReceiptDataKeyV1(root, { environmentId, artifactId }));
  let carriedAskExpectation = params.reviewKey?.expected;
  const openStored = async (stored: Pick<StoredArtifact, 'access' | 'encryptionMode' | 'dataEncryptionKey'>
    & Partial<Pick<StoredArtifact, 'header' | 'kindHint' | 'id' | 'headerVersion' | 'bodyVersion' | 'body'>>,
    timing?: { accountModeMs: number; codecMs: number },
    options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders; signal?: AbortSignal; allowHostedDeploymentRead?: boolean }>,
    admittedMode?: Promise<ConnectedServiceAccountEncryptionMode>, history?: ResourceDataKeyHistory) => {
    await assertOwnerAccountMode(stored, timing, { ...options, allowHostedDeploymentRead: options?.allowHostedDeploymentRead ?? true }, admittedMode);
    const startedAt = performance.now();
    try {
      if (params.reviewKey) {
        if (stored.encryptionMode !== 'e2ee' || stored.dataEncryptionKey !== params.reviewKey.dataEncryptionKey
          || (params.reviewKey.artifactId !== undefined && stored.id !== params.reviewKey.artifactId))
          throw new ArtifactEncryptionMaterialUnavailableError();
        const expected = carriedAskExpectation;
        // Hash the stored ciphertext before opening it: Home could serve an older body under the shown revision.
        if (expected && (stored.id !== expected.artifactId || stored.headerVersion !== expected.headerVersion
          || stored.bodyVersion !== expected.bodyVersion || typeof stored.body !== 'string'
          || computeOpenedTargetActionAskBodyDigestV1(stored.body) !== expected.bodySha256)) {
          throw Object.assign(new Error('approval_stale'), { code: 'approval_stale' });
        }
        return codecForArtifactDataKey(params.reviewKey.dataKey, params.reviewKey.dataEncryptionKey);
      }
      if (params.workflowQuestions && stored.id) {
        if (stored.encryptionMode !== 'e2ee') throw new ArtifactEncryptionMaterialUnavailableError();
        return codecForArtifactDataKey(deriveQuestionDataKey(params.workflowQuestions.key, stored.id), stored.dataEncryptionKey);
      }
      if (params.deploymentReceipts && stored.id && stored.encryptionMode === 'e2ee')
        return codecForArtifactDataKey(deriveReceiptDataKey(params.deploymentReceipts, stored.id), stored.dataEncryptionKey);
      return await openCodec(contentCredentials, stored.dataEncryptionKey, stored.encryptionMode, artifactDataKeyOpeningPurposesV1(stored.kindHint), history);
    }
    finally { if (timing) timing.codecMs += performance.now() - startedAt; }
  };
  const openProvenanceCodec = async (stored: Pick<StoredArtifact, 'encryptionMode' | 'provenanceDataEncryptionKey'>,
    history?: ResourceDataKeyHistory): Promise<Codec | null> => {
    if (stored.encryptionMode === 'plain') return openCodec(contentCredentials, ARTIFACT_PLAIN_DATA_KEY_MARKER, 'plain');
    return stored.provenanceDataEncryptionKey
      ? openCodec(contentCredentials, stored.provenanceDataEncryptionKey, 'e2ee', ['artifact-provenance'], history) : null;
  };
  const readProvenance = (codec: Codec | null, value: string | null | undefined, artifactId: string, bodyVersion: number) => {
    if (value == null) return undefined;
    if (!codec) throw new ArtifactEncryptionMaterialUnavailableError();
    const parsed = ArtifactPrivateRevisionMetadataV1StoredSchema.safeParse(decode(codec, value));
    if (!parsed.success || parsed.data.artifactId !== artifactId || parsed.data.bodyVersion !== bodyVersion) {
      throw new ArtifactEncryptionMaterialUnavailableError();
    }
    return parsed.data.provenance;
  };
  // A carried key opens the item, never the private author note sealed to its owner: that author stays unknown here.
  const cannotOpenAuthorNote = (params.reviewKey ?? params.workflowQuestions ?? params.deploymentReceipts) !== undefined && !contentCredentials.encryption;
  const readStoredProvenance = async (stored: StoredArtifact, history?: ResourceDataKeyHistory) => cannotOpenAuthorNote ? undefined
    : readProvenance(await openProvenanceCodec(stored, history), stored.provenance, stored.id, stored.bodyVersion);
  const writeProvenance = async (input: Readonly<{ artifactId: string; header: Readonly<Record<string, unknown>>; bodyVersion: number; savedBy?: ArtifactSavedByV1 | null; source?: ArtifactWorkspaceSourceV1; restoredFromBodyVersion?: number; signal?: AbortSignal; mutationAuthorizationHeaders?: ArtifactRequestAuthorizationHeaders; authorizationHeaders?: ArtifactRequestAuthorizationHeaders; readOwnerSealRecipient?: () => ReturnType<typeof readOwnerSealRecipient>;
    /** What the item's stored header says about itself. */
    sealedFor?: ArtifactSealedForV1 | null;
    /** A new sealed Team item gets its managers' private metadata key even when it states no author. */
    initializeTeamKey?: true }>, stored: StoredArtifact | undefined, contentCodec: Codec, existingCodec?: Codec | null): Promise<Readonly<{
    wire: Readonly<{ provenance?: string; provenanceDataEncryptionKey?: string; expectedOwnerContentPublicKeyFingerprint?: string }>;
    decoded?: ArtifactRevisionProvenanceV1;
    provenanceDataKey?: Uint8Array;
    /** Takes the header as it was saved, which names the item. */
    prepareRecipients?: (savedHeader: string) => Promise<void>;
  }>> => {
    if (stored && cannotOpenAuthorNote) return { wire: {} };
    const savedBy = input.savedBy === undefined ? params.savedBy : input.savedBy;
    const existing = existingCodec !== undefined ? existingCodec : stored ? await openProvenanceCodec(stored) : null;
    const provenance = preserveSkillCreatorV1({ header: input.header, isCreate: !stored,
      currentProvenance: stored ? readProvenance(existing, stored.provenance, stored.id, stored.bodyVersion) : undefined,
      provenance: savedBy ? { savedBy, ...(input.source ? { source: input.source } : {}),
        ...(input.restoredFromBodyVersion === undefined ? {} : { restoredFromBodyVersion: input.restoredFromBodyVersion }) } : undefined });
    // Private revision metadata of a sealed Team Artifact belongs to its managers; Home refuses it from other editors.
    if (!provenance && !input.initializeTeamKey || stored && !canWriteArtifactRevisionProvenanceV1({ mode: contentCodec.mode, owner: stored.owner,
      canManageGrants: stored.canManageGrants })) return { wire: {} };
    const initializeGrantedRecipient = stored && stored.access !== 'owner' && contentCodec.mode === 'e2ee';
    const codec = existing ?? (initializeGrantedRecipient
      ? codecForArtifactDataKey(getRandomBytes(32), '')
      : await createCodec({ credentials: contentCredentials, mode: contentCodec.mode, purpose: 'artifact-provenance',
        readAccountRecipient: input.readOwnerSealRecipient ?? (() => readOwnerSealRecipient(input.signal, input.authorizationHeaders)) }));
    const metadata = provenance && ArtifactPrivateRevisionMetadataV1Schema.parse({ v: 1, artifactId: input.artifactId,
      bodyVersion: input.bodyVersion, provenance });
    let ownerEnvelope = codec.dataEncryptionKey;
    let ownerFingerprint = codec.recipientFingerprint;
    let prepareRecipients: ((savedHeader: string) => Promise<void>) | undefined;
    if (!existing && codec.mode === 'e2ee' && stored) {
      const contentDataKey = contentCodec?.dataKey;
      const contentPurpose = resolveArtifactDataKeyPurposeV1(input.header.kind);
      if (!contentDataKey) throw new ArtifactEncryptionMaterialUnavailableError();
      const readCensus = async () => ArtifactAccessRecipientCensusResponseV1Schema.parse(requireAccessResponse(
        await axios.get(accessUrl(stored.id, 'recipients'), await authorizedAccessConfig(stored.id, 'recipients', 'GET', input.signal, input.authorizationHeaders))));
      const census = await readCensus();
      const homeId = await resolveHomeId(input.signal) ?? undefined;
      // This Account's own copy comes first, so a wrong key for it refuses the save before anything is stored. A sign-in
      // that can't get one makes no private details: its next save couldn't open them.
      const ownEnvelopes = stored.access === 'owner' ? [] : await sealArtifactRecipientKeyEnvelopesV1({ actor: sealActor, admits: id => id === contentAccountId,
        homeId, dataKey: contentDataKey, contentPurpose, provenanceDataKey: codec.dataKey, recipients: census.recipients, randomBytes: getRandomBytes });
      if (stored.access !== 'owner' && !ownEnvelopes[0]?.encryptedProvenanceDataKey) return { wire: {} };
      if (census.artifactId !== stored.id || census.callerDataEncryptionKey !== stored.dataEncryptionKey || census.provenanceDataEncryptionKey) {
        throw new ArtifactEncryptionMaterialUnavailableError();
      }
      if (stored.access !== 'owner') {
        // The item itself says whose it is; the key of its private details goes to nobody else the Home names.
        const namedOwner = input.sealedFor?.ownerAccountId;
        if (namedOwner && namedOwner !== stored.ownerAccountId) throw new ArtifactEncryptionMaterialUnavailableError();
        const owner = (await sealArtifactRecipientKeyEnvelopesV1({ actor: sealActor, admits: id => id === stored.ownerAccountId, homeId, dataKey: contentDataKey, contentPurpose, provenanceDataKey: codec.dataKey,
          recipients: census.recipients.filter(recipient => recipient.recipientAccountId === stored.ownerAccountId), randomBytes: getRandomBytes,
          replaceExisting: true }))[0];
        if (!owner?.encryptedProvenanceDataKey) throw new ArtifactEncryptionMaterialUnavailableError();
        ownerEnvelope = owner.encryptedProvenanceDataKey;
        ownerFingerprint = owner.recipientContentPublicKeyFingerprint;
      }
      const expectedOwnerEnvelope = ownerEnvelope;
      prepareRecipients = async savedHeader => {
        input.signal?.throwIfAborted();
        const current = await readCensus();
        if (current.artifactId !== stored.id || current.callerDataEncryptionKey !== stored.dataEncryptionKey
          || current.provenanceDataEncryptionKey !== expectedOwnerEnvelope || !current.dataEncryptionKey) {
          throw new ArtifactEncryptionMaterialUnavailableError();
        }
        // This device just made the private key for this item, so only the item's own key needs its name.
        const { admits } = await admitArtifactRecipientsV1(current, { ...ownRecord, readRecorded: readRecordedShares(input.signal),
          readOpenedItem: async () => openForSealing(contentCodec, null, { id: stored.id, header: savedHeader }) });
        const recipientKeyEnvelopes = [...ownEnvelopes, ...await sealArtifactRecipientKeyEnvelopesV1({ actor: sealActor, admits, homeId, dataKey: contentDataKey, contentPurpose, provenanceDataKey: codec.dataKey,
          recipients: current.recipients.filter(({ recipientAccountId: id }) => id !== current.ownerAccountId && id !== contentAccountId), randomBytes: getRandomBytes })];
        if (!recipientKeyEnvelopes.length) return;
        ArtifactRecipientKeyEnvelopeCommitResponseV1Schema.parse(requireAccessResponse(await axios.post(accessUrl(stored.id, 'key-envelopes'), {
          artifactId: stored.id, expectedDataEncryptionKey: current.dataEncryptionKey,
          expectedProvenanceDataEncryptionKey: expectedOwnerEnvelope, recipientKeyEnvelopes,
        }, await authorizedAccessConfig(stored.id, 'key-envelopes', 'POST', input.signal, input.mutationAuthorizationHeaders ?? input.authorizationHeaders, {
          artifactId: stored.id, expectedDataEncryptionKey: current.dataEncryptionKey,
          expectedProvenanceDataEncryptionKey: expectedOwnerEnvelope, recipientKeyEnvelopes,
        }))));
      };
    }
    return { wire: { ...(metadata ? { provenance: codec.encode(metadata) } : {}),
      ...(!existing && codec.mode === 'e2ee' ? { provenanceDataEncryptionKey: ownerEnvelope } : {}),
      ...(!existing && ownerFingerprint ? { expectedOwnerContentPublicKeyFingerprint: ownerFingerprint } : {}) },
      decoded: provenance,
      ...(input.initializeTeamKey && codec.mode === 'e2ee' ? { provenanceDataKey: codec.dataKey } : {}),
      ...(prepareRecipients ? { prepareRecipients } : {}) };
  };
  /**
   * Opens an Artifact to write or share it. When the owner's own copies of its keys only open through recovery history,
   * they are resealed to the owner's current key first, and the write continues with the new copies. Reads never do this.
   */
  const openStoredForWrite = async <T extends StoredArtifact>(stored: T, options?: Readonly<{ signal?: AbortSignal;
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders; allowHostedDeploymentRead?: boolean }>): Promise<Readonly<{ stored: T; codec: Codec }>> => {
    try { return { stored, codec: await openStored(stored, undefined, options) }; }
    catch (error) {
      if (!(error instanceof ArtifactEncryptionMaterialUnavailableError) || stored.access !== 'owner' || stored.encryptionMode !== 'e2ee') throw error;
      return await withPredecessorHistory(options, async history => {
        // A history that can't be read leaves the key unopened, so the write or share keeps that refusal.
        const opened = await Promise.all([openStored(stored, undefined, options, undefined, history), openProvenanceCodec(stored, history)])
          .catch(() => null);
        options?.signal?.throwIfAborted();
        const dataKey = opened?.[0].dataKey;
        if (!opened?.[0].historical || !dataKey) throw error;
        const provenance = opened[1];
        const ownRecipient = await readOwnerSealRecipient(options?.signal, options?.authorizationHeaders);
        // Both copies move together, or the author metadata would stay sealed to the earlier key.
        const provenanceEnvelope = provenance?.dataKey ? (await sealAccountRecipientDataKey({ recipient: ownRecipient,
          purpose: 'artifact-provenance', dataKey: provenance.dataKey, randomBytes: getRandomBytes })).encryptedDataKey : undefined;
        const header = openForSealing(opened[0], null, stored)?.header ?? {};
        const purpose = resolveArtifactDataKeyPurposeV1(header.kind);
        const authoredBy = readAuthoredBy(opened[0], header);
        const dataEncryptionKey = await refreshOwnResourceKeyCopyV1({
          purpose, dataKey, openedDataEncryptionKey: stored.dataEncryptionKey,
          ownRecipient, randomBytes: getRandomBytes, ...(options?.signal ? { signal: options.signal } : {}),
          ...(authoredBy === 'account' ? { authoredBy, sealOwnDataKey: async key =>
            sealOwnResourceDataKey(requireCredentials(contentCredentials).encryption, purpose, key) } : { authoredBy: undefined }),
          opensContent: key => {
            const candidate = codecForArtifactDataKey(key, stored.dataEncryptionKey);
            try {
              openHeader(candidate, stored.header, stored.id); decodeBody(candidate, stored.body);
              readProvenance(provenance, stored.provenance, stored.id, stored.bodyVersion);
              return true;
            } catch { return false; }
          },
          commit: async input => {
            const body = { ...input, artifactId: stored.id, recipientKeyEnvelopes: input.recipientKeyEnvelopes.map(envelope => ({ ...envelope,
              ...(provenanceEnvelope ? { encryptedProvenanceDataKey: provenanceEnvelope } : {}) })),
              expectedProvenanceDataEncryptionKey: stored.provenanceDataEncryptionKey ?? null };
            return ArtifactRecipientKeyEnvelopeCommitResponseV1Schema.parse(requireAccessResponse(
              await axios.post(accessUrl(stored.id, 'key-envelopes'), body,
                await authorizedAccessConfig(stored.id, 'key-envelopes', 'POST', options?.signal, options?.authorizationHeaders, body))));
          },
        });
        return { stored: { ...stored, dataEncryptionKey, ...(provenanceEnvelope ? { provenanceDataEncryptionKey: provenanceEnvelope } : {}) },
          codec: { ...codecForArtifactDataKey(dataKey, dataEncryptionKey), ...(authoredBy ? { ownCopyPurpose: purpose } : {}) } };
      });
    }
  };
  /** An owner's own save says whose item it is; a header made before that field gets it with the next save. */
  const keepSealedFor = (stored: Pick<StoredArtifactHeader, 'access'>, sealedFor: ArtifactSealedForV1 | null) =>
    stored.access === 'owner' && contentAccountId && !sealedFor?.teamId ? { ownerAccountId: contentAccountId, ...sealedFor } : sealedFor;
  const openCurrent = async (artifactId: string, signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    const stored = await fetchStored(artifactId, signal, authorizationHeaders);
    if (!stored) throw Object.assign(new Error('artifact_not_found'), { code: 'artifact_not_found' });
    return await openStoredForWrite(stored, { signal, authorizationHeaders });
  };
  /** A header made before items named themselves gets its name through an ordinary save, with the version it then has where its kind states one, before the item's key goes to anybody. */
  const openNamed: typeof openCurrent = async (artifactId, signal, authorizationHeaders) => {
    const current = await openCurrent(artifactId, signal, authorizationHeaders);
    const { stored, codec } = current;
    if (codec.mode === 'plain') return current;
    const { header, sealedFor } = openHeader(codec, stored.header, stored.id);
    if (sealedFor) return current;
    const expectedRevision = { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion };
    const nextHeader = prepareArtifactHeaderForRevisionV1({ artifactId, header, body: decodeBody(codec, stored.body), expectedRevision,
      nextRevision: { ...expectedRevision, headerVersion: expectedRevision.headerVersion + 1 } });
    await update({ artifactId, header: nextHeader, expectedRevision, signal, authorizationHeaders }, stored, codec, true);
    const named = await openCurrent(artifactId, signal, authorizationHeaders);
    if (named.codec.mode === 'e2ee' && !openHeader(named.codec, named.stored.header, artifactId).sealedFor) throw new ArtifactEncryptionMaterialUnavailableError();
    return named;
  };
  const prepareCurrent = async (artifactId: string, signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
    readRecorded?: ReadShareAdmissions, open = openCurrent) => {
    const current = await open(artifactId, signal, authorizationHeaders);
    await prepare(current.stored, current.codec, signal, authorizationHeaders, undefined, readRecorded);
  };
  const setAccessGrant = async (input: ArtifactAccessGrantSetInputV1, onKeyRefusal: 'fail' | 'keep_receipt', signal?: AbortSignal,
    options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders; shares?: ItemSharesV1; followsProject?: true }>) => {
    const shares = options?.shares ?? shareArtifactWithV1(emptyItemSharesV1('artifact'), input.artifactId, input.principal);
    const result = ArtifactAccessGrantMutationResponseV1Schema.parse(requireAccessResponse(await axios.put(accessUrl(input.artifactId, 'grants'), input,
      await authorizedAccessConfig(input.artifactId, 'grants', 'PUT', signal, options?.authorizationHeaders, input))));
    return completeArtifactAccessMutationPreparationV1({ result, onKeyRefusal,
      prepare: () => prepareCurrent(input.artifactId, signal, options?.authorizationHeaders,
        options?.followsProject ? readRecordedShares(signal) : namedBy(shares), onKeyRefusal === 'fail' ? openNamed : openCurrent) });
  };
  const sharedWriteContext = async (stored: StoredArtifact, currentHeader: Readonly<Record<string, unknown>>,
    candidateHeader: Readonly<Record<string, unknown>>, signal?: AbortSignal, candidateBody?: ArtifactBodyV1 | null,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    if (!artifactKindRequiresSharedAudienceV1(currentHeader.kind) && !artifactKindRequiresSharedAudienceV1(candidateHeader.kind)) return undefined;
    const current = { artifactId: stored.id, header: currentHeader, ...projectOwnerAccess(stored),
      publicAudience: stored.publicAudience };
    if (candidateBody !== undefined && canShareArtifactWriteContentV1(current, candidateHeader, candidateBody)) return undefined;
    const shared = await readArtifactSharedAudienceV1({ current, signal,
      readGrants: () => store.accessGrants.list({ artifactId: stored.id }, signal,
        authorizationHeaders ? { authorizationHeaders } : undefined) });
    signal?.throwIfAborted();
    return { current, shared };
  };
  const projectStoredArtifact = async (stored: StoredArtifact, options?: Readonly<{
    projectSourceId?: string;
    projectSourcePatch?: ProjectSourceArtifactReadOptionsV1['projectSourcePatch'];
    attaching?: ProjectSourceArtifactReadOptionsV1['attaching'];
    signal?: AbortSignal;
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
    /** Decision preparation observes content without repairing recipient key delivery. */
    prepareRecipients?: boolean;
    /** Ordinary Artifact reads do not publish native widget audience admission. */
    includeSharedAudience?: boolean;
    /** Execution uses the Account's admitted mode even for previously disclosed hosted content. */
    allowHostedDeploymentRead?: boolean;
    ownerAuthorshipRecovery?: Parameters<typeof requireSavedContentAuthorship>[1];
    /** Decides from the encrypted header of this very read whether its content may be used. A refusal throws. */
    admitOpened?: (opened: Readonly<{ header: Readonly<Record<string, unknown>>; sealedFor: ArtifactSealedForV1 | null }>) => Promise<void>;
  }>, openedCodec?: Codec, history?: ResourceDataKeyHistory): Promise<AccountArtifact> => {
    options?.signal?.throwIfAborted();
    const codec = openedCodec ?? await timeWebLatencyPhase('artifact.read.open', () => openStored(stored, undefined, options,
      stored.access === 'owner' && options?.prepareRecipients === false ? readPassiveAccountMode(options) : undefined, history));
    const { header, sealedFor, authoredBy, body, provenance } = await timeWebLatencyPhase('artifact.read.decode', async () => {
      const opened = openHeader(codec, stored.header, stored.id);
      const authoredBy = readAuthoredBy(codec, opened.header);
      if (options?.ownerAuthorshipRecovery && stored.access === 'owner' && codec.mode === 'e2ee') {
        requireSavedContentAuthorship(authoredBy, options.ownerAuthorshipRecovery,
          !hasResourceContentRoot(contentCredentials.encryption));
      }
      return { ...opened, authoredBy, body: decodeBody(codec, stored.body), provenance: await readStoredProvenance(stored, history) };
    });
    if (!header || typeof header !== 'object' || Array.isArray(header)) throw new ArtifactEncryptionMaterialUnavailableError();
    if (codec.mode === 'e2ee') await options?.admitOpened?.({ header, sealedFor });
    requireBodyForArtifactKind(header as Readonly<Record<string, unknown>>, body);
    requireOwnWorkflowQuestion(codec, stored.id, header as Readonly<Record<string, unknown>>, body);
    const [, sharing] = await Promise.all([
      options?.prepareRecipients === false ? undefined : timeWebLatencyPhase('artifact.read.recipients', () =>
        prepare(stored, codec, options?.signal, options?.authorizationHeaders, options)),
      options?.includeSharedAudience === false ? undefined
        : sharedWriteContext(stored, header as Readonly<Record<string, unknown>>, header as Readonly<Record<string, unknown>>, options?.signal,
          undefined, options?.authorizationHeaders),
    ]);
    // Opening an own item already compared it with the Account's mode. For a shared one nothing did.
    const readerAccountMode = codec.mode !== 'plain' || !provenance || stored.bodyWrittenBy === undefined ? undefined
      : stored.access === 'owner' && !isHostedDisclosedPlainDeploymentArtifact(stored) ? codec.mode
        : await readPassiveAccountMode(options).catch(() => 'unknown' as const);
    options?.signal?.throwIfAborted();
    return { artifactId: stored.id, header: header as Readonly<Record<string, unknown>>,
      ...projectOwnerAccess(stored),
      ...(stored.ownerDisplayName === undefined ? {} : { ownerDisplayName: stored.ownerDisplayName }),
      ...(stored.sharedTeamIds === undefined ? {} : { sharedTeamIds: stored.sharedTeamIds }),
      publicAudience: stored.publicAudience,
      ...(sharing ? { shared: sharing.shared } : {}),
      body,
      encryptionMode: codec.mode,
      ...(authoredBy ? { authoredBy } : {}),
      ...(stored.bodyWrittenBy === undefined ? {} : { bodyWrittenBy: stored.bodyWrittenBy }),
      ...(readerAccountMode ? { readerAccountMode } : {}),
      ...(provenance ? { provenance } : {}),
      revision: { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion },
      seq: stored.seq, createdAt: stored.createdAt, updatedAt: stored.updatedAt };
  };
  const readStoredArtifact = async (artifactId: string, options?: Parameters<typeof projectStoredArtifact>[1]) => {
    options?.signal?.throwIfAborted();
    return timeWebLatencyPhase('artifact.read.http', () => fetchStored(artifactId, options?.signal, options?.authorizationHeaders, options?.projectSourceId));
  };
  const fetchStoredRevision = async (artifactId: string, bodyVersion: number, options?: Parameters<typeof projectStoredArtifact>[1]) => {
    const url = artifactContentUrl(artifactId, `revisions/${bodyVersion}`);
    const response = await axios.get(url,
      await authorizedArtifactRequestConfig(url, 'GET', options?.signal, options?.authorizationHeaders));
    options?.signal?.throwIfAborted();
    if (response.status === 404) return null;
    if (response.status < 200 || response.status >= 300) {
      throw Object.assign(new Error('artifact_revisions_unavailable'), { code: 'artifact_revisions_unavailable' });
    }
    const parsed = ArtifactStoredBodyRevisionV1Schema.safeParse(response.data);
    if (!parsed.success || parsed.data.bodyVersion !== bodyVersion) throw new ArtifactEncryptionMaterialUnavailableError();
    return parsed.data;
  };
  type ReadOptions = Parameters<typeof projectStoredArtifact>[1] & Readonly<{
    ownerOnly?: boolean; bodyVersion?: number; expectedOwner?: ArtifactOwnerV1;
  }>;
  const canReadStoredArtifact = (stored: StoredArtifact, options?: ReadOptions) => {
    if (options?.ownerOnly && stored.access !== 'owner') return false;
    const expected = options?.expectedOwner;
    if (!expected) return true;
    const actual = stored.owner ?? (stored.ownerAccountId ? { kind: 'account' as const, accountId: stored.ownerAccountId } : undefined);
    if (!actual || !sameArtifactOwnerV1(expected, actual)) return false;
    const expectedOwnArtifact = expected.kind === 'account' && expected.accountId === contentAccountId;
    return expectedOwnArtifact === (stored.access === 'owner');
  };
  const selectArtifactRevision = async (artifactId: string, options?: ReadOptions & Readonly<{
    headerVersion?: number; minimumHeaderVersion?: number;
  }>): Promise<StoredArtifact | null> => {
    const stored = await readStoredArtifact(artifactId, options);
    if (!stored || !canReadStoredArtifact(stored, options)) return null;
    if ((options?.headerVersion !== undefined && stored.headerVersion !== options.headerVersion)
      || !isArtifactReadHeaderVersionAvailableV1(stored.headerVersion, options?.minimumHeaderVersion)) {
      throw Object.assign(new Error('The exact Artifact header revision is unavailable.'), { code: 'artifact_revision_unavailable' });
    }
    if (options?.bodyVersion === undefined || stored.bodyVersion === options.bodyVersion) return stored;
    const selected = await fetchStoredRevision(artifactId, options.bodyVersion, options);
    return selected && { ...stored, body: selected.body, bodyVersion: selected.bodyVersion, provenance: selected.provenance };
  };
  const read = async (artifactId: string, options?: ReadOptions): Promise<AccountArtifact | null> => {
    const stored = await selectArtifactRevision(artifactId, options);
    return stored && withPredecessorHistory(options, history => projectStoredArtifact(stored, options, undefined, history));
  };
  type KeyholdingReadOptions = Readonly<{
    signal?: AbortSignal;
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
    scopedContentKey?: Uint8Array;
  }>;
  const openKeyholdingHeader = async (stored: StoredArtifactHeader, options?: KeyholdingReadOptions) => {
    await assertOwnerAccountMode(stored);
    const scopedKey = options?.scopedContentKey;
    if (scopedKey && (stored.encryptionMode !== 'e2ee' || isPlainArtifactDataKeyMarker(stored.dataEncryptionKey))) {
      throw new ArtifactEncryptionMaterialUnavailableError();
    }
    const codec = scopedKey ? codecForArtifactDataKey(scopedKey, stored.dataEncryptionKey)
      : await openCodec(contentCredentials, stored.dataEncryptionKey, stored.encryptionMode, artifactDataKeyOpeningPurposesV1(stored.kindHint));
    const { header } = openHeader(codec, stored.header, stored.id);
    return { codec, resource: { artifactId: stored.id, ...projectOwnerAccess(stored),
      header, encryptionMode: codec.mode, dataKey: codec.dataKey, dataEncryptionKey: codec.dataEncryptionKey } };
  };
  const readKeyholdingContent = async (artifactId: string, options?: KeyholdingReadOptions) => {
    const stored = await fetchStored(artifactId, options?.signal, options?.authorizationHeaders);
    if (!stored) return null;
    const { codec, resource } = await openKeyholdingHeader(stored, options);
    return { ...resource, body: decodeBody(codec, stored.body),
      revision: { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion } };
  };
  /** This Account's own encrypted Ask, exactly as stored, to carry its one content key to another person's Machine. */
  const openCarriedAsk = async (artifactId: string, options?: Readonly<{ signal?: AbortSignal }>): Promise<OpenedAskArtifactV1 | null> => {
    const stored = await fetchStored(artifactId, options?.signal);
    if (!stored || stored.access !== 'owner' || stored.encryptionMode !== 'e2ee') return null;
    const codec = await openStored(stored, undefined, options);
    if (codec.mode !== 'e2ee') return null;
    const { header } = openHeader(codec, stored.header, stored.id);
    const body = decodeBody(codec, stored.body);
    requireOwnWorkflowQuestion(codec, stored.id, header, body);
    return { header, body, dataKey: codec.dataKey, dataEncryptionKey: stored.dataEncryptionKey,
      headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion, storedBody: stored.body };
  };
  async function openArtifactBinary(artifactId: string, body: ArtifactBodyV1, codec: Codec, options?: ReadOptions): Promise<Uint8Array> {
    const reference = ArtifactBlobReferenceV1Schema.safeParse(body);
    if (!reference.success) throw unavailableBinary();
    const url = artifactContentUrl(artifactId, `blobs/${encodeURIComponent(reference.data.blobId)}`);
    const response = await axios.get(url,
      await authorizedArtifactRequestConfig(url, 'GET', options?.signal, options?.authorizationHeaders));
    const parsed = ArtifactBlobReadResponseV1Schema.safeParse(response.data);
    if (response.status < 200 || response.status >= 300 || !parsed.success || parsed.data.blobId !== reference.data.blobId) throw unavailableBinary();
    let bytes: Uint8Array;
    try { bytes = await openResourceBinaryContent(codec, reference.data, parsed.data.content); }
    catch { throw unavailableBinary(); }
    options?.signal?.throwIfAborted();
    return bytes;
  }
  const readRevisionContent = async (artifactId: string, options: NonNullable<ReadOptions> & Readonly<{
    bodyVersion?: number;
    /** Historical body rows carry no header. Only admit an exact header that still exists. */
    headerVersion?: number;
    /** A body-selection Action can open the retained body with a newer admitted header. */
    minimumHeaderVersion?: number;
    openBinary?: boolean;
    admitBinary?: (artifact: AccountArtifact) => void;
  }>) => {
    const stored = await selectArtifactRevision(artifactId, options);
    if (!stored) return null;
    const { artifact, codec } = await withPredecessorHistory(options, async history => {
      const codec = await openStored(stored, undefined, options, undefined, history);
      return { codec, artifact: await projectStoredArtifact(stored, { ...options, prepareRecipients: false, includeSharedAudience: false }, codec, history) };
    });
    options.admitBinary?.(artifact);
    const bytes = options.openBinary === false || !isAddressedArtifactReadAllowedV1(artifact) || artifact.body === null || typeof artifact.body === 'string'
      ? undefined : await openArtifactBinary(artifactId, artifact.body, codec, options);
    return { artifact, bytes };
  };
  const validateHtmlContent = async (header: Readonly<Record<string, unknown>>, content: ArtifactWriteContent,
    artifactId: string, signal?: AbortSignal): Promise<void> => {
    if (!isArtifactHtmlHeaderV1(header)) return;
    try {
      if (content.binary) { artifactHtmlBundleFromBodyV1(content.binary.bytes, content.binary.mime); return; }
      if (typeof content.body === 'string') { artifactHtmlBundleFromBodyV1(content.body); return; }
      const body = ArtifactBlobReferenceV1Schema.parse(content.body);
      artifactHtmlBundleFromBodyV1(await store.readBinary({ artifactId, body, signal }), body.mime);
    } catch {
      signal?.throwIfAborted();
      throw Object.assign(new Error('artifact_html_content_invalid'), { code: 'artifact_html_content_invalid' });
    }
  };
  const fetchHeaderPage = async (options?: ArtifactListPageOptionsV1, authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    options?.signal?.throwIfAborted();
    const url = new URL(`${resolveServerHttpBaseUrl()}/v1/artifacts`);
    if (options?.limit !== undefined) url.searchParams.set('limit', String(options.limit));
    if (options?.cursor) url.searchParams.set('cursor', options.cursor);
    if (options?.audience) url.searchParams.set('audience', options.audience);
    if (options?.sharedWithTeamId) url.searchParams.set('sharedWithTeamId', options.sharedWithTeamId);
    if (options?.sharedFolderId !== undefined) url.searchParams.set('sharedFolderId', options.sharedFolderId);
    if (options?.teamResourceKind) url.searchParams.set('teamResourceKind', options.teamResourceKind);
    if (options?.includeBody) url.searchParams.set('includeBody', 'true');
    if (options?.includeBinaryBodyPresence) url.searchParams.set('includeBinaryBodyPresence', 'true');
    if (options?.includeStoredSize) url.searchParams.set('includeStoredSize', 'true');
    const coarseKind = options?.coarseKind;
    const indexedKinds = options?.indexedKinds ?? options?.kinds;
    const filtered = coarseKind !== undefined || indexedKinds !== undefined || options?.browserListed === true || Boolean(options?.unclassified)
      || options?.approvalStates !== undefined || options?.approvalSessionIds !== undefined || options?.audience !== undefined
      || options?.sharedWithTeamId !== undefined || options?.sharedFolderId !== undefined;
    if (filtered && coarseKind !== undefined) url.searchParams.set('kind', coarseKind);
    if (indexedKinds !== undefined) url.searchParams.set('kinds', JSON.stringify(indexedKinds));
    if (options?.browserListed) url.searchParams.set('browserListed', 'true');
    if (options?.approvalStates !== undefined) url.searchParams.set('approvalStates', JSON.stringify(options.approvalStates));
    if (options?.approvalSessionIds !== undefined) url.searchParams.set('approvalSessionIds', JSON.stringify(options.approvalSessionIds));
    if (options?.unclassified) url.searchParams.set('unclassified', String(options.unclassified));
    if (options?.ownerAccountId) url.searchParams.set('ownerAccountId', options.ownerAccountId);
    // Home verifies the signed path against the request it serves, query included and without a path it is mounted under.
    const response = await axios.get(url.toString(), { headers: authorizationHeaders
      ? await authorizationHeaders({ method: 'GET', path: `/v1/artifacts${url.search}` }) : headers(),
      ...(options?.signal ? { signal: options.signal } : {}), validateStatus: () => true });
    options?.signal?.throwIfAborted();
    if (response.status < 200 || response.status >= 300) {
      if (response.data && typeof response.data === 'object'
        && Reflect.get(response.data, 'error') === 'artifact_content_unavailable') {
        throw Object.assign(unavailableBinary(), { status: response.status });
      }
      if (response.status === 404 && response.data && typeof response.data === 'object'
        && Reflect.get(response.data, 'error') === 'artifact_folder_not_found') {
        throw Object.assign(new HttpStatusError(404, 'artifact_folder_not_found'), { code: 'artifact_folder_not_found', status: 404 });
      }
      throw Object.assign(new HttpStatusError(response.status, response.status === 400 ? 'artifact_list_cursor_invalid' : 'artifact_list_failed'), {
        code: response.status === 400 ? 'invalid_cursor' : 'list_failed', status: response.status,
      });
    }
    const data: unknown = response.data;
    requireArtifactSharedFolderListScopeV1(options?.sharedFolderId, data);
    const rows: unknown = filtered && data && typeof data === 'object' ? Reflect.get(data, 'items') : data;
    const hasUnclassified: unknown = filtered && data && typeof data === 'object' ? Reflect.get(data, 'hasUnclassified') : undefined;
    const wireCoverage: unknown = filtered && data && typeof data === 'object' ? Reflect.get(data, 'coverage') : undefined;
    const kindCoverage = wireCoverage === undefined ? undefined : ArtifactKindCoverageV1Schema.parse(wireCoverage);
    if (options?.sharedFolderId !== undefined) requireArtifactKindCoverageV1(kindCoverage);
    if (!Array.isArray(rows) || (filtered && typeof hasUnclassified !== 'boolean')) {
      throw Object.assign(new Error('artifact_list_failed'), { code: 'list_failed', status: response.status });
    }
    const last = rows.at(-1);
    const nextCursor = options?.limit !== undefined && rows.length === options.limit
      && last && typeof last === 'object' && typeof Reflect.get(last, 'id') === 'string' && typeof Reflect.get(last, 'updatedAt') === 'number'
      ? encodeAccountArtifactListCursor({ artifactId: Reflect.get(last, 'id'), updatedAt: Reflect.get(last, 'updatedAt') }) : undefined;
    return { rows: rows as readonly unknown[], nextCursor,
      ...(kindCoverage ? { kindCoverage } : {}),
      ...(typeof hasUnclassified === 'boolean' ? { hasUnclassified } : {}) };
  };
  const fetchStoredHeaders = async (artifactIds: readonly string[], options?: Pick<KeyholdingReadOptions, 'signal' | 'authorizationHeaders'>) => {
    options?.signal?.throwIfAborted();
    const path = '/v1/artifacts/read';
    const body = ArtifactReadHeadersBatchInputV1Schema.parse({ artifactIds, projection: 'headers' });
    const config = { headers: options?.authorizationHeaders
      ? await options.authorizationHeaders({ method: 'POST', path, body }) : headers(),
      ...(options?.signal ? { signal: options.signal } : {}), validateStatus: () => true };
    const response = await axios.post<unknown>(`${resolveServerHttpBaseUrl()}${path}`, body, config);
    options?.signal?.throwIfAborted();
    if (response.data && typeof response.data === 'object' && Reflect.get(response.data, 'error') === 'artifact_content_unavailable')
      throw new ArtifactEncryptionMaterialUnavailableError();
    if (response.status < 200 || response.status >= 300) throw artifactReadHttpError(response.status, response.data,
      options?.authorizationHeaders ? config.headers : undefined);
    const parsed = ArtifactReadHeadersBatchResponseV1Schema.safeParse(response.data);
    if (!parsed.success || parsed.data.items.length !== artifactIds.length
      || parsed.data.items.some((item, index) => item.artifactId !== artifactIds[index]))
      throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    return parsed.data.items;
  };
  const readStoredHeaderItem = (item: Awaited<ReturnType<typeof fetchStoredHeaders>>[number]) => {
    if (!item.ok) {
      if (item.error === 'artifact_not_found') return null;
      if (item.error === 'artifact_content_unavailable' && !item.retryable) throw new ArtifactEncryptionMaterialUnavailableError();
      throw artifactReadHttpError(item.status);
    }
    const stored = parseStoredArtifactHeader(item.artifact);
    if (!stored) throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    return stored;
  };
  const readKeyholdingHeader = async (artifactId: string, options?: KeyholdingReadOptions) => {
    const [item] = await fetchStoredHeaders([artifactId], options);
    const stored = readStoredHeaderItem(item);
    if (!stored) return null;
    const { resource } = await openKeyholdingHeader(stored, options);
    return { ...resource, ...(stored.bodyVersion === undefined ? {}
      : { revision: { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion } }) };
  };
  /** What Home shows of an item this caller may see but holds no key for: its stored kind and the caller's rights, no content. */
  const readLockedDocument = async (artifactId: string, options?: KeyholdingReadOptions) => {
    const [item] = await fetchStoredHeaders([artifactId], options);
    if (!item?.ok || !('availability' in item.artifact)) return null;
    const row = item.artifact;
    return projectArtifactDocumentV1({ artifactId: row.id, header: row.kindHint ? { kind: row.kindHint } : {}, body: null,
      ...readOwnerAccess(row), publicAudience: row.publicAudience, seq: row.seq, createdAt: row.createdAt, updatedAt: row.updatedAt,
      revision: { headerVersion: row.headerVersion, bodyVersion: row.bodyVersion } });
  };
  /** Selected headers use the admitted narrow transport, never a body read or inventory walk. */
  const readHeaders = async (artifactIds: readonly string[], options?: Readonly<{ signal?: AbortSignal; prepareRecipients?: boolean;
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>): Promise<PromiseSettledResult<AccountArtifactHeader | null>[]> => {
    try {
      options?.signal?.throwIfAborted();
      if (artifactIds.length === 0) return [];
      const items = await fetchStoredHeaders(artifactIds, options);
      let admittedMode: Promise<ConnectedServiceAccountEncryptionMode> | undefined;
      const readRecorded = readRecordedShares(options?.signal);
      return await withPredecessorHistory(options, history => Promise.allSettled(items.map(async (item): Promise<AccountArtifactHeader | null> => {
        const stored = readStoredHeaderItem(item);
        if (!stored) return null;
        if (stored.access === 'owner') admittedMode ??= options?.prepareRecipients === false
          ? readPassiveAccountMode(options) : readAccountMode(options);
        const codec = await openStored(stored, undefined, options, admittedMode, history);
        const { header } = openHeader(codec, stored.header, stored.id);
        if (Object.keys(header).length === 0) {
          throw new ArtifactEncryptionMaterialUnavailableError();
        }
        if (options?.prepareRecipients !== false && codec.mode === 'e2ee') {
          await prepare(stored, codec, options?.signal, options?.authorizationHeaders, undefined, readRecorded);
          options?.signal?.throwIfAborted();
          // Recipient repair crosses a write boundary during which the Account can convert.
          await assertOwnerAccountMode(stored, undefined, options);
        }
        options?.signal?.throwIfAborted();
        const provenance = stored.bodyVersion === undefined ? undefined
          : readProvenance(await openProvenanceCodec(stored, history), stored.provenance, stored.id, stored.bodyVersion);
        return { artifactId: stored.id, header: header as Readonly<Record<string, unknown>>,
          ...(provenance ? { provenance } : {}),
          ...(stored.ownerDisplayName === undefined ? {} : { ownerDisplayName: stored.ownerDisplayName }),
          ...projectOwnerAccess(stored), publicAudience: stored.publicAudience,
          ...(stored.sharedTeamIds === undefined ? {} : { sharedTeamIds: stored.sharedTeamIds }),
          headerVersion: stored.headerVersion, ...(stored.bodyVersion === undefined ? {} : { bodyVersion: stored.bodyVersion }),
          seq: stored.seq, createdAt: stored.createdAt, updatedAt: stored.updatedAt };
      })));
    } catch (reason) {
      return artifactIds.map(() => ({ status: 'rejected', reason }));
    }
  };
  /** What the item's own encrypted header says. Null for a Plain item, or one this computer can't open. */
  const openSealedHeader = async (artifactId: string, signal?: AbortSignal) => {
    const stored = readStoredHeaderItem((await fetchStoredHeaders([artifactId], { signal }))[0]);
    if (!stored || stored.encryptionMode === 'plain') return null;
    try {
      const codec = await openCodec(contentCredentials, stored.dataEncryptionKey, stored.encryptionMode, artifactDataKeyOpeningPurposesV1(stored.kindHint));
      const opened = openForSealing(codec, null, stored);
      return opened && codec.mode === 'e2ee' ? { ...opened, dataKey: codec.dataKey } : null;
    }
    catch (error) { if (error instanceof ArtifactEncryptionMaterialUnavailableError) return null; throw error; }
  };
  const createHeaderReader = (options?: Parameters<typeof readHeaders>[1]) => async (artifactId: string): Promise<AccountArtifactHeader | null> => {
    const [result] = await readHeaders([artifactId], options);
    if (!result) throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  };
  // Header discovery and selected details share the same mode/envelope projection.
  const projectHeaderPage = async (rows: readonly unknown[], options: Readonly<{ includeBody?: boolean; includeProvenance?: boolean; signal?: AbortSignal;
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>,
    timing: { accountModeMs: number; codecMs: number },
    readAccountMode: (() => Promise<ConnectedServiceAccountEncryptionMode>) | undefined, history: ResourceDataKeyHistory): Promise<AccountArtifactHeader[]> => {
    const items: AccountArtifactHeader[] = [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const raw = rows[rowIndex];
      // MITIGATION: Inbox notice discovery still opens coarse-other headers.
      // N1-L3/Artifact query ownership must narrow that source before removing
      // fairness for publisher filesystem reads, lease HTTP and cancellation.
      if ((rowIndex & 15) === 0) await yieldToEventLoop();
      options.signal?.throwIfAborted();
      if (!raw || typeof raw !== 'object') continue;
      const value = raw as Record<string, unknown>;
      let admitted: ReturnType<typeof admitListRow>;
      // A row this CLI cannot read never fails its neighbours; the page reports partial coverage.
      try { admitted = admitListRow(value); } catch { continue; }
      if (admitted.locked) {
        const row = admitted.row;
        items.push({ artifactId: row.id, ...admitted.ownerAccess,
          ownerDisplayName: row.ownerDisplayName, sharedTeamIds: row.sharedTeamIds,
          publicAudience: row.publicAudience, availability: row.availability, sharedWithTeamScope: row.sharedWithTeamScope, header: {},
          headerVersion: row.headerVersion, bodyVersion: row.bodyVersion,
          ...(row.storedSizeBytes === undefined ? {} : { storedSizeBytes: row.storedSizeBytes }),
          seq: row.seq, createdAt: row.createdAt, updatedAt: row.updatedAt });
        continue;
      }
      if (typeof value.id !== 'string' || typeof value.header !== 'string' || typeof value.dataEncryptionKey !== 'string') continue;
      const headerVersion = readNonnegativeSafeInteger(value.headerVersion);
      const seq = readNonnegativeSafeInteger(value.seq);
      const createdAt = readNonnegativeSafeInteger(value.createdAt);
      const updatedAt = readNonnegativeSafeInteger(value.updatedAt);
      if (headerVersion === null || seq === null || createdAt === null || updatedAt === null) continue;
      const access = admitted.access;
      let codec: Codec;
      let header: unknown;
      try {
        codec = await openStored({ ...access, dataEncryptionKey: value.dataEncryptionKey,
          ...(typeof value.kindHint === 'string' ? { kindHint: value.kindHint } : {}) }, timing, { signal: options.signal },
          access.access === 'owner' ? readAccountMode?.() : undefined, history);
      } catch (error) {
        // openStored checks the persisted Account mode first. Missing Account
        // material stays request-wide; a failed per-record envelope does not.
        if (error instanceof ArtifactEncryptionMaterialUnavailableError && contentCredentials.encryption) continue;
        throw error;
      }
      try {
        header = openHeader(codec, value.header, value.id).header;
      } catch (error) {
        // An unopened header cannot be classified as a Workflow or another kind.
        if (error instanceof ArtifactEncryptionMaterialUnavailableError) continue;
        throw error;
      }
      if (!header || typeof header !== 'object' || Array.isArray(header)) continue;
      try { requireOwnWorkflowQuestion(codec, value.id, header as Readonly<Record<string, unknown>>); }
      catch (error) { if (error instanceof ArtifactEncryptionMaterialUnavailableError) continue; throw error; }
      const knownBodyVersion = readNonnegativeSafeInteger(value.bodyVersion);
      let content: Pick<AccountArtifactHeader, 'body' | 'bodyVersion' | 'provenance'> = knownBodyVersion === null ? {} : { bodyVersion: knownBodyVersion };
      if (options.includeProvenance !== false && knownBodyVersion !== null) {
        const provenance = readProvenance(await openProvenanceCodec({ encryptionMode: access.encryptionMode,
          provenanceDataEncryptionKey: typeof value.provenanceDataEncryptionKey === 'string' ? value.provenanceDataEncryptionKey : null }, history),
          typeof value.provenance === 'string' ? value.provenance : null, value.id, knownBodyVersion);
        if (provenance) content = { ...content, provenance };
      }
      if (options?.includeBody) {
        const bodyVersion = readNonnegativeSafeInteger(value.bodyVersion);
        if (typeof value.body === 'string' && bodyVersion !== null) {
          try {
            const body = decodeBody(codec, value.body);
            requireBodyForArtifactKind(header as Readonly<Record<string, unknown>>, body);
            content = { ...content, body, bodyVersion };
          } catch (error) {
            if (!(error instanceof ArtifactEncryptionMaterialUnavailableError)
              && (!error || typeof error !== 'object' || Reflect.get(error, 'code') !== 'artifact_content_unavailable')) throw error;
            content = { ...content, bodyVersion };
          }
        }
      }
      items.push({ artifactId: value.id, header: header as Readonly<Record<string, unknown>>,
        ...content, ...admitted.facts, ...projectOwnerAccess(access),
        headerVersion, seq, createdAt, updatedAt });
    }
    return items;
  };
  /** A page shares one history lease across its rows. */
  const projectHeaderRows = (rows: readonly unknown[], options: Parameters<typeof projectHeaderPage>[1],
    timing: Parameters<typeof projectHeaderPage>[2], readAccountMode?: Parameters<typeof projectHeaderPage>[3]) =>
    withPredecessorHistory(options, history => projectHeaderPage(rows, options, timing, readAccountMode, history));
  /** The admitted editor reuses the item's data key for content. Delivery still requires a current copy. */
  const withContentEditHistory = <T>(stored: StoredArtifact, options: Parameters<typeof openStoredForWrite>[1],
    use: (history?: ResourceDataKeyHistory) => Promise<T>): Promise<T> =>
    stored.access !== 'owner' && stored.encryptionMode === 'e2ee' && hasResourceAccessLevelV1(stored.access, 'edit')
      ? withPredecessorHistory(options, use) : use();
  const openContentEditBasis = (stored: StoredArtifact, options: Parameters<typeof openStoredForWrite>[1],
    history?: ResourceDataKeyHistory) => history
    ? openStored(stored, undefined, options, undefined, history).then(codec => ({ stored, codec }))
    : openStoredForWrite(stored, options);
  const prepareUpdateContent = async (input: UpdateInput, storedBasis?: StoredArtifact, openedCodec?: Codec) => {
    input.signal?.throwIfAborted();
    if (input.memoryDecisionSource && typeof input.body !== 'string')
      return { ok: false, errorCode: 'memory_decision_source_unsupported', error: 'memory_decision_source_unsupported' } as const;
    // Mutation-only authority never selects an encrypted read envelope. A host
    // admitting the same Account may explicitly authorize both reads and writes.
    const basis = storedBasis ?? await fetchStored(input.artifactId, input.signal, input.authorizationHeaders);
    if (!basis) return input.crewMutation
      ? { ok: false, errorCode: 'crew_not_found', error: 'crew_not_found' } as const
      : { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
    const options = { signal: input.signal, authorizationHeaders: input.authorizationHeaders, allowHostedDeploymentRead: false };
    return await withContentEditHistory(basis, options, async history => {
      const { stored, codec } = openedCodec ? { stored: basis, codec: openedCodec }
        : await openContentEditBasis(basis, options, history);
      const current = openHeader(codec, stored.header, stored.id);
      const currentHeader = ArtifactHeaderMetadataV1Schema.safeParse(current.header);
      if (!currentHeader.success) throw new ArtifactEncryptionMaterialUnavailableError();
      const prepared = input.crewMutation ? prepareCrewArtifactUpdateV1({
        current: currentHeader.data, authored: input.header,
      }) : { ok: true as const, header: input.header };
      if (!prepared.ok) return prepared;
      const authoredHeader = keepWorkflowQuestionRunV1(currentHeader.data, keepArtifactProjectSourceV1(currentHeader.data, prepared.header));
      const requestedContent = input.binary === undefined
        ? input.body === undefined ? undefined : { body: input.body }
        : { binary: input.binary };
      if (requestedContent) await validateHtmlContent(authoredHeader, requestedContent, input.artifactId, input.signal);
      const content = requestedContent ? await prepareWriteContent(codec, requestedContent) : undefined;
      const contentBody = content ? content.body : decodeBody(codec, stored.body);
      if (!content && isArtifactHtmlHeaderV1(authoredHeader)) {
        if (contentBody === null) throw Object.assign(new Error('artifact_html_content_invalid'), { code: 'artifact_html_content_invalid' });
        await validateHtmlContent(authoredHeader, { body: contentBody }, input.artifactId, input.signal);
      }
      requireBodyForArtifactKind(authoredHeader, contentBody);
      input.signal?.throwIfAborted();
      const context = await sharedWriteContext(stored, currentHeader.data, authoredHeader, input.signal, contentBody, input.authorizationHeaders);
      const nextHeader = withArtifactExcerptV1(prepareArtifactHeaderForBodyV1(authoredHeader, contentBody, context), contentBody);
      const header = encodeHeader(codec, stored.id, nextHeader, keepSealedFor(stored, current.sealedFor));
      const kind = await writeKind(nextHeader, stored.kindHint);
      const revisionWire = { updateOperationId: randomUUID(), header,
        ...(input.reviewMetadata ? { reviewMetadata: input.reviewMetadata } : {}),
        ...(kind === undefined ? {} : { kind, ...(artifactKindCarriesApprovalSessionHintV1(nextHeader.kind)
          ? deriveApprovalArtifactQueryHintsV1(nextHeader) : {}) }) };
      if (!content) {
        return { ok: true, stored, codec, blob: undefined, header, body: stored.body, nextHeader, contentBody, kind,
          provenance: undefined, wire: { ...revisionWire, expectedMetadataRevision: input.expectedRevision }, afterCommit: async () => {
            if (input.prepareRecipients) await prepare({ ...stored, header }, codec, input.signal, input.authorizationHeaders,
              undefined, undefined, readReceiptOwner(input.receiptEnvironmentOwner));
          } } as const;
      }
      const blob: ArtifactBlobWriteV1 | null | undefined = content.blob
        ?? (ArtifactBlobReferenceV1Schema.safeParse(decodeBody(codec, stored.body)).success ? null : undefined);
      const body = codec.encode({ body: content.body });
      const provenanceCodec = cannotOpenAuthorNote ? null : await openProvenanceCodec(stored, history);
      const source = cannotOpenAuthorNote ? undefined : readProvenance(provenanceCodec, stored.provenance, stored.id, stored.bodyVersion)?.source;
      const provenance = await writeProvenance({ artifactId: input.artifactId, header: nextHeader, bodyVersion: input.expectedRevision.bodyVersion + 1,
        savedBy: input.savedBy, source, sealedFor: current.sealedFor, signal: input.signal,
        mutationAuthorizationHeaders: input.mutationAuthorizationHeaders, authorizationHeaders: input.authorizationHeaders }, stored, codec, provenanceCodec);
      const approval = approvalArtifactBodyMatchesHeaderV1(nextHeader, typeof content.body === 'string' ? content.body : null);
      const transcriptVisualPublication = readApprovalTranscriptVisualPublicationV1({ artifactId: input.artifactId, approval });
      const wire = { ...revisionWire, ...(transcriptVisualPublication ? { transcriptVisualPublication } : {}),
        body, expectedHeaderVersion: input.expectedRevision.headerVersion,
        expectedBodyVersion: input.expectedRevision.bodyVersion, ...provenance.wire };
      return { ok: true, stored, codec, blob, header, body, nextHeader, contentBody: content.body, kind, provenance, wire, afterCommit: async () => {
        await provenance.prepareRecipients?.(header);
        if (input.prepareRecipients) await prepare({ ...stored, header, provenance: provenance.wire.provenance ?? stored.provenance,
          provenanceDataEncryptionKey: provenance.wire.provenanceDataEncryptionKey ?? stored.provenanceDataEncryptionKey },
          codec, input.signal, input.authorizationHeaders, undefined, undefined, readReceiptOwner(input.receiptEnvironmentOwner));
      } } as const;
    });
  };
  const executeUpdate = async (input: UpdateInput, storedBasis?: StoredArtifact, openedCodec?: Codec, reuseAdmission = false) => {
    const prepared = await prepareUpdateContent(input, storedBasis, openedCodec);
    if (!prepared.ok) return prepared;
    const { stored, blob, header, body, kind, provenance, wire } = prepared;
    let attempt;
    let writeAttempts = 0;
    try {
      // Identical bytes and expected versions fence a replay after a lost acknowledgement.
      attempt = await retryArtifactUpdateRequest(async () => {
        input.signal?.throwIfAborted();
        if (input.beforeWrite) await input.beforeWrite();
        // A retained handle starts a new operation; a fresh open or bounded callback already admitted this one.
        if (openedCodec && !reuseAdmission) await assertOwnerAccountMode(stored, undefined,
          { signal: input.signal, authorizationHeaders: input.authorizationHeaders });
        input.signal?.throwIfAborted();
        writeAttempts += 1;
        let result;
        const authorize = input.mutationAuthorizationHeaders ?? input.authorizationHeaders;
        const authorityHeader = input.authorityCeiling ? { [AUTHORITY_CEILING_HEADER_V1]: input.authorityCeiling } : {};
        let requestHeaders: Record<string, string>;
        if (blob?.content && provenance) {
          const uploadBody = Buffer.from(encodeArtifactUploadFrameV1({
            kind: 'update', updateOperationId: wire.updateOperationId, artifactId: input.artifactId, blobId: blob.blobId, header, body, ...provenance.wire,
            ...(kind === undefined ? {} : { artifactKind: kind }),
            expectedHeaderVersion: input.expectedRevision.headerVersion, expectedBodyVersion: input.expectedRevision.bodyVersion,
          }, blob.content));
          requestHeaders = authorize
            ? await authorize({ method: 'POST', path: ARTIFACT_UPLOAD_PATH_V1, body: uploadBody })
            : headers();
          result = await axios.post(`${resolveServerHttpBaseUrl()}${ARTIFACT_UPLOAD_PATH_V1}`, uploadBody, {
            headers: { ...requestHeaders, ...authorityHeader, 'Content-Type': ARTIFACT_UPLOAD_CONTENT_TYPE_V1 },
            ...(input.signal ? { signal: input.signal } : {}), validateStatus: () => true,
          });
        } else {
          const endpoint = input.memoryDecisionSource ? '/memory-decision' : blob !== undefined ? '/content/binary' : '';
          const query = !endpoint && input.approvalProfileRulesChange
            ? `?${ARTIFACT_APPROVAL_PROFILE_RULES_CHANGE_QUERY_V1}=${input.approvalProfileRulesChange}` : '';
          const path = `/v1/artifacts/${encodeURIComponent(input.artifactId)}${endpoint}${query}`;
          const requestBody = {
            ...wire,
            ...(input.memoryDecisionSource ? { memoryDecisionSource: input.memoryDecisionSource } : {}),
            ...(blob !== undefined ? { blob } : {}),
          };
          requestHeaders = authorize
            ? await authorize({ method: 'POST', path, body: requestBody })
            : headers();
          result = await axios.post(`${resolveServerHttpBaseUrl()}${path}`, requestBody, {
            headers: { ...requestHeaders, ...authorityHeader }, ...(input.signal ? { signal: input.signal } : {}), validateStatus: () => true,
          });
        }
        const refusal = readWriteFailure(result);
        if ((result.status === 401 || result.status === 403) && authorize && !refusal) {
          const failure = projectUnsignedHomeAuthorizationHttpFailure(result.status);
          throw Object.assign(createHttpStatusError(result.status, failure.error, failure.errorCode), { cause: failure });
        }
        if (result.status >= 500 && !refusal) {
          const storageError = result.status === 503 ? readArtifactStorageFailureCode(result.data?.error) : null;
          throw createHttpStatusError(result.status, storageError ?? 'artifact_update_unavailable', storageError ?? undefined);
        }
        return { response: result, refusal };
      });
    } catch (error) {
      if (error instanceof HttpStatusError && (readHttpStatus(error) ?? 0) >= 500) {
        const storageError = readArtifactStorageFailureCode('code' in error ? error.code : undefined);
        if (storageError) return { ok: false, errorCode: storageError, error: storageError } as const;
        return { ok: false, errorCode: 'update_failed', error: 'artifact_update_failed' } as const;
      }
      throw error;
    }
    const { response, refusal } = attempt;
    if (refusal) return refusal;
    const sourceError = MemoryDecisionSourceErrorCodeV1Schema.safeParse(response.data?.error);
    if ((response.status < 200 || response.status >= 300) && sourceError.success)
      return { ok: false, errorCode: sourceError.data, error: sourceError.data } as const;
    if (response.status === 404 && input.memoryDecisionSource && response.data?.error !== 'Artifact not found')
      return { ok: false, errorCode: 'memory_decision_source_unsupported', error: 'memory_decision_source_unsupported' } as const;
    if (response.status === 404) return { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
    if (response.status < 200 || response.status >= 300) return { ok: false, errorCode: 'update_failed', error: 'artifact_update_failed' } as const;
    if (response.data?.success === false && response.data?.error === 'version-mismatch') {
      // A later conflict cannot disprove an earlier attempt's lost commit acknowledgement.
      const currentHeaderVersion: unknown = response.data.currentHeaderVersion;
      const currentBodyVersion: unknown = response.data.currentBodyVersion;
      return { ok: false, errorCode: 'version_mismatch', error: 'artifact_version_mismatch',
        details: { operation: 'artifact.update', artifactId: input.artifactId,
          expectedRevision: { headerVersion: input.expectedRevision.headerVersion, bodyVersion: input.expectedRevision.bodyVersion },
          actualRevision: { headerVersion: typeof currentHeaderVersion === 'number' ? currentHeaderVersion : null,
            bodyVersion: typeof currentBodyVersion === 'number' ? currentBodyVersion : null } },
        ...(writeAttempts === 1 ? { writeCommitted: false as const } : {}) } as const;
    }
    if (response.data?.success === true) await prepared.afterCommit();
    return response.data?.success === true
      ? { ok: true, revision: readAcknowledgedRevision(response.data), prepared } as const
      : { ok: false, errorCode: 'update_failed', error: 'artifact_update_failed' } as const;
  };
  const update = async (input: UpdateInput, storedBasis?: StoredArtifact, openedCodec?: Codec,
    reuseAdmission = false): Promise<AccountArtifactUpdateResult> => {
    const res = await executeUpdate(input, storedBasis, openedCodec, reuseAdmission);
    return res.ok ? { ok: true, revision: res.revision } as const : res;
  };
  const prepareJsonUpdate = async (input: UpdateInput, storedBasis?: StoredArtifact,
    openedCodec?: Codec): Promise<AccountArtifactPreparedJsonUpdate> => {
    const prepared = await prepareUpdateContent(input, storedBasis, openedCodec);
    if (!prepared.ok) return prepared;
    if (prepared.blob !== undefined || input.memoryDecisionSource) {
      return { ok: false, errorCode: 'unsupported_artifact_update', error: 'unsupported_artifact_update' } as const;
    }
    return { ok: true, artifactId: input.artifactId,
      mutation: ArtifactJsonUpdateHttpInputV1Schema.parse(prepared.wire),
      assertCurrent: async () => {
        input.signal?.throwIfAborted();
        if (input.beforeWrite) await input.beforeWrite();
        await assertOwnerAccountMode(prepared.stored, undefined, { signal: input.signal, authorizationHeaders: input.authorizationHeaders });
        input.signal?.throwIfAborted();
      },
      afterCommit: prepared.afterCommit,
    } as const;
  };
  const buildUpdateHandle = (
    stored: StoredArtifact,
    codec: Codec,
    artifact: AccountArtifact,
    options?: Parameters<typeof projectStoredArtifact>[1],
  ): AccountArtifactUpdateHandle => {
    const assertAssociatedResource = (input: Readonly<{ artifactId: string; expectedRevision: AccountArtifactRevision }>) => {
      options?.signal?.throwIfAborted();
      if (input.artifactId !== stored.id || input.expectedRevision.headerVersion !== stored.headerVersion
        || input.expectedRevision.bodyVersion !== stored.bodyVersion) throw new ArtifactEncryptionMaterialUnavailableError();
    };
    return {
      artifact,
      storageMode: codec.mode,
      /** Reuse this operation's admitted bytes/key; commit still checks current Account mode. */
      prepareJsonUpdate: (content) =>
        prepareJsonUpdate({ ...content, artifactId: stored.id,
          expectedRevision: { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion },
          ...(options?.signal ? { signal: options.signal } : {}),
          ...(options?.authorizationHeaders ? { authorizationHeaders: options.authorizationHeaders } : {}) }, stored, codec),
      sealArtifactJsonBody: body => {
        options?.signal?.throwIfAborted();
        return codec.encode({ body });
      },
      /** The admitted resource supplies its mode/key, never the recipient Account's codec. */
      openAssociatedContent: (input): unknown => {
        assertAssociatedResource(input);
        if (input.content.t === 'plain') {
          if (codec.mode !== 'plain') throw new ArtifactEncryptionMaterialUnavailableError();
          return input.content.v;
        }
        if (codec.mode !== 'e2ee') throw new ArtifactEncryptionMaterialUnavailableError();
        const opened = codec.decode(input.content.c);
        if (opened === null) throw new ArtifactEncryptionMaterialUnavailableError();
        return opened;
      },
      sealAssociatedContent: (input): ArtifactAssociatedStoredContent => {
        assertAssociatedResource(input);
        return codec.mode === 'plain' ? { t: 'plain', v: input.value } : { t: 'encrypted', c: codec.encode(input.value) };
      },
      /** Associated records use this admitted resource key for private equality as well as content. */
      associatedContentCommitment: (domain, components): string => codec.mode === 'plain'
        ? computeCanonicalDomainSeparatedDigest(domain, [stored.id, ...components])
        : computeCanonicalDomainSeparatedKeyedDigest(codec.dataKey!, domain, [stored.id, ...components]),
      update: async (content) => {
        const res = await executeUpdate({ ...content,
          artifactId: stored.id, expectedRevision: { headerVersion: stored.headerVersion, bodyVersion: stored.bodyVersion },
          ...(options?.signal ? { signal: options.signal } : {}),
          ...(options?.authorizationHeaders ? { authorizationHeaders: options.authorizationHeaders } : {}) }, stored, codec);
        if (!res.ok) return res;
        const { provenance } = res.prepared;
        if (!provenance) throw new Error('Artifact revision update had no body');
        if (carriedAskExpectation?.artifactId === stored.id) {
          carriedAskExpectation = { artifactId: stored.id, headerVersion: res.revision.headerVersion,
            bodyVersion: res.revision.bodyVersion, bodySha256: computeOpenedTargetActionAskBodyDigestV1(res.prepared.body) };
        }
        const nextStored: StoredArtifact = {
          ...stored,
          header: res.prepared.header,
          body: res.prepared.body,
          headerVersion: res.revision.headerVersion,
          bodyVersion: res.revision.bodyVersion,
          seq: stored.seq + 1,
          updatedAt: Date.now(),
          provenance: provenance.wire.provenance ?? null,
          ...(provenance.wire.provenanceDataEncryptionKey !== undefined
            ? { provenanceDataEncryptionKey: provenance.wire.provenanceDataEncryptionKey } : {}),
          ...(provenance.wire.expectedOwnerContentPublicKeyFingerprint
            ? { expectedOwnerContentPublicKeyFingerprint: provenance.wire.expectedOwnerContentPublicKeyFingerprint } : {}),
        };
        const { provenance: _prevProvenance, ...artifactBase } = artifact;
        const nextArtifact: AccountArtifact = {
          ...artifactBase,
          header: res.prepared.nextHeader,
          body: res.prepared.contentBody,
          ...(provenance.decoded ? { provenance: provenance.decoded } : {}),
          revision: res.revision,
          seq: nextStored.seq,
          updatedAt: nextStored.updatedAt,
        };
        return { ok: true as const, revision: res.revision, next: buildUpdateHandle(nextStored, res.prepared.codec, nextArtifact, options) };
      },
    };
  };
  const readUpdateBasis = async (artifactId: string, options?: Parameters<typeof projectStoredArtifact>[1],
    readBasis = readStoredArtifact) => {
    const basis = await readBasis(artifactId, options);
    if (!basis) return null;
    return await withContentEditHistory(basis, options, async history => {
      const { stored, codec } = await timeWebLatencyPhase('artifact.read.open', () => openContentEditBasis(basis, options, history));
      const artifact = await projectStoredArtifact(stored, options, codec, history);
      return { stored, codec, artifact };
    });
  };
  /** One creation body; writeNotice passes the notice id it already derived, so creation never derives it twice. */
  const create = async (input: Readonly<{ includeAcknowledgedContent?: boolean; creationSource?: string; artifactId?: string; idScope?: ArtifactIdScopeV1; noticeAccountId?: string; owner?: ArtifactOwnerV1; header: Readonly<Record<string, unknown>>; reviewMetadata?: ReviewMetadataWriteV1; savedBy?: ArtifactSavedByV1 | null; source?: ArtifactWorkspaceSourceV1; memoryDecisionSource?: CoordinationMessageRefV1; signal?: AbortSignal; beforeWrite?: () => void | Promise<void>; authorizationHeaders?: ArtifactRequestAuthorizationHeaders; prepareRecipients?: boolean; receiptEnvironmentOwner?: ArtifactOwnerV1; sealAsOwner?: false }> & ArtifactWriteContent, noticeSourceId?: string): Promise<AccountArtifactCreateResult> => {
    input.signal?.throwIfAborted();
    if (input.memoryDecisionSource && typeof input.body !== 'string')
      throw Object.assign(new Error('memory_decision_source_unsupported'), { code: 'memory_decision_source_unsupported' });
    const mode = await readAccountMode({ signal: input.signal, authorizationHeaders: input.authorizationHeaders });
    let createOwnerSealRecipient: ReturnType<typeof readOwnerSealRecipient> | undefined;
    const readCreateOwnerSealRecipient = () => createOwnerSealRecipient ??= readOwnerSealRecipient(input.signal, input.authorizationHeaders);
    if (params.reviewKey && (mode !== 'e2ee' || input.header.kind !== REVIEW_ARTIFACT_KIND_V1
      || (params.reviewKey.artifactId !== undefined && (input.artifactId !== params.reviewKey.artifactId
        || !isReviewArtifactHeaderV1(input.header, params.reviewKey.artifactId)))))
      throw new ArtifactEncryptionMaterialUnavailableError();
    const questions = isApprovalArtifactKindV1(input.header.kind) ? params.workflowQuestions : undefined;
    // The Home names the Account mode. The guest's device already chose encryption when it sent this key.
    if (questions && (mode !== 'e2ee' || !input.artifactId)) throw new ArtifactEncryptionMaterialUnavailableError();
    const receipts = params.deploymentReceipts;
    if (receipts && (mode !== 'e2ee' || !input.artifactId || input.header.kind !== DEPLOYMENT_RECEIPT_ARTIFACT_KIND_V1))
      throw new ArtifactEncryptionMaterialUnavailableError();
    const codec = params.reviewKey
      ? codecForArtifactDataKey(params.reviewKey.dataKey, params.reviewKey.dataEncryptionKey)
      : await createCodec({ credentials: contentCredentials, mode,
        ...(receipts && input.artifactId ? { dataKey: deriveReceiptDataKey(receipts, input.artifactId) } : {}),
        ...(questions && input.artifactId ? { dataKey: deriveQuestionDataKey(questions.key, input.artifactId) } : {}),
        purpose: resolveArtifactDataKeyPurposeV1(input.header.kind),
        sealAsOwner: input.sealAsOwner !== false
          && (!input.owner || (input.owner.kind === 'account' && input.owner.accountId === contentAccountId)) && (input.header.kind === WORKFLOW_DEFINITION_ARTIFACT_KIND_V1 || input.header.kind === REVIEW_ARTIFACT_KIND_V1
          || input.header.kind === DEPLOYMENT_ENVIRONMENT_ARTIFACT_KIND_V1 || input.header.kind === DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1),
        readAccountRecipient: readCreateOwnerSealRecipient });
    let artifactId: string;
    let idScope = input.idScope;
    if (input.header.kind === ACCOUNT_NOTICE_ARTIFACT_KIND_V1 || input.noticeAccountId !== undefined) {
      const notice = readAccountNoticeArtifactV1({ header: input.header, body: input.body });
      const accountId = contentAccountId;
      if (!notice || notice.status !== 'open' || !input.noticeAccountId || input.artifactId !== undefined) {
        throw Object.assign(new Error('notice_identity_unavailable'), { code: 'notice_identity_unavailable' });
      }
      if (!accountId || accountId !== input.noticeAccountId) {
        throw Object.assign(new Error('notice_account_scope_mismatch'), { code: 'notice_account_scope_mismatch' });
      }
      const occurrence = accountNoticeOccurrence(accountId, notice);
      artifactId = noticeSourceId
        ?? await withSourceIdKey(codec.mode, key => derivePrivateArtifactSourceIdV1(occurrence, key), input);
      // `writeNotice` passes the id of a notice it has just looked for in the whole list.
      if (await fetchStored(artifactId, input.signal)
        || noticeSourceId === undefined && await findRetainedNotice(accountId, occurrence, codec.mode, input.signal)) {
        throw Object.assign(new Error('conflict'), { code: 'conflict' });
      }
    } else if (input.creationSource !== undefined) {
      if (!contentAccountId) throw Object.assign(new Error('artifact_content_unavailable'), { code: 'artifact_content_unavailable' });
      const { creationSource } = input;
      ({ artifactId, idScope } = await withSourceIdKey(codec.mode,
        key => deriveAccountPrivateArtifactCreateIdentityV1(contentAccountId, creationSource, key), input));
    } else artifactId = input.artifactId ?? randomUUID();
    await validateHtmlContent(input.header, input, artifactId, input.signal);
    const content = await prepareWriteContent(codec, input);
    requireBodyForArtifactKind(input.header, content.body);
    input.signal?.throwIfAborted();
    const authoredHeader = questions ? nameWorkflowQuestionRunV1(input.header, questions.run) : input.header;
    const nextHeader = withArtifactExcerptV1(prepareArtifactHeaderForBodyV1(authoredHeader, content.body), content.body);
    const sealedTeam = input.owner?.kind === 'team' && codec.mode === 'e2ee' ? input.owner : undefined;
    const ownerAccountId = input.owner?.kind === 'account' ? input.owner.accountId : contentAccountId;
    const header = encodeHeader(codec, artifactId, nextHeader, sealedTeam ? { teamId: sealedTeam.teamId } : ownerAccountId ? { ownerAccountId } : null);
    const kind = await writeKind(nextHeader);
    const body = codec.encode({ body: content.body });
    const privateMetadata = await writeProvenance({ artifactId, header: nextHeader, bodyVersion: 1, savedBy: input.savedBy, source: input.source, signal: input.signal, authorizationHeaders: input.authorizationHeaders,
      readOwnerSealRecipient: readCreateOwnerSealRecipient, ...(sealedTeam ? { initializeTeamKey: true } : {}) }, undefined, codec);
    const provenance = privateMetadata.wire;
    let recipientKeyEnvelopes: Awaited<ReturnType<typeof sealArtifactRecipientKeyEnvelopesV1>> | undefined;
    if (sealedTeam && codec.mode === 'e2ee') {
      // The Team's current members get their keys with the item, so none of them starts with a locked one.
      const url = `${resolveServerHttpBaseUrl()}${TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1}?${new URLSearchParams({ teamId: sealedTeam.teamId })}`;
      const census = TeamArtifactCreateRecipientsResponseV1Schema.parse(requireAccessResponse(await axios.get(url,
        await authorizedArtifactRequestConfig(url, 'GET', input.signal, input.authorizationHeaders))));
      if (census.teamId !== sealedTeam.teamId) throw new ArtifactEncryptionMaterialUnavailableError();
      recipientKeyEnvelopes = await sealArtifactRecipientKeyEnvelopesV1({
        // The person creates the item for this Team; the Home owns who is in it.
        admits: () => true, actor: sealActor, dataKey: codec.dataKey, provenanceDataKey: privateMetadata.provenanceDataKey,
        recipients: census.recipients, homeId: await resolveHomeId(input.signal) ?? undefined, randomBytes: getRandomBytes,
        contentPurpose: resolveArtifactDataKeyPurposeV1(nextHeader.kind) });
    }
    const ownership = { ...(input.owner ? { owner: input.owner } : {}), ...(recipientKeyEnvelopes ? { recipientKeyEnvelopes } : {}) };
    // Host-owned admission is rechecked after preparation's last await and
    // immediately before the first HTTP write. It is never a persisted field.
    if (input.beforeWrite) await input.beforeWrite();
    input.signal?.throwIfAborted();
    const path = content.blob?.content ? ARTIFACT_UPLOAD_PATH_V1
      : `/v1/artifacts${input.memoryDecisionSource ? '/memory-decision/create' : content.blob ? '/content/binary' : ''}`;
    const requestBody = content.blob?.content ? Buffer.from(encodeArtifactUploadFrameV1({
        kind: 'create', artifactId, blobId: content.blob.blobId, header, body, dataEncryptionKey: codec.dataEncryptionKey, ...provenance, ...ownership,
        ...(codec.recipientFingerprint ? { expectedOwnerContentPublicKeyFingerprint: codec.recipientFingerprint } : {}),
        ...(kind === undefined ? {} : { artifactKind: kind }),
      }, content.blob.content)) : {
      id: artifactId, header, body, dataEncryptionKey: codec.dataEncryptionKey, ...provenance, ...ownership,
      ...(codec.recipientFingerprint ? { expectedOwnerContentPublicKeyFingerprint: codec.recipientFingerprint } : {}),
      ...(input.reviewMetadata ? { reviewMetadata: input.reviewMetadata } : {}),
      ...(idScope === undefined ? {} : { idScope }),
      ...(kind === undefined ? {} : { kind, ...(artifactKindCarriesApprovalSessionHintV1(nextHeader.kind)
        ? deriveApprovalArtifactQueryHintsV1(nextHeader) : {}) }),
      ...(input.memoryDecisionSource ? { memoryDecisionSource: input.memoryDecisionSource } : {}),
      ...(content.blob ? { blob: content.blob } : {}),
    };
    const requestHeaders = input.authorizationHeaders
      ? await input.authorizationHeaders({ method: 'POST', path, body: requestBody }) : headers();
    const response = await axios.post(`${resolveServerHttpBaseUrl()}${path}`, requestBody, {
      headers: { ...requestHeaders, ...(content.blob?.content ? { 'Content-Type': ARTIFACT_UPLOAD_CONTENT_TYPE_V1 } : {}) },
      ...(input.signal ? { signal: input.signal } : {}), validateStatus: () => true });
    const refusal = readWriteFailure(response);
    if (refusal) throw createActionExecuteFailureError(refusal);
    const sourceError = MemoryDecisionSourceErrorCodeV1Schema.safeParse(response.data?.error);
    if ((response.status < 200 || response.status >= 300) && sourceError.success)
      throw createActionExecuteFailureError({ ok: false, errorCode: sourceError.data, error: sourceError.data, effectAttempted: false });
    if (response.status === 404 && input.memoryDecisionSource)
      throw createActionExecuteFailureError({ ok: false, errorCode: 'memory_decision_source_unsupported', error: 'memory_decision_source_unsupported', effectAttempted: false });
    if (response.status < 200 || response.status >= 300) {
      if ((response.status === 401 || response.status === 403) && input.authorizationHeaders) {
        const failure = projectUnsignedHomeAuthorizationHttpFailure(response.status);
        throw Object.assign(createHttpStatusError(response.status, failure.error, failure.errorCode), { cause: failure });
      }
      // Home says why this Account may not create for the Team.
      const refused = input.owner ? ArtifactAccessErrorCodeV1Schema.safeParse(response.data?.error) : null;
      if (refused?.success) throw createActionExecuteFailureError({ ok: false, errorCode: refused.data, error: refused.data, effectAttempted: false });
      // Only published storage codes may cross this boundary. Retain status
      // without carrying Axios request headers or arbitrary server content.
      const storageError = response.status === 503 ? readArtifactStorageFailureCode(response.data?.error) : null;
      throw createHttpStatusError(response.status, storageError ?? (response.status === 409 ? 'artifact_create_conflict' : 'artifact_create_failed'),
        storageError ?? (response.status === 409 ? 'conflict' : 'create_failed'));
    }
    if (response.data?.id !== artifactId) {
      throw Object.assign(new Error('artifact_content_unavailable'), { code: 'artifact_content_unavailable' });
    }
    // A Home that ignored the Team would have stored a personal item. Say so instead of returning it as the Team's.
    if (input.owner?.kind === 'team' && !isDeepStrictEqual(readOwnerAccess(response.data).owner, input.owner))
      throw Object.assign(new Error('artifact_owner_mismatch'), { code: 'artifact_owner_mismatch' });
    const revision = readAcknowledgedRevision(response.data);
    // Some admitted publications are created with an existing resource audience.
    // Reuse the new content key; only its canonical recipient census is read.
    // A Team's default can share a new Review at once. Its people get the key with it, or at the owner's next look if that fails now.
    const reviewOfProject = Boolean(input.reviewMetadata && 'projectSourceId' in input.reviewMetadata && input.reviewMetadata.projectSourceId);
    if (input.prepareRecipients || reviewOfProject) {
      const prepared = prepare({ id: artifactId, header, encryptionMode: codec.mode,
        dataEncryptionKey: codec.dataEncryptionKey, provenance: provenance.provenance, provenanceDataEncryptionKey: provenance.provenanceDataEncryptionKey },
        codec, input.signal, input.authorizationHeaders, undefined, undefined, readReceiptOwner(input.receiptEnvironmentOwner));
      await (input.prepareRecipients ? prepared : prepared.catch(() => undefined));
    }
    // The create response contains the committed incumbent on same-id retries.
    // Decode those acknowledged bytes instead of issuing a second content read.
    const acknowledgedStored = input.includeAcknowledgedContent ? parseStoredArtifact(response.data) : null;
    let acknowledgedCodec: Codec | undefined;
    if (acknowledgedStored) {
      // The exact create envelope uses the key this invocation already holds. A
      // same-id incumbent can carry a different envelope and needs normal custody.
      const acknowledgedOwnEnvelope = acknowledgedStored.access === 'owner'
        && acknowledgedStored.ownerAccountId === contentAccountId
        && acknowledgedStored.encryptionMode === codec.mode
        && acknowledgedStored.dataEncryptionKey === codec.dataEncryptionKey;
      acknowledgedCodec = acknowledgedOwnEnvelope ? codec : await openStored(acknowledgedStored, undefined,
        { signal: input.signal }, Promise.resolve(mode));
    }
    const acknowledged = acknowledgedStored ? await projectStoredArtifact(acknowledgedStored, {
      signal: input.signal, authorizationHeaders: input.authorizationHeaders,
      prepareRecipients: false,
    }, acknowledgedCodec) : undefined;
    const acknowledgedHome = captureServerHttpBaseUrl();
    return { artifactId, revision, ...(acknowledged ? { acknowledged } : {}),
      ...(acknowledgedStored && acknowledgedCodec ? {
        acknowledgedUpdate: (operation: UpdateInput) => runWithServerHttpBaseUrl(acknowledgedHome(), () => update({
          ...operation, authorizationHeaders: operation.authorizationHeaders ?? input.authorizationHeaders,
        }, acknowledgedStored, acknowledgedCodec)),
      } : {}) };
  };

  const store = {
    read,
    executeSharedFolderAction: async (
      actionId: SharedArtifactFolderActionIdV1,
      input: unknown,
      options: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders; signal?: AbortSignal; keyholder: boolean; shares?: ItemSharesV1 }>,
    ) => {
      const operation = ARTIFACT_SHARED_FOLDER_ACTION_OPERATIONS_V1[actionId];
      const { method, path, body } = bindArtifactSharedFolderActionV1(actionId, input);
      const url = `${resolveServerHttpBaseUrl()}${path}`;
      const { signal, authorizationHeaders } = options;
      const config = await authorizedArtifactRequestConfig(url, method, signal, authorizationHeaders, body);
      const response = method === 'GET' ? await axios.get<unknown>(url, config)
        : method === 'POST' ? await axios.post<unknown>(url, body, config)
        : method === 'PUT' ? await axios.put<unknown>(url, body, config)
        : await axios.delete<unknown>(url, { ...config, data: body });
      if (response.status < 200 || response.status >= 300) {
        const refusal = ArtifactSharedFolderFailureV1Schema.safeParse(response.data);
        if (refusal.success) return { ok: false, errorCode: refusal.data.error, error: refusal.data.error };
        return projectConfirmedActionHttpRefusal<ActionExecuteFailure>(
          { ok: false, errorCode: 'action_failed', error: 'action_failed' }, response.status, response.data);
      }
      // Without the Account's key this device doesn't know whom the owner recorded, so it names nobody as waiting.
      const recorded = options.keyholder ? options.shares : undefined;
      if (!operation.prepared) return splitFolderAudienceV1(operation.response.parse(response.data), input, recorded);
      const committed = splitFolderAudienceV1(operation.response.parse(response.data), input, recorded);
      return completeSharedFolderMutationV1(committed, async changes => {
        const placed = actionId === SHARED_ARTIFACT_FOLDER_ACTION_IDS_V1.setPlacement
          ? ARTIFACT_SHARED_FOLDER_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input) : null;
        // A folder passes its people on to the item from now on, so the item gets its name with the placement.
        // If that save fails, the people who wait are reported as waiting and the next placement or share names it.
        if (options.keyholder && options.shares && placed?.folderId) await openNamed(placed.artifactId, signal, authorizationHeaders).catch(() => undefined);
        return await withPredecessorHistory(options, async history => prepareChangedSharedFolderArtifactKeysV1({
          changes, signal, randomBytes: getRandomBytes, actor: sealActor,
          homeId: options.keyholder && changes.length > 0 ? await resolveHomeId() ?? undefined : undefined,
          readCensus: async artifactId => ArtifactAccessRecipientCensusResponseV1Schema.parse(requireAccessResponse(
            await axios.get(accessUrl(artifactId, 'recipients'), await authorizedAccessConfig(artifactId, 'recipients', 'GET', signal, authorizationHeaders)))),
          openKeys: async census => {
            if (!options.keyholder) return null;
            const envelope = census.callerDataEncryptionKey ?? census.dataEncryptionKey;
            if (!envelope) return null;
            const codec = await openCodec(contentCredentials, envelope, 'e2ee', artifactDataKeyOpeningPurposesV1(undefined), history);
            if (codec.mode !== 'e2ee') return null;
            const provenanceEnvelope = census.callerProvenanceDataEncryptionKey ?? census.provenanceDataEncryptionKey;
            if (!provenanceEnvelope) return { dataKey: codec.dataKey };
            const provenance = await openCodec(contentCredentials, provenanceEnvelope, 'e2ee', ['artifact-provenance'], history);
            return { dataKey: codec.dataKey, ...(provenance.mode === 'e2ee' ? { provenanceDataKey: provenance.dataKey } : {}) };
          },
          readAdmission: census => admitArtifactRecipientsV1(census, {
            ...ownRecord, readRecorded: async () => admitFolderPressRecipientsV1(options.shares, { actionId, input, gained: readGainedAccessV1(committed) }, contentAccountId ?? undefined),
            readOpenedItem: async () => {
              const [item] = await fetchStoredHeaders([census.artifactId], { signal, authorizationHeaders });
              const stored = item ? readStoredHeaderItem(item) : null;
              const envelope = census.callerDataEncryptionKey ?? census.dataEncryptionKey;
              const provenance = census.callerProvenanceDataEncryptionKey ?? census.provenanceDataEncryptionKey;
              return stored && envelope ? openForSealing(await openCodec(contentCredentials, envelope, 'e2ee', artifactDataKeyOpeningPurposesV1(stored.kindHint), history),
                provenance ? await openCodec(contentCredentials, provenance, 'e2ee', ['artifact-provenance'], history) : null, { ...stored, id: census.artifactId }) : null;
            },
          }),
          commit: async input => ArtifactRecipientKeyEnvelopeCommitResponseV1Schema.parse(requireAccessResponse(
            await axios.post(accessUrl(input.artifactId, 'key-envelopes'), input,
              await authorizedAccessConfig(input.artifactId, 'key-envelopes', 'POST', signal, authorizationHeaders, input)))),
        }));
      });
    },
    /** The callback's read and CAS are one admission; retained update handles remain separate operations. */
    withUpdate: async <T>(artifactId: string,
      operation: (artifact: AccountArtifact | null, write: (input: UpdateInput) => Promise<AccountArtifactUpdateResult>) => Promise<T>,
      options?: Parameters<typeof projectStoredArtifact>[1]): Promise<T> => {
      const basis = await readUpdateBasis(artifactId, options, (id, readOptions) =>
        retryArtifactUpdateRequest(() => readStoredArtifact(id, readOptions)));
      return operation(basis?.artifact ?? null, input => update({ ...input,
        ...(options?.signal ? { signal: options.signal } : {}),
        ...(options?.authorizationHeaders ? { authorizationHeaders: options.authorizationHeaders } : {}),
      }, basis?.stored, basis?.codec, true));
    },
    resolvePrivateSourceId: async (occurrence: string, options?: Parameters<typeof readAccountMode>[0]) => {
      const mode = await readAccountMode(options);
      if (mode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
      return await withSourceIdKey(mode, key => derivePrivateArtifactSourceIdV1(occurrence, key), options);
    },
    /** Keyholder delivery after a committed audience change: census + key-envelope commit per Artifact.
     * Rejects when any Artifact could not be prepared; the others still commit. */
    prepareRecipients: async (artifactIds: readonly string[], signal?: AbortSignal, shares?: ItemSharesV1) => {
      const readRecorded = shares ? namedBy(shares) : readRecordedShares(signal);
      const settled = await Promise.allSettled(artifactIds.map(artifactId => prepareCurrent(artifactId, signal, undefined, readRecorded)));
      const refused = settled.find(result => result.status === 'rejected');
      if (refused) throw refused.reason;
    },
    /** A new Artifact takes the place of an earlier one, and the people of the earlier one keep their access. Best effort: without it they wait for a share. */
    copyShares: async ({ fromArtifactId, toArtifactId, environmentId, ownerAccountId, signal }: Readonly<{
      fromArtifactId: string; toArtifactId: string; environmentId: string; ownerAccountId: string; signal?: AbortSignal;
    }>) => {
      const { credentials } = params;
      if (!credentials || contentAccountId !== ownerAccountId || fromArtifactId === toArtifactId) return;
      try {
        const from = await read(fromArtifactId, { signal, ownerOnly: true, prepareRecipients: false, includeSharedAudience: false });
        if (from?.header.kind !== DEPLOYMENT_TARGET_LINK_ARTIFACT_KIND_V1 || from.header.environmentId !== environmentId) return;
        await editItemShares({ credentials, serverBaseUrl: resolveServerHttpBaseUrl(), signal }, 'artifact', document => {
          const entry = document.items.find(item => item.id === fromArtifactId);
          if (!entry || document.items.some(item => item.id === toArtifactId)) return document;
          return editItemShareV1(document, toArtifactId, () => entry);
        });
      } catch {
        // The owner can share the new Link again if the record is unavailable.
      }
    },
    /** Prepare with this Account's existing codec; the domain transaction owns the only write. */
    prepareJsonUpdate,
    /** One operation's read/validate/CAS, without a second row/key fetch. */
    readForUpdate: async (artifactId: string, options?: Parameters<typeof projectStoredArtifact>[1]): Promise<AccountArtifactUpdateHandle | null> => {
      const basis = await readUpdateBasis(artifactId, options);
      return basis ? buildUpdateHandle(basis.stored, basis.codec, basis.artifact, options) : null;
    },
    /** Qualified host APIs admit their own identity; reuse the Account codec, not ordinary Artifact visibility. */
    prepareStoredEnvelope: async (content: Readonly<{
      header: Readonly<Record<string, unknown>>; body: ArtifactBodyV1; signal?: AbortSignal;
    }>) => {
      content.signal?.throwIfAborted();
      const codec = await createCodec({ credentials: contentCredentials,
        mode: await readAccountMode({ signal: content.signal }), purpose: resolveArtifactDataKeyPurposeV1(content.header.kind), sealAsOwner: true,
        readAccountRecipient: () => readOwnerSealRecipient(content.signal) });
      content.signal?.throwIfAborted();
      return { header: codec.encode(content.header), body: codec.encode({ body: content.body }),
        dataEncryptionKey: codec.dataEncryptionKey,
        ...(codec.recipientFingerprint ? { expectedOwnerContentPublicKeyFingerprint: codec.recipientFingerprint } : {}) };
    },
    openStoredEnvelope: async (envelope: Readonly<{ header: string; body: string; dataEncryptionKey: string }>,
      options?: Readonly<{ signal?: AbortSignal; requireAccountAuthorship?: true }>): Promise<Readonly<{
        header: Readonly<Record<string, unknown>>; body: ArtifactBodyV1 | null; authoredBy?: 'account';
      }>> => {
      options?.signal?.throwIfAborted();
      const mode = await readAccountMode(options);
      options?.signal?.throwIfAborted();
      // Every caller opens a plugin archive; both archive kinds are sealed for the same purpose.
      const purposes = artifactDataKeyOpeningPurposesV1(PLUGIN_UI_ARTIFACT_ARCHIVE_KIND_V1);
      const codec = options?.requireAccountAuthorship
        ? await withPredecessorHistory(options, history => openCodec(contentCredentials, envelope.dataEncryptionKey, mode, purposes, history))
        : await openCodec(contentCredentials, envelope.dataEncryptionKey, mode, purposes);
      const header = decode(codec, envelope.header);
      if (!header || typeof header !== 'object' || Array.isArray(header)) throw new ArtifactEncryptionMaterialUnavailableError();
      const authoredBy = readAuthoredBy(codec, header as Readonly<Record<string, unknown>>);
      if (options?.requireAccountAuthorship && codec.mode === 'e2ee') {
        requireSavedContentAuthorship(authoredBy, 'pluginArchive', !hasResourceContentRoot(contentCredentials.encryption));
      }
      const body = decodeBody(codec, envelope.body);
      requireBodyForArtifactKind(header as Readonly<Record<string, unknown>>, body);
      await assertOwnerAccountMode({ access: 'owner', encryptionMode: codec.mode }, undefined, { ...options });
      options?.signal?.throwIfAborted();
      return { header: header as Readonly<Record<string, unknown>>, body, ...(authoredBy ? { authoredBy } : {}) };
    },
    /** Host-only exact-request recipient. A View grant never supplies decision authority. */
    prepareApprovalRequesterRecipient: async (input: Readonly<{
      artifactId: string; requesterAccountId: string; sessionId: string; signal?: AbortSignal;
    }>) => {
      input.signal?.throwIfAborted();
      const invalid = () => Object.assign(new Error('artifact_approval_requester_invalid'), { code: 'artifact_approval_requester_invalid' });
      const stored = await fetchStored(input.artifactId, input.signal);
      if (!stored || stored.access !== 'owner' || stored.ownerAccountId !== contentAccountId) throw invalid();
      const { codec } = await openStoredForWrite(stored, { signal: input.signal });
      const { header } = openHeader(codec, stored.header, stored.id);
      const body = decodeBody(codec, stored.body);
      if (typeof body !== 'string') throw invalid();
      const parsed = approvalArtifactBodyMatchesHeaderV1(header, body);
      // Stored readers may drop obsolete fields for display. Recipient mutation
      // instead admits the original closed subject, before that normalization.
      const builtIn = parsed?.family === 'built_in' && parsed.request.v === 2
        ? ApprovalRequestV2Schema.safeParse(JSON.parse(body)) : null;
      const target = parsed?.family === 'target_action'
        ? TargetActionApprovalRequestV1Schema.safeParse(JSON.parse(body)) : null;
      const request = builtIn?.success ? builtIn.data : target?.success ? target.data : null;
      const subject = request?.requesterConfirmation;
      const invocation = target?.success ? projectTargetActionApprovalInvocationV1(target.data)
        : builtIn?.success ? builtIn.data : null;
      if (!request || !subject || !invocation || subject.requesterAccountId !== input.requesterAccountId
        || subject.personaSessionRef.sessionId !== input.sessionId || subject.executionAccountId !== stored.ownerAccountId
        || subject.inputDigest !== computeActionInputApprovalDigestV1(invocation.actionId, invocation.actionArgs)) throw invalid();
      // Historical attribution is not current disclosure or invoke authority.
      // The existing Session owner rechecks this exact recipient without
      // borrowing the Bot owner's authenticated entitlement as the requester's.
      const accessResponse = await axios.post(`${resolveServerHttpBaseUrl()}/v2/sessions/access-grants/list`, {
        sessionId: input.sessionId, recipientAccountId: subject.requesterAccountId,
      }, accessConfig(input.signal));
      const access = SessionAccessGrantsListResponseV1Schema.safeParse(accessResponse.data);
      if (accessResponse.status !== 200 || !access.success || access.data.visibility !== 'complete'
        || access.data.recipientAccess?.accountId !== subject.requesterAccountId
        || access.data.recipientAccess.effectiveAccess?.capabilities.readTranscript !== true
        || access.data.recipientAccess.effectiveAccess.capabilities.submitAgentInput !== true) throw invalid();
      input.signal?.throwIfAborted();
      // The person who decides can open the approval without the requester's key, so a missing one only stays pending.
      const principal = { kind: 'account', accountId: subject.requesterAccountId } as const;
      const { preparation } = await setAccessGrant({ artifactId: input.artifactId, principal, accessLevel: 'view' }, 'keep_receipt', input.signal);
      // Only a requester who still waits for a key needs an entry, so the ordinary delivery finds them later.
      if (preparation?.status === 'pending' && params.credentials) {
        await editItemShares({ credentials: params.credentials, serverBaseUrl: resolveServerHttpBaseUrl(), signal: input.signal }, 'artifact',
          document => shareArtifactWithV1(document, input.artifactId, principal)).catch(() => undefined);
      }
      return preparation ? { preparation } : {};
    },
    createHeaderReader,
    readHeaders,
    readLockedDocument,
    /** The item a comment is written on: the key its content opens with, and whose item its own encrypted header says it is. */
    openCommentedItem: async (artifactId: string, signal?: AbortSignal) => {
      const opened = await openSealedHeader(artifactId, signal);
      return opened && { dataKey: opened.dataKey, ownerAccountId: opened.sealedFor?.ownerAccountId };
    },
    /** Whether the item's own encrypted header, or this Account's record of its own item, names this Team. */
    isSharedWithTeam: async (artifactId: string, teamId: string, signal?: AbortSignal): Promise<boolean> => {
      const sealedFor = (await openSealedHeader(artifactId, signal))?.sealedFor;
      if (!sealedFor) return false;
      if (sealedFor.teamId === teamId) return true;
      return !!params.credentials && sealedFor.ownerAccountId === contentAccountId && isItemSharedWithTeamV1(await readItemShares({
        credentials: params.credentials, serverBaseUrl: resolveServerHttpBaseUrl(), signal }, 'artifact'), artifactId, teamId);
    },
    /** Header reads share the exact transport and header-only projection. */
    readHeader: (artifactId: string, options?: Parameters<typeof createHeaderReader>[0]) => createHeaderReader(options)(artifactId),
    /** Exposure admission reads existing grants/publications without opening content or repairing keys. */
    readExposure: async (artifactId: string, options?: Readonly<{ signal?: AbortSignal; authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>) => {
      options?.signal?.throwIfAborted();
      const grants = await readAccessGrants({ artifactId }, options?.signal, options?.authorizationHeaders);
      options?.signal?.throwIfAborted();
      const publicShares = grants.access === 'owner' ? await readArtifactPublicLinksV1({ artifactId, signal: options?.signal,
        request: request => requestPublicLink(request, options?.authorizationHeaders) }) : null;
      options?.signal?.throwIfAborted();
      return { grants, publicShares };
    },
    joinSignedInLink: (args: Readonly<{ input: unknown; signal?: AbortSignal }>,
      callbacks: Pick<Parameters<typeof createCliArtifactSignedInLinkJoinAction>[0], 'consumeSecret' | 'onOpened'> &
        Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>) => createCliArtifactSignedInLinkJoinAction({
        consumeSecret: callbacks.consumeSecret, onOpened: callbacks.onOpened,
        request: request => requestPublicLink(request, callbacks.authorizationHeaders),
        resolveRecipient: async signal => {
          const mode = await params.getAccountEncryptionMode({ signal, usage: 'identity', throwOnTransportError: true });
          if (!contentAccountId || mode !== 'plain' && mode !== 'e2ee') throw new ArtifactEncryptionMaterialUnavailableError();
          if (mode === 'plain') return { accountId: contentAccountId, mode, contentPublicKey: null };
          return { accountId: contentAccountId, mode, contentPublicKey: null,
            homeId: await resolveHomeId(signal), xWingPublicKey: await readOwnAccountXWingPublicKey(contentCredentials) };
        },
      })(args),
    publicLinks: (() => {
      const reviewLinkMaterial = createReviewLinkMaterialRegistry();
      return async (args: Readonly<{ actionId: ArtifactPublicLinkActionIdV1; input: unknown; signal?: AbortSignal }>,
        onPublicLinkIssued?: (link: ArtifactPublicLinkIssuedV1) => void | Promise<void>, authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
        resolveReviewLinkMaterial?: ReviewLinkMaterialResolverV1) => {
        const result = await createArtifactPublicLinkActionsV1({
          randomBytes: getRandomBytes,
          rememberIssuedPublicLink: reviewLinkMaterial.remember,
          ...(onPublicLinkIssued ? { onPublicLinkIssued } : {}),
          requirePrivateDelivery: true,
          resolveReviewLinkMaterial: resolveReviewLinkMaterialWithFallback(resolveReviewLinkMaterial, reviewLinkMaterial),
          shareableServerUrl: resolveServerHttpBaseUrl(),
          resolveOwnerSealRecipient: signal => readOwnerSealRecipient(signal, authorizationHeaders),
          read: (id, signal, projection) => (projection === 'headers' ? readKeyholdingHeader : readKeyholdingContent)(
            id, { signal, authorizationHeaders }),
          writeWorkflowPublicCopy: async ({ expectedRevision, idScope, ...copy }) => {
            if (!expectedRevision) {
              await create({ ...copy, idScope, authorizationHeaders });
              return;
            }
            const result = await update({ ...copy, expectedRevision, authorizationHeaders });
            if (!result.ok) throw createActionExecuteFailureError(result);
          },
          commitWorkflowPublicCopy: async ({ expectedRevision, idScope: _idScope, ...copy }, publish) => {
            if (!expectedRevision) throw new Error('Workflow copy update requires an existing revision');
            const prepared = await prepareJsonUpdate({ ...copy, expectedRevision, authorizationHeaders });
            if (!prepared.ok) throw Object.assign(new Error(prepared.error), { code: prepared.errorCode });
            await prepared.assertCurrent();
            const acknowledged = await publish(readWorkflowPublicShareCopyMutationFromArtifactUpdateV1(prepared.mutation));
            await prepared.afterCommit();
            return acknowledged.result;
          },
          request: request => requestPublicLink(request, authorizationHeaders),
        })(args);
        if (args.actionId === 'artifact.public_link.revoke' && args.input && typeof args.input === 'object' && 'shareId' in args.input && typeof args.input.shareId === 'string') {
          reviewLinkMaterial.forget(args.input.shareId);
        }
        return result;
      };
    })(),
    readRevisionContent,
    readKeyholdingContent,
    openCarriedAsk,
    readScheduledMediaRecipient: async (options?: Readonly<{ signal?: AbortSignal;
      authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>): Promise<Readonly<{
      workerIdentity: string; recipientKeyId: string; publicKey: string;
    }>> => {
      const url = `${resolveServerHttpBaseUrl()}/v1/artifacts/scheduled-media/recipient`;
      const response = await axios.get<unknown>(url, await authorizedArtifactRequestConfig(url, 'GET',
        options?.signal, options?.authorizationHeaders));
      const parsed = ScheduledMediaWorkerRecipientSchema.safeParse(response.data);
      if (response.status !== 200 || !parsed.success) {
        throw Object.assign(new Error('growth_worker_recipient_unavailable'), { code: 'growth_worker_recipient_unavailable' });
      }
      return parsed.data;
    },
    readBinary: async (input: Readonly<{ artifactId: string; body: ArtifactBodyV1; signal?: AbortSignal }>): Promise<Uint8Array> => {
      input.signal?.throwIfAborted();
      const reference = ArtifactBlobReferenceV1Schema.safeParse(input.body);
      if (!reference.success) throw unavailableBinary();
      const stored = await fetchStored(input.artifactId, input.signal);
      if (!stored) throw unavailableBinary();
      const codec = await openStored(stored);
      return openArtifactBinary(input.artifactId, reference.data, codec, { signal: input.signal });
    },
    reportTemplateAcceptedVersion: async (input: ArtifactTemplateAcceptedVersionInputV1, signal?: AbortSignal,
      options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>): Promise<void> => {
      await reportArtifactTemplateAcceptedVersion(input, {
        ...await authorizedAccessConfig(input.artifactId, 'accepted-version', 'PUT', signal, options?.authorizationHeaders, input), signal,
      });
    },
    accessGrants: {
      list: async (input: ArtifactAccessGrantsListInputV1, signal?: AbortSignal, options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>) => {
        const result = await readAccessGrants(input, signal, options?.authorizationHeaders);
        signal?.throwIfAborted();
        return result;
      },
      /** `followsProject`: this computer passes a Project's content on to its Team. Nobody pressed for it, so the sealed header and the owner's record decide who gets a key. */
      set: (input: ArtifactAccessGrantSetInputV1, signal?: AbortSignal, options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
        shares?: ItemSharesV1; followsProject?: true }>) =>
        setAccessGrant(input, 'fail', signal, options),
      remove: async (input: ArtifactAccessGrantRemoveInputV1, signal?: AbortSignal, options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
        shares?: ItemSharesV1 }>) => {
        const result = ArtifactAccessGrantMutationResponseV1Schema.parse(requireAccessResponse(await axios.delete(accessUrl(input.artifactId, 'grants'), {
          ...await authorizedAccessConfig(input.artifactId, 'grants', 'DELETE', signal, options?.authorizationHeaders, input), data: input })));
        return completeArtifactAccessMutationPreparationV1({ result, onKeyRefusal: 'keep_receipt',
          prepare: () => prepareCurrent(input.artifactId, signal, options?.authorizationHeaders, options?.shares && namedBy(options.shares)) });
      },
    },
    revisions: {
      list: async (input: Readonly<{ artifactId: string }>, signal?: AbortSignal,
        options?: Readonly<{ authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
          retained?: NonNullable<import('@happier-dev/protocol/actions/executor/types').ActionExecutorContext['artifactBinaryTransfer']>['retained'] }>) => {
        signal?.throwIfAborted();
        const stored = await fetchStored(input.artifactId, signal, options?.authorizationHeaders);
        if (!stored) throw Object.assign(new Error('artifact_not_found'), { code: 'artifact_not_found' });
        const [codec, provenanceCodec] = await withPredecessorHistory({ signal, authorizationHeaders: options?.authorizationHeaders },
          async history => [await openStored(stored, undefined, { signal, authorizationHeaders: options?.authorizationHeaders }, undefined, history),
            await openProvenanceCodec(stored, history)] as const);
        const url = artifactContentUrl(input.artifactId, 'revisions');
        const response = await axios.get(url, await authorizedArtifactRequestConfig(url, 'GET', signal, options?.authorizationHeaders));
        if (response.status < 200 || response.status >= 300) {
          throw Object.assign(new Error('artifact_revisions_unavailable'), { code: 'artifact_revisions_unavailable' });
        }
        const parsed = ArtifactRevisionListResponseV1Schema.safeParse(response.data);
        if (!parsed.success) throw new ArtifactEncryptionMaterialUnavailableError();
        const revisions = parsed.data.revisions.map((value) => {
          const provenance = readProvenance(provenanceCodec, value.provenance, input.artifactId, value.bodyVersion);
          const { provenance: _sealedProvenance, ...revision } = value;
          return { ...revision, body: decodeBody(codec, value.body), ...(provenance ? { provenance } : {}) };
        });
        if (options?.retained) {
          const retained = options.retained;
          const selected = revisions.find(revision => revision.bodyVersion === retained.bodyVersion);
          const body = ArtifactBlobReferenceV1Schema.safeParse(selected?.body);
          if (body.success) {
            const artifact = await projectStoredArtifact(stored, { signal, prepareRecipients: false, includeSharedAudience: false }, codec);
            if (isAddressedArtifactReadAllowedV1(artifact)) retained.opened(input.artifactId,
              await openArtifactBinary(input.artifactId, body.data, codec, { signal, authorizationHeaders: options.authorizationHeaders }));
          }
        } else {
          await prepare(stored, codec, signal, options?.authorizationHeaders);
        }
        signal?.throwIfAborted();
        return { artifactId: input.artifactId, revisions, retentionCount: parsed.data.retentionCount };
      },
      restore: async (input: Readonly<{ artifactId: string; bodyVersion: number; expectedRevision: AccountArtifactRevision; savedBy?: ArtifactSavedByV1 }>, signal?: AbortSignal) => {
        signal?.throwIfAborted();
        const basis = await fetchStored(input.artifactId, signal);
        if (!basis) return { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
        const { stored, codec } = await openStoredForWrite(basis, { signal });
        if (stored.headerVersion !== input.expectedRevision.headerVersion || stored.bodyVersion !== input.expectedRevision.bodyVersion) {
          return { ok: false, errorCode: 'version_mismatch', error: 'artifact_version_mismatch' } as const;
        }
        const { header, sealedFor } = openHeader(codec, stored.header, stored.id);
        const selected = await fetchStoredRevision(input.artifactId, input.bodyVersion, { signal });
        if (!selected) return { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
        const retained = { body: decodeBody(codec, selected.body),
          provenance: readProvenance(await openProvenanceCodec(stored), selected.provenance, input.artifactId, input.bodyVersion) };
        await prepare(stored, codec, signal);
        const nextHeader = prepareArtifactHeaderForRevisionV1({ artifactId: input.artifactId,
          header: header as Readonly<Record<string, unknown>>, body: retained.body, expectedRevision: input.expectedRevision,
          nextRevision: { headerVersion: stored.headerVersion + 1, bodyVersion: stored.bodyVersion + 1 },
          shared: (await sharedWriteContext(stored, header as Readonly<Record<string, unknown>>, header as Readonly<Record<string, unknown>>, signal, retained.body))?.shared });
        signal?.throwIfAborted();
        const provenance = await writeProvenance({ artifactId: input.artifactId, header: nextHeader, bodyVersion: stored.bodyVersion + 1,
          savedBy: input.savedBy, source: retained.provenance?.source, restoredFromBodyVersion: input.bodyVersion, sealedFor, signal }, stored, codec);
        const kind = await writeKind(nextHeader, stored.kindHint);
        await assertOwnerAccountMode(stored, undefined, { signal });
        signal?.throwIfAborted();
        const savedHeader = encodeHeader(codec, stored.id, withArtifactExcerptV1(nextHeader, retained.body), keepSealedFor(stored, sealedFor));
        const response = await axios.post(`${resolveServerHttpBaseUrl()}/v1/artifacts/${encodeURIComponent(input.artifactId)}/revisions/${input.bodyVersion}/restore`,
          { expectedHeaderVersion: input.expectedRevision.headerVersion, expectedBodyVersion: input.expectedRevision.bodyVersion,
            header: savedHeader,
            ...(kind === undefined ? {} : { kind, ...(artifactKindCarriesApprovalSessionHintV1(nextHeader.kind)
              ? deriveApprovalArtifactQueryHintsV1(nextHeader) : {}) }),
            ...provenance.wire }, accessConfig(signal));
        const quota = readWriteFailure(response);
        if (quota) return quota;
        if (response.status === 409 || response.data?.error === 'version-mismatch') {
          return { ok: false, errorCode: 'version_mismatch', error: 'artifact_version_mismatch' } as const;
        }
        if (response.status === 404) return { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
        if (response.status >= 200 && response.status < 300 && response.data?.success === true) await provenance.prepareRecipients?.(savedHeader);
        return response.status >= 200 && response.status < 300 && response.data?.success === true
          ? { ok: true, revision: readAcknowledgedRevision(response.data) } as const
          : { ok: false, errorCode: 'restore_failed', error: 'artifact_restore_failed' } as const;
      },
    },
    listRevisionHeaders: async (artifactId: string, signal?: AbortSignal, authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
      signal?.throwIfAborted();
      const url = `${resolveServerHttpBaseUrl()}/v1/artifacts/${encodeURIComponent(artifactId)}/revisions?projection=headers`;
      const response = await axios.get(url, await authorizedArtifactRequestConfig(url, 'GET', signal, authorizationHeaders));
      if (response.status < 200 || response.status >= 300) {
        throw Object.assign(new Error('artifact_revisions_unavailable'), { code: response.status === 404 ? 'not_found' : 'artifact_revisions_unavailable' });
      }
      signal?.throwIfAborted();
      return { artifactId, ...ArtifactRevisionHeadersResponseV1Schema.parse(response.data) };
    },
    trimRevisions: async (artifactId: string, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      const response = await axios.delete(`${resolveServerHttpBaseUrl()}/v1/artifacts/${encodeURIComponent(artifactId)}/revisions`, accessConfig(signal));
      signal?.throwIfAborted();
      if (response.status < 200 || response.status >= 300) {
        const refusal = readArtifactRevisionTrimHttpFailureV1(response.status, response.data);
        if (refusal) throw createActionExecuteFailureError(refusal);
        throw Object.assign(new Error('artifact_revisions_unavailable'), { code: response.status === 404 ? 'not_found' : 'artifact_revisions_unavailable' });
      }
      return ArtifactRevisionTrimResultV1Schema.parse(response.data);
    },
    storageInventory: async (input?: StorageInventoryInputV1 | AbortSignal, signal?: AbortSignal,
      authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
      const resolvedSignal = input instanceof AbortSignal ? input : signal;
      const resolvedInput: StorageInventoryInputV1 = input instanceof AbortSignal || input === undefined ? {} : input;
      resolvedSignal?.throwIfAborted();
      const accept = storageInventoryAcceptV1(resolvedInput);
      const query = createStorageInventoryQueryV1(resolvedInput);
      const url = query
        ? `${resolveServerHttpBaseUrl()}/v1/artifacts/storage/usage?${query}`
        : `${resolveServerHttpBaseUrl()}/v1/artifacts/storage/usage`;
      const config = await authorizedArtifactRequestConfig(url, 'GET', resolvedSignal, authorizationHeaders);
      const response = await axios.get(url, {
        ...config, ...(accept ? { headers: { ...config.headers, Accept: accept } } : {}),
      });
      resolvedSignal?.throwIfAborted();
      if (response.status < 200 || response.status >= 300) {
        const code = readStorageInventoryHttpRefusalV1(response.status, response.data) ?? 'artifact_storage_usage_unavailable';
        throw Object.assign(new Error(code), { code });
      }
      const parsed = parseStorageInventoryResultV1(response.data, accept);
      if (!parsed.success) {
        throw Object.assign(new Error('artifact_storage_usage_unavailable'), { code: 'artifact_storage_usage_unavailable' });
      }
      return parsed.data;
    },
    /** Positive lifecycle demand only; neither content keys nor Artifact bodies are acquired. */
    hasAny: async (kinds: readonly string[], signal?: AbortSignal): Promise<boolean> => {
      const page = await fetchHeaderPage({ kinds, limit: 1, signal });
      // The exact-kind census excludes unclassified rows. Its coverage witness
      // does not establish positive presence of any requested kind.
      return page.rows.length > 0;
    },
    list: async (options?: ArtifactListPageOptionsV1,
      readAccountMode?: () => Promise<ConnectedServiceAccountEncryptionMode>,
      authorizationHeaders?: ArtifactRequestAuthorizationHeaders): Promise<Readonly<{ items: readonly AccountArtifactHeader[]; nextCursor?: string; hasUnclassified?: boolean; kindCoverage?: ArtifactKindCoverageV1; coverage: 'complete' | 'partial' }>> => {
      return listHeaderPage(options, readAccountMode, authorizationHeaders);
    },
    create: (input: Parameters<typeof create>[0]) => create(input),
    /** The mode `create` seals a new Artifact with, for a caller that must refuse before costly work. An encrypted
     * Account whose key cannot seal gets the same refusal `create` would give after that work. */
    readCreateMode: async (options?: Parameters<typeof readAccountMode>[0]) => {
      const mode = await readAccountMode(options);
      if (mode === 'e2ee') await readOwnerSealRecipient(options?.signal, options?.authorizationHeaders);
      return mode;
    },
    linkWorkflowRun: async (input: ReviewWorkflowLinkV1) => {
      input.signal?.throwIfAborted();
      const { path, body } = bindReviewWorkflowLinkArtifactMutationV1(input);
      const response = await axios.post<unknown>(`${resolveServerHttpBaseUrl()}${path}`, body, {
        headers: headers(), ...(input.signal ? { signal: input.signal } : {}), validateStatus: () => true,
      });
      return readWriteFailure(response) ?? readReviewWorkflowLinkArtifactResultV1(response.status, response.data);
    },
    update: (input: Parameters<typeof update>[0]) => update(input),
    delete: async (artifactId: string, options?: Readonly<{ signal?: AbortSignal; expectedRevision?: AccountArtifactRevision;
      authorizationHeaders?: ArtifactRequestAuthorizationHeaders }>) => {
      options?.signal?.throwIfAborted();
      // The revision route keeps deletion atomic at the Artifact owner.
      const revisionPath = options?.expectedRevision
        ? `/revision/${options.expectedRevision.headerVersion}/${options.expectedRevision.bodyVersion}` : '';
      const path = `/v1/artifacts/${encodeURIComponent(artifactId)}${revisionPath}`;
      const response = await axios.delete(`${resolveServerHttpBaseUrl()}${path}`, {
        headers: options?.authorizationHeaders ? await options.authorizationHeaders({ method: 'DELETE', path }) : headers(),
        ...(options?.signal ? { signal: options.signal } : {}), validateStatus: () => true,
      });
      if (response.status === 404) return { ok: false, errorCode: 'not_found', error: 'artifact_not_found' } as const;
      if (response.status === 409 && response.data?.error === 'version-mismatch') return { ok: false, errorCode: 'version_mismatch', error: 'artifact_version_mismatch' } as const;
      return response.status >= 200 && response.status < 300
        ? { ok: true } as const
        : readWriteFailure(response) ?? { ok: false, errorCode: 'delete_failed', error: 'artifact_delete_failed' } as const;
    },
  };
  const fetchSelectedBodies = async (artifactIds: readonly string[], signal?: AbortSignal,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders) => {
    signal?.throwIfAborted();
    const input = ArtifactReadBatchInputV1Schema.parse({ artifactIds });
    const path = '/v1/artifacts/read';
    const { headerName, headerValue } = artifactReadWithoutCurrentCensusV1;
    const readHeaders = authorizationHeaders
      ? await authorizationHeaders({ method: 'POST', path, body: input }) : headers();
    const config = { headers: { ...readHeaders, [headerName]: headerValue },
      ...(signal ? { signal } : {}), validateStatus: () => true };
    const response = await axios.post(`${resolveServerHttpBaseUrl()}${path}`, input, config);
    signal?.throwIfAborted();
    if (response.status < 200 || response.status >= 300) {
      throw artifactReadHttpError(response.status, response.data, authorizationHeaders ? config.headers : undefined);
    }
    const parsed = ArtifactReadBatchResponseV1Schema.safeParse(response.data);
    if (!parsed.success || parsed.data.items.length !== artifactIds.length
      || parsed.data.items.some((item, index) => item.artifactId !== artifactIds[index])) {
      throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
    }
    return parsed.data.items;
  };
  const readArtifactContents = async (artifactIds: readonly string[],
    access?: Pick<NonNullable<ReadOptions>, 'signal' | 'authorizationHeaders' | 'ownerOnly' | 'allowHostedDeploymentRead' | 'admitOpened'>):
    Promise<PromiseSettledResult<AccountArtifact | null>[]> => {
    if (artifactIds.length === 0) return [];
    const options = { ...access, prepareRecipients: false, includeSharedAudience: false };
    try {
      const items = await fetchSelectedBodies(artifactIds, options.signal, options.authorizationHeaders);
      return await withPredecessorHistory(options, history => Promise.allSettled(items.map(async item => {
        if (!item.ok) {
          if (item.status === 404) return null;
          if (item.error === 'artifact_content_unavailable' && !item.retryable) throw new ArtifactEncryptionMaterialUnavailableError();
          throw artifactReadHttpError(item.status, item, options.authorizationHeaders ? {} : undefined);
        }
        const stored = parseStoredArtifact(item.artifact);
        if (!stored) throw Object.assign(new Error('artifact_read_invalid'), { code: 'artifact_read_invalid' });
        return canReadStoredArtifact(stored, options) ? projectStoredArtifact(stored, options, undefined, history) : null;
      })));
    } catch (reason) {
      if (reason instanceof Error && 'status' in reason && reason.status === 404)
        return Promise.allSettled(artifactIds.map(id => read(id, options)));
      return artifactIds.map(() => ({ status: 'rejected', reason }));
    }
  };
  const readListBodies = async (items: readonly AccountArtifactHeader[], signal?: AbortSignal,
    readAdmittedAccountMode?: () => Promise<ConnectedServiceAccountEncryptionMode>,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders): Promise<readonly AccountArtifactHeader[]> => {
    signal?.throwIfAborted();
    if (items.length === 0) return items;
    const startedAt = performance.now();
    const selected = await fetchSelectedBodies(items.map(item => item.artifactId), signal, authorizationHeaders);
    const httpMs = performance.now() - startedAt;
    const timing = { accountModeMs: 0, codecMs: 0 };
    let accountMode: Promise<ConnectedServiceAccountEncryptionMode> | undefined;
    const readBatchAccountMode = () => accountMode ??= readAdmittedAccountMode?.()
      ?? readAccountMode({ signal, authorizationHeaders });
    const opened = await projectHeaderRows(selected.flatMap(item => item.ok ? [item.artifact] : []), { includeBody: true, signal, authorizationHeaders }, timing, readBatchAccountMode);
    signal?.throwIfAborted();
    const byId = new Map(opened.map(item => [item.artifactId, item]));
    logger.infoFile('[Artifacts] Selected body batch timing', { rows: items.length, items: opened.length,
      httpMs: Math.round(httpMs), accountModeMs: Math.round(timing.accountModeMs), codecMs: Math.round(timing.codecMs),
      durationMs: Math.round(performance.now() - startedAt) });
    // Keep refused/unopenable identities visible without content so consumers can report incomplete coverage.
    return items.map(item => byId.get(item.artifactId) ?? item);
  };
  async function listHeaderPage(options?: ArtifactListPageOptionsV1,
    readAccountMode?: () => Promise<ConnectedServiceAccountEncryptionMode>,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
    internal?: Readonly<{ includeProvenance?: boolean }>): Promise<Readonly<{ items: readonly AccountArtifactHeader[]; nextCursor?: string; hasUnclassified?: boolean; kindCoverage?: ArtifactKindCoverageV1; coverage: 'complete' | 'partial' }>> {
    const startedAt = performance.now();
    const { rows, nextCursor, hasUnclassified, kindCoverage } = await fetchHeaderPage(options, authorizationHeaders);
    const httpMs = performance.now() - startedAt;
    const timing = { accountModeMs: 0, codecMs: 0 };
    const items = await projectHeaderRows(rows, { ...(options ?? {}), ...(internal ?? {}), authorizationHeaders }, timing, readAccountMode);
    // One unreadable row is skipped. A page where no row states the caller's access comes from a Home that predates it.
    if (items.length === 0 && rows.length > 0 && !rows.some(row => row && typeof row === 'object' && 'access' in row)) {
      throw new ArtifactEncryptionMaterialUnavailableError();
    }
    logger.infoFile('[Artifacts] List page timing', { rows: rows.length, items: items.length, skippedRows: rows.length - items.length,
      includeBody: options?.includeBody === true, httpMs: Math.round(httpMs),
      accountModeMs: Math.round(timing.accountModeMs), codecMs: Math.round(timing.codecMs),
      decodeAndProjectionMs: Math.round(performance.now() - startedAt - httpMs - timing.accountModeMs - timing.codecMs),
      durationMs: Math.round(performance.now() - startedAt) });
    return { items, coverage: items.length === rows.length && !items.some(item => item.availability) ? 'complete' : 'partial', ...(nextCursor ? { nextCursor } : {}),
      ...(kindCoverage ? { kindCoverage } : {}),
      ...(hasUnclassified === undefined ? {} : { hasUnclassified }) };
  }
  async function listInternal(options?: ArtifactListSelectionOptionsV1 & Pick<ArtifactListPageOptionsV1, 'includeStoredSize'>,
    readAdmittedAccountMode?: () => Promise<ConnectedServiceAccountEncryptionMode>,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders,
    internal?: Readonly<{ includeProvenance?: boolean }>) {
    let accountMode: Promise<ConnectedServiceAccountEncryptionMode> | undefined;
    const readListAccountMode = () => accountMode ??= readAdmittedAccountMode?.()
      ?? readAccountMode({ signal: options?.signal, authorizationHeaders });
    const result = await listArtifactHeadersV1({ options,
      readPage: page => listHeaderPage({ ...page, includeStoredSize: page?.includeStoredSize ?? options?.includeStoredSize },
        readListAccountMode, authorizationHeaders, internal), encodeCursor: encodeAccountArtifactListCursor,
      ...((options?.kind || options?.kinds || options?.headerFilter || options?.approvalStates || options?.approvalSessionIds) && options.includeBody
        ? { readBodies: (items: readonly AccountArtifactHeader[]) => readListBodies(items, options.signal, readListAccountMode, authorizationHeaders) } : {}) });
    options?.signal?.throwIfAborted();
    if (accountMode && result.items.some(item => item.access === 'owner' && Object.hasOwn(item, 'body'))) {
      const mode = await accountMode;
      if (mode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
      await assertOwnerAccountMode({ access: 'owner', encryptionMode: mode }, undefined, { signal: options?.signal, authorizationHeaders });
    }
    options?.signal?.throwIfAborted();
    return result;
  }
  async function list(options?: ArtifactListSelectionOptionsV1 & Pick<ArtifactListPageOptionsV1, 'includeStoredSize'>,
    readAdmittedAccountMode?: () => Promise<ConnectedServiceAccountEncryptionMode>,
    authorizationHeaders?: ArtifactRequestAuthorizationHeaders) {
    return listInternal(options, readAdmittedAccountMode, authorizationHeaders);
  }
  const backfillQueryHints = async (options: Readonly<{ signal: AbortSignal }>): Promise<ArtifactQueryHintBackfillResult> => {
    let phase: 'read_unavailable' | 'write_unavailable' = 'read_unavailable';
    try {
      if (options.signal.aborted) return { status: 'retired' };
      if (!await supportsQueryHints()) return { status: 'unsupported' };
      const ownerAccountId = contentAccountId;
      if (!ownerAccountId) return { status: 'unavailable', reason: phase };
      const labels: ArtifactKindWriteBatchInputV1['items'] = [];
      let cursor: string | undefined;
      let mode: Promise<ConnectedServiceAccountEncryptionMode> | undefined;
      const readAccountMode = () => mode ??= params.getAccountEncryptionMode({ usage: 'identity', signal: options.signal, throwOnTransportError: true });
      do {
        if (options.signal.aborted) return { status: 'retired' };
        const page = await fetchHeaderPage({ limit: 500, unclassified: true, ownerAccountId, cursor, signal: options.signal });
        if (options.signal.aborted) return { status: 'retired' };
        if (!page.kindCoverage) return { status: 'unavailable', reason: phase };
        if (page.rows.length === 0 && page.kindCoverage.status === 'complete') return page.kindCoverage;
        const items = await projectHeaderRows(page.rows, { includeProvenance: false, signal: options.signal }, { accountModeMs: 0, codecMs: 0 }, readAccountMode);
        if (options.signal.aborted) return { status: 'retired' };
        for (const item of items) {
          if (item.access !== 'owner' || item.ownerAccountId !== ownerAccountId) continue;
          const label = deriveArtifactKindWriteItemV1(item);
          if (label) labels.push(label);
        }
        cursor = page.nextCursor;
      } while (cursor);
      if (labels.length > 0) {
        phase = 'write_unavailable';
        const written = await writeArtifactKindBatchesV1(labels, input =>
          axios.post(`${resolveServerHttpBaseUrl()}/v1/artifacts/query-hints/batch`, input, accessConfig(options.signal)), options.signal);
        if (written === 'retired') return { status: 'retired' };
        if (written !== 'written') return { status: 'unavailable', reason: written };
      }
      phase = 'read_unavailable';
      if (options.signal.aborted) return { status: 'retired' };
      const probe = await fetchHeaderPage({ limit: 1, kinds: [], ownerAccountId, signal: options.signal });
      if (options.signal.aborted) return { status: 'retired' };
      return probe.kindCoverage ?? { status: 'unavailable', reason: phase };
    } catch {
      return options.signal.aborted ? { status: 'retired' } : { status: 'unavailable', reason: phase };
    }
  };
  return {
    ...store,
    openHeader: async (row: unknown, signal?: AbortSignal): Promise<Readonly<Record<string, unknown>> | null> => {
      const [opened] = await projectHeaderRows([row], { signal, includeProvenance: false }, { accountModeMs: 0, codecMs: 0 },
        () => readPassiveAccountMode({ signal }));
      signal?.throwIfAborted();
      return opened?.header ?? null;
    },
    readBodies: readListBodies,
    readMany: readArtifactContents,
    readArtifactContents,
    backfillQueryHints,
    decideCanvasEditProposal: async (
      input: CanvasEditDecisionInputV1,
      context: Parameters<typeof executeCanvasEditDecisionV1>[1],
      readDiscussion: Parameters<typeof executeCanvasEditDecisionV1>[2]['readDiscussion'],
      prepare: PrepareCanvasEditCandidateV1,
    ) => {
      const { signal } = context;
      const refuse = (errorCode: string) => ({ ok: false as const, errorCode, error: errorCode });
      const send = async (path: string, value: unknown, binary = false) => {
        signal?.throwIfAborted();
        const response = await axios.post(`${resolveServerHttpBaseUrl()}${path}`, value, {
          headers: { ...headers(), ...(binary ? { 'Content-Type': ARTIFACT_UPLOAD_CONTENT_TYPE_V1 } : {}) },
          signal, validateStatus: () => true,
        });
        return response.status >= 200 && response.status < 300 ? response.data
          : refuse(typeof response.data?.error === 'string' ? response.data.error : 'action_failed');
      };
      const { executeCanvasEditDecisionV1 } = await import('@happier-dev/protocol/actions/executor/canvasEditDecision');
      return await executeCanvasEditDecisionV1(input, context, {
        readDiscussion,
        decline: request => send(CANVAS_EDIT_PROPOSAL_HTTP_PATHS_V1.decline, request),
        accept: async (request, proposal) => {
          if (!proposal) return send(CANVAS_EDIT_PROPOSAL_HTTP_PATHS_V1.accept, request);
          const { artifactId } = proposal.target.ref;
          const stored = await fetchStored(artifactId, signal);
          if (!stored) return refuse('not_found');
          const { codec } = await openStoredForWrite(stored, { signal });
          const artifact = await projectStoredArtifact(stored, { signal, prepareRecipients: false, includeSharedAudience: false }, codec);
          if (artifact.revision.headerVersion !== request.expectedRevision.headerVersion
            || artifact.revision.bodyVersion !== request.expectedRevision.bodyVersion) return refuse('version_mismatch');
          if (artifact.body === null) return refuse('content_unavailable');
          const bytes = typeof artifact.body === 'string' ? undefined : await openArtifactBinary(artifactId, artifact.body, codec, { signal });
          const candidate = prepare(proposal, { header: artifact.header, body: artifact.body, revision: artifact.revision }, bytes);
          const content = await prepareWriteContent(codec, typeof candidate === 'string' ? { body: candidate } : { binary: candidate });
          const preparation = { canvas: { ref: { serverId: request.proposalRef.discussion.serverId, artifactId },
            revision: request.expectedRevision }, body: codec.encode({ body: content.body }) };
          if (!content.blob?.content) return send(CANVAS_EDIT_PROPOSAL_HTTP_PATHS_V1.accept, { ...request, preparation });
          const framed = encodeArtifactUploadFrameV1({ ...request, kind: 'canvas-proposal-accept', artifactId,
            blobId: content.blob.blobId, preparation }, content.blob.content);
          return send(ARTIFACT_UPLOAD_PATH_V1, Buffer.from(framed), true);
        },
      });
    },
    /** The public Action stays reference-only; only the admitted keyholding host supplies preparation. */
    decideDocEditProposal: async (args: (Readonly<{ actionId: 'doc.edit.accept'; input: DocEditAcceptHostInputV1 }>
      | Readonly<{ actionId: 'doc.edit.decline'; input: DocEditDeclineInputV1 }>) & Readonly<{
        signal?: AbortSignal;
        authorizationHeaders?: ArtifactRequestAuthorizationHeaders;
      }>): Promise<DocEditDecisionResultV1> => {
      args.signal?.throwIfAborted();
      let body: unknown;
      if (args.actionId === 'doc.edit.accept') {
        const input = DocEditAcceptHostInputV1Schema.parse(args.input);
        if (input.preparation) {
          const stored = await fetchStored(input.preparation.doc.ref.artifactId, args.signal, args.authorizationHeaders);
          if (!stored) throw Object.assign(new Error('not_found'), { code: 'not_found' });
          const { codec } = await openStoredForWrite(stored, { authorizationHeaders: args.authorizationHeaders, signal: args.signal });
          body = DocEditAcceptTransportInputV1Schema.parse({ ...input,
            preparation: { ...input.preparation, body: codec.encode({ body: input.preparation.body }) } });
        } else body = DocEditAcceptTransportInputV1Schema.parse(input);
      } else body = DocEditDeclineTransportInputV1Schema.parse(args.input);
      const path = args.actionId === 'doc.edit.accept' ? DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.accept : DOC_EDIT_PROPOSAL_HTTP_PATHS_V1.decline;
      const authorization = args.authorizationHeaders ? await args.authorizationHeaders({ method: 'POST', path, body }) : headers();
      args.signal?.throwIfAborted();
      const response = await axios.post(`${resolveServerHttpBaseUrl()}${path}`, body, {
        headers: authorization, ...(args.signal ? { signal: args.signal } : {}), validateStatus: () => true,
      });
      if (response.status < 200 || response.status >= 300) {
        const code = response.data && typeof response.data === 'object' && typeof response.data.error === 'string'
          ? response.data.error : 'doc_edit_proposal_decision_failed';
        throw Object.assign(new Error(code), { code });
      }
      const result = DocEditDecisionResultV1Schema.parse(response.data);
      if (result.proposalRef.messageId !== args.input.proposalRef.messageId
        || result.proposalRef.discussion.discussionId !== args.input.proposalRef.discussion.discussionId
        || result.proposalRef.discussion.serverId !== args.input.proposalRef.discussion.serverId) {
        throw Object.assign(new Error('doc_edit_proposal_invalid'), { code: 'doc_edit_proposal_invalid' });
      }
      return result;
    },
    /** Source identity is supplied only by the admitted host, never SDK input. */
    writeNotice: async (input: Readonly<{
      accountId: string; source: Extract<AccountNoticeArtifactHeaderV1['source'], { kind: 'plugin' } | { topic: 'service_health' }>;
      title: string; type: AccountNoticeArtifactHeaderV1['type']; body?: string;
      page?: AccountNoticeArtifactHeaderV1['page']; resolved: boolean;
      healthPhase?: AccountNoticeArtifactHeaderV1['healthPhase'];
      platformTransition?: AccountNoticeArtifactHeaderV1['platformTransition'];
      environmentHealth?: AccountNoticeArtifactHeaderV1['environmentHealth'];
      investigation?: AccountNoticeArtifactHeaderV1['investigation'];
      reviewAttention?: AccountNoticeArtifactHeaderV1['reviewAttention'];
      noticeActivity?: AccountNoticeArtifactHeaderV1['noticeActivity'];
      recoveryChoices?: Readonly<NonNullable<AccountNoticeArtifactHeaderV1['recoveryChoices']>>
        | ((reference: Readonly<{ artifactId: string }>) => Readonly<NonNullable<AccountNoticeArtifactHeaderV1['recoveryChoices']>>);
      /** Compare only the exact prior receipt selected by the retained condition. */
      isLaterDeployment?: (deploymentId: string) => Promise<boolean>;
      signal?: AbortSignal; beforeWrite?: () => void | Promise<void>;
    }>): Promise<AccountNoticeWriteReceipt> => {
      const accountId = contentAccountId;
      if (!accountId || accountId !== input.accountId) {
        throw Object.assign(new Error('notice_account_scope_mismatch'), { code: 'notice_account_scope_mismatch' });
      }
      const mode = await params.getAccountEncryptionMode({ throwOnTransportError: true });
      if (mode === 'unknown') throw accountModeRefusal('account_encryption_mode_unavailable');
      const baseContent = AccountNoticeArtifactBodyV1Schema.parse({ v: 1, source: input.source, type: input.type,
        resolved: input.resolved, ...(input.healthPhase === undefined ? {} : { healthPhase: input.healthPhase }),
        ...(input.platformTransition === undefined ? {} : { platformTransition: input.platformTransition }),
        ...(input.environmentHealth === undefined ? {} : { environmentHealth: input.environmentHealth }),
        ...(input.investigation === undefined ? {} : { investigation: input.investigation }),
        ...(input.reviewAttention === undefined ? {} : { reviewAttention: input.reviewAttention }),
        ...(input.noticeActivity === undefined ? {} : { noticeActivity: input.noticeActivity }),
        ...(input.body === undefined ? {} : { body: input.body }), ...(input.page === undefined ? {} : { page: input.page }) });
      const occurrence = accountNoticeOccurrence(accountId, baseContent);
      const sourceId = await withSourceIdKey(mode, key => derivePrivateArtifactSourceIdV1(occurrence, key), input);
      let artifactId = sourceId;
      for (;;) {
        input.signal?.throwIfAborted();
        const current: AccountArtifact | null = await store.read(artifactId, { signal: input.signal, includeSharedAudience: false })
          ?? await findRetainedNotice(accountId, occurrence, mode, input.signal);
        if (current) artifactId = current.artifactId;
        const notice = current ? readAccountNoticeArtifactV1(current) : null;
        if (current && (current.ownerAccountId !== accountId || current.access !== 'owner' || current.shared === true
          || current.publicAudience !== 'none' || !notice || accountNoticeOccurrence(accountId, notice) !== occurrence)) {
          throw Object.assign(new Error('notice_owner_mismatch'), { code: 'notice_owner_mismatch' });
        }
        const recoveryChoices = typeof input.recoveryChoices === 'function' ? input.recoveryChoices({ artifactId }) : input.recoveryChoices;
        const content = AccountNoticeArtifactBodyV1Schema.parse({ ...baseContent,
          ...(recoveryChoices === undefined ? {} : { recoveryChoices }) });
        if (content.recoveryChoices?.some(choice => choice.actionId === INBOX_NOTICE_DISMISS_ACTION_ID_V1 && choice.input.artifactId !== artifactId)) {
          throw Object.assign(new Error('notice_recovery_target_mismatch'), { code: 'notice_recovery_target_mismatch' });
        }
        const health = content.healthPhase !== undefined;
        // Retained C1 content is the sole ordering owner, including after a
        // daemon restart and after a conflicting write refreshes this loop.
        // At equal source timestamps, recovery wins without letting a late
        // failure reopen it or another failure republish the same condition.
        if (notice?.platformTransition && content.platformTransition
          && (content.platformTransition.transitionId === notice.platformTransition.transitionId
            || content.platformTransition.observedAtMs < notice.platformTransition.observedAtMs
            || content.platformTransition.observedAtMs === notice.platformTransition.observedAtMs
              && !(notice.healthPhase === 'open' && content.healthPhase === 'recovered'))) {
          return { artifactId, revision: current!.revision, changed: false, opened: false, pushWorthy: false };
        }
        const asksForRecovery = content.recoveryChoices?.some(choice => choice.actionId === INBOX_NOTICE_DISMISS_ACTION_ID_V1) === true;
        const previousPage = notice?.page;
        const nextPage = content.page;
        let newerRecoveryRequest = false;
        if (current && input.isLaterDeployment && previousPage && 'kind' in previousPage && previousPage.page === 'environment'
          && nextPage && 'kind' in nextPage && nextPage.page === 'environment' && previousPage.deploymentId
          && nextPage.deploymentId !== previousPage.deploymentId && (asksForRecovery
            || notice?.recoveryChoices?.some(choice => choice.actionId === INBOX_NOTICE_DISMISS_ACTION_ID_V1))) {
          if (!await input.isLaterDeployment(previousPage.deploymentId)) {
            return { artifactId, revision: current.revision, changed: false, opened: false, pushWorthy: false };
          }
          newerRecoveryRequest = asksForRecovery;
        }
        const reopen = health ? notice?.healthPhase !== content.healthPhase || newerRecoveryRequest
          : notice?.resolved === true && !content.resolved;
        if (notice) {
          const previous = AccountNoticeArtifactBodyV1Schema.parse({ v: notice.v, source: notice.source, type: notice.type,
            resolved: notice.healthPhase === 'recovered' && content.healthPhase === 'recovered' ? content.resolved : notice.resolved,
            ...(notice.body === undefined ? {} : { body: notice.body }), ...(notice.page === undefined ? {} : { page: notice.page }),
            ...(notice.investigation === undefined ? {} : { investigation: notice.investigation }),
            ...(notice.reviewAttention === undefined ? {} : { reviewAttention: notice.reviewAttention }),
            ...(notice.noticeActivity === undefined ? {} : { noticeActivity: notice.noticeActivity }),
            ...(notice.recoveryChoices === undefined ? {} : { recoveryChoices: notice.recoveryChoices }),
            ...(notice.healthPhase === undefined ? {} : { healthPhase: notice.healthPhase }),
            ...(notice.platformTransition === undefined ? {} : { platformTransition: notice.platformTransition }),
            ...(notice.environmentHealth === undefined ? {} : { environmentHealth: notice.environmentHealth }) });
          if (notice.title === input.title && isDeepStrictEqual(previous, content)) {
            return { artifactId, revision: current!.revision, changed: false, opened: false, pushWorthy: false };
          }
        }
        // Evidence can change after recovery was acknowledged. That update does
        // not undo the person's acknowledgement; only a new failure reopens it.
        const nextContent = health && notice?.healthPhase === 'recovered' && content.healthPhase === 'recovered'
          ? { ...content, resolved: notice.resolved } : content;
        const body = JSON.stringify(nextContent);
        const header = AccountNoticeArtifactHeaderV1Schema.parse({ ...nextContent, kind: ACCOUNT_NOTICE_ARTIFACT_KIND_V1,
          title: input.title, status: reopen ? 'open' : notice?.status ?? 'open',
          ...(!reopen && !nextContent.resolved && notice?.remindAt !== undefined ? { remindAt: notice.remindAt } : {}),
          ...(!reopen && notice?.readAt !== undefined ? { readAt: notice.readAt } : {}),
          ...(notice && reopen ? { phaseAtMs: Date.now() } : notice?.phaseAtMs !== undefined ? { phaseAtMs: notice.phaseAtMs } : {}) });
        const committed = (result: Readonly<{ artifactId: string; revision: AccountArtifactRevision }>): AccountNoticeWriteReceipt => {
          // Default native attention covers a new actionable opening, not
          // evidence refreshes, non-production updates or recovery phases.
          const opening = header.source.kind === 'host' && header.source.topic === 'service_health'
            && (header.healthPhase === 'open' || header.healthPhase === 'recovered')
            && (!notice || notice.healthPhase !== header.healthPhase || notice.type !== header.type || newerRecoveryRequest);
          const opened = header.status === 'open' && !header.resolved
            && (health ? header.healthPhase === 'open' && (!notice || notice.healthPhase === 'recovered' || notice.resolved || newerRecoveryRequest)
              : !notice || notice.resolved);
          const pushWorthy = opened || !health && header.status === 'open' && !header.resolved && notice !== null
            && !resolveInboxItemAttentionV1(notice.type).person.push && resolveInboxItemAttentionV1(header.type).person.push;
          const healthOpening = opening ? projectServiceHealthNoticeNotification({ header, accountId, artifactId: result.artifactId }) : null;
          return { ...result, changed: true, opened, pushWorthy, ...(healthOpening ? { healthOpening } : {}) };
        };
        if (!current) {
          if (input.resolved || content.healthPhase === 'recovered' && !content.platformTransition) return { artifactId, changed: false, opened: false, pushWorthy: false };
          try {
            return committed(await create({ noticeAccountId: accountId, header, body, signal: input.signal,
              beforeWrite: input.beforeWrite }, sourceId));
          } catch (error) {
            if (error !== null && typeof error === 'object' && 'code' in error && error.code === 'conflict') continue;
            throw error;
          }
        }
        const updated = await store.update({ artifactId, expectedRevision: current.revision, header, body,
          signal: input.signal, beforeWrite: input.beforeWrite });
        if (updated.ok) return committed({ artifactId, revision: updated.revision });
        if (updated.errorCode === 'version_mismatch') continue;
        throw createActionExecuteFailureError(updated);
      }
    },
    /** Selected open service-health notices by deterministic artifact key; never pages unrelated notices. */
    readOpenServiceHealthNotices: async (input: Readonly<{
      accountId: string;
      subjects: readonly Extract<AccountNoticeArtifactHeaderV1['source'], { kind: 'host'; topic: 'service_health' }>['subject'][];
      signal?: AbortSignal;
    }>): Promise<ReadonlyMap<string, AccountNoticeArtifactHeaderV1> | null> => {
      input.signal?.throwIfAborted();
      if (input.subjects.length === 0) return new Map();
      if (!contentAccountId || contentAccountId !== input.accountId) return null;
      try {
        const mode = await params.getAccountEncryptionMode({ throwOnTransportError: true });
        if (mode === 'unknown') return null;
        const artifactIdByKey = await withSourceIdKey(mode, sourceKey => {
          const ids = new Map<string, string>();
          for (const subject of input.subjects) {
            const key = JSON.stringify(healthAlertIdentityTupleV1(subject));
            if (ids.has(key)) continue;
            const occurrence = accountNoticeOccurrence(input.accountId, {
              source: { kind: 'host', topic: 'service_health', subject },
            });
            ids.set(key, derivePrivateArtifactSourceIdV1(occurrence, sourceKey));
          }
          return ids;
        }, input);
        const results = await readHeaders([...artifactIdByKey.values()], { signal: input.signal, prepareRecipients: false });
        const open = new Map<string, AccountNoticeArtifactHeaderV1>();
        for (const result of results) {
          if (result.status === 'rejected') return null;
          const item = result.value;
          if (!item || item.ownerAccountId !== input.accountId || item.access !== 'owner' || item.publicAudience === 'retained') continue;
          const notice = readAccountNoticeArtifactHeaderV1(item.header);
          if (notice?.source.kind === 'host' && notice.source.topic === 'service_health' && notice.healthPhase === 'open') {
            open.set(JSON.stringify(healthAlertIdentityTupleV1(notice.source.subject)), notice);
          }
        }
        return open;
      } catch (error) {
        if (input.signal?.aborted) throw error;
        return null;
      }
    },
    list,
  };
}

export type AccountArtifactStore = ReturnType<typeof createAccountArtifactStore>;

export function projectRequesterReviewArtifactKey(key: ReviewRunKeyV1 | undefined) {
  return key && { artifactId: key.discussionId, dataKey: decodeBase64(key.reviewDataKey), dataEncryptionKey: key.dataEncryptionKey };
}

export function createCredentialedAccountArtifactStore(credentials: StoredCredentials,
  options: Readonly<{
    resolveServerFeaturesSnapshot?: ArtifactQueryHintFeatures;
    serverIdentityId?: string;
    deploymentReceipts?: DeploymentReceiptCustody;
    getAccountEncryptionMode?: (options?: AccountEncryptionModeReadOptions) => Promise<ConnectedServiceAccountEncryptionMode>;
    reviewKey?: Parameters<typeof createAccountArtifactStore>[0]['reviewKey'];
  }> = {}): AccountArtifactStore {
  const accountModeApi = options.getAccountEncryptionMode ? null : createConnectedServiceCredentialApi(credentials);
  const accountId = readAccountIdFromToken(credentials.token);
  return createAccountArtifactStore({
    credentials,
    ...(options.reviewKey ? { reviewKey: options.reviewKey } : {}),
    serverIdentityId: options.serverIdentityId,
    ...(options.deploymentReceipts ? { deploymentReceipts: options.deploymentReceipts } : {}),
    resolveServerFeaturesSnapshot: options.resolveServerFeaturesSnapshot
      ?? (() => fetchServerFeaturesSnapshot({ serverUrl: resolveServerHttpBaseUrl() })),
    getAccountEncryptionMode: options.getAccountEncryptionMode ?? (modeOptions => accountModeApi!.getAccountEncryptionMode(modeOptions)),
    // The person's private author note would need their own keys; the record itself says who deployed.
    ...(accountId && !options.deploymentReceipts ? { savedBy: { kind: 'person', accountId } as const } : {}),
  });
}

/** Content owners consume the acknowledged resource, including a same-id incumbent. */
export function createAcknowledgedAccountArtifactTransport(
  transport: Pick<ReturnType<typeof createAccountArtifactStore>, 'read' | 'create' | 'update'> & Partial<Pick<ReturnType<typeof createAccountArtifactStore>, 'list' | 'delete' | 'withUpdate' | 'linkWorkflowRun'>>,
): HomeHubArtifactTransportV1 & ReviewArtifactTransportV1 & Partial<Pick<ReturnType<typeof createAccountArtifactStore>, 'list' | 'delete'>> {
  return {
    read: transport.read,
    update: transport.update,
    ...(transport.withUpdate ? { withUpdate: transport.withUpdate } : {}),
    ...(transport.linkWorkflowRun ? { linkWorkflowRun: transport.linkWorkflowRun } : {}),
    ...(transport.list ? { list: transport.list } : {}),
    ...(transport.delete ? { delete: transport.delete } : {}),
    create: async input => {
      const created = await transport.create({ ...input, includeAcknowledgedContent: true });
      const acknowledged = created.acknowledged;
      if (!acknowledged) throw Object.assign(new Error('artifact_content_unavailable'), { code: 'artifact_content_unavailable' });
      return { ...acknowledged, ...(created.acknowledgedUpdate ? { update: created.acknowledgedUpdate } : {}) };
    },
  };
}
