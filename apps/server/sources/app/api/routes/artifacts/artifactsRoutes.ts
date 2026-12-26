import { PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1 } from '@happier-dev/protocol/actions/specs/projectSourcesActionIdsV1';
import { createHash, type Hash } from 'node:crypto';
import { ContentPublicKeyFingerprintSchema } from '@happier-dev/protocol/machines/identity/contentPublicKeyFingerprint';
import { applyHttpEntityTagPolicy, sendJsonWithHttpEntityTag } from '@/app/api/utils/httpEntityTag';
import { projectArtifactHttpAuthority, projectArtifactHttpRead } from '@/app/artifacts/artifactHttpRead';
import { createArtifactHttpMutation, updateArtifactHintsBatchHttpMutation, updateArtifactHttpMutation } from '@/app/artifacts/artifactMutationHttpResponse';
import { ARTIFACT_LIST_PAGE_MAX_ITEMS_V1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import { PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 } from '@happier-dev/protocol/projects/projectSetupV1';
import { registerArtifactUploadRoutes } from './registerArtifactUploadRoutes';
import { registerScheduledArtifactRecipientRoute } from './scheduledArtifactRecipient';
import { ArtifactCoarseKindV1Schema, ArtifactStoredKindV1Schema, ArtifactTeamResourceKindV1Schema, type ArtifactTeamResourceKindV1, ArtifactKindWriteBatchInputV1Schema,
    ArtifactKindWriteBatchResponseV1Schema, ArtifactKindCoverageV1Schema, type ArtifactCoarseKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { ArtifactSharedFolderV1Schema } from '@happier-dev/protocol/artifacts/artifactSharedFolderV1';
import { createServerFeatureGatedRouteApp, isServerFeatureEnabledForHome } from '@/app/features/catalog/serverFeatureGate';
import { registerArtifactEditProposalRoutes } from './artifactEditProposalRoutes';
import { readArtifactAccountEncryptionMigrationInventoryInTx } from '@/app/artifacts/artifactAccountEncryptionMigrationInventory';
import { eventRouter, buildNewArtifactUpdate, buildUpdateArtifactUpdate, buildDeleteArtifactUpdate } from "@/app/events/eventRouter";
import { inReadSnapshot, inTx } from "@/storage/inTx";
import {
    commitArtifactRecipientKeyEnvelopesInTx,
    listArtifactAccessGrants,
    listArtifactHeaderPageForCaller,
    readArtifactForCaller,
    readArtifactBatchForCaller,
    readArtifactRecipientCensus,
    listOwedArtifactRecipientCensusesForCaller,
    removeArtifactAccessGrantInTx,
    setArtifactAccessGrantInTx,
    reportArtifactTemplateAcceptedVersionInTx,
    type ArtifactListItemForCaller,
    type ArtifactInventoryItemForCaller,
} from "@/app/artifacts/artifactAccessService";
import { parseArtifactListCursor } from "@/app/artifacts/artifactListCursor";
import { artifactReadWithoutCurrentCensusV1, ArtifactBinaryBodyPresenceV1Schema, ArtifactHttpReadV1Schema, ArtifactPlainRecipientReadRefusalV1Schema, ArtifactCreateHttpResponseV1Schema, ArtifactHttpLockedListItemV1Schema, ArtifactReadBatchHttpInputV1Schema, ArtifactReadBatchHttpResponseV1Schema,
    type ArtifactReadBatchResponseV1, type ArtifactReadHeadersBatchResponseV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { Fastify } from "../../types";
import { z } from "zod/mini";
import { ArtifactRestoreHttpSuccessV1Schema } from "@happier-dev/protocol/artifacts/artifactRevisionV1";
import { randomKeyNaked } from "@/utils/keys/randomKeyNaked";
import { log, warn } from "@/utils/logging/log";
import * as privacyKit from "privacy-kit";
import { createArtifact, deleteArtifact, updateArtifact } from "@/app/artifacts/artifactWriteService";
import { listArtifactBodyRevisions, listArtifactRevisionHeaders, restoreArtifactBodyRevision, trimArtifactRevisions } from "@/app/artifacts/artifactRevisionService";
import { ArtifactStorageSizeUnavailableError, InvalidStorageInventoryCursorError, readArtifactStorageUsageInTx, readStorageInventoryInTx } from "@/app/artifacts/artifactStorageService";
import { readDiscussionStorageInventoryInTx } from "@/app/artifacts/discussionStorageInventory";
import { resolveDiscussionContextInTx } from '@/app/discussions/access';
import { readArtifactBlob } from '@/app/artifacts/artifactBlobService';
import { ARTIFACT_REVISIONS_TRIM_ACTION_ID_V1 } from '@happier-dev/protocol/artifacts/artifactActionIdsV1';
import { requireRouteActionAuthority } from '@/app/api/utils/requireRouteActionAuthority';
import { PresentUserRequiredResponseSchema } from '@/app/api/utils/requirePresentUser';
import { resolveApiHotEndpointRateLimit } from "@/app/api/utils/apiRateLimitCatalog";
import { ArtifactCallerAccessV1Schema, ArtifactAccessGrantSetStorageInputV1Schema, ArtifactAccessGrantRemoveInputV1Schema, ArtifactAccessGrantsListResponseV1Schema, ArtifactAccessGrantMutationResponseV1Schema, ArtifactAccessRecipientCensusResponseV1Schema, ArtifactRecipientKeyEnvelopeCommitInputV1Schema, ArtifactRecipientKeyEnvelopeCommitResponseV1Schema, ArtifactAccessErrorCodeV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ArtifactRevisionHeadersResponseV1Schema, ArtifactRevisionListResponseV1Schema, ArtifactStoredBodyRevisionV1Schema, ArtifactRevisionTrimResultV1Schema, ArtifactStorageUsageV1Schema, ArtifactQuotaExceededV1Schema,
    STORAGE_INVENTORY_PAGE_ACCEPT_V1, StorageInventoryContinuationV1Schema, StorageInventoryHttpRefusalSchemasV1,
    StorageInventoryV1Schema, StorageInventoryKindV1Schema } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { ArtifactStoredSizeBytesV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ArtifactBlobReadResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { ArtifactAccountEncryptionMigrationInventoryV1Schema } from '@happier-dev/protocol/artifacts/artifactAccountEncryptionMigrationV1';
import { registerArtifactSharedFolderRoutes } from './registerArtifactSharedFolderRoutes';
import { readSessionAccessAuthenticationFromRequest } from '@/app/session/access/sessionAccessAuthentication';
import { readTeamOperationAuthenticationFromRequest } from '@/app/teams/actorContext';
import { ApprovalArtifactStateV1Schema, type ApprovalArtifactStateV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { ArtifactUpdateQueryV1Schema } from '@happier-dev/protocol/artifacts/artifactMutationHttpV1';
import { createArtifactUpdateHttpInputV1Schema } from '@/app/artifacts/artifactMutationHttpContract';
import { createArtifactCreateHttpInputV1Schema } from '@happier-dev/protocol';
import { TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1, TeamArtifactCreateRecipientsQueryV1Schema,
    TeamArtifactCreateRecipientsResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { readTeamArtifactCreateRecipients } from '@/app/artifacts/artifactAccessService';
import type { FastifyRequest } from 'fastify';
import { createDeploymentCandidateArtifactMutationGuard, isDeploymentCandidatePublicationEffect } from '@/app/deployments/deploymentPreparationAuthorization';
import { ArtifactTemplateAcceptedVersionInputV1Schema, ArtifactTemplateAcceptedVersionResponseV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ProjectSourcePublicationPatchV1Schema } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { ArtifactOwedRecipientCensusPageV1Schema } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ResourceOwedRecipientCensusQueryV1Schema } from '@happier-dev/protocol/teams/resourceGrantAccessV1';
import { PrincipalRefV1Schema } from '@happier-dev/protocol/teams/principal';
import { PrivateBinaryStorageUnavailableResponseV1Schema } from '@happier-dev/protocol/storage/binaryBlobV1';

const DEFAULT_ARTIFACT_LIST_LIMIT = ARTIFACT_LIST_PAGE_MAX_ITEMS_V1;
const artifactMutationUnavailableResponse = z.union([
    z.object({ error: z.enum(['database_transaction_conflict_exhausted', 'database_transaction_timeout', 'database_connection_unavailable']), statusCode: z.literal(503) }),
    PrivateBinaryStorageUnavailableResponseV1Schema,
    z.object({ error: z.literal('artifact_content_unavailable') }),
]);

/** Only the authentication decorator's verified binding can carry native publication custody. */
function candidateMutationGuard(request: FastifyRequest, artifactId: string) {
    const binding = request.externalActionExecutionAuthorizationBinding;
    const reviewedChild = request.externalActionReviewedChildAdmission;
    const rolloutRecoveryScope = request.externalActionRolloutRecoveryScope;
    if (request.externalActionExecutionAuthorized !== true || !binding || request.externalActionApprovalArtifactAuthorized
        || !isDeploymentCandidatePublicationEffect(binding, request.externalActionEffectActionId ?? '', rolloutRecoveryScope)) return undefined;
    return createDeploymentCandidateArtifactMutationGuard({ binding, artifactId,
        effectActionId: request.externalActionEffectActionId ?? '',
        proof: { method: request.method, path: request.url, body: request.body, reviewedChild },
    });
}

const artifactListItemSchema = z.object({
    id: z.string(), kind: z.nullable(ArtifactCoarseKindV1Schema), header: z.string(), headerVersion: z.number(),
    kindHint: z.optional(z.nullable(z.string())),
    body: z.optional(z.string()), bodyVersion: z.number(), provenance: z.optional(z.nullable(z.string())),
    provenanceDataEncryptionKey: z.optional(z.nullable(z.string())), dataEncryptionKey: z.string(), seq: z.number(),
    createdAt: z.number(), updatedAt: z.number(), access: ArtifactCallerAccessV1Schema,
    ownerAccountId: ArtifactHttpReadV1Schema.shape.ownerAccountId,
    owner: ArtifactHttpReadV1Schema.shape.owner,
    canManageGrants: ArtifactHttpReadV1Schema.shape.canManageGrants,
    canDelete: ArtifactHttpReadV1Schema.shape.canDelete,
    ownerDisplayName: ArtifactHttpReadV1Schema.shape.ownerDisplayName,
    publicAudience: z.enum(['retained', 'none']),
    sharedTeamIds: z.optional(z.array(z.string())),
    sharedWithTeamScope: ArtifactHttpReadV1Schema.shape.sharedWithTeamScope,
    encryptionMode: ArtifactAccessRecipientCensusResponseV1Schema.shape.encryptionMode,
    storedSizeBytes: ArtifactStoredSizeBytesV1Schema,
    hasBinaryBody: ArtifactBinaryBodyPresenceV1Schema,
});

const artifactInventoryItemSchema = z.union([artifactListItemSchema, ArtifactHttpLockedListItemV1Schema]);


function updateHashBytes(hash: Hash, bytes: Uint8Array | null | undefined) {
    if (bytes === undefined) {
        hash.update('u;');
        return;
    }
    if (bytes === null) {
        hash.update('n;');
        return;
    }
    hash.update(`b${bytes.byteLength}:`);
    hash.update(bytes);
    hash.update(';');
}

function formatArtifactBytesFingerprint(bytes: Uint8Array | null | undefined): string {
    if (bytes === undefined) return 'u';
    if (bytes === null) return 'n';
    const len = bytes.byteLength;
    if (len === 0) return 'b0';
    const mid = len >>> 1;
    return `b${len}:${bytes[0]}:${bytes[len > 1 ? 1 : 0]}:${bytes[mid]}:${bytes[len > 2 ? len - 2 : 0]}:${bytes[len - 1]}`;
}

function formatArtifactTeamAuthority(artifact: Pick<ArtifactInventoryItemForCaller, 'owner' | 'canManageGrants' | 'canDelete'>): string {
    return artifact.owner.kind === 'team'
        ? `|${artifact.owner.teamId}|${artifact.canManageGrants ? 1 : 0}|${artifact.canDelete ? 1 : 0}` : '';
}

function formatArtifactMetaEntry(artifact: ArtifactInventoryItemForCaller & { storedSizeBytes?: number }): string {
    const sharedTeams = artifact.sharedTeamIds === undefined ? '' : artifact.sharedTeamIds.join(',');
    let out = `${artifact.id}|${artifact.kind ?? ''}|${artifact.kindHint ?? ''}|${artifact.ownerAccountId}|${artifact.ownerDisplayName ?? ''}|${artifact.access}${formatArtifactTeamAuthority(artifact)}|${artifact.publicAudience}|${sharedTeams}|${artifact.sharedWithTeamScope ?? ''}|${artifact.encryptionMode ?? ''}|${artifact.headerVersion}|${artifact.bodyVersion}|${artifact.seq}|${artifact.createdAt.getTime()}|${artifact.updatedAt.getTime()}|${artifact.storedSizeBytes ?? ''}|${'availability' in artifact ? artifact.availability : ''}`;
    if (!('availability' in artifact)) {
        out += `|${formatArtifactBytesFingerprint(artifact.header)}|${formatArtifactBytesFingerprint(artifact.body)}|${formatArtifactBytesFingerprint(artifact.provenance)}|${formatArtifactBytesFingerprint(artifact.provenanceDataEncryptionKey)}|${formatArtifactBytesFingerprint(artifact.dataEncryptionKey)}`;
        if (artifact.hasBinaryBody) out += '|binary';
    }
    return out;
}

function computeArtifactListPageEtag(
    page: Readonly<{ items: readonly (ArtifactInventoryItemForCaller & { storedSizeBytes?: number })[]; hasUnclassified: boolean; coverage?: unknown }>,
    wrapped: boolean,
    includeCoverage: boolean,
    sharedFolderId?: string,
): string {
    let acc = wrapped ? 'w1|' : 'w0|';
    if (sharedFolderId !== undefined) acc += `f${JSON.stringify(sharedFolderId)}|`;
    if (wrapped) {
        acc += page.hasUnclassified ? 'u1|' : 'u0|';
        if (includeCoverage) {
            acc += `${JSON.stringify(page.coverage ?? null)}|`;
        }
    }
    const items = page.items;
    acc += `n${items.length}`;
    for (let i = 0; i < items.length; i += 1) {
        acc += `;${formatArtifactMetaEntry(items[i]!)}`;
    }
    return `"${createHash('sha256').update(acc).digest('hex')}"`;
}

/** Internal test hook for verifying artifact list ETag single-pass hashing & mutation invalidation. */
export const computeArtifactListPageEtagForTest = computeArtifactListPageEtag;

function computeArtifactReadEtag(artifact: Parameters<typeof projectArtifactHttpRead>[0]): string {
    const sharedTeams = artifact.sharedTeamIds === undefined ? '' : artifact.sharedTeamIds.join(',');
    const acc = `ar1|${artifact.id}|${artifact.kind ?? ''}|${artifact.kindHint ?? ''}|${artifact.ownerAccountId}|${artifact.ownerDisplayName ?? ''}|${artifact.access}${formatArtifactTeamAuthority(artifact)}|${artifact.publicAudience}|${sharedTeams}|${artifact.encryptionMode}|${artifact.headerVersion}|${artifact.bodyVersion}|${artifact.seq}|${artifact.createdAt.getTime()}|${artifact.updatedAt.getTime()}|${formatArtifactBytesFingerprint(artifact.header)}|${formatArtifactBytesFingerprint(artifact.body)}|${formatArtifactBytesFingerprint(artifact.provenance)}|${formatArtifactBytesFingerprint(artifact.provenanceDataEncryptionKey)}|${formatArtifactBytesFingerprint(artifact.dataEncryptionKey)}|${artifact.bodyWrittenBy ?? ''}`;
    return `"${createHash('sha256').update(acc).digest('hex')}"`;
}

function computeArtifactRevisionsEtag(
    retentionCount: number,
    revisions: readonly Readonly<{ bodyVersion: number; body: Uint8Array; provenance: Uint8Array | null; createdAt: Date; sizeBytes: number }>[],
): string {
    const hash = createHash('sha256');
    hash.update(`r${retentionCount}:${revisions.length}|`);
    for (const rev of revisions) {
        hash.update(`${rev.bodyVersion}:${rev.createdAt.getTime()}:${rev.sizeBytes}|`);
        updateHashBytes(hash, rev.body);
        updateHashBytes(hash, rev.provenance);
    }
    return `"${hash.digest('hex')}"`;
}

function projectArtifactReadableListItem(artifact: ArtifactListItemForCaller) {
    return {
        ...(artifact.ownerDisplayName === undefined ? {} : { ownerDisplayName: artifact.ownerDisplayName }),
        id: artifact.id, kind: artifact.kind, ...(artifact.kindHint === undefined ? {} : { kindHint: artifact.kindHint }), ...projectArtifactHttpAuthority(artifact),
        publicAudience: artifact.publicAudience,
        ...(artifact.sharedTeamIds === undefined ? {} : { sharedTeamIds: [...artifact.sharedTeamIds] }),
        ...(artifact.sharedWithTeamScope === undefined ? {} : { sharedWithTeamScope: artifact.sharedWithTeamScope }),
        encryptionMode: artifact.encryptionMode, header: privacyKit.encodeBase64(artifact.header), headerVersion: artifact.headerVersion,
        ...(artifact.body === undefined ? {} : { body: privacyKit.encodeBase64(artifact.body) }), bodyVersion: artifact.bodyVersion,
        ...(artifact.hasBinaryBody ? { hasBinaryBody: true as const } : {}),
        provenance: artifact.provenance ? privacyKit.encodeBase64(artifact.provenance) : null,
        provenanceDataEncryptionKey: artifact.provenanceDataEncryptionKey ? privacyKit.encodeBase64(artifact.provenanceDataEncryptionKey) : null,
        dataEncryptionKey: privacyKit.encodeBase64(artifact.dataEncryptionKey), seq: artifact.seq,
        createdAt: artifact.createdAt.getTime(), updatedAt: artifact.updatedAt.getTime(),
    };
}

function projectArtifactListItem(artifact: ArtifactInventoryItemForCaller & { storedSizeBytes?: number }) {
    const size = artifact.storedSizeBytes === undefined ? {} : { storedSizeBytes: artifact.storedSizeBytes };
    if (!('availability' in artifact)) return { ...projectArtifactReadableListItem(artifact), ...size };
    return { id: artifact.id, kind: artifact.kind, kindHint: artifact.kindHint,
        ...projectArtifactHttpAuthority(artifact), ownerDisplayName: artifact.ownerDisplayName, publicAudience: artifact.publicAudience,
        ...(artifact.sharedTeamIds === undefined ? {} : { sharedTeamIds: [...artifact.sharedTeamIds] }),
        sharedWithTeamScope: artifact.sharedWithTeamScope, encryptionMode: artifact.encryptionMode,
        availability: artifact.availability, headerVersion: artifact.headerVersion, bodyVersion: artifact.bodyVersion,
        seq: artifact.seq, createdAt: artifact.createdAt.getTime(), updatedAt: artifact.updatedAt.getTime(), ...size };
}

/** Retain the exact read's owner recovery versus granted-caller refusal semantics. */
function projectArtifactHttpReadFailure(read: Readonly<{
    error: 'artifact_not_found' | 'artifact_content_unavailable'; ownerAccountId?: string | null;
}>, actorAccountId: string) {
    if (read.error === 'artifact_not_found') return { status: 404 as const, error: 'Artifact not found' as const, retryable: false };
    if (read.ownerAccountId === actorAccountId) return { status: 500 as const, error: 'Failed to get artifact' as const, retryable: true };
    return { status: 409 as const, error: 'artifact_content_unavailable' as const, retryable: false };
}

function artifactAccessHttpFailureStatus(error: string) {
    return error === 'artifact_not_found' ? 404 as const
        : error === 'artifact_access_forbidden' || error === 'team_authentication_required'
            || error === 'team_authentication_unavailable' ? 403 as const
            : error === 'artifact_content_unavailable' || error === 'artifact_data_key_changed' ? 409 as const : 400 as const;
}

export function artifactsRoutes(app: Fastify) {
    registerArtifactSharedFolderRoutes(app);
    registerScheduledArtifactRecipientRoute(app);
    registerArtifactEditProposalRoutes(app);
    registerArtifactUploadRoutes(app);
    app.get('/v1/account/encryption/artifacts', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, 'artifacts') },
        schema: { querystring: z.strictObject({ afterId: z.optional(z.string().check(z.minLength(1))),
            limit: z.optional(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(DEFAULT_ARTIFACT_LIST_LIMIT))),
            released: z.optional(z.literal('true')) }),
            response: { 200: ArtifactAccountEncryptionMigrationInventoryV1Schema,
                503: z.strictObject({ error: z.literal('artifact_content_unavailable') }) } },
    }, async (request, reply) => {
        const inventory = await inReadSnapshot(tx => readArtifactAccountEncryptionMigrationInventoryInTx({ tx, accountId: request.userId,
            afterId: request.query.afterId, limit: request.query.limit ?? DEFAULT_ARTIFACT_LIST_LIMIT,
            ...(request.query.released ? { released: true as const } : {}) }));
        return inventory ? reply.send(inventory) : reply.code(503).send({ error: 'artifact_content_unavailable' });
    });
    app.get('/v1/artifacts/:id/blobs/:blobId', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, 'artifacts') },
        schema: { params: z.object({ id: z.string(), blobId: z.string().check(z.uuid()) }), response: {
            200: ArtifactBlobReadResponseV1Schema,
            404: z.object({ error: z.literal('Artifact not found') }),
            503: z.object({ error: z.literal('artifact_content_unavailable') }),
        } },
    }, async (request, reply) => {
        try {
            const result = await readArtifactBlob({ actorAccountId: request.userId, artifactId: request.params.id, blobId: request.params.blobId,
                authentication: readSessionAccessAuthenticationFromRequest(request) });
            if (!result.ok) return result.error === 'artifact_not_found'
                ? reply.code(404).send({ error: 'Artifact not found' }) : reply.code(503).send({ error: 'artifact_content_unavailable' });
            return reply.send(result.value);
        } catch { return reply.code(503).send({ error: 'artifact_content_unavailable' }); }
    });
    app.get('/v1/artifacts/storage/usage', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "artifacts") },
        schema: { querystring: z.strictObject({ inventory: z.optional(z.literal('true')), paged: z.optional(z.literal('true')),
                discussionId: z.optional(z.string().check(z.minLength(1))), kinds: z.optional(z.string()),
                sort: z.optional(z.literal('size_desc')), cursor: z.optional(z.string().check(z.minLength(1))) }),
            response: { 200: z.union([ArtifactStorageUsageV1Schema, StorageInventoryV1Schema, StorageInventoryContinuationV1Schema]),
                ...StorageInventoryHttpRefusalSchemasV1 } },
    }, async (request, reply) => {
        const query = request.query;
        const kinds = z.array(StorageInventoryKindV1Schema).safeParse(query.kinds ? query.kinds.split(',') : []);
        if (!kinds.success) return reply.code(400).send({ error: 'invalid_storage_inventory_kinds' });
        try {
            if (query.inventory !== 'true') return reply.send(await inReadSnapshot(tx => readArtifactStorageUsageInTx(tx, request.userId)));
            const scoped = query.discussionId;
            const paged = query.paged === 'true' || scoped !== undefined;
            const rowsOnly = request.headers.accept === STORAGE_INVENTORY_PAGE_ACCEPT_V1;
            const result = await inReadSnapshot(async tx => {
                const selection = { kinds: query.kinds === undefined ? undefined : kinds.data, cursor: query.cursor };
                if (!scoped) {
                    const authentication = readSessionAccessAuthenticationFromRequest(request);
                    if (!paged) return readStorageInventoryInTx(tx, request.userId, undefined, false, authentication);
                    return readStorageInventoryInTx(tx, request.userId, selection, rowsOnly, authentication);
                }
                if (!await isServerFeatureEnabledForHome('sessions.conversations', { tx })) return null;
                const authentication = readSessionAccessAuthenticationFromRequest(request);
                const discussion = await resolveDiscussionContextInTx(tx, { discussionId: scoped, accountId: request.userId, authentication });
                if (!discussion?.keyReadiness) return null;
                return readDiscussionStorageInventoryInTx(tx, { accountId: request.userId, authentication, discussion, ...selection }, rowsOnly);
            });
            return result ? reply.send(result) : reply.code(404).send({ error: 'discussion_not_found' });
        }
        catch (error) {
            if (error instanceof InvalidStorageInventoryCursorError) return reply.code(400).send({ error: error.code });
            if (error instanceof ArtifactStorageSizeUnavailableError) return reply.code(503).send({ error: error.code });
            throw error;
        }
    });

    const projectRevision = (revision: Readonly<{
        bodyVersion: number; body: Uint8Array; provenance: Uint8Array | null; createdAt: Date; sizeBytes: number;
    }>) => ({
        ...revision, body: privacyKit.encodeBase64(revision.body), createdAt: revision.createdAt.getTime(),
        provenance: revision.provenance ? privacyKit.encodeBase64(revision.provenance) : null,
    });
    const revisionParams = z.object({ id: z.string(), bodyVersion: z.coerce.number().check(z.int(), z.minimum(1)) });

    app.get('/v1/artifacts/:id/revisions', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "artifacts") },
        schema: { params: z.object({ id: z.string() }), querystring: z.strictObject({ projection: z.optional(z.literal('headers')) }), response: {
            200: z.union([ArtifactRevisionListResponseV1Schema, ArtifactRevisionHeadersResponseV1Schema]),
            304: z.undefined(),
            404: z.object({ error: z.literal('Artifact not found') }),
            503: z.object({ error: z.literal('artifact_content_unavailable') }),
        } },
    }, async (request, reply) => {
        const address = { actorAccountId: request.userId, artifactId: request.params.id,
            authentication: readSessionAccessAuthenticationFromRequest(request) };
        if (request.query.projection === 'headers') {
            const result = await listArtifactRevisionHeaders(address);
            if (!result.ok) return result.error === 'artifact_not_found'
                ? reply.code(404).send({ error: 'Artifact not found' })
                : reply.code(503).send({ error: 'artifact_content_unavailable' });
            return sendJsonWithHttpEntityTag(request, reply, { retentionCount: result.retentionCount, revisions: result.revisions });
        }
        const result = await listArtifactBodyRevisions(address);
        if (!result.ok) return result.error === 'artifact_not_found'
            ? reply.code(404).send({ error: 'Artifact not found' })
            : reply.code(503).send({ error: 'artifact_content_unavailable' });
        const etag = computeArtifactRevisionsEtag(result.retentionCount, result.revisions);
        if (applyHttpEntityTagPolicy(request, reply, { etag }).notModified) return reply.code(304).send(undefined);
        return reply.send({ retentionCount: result.retentionCount, revisions: result.revisions.map(projectRevision) });
    });

    app.get('/v1/artifacts/:id/revisions/:bodyVersion', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, "artifacts") },
        schema: { params: revisionParams, response: {
            200: ArtifactStoredBodyRevisionV1Schema,
            304: z.undefined(),
            404: z.object({ error: z.literal('Artifact not found') }),
            503: z.object({ error: z.literal('artifact_content_unavailable') }),
        } },
    }, async (request, reply) => {
        const result = await listArtifactBodyRevisions({ actorAccountId: request.userId,
            artifactId: request.params.id, bodyVersion: request.params.bodyVersion,
            authentication: readSessionAccessAuthenticationFromRequest(request) });
        if (!result.ok && result.error !== 'artifact_not_found')
            return reply.code(503).send({ error: 'artifact_content_unavailable' });
        const revision = result.ok ? result.revisions[0] : undefined;
        if (!revision) return reply.code(404).send({ error: 'Artifact not found' });
        const etag = computeArtifactRevisionsEtag(1, [revision]);
        if (applyHttpEntityTagPolicy(request, reply, { etag }).notModified) return reply.code(304).send(undefined);
        return reply.send(projectRevision(revision));
    });

    app.delete('/v1/artifacts/:id/revisions', {
        preHandler: [app.authenticate, requireRouteActionAuthority(ARTIFACT_REVISIONS_TRIM_ACTION_ID_V1)],
        schema: { params: z.object({ id: z.string() }), response: {
            200: ArtifactRevisionTrimResultV1Schema,
            403: PresentUserRequiredResponseSchema,
            404: z.object({ error: z.literal('Artifact not found') }),
            503: z.object({ error: z.literal('artifact_content_unavailable') }),
        } },
    }, async (request, reply) => {
        try {
            const result = await trimArtifactRevisions({ actorAccountId: request.userId, artifactId: request.params.id,
                authentication: readSessionAccessAuthenticationFromRequest(request) });
            return result ? reply.send(result) : reply.code(404).send({ error: 'Artifact not found' });
        } catch (error) {
            log({ module: 'api', level: 'error', error }, 'Failed to clear Artifact history');
            return reply.code(503).send({ error: 'artifact_content_unavailable' });
        }
    });

    app.post('/v1/artifacts/:id/revisions/:bodyVersion/restore', {
        preHandler: app.authenticate,
        schema: {
            params: revisionParams,
            body: z.strictObject({ header: z.string(), body: z.optional(z.string()), kind: z.optional(ArtifactStoredKindV1Schema),
                provenance: z.optional(z.nullable(z.string())), provenanceDataEncryptionKey: z.optional(z.nullable(z.string())),
                expectedOwnerContentPublicKeyFingerprint: z.optional(ContentPublicKeyFingerprintSchema),
                expectedHeaderVersion: z.number().check(z.int(), z.minimum(1)), expectedBodyVersion: z.number().check(z.int(), z.minimum(1)) }),
            response: {
                200: z.union([
                    ArtifactRestoreHttpSuccessV1Schema,
                    z.object({ success: z.literal(false), error: z.literal('version-mismatch'), currentHeaderVersion: z.number(),
                        currentBodyVersion: z.number(), currentHeader: z.string(), currentBody: z.string() }),
                ]),
                400: z.object({ error: z.string() }),
                403: z.object({ error: z.literal('artifact_access_forbidden') }),
                404: z.object({ error: z.literal('Artifact not found') }),
                413: ArtifactQuotaExceededV1Schema,
                500: z.object({ error: z.literal('Failed to restore artifact') }),
                503: z.object({ error: z.literal('artifact_content_unavailable') }),
            },
        },
    }, async (request, reply) => {
        const result = await restoreArtifactBodyRevision({ actorUserId: request.userId, artifactId: request.params.id,
            authentication: readSessionAccessAuthenticationFromRequest(request), kind: request.body.kind,
            bodyVersion: request.params.bodyVersion, header: privacyKit.decodeBase64(request.body.header),
            ...(request.body.body !== undefined ? { body: privacyKit.decodeBase64(request.body.body) } : {}),
            ...(request.body.provenance == null ? {} : { provenance: privacyKit.decodeBase64(request.body.provenance) }),
            ...(request.body.provenanceDataEncryptionKey == null ? {} : { provenanceDataEncryptionKey: privacyKit.decodeBase64(request.body.provenanceDataEncryptionKey) }),
            expectedOwnerContentPublicKeyFingerprint: request.body.expectedOwnerContentPublicKeyFingerprint,
            expectedRevision: { headerVersion: request.body.expectedHeaderVersion,
                bodyVersion: request.body.expectedBodyVersion } });
        if (!result.ok) {
            if (result.error === 'quota_exceeded') return reply.code(413).send({ error: result.error, budget: result.budget, limitBytes: result.limitBytes, usedBytes: result.usedBytes });
            if (result.error === 'artifact_access_forbidden') return reply.code(403).send({ error: result.error });
            if (result.error === 'artifact_content_unavailable') return reply.code(503).send({ error: result.error });
            if (result.error === 'not-found') return reply.code(404).send({ error: 'Artifact not found' });
            if (result.error === 'invalid-params') return reply.code(400).send({ error: 'Invalid parameters' });
            if (result.error === 'version-mismatch' && result.current?.body !== undefined) return reply.send({ success: false as const,
                error: 'version-mismatch' as const, currentHeaderVersion: result.current.headerVersion, currentBodyVersion: result.current.bodyVersion,
                currentHeader: privacyKit.encodeBase64(new Uint8Array(result.current.header)), currentBody: privacyKit.encodeBase64(new Uint8Array(result.current.body)) });
            return reply.code(500).send({ error: 'Failed to restore artifact' });
        }
        if (!result.header || !result.body || !result.persisted) return reply.code(500).send({ error: 'Failed to restore artifact' });
        for (const recipient of result.legacySocketPublication ? result.recipientUpdates : []) {
            eventRouter.emitUpdate({ userId: recipient.accountId,
                payload: buildUpdateArtifactUpdate(request.params.id, recipient.cursor.resolveCursor(), randomKeyNaked(12),
                    { value: privacyKit.encodeBase64(new Uint8Array(result.header.bytes)), version: result.header.version },
                    { value: privacyKit.encodeBase64(new Uint8Array(result.body.bytes)), version: result.body.version }, recipient),
                recipientFilter: { type: 'user-scoped-only' } });
        }
        return reply.send({ success: true as const, headerVersion: result.header.version, bodyVersion: result.body.version, persisted: result.persisted });
    });

    // GET /v1/artifacts - List all artifacts for the account
    app.get('/v1/artifacts', {
        preHandler: app.authenticate,
        config: {
            rateLimit: resolveApiHotEndpointRateLimit(process.env, "artifacts"),
        },
        schema: {
            querystring: z.object({
                limit: z.optional(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(ARTIFACT_LIST_PAGE_MAX_ITEMS_V1))),
                cursor: z.optional(z.string().check(z.minLength(1))),
                includeBody: z.optional(z.literal('true')),
                includeStoredSize: z.optional(z.literal('true')),
                includeBinaryBodyPresence: z.optional(z.literal('true')),
                ownerAccountId: z.optional(z.string()),
                audience: z.optional(z.literal('received')),
                sharedWithTeamId: z.optional(z.string().check(z.minLength(1))),
                sharedFolderId: z.optional(ArtifactSharedFolderV1Schema.shape.id),
                teamResourceKind: z.optional(ArtifactTeamResourceKindV1Schema),
                kind: z.optional(ArtifactCoarseKindV1Schema),
                kinds: z.optional(z.string()),
                approvalStates: z.optional(z.string()),
                approvalSessionIds: z.optional(z.string()),
                browserListed: z.optional(z.literal('true')),
                unclassified: z.optional(z.enum(['true', 'coarse', 'approval'])),
            }),
            response: {
                200: z.union([z.array(artifactInventoryItemSchema), z.object({ items: z.array(artifactInventoryItemSchema), hasUnclassified: z.boolean(),
                    coverage: z.optional(ArtifactKindCoverageV1Schema), sharedFolderId: z.optional(ArtifactSharedFolderV1Schema.shape.id) })]),
                304: z.undefined(),
                400: z.object({ error: z.literal('Failed to get artifacts') }),
                404: z.object({ error: z.literal('artifact_folder_not_found') }),
                503: z.object({ error: z.literal('artifact_content_unavailable') }),
            }
        }
    }, async (request, reply) => {
        const userId = request.userId;
        const query = request.query as { limit?: number; cursor?: string; includeBody?: 'true'; includeStoredSize?: 'true'; includeBinaryBodyPresence?: 'true'; ownerAccountId?: string; audience?: 'received';
            sharedWithTeamId?: string; sharedFolderId?: string; teamResourceKind?: ArtifactTeamResourceKindV1;
            kind?: ArtifactCoarseKindV1; kinds?: string; approvalStates?: string; approvalSessionIds?: string;
            browserListed?: 'true'; unclassified?: 'true' | 'coarse' | 'approval' };
        const listLimit = typeof query.limit === "number" ? query.limit : DEFAULT_ARTIFACT_LIST_LIMIT;
        const cursor = parseArtifactListCursor(query.cursor);
        if (query.cursor && !cursor) return reply.code(400).send({ error: 'Failed to get artifacts' });
        if (query.teamResourceKind !== undefined && query.sharedWithTeamId === undefined) return reply.code(400).send({ error: 'Failed to get artifacts' });
        if ([query.kind !== undefined, query.kinds !== undefined, query.browserListed !== undefined, query.unclassified !== undefined].filter(Boolean).length > 1
            || (query.unclassified !== undefined && query.includeBody === 'true')) return reply.code(400).send({ error: 'Failed to get artifacts' });
        let kinds: string[] | undefined;
        let approvalStates: ApprovalArtifactStateV1[] | undefined;
        let approvalSessionIds: string[] | undefined;
        if (query.approvalSessionIds !== undefined) {
            try {
                const parsed = z.array(z.string().check(z.minLength(1))).safeParse(JSON.parse(query.approvalSessionIds));
                if (!parsed.success) return reply.code(400).send({ error: 'Failed to get artifacts' });
                approvalSessionIds = parsed.data;
            } catch { return reply.code(400).send({ error: 'Failed to get artifacts' }); }
        }
        if (query.approvalStates !== undefined) {
            try {
                const parsed = z.array(ApprovalArtifactStateV1Schema).safeParse(JSON.parse(query.approvalStates));
                if (!parsed.success) return reply.code(400).send({ error: 'Failed to get artifacts' });
                approvalStates = parsed.data;
            } catch { return reply.code(400).send({ error: 'Failed to get artifacts' }); }
        }
        if (query.kinds !== undefined) {
            try {
                const parsed = z.array(z.string().check(z.minLength(1))).safeParse(JSON.parse(query.kinds));
                if (!parsed.success) return reply.code(400).send({ error: 'Failed to get artifacts' });
                kinds = parsed.data;
            } catch { return reply.code(400).send({ error: 'Failed to get artifacts' }); }
        }

        const page = await listArtifactHeaderPageForCaller({ actorAccountId: userId, limit: listLimit, cursor,
            sharedWithTeamId: query.sharedWithTeamId, teamResourceKind: query.teamResourceKind, sharedFolderId: query.sharedFolderId,
            ...(request.authAuthority ? { credential: readSessionAccessAuthenticationFromRequest(request) } : {}),
            ...(query.sharedWithTeamId && request.authAuthority
                ? { authentication: readTeamOperationAuthenticationFromRequest(request) } : {}),
            includeBody: query.includeBody === 'true', includeStoredSize: query.includeStoredSize === 'true',
            includeBinaryBodyPresence: query.includeBinaryBodyPresence === 'true',
            ownerAccountId: query.ownerAccountId, audience: query.audience, kind: query.kind, kinds,
            approvalStates, approvalSessionIds,
            ...(query.browserListed ? { browserListed: true } : {}),
            unclassified: query.unclassified === 'coarse' || query.unclassified === 'approval' ? query.unclassified : query.unclassified === 'true' })
            .catch((error: unknown) => {
                if (error && typeof error === 'object' && 'code' in error && error.code === 'artifact_folder_not_found') {
                    return 'artifact_folder_not_found' as const;
                }
                if (error instanceof ArtifactStorageSizeUnavailableError
                    || (error && typeof error === 'object' && 'code' in error && error.code === 'source_unavailable')) return null;
                throw error;
            });
        if (page === null) return reply.code(503).send({ error: 'artifact_content_unavailable' });
        if (page === 'artifact_folder_not_found') return reply.code(404).send({ error: page });

        const bareArray = query.kind === undefined && kinds === undefined && query.browserListed === undefined && query.unclassified === undefined
            && approvalStates === undefined && approvalSessionIds === undefined && query.audience === undefined
            && query.sharedWithTeamId === undefined && query.sharedFolderId === undefined;
        const includeCoverage = !bareArray && (kinds !== undefined || query.browserListed !== undefined || query.unclassified !== undefined
            || approvalStates !== undefined || approvalSessionIds !== undefined || query.audience !== undefined
            || query.sharedWithTeamId !== undefined || query.sharedFolderId !== undefined);
        const etag = computeArtifactListPageEtag(page, !bareArray, includeCoverage, query.sharedFolderId);
        if (applyHttpEntityTagPolicy(request, reply, { etag }).notModified) {
            return reply.code(304).send(undefined);
        }
        const projected = page.items.map(projectArtifactListItem);
        if (bareArray) return reply.send(projected);
        return reply.send({ items: projected, hasUnclassified: page.hasUnclassified,
            ...(query.sharedFolderId === undefined ? {} : { sharedFolderId: query.sharedFolderId }),
            ...(includeCoverage ? { coverage: page.coverage } : {}) });
    });

    createServerFeatureGatedRouteApp(app, 'artifacts.queryHints').post('/v1/artifacts/query-hints/batch', {
        preHandler: app.authenticate,
        schema: { body: ArtifactKindWriteBatchInputV1Schema, response: {
            200: ArtifactKindWriteBatchResponseV1Schema,
            400: z.object({ error: z.literal('duplicate_artifact_id') }),
            404: z.object({ error: z.literal('not_found') }),
            500: z.object({ error: z.literal('Failed to update artifact') }),
            503: artifactMutationUnavailableResponse,
        } },
    }, async (request, reply) => {
        const result = await updateArtifactHintsBatchHttpMutation(request.userId, request.body,
            readSessionAccessAuthenticationFromRequest(request), request.authTokenKind);
        return reply.code(result.statusCode).send(result.body);
    });

    // Selected details and current recipient facts share a read-only capture.
    app.post('/v1/artifacts/read', {
        preHandler: app.authenticate,
        config: { rateLimit: resolveApiHotEndpointRateLimit(process.env, 'artifacts') },
        schema: { body: ArtifactReadBatchHttpInputV1Schema, response: { 200: ArtifactReadBatchHttpResponseV1Schema } },
    }, async (request, reply) => {
        const projection = 'projection' in request.body ? request.body.projection : undefined;
        const { headerName, headerValue } = artifactReadWithoutCurrentCensusV1;
        const captured = await readArtifactBatchForCaller({ actorAccountId: request.userId,
            artifactIds: request.body.artifactIds, projection,
            allowHistoricalContentWithoutCensus: request.headers[headerName] === headerValue,
            ...(request.authAuthority ? { authentication: readSessionAccessAuthenticationFromRequest(request) } : {}) });
        const response: ArtifactReadBatchResponseV1 | ArtifactReadHeadersBatchResponseV1 = projection === 'headers'
            ? { projection, items: [] } : { items: [] };
        for (const { artifactId, read, census, audience } of captured) {
            if (!read.ok) {
                const refusal = projectArtifactHttpReadFailure(read, request.userId);
                response.items.push({ artifactId, ok: false, error: read.error, status: refusal.status, retryable: refusal.retryable,
                    ...(read.signInTeamId === undefined ? {} : { signInTeamId: read.signInTeamId }) });
                continue;
            }
            if (census && !census.ok) {
                // The incumbent recipient API rejects with a generic typed Error,
                // which the existing retry owner retries; preserve that classification.
                response.items.push({ artifactId, ok: false, error: census.error,
                    status: artifactAccessHttpFailureStatus(census.error), retryable: true });
                continue;
            }
            if ('projection' in response) {
                response.items.push({ artifactId, ok: true, artifact: projectArtifactListItem(read.artifact) });
                continue;
            }
            if ('availability' in read.artifact || read.artifact.body === undefined) throw new Error('Full Artifact read did not capture its body');
            response.items.push({ artifactId, ok: true, artifact: projectArtifactHttpRead({ ...read.artifact, body: read.artifact.body }),
                recipientCensus: census?.value ?? null, ...(audience === undefined ? {} : { audience }) });
        }
        return reply.send(response);
    });

    // GET /v1/artifacts/:id - Get single artifact with full body
    app.get('/v1/artifacts/:id', {
        preHandler: app.authenticate,
        config: {
            rateLimit: resolveApiHotEndpointRateLimit(process.env, "artifacts"),
        },
        schema: {
            params: z.object({
                id: z.string()
            }),
            querystring: z.strictObject({ projectSourceId: z.optional(z.string().check(z.minLength(1))) }),
            response: {
                200: ArtifactHttpReadV1Schema,
                304: z.undefined(),
                404: z.object({
                    error: z.literal('Artifact not found'), signInTeamId: z.optional(z.string())
                }),
                409: z.union([z.object({ error: z.enum(["artifact_content_unavailable", PROJECT_SETUP_REVIEW_UNAVAILABLE_V1]) }),
                    ArtifactPlainRecipientReadRefusalV1Schema]),
                500: z.object({
                    error: z.literal('Failed to get artifact')
                })
            }
        }
    }, async (request, reply) => {
        const userId = request.userId;
        const { id } = request.params;

        const admission = request.externalActionDeploymentChildArtifactRead;
        const read = admission && 'artifact' in admission ? admission
            : await readArtifactForCaller({ actorAccountId: userId, artifactId: id,
                projectSourceId: request.query.projectSourceId, admittedContent: admission,
                requireProjectSourceReference: request.externalActionRootActionId === PROJECT_SOURCE_SETUP_REQUIREMENTS_ACTION_ID_V1,
                ...(request.authAuthority ? { authentication: readSessionAccessAuthenticationFromRequest(request) } : {}) });
        if (!read.ok) {
            if (read.reason === 'plain_account') return reply.code(409).send({ error: 'recipient_key_unavailable', reason: read.reason });
            if (read.reason) return reply.code(409).send({ error: read.reason });
            const refusal = projectArtifactHttpReadFailure(read, userId);
            if (refusal.status === 500) {
                warn({ module: 'artifact-read', statusCode: refusal.status, reason: read.error, artifactId: id,
                    httpRequestId: request.id, requestId: request.externalActionExecutionRequestId }, 'Artifact content unavailable');
            }
            if (refusal.status === 404) return reply.code(404).send({ error: refusal.error,
                ...(read.signInTeamId === undefined ? {} : { signInTeamId: read.signInTeamId }) });
            return reply.code(refusal.status).send({ error: refusal.error });
        }
        const etag = computeArtifactReadEtag(read.artifact);
        if (applyHttpEntityTagPolicy(request, reply, { etag }).notModified) {
            return reply.code(304).send(undefined);
        }
        return reply.send(projectArtifactHttpRead(read.artifact));
    });

    const accessParams = z.strictObject({ id: z.string().check(z.minLength(1)) });
    const accessError = z.strictObject({ error: ArtifactAccessErrorCodeV1Schema });
    const accessErrors = { 400: accessError, 403: accessError, 404: accessError, 409: accessError };
    const accessErrorStatus = artifactAccessHttpFailureStatus;
    app.put('/v1/artifacts/:id/access/accepted-version', {
        preHandler: app.authenticate,
        schema: { params: accessParams, body: ArtifactTemplateAcceptedVersionInputV1Schema,
            response: { 200: ArtifactTemplateAcceptedVersionResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        if (request.body.artifactId !== request.params.id) return reply.code(400).send({ error: 'artifact_not_found' });
        const result = await inTx(tx => reportArtifactTemplateAcceptedVersionInTx(tx, { ...request.body,
            actorAccountId: request.userId, authentication: readSessionAccessAuthenticationFromRequest(request) }), {
            transactionClass: 'artifact-template-accepted-version',
        });
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    app.get('/v1/artifacts/:id/access/grants', {
        preHandler: app.authenticate,
        schema: { params: accessParams, querystring: z.strictObject({
            requestedAudience: z.optional(z.pipe(z.pipe(z.string(), z.transform(value => {
                try { return JSON.parse(value) as unknown; } catch { return value; }
            })), z.array(PrincipalRefV1Schema))),
        }), response: { 200: ArtifactAccessGrantsListResponseV1Schema, 304: z.undefined(), ...accessErrors } },
    }, async (request, reply) => {
        const result = await listArtifactAccessGrants({ actorAccountId: request.userId, artifactId: request.params.id,
            authentication: readSessionAccessAuthenticationFromRequest(request),
            ...(request.query.requestedAudience === undefined ? {} : { requestedAudience: request.query.requestedAudience }) });
        return result.ok ? sendJsonWithHttpEntityTag(request, reply, result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    app.put('/v1/artifacts/:id/access/grants', {
        preHandler: app.authenticate,
        schema: { params: accessParams, body: ArtifactAccessGrantSetStorageInputV1Schema,
            response: { 200: ArtifactAccessGrantMutationResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        if (request.body.artifactId !== request.params.id) return reply.code(400).send({ error: "artifact_not_found" });
        // The Artifact owner admits and rechecks the audience before its parent
        // lock, fencing mode/key changes. A Serializable snapshot instead goes
        // stale whenever a peer publishes on those same Account rows.
        const mutationGuard = candidateMutationGuard(request, request.params.id);
        const result = await inTx(tx => setArtifactAccessGrantInTx(tx, { ...request.body, actorAccountId: request.userId,
            authentication: readSessionAccessAuthenticationFromRequest(request) }, mutationGuard), {
            isolationLevel: "ReadCommitted", transactionClass: "artifact-access-grant-set",
        });
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    app.delete('/v1/artifacts/:id/access/grants', {
        preHandler: app.authenticate,
        schema: { params: accessParams, body: ArtifactAccessGrantRemoveInputV1Schema,
            response: { 200: ArtifactAccessGrantMutationResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        if (request.body.artifactId !== request.params.id) return reply.code(400).send({ error: "artifact_not_found" });
        const result = await inTx(tx => removeArtifactAccessGrantInTx(tx, { ...request.body, actorAccountId: request.userId,
            authentication: readSessionAccessAuthenticationFromRequest(request) }), {
            isolationLevel: "ReadCommitted", transactionClass: "artifact-access-grant-remove",
        });
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    // The owner's later-member repair asks only what its owned, granted Artifacts owe (owner-only by query).
    app.get('/v1/artifacts/access/recipients/owed', {
        preHandler: app.authenticate,
        schema: { querystring: ResourceOwedRecipientCensusQueryV1Schema, response: { 200: ArtifactOwedRecipientCensusPageV1Schema } },
    }, async (request, reply) => reply.send(await listOwedArtifactRecipientCensusesForCaller({
        actorAccountId: request.userId, cursor: request.query.cursor,
        authentication: readSessionAccessAuthenticationFromRequest(request) })));
    app.get(TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1, {
        preHandler: app.authenticate,
        schema: { querystring: TeamArtifactCreateRecipientsQueryV1Schema,
            response: { 200: TeamArtifactCreateRecipientsResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        const result = await readTeamArtifactCreateRecipients({ actorAccountId: request.userId, teamId: request.query.teamId,
            authentication: readSessionAccessAuthenticationFromRequest(request) });
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    app.get('/v1/artifacts/:id/access/recipients', {
        preHandler: app.authenticate,
        schema: { params: accessParams, querystring: z.strictObject({ projectSourceId: z.optional(z.string().check(z.minLength(1))),
            projectSourcePatch: z.optional(z.pipe(z.pipe(z.string(), z.transform(value => {
                try { return JSON.parse(value) as unknown; } catch { return value; }
            })), ProjectSourcePublicationPatchV1Schema)) }), response: { 200: ArtifactAccessRecipientCensusResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        const result = await readArtifactRecipientCensus({ actorAccountId: request.userId, artifactId: request.params.id,
            projectSourceId: request.query.projectSourceId, projectSourcePatch: request.query.projectSourcePatch,
            authentication: readSessionAccessAuthenticationFromRequest(request) },
            candidateMutationGuard(request, request.params.id));
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });
    app.post('/v1/artifacts/:id/access/key-envelopes', {
        preHandler: app.authenticate,
        schema: { params: accessParams, body: ArtifactRecipientKeyEnvelopeCommitInputV1Schema,
            response: { 200: ArtifactRecipientKeyEnvelopeCommitResponseV1Schema, ...accessErrors } },
    }, async (request, reply) => {
        if (request.body.artifactId !== request.params.id) return reply.code(400).send({ error: "artifact_not_found" });
        const mutationGuard = candidateMutationGuard(request, request.params.id);
        const result = await inTx(tx => commitArtifactRecipientKeyEnvelopesInTx(tx, { ...request.body, actorAccountId: request.userId,
            authentication: readSessionAccessAuthenticationFromRequest(request) }, mutationGuard), {
            isolationLevel: "ReadCommitted", transactionClass: "artifact-recipient-key-envelopes-commit",
        });
        return result.ok ? reply.send(result.value) : reply.code(accessErrorStatus(result.error)).send({ error: result.error });
    });

    // POST /v1/artifacts - Create new artifact
    const registerCreateArtifactRoute = (url: string, requiresBlob: boolean, requiresMemoryDecisionSource = false) => app.post(url, {
        preHandler: app.authenticate,
        schema: {
            body: createArtifactCreateHttpInputV1Schema({ requiresBlob, requiresMemoryDecisionSource }),
            response: {
                200: ArtifactCreateHttpResponseV1Schema,
                403: z.object({ error: z.string() }),
                404: z.object({ error: z.literal('memory_decision_source_unavailable') }),
                409: z.object({ error: z.enum(['Artifact with this ID already exists for another account', 'memory_decision_source_unsupported']) }),
                413: ArtifactQuotaExceededV1Schema,
                400: z.object({
                    error: z.literal('Invalid parameters')
                }),
                500: z.object({
                    error: z.literal('Failed to create artifact')
                }),
                503: artifactMutationUnavailableResponse,
            }
        }
    }, async (request, reply) => {
        const result = await createArtifactHttpMutation(request.userId, request.body,
            readSessionAccessAuthenticationFromRequest(request),
            candidateMutationGuard(request, request.body.id), request.authTokenKind);
        return reply.code(result.statusCode).send(result.body);
    });

    registerCreateArtifactRoute('/v1/artifacts', false);
    registerCreateArtifactRoute('/v1/artifacts/content/binary', true);
    registerCreateArtifactRoute('/v1/artifacts/memory-decision/create', false, true);

    // Both transports use the same canonical body-version mutation owner.
    const registerUpdateArtifactRoute = (url: string, requiresBlob: boolean, requiresMemoryDecisionSource = false) => app.post(url, {
        preHandler: app.authenticate,
        schema: {
            params: z.object({
                id: z.string()
            }),
            querystring: ArtifactUpdateQueryV1Schema,
            body: createArtifactUpdateHttpInputV1Schema({ requiresBlob, requiresMemoryDecisionSource }),
            response: {
                200: z.union([
                    z.object({
                        success: z.literal(true),
                        headerVersion: z.optional(z.number()),
                        bodyVersion: z.optional(z.number()),
                        approvalProfileConnectionsNeedUpdate: z.optional(z.boolean()),
                    }),
                    z.object({
                        success: z.literal(false),
                        error: z.literal('version-mismatch'),
                        currentHeaderVersion: z.optional(z.number()),
                        currentBodyVersion: z.optional(z.number()),
                        currentHeader: z.optional(z.string()),
                        currentBody: z.optional(z.string())
                    })
                ]),
                400: z.object({
                    error: z.enum(['Invalid parameters', 'invalid-params'])
                }),
                403: z.object({ error: z.string() }),
                404: z.object({ error: z.enum(['Artifact not found', 'memory_decision_source_unavailable']) }),
                409: z.object({ error: z.enum(['artifact_binary_content_requires_explicit_update', 'memory_decision_source_unsupported']) }),
                413: ArtifactQuotaExceededV1Schema,
                500: z.object({
                    error: z.literal('Failed to update artifact')
                }),
                503: artifactMutationUnavailableResponse,
            }
        }
    }, async (request, reply) => {
        const result = await updateArtifactHttpMutation(request.userId, request.params.id, request.body,
            readSessionAccessAuthenticationFromRequest(request),
            candidateMutationGuard(request, request.params.id), request.authTokenKind,
            request.query.approvalProfileRulesChange);
        return reply.code(result.statusCode).send(result.body);
    });

    registerUpdateArtifactRoute('/v1/artifacts/:id', false);
    registerUpdateArtifactRoute('/v1/artifacts/:id/content/binary', true);
    registerUpdateArtifactRoute('/v1/artifacts/:id/memory-decision', false, true);

    // DELETE /v1/artifacts/:id - Delete artifact
    const registerDeleteArtifactRoute = (url: string, requiresRevision: boolean) => app.delete(url, {
        preHandler: app.authenticate,
        schema: {
            params: z.strictObject({
                id: z.string(),
                expectedHeaderVersion: z.optional(z.coerce.number().check(z.int(), z.nonnegative())),
                expectedBodyVersion: z.optional(z.coerce.number().check(z.int(), z.nonnegative())),
            }).check(z.refine((params) => !requiresRevision
                || (params.expectedHeaderVersion !== undefined && params.expectedBodyVersion !== undefined))),
            response: {
                200: z.object({
                    success: z.literal(true)
                }),
                403: z.object({ error: z.literal('artifact_access_forbidden') }),
                404: z.object({
                    error: z.literal('Artifact not found')
                }),
                409: z.object({ error: z.literal('version-mismatch') }),
                500: z.object({
                    error: z.literal('Failed to delete artifact')
                })
            }
        }
    }, async (request, reply) => {
        const userId = request.userId;
        const { id } = request.params;

        try {
            const result = await deleteArtifact({
                actorUserId: userId,
                artifactId: id,
                authentication: readSessionAccessAuthenticationFromRequest(request),
                ...(request.params.expectedHeaderVersion !== undefined && request.params.expectedBodyVersion !== undefined
                    ? { expectedRevision: { headerVersion: request.params.expectedHeaderVersion, bodyVersion: request.params.expectedBodyVersion } } : {}),
            });
            if (!result.ok) {
                if (result.error === 'version-mismatch') return reply.code(409).send({ error: 'version-mismatch' });
                if (result.error === 'artifact_access_forbidden') return reply.code(403).send({ error: 'artifact_access_forbidden' });
                if (result.error === 'not-found') {
                    return reply.code(404).send({ error: 'Artifact not found' });
                }

                return reply.code(500).send({ error: 'Failed to delete artifact' });
            }

            const deletePayload = buildDeleteArtifactUpdate(id, result.cursor.resolveCursor(), randomKeyNaked(12));
            eventRouter.emitUpdate({
                userId,
                payload: deletePayload,
                recipientFilter: { type: 'user-scoped-only' }
            });

            return reply.send({ success: true });
        } catch (error) {
            log({ module: 'api', level: 'error' }, `Failed to delete artifact: ${error}`);
            return reply.code(500).send({ error: 'Failed to delete artifact' });
        }
    });
    registerDeleteArtifactRoute('/v1/artifacts/:id', false);
    registerDeleteArtifactRoute('/v1/artifacts/:id/revision/:expectedHeaderVersion/:expectedBodyVersion', true);
}
