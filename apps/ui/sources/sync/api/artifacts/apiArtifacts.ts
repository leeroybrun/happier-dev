import { pick, type ZodMiniType } from 'zod/mini';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { projectConfirmedActionHttpRefusal } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { randomUUID } from '@/platform/randomUUID';
import { ArtifactTemplateAcceptedVersionResponseV1Schema, type ArtifactTemplateAcceptedVersionInputV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { ArtifactKindCoverageV1Schema, type ArtifactCoarseKindV1, type ArtifactKindCoverageV1, type ArtifactKindWriteBatchInputV1, type ArtifactTeamResourceKindV1 } from '@happier-dev/protocol/artifacts/artifactKindV1';
import { requireArtifactKindCoverageV1, requireArtifactSharedFolderListScopeV1 } from '@happier-dev/protocol/artifacts/artifactListSelectionV1';
import type { ApprovalArtifactStateV1 } from '@happier-dev/protocol/approvals/approvalArtifactKindV1';
import { ArtifactRestoreHttpSuccessV1Schema } from '@happier-dev/protocol/artifacts/artifactRevisionV1';
import { MemoryDecisionSourceErrorCodeV1Schema } from '@happier-dev/protocol/prompts/library/memoryActionsV1';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { backoff } from '@/utils/timing/time';
import { ARTIFACT_APPROVAL_PROFILE_RULES_CHANGE_QUERY_V1, type ApprovalProfileRulesChangeV1 } from '@happier-dev/protocol/artifacts/artifactMutationHttpV1';
import { Artifact, ArtifactCreateRequest, ArtifactUpdateRequest, ArtifactUpdateResponse, type ArtifactListItem } from '@/sync/domains/artifacts/artifactTypes';
import { HappyError } from '@/utils/errors/errors';
import { createServerFetchForActiveServer, serverFetch, type ServerFetch } from '@/sync/http/client';
import { encodeBase64 } from '@/encryption/base64';
import { ARTIFACT_UPLOAD_CONTENT_TYPE_V1, ARTIFACT_UPLOAD_PATH_V1, iterateArtifactUploadFrameV1,
    type ArtifactUploadDestinationV1 } from '@happier-dev/transfers';
import { PROJECT_SETUP_REVIEW_UNAVAILABLE_V1 } from '@happier-dev/protocol/projects/projectSetupV1';
import { TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1, TeamArtifactCreateRecipientsResponseV1Schema, ArtifactAccessErrorCodeV1Schema, ArtifactAccessGrantsListResponseV1Schema, ArtifactAccessGrantMutationResponseV1Schema, ArtifactAccessRecipientCensusResponseV1Schema, ArtifactOwedRecipientCensusPageV1Schema, ArtifactRecipientKeyEnvelopeCommitResponseV1Schema, type ArtifactAccessGrantsListInputV1, type ArtifactAccessGrantSetInputV1, type ArtifactAccessGrantRemoveInputV1, type ArtifactRecipientKeyEnvelopeCommitInputV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { isPlainArtifactDataKeyMarker } from '@happier-dev/protocol/storage/artifactStoredContent';
import { PrivateBinaryStorageUnavailableResponseV1Schema } from '@happier-dev/protocol/storage/binaryBlobV1';
import { ArtifactPublicAudienceV1ReadSchema, ArtifactRevisionHeadersResponseV1Schema, ArtifactRevisionListResponseV1Schema, ArtifactStoredBodyRevisionV1Schema, ArtifactRevisionTrimResultV1Schema, ArtifactQuotaExceededV1Schema,
    createStorageInventoryQueryV1, parseStorageInventoryResultV1, readArtifactRevisionTrimHttpFailureV1, readStorageInventoryHttpRefusalV1, storageInventoryAcceptV1,
    type StorageInventoryInputV1, type ArtifactRevisionV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import { ArtifactBlobReadResponseV1Schema, ArtifactBlobAccountEncryptionStageV1Schema, type ArtifactBlobStoredContentV1, type ArtifactBlobAccountEncryptionStageV1 } from '@happier-dev/protocol/artifacts/artifactBinaryV1';
import { artifactReadWithoutCurrentCensusV1, ArtifactBinaryBodyPresenceV1Schema, ArtifactCreateHttpResponseV1Schema, ArtifactHttpLockedListItemV1Schema, ArtifactHttpReadV1Schema, ArtifactPlainRecipientReadRefusalV1Schema, ArtifactReadBatchInputV1Schema, ArtifactReadBatchResponseV1Schema, ArtifactStoredSizeBytesV1Schema,
    ArtifactReadHeadersBatchResponseV1Schema, type ArtifactReadBatchResponseV1,
    type ArtifactReadHeadersBatchResponseV1 } from '@happier-dev/protocol/artifacts/artifactAccessV1';
import { createServerHttpRequestBodyItemBudgetV1 } from '@happier-dev/protocol/server/http/requestBodyBoundsV1';
import { resolveAuthCredentialsScopeKey } from '@/auth/storage/resolveAuthCredentialsScopeKey';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverRuntime';
import { createScopedBatchResolutionSingleFlight } from '@/sync/runtime/orchestration/serverScopedRpc/scopedResolutionSingleFlight';
import type { CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/createServerRequestWithServerScope';
import { log } from '@/log';
import { throwIfAborted } from '@/utils/runtime/abortSignals';
import { readTransientAvailabilityFailure } from '@/utils/errors/transientAvailability';
import type { ProjectSourcePublicationPatchV1 } from '@happier-dev/protocol/projects/sources/projectSourceV1';
import { invalidateHomeAccountReadJoins, readHomeAccountReadRevision } from '@/sync/runtime/orchestration/homeAccountChange';
import { createBinaryUploadBody } from '@/sync/runtime/files/binaryUploadBody';
import { publishRecipientKeyEnvelopes } from '@/sync/api/recipientKeyEnvelopePublication';
import {
    buildHttpConditionalCacheKey,
    deleteConditionalHttpCacheEntry,
    invalidateConditionalHttpCacheForScope,
    readConditionalHttpCache,
    resolveHttpConditionalScope,
    runCoalescedConditionalHttpRequest,
    writeConditionalHttpCache,
} from '@/sync/api/httpConditionalCache';
/** The /v1/artifacts transport cursor; shared by complete sync and Action paging. */
export function encodeArtifactListCursor(row: Readonly<{ artifactId: string; updatedAt: number }>): string {
    return encodeBase64(new TextEncoder().encode(JSON.stringify({ updatedAt: row.updatedAt, id: row.artifactId })), 'base64url');
}

export async function uploadArtifactContent(credentials: AuthCredentials, destination: ArtifactUploadDestinationV1,
    content: ArtifactBlobStoredContentV1, opts: Pick<ArtifactApiOptions, 'request' | 'signal'> & ArtifactWriteAuthorityOptions): Promise<Response> {
    throwIfAborted(opts.signal);
    const upload = await createBinaryUploadBody(iterateArtifactUploadFrameV1(destination, content), { signal: opts.signal });
    try {
        return await (opts.request ?? serverFetch)(ARTIFACT_UPLOAD_PATH_V1, {
        method: 'POST', body: upload.body,
        headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': ARTIFACT_UPLOAD_CONTENT_TYPE_V1,
            ...(opts.authorityCeiling ? { [AUTHORITY_CEILING_HEADER_V1]: opts.authorityCeiling } : {}) },
        ...(opts.signal ? { signal: opts.signal } : {}),
        }, { includeAuth: false, retry: 'none' });
    } finally { await upload.dispose(); }
}

export async function stageArtifactBlobAccountEncryptionConversion(credentials: AuthCredentials,
    artifactId: string, blobId: string, content: ArtifactBlobStoredContentV1,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal'> = {}): Promise<ArtifactBlobAccountEncryptionStageV1> {
    const response = await uploadArtifactContent(credentials, { kind: 'encryption-conversion', artifactId, blobId }, content, opts);
    if (!response.ok) throw await readWriteRefusal(response, 'Artifact conversion upload failed');
    const stage = ArtifactBlobAccountEncryptionStageV1Schema.safeParse(await response.json());
    if (!stage.success) throw new HappyError('Artifact conversion upload is unavailable', false, { code: 'artifact_content_unavailable' });
    return stage.data;
}

export async function cancelArtifactBlobAccountEncryptionConversion(credentials: AuthCredentials, uploadId: string,
    opts: Pick<ArtifactApiOptions, 'request'> = {}): Promise<void> {
    const response = await (opts.request ?? serverFetch)(`/v1/artifacts/content/uploads/${encodeURIComponent(uploadId)}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${credentials.token}` },
    }, { includeAuth: false, retry: 'none' });
    if (!response.ok) throw await readWriteRefusal(response, 'Artifact conversion cancellation failed');
}

/** A write the server refused for an operator storage budget (`quota_exceeded`), naming the budget and its sizes. */
export class ArtifactQuotaExceededError extends HappyError {
    readonly quota: Readonly<{ budget: 'document' | 'account'; limitBytes: number; usedBytes: number }>;
    constructor(quota: ArtifactQuotaExceededError['quota']) {
        super('quota_exceeded', false, { status: 413, code: 'quota_exceeded' });
        // HappyError installs its own prototype; retain this typed quota boundary.
        Object.setPrototypeOf(this, new.target.prototype);
        this.quota = quota;
    }
}

/** A write refusal keeps the budget or availability cause at the HTTP boundary. */
async function readWriteRefusal(response: Response, fallback: string): Promise<HappyError> {
    const value: unknown = await response.json().catch(() => null);
    const quota = response.status === 413 ? ArtifactQuotaExceededV1Schema.safeParse(value) : null;
    if (quota?.success) return new ArtifactQuotaExceededError({ budget: quota.data.budget, limitBytes: quota.data.limitBytes, usedBytes: quota.data.usedBytes });
    if (response.status === 503) {
        const storage = PrivateBinaryStorageUnavailableResponseV1Schema.safeParse(value);
        if (storage.success) return new HappyError(storage.data.error, false, {
            status: response.status, kind: 'config', code: storage.data.error, details: { reason: storage.data.reason },
        });
    }
    const message = value && typeof value === 'object' && typeof Reflect.get(value, 'error') === 'string' ? String(Reflect.get(value, 'error')) : fallback;
    const sourceError = MemoryDecisionSourceErrorCodeV1Schema.safeParse(message);
    const transient = readTransientAvailabilityFailure(message);
    if (transient) {
        const refusal = projectConfirmedActionHttpRefusal(
            { ok: false as const, errorCode: transient.code, error: transient.code }, response.status, value);
        return new HappyError(refusal.error, true, { ...refusal, code: refusal.errorCode, status: response.status });
    }
    const code = sourceError.success ? sourceError.data
        : response.status === 403 && message === 'artifact_access_forbidden' ? message : undefined;
    // Every Action that saves a document shows this refusal, not only the generic document Actions.
    const cause = code ? { ok: false as const, errorCode: code, error: code, effectAttempted: false } : undefined;
    return new HappyError(response.status >= 500 && !code ? fallback : message,
        response.status === 408 || response.status === 429 || response.status >= 500,
        { status: response.status, ...(code ? { code } : {}), ...(cause ? { cause } : {}) });
}

const artifactCreationProjectionSchema = pick(ArtifactCreateHttpResponseV1Schema, { created: true });

const artifactAuthorityProjectionSchema = pick(ArtifactHttpReadV1Schema, {
    ownerAccountId: true, owner: true, access: true, canManageGrants: true, canDelete: true, encryptionMode: true,
});

/** Released Homes send the owner Account alone. A second owner fact must agree with it, never replace it. */
function hasOneArtifactOwner({ owner, ownerAccountId }: Pick<Artifact, 'owner' | 'ownerAccountId'>): boolean {
    if (owner?.kind === 'team') return ownerAccountId === undefined;
    return ownerAccountId !== undefined && (owner === undefined || owner.accountId === ownerAccountId);
}

function readArtifactResponse(value: unknown): Artifact {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new HappyError('Artifact content is unavailable', false, { code: 'artifact_content_unavailable' });
    }
    // Copy only what the Home sent. A fact it leaves out must stay absent, or the Review content tag can't be computed.
    const projection = artifactAuthorityProjectionSchema.safeParse(Object.fromEntries(
        Object.keys(artifactAuthorityProjectionSchema.shape).filter(key => Object.hasOwn(value, key))
            .map(key => [key, Reflect.get(value, key)])));
    if (!projection.success || !hasOneArtifactOwner(projection.data)) {
        throw new HappyError('Artifact content is unavailable', false, { code: 'artifact_content_unavailable' });
    }
    if ((projection.data.encryptionMode === 'plain') !== isPlainArtifactDataKeyMarker(Reflect.get(value, 'dataEncryptionKey'))) {
        throw new HappyError('Artifact content does not match its owner Account mode', false, { code: 'artifact_account_mode_mismatch' });
    }
    return { ...value as Artifact, ...projection.data,
        ...(Object.hasOwn(value, 'storedSizeBytes') ? { storedSizeBytes: ArtifactStoredSizeBytesV1Schema.parse(Reflect.get(value, 'storedSizeBytes')) } : {}),
        ...(Object.hasOwn(value, 'hasBinaryBody') ? { hasBinaryBody: ArtifactBinaryBodyPresenceV1Schema.parse(Reflect.get(value, 'hasBinaryBody')) } : {}),
        ...(Object.hasOwn(value, 'ownerDisplayName') ? { ownerDisplayName: ArtifactHttpReadV1Schema.shape.ownerDisplayName.parse(Reflect.get(value, 'ownerDisplayName')) } : {}),
        ...(Object.hasOwn(value, 'sharedWithTeamScope') ? { sharedWithTeamScope: ArtifactHttpReadV1Schema.shape.sharedWithTeamScope.parse(Reflect.get(value, 'sharedWithTeamScope')) } : {}),
        ...(Object.hasOwn(value, 'bodyWrittenBy') ? { bodyWrittenBy: ArtifactHttpReadV1Schema.shape.bodyWrittenBy.parse(Reflect.get(value, 'bodyWrittenBy')) } : {}),
        publicAudience: ArtifactPublicAudienceV1ReadSchema.parse(Reflect.get(value, 'publicAudience')) };
}

/** One row this App cannot read never fails its neighbours. The log names no content. */
function reportSkippedArtifactRows(source: 'list' | 'batch', skippedRows: number, rows: number): void {
    if (skippedRows > 0) log.log(`📦 Artifacts: skipped ${skippedRows} of ${rows} ${source} rows this App cannot read`);
}

function readArtifactListItem(value: unknown): ArtifactListItem {
    if (value && typeof value === 'object' && Object.hasOwn(value, 'availability')) {
        const locked = ArtifactHttpLockedListItemV1Schema.safeParse(value);
        if (!locked.success || !hasOneArtifactOwner(locked.data)) throw new HappyError('Artifact content is unavailable', false, { code: 'artifact_content_unavailable' });
        return locked.data;
    }
    return readArtifactResponse(value);
}

export type ArtifactApiOptions = Readonly<{
    audience?: 'received';
    /** Exact Source parent whose selected setup attachment admits this read. */
    projectSourceId?: string;
    projectSourcePatch?: ProjectSourcePublicationPatchV1;
    serverId?: string;
    coarseKind?: ArtifactCoarseKindV1;
    kinds?: readonly string[];
    approvalStates?: readonly ApprovalArtifactStateV1[];
    approvalSessionIds?: readonly string[];
    browserListed?: true;
    /** Owner-only legacy header repair, mutually exclusive with kind selectors. */
    unclassified?: boolean | 'coarse' | 'approval';
    includeBody?: boolean;
    includeBinaryBodyPresence?: true;
    includeStoredSize?: boolean;
    retry?: 'default' | 'none';
    request?: ServerFetch;
    /** A captured neutral transport; each consumer still owns disclosure admission. */
    readTransport?: CapturedServerReadTransport;
    /** An exact frontier or mutation witness must not borrow an earlier observation. */
    fresh?: boolean;
    limit?: number;
    cursor?: string;
    signal?: AbortSignal;
    /** Inventory selection only; the server remains the access authority. */
    ownerAccountId?: string;
}>;

export type ArtifactTeamListApiOptions = ArtifactApiOptions & Readonly<{
    sharedWithTeamId: string;
    teamResourceKind?: ArtifactTeamResourceKindV1;
}>;

type ArtifactSharedFolderListApiOptions = ArtifactApiOptions & Readonly<{ sharedFolderId: string }>;

type ArtifactReadBatchItem = ArtifactReadBatchResponseV1['items'][number] | ArtifactReadHeadersBatchResponseV1['items'][number];
type ArtifactReadBatchOptions = Pick<ArtifactApiOptions, 'request' | 'signal' | 'readTransport' | 'fresh'>;
type PreparedArtifactReadBatch<T> = Readonly<{ release: () => void; read: (artifactIds: readonly string[]) => Promise<T> }>;
type ArtifactListPage = Readonly<{ items: ArtifactListItem[]; hasUnclassified?: boolean; kindCoverage?: ArtifactKindCoverageV1;
    /** Follows the rows the Home returned, so a skipped row cannot end or repeat the list. */
    nextCursor?: string;
    /** This App could not read one or more rows of the page. */
    skippedRows?: number }>;
const artifactDetailReads = createScopedBatchResolutionSingleFlight<ArtifactReadBatchItem>();

const ARTIFACTS_LIST_CACHE_NAMESPACE = 'artifacts-list';
const ARTIFACTS_DETAIL_CACHE_NAMESPACE = 'artifacts-detail';
const ARTIFACTS_REVISIONS_CACHE_NAMESPACE = 'artifacts-revisions';

function resolveArtifactConditionalScope(
    namespace: string,
    credentials: AuthCredentials,
    opts: Pick<ArtifactApiOptions, 'serverId' | 'request' | 'readTransport'>,
) {
    return resolveHttpConditionalScope({
        namespace,
        token: credentials.token,
        credentials,
        serverId: opts.serverId ?? opts.readTransport?.serverId,
        request: opts.readTransport ?? opts.request,
    });
}

function buildArtifactConditionalKey(
    namespace: string,
    credentials: AuthCredentials,
    opts: Pick<ArtifactApiOptions, 'serverId' | 'request' | 'readTransport'>,
    routeAndQuery: string,
) {
    const scope = resolveArtifactConditionalScope(namespace, credentials, opts);
    const revSuffix = scope.serverId ? `\0rev:${readHomeAccountReadRevision(scope.serverId)}` : '';
    const cacheKey = buildHttpConditionalCacheKey(scope, `${routeAndQuery}${revSuffix}`);
    return { scope, cacheKey };
}

function invalidateArtifactConditionalCaches(
    credentials: AuthCredentials,
    opts: Pick<ArtifactApiOptions, 'serverId' | 'request' | 'readTransport'>,
): void {
    for (const namespace of [
        ARTIFACTS_LIST_CACHE_NAMESPACE,
        ARTIFACTS_DETAIL_CACHE_NAMESPACE,
        ARTIFACTS_REVISIONS_CACHE_NAMESPACE,
    ]) {
        invalidateConditionalHttpCacheForScope(
            resolveArtifactConditionalScope(namespace, credentials, opts),
        );
    }
}

/** A write may commit even when its acknowledgement is refused or lost. */
function artifactMutationAttempt<T>(
    credentials: AuthCredentials,
    opts: Pick<ArtifactApiOptions, 'serverId' | 'request' | 'readTransport'>,
    operation: () => Promise<T>,
): Promise<T> {
    const forget = () => {
        if (opts.serverId) invalidateHomeAccountReadJoins(opts.serverId);
        if (opts.readTransport) {
            const scope = opts.readTransport.scope ?? opts.readTransport.key;
            artifactDetailReads.invalidate(scope);
        }
        invalidateArtifactConditionalCaches(credentials, opts);
    };
    forget();
    return operation().finally(forget);
}

function captureArtifactReadBinding(opts: Pick<ArtifactApiOptions, 'request' | 'readTransport'>) {
    const active = getActiveServerSnapshot();
    const activeRequest = opts.request || opts.readTransport ? undefined : createServerFetchForActiveServer(active);
    const key = opts.readTransport?.key;
    // Opaque callbacks may own another caller's cancellation or carrier lease.
    // Only a proven neutral binding can share its physical continuation.
    const scope = opts.readTransport?.scope ?? key ?? (opts.request ? {} : JSON.stringify([
        active.serverId, active.serverUrl, active.generation, readHomeAccountReadRevision(active.serverId),
    ]));
    const read = async <T>(path: string, init: RequestInit, consume: (response: Response) => Promise<T>): Promise<T> => {
        const options = { includeAuth: false, retry: 'none' } as const;
        if (opts.readTransport) return opts.readTransport.read(path, init, options, consume);
        if (activeRequest) return activeRequest(path, init, options, consume);
        return consume(await opts.request!(path, init, options));
    };
    return { scope, key, read };
}

/** Only the sign-in of the caller's own Team is missing: a cause the opened page can act on. */
export function artifactTeamSignInError(signInTeamId: string): HappyError {
    return new HappyError('team_authentication_required', false, { code: 'team_authentication_required', status: 403, details: { signInTeamId } });
}

/** Both HTTP read forms retain the incumbent single-read status classification. */
async function artifactHttpReadError(response: Response, fallback: string, code?: string): Promise<HappyError> {
    const payload: unknown = await response.json().catch(() => null);
    const errorCode = payload && typeof payload === 'object' ? Reflect.get(payload, 'error') : undefined;
    if (response.status === 409) {
        const refusal = ArtifactPlainRecipientReadRefusalV1Schema.safeParse(payload);
        if (refusal.success) {
            const { error, reason } = refusal.data;
            return new HappyError(error, false, { code: error, status: response.status, details: { reason } });
        }
        if (errorCode === 'artifact_content_unavailable' || errorCode === PROJECT_SETUP_REVIEW_UNAVAILABLE_V1) {
            return new HappyError(errorCode, false, { code: errorCode, status: response.status });
        }
    }
    const transient = readTransientAvailabilityFailure(errorCode);
    if (transient) {
        const refusal = projectConfirmedActionHttpRefusal(
            { ok: false as const, errorCode: transient.code, error: transient.code }, response.status, payload);
        return new HappyError(refusal.error, true, { ...refusal, code: refusal.errorCode, status: response.status });
    }
    if (response.status === 503 && errorCode === 'artifact_content_unavailable') {
        return new HappyError(errorCode, true, { status: response.status, code: errorCode });
    }
    if (response.status === 403) {
        const refusal = ArtifactAccessErrorCodeV1Schema.safeParse(payload && typeof payload === 'object' ? Reflect.get(payload, 'error') : undefined);
        return new HappyError(refusal.success ? refusal.data : fallback, false,
            { status: response.status, code: refusal.success ? refusal.data : code ?? 'content_unavailable' });
    }
    if (response.status === 404) {
        const signInTeamId: unknown = payload && typeof payload === 'object' ? Reflect.get(payload, 'signInTeamId') : undefined;
        if (typeof signInTeamId === 'string') return artifactTeamSignInError(signInTeamId);
        // The Home's typed 404 body names a deleted or unknown Artifact; the read's own code covers other unavailability.
        const gone = payload && typeof payload === 'object' && Reflect.get(payload, 'error') === 'Artifact not found';
        return new HappyError('Artifact not found', false, { status: 404, code: gone ? 'artifact_not_found' : code ?? 'not_found' });
    }
    if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
        let message = fallback;
        if (payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string') message = payload.error;
        return new HappyError(message, false, { status: response.status,
            ...(code ? { code } : response.status === 401 || response.status === 403 ? { code: 'content_unavailable' } : {}) });
    }
    return new HappyError(`${fallback}: ${response.status}`, true, {
        status: response.status,
        code: code && response.status >= 500 ? 'service_unavailable' : code,
    });
}

/** Selected headers and details share one acquisition owner, with separate projection demand. */
export function prepareArtifactReadBatch(credentials: AuthCredentials,
    opts: ArtifactReadBatchOptions & { projection: 'headers' }): PreparedArtifactReadBatch<ArtifactReadHeadersBatchResponseV1['items']>;
export function prepareArtifactReadBatch(credentials: AuthCredentials,
    opts?: ArtifactReadBatchOptions): PreparedArtifactReadBatch<ArtifactReadBatchResponseV1['items']>;
export function prepareArtifactReadBatch(credentials: AuthCredentials,
    opts: ArtifactReadBatchOptions & { projection?: 'headers' } = {}) {
    throwIfAborted(opts.signal);
    const binding = captureArtifactReadBinding(opts);
    const reservation = artifactDetailReads.reserve(JSON.stringify(['artifact-read', opts.projection ?? 'full',
        binding.key, resolveAuthCredentialsScopeKey(credentials)]),
        { scope: binding.scope, signal: opts.signal, fresh: opts.fresh });
    return {
        release: reservation.release,
        async read(artifactIds: readonly string[]): Promise<ArtifactReadBatchItem[]> {
            try {
                throwIfAborted(opts.signal);
                if (artifactIds.length === 0) return [];
                const input = ArtifactReadBatchInputV1Schema.parse({ artifactIds });
                const inputShell = opts.projection === 'headers' ? { artifactIds: [], projection: 'headers' as const } : { artifactIds: [] };
                const result = await reservation.run(input.artifactIds, async (demandedIds, sharedSignal) => {
                    const items = new Map<string, ArtifactReadBatchItem>();
                    const batches: string[][] = [];
                    let batch: string[] = [];
                    let budget = createServerHttpRequestBodyItemBudgetV1(inputShell);
                    for (const id of demandedIds) {
                        if (!budget.tryAdmit(id)) {
                            if (batch.length === 0) throw new HappyError('Artifact identity exceeds the HTTP request body limit', false, { status: 413 });
                            batches.push(batch);
                            batch = [];
                            budget = createServerHttpRequestBodyItemBudgetV1(inputShell);
                            if (!budget.tryAdmit(id)) throw new HappyError('Artifact identity exceeds the HTTP request body limit', false, { status: 413 });
                        }
                        batch.push(id);
                    }
                    if (batch.length) batches.push(batch);
                    for (const ids of batches) {
                        throwIfAborted(sharedSignal);
                        const consume = async (response: Response) => {
                            if (!response.ok) throw await artifactHttpReadError(response, 'Artifact details are unavailable', 'artifact_content_unavailable');
                            const value: unknown = await response.json();
                            const parsed = opts.projection === 'headers' ? ArtifactReadHeadersBatchResponseV1Schema.safeParse(value)
                                : ArtifactReadBatchResponseV1Schema.safeParse(value);
                            throwIfAborted(sharedSignal);
                            if (!parsed.success || parsed.data.items.length !== ids.length
                                || parsed.data.items.some((item, index) => item.artifactId !== ids[index])) {
                                throw new HappyError('Artifact detail inventory is incomplete', false, { code: 'artifact_content_unavailable' });
                            }
                            let skippedRows = 0;
                            const read = parsed.data.items.map((item): ArtifactReadBatchItem => {
                                if (!item.ok) return item;
                                try { readArtifactListItem(item.artifact); return item; }
                                catch {
                                    skippedRows += 1;
                                    return { artifactId: item.artifactId, ok: false, error: 'artifact_content_unavailable', status: 409, retryable: false };
                                }
                            });
                            reportSkippedArtifactRows('batch', skippedRows, read.length);
                            return read;
                        };
                        const { headerName, headerValue } = artifactReadWithoutCurrentCensusV1;
                        const init = { method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json',
                            ...(opts.projection === 'headers' ? {} : { [headerName]: headerValue }) },
                            body: JSON.stringify({ ...inputShell, artifactIds: ids }), signal: sharedSignal };
                        const page = await binding.read('/v1/artifacts/read', init, consume);
                        for (const item of page) items.set(item.artifactId, item);
                    }
                    return items;
                });
                throwIfAborted(opts.signal);
                return input.artifactIds.map(id => {
                    const item = result.get(id);
                    if (!item) throw new HappyError('Artifact detail inventory is incomplete', false, { code: 'artifact_content_unavailable' });
                    return item;
                });
            } finally { reservation.release(); }
        },
    };
}

export function fetchArtifactReadBatch(credentials: AuthCredentials, artifactIds: readonly string[],
    opts: ArtifactReadBatchOptions & { projection: 'headers' }): Promise<ArtifactReadHeadersBatchResponseV1['items']>;
export function fetchArtifactReadBatch(credentials: AuthCredentials, artifactIds: readonly string[],
    opts?: ArtifactReadBatchOptions): Promise<ArtifactReadBatchResponseV1['items']>;
export async function fetchArtifactReadBatch(credentials: AuthCredentials, artifactIds: readonly string[],
    opts: ArtifactReadBatchOptions & { projection?: 'headers' } = {}): Promise<ArtifactReadBatchItem[]> {
    throwIfAborted(opts.signal);
    if (artifactIds.length === 0) return [];
    return await prepareArtifactReadBatch(credentials, opts).read(artifactIds);
}

/** Authenticated bytes only: verify the requested identity and owner mode before opening. */
export async function fetchArtifactBlob(credentials: AuthCredentials, artifactId: string, blobId: string,
    ownerMode: 'plain' | 'e2ee', opts: Pick<ArtifactApiOptions, 'request' | 'signal'> = {}) {
    throwIfAborted(opts.signal);
    const response = await (opts.request ?? serverFetch)(`/v1/artifacts/${encodeURIComponent(artifactId)}/blobs/${encodeURIComponent(blobId)}`, {
        headers: { Authorization: `Bearer ${credentials.token}` }, ...(opts.signal ? { signal: opts.signal } : {}),
    }, { includeAuth: false, retry: 'none' });
    throwIfAborted(opts.signal);
    if (!response.ok) throw await artifactHttpReadError(response, 'Artifact file is unavailable', 'artifact_content_unavailable');
    const parsed = ArtifactBlobReadResponseV1Schema.safeParse(await response.json());
    throwIfAborted(opts.signal);
    if (!parsed.success || parsed.data.blobId !== blobId) throw new HappyError('Artifact file is unavailable', false,
        { code: 'artifact_content_unavailable' });
    if ((ownerMode === 'plain') !== (parsed.data.content.t === 'plain')) throw new HappyError('Artifact file does not match its owner Account mode', false,
        { code: 'artifact_account_mode_mismatch' });
    return parsed.data;
}

/** Read the complete retained-body inventory through the captured Account transport. */
export async function fetchArtifactRevisions(
    credentials: AuthCredentials,
    artifactId: string,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal'> = {},
) {
    return readArtifactRevisions(credentials, artifactId, ArtifactRevisionListResponseV1Schema, '', opts);
}

export async function fetchArtifactBodyRevision(credentials: AuthCredentials, artifactId: string, bodyVersion: number,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId'> = {}) {
    const path = `/v1/artifacts/${encodeURIComponent(artifactId)}/revisions/${bodyVersion}`;
    throwIfAborted(opts.signal);
    const { scope, cacheKey } = buildArtifactConditionalKey(ARTIFACTS_REVISIONS_CACHE_NAMESPACE, credentials, opts, path);
    const result = await runCoalescedConditionalHttpRequest(cacheKey, async (sharedSignal) => {
        throwIfAborted(sharedSignal);
        const cached = readConditionalHttpCache<ReturnType<typeof ArtifactStoredBodyRevisionV1Schema.parse> | null>(cacheKey);
        const response = await (opts.request ?? serverFetch)(path, {
            headers: {
                Authorization: `Bearer ${credentials.token}`,
                'Content-Type': 'application/json',
                ...(cached ? { 'If-None-Match': cached.etag } : {}),
            },
            signal: sharedSignal,
        }, { includeAuth: false, retry: 'none' });
        throwIfAborted(sharedSignal);
        if (response.status === 304 && cached) {
            return cached.value;
        }
        if (response.status === 404) {
            deleteConditionalHttpCacheEntry(cacheKey);
            const refusal: unknown = await response.json().catch(() => null);
            throwIfAborted(sharedSignal);
            // A Home without this route returns the global API 404. A typed Artifact 404 is terminal.
            if (refusal && typeof refusal === 'object' && Reflect.get(refusal, 'error') === 'Not found'
                && Reflect.get(refusal, 'method') === 'GET') {
                const inventory = await fetchArtifactRevisions(credentials, artifactId, { ...opts, signal: sharedSignal });
                return inventory.revisions.find(row => row.bodyVersion === bodyVersion) ?? null;
            }
            return null;
        }
        if (!response.ok) {
            if (response.status === 401 || response.status === 403) deleteConditionalHttpCacheEntry(cacheKey);
            throw await artifactHttpReadError(response, 'Artifact revision is unavailable', 'artifact_content_unavailable');
        }
        const selected = ArtifactStoredBodyRevisionV1Schema.safeParse(await response.json());
        throwIfAborted(sharedSignal);
        if (!selected.success || selected.data.bodyVersion !== bodyVersion)
            throw new HappyError('Artifact revision is unavailable', false, { code: 'artifact_content_unavailable' });
        const responseEtag = response.headers?.get?.('etag')?.trim();
        writeConditionalHttpCache(scope, cacheKey, responseEtag ? { etag: responseEtag, value: selected.data } : null);
        return selected.data;
    }, opts.signal);
    throwIfAborted(opts.signal);
    return result;
}

export async function fetchArtifactRevisionHeaders(credentials: AuthCredentials, artifactId: string,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId'> = {}) {
    return readArtifactRevisions(credentials, artifactId, ArtifactRevisionHeadersResponseV1Schema, '?projection=headers', opts);
}

async function readArtifactRevisions<T>(credentials: AuthCredentials, artifactId: string, schema: ZodMiniType<T>,
    query: string, opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId'>) {
    throwIfAborted(opts.signal);
    const path = `/v1/artifacts/${encodeURIComponent(artifactId)}/revisions${query}`;
    const { scope, cacheKey } = buildArtifactConditionalKey(ARTIFACTS_REVISIONS_CACHE_NAMESPACE, credentials, opts, path);
    const result = await runCoalescedConditionalHttpRequest(cacheKey, async (sharedSignal) => {
        throwIfAborted(sharedSignal);
        const cached = readConditionalHttpCache<T>(cacheKey);
        const response = await (opts.request ?? serverFetch)(path, {
            headers: {
                Authorization: `Bearer ${credentials.token}`,
                'Content-Type': 'application/json',
                ...(cached ? { 'If-None-Match': cached.etag } : {}),
            },
            signal: sharedSignal,
        }, { includeAuth: false, retry: 'none' });
        throwIfAborted(sharedSignal);
        if (response.status === 304 && cached) {
            return cached.value;
        }
        if (!response.ok) {
            if (response.status === 401 || response.status === 403 || response.status === 404) {
                deleteConditionalHttpCacheEntry(cacheKey);
            }
            throw await artifactHttpReadError(response, 'Artifact revisions are unavailable', 'artifact_content_unavailable');
        }
        const parsed = schema.safeParse(await response.json());
        throwIfAborted(sharedSignal);
        if (!parsed.success) throw new HappyError('Artifact revision inventory is incomplete', false, { code: 'artifact_content_unavailable' });
        const responseEtag = response.headers?.get?.('etag')?.trim();
        writeConditionalHttpCache(scope, cacheKey, responseEtag ? { etag: responseEtag, value: parsed.data } : null);
        return parsed.data;
    }, opts.signal);
    throwIfAborted(opts.signal);
    return result;
}

export async function trimArtifactRevisions(credentials: AuthCredentials, artifactId: string,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId' | 'readTransport'> = {}) {
    throwIfAborted(opts.signal);
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    return artifactMutationAttempt(credentials, mutationOptions, async () => {
        const response = await (opts.request ?? serverFetch)(`/v1/artifacts/${encodeURIComponent(artifactId)}/revisions`, {
            method: 'DELETE', headers: { Authorization: `Bearer ${credentials.token}` }, signal: opts.signal,
        }, { includeAuth: false, retry: 'none' });
        throwIfAborted(opts.signal);
        if (!response.ok) {
            const payload: unknown = await response.clone().json().catch(() => null);
            const refusal = readArtifactRevisionTrimHttpFailureV1(response.status, payload);
            if (refusal) throw new HappyError(refusal.error, response.status >= 500, { ...refusal, code: refusal.errorCode, status: response.status });
            throw await artifactHttpReadError(response, 'Artifact revisions could not be cleared', 'artifact_content_unavailable');
        }
        const result = ArtifactRevisionTrimResultV1Schema.parse(await response.json());
        throwIfAborted(opts.signal);
        return result;
    });
}

export async function fetchStorageInventory(credentials: AuthCredentials,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal'> & { input?: StorageInventoryInputV1 } = {}) {
    throwIfAborted(opts.signal);
    const input = opts.input ?? {};
    const accept = storageInventoryAcceptV1(input);
    const response = await (opts.request ?? serverFetch)(`/v1/artifacts/storage/usage?${createStorageInventoryQueryV1(input)}`, {
        headers: { Authorization: `Bearer ${credentials.token}`, ...(accept ? { Accept: accept } : {}) },
        ...(opts.signal ? { signal: opts.signal } : {}),
    }, { includeAuth: false, retry: 'none' });
    throwIfAborted(opts.signal);
    if (!response.ok) {
        const payload: unknown = await response.clone().json().catch(() => null);
        const refusal = readStorageInventoryHttpRefusalV1(response.status, payload);
        if (refusal) throw new HappyError(refusal, false, { code: refusal });
        throw await artifactHttpReadError(response, 'Storage inventory is unavailable', 'content_unavailable');
    }
    const parsed = parseStorageInventoryResultV1(await response.json(), accept);
    throwIfAborted(opts.signal);
    if (parsed.success) return parsed.data;
    throw new HappyError('Artifact storage usage is unavailable', false, { code: 'content_unavailable' });
}

/** The key holder may reseal the selected body with new restore attribution; its content stays unchanged. */
export async function restoreArtifactRevision(credentials: AuthCredentials, input: Readonly<{
    kind?: string;
    artifactId: string; bodyVersion: number; header: string; body?: string; expectedRevision: ArtifactRevisionV1;
    provenance?: string | null; provenanceDataEncryptionKey?: string | null; expectedOwnerContentPublicKeyFingerprint?: string;
}>, opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId' | 'readTransport'> = {}) {
    throwIfAborted(opts.signal);
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    const request = opts.request ?? createServerFetchForActiveServer(active);
    return artifactMutationAttempt(credentials, mutationOptions, async () => {
        const response = await request(`/v1/artifacts/${encodeURIComponent(input.artifactId)}/revisions/${input.bodyVersion}/restore`, {
            method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ header: input.header, ...(input.kind ? { kind: input.kind } : {}), expectedHeaderVersion: input.expectedRevision.headerVersion,
                expectedBodyVersion: input.expectedRevision.bodyVersion, ...(input.body === undefined ? {} : { body: input.body }),
                ...(input.provenance === undefined ? {} : { provenance: input.provenance }),
                ...(input.provenanceDataEncryptionKey === undefined ? {} : { provenanceDataEncryptionKey: input.provenanceDataEncryptionKey }),
                ...(input.expectedOwnerContentPublicKeyFingerprint === undefined ? {}
                    : { expectedOwnerContentPublicKeyFingerprint: input.expectedOwnerContentPublicKeyFingerprint }) }),
            ...(opts.signal ? { signal: opts.signal } : {}),
        }, { includeAuth: false, retry: 'none' });
        throwIfAborted(opts.signal);
        if (!response.ok) throw await readWriteRefusal(response, 'Artifact restore failed');
        const value: unknown = await response.json();
        throwIfAborted(opts.signal);
        if (value && typeof value === 'object' && Reflect.get(value, 'success') === false
            && Reflect.get(value, 'error') === 'version-mismatch') {
            throw new HappyError('Artifact was modified by another client', false, { code: 'version_mismatch' });
        }
        const acknowledgment = ArtifactRestoreHttpSuccessV1Schema.safeParse(value);
        if (!acknowledgment.success)
            throw new HappyError('Artifact restore result is unavailable', false, { code: 'content_unavailable' });
        const { headerVersion, bodyVersion, persisted } = acknowledgment.data;
        return { revision: { headerVersion, bodyVersion }, persisted };
    });
}

/** One query-hint batch through the canonical header CAS route; the shared writer validates the response. */
export async function postArtifactKindWriteBatch(credentials: AuthCredentials, input: ArtifactKindWriteBatchInputV1,
    opts: Pick<ArtifactApiOptions, 'request' | 'signal' | 'serverId'> = {}): Promise<Readonly<{ status: number; data: unknown }>> {
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    const request = opts.request ?? createServerFetchForActiveServer(active);
    return artifactMutationAttempt(credentials, mutationOptions, async () => {
        const response = await request('/v1/artifacts/query-hints/batch', {
            method: 'POST', headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(input), ...(opts.signal ? { signal: opts.signal } : {}),
        }, { includeAuth: false, retry: 'none' });
        return { status: response.status, data: await response.json().catch(() => null) };
    });
}

/** The existing Artifact HTTP owner carries grants and fenced recipient keys. */
export function createArtifactAccessApi(credentials: AuthCredentials, opts: Pick<ArtifactApiOptions, 'request' | 'serverId' | 'readTransport' | 'projectSourceId' | 'projectSourcePatch'> = {}) {
    // A null Artifact addresses the caller's owned set (`/v1/artifacts/access/<leaf>`).
    const send = async <T>(artifactId: string | null, leaf: string, schema: { parse: (value: unknown) => T },
        method?: string, input?: unknown, signal?: AbortSignal,
        query: Readonly<Record<string, string | undefined>> = {}): Promise<T> => {
        throwIfAborted(signal);
        const active = opts.request ? undefined : getActiveServerSnapshot();
        const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
        const request = opts.request ?? createServerFetchForActiveServer(active);
        const run = async () => {
            const sourceQuery = new URLSearchParams();
            for (const [name, value] of Object.entries(query)) if (value !== undefined) sourceQuery.set(name, value);
            if (leaf === 'recipients' && opts.projectSourceId) {
                sourceQuery.set('projectSourceId', opts.projectSourceId);
                if (opts.projectSourcePatch) sourceQuery.set('projectSourcePatch', JSON.stringify(opts.projectSourcePatch));
            }
            const base = artifactId === null ? '/v1/artifacts' : `/v1/artifacts/${encodeURIComponent(artifactId)}`;
            const path = `${base}/access/${leaf}${sourceQuery.size ? `?${sourceQuery}` : ''}`;
            const conditional = !method && leaf === 'grants'
                ? buildArtifactConditionalKey(ARTIFACTS_DETAIL_CACHE_NAMESPACE, credentials, mutationOptions, path)
                : undefined;
            const cached = conditional ? readConditionalHttpCache<T>(conditional.cacheKey) : undefined;
            const issue = () => request(path, {
                ...(method ? { method } : {}),
                headers: { Authorization: `Bearer ${credentials.token}`, 'Content-Type': 'application/json',
                    ...(cached ? { 'If-None-Match': cached.etag } : {}) },
                ...(input === undefined ? {} : { body: JSON.stringify(input) }),
                ...(signal ? { signal } : {}),
            }, { includeAuth: false, retry: 'none' });
            const response = leaf === 'key-envelopes' ? await publishRecipientKeyEnvelopes(issue, signal) : await issue();
            throwIfAborted(signal);
            if (response.status === 304 && cached) return cached.value;
            const value: unknown = await response.json().catch(() => null);
            throwIfAborted(signal);
            if (!response.ok) {
                if (conditional && (response.status === 401 || response.status === 403 || response.status === 404)) {
                    deleteConditionalHttpCacheEntry(conditional.cacheKey);
                }
                const known = ArtifactAccessErrorCodeV1Schema.safeParse(value && typeof value === 'object' ? Reflect.get(value, 'error') : undefined);
                const transient = readTransientAvailabilityFailure(value && typeof value === 'object' ? Reflect.get(value, 'error') : undefined);
                if (transient) {
                    const failure = projectConfirmedActionHttpRefusal(
                        { ok: false as const, errorCode: transient.code, error: transient.code }, response.status, value);
                    throw Object.assign(createActionExecuteFailureError(failure), { status: response.status });
                }
                const code = known.success ? known.data
                    : response.status === 404 || response.status === 405 ? 'artifact_access_unavailable' : 'artifact_access_failed';
                throw Object.assign(new Error(code), { code, status: response.status });
            }
            const parsed = schema.parse(value);
            if (conditional) {
                const etag = response.headers?.get?.('etag')?.trim();
                writeConditionalHttpCache(conditional.scope, conditional.cacheKey, etag ? { etag, value: parsed } : null);
            }
            return parsed;
        };
        return method && leaf !== 'accepted-version' ? artifactMutationAttempt(credentials, mutationOptions, run) : run();
    };
    return {
        reportAcceptedVersion: async (input: ArtifactTemplateAcceptedVersionInputV1, signal?: AbortSignal): Promise<void> => {
            await send(input.artifactId, 'accepted-version', ArtifactTemplateAcceptedVersionResponseV1Schema, 'PUT', input, signal);
        },
        list: (input: ArtifactAccessGrantsListInputV1, signal?: AbortSignal) =>
            send(input.artifactId, 'grants', ArtifactAccessGrantsListResponseV1Schema, undefined, undefined, signal,
                { requestedAudience: input.requestedAudience === undefined ? undefined : JSON.stringify(input.requestedAudience) }),
        set: (input: ArtifactAccessGrantSetInputV1, signal?: AbortSignal) =>
            send(input.artifactId, 'grants', ArtifactAccessGrantMutationResponseV1Schema, 'PUT', input, signal),
        remove: (input: ArtifactAccessGrantRemoveInputV1, signal?: AbortSignal) =>
            send(input.artifactId, 'grants', ArtifactAccessGrantMutationResponseV1Schema, 'DELETE', input, signal),
        readRecipients: (artifactId: string, signal?: AbortSignal) =>
            send(artifactId, 'recipients', ArtifactAccessRecipientCensusResponseV1Schema, undefined, undefined, signal),
        /** The owner's owed census: only owned, granted Artifacts whose census owes an envelope. */
        readOwedRecipients: (cursor: string | null, signal?: AbortSignal) =>
            send(null, 'recipients/owed', ArtifactOwedRecipientCensusPageV1Schema, undefined, undefined, signal, { cursor: cursor ?? undefined }),
        commitKeyEnvelopes: (input: ArtifactRecipientKeyEnvelopeCommitInputV1, signal?: AbortSignal) =>
            send(input.artifactId, 'key-envelopes', ArtifactRecipientKeyEnvelopeCommitResponseV1Schema, 'POST', { ...input,
                ...(opts.projectSourceId ? { projectSourceId: opts.projectSourceId,
                    ...(opts.projectSourcePatch ? { projectSourcePatch: opts.projectSourcePatch } : {}) } : {}) }, signal),
    };
}

/**
 * Fetch all artifacts for the account
 */
export async function fetchArtifacts(
    credentials: AuthCredentials,
    opts: ArtifactApiOptions = {},
): Promise<ArtifactListItem[]> {
    return (await fetchArtifactListPage(credentials, opts)).items;
}

export async function fetchArtifactListPage(credentials: AuthCredentials,
    opts: ArtifactApiOptions & Partial<Pick<ArtifactTeamListApiOptions, 'sharedWithTeamId' | 'teamResourceKind'> & Pick<ArtifactSharedFolderListApiOptions, 'sharedFolderId'>> = {}): Promise<ArtifactListPage> {
    throwIfAborted(opts.signal);
    const binding = captureArtifactReadBinding(opts);
    const approvalSelected = opts.approvalStates !== undefined || opts.approvalSessionIds !== undefined;
    const scopeSelected = opts.sharedWithTeamId !== undefined || opts.sharedFolderId !== undefined;
    const filtered = opts.coarseKind !== undefined || opts.kinds !== undefined || opts.browserListed === true
        || Boolean(opts.unclassified) || approvalSelected || opts.audience !== undefined || scopeSelected;
    const query = new URLSearchParams();
    if (opts.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts.cursor !== undefined) query.set('cursor', opts.cursor);
    if (opts.audience) query.set('audience', opts.audience);
    if (opts.sharedWithTeamId !== undefined) query.set('sharedWithTeamId', opts.sharedWithTeamId);
    if (opts.sharedFolderId !== undefined) query.set('sharedFolderId', opts.sharedFolderId);
    if (opts.teamResourceKind !== undefined) query.set('teamResourceKind', opts.teamResourceKind);
    if (opts.includeBody) query.set('includeBody', 'true');
    if (opts.includeBinaryBodyPresence) query.set('includeBinaryBodyPresence', 'true');
    if (opts.includeStoredSize) query.set('includeStoredSize', 'true');
    if (opts.coarseKind) query.set('kind', opts.coarseKind);
    if (opts.kinds !== undefined) query.set('kinds', JSON.stringify(opts.kinds));
    if (opts.approvalStates !== undefined) query.set('approvalStates', JSON.stringify(opts.approvalStates));
    if (opts.approvalSessionIds !== undefined) query.set('approvalSessionIds', JSON.stringify(opts.approvalSessionIds));
    if (opts.browserListed) query.set('browserListed', 'true');
    if (opts.unclassified) query.set('unclassified', String(opts.unclassified));
    if (opts.ownerAccountId !== undefined) query.set('ownerAccountId', opts.ownerAccountId);
    const search = query.toString();
    const path = `/v1/artifacts${search ? `?${search}` : ''}`;
    const conditional = opts.fresh
        ? null
        : buildArtifactConditionalKey(ARTIFACTS_LIST_CACHE_NAMESPACE, credentials, opts, path);
    const executeRead = (sharedSignal?: AbortSignal) => {
        const run = () => {
            throwIfAborted(sharedSignal);
            const cached = conditional
                ? readConditionalHttpCache<ArtifactListPage>(conditional.cacheKey)
                : undefined;
            return binding.read(path, {
                ...(sharedSignal ? { signal: sharedSignal } : {}),
                headers: {
                    Authorization: `Bearer ${credentials.token}`,
                    'Content-Type': 'application/json',
                    ...(cached ? { 'If-None-Match': cached.etag } : {}),
                },
            }, async response => {
                throwIfAborted(sharedSignal);
                if (response.status === 304 && cached) {
                    return { ...cached.value, items: [...cached.value.items] };
                }
                if (!response.ok) {
                    if (conditional && (response.status === 401 || response.status === 403 || response.status === 404)) {
                        deleteConditionalHttpCacheEntry(conditional.cacheKey);
                    }
                    if (response.status === 400 || response.status === 404) {
                        let message = 'Failed to fetch artifacts';
                        const error: unknown = await response.clone().json().catch(() => null);
                        if (error && typeof error === 'object' && typeof Reflect.get(error, 'error') === 'string') message = String(Reflect.get(error, 'error'));
                        const code = response.status === 400 ? 'invalid_cursor'
                            : response.status === 404 && message === 'artifact_folder_not_found' ? message : undefined;
                        if (code) throw new HappyError(message, false, { status: response.status, code });
                    }
                    throw await artifactHttpReadError(response, 'Failed to fetch artifacts');
                }
                const value: unknown = await response.json();
                throwIfAborted(sharedSignal);
                requireArtifactSharedFolderListScopeV1(opts.sharedFolderId, value);
                const items: unknown = filtered && value && typeof value === 'object' ? Reflect.get(value, 'items') : value;
                const hasUnclassified: unknown = filtered && value && typeof value === 'object' ? Reflect.get(value, 'hasUnclassified') : undefined;
                const rawCoverage: unknown = filtered && value && typeof value === 'object' ? Reflect.get(value, 'coverage') : undefined;
                const kindCoverage = rawCoverage === undefined ? undefined : ArtifactKindCoverageV1Schema.parse(rawCoverage);
                if (opts.kinds !== undefined || opts.browserListed || approvalSelected || opts.audience || scopeSelected) requireArtifactKindCoverageV1(kindCoverage);
                if (!Array.isArray(items) || (filtered && typeof hasUnclassified !== 'boolean')) {
                    throw new HappyError('Artifact content is unavailable', false, { code: 'artifact_content_unavailable' });
                }
                const data: ArtifactListItem[] = [];
                let last: Readonly<{ artifactId: string; updatedAt: number }> | undefined;
                for (const row of items as readonly unknown[]) {
                    const id: unknown = row && typeof row === 'object' ? Reflect.get(row, 'id') : undefined;
                    const updatedAt: unknown = row && typeof row === 'object' ? Reflect.get(row, 'updatedAt') : undefined;
                    if (typeof id === 'string' && typeof updatedAt === 'number') last = { artifactId: id, updatedAt };
                    try { data.push(readArtifactListItem(row)); }
                    catch { /* Counted and reported below. */ }
                }
                const skippedRows = items.length - data.length;
                // One unreadable row is skipped. A page where no row states the caller's access comes from a Home that predates it.
                if (data.length === 0 && skippedRows > 0 && !items.some((row: unknown) => row && typeof row === 'object' && 'access' in row)) {
                    throw new HappyError('Artifact content is unavailable', false, { code: 'artifact_content_unavailable' });
                }
                reportSkippedArtifactRows('list', skippedRows, items.length);
                const page: ArtifactListPage = {
                    items: opts.ownerAccountId === undefined ? data : data.filter(artifact => artifact.ownerAccountId === opts.ownerAccountId),
                    ...(filtered ? { hasUnclassified: hasUnclassified as boolean } : {}),
                    ...(kindCoverage ? { kindCoverage } : {}),
                    ...(last && items.length === opts.limit ? { nextCursor: encodeArtifactListCursor(last) } : {}),
                    ...(skippedRows > 0 ? { skippedRows } : {}),
                };
                if (conditional) {
                    const responseEtag = response.headers?.get?.('etag')?.trim();
                    writeConditionalHttpCache(conditional.scope, conditional.cacheKey, responseEtag ? { etag: responseEtag, value: page } : null);
                }
                return page;
            });
        };
        return opts.retry === 'none' ? run() : backoff(run, { signal: sharedSignal });
    };
    const result = conditional
        ? await runCoalescedConditionalHttpRequest(
            `${conditional.cacheKey}\0retry:${opts.retry ?? 'default'}`,
            sharedSignal => executeRead(sharedSignal),
            opts.signal,
        )
        : await executeRead(opts.signal);
    throwIfAborted(opts.signal);
    return { ...result, items: [...result.items] };
}

/**
 * Fetch a single artifact with full body
 */
export async function fetchArtifact(
    credentials: AuthCredentials,
    artifactId: string,
    opts: ArtifactApiOptions = {},
): Promise<Artifact> {
    throwIfAborted(opts.signal);
    const binding = captureArtifactReadBinding(opts);
    const path = `/v1/artifacts/${artifactId}${opts.projectSourceId ? `?projectSourceId=${encodeURIComponent(opts.projectSourceId)}` : ''}`;
    const conditional = opts.fresh
        ? null
        : buildArtifactConditionalKey(ARTIFACTS_DETAIL_CACHE_NAMESPACE, credentials, opts, path);
    const executeRead = (sharedSignal?: AbortSignal) => {
        const run = () => {
            throwIfAborted(sharedSignal);
            const cached = conditional
                ? readConditionalHttpCache<Artifact>(conditional.cacheKey)
                : undefined;
            return binding.read(path, {
                ...(sharedSignal ? { signal: sharedSignal } : {}),
                headers: {
                    Authorization: `Bearer ${credentials.token}`,
                    'Content-Type': 'application/json',
                    ...(cached ? { 'If-None-Match': cached.etag } : {}),
                },
            }, async response => {
                throwIfAborted(sharedSignal);
                if (response.status === 304 && cached) {
                    return cached.value;
                }
                if (!response.ok) {
                    if (conditional && (response.status === 401 || response.status === 403 || response.status === 404)) {
                        deleteConditionalHttpCacheEntry(conditional.cacheKey);
                    }
                    throw await artifactHttpReadError(response, 'Failed to fetch artifact');
                }
                const value: unknown = await response.json();
                throwIfAborted(sharedSignal);
                const parsed = readArtifactResponse(value);
                if (conditional) {
                    const responseEtag = response.headers?.get?.('etag')?.trim();
                    writeConditionalHttpCache(conditional.scope, conditional.cacheKey, responseEtag ? { etag: responseEtag, value: parsed } : null);
                }
                return parsed;
            });
        };
        return opts.retry === 'none' ? run() : backoff(run, { signal: sharedSignal });
    };
    const result = conditional
        ? await runCoalescedConditionalHttpRequest(
            `${conditional.cacheKey}\0retry:${opts.retry ?? 'default'}`,
            sharedSignal => executeRead(sharedSignal),
            opts.signal,
        )
        : await executeRead(opts.signal);
    throwIfAborted(opts.signal);
    return result;
}

/**
 * Create a new artifact
 */
/** The members who should hold the key of a new encrypted Team item from the start. */
export async function fetchTeamArtifactCreateRecipients(credentials: AuthCredentials, teamId: string,
    opts: Readonly<{ request: ServerFetch; signal?: AbortSignal }>) {
    const response = await opts.request(`${TEAM_ARTIFACT_CREATE_RECIPIENTS_PATH_V1}?${new URLSearchParams({ teamId })}`,
        { headers: { Authorization: `Bearer ${credentials.token}` }, signal: opts.signal }, { includeAuth: false, retry: 'none' });
    if (!response.ok) throw await readWriteRefusal(response, 'Artifact recipients are unavailable');
    const census = TeamArtifactCreateRecipientsResponseV1Schema.parse(await response.json());
    if (census.teamId !== teamId) throw new HappyError('Artifact recipients are unavailable', false, { code: 'artifact_content_unavailable' });
    return census.recipients;
}

export async function createArtifact(
    credentials: AuthCredentials, 
    request: ArtifactCreateRequest,
    opts: ArtifactApiOptions = {},
): Promise<Artifact & Readonly<{ created?: boolean }>> {
    throwIfAborted(opts.signal);
    if (request.memoryDecisionSource && request.blob)
        throw new HappyError('memory_decision_source_unsupported', false, { code: 'memory_decision_source_unsupported' });
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    const artifactRequest = opts.request ?? (() => {
        const focusedRequest = createServerFetchForActiveServer(active);
        return ((path, init, options) => focusedRequest(path, init, { includeAuth: false, ...options })) satisfies ServerFetch;
    })();
    const scopedOptions = { ...opts, request: artifactRequest };
    const run = async () => {
        const path = request.memoryDecisionSource ? '/v1/artifacts/memory-decision/create'
            : request.blob ? '/v1/artifacts/content/binary' : '/v1/artifacts';
        const response = request.blob?.content
            ? await uploadArtifactContent(credentials, { kind: 'create', artifactId: request.id, blobId: request.blob.blobId,
                ...(request.kind ? { artifactKind: request.kind } : {}),
                header: request.header, body: request.body, dataEncryptionKey: request.dataEncryptionKey,
                provenance: request.provenance, provenanceDataEncryptionKey: request.provenanceDataEncryptionKey,
                ...(request.owner ? { owner: request.owner } : {}), ...(request.recipientKeyEnvelopes ? { recipientKeyEnvelopes: request.recipientKeyEnvelopes } : {}),
                expectedOwnerContentPublicKeyFingerprint: request.expectedOwnerContentPublicKeyFingerprint }, request.blob.content, scopedOptions)
            : await artifactRequest(path, {
            method: 'POST',
            ...(opts.signal ? { signal: opts.signal } : {}),
            headers: {
                'Authorization': `Bearer ${credentials.token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(request)
        });

        if (!response.ok) {
            if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
                const refusal = await readWriteRefusal(response, 'Failed to create artifact');
                if (response.status === 404 && request.memoryDecisionSource && !MemoryDecisionSourceErrorCodeV1Schema.safeParse(refusal.code).success)
                    throw new HappyError('memory_decision_source_unsupported', false, { status: 404, code: 'memory_decision_source_unsupported' });
                if (response.status === 409 && !MemoryDecisionSourceErrorCodeV1Schema.safeParse(refusal.code).success)
                    throw new HappyError('Artifact ID already exists', false, { status: 409, code: 'conflict' });
                throw refusal;
            }
            throw await readWriteRefusal(response, `Failed to create artifact: ${response.status}`);
        }

        const value: unknown = await response.json();
        const acknowledgement = artifactCreationProjectionSchema.safeParse({
            created: value && typeof value === 'object' ? Reflect.get(value, 'created') : undefined,
        });
        if (!acknowledgement.success) {
            throw new HappyError('Artifact creation acknowledgement is unavailable', false, { code: 'artifact_content_unavailable' });
        }
        return { ...readArtifactResponse(value), ...acknowledgement.data };
    };

    if (opts.retry === 'none') {
        return await artifactMutationAttempt(credentials, mutationOptions, run);
    }

    return await backoff(() => artifactMutationAttempt(credentials, mutationOptions, run), { signal: opts.signal });
}

/**
 * Browsers cancel an ordinary request when its page closes. A keepalive update outlives the page, but the
 * platform admits at most 64 KiB of keepalive bodies in flight per page and rejects any request past that, so an
 * update rides keepalive only while it fits beside the ones already leaving.
 */
const KEEPALIVE_BODY_QUOTA_BYTES = 64 * 1024;
let keepaliveBodyBytesInFlight = 0;

/**
 * Update an existing artifact
 */
type ArtifactWriteAuthorityOptions = Readonly<{ authorityCeiling?: 'account_automation'; approvalProfileRulesChange?: ApprovalProfileRulesChangeV1 }>;

export async function updateArtifact(
    credentials: AuthCredentials,
    artifactId: string,
    request: ArtifactUpdateRequest,
    opts: ArtifactApiOptions & ArtifactWriteAuthorityOptions = {},
): Promise<ArtifactUpdateResponse & Readonly<{ writeCommitted?: false }>> {
    throwIfAborted(opts.signal);
    request = { ...request, updateOperationId: request.updateOperationId ?? randomUUID() };
    if (request.memoryDecisionSource && request.blob)
        throw new HappyError('memory_decision_source_unsupported', false, { code: 'memory_decision_source_unsupported' });
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    const artifactRequest = opts.request ?? (() => {
        const focusedRequest = createServerFetchForActiveServer(active);
        return ((path, init, options) => focusedRequest(path, init, { includeAuth: false, ...options })) satisfies ServerFetch;
    })();
    const scopedOptions = { ...opts, request: artifactRequest };
    let writeAttempts = 0;
    const run = async () => {
        const path = `/v1/artifacts/${encodeURIComponent(artifactId)}${request.memoryDecisionSource ? '/memory-decision'
            : request.blob !== undefined ? '/content/binary'
            : opts.approvalProfileRulesChange ? `?${ARTIFACT_APPROVAL_PROFILE_RULES_CHANGE_QUERY_V1}=${opts.approvalProfileRulesChange}` : ''}`;
        if (request.blob?.content && (request.body === undefined || request.expectedBodyVersion === undefined)) {
            throw new HappyError('Artifact binary update requires its body revision', false, { status: 400 });
        }
        writeAttempts += 1;
        const response = request.blob?.content && request.body !== undefined && request.expectedBodyVersion !== undefined
            ? await uploadArtifactContent(credentials, { kind: 'update', updateOperationId: request.updateOperationId, artifactId, blobId: request.blob.blobId,
                ...(request.kind ? { artifactKind: request.kind } : {}),
                header: request.header, expectedHeaderVersion: request.expectedHeaderVersion,
                body: request.body, expectedBodyVersion: request.expectedBodyVersion,
                provenance: request.provenance, provenanceDataEncryptionKey: request.provenanceDataEncryptionKey,
                expectedOwnerContentPublicKeyFingerprint: request.expectedOwnerContentPublicKeyFingerprint }, request.blob.content, scopedOptions)
            : await (async () => {
                const body = JSON.stringify(request);
                const bytes = new TextEncoder().encode(body).byteLength;
                const keepalive = keepaliveBodyBytesInFlight + bytes <= KEEPALIVE_BODY_QUOTA_BYTES;
                if (keepalive) keepaliveBodyBytesInFlight += bytes;
                try {
                    return await artifactRequest(path, {
                        method: 'POST',
                        ...(opts.signal ? { signal: opts.signal } : {}),
                        ...(keepalive ? { keepalive: true } : {}),
                        headers: {
                            'Authorization': `Bearer ${credentials.token}`,
                            'Content-Type': 'application/json',
                            ...(opts.authorityCeiling ? { [AUTHORITY_CEILING_HEADER_V1]: opts.authorityCeiling } : {}),
                        },
                        body,
                    }, { includeAuth: false, retry: 'none' });
                } finally {
                    if (keepalive) keepaliveBodyBytesInFlight -= bytes;
                }
            })();

        if (!response.ok) {
            if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
                const refusal = await readWriteRefusal(response, 'Failed to update artifact');
                if (response.status === 404 && request.memoryDecisionSource && refusal.message !== 'Artifact not found'
                    && !MemoryDecisionSourceErrorCodeV1Schema.safeParse(refusal.code).success)
                    throw new HappyError('memory_decision_source_unsupported', false, { status: 404, code: 'memory_decision_source_unsupported' });
                if (response.status === 404 && !MemoryDecisionSourceErrorCodeV1Schema.safeParse(refusal.code).success)
                    throw new HappyError('Artifact not found', false, { status: 404, code: 'not_found' });
                throw refusal;
            }
            throw await readWriteRefusal(response, `Failed to update artifact: ${response.status}`);
        }

        const data = await response.json() as ArtifactUpdateResponse;
        // Only this attempt owner can prove that no earlier write may have committed.
        // Override any similarly named server field; this is private local evidence.
        if (!data.success) return { ...data, writeCommitted: writeAttempts === 1 ? false as const : undefined };
        return data;
    };

    if (opts.retry === 'none') {
        return await artifactMutationAttempt(credentials, mutationOptions, run);
    }

    return await backoff(() => artifactMutationAttempt(credentials, mutationOptions, run), { signal: opts.signal });
}

/**
 * Delete an artifact
 */
export async function deleteArtifact(
    credentials: AuthCredentials,
    artifactId: string,
    opts: ArtifactApiOptions & Readonly<{ expectedRevision?: Readonly<{ headerVersion: number; bodyVersion: number }>; onTransportIssued?: () => void }> = {},
): Promise<void> {
    const active = opts.request ? undefined : getActiveServerSnapshot();
    const mutationOptions = { ...opts, serverId: opts.serverId ?? active?.serverId };
    const request = opts.request ?? createServerFetchForActiveServer(active);
    const run = async () => {
        throwIfAborted(opts.signal);
        const revision = opts.expectedRevision;
        const path = `/v1/artifacts/${encodeURIComponent(artifactId)}${revision ? `/revision/${revision.headerVersion}/${revision.bodyVersion}` : ''}`;
        const response = await request(path, {
            method: 'DELETE',
            ...(opts.signal ? { signal: opts.signal } : {}),
            headers: {
                'Authorization': `Bearer ${credentials.token}`
            }
        }, { includeAuth: false, retry: opts.retry,
            ...(opts.onTransportIssued ? { onIssued: opts.onTransportIssued } : {}),
        });

        if (!response.ok) {
            if (response.status === 409 && revision) {
                throw new HappyError('Artifact revision changed', false, { status: 409, code: 'version_mismatch' });
            }
            if (response.status === 404) {
                throw new HappyError('Artifact not found', false, { status: 404, code: 'not_found' });
            }
            throw await readWriteRefusal(response, `Failed to delete artifact: ${response.status}`);
        }
    };

    // The Home may have committed before its acknowledgement was lost. Replaying
    // DELETE would turn that unknown outcome into a misleading not-found result.
    await artifactMutationAttempt(credentials, mutationOptions, run);
}
