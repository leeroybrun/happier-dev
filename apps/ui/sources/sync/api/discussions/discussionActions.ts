import { AUTHORITY_CEILING_HEADER_V1 } from '@happier-dev/protocol/actions/invocationAuthority';
import { projectDiscussionGrantRecipientPreparationFailureV1 } from '@happier-dev/protocol/discussions/errors';
import { readAccountResourceSealRecipient } from '@/sync/api/account/readAccountResourceSealRecipient';
import type { z } from 'zod/mini';
import type { DiscussionTextMessageContentV1 } from '@happier-dev/protocol/discussions/content';
import type { DiscussionReplyTargetV1 } from '@happier-dev/protocol/discussions/replyTargets';
import { ArtifactActionOutputSchemasV1, type ArtifactActionInputV1 } from '@happier-dev/protocol/artifacts/artifactActionsV1';
import type { DiscussionCreateResultV1, DiscussionReadResultV1 } from '@happier-dev/protocol/discussions/actions';
import { DocCollaborationActionOutputSchemasV1, deriveDocCommentDiscussionCreationLocalIdV1,
    type DocCommentReplyInputV1, type DocEditProposeInputV1 } from '@happier-dev/protocol/artifacts/artifactCollaborationActionsV1';
import { createArtifactAccessApi, fetchArtifactReadBatch } from '@/sync/api/artifacts/apiArtifacts';
import { readCommentedArtifactIdV1, withDiscussionCreationAnchorV1 } from '@happier-dev/protocol/discussions/artifactCommentRecipientsV1';
import { isPlainArtifactDataKeyMarker } from '@happier-dev/protocol/storage/artifactStoredContent';
import { openArtifactForSealing } from '@/sync/domains/artifacts/artifactSealedHeader';
import { ActionApprovalRequestCreatedResultSchema, projectActionFailureCauseV1, type ActionExecuteFailure, type ActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { bindDiscussionActionHttpRequestV1, prepareDiscussionOwnerTransferRequestV1, discussionActionOutputSchemaV1, hasProtectedDiscussionActionContextV1, readDiscussionCandidatesV1, projectDiscussionCandidateSessionQueryV1, projectDiscussionTaskFirstPostV1, readDiscussionTaskAnchorV1 } from '@happier-dev/protocol/actions/discussionActionFamily';
import { buildDiscussionAttachmentBindingsV1, buildDiscussionMutationRequestBodyV1, discussionCreateHasOtherReadersV1, DISCUSSION_HTTP_PATHS_V1, DiscussionCreateResponseV1Schema, DiscussionDetailsResponseV1Schema, DiscussionErrorResponseV1Schema, DiscussionReactionErrorResponseV1Schema, DiscussionListResponseV1Schema, DiscussionMessagesResponseV1Schema, DiscussionPostResponseV1Schema, DiscussionReadResponseV1Schema, type DiscussionCreateRequestV1 } from '@happier-dev/protocol/discussions/api';
import { isInternalTaskReferenceV1 } from '@happier-dev/protocol/tasks/entryRefV1';
import { openDiscussionArtifactWrappedKeyV1, openDiscussionTaskWrappedKeyV1, prepareTaskDiscussionKeyV1, sealDiscussionArtifactWrappedKeyV1 } from '@happier-dev/protocol/discussions/taskKeys';
import type { TaskResourceClientOptionsV1 } from '@happier-dev/protocol/todos/taskResourceClientV1';
import { createUiTaskResourceOptions } from '@/sync/domains/todos/taskResourceTransport';
import { createUiTaskResourceCrypto } from '@/sync/encryption/taskResourceCrypto';
import { DiscussionAccessRecipientCensusResponseV1Schema, DiscussionRecipientKeyEnvelopeCommitResponseV1Schema } from '@happier-dev/protocol/discussions/access';
import type { ItemRecipientAdmissionV1, ItemSharesV1 } from '@happier-dev/protocol/teams/itemShareRecordV1';
import { admitCreatedDiscussionRecipientsV1, admitDiscussionRecipientsV1, deriveDiscussionIdV1, readDiscussionTitleV1 } from '@happier-dev/protocol/discussions/sealedIdentityV1';
import { runResourceRecipientKeyPreparationV1, sealResourceRecipientKeyEnvelopesV1 } from '@happier-dev/protocol/teams/resourceRecipientKeyPreparationV1';
import { DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1, DiscussionCreateInputV1Schema, DiscussionCreateResultV1Schema, DiscussionDetailsResultV1Schema, DiscussionListResultV1Schema, DiscussionOpenedMessageV1Schema, DiscussionOpenedSummaryV1Schema, DiscussionPostInputV1Schema, DiscussionPostResultV1Schema, DiscussionReadInputV1Schema, DiscussionReadResultV1Schema, DiscussionReadStateResultV1Schema, DiscussionRenameInputV1Schema, type DiscussionActionInputV1ById } from '@happier-dev/protocol/discussions/actions';
import { DiscussionMessageContentV1Schema, DiscussionMessageContentV1StoredSchema, DiscussionTitleV1Schema, type DiscussionTitleV1, readDiscussionMentionedParticipantIdsV1, readDiscussionAttachmentReferencesV1 } from '@happier-dev/protocol/discussions/content';
import { deriveDiscussionMutationEqualityTagV1, serializeDiscussionMutationEqualityIntentV1 } from '@happier-dev/protocol/discussions/equality';
import { buildDiscussionMessageReactionsPathV1, MessageReactionMutationResponseV1Schema, MessageReactionMutationV1Schema,
    type MessageReactionChangeV1, type OpenedMessageReactionV1 } from '@happier-dev/protocol/expressions/reactionsV1';
import { createDiscussionMessageRefV1 } from '@happier-dev/protocol/discussions/messageRefs';
import { DISCUSSION_REACTION_MUTATE_ACTION_ID_V1, type DiscussionActionIdV1 } from '@happier-dev/protocol/discussions/actionIds';
import { SessionSpawnNewResultV1Schema, type SessionSpawnNewResultV1 } from '@happier-dev/protocol/sessions/creation/sessionSpawnNewResultV1';
import type { DiscussionMessageV1, DiscussionPublicReviewLinkV1, DiscussionSummaryV1 } from '@happier-dev/protocol/discussions/models';
import { StrictJsonValueSchema } from '@happier-dev/protocol/json/strictJsonValue';
import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { openSessionStoredContent, sealSessionStoredContent } from '@happier-dev/sync-client';
import { resolveSessionCollaborationAvailability, type SessionCollaborationAvailability } from '@/hooks/session/useSessionCollaborationAvailability';
import { getServerFeaturesSnapshot } from '@/sync/api/capabilities/serverFeaturesClient';
import { resolveRuntimeFeatureDecisionFromSnapshot } from '@/sync/domains/features/featureDecisionRuntime';
import { storage } from '@/sync/domains/state/storage';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import type { DiscussionPostResultV1 } from '@happier-dev/protocol/discussions/actions';
import { DISCUSSIONS_CACHE_NAMESPACE } from '@/sync/domains/discussions/discussionChangeWatch';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import type { Encryption } from '@/sync/encryption/encryption';
import type { CryptoWorkerWorkClass } from '@/sync/encryption/nativeCryptoWorker/types';
import { openItemShareRecord } from '@/sync/ops/teams/shareRecordTransport';
import { createResourceDataKey, openResourceDataKey, type ResourceDataKey } from '@/sync/encryption/resourceDataKey';
import { isDataKeyOpeningCancelled } from '@/sync/encryption/dataKeyOpenings';
import { resourceStoredContentContext } from '@/sync/encryption/resourceStoredContent';
import { openMessageReaction, openMessageReactions, openReactionWithContentContext, sealMessageReaction } from '@/sync/encryption/messageReactionContent';
import { randomUUID } from '@/platform/randomUUID';
import { getRandomBytes } from '@/platform/cryptoRandom';
import type { LazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { prepareDiscussionExecutableParticipantInvitation, type DiscussionExecutableParticipantInviteInput } from './executableParticipantInvitation';
import { DISCUSSION_SECOND_OPINION_PREVIEW_HTTP_PATH_V1, DiscussionSecondOpinionPreviewResponseV1Schema } from '@happier-dev/protocol/discussions/secondOpinion';
import { DiscussionSecondOpinionStartInputV1Schema } from '@happier-dev/protocol/discussions/secondOpinionActions';
import { DiscussionInitialParticipantsV1Schema, DiscussionParticipantsListResponseV1Schema, type DiscussionInitialParticipantV1 } from '@happier-dev/protocol/discussions/participants';
import { projectDiscussionSecondOpinionPreviewInputV1 } from '@happier-dev/protocol/actions/executor/discussionSecondOpinion';
import { DiscussionCandidatesListInputV1Schema, DiscussionCandidatesListResultV1Schema, projectDiscussionInviteCandidatesV1 } from '@happier-dev/protocol/discussions/actions';
import { DISCUSSION_LIST_ARCHIVE_ACCEPT_V1, DISCUSSION_MESSAGE_REACTIONS_ACCEPT_V1, DiscussionAttentionResponseV1Schema, DiscussionExactMessagesRequestV1Schema,
    DiscussionExactMessagesResponseV1Schema, type DiscussionAttentionQueryV1, type DiscussionExactMessagesRequestV1 } from '@happier-dev/protocol/discussions/api';
import type { DiscussionOpenedMessageV1, DiscussionOpenedSummaryV1 } from '@happier-dev/protocol/discussions/actions';
import { DiscussionReadBatchRequestV1Schema, DiscussionReadBatchResponseV1Schema } from '@happier-dev/protocol/discussions/api';
import { DiscussionAttentionResultV1Schema, type DiscussionAttentionResultV1 } from '@happier-dev/protocol/discussions/actions';
import { DISCUSSION_ACTION_INPUT_SCHEMAS_V1 } from '@happier-dev/protocol/discussions/actions';
import { DiscussionSettingsResponseV1Schema, type DiscussionSettingsV1 } from '@happier-dev/protocol/discussions/settings';
import { BinaryBlobReferenceV1Schema, type BinaryBlobReferenceV1 } from '@happier-dev/protocol/storage/binaryBlobV1';
import { DiscussionAttachmentReadInputV1Schema, DiscussionAttachmentReadResultV1Schema, type DiscussionAttachmentRemovedV1 } from '@happier-dev/protocol/discussions/attachments';
import { readScopedAccountEncryption, readScopedAccountEncryptionIdentity } from '@/sync/encryption/scopedAccountEncryption';
import { createBinaryContentEncryption, openBinaryContent } from '@/sync/encryption/binaryContent';
import { decodeBase64, encodeBase64 } from '@/encryption/base64';
import type { PreparedAttachmentSource } from '@/sync/domains/attachments/prepareAttachmentPayloads';
import { prepareDiscussionAttachmentUpload, requestDiscussionAttachmentUpload, readDiscussionAttachmentStoredContent } from './discussionAttachmentTransport';
import { discussionRefusalDetails, requestDiscussionHttp } from './discussionHttp';
import {
    buildHttpConditionalCacheKey,
    deleteConditionalHttpCacheEntry,
    invalidateConditionalHttpCacheForServerAccount,
    lendHttpConditionalTransportScope,
    readConditionalHttpCache,
    resolveHttpConditionalScope,
    runCoalescedConditionalHttpRequest,
    writeConditionalHttpCache,
} from '@/sync/api/httpConditionalCache';
import { fireAndForget } from '@/utils/system/fireAndForget';
import { readDemoServerCredentialAccountScope } from '@/sync/domains/scope/serverCredentialAccountScope';
import { DEMO_UNAVAILABLE, isDemoUnavailable } from '@/sync/runtime/demoUnavailable';
import { runtimeFetch } from '@/utils/system/runtimeFetch';
import { publishRecipientKeyEnvelopes } from '@/sync/api/recipientKeyEnvelopePublication';
import { readTransientAvailabilityFailure } from '@/utils/errors/transientAvailability';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { isActionAccountScopeChangedError, isActionEffectResult } from '@/sync/domains/scope/actionAccountScopeError';
import { createActionApprovalContinuation, type ActionApprovalContinuation } from '@/components/approvals/actionApprovalContinuation';

type DiscussionAction = NonNullable<ActionExecutorDeps['discussionAction']>;
type DiscussionActionResult<T extends DiscussionActionIdV1> = z.infer<(typeof DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1)[T]>;
type ClientActionOutputSchemas = typeof DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1
    & Pick<typeof DocCollaborationActionOutputSchemasV1, 'doc.comment.reply' | 'doc.edit.propose'>
    & Pick<typeof ArtifactActionOutputSchemasV1, 'artifact.public_link.comments.reply'>;
const CLIENT_ACTION_OUTPUT_SCHEMAS: ClientActionOutputSchemas = { ...DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1,
    'doc.comment.reply': DocCollaborationActionOutputSchemasV1['doc.comment.reply'],
    'doc.edit.propose': DocCollaborationActionOutputSchemasV1['doc.edit.propose'],
    'artifact.public_link.comments.reply': ArtifactActionOutputSchemasV1['artifact.public_link.comments.reply'] };
type ClientActionInputs = DiscussionActionInputV1ById & { 'doc.comment.reply': DocCommentReplyInputV1; 'doc.edit.propose': DocEditProposeInputV1;
    'artifact.public_link.comments.reply': ArtifactActionInputV1<'artifact.public_link.comments.reply'> };
type ClientActionResult<T extends keyof ClientActionInputs> = z.infer<(typeof CLIENT_ACTION_OUTPUT_SCHEMAS)[T]>;
type DiscussionAccountEncryption = Pick<Encryption, 'encryptEncryptionKey' | 'decryptEncryptionKey'>
    & Partial<Pick<Encryption, 'readOwnAccountXWingPublicKey'>>;
type CreationCrypto = Pick<AdapterOptions, 'accountMode' | 'encryption'>;
export type DiscussionMutationKeyContext = Readonly<Pick<DiscussionSummaryV1, 'id' | 'encryptionMode' | 'keyReadiness' | 'dataEncryptionKey' | 'taskKey'>>;

type AdapterOptions = Readonly<{
    scope: ServerAccountScope;
    serverIdentityId?: string;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    accountMode?: 'plain' | 'e2ee';
    encryption: DiscussionAccountEncryption | null;
    resolveEncryption?: () => Promise<DiscussionAccountEncryption | null>;
    resolveCreationCrypto?: () => Promise<CreationCrypto>;
    readSourceArtifactRecipients?: ReturnType<typeof createArtifactAccessApi>['readRecipients'];
    createTaskOptions?: () => TaskResourceClientOptionsV1;
    /** This person's own record of whom they chose. Read only when somebody still waits for a key. */
    readShares?: () => Promise<ItemSharesV1 | null>;
    /** The Artifact a comment is written on: the key its content opens with, and whose it is. Null for a Plain one, or one this device can't open. */
    openCommentedArtifact?: (artifactId: string, signal?: AbortSignal) => Promise<Readonly<{ dataKey: Uint8Array; ownerAccountId?: string }> | null>;
    availability: SessionCollaborationAvailability;
    attachmentSources?: readonly PreparedAttachmentSource[];
    mutationKeyContext?: DiscussionMutationKeyContext;
    assertCurrent?: () => void;
    conditionalCacheOwner?: object;
}>;
function failure(errorCode: string) { return { ok: false as const, errorCode, error: errorCode }; }
function refusal(code: string): Error & { code: string } { return Object.assign(new Error(code), { code }); }

async function readJson(options: AdapterOptions, actionId: DiscussionActionIdV1, input: unknown, signal?: AbortSignal, bodyOverride?: unknown,
    accept?: string): Promise<unknown> {
    const bound = bindDiscussionActionHttpRequestV1(actionId, input);
    const body = bodyOverride ?? bound.body;
    return readTransportJson(options, bound.path, bound.method, body, signal, false, accept);
}

function isReadOnlyDiscussionPostPath(path: string): boolean {
    const pathname = path.split(/[?#]/, 1)[0];
    return pathname === DISCUSSION_HTTP_PATHS_V1.readBatch
        || pathname === DISCUSSION_HTTP_PATHS_V1.exactMessages
        || pathname === DISCUSSION_SECOND_OPINION_PREVIEW_HTTP_PATH_V1;
}

function invalidateDiscussionsConditionalCache(scope: ServerAccountScope): void {
    invalidateConditionalHttpCacheForServerAccount(
        DISCUSSIONS_CACHE_NAMESPACE,
        scope.serverId,
        scope.accountId,
    );
}

async function readTransportJson(options: AdapterOptions, path: string, method: string, body: unknown, signal?: AbortSignal,
    recipientKeyPublication = false, accept?: string, errorSchema: Pick<typeof DiscussionReactionErrorResponseV1Schema, 'safeParse'> = DiscussionErrorResponseV1Schema): Promise<unknown> {
    signal?.throwIfAborted();
    const isConditionalGet = method === 'GET' && body === undefined && !recipientKeyPublication;
    const isMutation = !isConditionalGet && !isReadOnlyDiscussionPostPath(path);

    if (isConditionalGet) {
        const conditionalScope = resolveHttpConditionalScope({
            namespace: DISCUSSIONS_CACHE_NAMESPACE,
            serverId: options.scope.serverId,
            accountId: options.scope.accountId,
            request: options.request,
        });
        const cacheKey = buildHttpConditionalCacheKey(conditionalScope, `${path}\0${accept ?? ''}`);
        const result = await runCoalescedConditionalHttpRequest(cacheKey, async (sharedSignal) => {
            sharedSignal.throwIfAborted();
            const cached = readConditionalHttpCache<unknown>(cacheKey);
            const headers: Record<string, string> = {
                ...(accept ? { Accept: accept } : {}),
                ...(cached ? { 'If-None-Match': cached.etag } : {}),
            };
            const init: RequestInit = {
                method,
                ...(Object.keys(headers).length > 0 ? { headers } : {}),
                signal: sharedSignal,
            };
            const response = await requestDiscussionHttp(options, path, init);
            if (response.status === 304 && cached) {
                return cached.value;
            }
            const payload: unknown = await response.json().catch(() => null);
            if (!response.ok) {
                if (response.status === 401 || response.status === 403 || response.status === 404) {
                    deleteConditionalHttpCacheEntry(cacheKey);
                }
                const cause = payload && typeof payload === 'object' ? Reflect.get(payload, 'error') : undefined;
                if (isDemoUnavailable(payload) || isDemoUnavailable(cause)) throw refusal(DEMO_UNAVAILABLE);
                const parsed = errorSchema.safeParse(payload);
                const transient = readTransientAvailabilityFailure(cause);
                throw Object.assign(refusal(transient?.code ?? (parsed.success ? parsed.data.error : response.status === 404 ? 'unsupported_action' : 'outcome_unknown')),
                    { status: response.status, ...discussionRefusalDetails(parsed) });
            }
            const responseEtag = response.headers?.get?.('etag')?.trim();
            writeConditionalHttpCache(conditionalScope, cacheKey, responseEtag ? { etag: responseEtag, value: payload } : null);
            return payload;
        }, signal);
        signal?.throwIfAborted();
        return result;
    }

    if (isMutation) {
        invalidateDiscussionsConditionalCache(options.scope);
    }
    try {
        const headers: Record<string, string> = {
            ...(accept ? { Accept: accept } : {}),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        };
        const init = {
            method,
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            ...(Object.keys(headers).length > 0 ? { headers } : {}),
            signal,
        };
        const response = recipientKeyPublication
            ? await publishRecipientKeyEnvelopes(() => requestDiscussionHttp(options, path, init), signal)
            : await requestDiscussionHttp(options, path, init);
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
            const cause = payload && typeof payload === 'object' ? Reflect.get(payload, 'error') : undefined;
            if (isDemoUnavailable(payload) || isDemoUnavailable(cause)) throw refusal(DEMO_UNAVAILABLE);
            const parsed = errorSchema.safeParse(payload);
            const transient = readTransientAvailabilityFailure(cause);
            throw Object.assign(refusal(transient?.code ?? (parsed.success ? parsed.data.error : response.status === 404 ? 'unsupported_action' : 'outcome_unknown')),
                { status: response.status, ...discussionRefusalDetails(parsed) });
        }
        return payload;
    } finally {
        if (isMutation) {
            invalidateDiscussionsConditionalCache(options.scope);
        }
    }
}
async function readMutationKey(options: AdapterOptions, discussionId: string, signal?: AbortSignal, taskThread?: DiscussionSummaryV1 | null) {
    const held = options.mutationKeyContext;
    const usable = held?.id === discussionId && held.keyReadiness
        && (held.encryptionMode === 'plain' || held.dataEncryptionKey !== null || held.taskKey);
    return resourceKey(options, taskThread ?? (usable ? held : await getRawDiscussion(options, discussionId, signal)));
}

async function resourceKey(options: AdapterOptions, row: Pick<DiscussionSummaryV1, 'id' | 'encryptionMode' | 'keyReadiness' | 'dataEncryptionKey' | 'taskKey' | 'artifactKey'>,
    workClass: CryptoWorkerWorkClass = 'interactive', catalogHistory?: true): Promise<ResourceDataKey | null> {
    if (!row.keyReadiness) return null;
    try {
        const encryption = row.encryptionMode === 'e2ee' ? await options.resolveEncryption?.() ?? options.encryption : null;
        const openingScope = { ...options.scope, workClass, ...(catalogHistory ? { catalogHistory } : {}) };
        if (row.taskKey) {
            if (!encryption || row.dataEncryptionKey !== null) return null;
            const { encryptedTaskKey, wrappedDiscussionKey } = row.taskKey;
            const taskDataKey = await encryption.decryptEncryptionKey(encryptedTaskKey, { ...openingScope, dataKeyPurpose: 'task' });
            if (!taskDataKey) return null;
            try {
                const dataKey = await openDiscussionTaskWrappedKeyV1(wrappedDiscussionKey, taskDataKey, createUiTaskResourceCrypto(null).open);
                return dataKey ? { mode: 'e2ee', dataKey, dataEncryptionKey: wrappedDiscussionKey } : null;
            } finally { taskDataKey.fill(0); }
        }
        // The caller's own envelope comes first. Without one, whoever opens the commented Artifact opens its comments with that key.
        if (row.artifactKey && encryption && row.dataEncryptionKey === null) {
            const { encryptedArtifactKey, wrappedDiscussionKey } = row.artifactKey;
            const artifactDataKey = await encryption.decryptEncryptionKey(encryptedArtifactKey, { ...openingScope, dataKeyPurpose: 'artifact' });
            if (!artifactDataKey) return null;
            try {
                const dataKey = await openDiscussionArtifactWrappedKeyV1(row.id, wrappedDiscussionKey, artifactDataKey, createUiTaskResourceCrypto(null).open);
                return dataKey ? { mode: 'e2ee', dataKey, dataEncryptionKey: wrappedDiscussionKey } : null;
            } finally { artifactDataKey.fill(0); }
        }
        return await openResourceDataKey({ mode: row.encryptionMode, dataEncryptionKey: row.dataEncryptionKey,
            ...(encryption ? { decryptDataEncryptionKey: envelope => encryption.decryptEncryptionKey(envelope, { ...openingScope, dataKeyPurpose: 'discussion' }) } : {}) });
    } catch (error) {
        // A cancelled opening is not an unreadable (locked) Discussion.
        if (isDataKeyOpeningCancelled(error)) throw error;
        return null;
    }
}
/** This device's Account and its own key, for the copy it seals to itself. */
const discussionSealActor = (options: AdapterOptions) => ({ accountId: options.scope.accountId,
    readXWingPublicKey: async () => await (await options.resolveEncryption?.() ?? options.encryption)?.readOwnAccountXWingPublicKey?.() });
async function prepareDiscussionRecipients(options: AdapterOptions, row: DiscussionSummaryV1, key: ResourceDataKey | null, admits: ItemRecipientAdmissionV1, signal?: AbortSignal) {
    if (row.encryptionMode === 'plain') return;
    const path = (template: string) => template.replace(':discussionId', encodeURIComponent(row.id));
    await runResourceRecipientKeyPreparationV1({ purpose: 'discussion', dataKey: key?.dataKey ?? null, openedDataEncryptionKey: key?.dataEncryptionKey ?? null,
        randomBytes: getRandomBytes, signal, homeId: options.serverIdentityId, admits,
        actor: discussionSealActor(options),
        readCensus: async () => DiscussionAccessRecipientCensusResponseV1Schema.parse(await readTransportJson(options,
            path(DISCUSSION_HTTP_PATHS_V1.recipientCensus), 'GET', undefined, signal)),
        validateIdentity: census => { if (census.discussionId !== row.id) throw refusal('discussion_not_found'); },
        dataKeyChangedError: () => refusal('discussion_data_key_changed'),
        commit: async input => DiscussionRecipientKeyEnvelopeCommitResponseV1Schema.parse(await readTransportJson(options,
            path(DISCUSSION_HTTP_PATHS_V1.recipientEnvelopes), 'PUT', input, signal, true)),
    });
}
/** Hands the key to the people this person chose who still wait, as later Team members. Anybody else's own choice stays theirs to deliver. */
async function deliverRecordedShares(options: AdapterOptions, row: DiscussionSummaryV1, key: ResourceDataKey, signal?: AbortSignal): Promise<void> {
    const title = await openTitle(key, row.id, row.titleContent);
    if (!title?.discussionId) return;
    const shares = await options.readShares?.();
    if (shares?.items.some(item => item.id === row.id)) await prepareDiscussionRecipients(options, row, key, admitDiscussionRecipientsV1(shares, title), signal);
}
/** A Discussion's title opened with its own key; `null` when this device cannot open or read it. */
async function openTitle(key: ResourceDataKey | null, discussionId: string, titleContent: DiscussionSummaryV1['titleContent']): Promise<DiscussionTitleV1 | null> {
    const opened = await openSessionStoredContent(resourceStoredContentContext(key), titleContent);
    return opened.status === 'ready' ? readDiscussionTitleV1(opened.value, discussionId) : null;
}
async function sealTitle(key: ResourceDataKey | null, title: DiscussionTitleV1) {
    const sealed = await sealSessionStoredContent(resourceStoredContentContext(key), StrictJsonValueSchema.parse(title));
    if (sealed.status !== 'ready') throw refusal('discussion_encryption_mode_mismatch');
    return buildDiscussionMutationRequestBodyV1({ kind: 'rename', titleContent: sealed.content });
}
/** Opens a Discussion that the person shares now. A title from before its id was sealed, as a link review has, gets it first. */
async function openForShare(options: AdapterOptions, discussionId: string, signal?: AbortSignal) {
    const row = await getRawDiscussion(options, discussionId, signal);
    const key = row.encryptionMode === 'plain' ? null : await resourceKey(options, row);
    let title = await openTitle(key, row.id, row.titleContent);
    if (key?.mode === 'e2ee' && title && title.discussionId === undefined) {
        title = { ...title, discussionId };
        await readJson(options, 'discussion.rename', { discussionId, title: title.title }, signal, await sealTitle(key, title));
    }
    return { row, title, key: title ? key : null };
}
async function openSummary(options: AdapterOptions, row: DiscussionSummaryV1, serverId: string, context: Parameters<DiscussionAction>[0]['context'],
    workClass: CryptoWorkerWorkClass = 'interactive', openedKey?: ResourceDataKey | null) {
    const key = openedKey === undefined ? await resourceKey(options, row, workClass) : openedKey;
    const storedContext = resourceStoredContentContext(key);
    const { titleContent: _titleContent, firstMessage, taskKey: _taskKey, artifactKey: _artifactKey, ...projection } = row;
    const [title, latestOpened, openedFirstMessage] = await Promise.all([
        openTitle(key, row.id, row.titleContent),
        row.latestMessage.content === undefined || hasProtectedDiscussionActionContextV1(context)
            ? Promise.resolve(null)
            : openSessionStoredContent(storedContext, row.latestMessage.content),
        firstMessage === undefined || firstMessage === null || !row.keyReadiness
            ? Promise.resolve(null)
            : openMessage(serverId, key, firstMessage),
    ]);
    const latestContent = latestOpened?.status === 'ready' ? DiscussionMessageContentV1StoredSchema.safeParse(latestOpened.value) : null;
    return DiscussionOpenedSummaryV1Schema.parse({ ...projection, title: title?.title ?? null,
        ...(firstMessage === undefined ? {} : { firstMessage: openedFirstMessage }),
        latestMessage: { ...row.latestMessage, ...(row.latestMessage.content === undefined ? {}
            : { content: latestContent?.success ? latestContent.data : null }) } });
}
async function openMessage(serverId: string, key: ResourceDataKey | null, row: DiscussionMessageV1) {
    const storedContext = resourceStoredContentContext(key);
    const { reactions, ...message } = row;
    const [opened, openedReactions] = await Promise.all([
        openSessionStoredContent(storedContext, row.content),
        reactions
            ? (storedContext
                ? openMessageReactions({ targetKind: 'discussion_message', targetId: row.id },
                    reactions, fact => openReactionWithContentContext(fact, storedContext, key?.dataKey ?? null))
                : Promise.resolve([]))
            : Promise.resolve(undefined),
    ]);
    const content = opened.status === 'ready' ? DiscussionMessageContentV1StoredSchema.safeParse(opened.value) : null;
    return DiscussionOpenedMessageV1Schema.parse({ ...message, content: content?.success ? content.data : null,
        ...(openedReactions !== undefined ? { reactions: openedReactions } : {}),
        messageRef: createDiscussionMessageRefV1({ serverId, discussionId: row.discussionId }, row) });
}
async function getRawDiscussion(options: AdapterOptions, discussionId: string, signal?: AbortSignal) {
    const value = DiscussionDetailsResponseV1Schema.parse(await readJson(options, 'discussion.get', { discussionId }, signal));
    if (value.discussion.id !== discussionId) throw refusal('discussion_not_found');
    return value.discussion;
}
/** Recover the original envelope before re-sealing an uncertain create under its existing identity. */
async function findCreatedDiscussion(options: AdapterOptions, creationLocalId: string, signal?: AbortSignal) {
    for (const state of ['active', 'archived'] as const) {
        let cursor: string | undefined;
        const seen = new Set<string>();
        for (;;) {
            const page = DiscussionListResponseV1Schema.parse(await readJson(options, 'discussion.list', { state, creationLocalId, ...(cursor ? { cursor } : {}) }, signal));
            const found = page.discussions.find(row => row.creationLocalId === creationLocalId);
            if (found) return found;
            if (!page.nextCursor) break;
            if (seen.has(page.nextCursor)) throw refusal('outcome_unknown');
            seen.add(page.nextCursor);
            cursor = page.nextCursor;
        }
    }
    return null;
}
function equality(key: ResourceDataKey, canonicalIntent: string) {
    return key.mode === 'e2ee' ? { kind: 'e2eeTag' as const,
        tag: deriveDiscussionMutationEqualityTagV1({ dataKey: key.dataKey, canonicalIntent }) } : undefined;
}

/** One host adapter; grants stay server-owned and content uses the Discussion's own key. */
export function createDiscussionActionAdapter(options: AdapterOptions): DiscussionAction {
    const execute: DiscussionAction = async ({ actionId, input, context, signal, shares }) => {
        if (options.availability === 'unavailable') return failure('unsupported_action');
        if (context.serverId && !areServerProfileIdentifiersEquivalent(context.serverId, options.scope.serverId)) return failure('discussion_not_found');
        let dispatched = false;
        let preparingRecipients = false;
        try {
            const assertCurrent = () => { signal?.throwIfAborted(); options.assertCurrent?.(); };
            assertCurrent();
            // Plugin Actions compose portable references with other Account resources.
            const serverId = (context.surface === 'plugin' ? options.serverIdentityId : undefined) ?? options.scope.serverId;
            const envelope = { v: 1 as const, serverId };
            let taskThread: DiscussionSummaryV1 | null = null;
            if (actionId === 'discussion.get' || actionId === 'discussion.read' || actionId === 'discussion.post' || actionId === 'discussion.reply') {
                const targeted = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
                if ('anchorTask' in targeted) {
                    const { anchorTask, ...operands } = targeted;
                    const readThread = () => readDiscussionTaskAnchorV1(anchorTask, options.scope.accountId,
                        bound => readTransportJson(options, bound.path, bound.method, bound.body, signal));
                    taskThread = await readThread();
                    let retryLocalId: string | undefined;
                    if (!taskThread && actionId === 'discussion.post' && !hasProtectedDiscussionActionContextV1(context)) {
                        const localId = DISCUSSION_ACTION_INPUT_SCHEMAS_V1['discussion.post'].parse(targeted).localId ?? randomUUID();
                        const created = await execute({ actionId: 'discussion.create', input: projectDiscussionTaskFirstPostV1(targeted, localId), context, signal });
                        const value = DiscussionCreateResultV1Schema.safeParse(created);
                        if (value.success) return DiscussionPostResultV1Schema.parse({ ...envelope,
                            message: value.data.firstMessage, messageSeq: value.data.discussion.messageSeq });
                        if (!created || typeof created !== 'object' || !('errorCode' in created)
                            || created.errorCode !== 'discussion_task_thread_exists') return created;
                        taskThread = await readThread();
                        retryLocalId = localId;
                    }
                    if (!taskThread) return failure('discussion_not_found');
                    input = { ...operands, discussionId: taskThread.id, ...(retryLocalId ? { localId: retryLocalId } : {}) };
                }
            }
            if (actionId === DISCUSSION_REACTION_MUTATE_ACTION_ID_V1) {
                invalidateDiscussionsConditionalCache(options.scope);
                const args = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
                const result = await mutateDiscussionMessageReaction(options, args.discussionId, args.messageId, args.change, signal);
                if (result.kind === 'succeeded') return { ok: true, reactions: result.value };
                const errorCode = result.kind === 'failed' ? result.errorCode : 'outcome_unknown';
                const typed = DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1[actionId].safeParse({ ok: false, errorCode });
                return typed.success ? typed.data : failure(errorCode);
            }
            if (actionId === 'discussion.attachment.read') {
                const args = DiscussionAttachmentReadInputV1Schema.parse(input);
                const summary = await getRawDiscussion(options, args.discussionId, signal);
                const key = await resourceKey(options, summary);
                if (!key) return failure('discussion_content_unavailable');
                const page = DiscussionMessagesResponseV1Schema.parse(await readJson(options, 'discussion.read', {
                    discussionId: args.discussionId, messageId: args.messageId, ...(args.throughSeq === undefined ? {} : { throughSeq: args.throughSeq }) }, signal));
                const row = page.messages.find(message => message.id === args.messageId && message.discussionId === args.discussionId);
                if (!row) return failure('discussion_content_unavailable');
                const opened = await openMessage(serverId, key, row);
                const reference = opened.content === null ? undefined : readDiscussionAttachmentReferencesV1(opened.content).find(file => file.blobId === args.blobId);
                if (!reference) return failure('discussion_content_unavailable');
                const stored = await readDiscussionAttachmentStoredContent({ ...args, request: options.request, assertCurrent }, signal);
                if ('removedByAccountId' in stored) return stored;
                const bytes = await openBinaryContent({ reference, content: stored.content, mode: key.mode,
                    encryption: key.mode === 'e2ee' ? createBinaryContentEncryption(key.dataKey) : null });
                assertCurrent();
                return DiscussionAttachmentReadResultV1Schema.parse({ ...reference, bytesBase64: encodeBase64(bytes) });
            }
            if (actionId === 'discussion.candidates.list') {
                const args = DiscussionCandidatesListInputV1Schema.parse(input);
                if (args.source === 'sessions') {
                    // The UI needs the ordinary opened row, not only an opaque identity. Applying
                    // through the listing owner also gives sent mentions the same exact-Home title.
                    const [{ fetchSessionListQueryPageForServerAccountScope }, { storage }, { readSessionListRowForServerId }] = await Promise.all([
                        import('@/sync/domains/session/fetchSessionMetadataInventoryForServerAccountScope'),
                        import('@/sync/domains/state/storageStore'),
                        import('@/sync/domains/session/listing/sessionListRowStateLookup'),
                    ]);
                    assertCurrent();
                    dispatched = true;
                    const roster = args.discussionId ? DiscussionParticipantsListResponseV1Schema.parse(await readTransportJson(options,
                        DISCUSSION_HTTP_PATHS_V1.participants.replace(':discussionId', encodeURIComponent(args.discussionId)), 'GET', undefined, signal)) : null;
                    if (roster && roster.discussionId !== args.discussionId) throw refusal('discussion_not_found');
                    const page = await fetchSessionListQueryPageForServerAccountScope({
                        scope: options.scope, query: projectDiscussionCandidateSessionQueryV1(args),
                        request: options.request, signal, isCurrent: () => { assertCurrent(); return true; },
                    });
                    assertCurrent();
                    if (!page.current) return failure('canceled');
                    const rows = storage.getState().sessionListRowsByServerId;
                    const candidates = page.sessionIds.map(sessionId => ({ kind: 'session' as const,
                        selection: { kind: 'session' as const, session: { serverId: options.scope.serverId, sessionId } }, label: null }));
                    return DiscussionCandidatesListResultV1Schema.parse({ v: 1, serverId: options.scope.serverId,
                        source: args.source, nextCursor: page.nextCursor,
                        candidates: projectDiscussionInviteCandidatesV1({ scope: options.scope, candidates, roster,
                            sessionAccess: new Map(page.sessionIds.map(sessionId => [sessionId,
                                readSessionListRowForServerId(rows, options.scope.serverId, sessionId)?.access ?? null])),
                            isSameHome: serverId => areServerProfileIdentifiersEquivalent(serverId, options.scope.serverId) }),
                    });
                }
                return await readDiscussionCandidatesV1({ scope: options.scope,
                    args, signal,
                    isSameHome: serverId => areServerProfileIdentifiersEquivalent(serverId, options.scope.serverId),
                    request: async request => {
                        dispatched = true;
                        return await readTransportJson(options, request.path, request.method, request.body, signal);
                    } });
            }
            if (actionId === 'discussion.second_opinion.start') {
                const args = DiscussionSecondOpinionStartInputV1Schema.parse(input);
                if (args.intent !== 'preview') return failure('unsupported_action');
                dispatched = true;
                return DiscussionSecondOpinionPreviewResponseV1Schema.parse(await readTransportJson(options,
                    DISCUSSION_SECOND_OPINION_PREVIEW_HTTP_PATH_V1, 'POST',
                    projectDiscussionSecondOpinionPreviewInputV1(args), signal));
            }
            let body: unknown;
            let byteUpload: ReturnType<typeof prepareDiscussionAttachmentUpload> | undefined;
            let mutationKey: ResourceDataKey | null = null;
            let createdId: string | null = null;
            let shared: Awaited<ReturnType<typeof openForShare>> | undefined;
            let sourceRecipientKeyEnvelopes: DiscussionCreateRequestV1['recipientKeyEnvelopes'];
            let artifactOwnerAccountId: string | undefined;
            if (actionId === 'discussion.create') {
                const args = withDiscussionCreationAnchorV1(DiscussionCreateInputV1Schema.parse(input));
                const internalTask = args.anchor?.kind === 'task' && isInternalTaskReferenceV1(args.anchor.entry) ? args.anchor.entry : null;
                const account = internalTask ? null : await options.resolveCreationCrypto?.() ?? options;
                if (!internalTask && !account?.accountMode) return failure('discussion_encryption_mode_mismatch');
                // Selector intent is front-door-only; the storage writer/equality owner sees concrete refs.
                const participants = args.participants === undefined ? undefined : DiscussionInitialParticipantsV1Schema.parse(args.participants);
                const creationLocalId = args.creationLocalId ?? randomUUID();
                const messageLocalId = args.firstMessage.localId ?? randomUUID();
                const retained = account?.accountMode === 'e2ee' || internalTask ? await findCreatedDiscussion(options, creationLocalId, signal) : null;
                createdId = account?.accountMode === 'e2ee' ? deriveDiscussionIdV1({ createdByAccountId: options.scope.accountId, creationLocalId, anchor: args.anchor }) : null;
                if (retained && createdId && retained.id !== createdId) throw refusal('outcome_unknown');
                let taskKey: DiscussionCreateRequestV1['taskKey'] = retained?.taskKey ? { wrappedDiscussionKey: retained.taskKey.wrappedDiscussionKey } : undefined;
                let key: ResourceDataKey | null;
                if (retained) key = await resourceKey(options, retained);
                else if (internalTask) {
                    if (!options.createTaskOptions) return failure('task_storage_unavailable');
                    const prepared = await prepareTaskDiscussionKeyV1(internalTask, options.createTaskOptions());
                    taskKey = prepared.taskKey;
                    key = prepared.mode === 'plain' ? { mode: 'plain', dataKey: null, dataEncryptionKey: null }
                        : { mode: 'e2ee', dataKey: prepared.dataKey, dataEncryptionKey: prepared.taskKey.wrappedDiscussionKey };
                } else if (account?.accountMode === 'e2ee') {
                    const recipient = await readAccountResourceSealRecipient({ request: options.request,
                        homeId: options.serverIdentityId, accountId: options.scope.accountId, signal, assertCurrent,
                        readLocalXWingPublicKey: async () => await account.encryption?.readOwnAccountXWingPublicKey?.() });
                    key = await createResourceDataKey({ mode: 'e2ee', sealToAccount: { recipient, purpose: 'discussion' } });
                } else key = await createResourceDataKey({ mode: account!.accountMode!,
                    ...(account?.encryption ? { encryptDataEncryptionKey: value => account.encryption!.encryptEncryptionKey(value, { suite: 'legacy', purpose: 'discussion' }) } : {}) });
                const ownerFingerprint = key?.mode === 'e2ee' ? key.recipientFingerprint : undefined;
                if (!key || (key.mode === 'e2ee' && !taskKey && !retained && !ownerFingerprint)) return failure('discussion_encryption_mode_mismatch');
                mutationKey = key;
                const title = DiscussionTitleV1Schema.parse({ v: 1, title: args.title, ...(createdId ? { discussionId: createdId } : {}) });
                const content = DiscussionMessageContentV1Schema.parse(args.firstMessage.content);
                const bindings = buildDiscussionAttachmentBindingsV1(content, key.mode === 'plain' ? 'plain' : 'encrypted');
                const attention = readDiscussionMentionedParticipantIdsV1(content);
                const mentionedAccountIds = args.firstMessage.mentionedAccountIds ?? attention.mentionedAccountIds;
                const mentionedSessionIds = args.firstMessage.mentionedSessionIds ?? attention.mentionedSessionIds;
                const sealContext = resourceStoredContentContext(key);
                const [titleContent, messageContent] = await Promise.all([
                    sealSessionStoredContent(sealContext, StrictJsonValueSchema.parse(title)),
                    sealSessionStoredContent(sealContext, StrictJsonValueSchema.parse(content)),
                ]);
                if (titleContent.status !== 'ready' || messageContent.status !== 'ready') return failure('discussion_encryption_mode_mismatch');
                const artifactId = readCommentedArtifactIdV1(args);
                const commented = key.mode === 'e2ee' && !taskKey && artifactId ? await options.openCommentedArtifact?.(artifactId, signal) : null;
                artifactOwnerAccountId = commented?.ownerAccountId;
                const artifactWrappedKey = commented && createdId && key.mode === 'e2ee' && ownerFingerprint
                    ? await sealDiscussionArtifactWrappedKeyV1(createdId, key.dataKey, commented.dataKey, createUiTaskResourceCrypto(null).seal) : undefined;
                if (key.mode === 'e2ee' && !retained && artifactId && artifactOwnerAccountId && artifactOwnerAccountId !== options.scope.accountId
                    && (context.surface === 'ui' || context.surface === 'plugin') && context.actionCaller?.kind !== 'session') {
                    // The Artifact's owner also gets an envelope of their own, which the Home writes with the root.
                    const census = await options.readSourceArtifactRecipients?.(artifactId, signal);
                    if (census?.artifactId !== artifactId) return failure('discussion_content_unavailable');
                    sourceRecipientKeyEnvelopes = await sealResourceRecipientKeyEnvelopesV1({
                        purpose: 'discussion', dataKey: key.dataKey, homeId: options.serverIdentityId, randomBytes: getRandomBytes,
                        recipients: census.recipients.filter(row => row.recipientAccountId !== options.scope.accountId),
                        replaceExisting: true, admits: accountId => accountId === artifactOwnerAccountId, actor: discussionSealActor(options),
                    });
                    assertCurrent();
                }
                body = buildDiscussionMutationRequestBodyV1({ kind: 'create', creationLocalId, titleContent: titleContent.content,
                    creationEqualityEvidenceV1: equality(key, serializeDiscussionMutationEqualityIntentV1({ kind: 'create', title,
                        anchor: args.anchor, participants,
                        firstMessage: { localId: messageLocalId, content, ...bindings, mentionedAccountIds, mentionedSessionIds, replyTarget: args.firstMessage.replyTarget } })),
                    anchor: args.anchor, participants,
                    ...(taskKey ? { taskKey } : key.mode === 'e2ee' && ownerFingerprint ? { dataEncryptionKey: key.dataEncryptionKey,
                        expectedOwnerContentPublicKeyFingerprint: ownerFingerprint, recipientKeyEnvelopes: sourceRecipientKeyEnvelopes, artifactWrappedKey } : {}),
                    firstMessage: { localId: messageLocalId, content: messageContent.content, authoredContent: content, mentionedAccountIds, mentionedSessionIds,
                        replyTarget: args.firstMessage.replyTarget,
                        requestEqualityEvidenceV1: equality(key, serializeDiscussionMutationEqualityIntentV1({ kind: 'post', content, ...bindings, mentionedAccountIds, mentionedSessionIds, replyTarget: args.firstMessage.replyTarget })) } });
                const references = readDiscussionAttachmentReferencesV1(content);
                if (references.length > 0) byteUpload = prepareDiscussionAttachmentUpload({ operation: 'create', body, references,
                    sources: options.attachmentSources ?? [], mode: key.mode,
                    encryption: key.mode === 'e2ee' ? createBinaryContentEncryption(key.dataKey) : null, assertCurrent });
            } else if (actionId === 'discussion.post' || actionId === 'discussion.reply') {
                const args = DiscussionPostInputV1Schema.parse(input);
                const key = await readMutationKey(options, args.discussionId, signal, taskThread);
                if (!key) return failure('discussion_encryption_mode_mismatch');
                mutationKey = key;
                const content = DiscussionMessageContentV1Schema.parse(args.content);
                const bindings = buildDiscussionAttachmentBindingsV1(content, key.mode === 'plain' ? 'plain' : 'encrypted');
                const sealed = await sealSessionStoredContent(resourceStoredContentContext(key), StrictJsonValueSchema.parse(content));
                if (sealed.status !== 'ready') return failure('discussion_encryption_mode_mismatch');
                const attention = readDiscussionMentionedParticipantIdsV1(content);
                const mentionedAccountIds = args.mentionedAccountIds ?? attention.mentionedAccountIds;
                const mentionedSessionIds = args.mentionedSessionIds ?? attention.mentionedSessionIds;
                body = buildDiscussionMutationRequestBodyV1({ kind: 'post', localId: args.localId ?? randomUUID(), content: sealed.content,
                    authoredContent: content,
                    mentionedAccountIds, mentionedSessionIds, replyTarget: args.replyTarget,
                    requestEqualityEvidenceV1: equality(key, serializeDiscussionMutationEqualityIntentV1({ kind: 'post', content, ...bindings, mentionedAccountIds, mentionedSessionIds, replyTarget: args.replyTarget })) });
                const references = readDiscussionAttachmentReferencesV1(content);
                // A reopened committed ask already owns its files. The Post
                // owner still verifies the exact equality tag and bindings;
                // replay need not reacquire device-local upload sources.
                const committedFiles = references.length > 0 && !options.attachmentSources?.length && args.localId
                    ? DiscussionMessagesResponseV1Schema.parse(await readJson(options, 'discussion.read', {
                        discussionId: args.discussionId, localId: args.localId,
                    }, signal)).messages.some(message => message.localId === args.localId)
                    : false;
                if (references.length > 0 && !committedFiles) byteUpload = prepareDiscussionAttachmentUpload({ operation: actionId === 'discussion.reply' ? 'reply' : 'post',
                    body, discussionId: args.discussionId, references, sources: options.attachmentSources ?? [], mode: key.mode,
                    encryption: key.mode === 'e2ee' ? createBinaryContentEncryption(key.dataKey) : null, assertCurrent });
            } else if (actionId === 'discussion.owner.transfer') {
                const args = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
                const row = await getRawDiscussion(options, args.discussionId, signal);
                body = { accountId: args.accountId, e2ee: null };
                if (row.encryptionMode === 'e2ee' && row.access === 'owner' && row.ownerAccountId !== args.accountId) {
                    const key = await resourceKey(options, row);
                    if (key?.mode !== 'e2ee') return failure('recipient_key_unavailable');
                    const path = DISCUSSION_HTTP_PATHS_V1.recipientCensus.replace(':discussionId', encodeURIComponent(row.id));
                    const census = DiscussionAccessRecipientCensusResponseV1Schema.parse(await readTransportJson(options, path, 'GET', undefined, signal));
                    body = await prepareDiscussionOwnerTransferRequestV1({ discussionId: row.id, ownerAccountId: options.scope.accountId,
                        accountId: args.accountId, homeId: options.serverIdentityId, openedKey: key, census, randomBytes: getRandomBytes,
                        readOwnAccountXWingPublicKey: async () => {
                            const encryption = await options.resolveEncryption?.() ?? options.encryption;
                            return await encryption?.readOwnAccountXWingPublicKey?.();
                        } });
                    assertCurrent();
                }
            } else if (actionId === 'discussion.rename') {
                const args = DiscussionRenameInputV1Schema.parse(input);
                const held = options.mutationKeyContext?.encryptionMode === 'plain' ? await readMutationKey(options, args.discussionId, signal) : null;
                if (held) body = await sealTitle(held, { v: 1, title: args.title });
                else {
                    const row = await getRawDiscussion(options, args.discussionId, signal);
                    const key = await resourceKey(options, row);
                    if (!key) return failure('discussion_encryption_mode_mismatch');
                    const current = await openTitle(key, row.id, row.titleContent);
                    // The new title keeps the id that the old one was sealed with.
                    if (key.mode === 'e2ee' && !current) return failure('discussion_content_unavailable');
                    body = await sealTitle(key, { v: 1, title: args.title, ...(current?.discussionId ? { discussionId: current.discussionId } : {}) });
                }
            } else if (shares && (actionId === 'discussion.invite' || actionId === 'discussion.access.grants.set')) {
                shared = await openForShare(options, DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input).discussionId, signal);
                assertCurrent();
            }
            const dispatchOptions: AdapterOptions = {
                ...options,
                request: lendHttpConditionalTransportScope((path: string, init?: RequestInit) => {
                    dispatched = true;
                    if (context.authority !== 'account_automation') return options.request(path, init);
                    const headers = new Headers(init?.headers);
                    headers.set(AUTHORITY_CEILING_HEADER_V1, 'account_automation');
                    return options.request(path, { ...init, headers });
                }, options.request),
            };
            if (byteUpload) invalidateDiscussionsConditionalCache(options.scope);
            const messageRead = actionId === 'discussion.read' ? DiscussionReadInputV1Schema.parse(input) : undefined;
            const listRead = actionId === 'discussion.list' ? DISCUSSION_ACTION_INPUT_SCHEMAS_V1['discussion.list'].parse(input) : undefined;
            const archiveDemand = listRead?.state === 'active' && listRead.cursor === undefined
                && listRead.anchorDocArtifactId === undefined && listRead.anchorCanvasArtifactId === undefined
                && listRead.publicReviewArtifactId === undefined
                && listRead.creationLocalId === undefined && listRead.anchorTask === undefined;
            const payload = byteUpload ? await requestDiscussionAttachmentUpload(dispatchOptions, byteUpload.metadata, byteUpload.segments, signal)
                : await readJson(dispatchOptions, actionId, input, signal, body,
                    archiveDemand ? DISCUSSION_LIST_ARCHIVE_ACCEPT_V1
                        : messageRead ? DISCUSSION_MESSAGE_REACTIONS_ACCEPT_V1 : undefined);
            assertCurrent();
            if (actionId === 'discussion.settings.get' || actionId === 'discussion.settings.set') {
                const args = DISCUSSION_ACTION_INPUT_SCHEMAS_V1[actionId].parse(input);
                const value = DiscussionSettingsResponseV1Schema.parse(payload);
                if (value.discussionId !== args.discussionId) throw refusal('discussion_not_found');
                return value;
            }
            if (actionId === 'discussion.list') {
                const value = DiscussionListResponseV1Schema.parse(payload);
                const discussions = await Promise.all(value.discussions.map(async row => {
                    if (listRead?.anchorDocArtifactId === undefined) return openSummary(options, row, serverId, context, 'bulk');
                    const key = await resourceKey(options, row, 'interactive', true);
                    return openSummary(options, row, serverId, context, 'interactive', key);
                }));
                return DiscussionListResultV1Schema.parse({ ...envelope, discussions, nextCursor: value.nextCursor,
                    ...(value.hasArchived === undefined ? {} : { hasArchived: value.hasArchived }),
                    incomplete: discussions.some(row => row.title === null || row.latestMessage.content === null) });
            }
            if (actionId === 'discussion.get' || actionId === 'discussion.rename' || actionId === 'discussion.archive' || actionId === 'discussion.restore') {
                const value = DiscussionDetailsResponseV1Schema.parse(payload);
                const key = actionId === 'discussion.get' ? await resourceKey(options, value.discussion) : undefined;
                const discussion = await openSummary(options, value.discussion, serverId, context, 'interactive', key);
                const opened = DiscussionDetailsResultV1Schema.parse({ ...envelope, discussion,
                    ...('ownedSessions' in value ? { ownedSessions: value.ownedSessions } : {}) });
                if (actionId === 'discussion.get' && key?.mode === 'e2ee'
                    && value.discussion.recipientKeyPreparationRequired === true) {
                    // Home projects repair demand. A later demanded open retries a failed repair.
                    fireAndForget(deliverRecordedShares(options, value.discussion, key, signal));
                }
                return opened;
            }
            if (messageRead) {
                const value = DiscussionMessagesResponseV1Schema.parse(payload);
                if (value.messages.some(row => row.discussionId !== messageRead.discussionId)) throw refusal('outcome_unknown');
                const key = value.messages.length === 0 ? null : await resourceKey(options,
                    value.keyContext ? { ...value.keyContext, id: messageRead.discussionId } : taskThread ?? await getRawDiscussion(options, messageRead.discussionId, signal));
                const messages = await Promise.all(value.messages.map(row => openMessage(serverId, key, row)));
                return DiscussionReadResultV1Schema.parse({ ...envelope, discussionId: messageRead.discussionId, messages,
                    hasMoreOlder: value.hasMoreOlder, messageSeq: value.messageSeq, incomplete: messages.some(row => row.content === null) });
            }
            if (actionId === 'discussion.create') {
                const value = DiscussionCreateResponseV1Schema.parse(payload);
                if (value.firstMessage.discussionId !== value.discussion.id || createdId && value.discussion.id !== createdId) throw refusal('outcome_unknown');
                const args = DiscussionCreateInputV1Schema.parse(input);
                if (!value.discussion.taskKey && discussionCreateHasOtherReadersV1({
                    creatorAccountId: options.scope.accountId,
                    artifactOwnerAccountId: sourceRecipientKeyEnvelopes?.length ? undefined : artifactOwnerAccountId,
                    participants: args.participants })) {
                    preparingRecipients = true;
                    const key = await resourceKey(options, value.discussion);
                    const chosen = admitCreatedDiscussionRecipientsV1(await openTitle(key, value.discussion.id, value.discussion.titleContent), args.participants);
                    await prepareDiscussionRecipients(options, value.discussion, key,
                        accountId => chosen(accountId) || accountId === artifactOwnerAccountId, signal);
                    preparingRecipients = false;
                }
                const [discussion, firstMessage] = await Promise.all([
                    openSummary(options, value.discussion, serverId, context, 'interactive', mutationKey),
                    openMessage(serverId, mutationKey, value.firstMessage),
                ]);
                return DiscussionCreateResultV1Schema.parse({ ...envelope, discussion, firstMessage });
            }
            if (actionId === 'discussion.post' || actionId === 'discussion.reply') {
                const args = DiscussionPostInputV1Schema.parse(input);
                const value = DiscussionPostResponseV1Schema.parse(payload);
                if (value.message.discussionId !== args.discussionId) throw refusal('outcome_unknown');
                return DiscussionPostResultV1Schema.parse({ ...envelope, message: await openMessage(serverId, mutationKey, value.message), messageSeq: value.messageSeq });
            }
            if (actionId === 'discussion.read_state.set') return DiscussionReadStateResultV1Schema.parse({ ...envelope, cursor: DiscussionReadResponseV1Schema.parse(payload) });
            if (actionId === 'discussion.invite' || actionId === 'discussion.access.grants.set') {
                const result = DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1[actionId].parse(payload);
                if (shared && result.access !== null) {
                    preparingRecipients = true;
                    await prepareDiscussionRecipients(options, shared.row, shared.key, admitDiscussionRecipientsV1(shares, shared.title), signal);
                    preparingRecipients = false;
                    // The Home answered before the keys went out, so its list still says that people wait for them.
                    const current = shared.row.encryptionMode === 'plain' ? null
                        : await readJson(options, 'discussion.access.grants.list', { discussionId: shared.row.id }, signal)
                            .then(value => DISCUSSION_ACTION_OUTPUT_SCHEMAS_V1['discussion.access.grants.list'].parse(value)).catch(() => null);
                    if (current) return { ...result, ...current };
                }
                return result;
            }
            return discussionActionOutputSchemaV1(actionId).parse(payload);
        } catch (error) {
            const retiredEffect = dispatched && isActionEffectResult(getActionSpec(actionId).sideEffectClass) && isActionAccountScopeChangedError(error);
            const code = retiredEffect ? 'outcome_unknown'
                : preparingRecipients ? actionId === 'discussion.create' ? 'outcome_unknown' : projectDiscussionGrantRecipientPreparationFailureV1(error)
                : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code
                : dispatched ? 'outcome_unknown' : signal?.aborted ? 'canceled' : 'discussion_invalid_content';
            return { ...failure(code), ...(error instanceof Error && 'details' in error && (code === 'team_authentication_required' || code === 'discussion_invalid_mention') ? { details: error.details } : {}),
                ...(preparingRecipients ? { effectAttempted: true } : {}), ...(context.actionRequestId ? { requestId: context.actionRequestId } : {}),
                failureCause: projectActionFailureCauseV1(error, actionId) };
        }
    };
    return execute;
}

export async function readHomeCollaborationAvailability(serverId: string): Promise<SessionCollaborationAvailability> {
    const snapshot = await getServerFeaturesSnapshot({ serverId });
    return resolveSessionCollaborationAvailability(resolveRuntimeFeatureDecisionFromSnapshot({
        featureId: 'sharing.session', settings: storage.getState().settings, snapshot,
        scope: { scopeKind: 'spawn', serverId },
    })?.state === 'enabled');
}

async function resolveAccountContextEncryption(account: LazyActionAccountContext): Promise<DiscussionAccountEncryption | null> {
    account.assertCurrent();
    const scopedIdentity = readScopedAccountEncryptionIdentity(account.serverId, account.credentials);
    const scopedEncryption = scopedIdentity?.mode === 'e2ee' ? readScopedAccountEncryption(account.serverId) : null;
    if (scopedEncryption) return scopedEncryption;
    const { encryption } = await account.resolveAccountEncryption();
    account.assertCurrent();
    return encryption;
}

async function openCommentedArtifact(account: LazyActionAccountContext, artifactId: string, signal?: AbortSignal) {
    const [read] = await fetchArtifactReadBatch(account.credentials, [artifactId], { request: account.request, signal, projection: 'headers' });
    const artifact = read?.ok && !('availability' in read.artifact) ? read.artifact : null;
    const envelope = artifact?.dataEncryptionKey;
    if (!artifact || !envelope || isPlainArtifactDataKeyMarker(envelope)) return null;
    const dataKey = await (await resolveAccountContextEncryption(account))?.decryptEncryptionKey(envelope,
        { serverId: account.serverId, accountId: account.accountId, workClass: 'interactive', dataKeyPurpose: 'artifact' });
    const opened = dataKey && await openArtifactForSealing(dataKey, null, { ...artifact, id: artifactId });
    return dataKey && opened ? { dataKey, ownerAccountId: opened.sealedFor?.ownerAccountId } : null;
}

export async function executeDiscussionActionInAccountContext(account: LazyActionAccountContext, availability: SessionCollaborationAvailability,
    args: Parameters<DiscussionAction>[0], attachmentSources?: readonly PreparedAttachmentSource[], mutationKeyContext?: DiscussionMutationKeyContext) {
    account.assertCurrent();
    const scope = { serverId: account.serverId, accountId: account.accountId };
    const request = lendHttpConditionalTransportScope((path: string, init?: RequestInit) => account.request(path, init, { retry: 'none' }), account.request);
    return createDiscussionActionAdapter({ scope, serverIdentityId: account.serverIdentityId, request, encryption: null, availability, attachmentSources, mutationKeyContext,
        assertCurrent: () => account.assertCurrent(),
        readSourceArtifactRecipients: createArtifactAccessApi(account.credentials, { serverId: account.serverId, request: account.request }).readRecipients,
        createTaskOptions: () => createUiTaskResourceOptions({ ...scope, credentials: account.credentials,
            request: account.request, signal: args.signal, requireCurrent: () => account.assertCurrent(),
            resolveEncryption: async () => (await account.resolveAccountEncryption(args.signal)).encryption }),
        readShares: async () => {
            const record = await openItemShareRecord(account, 'discussion', args.signal);
            return record.mode === 'e2ee' ? await record.store.read() : null;
        },
        openCommentedArtifact: (artifactId, signal) => openCommentedArtifact(account, artifactId, signal),
        resolveEncryption: () => resolveAccountContextEncryption(account),
        resolveCreationCrypto: async () => {
            const { accountMode, encryption } = await account.resolveAccountEncryption();
            account.assertCurrent();
            return { accountMode, encryption };
        } })(args);
}

/**
 * One Discussion's content codec opened with this Account's own key, for an owner-side producer that writes into a
 * Discussion it does not post through (a public link's review replies). Null when this device cannot open the key.
 */
export async function openDiscussionContentInAccountContext(account: LazyActionAccountContext, discussionId: string, signal?: AbortSignal) {
    account.assertCurrent();
    const key = await readMutationKey({ scope: { serverId: account.serverId, accountId: account.accountId },
        serverIdentityId: account.serverIdentityId, request: lendHttpConditionalTransportScope((path: string, init?: RequestInit) => account.request(path, init, { retry: 'none' }), account.request),
        encryption: null, availability: 'available', assertCurrent: () => account.assertCurrent(),
        resolveEncryption: async () => (await account.resolveAccountEncryption(signal)).encryption }, discussionId, signal);
    account.assertCurrent();
    return key ? createDiscussionStoredContentCodec(key) : null;
}

export function createDiscussionStoredContentCodec(key: ResourceDataKey) {
    const context = resourceStoredContentContext(key);
    return {
        openReaction: (fact: Parameters<typeof openMessageReaction>[0]) => openMessageReaction(fact, key),
        open: async (content: DiscussionMessageV1['content']) => {
            const opened = await openSessionStoredContent(context, content);
            return opened.status === 'ready' ? opened.value : null;
        },
        seal: async (value: unknown) => {
            const sealed = await sealSessionStoredContent(context, StrictJsonValueSchema.parse(value));
            return sealed.status === 'ready' ? sealed.content : null;
        },
    };
}

type SessionStartRefusal = Extract<SessionSpawnNewResultV1, { type: 'error' }>;
export type DiscussionClientFailure = Readonly<{
    kind: 'failed';
    errorCode: string;
    /** With `team_authentication_required`: the Team whose sign-in opens the Discussion again. */
    signInTeamId?: string;
    /** With `discussion_invalid_mention`: the people the message names who cannot read the Discussion. */
    missingAccountIds?: readonly string[];
    requestId?: string;
    failureCause?: ActionFailureCauseV1;
    /** The Machine's own refusal to start an invited model; its place in the Discussion stays reserved. */
    sessionStart?: SessionStartRefusal;
}>;

export type DiscussionClientOutcome<T> =
    | Readonly<{ kind: 'succeeded'; value: T }>
    | Readonly<{ kind: 'approval_request_created'; artifactId: string; actionId: string }>
    | DiscussionClientFailure;

export type DiscussionExecutableParticipantInviteOutcome = DiscussionClientOutcome<DiscussionActionResult<'discussion.invite'>>
    | Readonly<{ kind: 'checking'; value?: DiscussionActionResult<'discussion.invite'> }>;

export type DiscussionPostOutcome = Exclude<DiscussionClientOutcome<DiscussionPostResultV1>, Readonly<{ kind: 'failed' }>>
    | (DiscussionClientFailure & Readonly<{ stage?: 'participant_invitation' }>);

async function mutateDiscussionMessageReaction(
    options: AdapterOptions,
    discussionId: string,
    messageId: string,
    change: MessageReactionChangeV1,
    signal?: AbortSignal,
): Promise<Readonly<{ kind: 'succeeded'; value: OpenedMessageReactionV1[] } | { kind: 'failed'; errorCode: string }>> {
    if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
    const target = { targetKind: 'discussion_message' as const, targetId: messageId };
    try {
        const key = await readMutationKey(options, discussionId, signal);
        if (!key) return { kind: 'failed', errorCode: 'discussion_content_unavailable' };
        let body: unknown = change;
        if (change.operation !== 'remove') {
            const sealed = await sealMessageReaction({ ...target, actorId: options.scope.accountId }, change.reaction, key);
            if (!sealed) return { kind: 'failed', errorCode: 'discussion_content_unavailable' };
            body = { operation: 'add', ...sealed,
                ...(change.operation === 'replace' ? { replacesEqualityToken: change.replacesEqualityToken } : {}) };
        }
        const mutation = MessageReactionMutationV1Schema.safeParse(body);
        if (!mutation.success) return { kind: 'failed', errorCode: 'invalid_parameters' };
        const path = buildDiscussionMessageReactionsPathV1(discussionId, messageId);
        const result = MessageReactionMutationResponseV1Schema.parse(await readTransportJson(options, path, 'PUT', mutation.data,
            signal, false, undefined, DiscussionReactionErrorResponseV1Schema));
        const reactions = await openMessageReactions(target, result.facts, fact => openMessageReaction(fact, key));
        options.assertCurrent?.();
        return { kind: 'succeeded', value: reactions };
    } catch (error) {
        return { kind: 'failed', errorCode: signal?.aborted ? 'canceled' : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
            : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'outcome_unknown' };
    }
}

/** Batch codec for owner-native attention; keys and messages come in the same admitted response. */
export async function readDiscussionAttentionPage(options: AdapterOptions, input: DiscussionAttentionQueryV1 = {}, signal?: AbortSignal): Promise<DiscussionClientOutcome<DiscussionAttentionResultV1>> {
    if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
    try {
        const query = new URLSearchParams();
        if (input.discussionId !== undefined) query.set('discussionId', input.discussionId);
        if (input.afterCursor !== undefined) query.set('afterCursor', input.afterCursor);
        if (input.cursor) query.set('cursor', input.cursor);
        if (input.limit !== undefined) query.set('limit', String(input.limit));
        const suffix = query.size ? `?${query}` : '';
        const page = DiscussionAttentionResponseV1Schema.parse(await readTransportJson(options,
            `${DISCUSSION_HTTP_PATHS_V1.attention}${suffix}`, 'GET', undefined, signal));
        const discussions = await Promise.all(page.discussions.map(async entry => {
            if (entry.occurrences.some(occurrence => occurrence.message.discussionId !== entry.discussion.id)) throw refusal('discussion_invalid_content');
            const workClass = input.discussionId ? 'interactive' : 'bulk';
            const key = await resourceKey(options, entry.discussion, workClass);
            const [discussion, occurrences] = await Promise.all([
                openSummary(options, entry.discussion, options.scope.serverId, { surface: 'ui', serverId: options.scope.serverId }, workClass, key),
                Promise.all(entry.occurrences.map(async occurrence => ({ type: occurrence.type,
                    message: await openMessage(options.scope.serverId, key, occurrence.message) }))),
            ]);
            return { discussion, occurrences };
        }));
        signal?.throwIfAborted();
        return { kind: 'succeeded', value: DiscussionAttentionResultV1Schema.parse({ v: 1, serverId: options.scope.serverId,
            discussions, nextCursor: page.nextCursor, incomplete: page.incomplete || discussions.some(entry => entry.discussion.title === null
                || entry.occurrences.some(occurrence => occurrence.message.content === null)) }) };
    } catch (error) {
        return { kind: 'failed', errorCode: signal?.aborted ? 'canceled' : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
            : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'outcome_unknown' };
    }
}

export async function readDiscussionSummaries(options: AdapterOptions, discussionIds: readonly string[], signal?: AbortSignal):
    Promise<DiscussionClientOutcome<{
        discussions: readonly DiscussionOpenedSummaryV1[];
        refusals: ReadonlyMap<string, DiscussionClientFailure>;
    }>> {
    if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
    try {
        const value = DiscussionReadBatchResponseV1Schema.parse(await readTransportJson(options, DISCUSSION_HTTP_PATHS_V1.readBatch,
            'POST', DiscussionReadBatchRequestV1Schema.parse({ discussionIds }), signal));
        const context = { surface: 'ui' as const, serverId: options.scope.serverId };
        const discussions = await Promise.all(value.discussions.map(row =>
            openSummary(options, row, options.scope.serverId, context, 'bulk')));
        signal?.throwIfAborted();
        return { kind: 'succeeded', value: {
            discussions, refusals: new Map(value.refusals?.map(({ discussionId, error, signInTeamId }) => [discussionId,
                { kind: 'failed', errorCode: error, ...(signInTeamId === undefined ? {} : { signInTeamId }) }])),
        } };
    } catch (error) {
        return { kind: 'failed', errorCode: signal?.aborted ? 'canceled' : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
            : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'outcome_unknown' };
    }
}

/** Exact messages grouped by Discussion, each group opened with its own key; titles are `null` where unreadable. */
export type DiscussionExactMessagesResult = Readonly<{
    discussions: readonly Readonly<{ discussionId: string; title: string | null; messages: readonly DiscussionOpenedMessageV1[] }>[];
}>;

/**
 * Batch codec for exact messages across Discussions (`POST /v1/discussions/messages/read`): one request, and each
 * group's title and messages opened with the key context in the same admitted response. The Home omits messages the
 * viewer cannot read, so an absent message is the caller's "not named here", never an error.
 */
export async function readDiscussionExactMessages(options: AdapterOptions, messages: DiscussionExactMessagesRequestV1['messages'],
    signal?: AbortSignal, representation?: Readonly<{ includeReactions?: boolean }>): Promise<DiscussionClientOutcome<DiscussionExactMessagesResult>> {
    if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
    try {
        const value = DiscussionExactMessagesResponseV1Schema.parse(await readTransportJson(options, DISCUSSION_HTTP_PATHS_V1.exactMessages,
            'POST', DiscussionExactMessagesRequestV1Schema.parse({ messages }), signal, false,
            representation?.includeReactions ? DISCUSSION_MESSAGE_REACTIONS_ACCEPT_V1 : undefined));
        const discussions = await Promise.all(value.discussions.map(async group => {
            if (group.messages.some(message => message.discussionId !== group.discussionId)) throw refusal('discussion_invalid_content');
            const key = await resourceKey(options, { ...group.keyContext, id: group.discussionId }, 'bulk');
            const [title, openedMessages] = await Promise.all([
                openTitle(key, group.discussionId, group.titleContent),
                Promise.all(group.messages.map(row => openMessage(options.scope.serverId, key, row))),
            ]);
            return { discussionId: group.discussionId, title: title?.title ?? null, messages: openedMessages };
        }));
        signal?.throwIfAborted();
        return { kind: 'succeeded', value: { discussions } };
    } catch (error) {
        return { kind: 'failed', errorCode: signal?.aborted ? 'canceled' : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
            : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'outcome_unknown' };
    }
}

export type DiscussionAttachmentDirectReadInput = Readonly<{
    discussionId: string;
    messageId: string;
    reference: BinaryBlobReferenceV1;
    keyContext: DiscussionMutationKeyContext;
    throughSeq?: number;
}>;

export type DiscussionAttachmentDirectReadResult =
    | Readonly<BinaryBlobReferenceV1 & { bytes: Uint8Array }>
    | DiscussionAttachmentRemovedV1;

/**
 * Direct binary read for an already-opened Discussion message: reuses the Discussion's admitted
 * key context and the message's verified attachment reference so previews perform one authenticated
 * attachment fetch and return raw bytes without re-fetching summary/message or Base64 round-tripping.
 */
async function readDiscussionAttachmentBytes(
    options: AdapterOptions,
    input: DiscussionAttachmentDirectReadInput,
    signal?: AbortSignal,
): Promise<DiscussionClientOutcome<DiscussionAttachmentDirectReadResult>> {
    if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
    try {
        const assertCurrent = () => { signal?.throwIfAborted(); options.assertCurrent?.(); };
        assertCurrent();
        const { keyContext } = input;
        const keyUsable = keyContext.id === input.discussionId && keyContext.keyReadiness
            && (keyContext.encryptionMode === 'plain'
                ? keyContext.dataEncryptionKey === null && !keyContext.taskKey
                : keyContext.dataEncryptionKey !== null || Boolean(keyContext.taskKey));
        if (!keyUsable) return { kind: 'failed', errorCode: 'discussion_content_unavailable' };
        const reference = BinaryBlobReferenceV1Schema.parse(input.reference);
        const ids = DiscussionAttachmentReadInputV1Schema.parse({
            discussionId: input.discussionId,
            messageId: input.messageId,
            blobId: reference.blobId,
            ...(input.throughSeq === undefined ? {} : { throughSeq: input.throughSeq }),
        });
        const stored = await readDiscussionAttachmentStoredContent({ ...ids, request: options.request, assertCurrent }, signal);
        if ('removedByAccountId' in stored) return { kind: 'succeeded', value: stored };
        const key = await resourceKey(options, keyContext);
        if (!key) return { kind: 'failed', errorCode: 'discussion_content_unavailable' };
        const bytes = await openBinaryContent({
            reference,
            content: stored.content,
            mode: key.mode,
            encryption: key.mode === 'e2ee' ? createBinaryContentEncryption(key.dataKey) : null,
        });
        assertCurrent();
        return { kind: 'succeeded', value: { ...reference, bytes } };
    } catch (error) {
        return {
            kind: 'failed',
            errorCode: signal?.aborted || isDataKeyOpeningCancelled(error) ? 'canceled'
                : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
                : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code
                : 'outcome_unknown',
        };
    }
}

type DiscussionApprovalCallbacks<T> = Readonly<{
    onPending: (continuation: ActionApprovalContinuation) => void;
    onSettled: (outcome: DiscussionClientOutcome<T>) => void;
}>;

function discussionClientFailure(errorCode: string, refusal?: ActionExecuteFailure): DiscussionClientFailure {
    const start = SessionSpawnNewResultV1Schema.safeParse(refusal?.details);
    const signInTeamId = errorCode === 'team_authentication_required' && refusal?.details && typeof refusal.details === 'object'
        ? Reflect.get(refusal.details, 'signInTeamId') : undefined;
    const missing = errorCode === 'discussion_invalid_mention'
        ? DiscussionErrorResponseV1Schema.shape.missingAccountIds.safeParse(refusal?.details && typeof refusal.details === 'object'
            ? Reflect.get(refusal.details, 'missingAccountIds') : undefined).data : undefined;
    return { kind: 'failed', errorCode,
        ...(typeof signInTeamId === 'string' ? { signInTeamId } : {}),
        ...(missing?.length ? { missingAccountIds: missing } : {}),
        ...(start.success && start.data.type === 'error' ? { sessionStart: start.data } : {}),
        ...(refusal?.requestId === undefined ? {} : { requestId: refusal.requestId }),
        ...(refusal?.failureCause === undefined ? {} : { failureCause: refusal.failureCause }) };
}

export function createDiscussionClient(options: Readonly<{ scope: ServerAccountScope; availability: SessionCollaborationAvailability }>) {
    const run = async <T extends keyof ClientActionInputs>(actionId: T, input: ClientActionInputs[T], signal?: AbortSignal,
        onSessionTargetsResolved?: ActionExecutorContext['onSessionTargetsResolved'], attachmentSources?: readonly PreparedAttachmentSource[],
        continuation?: DiscussionApprovalCallbacks<ClientActionResult<T>>, mutationKeyContext?: DiscussionMutationKeyContext): Promise<DiscussionClientOutcome<ClientActionResult<T>>> => {
        if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
        const { createDefaultActionExecutor } = await import('@/sync/ops/actions/defaultActionExecutor');
        const result = await createDefaultActionExecutor(attachmentSources || mutationKeyContext ? { discussionAttachmentSources: attachmentSources, discussionMutationKeyContext: mutationKeyContext } : undefined).execute(actionId, input, { surface: 'ui', serverId: options.scope.serverId,
            expectedAccountId: options.scope.accountId,
            ...(onSessionTargetsResolved ? { onSessionTargetsResolved } : {}),
            ...(signal ? { signal } : {}) });
        if (!result.ok) return discussionClientFailure(result.errorCode, result);
        const approval = ActionApprovalRequestCreatedResultSchema.safeParse(result.result);
        if (approval.success) {
            continuation?.onPending(createActionApprovalContinuation<ClientActionResult<T>, T>({
                artifactId: approval.data.artifactId, actionId, scope: options.scope, expectedInput: input,
                ...(signal ? { signal } : {}), refreshAfterExecution: false,
                onSucceeded: value => continuation.onSettled({ kind: 'succeeded', value }),
                onFailed: (errorCode, failure) => {
                    // A second opinion that stopped returns its own answer, which the sheet reads as it does without an approval.
                    const stopped = actionId === 'discussion.second_opinion.start'
                        ? CLIENT_ACTION_OUTPUT_SCHEMAS[actionId].safeParse(failure?.details) : null;
                    continuation.onSettled(stopped?.success ? { kind: 'succeeded', value: stopped.data as ClientActionResult<T> }
                        : discussionClientFailure(errorCode, failure));
                },
            }));
            return { kind: 'approval_request_created', artifactId: approval.data.artifactId, actionId: approval.data.actionId };
        }
        const parsed = CLIENT_ACTION_OUTPUT_SCHEMAS[actionId].safeParse(result.result);
        return parsed.success ? { kind: 'succeeded', value: parsed.data as ClientActionResult<T> } : { kind: 'failed', errorCode: 'outcome_unknown' };
    };
    const invite = async (input: DiscussionActionInputV1ById['discussion.invite'], signal?: AbortSignal): Promise<DiscussionExecutableParticipantInviteOutcome> => {
        const outcome = await run('discussion.invite', input, signal);
        if (input.participant.kind !== 'model') return outcome;
        if (outcome.kind === 'failed' && outcome.errorCode === 'outcome_unknown') return { kind: 'checking' };
        if (outcome.kind !== 'succeeded') return outcome;
        const start = outcome.value.sessionStart;
        if (start?.type !== 'success' || outcome.value.modelParticipant?.sessionId !== start.sessionId) {
            return { kind: 'checking', value: outcome.value };
        }
        return outcome;
    };
    /** Answers a public link's guest where the guest reads it; the stored message then joins this Discussion. */
    const replyThroughPublicLink = async (input: Readonly<{ discussionId: string; localId?: string; content: DiscussionTextMessageContentV1;
        replyTarget?: DiscussionReplyTargetV1; publicReviewLink?: DiscussionPublicReviewLinkV1 | null }>, signal?: AbortSignal): Promise<DiscussionPostOutcome> => {
        if (!input.publicReviewLink) return { kind: 'failed', errorCode: 'public_share_unavailable' };
        if (!input.localId || input.replyTarget?.kind !== 'message') return { kind: 'failed', errorCode: 'discussion_invalid_content' };
        const { artifactId, shareId } = input.publicReviewLink;
        const sent = await run('artifact.public_link.comments.reply', { artifactId, shareId,
            comment: { localId: input.localId, replyTo: input.replyTarget.messageId, content: { t: 'plain', v: input.content } } }, signal);
        // The Home answers a closed link or a deleted document as not found; the Discussion itself is still the owner's.
        if (sent.kind === 'failed' && (sent.errorCode === 'discussion_not_found' || sent.errorCode === 'artifact_not_found')) return { ...sent, errorCode: 'public_share_unavailable' };
        if (sent.kind !== 'succeeded') return sent;
        const stored = await run('discussion.read', { discussionId: input.discussionId, localId: input.localId }, signal);
        const message = stored.kind === 'succeeded' ? stored.value.messages.find(row => row.id === sent.value.comment.id) : undefined;
        return stored.kind === 'succeeded' && message
            ? { kind: 'succeeded', value: { v: 1, serverId: options.scope.serverId, message, messageSeq: stored.value.messageSeq } }
            : { kind: 'failed', errorCode: 'outcome_unknown' };
    };
    const post = async (input: Omit<z.infer<typeof DiscussionPostInputV1Schema>, 'discussionId' | 'mentionedAccountIds' | 'mentionedSessionIds' | 'attachmentSources'> &
        ({ discussionId: string } | { anchorTask: import('@happier-dev/protocol/tasks/entryRefV1').TriageEntryRefV1 }) & {
        mentionedAccountIds?: readonly string[]; mentionedSessionIds?: readonly string[]; attachmentSources?: readonly PreparedAttachmentSource[];
        /** The live public link whose guests read this Discussion's comments; null once they no longer can. */
        publicReviewLink?: DiscussionPublicReviewLinkV1 | null;
    }, signal?: AbortSignal, mutationKeyContext?: DiscussionMutationKeyContext): Promise<DiscussionPostOutcome> => {
        if ('anchorTask' in input) {
            const { attachmentSources, mentionedAccountIds, mentionedSessionIds, ...args } = input;
            return run(input.replyTarget ? 'discussion.reply' : 'discussion.post', {
                ...args, mentionedAccountIds: mentionedAccountIds === undefined ? undefined : [...mentionedAccountIds],
                mentionedSessionIds: mentionedSessionIds === undefined ? undefined : [...mentionedSessionIds],
            }, signal, undefined, attachmentSources);
        }
        if ('publicReview' in input.content && input.content.publicReview) {
            return replyThroughPublicLink({ discussionId: input.discussionId, localId: input.localId, content: input.content,
                replyTarget: input.replyTarget, publicReviewLink: input.publicReviewLink }, signal);
        }
        const addressed = readDiscussionMentionedParticipantIdsV1(input.content).mentionedSessionIds;
        if (addressed.length > 0) {
            const roster = await run('discussion.participants.list', { discussionId: input.discussionId }, signal);
            if (roster.kind !== 'succeeded') return roster;
            const admitted = new Set(roster.value.participants.flatMap(row => row.participant.kind === 'session'
                ? [row.participant.sessionId] : 'sessionId' in row && row.sessionId ? [row.sessionId] : []));
            for (const sessionId of addressed) {
                if (admitted.has(sessionId)) continue;
                const invitation = await run('discussion.invite', { discussionId: input.discussionId,
                    participant: { kind: 'session', sessionId } }, signal);
                if (invitation.kind !== 'succeeded') return invitation.kind === 'failed'
                    ? { ...invitation, stage: 'participant_invitation' } : invitation;
            }
        }
        if ('kind' in input.content && input.content.kind === 'doc_passage_comment') {
            if (!input.localId) return { kind: 'failed' as const, errorCode: 'discussion_invalid_content' };
            return run('doc.comment.reply', { target: input.content.passage, content: input.content.content, localId: input.localId,
                discussionRef: { serverId: options.scope.serverId, discussionId: input.discussionId },
                ...(input.replyTarget?.kind === 'message' ? { parentMessageRef: { kind: 'discussion' as const,
                    discussion: { serverId: options.scope.serverId, discussionId: input.discussionId }, messageId: input.replyTarget.messageId } } : {}) }, signal, undefined, input.attachmentSources);
        }
        if ('kind' in input.content && input.content.kind === 'doc_edit_proposal') {
            if (!input.localId) return { kind: 'failed' as const, errorCode: 'discussion_invalid_content' };
            return run('doc.edit.propose', { ...input.content.proposal, localId: input.localId,
                discussionRef: { serverId: options.scope.serverId, discussionId: input.discussionId },
                ...(input.replyTarget?.kind === 'message' ? { replyTo: { kind: 'discussion' as const,
                    discussion: { serverId: options.scope.serverId, discussionId: input.discussionId }, messageId: input.replyTarget.messageId } } : {}) }, signal);
        }
        return run(input.replyTarget ? 'discussion.reply' : 'discussion.post', {
            discussionId: input.discussionId, localId: input.localId, content: input.content,
            mentionedAccountIds: input.mentionedAccountIds === undefined ? undefined : [...input.mentionedAccountIds],
            mentionedSessionIds: input.mentionedSessionIds === undefined ? undefined : [...input.mentionedSessionIds], replyTarget: input.replyTarget,
        }, signal, undefined, input.attachmentSources, undefined, mutationKeyContext);
    };
    /** Requests and encryption stay on the captured Account for the operation. */
    const runOnAccount = async <T,>(signal: AbortSignal | undefined,
        read: (adapter: AdapterOptions) => Promise<DiscussionClientOutcome<T>>): Promise<DiscussionClientOutcome<T>> => {
        const demo = readDemoServerCredentialAccountScope(options.scope.serverId);
        if (demo) {
            if (demo.kind !== 'bound' || demo.scope.accountId !== options.scope.accountId) {
                return { kind: 'failed', errorCode: signal?.aborted ? 'canceled' : DEMO_UNAVAILABLE };
            }
            return read({ ...options, request: runtimeFetch, encryption: null });
        }
        const { captureLazyActionAccountContext } = await import('@/sync/ops/actions/actionAccountContext');
        let account: Awaited<ReturnType<typeof captureLazyActionAccountContext>> | undefined;
        try {
            account = await captureLazyActionAccountContext(options.scope.serverId, signal);
            if (account.accountId !== options.scope.accountId) return { kind: 'failed', errorCode: 'discussion_read_denied' };
            const captured = account;
            const result = await read({ ...options, encryption: null,
                assertCurrent: () => captured.assertCurrent(),
                request: lendHttpConditionalTransportScope((path: string, init?: RequestInit) => captured.request(path, init, { retry: 'none' }), captured.request),
                resolveEncryption: () => resolveAccountContextEncryption(captured) });
            captured.assertCurrent();
            return result;
        } catch (error) {
            return { kind: 'failed', errorCode: signal?.aborted ? 'canceled'
                : isDemoUnavailable(error) ? DEMO_UNAVAILABLE : 'discussion_read_denied' };
        } finally { account?.dispose(); }
    };
    return {
        mutateReaction: async (discussion: DiscussionMutationKeyContext | string, messageId: string, change: MessageReactionChangeV1,
            signal?: AbortSignal): Promise<DiscussionClientOutcome<OpenedMessageReactionV1[]>> => {
            const held = typeof discussion === 'string' ? undefined : discussion;
            const result = await run(DISCUSSION_REACTION_MUTATE_ACTION_ID_V1,
                { discussionId: typeof discussion === 'string' ? discussion : discussion.id, messageId, change },
                signal, undefined, undefined, undefined, held);
            if (result.kind !== 'succeeded') return result;
            return result.value.ok ? { kind: 'succeeded', value: result.value.reactions }
                : { kind: 'failed', errorCode: result.value.errorCode };
        },
        attention: (input: DiscussionAttentionQueryV1 = {}, signal?: AbortSignal): Promise<DiscussionClientOutcome<DiscussionAttentionResultV1>> =>
            runOnAccount(signal, adapter => readDiscussionAttentionPage(adapter, input, signal)),
        readBatch: (discussionIds: readonly string[], signal?: AbortSignal) =>
            runOnAccount(signal, adapter => readDiscussionSummaries(adapter, discussionIds, signal)),
        /** One exact read of messages across Discussions (a storage page's files), opened on this device. */
        exactMessages: (messages: DiscussionExactMessagesRequestV1['messages'], signal?: AbortSignal,
            representation?: Readonly<{ includeReactions?: boolean }>): Promise<DiscussionClientOutcome<DiscussionExactMessagesResult>> =>
            runOnAccount(signal, adapter => readDiscussionExactMessages(adapter, messages, signal, representation)),
        secondOpinion: (input: DiscussionActionInputV1ById['discussion.second_opinion.start'], signal?: AbortSignal,
            continuation?: DiscussionApprovalCallbacks<ClientActionResult<'discussion.second_opinion.start'>>) =>
            run('discussion.second_opinion.start', input, signal, undefined, undefined, continuation),
        list: (input: DiscussionActionInputV1ById['discussion.list'] = {}, signal?: AbortSignal) => run('discussion.list', input, signal),
        listCandidates: (input: DiscussionActionInputV1ById['discussion.candidates.list'], signal?: AbortSignal) => run('discussion.candidates.list', input, signal),
        get: (discussionId: string, signal?: AbortSignal) => run('discussion.get', { discussionId }, signal),
        getSettings: (discussionId: string, signal?: AbortSignal) => run('discussion.settings.get', { discussionId }, signal),
        setSettings: (discussionId: string, settings: DiscussionSettingsV1, signal?: AbortSignal) => run('discussion.settings.set', { discussionId, settings }, signal),
        read: (discussionId: string, input: Omit<DiscussionActionInputV1ById['discussion.read'], 'discussionId'> = {}, signal?: AbortSignal):
            Promise<DiscussionClientOutcome<DiscussionReadResultV1>> => run('discussion.read', { discussionId, ...input }, signal),
        readAttachment: (input: DiscussionActionInputV1ById['discussion.attachment.read'], signal?: AbortSignal) => run('discussion.attachment.read', input, signal),
        readAttachmentBytes: async (input: DiscussionAttachmentDirectReadInput, signal?: AbortSignal):
            Promise<DiscussionClientOutcome<DiscussionAttachmentDirectReadResult>> => {
            if (options.availability === 'unavailable') return { kind: 'failed', errorCode: 'unsupported_action' };
            const actionInput = {
                discussionId: input.discussionId,
                messageId: input.messageId,
                blobId: input.reference.blobId,
                ...(input.throughSeq === undefined ? {} : { throughSeq: input.throughSeq }),
            };
            const { executeAdmittedDiscussionAttachmentDirectRead } = await import('@/sync/ops/actions/defaultActionExecutor');
            try {
                const admitted = await executeAdmittedDiscussionAttachmentDirectRead(actionInput, options.scope, signal, async account => {
                    const availability = await readHomeCollaborationAvailability(account.serverId);
                    account.assertCurrent();
                    return readDiscussionAttachmentBytes({
                        scope: options.scope,
                        serverIdentityId: account.serverIdentityId,
                        availability,
                        encryption: null,
                        assertCurrent: () => account.assertCurrent(),
                        request: lendHttpConditionalTransportScope((path: string, init?: RequestInit) => account.request(path, init, { retry: 'none' }), account.request),
                        resolveEncryption: () => resolveAccountContextEncryption(account),
                    }, input, signal);
                });
                if (admitted.kind === 'read') return admitted.value;
                if (admitted.kind === 'fallback') {
                    const fallback = await run('discussion.attachment.read', actionInput, signal);
                    if (fallback.kind !== 'succeeded') return fallback;
                    if ('removedByAccountId' in fallback.value) return { kind: 'succeeded', value: fallback.value };
                    const { bytesBase64, ...reference } = fallback.value;
                    return { kind: 'succeeded', value: { ...reference, bytes: decodeBase64(bytesBase64) } };
                }
                if (!admitted.result.ok) return discussionClientFailure(admitted.result.errorCode, admitted.result);
                const approval = ActionApprovalRequestCreatedResultSchema.safeParse(admitted.result.result);
                if (approval.success) {
                    return { kind: 'approval_request_created', artifactId: approval.data.artifactId, actionId: approval.data.actionId };
                }
                return { kind: 'failed', errorCode: 'outcome_unknown' };
            } catch (error) {
                return {
                    kind: 'failed',
                    errorCode: signal?.aborted ? 'canceled'
                        : isDemoUnavailable(error) ? DEMO_UNAVAILABLE
                        : error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code
                        : 'outcome_unknown',
                };
            }
        },
        removeAttachment: (input: DiscussionActionInputV1ById['discussion.attachment.remove'], signal?: AbortSignal) => run('discussion.attachment.remove', input, signal),
        create: async (input: Omit<DiscussionActionInputV1ById['discussion.create'], 'firstMessage' | 'participants' | 'attachmentSources'> & {
            messageLocalId: string; content: DiscussionActionInputV1ById['discussion.post']['content']; mentionedAccountIds?: readonly string[]; mentionedSessionIds?: readonly string[];
            participants?: readonly NonNullable<DiscussionActionInputV1ById['discussion.create']['participants']>[number][];
            attachmentSources?: readonly PreparedAttachmentSource[];
            onResolvedParticipants?: (participants: readonly DiscussionInitialParticipantV1[]) => void;
            replyTarget?: DiscussionActionInputV1ById['discussion.post']['replyTarget'] }, signal?: AbortSignal,
            continuation?: DiscussionApprovalCallbacks<DiscussionCreateResultV1>): Promise<DiscussionClientOutcome<DiscussionCreateResultV1>> => {
            const participants = [...(input.participants ?? [])];
            for (const sessionId of readDiscussionMentionedParticipantIdsV1(input.content).mentionedSessionIds) {
                if (!participants.some(participant => participant.kind === 'session' && participant.sessionId === sessionId)) {
                    participants.push({ kind: 'session', sessionId });
                }
            }
            if ('kind' in input.content && input.content.kind === 'doc_passage_comment') {
                const initial = DiscussionInitialParticipantsV1Schema.safeParse(participants);
                if (!initial.success) return { kind: 'failed', errorCode: 'invalid_parameters' };
                const { passage, content } = input.content;
                const ref = { ...passage.ref, serverId: passage.ref.serverId ?? options.scope.serverId };
                if (ref.serverId !== options.scope.serverId) return { kind: 'failed', errorCode: 'server_target_mismatch' };
                if (input.creationLocalId !== deriveDocCommentDiscussionCreationLocalIdV1({ ref, localId: input.messageLocalId })) {
                    return { kind: 'failed', errorCode: 'discussion_idempotency_conflict' };
                }
                if (initial.data.length > 0) input.onResolvedParticipants?.(initial.data);
                const posted = await run('doc.comment.reply', { target: passage, localId: input.messageLocalId, content,
                    ...(initial.data.length > 0 ? { participants: initial.data } : {}) }, signal, undefined, input.attachmentSources);
                if (posted.kind !== 'succeeded') return posted;
                const details = await run('discussion.get', { discussionId: posted.value.message.discussionId }, signal);
                if (details.kind !== 'succeeded') return { kind: 'failed', errorCode: 'outcome_unknown' };
                return { kind: 'succeeded', value: DiscussionCreateResultV1Schema.parse({ v: 1, serverId: options.scope.serverId,
                    discussion: details.value.discussion, firstMessage: posted.value.message }) };
            }
            return run('discussion.create', {
            creationLocalId: input.creationLocalId, title: input.title, anchor: input.anchor,
            participants: participants.length > 0 ? participants : undefined,
            firstMessage: { localId: input.messageLocalId, content: input.content,
                mentionedAccountIds: input.mentionedAccountIds === undefined ? undefined : [...input.mentionedAccountIds],
                mentionedSessionIds: input.mentionedSessionIds === undefined ? undefined : [...input.mentionedSessionIds], replyTarget: input.replyTarget } }, signal,
            resolution => {
                if (resolution.actionId !== 'discussion.create') return;
                const resolved = DiscussionCreateInputV1Schema.parse(resolution.input);
                input.onResolvedParticipants?.(DiscussionInitialParticipantsV1Schema.parse(resolved.participants ?? []));
            }, input.attachmentSources, continuation);
        },
        post,
        reply: post,
        rename: (discussionId: string, title: string, signal?: AbortSignal, mutationKeyContext?: DiscussionMutationKeyContext) =>
            run('discussion.rename', { discussionId, title }, signal, undefined, undefined, undefined, mutationKeyContext),
        archive: (discussionId: string, signal?: AbortSignal) => run('discussion.archive', { discussionId }, signal),
        restore: (discussionId: string, signal?: AbortSignal) => run('discussion.restore', { discussionId }, signal),
        readState: (discussionId: string, lastReadSeq: number, signal?: AbortSignal) => run('discussion.read_state.set', { discussionId, lastReadSeq }, signal),
        participants: (discussionId: string, signal?: AbortSignal) => run('discussion.participants.list', { discussionId }, signal),
        setParticipantPolicy: (input: DiscussionActionInputV1ById['discussion.participant.policy.set'], signal?: AbortSignal) => run('discussion.participant.policy.set', input, signal),
        invite,
        async inviteExecutableParticipant(input: DiscussionExecutableParticipantInviteInput, signal?: AbortSignal): Promise<DiscussionExecutableParticipantInviteOutcome> {
            const prepared = prepareDiscussionExecutableParticipantInvitation(options.scope.serverId, input);
            if (prepared.kind === 'failed') return prepared;
            return invite(prepared.input, signal);
        },
        removeParticipant: (input: DiscussionActionInputV1ById['discussion.participant.remove'], signal?: AbortSignal) => run('discussion.participant.remove', input, signal),
        leave: (discussionId: string, signal?: AbortSignal) => run('discussion.leave', { discussionId }, signal),
        transferOwner: (input: DiscussionActionInputV1ById['discussion.owner.transfer'], signal?: AbortSignal) => run('discussion.owner.transfer', input, signal),
        listGrants: (discussionId: string, signal?: AbortSignal) => run('discussion.access.grants.list', { discussionId }, signal),
        setGrant: (input: DiscussionActionInputV1ById['discussion.access.grants.set'], signal?: AbortSignal) => run('discussion.access.grants.set', input, signal),
        removeGrant: (input: DiscussionActionInputV1ById['discussion.access.grants.remove'], signal?: AbortSignal) => run('discussion.access.grants.remove', input, signal),
    };
}
