import type { HomeCloudRequester } from '../cloud/homeCloudRequester';
import { homeCloudPendingRequester, readHomeCloudPendingRequester } from './homeCloudPendingRequester';
import { decodeSessionStoredContent, withSessionContentSelect } from '@/storage/sessionMachineStoredContent';
import { decodeStoredSessionMessage } from "@/storage/sessionMessageContent";
import { jsonPathEquals } from '@/storage/jsonPathFilter';
import { isTransactionStorageError } from '@/storage/transactionErrors';
import { PENDING_TRANSACTION_RETRY_AFTER_MS } from './pendingTransactionRetry';
import type { SessionRecipientCursor, SessionRecipientPublication } from "@/app/session/changeTracking/markSessionProjectionRecipientsChanged";
import { pendingPublicationResult, type PendingPublicationFields } from "./pendingPublicationResult";
import { readPendingCustodyDeliveryStatusesInTx } from "./pendingQueueVisibility";
import { doesUsageLimitWaitHoldMessagesV1 } from '@happier-dev/protocol/sessions/state/valueSchemas/usageLimitRecovery';
import type { PendingClaimCustody } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { acquireSessionAccountCursorLocksInTx } from "@/app/session/changeTracking/acquireSessionAccountCursorLocksInTx";
import type { CurrentSessionPublisherAuthority } from "@/app/presence/sessionPublisherPresence";
import {
    fenceExactCurrentPublisherAuthorityInTx,
    type HomeSessionPublisherAuthority,
} from "@/app/session/pending/hasExactCurrentPublisherAuthorityInTx";
import { markPendingStateChangedRecipients } from "@/app/session/pending/markPendingStateChangedRecipients";
import { hasCurrentSessionScopedMachineAccessInTx } from "@/app/api/socket/sessionScopedBinding";
import {
    afterTx,
    inTx,
    type Tx,
    type TransactionResult,
} from "@/storage/inTx";
import { readEncryptionFeatureEnv } from "@/app/features/catalog/readFeatureEnv";
import { decideRuntimeIdleAdmission, readSessionRuntimeActivityProjectionForPendingDrain } from '@happier-dev/protocol/sessions/runtime/activity/sessionRuntimeActivity';
import { isStoredContentKindAllowedForSessionByStoragePolicy, type SessionStoredContentKind } from '@happier-dev/protocol/encryption/storagePolicyDecisions';
import { normalizePendingRequestedActionV1, resolvePendingPriorityInvocation, type PendingRequestedActionV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { PendingProviderActionSchema } from '@happier-dev/protocol/sessions/pending/pendingProviderAction';
import { pendingDeliveryStatusToPersistence } from './pendingDeliveryPersistence';
import { type SessionMessageRole } from '@happier-dev/protocol/sessions/messages/sessionMessageRole';
import { type SessionInputAdmissionReceiptV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { didSessionActivityBadgeSignalChange } from "@/app/activity/accountActivityBadge";
import { SESSION_TRANSCRIPT_PUBLICATION_SELECT } from "@/app/session/sessionTranscriptPublicationPolicy";
import { resolveSessionMessageRole } from "@/app/session/messageRole/resolveSessionMessageRole";
import { compareSessionMessageContentAndRole } from "@/app/session/sessionTranscriptWrite";
import type { SessionReadyProjectionUpdate } from "@/app/session/sessionWriteService";
import { logger } from "@/utils/logging/log";
import {
    pendingFifoNeedsSuccessors,
    readBackgroundSteeringInvocation,
    readExactPendingProviderActions,
    readPendingSteerCustody,
    RETURNED_CONDITIONAL_STEER_REASON,
    isUnavailablePendingProviderPredecessor,
    selectPendingProviderInvocation,
    wasRefusedInputSentAgain,
    type PendingClaimForegroundState,
    type PendingProviderAction,
} from "@/app/session/pending/selectPendingProviderInvocation";
import { reconcilePendingActivationAuthorizationForRemovedRequestInTx } from "@/app/session/pending/pendingActivationAuthorization";
import { readStoredSessionInputAdmissionReceipt, isSessionInputTargetCurrentForPublisherInTx } from '@/app/session/messages/sessionInputAdmission';
import { deriveDiscussionFollowInputLocalIdV1 } from '@happier-dev/protocol/sessions/follow/sessionFollowTransportV1';
import { RetainedPendingContextV1Schema, type RetainedPendingContextV1 } from '@happier-dev/protocol/sessions/pending/retainedPendingContextV1';
import { isRetainedPendingContextForPublisherInTx, readPendingFollowWakeCoalescingSource } from './retainedPendingContext';

/**
 * Computes both queued and blocked pending counts for one target in a single
 * `GROUP BY` query so both counts come from the exact same transaction snapshot.
 */
export async function readPendingQueueCountsInTx(
    tx: Tx,
    params: Readonly<{
        sessionId: string;
        targetExecutionRunId: string | null;
    }>,
): Promise<Readonly<{ pendingCount: number; pendingBlockedCount: number }>> {
    const groups = await tx.sessionPendingMessage.groupBy({
        by: ["deliveryState"],
        where: {
            sessionId: params.sessionId,
            targetExecutionRunId: params.targetExecutionRunId,
            status: "queued",
        },
        _count: { _all: true },
    });
    let pendingCount = 0;
    let pendingBlockedCount = 0;
    for (const group of groups) {
        const count = group._count._all;
        pendingCount += count;
        if (group.deliveryState === "blocked") {
            pendingBlockedCount += count;
        }
    }
    return { pendingCount, pendingBlockedCount };
}

type RecipientCursor = SessionRecipientCursor;
class PublisherAuthorityLostError extends Error {}
const pendingMessageEligibleForMaterializationWhere = {
    status: "queued" as const,
    deliveryState: null,
};
const pendingClaimCandidateSelect = {
    localId: true, messageRole: true, requestedAction: true, providerAction: true, inputAdmissionReceipt: true,
    autonomousExchangeCause: true, deliveryState: true, deliveryBlockedReason: true, deliveryFailure: true, position: true, createdAt: true, updatedAt: true,
} as const;
export type PendingMaterializationDeliveryStateMode = "provider";
export type PendingMaterializationDeliveryTiming = "after_foreground_ready" | "after_runtime_idle";
export type PendingMaterializationProviderDeliveryState = Readonly<{
    mode: "provider";
    unresolved: boolean;
}>;
export type PendingMaterializationDeliveryState = PendingMaterializationProviderDeliveryState;

export type PendingMaterializationRefusalCause =
    | "socket_session_scope"
    | "provider_delivery_required"
    | "publisher_binding_missing"
    | "publisher_not_registered"
    | "publisher_authority_not_current"
    | "publisher_fence_lost_during_claim"
    | "session_owner_mismatch"
    | "queued_input_target_not_current"
    | "delivering_input_target_not_current"
    | "runtime_activity_revision_mismatch"
    | "home_publisher_cannot_target_run"
    | "home_requester_missing";

type PendingMaterializationRefusal = { ok: false; error: "forbidden" };

type MaterializeNextPendingMessageOutcome =
    | {
        ok: true;
        didMaterialize: false;
        pendingCount: number;
        pendingBlockedCount: number;
        pendingVersion: number;
        deferredReason?: "waiting_for_foreground_turn" | "waiting_for_runtime_activity" | "runtime_activity_unknown" | "waiting_for_predecessor" | "waiting_for_quota_reset";
        localId?: string;
        pendingStateChanged?: boolean;
        recipientCursorsPending?: RecipientCursor[];
        badgeAttentionChanged?: boolean;
        deliveryState?: PendingMaterializationDeliveryState;
      }
    | {
        ok: true;
        didMaterialize: true;
        didWriteMessage: boolean;
        message: { id: string | null; seq: number | null; localId: string; messageRole: SessionMessageRole | null; content: PrismaJson.SessionMessageContent; requestedAction: import("@happier-dev/protocol").PendingRequestedActionV1; providerAction: PendingProviderAction; inputAdmissionReceipt: SessionInputAdmissionReceiptV1 | null; sentAgainAfterRefusal?: true; createdAt: Date; updatedAt: Date };
        recipientCursorsMessage: RecipientCursor[];
        recipientCursorsPending: RecipientCursor[];
        pendingCount: number;
        pendingBlockedCount: number;
        pendingVersion: number;
        meaningfulActivityAt?: Date;
        badgeAttentionChanged: boolean;
        readyProjection?: SessionReadyProjectionUpdate;
        deliveryState?: PendingMaterializationDeliveryState;
      }
    | { ok: false; error: "transaction-unavailable"; retryAfterMs: number }
    | PendingMaterializationRefusal
    | { ok: false; error: "session-not-found" | "invalid-params" | "internal" | "session_input_target_update_required" };

/** A transaction-local proof of a new dispatch claim, never sent on the wire. */
export const freshHomeCloudPendingClaim = Symbol('freshHomeCloudPendingClaim');

export type MaterializeNextPendingMessageResult = MaterializeNextPendingMessageOutcome & {
    [freshHomeCloudPendingClaim]?: true;
    [homeCloudPendingRequester]?: HomeCloudRequester;
    authorAccountId?: string | null;
    sessionPendingStateForPublication?: { pendingCount: number; pendingBlockedCount: number; pendingVersion: number };
    custodyDeliveryStatuses?: Awaited<ReturnType<typeof readPendingCustodyDeliveryStatusesInTx>>;
};

type MaterializeNextPendingMessageInTxResult =
    | Exclude<MaterializeNextPendingMessageResult, PendingMaterializationRefusal>
    | (PendingMaterializationRefusal & { refusalCause: PendingMaterializationRefusalCause });

type PendingMaterializationPublications = PendingPublicationFields<MaterializeNextPendingMessageInTxResult>;

function toSessionMessageContentFromPending(content: PrismaJson.SessionPendingMessageContent): PrismaJson.SessionMessageContent {
    return content;
}

function readPendingInputAdmissionReceipt(value: unknown): SessionInputAdmissionReceiptV1 | null {
    return readStoredSessionInputAdmissionReceipt(value) ?? null;
}

function readMaterializationTranscriptConflict(
    existing: Parameters<typeof compareSessionMessageContentAndRole>[0]["existing"] & { sidechainId: string | null },
    candidate: Parameters<typeof compareSessionMessageContentAndRole>[0]["candidate"],
    targetExecutionRunId: string | null,
    expectedSidechainId: string | null,
): "session_input_target_unavailable" | "unknown" | null {
    if (existing.sidechainId !== expectedSidechainId) {
        return targetExecutionRunId === null ? "unknown" : "session_input_target_unavailable";
    }
    return compareSessionMessageContentAndRole({ existing, candidate }).kind === "match" ? null : "unknown";
}

async function blockPendingClaimInTx(params: {
    tx: Tx;
    committedFence: Date;
    sessionId: string;
    row: Readonly<{ localId: string; updatedAt: Date }>;
    targetExecutionRunId: string | null;
    reason: "session_input_target_unavailable" | "unknown";
    sessionBefore: Parameters<typeof didSessionActivityBadgeSignalChange>[0];
    deliveryState: null | "delivering";
    noopDeliveryState: PendingMaterializationDeliveryState;
}): Promise<PendingMaterializationPublications> {
    const blocked = pendingDeliveryStatusToPersistence({
        status: "blocked",
        reason: params.reason,
    });
    const updatedRow = await params.tx.sessionPendingMessage.updateMany({
        where: {
            sessionId: params.sessionId,
            localId: params.row.localId,
            updatedAt: params.row.updatedAt,
            targetExecutionRunId: params.targetExecutionRunId,
            status: "queued",
            deliveryState: params.deliveryState,
        },
        data: {
            status: blocked.status,
            deliveryState: blocked.deliveryState,
            deliveryBlockedReason: blocked.deliveryBlockedReason,
            discardedReason: blocked.discardedReason,
        },
    });
    if (updatedRow.count !== 1) {
        const current = await params.tx.session.findUniqueOrThrow({
            where: { id: params.sessionId },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        return {
            ok: true,
            didMaterialize: false,
            ...current,
            deliveryState: params.noopDeliveryState,
        };
    }

    const { pendingCount, pendingBlockedCount } = await readPendingQueueCountsInTx(params.tx, {
        sessionId: params.sessionId,
        targetExecutionRunId: null,
    });
    const publisherFence = await params.tx.session.updateMany({
        where: {
            id: params.sessionId,
            active: true,
            archivedAt: null,
            lastActiveAt: params.committedFence,
        },
        data: { pendingCount, pendingBlockedCount, pendingVersion: { increment: 1 } },
    });
    if (publisherFence.count !== 1) throw new PublisherAuthorityLostError();
    const session = await params.tx.session.findUniqueOrThrow({
        where: { id: params.sessionId },
        select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
    });
    const recipientCursorsPending = await markPendingStateChangedRecipients({
        tx: params.tx,
        sessionId: params.sessionId,
        pendingCount: session.pendingCount,
        pendingBlockedCount: session.pendingBlockedCount,
        pendingVersion: session.pendingVersion,
    });
    afterTx(params.tx, () => logger.warn({
        sessionId: params.sessionId,
        localId: params.row.localId,
        targetExecutionRunId: params.targetExecutionRunId,
        reason: params.reason,
    }, "Pending claim blocked by existing transcript"));
    return {
        ok: true,
        didMaterialize: false,
        ...session,
        localId: params.row.localId,
        pendingStateChanged: true,
        recipientCursorsPending,
        badgeAttentionChanged: didSessionActivityBadgeSignalChange(params.sessionBefore, { ...params.sessionBefore, ...session }),
        deliveryState: params.noopDeliveryState,
    };
}

/**
 * A publisher whose Machine access was withdrawn starts no new turn. Its unclaimed
 * input stays the person's unsent words, held with the access reason, so the
 * runner has nothing left to admit and the access-loss end can proceed.
 */
async function holdWithdrawnPublisherPendingInputInTx(params: {
    tx: Tx;
    authority: CurrentSessionPublisherAuthority;
    sessionId: string;
    targetExecutionRunId: string | null;
    noopDeliveryState: PendingMaterializationDeliveryState;
}): Promise<PendingMaterializationPublications> {
    const where = { sessionId: params.sessionId, targetExecutionRunId: params.targetExecutionRunId,
        status: "queued", deliveryState: null, providerAction: null } as const;
    const held = await params.tx.sessionPendingMessage.findMany({ where, select: { localId: true } });
    const blocked = pendingDeliveryStatusToPersistence({ status: "blocked", reason: "session_input_target_unavailable" });
    await params.tx.sessionPendingMessage.updateMany({
        where: { ...where, localId: { in: held.map(row => row.localId) } },
        data: { deliveryState: blocked.deliveryState, deliveryBlockedReason: blocked.deliveryBlockedReason },
    });
    for (const { localId } of held) {
        await reconcilePendingActivationAuthorizationForRemovedRequestInTx({ tx: params.tx, sessionId: params.sessionId, requestId: localId });
    }
    const pendingBlockedCount = await params.tx.sessionPendingMessage.count({
        where: { sessionId: params.sessionId, targetExecutionRunId: null, status: "queued", deliveryState: "blocked" },
    });
    const publisherFence = await params.tx.session.updateMany({
        where: { id: params.sessionId, active: true, archivedAt: null, lastActiveAt: params.authority.committedFence },
        data: { pendingBlockedCount, pendingVersion: { increment: 1 } },
    });
    if (publisherFence.count !== 1) throw new PublisherAuthorityLostError();
    const session = await params.tx.session.findUniqueOrThrow({
        where: { id: params.sessionId },
        select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
    });
    const recipientCursorsPending = await markPendingStateChangedRecipients({ tx: params.tx, sessionId: params.sessionId, ...session });
    return { ok: true, didMaterialize: false, ...session, pendingStateChanged: true,
        recipientCursorsPending: [...recipientCursorsPending], badgeAttentionChanged: false, deliveryState: params.noopDeliveryState };
}

async function resolvePendingProviderRejoinInTx(params: {
    tx: Tx;
    /** The caller's read of the fenced Session row in this transaction. */
    session: Readonly<{ encryptionMode: string; seq: number; pendingCount: number; pendingBlockedCount: number; pendingVersion: number;
        pendingPermissionRequestCount: number; pendingUserActionRequestCount: number; active: boolean; archivedAt: Date | null }>;
    authority: CurrentSessionPublisherAuthority | HomeSessionPublisherAuthority;
    committedFence: Date;
    sessionId: string;
    materializedDeliveryState: PendingMaterializationDeliveryState;
    noopDeliveryState: PendingMaterializationDeliveryState;
    targetExecutionRunId: string | null;
    expectedSidechainId: string | null;
    retainedContextLocalIds: readonly string[];
}): Promise<PendingMaterializationPublications | null> {
    const session = params.session;
    const row = await params.tx.sessionPendingMessage.findFirst({
        where: { sessionId: params.sessionId, targetExecutionRunId: params.targetExecutionRunId, status: "queued", deliveryState: "delivering",
            ...(params.retainedContextLocalIds.length ? { localId: { notIn: [...params.retainedContextLocalIds] } } : {}) },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }, { localId: "asc" }],
        select: {
            localId: true,
            messageRole: true,
            content: true,
            requestedAction: true,
            providerAction: true,
            inputAdmissionReceipt: true,
            ...('kind' in params.authority ? { requesterBootstrap: true } : {}),
            createdAt: true,
            updatedAt: true,
        },
    });
    if (!row) return null;
    if (!await isSessionInputTargetCurrentForPublisherInTx(params.tx, row.inputAdmissionReceipt, params.authority)) {
        return { ok: false, error: "forbidden", refusalCause: "delivering_input_target_not_current" };
    }
    const requester = 'kind' in params.authority ? readHomeCloudPendingRequester(row.requesterBootstrap) : undefined;
    if ('kind' in params.authority && !requester) return { ok: false, error: "forbidden", refusalCause: "home_requester_missing" };
    if (row.providerAction === null) {
        const blocked = pendingDeliveryStatusToPersistence({
            status: "blocked",
            reason: "delivery_outcome_uncertain",
        });
        await params.tx.sessionPendingMessage.update({
            where: { sessionId_localId: { sessionId: params.sessionId, localId: row.localId }, targetExecutionRunId: params.targetExecutionRunId },
            data: {
                deliveryState: blocked.deliveryState,
                deliveryBlockedReason: blocked.deliveryBlockedReason,
            },
        });
        const pendingBlockedCount = await params.tx.sessionPendingMessage.count({
            where: { sessionId: params.sessionId, targetExecutionRunId: null, status: "queued", deliveryState: "blocked" },
        });
        const publisherFence = await params.tx.session.updateMany({
            where: {
                id: params.sessionId,
                active: true,
                archivedAt: null,
                lastActiveAt: params.committedFence,
            },
            data: { pendingBlockedCount, pendingVersion: { increment: 1 } },
        });
        if (publisherFence.count !== 1) throw new PublisherAuthorityLostError();
        const updated = await params.tx.session.findUniqueOrThrow({
            where: { id: params.sessionId },
            select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
        });
        const recipientCursorsPending = await markPendingStateChangedRecipients({
            tx: params.tx,
            sessionId: params.sessionId,
            pendingCount: updated.pendingCount,
            pendingBlockedCount: updated.pendingBlockedCount,
            pendingVersion: updated.pendingVersion,
        });
        return {
            ok: true,
            didMaterialize: false,
            ...updated,
            pendingStateChanged: true,
            recipientCursorsPending: [...recipientCursorsPending],
            badgeAttentionChanged: false,
            deliveryState: params.noopDeliveryState,
        };
    }

    const content = toSessionMessageContentFromPending(row.content as PrismaJson.SessionPendingMessageContent);
    const storageMode = session.encryptionMode === "plain" ? "plain" as const : "e2ee" as const;
    const messageRole = resolveSessionMessageRole({
        content,
        suppliedRole: row.messageRole,
        telemetry: { sessionId: params.sessionId, storageMode, source: "pending-materialization" },
    }).messageRole;
    const existingTranscriptMessage = await params.tx.sessionMessage.findFirst({
        where: { sessionId: params.sessionId, localId: row.localId },
        select: { contentBytes: true, id: true, seq: true, sidechainId: true, content: true, messageRole: true },
    }).then(row => decodeStoredSessionMessage(row));
    const conflict = existingTranscriptMessage && readMaterializationTranscriptConflict(
        existingTranscriptMessage,
        { content, messageRole },
        params.targetExecutionRunId,
        params.expectedSidechainId,
    );
    if (conflict) {
        return await blockPendingClaimInTx({
            tx: params.tx,
            committedFence: params.committedFence,
            sessionId: params.sessionId,
            row,
            targetExecutionRunId: params.targetExecutionRunId,
            reason: conflict,
            sessionBefore: session,
            deliveryState: "delivering",
            noopDeliveryState: params.noopDeliveryState,
        });
    }
    return {
        ok: true,
        didMaterialize: true,
        didWriteMessage: false,
        ...(requester ? { [homeCloudPendingRequester]: requester } : {}),
        message: {
            id: existingTranscriptMessage?.id ?? null,
            seq: existingTranscriptMessage?.seq ?? null,
            localId: row.localId,
            messageRole,
            content,
            requestedAction: normalizePendingRequestedActionV1(row.requestedAction, 'stored'),
            providerAction: row.providerAction,
            inputAdmissionReceipt: readPendingInputAdmissionReceipt(row.inputAdmissionReceipt),
            ...(wasRefusedInputSentAgain(row.requestedAction) ? { sentAgainAfterRefusal: true as const } : {}),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        },
        recipientCursorsMessage: [],
        recipientCursorsPending: [],
        pendingCount: session.pendingCount,
        pendingBlockedCount: session.pendingBlockedCount,
        pendingVersion: session.pendingVersion,
        badgeAttentionChanged: false,
        deliveryState: params.materializedDeliveryState,
    };
}

type MaterializeNextPendingMessageParams = Readonly<{
    actorUserId: string;
    sessionId: string;
    deliveryState: PendingMaterializationDeliveryStateMode;
    deliveryTiming: PendingMaterializationDeliveryTiming;
    foregroundState: PendingClaimForegroundState;
    expectedRuntimeActivityRevision?: number;
    publisherAuthority: CurrentSessionPublisherAuthority | HomeSessionPublisherAuthority;
    deadlineAtMs?: number;
    targetExecutionRunId?: string | null;
    expectedSidechainId?: string | null;
    retainedContext?: RetainedPendingContextV1;
}> & PendingClaimCustody;

export async function materializeNextPendingMessage(
    params: MaterializeNextPendingMessageParams,
): Promise<MaterializeNextPendingMessageResult> {
    const result = await inTx(
        async (tx) => await materializeNextPendingMessageInTx({ ...params, tx }),
        { transactionClass: "pending-materialization", ...(params.deadlineAtMs === undefined ? {} : { deadlineAtMs: params.deadlineAtMs }) },
    ).catch(mapPendingMaterializationError);
    if (!result.ok && result.error === "forbidden") return { ok: false, error: result.error };
    return result;
}

export function mapPendingMaterializationError(error: unknown): MaterializeNextPendingMessageInTxResult {
    if (error instanceof PublisherAuthorityLostError) {
        return { ok: false, error: "forbidden", refusalCause: "publisher_fence_lost_during_claim" };
    }
    if (isTransactionStorageError(error)) {
        return { ok: false, error: "transaction-unavailable", retryAfterMs: PENDING_TRANSACTION_RETRY_AFTER_MS };
    }
    return { ok: false, error: "internal" };
}

export async function materializeNextPendingMessageInTx(
    params: MaterializeNextPendingMessageParams & Readonly<{ tx: Tx }>,
): Promise<TransactionResult<MaterializeNextPendingMessageInTxResult>> {
    return pendingPublicationResult<MaterializeNextPendingMessageInTxResult>(
        async () => {
            const result = await materializeNextPendingMessagePublicationsInTx(params);
            if (!result.ok || !params.custodyLocalIds) return result;
            const custodyDeliveryStatuses = await readPendingCustodyDeliveryStatusesInTx(params.tx, {
                sessionId: params.sessionId,
                localIds: params.custodyLocalIds,
            });
            return { ...result, custodyDeliveryStatuses };
        },
    );
}

async function materializeNextPendingMessagePublicationsInTx(
    params: MaterializeNextPendingMessageParams & Readonly<{ tx: Tx }>,
): Promise<PendingMaterializationPublications> {
    const targetExecutionRunId = params.targetExecutionRunId ?? null;
    const expectedSidechainId = params.expectedSidechainId ?? null;
    if ((targetExecutionRunId === null) !== (expectedSidechainId === null)
        || (targetExecutionRunId !== null && (!targetExecutionRunId.trim() || !expectedSidechainId?.trim()))) {
        return { ok: false, error: "invalid-params" };
    }
    await acquireSessionAccountCursorLocksInTx(params.tx, [params.sessionId]);
    const result = await materializePendingTargetInTx({ ...params, targetExecutionRunId, expectedSidechainId });
    if (!result.ok || targetExecutionRunId === null) return result;
    // Session invalidation keeps main counters; only the exact consumer receives Run counts.
    const where = { sessionId: params.sessionId, targetExecutionRunId, status: "queued" as const };
    const { pendingCount, pendingBlockedCount } = await readPendingQueueCountsInTx(params.tx, {
        sessionId: params.sessionId,
        targetExecutionRunId,
    });
    const author = await params.tx.sessionPendingMessage.findFirst({
        where: { ...where, ...(result.didMaterialize ? { localId: result.message.localId } : result.localId ? { localId: result.localId } : {}) },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }, { localId: "asc" }],
        select: { authorAccountId: true },
    });
    return {
        ...result,
        pendingCount,
        pendingBlockedCount,
        authorAccountId: author?.authorAccountId ?? null,
        sessionPendingStateForPublication: {
            pendingCount: result.pendingCount,
            pendingBlockedCount: result.pendingBlockedCount,
            pendingVersion: result.pendingVersion,
        },
    };
}

async function materializePendingTargetInTx(
    params: MaterializeNextPendingMessageParams & { tx: Tx; targetExecutionRunId: string | null; expectedSidechainId: string | null },
): Promise<PendingMaterializationPublications> {
    const tx = params.tx;
    const actorUserId = typeof params.actorUserId === "string" ? params.actorUserId : "";
    const sessionId = typeof params.sessionId === "string" ? params.sessionId : "";
    const materializedDeliveryState = { mode: "provider", unresolved: true } satisfies PendingMaterializationDeliveryState;
    const noopDeliveryState = { mode: "provider", unresolved: false } satisfies PendingMaterializationDeliveryState;
    const publisherAuthority = params.publisherAuthority;
    const foregroundState = params.foregroundState;
    const deliveryTiming = params.deliveryTiming;
    const pendingMessageCandidateWhere = { targetExecutionRunId: params.targetExecutionRunId, status: "queued" as const };

    if (!actorUserId || !sessionId) return { ok: false, error: "invalid-params" };
    if (params.deliveryState !== "provider" || !publisherAuthority) {
        return { ok: false, error: "forbidden", refusalCause: params.deliveryState !== "provider" ? "provider_delivery_required" : "publisher_binding_missing" };
    }
    if ('kind' in publisherAuthority && params.targetExecutionRunId !== null) {
        return { ok: false, error: "forbidden", refusalCause: "home_publisher_cannot_target_run" };
    }
    if (
        foregroundState !== "ready"
        && foregroundState !== "active_steerable"
        && foregroundState !== "active_unsteerable"
    ) {
        return { ok: false, error: "invalid-params" };
    }
    if (deliveryTiming !== "after_foreground_ready" && deliveryTiming !== "after_runtime_idle") {
        return { ok: false, error: "invalid-params" };
    }

    if (!await fenceExactCurrentPublisherAuthorityInTx(
        tx,
        params.publisherAuthority,
        actorUserId,
        sessionId,
        { admittedWork: true },
    )) return { ok: false, error: "forbidden", refusalCause: "publisher_authority_not_current" };

    // One read of the fenced Session row serves the admission checks, the rejoin and the drain decision:
    // nothing in this transaction writes it before the drain's own counter update.
    const sessionRow = await tx.session.findUnique({
        where: { id: sessionId },
        select: withSessionContentSelect({
            ...SESSION_TRANSCRIPT_PUBLICATION_SELECT,
            encryptionMode: true,
            pendingCount: true,
            pendingBlockedCount: true,
            pendingVersion: true,
            pendingPermissionRequestCount: true,
            pendingUserActionRequestCount: true,
            active: true,
            archivedAt: true,
            lastActiveAt: true,
            runtimeActivityState: true,
            runtimeActivityActiveCount: true,
            runtimeActivityObservedAt: true,
            runtimeActivityRevision: true,
            usageLimitWait: { select: { armed: true, dueAtMs: true } },
        }),
    }).then(decodeSessionStoredContent);
    if (!sessionRow) return { ok: false, error: "session-not-found" };
    if (sessionRow.accountId !== actorUserId) return { ok: false, error: "forbidden", refusalCause: "session_owner_mismatch" };
    const committedFence = sessionRow.lastActiveAt;
    const retainedContext = params.retainedContext === undefined ? undefined
        : RetainedPendingContextV1Schema.safeParse(params.retainedContext);
    if (retainedContext && (!retainedContext.success || params.targetExecutionRunId !== null)) {
        return { ok: false, error: 'invalid-params' };
    }
    const retainedContextLocalIds = retainedContext?.success ? retainedContext.data.localIds : [];
    let retainedFollowWakeSource: string | undefined;
    if (retainedContextLocalIds.length) {
        const retainedRows = await tx.sessionPendingMessage.findMany({
            where: { sessionId, targetExecutionRunId: null, localId: { in: retainedContextLocalIds } },
            select: { localId: true, status: true, targetExecutionRunId: true, deliveryState: true, deliveryBlockedReason: true,
                inputAdmissionReceipt: true, autonomousExchangeCause: true },
        });
        if (retainedRows.length !== retainedContextLocalIds.length) return { ok: false, error: 'invalid-params' };
        for (const row of retainedRows) {
            const source = readPendingFollowWakeCoalescingSource(row.inputAdmissionReceipt);
            if (source !== undefined) {
                if (retainedFollowWakeSource !== undefined && retainedFollowWakeSource !== source) {
                    return { ok: false, error: 'invalid-params' };
                }
                retainedFollowWakeSource = source;
            }
            // Local custody can retain quiet context or the already-claimed
            // wake whose source constrains this next boundary claim.
            if (!await isRetainedPendingContextForPublisherInTx(tx, row, params.publisherAuthority, source)) {
                return { ok: false, error: 'invalid-params' };
            }
        }
    }
    if (params.targetExecutionRunId === null && (sessionRow.pendingCount ?? 0) <= 0) {
        // pendingCount is a denormalized counter; treat it as a fast-path hint, not a source of truth.
        // If the counter is inconsistent (e.g. race/data corruption), fall back to checking the queue.
        const hasEligibleQueued = await tx.sessionPendingMessage.findFirst({
            where: { sessionId, ...pendingMessageCandidateWhere },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }, { localId: "asc" }],
            select: { localId: true },
        });
        if (!hasEligibleQueued) {
            const pendingCount = await tx.sessionPendingMessage.count({
                where: { sessionId, targetExecutionRunId: null, status: "queued" },
            });
            if (pendingCount <= 0) {
                return {
                    ok: true,
                    didMaterialize: false,
                    pendingCount: sessionRow.pendingCount ?? 0,
                    pendingBlockedCount: sessionRow.pendingBlockedCount ?? 0,
                    pendingVersion: sessionRow.pendingVersion ?? 0,
                    deliveryState: noopDeliveryState,
                };
            }
        }
    }

    const sessionEncryptionMode: "e2ee" | "plain" = sessionRow.encryptionMode === "plain" ? "plain" : "e2ee";
    const policy = readEncryptionFeatureEnv(process.env);

        const result = await (async () => {
            const sessionBefore = sessionRow;

            const candidateScope = {
                sessionId, ...pendingMessageCandidateWhere,
                // The Home cloud dispatch has returned. Keep the uncertain row visible
                // in Pending while selecting later inputs without reading past that row.
                ...('kind' in publisherAuthority ? {
                    AND: [{ OR: [
                        { deliveryState: null },
                        { deliveryState: { not: 'blocked' } },
                        { deliveryBlockedReason: null },
                        { deliveryBlockedReason: { not: 'delivery_outcome_uncertain' } },
                    ] }],
                } : {}),
            };
            const ordinarySessionClaim = params.targetExecutionRunId === null && params.retainedContext === undefined;
            const targetCandidates = ordinarySessionClaim ? null : await tx.sessionPendingMessage.findMany({
                where: candidateScope,
                select: pendingClaimCandidateSelect,
            });
            const delivering = targetCandidates?.filter(row => row.deliveryState === 'delivering') ?? await tx.sessionPendingMessage.findMany({
                where: { ...candidateScope, deliveryState: 'delivering' },
                select: { localId: true, providerAction: true, deliveryState: true },
            });

            const acceptedCustody = ordinarySessionClaim
                ? new Set(params.acceptedCustodyLocalIds) : new Set<string>();
            const acceptedDelivering = delivering.filter(row => acceptedCustody.has(row.localId)
                && PendingProviderActionSchema.safeParse(row.providerAction).success);
            const acceptedDeliveringIds = acceptedDelivering.map(row => row.localId);
            // Acceptance lets an explicit action advance. Automatic delivery still
            // waits for settlement, except for the existing native steer pipeline.
            const explicitActionsOnly = params.targetExecutionRunId === null && doesUsageLimitWaitHoldMessagesV1(sessionBefore.usageLimitWait)
                ? 'waiting_for_quota_reset' as const
                : acceptedDelivering.some(row => foregroundState !== 'active_steerable' || row.providerAction !== 'steer')
                    ? 'waiting_for_predecessor' as const : undefined;
            const ignoredProviderPredecessors = new Set([...retainedContextLocalIds, ...acceptedDeliveringIds]);
            const unresolved = delivering.filter(row => !ignoredProviderPredecessors.has(row.localId));
            const { steerPipelineOpen, heldSteerLocalIds } = readPendingSteerCustody(
                unresolved, foregroundState, params.custodyLocalIds ?? []);
            // Return a lost claim before offering more work. While steerable, the
            // runner already owns any held steers and needs only the unheld claim.
            const rejoin = retainedFollowWakeSource === undefined && !steerPipelineOpen && unresolved.length > 0 ? await resolvePendingProviderRejoinInTx({
                tx,
                session: sessionRow,
                authority: publisherAuthority,
                committedFence,
                sessionId,
                materializedDeliveryState,
                noopDeliveryState,
                targetExecutionRunId: params.targetExecutionRunId,
                expectedSidechainId: params.expectedSidechainId,
                retainedContextLocalIds: [...ignoredProviderPredecessors, ...heldSteerLocalIds],
            }) : null;
            if (rejoin) return rejoin;

            if (retainedFollowWakeSource !== undefined && unresolved.length > 0) {
                return { ok: true, didMaterialize: false, pendingCount: sessionBefore.pendingCount,
                    pendingBlockedCount: sessionBefore.pendingBlockedCount, pendingVersion: sessionBefore.pendingVersion,
                    deferredReason: 'waiting_for_predecessor', deliveryState: noopDeliveryState } as const;
            }

            const visibleCandidates = (rows: NonNullable<typeof targetCandidates>) => rows.filter(row => {
                // C7-held Discussion originals already have protected Pending
                // custody. They stay visible there without blocking independent
                // later questions. The provider predecessor policy handles
                // blocked input no person wrote and unclaimed exact Run refusals.
                if (ignoredProviderPredecessors.has(row.localId)) return false;
                if (isUnavailablePendingProviderPredecessor(params.targetExecutionRunId, row)) return false;
                if (row.deliveryState !== 'blocked' || row.deliveryBlockedReason !== 'session_input_target_unavailable') return true;
                const receipt = readStoredSessionInputAdmissionReceipt(row.inputAdmissionReceipt);
                const address = receipt?.issuer === 'authenticatedMachine' ? receipt.discussionAddressing : undefined;
                return !address || address.participantSessionId !== sessionId
                    || deriveDiscussionFollowInputLocalIdV1(address) !== row.localId;
            });
            let pendingCandidates;
            let runtimeActivity: 'idle' | 'active' | 'unknown' | undefined;
            const readRuntimeActivity = (): 'idle' | 'active' | 'unknown' => {
                if (runtimeActivity !== undefined) return runtimeActivity;
                if (params.targetExecutionRunId !== null) return runtimeActivity = foregroundState === 'ready' ? 'idle' : 'active';
                const projection = readSessionRuntimeActivityProjectionForPendingDrain(sessionBefore);
                if (projection === null) return runtimeActivity = 'unknown';
                if (decideRuntimeIdleAdmission(projection).decision === 'allow') return runtimeActivity = 'idle';
                return runtimeActivity = projection.state === 'active' ? 'active' : 'unknown';
            };
            if (targetCandidates) {
                pendingCandidates = visibleCandidates(targetCandidates);
            } else {
                const makeExactActionWhere = (actions: readonly { action: PendingRequestedActionV1; returnedSteer?: true }[]) => ({
                    ...candidateScope,
                    deliveryState: null,
                    OR: actions.map(({ action, returnedSteer }) => ({
                        ...(returnedSteer ? { deliveryBlockedReason: RETURNED_CONDITIONAL_STEER_REASON } : {}),
                        AND: [
                            { requestedAction: jsonPathEquals(['kind'], action.kind) },
                            { requestedAction: jsonPathEquals(['v'], action.v) },
                        ],
                    })),
                });
                let exactActionWhere = makeExactActionWhere(readExactPendingProviderActions(foregroundState, explicitActionsOnly !== undefined));
                let earliestExact = await tx.sessionPendingMessage.findFirst({
                    where: exactActionWhere, orderBy: { position: 'asc' }, select: { position: true },
                });
                if (!earliestExact && !explicitActionsOnly) {
                    const backgroundSteering = readBackgroundSteeringInvocation(foregroundState, deliveryTiming, readRuntimeActivity);
                    if (backgroundSteering) {
                        exactActionWhere = makeExactActionWhere([backgroundSteering]);
                        earliestExact = await tx.sessionPendingMessage.findFirst({
                            where: exactActionWhere, orderBy: { position: 'asc' }, select: { position: true },
                        });
                    }
                }
                const earliest = earliestExact ?? (explicitActionsOnly ? null : await tx.sessionPendingMessage.findFirst({
                    where: candidateScope, orderBy: { position: 'asc' }, select: { position: true },
                }));
                // Keep the selector's existing tie order independent of the database collation.
                pendingCandidates = earliest ? visibleCandidates(await tx.sessionPendingMessage.findMany({
                    where: { ...(earliestExact ? exactActionWhere : candidateScope), position: earliest.position },
                    select: pendingClaimCandidateSelect,
                })) : [];
                if (earliestExact && foregroundState === 'active_steerable'
                    && pendingCandidates.some(row => row.deliveryBlockedReason === RETURNED_CONDITIONAL_STEER_REASON)) {
                    // The returned steer holds later automatic steers. Still offer the next explicit action.
                    const explicitWhere = makeExactActionWhere(readExactPendingProviderActions(foregroundState, true));
                    const explicit = await tx.sessionPendingMessage.findFirst({
                        where: { ...explicitWhere, position: { gt: earliestExact.position } },
                        orderBy: { position: 'asc' }, select: { position: true },
                    });
                    if (explicit) {
                        pendingCandidates.push(...visibleCandidates(await tx.sessionPendingMessage.findMany({
                            where: { ...explicitWhere, position: explicit.position },
                            select: pendingClaimCandidateSelect,
                        })));
                    }
                }
                if (earliest && !earliestExact && pendingFifoNeedsSuccessors(pendingCandidates)) {
                    pendingCandidates = visibleCandidates(await tx.sessionPendingMessage.findMany({
                        where: candidateScope,
                        select: pendingClaimCandidateSelect,
                    }));
                }
            }
            const invocationSelection = selectPendingProviderInvocation({
                rows: pendingCandidates,
                foregroundState,
                deliveryTiming,
                steerPipelineOpen,
                explicitActionsOnly,
                allowBackgroundSteering: ordinarySessionClaim,
                readRuntimeActivity,
            });
            if ("deferredReason" in invocationSelection && invocationSelection.deferredReason !== "no_pending") {
                return {
                    ok: true,
                    didMaterialize: false,
                    pendingCount: sessionBefore.pendingCount,
                    pendingBlockedCount: sessionBefore.pendingBlockedCount,
                    pendingVersion: sessionBefore.pendingVersion,
                    deferredReason: invocationSelection.deferredReason,
                    deliveryState: noopDeliveryState,
                } as const;
            }
            const nextPending = "localId" in invocationSelection
                ? pendingCandidates.find((row) => row.localId === invocationSelection.localId) ?? null
                : null;

            if (!nextPending) {
                const { pendingCount, pendingBlockedCount: blockedCount } = await readPendingQueueCountsInTx(tx, {
                    sessionId,
                    targetExecutionRunId: null,
                });
                if ((sessionBefore.pendingCount ?? 0) !== pendingCount || (sessionBefore.pendingBlockedCount ?? 0) !== blockedCount) {
                    await tx.session.updateMany({
                        where: {
                            id: sessionId,
                            pendingCount: sessionBefore.pendingCount,
                            pendingBlockedCount: sessionBefore.pendingBlockedCount,
                            pendingVersion: sessionBefore.pendingVersion,
                        },
                        data: { pendingCount, pendingBlockedCount: blockedCount, pendingVersion: { increment: 1 } },
                    });
                    const repaired = await tx.session.findUniqueOrThrow({
                        where: { id: sessionId },
                        select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
                    });
                    return {
                        ok: true,
                        didMaterialize: false,
                        pendingCount: repaired.pendingCount,
                        pendingBlockedCount: repaired.pendingBlockedCount,
                        pendingVersion: repaired.pendingVersion,
                        deliveryState: noopDeliveryState,
                    } as const;
                }

                return {
                    ok: true,
                    didMaterialize: false,
                    pendingCount: sessionBefore.pendingCount,
                    pendingBlockedCount: sessionBefore.pendingBlockedCount,
                    pendingVersion: sessionBefore.pendingVersion,
                    deliveryState: noopDeliveryState,
                } as const;
            }

            const localId = nextPending.localId;
            // Starting a turn is a new admission (owner ruling 2026-11-20, RU2 item 1): the turn
            // admitted before a withdrawal finishes, but the publisher's current Machine access
            // decides the next one. A rejoin above settles an already-claimed row and skips this.
            if ('machineId' in publisherAuthority && !await hasCurrentSessionScopedMachineAccessInTx({
                tx, accountId: publisherAuthority.accountId, machineId: publisherAuthority.machineId, sessionId,
            })) {
                return await holdWithdrawnPublisherPendingInputInTx({ tx, authority: publisherAuthority,
                    sessionId, targetExecutionRunId: params.targetExecutionRunId, noopDeliveryState });
            }
            if (!await isSessionInputTargetCurrentForPublisherInTx(tx, nextPending.inputAdmissionReceipt, params.publisherAuthority)) {
                return { ok: false, error: "forbidden", refusalCause: "queued_input_target_not_current" } as const;
            }
            const providerAction = "localId" in invocationSelection
                ? invocationSelection.providerAction
                : "send";
            const requestedAction = normalizePendingRequestedActionV1(nextPending.requestedAction, 'stored');
            if (retainedFollowWakeSource !== undefined && (requestedAction.kind !== 'enqueue' || providerAction !== 'send'
                || readPendingFollowWakeCoalescingSource(nextPending.inputAdmissionReceipt) !== retainedFollowWakeSource)) {
                return { ok: true, didMaterialize: false, pendingCount: sessionBefore.pendingCount,
                    pendingBlockedCount: sessionBefore.pendingBlockedCount, pendingVersion: sessionBefore.pendingVersion,
                    deferredReason: 'waiting_for_predecessor', deliveryState: noopDeliveryState } as const;
            }
            const isActivityBlindAction = nextPending.deliveryBlockedReason === RETURNED_CONDITIONAL_STEER_REASON
                || (requestedAction.kind !== 'recover_execution_run'
                    && resolvePendingPriorityInvocation(requestedAction.kind, foregroundState, false) !== null);
            const requiresRuntimeActivityRevision = params.targetExecutionRunId === null && deliveryTiming === "after_runtime_idle"
                && !isActivityBlindAction;
            // The fenced Session row supplies the revision used by the idle decision.
            // A runner that sends an explicit revision still gets its precondition checked.
            if (
                requiresRuntimeActivityRevision
                && params.expectedRuntimeActivityRevision !== undefined
                && Number(sessionBefore.runtimeActivityRevision) !== params.expectedRuntimeActivityRevision
            ) return { ok: false, error: "forbidden", refusalCause: "runtime_activity_revision_mismatch" } as const;
            const selectedBody = await tx.sessionPendingMessage.findUniqueOrThrow({
                where: { sessionId_localId: { sessionId, localId } },
                select: { content: true, ...('kind' in publisherAuthority ? { requesterBootstrap: true } : {}) },
            });
            const requester = 'kind' in publisherAuthority
                ? readHomeCloudPendingRequester(selectedBody.requesterBootstrap) : undefined;
            if ('kind' in publisherAuthority && !requester) {
                return { ok: false, error: "forbidden", refusalCause: "home_requester_missing" } as const;
            }
            const content = toSessionMessageContentFromPending(selectedBody.content as PrismaJson.SessionPendingMessageContent);
            const messageRole = resolveSessionMessageRole({
                content,
                suppliedRole: nextPending.messageRole,
                telemetry: {
                    sessionId,
                    storageMode: sessionEncryptionMode,
                    source: "pending-materialization",
                },
            }).messageRole;

            const writeKind: SessionStoredContentKind = content.t === "plain" ? "plain" : "encrypted";
            if (!isStoredContentKindAllowedForSessionByStoragePolicy(policy.storagePolicy, sessionEncryptionMode, writeKind)) {
                return { ok: false, error: "invalid-params" } as const;
            }

            const existingTranscriptMessage = await tx.sessionMessage.findFirst({
                    where: { sessionId, localId },
                    select: { contentBytes: true, id: true, seq: true, sidechainId: true, content: true, messageRole: true },
                }).then(row => decodeStoredSessionMessage(row));
                const conflict = existingTranscriptMessage && readMaterializationTranscriptConflict(
                    existingTranscriptMessage,
                    { content, messageRole },
                    params.targetExecutionRunId,
                    params.expectedSidechainId,
                );
                if (conflict) {
                    return await blockPendingClaimInTx({
                        tx,
                        committedFence,
                        sessionId,
                        row: nextPending,
                        targetExecutionRunId: params.targetExecutionRunId,
                        reason: conflict,
                        sessionBefore,
                        deliveryState: null,
                        noopDeliveryState,
                    });
                }

                const deliveringFields = pendingDeliveryStatusToPersistence({ status: "delivering" });
                const claimed = await tx.sessionPendingMessage.updateMany({
                    where: {
                        sessionId,
                        localId,
                        ...pendingMessageEligibleForMaterializationWhere,
                        targetExecutionRunId: params.targetExecutionRunId,
                        providerAction: null,
                    },
                    data: {
                        status: deliveringFields.status,
                        deliveryState: deliveringFields.deliveryState,
                        deliveryBlockedReason: deliveringFields.deliveryBlockedReason,
                        discardedReason: deliveringFields.discardedReason,
                        providerAction,
                    },
                });
                if (claimed.count === 0) {
                    const latestSession = await tx.session.findUniqueOrThrow({
                        where: { id: sessionId },
                        select: { pendingCount: true, pendingBlockedCount: true, pendingVersion: true },
                    });
                    return {
                        ok: true,
                        didMaterialize: false,
                        pendingCount: latestSession.pendingCount,
                        pendingBlockedCount: latestSession.pendingBlockedCount,
                        pendingVersion: latestSession.pendingVersion,
                        deliveryState: noopDeliveryState,
                    } as const;
                }

                if (params.targetExecutionRunId === null) await reconcilePendingActivationAuthorizationForRemovedRequestInTx({
                    tx,
                    sessionId,
                    requestId: localId,
                });

                const { pendingCount, pendingBlockedCount } = await readPendingQueueCountsInTx(tx, {
                    sessionId,
                    targetExecutionRunId: null,
                });
                const sessionFence = await tx.session.updateMany({
                    where: {
                        id: sessionId,
                        active: true,
                        archivedAt: null,
                        lastActiveAt: committedFence,
                        ...(requiresRuntimeActivityRevision
                            ? { runtimeActivityRevision: sessionBefore.runtimeActivityRevision }
                            : {}),
                    },
                    data: { pendingCount, pendingBlockedCount, pendingVersion: { increment: 1 } },
                });
                if (sessionFence.count !== 1) throw new PublisherAuthorityLostError();
                const session = await tx.session.findUniqueOrThrow({
                    where: { id: sessionId },
                    select: withSessionContentSelect({
                        ...SESSION_TRANSCRIPT_PUBLICATION_SELECT,
                        pendingCount: true,
                        pendingBlockedCount: true,
                        pendingVersion: true,
                        pendingPermissionRequestCount: true,
                        pendingUserActionRequestCount: true,
                        active: true,
                        archivedAt: true,
                    }),
                }).then(decodeSessionStoredContent);

                const recipientCursorsPending = await markPendingStateChangedRecipients({
                    tx,
                    sessionId,
                    pendingVersion: session.pendingVersion,
                    pendingCount: session.pendingCount,
                    pendingBlockedCount: session.pendingBlockedCount,
                });

                return {
                    ok: true,
                    didMaterialize: true,
                    didWriteMessage: false,
                    ...(requester ? { [homeCloudPendingRequester]: requester } : {}),
                    ...('kind' in publisherAuthority ? { [freshHomeCloudPendingClaim]: true as const } : {}),
                    message: {
                        id: existingTranscriptMessage?.id ?? null,
                        seq: existingTranscriptMessage?.seq ?? null,
                        localId,
                        messageRole,
                        content,
                        requestedAction,
                        providerAction,
                        inputAdmissionReceipt: readPendingInputAdmissionReceipt(nextPending.inputAdmissionReceipt),
                        ...(wasRefusedInputSentAgain(nextPending.requestedAction) ? { sentAgainAfterRefusal: true as const } : {}),
                        createdAt: nextPending.createdAt,
                        updatedAt: nextPending.updatedAt,
                    },
                    recipientCursorsMessage: [] as SessionRecipientPublication[],
                    recipientCursorsPending,
                    pendingCount: session.pendingCount,
                    pendingBlockedCount: session.pendingBlockedCount,
                    pendingVersion: session.pendingVersion,
                    deliveryState: materializedDeliveryState,
                    badgeAttentionChanged: didSessionActivityBadgeSignalChange(
                        sessionBefore,
                        {
                            seq: session.seq,
                            pendingCount: session.pendingCount,
                            pendingBlockedCount: session.pendingBlockedCount,
                            pendingPermissionRequestCount: session.pendingPermissionRequestCount,
                            pendingUserActionRequestCount: session.pendingUserActionRequestCount,
                            active: session.active,
                            archivedAt: session.archivedAt,
                        },
                    ),
            } as const;
        })();
        if (result.ok && result.didMaterialize) {
            logger.debug({
                sessionId,
                didMaterialize: true,
                localId: result.message.localId,
                messageSeq: result.message.seq,
                messageRole: result.message.messageRole,
                didWriteMessage: result.didWriteMessage,
                pendingCount: result.pendingCount,
                pendingBlockedCount: result.pendingBlockedCount,
                pendingVersion: result.pendingVersion,
            }, "session.pending.materialize");
        }
        return result;
}
