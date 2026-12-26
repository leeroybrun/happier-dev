import type { SessionPendingWithdrawReasonV1 } from '@happier-dev/protocol/sessions/control/pendingWithdrawV1';
import { isApprovalResultLocalIdV1 } from '@happier-dev/protocol/approvals/approvalRequestV1';
import { ActionFailureCauseV1Schema, createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { loadAccountSettings } from '@/sync/domains/state/accountSettingsPersistence';
import { settingsParse } from '@/sync/domains/settings/settings';
import { resolveAgentIdFromSessionMetadata } from '@happier-dev/agents';
import { projectSessionWakeLaunchFromMetadata } from '@happier-dev/agents/session/controls/vendorResumePolicy';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import {
    storage,
} from '@/sync/domains/state/storage';
import {
    findPendingOutboxMessage,
    isPendingOutboxMessageQuarantined,
    loadPendingOutboxForSession,
    markPendingOutboxMessageCancelRequested,
    removePendingOutboxMessage,
    savePendingOutboxMessage,
    type PersistedPendingOutboxMessage,
} from '@/sync/domains/state/pendingOutboxPersistence';
import { readSessionListRowForServerId } from '@/sync/domains/session/listing/sessionListRowStateLookup';
import { readBlockedSessionContentAvailability, readSessionContentAvailability } from '@/sync/domains/session/encryptedContentAvailability';
import type { Encryption } from '@/sync/encryption/encryption';
import type { SessionEncryption } from '@/sync/encryption/sessionEncryption';
import { createSessionEncryptionUnavailableError } from '@/sync/encryption/sessionEncryptionUnavailableError';
import { nowServerMs } from '@/sync/runtime/time';
import {
    type RawRecord,
} from "@happier-dev/session-core/raw";
import { randomUUID } from '@/platform/randomUUID';
import type { DecryptedArtifact } from '@/sync/domains/artifacts/artifactTypes';
import type { PermissionMode } from '@/constants/PermissionModes';
import type {
    DiscardedPendingMessage,
    PendingDeliveryStatus,
    PendingMessage,
    Session,
} from '@/sync/domains/state/storageTypes';
import {
    buildLocalOutboundPendingUserMessage,
    buildLocalOutboundAccountActor,
    buildOutgoingUserTextRecord,
    OutgoingUserTextRecordSchema,
    withSealedGitIdentity,
} from '@/sync/domains/messages/outgoingUserMessage';
import {
    collectCommittedTranscriptLocalIds,
    resolveCommittedTranscriptSeqHighWaterMark,
} from '@/sync/domains/pending/pendingTranscriptProjection';
import { settleReceivedSessionMessages } from '@/sync/engine/sessions/sessionMessageMaterializationBarrier';
import { ParticipantExecutionRunRecipientRoutingIdentityV1Schema, normalizeParticipantRecipientRoutingIdentityV1, withParticipantRecipientV1, readParticipantRecipientRoutingIdentityV1, type ParticipantRecipientV1 } from '@happier-dev/protocol/messages/structured/participantMessageV1';
import { SessionExecutionRunPendingEnqueueRequestV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { projectUsageSessionMessageTimingV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import { normalizePendingDeliveryStatusV1, parsePendingDeliveryStatusV1, shouldExposePendingDeliveryInDiscardedHistoryV1, PendingDeliveryRecoveryV1Schema, PendingDeliveryFailureV1Schema, type PendingDeliveryStatusV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { normalizePendingDeliveryBlockedReason, type PendingDeliveryBlockedReason } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { PendingRequestedActionV1Schema, PendingRequestedActionV1StoredSchema, PendingResetStartSetResultV1Schema, DEFAULT_PENDING_REQUESTED_ACTION_V1, type PendingRequestedActionV1, type PendingResetStartSetResultV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { AutonomousExchangeRootV1Schema } from '@happier-dev/protocol/sessions/messages/autonomousExchangeV1';
import { SESSION_FOLLOW_INPUT_LOCAL_ID_PREFIX_V1, SessionFollowReceiptDeliveryV1Schema } from '@happier-dev/protocol/sessions/follow/sessionFollowInputV1';
import { createStoredReadSchema } from '@happier-dev/protocol/json/storedReadSchema';
import { HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1, SessionPendingMessageComposerAdmissionAcceptedRequestV1Schema, type SessionPendingMessageComposerAdmissionAcceptedRequestV1, type SessionPendingMessageComposerAdmissionPrepareResponseV1 } from '@happier-dev/protocol/sessions/userMessageRpc';
import { HAPPIER_SKILL_MENTIONS_METADATA_KEY, HAPPIER_VENDOR_PLUGIN_MENTIONS_METADATA_KEY, hasRawComposerAttachmentSelectionV1, hasRawSessionAttachmentSelectionV1, HappierStructuredInputV1Schema, HappierStructuredInputV1StoredSchema, RawIngressStructuredInputV1Schema, RawIngressStructuredInputV1StoredSchema, readIngressComposerAttachmentSelectionV1, type RawIngressStructuredInputV1, type HappierStructuredInputV1 } from '@happier-dev/protocol/runtime/input/structuredInputV1';
import { PendingMessageMutationFingerprintV1Schema } from '@happier-dev/protocol/sessions/pending/pendingMessageMutationFingerprintV1';
import { readSessionInputContextDisplayTextV1 } from '@happier-dev/protocol/sessions/messages/sessionInputPromptContextV1';
import {
    buildPendingSessionWakeBindingV1,
    buildTrustedHostSessionInputAdmissionV1,
    withPendingSessionWakeProofV1,
    readSessionInputRequest,
    requiresAuthenticatedMachineAdmissionForSessionInput,
    SESSION_MESSAGE_PROVENANCE_META_KEY,
    withSessionInputRequest,
} from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { SessionMediaMessageMetaV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMediaV1';
import { SessionStoredMessageContentSchema, StrictSessionStoredMessageContentEnvelopeSchema, type SessionStoredMessageContent, type StrictSessionStoredMessageContentEnvelope } from '@happier-dev/protocol/sessions/messages/sessionStoredMessageContent';
import { SessionAccessErrorCodeV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { isPreDispatchInputRejectionCodeV1, SessionInputAdmissionRejectionCodeV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import type { ProviderBoundModelRef } from '@happier-dev/protocol/providers/model-selection';
import {
    admitMentionRefsV1ForText,
    readAdmittedHappierStructuredInputV1FromMeta,
} from '@happier-dev/protocol/runtime';
import { t } from '@/text';
import { isSessionOpenRequestV1 } from '@happier-dev/protocol/sessions/pending/sessionOpenRequestV1';
import { HappyError } from '@/utils/errors/errors';
import { createNotAuthenticatedError } from '@/sync/runtime/connectivity/authErrors';
import {
    isTransientConnectivityError,
    RetryableServerResponseError,
} from '@/sync/runtime/connectivity/transientConnectivityErrors';
import {
    areServerAccountScopesEqual,
    serverAccountScopeKeySuffix,
    type ServerAccountScope,
    type ServerAccountScopeLifetime,
} from '@/sync/domains/scope/serverAccountScope';
import {
    preparePendingMessageComposerAdmission,
    acceptPendingMessageComposerAdmission,
    abandonPendingMessageComposerAdmission,
} from '@/sync/ops/pendingMessageComposerAdmission';
import { log } from '@/log';
import { getActiveServerAccountScope } from '@/sync/domains/scope/activeServerAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';
import { resolvePortableServerIdentityForRoutingId } from '@/sync/domains/server/resolvePortableServerIdentityForRoutingId';
import {
    isPendingOutboxProjectionForIdentity,
    isPendingOutboxProjectionInScope,
    isPendingOutboxQuarantineDiagnostic,
    pendingOutboxProjectionIdentityKey,
    type PendingOutboxProjectionIdentity,
} from './pendingOutboxProjectionIdentity';
import type { PendingInputServerWireMode } from './pendingInputServerWireContract';
import type { CapturedServerReadTransport } from '@/sync/runtime/orchestration/serverScopedRpc/capturedServerReadTransport';
import { readConflictingSessionMessageArrival } from '@/sync/api/session/sessionMessageInvocationApi';
import { assertValidPendingMessageId } from '@/sync/domains/pending/pendingMessageId';
import { readSessionOwnerMetadataView } from '@/sync/domains/session/readSessionOwnerMetadataView';
import type { AuthCredentials } from '@/auth/storage/tokenStorage';
import { findMachineInCollection } from '@/sync/domains/machines/identity/machineCollection';
import { resolveSessionMachinesForServerId } from '@/sync/domains/session/resolveMachineTargetForSessionFromState';
import { resolveSessionMachineId } from '@/sync/domains/session/external/resolveSessionMachineId';
import { SessionCreationCorrespondenceV1ReadSchema } from '@happier-dev/protocol/sessions/creation/sessionCreationCorrespondenceV1';
import { PendingMessageWithdrawOutcomeV1Schema, PendingActivationHoldReasonV1Schema, PendingActivationAuthorizationV1Schema,
    type PendingMessageWithdrawOutcomeV1, type PendingActivationHoldReasonV1, type PendingActivationAuthorizationV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import type { SessionMessageHostAdmissionOrigin } from '@/sync/domains/session/input/types';
import { encodeBase64 } from '@/encryption/base64';
import { stableJsonStringify } from '@/utils/json/stableJsonStringify';
import { isPendingMessageForRecipient } from '@/sync/domains/pending/pendingMessageRecipient';
import { getLocallyOwnedOutboundLocalId } from '@/sync/store/domains/pending';
import { getSessionStorageKind } from '@/sync/domains/session/sessionStorageKind';
import { applyTranscriptAccountActorMetadata, readTranscriptAccountActorMetadata } from "@happier-dev/session-core/messages";

export { assertValidPendingMessageId } from '@/sync/domains/pending/pendingMessageId';

type PendingStatus = 'queued' | 'delivering' | 'external_handoff' | 'blocked' | 'discarded' | 'unknown';

/** The only fact callers may use for Composer post-accept work. */
export type PendingMessageComposerAdmissionAcceptedFactV1 =
    SessionPendingMessageComposerAdmissionAcceptedRequestV1;

type PreparedPendingComposerAdmission = Pick<Extract<SessionPendingMessageComposerAdmissionPrepareResponseV1, { ok: true }>,
    'stagedMediaHandles' | 'stagedMediaReleaseIntents' | 'sessionMediaMetadata' | 'sessionAttachmentMetadata'>;

function buildPreparedPendingComposerRecord<T extends RawRecord>(
    rawRecord: T,
    sessionId: string,
    localId: string,
    prepared: PreparedPendingComposerAdmission,
): Readonly<{ rawRecord: T; accepted: PendingMessageComposerAdmissionAcceptedFactV1 }> {
    const meta = isPlainObject(rawRecord.meta) ? { ...rawRecord.meta } : {};
    if (prepared.sessionAttachmentMetadata) {
        // The target already resolved the selection. Retain its descriptors,
        // preserving an unrelated primary envelope in the same way as SessionMedia.
        const primary = isPlainObject(meta.happier) ? meta.happier : null;
        const key = meta.happier === undefined || primary?.kind === 'attachments.v1' ? 'happier' : 'happierAttachments';
        meta[key] = prepared.sessionAttachmentMetadata.envelope;
    }
    for (const key of ['happier', 'happierMedia'] as const) {
        if (SessionMediaMessageMetaV1Schema.safeParse(meta[key]).success) {
            throw new Error('Pending Composer admission cannot replace existing SessionMedia metadata');
        }
    }
    if (prepared.stagedMediaHandles.length > 0 && !prepared.sessionMediaMetadata) {
        throw new Error('Pending Composer media admission requires canonical SessionMedia metadata');
    }
    let sessionMediaMetadata: PreparedPendingComposerAdmission['sessionMediaMetadata'];
    if (prepared.sessionMediaMetadata) {
        const envelope = SessionMediaMessageMetaV1Schema.parse(prepared.sessionMediaMetadata.envelope);
        let key = prepared.sessionMediaMetadata.key;
        if (key === 'happier' && Object.prototype.hasOwnProperty.call(meta, 'happier')) key = 'happierMedia';
        if (Object.prototype.hasOwnProperty.call(meta, key)) {
            throw new Error('Pending Composer SessionMedia metadata slot is occupied');
        }
        sessionMediaMetadata = { key, envelope };
        meta[key] = envelope;
    }
    const admitted = readAdmittedHappierStructuredInputV1FromMeta(meta);
    const structuredInput = admitted.status === 'admitted'
        ? admitted.structuredInput
        : admitted.status === 'absent'
            ? HappierStructuredInputV1Schema.parse({ v: 1 })
            : (() => { throw new Error('Pending Composer admission is not canonical'); })();
    const accepted = SessionPendingMessageComposerAdmissionAcceptedRequestV1Schema.parse({
        sessionId, localId, structuredInput,
        stagedMediaHandles: prepared.stagedMediaHandles,
        ...(prepared.stagedMediaReleaseIntents ? { stagedMediaReleaseIntents: prepared.stagedMediaReleaseIntents } : {}),
        ...(sessionMediaMetadata ? { sessionMediaMetadata } : {}),
    });
    return { rawRecord: { ...rawRecord, meta }, accepted };
}

type PendingRow = {
    failure?: DiscardedPendingMessage['pendingFailure'];
    hostFollowInput?: PendingMessage['pendingHostFollowInput'];
    recovery?: PendingMessage['pendingRecovery'];
    sentWithLimitedAccess?: true;
    autonomousExchangeRoot?: PendingMessage['pendingAutonomousExchangeRoot'];
    activationHoldReason?: PendingActivationHoldReasonV1;
    recipient?: PendingMessage['recipient'];
    localId: string;
    messageRole: 'user' | 'non_user' | null;
    content: SessionStoredMessageContent | null;
    status: PendingStatus;
    statusRaw: string;
    position: number;
    createdAt: number;
    updatedAt: number;
    discardedAt: number | null;
    discardedReason: string | null;
    deliveryBlockedReason: string | null;
    deliveryStatus: PendingDeliveryStatusV1;
    authorAccountId: string | null;
    accountActor?: import("@happier-dev/session-core/messages").TranscriptAccountActor | null;
    requestedAction: PendingRequestedActionV1 | null;
    requestedActionMalformed?: true;
};

type PendingDecryptFailure = Readonly<{
    kind: 'decrypt_failed';
}>;

type PendingQueueSessionEncryption = Readonly<{
    encryptRawRecord: (record: RawRecord) => Promise<string>;
    decryptRaw?: (encrypted: string) => Promise<unknown>;
    deriveInputEqualityTagV1?: PendingMutationEqualityTagOwner['deriveInputEqualityTagV1'];
}>;

/**
 * The separate capability an E2EE mutation needs: the Session's own keyed
 * equality tag, from `SessionEncryption`.
 */
type PendingMutationEqualityTagOwner = Readonly<{
    deriveInputEqualityTagV1: (canonicalIntent: string) => string;
}>;

/** An edit re-seals the whole record and re-derives its mutation tag, so it needs the full reader. */
type PendingQueueUpdateEncryption = Readonly<{
    getSessionEncryption: (
        sessionId: string,
    ) => SessionEncryption | null | undefined | Promise<SessionEncryption | null | undefined>;
}>;

export type PendingQueueEncryption = Readonly<{
    getSessionEncryption: (
        sessionId: string,
    ) => PendingQueueSessionEncryption | null | undefined | Promise<PendingQueueSessionEncryption | null | undefined>;
}>;

export async function setPendingMessageSendState(
    sessionId: string,
    localId: string,
    sendState: 'unconfirmed' | 'failed' | undefined,
    outboxScope: ServerAccountScope,
): Promise<void> {
    if (sendState !== undefined) {
        try {
            if (!await findPendingOutboxMessage(sessionId, localId, outboxScope)) return;
        } catch {
            // A failed status read must not replace the send error or prevent its UI cleanup.
            return;
        }
    }
    const identity = { sessionId, localId, outboxScope } satisfies PendingOutboxProjectionIdentity;
    const existing = storage.getState().sessionPending[sessionId]?.messages?.find((message) =>
        isPendingOutboxProjectionForIdentity(message, identity)
    );
    if (!existing || (existing.deliveryStatus === 'accepted' && sendState !== undefined)) return;
    if (existing.sendState === sendState) return;
    storage.getState().upsertPendingMessage(sessionId, { ...existing, sendState });
}

function findPendingOutboxProjection(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): PendingMessage | null {
    const identity = { sessionId, localId, outboxScope } satisfies PendingOutboxProjectionIdentity;
    return storage.getState().sessionPending[sessionId]?.messages?.find((message) =>
        isPendingOutboxProjectionForIdentity(message, identity)
        && !isPendingOutboxQuarantineDiagnostic(message)
    ) ?? null;
}

function isComposerPendingProjection(message: PendingMessage): boolean {
    return message.source === 'local_outbound' && !message.pendingOutboxScope && !message.pendingLaunch;
}

function findComposerPendingProjection(
    sessionId: string,
    localId: string,
    recipient: PendingMessage['recipient'],
    outboxScope: ServerAccountScope,
): PendingMessage | undefined {
    return storage.getState().sessionPending[sessionId]?.messages.find((message) =>
        isComposerPendingProjection(message)
        && (message.localId ?? message.id) === localId
        && isPendingMessageForRecipient(message, recipient)
        && (!message.accountActor || areServerAccountScopesEqual(message.accountActor, outboxScope)));
}

function findCanonicalPendingProjection(
    sessionId: string,
    pendingId: string,
    outboxScope: ServerAccountScope,
    targetExecutionRunId?: string,
): PendingMessage | null {
    const bucket = storage.getState().sessionPending[sessionId];
    const candidates = [...(bucket?.messages ?? []), ...(bucket?.discarded ?? [])].filter((message) =>
        (message.id === pendingId || message.localId === pendingId)
        && (
            message.pendingOutboxScope === undefined
            || isPendingOutboxProjectionInScope(message, outboxScope)
        )
        && !isPendingOutboxQuarantineDiagnostic(message)
    );
    const recipientCandidates = targetExecutionRunId === undefined ? candidates
        : candidates.filter((message) => message.recipient?.runId === targetExecutionRunId);
    const scopedCandidates = recipientCandidates.length > 0 ? recipientCandidates : candidates;
    const localIdCandidates = scopedCandidates.filter((message) => message.localId === pendingId);
    const exactScopedLocalIdCandidates = localIdCandidates.filter((message) =>
        isPendingOutboxProjectionInScope(message, outboxScope));
    return exactScopedLocalIdCandidates.find((message) =>
        message.source === 'server_pending'
    )
        ?? exactScopedLocalIdCandidates[0]
        ?? localIdCandidates.find((message) => message.source === 'server_pending')
        ?? localIdCandidates[0]
        ?? scopedCandidates.find((message) => message.source === 'server_pending' && message.id === pendingId)
        ?? scopedCandidates.find((message) => message.source === 'server_pending')
        ?? scopedCandidates.find((message) => message.id === pendingId)
        ?? scopedCandidates[0]
        ?? null;
}

function findPendingProjectionByCanonicalLocalId(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): PendingMessage | null {
    const candidates = (storage.getState().sessionPending[sessionId]?.messages ?? []).filter((message) =>
        (message.localId ?? message.id) === localId
        && (
            message.pendingOutboxScope === undefined
            || isPendingOutboxProjectionInScope(message, outboxScope)
        )
        && !isPendingOutboxQuarantineDiagnostic(message)
    );
    return candidates.find((message) => message.source === 'server_pending')
        ?? candidates[0]
        ?? null;
}

function removePendingOutboxProjectionIfOwned(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): void {
    const existing = findPendingOutboxProjection(sessionId, localId, outboxScope);
    if (existing) storage.getState().removePendingMessage(sessionId, existing.id);
}

function removeLocalPendingOutboxProjectionsIfOwned(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): void {
    const identity = { sessionId, localId, outboxScope } satisfies PendingOutboxProjectionIdentity;
    const localProjections = (storage.getState().sessionPending[sessionId]?.messages ?? []).filter((message) =>
        message.source !== 'server_pending'
        && !isPendingOutboxQuarantineDiagnostic(message)
        && isPendingOutboxProjectionForIdentity(message, identity));
    for (const projection of localProjections) {
        storage.getState().removePendingMessage(sessionId, projection.id);
    }
}

function markPendingOutboxProjectionAcceptedIfOwned(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
    rawRecord: RawRecord,
    pendingDeliveryStatus?: PendingDeliveryStatus,
): boolean {
    const existing = findPendingOutboxProjection(sessionId, localId, outboxScope);
    if (!existing) return false;
    storage.getState().upsertPendingMessage(sessionId, {
        ...existing,
        updatedAt: nowServerMs(),
        deliveryStatus: 'accepted',
        pendingDeliveryStatus,
        sendState: undefined,
        pendingOutboxOperation: undefined,
        rawRecord,
    });
    return true;
}

function markPendingOutboxProjectionExternalHandoffIfOwned(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): boolean {
    const existing = findPendingOutboxProjection(sessionId, localId, outboxScope);
    if (!existing) return false;
    storage.getState().upsertPendingMessage(sessionId, {
        ...existing,
        updatedAt: nowServerMs(),
        source: 'server_pending',
        deliveryStatus: 'accepted',
        pendingDeliveryStatus: 'external_handoff',
        sendState: undefined,
        pendingOutboxOperation: undefined,
    });
    return true;
}

function applyPendingAcknowledgementActor(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
    payload: unknown,
): void {
    if (!isPlainObject(payload) || !isPlainObject(payload.pending)) return;
    const existing = findPendingOutboxProjection(sessionId, localId, outboxScope);
    if (!existing) return;
    const updated = { ...existing };
    if (applyTranscriptAccountActorMetadata(updated,
        readTranscriptAccountActorMetadata(payload.pending.accountActor, outboxScope.serverId))) {
        storage.getState().upsertPendingMessage(sessionId, updated);
    }
}

function buildPendingOutboxProjection(
    row: PersistedPendingOutboxMessage,
    outboxScope: ServerAccountScope,
    occupiedProjectionIds: ReadonlySet<string> = new Set(),
    preferredProjectionId?: string,
): PendingMessage {
    const requestedAction = readPendingEnqueueRequestedAction(row.request.body);
    const frozenRawRecord = readPendingEnqueuePlainUserRecord(row);
    const parsedRawRecord = OutgoingUserTextRecordSchema.safeParse(row.rawRecord);
    const projectionRawRecord: RawRecord = frozenRawRecord
        ?? (parsedRawRecord.success && parsedRawRecord.data.role === 'user'
            ? parsedRawRecord.data
            : { role: 'user', content: { type: 'text', text: row.text }, meta: {} });
    const projectionText = frozenRawRecord?.content.type === 'text'
        ? frozenRawRecord.content.text
        : row.text;
    if (isPendingOutboxMessageQuarantined(row)) {
        const baseProjectionId = `pending-outbox-quarantine:${pendingOutboxProjectionIdentityKey({
            sessionId: row.sessionId,
            localId: row.localId,
            outboxScope,
        })}`;
        const projectionId = allocatePendingProjectionId({
            preferredProjectionId,
            primaryProjectionId: baseProjectionId,
            fallbackProjectionId: baseProjectionId,
            occupiedProjectionIds,
        });
        return {
            id: projectionId,
            localId: row.localId,
            ...(row.request.recipient ? { recipient: row.request.recipient } : {}),
            createdAt: row.createdAt,
            updatedAt: row.createdAt,
            source: 'local_outbound',
            messageRole: 'user',
            accountActor: buildLocalOutboundAccountActor(outboxScope),
            deliveryStatus: 'accepted',
            pendingOutboxScope: outboxScope,
            pendingDeliveryStatus: 'blocked',
            pendingDeliveryBlockedReason: 'unknown',
            pendingDeliveryBlockedReasonRaw: row.quarantineReason,
            text: projectionText,
            displayText: row.displayText,
            rawRecord: projectionRawRecord,
        };
    }
    const baseProjectionId = `pending-outbox:${pendingOutboxProjectionIdentityKey({
        sessionId: row.sessionId,
        localId: row.localId,
        outboxScope,
    })}`;
    const projectionId = allocatePendingProjectionId({
        preferredProjectionId,
        primaryProjectionId: row.localId,
        fallbackProjectionId: baseProjectionId,
        occupiedProjectionIds,
    });
    return {
        id: projectionId,
        localId: row.localId,
        ...(row.request.recipient ? { recipient: row.request.recipient } : {}),
        createdAt: row.createdAt,
        updatedAt: row.createdAt,
        source: 'local_outbound',
        messageRole: 'user',
        accountActor: buildLocalOutboundAccountActor(outboxScope),
        deliveryStatus: 'queued',
        pendingOutboxScope: outboxScope,
        pendingOutboxOperation: row.operation === 'cancel' ? 'cancel' : 'enqueue',
        sendState: 'unconfirmed',
        text: projectionText,
        displayText: row.displayText,
        rawRecord: projectionRawRecord,
        ...(requestedAction
            ? { pendingRequestedAction: requestedAction }
            : { pendingRequestedActionMalformed: true }),
    };
}

function allocatePendingProjectionId(params: Readonly<{
    preferredProjectionId?: string;
    primaryProjectionId: string;
    fallbackProjectionId: string;
    occupiedProjectionIds: ReadonlySet<string>;
}>): string {
    const preferredCandidates = [params.preferredProjectionId, params.primaryProjectionId]
        .filter((candidate): candidate is string => typeof candidate === 'string' && candidate.length > 0);
    for (const candidate of preferredCandidates) {
        if (!params.occupiedProjectionIds.has(candidate)) return candidate;
    }
    let projectionId = params.fallbackProjectionId;
    let collisionIndex = 1;
    while (params.occupiedProjectionIds.has(projectionId)) {
        projectionId = `${params.fallbackProjectionId}:collision:${collisionIndex}`;
        collisionIndex += 1;
    }
    return projectionId;
}

function isPendingOutboxQuarantineDiagnosticForRow(
    message: PendingMessage,
    row: PersistedPendingOutboxMessage,
    outboxScope: ServerAccountScope,
): boolean {
    return isPendingOutboxProjectionForIdentity(message, {
        sessionId: row.sessionId,
        localId: row.localId,
        outboxScope,
    })
        && isPendingOutboxQuarantineDiagnostic(message)
        && message.pendingDeliveryBlockedReasonRaw === row.quarantineReason;
}

function upsertPendingOutboxQuarantineDiagnostic(
    row: PersistedPendingOutboxMessage,
    outboxScope: ServerAccountScope,
): PendingMessage {
    const existing = storage.getState().sessionPending[row.sessionId]?.messages ?? [];
    const existingDiagnostics = existing.filter((message) =>
        isPendingOutboxQuarantineDiagnosticForRow(message, row, outboxScope));
    const occupiedProjectionIds = collectOccupiedPendingCollectionIds(row.sessionId);
    for (const diagnostic of existingDiagnostics) {
        if (!isPendingDiscardedIdOccupied(row.sessionId, diagnostic.id)) {
            occupiedProjectionIds.delete(diagnostic.id);
        }
    }
    const projection = buildPendingOutboxProjection(
        row,
        outboxScope,
        occupiedProjectionIds,
        existingDiagnostics[0]?.id,
    );
    for (const diagnostic of existingDiagnostics) {
        if (diagnostic.id !== projection.id) {
            storage.getState().removePendingMessage(row.sessionId, diagnostic.id);
        }
    }
    storage.getState().upsertPendingMessage(row.sessionId, projection);
    return projection;
}

function collectOccupiedPendingCollectionIds(sessionId: string): Set<string> {
    const bucket = storage.getState().sessionPending[sessionId];
    return new Set([
        ...(bucket?.messages ?? []).map((message) => message.id),
        ...(bucket?.discarded ?? []).map((message) => message.id),
    ]);
}

function isPendingDiscardedIdOccupied(sessionId: string, pendingId: string): boolean {
    return (storage.getState().sessionPending[sessionId]?.discarded ?? [])
        .some((message) => message.id === pendingId);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A person editing their own queued direct UI Send authors new bytes, so the
 * Account receipt for the replacement cannot attest the prior machine-only
 * Action cause. Retain the direct-send semantics that Home can reconstruct;
 * leave every other protected source-shaped request untouched and refused.
 */
function reauthorPendingEditDirectUiInput(
    rawRecord: RawRecord,
    params: Readonly<{ sessionId: string; localId: string; outboxScope: ServerAccountScope }>,
): RawRecord {
    const request = readSessionInputRequest(rawRecord.meta);
    const actionCause = request?.actionRequestAttributionV1;
    if (!actionCause) return rawRecord;

    const serverIdentityId = resolvePortableServerIdentityForRoutingId(params.outboxScope.serverId);
    if (
        request.v !== 1
        || request.producer !== 'happierApp'
        || request.caller?.kind !== 'host'
        || !serverIdentityId
        || actionCause.requestRef !== params.localId
        || actionCause.requester?.serverId !== serverIdentityId
        || actionCause.requester.accountId !== params.outboxScope.accountId
        || actionCause.persona.serverId !== serverIdentityId
        || actionCause.persona.sessionId !== params.sessionId
        || actionCause.origin !== null
    ) {
        throw new HappyError('Pending input assertion cannot be reauthored', false, {
            code: 'session_input_untrusted_assertion',
        });
    }

    const { actionRequestAttributionV1: _actionCause, ...withoutActionCause } = request;
    if (requiresAuthenticatedMachineAdmissionForSessionInput(withoutActionCause)) {
        throw new HappyError('Pending input assertion cannot be reauthored', false, {
            code: 'session_input_untrusted_assertion',
        });
    }

    const admission = buildTrustedHostSessionInputAdmissionV1('ui');
    const reauthoredRequest = {
        ...admission.request,
        permission: request.permission,
        ...(request.replyIntent ? { replyIntent: request.replyIntent } : {}),
    };
    if (requiresAuthenticatedMachineAdmissionForSessionInput(reauthoredRequest)) {
        throw new HappyError('Pending input assertion cannot be reauthored', false, {
            code: 'session_input_untrusted_assertion',
        });
    }

    return {
        ...rawRecord,
        meta: {
            ...withSessionInputRequest(isPlainObject(rawRecord.meta) ? rawRecord.meta : null, reauthoredRequest),
            [SESSION_MESSAGE_PROVENANCE_META_KEY]: admission.provenance,
        },
    };
}

/**
 * Pending edits hand their complete current Composer structured input to this
 * raw-record owner. `undefined` preserves an ordinary text-only edit; an
 * empty envelope removes the editable Composer fields. Existing non-Composer
 * structured fields remain untouched because the pending editor never claims
 * their authority.
 */
function replacePendingEditStructuredInput(
    rawRecord: RawRecord,
    structuredInput: RawIngressStructuredInputV1 | HappierStructuredInputV1 | undefined,
    text: string,
): RawRecord {
    if (structuredInput === undefined) return rawRecord;

    const existingMeta = isPlainObject(rawRecord.meta) ? rawRecord.meta : {};
    const hasExistingStructuredInput = Object.prototype.hasOwnProperty.call(
        existingMeta,
        HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1,
    );
    const existingStructuredInput = existingMeta[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1];

    if (hasExistingStructuredInput && !isPlainObject(existingStructuredInput)) {
        throw new Error('Pending structured input is invalid');
    }
    // A queued row may still be raw ingress, while an edited row now carries the
    // exact daemon-admitted envelope. Read both at this canonical Pending writer;
    // never reinterpret an invalid shape as text-only.
    const parsedExisting = hasExistingStructuredInput
        ? (() => {
            const admitted = HappierStructuredInputV1StoredSchema.safeParse(existingStructuredInput);
            return admitted.success ? admitted : RawIngressStructuredInputV1StoredSchema.safeParse(existingStructuredInput);
        })()
        : null;
    if (parsedExisting && !parsedExisting.success) throw new Error('Pending structured input is invalid');

    const nextStructuredInput: Record<string, unknown> & { v: 1 } = parsedExisting?.success
        ? { ...parsedExisting.data }
        : { v: 1 };
    const { [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: _existing, ...nextMeta } = existingMeta;
    if (parsedExisting?.success && (parsedExisting.data.mentions?.length ?? 0) > 0) {
        // Replacing canonical references must not reactivate their shadowed legacy mirrors.
        delete nextStructuredInput.skillMentions;
        delete nextStructuredInput.vendorPluginMentions;
        delete nextMeta[HAPPIER_SKILL_MENTIONS_METADATA_KEY];
        delete nextMeta[HAPPIER_VENDOR_PLUGIN_MENTIONS_METADATA_KEY];
    }
    delete nextStructuredInput.mentions;
    delete nextStructuredInput.composerAttachments;

    const admittedReplacement = HappierStructuredInputV1Schema.safeParse(structuredInput);
    const parsedReplacement = admittedReplacement.success
        ? admittedReplacement
        : RawIngressStructuredInputV1Schema.safeParse(structuredInput);
    if (!parsedReplacement.success) throw new Error('Pending structured input is invalid');
    const admittedMentions = admitMentionRefsV1ForText(text, parsedReplacement.data.mentions ?? []);
    if (admittedMentions.length) {
        nextStructuredInput.mentions = admittedMentions;
    }
    if (parsedReplacement.data.composerAttachments?.length) {
        nextStructuredInput.composerAttachments = parsedReplacement.data.composerAttachments;
    }

    if (Object.keys(nextStructuredInput).some((key) => key !== 'v')) {
        return {
            ...rawRecord,
            meta: {
                ...nextMeta,
                [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: nextStructuredInput,
            },
        };
    }

    return {
        ...rawRecord,
        meta: nextMeta,
    };
}

function createPendingServerUpgradeRequiredError(): Error & { code: 'server-upgrade-required' } {
    return Object.assign(
        new Error('This Pending action requires a newer server'),
        { code: 'server-upgrade-required' as const },
    );
}

export function serializePendingEnqueueBodyForServerWire(
    canonicalBody: string,
    mode: PendingInputServerWireMode,
    source: 'input' | 'stored' = 'input',
): string | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(canonicalBody) as unknown;
    } catch {
        return null;
    }
    if (!isPlainObject(parsed) || readPendingLocalId(parsed.localId) === null) {
        return null;
    }
    if (parsed.nextTurnNote !== undefined && mode !== 'pending_input_v5') throw createPendingServerUpgradeRequiredError();
    if (isPlainObject(parsed.requestedAction) && parsed.requestedAction.kind === 'reset_start'
        && mode !== 'pending_input_v4' && mode !== 'pending_input_v5') throw createPendingServerUpgradeRequiredError();
    if (mode === 'indeterminate') return null;
    // Homes before V5 take only `true` here and would refuse the whole message for `false`.
    if (mode === 'pending_input_v5'
        || (mode === 'pending_input_v3' || mode === 'pending_input_v4') && parsed.resumeWhenAvailable !== false) return canonicalBody;
    if (mode === 'pending_input_v1' || mode === 'pending_input_v3' || mode === 'pending_input_v4') {
        if (!('resumeWhenAvailable' in parsed)) return canonicalBody;
        const earlierBody = { ...parsed };
        delete earlierBody.resumeWhenAvailable;
        return JSON.stringify(earlierBody);
    }
    const requestedActionResult = parsed.requestedAction === undefined
        ? { success: true as const, data: DEFAULT_PENDING_REQUESTED_ACTION_V1 }
        : (source === 'stored' ? PendingRequestedActionV1StoredSchema : PendingRequestedActionV1Schema).safeParse(parsed.requestedAction);
    if (!requestedActionResult.success) {
        return null;
    }
    if (requestedActionResult.data.kind !== 'enqueue' || parsed.deliveryMode !== undefined) {
        throw createPendingServerUpgradeRequiredError();
    }
    const content = SessionStoredMessageContentSchema.safeParse(parsed.content);
    const ciphertext = typeof parsed.ciphertext === 'string' && parsed.ciphertext.length > 0
        ? parsed.ciphertext
        : null;
    if (content.success === Boolean(ciphertext)) return null;
    return JSON.stringify({
        localId: parsed.localId,
        ...(content.success ? { content: content.data } : { ciphertext }),
    });
}

function createPendingTargetUpdateRequiredError(): Error & { code: string } {
    return Object.assign(new Error('Session input target requires updated server and Machine support'), {
        code: 'session_input_target_update_required',
    });
}

function createPendingTargetConflictError(): Error & { code: string } {
    return Object.assign(new Error('Session input target conflicts with the existing input'), {
        code: 'session_input_idempotency_conflict',
    });
}

async function readPendingAdmissionRejectionError(response: Response) {
    const body = await response.clone().json().catch(() => null) as unknown;
    if (!isPlainObject(body)) return null;
    const code = SessionInputAdmissionRejectionCodeV1Schema.safeParse(body.code);
    if (!code.success) return null;
    const cause = ActionFailureCauseV1Schema.safeParse(body.failureCause);
    return createActionExecuteFailureError({ ok: false, errorCode: code.data, error: code.data,
        ...(cause.success ? { failureCause: cause.data } : {}),
        ...(typeof body.requestId === 'string' && body.requestId ? { requestId: body.requestId } : {}),
    });
}

async function throwPendingEnqueueResponseError(
    response: Response,
    recipient: PendingMessage['recipient'],
): Promise<never> {
    const rejection = await readPendingAdmissionRejectionError(response);
    if (rejection) throw rejection;
    if (recipient && (response.status === 404 || response.status === 405 || response.status === 501)) {
        throw createPendingTargetUpdateRequiredError();
    }
    await assertPendingResponseOk(response, 'Failed to enqueue pending message');
    throw new Error(`Failed to enqueue pending message (${response.status})`);
}

function serializePersistedPendingEnqueueForServerWire(
    request: PersistedPendingOutboxMessage['request'],
    mode: PendingInputServerWireMode,
): string | null {
    if (!request.recipient) return serializePendingEnqueueBodyForServerWire(request.body, mode, 'stored');
    if (mode !== 'pending_input_v3' && mode !== 'pending_input_v4' && mode !== 'pending_input_v5') throw createPendingTargetUpdateRequiredError();
    return request.body;
}

function assertPendingTargetAcknowledgement(payload: unknown, recipient: PendingMessage['recipient']): void {
    if (!recipient) return;
    const pending = isPlainObject(payload) && isPlainObject(payload.pending) ? payload.pending : null;
    const parsed = ParticipantExecutionRunRecipientRoutingIdentityV1Schema.safeParse(
        isPlainObject(payload) ? payload.recipient ?? pending?.recipient : undefined,
    );
    if (!parsed.success || !isPendingMessageForRecipient({ recipient: parsed.data }, recipient)) {
        throw new Error('Pending acknowledgement does not identify the admitted Run');
    }
    if (pending?.recipient !== undefined) {
        const pendingRecipient = ParticipantExecutionRunRecipientRoutingIdentityV1Schema.safeParse(pending.recipient);
        if (!pendingRecipient.success || !isPendingMessageForRecipient({ recipient: pendingRecipient.data }, recipient)) {
            throw new Error('Pending acknowledgement contains a conflicting Run');
        }
    }
}

function isReleasedServerV021Integer(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isReleasedServerV021NullableInteger(value: unknown): value is number | null {
    return value === null || isReleasedServerV021Integer(value);
}

function assertCurrentServerPendingEnqueueResponse(params: Readonly<{
    payload: unknown;
    localId: string;
    requestedAction: PendingRequestedActionV1;
}>): boolean | undefined {
    const payload = isPlainObject(params.payload) ? params.payload : null;
    const acknowledgedAction = payload
        ? PendingRequestedActionV1Schema.safeParse(payload.requestedAction)
        : null;
    if (!payload || !acknowledgedAction?.success || acknowledgedAction.data.kind !== params.requestedAction.kind) {
        throw new Error('Server did not acknowledge the persisted Pending requested action');
    }
    if (params.requestedAction.kind === 'reset_start'
        && (stableJsonStringify(acknowledgedAction.data) !== stableJsonStringify(params.requestedAction)
            || typeof payload.didWrite !== 'boolean')) {
        throw new Error('Server did not acknowledge the exact persisted reset action');
    }
    if (payload.didWrite !== undefined && typeof payload.didWrite !== 'boolean') {
        throw new Error('Server returned an invalid Pending write receipt');
    }
    if (payload.terminal !== true) {
        const pending = isPlainObject(payload.pending) ? payload.pending : null;
        if (!pending || readPendingLocalId(pending.localId) !== params.localId) {
            throw new Error('Server did not prove the exact persisted Pending row');
        }
        return typeof payload.didWrite === 'boolean' ? payload.didWrite : undefined;
    }

    const message = isPlainObject(payload.message) ? payload.message : null;
    if (
        !message
        || typeof message.id !== 'string'
        || message.id.trim().length === 0
        || !isReleasedServerV021Integer(message.seq)
        || readPendingLocalId(message.localId) !== params.localId
    ) {
        throw new Error('Server did not prove the exact committed Pending message');
    }
    return typeof payload.didWrite === 'boolean' ? payload.didWrite : undefined;
}

function hasExactKeys(value: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
    const actualKeys = Object.keys(value).sort();
    const sortedExpectedKeys = [...expectedKeys].sort();
    return actualKeys.length === sortedExpectedKeys.length
        && actualKeys.every((key, index) => key === sortedExpectedKeys[index]);
}

export function isReleasedServerV021PendingEnqueueResponse(
    payload: unknown,
    expectedLocalId: string,
): boolean {
    if (!isPlainObject(payload)
        || !hasExactKeys(payload, ['didWrite', 'pending', 'pendingCount', 'pendingVersion'])
        || typeof payload.didWrite !== 'boolean'
        || !isReleasedServerV021Integer(payload.pendingCount)
        || !isReleasedServerV021Integer(payload.pendingVersion)
        || !isPlainObject(payload.pending)) {
        return false;
    }
    const pending = payload.pending;
    return hasExactKeys(pending, [
        'localId',
        'content',
        'status',
        'position',
        'createdAt',
        'updatedAt',
        'discardedAt',
        'discardedReason',
        'authorAccountId',
    ])
        && pending.localId === expectedLocalId
        && SessionStoredMessageContentSchema.safeParse(pending.content).success
        && (pending.status === 'queued' || pending.status === 'discarded')
        && isReleasedServerV021Integer(pending.position)
        && isReleasedServerV021Integer(pending.createdAt)
        && isReleasedServerV021Integer(pending.updatedAt)
        && isReleasedServerV021NullableInteger(pending.discardedAt)
        && (pending.discardedReason === null || typeof pending.discardedReason === 'string')
        && typeof pending.authorAccountId === 'string'
        && pending.authorAccountId.trim().length > 0;
}

function readPendingEnqueueDeliveryMode(body: string): 'external_handoff' | undefined {
    try {
        const parsed = JSON.parse(body) as unknown;
        return isPlainObject(parsed) && parsed.deliveryMode === 'external_handoff'
            ? 'external_handoff'
            : undefined;
    } catch {
        return undefined;
    }
}

function readPendingEnqueuePlainUserRecord(row: PersistedPendingOutboxMessage): RawRecord | null {
    try {
        const parsed = JSON.parse(row.request.body) as unknown;
        if (!isPlainObject(parsed) || parsed.localId !== row.localId || !isPlainObject(parsed.content)) return null;
        if (parsed.content.t !== 'plain' || !('v' in parsed.content)) return null;
        const record = OutgoingUserTextRecordSchema.safeParse(parsed.content.v);
        return record.success
            && record.data.role === 'user'
            && record.data.content.type === 'text'
            ? record.data
            : null;
    } catch {
        return null;
    }
}

function readPendingEnqueueRequestedAction(body: string): PendingRequestedActionV1 | null {
    try {
        const parsed = JSON.parse(body) as unknown;
        if (!isPlainObject(parsed) || parsed.requestedAction === undefined || parsed.requestedAction === null) {
            return DEFAULT_PENDING_REQUESTED_ACTION_V1;
        }
        const action = PendingRequestedActionV1StoredSchema.safeParse(parsed.requestedAction);
        return action.success ? action.data : null;
    } catch {
        return null;
    }
}

function parsePendingRows(raw: unknown, serverId: string): { rows: PendingRow[]; complete: boolean } | null {
    if (!isPlainObject(raw)) return null;
    const pending = raw.pending;
    if (!Array.isArray(pending)) return null;

    const out: PendingRow[] = [];
    for (const item of pending) {
        if (!isPlainObject(item)) continue;
        const recipient = item.recipient === undefined ? undefined
            : ParticipantExecutionRunRecipientRoutingIdentityV1Schema.safeParse(item.recipient);
        if (recipient && !recipient.success) return null;
        const localId = readPendingLocalId(item.localId);
        const messageRole = item.messageRole;
        const content = item.content;
        const status = item.status;
        const deliveryState = item.deliveryState;
        const position = item.position;
        const createdAt = item.createdAt;
        const updatedAt = item.updatedAt;
        const discardedAt = item.discardedAt;
        const discardedReason = item.discardedReason;
        const deliveryBlockedReason = item.deliveryBlockedReason;
        const typedDeliveryStatus = parsePendingDeliveryStatusV1(item.deliveryStatus);
        const authorAccountId = item.authorAccountId;
        const requestedActionResult = item.requestedAction === undefined || item.requestedAction === null
            ? { success: true as const, data: DEFAULT_PENDING_REQUESTED_ACTION_V1 }
            : PendingRequestedActionV1Schema.safeParse(item.requestedAction);
        const requestedActionMalformed = item.requestedActionMalformed === true || !requestedActionResult.success;

        if (localId === null) continue;
        const contentParsed = SessionStoredMessageContentSchema.safeParse(content);
        const statusRaw = typeof status === 'string' && status.length > 0 ? status : 'unknown';
        const legacyStatus: PendingStatus =
            statusRaw === 'queued' || statusRaw === 'delivering' || statusRaw === 'blocked' || statusRaw === 'discarded'
                ? statusRaw
                : 'unknown';
        const deliveryStateRaw = typeof deliveryState === 'string' && deliveryState.length > 0
            ? deliveryState
            : null;
        const deliveryStateMalformed = deliveryStateRaw !== null
            && deliveryStateRaw !== 'delivering'
            && deliveryStateRaw !== 'external_handoff'
            && deliveryStateRaw !== 'blocked';
        const legacyDeliveryStatus = normalizePendingDeliveryStatusV1({
            status: statusRaw,
            deliveryState: deliveryStateRaw,
            deliveryBlockedReason,
            discardedReason,
        });
        const effectiveDeliveryStatus = requestedActionMalformed && legacyStatus !== 'discarded'
            ? { status: 'blocked' as const, reason: 'unsupported_action' as const }
            : typedDeliveryStatus ?? (
                deliveryStateMalformed && legacyStatus !== 'discarded'
                    ? {
                        status: 'blocked' as const,
                        reason: normalizePendingDeliveryBlockedReason(deliveryBlockedReason) ?? 'unknown',
                    }
                    : legacyDeliveryStatus
            );
        const parsedStatus: PendingStatus =
            effectiveDeliveryStatus.status === 'discarded'
                ? 'discarded'
                : effectiveDeliveryStatus.status === 'blocked'
                    ? 'blocked'
                    : effectiveDeliveryStatus.status === 'delivering'
                        ? 'delivering'
                        : effectiveDeliveryStatus.status === 'external_handoff'
                            ? 'external_handoff'
                        : legacyStatus === 'unknown'
                            ? 'unknown'
                            : 'queued';
        if (typeof position !== 'number' || !Number.isFinite(position)) continue;
        if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) continue;
        if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) continue;

        const activationHoldReason = PendingActivationHoldReasonV1Schema.safeParse(item.activationHoldReason);
        const autonomousExchangeRoot = AutonomousExchangeRootV1Schema.safeParse(item.autonomousExchangeRoot);
        const recovery = PendingDeliveryRecoveryV1Schema.safeParse(item.recovery);
        const failure = PendingDeliveryFailureV1Schema.safeParse(item.failure);
        const hostFollowInput = SessionFollowReceiptDeliveryV1Schema.safeParse(item.hostFollowInput);
        out.push({
            ...(hostFollowInput.success ? { hostFollowInput: hostFollowInput.data } : {}),
            ...(recovery.success ? { recovery: recovery.data } : {}),
            ...(item.sentWithLimitedAccess === true ? { sentWithLimitedAccess: true as const } : {}),
            ...(failure.success ? { failure: failure.data } : {}),
            ...(effectiveDeliveryStatus.status === 'blocked' && effectiveDeliveryStatus.reason === 'autonomous_check_in'
                && autonomousExchangeRoot.success ? { autonomousExchangeRoot: autonomousExchangeRoot.data } : {}),
            ...(activationHoldReason.success ? { activationHoldReason: activationHoldReason.data } : {}),
            ...(recipient?.success ? { recipient: recipient.data } : {}),
            localId,
            messageRole: messageRole === 'user' ? 'user' : messageRole == null ? null : 'non_user',
            content: contentParsed.success ? contentParsed.data : null,
            status: parsedStatus,
            statusRaw: legacyStatus !== 'discarded' && deliveryStateRaw ? deliveryStateRaw : statusRaw,
            position,
            createdAt,
            updatedAt,
            discardedAt: typeof discardedAt === 'number' && Number.isFinite(discardedAt) ? discardedAt : null,
            discardedReason: typeof discardedReason === 'string' && discardedReason.length > 0 ? discardedReason : null,
            deliveryBlockedReason: requestedActionMalformed && legacyStatus !== 'discarded'
                ? 'unsupported_action'
                : typeof deliveryBlockedReason === 'string' && deliveryBlockedReason.length > 0
                    ? deliveryBlockedReason
                    : null,
            deliveryStatus: effectiveDeliveryStatus,
            authorAccountId: typeof authorAccountId === 'string' && authorAccountId.length > 0 ? authorAccountId : null,
            ...readTranscriptAccountActorMetadata(item.accountActor, serverId),
            requestedAction: requestedActionResult.success && !requestedActionMalformed ? requestedActionResult.data : null,
            ...(requestedActionMalformed ? { requestedActionMalformed: true as const } : {}),
        });
    }
    return { rows: out, complete: out.length === pending.length };
}

function resolvePendingDeliveryStatus(row: Pick<PendingRow, 'status' | 'deliveryStatus'>): PendingDeliveryStatus {
    if (row.deliveryStatus.status === 'delivering') return 'server_delivering';
    if (row.deliveryStatus.status === 'external_handoff') return 'external_handoff';
    if (row.deliveryStatus.status === 'blocked' || row.status === 'unknown') return 'blocked';
    return 'server_queued';
}

function resolvePendingDeliveryBlockedReason(row: Pick<PendingRow, 'status' | 'deliveryStatus' | 'deliveryBlockedReason'>): {
    reason?: PendingDeliveryBlockedReason;
    rawReason?: string;
} {
    if (row.deliveryStatus.status === 'blocked') {
        const rawReason = row.deliveryBlockedReason;
        return {
            reason: row.deliveryStatus.reason,
            ...(
                row.deliveryStatus.reason === 'unknown'
                && rawReason
                && normalizePendingDeliveryBlockedReason(rawReason) === null
                    ? { rawReason }
                    : {}
            ),
        };
    }
    if (row.status !== 'blocked' && row.status !== 'unknown') return {};
    if (!row.deliveryBlockedReason) return { reason: 'unknown' };
    const reason = normalizePendingDeliveryBlockedReason(row.deliveryBlockedReason);
    return reason ? { reason } : { reason: 'unknown', rawReason: row.deliveryBlockedReason };
}

function withPendingDeliveryState<T extends PendingMessage>(row: PendingRow, message: T): T {
    const pendingDeliveryStatus = resolvePendingDeliveryStatus(row);
    const { reason: pendingDeliveryBlockedReason, rawReason: pendingDeliveryBlockedReasonRaw } = resolvePendingDeliveryBlockedReason(row);
    const pendingDeliveryStatusRaw = row.statusRaw !== 'queued'
        && row.statusRaw !== 'delivering'
        && row.statusRaw !== 'external_handoff'
        && row.statusRaw !== 'blocked'
        && row.statusRaw !== 'discarded'
            ? row.statusRaw
            : null;
    return {
        ...message,
        // An absent/malformed newer projection withdraws old identity, even when content is reused.
        pendingHostFollowInput: row.hostFollowInput,
        ...(row.recipient ? { recipient: row.recipient } : {}),
        ...(row.activationHoldReason ? { pendingActivationHoldReason: row.activationHoldReason } : {}),
        ...(row.autonomousExchangeRoot ? { pendingAutonomousExchangeRoot: row.autonomousExchangeRoot } : {}),
        messageRole: row.messageRole,
        pendingDeliveryStatus,
        pendingRecovery: row.recovery,
        pendingSentWithLimitedAccess: row.sentWithLimitedAccess,
        pendingDeliveryRuntimeIssue: row.deliveryStatus.status === 'blocked' ? row.deliveryStatus.runtimeIssueV1 : undefined,
        ...(row.deliveryStatus.status === 'delivering' && row.deliveryStatus.detail
            ? { pendingDeliveryDetail: row.deliveryStatus.detail }
            : {}),
        ...(pendingDeliveryBlockedReason ? { pendingDeliveryBlockedReason } : {}),
        ...(pendingDeliveryBlockedReasonRaw ? { pendingDeliveryBlockedReasonRaw } : {}),
        ...(pendingDeliveryStatusRaw ? { pendingDeliveryStatusRaw } : {}),
        ...(row.requestedAction
            ? { pendingRequestedAction: row.requestedAction }
            : { pendingRequestedActionMalformed: true }),
    };
}

function coerceDiscardReason(value: string | null): DiscardedPendingMessage['discardedReason'] {
    if (value === 'switch_to_local' || value === 'resume_failed' || isPreDispatchInputRejectionCodeV1(value)) return value;
    if (value === 'dismissed_uncertain' || value === 'resent_as_new') return value;
    return 'manual';
}

function coercePendingUserTextRecord(decrypted: unknown): { rawRecord: RawRecord; text: string; displayText?: string } | null {
    // Admit the cached stored reader on demand: the outgoing writer imports
    // Storage, whose initialization can itself reach this Pending module.
    const parsed = createStoredReadSchema(OutgoingUserTextRecordSchema).safeParse(decrypted);
    if (!parsed.success) return null;
    const record = parsed.data;
    if (record.role !== 'user') return null;

    const text = record.content.text;
    if (typeof text !== 'string') return null;
    // Pending writes persist the finalized admission result. Read that durable
    // selection, not the draft staged-media shape, for an attachment-only turn.
    if (text.trim().length === 0) {
        const admittedInput = readAdmittedHappierStructuredInputV1FromMeta(record.meta);
        if (admittedInput.status !== 'admitted' || (admittedInput.structuredInput.composerAttachments?.length ?? 0) === 0) {
            return null;
        }
    }

    const displayTextRaw = record.meta?.displayText;
    const displayText = typeof displayTextRaw === 'string' && displayTextRaw.trim().length > 0
        ? displayTextRaw
        : readSessionInputContextDisplayTextV1(text);

    return { rawRecord: record, text, displayText };
}

const enqueueCommitTailsByScopedSession = new Map<string, Promise<void>>();
const pendingCancellationRequestedLocalIdsByScopedSession = new Map<string, Set<string>>();
const deletedPendingLocalIdsByScopedSession = new Map<string, Set<string>>();
/** Captured physical identity plus the producer's equivalent authority-check semantics.
 * Each borrower still admits its own authority and retains its transport until completion.
 */
export type PendingSnapshotReadBinding = Readonly<Pick<CapturedServerReadTransport, 'key' | 'scope'> & {
    currentness: 'session-route' | 'active-account' | `explicit-server:${string}`;
}>;

/**
 * A Direct Session stores no transcript row, and a Run's conversation doesn't match its rows to waiting
 * ones, so no committed twin ever retires an accepted message there. The Home lists every message until
 * the Agent took it, then leaves it out. So a message that was accepted before a read began, and that
 * this read does not name, was taken. An older read says nothing about it.
 */
function readAcceptedLocalIdsWithoutTranscriptTwin(sessionId: string, recipient: PendingMessage['recipient']): ReadonlySet<string> {
    const state = storage.getState();
    if (!recipient && getSessionStorageKind(state.sessions[sessionId]) !== 'direct') return new Set();
    return new Set((state.sessionPending[sessionId]?.messages ?? [])
        .filter((message) => message.deliveryStatus === 'accepted' && isPendingMessageForRecipient(message, recipient))
        .map(getLocallyOwnedOutboundLocalId)
        .filter((localId) => localId !== null));
}

type PendingSnapshotRefreshToken = {
    readonly acceptedLocalIdsWithoutTranscriptTwinAtCapture: ReadonlySet<string>;
    readonly readBinding: PendingSnapshotReadBinding | undefined;
    readonly acceptedLocalIdsAfterCapture: Set<string>;
    readonly committedTranscriptSeqAtCapture: number | null;
    readonly pendingVersionAtCapture: number | null;
    readonly skipHttpRead: boolean;
    readonly sessionEncryptionAtCapture: ReturnType<PendingQueueUpdateEncryption['getSessionEncryption']>;
    readonly transcriptAtCapture: ReturnType<typeof storage.getState>['sessionMessages'][string] | undefined;
    readonly requestAtCapture: Parameters<typeof fetchAndApplyPendingMessagesV2>[0]['request'];
    readonly isOutboxScopeCurrentAtCapture: Parameters<typeof fetchAndApplyPendingMessagesV2>[0]['isOutboxScopeCurrent'];
    readonly completion: Promise<void>;
    isInvalidated: boolean;
};
const latestPendingSnapshotRefreshByScopedSession = new Map<string, PendingSnapshotRefreshToken>();
const inFlightPendingEnqueueByProjectionIdentity = new Map<
    string,
    Readonly<{ recipient?: PendingMessage['recipient']; operation: ReturnType<typeof enqueuePendingMessageV2Owned> }>
>();

function pendingScopedSessionKey(scope: ServerAccountScope, sessionId: string): string {
    const normalizedSessionId = sessionId.trim();
    return `${serverAccountScopeKeySuffix(scope)}:${normalizedSessionId.length}:${normalizedSessionId}`;
}

function captureCommittedTranscriptSeqForSession(sessionId: string): number | null {
    const state = storage.getState();
    const sessionMessages = state.sessionMessages[sessionId];
    if (!sessionMessages) return null;
    return resolveCommittedTranscriptSeqHighWaterMark({
        isLoaded: sessionMessages.isLoaded === true,
        sessionSeq: state.sessions[sessionId]?.seq,
        messageIdsOldestFirst: sessionMessages.messageIdsOldestFirst ?? [],
        messagesById: sessionMessages.messagesById ?? {},
    });
}

function readPendingSnapshotVersion(scope: ServerAccountScope, sessionId: string): number | null {
    const state = storage.getState();
    const row = readSessionListRowForServerId(state.sessionListRowsByServerId, scope.serverId, sessionId);
    const sessionVersion = areServerAccountScopesEqual(getActiveServerAccountScope(), scope)
        ? state.sessions[sessionId]?.pendingVersion ?? null
        : null;
    // A mounted Session receives the socket revision before its list projection
    // may catch up. Both represent the same monotone Pending frontier; catching
    // up a projection must not invalidate a read of the already received revision.
    if (row?.pendingVersion === undefined) return sessionVersion;
    return sessionVersion === null ? row.pendingVersion : Math.max(row.pendingVersion, sessionVersion);
}

function collectCommittedTranscriptLocalIdsAboveSeq(sessionId: string, aboveSeq: number): ReadonlySet<string> {
    const sessionMessages = storage.getState().sessionMessages[sessionId];
    if (!sessionMessages) return new Set<string>();
    return collectCommittedTranscriptLocalIds(
        sessionMessages.messageIdsOldestFirst ?? [],
        sessionMessages.messagesById ?? {},
        { aboveSeq },
    );
}

/**
 * A pending snapshot is a READ, and a read may not overwrite state that is newer than it.
 *
 * The server settles a materialization in one transaction — it deletes the pending row and writes
 * the committed message — and publishes the committed message first
 * (`apps/server/sources/app/session/pending/acceptedPendingSettlementCoordinator.ts`). A snapshot
 * request issued BEFORE that transaction still answers with the row; if its response is applied
 * after this client has committed the twin, republishing the row takes the transcript slot back
 * from a committed message the reader has already seen. Measured on the sibling build: the send
 * flaps pending → committed → pending → committed, moving the transcript's content height three
 * times for one utterance (`.project/reviews/2026-08-06-simplify-and-native/C3-void-writer.md`).
 *
 * Each refresh owns its server read and capture point. Overlapping callers share the complete
 * refresh only while the Pending version and transcript are unchanged and it has not been invalidated.
 *
 * The discriminator is the server's own monotone per-session `seq`, NOT membership in the loaded
 * transcript. A pending row and a committed message for one localId can coexist PERMANENTLY: the
 * server writes exactly that when a provider claim goes stale after the utterance was committed
 * (`apps/server/sources/app/session/pending/providerDeliveryClaimStaleness.ts`), and the sibling
 * deployment's live database carries 7 such rows, 3 of them
 * `queued`/`blocked`/`delivery_outcome_uncertain`. Asking "is this localId in my loaded transcript
 * now but not at capture?" conflates *the twin did not exist yet* (flap — withhold) with *I had not
 * loaded the twin yet* (durable coexistence — withholding is message loss, which is strictly worse
 * than the flap). Asking "was this commit SEQUENCED above everything I could already have
 * observed?" separates them: the settlement writes the twin inside the transaction that deletes the
 * row, so a flap twin is always above the mark, while a durable twin never is (measured on all 7
 * live rows: `twin.seq <= Session.seq`, and `Session.seq == max(SessionMessage.seq)` on each of
 * their sessions).
 *
 * A `null` mark means the client held no loaded committed message when the request was issued and
 * therefore no basis to call anything newer than its read — session open has no warm transcript
 * cache, so this is the ordinary first-open state, and a transcript that is marked loaded while
 * still empty is the same absence of basis dressed as a completed load — and nothing is withheld
 * there.
 *
 * Withheld rows are omitted only from the PUBLISHED bucket, after
 * {@link reconcileServerPendingSnapshotWithLocalOutbound} has consumed the complete server truth,
 * so durable outbox retirement and local-projection reconciliation still see every server row. The
 * `shouldPreservePendingProjectionAfterCommittedUserLocalId` rule (a durable row the client already
 * holds keeps its slot across the commit) is untouched.
 */
function withholdPendingRowsCommittedAfterSnapshotCapture(
    sessionId: string,
    refreshToken: PendingSnapshotRefreshToken,
    reconciled: Readonly<{ messages: PendingMessage[]; discarded: DiscardedPendingMessage[] }>,
): Readonly<{ messages: PendingMessage[]; discarded: DiscardedPendingMessage[] }> {
    if (reconciled.messages.length === 0) return reconciled;
    const seqAtCapture = refreshToken.committedTranscriptSeqAtCapture;
    if (seqAtCapture === null) return reconciled;
    const committedAfterCapture = collectCommittedTranscriptLocalIdsAboveSeq(sessionId, seqAtCapture);
    if (committedAfterCapture.size === 0) return reconciled;
    const messages = reconciled.messages.filter((message) => {
        const localId = message.localId ?? message.id;
        if (!localId) return true;
        return !committedAfterCapture.has(localId);
    });
    if (messages.length === reconciled.messages.length) return reconciled;
    return { messages, discarded: reconciled.discarded };
}

function pendingQueuePath(sessionId: string, recipient?: PendingMessage['recipient']): string {
    const base = `/v2/sessions/${sessionId}`;
    return recipient
        ? `${base}/execution-runs/${encodeURIComponent(ParticipantExecutionRunRecipientRoutingIdentityV1Schema.parse(recipient).runId)}/pending`
        : `${base}/pending`;
}

function pendingMessagePath(sessionId: string, pendingId: string, recipient?: PendingMessage['recipient']): string {
    assertValidPendingMessageId(pendingId);
    return `${pendingQueuePath(sessionId, recipient)}/${encodeURIComponent(pendingId)}`;
}

function pendingSnapshotKey(scope: ServerAccountScope, sessionId: string, recipient?: PendingMessage['recipient']): string {
    const sessionKey = pendingScopedSessionKey(scope, sessionId);
    return recipient ? `${sessionKey}:run:${JSON.stringify(recipient.runId)}` : sessionKey;
}

const PENDING_MESSAGE_MUTATION_FINGERPRINT_DOMAIN_V1 = 'happier.pending-message-mutation.v1';

/**
 * The authenticated client owns this one admitted-mutation fingerprint before
 * the content envelope becomes E2EE ciphertext. It lets the server recognize
 * only an exact response-loss retry after it atomically rotates the row key.
 *
 * The server never recomputes this value; it only compares the retry's against
 * the one already stored on the rotated row. How it is derived is therefore
 * entirely the client's choice, and the persisted Session mode decides it:
 *
 * - `plain` uploads the record itself, so an unkeyed digest of that same record
 *   discloses nothing the server does not already hold and stays verifiable
 *   against the stored content.
 * - `e2ee` uploads ciphertext, so an unkeyed digest of the plaintext beside it
 *   would hand the server a confirmation oracle for guessed message and
 *   attachment content. The tag is keyed out of the Session's own encryption
 *   material through `SessionEncryption.deriveInputEqualityTagV1`, which
 *   the server cannot compute and so cannot test a candidate plaintext against.
 *
 * E2EE without usable Session material fails here rather than falling back to
 * the plain derivation.
 */
function derivePendingMessageMutationFingerprintV1(params: Readonly<{
    sessionId: string;
    predecessorLocalId: string;
    replacementLocalId: string;
    rawRecord: RawRecord;
    sessionEncryptionMode: 'e2ee' | 'plain';
    sessionEncryption: PendingMutationEqualityTagOwner | null;
}>): string {
    const canonicalPayload = stableJsonStringify({
        v: 1,
        sessionId: params.sessionId,
        predecessorLocalId: params.predecessorLocalId,
        replacementLocalId: params.replacementLocalId,
        messageRole: 'user',
        rawRecord: params.rawRecord,
    });
    const canonicalIntent = `${PENDING_MESSAGE_MUTATION_FINGERPRINT_DOMAIN_V1}\u0000${canonicalPayload}`;
    if (params.sessionEncryptionMode === 'e2ee') {
        if (!params.sessionEncryption) {
            throw createSessionEncryptionUnavailableError(params.sessionId);
        }
        return PendingMessageMutationFingerprintV1Schema.parse(
            params.sessionEncryption.deriveInputEqualityTagV1(canonicalIntent),
        );
    }
    return PendingMessageMutationFingerprintV1Schema.parse(encodeBase64(
        sha256(utf8ToBytes(canonicalIntent)),
        'base64url',
    ));
}

function runPendingEnqueueCommitInOrder<T>(
    scope: ServerAccountScope,
    sessionId: string,
    op: () => Promise<T>,
): Promise<T> {
    const key = pendingScopedSessionKey(scope, sessionId);
    const prev = enqueueCommitTailsByScopedSession.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(op);
    const settled = next.then(
        () => undefined,
        () => undefined,
    );
    const tail = settled.finally(() => {
        if (enqueueCommitTailsByScopedSession.get(key) === tail) {
            enqueueCommitTailsByScopedSession.delete(key);
        }
    });
    enqueueCommitTailsByScopedSession.set(key, tail);
    return next;
}

function markPendingLocalIdDeleted(scope: ServerAccountScope, sessionId: string, localId: string): void {
    const key = pendingScopedSessionKey(scope, sessionId);
    const deleted = deletedPendingLocalIdsByScopedSession.get(key) ?? new Set<string>();
    deleted.add(localId);
    deletedPendingLocalIdsByScopedSession.set(key, deleted);
}

function markPendingCancellationRequested(scope: ServerAccountScope, sessionId: string, localId: string): void {
    const key = pendingScopedSessionKey(scope, sessionId);
    const requested = pendingCancellationRequestedLocalIdsByScopedSession.get(key) ?? new Set<string>();
    requested.add(localId);
    pendingCancellationRequestedLocalIdsByScopedSession.set(key, requested);
}

function isPendingCancellationRequested(scope: ServerAccountScope, sessionId: string, localId: string): boolean {
    return pendingCancellationRequestedLocalIdsByScopedSession.get(pendingScopedSessionKey(scope, sessionId))?.has(localId) === true;
}

function clearPendingCancellationRequested(scope: ServerAccountScope, sessionId: string, localId: string): void {
    const key = pendingScopedSessionKey(scope, sessionId);
    const requested = pendingCancellationRequestedLocalIdsByScopedSession.get(key);
    if (!requested) return;
    requested.delete(localId);
    if (requested.size === 0) pendingCancellationRequestedLocalIdsByScopedSession.delete(key);
}

function clearDeletedPendingLocalId(scope: ServerAccountScope, sessionId: string, localId: string): void {
    const key = pendingScopedSessionKey(scope, sessionId);
    const deleted = deletedPendingLocalIdsByScopedSession.get(key);
    if (!deleted) return;
    deleted.delete(localId);
    if (deleted.size === 0) {
        deletedPendingLocalIdsByScopedSession.delete(key);
    }
}

function filterDeletedPendingRows<T extends Pick<PendingRow, 'localId'>>(
    scope: ServerAccountScope | undefined,
    sessionId: string,
    rows: T[],
): T[] {
    if (!scope) return rows;
    const deleted = deletedPendingLocalIdsByScopedSession.get(pendingScopedSessionKey(scope, sessionId));
    if (!deleted || deleted.size === 0) return rows;
    return rows.filter((row) => !deleted.has(row.localId));
}

function pruneDeletedPendingLocalIdsProvenAbsent(
    scope: ServerAccountScope | undefined,
    sessionId: string,
    rows: ReadonlyArray<Pick<PendingRow, 'localId'>>,
): void {
    if (!scope) return;
    const key = pendingScopedSessionKey(scope, sessionId);
    const deleted = deletedPendingLocalIdsByScopedSession.get(key);
    if (!deleted || deleted.size === 0) return;
    const presentLocalIds = new Set(rows.map((row) => row.localId));
    for (const localId of deleted) {
        const inFlightIdentity = pendingOutboxProjectionIdentityKey({ sessionId, localId, outboxScope: scope });
        if (!presentLocalIds.has(localId) && !inFlightPendingEnqueueByProjectionIdentity.has(inFlightIdentity)) {
            deleted.delete(localId);
        }
    }
    if (deleted.size === 0) deletedPendingLocalIdsByScopedSession.delete(key);
}

/**
 * Bind acceptance to this recipient's read outstanding at the successful HTTP response. Payload
 * validation may await the body before proving custody of an exact localId, but must never fence
 * a newer read that already observes settlement. Capturing no read must remain a no-op.
 */
function capturePendingSnapshotAcceptance(
    scope: ServerAccountScope,
    sessionId: string,
    recipient?: PendingMessage['recipient'],
): (localId: string) => void {
    const refreshToken = latestPendingSnapshotRefreshByScopedSession.get(pendingSnapshotKey(scope, sessionId, recipient));
    return (localId) => { refreshToken?.acceptedLocalIdsAfterCapture.add(localId); };
}

/** Pending writes and changed access facts invalidate older reads for this Home and session. */
function invalidatePendingSnapshotRefresh(
    scope: ServerAccountScope,
    sessionId: string,
): void {
    const sessionKey = pendingScopedSessionKey(scope, sessionId);
    for (const [key, refreshToken] of latestPendingSnapshotRefreshByScopedSession) {
        if (key === sessionKey || key.startsWith(`${sessionKey}:run:`)) refreshToken.isInvalidated = true;
    }
}

function pendingSnapshotRepresentsAcceptedLocalIdsAfterCapture(
    refreshToken: PendingSnapshotRefreshToken,
    rows: ReadonlyArray<Pick<PendingRow, 'localId'>>,
): boolean {
    for (const acceptedLocalId of refreshToken.acceptedLocalIdsAfterCapture) {
        if (!rows.some((row) => row.localId === acceptedLocalId)) return false;
    }
    return true;
}

async function assertPendingOutboxTransportable(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
    resolvedTarget?: PendingMessage | null,
): Promise<void> {
    const targetsCanonicalServerProjection = resolvedTarget?.source === 'server_pending';
    const directRow = (await findPendingOutboxMessage(sessionId, localId, outboxScope));
    if (directRow && isPendingOutboxMessageQuarantined(directRow) && !targetsCanonicalServerProjection) {
        throw new Error('Persisted pending outbox row is quarantined');
    }
    const matchingProjectionLocalIds = (storage.getState().sessionPending[sessionId]?.messages ?? [])
        .filter((message) =>
            message.id === localId
            && isPendingOutboxProjectionInScope(message, outboxScope))
        .map((message) => message.localId)
        .filter((candidate): candidate is string => typeof candidate === 'string');
    for (const projectionLocalId of matchingProjectionLocalIds) {
        const projectedRow = (await findPendingOutboxMessage(sessionId, projectionLocalId, outboxScope));
        if (projectedRow && isPendingOutboxMessageQuarantined(projectedRow) && !targetsCanonicalServerProjection) {
            throw new Error('Persisted pending outbox row is quarantined');
        }
    }
}

async function assertCanonicalPendingLocalIdTransportable(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): Promise<void> {
    assertValidPendingMessageId(localId);
    const directRow = (await findPendingOutboxMessage(sessionId, localId, outboxScope));
    const hasCanonicalServerProjection = (storage.getState().sessionPending[sessionId]?.messages ?? []).some((message) =>
        message.source === 'server_pending'
        && message.localId === localId
        && (
            message.pendingOutboxScope === undefined
            || isPendingOutboxProjectionInScope(message, outboxScope)
        )
        && !isPendingOutboxQuarantineDiagnostic(message)
    );
    if (directRow && isPendingOutboxMessageQuarantined(directRow) && !hasCanonicalServerProjection) {
        throw new Error('Persisted pending outbox row is quarantined');
    }
}

async function resolvePendingMutationTarget(
    sessionId: string,
    pendingId: string,
    outboxScope: ServerAccountScope,
    targetExecutionRunId?: string,
): Promise<PendingMessage | null> {
    const target = findCanonicalPendingProjection(sessionId, pendingId, outboxScope, targetExecutionRunId);
    (await assertPendingOutboxTransportable(sessionId, pendingId, outboxScope, target));
    return target;
}

export async function resolvePendingMutationIdentity(
    sessionId: string,
    pendingId: string,
    outboxScope: ServerAccountScope,
    targetExecutionRunId?: string,
): Promise<Readonly<{ target: PendingMessage | null; localId: string; recipient?: PendingMessage['recipient'] }>> {
    const target = (await resolvePendingMutationTarget(sessionId, pendingId, outboxScope, targetExecutionRunId));
    const outbox = target?.recipient ? null : await findPendingOutboxMessage(sessionId, target?.localId ?? pendingId, outboxScope);
    const recipient = target?.recipient ?? outbox?.request.recipient;
    if (targetExecutionRunId !== undefined && (target ? target.recipient?.runId !== targetExecutionRunId
        : outbox && recipient?.runId !== targetExecutionRunId)) {
        throw Object.assign(new Error('Pending input belongs to a different recipient'), { code: 'session_input_target_unavailable' });
    }
    return {
        target,
        localId: target?.localId ?? target?.id ?? pendingId,
        recipient: targetExecutionRunId === undefined ? recipient : { kind: 'execution_run', runId: targetExecutionRunId },
    };
}

export async function resolvePendingMessageProjectionLocalIdV2(
    sessionId: string,
    pendingId: string,
    outboxScope: ServerAccountScope,
): Promise<string> {
    const projections = (storage.getState().sessionPending[sessionId]?.messages ?? []).filter((message) =>
        message.id === pendingId
        && (
            message.pendingOutboxScope === undefined
            || isPendingOutboxProjectionInScope(message, outboxScope)
        )
    );
    const projection = projections.find((message) =>
        isPendingOutboxProjectionInScope(message, outboxScope)
    ) ?? projections[0] ?? null;
    (await assertPendingOutboxTransportable(sessionId, pendingId, outboxScope, projection));
    return projection?.localId ?? projection?.id ?? pendingId;
}

function revalidateResolvedPendingMutationTarget(
    sessionId: string,
    target: PendingMessage | null,
    localId: string,
    outboxScope: ServerAccountScope,
): PendingMessage | null {
    if (!target) return null;
    return (storage.getState().sessionPending[sessionId]?.messages ?? []).find((message) =>
        message.id === target.id
        && (message.localId ?? message.id) === localId
        && (
            message.pendingOutboxScope === undefined
            || isPendingOutboxProjectionInScope(message, outboxScope)
        )
        && !isPendingOutboxQuarantineDiagnostic(message)
    ) ?? null;
}

export async function assertPendingMessageProjectionTransportableV2(
    sessionId: string,
    pendingId: string,
    resolvedOutboxScope?: ServerAccountScope,
): Promise<void> {
    if (resolvedOutboxScope) {
        const target = findCanonicalPendingProjection(sessionId, pendingId, resolvedOutboxScope);
        (await assertPendingOutboxTransportable(sessionId, pendingId, resolvedOutboxScope, target));
        return;
    }
    const matchingScopes = (storage.getState().sessionPending[sessionId]?.messages ?? [])
        .filter((message) => message.id === pendingId || message.localId === pendingId)
        .map((message) => message.pendingOutboxScope)
        .filter((scope): scope is ServerAccountScope => scope !== undefined);
    for (const outboxScope of matchingScopes) {
        const target = findCanonicalPendingProjection(sessionId, pendingId, outboxScope);
        (await assertPendingOutboxTransportable(sessionId, pendingId, outboxScope, target));
    }
}

function retirePendingProjectionAfterConfirmedCancellation(
    sessionId: string,
    localId: string,
    outboxScope: ServerAccountScope,
): void {
    const matchingRetirableProjections = (storage.getState().sessionPending[sessionId]?.messages ?? [])
        .filter((message) =>
            (message.id === localId || message.localId === localId)
            && message.pendingDeliveryStatus !== 'external_handoff'
            && !isPendingOutboxQuarantineDiagnostic(message)
            && (
                message.pendingOutboxScope === undefined
                || isPendingOutboxProjectionInScope(message, outboxScope)
            ));
    for (const message of matchingRetirableProjections) {
        storage.getState().removePendingMessage(sessionId, message.id);
    }
}

async function deletePendingOutboxMessageAtServer(params: {
    sessionId: string;
    localId: string;
    outboxScope: ServerAccountScope;
    recipient?: PendingMessage['recipient'];
    request: (path: string, init?: RequestInit) => Promise<Response>;
}): Promise<void> {
    const response = await params.request(pendingMessagePath(params.sessionId, params.localId, params.recipient), { method: 'DELETE' });
    if (!response.ok && response.status !== 404) {
        await assertPendingResponseOk(response, 'Failed to delete pending message');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, params.sessionId);
}

async function settleAcknowledgedPendingEnqueue(params: {
    sessionId: string;
    localId: string;
    outboxScope: ServerAccountScope;
    request: (path: string, init?: RequestInit) => Promise<Response>;
}): Promise<'accepted' | 'cancelled' | 'already_settled'> {
    const { sessionId, localId, outboxScope } = params;
    if (isPendingCancellationRequested(outboxScope, sessionId, localId)) {
        await markPendingOutboxMessageCancelRequested(sessionId, localId, outboxScope);
    }
    const operation = await removePendingOutboxMessage(sessionId, localId, outboxScope, 'enqueue');
    if (operation === 'quarantined') throw new Error('Persisted pending outbox row is quarantined');
    if (operation === 'cancel' || (operation === null && isPendingCancellationRequested(outboxScope, sessionId, localId))) {
        const cancelled = await completePendingOutboxCancellationIfRequested(params);
        if (cancelled || operation === 'cancel') return 'cancelled';
    }
    return operation === 'enqueue' ? 'accepted' : 'already_settled';
}

async function completePendingOutboxCancellationIfRequested(params: {
    sessionId: string;
    localId: string;
    outboxScope: ServerAccountScope;
    request: (path: string, init?: RequestInit) => Promise<Response>;
}): Promise<boolean> {
    const row = (await findPendingOutboxMessage(params.sessionId, params.localId, params.outboxScope));
    if (row?.operation !== 'cancel') {
        const projection = findPendingOutboxProjection(params.sessionId, params.localId, params.outboxScope);
        const cancellationAfterAcceptance = row === null
            && isPendingCancellationRequested(params.outboxScope, params.sessionId, params.localId)
            && (projection?.source === 'server_pending' || projection?.deliveryStatus === 'accepted');
        if (!cancellationAfterAcceptance) return false;
    }
    markPendingCancellationRequested(params.outboxScope, params.sessionId, params.localId);
    try {
        await deletePendingOutboxMessageAtServer({
            ...params,
            recipient: row?.request.recipient ?? findPendingOutboxProjection(params.sessionId, params.localId, params.outboxScope)?.recipient,
        });
        markPendingLocalIdDeleted(params.outboxScope, params.sessionId, params.localId);
        (await removePendingOutboxMessage(params.sessionId, params.localId, params.outboxScope, 'cancel'));
        clearPendingCancellationRequested(params.outboxScope, params.sessionId, params.localId);
        return true;
    } catch (error) {
        clearPendingCancellationRequested(params.outboxScope, params.sessionId, params.localId);
        throw error;
    }
}

/** The Home knows who asks and refuses them: its own reason, which signing in again would not change. */
async function createPendingForbiddenError(response: Response) {
    const body = await response.clone().json().catch(() => null) as unknown;
    const refusal = isPlainObject(body) ? body : {};
    return Object.assign(createActionExecuteFailureError({
        ok: false,
        errorCode: [refusal.code, refusal.error].find((code): code is string => typeof code === 'string' && code !== '') ?? 'forbidden',
        error: t('errors.permissionDenied'),
        effectAttempted: false,
        ...(refusal.details === undefined ? {} : { details: refusal.details }),
    }), { status: response.status, retryable: false as const });
}

async function readPendingSessionAccessContinuation(response: Response): Promise<
    'session_access_authentication_required' | 'session_access_authentication_unavailable' | null
> {
    if (response.status !== 403 && response.status !== 503) return null;
    const body = await response.clone().json().catch(() => null) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const error = SessionAccessErrorCodeV1Schema.safeParse((body as { error?: unknown }).error);
    if (!error.success) return null;
    return error.data === 'session_access_authentication_required'
        || error.data === 'session_access_authentication_unavailable'
        ? error.data
        : null;
}

async function throwPendingAccessErrorIfNeeded(response: Response): Promise<void> {
    const continuation = await readPendingSessionAccessContinuation(response);
    if (continuation === 'session_access_authentication_required') {
        throw new HappyError('Team authentication required', false, {
            status: response.status,
            kind: 'auth',
            code: continuation,
        });
    }
    if (continuation === 'session_access_authentication_unavailable') {
        throw new HappyError('Team authentication is unavailable', true, {
            status: response.status,
            kind: 'config',
            code: continuation,
        });
    }
    if (response.status === 401) throw createNotAuthenticatedError(401);
    if (response.status === 403) throw await createPendingForbiddenError(response);
}

async function assertPendingResponseOk(response: Response, message: string): Promise<void> {
    if (response.ok) {
        return;
    }
    await throwPendingAccessErrorIfNeeded(response);
    if (response.status === 503) {
        throw new RetryableServerResponseError(response.status, `${message} (${response.status})`);
    }
    throw new Error(`${message} (${response.status})`);
}

export class PendingMessageMutationProtocolUnsupportedError extends Error {
    readonly code = 'pending_message_mutation_protocol_unsupported' as const;

    constructor() {
        super('Pending update did not confirm replacement local id');
        this.name = 'PendingMessageMutationProtocolUnsupportedError';
    }
}

/** The record to store, with the sender's Account proof when this message may start the owner's Session on their computer. */
async function attachPendingWakeProof(params: Readonly<{
    rawRecord: RawRecord;
    localId: string;
    sessionEncryptionMode: 'e2ee' | 'plain';
    sessionEncryption: PendingQueueSessionEncryption | null | undefined;
    session?: Session | null;
    outboxScope: ServerAccountScope;
    wakeProofCredentials?: AuthCredentials | null;
}>): Promise<RawRecord> {
    const { rawRecord, session, outboxScope, wakeProofCredentials } = params;
    const metadata = session ? readSessionOwnerMetadataView(session) : null;
    const machineId = metadata?.machineId;
    const sessionKey = params.sessionEncryptionMode === 'plain' ? null
        : params.sessionEncryption?.deriveInputEqualityTagV1?.bind(params.sessionEncryption);
    if (rawRecord.role !== 'user' || !wakeProofCredentials || sessionKey === undefined
        || !session || session.ownerAccountId !== outboxScope.accountId || session.runtimePlacement?.kind === 'home'
        || !metadata || !machineId) return rawRecord;
    const { resolveAccountProofKeys } = await import('@/sync/ops/actions/requesterSessionSpawnPreparation');
    const keys = resolveAccountProofKeys(wakeProofCredentials);
    if (!keys.contentKey && !keys.contentRoot) return rawRecord;
    const homeId = resolvePortableServerIdentityForRoutingId(outboxScope.serverId);
    const state = storage.getState();
    const machines = areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope)
        ? state.machines : resolveSessionMachinesForServerId(state, outboxScope.serverId);
    const machine = findMachineInCollection(machines, machineId);
    if (!homeId || !machine?.installationId) {
        // Reading the computer from the Home first would delay or lose a message written offline.
        log.log(`[pending] sent without an Account proof: ${homeId ? 'computer' : 'Home identity'} not loaded (session ${session.id})`);
        return rawRecord;
    }
    if (machine.access?.custodian.accountId !== outboxScope.accountId) return rawRecord;
    return withPendingSessionWakeProofV1(rawRecord, buildPendingSessionWakeBindingV1({
        target: { homeId, accountId: outboxScope.accountId, sessionId: session.id, machineId, installationId: machine.installationId },
        localId: params.localId,
        sessionKey,
        launch: projectSessionWakeLaunchFromMetadata(metadata),
    }), keys);
}

async function buildPendingUserMessageWriteBody(params: {
    sessionId: string;
    localId: string;
    rawRecord: RawRecord;
    sessionEncryptionMode: 'e2ee' | 'plain';
    sessionEncryption: PendingQueueSessionEncryption | null | undefined;
    session?: Session | null;
    outboxScope: ServerAccountScope;
    wakeProofCredentials?: AuthCredentials | null;
}): Promise<Record<string, unknown>> {
    const usageTimingV1 = projectUsageSessionMessageTimingV1({
        sessionId: params.sessionId,
        message: { id: params.localId, localId: params.localId, content: params.rawRecord },
    });
    if (params.sessionEncryptionMode === 'plain') {
        return {
            localId: params.localId,
            content: { t: 'plain', v: await attachPendingWakeProof(params) },
            messageRole: 'user',
            usageTimingV1,
        };
    }
    if (!params.sessionEncryption) {
        throw createSessionEncryptionUnavailableError(params.sessionId);
    }
    return {
        localId: params.localId,
        ciphertext: await params.sessionEncryption.encryptRawRecord(await attachPendingWakeProof(params)),
        messageRole: 'user',
        usageTimingV1,
    };
}

async function buildPendingEnqueueWriteBody(params: Parameters<typeof buildPendingUserMessageWriteBody>[0] & {
    recipient?: PendingMessage['recipient'];
    targetMachineId?: string;
    deliveryMode?: 'external_handoff';
    requestedAction: PendingRequestedActionV1;
    resumeWhenAvailable?: boolean;
    nextTurnNote?: 'file_review_note.v1';
}): Promise<Record<string, unknown>> {
    const body = await buildPendingUserMessageWriteBody(params);
    if (!params.recipient) return {
        ...body,
        ...(params.targetMachineId ? { targetMachineId: params.targetMachineId } : {}),
        ...(params.deliveryMode ? { deliveryMode: params.deliveryMode } : {}),
        requestedAction: params.requestedAction,
        ...(params.nextTurnNote ? { nextTurnNote: params.nextTurnNote } : {}),
        ...(params.resumeWhenAvailable !== undefined ? { resumeWhenAvailable: params.resumeWhenAvailable } : {}),
    };
    return SessionExecutionRunPendingEnqueueRequestV1Schema.parse({
        v: 1,
        localId: params.localId,
        targetMachineId: params.targetMachineId,
        content: body.content ?? { t: 'encrypted', c: body.ciphertext },
        messageRole: 'user',
        usageTimingV1: body.usageTimingV1,
        requestedAction: params.requestedAction,
    });
}

function buildPendingUndecryptedMessage(params: {
    row: Pick<PendingRow, 'localId' | 'createdAt' | 'updatedAt'>;
    kind: 'loading' | 'decrypt_failed';
}) {
    const state = params.kind === 'loading'
        ? { pendingDecryption: { kind: 'loading' as const } }
        : { pendingDecryptFailure: { kind: 'decrypt_failed' as const } satisfies PendingDecryptFailure };
    return {
        id: params.row.localId,
        localId: params.row.localId,
        createdAt: params.row.createdAt,
        updatedAt: params.row.updatedAt,
        source: 'server_pending' as const,
        text: '',
        displayText: params.kind === 'loading' ? t('common.loading') : t('session.pendingMessages.decryptFailed'),
        rawRecord: state,
        ...state,
    };
}

function shouldRetirePendingOutboxEnqueueForServerMessage(
    row: PersistedPendingOutboxMessage,
    message: PendingMessage,
): boolean {
    // A handoff reservation or failure does not prove provider dispatch. An
    // ordinary same-id row does establish a delivery-mode conflict instead.
    return readPendingEnqueueDeliveryMode(row.request.body) !== 'external_handoff'
        || (message.pendingDeliveryStatus !== 'external_handoff'
            && message.pendingDeliveryStatus !== 'blocked');
}

async function reconcileServerPendingSnapshotWithLocalOutbound(params: Readonly<{
    sessionId: string;
    outboxScope: ServerAccountScope;
    recipient?: PendingMessage['recipient'];
    serverPendingRows: PendingRow[];
    serverPendingMessages: PendingMessage[];
    serverDiscardedMessages: DiscardedPendingMessage[];
}>): Promise<Readonly<{
    messages: PendingMessage[];
    discarded: DiscardedPendingMessage[];
}>> {
    const existing = (storage.getState().sessionPending[params.sessionId]?.messages ?? [])
        .filter((message) => isPendingMessageForRecipient(message, params.recipient));
    const serverPendingByLocalId = new Map(params.serverPendingMessages.map((message) => [
        message.localId ?? message.id,
        message,
    ]));
    const serverPendingLocalIds = new Set(serverPendingByLocalId.keys());
    const serverDiscardedLocalIds = new Set(params.serverDiscardedMessages.map((message) => message.localId ?? message.id));
    const serverLocalIds = new Set([...serverPendingLocalIds, ...serverDiscardedLocalIds]);
    const durableOutboxRows = (await loadPendingOutboxForSession(params.sessionId, params.outboxScope))
        .filter((row) => isPendingMessageForRecipient(row.request, params.recipient));
    for (const row of durableOutboxRows) {
        if (isPendingOutboxMessageQuarantined(row)) continue;
        const serverMessage = serverPendingByLocalId.get(row.localId);
        if (
            row.operation === 'enqueue'
            && (serverDiscardedLocalIds.has(row.localId)
                || (serverMessage && shouldRetirePendingOutboxEnqueueForServerMessage(row, serverMessage)))
        ) {
            // External handoff in a snapshot proves the server's reservation,
            // not provider dispatch. Its enqueue ACK must retain local custody
            // until it can return that claim to the sending caller.
            (await removePendingOutboxMessage(params.sessionId, row.localId, params.outboxScope, 'enqueue'));
        }
    }
    const retainedDurableOutboxRows = (await loadPendingOutboxForSession(params.sessionId, params.outboxScope))
        .filter((row) => isPendingMessageForRecipient(row.request, params.recipient));
    const retainedOutboxLocalIds = new Set(retainedDurableOutboxRows
        .filter((row) => !isPendingOutboxMessageQuarantined(row))
        .map((row) => row.localId));
    const shouldPreserveUnscopedLocalOutbound = (message: PendingMessage): boolean => {
        if (
            message.pendingDeliveryStatus === 'external_handoff'
            && (message.deliveryStatus === 'accepted' || message.source === 'server_pending')
        ) return false;
        if (message.pendingOutboxScope) return false;
        const localId = message.localId ?? message.id;
        if (serverLocalIds.has(localId)) return false;
        if (isComposerPendingProjection(message) && retainedOutboxLocalIds.has(localId)) return false;
        return message.source === 'local_outbound'
            || (message.source == null && message.deliveryStatus === 'accepted');
    };
    const shouldPreserveExternalHandoff = (message: PendingMessage): boolean =>
        message.pendingDeliveryStatus === 'external_handoff'
        && (message.deliveryStatus === 'accepted' || message.source === 'server_pending')
        && isPendingOutboxProjectionInScope(message, params.outboxScope)
        && !(message.localId && serverLocalIds.has(message.localId));
    const serverProjectionIds = new Set([
        ...params.serverPendingMessages.map((message) => message.id),
        ...params.serverDiscardedMessages.map((message) => message.id),
    ]);
    const retainedOriginalProjectionIds = new Set(
        existing
            .filter((message) =>
                shouldPreserveUnscopedLocalOutbound(message)
                || shouldPreserveExternalHandoff(message))
            .map((message) => message.id),
    );
    for (const row of retainedDurableOutboxRows) {
        const retainedProjection = isPendingOutboxMessageQuarantined(row)
            ? existing.find((message) =>
                isPendingOutboxQuarantineDiagnosticForRow(message, row, params.outboxScope))
            : findPendingOutboxProjection(params.sessionId, row.localId, params.outboxScope);
        if (retainedProjection) retainedOriginalProjectionIds.add(retainedProjection.id);
    }
    const occupiedProjectionIds = new Set([
        ...serverProjectionIds,
        ...retainedOriginalProjectionIds,
    ]);
    const retainWithCollisionSafeProjectionId = (
        message: PendingMessage,
        retainedKind: 'legacy-unscoped' | 'external-handoff',
    ): PendingMessage => {
        const localId = message.localId ?? message.id;
        if (!serverProjectionIds.has(message.id)) {
            occupiedProjectionIds.delete(message.id);
        }
        const projectionId = allocatePendingProjectionId({
            preferredProjectionId: message.id,
            primaryProjectionId: localId,
            fallbackProjectionId: `pending-retained:${retainedKind}:${pendingOutboxProjectionIdentityKey({
                sessionId: params.sessionId,
                localId,
                outboxScope: params.outboxScope,
            })}`,
            occupiedProjectionIds,
        });
        occupiedProjectionIds.add(projectionId);
        return projectionId === message.id ? message : { ...message, id: projectionId };
    };
    const preservedUnscopedLocalOutbound = existing
        .filter(shouldPreserveUnscopedLocalOutbound)
        .map((message) => retainWithCollisionSafeProjectionId(message, 'legacy-unscoped'));
    const retainedCancellationProjectionIdentities = new Set(
        retainedDurableOutboxRows
            .filter((row) => row.operation === 'cancel' && !isPendingOutboxMessageQuarantined(row))
            .map((row) => pendingOutboxProjectionIdentityKey({
                sessionId: params.sessionId,
                localId: row.localId,
                outboxScope: params.outboxScope,
            })),
    );
    const preservedExternalHandoffsByProjectionIdentity = new Map<string, PendingMessage>();
    for (const message of existing
        .filter(shouldPreserveExternalHandoff)) {
        const canonicalMessage: PendingMessage = {
            ...message,
            source: 'server_pending',
            sendState: undefined,
            pendingOutboxOperation: undefined,
        };
        const localId = canonicalMessage.localId ?? canonicalMessage.id;
        const identityKey = pendingOutboxProjectionIdentityKey({
            sessionId: params.sessionId,
            localId,
            outboxScope: params.outboxScope,
        });
        if (retainedCancellationProjectionIdentities.has(identityKey)) continue;
        if (!preservedExternalHandoffsByProjectionIdentity.has(identityKey)) {
            preservedExternalHandoffsByProjectionIdentity.set(identityKey, canonicalMessage);
        }
    }
    const preservedExternalHandoffs = [...preservedExternalHandoffsByProjectionIdentity.values()]
        .map((message) => retainWithCollisionSafeProjectionId(message, 'external-handoff'));
    const scopedLocalOutbound: PendingMessage[] = [];
    for (const row of retainedDurableOutboxRows) {
        if (!isPendingOutboxMessageQuarantined(row) && serverLocalIds.has(row.localId)) continue;
        const projectionIdentityKey = pendingOutboxProjectionIdentityKey({
            sessionId: params.sessionId,
            localId: row.localId,
            outboxScope: params.outboxScope,
        });
        if (
            row.operation === 'enqueue'
            && preservedExternalHandoffsByProjectionIdentity.has(projectionIdentityKey)
        ) {
            (await removePendingOutboxMessage(params.sessionId, row.localId, params.outboxScope, 'enqueue'));
            continue;
        }
        const existingQuarantineDiagnostic = isPendingOutboxMessageQuarantined(row)
            ? existing.find((message) =>
                isPendingOutboxQuarantineDiagnosticForRow(message, row, params.outboxScope))
            : undefined;
        if (
            existingQuarantineDiagnostic
            && !isPendingDiscardedIdOccupied(params.sessionId, existingQuarantineDiagnostic.id)
            && !params.serverPendingMessages.some((message) => message.id === existingQuarantineDiagnostic.id)
            && !params.serverDiscardedMessages.some((message) => message.id === existingQuarantineDiagnostic.id)
        ) {
            occupiedProjectionIds.delete(existingQuarantineDiagnostic.id);
        }
        const existingNormalProjection = !isPendingOutboxMessageQuarantined(row)
            ? findPendingOutboxProjection(params.sessionId, row.localId, params.outboxScope)
            : null;
        if (
            existingNormalProjection
            && !isPendingDiscardedIdOccupied(params.sessionId, existingNormalProjection.id)
            && !params.serverPendingMessages.some((message) => message.id === existingNormalProjection.id)
            && !params.serverDiscardedMessages.some((message) => message.id === existingNormalProjection.id)
        ) {
            occupiedProjectionIds.delete(existingNormalProjection.id);
        }
        const projection = isPendingOutboxMessageQuarantined(row)
            ? buildPendingOutboxProjection(
                row,
                params.outboxScope,
                occupiedProjectionIds,
                existingQuarantineDiagnostic?.id,
            )
            : buildPendingOutboxProjection(
                row,
                params.outboxScope,
                occupiedProjectionIds,
                existingNormalProjection?.id,
            );
        scopedLocalOutbound.push(projection);
        occupiedProjectionIds.add(projection.id);
    }
    const preservedLocalOutbound = [
        ...scopedLocalOutbound,
        ...preservedUnscopedLocalOutbound,
        ...preservedExternalHandoffs,
    ];
    if (preservedLocalOutbound.length === 0) {
        return { messages: params.serverPendingMessages, discarded: params.serverDiscardedMessages };
    }

    const merged = [...params.serverPendingMessages];
    const mergedIds = new Set(merged.map((message) => message.id));
    for (const message of preservedLocalOutbound) {
        if (mergedIds.has(message.id)) continue;
        merged.push(message);
        mergedIds.add(message.id);
    }
    return { messages: merged, discarded: params.serverDiscardedMessages };
}

async function readPendingRowDecryptedContent(params: {
    row: Pick<PendingRow, 'content' | 'localId' | 'createdAt' | 'updatedAt'>;
    sessionEncryption: ReturnType<Encryption['getSessionEncryption']>;
    /** The Session's decryption owner has settled that this viewer cannot open its content. */
    sessionContentBlocked: boolean;
}): Promise<
    | { kind: 'ok'; value: unknown }
    | { kind: 'loading' | 'decrypt_failed'; message: ReturnType<typeof buildPendingUndecryptedMessage> }
> {
    if (params.row.content === null) {
        return {
            kind: 'decrypt_failed',
            message: buildPendingUndecryptedMessage({ row: params.row, kind: 'decrypt_failed' }),
        };
    }
    if (params.row.content.t !== 'encrypted') {
        return { kind: 'ok', value: params.row.content.v };
    }

    if (!params.sessionEncryption) {
        const kind = params.sessionContentBlocked ? 'decrypt_failed' : 'loading';
        return { kind, message: buildPendingUndecryptedMessage({ row: params.row, kind }) };
    }

    try {
        const decrypted = await params.sessionEncryption.decryptRaw(params.row.content.c);
        if (decrypted == null) {
            return {
                kind: 'decrypt_failed',
                message: buildPendingUndecryptedMessage({ row: params.row, kind: 'decrypt_failed' }),
            };
        }

        return {
            kind: 'ok',
            value: decrypted,
        };
    } catch {
        return {
            kind: 'decrypt_failed',
            message: buildPendingUndecryptedMessage({ row: params.row, kind: 'decrypt_failed' }),
        };
    }
}

export async function fetchAndApplyPendingMessagesV2(params: {
    sessionId: string;
    recipient?: PendingMessage['recipient'];
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
    invalidateSnapshot?: boolean;
    reason?: 'session_open';
    readBinding?: PendingSnapshotReadBinding;
}): Promise<void> {
    const { sessionId } = params;
    if (params.invalidateSnapshot) {
        invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
        if (!params.recipient) storage.getState().invalidatePendingMainSnapshot(sessionId, params.outboxScope);
    }
    const refreshKey = pendingSnapshotKey(params.outboxScope, sessionId, params.recipient);
    const state = storage.getState();
    let pendingVersionAtCapture = readPendingSnapshotVersion(params.outboxScope, sessionId);
    let transcriptAtCapture = state.sessionMessages[sessionId];
    const scopedSession = readSessionListRowForServerId(state.sessionListRowsByServerId, params.outboxScope.serverId, sessionId);
    const sessionEncryptionMode = areServerAccountScopesEqual(getActiveServerAccountScope(), params.outboxScope)
        ? state.sessions[sessionId]?.encryptionMode ?? scopedSession?.encryptionMode
        : scopedSession?.encryptionMode;
    let sessionEncryptionAtCapture = sessionEncryptionMode === 'plain'
        ? null
        : params.encryption?.getSessionEncryption(sessionId) ?? null;
    if (params.readBinding) {
        // Scoped sources return a fresh Promise for the same installed Session reader.
        // Compare the reader, then capture freshness after its asynchronous admission.
        sessionEncryptionAtCapture = (await sessionEncryptionAtCapture) ?? null;
        pendingVersionAtCapture = readPendingSnapshotVersion(params.outboxScope, sessionId);
        transcriptAtCapture = storage.getState().sessionMessages[sessionId];
    }
    const mainSnapshot = storage.getState().sessionPending[sessionId]?.mainSnapshot;
    // The exact response can reach us before the Session update for that same queue revision.
    if (params.reason === 'session_open' && !params.recipient && !params.invalidateSnapshot
        && pendingVersionAtCapture !== null && mainSnapshot && mainSnapshot.version >= pendingVersionAtCapture
        && areServerAccountScopesEqual(mainSnapshot.scope, params.outboxScope)) {
        return;
    }
    // A nonzero revision with no queued inputs can still have recoverable discarded inputs.
    // Only the never-written queue proves an empty snapshot from the scoped Session facts.
    const session = storage.getState().sessions[sessionId];
    const skipHttpRead = params.reason === 'session_open' && !params.recipient && !params.invalidateSnapshot
        && pendingVersionAtCapture === 0 && session?.pendingCount === 0 && session.pendingVersion === 0
        && areServerAccountScopesEqual(getActiveServerAccountScope(), params.outboxScope)
        && areServerProfileIdentifiersEquivalent(session.serverId, params.outboxScope.serverId);
    const inFlightRefresh = latestPendingSnapshotRefreshByScopedSession.get(refreshKey);
    const sameReadOwner = inFlightRefresh && (params.readBinding && inFlightRefresh.readBinding
        ? params.readBinding.key === inFlightRefresh.readBinding.key
            && params.readBinding.scope === inFlightRefresh.readBinding.scope
            && params.readBinding.currentness === inFlightRefresh.readBinding.currentness
        : !params.readBinding && !inFlightRefresh.readBinding
            && inFlightRefresh.requestAtCapture === params.request
            && inFlightRefresh.isOutboxScopeCurrentAtCapture === params.isOutboxScopeCurrent);
    if (inFlightRefresh
        && !inFlightRefresh.isInvalidated
        && (!inFlightRefresh.skipHttpRead || skipHttpRead)
        && inFlightRefresh.pendingVersionAtCapture === pendingVersionAtCapture
        && inFlightRefresh.sessionEncryptionAtCapture === sessionEncryptionAtCapture
        && sameReadOwner
        && inFlightRefresh.transcriptAtCapture === transcriptAtCapture) {
        return inFlightRefresh.completion;
    }

    // Coalesce the complete read and reconciliation at the existing Home/session/recipient owner.
    // A receipt, transcript repair, local edit or access invalidation starts its own read rather than adopting older
    // HTTP work. Each token consequently owns its own capture facts.
    const completion = Promise.resolve().then(() => fetchAndApplyPendingMessagesV2Owned(params, refreshKey, refreshToken));
    const refreshToken: PendingSnapshotRefreshToken = {
        readBinding: params.readBinding,
        acceptedLocalIdsAfterCapture: new Set<string>(),
        acceptedLocalIdsWithoutTranscriptTwinAtCapture: readAcceptedLocalIdsWithoutTranscriptTwin(sessionId, params.recipient),
        committedTranscriptSeqAtCapture: captureCommittedTranscriptSeqForSession(sessionId),
        pendingVersionAtCapture,
        skipHttpRead,
        sessionEncryptionAtCapture,
        transcriptAtCapture,
        requestAtCapture: params.request,
        isOutboxScopeCurrentAtCapture: params.isOutboxScopeCurrent,
        completion,
        isInvalidated: false,
    };
    latestPendingSnapshotRefreshByScopedSession.set(refreshKey, refreshToken);
    return completion;
}

async function fetchAndApplyPendingMessagesV2Owned(
    params: Parameters<typeof fetchAndApplyPendingMessagesV2>[0],
    refreshKey: string,
    refreshToken: PendingSnapshotRefreshToken,
): Promise<void> {
    const { sessionId, request } = params;
    // This refresh may apply only while it is BOTH the latest registered refresh and not invalidated.
    const isRefreshTokenAuthoritative = (): boolean =>
        latestPendingSnapshotRefreshByScopedSession.get(refreshKey) === refreshToken
        && !refreshToken.isInvalidated
        // The Session's one revision also moves for the other queues. A newer notice for a Run registers its own
        // refresh above; for any other notice nothing re-reads the Run, so its read must not be dropped.
        && (params.recipient !== undefined
            || readPendingSnapshotVersion(params.outboxScope, sessionId) === refreshToken.pendingVersionAtCapture);
    const isRefreshScopeCurrent = async (): Promise<boolean> => {
        if (!isRefreshTokenAuthoritative()) return false;
        const isScopeCurrent = params.isOutboxScopeCurrent
            ? await params.isOutboxScopeCurrent()
            : (() => {
                const activeScope = getActiveServerAccountScope();
                return activeScope !== null
                    && isPendingOutboxProjectionInScope({ pendingOutboxScope: activeScope }, params.outboxScope);
    })();
        return isScopeCurrent && isRefreshTokenAuthoritative();
    };
    const isOutsideRefreshScope = (message: Pick<PendingMessage, 'recipient' | 'pendingOutboxScope'>): boolean =>
        !isPendingMessageForRecipient(message, params.recipient)
        || (message.pendingOutboxScope !== undefined && !isPendingOutboxProjectionInScope(message, params.outboxScope));
    try {
    const sessionEncryption = await refreshToken.sessionEncryptionAtCapture ?? null;
    if (!await isRefreshScopeCurrent()) return;
    let rows: PendingRow[] = [];
    let snapshotVersion: number | null = refreshToken.skipHttpRead ? 0 : null;
    if (!refreshToken.skipHttpRead) {
        if (!params.recipient) storage.getState().setPendingReadState(sessionId, 'loading');
        const response = await request(`${pendingQueuePath(sessionId, params.recipient)}?includeDiscarded=1`, { method: 'GET', cache: 'no-store' });
        if (!await isRefreshScopeCurrent()) return;
        // A failed refresh clears discarded history only for its Home Account and recipient.
        const keepDiscardedOutsideRefreshScope = (): DiscardedPendingMessage[] =>
            (storage.getState().sessionPending[sessionId]?.discarded ?? []).filter(isOutsideRefreshScope);
        if (!response.ok) {
            await throwPendingAccessErrorIfNeeded(response);
            storage.getState().applyPendingSnapshot(sessionId, {
                messages: storage.getState().sessionPending[sessionId]?.messages ?? [],
                discarded: keepDiscardedOutsideRefreshScope(),
                ...(!params.recipient ? { mainSnapshot: null } : {}),
            });
            return;
        }

        const json = await response.json().catch(() => null);
        if (!await isRefreshScopeCurrent()) return;
        const parsed = parsePendingRows(json, params.outboxScope.serverId);
        if (!parsed || parsed.rows.some((row) => !isPendingMessageForRecipient(row, params.recipient))) {
            storage.getState().applyPendingSnapshot(sessionId, {
                messages: storage.getState().sessionPending[sessionId]?.messages ?? [],
                discarded: keepDiscardedOutsideRefreshScope(),
                ...(!params.recipient ? { mainSnapshot: null } : {}),
            });
            return;
        }
        rows = parsed.rows;
        const version: unknown = json?.pendingVersion;
        if (parsed.complete && typeof version === 'number' && Number.isSafeInteger(version) && version >= 0) {
            snapshotVersion = version;
        }
    }
    if (!pendingSnapshotRepresentsAcceptedLocalIdsAfterCapture(refreshToken, rows)) return;

    const queued = rows
        .filter((r) => r.status !== 'discarded')
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt || a.localId.localeCompare(b.localId));
    // Older servers may still return the original send-as-new row. It remains persisted only
    // for idempotent retry and late-settlement evidence, not as user-visible discarded work.
    const discarded = rows
        .filter((r) => shouldExposePendingDeliveryInDiscardedHistoryV1(r.deliveryStatus))
        // A withdrawn Session notice is nobody's lost message. Home still lists it: the Session's host reads its status.
        .filter((r) => !(r.discardedReason === 'session_input_cancelled'
            && r.localId.startsWith(SESSION_FOLLOW_INPUT_LOCAL_ID_PREFIX_V1)))
        .sort((a, b) => (a.discardedAt ?? a.updatedAt) - (b.discardedAt ?? b.updatedAt));
    const state = storage.getState();
    const openedSession = state.sessions[sessionId];
    const scopedSession = openedSession && areServerProfileIdentifiersEquivalent(openedSession.serverId, params.outboxScope.serverId)
        ? openedSession : readSessionListRowForServerId(state.sessionListRowsByServerId, params.outboxScope.serverId, sessionId);
    const sessionContentBlocked = Boolean(scopedSession
        && readBlockedSessionContentAvailability(readSessionContentAvailability(scopedSession)));
    const pendingMessages: PendingMessage[] = [];
    for (const r of queued) {
        const decrypted = await readPendingRowDecryptedContent({
            row: r,
            sessionEncryption,
            sessionContentBlocked,
        });
        if (decrypted.kind !== 'ok') {
            const previous = decrypted.kind === 'loading'
                ? storage.getState().sessionPending[sessionId]?.messages.find(message => message.localId === r.localId
                    && message.source === 'server_pending' && message.updatedAt === r.updatedAt
                    && !message.pendingDecryption && !message.pendingDecryptFailure
                    && isPendingOutboxProjectionInScope(message, params.outboxScope)) : undefined;
            pendingMessages.push(withPendingDeliveryState(r, {
                ...(previous ?? decrypted.message),
                pendingOutboxScope: params.outboxScope,
            }));
            continue;
        }

        if (isSessionOpenRequestV1(decrypted.value)) {
            // A Resume isn't something the person wrote. It shows only while it can't start the Session, so that it can be taken away.
            if (r.deliveryStatus.status !== 'blocked' && !r.activationHoldReason) continue;
            pendingMessages.push(withPendingDeliveryState(r, {
                ...buildPendingUndecryptedMessage({ row: r, kind: 'decrypt_failed' }),
                displayText: t('session.pendingActivation.actions.resume'),
                pendingOutboxScope: params.outboxScope,
            }));
            continue;
        }
        const coerced = coercePendingUserTextRecord(decrypted.value);
        if (!coerced) {
            pendingMessages.push(withPendingDeliveryState(r, {
                ...buildPendingUndecryptedMessage({ row: r, kind: 'decrypt_failed' }),
                pendingOutboxScope: params.outboxScope,
            }));
            continue;
        }
        pendingMessages.push(withPendingDeliveryState(r, {
            id: r.localId,
            localId: r.localId,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            source: 'server_pending',
            pendingOutboxScope: params.outboxScope,
            text: coerced.text,
            displayText: coerced.displayText,
            rawRecord: coerced.rawRecord,
        }));
    }

    const discardedMessages: DiscardedPendingMessage[] = [];
    for (const r of discarded) {
        const decrypted = await readPendingRowDecryptedContent({
            row: r,
            sessionEncryption,
            sessionContentBlocked,
        });
        if (decrypted.kind !== 'ok') {
            discardedMessages.push({
                ...decrypted.message,
                pendingOutboxScope: params.outboxScope,
                ...(r.recipient ? { recipient: r.recipient } : {}),
                discardedAt: r.discardedAt ?? r.updatedAt,
                discardedReason: coerceDiscardReason(r.discardedReason),
                ...(r.failure ? { pendingFailure: r.failure } : {}),
            });
            continue;
        }

        if (isSessionOpenRequestV1(decrypted.value)) continue;
        const coerced = coercePendingUserTextRecord(decrypted.value);
        if (!coerced) {
            discardedMessages.push({
                ...buildPendingUndecryptedMessage({ row: r, kind: 'decrypt_failed' }),
                pendingOutboxScope: params.outboxScope,
                ...(r.recipient ? { recipient: r.recipient } : {}),
                discardedAt: r.discardedAt ?? r.updatedAt,
                discardedReason: coerceDiscardReason(r.discardedReason),
                ...(r.failure ? { pendingFailure: r.failure } : {}),
            });
            continue;
        }
        discardedMessages.push({
            id: r.localId,
            localId: r.localId,
            createdAt: r.createdAt,
            updatedAt: r.updatedAt,
            source: 'server_pending',
            pendingOutboxScope: params.outboxScope,
                ...(r.recipient ? { recipient: r.recipient } : {}),
            text: coerced.text,
            displayText: coerced.displayText,
            rawRecord: coerced.rawRecord,
            pendingSentWithLimitedAccess: r.sentWithLimitedAccess,
            discardedAt: r.discardedAt ?? r.updatedAt,
            discardedReason: coerceDiscardReason(r.discardedReason),
            ...(r.failure ? { pendingFailure: r.failure } : {}),
        });
    }

    // A snapshot that no longer lists a row is the RECEIPT for a materialization the server has
    // already made durable — the same transaction deleted the row and wrote the committed message.
    // Publishing it while that committed twin is still being read, decrypted, or held in the apply
    // coalescer retires the pending row with nothing to take its slot, and the transcript publishes
    // a frame carrying NEITHER row for the utterance. `SessionPendingMessagesRefresh` re-issues this
    // GET on every `pendingVersion` change, i.e. on the very body that announces the settlement, so
    // that race is the routine ordering rather than an exotic one. Settle first, then publish.
    await settleReceivedSessionMessages(sessionId);
    if (!await isRefreshScopeCurrent()) return;
    if (!pendingSnapshotRepresentsAcceptedLocalIdsAfterCapture(refreshToken, rows)) return;
    // Mapping the complete captured snapshot before consulting deletion tombstones
    // lets a concurrently failed DELETE restore its authoritative server row.
    pruneDeletedPendingLocalIdsProvenAbsent(params.outboxScope, sessionId, rows);
    const finalVisibleQueued = filterDeletedPendingRows(params.outboxScope, sessionId, queued);
    const finalVisibleQueuedLocalIds = new Set(finalVisibleQueued.map((row) => row.localId));
    const finalVisibleDiscarded = filterDeletedPendingRows(params.outboxScope, sessionId, discarded);
    const finalVisibleDiscardedLocalIds = new Set(finalVisibleDiscarded.map((row) => row.localId));
    const reconciled = (await reconcileServerPendingSnapshotWithLocalOutbound({
        sessionId,
        recipient: params.recipient,
        outboxScope: params.outboxScope,
        serverPendingRows: finalVisibleQueued,
        serverPendingMessages: pendingMessages.filter((message) =>
            typeof message.localId === 'string' && finalVisibleQueuedLocalIds.has(message.localId)),
        serverDiscardedMessages: discardedMessages.filter((message) =>
            typeof message.localId === 'string' && finalVisibleDiscardedLocalIds.has(message.localId)),
    }));
    if (!await isRefreshScopeCurrent()) return;
    if (!pendingSnapshotRepresentsAcceptedLocalIdsAfterCapture(refreshToken, rows)) return;
    const visible = withholdPendingRowsCommittedAfterSnapshotCapture(sessionId, refreshToken, reconciled);
    const rowsByLocalId = new Map(rows.map((row) => [row.localId, row]));
    const takenLocalIds = refreshToken.skipHttpRead || snapshotVersion === null ? []
        : [...refreshToken.acceptedLocalIdsWithoutTranscriptTwinAtCapture].filter((localId) => !rowsByLocalId.has(localId));
    for (const localId of takenLocalIds) storage.getState().removePendingMessage(sessionId, localId);
    const latest = storage.getState().sessionPending[sessionId];
    const previousActorsByLocalId = new Map(
        [...(latest?.messages ?? []), ...(latest?.discarded ?? [])]
            .filter((message) => isPendingOutboxProjectionInScope(message, params.outboxScope)
                && isPendingMessageForRecipient(message, params.recipient))
            .map((message) => [message.localId ?? message.id, message] as const),
    );
    for (const message of [...visible.messages, ...visible.discarded]) {
        if (message.source !== 'server_pending' || !isPendingOutboxProjectionInScope(message, params.outboxScope)) continue;
        const localId = message.localId ?? message.id;
        const row = rowsByLocalId.get(localId);
        if (!row) continue;
        applyTranscriptAccountActorMetadata(message, previousActorsByLocalId.get(localId));
        applyTranscriptAccountActorMetadata(message, row);
    }
    storage.getState().applyPendingSnapshot(sessionId, {
        messages: [
            ...(latest?.messages ?? []).filter(isOutsideRefreshScope),
            ...visible.messages.filter((message) => !takenLocalIds.includes(message.localId ?? message.id)),
        ],
        discarded: [
            ...(latest?.discarded ?? []).filter(isOutsideRefreshScope),
            ...visible.discarded,
        ],
        ...(!params.recipient ? {
            mainSnapshot: snapshotVersion !== null
                && !pendingMessages.some(message => message.pendingDecryption || message.pendingDecryptFailure)
                && !discardedMessages.some(message => message.pendingDecryption || message.pendingDecryptFailure)
                ? { scope: params.outboxScope, version: snapshotVersion }
                : null,
        } : {}),
    });
    } catch (error) {
        // The same exact-scope/token owner publishes failure without claiming a
        // snapshot loaded or discarding retained content. Run reads do not settle main hydration.
        if (!params.recipient && await isRefreshScopeCurrent()) storage.getState().setPendingReadState(sessionId, 'error');
        throw error;
    } finally {
        if (latestPendingSnapshotRefreshByScopedSession.get(refreshKey) === refreshToken) {
            latestPendingSnapshotRefreshByScopedSession.delete(refreshKey);
        }
    }
}

export function enqueuePendingMessageV2(
    params: Parameters<typeof enqueuePendingMessageV2Owned>[0],
): ReturnType<typeof enqueuePendingMessageV2Owned> {
    const localId = params.localId === undefined ? randomUUID() : params.localId;
    const identityKey = pendingOutboxProjectionIdentityKey({
        sessionId: params.sessionId,
        localId,
        outboxScope: params.outboxScope,
    });
    const existing = inFlightPendingEnqueueByProjectionIdentity.get(identityKey);
    const normalizedRecipient = params.recipient ? normalizeParticipantRecipientRoutingIdentityV1(params.recipient) : undefined;
    const recipient = normalizedRecipient?.kind === 'execution_run' ? normalizedRecipient : undefined;
    if (params.hostAdmissionOrigin === 'file_review_note' && params.serverWireMode !== 'pending_input_v5') {
        return Promise.reject(createPendingServerUpgradeRequiredError());
    }
    if (params.requestedAction?.kind === 'reset_start') {
        if (recipient || params.deliveryMode || params.resumeWhenAvailable) return Promise.reject(createPendingTargetConflictError());
        if (params.serverWireMode !== 'pending_input_v4' && params.serverWireMode !== 'pending_input_v5') return Promise.reject(createPendingServerUpgradeRequiredError());
    }
    if (existing) {
        if (!isPendingMessageForRecipient(existing, recipient)) return Promise.reject(createPendingTargetConflictError());
        return existing.operation;
    }

    const operation = enqueuePendingMessageV2Owned({ ...params, localId });
    inFlightPendingEnqueueByProjectionIdentity.set(identityKey, { recipient, operation });
    const clear = (): void => {
        if (inFlightPendingEnqueueByProjectionIdentity.get(identityKey)?.operation === operation) {
            inFlightPendingEnqueueByProjectionIdentity.delete(identityKey);
        }
    };
    void operation.then(clear, clear);
    return operation;
}

export type PendingMessageEnqueueResultV2 = Readonly<{
    localId: string;
    accepted: boolean;
    didWrite?: boolean;
    cancelled?: true;
    terminal?: true;
    settled?: true;
    externalHandoffClaimed?: true;
    pendingActivationAuthorization?: PendingActivationAuthorizationV1;
    /** Original enqueue failure; internal only, never a persistence verdict. */
    failure?: unknown;
}>;

type PendingEnqueueCommitOutcome = Readonly<{
    committed: boolean;
    cancelled: boolean;
    alreadySettled?: boolean;
    wireIndeterminate?: true;
    didWrite?: boolean;
    terminal?: boolean;
    pendingActivationAuthorization?: PendingActivationAuthorizationV1;
}>;

async function enqueuePendingMessageV2Owned(params: {
    sessionId: string;
    /** Full Session facts acquired from outboxScope's Home without mounting it. */
    session?: Session;
    recipient?: ParticipantRecipientV1;
    targetMachineId?: string;
    text: string;
    /** Already approved user input, opened and admitted through this same Pending owner. */
    initialContent?: StrictSessionStoredMessageContentEnvelope;
    displayText?: string;
    localId?: string;
    deliveryMode?: 'external_handoff';
    encryption: PendingQueueEncryption | null;
    wakeProofCredentials?: AuthCredentials | null;
    metaOverrides?: Record<string, unknown>;
    hostAdmissionOrigin?: SessionMessageHostAdmissionOrigin;
    /** The models this sender may run; the message runs on the first allowed one when needed. */
    allowedModels?: readonly ProviderBoundModelRef[] | null;
    allowedPermissionModes?: readonly PermissionMode[] | null;
    inheritSessionExecutionOptions?: boolean;
    fetchArtifactWithBody?: (artifactId: string) => Promise<DecryptedArtifact | null>;
    updateArtifact?: (artifact: DecryptedArtifact) => void;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    onLocalPendingProjectionCreated?: (event: Readonly<{ localId: string }>) => void;
    outboxScope: ServerAccountScope;
    serverWireMode: PendingInputServerWireMode;
    requestedAction?: PendingRequestedActionV1;
    resumeWhenAvailable?: boolean;
    accountLifetime?: ServerAccountScopeLifetime;
    signal?: AbortSignal;
    isCurrent?: () => boolean | Promise<boolean>;
}): Promise<PendingMessageEnqueueResultV2> {
    const { sessionId, encryption, request } = params;
    let displayText = params.displayText;
    let text = params.text;
    const normalizedRecipient = params.recipient ? normalizeParticipantRecipientRoutingIdentityV1(params.recipient) : undefined;
    const recipient = normalizedRecipient?.kind === 'execution_run' ? normalizedRecipient : undefined;
    if (recipient && params.serverWireMode !== 'pending_input_v3' && params.serverWireMode !== 'pending_input_v4' && params.serverWireMode !== 'pending_input_v5') {
        throw createPendingTargetUpdateRequiredError();
    }
    if (recipient && params.deliveryMode) throw createPendingTargetConflictError();
    let metaOverrides = params.recipient ? withParticipantRecipientV1(params.metaOverrides ?? {}, params.recipient) : params.metaOverrides;
    if (!recipient && readParticipantRecipientRoutingIdentityV1(metaOverrides)?.kind === 'execution_run') {
        throw createPendingTargetConflictError();
    }
    const outboxScope = params.outboxScope;
    assertValidPendingMessageId(params.localId ?? '');

    const isActiveScope = () => areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope);
    const session = params.session ?? (isActiveScope() ? storage.getState().sessions[sessionId] : undefined);
    if (!session || session.id !== sessionId
        || (params.session ? session.serverId !== outboxScope.serverId : session.serverId && session.serverId !== outboxScope.serverId)) {
        throw new Error(`Session ${sessionId} not found in storage`);
    }
    const ownerMetadata = readSessionOwnerMetadataView(session);
    const correspondence = SessionCreationCorrespondenceV1ReadSchema.safeParse(ownerMetadata?.sessionCreationCorrespondenceV1);
    // Creation correspondence describes birth, not the Machine serving a resumed Session.
    const ordinaryMachineId = params.deliveryMode === 'external_handoff' ? undefined
        : resolveSessionMachineId(ownerMetadata)
            ?? (correspondence.success ? correspondence.data.recipe.execution.machineId : undefined);
    if (!recipient && ordinaryMachineId && params.targetMachineId && ordinaryMachineId !== params.targetMachineId) {
        throw createPendingTargetConflictError();
    }
    const targetMachineId = params.deliveryMode === 'external_handoff' ? undefined
        : recipient ? params.targetMachineId : ordinaryMachineId ?? params.targetMachineId;
    const requestedLocalId = readPendingLocalId(params.localId);
    const localId = requestedLocalId ?? randomUUID();
    // A review note or an approval's answer waits for the next turn; neither starts work a person would see.
    const showsThinking = () => !recipient && isActiveScope() && params.hostAdmissionOrigin !== 'file_review_note'
        && !isApprovalResultLocalIdV1(localId);
    let existingOutboxRow: PersistedPendingOutboxMessage | null;
    try {
        existingOutboxRow = requestedLocalId !== null
            ? await findPendingOutboxMessage(sessionId, requestedLocalId, outboxScope)
            : null;
    } catch (error) {
        if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
        throw error;
    }
    if (existingOutboxRow && !isPendingMessageForRecipient(existingOutboxRow.request, recipient)) {
        throw createPendingTargetConflictError();
    }
    const effectiveRequestedAction = existingOutboxRow
        ? readPendingEnqueueRequestedAction(existingOutboxRow.request.body)
        : (params.requestedAction ?? DEFAULT_PENDING_REQUESTED_ACTION_V1);
    if (effectiveRequestedAction?.kind === 'reset_start' && params.serverWireMode !== 'pending_input_v4' && params.serverWireMode !== 'pending_input_v5') {
        throw createPendingServerUpgradeRequiredError();
    }
    if (existingOutboxRow && isPendingOutboxMessageQuarantined(existingOutboxRow)) {
        // sessionPending is the mounted active-Home projection. Preserve the
        // remote Home's durable quarantine, but never paint it into a different
        // active Home that happens to use the same bare Session id.
        if (isActiveScope()) upsertPendingOutboxQuarantineDiagnostic(existingOutboxRow, outboxScope);
        if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
        throw new Error('Persisted pending outbox row is quarantined');
    }
    if (recipient && !existingOutboxRow && !params.targetMachineId) throw createPendingTargetUpdateRequiredError();
    const sessionEncryptionMode: 'e2ee' | 'plain' = session.encryptionMode === 'plain' ? 'plain' : 'e2ee';
    let initialRawRecord: Extract<RawRecord, { role: 'user' }> | undefined;
    if (!existingOutboxRow && params.initialContent !== undefined) {
        const content = StrictSessionStoredMessageContentEnvelopeSchema.parse(params.initialContent);
        if ((sessionEncryptionMode === 'plain') !== (content.t === 'plain')) {
            throw Object.assign(new Error('Session input envelope does not match its encryption mode'), {
                code: 'session_message_encryption_mode_mismatch',
            });
        }
        let opened: unknown;
        if (content.t === 'plain') {
            opened = content.v;
        } else {
            const sessionEncryption = await encryption?.getSessionEncryption(sessionId);
            if (!sessionEncryption?.decryptRaw) throw createSessionEncryptionUnavailableError(sessionId);
            opened = await sessionEncryption.decryptRaw(content.c);
        }
        const initial = coercePendingUserTextRecord(opened);
        if (!initial || initial.rawRecord.role !== 'user') throw new Error('Initial Pending input is not a valid user message');
        initialRawRecord = initial.rawRecord;
        text = initial.text;
        displayText = initial.displayText;
        metaOverrides = initialRawRecord.meta;
        if (readParticipantRecipientRoutingIdentityV1(metaOverrides)?.kind === 'execution_run') {
            throw createPendingTargetConflictError();
        }
    }
    const composerAdmissionOptions = {
        serverId: outboxScope.serverId,
        ...(params.accountLifetime ? { accountLifetime: params.accountLifetime } : {}),
    };
    let prepared: Extract<SessionPendingMessageComposerAdmissionPrepareResponseV1, { ok: true }> | undefined;
    const isComposerAdmissionCurrent = async (): Promise<boolean> => params.accountLifetime?.isCurrent() !== false
        && (!params.isCurrent || await params.isCurrent());
    const abandonPrepared = async (): Promise<void> => {
        if (!prepared?.sessionMediaCleanup) return;
        try {
            if (!await isComposerAdmissionCurrent()) return;
            await abandonPendingMessageComposerAdmission(sessionId, {
                sessionId, localId, structuredInput: prepared.structuredInput,
                stagedMediaHandles: prepared.stagedMediaHandles,
                ...(prepared.stagedMediaReleaseIntents ? { stagedMediaReleaseIntents: prepared.stagedMediaReleaseIntents } : {}),
                sessionMediaCleanup: prepared.sessionMediaCleanup,
            }, composerAdmissionOptions);
        } catch (error) {
            log.log(`Pending Composer preparation cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    };
    if (!existingOutboxRow && (hasRawComposerAttachmentSelectionV1(metaOverrides) || hasRawSessionAttachmentSelectionV1(metaOverrides))) {
        const response = await preparePendingMessageComposerAdmission(sessionId, {
            localId, text,
            structuredInput: RawIngressStructuredInputV1Schema.parse(metaOverrides?.[HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]),
        }, { ...composerAdmissionOptions, signal: params.signal });
        if (!response.ok) throw Object.assign(new Error(response.error), { code: response.errorCode });
        prepared = response;
        if (params.isCurrent && !await params.isCurrent()) {
            await abandonPrepared();
            throw Object.assign(new Error('Session Account authority is unavailable'), { code: 'session_account_scope_retired' });
        }
        text = prepared.text;
        metaOverrides = { ...metaOverrides, [HAPPIER_STRUCTURED_INPUT_METADATA_KEY_V1]: prepared.structuredInput };
    }
    if (showsThinking()) {
        storage.getState().markSessionOptimisticThinking(sessionId);
    }
    const effectiveDeliveryMode = existingOutboxRow
        ? readPendingEnqueueDeliveryMode(existingOutboxRow.request.body)
        : params.deliveryMode;
    const { rawRecord, acceptedComposerAdmission } = await (async () => {
        try {
            const settings = isActiveScope() ? storage.getState().settings : settingsParse(loadAccountSettings(outboxScope).settings);
            const candidateRawRecord: unknown = existingOutboxRow?.rawRecord ?? (initialRawRecord
                ? { ...initialRawRecord, content: { ...initialRawRecord.content, text }, meta: metaOverrides }
                : buildOutgoingUserTextRecord({
                text,
                displayText,
                permissionMode: session.permissionMode || 'default',
                agentId: resolveAgentIdFromSessionMetadata(readSessionOwnerMetadataView(session)),
                modelMode: session.modelMode,
                settings,
                session,
                metaOverrides,
                hostAdmissionOrigin: params.hostAdmissionOrigin,
                allowedModels: params.allowedModels,
                allowedPermissionModes: params.allowedPermissionModes,
                inheritSessionExecutionOptions: params.inheritSessionExecutionOptions,
            }));
            const parsed = OutgoingUserTextRecordSchema.safeParse(candidateRawRecord);
            const authored = parsed.success && parsed.data.role === 'user' ? parsed.data : null;
            const rawRecord = authored && !existingOutboxRow
                ? withSealedGitIdentity(authored, { session, accountId: outboxScope.accountId, localId, settings }) : authored;
            if (!rawRecord && !existingOutboxRow) {
                throw new Error('Persisted pending outbox projection is invalid');
            }
            if (prepared && rawRecord) {
                const admitted = buildPreparedPendingComposerRecord(rawRecord, sessionId, localId, prepared);
                return { rawRecord: admitted.rawRecord, acceptedComposerAdmission: admitted.accepted };
            }
            return { rawRecord, acceptedComposerAdmission: undefined };
        } catch (error) {
            await abandonPrepared();
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw error;
        }
    })();
    const canonicalText = existingOutboxRow?.text ?? text;
    const canonicalDisplayText = existingOutboxRow?.displayText ?? displayText;
    const createdAt = existingOutboxRow?.createdAt ?? nowServerMs();
    const updatedAt = createdAt;

    const authoritativeServerProjection = existingOutboxRow
        ? storage.getState().sessionPending[sessionId]?.messages?.find((message) =>
            (message.id === localId || message.localId === localId)
            && message.source === 'server_pending'
            && isPendingOutboxProjectionInScope(message, outboxScope)
        )
        : null;
    const existingScopedOutboxProjection = existingOutboxRow
        ? findPendingOutboxProjection(sessionId, localId, outboxScope)
        : null;
    let createdLocalProjection = false;
    const composerProjection = !authoritativeServerProjection && !existingScopedOutboxProjection
        ? findComposerPendingProjection(sessionId, localId, recipient, outboxScope)
        : undefined;
    // A visitor has a Session composer without an active Home profile. The attributed
    // composer row is replaced by the outbox row so only the enqueue receipt can accept it.
    if (!authoritativeServerProjection && !existingScopedOutboxProjection && (composerProjection?.accountActor || isActiveScope())) {
        const preferredProjectionId = composerProjection?.id;
        const occupiedProjectionIds = collectOccupiedPendingCollectionIds(sessionId);
        if (preferredProjectionId) occupiedProjectionIds.delete(preferredProjectionId);
        const projection: PendingMessage | null = existingOutboxRow
            ? buildPendingOutboxProjection(existingOutboxRow, outboxScope, occupiedProjectionIds, preferredProjectionId)
            : rawRecord
                ? ({
                    ...buildLocalOutboundPendingUserMessage({
                        localId,
                        createdAt,
                        updatedAt,
                        deliveryStatus: 'queued' as const,
                        pendingOutboxScope: outboxScope,
                        pendingOutboxOperation: 'enqueue' as const,
                        text: canonicalText,
                        displayText: canonicalDisplayText,
                        rawRecord,
                    }),
                    ...(recipient ? { recipient } : {}),
                    id: allocatePendingProjectionId({
                        preferredProjectionId,
                        primaryProjectionId: localId,
                        fallbackProjectionId: `pending-outbox:${pendingOutboxProjectionIdentityKey({
                            sessionId,
                            localId,
                            outboxScope,
                        })}`,
                        occupiedProjectionIds,
                    }),
                    ...(effectiveRequestedAction
                        ? { pendingRequestedAction: effectiveRequestedAction }
                        : { pendingRequestedActionMalformed: true as const }),
                } satisfies PendingMessage)
                : null;
        if (projection) {
            storage.getState().upsertPendingMessage(sessionId, projection);
            occupiedProjectionIds.add(projection.id);
            createdLocalProjection = true;
        }
    }

    let hasDurableOutboxCustody = existingOutboxRow !== null;
    let serverCommitMayExist = false;
    try {
        if (existingOutboxRow && effectiveRequestedAction === null) {
            throw new Error('Persisted pending requested action is unsupported');
        }
        const outcome = await runPendingEnqueueCommitInOrder<PendingEnqueueCommitOutcome>(outboxScope, sessionId, async () => {
            const sessionEncryption = existingOutboxRow || sessionEncryptionMode === 'plain'
                ? null
                : await encryption?.getSessionEncryption(sessionId);
            if (!existingOutboxRow && sessionEncryptionMode === 'e2ee' && !sessionEncryption) {
                throw createSessionEncryptionUnavailableError(sessionId);
            }
            const currentExistingOutboxRow = existingOutboxRow
                ? (await findPendingOutboxMessage(sessionId, localId, outboxScope))
                : null;
            if (existingOutboxRow && !currentExistingOutboxRow) {
                return { committed: false, cancelled: false, alreadySettled: true };
            }
            const savedOutboxRow = currentExistingOutboxRow ?? (await savePendingOutboxMessage({
                sessionId,
                localId,
                createdAt,
                text: canonicalText,
                displayText: canonicalDisplayText,
                rawRecord: rawRecord!,
                request: {
                    v: 1,
                    ...(recipient ? { recipient } : {}),
                    body: JSON.stringify(await buildPendingEnqueueWriteBody({
                        sessionId, localId, rawRecord: rawRecord!, sessionEncryptionMode, sessionEncryption,
                        session, outboxScope, wakeProofCredentials: recipient || effectiveDeliveryMode
                            || params.hostAdmissionOrigin === 'file_review_note' ? undefined : params.wakeProofCredentials,
                        recipient, targetMachineId,
                        deliveryMode: effectiveDeliveryMode,
                        requestedAction: effectiveRequestedAction ?? DEFAULT_PENDING_REQUESTED_ACTION_V1,
                        ...(params.hostAdmissionOrigin === 'file_review_note' ? { nextTurnNote: 'file_review_note.v1' as const } : {}),
                        ...(params.resumeWhenAvailable !== undefined ? { resumeWhenAvailable: params.resumeWhenAvailable } : {}),
                    })),
                },
            }, outboxScope));
            hasDurableOutboxCustody = true;
            if (createdLocalProjection) params.onLocalPendingProjectionCreated?.({ localId });
            let outboxRow = savedOutboxRow;
            if (isPendingCancellationRequested(outboxScope, sessionId, localId)) {
                (await markPendingOutboxMessageCancelRequested(sessionId, localId, outboxScope));
                outboxRow = (await findPendingOutboxMessage(sessionId, localId, outboxScope)) ?? savedOutboxRow;
            }
            if (outboxRow.operation === 'cancel') {
                await completePendingOutboxCancellationIfRequested({ sessionId, localId, outboxScope, request });
                return { committed: false, cancelled: true };
            }

            const wireBody = serializePersistedPendingEnqueueForServerWire(
                outboxRow.request,
                params.serverWireMode,
            );
            if (wireBody === null) {
                return { committed: false, cancelled: false, wireIndeterminate: true };
            }

            serverCommitMayExist = true;
            const response = await request(pendingQueuePath(sessionId, outboxRow.request.recipient), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: wireBody,
            });
            if (!response.ok) {
                serverCommitMayExist = false;
                await throwPendingEnqueueResponseError(response, recipient);
            }
            const recordAcceptance = capturePendingSnapshotAcceptance(outboxScope, sessionId, outboxRow.request.recipient);
            const payload = await response.json().catch(() => null) as unknown;
            assertPendingTargetAcknowledgement(payload, outboxRow.request.recipient);
            let didWrite: boolean | undefined;
            if (params.serverWireMode === 'pending_input_v1' || params.serverWireMode === 'pending_input_v3' || params.serverWireMode === 'pending_input_v4' || params.serverWireMode === 'pending_input_v5') {
                didWrite = assertCurrentServerPendingEnqueueResponse({
                    payload,
                    localId,
                    requestedAction: effectiveRequestedAction ?? DEFAULT_PENDING_REQUESTED_ACTION_V1,
                });
            } else if (params.serverWireMode === 'released_server_v0_2_1'
                && !isReleasedServerV021PendingEnqueueResponse(payload, localId)) {
                    throw new Error('Released server returned an invalid Pending enqueue acknowledgement');
            }
            // Validate exact server custody before retiring the outbox, and record only against
            // the recipient's read captured at HTTP success, never one started during validation.
            recordAcceptance(localId);
            applyPendingAcknowledgementActor(sessionId, localId, outboxScope, payload);
            const terminal = isPlainObject(payload) && payload.terminal === true;
            if (effectiveDeliveryMode === 'external_handoff') {
                const pending = isPlainObject(payload) && isPlainObject(payload.pending) ? payload.pending : null;
                const status = pending ? parsePendingDeliveryStatusV1(pending.deliveryStatus) : null;
                if (status?.status !== 'external_handoff') {
                    throw new Error('Server did not atomically claim external handoff');
                }
                markPendingOutboxProjectionExternalHandoffIfOwned(sessionId, localId, outboxScope);
            }
            const settlement = await settleAcknowledgedPendingEnqueue({ sessionId, localId, outboxScope, request });
            if (settlement !== 'accepted') {
                return { committed: true, cancelled: settlement === 'cancelled', alreadySettled: settlement === 'already_settled', didWrite };
            }
            if (effectiveDeliveryMode === 'external_handoff') {
                markPendingOutboxProjectionExternalHandoffIfOwned(sessionId, localId, outboxScope);
            } else if (rawRecord) {
                markPendingOutboxProjectionAcceptedIfOwned(
                    sessionId,
                    localId,
                    outboxScope,
                    rawRecord,
                    effectiveDeliveryMode === 'external_handoff' ? 'external_handoff' : undefined,
                );
            } else {
                removePendingOutboxProjectionIfOwned(sessionId, localId, outboxScope);
            }
            const authorization = !recipient && !effectiveDeliveryMode && !terminal && typeof didWrite === 'boolean'
                && isPlainObject(payload) && payload.pendingActivationAuthorization !== undefined
                ? PendingActivationAuthorizationV1Schema.safeParse(payload.pendingActivationAuthorization).data
                : undefined;
            return { committed: true, cancelled: false, terminal, didWrite,
                ...(authorization?.status === 'waiting' && authorization.requestId === localId
                    ? { pendingActivationAuthorization: authorization } : {}) };
        });

        if (acceptedComposerAdmission && outcome.committed && !outcome.cancelled) {
            try {
                if (await isComposerAdmissionCurrent()) {
                    await acceptPendingMessageComposerAdmission(sessionId, acceptedComposerAdmission, composerAdmissionOptions);
                }
            } catch (error) {
                // Enqueue acceptance is already authoritative; failed notification cannot undo its custody.
                log.log(`Pending Composer accepted settlement failed: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        if (outcome.alreadySettled === true) {
            removeLocalPendingOutboxProjectionsIfOwned(sessionId, localId, outboxScope);
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { localId, accepted: true, settled: true, ...(typeof outcome.didWrite === 'boolean' ? { didWrite: outcome.didWrite } : {}) };
        }

        if (outcome.cancelled) {
            await abandonPrepared();
            retirePendingProjectionAfterConfirmedCancellation(sessionId, localId, outboxScope);
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { localId, accepted: true, cancelled: true, ...(typeof outcome.didWrite === 'boolean' ? { didWrite: outcome.didWrite } : {}) };
        }

        if (outcome.wireIndeterminate === true) {
            (await setPendingMessageSendState(sessionId, localId, 'unconfirmed', outboxScope));
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { localId, accepted: false };
        }

        return {
            localId,
            accepted: true,
            ...(typeof outcome.didWrite === 'boolean' ? { didWrite: outcome.didWrite } : {}),
            ...(outcome.terminal ? { terminal: true as const } : {}),
            ...(outcome.pendingActivationAuthorization ? { pendingActivationAuthorization: outcome.pendingActivationAuthorization } : {}),
            ...(effectiveDeliveryMode === 'external_handoff' ? { externalHandoffClaimed: true as const } : {}),
        };
    } catch (e) {
        if (!hasDurableOutboxCustody) {
            await abandonPrepared();
            removePendingOutboxProjectionIfOwned(sessionId, localId, outboxScope);
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
        if (isTransientConnectivityError(e)) {
            (await setPendingMessageSendState(sessionId, localId, 'unconfirmed', outboxScope));
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return Object.defineProperty({ localId, accepted: false }, 'failure', { value: e });
        }
        if (serverCommitMayExist) {
            (await setPendingMessageSendState(sessionId, localId, 'unconfirmed', outboxScope));
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return Object.defineProperty({ localId, accepted: false }, 'failure', { value: e });
        }
        if (existingOutboxRow !== null) {
            (await setPendingMessageSendState(sessionId, localId, 'unconfirmed', outboxScope));
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
        if (isPendingCancellationRequested(outboxScope, sessionId, localId)) {
            if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
        try {
            await removePendingOutboxMessage(sessionId, localId, outboxScope, 'enqueue');
            removePendingOutboxProjectionIfOwned(sessionId, localId, outboxScope);
            await abandonPrepared();
        } catch {
            // Retain the known durable projection if retirement fails, and preserve the original send error.
        }
        if (showsThinking()) storage.getState().clearSessionOptimisticThinking(sessionId);
        throw e;
    }
}

export async function replayPersistedPendingOutboxForSession(
    sessionId: string,
    outboxScope: ServerAccountScope,
): Promise<string[]> {
    const persisted = (await loadPendingOutboxForSession(sessionId, outboxScope));
    if (persisted.length === 0) return [];
    const existing = storage.getState().sessionPending[sessionId]?.messages ?? [];
    const serverOwnedMessagesByLocalId = new Map(existing
        .filter((message) =>
            message.source === 'server_pending'
            && isPendingOutboxProjectionInScope(message, outboxScope))
        .map((message) => [message.localId ?? message.id, message]));
    const discardedServerOwnedLocalIds = new Set(
        (storage.getState().sessionPending[sessionId]?.discarded ?? [])
            .filter((message) =>
                message.source === 'server_pending'
                && isPendingOutboxProjectionInScope(message, outboxScope))
            .map((message) => message.localId ?? message.id),
    );
    const existingProjectionKeys = new Set(existing
        .filter((message) => isPendingOutboxProjectionInScope(message, outboxScope))
        .map((message) => pendingOutboxProjectionIdentityKey({
            sessionId,
            localId: message.localId ?? message.id,
            outboxScope,
        })));
    const occupiedProjectionIds = collectOccupiedPendingCollectionIds(sessionId);
    const localIdsNeedingRetry: string[] = [];
    for (const row of persisted) {
        if (isPendingOutboxMessageQuarantined(row)) {
            const projection = upsertPendingOutboxQuarantineDiagnostic(row, outboxScope);
            occupiedProjectionIds.add(projection.id);
            continue;
        }
        assertValidPendingMessageId(row.localId);
        if (row.operation === 'enqueue' && discardedServerOwnedLocalIds.has(row.localId)) {
            (await removePendingOutboxMessage(sessionId, row.localId, outboxScope, 'enqueue'));
            continue;
        }
        const serverMessage = serverOwnedMessagesByLocalId.get(row.localId);
        if (row.operation === 'enqueue' && serverMessage
            && shouldRetirePendingOutboxEnqueueForServerMessage(row, serverMessage)) {
            (await removePendingOutboxMessage(sessionId, row.localId, outboxScope, 'enqueue'));
            continue;
        }
        const existingProjection = findPendingOutboxProjection(sessionId, row.localId, outboxScope);
        if (existingProjection?.sendState !== 'failed') {
            localIdsNeedingRetry.push(row.localId);
        }
        const projectionKey = pendingOutboxProjectionIdentityKey({ sessionId, localId: row.localId, outboxScope });
        if (existingProjectionKeys.has(projectionKey)) continue;
        const preferredProjectionId = findComposerPendingProjection(sessionId, row.localId, row.request.recipient, outboxScope)?.id;
        if (preferredProjectionId) occupiedProjectionIds.delete(preferredProjectionId);
        const projection = buildPendingOutboxProjection(row, outboxScope, occupiedProjectionIds, preferredProjectionId);
        storage.getState().upsertPendingMessage(sessionId, projection);
        occupiedProjectionIds.add(projection.id);
    }
    return localIdsNeedingRetry;
}

export async function retryPendingOutboxOperationV2(params: {
    sessionId: string;
    localId: string;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    serverWireMode: PendingInputServerWireMode;
    isCurrent?: () => boolean;
}): Promise<Readonly<{
    accepted: boolean;
    /** Home holds this id under another envelope and the text didn't prove arrival: stays unconfirmed, no more retries. */
    arrivalUnproven?: true;
}>> {
    const { sessionId, localId, request } = params;
    const outboxScope = params.outboxScope;
    const isActiveScope = () => areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope);
    assertValidPendingMessageId(localId);
    const persisted = (await findPendingOutboxMessage(sessionId, localId, outboxScope));
    if (!persisted) return { accepted: true };
    if (isPendingOutboxMessageQuarantined(persisted)) {
        throw new Error('Persisted pending outbox row is quarantined');
    }
    const pendingLocalId = persisted.localId;
    const existing = findPendingOutboxProjection(sessionId, pendingLocalId, outboxScope);
    const parsed = OutgoingUserTextRecordSchema.safeParse(persisted.rawRecord);
    const auxiliaryRawRecord = parsed.success && parsed.data.role === 'user' ? parsed.data : null;
    const deliveryMode = readPendingEnqueueDeliveryMode(persisted.request.body);
    const requestedAction = readPendingEnqueueRequestedAction(persisted.request.body);
    let serverCommitMayExist = false;

    try {
        if (requestedAction === null) {
            throw new Error('Persisted pending requested action is unsupported');
        }
        const outcome = await runPendingEnqueueCommitInOrder(outboxScope, sessionId, async () => {
            if (isPendingCancellationRequested(outboxScope, sessionId, pendingLocalId)) {
                (await markPendingOutboxMessageCancelRequested(sessionId, pendingLocalId, outboxScope));
            }
            const current = (await findPendingOutboxMessage(sessionId, pendingLocalId, outboxScope));
            if (current?.operation === 'cancel') {
                await completePendingOutboxCancellationIfRequested({
                    sessionId,
                    localId: pendingLocalId,
                    outboxScope,
                    request,
                });
                return { committed: false, cancelled: true };
            }
            if (!current) return { committed: false, cancelled: false, alreadySettled: true };

            const wireBody = serializePersistedPendingEnqueueForServerWire(
                current.request,
                params.serverWireMode,
            );
            if (wireBody === null) {
                return { committed: false, cancelled: false, wireIndeterminate: true };
            }

            const response = await request(pendingQueuePath(sessionId, current.request.recipient), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: wireBody,
            });
            if (!response.ok) {
                try {
                    await throwPendingEnqueueResponseError(response, current.request.recipient);
                } catch (error) {
                    if (!isPlainObject(error) || error.code !== 'session_input_idempotency_conflict') throw error;
                    // An earlier try may have reached Home by another route. Not readable now proves nothing.
                    const arrival = await readConflictingSessionMessageArrival({ scope: outboxScope, sessionId, localId: pendingLocalId,
                        message: auxiliaryRawRecord?.content.type === 'text' ? auxiliaryRawRecord.content.text : persisted.text,
                        isCurrent: params.isCurrent ?? (() => true) }).catch(() => 'absent' as const);
                    if (arrival !== 'arrived') return { committed: false, cancelled: false, arrivalUnproven: true };
                    const settlement = await settleAcknowledgedPendingEnqueue({ sessionId, localId: pendingLocalId, outboxScope, request });
                    // The transcript already holds this message, so its queue row has nothing left to say.
                    return { committed: true, cancelled: settlement === 'cancelled', alreadySettled: settlement !== 'cancelled' };
                }
            }
            serverCommitMayExist = true;
            const recordAcceptance = capturePendingSnapshotAcceptance(outboxScope, sessionId, current.request.recipient);
            const payload = await response.json().catch(() => null) as unknown;
            assertPendingTargetAcknowledgement(payload, current.request.recipient);
            if (params.serverWireMode === 'pending_input_v1' || params.serverWireMode === 'pending_input_v3' || params.serverWireMode === 'pending_input_v4' || params.serverWireMode === 'pending_input_v5') {
                assertCurrentServerPendingEnqueueResponse({
                    payload,
                    localId: pendingLocalId,
                    requestedAction,
                });
            } else if (params.serverWireMode === 'released_server_v0_2_1'
                && !isReleasedServerV021PendingEnqueueResponse(payload, pendingLocalId)) {
                    throw new Error('Released server returned an invalid Pending enqueue acknowledgement');
            }
            // The replay POST is an acknowledgement exactly like the initial enqueue above, and is
            // recorded at the response for the same reason: every branch below reads LOCAL custody,
            // and each of their early returns is downstream of the fact the server already stated.
            recordAcceptance(pendingLocalId);
            applyPendingAcknowledgementActor(sessionId, pendingLocalId, outboxScope, payload);
            const terminal = isPlainObject(payload) && payload.terminal === true;
            if (deliveryMode === 'external_handoff') {
                const pending = isPlainObject(payload) && isPlainObject(payload.pending) ? payload.pending : null;
                const status = pending ? parsePendingDeliveryStatusV1(pending.deliveryStatus) : null;
                if (status?.status !== 'external_handoff') {
                    throw new Error('Server did not retain external handoff');
                }
                markPendingOutboxProjectionExternalHandoffIfOwned(
                    sessionId,
                    pendingLocalId,
                    outboxScope,
                );
            }
            const settlement = await settleAcknowledgedPendingEnqueue({ sessionId, localId: pendingLocalId, outboxScope, request });
            if (settlement !== 'accepted') {
                return { committed: true, cancelled: settlement === 'cancelled', alreadySettled: settlement === 'already_settled' };
            }
            const acknowledgedExternalHandoff = (storage.getState().sessionPending[sessionId]?.messages ?? []).some(
                (message) =>
                    message.source === 'server_pending'
                    && message.pendingDeliveryStatus === 'external_handoff'
                    && isPendingOutboxProjectionForIdentity(message, {
                        sessionId,
                        localId: pendingLocalId,
                        outboxScope,
                    }),
            );
            if (acknowledgedExternalHandoff) {
                removeLocalPendingOutboxProjectionsIfOwned(sessionId, pendingLocalId, outboxScope);
            } else if (deliveryMode === 'external_handoff') {
                if (markPendingOutboxProjectionExternalHandoffIfOwned(sessionId, pendingLocalId, outboxScope)) {
                    if (isActiveScope()) storage.getState().markSessionOptimisticThinking(sessionId);
                }
            } else if (auxiliaryRawRecord) {
                if (markPendingOutboxProjectionAcceptedIfOwned(
                    sessionId,
                    pendingLocalId,
                    outboxScope,
                    auxiliaryRawRecord,
                ) && !persisted.request.recipient) {
                    if (isActiveScope()) storage.getState().markSessionOptimisticThinking(sessionId);
                }
            } else {
                removePendingOutboxProjectionIfOwned(sessionId, pendingLocalId, outboxScope);
            }
            return { committed: true, cancelled: false };
        });

        if (outcome.alreadySettled === true) {
            removeLocalPendingOutboxProjectionsIfOwned(sessionId, pendingLocalId, outboxScope);
            if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { accepted: true };
        }

        if (outcome.cancelled) {
            (await removePendingOutboxMessage(sessionId, pendingLocalId, outboxScope, 'enqueue'));
            retirePendingProjectionAfterConfirmedCancellation(sessionId, pendingLocalId, outboxScope);
            if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { accepted: true };
        }

        if (outcome.wireIndeterminate === true || outcome.arrivalUnproven === true) {
            (await setPendingMessageSendState(sessionId, pendingLocalId, 'unconfirmed', outboxScope));
            if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { accepted: false, ...(outcome.arrivalUnproven ? { arrivalUnproven: true as const } : {}) };
        }

        return { accepted: true };
    } catch (e) {
        if (serverCommitMayExist) {
            (await setPendingMessageSendState(sessionId, pendingLocalId, 'unconfirmed', outboxScope));
            if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
            throw e;
        }
        if (isTransientConnectivityError(e)) {
            (await setPendingMessageSendState(sessionId, pendingLocalId, 'unconfirmed', outboxScope));
            if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
            return { accepted: false };
        }
        (await setPendingMessageSendState(sessionId, pendingLocalId, 'failed', outboxScope));
        if (existing && !persisted.request.recipient && isActiveScope()) storage.getState().clearSessionOptimisticThinking(sessionId);
        throw e;
    }
}

export async function updatePendingMessageV2(params: {
    sessionId: string;
    pendingId: string;
    text: string;
    /**
     * A changed daemon-prepared attachment snapshot gets one replacement
     * admission identity. The server rotates the existing row atomically.
     */
    replacementLocalId?: string;
    /** The complete current editable Composer semantic input; an empty envelope removes it. */
    structuredInput?: RawIngressStructuredInputV1 | HappierStructuredInputV1;
    /** Opaque daemon-produced staged-media handles; the canonical writer returns them only after PATCH acceptance. */
    preparedComposerAdmission?: PreparedPendingComposerAdmission;
    encryption: PendingQueueUpdateEncryption | null;
    wakeProofCredentials?: AuthCredentials | null;
    fetchArtifactWithBody?: (artifactId: string) => Promise<DecryptedArtifact | null>;
    updateArtifact?: (artifact: DecryptedArtifact) => void;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    /** Exact addressed Session snapshot; when present, ambient Session state is never authoritative. */
    session?: Session;
    /** Captured owner currentness, checked across every asynchronous mutation boundary. */
    isCurrent?: () => boolean | Promise<boolean>;
}): Promise<PendingMessageComposerAdmissionAcceptedFactV1 | undefined> {
    const { sessionId, pendingId, text, encryption, request } = params;
    const isOwnerCurrent = async (): Promise<boolean> => (
        !params.isCurrent || await params.isCurrent()
    );
    const assertCurrent = async (): Promise<void> => {
        if (!await isOwnerCurrent()) {
            throw new Error('Pending owner server-account scope changed');
        }
    };
    await assertCurrent();
    if (params.replacementLocalId !== undefined) {
        assertValidPendingMessageId(params.replacementLocalId);
    }
    const { target: resolvedTarget, localId, recipient } = (await resolvePendingMutationIdentity(
        sessionId,
        pendingId,
        params.outboxScope,
    ));
    await assertCurrent();

    const session = params.session ?? storage.getState().sessions[sessionId] ?? null;
    if (
        params.session
        && (
            session.id !== sessionId
            || !session.serverId
            || session.serverId !== params.outboxScope.serverId
        )
    ) {
        throw new Error('Pending owner Session does not match its server-account scope');
    }
    const sessionEncryptionMode: 'e2ee' | 'plain' = session?.encryptionMode === 'plain' ? 'plain' : 'e2ee';
    const sessionEncryption = sessionEncryptionMode === 'plain' ? null : await encryption?.getSessionEncryption(sessionId);
    if (sessionEncryptionMode === 'e2ee' && !sessionEncryption) {
        throw createSessionEncryptionUnavailableError(sessionId);
    }

    const existing = resolvedTarget;
    if (!existing) {
        throw new Error('Pending message not found');
    }
    if (params.session && !isPendingOutboxProjectionInScope(existing, params.outboxScope)) {
        throw new Error('Exact pending projection is unavailable for its server-account scope');
    }
    const retainedOutbox = (await findPendingOutboxMessage(sessionId, localId, params.outboxScope));
    await assertCurrent();
    if (retainedOutbox?.operation === 'cancel') {
        throw new Error('Pending cancellation is outstanding');
    }
    if (params.preparedComposerAdmission && params.structuredInput === undefined) {
        throw new Error('Pending Composer admission requires a canonical structured input');
    }
    let rawRecord: RawRecord = replacePendingEditStructuredInput((() => {
        if (existing.rawRecord) {
            const parsed = OutgoingUserTextRecordSchema.safeParse(existing.rawRecord);
            if (parsed.success && parsed.data.role === 'user' && parsed.data.content.type === 'text') {
                const record = parsed.data;
                const existingMeta = isPlainObject(record.meta) ? record.meta : {};
                const { appendSystemPrompt: _appendSystemPrompt, ...nextMeta } = existingMeta;
                return {
                    ...record,
                    content: { type: 'text', text },
                    meta: nextMeta,
                };
            }
        }

        const permissionMode = session?.permissionMode || 'default';
        const agentId = resolveAgentIdFromSessionMetadata(
            session ? readSessionOwnerMetadataView(session) : null,
        );
        const modelMode = session?.modelMode;

        return buildOutgoingUserTextRecord({
            text,
            displayText:
                existing.pendingDecryptFailure || existing.pendingDecryption
                    ? undefined
                    : (typeof existing.displayText === 'string' ? existing.displayText : undefined),
            permissionMode,
            agentId,
            modelMode,
            settings: storage.getState().settings,
            session,
        });
    })(), params.structuredInput, text);
    rawRecord = reauthorPendingEditDirectUiInput(rawRecord, {
        sessionId,
        localId,
        outboxScope: params.outboxScope,
    });

    let acceptedComposerAdmissionTemplate: PendingMessageComposerAdmissionAcceptedFactV1 | undefined;
    if (params.preparedComposerAdmission) {
        const admitted = buildPreparedPendingComposerRecord(rawRecord, sessionId, params.replacementLocalId ?? localId, params.preparedComposerAdmission);
        rawRecord = admitted.rawRecord;
        acceptedComposerAdmissionTemplate = admitted.accepted;
    }

    const replacementMutationFingerprint = params.replacementLocalId
        ? derivePendingMessageMutationFingerprintV1({
            sessionId,
            predecessorLocalId: localId,
            replacementLocalId: params.replacementLocalId,
            rawRecord,
            sessionEncryptionMode,
            sessionEncryption: sessionEncryption ?? null,
        })
        : undefined;

    const usageTimingV1 = projectUsageSessionMessageTimingV1({
        sessionId,
        message: { id: params.replacementLocalId ?? localId, localId: params.replacementLocalId ?? localId, content: rawRecord },
    });
    const namedRecord = withSealedGitIdentity(rawRecord, { session, accountId: params.outboxScope.accountId,
        localId: params.replacementLocalId ?? localId,
        settings: areServerAccountScopesEqual(getActiveServerAccountScope(), params.outboxScope)
            ? storage.getState().settings : settingsParse(loadAccountSettings(params.outboxScope).settings) });
    const storedRecord = await attachPendingWakeProof({ rawRecord: namedRecord, sessionEncryptionMode, sessionEncryption,
        localId: params.replacementLocalId ?? localId, session, outboxScope: params.outboxScope,
        wakeProofCredentials: recipient ? undefined : params.wakeProofCredentials });
    const writeBody = {
        usageTimingV1,
        ...(
        sessionEncryptionMode === 'plain'
            ? { content: { t: 'plain', v: storedRecord }, messageRole: 'user' }
            : { ciphertext: await sessionEncryption!.encryptRawRecord(storedRecord), messageRole: 'user' }
        ),
        ...(params.replacementLocalId
            ? {
                replacementLocalId: params.replacementLocalId,
                replacementMutationFingerprint,
            }
            : {}),
    };
    await assertCurrent();
    const updatedAt = nowServerMs();

    return await runPendingEnqueueCommitInOrder(params.outboxScope, sessionId, async () => {
        await assertCurrent();
        const beforePatch = (await findPendingOutboxMessage(sessionId, localId, params.outboxScope));
        await assertCurrent();
        if (beforePatch?.operation === 'cancel') throw new Error('Pending cancellation is outstanding');
        const response = await request(pendingMessagePath(sessionId, localId, recipient), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(writeBody),
        });
        if (!response.ok) {
            const rejection = await readPendingAdmissionRejectionError(response);
            if (rejection) throw rejection;
            await assertPendingResponseOk(response, 'Failed to update pending message');
        }
        const recordAcceptance = capturePendingSnapshotAcceptance(params.outboxScope, sessionId, recipient);
        invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
        // A replacement identity changes the server row's lookup key. Do not
        // update the local projection unless this exact response confirms it;
        // an older server that strips the new field must leave the editor
        // recoverable instead of silently splitting the row identity.
        let confirmedLocalId = localId;
        if (params.replacementLocalId) {
            const payload = await response.json().catch(() => null) as unknown;
            const responseLocalId = isPlainObject(payload)
                ? readPendingLocalId(payload.localId)
                : null;
            if (responseLocalId !== params.replacementLocalId) {
                throw new PendingMessageMutationProtocolUnsupportedError();
            }
            confirmedLocalId = responseLocalId;
        }
        const acceptedComposerAdmission = acceptedComposerAdmissionTemplate
            ? SessionPendingMessageComposerAdmissionAcceptedRequestV1Schema.parse({
                ...acceptedComposerAdmissionTemplate,
                localId: confirmedLocalId,
            })
            : undefined;
        // The PATCH is ITSELF an acknowledgement: a 2xx proves the server holds a pending row for
        // this localId, so a snapshot read issued BEFORE it cannot list that row and must not be
        // applied over it. BOTH facts are recorded here — at the RESPONSE — because both are facts
        // about the response rather than about whichever branch this client then takes. Every guard
        // below (an outstanding cancellation, a projection that vanished) returns on a PATCH that
        // already succeeded, so superseding beneath them would leave an in-flight pre-PATCH read
        // free to overwrite the write the server just accepted.
        recordAcceptance(confirmedLocalId);
        // Past that acceptance boundary a retired owner scope may only stop the
        // LOCAL projection — the write is already durable, and rejecting here
        // loses the Composer's one post-accept settlement and its prepared media.
        if (!await isOwnerCurrent()) return acceptedComposerAdmission;
        const afterPatch = (await findPendingOutboxMessage(sessionId, localId, params.outboxScope));
        // A 2xx is the durable acceptance boundary. A cancellation that began
        // while this PATCH was in flight still owns projection removal, but it
        // must not turn an accepted write into a rejection: callers need the
        // resolved outcome to run Composer post-accept settlement exactly once.
        if (afterPatch?.operation === 'cancel') return acceptedComposerAdmission;
        const currentProjection = revalidateResolvedPendingMutationTarget(
            sessionId,
            resolvedTarget,
            localId,
            params.outboxScope,
        );
        if (
            !currentProjection
            || currentProjection.pendingOutboxOperation === 'cancel'
            || isPendingCancellationRequested(params.outboxScope, sessionId, localId)
        ) return acceptedComposerAdmission;

        if (afterPatch?.operation === 'enqueue') {
            (await removePendingOutboxMessage(sessionId, localId, params.outboxScope, 'enqueue'));
        }
        if (!await isOwnerCurrent()) return acceptedComposerAdmission;
        storage.getState().upsertPendingMessage(sessionId, {
            ...currentProjection,
            ...(afterPatch?.operation === 'enqueue'
                ? {
                    deliveryStatus: 'accepted' as const,
                    sendState: undefined,
                    pendingOutboxOperation: undefined,
                }
                : {}),
            pendingDecryptFailure: undefined,
            pendingDecryption: undefined,
            ...(confirmedLocalId !== localId ? { localId: confirmedLocalId } : {}),
            text,
            updatedAt,
            rawRecord,
            displayText: currentProjection.pendingDecryptFailure || currentProjection.pendingDecryption ? undefined : currentProjection.displayText,
        });
        return acceptedComposerAdmission;
    });
}

export async function updatePendingRequestedActionV2(params: {
    sessionId: string;
    localId: string;
    requestedAction: PendingRequestedActionV1;
    resumeWhenAvailable?: boolean;
    serverWireMode?: PendingInputServerWireMode;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    /** Captured owner currentness; the local projection is this Home's alone. */
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<PendingResetStartSetResultV1> {
    if (params.requestedAction.kind === 'reset_start') {
        if (params.serverWireMode !== 'pending_input_v4' && params.serverWireMode !== 'pending_input_v5') throw createPendingServerUpgradeRequiredError();
        if (params.resumeWhenAvailable !== undefined) throw createPendingTargetConflictError();
    }
    const localId = params.localId;
    (await assertCanonicalPendingLocalIdTransportable(params.sessionId, localId, params.outboxScope));
    const { recipient } = await resolvePendingMutationIdentity(params.sessionId, localId, params.outboxScope);
    if (params.requestedAction.kind === 'reset_start' && recipient) throw createPendingTargetConflictError();
    let wireRequestedAction = params.requestedAction;
    let body: Record<string, unknown> = { requestedAction: wireRequestedAction };
    if (params.resumeWhenAvailable !== undefined) {
        if (params.serverWireMode === 'pending_input_v3' || params.serverWireMode === 'pending_input_v4' || params.serverWireMode === 'pending_input_v5') {
            body = {
                requestedAction: wireRequestedAction,
                resumeWhenAvailable: params.resumeWhenAvailable,
            };
        } else if (params.serverWireMode === 'pending_input_v1') {
            wireRequestedAction = params.resumeWhenAvailable
                ? { v: 1, kind: 'send_now' }
                : { v: 1, kind: 'enqueue' };
            body = { requestedAction: wireRequestedAction };
        } else {
            throw createPendingServerUpgradeRequiredError();
        }
    }
    const response = await params.request(`${pendingMessagePath(params.sessionId, localId, recipient)}/action`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (response.ok) {
        capturePendingSnapshotAcceptance(params.outboxScope, params.sessionId, recipient)(localId);
        invalidatePendingSnapshotRefresh(params.outboxScope, params.sessionId);
    }
    if (!response.ok) {
        await throwPendingAccessErrorIfNeeded(response);
    }
    const payload = await response.json().catch(() => null) as unknown;
    if (!response.ok) {
        const errorCode = isPlainObject(payload) && typeof payload.error === 'string'
            ? payload.error
            : undefined;
        throw Object.assign(
            new Error(`Failed to update pending action (${response.status})`),
            ...(errorCode ? [{ code: errorCode }] : []),
        );
    }
    const receipt = PendingResetStartSetResultV1Schema.safeParse(isPlainObject(payload)
        ? { didUpdate: payload.didUpdate, requestedAction: payload.requestedAction }
        : payload);
    if (!receipt.success) {
        throw Object.assign(new Error('Pending action acknowledgement is invalid'), {
            code: 'pending_action_receipt_invalid',
        });
    }
    const current = (await findPendingOutboxMessage(params.sessionId, localId, params.outboxScope));
    const projection = findPendingProjectionByCanonicalLocalId(params.sessionId, localId, params.outboxScope);
    // Past the accepted PATCH a retired owner scope may only stop the LOCAL
    // projection: the mounted bag now belongs to the replacement Home, and the
    // committed server operation is never reported as failed.
    const projectionOwnerCurrent = !params.isOutboxScopeCurrent || await params.isOutboxScopeCurrent();
    if (projection && projectionOwnerCurrent) {
        storage.getState().upsertPendingMessage(params.sessionId, {
            ...projection,
            updatedAt: nowServerMs(),
            // A row the Home left as it was keeps its state, and with it the actions it offers.
            ...(receipt.data.didUpdate || projection.source !== 'server_pending' ? { deliveryStatus: 'accepted' as const } : {}),
            sendState: undefined,
            pendingOutboxOperation: undefined,
            pendingRequestedAction: receipt.data.requestedAction,
            pendingRequestedActionMalformed: undefined,
        });
    }
    if (current?.operation === 'enqueue') {
        (await removePendingOutboxMessage(params.sessionId, localId, params.outboxScope, 'enqueue'));
    }
    return receipt.data;
}

type PendingMessageDeletionParams = {
    sessionId: string;
    pendingId: string;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    targetExecutionRunId?: string;
    withdrawReason?: SessionPendingWithdrawReasonV1;
    /** Captured owner currentness; the local projection is this Home's alone. */
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
};

export function deletePendingMessageV2(params: PendingMessageDeletionParams & { withdraw: true }): Promise<PendingMessageWithdrawOutcomeV1>;
export function deletePendingMessageV2(params: PendingMessageDeletionParams & { withdraw?: false }): Promise<void>;
export async function deletePendingMessageV2(params: PendingMessageDeletionParams & { withdraw?: boolean }): Promise<void | PendingMessageWithdrawOutcomeV1> {
    const { sessionId, pendingId, request } = params;
    // Past an accepted server operation a retired owner scope may only stop the
    // LOCAL projection: the mounted bag now belongs to the replacement Home.
    const isProjectionOwnerCurrent = async (): Promise<boolean> => (
        !params.isOutboxScopeCurrent || await params.isOutboxScopeCurrent()
    );
    const initialProjection = findCanonicalPendingProjection(sessionId, pendingId, params.outboxScope);
    if (!params.withdraw && initialProjection?.source === 'local_outbound' && initialProjection.deliveryStatus === 'queued') {
        markPendingCancellationRequested(params.outboxScope, sessionId, initialProjection.localId ?? initialProjection.id);
    }
    const { target: resolvedTarget, localId, recipient } = (await resolvePendingMutationIdentity(
        sessionId,
        pendingId,
        params.outboxScope,
    ));
    const pendingMessages = storage.getState().sessionPending[sessionId]?.messages ?? [];
    const collidingMessages = pendingMessages.filter((message) => message.id === pendingId || message.localId === pendingId);
    const existing = resolvedTarget;
    if (params.withdraw) {
        if (params.targetExecutionRunId !== undefined && existing?.recipient?.runId !== params.targetExecutionRunId && existing) {
            return 'delivery_unknown';
        }
        const withdrawalRecipient = params.targetExecutionRunId === undefined
            ? recipient
            : { kind: 'execution_run' as const, runId: params.targetExecutionRunId };
        if (!existing && collidingMessages.some((message) => message.pendingOutboxScope != null)) return 'delivery_unknown';
        return await runPendingEnqueueCommitInOrder(params.outboxScope, sessionId, async () => {
            if (!await isProjectionOwnerCurrent()) return 'delivery_unknown';
            // Older servers may ignore an unknown DELETE query and still remove
            // the input. The distinct semantic endpoint refuses before mutation.
            const withdraw = (body: Readonly<{ reason?: SessionPendingWithdrawReasonV1 }>) => request(
                `${pendingMessagePath(sessionId, localId, withdrawalRecipient)}/withdraw`,
                { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            let response = await withdraw(params.withdrawReason ? { reason: params.withdrawReason } : {});
            // A Home from before the reason refuses the whole request; the message still has to leave.
            if (response.status === 400 && params.withdrawReason) response = await withdraw({});
            if (response.status === 404) return 'delivery_unknown';
            await assertPendingResponseOk(response, 'Failed to withdraw pending message');
            const body: unknown = await response.json().catch(() => undefined);
            const parsed = PendingMessageWithdrawOutcomeV1Schema.safeParse(
                isPlainObject(body) && body.ok === true ? body.outcome : undefined,
            );
            // An unqualified acknowledgement has no delivery-custody fact.
            // It cannot authorize restoring another copy of the original input.
            const outcome = parsed.success ? parsed.data : 'delivery_unknown';
            if (outcome !== 'removed') return outcome;
            markPendingCancellationRequested(params.outboxScope, sessionId, localId);
            await removePendingOutboxMessage(sessionId, localId, params.outboxScope);
            invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
            markPendingLocalIdDeleted(params.outboxScope, sessionId, localId);
            if (existing && await isProjectionOwnerCurrent()) {
                storage.getState().removePendingMessage(sessionId, existing.id);
            }
            return outcome;
        });
    }
    if (!existing && collidingMessages.some((message) => message.pendingOutboxScope != null)) return;
    const retainedOutbox = (await findPendingOutboxMessage(sessionId, localId, params.outboxScope));
    if (
        existing?.source === 'server_pending'
        && retainedOutbox
        && !isPendingOutboxMessageQuarantined(retainedOutbox)
    ) {
        markPendingCancellationRequested(params.outboxScope, sessionId, localId);
        (await markPendingOutboxMessageCancelRequested(sessionId, localId, params.outboxScope));
        const cancellationConfirmed = await runPendingEnqueueCommitInOrder(params.outboxScope, sessionId, async () => {
            return await completePendingOutboxCancellationIfRequested({
                sessionId,
                localId,
                outboxScope: params.outboxScope,
                request,
            });
        });
        const cancellationRetired = cancellationConfirmed
            || (await findPendingOutboxMessage(sessionId, localId, params.outboxScope)) === null;
        if (existing.pendingDeliveryStatus === 'external_handoff' && cancellationRetired) {
            clearDeletedPendingLocalId(params.outboxScope, sessionId, localId);
        }
        if (
            existing.pendingDeliveryStatus !== 'external_handoff'
            && cancellationRetired
            && await isProjectionOwnerCurrent()
        ) {
            storage.getState().removePendingMessage(sessionId, existing.id);
        }
        return;
    }
    if (existing?.source === 'local_outbound' && existing.deliveryStatus === 'queued') {
        const localId = existing.localId ?? existing.id;
        const outboxScope = params.outboxScope;
        markPendingCancellationRequested(outboxScope, sessionId, localId);
        (await markPendingOutboxMessageCancelRequested(sessionId, localId, outboxScope));
        const currentProjection = findPendingOutboxProjection(sessionId, localId, outboxScope);
        if (currentProjection) {
            storage.getState().upsertPendingMessage(sessionId, {
                ...currentProjection,
                pendingOutboxOperation: 'cancel',
            });
        }
        let cancellationConfirmed = false;
        try {
            cancellationConfirmed = await runPendingEnqueueCommitInOrder(outboxScope, sessionId, async () => {
                (await markPendingOutboxMessageCancelRequested(sessionId, localId, outboxScope));
                return await completePendingOutboxCancellationIfRequested({ sessionId, localId, outboxScope, request });
            });
            retirePendingProjectionAfterConfirmedCancellation(sessionId, localId, outboxScope);
            if (!recipient && areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope)) {
                storage.getState().clearSessionOptimisticThinking(sessionId);
            }
        } catch (error) {
            clearPendingCancellationRequested(outboxScope, sessionId, localId);
            (await setPendingMessageSendState(sessionId, localId, 'failed', outboxScope));
            if (!recipient && areServerAccountScopesEqual(getActiveServerAccountScope(), outboxScope)) {
                storage.getState().clearSessionOptimisticThinking(sessionId);
            }
            throw error;
        }
        if (!cancellationConfirmed) {
            clearPendingCancellationRequested(outboxScope, sessionId, localId);
        }
        return;
    }

    const suppressStaleSnapshot = existing?.pendingDeliveryStatus !== 'external_handoff';
    try {
        const response = await request(pendingMessagePath(sessionId, localId, recipient), { method: 'DELETE' });
        if (!response.ok && response.status !== 404) {
            await assertPendingResponseOk(response, 'Failed to delete pending message');
        }
        invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    } catch (error) {
        throw error;
    }
    if (existing?.pendingDeliveryStatus === 'external_handoff') {
        return;
    }
    if (suppressStaleSnapshot) markPendingLocalIdDeleted(params.outboxScope, sessionId, localId);
    if (existing && await isProjectionOwnerCurrent()) {
        storage.getState().removePendingMessage(sessionId, existing.id);
    }
}

export async function discardPendingMessageV2(params: {
    sessionId: string;
    pendingId: string;
    reason?: 'switch_to_local' | 'manual';
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, reason, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope));

    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/discard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
    });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to discard pending message');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}

export async function dismissPendingDeliveryV2(params: {
    sessionId: string;
    pendingId: string;
    encryption: PendingQueueUpdateEncryption | null;
    targetExecutionRunId?: string;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope, params.targetExecutionRunId));

    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/delivery/dismiss`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
    });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to dismiss pending delivery');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}

export async function blockPendingDeliveryV2(params: {
    sessionId: string;
    pendingId: string;
    reason: PendingDeliveryBlockedReason;
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, reason, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope));

    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/delivery/block`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
    });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to block pending delivery');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}

export async function sendPendingDeliveryAsNewV2(params: {
    sessionId: string;
    pendingId: string;
    encryption: PendingQueueUpdateEncryption | null;
    targetExecutionRunId?: string;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<string> {
    const { sessionId, pendingId, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope, params.targetExecutionRunId));

    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/delivery/send-as-new`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
    });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to send pending delivery as new');
    }
    const recordAcceptance = capturePendingSnapshotAcceptance(params.outboxScope, sessionId, recipient);
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    const payload = await response.json().catch(() => null) as { newLocalId?: unknown } | null;
    const newLocalId = readPendingLocalId(payload?.newLocalId);
    if (!newLocalId) {
        throw new Error('Send-as-new response is missing the server-owned replacement identity');
    }
    // This POST does not merely re-state a row the server already held: the service DERIVES
    // `send-as-new-<sha256(sessionId, localId)>`, CREATES a queued row under it, and discards the
    // ORIGINAL as `resent_as_new` in the same transaction, so no read issued before this response
    // can list the replacement. The reply names it, so it is recorded here for the same reason the
    // enqueue and PATCH boundaries record at theirs — and above the trailing refresh below, which
    // `apiSocket.request` can answer from exactly such an older read and which would otherwise
    // republish the DISCARDED original while omitting the replacement.
    recordAcceptance(newLocalId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
    return newLocalId;
}

export async function markPendingDeliveryHandledV2(params: {
    sessionId: string;
    pendingId: string;
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, encryption, request } = params;
    const { target, localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope));

    if (recipient) throw Object.assign(new Error('Target input cannot use main handled settlement'), { code: 'session_input_target_unavailable' });
    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/delivery/handled`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
    });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to mark pending delivery handled');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    const existing = revalidateResolvedPendingMutationTarget(
        sessionId,
        target,
        localId,
        params.outboxScope,
    );
    // Same fence as the refresh below: past the accepted POST a retired owner
    // scope may only stop the LOCAL projection, never the committed operation.
    if (existing && (!params.isOutboxScopeCurrent || await params.isOutboxScopeCurrent())) {
        storage.getState().removePendingMessage(sessionId, existing.id);
    }
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}

export async function restoreDiscardedPendingMessageV2(params: {
    sessionId: string;
    pendingId: string;
    targetExecutionRunId?: string;
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope, params.targetExecutionRunId));

    const response = await request(`${pendingMessagePath(sessionId, localId, recipient)}/restore`, { method: 'POST' });
    if (!response.ok) {
        await assertPendingResponseOk(response, 'Failed to restore discarded message');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}

export async function deleteDiscardedPendingMessageV2(params: {
    sessionId: string;
    pendingId: string;
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, pendingId, encryption, request } = params;
    const { localId, recipient } = (await resolvePendingMutationIdentity(sessionId, pendingId, params.outboxScope));

    try {
        const response = await request(pendingMessagePath(sessionId, localId, recipient), { method: 'DELETE' });
        if (!response.ok && response.status !== 404) {
            await assertPendingResponseOk(response, 'Failed to delete discarded message');
        }
        invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
        markPendingLocalIdDeleted(params.outboxScope, sessionId, localId);
        await fetchAndApplyPendingMessagesV2({
            sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
            isOutboxScopeCurrent: params.isOutboxScopeCurrent,
        });
    } catch (error) {
        clearDeletedPendingLocalId(params.outboxScope, sessionId, localId);
        throw error;
    }
}

export async function reorderPendingMessagesV2(params: {
    sessionId: string;
    recipient?: PendingMessage['recipient'];
    orderedLocalIds: string[];
    encryption: PendingQueueUpdateEncryption | null;
    request: (path: string, init?: RequestInit) => Promise<Response>;
    outboxScope: ServerAccountScope;
    isOutboxScopeCurrent?: () => boolean | Promise<boolean>;
}): Promise<void> {
    const { sessionId, orderedLocalIds, encryption, request, recipient } = params;
    for (const localId of orderedLocalIds) {
        (await assertCanonicalPendingLocalIdTransportable(sessionId, localId, params.outboxScope));
        const target = await resolvePendingMutationIdentity(sessionId, localId, params.outboxScope);
        if (!isPendingMessageForRecipient(target, recipient)) throw new Error('Pending reorder contains another target');
    }

    const response = await request(`${pendingQueuePath(sessionId, recipient)}/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedLocalIds }),
    });
    if (!response.ok) {
        // These route responses reject admission before queue positions are changed.
        // Other failures can follow an accepted write (for example changed-event emission).
        if (response.status === 400 || response.status === 404) {
            throw new HappyError('Pending reorder was rejected', false, {
                kind: 'server', status: response.status, code: 'pending_reorder_rejected',
            });
        }
        await assertPendingResponseOk(response, 'Failed to reorder pending messages');
    }
    invalidatePendingSnapshotRefresh(params.outboxScope, sessionId);
    await fetchAndApplyPendingMessagesV2({
        sessionId, recipient, encryption, request, outboxScope: params.outboxScope,
        isOutboxScopeCurrent: params.isOutboxScopeCurrent,
    });
}
