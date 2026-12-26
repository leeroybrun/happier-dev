import type { PendingMaterializationRefusalCause } from "@/app/session/pending/materializeNextPendingMessage";
import { isPendingForegroundState, type PendingForegroundState } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { projectActionFailureCauseV1 } from '@happier-dev/protocol/actions/actionExecutionResult';
import { rejectUnavailableSessionInputV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import { readPrismaDriverErrorCause } from "@/storage/prismaErrors";
import { isTransactionStorageError } from '@/storage/transactionErrors';
import { sessionAliveEventsCounter, socketMessageAckCounter, websocketEventsCounter } from "@/app/monitoring/metrics/index";
import {
    buildMessageUpdatedUpdate,
    buildNewMessageUpdate,
    buildPendingResolvedMessageUpdate,
    buildSessionActivityEphemeral,
    buildUpdateSessionUpdate,
    ClientConnection,
    eventRouter,
} from "@/app/events/eventRouter";
import { resolveSessionMessageAccountActor } from "@/app/session/messages/projectSessionMessageAccountActors";
import { db } from "@/storage/db";
import { bindSessionTranscriptApprovalVisualPublication } from '@/app/session/sessionTranscriptApprovalVisualPublication';
import { RetainedContextPendingMaterializeRequestV5Schema } from '@happier-dev/protocol/sessions/pending/retainedPendingContextV1';
import {
    SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_EVENT_V1,
    SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_V1,
    SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_V2,
    SESSION_TRANSCRIPT_OBSERVATION_BATCH_EVENT_V1,
    SESSION_TRANSCRIPT_OBSERVATION_EVENT_V1,
    SessionTranscriptObservationBatchAckV1Schema,
    SessionTranscriptObservationBatchInputV1Schema,
    SessionTranscriptObservationAckV1Schema,
    SessionTranscriptObservationCapabilityAckSchema,
    SessionTranscriptObservationCapabilityRequestSchema,
    SessionTranscriptObservationInputSchema,
} from '@happier-dev/protocol/sessions/messages/transcriptObservationV1';
import { isServerFeatureEnabledForHome, isServerFeatureEnabledForRequest, readHomeEffectiveEnv } from "@/app/features/catalog/serverFeatureGate";
import { AsyncLock, isLockAdmissionDeadlineExceededError } from "@/utils/runtime/lock";
import { debug, error as logError, log } from "@/utils/logging/log";
import { randomUUID } from 'node:crypto';
import { recordWebLatencyPhase, timeWebLatencyPhase, withWebLatencyTrace } from '@/utils/webLatencyTrace';
import { readSocketMessageDiagnosticsLogsEnabled } from '@/app/home/settings/authDiagnosticsFlag';
import { randomKeyNaked } from "@/utils/keys/randomKeyNaked";
import { Socket } from "socket.io";
import { z } from 'zod/mini';
import type { VerifiedEphemeralSessionRunnerPrincipal } from "@happier-dev/protocol/ephemeralRunner/principal";
import type { VerifiedApiTokenPrincipal } from "@/app/auth/auth";
import { admitApiTokenSessionOperation, isRestrictedAuthTokenKind } from "@/app/api/utils/apiTokenRouteAdmission";
import { logUnexpectedRequestError } from '@/app/api/utils/logUnexpectedRequestError';
import { API_TOKEN_SOCKET_EVENT_ACTIONS } from '@happier-dev/protocol/socketRpc';
import { hasCurrentSocketCredential } from "./socketCredentialCurrentness";
import {
    applySessionTurnMutation,
    applySessionReadCursorOperation,
    createSessionMessage,
    toEnvelopeTupleCurrentViewSource,
    updateAdmittedSessionMetadataEnvelopeTuple,
    updateSessionAgentState,
    updateSessionMetadata,
} from "@/app/session/sessionWriteService";
import { SESSION_METADATA_LAYOUT_VERSION_V1, SessionMetadataTuplePatchV1Schema } from '@happier-dev/protocol/sessions/metadata/sessionMetadataSchemasV1';
import { isRestrictedRuntimeSessionPatchAllowed } from "@/app/session/metadata/restrictedRuntimeSessionPatch";
import type { RestrictedSocketAdmission } from "./restrictedSocketAdmission";
import { publishSessionReadyProjectionUpdate } from "@/app/session/ready/publishSessionReadyProjectionUpdate";
import { publishSessionTurnMutationAfterCommit } from "@/app/session/turns/publishSessionTurnMutationUpdate";
import { publishSessionAfterCommit } from "@/app/session/publishSessionAfterCommit";
import { publishSessionReadCursorUpdate } from "@/app/session/readCursor/publishSessionReadCursorUpdate";
import { publishSessionCurrentViewUpdates } from "@/app/session/metadata/publishSessionCurrentViewUpdates";
import { resolvePresenceTimeoutConfig } from "@/app/presence/timeout";
import {
    blockPendingDelivery,
    mapPendingMaterializationError,
    materializeNextPendingMessageInTx,
    readSessionPendingState,
    resolveAcceptedPendingDelivery,
    settlePendingInputAdmission,
} from "@/app/session/pending/pendingMessageService";
import {
    publishAcceptedPendingSettlement,
    publishBlockedPendingDelivery,
    publishPendingInputAdmissionSettlement,
    publishPendingMaterializationState,
} from '@/app/session/pending/publishPendingSettlement';
import { serializePendingMaterializedMessage } from "@/app/session/pending/serializePendingMaterializedMessage";
import { emitPendingChanged } from "@/app/session/pending/publishPendingMutation";
import { normalizeIncomingSessionMessageContent } from "@/app/session/messageContent/normalizeIncomingSessionMessageContent";
import { publishRuntimeTranscriptObservation, writeRuntimeTranscriptObservation } from "@/app/session/messages/runtimeTranscriptObservation";
import { resolveStructuralSessionAccess } from "@/app/session/access/sessionAccess";
import { readSessionAccessAuthenticationFromSocket } from "@/app/session/access/sessionAccessAuthentication";
import { parseSessionMessageSidechainId } from "@/app/session/parseSessionMessageSidechainId";
import { SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2, SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2, SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2, SessionPendingExecutionRunMaterializeNextRequestV2Schema, SessionPendingExecutionRunMaterializeNextResponseV2Schema, SessionPendingExecutionRunAcceptedRequestV2Schema, SessionPendingExecutionRunAcceptedResponseV2Schema, SessionPendingExecutionRunBlockRequestV2Schema, SessionPendingExecutionRunBlockResponseV2Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { ACCEPTED_PENDING_SETTLEMENT_EVENT_V1, AcceptedPendingSettlementRequestV1Schema, AcceptedPendingSettlementResponseV1Schema } from '@happier-dev/protocol/sessions/pending/acceptedPendingSettlementV1';
import { ExecutionRunSessionUpdateStateSchema } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { parseSessionRuntimeActivityProjectionFields } from '@happier-dev/protocol/sessions/runtime/activity/sessionRuntimeActivity';
import { isSessionAgentTransitionDividerLocalId } from '@happier-dev/protocol/sessions/agentTransitionDivider';
import { PendingClaimCustodySchema } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { SessionMessageRoleSchema } from '@happier-dev/protocol/sessions/messages/sessionMessageRole';
import { RetainedPendingContextV1Schema, type RetainedPendingContextV1 } from '@happier-dev/protocol/sessions/pending/retainedPendingContextV1';
import { SESSION_PUBLISHER_AUTHORITY_CHECK_EVENT, SessionPublisherAuthorityCheckAckSchema, SessionPublisherAuthorityCheckRequestSchema, SESSION_RUNTIME_ACTIVITY_CLOSE_EVENT, SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT, SessionRuntimeActivityCloseAckSchema, SessionRuntimeActivityCloseRequestSchema, SessionRuntimeActivitySnapshotAckSchema, SessionRuntimeActivitySnapshotRequestSchema } from '@happier-dev/protocol/sessions/runtime/activity/transport';
import { SessionTurnMutationV1Schema } from '@happier-dev/protocol/sessions/turns/sessionTurnMutationV1';
import { SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1, SessionPendingAdmissionSettlementRequestV1Schema, SessionPendingAdmissionSettlementResponseV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingAdmissionSettlementV1';
import { SessionUserActionRequiredOccurrenceV1Schema } from '@happier-dev/protocol/sessions/userActionRequiredOccurrenceV1';
import { SESSION_FOLLOW_OBSERVE_PENDING_EVENT_V1, SESSION_FOLLOW_ACKNOWLEDGE_EVENT_V1, SessionFollowObservePendingRequestV1Schema, SessionFollowObservePendingResponseV1Schema, SessionFollowAcknowledgeRequestV1Schema, SessionFollowAcknowledgeResponseV1Schema } from '@happier-dev/protocol/sessions/follow/sessionFollowTransportV1';
import { ACCOUNT_VOICE_FOLLOW_OBSERVE_PENDING_EVENT_V1, ACCOUNT_VOICE_FOLLOW_ACKNOWLEDGE_EVENT_V1, AccountVoiceFollowObservePendingRequestV1Schema, AccountVoiceFollowObservePendingResponseV1Schema, AccountVoiceFollowAcknowledgeRequestV1Schema, AccountVoiceFollowAcknowledgeResponseV1Schema } from '@happier-dev/protocol/sessions/follow/accountVoiceFollowTransportV1';
import { supportsMachineSessionFollowContextV1 } from '@happier-dev/protocol/machines/operationProtocolCapabilitiesV1';
import { retainCurrentExecutionRunFollowObservations } from '@/app/session/follow/executionRunFollowSource';
import { createServerRpcForwarder } from '@/app/api/socket/serverRpcForwarder';
import { DISCUSSION_AGENT_POST_EVENT_V1, DiscussionAgentPublisherPublicationV1Schema, DiscussionAgentPublisherResponseV1Schema, isDiscussionRequestWithinTransportBudgetV1 } from '@happier-dev/protocol/discussions/api';
import { TranscriptStreamSegmentDeltaEphemeralMessageSchema, TranscriptStreamSegmentEphemeralMessageSchema } from "@happier-dev/protocol/updates";
import type { SessionEndAckResponse } from "@happier-dev/protocol/updates";
import { scheduleTrackedSessionBadgeRefresh } from "@/app/activity/refreshAccountActivityBadgePushes";
import { didSessionActivityBadgeSignalChange } from "@/app/activity/accountActivityBadge";
import { canTargetSessionFromSocket } from "./sessionScopedBinding";

type RestrictedSessionSocketAdmission = Extract<RestrictedSocketAdmission, Readonly<{ kind: "restricted-session" }>>;
import { admitCurrentSessionPublication } from './currentSessionPublicationAdmission';
import { hasExactCurrentPublisherAuthorityInTx } from "@/app/session/pending/hasExactCurrentPublisherAuthorityInTx";
import { SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1, SessionMessageReplyMutationV1Schema, SessionMessageReplyMutationResultV1Schema,
    SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1, SessionMessageReplySourceTurnReleaseV1Schema, SessionMessageReplySourceTurnReleaseResultV1Schema } from '@happier-dev/protocol/sessions/messages/sessionMessageReplyV1';
import { isSessionInputSourceCurrentInTx, mutateSessionMessageReplyInTx, releaseSessionMessageReplySourceTurnInTx } from '@/app/session/messages/sessionMessageReply';
import {
    acknowledgeSessionFollowFrontierInTx,
    acknowledgeAdmittedSessionFollowInputInTx,
    observePendingSessionFollowForDestinationInTx,
    readSessionFollowTerminalAckFacts,
} from "@/app/session/follow/sessionFollowEdgeService";
import {
    acknowledgeAccountVoiceFollowInTx,
    observePendingAccountVoiceFollowInTx,
} from "@/app/session/follow/accountFollowService";
import { createDiscussionInTx, postPreparedDiscussionMessageInTx, prepareDiscussionCreationMutationAccounts, prepareDiscussionPostMutationAccounts } from "@/app/discussions/mutations";
import { reconcileDiscussionCreationIdentityRace } from '@/app/discussions/createIdentityReconciliation';
import type { createSessionPublisherPresence, CurrentSessionPublisherAuthority, SessionPublisherBinding } from "@/app/presence/sessionPublisherPresence";
import type { TeamCredentialExecutionRunCurrentnessResolver } from "@/app/teams/credentials/providerBrokerAdmission";
import { publishSessionPublisherClose } from "@/app/presence/publishSessionPublisherClose";
import { publishSessionOnline, publishSessionPublisherReachability } from "@/app/presence/publishSessionPublisherReachability";
import {
    loadSessionTranscriptPublicationRecipientProjection,
    projectSessionTranscriptPublicationRealtimeProjection,
    projectSessionTranscriptPublicationUnanchoredProjection,
} from "@/app/session/sessionTranscriptPublicationPolicy";
import {
    isTransactionDeadlineExceededError,
} from "@/storage/inTx";

function resolveReadyOwnerActivityDelivery(localId: unknown): "rich_sender" | "home_required" {
    if (typeof localId === "string" && localId.startsWith("activity-ready-home_required:")) {
        return "home_required";
    }
    // Supported predecessor runtimes used opaque local ids and the rich owner
    // sender. Current runtimes explicitly encode sender absence in that already
    // backward-compatible id field.
    return "rich_sender";
}

const RELEASED_UI_V0_2_0_DIRECT_USER_MESSAGE_SENT_FROM = new Set(["web", "ios", "android", "mac", "pending_send_now", "retry"]);
const PENDING_MATERIALIZATION_RETRY_AFTER_MS = 1_000;
const ExecutionRunSessionUpdateStateSocketSchema = z.object(ExecutionRunSessionUpdateStateSchema.shape);
const TranscriptStreamSegmentEphemeralSocketMessageSchema = z.object(TranscriptStreamSegmentEphemeralMessageSchema.shape);
const TranscriptStreamSegmentDeltaEphemeralSocketMessageSchema = z.object(TranscriptStreamSegmentDeltaEphemeralMessageSchema.shape);

function isReleasedUiV020DirectUserMessagePayload(data: unknown): boolean {
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    const record = data as Record<string, unknown>;
    if (readPendingLocalId(record.localId) === null) return false;
    if ("messageRole" in record) return false;
    const sentFrom = typeof record.sentFrom === "string" ? record.sentFrom : "";
    if (!RELEASED_UI_V0_2_0_DIRECT_USER_MESSAGE_SENT_FROM.has(sentFrom)) return false;
    if (typeof record.permissionMode !== "string" || record.permissionMode.trim().length === 0) return false;
    if (typeof record.sessionEventType === "string" && record.sessionEventType.trim().length > 0) return false;
    if (typeof record.sidechainId === "string" && record.sidechainId.trim().length > 0) return false;
    return true;
}

function resolveSocketSuppliedMessageRole(data: unknown): unknown {
    if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
    return "messageRole" in data ? (data as { messageRole?: unknown }).messageRole : undefined;
}

function readSocketPayloadField(data: unknown, field: string): unknown {
    return typeof data === "object" && data !== null && !Array.isArray(data) && Object.hasOwn(data, field)
        ? (data as Readonly<Record<string, unknown>>)[field]
        : undefined;
}

function readSocketPayloadRecordField(data: unknown, field: string): Readonly<Record<string, unknown>> | null {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const value = (data as Record<string, unknown>)[field];
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Readonly<Record<string, unknown>>
        : null;
}

type SessionEndSocketPayload = Readonly<{
    sid?: unknown;
    time?: unknown;
}>;

function readExpectedRuntimeActivityRevision(data: unknown): number | null {
    if (!data || typeof data !== 'object') return null;
    const revision = (data as Record<string, unknown>).expectedRuntimeActivityRevision;
    return typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0
        ? revision
        : null;
}

function resolvePendingMaterializeDeliveryStateOptIn(data: unknown): "provider" | undefined {
    if (!data || typeof data !== "object") return undefined;
    const deliveryState = (data as { deliveryState?: unknown }).deliveryState;
    return deliveryState === "provider" ? "provider" : undefined;
}

function resolvePendingMaterializeDeliveryTiming(data: unknown): "after_foreground_ready" | "after_runtime_idle" | undefined {
    if (!data || typeof data !== "object") return undefined;
    const deliveryTiming = (data as { deliveryTiming?: unknown }).deliveryTiming;
    return deliveryTiming === "after_runtime_idle" || deliveryTiming === "after_foreground_ready" ? deliveryTiming : undefined;
}

function resolvePendingMaterializeForegroundState(data: unknown): PendingForegroundState | undefined {
    if (!data || typeof data !== "object") return undefined;
    const foregroundState = (data as { foregroundState?: unknown }).foregroundState;
    return isPendingForegroundState(foregroundState) ? foregroundState : undefined;
}

function toPendingSocketState(value: { pendingCount: number; pendingBlockedCount?: number; pendingVersion: number }) {
    return {
        pendingCount: value.pendingCount,
        ...(typeof value.pendingBlockedCount === "number" ? { pendingBlockedCount: value.pendingBlockedCount } : {}),
        pendingVersion: value.pendingVersion,
    };
}

type TrustedSessionPublisher = Readonly<{
    presence: ReturnType<typeof createSessionPublisherPresence>;
    binding: SessionPublisherBinding;
}>;

const FOLLOW_ACK_ERROR_NAMES = new Set([
    'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ZodError', '$ZodError',
    'PrismaClientKnownRequestError', 'PrismaClientUnknownRequestError', 'PrismaClientValidationError',
    'PrismaClientInitializationError', 'PrismaClientRustPanicError',
    'TransactionConflictExhaustedError', 'TransactionAcquisitionUnavailableError',
    'TransactionDeadlineExceededError', 'TransactionReplayRequiredError', 'LockAdmissionDeadlineExceededError',
]);

/** Prisma messages/metadata may contain query inputs; retain only typed failure codes and causes. */
function sessionFollowAckErrorCauses(error: unknown) {
    const causes: Array<{ name: string; code?: string; sqlState?: string }> = [];
    const seen = new Set<unknown>();
    let cause = error;
    while (cause !== null && cause !== undefined && !seen.has(cause)) {
        seen.add(cause);
        const name = cause instanceof Error && FOLLOW_ACK_ERROR_NAMES.has(cause.name) ? cause.name : 'UnknownError';
        const record = typeof cause === 'object' && cause !== null ? cause : null;
        const code = record && 'code' in record && typeof record.code === 'string'
            && (/^P\d{4}$/.test(record.code) || record.code === 'SQLITE_BUSY'
                || record.code === 'database_transaction_conflict_exhausted')
            ? record.code : undefined;
        const driverCode = readPrismaDriverErrorCause(cause)?.code;
        const sqlState = code === undefined && record && 'code' in record
            && typeof record.code === 'string' && /^[0-9A-Z]{5}$/.test(record.code)
            ? record.code : driverCode !== undefined && /^[0-9A-Z]{5}$/.test(driverCode)
                ? driverCode : undefined;
        causes.push({ name, ...(code ? { code } : {}), ...(sqlState ? { sqlState } : {}) });
        cause = record && 'cause' in record ? record.cause : undefined;
    }
    return causes;
}

const releasedAliveOperationTails = new WeakMap<object, Promise<void>>();
const RELEASED_ALIVE_PERSISTENCE_INTERVAL_MS = 60_000;
const RELEASED_ALIVE_FAILURE_BACKOFF_BASE_MS = 2_000;

/**
 * How long the alive persistence throttle holds after a settled failure. The first failure holds
 * for nothing, so a one-off contention is still retried on the very next heartbeat; consecutive
 * failures back off exponentially up to the ordinary persistence interval, so a saturated database
 * stops being answered with more write pressure (heartbeats arrive every 2s while thinking).
 */
function resolveReleasedAliveFailureHoldMs(failureStreak: number, maxBackoffMs: number): number {
    if (failureStreak <= 1) return 0;
    return Math.min(
        maxBackoffMs,
        RELEASED_ALIVE_FAILURE_BACKOFF_BASE_MS * 2 ** (failureStreak - 2),
    );
}

/** One transition of a publisher at a time on this Server: each takes a transaction, and SQLite has one connection for them. */
async function serializeReleasedAlivePersistence<T>(
    presence: TrustedSessionPublisher["presence"],
    operation: () => Promise<T>,
): Promise<T> {
    const prior = releasedAliveOperationTails.get(presence) ?? Promise.resolve();
    const result = prior.catch(() => {}).then(operation);
    releasedAliveOperationTails.set(presence, result.then(() => {}, () => {}));
    return await result;
}

const SessionUserActionRequiredOccurrencesArraySchema = z.array(SessionUserActionRequiredOccurrenceV1Schema);

export function sessionUpdateHandler(
    userId: string,
    socket: Socket,
    connection: ClientConnection,
    trustedSessionPublisher?: TrustedSessionPublisher,
    admission?: Readonly<{
        principalKind: "ephemeral-session-runner";
        principal: VerifiedEphemeralSessionRunnerPrincipal;
    }> | Readonly<{
        principalKind: "api-token-session-viewer";
        principal: VerifiedApiTokenPrincipal;
        resolveSessionMachine?: (input: Readonly<{ accountId: string; sessionId: string }>) => Promise<string | null>;
    }>,
    dependencies?: Readonly<{
        resolveExecutionRunCurrentness: TeamCredentialExecutionRunCurrentnessResolver;
    }>,
) {
    const registerSessionEvent = (event: Parameters<Socket["on"]>[0], listener: Parameters<Socket["on"]>[1]) => {
        if (admission?.principalKind === "api-token-session-viewer" && event !== "disconnect"
            && !Object.prototype.hasOwnProperty.call(API_TOKEN_SOCKET_EVENT_ACTIONS, event)) return socket;
        if (process.env.HAPPIER_WEB_LATENCY_TRACE !== '1' || event === 'disconnect') return socket.on(event, listener);
        return socket.on(event, (...args: Parameters<typeof listener>) => withWebLatencyTrace(
            randomUUID(),
            () => timeWebLatencyPhase(`socket.${String(event)}`, () => listener.apply(socket, args)),
            trustedSessionPublisher?.binding.sessionId,
        ));
    };
    // Publisher packets use the Session transport. The handler still checks
    // binding and current publisher authority for every registered mutation.
    const registerPublisherEvent: typeof registerSessionEvent = (event, listener) =>
        connection.connectionType === "session-scoped" ? registerSessionEvent(event, listener) : socket;

    let legacyAliveInFlight = false;
    // Bound retained observations by expiry without changing the default settled-write cadence.
    const observationRefreshWindowMs = resolvePresenceTimeoutConfig().sessionTimeoutMs / 2;
    let nextLegacyAliveAttemptAtMs: number | null = null;
    let legacyAliveFailureStreak = 0;
    let pendingLegacyAlive: Readonly<{
        observedAtMs: number;
        sessionId: string;
        retainedContext?: RetainedPendingContextV1;
    }> | null = null;
    let legacyAliveTimer: ReturnType<typeof setTimeout> | null = null;
    let legacyAliveStopped = false;
    const clearPendingLegacyAlive = (): void => {
        pendingLegacyAlive = null;
        if (legacyAliveTimer !== null) clearTimeout(legacyAliveTimer);
        legacyAliveTimer = null;
    };
    const stopLegacyAlive = (): void => {
        legacyAliveStopped = true;
        clearPendingLegacyAlive();
    };
    registerPublisherEvent("disconnect", stopLegacyAlive);
    // The authenticated publisher reports whether it owns rich delivery to the
    // Account owner. Keep that fact with this exact socket/publisher authority so
    // later committed turn failures use the same centralized Activity routing
    // decision. Released persistent publishers omitted the field but did own
    // the rich sender; ephemeral Runner Machines are still rejected as rich
    // senders by the Activity owner after it validates the exact current
    // publisher authority and Machine kind.
    let ownerActivityDelivery: "rich_sender" | "home_required" | undefined;

    const composeSessionActivityRuntimeComposition = (
        publisherAuthority: CurrentSessionPublisherAuthority,
        delivery = ownerActivityDelivery ?? "rich_sender",
        wasReported = ownerActivityDelivery !== undefined,
    ) => ({ publisherAuthority, ownerActivityDelivery: delivery,
        ...(wasReported ? { ownerActivityDeliveryWasReported: true as const } : {}),
    });

    const resolveSessionActivityRuntimeComposition = async (
        sessionId: string,
        delivery: "rich_sender" | "home_required",
        wasReported = ownerActivityDelivery !== undefined,
    ): Promise<Readonly<{
        publisherAuthority: CurrentSessionPublisherAuthority;
        ownerActivityDelivery: "rich_sender" | "home_required";
        ownerActivityDeliveryWasReported?: true;
    }> | undefined> => {
        const publisher = trustedSessionPublisher;
        if (!publisher || publisher.binding.sessionId !== sessionId) return undefined;
        const publisherAuthority = await publisher.presence.runAsCurrentPublisher({
            socket,
            operation: async (authority) => authority,
        });
        return publisherAuthority ? composeSessionActivityRuntimeComposition(publisherAuthority, delivery, wasReported) : undefined;
    };

    registerPublisherEvent(
        SESSION_PUBLISHER_AUTHORITY_CHECK_EVENT,
        async (data: unknown, callback?: (response: unknown) => void) => {
            const respond = (response: unknown) =>
                callback?.(SessionPublisherAuthorityCheckAckSchema.parse(response));
            const request =
                SessionPublisherAuthorityCheckRequestSchema.safeParse(data);
            if (
                !request.success
                || !trustedSessionPublisher
                || trustedSessionPublisher.binding.sessionId
                    !== request.data.sessionId
                || !canTargetSessionFromSocket({
                    socket,
                    connection,
                    sessionId: request.data.sessionId,
                })
            ) {
                respond({ status: "rejected", reason: "invalid_request" });
                return;
            }
            try {
                const publisherPrecondition =
                    await trustedSessionPublisher.presence
                        .readCurrentPublisherPrecondition({
                        socket,
                    });
                respond(publisherPrecondition
                    ? {
                        status: "current",
                        sessionId: request.data.sessionId,
                        publisherPrecondition,
                    }
                    : {
                        status: "superseded",
                        sessionId: request.data.sessionId,
                    });
            } catch {
                respond({
                    status: "retryable",
                    sessionId: request.data.sessionId,
                    reason: "internal",
                });
            }
        },
    );

    registerPublisherEvent(SESSION_MESSAGE_REPLY_RELEASE_SOURCE_TURN_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionMessageReplySourceTurnReleaseResultV1Schema.parse(response));
        const request = SessionMessageReplySourceTurnReleaseV1Schema.safeParse(data);
        if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.sessionId
            || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.sessionId })) {
            respond({ v: 1, ok: false, error: 'invalid_request' }); return;
        }
        try {
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({ socket, isolationLevel: 'ReadCommitted',
                operation: (publisherAuthority, tx) => releaseSessionMessageReplySourceTurnInTx(tx, { accountId: userId, request: request.data, publisherAuthority }) });
            respond(result ?? { v: 1, ok: false, error: 'forbidden' });
        } catch { respond({ v: 1, ok: false, error: 'unavailable' }); }
    });

    // Machine recovery uses this event too. Only the authenticated carrier's
    // owner may parse and acknowledge it; Socket.IO dispatches every listener.
    if (connection.connectionType === 'session-scoped') registerSessionEvent(SESSION_MESSAGE_REPLY_MUTATE_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionMessageReplyMutationResultV1Schema.parse(response));
        const request = SessionMessageReplyMutationV1Schema.safeParse(data);
        if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.sessionId
            || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.sessionId })) {
            respond({ v: 1, ok: false, error: 'invalid_request' });
            return;
        }
        try {
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({ socket, isolationLevel: 'ReadCommitted',
                operation: (publisherAuthority, tx) => mutateSessionMessageReplyInTx(tx, { accountId: userId,
                    mutation: request.data, publisherAuthority, authentication: readSessionAccessAuthenticationFromSocket(socket) }) });
            respond(result ?? { v: 1, ok: false, error: 'forbidden' });
        } catch {
            respond({ v: 1, ok: false, error: 'unavailable' });
        }
    });

    // The same event's reviewed Machine carrier belongs to machineUpdateHandler;
    // registering both listeners would race a rejection ACK against its commit.
    if (connection.connectionType !== 'machine-scoped') registerSessionEvent(DISCUSSION_AGENT_POST_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(DiscussionAgentPublisherResponseV1Schema.parse(response));
        const request = DiscussionAgentPublisherPublicationV1Schema.safeParse(data);
        try {
            if (!await isServerFeatureEnabledForHome("sessions.conversations")) {
                respond({ ok: false, v: 1, error: "discussions_unavailable" });
                return;
            }
            if (!request.success) {
                respond({ ok: false, v: 1, error: "discussion_invalid_content" });
                return;
            }
            // The trusted publisher carrier accepts exactly the same stored
            // Discussion request budget as the canonical HTTP route. Provenance
            // stamping is a transport distinction, not a larger body allowance.
            if (!isDiscussionRequestWithinTransportBudgetV1(request.data.request)) {
                respond({ ok: false, v: 1, error: "discussion_invalid_content" });
                return;
            }
            if (
                !trustedSessionPublisher
                || trustedSessionPublisher.binding.sessionId !== request.data.sessionId
                || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.sessionId })
            ) {
                respond({ ok: false, v: 1, error: "discussion_post_denied" });
                return;
            }
            const publisher = trustedSessionPublisher;
            const publication = request.data;
            const actor = {
                actorAccountId: userId,
                producer: {
                    v: 1 as const,
                    kind: "agent" as const,
                    sessionId: publication.sessionId,
                    ...(publication.sourceSession ? { sourceSession: publication.sourceSession } : {}),
                    ...(publication.runId ? { runId: publication.runId } : {}),
                    ...(publication.toolCallId ? { toolCallId: publication.toolCallId } : {}),
                },
                authentication: readSessionAccessAuthenticationFromSocket(socket),
            };
            const append = 'discussionId' in publication ? { ...actor, discussionId: publication.discussionId,
                request: publication.request,
                ...(publication.draftReview ? { draftReview: publication.draftReview } : {}),
                ...(publication.terminalReturn ? { terminalReturn: publication.terminalReturn } : {}),
                ...(publication.replyReturn ? { replyReturn: publication.replyReturn } : {}) } : null;
            const publish = () => publisher.presence.runAsCurrentPublisherInTx({
                socket,
                // The Session publisher ACK is lifetime-bound. Waiting behind
                // its current neighbor must not create a shorter publication
                // deadline; authority is rechecked below and inTx owns its
                // resource acquisition/execution budgets.
                prepare: () => 'discussionId' in publication ? prepareDiscussionPostMutationAccounts(append!)
                    : prepareDiscussionCreationMutationAccounts({ ...actor, request: publication.request }),
                operation: async (authority, tx) => {
                    if (!await hasExactCurrentPublisherAuthorityInTx(
                        tx,
                        authority,
                        userId,
                        request.data.sessionId,
                        undefined,
                        { lockMachineAuthority: true },
                    )) {
                        return null;
                    }
                    if (request.data.sourceSession && (request.data.sourceSession.sourceSessionId !== request.data.sessionId
                        || !await isSessionInputSourceCurrentInTx(tx, userId, request.data.sourceSession))) return null;
                    return 'discussionId' in publication
                        ? await postPreparedDiscussionMessageInTx(tx, append!)
                        : await createDiscussionInTx(tx, { ...actor, request: publication.request });
                },
            });
            const result = 'operation' in request.data && request.data.operation === 'create'
                ? await reconcileDiscussionCreationIdentityRace(publish) : await publish();
            if (result === null) {
                respond({ ok: false, v: 1, error: "discussion_post_denied" });
                return;
            }
            if (!result.ok) {
                respond({ ok: false, v: 1, error: result.error });
                return;
            }
            respond({ ok: true, v: 1, value: result.value });
        } catch (error) {
            log({ module: "websocket", level: "warn" }, `Session Discussion Agent post failed: ${error}`);
            respond({ ok: false, v: 1, error: "discussions_unavailable" });
        }
    });

    // Follow observation/ACK callers wait for their socket lifetime. Storage
    // owns transaction acquisition, execution and retry budgets; these handlers
    // must not impose a shorter request deadline on valid Follow work.
    registerPublisherEvent(SESSION_FOLLOW_OBSERVE_PENDING_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionFollowObservePendingResponseV1Schema.parse(response));
        const request = SessionFollowObservePendingRequestV1Schema.safeParse(data);
        try {
            // One Home configuration read decides both Follow gates of this observation.
            const homeEnv = await readHomeEffectiveEnv();
            if (!isServerFeatureEnabledForRequest("sessions.following", homeEnv)) {
                respond({ ok: false, v: 1, error: "unsupported" });
                return;
            }
            if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.sessionId || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.sessionId })) {
                respond({ ok: false, v: 1, error: request.success ? "forbidden" : "invalid_request" });
                return;
            }
            const autonomousExchangeEnabled = isServerFeatureEnabledForRequest('sessions.autonomousExchange', homeEnv);
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({
                socket,
                authorityMode: "snapshot",
                isolationLevel: "Serializable", // Follow sources, access and frontiers must describe one observation.
                operation: async (authority, tx, verified) => {
                    // The snapshot already proved this exact publisher and generation; re-read only without that proof.
                    if (!verified && !await hasExactCurrentPublisherAuthorityInTx(tx, authority, userId, request.data.sessionId, undefined, { admittedWork: true })) return null;
                    const machine = await tx.machine.findUnique({
                        where: { id: authority.machineId },
                        select: { operationProtocolCapabilities: true },
                    });
                    if (!supportsMachineSessionFollowContextV1(machine?.operationProtocolCapabilities)) {
                        return { unsupported: true as const };
                    }
                    const session = verified ?? await tx.session.findUnique({ where: { id: request.data.sessionId }, select: { publisherGeneration: true } });
                    if (!session) return null;
                    const observation = await observePendingSessionFollowForDestinationInTx(tx, {
                        includeManager: request.data.includeManager,
                        inputLocalIds: request.data.inputLocalIds,
                        principal: admission?.principalKind === "ephemeral-session-runner"
                            ? admission.principal
                            : {
                            kind: "destination_runtime",
                            destinationRuntimeAccountId: userId,
                            authentication: readSessionAccessAuthenticationFromSocket(socket),
                        },
                        destinationSessionId: request.data.sessionId,
                        ...(autonomousExchangeEnabled && request.data.supportsWakeAdmission === true
                            && request.data.wakeAdmission ? { wakeAdmission: request.data.wakeAdmission } : {}),
                    });
                    return { publisherGeneration: session.publisherGeneration, ...observation };
                },
            });
            if (result === null) { respond({ ok: false, v: 1, error: "forbidden" }); return; }
            if ('unsupported' in result) { respond({ ok: false, v: 1, error: "unsupported" }); return; }
            const observations = await retainCurrentExecutionRunFollowObservations({
                app: { forwardRpcForUser: createServerRpcForwarder({ io: socket.nsp.server }) },
                accountId: userId, authentication: readSessionAccessAuthenticationFromSocket(socket), observations: result.observations,
            });
            respond({ ok: true, v: 1, sessionId: request.data.sessionId,
                publisherGeneration: result.publisherGeneration.toString(),
                currentSourceSessionIds: result.currentSourceSessionIds,
                // A pre-contract host cannot run the final pre-effect check;
                // never hand it wake work when this capability is active.
                observations: autonomousExchangeEnabled && request.data.supportsWakeAdmission !== true
                    ? [] : observations,
                ...(request.data.wakeAdmission ? { wakeAdmission:
                    autonomousExchangeEnabled && request.data.supportsWakeAdmission === true
                        ? result.wakeAdmission ?? { status: 'held', code: 'session_input_target_unavailable',
                            failureCause: projectActionFailureCauseV1(undefined, 'session.follow.admission_absent') }
                        : { status: 'held', code: 'session_input_target_unavailable',
                            failureCause: projectActionFailureCauseV1(undefined, 'session.follow.observation_unavailable') } } : {}),
            });
        } catch (error) {
            log({
                module: "websocket",
                level: "warn",
                ...(request.success ? { destinationSessionId: request.data.sessionId } : {}),
                ...(isTransactionDeadlineExceededError(error) && error.transactionClass
                    ? { transactionClass: error.transactionClass }
                    : {}),
            }, `Session Follow observation failed: ${error}`);
            respond({ ok: false, v: 1, error: "internal" });
        }
    });

    registerPublisherEvent(SESSION_FOLLOW_ACKNOWLEDGE_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionFollowAcknowledgeResponseV1Schema.parse(response));
        const request = SessionFollowAcknowledgeRequestV1Schema.safeParse(data);
        let phase = 'feature';
        const diagnose = (causes: ReturnType<typeof sessionFollowAckErrorCauses>) => log({
            module: 'websocket', level: 'warn', operation: 'session_follow_acknowledge', phase,
            ...(request.success ? { destinationSessionId: request.data.destinationSessionId,
                expectedPublisherGeneration: request.data.expectedPublisherGeneration,
                ...('localInputId' in request.data ? { localInputId: request.data.localInputId } : {}),
                ...('sourceSessionId' in request.data ? { sourceSessionId: request.data.sourceSessionId } : {}),
                ...('relation' in request.data ? { relation: request.data.relation } : {}) } : {}),
            causes,
        }, 'Session Follow acknowledgment failed');
        try {
            if (!await isServerFeatureEnabledForHome("sessions.following")) {
                respond({ ok: false, v: 1, error: "unsupported" });
                return;
            }
            if (!request.success) { respond({ ok: false, v: 1, error: "invalid_request" }); return; }
            const destinationSessionId = request.data.destinationSessionId;
            if (!trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== destinationSessionId || !canTargetSessionFromSocket({ socket, connection, sessionId: destinationSessionId })) {
                respond({ ok: false, v: 1, error: "forbidden" }); return;
            }
            phase = 'publisher_transaction';
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({
                socket,
                // Legacy frontier ACK only advances private route progress.
                // Admitted rule progress conditionally enters canonical Session
                // publication admission and revalidates inside the edge owner.
                authorityMode: "snapshot",
                isolationLevel: "Serializable", // Frontier acceptance composes current edge, source and destination authority.
                operation: async (authority, tx, verified) => {
                    phase = 'publisher_authority';
                    // The snapshot already proved this exact publisher and generation; re-read only without that proof.
                    if (!verified && !await hasExactCurrentPublisherAuthorityInTx(tx, authority, userId, destinationSessionId, undefined, { admittedWork: true })) return { ok: false as const, rejection: "stale_publisher_generation" as const };
                    phase = 'machine_capability';
                    const machine = await tx.machine.findUnique({
                        where: { id: authority.machineId },
                        select: { operationProtocolCapabilities: true },
                    });
                    if (!supportsMachineSessionFollowContextV1(machine?.operationProtocolCapabilities)) {
                        return { ok: false as const, rejection: "unsupported" as const };
                    }
                    const principal = admission?.principalKind === 'ephemeral-session-runner' ? admission.principal : {
                        kind: 'destination_runtime' as const, destinationRuntimeAccountId: userId,
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                    };
                    phase = 'frontier';
                    const acknowledgement = 'localInputId' in request.data
                        ? await acknowledgeAdmittedSessionFollowInputInTx(tx, { principal, request: request.data })
                        : await acknowledgeSessionFollowFrontierInTx(tx, {
                            principal,
                            destinationSessionId, sourceSessionId: request.data.sourceSessionId,
                            ...(request.data.relation === 'rule' ? { relation: request.data.relation,
                                effectiveDelivery: request.data.effectiveDelivery, presence: request.data.presence }
                                : { policy: request.data.policy, relation: request.data.relation, attachedAt: request.data.attachedAt }),
                            expectedPublisherGeneration: BigInt(request.data.expectedPublisherGeneration),
                            expected: request.data.expected, observed: request.data.observed, consumed: request.data.consumed,
                            acceptance: request.data.acceptance,
                        });
                    if (acknowledgement.ok) phase = 'commit';
                    return acknowledgement;
                },
            });
            if (result === null) {
                diagnose([{ name: 'SessionFollowAcknowledgeRefusal', code: 'forbidden' }]);
                respond({ ok: false, v: 1, error: "forbidden" });
                return;
            }
            if (!result.ok) {
                diagnose([{ name: 'SessionFollowAcknowledgeRefusal', code: result.rejection }]);
                respond({ ok: false, v: 1, error: result.rejection });
                return;
            }
            phase = 'response';
            respond('original' in request.data
                ? { ok: true, v: 1, destinationSessionId, localInputId: request.data.localInputId, original: request.data.original }
                : { ok: true, v: 1, destinationSessionId, sourceSessionId: request.data.sourceSessionId, delivered: result.delivered });
        } catch (error) {
            diagnose(sessionFollowAckErrorCauses(error));
            respond({ ok: false, v: 1, error: isLockAdmissionDeadlineExceededError(error)
                || isTransactionStorageError(error) ? "retryable" : "internal" });
        }
    });

    registerPublisherEvent(ACCOUNT_VOICE_FOLLOW_OBSERVE_PENDING_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(AccountVoiceFollowObservePendingResponseV1Schema.parse(response));
        if (admission?.principalKind === "ephemeral-session-runner") {
            respond({ ok: false, v: 1, error: "forbidden" });
            return;
        }
        const request = AccountVoiceFollowObservePendingRequestV1Schema.safeParse(data);
        try {
            if (!await isServerFeatureEnabledForHome("sessions.following")) {
                respond({ ok: false, v: 1, error: "unsupported" });
                return;
            }
            if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.voiceSessionId
                || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.voiceSessionId })) {
                respond({ ok: false, v: 1, error: request.success ? "forbidden" : "invalid_request" });
                return;
            }
            const currentRun = await dependencies?.resolveExecutionRunCurrentness({
                executionRunId: request.data.executionRunId,
                requestingAccountId: userId,
                workerMachineId: trustedSessionPublisher.binding.machineId,
                expectedIntent: 'voice_agent',
                expectedOccurrenceId: null,
            });
            if (!currentRun?.ok || currentRun.intent !== 'voice_agent'
                || currentRun.parentSessionId !== request.data.voiceSessionId) {
                respond({ ok: false, v: 1, error: "forbidden" });
                return;
            }
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({
                socket,
                isolationLevel: "Serializable", // Voice-follow admission, active target and source observations share one snapshot.
                operation: async (authority, tx) => {
                    if (!await hasExactCurrentPublisherAuthorityInTx(tx, authority, userId, request.data.voiceSessionId, undefined, { admittedWork: true })) return null;
                    const machine = await tx.machine.findUnique({
                        where: { id: authority.machineId },
                        select: { operationProtocolCapabilities: true },
                    });
                    if (!supportsMachineSessionFollowContextV1(machine?.operationProtocolCapabilities)) {
                        return { unsupported: true as const };
                    }
                    const session = await tx.session.findUnique({ where: { id: request.data.voiceSessionId }, select: { publisherGeneration: true } });
                    if (!session) return null;
                    const observations = await observePendingAccountVoiceFollowInTx(tx, {
                        accountId: userId,
                        voiceSessionId: request.data.voiceSessionId,
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                        runtimeAuthority: {
                            executionRunId: request.data.executionRunId,
                            occurrenceId: currentRun.occurrenceId,
                            parentSessionId: request.data.voiceSessionId,
                            intent: 'voice_agent',
                            runtimeState: currentRun.runtimeState,
                        },
                    });
                    if (observations === null) return null;
                    return {
                        publisherGeneration: session.publisherGeneration,
                        executionRunOccurrenceId: currentRun.occurrenceId,
                        observations,
                    };
                },
            });
            if (result === null) { respond({ ok: false, v: 1, error: "forbidden" }); return; }
            if ('unsupported' in result) { respond({ ok: false, v: 1, error: "unsupported" }); return; }
            respond({ ok: true, v: 1, voiceSessionId: request.data.voiceSessionId,
                publisherGeneration: result.publisherGeneration.toString(),
                executionRunOccurrenceId: result.executionRunOccurrenceId,
                observations: result.observations });
        } catch (error) {
            log({ module: "websocket", level: "warn" }, `Account Voice Follow observation failed: ${error}`);
            respond({ ok: false, v: 1, error: "internal" });
        }
    });

    registerPublisherEvent(ACCOUNT_VOICE_FOLLOW_ACKNOWLEDGE_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(AccountVoiceFollowAcknowledgeResponseV1Schema.parse(response));
        if (admission?.principalKind === "ephemeral-session-runner") {
            respond({ ok: false, v: 1, error: "forbidden" });
            return;
        }
        const request = AccountVoiceFollowAcknowledgeRequestV1Schema.safeParse(data);
        try {
            if (!await isServerFeatureEnabledForHome("sessions.following")) {
                respond({ ok: false, v: 1, error: "unsupported" });
                return;
            }
            if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.voiceSessionId
                || !canTargetSessionFromSocket({ socket, connection, sessionId: request.data.voiceSessionId })) {
                respond({ ok: false, v: 1, error: request.success ? "forbidden" : "invalid_request" });
                return;
            }
            const currentRun = await dependencies?.resolveExecutionRunCurrentness({
                executionRunId: request.data.executionRunId,
                requestingAccountId: userId,
                workerMachineId: trustedSessionPublisher.binding.machineId,
                expectedIntent: 'voice_agent',
                expectedOccurrenceId: request.data.expectedExecutionRunOccurrenceId,
            });
            if (!currentRun?.ok || currentRun.intent !== 'voice_agent'
                || currentRun.parentSessionId !== request.data.voiceSessionId) {
                respond({ ok: false, v: 1, error: "forbidden" });
                return;
            }
            const result = await trustedSessionPublisher.presence.runAsCurrentPublisherInTx({
                socket,
                isolationLevel: "Serializable", // Voice frontier acceptance participates in the target/edge replacement family.
                operation: async (authority, tx) => {
                    if (!await hasExactCurrentPublisherAuthorityInTx(tx, authority, userId, request.data.voiceSessionId, undefined, { admittedWork: true })) return null;
                    const machine = await tx.machine.findUnique({
                        where: { id: authority.machineId },
                        select: { operationProtocolCapabilities: true },
                    });
                    if (!supportsMachineSessionFollowContextV1(machine?.operationProtocolCapabilities)) {
                        return { ok: false as const, rejection: "unsupported" as const };
                    }
                    const session = await tx.session.findUnique({ where: { id: request.data.voiceSessionId }, select: { publisherGeneration: true } });
                    if (!session || session.publisherGeneration !== BigInt(request.data.expectedPublisherGeneration)) {
                        return { ok: false as const, rejection: 'stale_publisher_generation' as const };
                    }
                    return await acknowledgeAccountVoiceFollowInTx(tx, {
                        accountId: userId,
                        voiceSessionId: request.data.voiceSessionId,
                        sourceSessionId: request.data.sourceSessionId,
                        expected: request.data.expected,
                        observed: request.data.observed,
                        consumed: request.data.consumed,
                        ...(request.data.policy ? { policy: request.data.policy } : {}),
                        acceptance: request.data.acceptance,
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                        runtimeAuthority: {
                            executionRunId: request.data.executionRunId,
                            occurrenceId: currentRun.occurrenceId,
                            parentSessionId: request.data.voiceSessionId,
                            intent: 'voice_agent',
                            runtimeState: currentRun.runtimeState,
                        },
                    });
                },
            });
            if (result === null) { respond({ ok: false, v: 1, error: "forbidden" }); return; }
            if (!result.ok) { respond({ ok: false, v: 1, error: result.rejection }); return; }
            respond({ ok: true, v: 1, voiceSessionId: request.data.voiceSessionId,
                sourceSessionId: request.data.sourceSessionId, delivered: result.delivered });
        } catch (error) {
            log({ module: "websocket", level: "warn" }, `Account Voice Follow acknowledgment failed: ${error}`);
            respond({ ok: false, v: 1, error: "internal" });
        }
    });

    const publishRuntimeActivitySnapshotResult = async (
        sid: string,
        result: Exclude<Awaited<ReturnType<TrustedSessionPublisher["presence"]["publishSnapshot"]>>, { status: "rejected" }>,
    ): Promise<{ didWrite: boolean }> => {
        const didWrite = result.status === "applied";
        const registrationActiveAt = "activeAt" in result ? result.activeAt.getTime() : null;
        if (didWrite || registrationActiveAt !== null) {
            const session = await loadSessionTranscriptPublicationRecipientProjection(sid);
            if (session) await Promise.all(result.recipientCursors.map(async ({ accountId, cursor }) => {
                const projection = projectSessionTranscriptPublicationRealtimeProjection(
                    {
                        ...(didWrite ? result.projection : {}),
                        ...(registrationActiveAt !== null ? { active: true, activeAt: registrationActiveAt } : {}),
                    },
                    session,
                    accountId,
                );
                if (projection.kind === "suppress") return;
                const payload = buildUpdateSessionUpdate(
                    sid,
                    cursor,
                    randomKeyNaked(12),
                    undefined,
                    undefined,
                    projection.value,
                );
                await eventRouter.emitUpdate({
                    userId: accountId,
                    payload,
                    recipientFilter: { type: "all-interested-in-session", sessionId: sid },
                    skipSenderConnection: accountId === userId ? connection : undefined,
                });
            }));
            if (registrationActiveAt !== null) {
                publishSessionOnline({ sessionId: sid, accountId: session?.accountId ?? userId, activeAt: registrationActiveAt });
            }
        }
        if (result.status === "applied" && result.becameIdle === true) {
            const pendingState = await readSessionPendingState({
                actorUserId: userId,
                sessionId: sid,
                authentication: readSessionAccessAuthenticationFromSocket(socket),
            });
            if (pendingState.ok) {
                await emitPendingChanged({
                    sessionId: sid,
                    pendingCount: pendingState.pendingCount,
                    pendingBlockedCount: pendingState.pendingBlockedCount,
                    pendingVersion: pendingState.pendingVersion,
                    changedByAccountId: userId,
                    recipientCursors: [...result.recipientCursors],
                });
            }
        }
        if ("badgeAttentionChanged" in result && result.badgeAttentionChanged) {
            scheduleTrackedSessionBadgeRefresh({
                badgeAttentionChanged: true,
                sessionId: sid,
            });
        }
        return { didWrite };
    };

    registerPublisherEvent(SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionTranscriptObservationCapabilityAckSchema.parse(response));
        try {
            const request = SessionTranscriptObservationCapabilityRequestSchema.safeParse(data);
            const sessionId = request.success ? request.data.sessionId : null;
            if (!sessionId || !canTargetSessionFromSocket({ socket, connection, sessionId })) {
                respond({ ok: false, error: "invalid_session" });
                return;
            }
            if (!trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== sessionId) {
                respond({ ok: false, error: "forbidden" });
                return;
            }
            respond({
                ok: true,
                capability: request.success && request.data.v === 2
                    ? SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_V2 : SESSION_TRANSCRIPT_OBSERVATION_CAPABILITY_V1,
            });
        } catch (error) {
            log({ module: "websocket", level: "warn" }, `Transcript observation capability negotiation failed: ${error}`);
            respond({ ok: false, error: "internal" });
        }
    });

    /**
     * One transcript observation: the write is acknowledged as soon as it commits, and its
     * fan-out runs afterwards (`publish`). Both the single and the batch event use this path.
     */
    const observeTranscript = async (data: unknown): Promise<Readonly<{
        ack: unknown;
        /** The committed observation's fan-out, for `publishSessionAfterCommit` on its Session. */
        publication?: Readonly<{ sessionId: string; publish: () => Promise<void> }>;
    }>> => {
        const parsed = SessionTranscriptObservationInputSchema.safeParse(data);
        if (!parsed.success) {
            return { ack: { ok: false, error: "invalid_observation" } };
        }
        const observation = parsed.data;
        // Reserved Agent-transition divider namespace. Even a trusted session
        // publisher may not mint or overwrite a divider row: the owner-only
        // transition service is its sole writer.
        if (isSessionAgentTransitionDividerLocalId(observation.localId)) {
            return { ack: { ok: false, error: "invalid_observation" } };
        }
        if (
            !canTargetSessionFromSocket({ socket, connection, sessionId: observation.sessionId })
            || !trustedSessionPublisher
            || trustedSessionPublisher.binding.sessionId !== observation.sessionId
        ) {
            return { ack: { ok: false, error: "forbidden" } };
        }
        const result = await trustedSessionPublisher.presence.runAsCurrentPublisher({
            socket,
            operation: async (publisherAuthority) => {
                const written = await writeRuntimeTranscriptObservation({
                    observation, actorUserId: userId, publisherAuthority,
                    runtimeComposition: composeSessionActivityRuntimeComposition(publisherAuthority),
                });
                if (written.ok && observation.v === 2 && observation.approvalRequestArtifactId) {
                    const bound = await bindSessionTranscriptApprovalVisualPublication({
                        accountId: userId, artifactId: observation.approvalRequestArtifactId,
                        sessionId: observation.sessionId, localId: observation.localId,
                        messageId: written.message.id, content: typeof observation.content === 'string'
                            ? { t: 'encrypted', c: observation.content } : observation.content,
                    });
                    if (!bound) return { ok: false, error: 'invalid-params' } as const;
                }
                if (!written.ok || !observation.followFacts || observation.sidechainId) return { ...written, followRoutes: null };
                // The terminal original's follow facts for this publisher's own Account, under the same
                // admission as the route read it replaces (feature, credential kind, publisher, access).
                // The row is committed: a facts failure never fails its ack; the host falls back to the route read.
                const followRoutes = await (async () => await isServerFeatureEnabledForHome("sessions.following")
                    && !isRestrictedAuthTokenKind(socket.data.authTokenKind)
                    ? await readSessionFollowTerminalAckFacts({ accountId: userId, sessionId: observation.sessionId,
                        machineId: publisherAuthority.machineId, authentication: readSessionAccessAuthenticationFromSocket(socket),
                        originalCreatedAt: written.message.createdAt.getTime() })
                    : null)().catch((error: unknown) => {
                        log({ module: "websocket", level: "warn" }, `Terminal follow facts unavailable; ack sent without them: ${error}`);
                        return null;
                    });
                return { ...written, followRoutes };
            },
        });
        if (result === null || !result.ok) {
            return { ack: {
                ok: false,
                error: result === null || result.error === "forbidden"
                    ? "forbidden"
                    : result.error === "internal" ? "internal" : "invalid_observation",
            } };
        }
        recordWebLatencyPhase('socket.transcript-observation.ack', 0);
        const ack = {
            ok: true,
            status: "observed",
            id: result.message.id,
            seq: result.message.seq,
            localId: result.message.localId,
            didWrite: result.didWrite,
            ...(result.didUpdate ? { didUpdate: true } : {}),
            ingestedAt: result.message.createdAt.getTime(),
            ...(result.followRoutes ? { followRoutes: result.followRoutes } : {}),
        } as const;
        if (!result.didWrite && !result.didUpdate) return { ack };
        return { ack, publication: { sessionId: observation.sessionId, publish: async () => {
            await publishRuntimeTranscriptObservation(observation, result);
            if (result.didWrite) {
                const runtimeComposition = await resolveSessionActivityRuntimeComposition(
                    observation.sessionId,
                    resolveReadyOwnerActivityDelivery(observation.localId),
                );
                await publishSessionReadyProjectionUpdate({
                    sessionId: observation.sessionId,
                    readyProjection: result.readyProjection,
                    ...(runtimeComposition ? { runtimeComposition } : {}),
                });
            }
            scheduleTrackedSessionBadgeRefresh({
                badgeAttentionChanged: result.badgeAttentionChanged,
                sessionId: observation.sessionId,
            });
        } } };
    };

    registerPublisherEvent(SESSION_TRANSCRIPT_OBSERVATION_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionTranscriptObservationAckV1Schema.parse(response));
        let observed: Awaited<ReturnType<typeof observeTranscript>>;
        try {
            observed = await observeTranscript(data);
        } catch (error) {
            log({ module: "websocket", level: "warn" }, `Transcript observation failed: ${error}`);
            respond({ ok: false, error: "internal" });
            return;
        }
        respond(observed.ack);
        if (observed.publication) {
            await publishSessionAfterCommit(observed.publication.sessionId, "Transcript observation", observed.publication.publish);
        }
    });

    // Observes in arrival order and stops at the first refusal, so nothing later commits ahead of
    // it. Each observation's fan-out follows its commit in the same order, overlapping the next write.
    registerPublisherEvent(SESSION_TRANSCRIPT_OBSERVATION_BATCH_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
        const respond = (response: unknown) => callback?.(SessionTranscriptObservationBatchAckV1Schema.parse(response));
        const parsed = SessionTranscriptObservationBatchInputV1Schema.safeParse(data);
        if (!parsed.success) {
            respond({ ok: false, error: "invalid_observation" });
            return;
        }
        const acks: unknown[] = [];
        let publications = Promise.resolve();
        for (const observation of parsed.data.observations) {
            const sessionId = observation !== null && typeof observation === "object" && "sessionId" in observation
                ? observation.sessionId : undefined;
            if (sessionId !== parsed.data.sessionId) {
                acks.push({ ok: false, error: "invalid_observation" });
                break;
            }
            let observed: Awaited<ReturnType<typeof observeTranscript>>;
            try {
                observed = await observeTranscript(observation);
            } catch (error) {
                log({ module: "websocket", level: "warn" }, `Transcript observation failed: ${error}`);
                acks.push({ ok: false, error: "internal" });
                break;
            }
            acks.push(observed.ack);
            if (observed.publication) {
                publications = publishSessionAfterCommit(observed.publication.sessionId, "Transcript observation", observed.publication.publish);
            }
            if ((observed.ack as { ok?: unknown }).ok !== true) break;
        }
        respond({ ok: true, acks });
        await publications;
    });

    registerSessionEvent('update-metadata', async (data: any, callback: (response: any) => void) => {
        try {
            if (data?.mode === "owner" || data?.mode === "shared_editor") {
                callback?.({ result: "metadata_privacy_upgrade_required" });
                return;
            }
            const { sid, metadata, expectedVersion } = data;
            const readCursorHintV1Raw = readSocketPayloadRecordField(data, "readCursorHintV1");
            const lastViewedSessionSeqHint =
                typeof readCursorHintV1Raw?.lastViewedSessionSeq === "number" && Number.isFinite(readCursorHintV1Raw.lastViewedSessionSeq)
                    ? Math.max(0, Math.floor(readCursorHintV1Raw.lastViewedSessionSeq))
                    : null;

            // Validate input
            if (!sid || typeof metadata !== 'string' || typeof expectedVersion !== 'number') {
                if (callback) {
                    callback({ result: 'error' });
                }
                return;
            }
            if (!canTargetSessionFromSocket({ socket, connection, sessionId: sid })) {
                callback?.({ result: 'forbidden' });
                return;
            }

            const updateMetadata = async (
                publisherAuthority?: Parameters<typeof updateSessionMetadata>[0]["publisherAuthority"],
            ) => await updateSessionMetadata({
                publishCurrentView: true,
                actorUserId: userId,
                sessionId: sid,
                authentication: readSessionAccessAuthenticationFromSocket(socket),
                expectedVersion,
                metadataCiphertext: metadata,
                usageTimingV1: data.usageTimingV1,
                ...(typeof lastViewedSessionSeqHint === "number"
                    ? { readCursorHintV1: { lastViewedSessionSeq: lastViewedSessionSeqHint } }
                    : {}),
                ...(publisherAuthority ? { publisherAuthority } : {}),
            });
            const result = (
                trustedSessionPublisher
                && trustedSessionPublisher.binding.sessionId === sid
            )
                ? await trustedSessionPublisher.presence.runAsCurrentPublisher({
                    socket,
                    operation: updateMetadata,
                })
                : await updateMetadata();
            if (result === null) {
                callback?.({ result: "publisher-superseded" });
                return;
            }

            if (!result.ok) {
                if (result.error === 'forbidden') {
                    callback?.({ result: 'forbidden' });
                    return;
                }
                if (result.error === "publisher-superseded") {
                    callback?.({ result: "publisher-superseded" });
                    return;
                }
                if (result.error === 'version-mismatch') {
                    if (!result.current) {
                        log({ module: 'websocket', level: 'error' }, `update-metadata version-mismatch without current state (sid=${sid})`);
                        callback?.({ result: 'error' });
                        return;
                    }
                    callback?.({ result: 'version-mismatch', version: result.current.version, metadata: result.current.metadata });
                    return;
                }
                if (result.error === "metadata_privacy_upgrade_required") {
                    callback?.({ result: "metadata_privacy_upgrade_required" });
                    return;
                }
                callback?.({ result: 'error' });
                return;
            }

            if (result.privateReadCursor) {
                await publishSessionReadCursorUpdate({
                    sessionId: sid,
                    ...result.privateReadCursor,
                    authentication: readSessionAccessAuthenticationFromSocket(socket),
                    skipSenderConnection: connection,
                });
            }
            await publishSessionCurrentViewUpdates({
                sessionId: sid,
                recipientCursors: result.recipientCursors,
                source: { kind: "legacy_v0", sessionOwnerId: userId,
                    metadata: { value: result.metadata, version: result.version } },
                skipSenderConnection: connection,
            });
            scheduleTrackedSessionBadgeRefresh({
                badgeAttentionChanged: result.badgeAttentionChanged,
                sessionId: sid,
            });
            callback?.({
                result: "success",
                version: result.version,
                metadata: result.metadata,
            });
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in update-metadata: ${error}`);
            if (callback) {
                callback({ result: 'error' });
            }
        }
    });

    // A restricted Session process runs another person's Session on this
    // Machine: it holds the Session key, not the owner's Account credentials.
    // Its socket writes Agent state as one layout-1 owner tuple for the Session
    // the socket is bound to, as that Session's owner, through the tuple owner;
    // the owner leaves must stay exactly as stored.
    const socketAdmission = (socket.data as { ephemeralRunnerAdmission?: RestrictedSocketAdmission }).ephemeralRunnerAdmission;
    const restrictedSession = socketAdmission?.kind === "restricted-session" ? socketAdmission : null;
    const updateRestrictedSessionAgentStateTuple = async (
        session: RestrictedSessionSocketAdmission,
        data: unknown,
        callback?: (response: unknown) => void,
    ): Promise<void> => {
        const sid = readSocketPayloadField(data, "sid");
        if (sid !== session.sessionId) {
            callback?.({ error: "forbidden" });
            return;
        }
        const parsed = SessionMetadataTuplePatchV1Schema.safeParse(readSocketPayloadField(data, "patch"));
        if (!parsed.success) {
            callback?.({ error: "invalid-params" });
            return;
        }
        const patch = parsed.data;
        if (patch.mode !== "owner" || !isRestrictedRuntimeSessionPatchAllowed("restricted_session", patch)) {
            callback?.({ error: "forbidden" });
            return;
        }
        const result = await updateAdmittedSessionMetadataEnvelopeTuple(
            { ...patch, actorUserId: session.scope.accountId, sessionId: session.sessionId },
            { publishCurrentView: true },
            { io: socket.nsp.server },
            { requireUnchangedOwnerLeaves: true },
        );
        if (!result.ok) {
            if (result.error === "metadata_privacy_upgrade_required"
                || (result.error === "version-mismatch" && result.current
                    && result.current.metadataLayoutVersion !== SESSION_METADATA_LAYOUT_VERSION_V1)) {
                callback?.({ code: "metadata_privacy_upgrade_required" });
                return;
            }
            if (result.error === "version-mismatch" && result.current) {
                callback?.({
                    code: "session_metadata_version_conflict",
                    metadataLayoutVersion: SESSION_METADATA_LAYOUT_VERSION_V1,
                    sharedMetadata: { version: result.current.sharedMetadata.version },
                    ...(result.current.agentState ? { agentState: { version: result.current.agentState.version } } : {}),
                });
                return;
            }
            callback?.({ error: result.error === "version-mismatch" ? "internal" : result.error });
            return;
        }
        callback?.({
            success: true,
            metadataLayoutVersion: result.metadataLayoutVersion,
            sharedMetadata: { version: result.sharedMetadata.version },
            agentState: { version: result.agentState.version },
        });
        try {
            await publishSessionCurrentViewUpdates({
                sessionId: session.sessionId,
                recipientCursors: result.recipientCursors,
                source: toEnvelopeTupleCurrentViewSource(result),
                skipSenderConnection: connection,
            });
        } catch {
            log({ module: "session-metadata", level: "warn", sessionId: session.sessionId, mode: "owner", phase: "publication_failed" },
                "Failed to publish committed Session metadata");
        }
    };

    registerSessionEvent('update-state', async (data: any, callback: (response: any) => void) => {
        try {
            if (restrictedSession) {
                await updateRestrictedSessionAgentStateTuple(restrictedSession, data, callback);
                return;
            }
            const { sid, agentState, expectedVersion } = data;
            const activitySummaryV1 = readSocketPayloadRecordField(data, "activitySummaryV1");
            const pendingPermissionRequestCount =
                typeof activitySummaryV1?.pendingPermissionRequestCount === "number" && Number.isFinite(activitySummaryV1.pendingPermissionRequestCount)
                    ? Math.max(0, Math.floor(activitySummaryV1.pendingPermissionRequestCount))
                    : undefined;
            const pendingUserActionRequestCount =
                typeof activitySummaryV1?.pendingUserActionRequestCount === "number" && Number.isFinite(activitySummaryV1.pendingUserActionRequestCount)
                    ? Math.max(0, Math.floor(activitySummaryV1.pendingUserActionRequestCount))
                    : undefined;
            const pendingRequestNewestCreatedAt =
                activitySummaryV1?.pendingRequestNewestCreatedAt === null
                    ? null
                    : typeof activitySummaryV1?.pendingRequestNewestCreatedAt === "number" && Number.isFinite(activitySummaryV1.pendingRequestNewestCreatedAt)
                        ? Math.max(0, Math.floor(activitySummaryV1.pendingRequestNewestCreatedAt))
                        : undefined;
            const reportedOwnerActivityDelivery =
                activitySummaryV1?.ownerActivityDelivery === "rich_sender"
                || activitySummaryV1?.ownerActivityDelivery === "home_required"
                    ? activitySummaryV1.ownerActivityDelivery
                    : undefined;
            const rawUserActionRequiredOccurrences =
                activitySummaryV1?.newUserActionRequiredOccurrences;
            const parsedUserActionRequiredOccurrences =
                rawUserActionRequiredOccurrences === undefined
                    ? null
                    : SessionUserActionRequiredOccurrencesArraySchema.safeParse(
                        rawUserActionRequiredOccurrences,
                    );
            // Validate input
            if (
                !sid
                || (typeof agentState !== 'string' && agentState !== null)
                || typeof expectedVersion !== 'number'
                || (parsedUserActionRequiredOccurrences !== null
                    && !parsedUserActionRequiredOccurrences.success)
            ) {
                if (callback) {
                    callback({ result: 'error' });
                }
                return;
            }
            if (!canTargetSessionFromSocket({ socket, connection, sessionId: sid })) {
                callback?.({ result: 'forbidden' });
                return;
            }

            const runtimeComposition = reportedOwnerActivityDelivery
                ? await resolveSessionActivityRuntimeComposition(sid, reportedOwnerActivityDelivery, true)
                : undefined;
            const updateAgentState = async (
                publisherAuthority?: import("@/app/presence/sessionPublisherPresence").CurrentSessionPublisherAuthority,
            ) => await updateSessionAgentState({
                    publishCurrentView: true,
                    actorUserId: userId,
                    sessionId: sid,
                    expectedVersion,
                    agentStateCiphertext: agentState,
                usageTimingV1: data.usageTimingV1,
                    ...(typeof pendingPermissionRequestCount === "number" ? { pendingPermissionRequestCount } : {}),
                    ...(typeof pendingUserActionRequestCount === "number" ? { pendingUserActionRequestCount } : {}),
                    ...(pendingRequestNewestCreatedAt !== undefined ? { pendingRequestNewestCreatedAt } : {}),
                    ...(parsedUserActionRequiredOccurrences?.success
                        ? { userActionRequiredOccurrences: parsedUserActionRequiredOccurrences.data }
                        : {}),
                    poolTransport: { io: socket.nsp.server },
                    ...(runtimeComposition ? { runtimeComposition } : {}),
                    ...(admission?.principalKind === "ephemeral-session-runner" && publisherAuthority
                        ? {
                            restrictedRuntimePrecondition: {
                                publisherAuthority,
                                principal: admission.principal,
                            },
                        }
                        : {}),
                });
            const publisher = trustedSessionPublisher;
            const result = admission?.principalKind === "ephemeral-session-runner"
                ? publisher && publisher.binding.sessionId === sid
                    ? await publisher.presence.runAsCurrentPublisher({
                        socket,
                        operation: updateAgentState,
                    })
                    : null
                : await updateAgentState();

            if (result === null) {
                callback?.({ result: "forbidden" });
                return;
            }

            if (!result.ok) {
                if (result.error === 'forbidden') {
                    callback?.({ result: 'forbidden' });
                    return;
                }
                if (result.error === 'version-mismatch') {
                    if (!result.current) {
                        log({ module: 'websocket', level: 'error' }, `update-state version-mismatch without current state (sid=${sid})`);
                        callback?.({ result: 'error' });
                        return;
                    }
                    callback?.({ result: 'version-mismatch', version: result.current.version, agentState: result.current.agentState });
                    return;
                }
                if (result.error === "metadata_privacy_upgrade_required") {
                    callback?.({ result: "metadata_privacy_upgrade_required" });
                    return;
                }
                callback?.({ result: 'error' });
                return;
            }

            if (trustedSessionPublisher?.binding.sessionId === sid && reportedOwnerActivityDelivery !== undefined) {
                ownerActivityDelivery = reportedOwnerActivityDelivery;
            }

            const rawRealtimeProjection = (
                typeof result.pendingPermissionRequestCount === "number"
                || typeof result.pendingUserActionRequestCount === "number"
                || result.pendingRequestObservedAt !== undefined
            )
                ? {
                    ...(typeof result.pendingPermissionRequestCount === "number"
                        ? {
                            pendingPermissionRequestCount:
                                result.pendingPermissionRequestCount,
                        }
                        : {}),
                    ...(typeof result.pendingUserActionRequestCount === "number"
                        ? {
                            pendingUserActionRequestCount:
                                result.pendingUserActionRequestCount,
                        }
                        : {}),
                    ...(result.pendingRequestObservedAt !== undefined
                        ? {
                            pendingRequestObservedAt:
                                result.pendingRequestObservedAt,
                        }
                        : {}),
                }
                : undefined;
            await publishSessionCurrentViewUpdates({
                sessionId: sid,
                recipientCursors: result.recipientCursors,
                source: { kind: "legacy_v0", sessionOwnerId: userId,
                    agentState: { value: result.agentState, version: result.version },
                    runtimeProjection: rawRealtimeProjection },
                skipSenderConnection: connection,
            });
            scheduleTrackedSessionBadgeRefresh({
                badgeAttentionChanged: result.badgeAttentionChanged,
                sessionId: sid,
            });
            callback?.({
                result: "success",
                version: result.version,
                agentState: result.agentState,
            });
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in update-state: ${error}`);
            if (callback) {
                callback({ result: 'error' });
            }
        }
    });

    registerPublisherEvent(SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT, async (value: unknown, acknowledge?: (response: unknown) => void) => {
        const request = SessionRuntimeActivitySnapshotRequestSchema.safeParse(value);
        if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.sessionId) {
            acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                status: "rejected",
                reason: "invalid_request",
            }));
            return;
        }

        try {
            const result = await timeWebLatencyPhase('session.runtime_activity.commit', () => trustedSessionPublisher.presence.publishSnapshot({
                socket,
                binding: trustedSessionPublisher.binding,
                completeSnapshot: request.data.snapshot,
                retainedContext: request.data.retainedContext,
            }));
            if (result.status === "rejected") {
                if (result.reason === "invalid-params") {
                    acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                        status: "rejected",
                        reason: "invalid_request",
                    }));
                    return;
                }
                if (
                    result.reason === "not_found"
                    || result.reason === "unauthorized"
                    || result.reason === "archived"
                    || result.reason === "superseded"
                    || result.reason === "revision_overflow"
                ) {
                    acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                        status: "rejected",
                        sessionId: request.data.sessionId,
                        mutationId: request.data.mutationId,
                        reason: result.reason,
                    }));
                    return;
                }
                acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                    status: "retryable",
                    sessionId: request.data.sessionId,
                    mutationId: request.data.mutationId,
                    reason: "internal",
                }));
                return;
            }

            await timeWebLatencyPhase('session.runtime_activity.publish', () => publishRuntimeActivitySnapshotResult(request.data.sessionId, result));
            const parsedProjection = parseSessionRuntimeActivityProjectionFields(result.projection);
            if (parsedProjection.kind !== "valid") {
                throw new Error("Runtime Activity snapshot produced an invalid projection");
            }
            acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                status: result.status,
                sessionId: request.data.sessionId,
                mutationId: request.data.mutationId,
                projection: parsedProjection.projection,
            }));
        } catch (error) {
            log({ module: "websocket", level: "error" }, `Error in ${SESSION_RUNTIME_ACTIVITY_SNAPSHOT_EVENT}: ${error}`);
            acknowledge?.(SessionRuntimeActivitySnapshotAckSchema.parse({
                status: "retryable",
                sessionId: request.data.sessionId,
                mutationId: request.data.mutationId,
                reason: "internal",
            }));
        }
    });

    registerSessionEvent("session-turn-mutation", async (data: unknown, callback: (response: any) => void) => {
        try {
            const parsed = SessionTurnMutationV1Schema.safeParse(data);
            if (!parsed.success) {
                callback?.({ result: "error" });
                return;
            }
            if (!canTargetSessionFromSocket({ socket, connection, sessionId: parsed.data.sessionId })) {
                callback?.({ result: "forbidden" });
                return;
            }

            const runtimeComposition = await resolveSessionActivityRuntimeComposition(
                parsed.data.sessionId,
                ownerActivityDelivery ?? "rich_sender",
            );
            const applyStartedAt = Date.now();
            const result = await applySessionTurnMutation({
                actorUserId: userId,
                mutation: parsed.data,
                authentication: readSessionAccessAuthenticationFromSocket(socket),
                poolTransport: { io: socket.nsp.server },
                ...(runtimeComposition ? { runtimeComposition } : {}),
            });
            const committedAt = Date.now();

            if (!result.ok) {
                if (result.error === "forbidden") {
                    callback?.({ result: "forbidden" });
                    return;
                }
                if (result.error === "session-not-found") {
                    callback?.({ result: "not-found" });
                    return;
                }
                callback?.({ result: "error",
                    ...(result.error === "invalid-params" && result.code ? { code: result.code } : {}),
                    ...(result.error === "invalid-params" && result.reason ? { reason: result.reason } : {}),
                });
                return;
            }

            // Acknowledge on commit, like transcript lines: the runner's turn end and the next
            // send wait on this ack, not on client fan-out or badge work.
            const published = publishSessionTurnMutationAfterCommit({
                sessionId: parsed.data.sessionId, actorUserId: userId, connection, result,
                action: parsed.data.action, applyStartedAtMs: applyStartedAt, committedAtMs: committedAt,
            });
            callback?.({
                result: "success",
                applied: result.didApply,
                receipt: result.receipt,
                ...(result.reason ? { reason: result.reason } : {}),
            });
            await published;
        } catch (error) {
            log({ module: "websocket", level: "error" }, `Error in session-turn-mutation: ${error}`);
            callback?.({ result: "error" });
        }
    });

    registerSessionEvent('update-read-cursor', async (data: any, callback: (response: any) => void) => {
        if (admission?.principalKind === "ephemeral-session-runner") {
            callback?.({ result: 'forbidden' });
            return;
        }
        try {
            const sid = typeof data?.sid === 'string' ? data.sid : '';
            const operationRaw = data?.operation;
            const hasOperation = operationRaw !== undefined;
            const manualOperation =
                operationRaw === "mark-read" || operationRaw === "mark-unread"
                    ? { kind: operationRaw }
                    : null;
            const lastViewedSessionSeq =
                !hasOperation && typeof data?.lastViewedSessionSeq === 'number' && Number.isFinite(data.lastViewedSessionSeq)
                    ? Math.max(0, Math.floor(data.lastViewedSessionSeq))
                    : null;

            if (!sid || (hasOperation && !manualOperation) || (!manualOperation && typeof lastViewedSessionSeq !== "number")) {
                callback?.({ result: 'error' });
                return;
            }
            if (!canTargetSessionFromSocket({ socket, connection, sessionId: sid })) {
                callback?.({ result: 'forbidden' });
                return;
            }

            const operation = (() => {
                if (manualOperation) {
                    return manualOperation;
                }
                if (typeof lastViewedSessionSeq !== "number") {
                    return null;
                }
                return { kind: "advance" as const, lastViewedSessionSeq };
            })();
            if (!operation) {
                callback?.({ result: 'error' });
                return;
            }

            const result = await applySessionReadCursorOperation({
                actorUserId: userId,
                sessionId: sid,
                operation,
                authentication: readSessionAccessAuthenticationFromSocket(socket),
            });

            if (!result.ok) {
                if (result.error === 'forbidden') {
                    callback?.({ result: 'forbidden' });
                    return;
                }
                callback?.({ result: 'error' });
                return;
            }

            const viewer = await publishSessionReadCursorUpdate({
                sessionId: sid,
                ...result,
                authentication: readSessionAccessAuthenticationFromSocket(socket),
                skipSenderConnection: connection,
            });

            callback?.({
                result: 'success',
                ...(viewer ? { viewer } : {}),
                ...(typeof result.lastViewedSessionSeq === "number" ? { lastViewedSessionSeq: result.lastViewedSessionSeq } : {}),
                ...(manualOperation ? { didChange: result.didChange, readState: result.readState } : {}),
            });
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in update-read-cursor: ${error}`);
            callback?.({ result: 'error' });
        }
    });
    const flushLegacyAlive = async (): Promise<void> => {
        const publisher = trustedSessionPublisher;
        if (!publisher || legacyAliveStopped || legacyAliveInFlight || pendingLegacyAlive === null) return;
        if (nextLegacyAliveAttemptAtMs !== null && Date.now() < nextLegacyAliveAttemptAtMs) {
            if (legacyAliveTimer === null) {
                legacyAliveTimer = setTimeout(async () => {
                    legacyAliveTimer = null;
                    await flushLegacyAlive();
                }, nextLegacyAliveAttemptAtMs - Date.now());
                legacyAliveTimer.unref();
            }
            return;
        }
        let observation = pendingLegacyAlive;
        const sid = observation.sessionId;
        legacyAliveInFlight = true;
        let legacyAlivePersisted = false;
        try {
            clearPendingLegacyAlive();
            const extension = publisher.presence.extendPublisher({ socket, observedAt: new Date(observation.observedAtMs) });
            const extended = extension && await extension;
            // Only a transition takes the common line: with hundreds of Sessions a round of it outlasts the timeout.
            const presenceResult = extended ?? await serializeReleasedAlivePersistence(
                publisher.presence,
                async () => {
                    if (legacyAliveStopped) return { status: "superseded" } as const;
                    // Coalesce the whole received tuple until shared admission. A queued close
                    // may clear pending work; its accepted alive still precedes it at receipt time.
                    observation = pendingLegacyAlive ?? observation;
                    clearPendingLegacyAlive();
                    const observedAt = new Date(observation.observedAtMs);
                    const touched = await publisher.presence.touchPublisher({ socket, observedAt });
                    return touched.status === "unregistered" && !legacyAliveStopped
                        ? await publisher.presence.registerPublisher({
                            socket,
                            binding: publisher.binding,
                            completeActivitySnapshot: { state: "unknown", activeCount: 0 },
                            observedAt,
                            retainedContext: observation.retainedContext,
                        })
                        : touched;
                },
            );
            if (presenceResult.status !== "touched" && presenceResult.status !== "registered") {
                return;
            }
            legacyAlivePersisted = true;
            legacyAliveFailureStreak = 0;
            nextLegacyAliveAttemptAtMs = Math.min(
                Date.now() + RELEASED_ALIVE_PERSISTENCE_INTERVAL_MS,
                observation.observedAtMs + observationRefreshWindowMs,
            );

            await publishSessionPublisherReachability({
                sessionId: sid, publisherAccountId: userId, result: presenceResult, skipSenderConnection: connection,
            });
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in session-alive: ${error}`);
        } finally {
            if (!legacyAlivePersisted) {
                legacyAliveFailureStreak += 1;
                nextLegacyAliveAttemptAtMs = Date.now() + resolveReleasedAliveFailureHoldMs(
                    legacyAliveFailureStreak,
                    Math.min(RELEASED_ALIVE_PERSISTENCE_INTERVAL_MS, observationRefreshWindowMs),
                );
            }
            legacyAliveInFlight = false;
            await flushLegacyAlive();
        }
    };

    registerPublisherEvent('session-alive', async (data: {
        sid: string;
        time: number;
        retainedContext?: unknown;
        thinking?: boolean;
        latestTurnStatus?: unknown;
        latestTurnStatusObservedAt?: unknown;
    }) => {
        websocketEventsCounter.inc({ event_type: 'session-alive' });
        sessionAliveEventsCounter.inc();
        if (!data || typeof data.time !== 'number' || !data.sid || legacyAliveStopped) return;
        if (!trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== data.sid) return;
        const observedAtMs = Date.now();
        const timestamp = Math.min(data.time, observedAtMs);
        if (timestamp < observedAtMs - 1000 * 60 * 10) return;
        const retainedContext = data.retainedContext === undefined ? undefined
            : RetainedPendingContextV1Schema.safeParse(data.retainedContext);
        pendingLegacyAlive = {
            observedAtMs,
            sessionId: data.sid,
            ...(retainedContext?.success ? { retainedContext: retainedContext.data } : {}),
        };
        await flushLegacyAlive();
    });

    registerPublisherEvent('execution-run-updated', async (data: any) => {
        try {
            websocketEventsCounter.inc({ event_type: 'execution-run-updated' });

            const sid = typeof data?.sid === 'string' ? String(data.sid).trim() : '';
            const runRaw = data?.run;
            if (!sid) return;

            const admission = await admitCurrentSessionPublication({
                socket, connection, sessionId: sid,
                parse: () => {
                    const parsed = ExecutionRunSessionUpdateStateSocketSchema.safeParse(runRaw);
                    return parsed.success ? parsed.data : null;
                },
            });
            if (!admission) return;
            const { recipientAccountIds, publication } = admission;

            const payload = {
                type: 'execution-run-updated' as const,
                sessionId: sid,
                run: admission.value,
            };

            // Live execution-run facts carry no sequence anchor, so every
            // recipient is resolved through the canonical publication ceiling:
            // the owner and hosted-session participants receive the live hint,
            // while a finite collaborator is suppressed until the run's
            // transcript output is published to them.
            for (const participantUserId of recipientAccountIds) {
                const recipientPayload = projectSessionTranscriptPublicationUnanchoredProjection(
                    payload,
                    publication,
                    participantUserId,
                );
                if (recipientPayload.kind === "suppress") continue;
                eventRouter.emitEphemeral({
                    userId: participantUserId,
                    payload: recipientPayload.value,
                    recipientFilter: { type: 'all-interested-in-session', sessionId: sid },
                    skipSenderConnection: participantUserId === userId ? connection : undefined,
                });
            }
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in execution-run-updated handler: ${error}`);
        }
    });

    registerPublisherEvent('transcript-stream-segment', async (data: any) => {
        try {
            websocketEventsCounter.inc({ event_type: 'transcript-stream-segment' });

            const sid = typeof data?.sid === 'string' ? String(data.sid).trim() : '';
            if (!sid) return;

            const admission = await admitCurrentSessionPublication({
                socket, connection, sessionId: sid,
                parse: () => {
                    const parsed = TranscriptStreamSegmentEphemeralSocketMessageSchema.safeParse(data?.message);
                    return parsed.success ? parsed.data : null;
                },
                // A segment's first emission is tick 1. A publisher without ticks has no segment
                // boundary to read at, so each of its checkpoints counts as one.
                opensSegment: message => (message.tick ?? 1) === 1,
            });
            if (!admission) return;
            const { recipientAccountIds, publication } = admission;

            const payload = {
                type: 'transcript-stream-segment' as const,
                sessionId: sid,
                message: admission.value,
            };

            for (const participantUserId of recipientAccountIds) {
                const recipientPayload = projectSessionTranscriptPublicationUnanchoredProjection(
                    payload,
                    publication,
                    participantUserId,
                );
                if (recipientPayload.kind === "suppress") continue;
                eventRouter.emitEphemeral({
                    userId: participantUserId,
                    payload: recipientPayload.value,
                    recipientFilter: { type: 'all-interested-in-session', sessionId: sid },
                    skipSenderConnection: participantUserId === userId ? connection : undefined,
                });
            }
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in transcript-stream-segment handler: ${error}`);
        }
    });

    // Delta form of the live transcript segment stream: carries ONLY appended text plus
    // tick/baseLength chaining fields. Mirrors the snapshot handler exactly (the connect-admitted
    // publisher, its held audience, per-event schema validation with `.strip()`).
    registerPublisherEvent('transcript-stream-segment-delta', async (data: any) => {
        try {
            websocketEventsCounter.inc({ event_type: 'transcript-stream-segment-delta' });

            const sid = typeof data?.sid === 'string' ? String(data.sid).trim() : '';
            if (!sid) return;

            const admission = await admitCurrentSessionPublication({
                socket, connection, sessionId: sid,
                parse: () => {
                    const parsed = TranscriptStreamSegmentDeltaEphemeralSocketMessageSchema.safeParse(data?.message);
                    return parsed.success ? parsed.data : null;
                },
            });
            if (!admission) return;
            const { recipientAccountIds, publication } = admission;

            const payload = {
                type: 'transcript-stream-segment-delta' as const,
                sessionId: sid,
                message: admission.value,
            };

            for (const participantUserId of recipientAccountIds) {
                const recipientPayload = projectSessionTranscriptPublicationUnanchoredProjection(
                    payload,
                    publication,
                    participantUserId,
                );
                if (recipientPayload.kind === "suppress") continue;
                eventRouter.emitEphemeral({
                    userId: participantUserId,
                    payload: recipientPayload.value,
                    recipientFilter: { type: 'all-interested-in-session', sessionId: sid },
                    skipSenderConnection: participantUserId === userId ? connection : undefined,
                });
            }
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in transcript-stream-segment-delta handler: ${error}`);
        }
    });

    const receiveMessageLock = new AsyncLock();
    registerSessionEvent('message', async (data: any, callback?: (response: any) => void) => {
        await receiveMessageLock.inLock(async () => {
            const respond = (response: any) => {
                if (typeof callback === 'function') {
                    callback(response);
                }
            };

            try {
                websocketEventsCounter.inc({ event_type: 'message' });
                // Runner transcript writes use the canonical observation event,
                // which carries exact publisher authority. The released legacy
                // message event has only Account-shaped transcript admission and
                // must never reinterpret a restricted runtime as that authority.
                if (admission?.principalKind === "ephemeral-session-runner") {
                    socketMessageAckCounter.inc({ result: 'error', error: 'forbidden' });
                    respond({ ok: false, error: 'forbidden' });
                    return;
                }
                const sid = typeof data?.sid === 'string' ? data.sid : null;
                const content = normalizeIncomingSessionMessageContent(data?.message);
                const localId = typeof data?.localId === 'string' ? data.localId : null;
                const echoToSender = data?.echoToSender === true;
                const parsedSidechainId = parseSessionMessageSidechainId(data?.sidechainId, { emptyString: "invalid" });
                if (!parsedSidechainId.ok) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'invalid-params' });
                    respond({ ok: false, error: 'invalid-params' });
                    return;
                }
                const sidechainId = parsedSidechainId.sidechainId;

                if (!sid || sid.trim().length === 0 || !content) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'invalid-params' });
                    respond({ ok: false, error: 'invalid-params' });
                    return;
                }
                if (!canTargetSessionFromSocket({ socket, connection, sessionId: sid })) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'forbidden' });
                    respond({ ok: false, error: 'forbidden' });
                    return;
                }
                if (admission?.principalKind === "api-token-session-viewer") {
                    if (!await hasCurrentSocketCredential(userId, socket)) {
                        respond({ ok: false, error: "forbidden" }); return;
                    }
                    const principal: VerifiedApiTokenPrincipal | undefined = socket.data.apiTokenPrincipal;
                    if (!principal) { respond({ ok: false, error: "forbidden" }); return; }
                    const admitted = await admitApiTokenSessionOperation({
                        principal, sessionId: sid, actionId: API_TOKEN_SOCKET_EVENT_ACTIONS.message,
                        capability: "submitAgentInput",
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                        targetMachineId: await admission.resolveSessionMachine?.({ accountId: userId, sessionId: sid }),
                    });
                    if (!admitted.ok) { respond({ ok: false, error: admitted.error }); return; }
                }
                if (isReleasedUiV020DirectUserMessagePayload(data)) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'client-upgrade-required' });
                    respond({ ok: false, error: 'client-upgrade-required' });
                    return;
                }
                // Reserved Agent-transition divider namespace: only the owner-only
                // transition service may write one.
                if (isSessionAgentTransitionDividerLocalId(localId)) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'invalid-params' });
                    respond({ ok: false, error: 'invalid-params' });
                    return;
                }

                const messageRole = resolveSocketSuppliedMessageRole(data);
                const parsedMessageRole =
                    messageRole !== undefined
                        ? SessionMessageRoleSchema.safeParse(messageRole)
                        : null;
                const trustedSessionEventType = data?.sessionEventType === "ready" ? "ready" : undefined;
                if (admission?.principalKind === "api-token-session-viewer"
                    && ((messageRole !== undefined && messageRole !== "user") || trustedSessionEventType)) {
                    respond({ ok: false, error: "forbidden" }); return;
                }
                if (parsedMessageRole !== null && !parsedMessageRole.success) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'invalid-params' });
                    respond({ ok: false, error: 'invalid-params' });
                    return;
                }

                if (readSocketMessageDiagnosticsLogsEnabled()) {
                    const loggedLength = (() => {
                        if (content.t === "encrypted") return content.c.length;
                        try {
                            return JSON.stringify(content.v ?? null).length;
                        } catch {
                            return 0;
                        }
                    })();
                    debug(
                        { module: 'websocket' },
                        `Received message from socket ${socket.id}: sessionId=${sid}, messageLength=${loggedLength} bytes, connectionType=${connection.connectionType}, connectionSessionId=${connection.connectionType === 'session-scoped' ? connection.sessionId : 'N/A'}`
                    );
                }

                const inputAdmission = connection.connectionType === "user-scoped" || admission?.principalKind === "api-token-session-viewer"
                    ? {
                        inputAdmission: "authenticatedAccount" as const,
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                    }
                    : { inputAdmission: "transcriptOnly" as const };
                const writeMessage = async (
                    publisherAuthority?: CurrentSessionPublisherAuthority,
                ) => await createSessionMessage({
                        ...inputAdmission,
                        actorUserId: userId,
                        sessionId: sid,
                        content,
                        usageTimingV1: data.usageTimingV1,
                        localId,
                        messageRole: admission?.principalKind === "api-token-session-viewer" ? "user" : parsedMessageRole?.data,
                        sidechainId,
                        ...(trustedSessionEventType ? { trustedSessionEventType } : {}),
                        ...(publisherAuthority ? { publisherAuthority,
                            runtimeComposition: composeSessionActivityRuntimeComposition(publisherAuthority) } : {}),
                    });
                const publisher = trustedSessionPublisher;
                const result = publisher && publisher.binding.sessionId === sid
                    ? await publisher.presence.runAsCurrentPublisher({
                        socket,
                        operation: writeMessage,
                    })
                    : await writeMessage();
                if (result === null) {
                    socketMessageAckCounter.inc({ result: 'error', error: 'forbidden' });
                    respond({ ok: false, error: 'forbidden' });
                    return;
                }

                if (!result.ok) {
                    socketMessageAckCounter.inc({ result: 'error', error: result.error });
                    respond({ ok: false, error: result.error });
                    return;
                }

                socketMessageAckCounter.inc({ result: 'ok', error: 'none' });
                respond({
                    ok: true,
                    id: result.message.id,
                    seq: result.message.seq,
                    localId: result.message.localId,
                    ...(typeof result.message.messageRole === "string" ? { messageRole: result.message.messageRole } : {}),
                    didWrite: result.didWrite,
                    ...(result.didUpdate ? { didUpdate: true } : {}),
                });

                if (!result.didWrite && !result.didUpdate) {
                    return;
                }

                // Retained legacy socket adapter: it delegates to the same
                // canonical writer and projector rather than deriving a second
                // actor of its own.
                const legacySocketMessage = {
                    ...result.message,
                    accountActor: await resolveSessionMessageAccountActor(result.message),
                };

                await Promise.all(result.recipientCursors.map(async ({ accountId: participantUserId, cursor }) => {
                    const options = result.attentionImpact ? { attentionImpact: result.attentionImpact } : undefined;
                    const payload = result.didWrite
                        ? (
                            options
                                ? buildNewMessageUpdate(legacySocketMessage, sid, cursor, randomKeyNaked(12), options)
                                : buildNewMessageUpdate(legacySocketMessage, sid, cursor, randomKeyNaked(12))
                        )
                        : (
                            options
                                ? buildMessageUpdatedUpdate(legacySocketMessage, sid, cursor, randomKeyNaked(12), options)
                                : buildMessageUpdatedUpdate(legacySocketMessage, sid, cursor, randomKeyNaked(12))
                        );
                    eventRouter.emitUpdate({
                        userId: participantUserId,
                        payload,
                        recipientFilter: { type: 'all-interested-in-session', sessionId: sid },
                        skipSenderConnection: participantUserId === userId && !echoToSender ? connection : undefined,
                    });
                }));
                if (result.didWrite) {
                    const runtimeComposition = await resolveSessionActivityRuntimeComposition(
                        sid,
                        resolveReadyOwnerActivityDelivery(localId),
                    );
                    await publishSessionReadyProjectionUpdate({
                        sessionId: sid,
                        readyProjection: result.readyProjection,
                        skipSenderAccountId: userId,
                        skipSenderConnection: echoToSender ? undefined : connection,
                        ...(runtimeComposition ? { runtimeComposition } : {}),
                    });
                }
                scheduleTrackedSessionBadgeRefresh({
                    badgeAttentionChanged: result.badgeAttentionChanged,
                    sessionId: sid,
                });
            } catch (error) {
                log({ module: 'websocket', level: 'error' }, `Error in message handler: ${error}`);
                socketMessageAckCounter.inc({ result: 'error', error: 'internal' });
                respond({ ok: false, error: 'internal' });
            }
        });
    });

    registerPublisherEvent(
        SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1,
        async (data: unknown, callback?: (response: unknown) => void) => {
            await receiveMessageLock.inLock(async () => {
                const respond = (response: unknown) => callback?.(
                    SessionPendingAdmissionSettlementResponseV1Schema.parse(response),
                );
                const parsed = SessionPendingAdmissionSettlementRequestV1Schema.safeParse(data);
                if (!parsed.success) {
                    respond({
                        v: 1,
                        result: { status: "rejected", code: "session_input_invalid" },
                    });
                    return;
                }
                const { sessionId, localId, decision } = parsed.data;
                if (
                    !canTargetSessionFromSocket({ socket, connection, sessionId })
                    || !trustedSessionPublisher
                    || trustedSessionPublisher.binding.sessionId !== sessionId
                ) {
                    respond({
                        v: 1,
                        result: { status: "rejected", code: "session_input_unauthorized" },
                    });
                    return;
                }
                try {
                    const result = await trustedSessionPublisher.presence.runAsCurrentPublisher({
                        socket,
                        operation: async (publisherAuthority) => await settlePendingInputAdmission({
                            actorUserId: userId,
                            sessionId,
                            localId,
                            publisherAuthority,
                            decision,
                        }),
                    });
                    if (result === null) {
                        respond({
                            v: 1,
                            result: { status: "rejected", code: "session_input_unauthorized" },
                        });
                        return;
                    }
                    try {
                        await publishPendingInputAdmissionSettlement({
                            actorUserId: userId,
                            sessionId,
                            result,
                        });
                    } catch (error) {
                        log(
                            { module: "session-input-admission-settlement", level: "warn", sessionId, localId },
                            "Session input settlement committed but publication failed",
                            error,
                        );
                    }
                    if (result.ok) {
                        respond({ v: 1, result: result.result });
                        return;
                    }
                    if (result.error === "internal") {
                        respond({
                            v: 1,
                            result: {
                                status: "outcomeUnknown",
                                localId,
                                code: "session_input_settlement_outcome_unknown",
                            },
                        });
                        return;
                    }
                    const code = result.error === "forbidden"
                        ? "session_input_unauthorized"
                        : result.error === "not-found"
                            ? "session_input_target_unavailable"
                            : result.error === "conflict"
                                ? "session_input_source_authority_mismatch"
                                : "session_input_invalid";
                    respond({ v: 1, result: code === 'session_input_target_unavailable'
                        ? rejectUnavailableSessionInputV1('session.input.settlement_lookup') : { status: "rejected", code } });
                } catch (error) {
                    log(
                        { module: "session-input-admission-settlement", level: "error", sessionId, localId },
                        "Error settling Session input admission",
                        error,
                    );
                    respond({
                        v: 1,
                        result: {
                            status: "outcomeUnknown",
                            localId,
                            code: "session_input_settlement_outcome_unknown",
                        },
                    });
                }
            });
        },
    );

    registerPublisherEvent(SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2, async (data: unknown, callback?: (response: unknown) => void) => {
        await receiveMessageLock.inLock(async () => {
            const parsed = SessionPendingExecutionRunBlockRequestV2Schema.safeParse(data);
            if (!parsed.success) {
                callback?.({ v: 2, result: { ok: false, error: "invalid-params" } });
                return;
            }
            const { sessionId, recipient, localId, reason } = parsed.data;
            const respond = (result: unknown) => callback?.(SessionPendingExecutionRunBlockResponseV2Schema.parse({ v: 2, recipient, localId, result }));
            const publisher = trustedSessionPublisher;
            if (!canTargetSessionFromSocket({ socket, connection, sessionId }) || !publisher || publisher.binding.sessionId !== sessionId) {
                respond({ ok: false, error: "forbidden" });
                return;
            }
            try {
                const result = await publisher.presence.runAsCurrentPublisher({
                    socket,
                    operation: (publisherAuthority) => blockPendingDelivery({
                        authentication: readSessionAccessAuthenticationFromSocket(socket),
                        actorUserId: userId, sessionId, localId, reason, runtimeIssueV1: parsed.data.runtimeIssueV1,
                        targetExecutionRunId: recipient.runId, publisherAuthority,
                    }),
                });
                if (!result) { respond({ ok: false, error: "forbidden" }); return; }
                if (!result.ok) { respond({ ok: false, error: result.error }); return; }
                try {
                    await publishBlockedPendingDelivery({ actorUserId: userId, sessionId, executionRunId: recipient.runId, result });
                } catch (error) {
                    logError({ module: "websocket", event: SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2, err: error }, "Target pending block committed but publication failed");
                }
                respond({ ok: true, didUpdate: result.didUpdate, ...toPendingSocketState(result.targetPendingState!) });
            } catch (error) {
                logError({ module: "websocket", event: SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2, err: error }, "Error blocking target pending delivery");
                respond({ ok: false, error: "internal" });
            }
        });
    });

    for (const executionRunTarget of [false, true]) {
        registerPublisherEvent(executionRunTarget ? SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2 : ACCEPTED_PENDING_SETTLEMENT_EVENT_V1, async (data: unknown, callback?: (response: unknown) => void) => {
            await receiveMessageLock.inLock(async () => {
                const parsed = (executionRunTarget ? SessionPendingExecutionRunAcceptedRequestV2Schema : AcceptedPendingSettlementRequestV1Schema).safeParse(data);
                const respond = (response: unknown) => {
                    const result = AcceptedPendingSettlementResponseV1Schema.parse(response);
                    if (!executionRunTarget) { callback?.(result); return; }
                    if (!parsed.success || !("recipient" in parsed.data)) {
                        callback?.({ v: 2, result });
                        return;
                    }
                    callback?.(SessionPendingExecutionRunAcceptedResponseV2Schema.parse({ v: 2, recipient: parsed.data.recipient, sidechainId: parsed.data.sidechainId, result }));
                };
                try {
                    if (!parsed.success) {
                        respond({ ok: false, error: "invalid-params" });
                        return;
                    }
                    const { sessionId, localId } = parsed.data;
                    const diagnosticCorrelationId = `accepted-settlement:${randomKeyNaked(12)}`;
                    if (!canTargetSessionFromSocket({ socket, connection, sessionId })) {
                        respond({ ok: false, error: "forbidden" });
                        return;
                    }
                    const publisher = trustedSessionPublisher;
                    if (!publisher || publisher.binding.sessionId !== sessionId) {
                        respond({ ok: false, error: "forbidden" });
                        return;
                    }
                    const result = await publisher.presence.runAsCurrentPublisher({
                        socket,
                        operation: async (publisherAuthority) => await resolveAcceptedPendingDelivery({
                            actorUserId: userId,
                            sessionId,
                            localId,
                            publisherAuthority,
                            diagnosticCorrelationId,
                            ...(parsed.data.acceptedDelivery === undefined ? {} : { acceptedDelivery: parsed.data.acceptedDelivery }),
                            usageTimingV1: parsed.data.usageTimingV1,
                            ...('acceptedTurn' in parsed.data && parsed.data.acceptedTurn !== undefined ? { acceptedTurn: parsed.data.acceptedTurn } : {}),
                            ...("recipient" in parsed.data ? { targetExecutionRunId: parsed.data.recipient.runId, expectedSidechainId: parsed.data.sidechainId } : {}),
                        }),
                    });
                    if (result === null) {
                        respond({ ok: false, error: "forbidden" });
                        return;
                    }
                    try {
                        await publishAcceptedPendingSettlement({ actorUserId: userId, sessionId, result,
                            ...("recipient" in parsed.data ? { executionRunId: parsed.data.recipient.runId } : {}) });
                    } catch (error) {
                        log(
                            { module: "accepted-pending-settlement", level: "warn", sessionId, localId },
                            "accepted pending settlement committed but publication failed",
                            error,
                        );
                    }
                    if (!result.ok) {
                        respond({
                            ok: false,
                            error: result.error,
                            ...(result.error === "transaction-unavailable" ? { retryAfterMs: result.retryAfterMs } : {}),
                            ...(result.error === "transaction-unavailable" && result.correlationId
                                ? { correlationId: result.correlationId }
                                : {}),
                        });
                        return;
                    }
                    const acceptedMessage = result.message ? serializePendingMaterializedMessage(result.message) : undefined;
                    // V1 accepted settlement predates admission receipts; the target V2 wrapper
                    // reuses that exact closed message shape. The receipt was already returned at claim.
                    if (acceptedMessage) delete acceptedMessage.inputAdmissionReceipt;
                    respond({
                        ok: true,
                        didResolve: result.didResolve,
                        ...toPendingSocketState(executionRunTarget ? result.targetPendingState! : result),
                        ...(acceptedMessage ? { message: acceptedMessage } : {}),
                    });
                } catch (error) {
                    logError(
                        { module: "websocket", event: ACCEPTED_PENDING_SETTLEMENT_EVENT_V1, err: error },
                        "Error settling accepted pending delivery",
                    );
                    respond({ ok: false, error: "internal" });
                }
            });
        });
    }

    for (const executionRunTarget of [false, true]) {
        registerPublisherEvent(executionRunTarget ? SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2 : 'pending-materialize-next', async (data: unknown, callback?: (response: unknown) => void) => {
            const targetRequest = executionRunTarget ? SessionPendingExecutionRunMaterializeNextRequestV2Schema.safeParse(data) : null;
            const respond = (response: Record<string, unknown>) => {
                if (!executionRunTarget) { callback?.(response); return; }
                callback?.(SessionPendingExecutionRunMaterializeNextResponseV2Schema.parse({
                    ...response, v: 2,
                    ...(response.ok === true && targetRequest?.success ? { recipient: targetRequest.data.recipient, sidechainId: targetRequest.data.sidechainId } : {}),
                }));
            };
            const refuseClaim = (refusalCause: PendingMaterializationRefusalCause) => {
                log({ module: 'websocket', event: 'pending-materialization-refused', socketId: socket.id,
                    sessionId: trustedSessionPublisher?.binding.sessionId, refusalCause }, 'Pending materialization refused');
                respond({ ok: false, error: 'forbidden' });
            };
            try {
                await receiveMessageLock.inLock(async () => {
                try {
                    if (targetRequest && !targetRequest.success) { respond({ ok: false, error: "invalid-params" }); return; }
                    const raw = data && typeof data === "object" ? data as Record<string, unknown> : {};
                    // Proof-bearing V5 uses the shared closed parent and child;
                    // incumbent no-proof revisions retain their existing ingress.
                    const retainedContext = raw.retainedContext === undefined ? undefined
                        : RetainedContextPendingMaterializeRequestV5Schema.safeParse(raw);
                    if (retainedContext && (!retainedContext.success || executionRunTarget)) {
                        respond({ ok: false, error: 'invalid-params' });
                        return;
                    }
                    const sid = targetRequest?.success ? targetRequest.data.sessionId : typeof raw.sid === 'string' ? raw.sid : null;
                    if (!sid) {
                        respond({ ok: false, error: 'invalid-params' });
                        return;
                    }

                    if (!canTargetSessionFromSocket({ socket, connection, sessionId: sid })) {
                        refuseClaim('socket_session_scope');
                        return;
                    }

                    const deliveryState = executionRunTarget ? "provider" : resolvePendingMaterializeDeliveryStateOptIn(data);
                    if (Object.prototype.hasOwnProperty.call(raw, "deliveryState") && !deliveryState) {
                        respond({ ok: false, error: "invalid-params" });
                        return;
                    }
                    if (deliveryState !== "provider") {
                        refuseClaim('provider_delivery_required');
                        return;
                    }
                    const deliveryTiming = resolvePendingMaterializeDeliveryTiming(data);
                    if (!deliveryTiming) {
                        respond({ ok: false, error: "invalid-params" });
                        return;
                    }
                    const foregroundState = resolvePendingMaterializeForegroundState(data);
                    if (!foregroundState) {
                        respond({ ok: false, error: "invalid-params" });
                        return;
                    }
                    const expectedRuntimeActivityRevision = readExpectedRuntimeActivityRevision(data);
                    // The claiming host's held main-route custody: their statuses ride on this reply
                    // instead of a separate Pending list read before the claim.
                    const claimCustody = PendingClaimCustodySchema.safeParse(executionRunTarget || retainedContext ? {} : raw);
                    if (!claimCustody.success) {
                        respond({ ok: false, error: "invalid-params" });
                        return;
                    }
                    const materialize = (
                        publisherAuthority: import("@/app/presence/sessionPublisherPresence").CurrentSessionPublisherAuthority,
                        tx: import("@/storage/inTx").Tx,
                    ) => materializeNextPendingMessageInTx({
                            actorUserId: userId,
                            sessionId: sid,
                            deliveryState,
                            deliveryTiming,
                            foregroundState,
                            ...claimCustody.data,
                            ...(retainedContext?.success ? { retainedContext: retainedContext.data.retainedContext } : {}),
                            ...(expectedRuntimeActivityRevision !== null ? { expectedRuntimeActivityRevision } : {}),
                            publisherAuthority,
                            targetExecutionRunId: targetRequest?.success ? targetRequest.data.recipient.runId : null,
                            expectedSidechainId: targetRequest?.success ? targetRequest.data.sidechainId : null,
                            tx,
                        });
                    const publisher = trustedSessionPublisher;
                    if (!publisher || publisher.binding.sessionId !== sid) {
                        refuseClaim('publisher_binding_missing');
                        return;
                    }
                    const result = await publisher.presence.runAsCurrentPublisherInTx({
                        socket,
                        operation: materialize,
                    });
                    if (result === null) {
                        refuseClaim('publisher_not_registered');
                        return;
                    }

                    if (!result.ok) {
                        if (result.error === 'forbidden') {
                            refuseClaim(result.refusalCause);
                            return;
                        }
                        respond({
                            ok: false,
                            error: result.error,
                            ...(result.error === "transaction-unavailable" ? { retryAfterMs: result.retryAfterMs } : {}),
                        });
                        return;
                    }
                    const executionRunId = targetRequest?.success ? targetRequest.data.recipient.runId : undefined;
                    const { custodyDeliveryStatuses } = result;
                    const custody = custodyDeliveryStatuses ? { custodyDeliveryStatuses } : {};

                    if (!result.didMaterialize) {
                        const response = {
                            ok: true,
                            didMaterialize: false,
                            ...(executionRunTarget ? { authorAccountId: result.authorAccountId ?? null } : {}),
                            ...toPendingSocketState(result),
                            ...(result.deferredReason ? { deferredReason: result.deferredReason } : {}),
                            ...(result.localId ? { localId: result.localId } : {}),
                            ...(result.deliveryState ? { deliveryState: result.deliveryState } : {}),
                            ...custody,
                        } as const;
                        respond(response);
                        if (result.pendingStateChanged) {
                            await publishSessionAfterCommit(sid, "Pending materialization", () =>
                                publishPendingMaterializationState({ actorUserId: userId, sessionId: sid, executionRunId, result }));
                        }
                        return;
                    }

                    respond({
                        ok: true,
                        didMaterialize: true,
                        didWrite: result.didWriteMessage,
                        ...(executionRunTarget ? { authorAccountId: result.authorAccountId ?? null } : {}),
                        message: serializePendingMaterializedMessage(result.message, { nativeAdmission: true }),
                        ...toPendingSocketState(result),
                        ...(result.deliveryState ? { deliveryState: result.deliveryState } : {}),
                        ...custody,
                    });

                    await publishSessionAfterCommit(sid, "Pending materialization", async () => {
                    const committedMessage = result.message.id !== null && result.message.seq !== null
                        ? {
                            ...result.message,
                            id: result.message.id,
                            seq: result.message.seq,
                            accountActor: await resolveSessionMessageAccountActor(result.message),
                        }
                        : null;
                    if (result.didWriteMessage && committedMessage) {
                        await Promise.all(
                            result.recipientCursorsMessage.map(async ({ accountId, cursor }) => {
                                const payload = buildPendingResolvedMessageUpdate(
                                    committedMessage,
                                    sid,
                                    cursor,
                                    randomKeyNaked(12),
                                );
                                eventRouter.emitUpdate({
                                    userId: accountId,
                                    payload,
                                    recipientFilter: { type: 'all-interested-in-session', sessionId: sid },
                                });
                            }),
                        );
                        await publishSessionReadyProjectionUpdate({
                            sessionId: sid,
                            readyProjection: result.readyProjection,
                        });
                    }

                    await publishPendingMaterializationState({ actorUserId: userId, sessionId: sid, executionRunId, result });
                    });
                } catch (error) {
                    if (
                        isLockAdmissionDeadlineExceededError(error)
                        || isTransactionStorageError(error)
                    ) throw error;
                    const failure = mapPendingMaterializationError(error);
                    if (!failure.ok && failure.error === 'forbidden') {
                        refuseClaim(failure.refusalCause);
                        return;
                    }
                    logUnexpectedRequestError(error, { module: 'websocket', socketId: socket.id,
                        sessionId: trustedSessionPublisher?.binding.sessionId,
                        event: 'pending-materialization-failed', phase: 'materialization' });
                    respond({
                        ok: false,
                        error: failure.ok ? "internal" : failure.error,
                        ...(!failure.ok && failure.error === "transaction-unavailable"
                            ? { retryAfterMs: failure.retryAfterMs }
                            : {}),
                    });
                }
                });
            } catch (error) {
                logUnexpectedRequestError(error, { module: 'websocket', socketId: socket.id,
                    sessionId: trustedSessionPublisher?.binding.sessionId,
                    event: 'pending-materialization-failed', phase: 'admission' });
                if (
                    isLockAdmissionDeadlineExceededError(error)
                    || isTransactionStorageError(error)
                ) {
                    respond({
                        ok: false,
                        error: "transaction-unavailable",
                        retryAfterMs: PENDING_MATERIALIZATION_RETRY_AFTER_MS,
                    });
                    return;
                }
                respond({ ok: false, error: 'internal' });
            }
        });
    }

    registerPublisherEvent('session-end', async (data: SessionEndSocketPayload, callback?: (response: SessionEndAckResponse) => void) => {
        const respond = (response: SessionEndAckResponse): void => {
            callback?.(response);
        };
        try {
            const { sid, time } = data;
            if (typeof sid !== "string" || sid.trim().length === 0 || typeof time !== "number") {
                respond({ ok: false, error: "invalid-params" });
                return;
            }
            if (!trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== sid) {
                respond({ ok: false, error: "forbidden" });
                return;
            }
            let t = time;
            if (t > Date.now()) {
                t = Date.now();
            }
            if (t < Date.now() - 1000 * 60 * 10) { // Ignore if time is in the past 10 minutes
                respond({ ok: false, error: "invalid-params" });
                return;
            }

            clearPendingLegacyAlive();
            const closed = await serializeReleasedAlivePersistence(
                trustedSessionPublisher.presence,
                async () => await trustedSessionPublisher.presence.closePublisher({ socket }),
            );
            if (closed.status !== "closed" && closed.status !== "closed_replay") {
                respond({ ok: false, error: "forbidden" });
                return;
            }
            stopLegacyAlive();
            if (closed.status === "closed") {
                await publishSessionPublisherClose({
                    sessionId: sid,
                    publisherAccountId: userId,
                    closed,
                    skipSenderConnection: connection,
                });
            }
            respond({
                ok: true,
                applied: closed.status === "closed",
                active: false,
                activeAt: closed.activeAt.getTime(),
                projection: { active: false, activeAt: closed.activeAt.getTime() },
            });
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in session-end: ${error}`);
            respond({ ok: false, error: "internal" });
        }
    });

    registerPublisherEvent(SESSION_RUNTIME_ACTIVITY_CLOSE_EVENT, async (value: unknown, acknowledge?: (response: unknown) => void) => {
        const request = SessionRuntimeActivityCloseRequestSchema.safeParse(value);
        if (!request.success || !trustedSessionPublisher || trustedSessionPublisher.binding.sessionId !== request.data.sessionId) {
            acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                status: 'rejected',
                reason: 'invalid_request',
            }));
            return;
        }

        clearPendingLegacyAlive();
        try {
            const closed = await serializeReleasedAlivePersistence(
                trustedSessionPublisher.presence,
                async () => await trustedSessionPublisher.presence.closePublisher({ socket }),
            );
            if (closed.status === 'closed' || closed.status === 'closed_replay') stopLegacyAlive();
            if (closed.status === 'closed') {
                await publishSessionPublisherClose({
                    sessionId: request.data.sessionId,
                    publisherAccountId: userId,
                    closed,
                    skipSenderConnection: connection,
                });
            }

            if (closed.status === 'closed' || closed.status === 'closed_replay') {
                acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                    status: 'closed',
                    sessionId: request.data.sessionId,
                }));
                return;
            }
            if (closed.status === 'already_inactive') {
                acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                    status: 'already_inactive',
                    sessionId: request.data.sessionId,
                }));
                return;
            }
            if (closed.status === 'superseded') {
                acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                    status: 'rejected',
                    sessionId: request.data.sessionId,
                    reason: 'superseded',
                }));
                return;
            }
            if (closed.status === 'rejected') {
                acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                    status: 'rejected',
                    sessionId: request.data.sessionId,
                    reason: closed.reason,
                }));
                return;
            }
            throw new Error(`Unhandled Runtime Activity close result: ${closed.status}`);
        } catch (error) {
            log({ module: 'websocket', level: 'error' }, `Error in ${SESSION_RUNTIME_ACTIVITY_CLOSE_EVENT}: ${error}`);
            acknowledge?.(SessionRuntimeActivityCloseAckSchema.parse({
                status: 'retryable',
                sessionId: request.data.sessionId,
                reason: 'internal',
            }));
        }
    });

}
