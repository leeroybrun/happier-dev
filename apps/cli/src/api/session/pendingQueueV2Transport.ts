import type { SessionPendingWithdrawReasonV1 } from '@happier-dev/protocol/sessions/control/pendingWithdrawV1';
import type { ActionRequiredAuthority } from '@happier-dev/protocol/actions/metadata';
import { configuration } from '@/configuration';
import type { SessionRuntimeIssueV1 } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { createExternalActionHeaderRefusalError } from '@/api/externalActionHeaderRefusal';
import { buildCurrentAccountStoredContentCompatibilityHttpHeaders } from '@/api/clientCompatibility/cliClientCompatibility';
import type { UsageTimingBoundsV1 } from '@happier-dev/protocol/usage/usageWorkEvidence';
import axios from '@/api/client/credentialAxios';
import { nullable } from 'zod/mini';
import type { Socket } from 'socket.io-client';
import type { SessionMessageAcceptedDeliveryContentV1 } from '@happier-dev/protocol/sessions/messages/sessionMessageDeliveryResolutionV1';

import { isAuthenticationError, readHttpStatus } from '@/api/client/httpStatusError';
import { readAxiosResponseErrorCode } from '@/api/client/readAxiosResponseErrorCode';
import type { ClientToServerEvents, ServerToClientEvents } from '../types';
import { resolveServerHttpBaseUrl } from '../client/serverHttpBaseUrl';
import { createCanonicalJsonSigningInput } from '@happier-dev/protocol/crypto/canonicalJson';
import { emitSocketWithAck } from '@/session/transport/shared/socketAck';
import { resolveSessionMessageAdmissionTimeoutMs } from '@/session/transport/shared/sessionTimeouts';
import { ACCEPTED_PENDING_SETTLEMENT_EVENT_V1, AcceptedPendingSettlementRequestV1Schema, AcceptedPendingSettlementResponseV1Schema } from '@happier-dev/protocol/sessions/pending/acceptedPendingSettlementV1';
import { normalizePendingDeliveryBlockedReason } from '@happier-dev/protocol/sessions/messages/pendingDeliveryBlockedReason';
import { PendingClaimCustodySchema, PendingDeliveryRecoveryV1Schema, type PendingClaimCustody, normalizePendingDeliveryStatusV1, parsePendingDeliveryStatusV1, type PendingDeliveryFailureV1 } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { normalizePendingRequestedActionV1, PendingRequestedActionV1Schema, PendingResetStartSetInputV1Schema, SessionPendingActionSetResultV1Schema, type PendingRequestedActionV1, type PendingResetStartBindingV1, type PendingResetStartSetInputV1, type SessionPendingActionSetResultV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import { PendingProviderActionSchema } from '@happier-dev/protocol/sessions/pending/pendingProviderAction';
import { SessionInputAdmissionReceiptV1Schema } from '@happier-dev/protocol/sessions/messages/sessionInputAdmission';
import type { SessionPendingEnqueueByMachineRequestV1 } from '@happier-dev/protocol/sessions/messages/sessionPendingMachineAdmissionV1';
import { SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1, SessionPendingAdmissionSettlementRequestV1Schema, SessionPendingAdmissionSettlementResponseV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingAdmissionSettlementV1';
import { SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2, SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2, SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2, SessionPendingExecutionRunMaterializeNextRequestV2Schema, SessionPendingExecutionRunMaterializeNextResponseV2Schema, SessionPendingExecutionRunAcceptedRequestV2Schema, SessionPendingExecutionRunAcceptedResponseV2Schema, SessionPendingExecutionRunBlockRequestV2Schema, SessionPendingExecutionRunBlockResponseV2Schema, SessionExecutionRunPendingEnqueueRequestV1Schema } from '@happier-dev/protocol/sessions/messages/sessionPendingExecutionRunMachineAdmissionV2';
import { ParticipantExecutionRunRecipientRoutingIdentityV1Schema } from '@happier-dev/protocol/messages/structured/participantMessageV1';
import { readPendingLocalId } from '@happier-dev/protocol/sessions/pending/pendingLocalId';
import { RetainedContextPendingMaterializeRequestV5Schema, type RetainedPendingContextV1 } from '@happier-dev/protocol/sessions/pending/retainedPendingContextV1';
import { SessionMessageRoleSchema } from '@happier-dev/protocol/sessions/messages/sessionMessageRole';
import type { PendingDeliveryBlockedReason, PendingDeliveryStatusV1, PendingProviderAction, SessionInputRequestEqualityEvidenceV1, SessionInputAdmissionReceiptV1, SessionPendingAdmissionSettlementRequestV1, SessionMessageRole, SessionPendingExecutionRunMaterializeNextRequestV2, SessionPendingExecutionRunAcceptedRequestV2, SessionPendingExecutionRunBlockRequestV2, AcceptedPendingSettlementResponseV1, SessionExecutionRunPendingEnqueueRequestV1 } from '@happier-dev/protocol';
import { SessionAccessErrorCodeV1Schema } from '@happier-dev/protocol/sessions/access/sessionAccessOperationsV1';
import { SessionMessageContentSchema, type SessionMessageContent } from '../types';
import { readKnownPendingQueueState, type KnownPendingQueueState } from './pendingQueueState';
import { readNonBlankOpaqueIdentifier } from '@happier-dev/protocol/strings/opaqueIdentifier';
import { PendingActivationAuthorizationV1Schema, PendingActivationHoldReasonV1Schema, PendingMessageWithdrawOutcomeV1Schema, type PendingActivationHoldReasonV1 } from '@happier-dev/protocol/sessions/pending/pendingActivationAuthorizationV1';
import { PENDING_RESET_START_RECEIVERS_PATH_V1, PENDING_RESET_STARTS_READ_BATCH_PATH, PendingResetStartReceiversV1Schema, PendingResetStartsReadBatchInputV1Schema, PendingResetStartsReadInputV1Schema, PendingResetStartsReadResultV1Schema, type PendingResetStartsReadInputV1, type PendingResetStartsReadResultV1 } from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';

export type PendingMaterializationDeliveryTiming = 'after_foreground_ready' | 'after_runtime_idle';

function pendingMessageHttpPath(params: Readonly<{ sessionId: string; localId: string; targetExecutionRunId?: string }>): string {
    const owner = params.targetExecutionRunId
        ? `/v2/sessions/${encodeURIComponent(params.sessionId)}/execution-runs/${encodeURIComponent(params.targetExecutionRunId)}/pending`
        : `/v2/sessions/${encodeURIComponent(params.sessionId)}/pending`;
    return `${owner}/${encodeURIComponent(params.localId)}`;
}

export async function readOwnedPendingResetStartReceivers(params: Readonly<{ token: string; signal?: AbortSignal }>) {
    const response = await axios.get<unknown>(`${resolveServerHttpBaseUrl()}${PENDING_RESET_START_RECEIVERS_PATH_V1}`, {
        timeout: configuration.sessionControlHttpTimeoutMs,
        headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), Authorization: `Bearer ${params.token}` },
        ...(params.signal ? { signal: params.signal } : {}),
        validateStatus: status => status === 200 || status === 404,
    });
    return response.status === 404 ? [] : PendingResetStartReceiversV1Schema.parse(response.data).sessionIds;
}

/** Source-filtered metadata from the existing Pending owner; signed reads never borrow a daemon bearer. */
export async function readPendingResetStartsForSource(params: Readonly<{
    token: string; source: PendingResetStartsReadInputV1['source']; signal?: AbortSignal;
    authorizeRequest?: (request: Readonly<{ method: 'POST'; path: string; body: PendingResetStartsReadInputV1 }>) => Readonly<Record<string, string>> | null;
}>): Promise<PendingResetStartsReadResultV1> {
    const path = '/v2/pending/reset-starts/read';
    const body = PendingResetStartsReadInputV1Schema.parse({ source: params.source });
    const authorization = params.authorizeRequest ? params.authorizeRequest({ method: 'POST', path, body })
        : { Authorization: `Bearer ${params.token}` };
    if (!authorization) throw Object.assign(new Error('admission_unavailable'), { code: 'admission_unavailable' });
    const response = await axios.post<unknown>(`${resolveServerHttpBaseUrl()}${path}`, body, {
        headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...authorization },
        ...(params.signal ? { signal: params.signal } : {}),
    });
    return PendingResetStartsReadResultV1Schema.parse(response.data);
}

/** Batch one finite Account read, retaining per-source and Account-wide evidence. */
export function createPendingResetStartsBatchReader(
    sources: readonly PendingResetStartsReadInputV1['source'][],
    authorizeBatch: (request: Readonly<{ method: 'POST'; path: string; body: unknown }>) => Readonly<Record<string, string>>,
):
    typeof readPendingResetStartsForSource | undefined {
    if (sources.length < 2) return undefined;
    const body = PendingResetStartsReadBatchInputV1Schema.parse({ sources });
    let batch: Promise<Readonly<{ bySource: ReadonlyMap<string, PendingResetStartsReadResultV1['entries']>;
        unboundEntries: PendingResetStartsReadResultV1['unboundEntries'] }> | null> | undefined;
    return async params => {
        batch ??= axios.post<unknown>(`${resolveServerHttpBaseUrl()}${PENDING_RESET_STARTS_READ_BATCH_PATH}`, body, {
            headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                ...authorizeBatch({ method: 'POST', path: PENDING_RESET_STARTS_READ_BATCH_PATH, body }) },
            ...(params.signal ? { signal: params.signal } : {}),
            validateStatus: status => [200, 404, 405, 501].includes(status),
        }).then(response => {
            if (response.status !== 200) return null;
            const { entries, unboundEntries } = PendingResetStartsReadResultV1Schema.parse(response.data);
            const bySource = new Map<string, PendingResetStartsReadResultV1['entries']>();
            for (const entry of entries) {
                const key = createCanonicalJsonSigningInput(entry.reset.source);
                const matching = bySource.get(key);
                if (matching) matching.push(entry);
                else bySource.set(key, [entry]);
            }
            return { bySource, unboundEntries };
        });
        const result = await batch;
        if (!result) return readPendingResetStartsForSource(params);
        return { entries: result.bySource.get(createCanonicalJsonSigningInput(params.source)) ?? [],
            unboundEntries: result.unboundEntries };
    };
}

/** Updates exact existing custody, or creates a new input already held for reset. */
export async function updatePendingQueueV2RequestedAction(params: Readonly<{
    token: string; sessionId: string; localId: string; requestedAction: PendingRequestedActionV1; signal?: AbortSignal;
    resumeWhenAvailable?: boolean;
    initialInput?: PendingResetStartSetInputV1['initialInput'];
    /** Who sends the new input. */
    executionAuthority?: ActionRequiredAuthority;
    resolveAuthorizationHeaders: (request: Readonly<{ method: 'PATCH' | 'POST'; path: string; body: unknown }>) => Readonly<Record<string, string>> | null;
}>): Promise<SessionPendingActionSetResultV1> {
    const requestedAction = PendingRequestedActionV1Schema.parse(params.requestedAction);
    if (params.initialInput !== undefined) {
        if (requestedAction.kind !== 'reset_start') throw new Error('Initial Pending input requires reset admission');
        const input = PendingResetStartSetInputV1Schema.parse({ sessionId: params.sessionId, localId: params.localId,
            reset: requestedAction.reset, initialInput: params.initialInput });
        const initialInput = input.initialInput!;
        const result = await enqueuePendingQueueV2MessageViaHttp({ token: params.token, sessionId: input.sessionId,
            body: { localId: input.localId, messageRole: 'user', requestedAction,
                ...(initialInput.usageTimingV1 === undefined ? {} : { usageTimingV1: initialInput.usageTimingV1 }),
                ...(initialInput.content.t === 'encrypted' ? { ciphertext: initialInput.content.c } : { content: initialInput.content }),
                ...(initialInput.targetMachineId ? { targetMachineId: initialInput.targetMachineId } : {}),
            }, ...(params.signal ? { signal: params.signal } : {}),
            ...(params.executionAuthority ? { executionAuthority: params.executionAuthority } : {}),
            resolveAuthorizationHeaders: request => params.resolveAuthorizationHeaders({ method: 'POST', path: request.path, body: request.body }),
        });
        if (result.didWrite === null || result.terminal || result.suppressed) throw new Error('Invalid Pending reset admission acknowledgement');
        return SessionPendingActionSetResultV1Schema.parse({ didUpdate: result.didWrite, requestedAction });
    }
    const path = `/v2/sessions/${encodeURIComponent(params.sessionId)}/pending/${encodeURIComponent(params.localId)}/action`;
    const body = { requestedAction,
        ...(params.resumeWhenAvailable !== undefined ? { resumeWhenAvailable: params.resumeWhenAvailable } : {}) };
    const authorization = params.resolveAuthorizationHeaders({ method: 'PATCH', path, body });
    if (!authorization) throw Object.assign(new Error('admission_unavailable'), { code: 'admission_unavailable' });
    const response = await axios.patch<unknown>(`${resolveServerHttpBaseUrl()}${path}`, body, {
        headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...authorization },
        ...(params.signal ? { signal: params.signal } : {}),
    });
    const data = response.data;
    if (!data || typeof data !== 'object' || Reflect.get(data, 'ok') !== true) {
        throw new Error('Invalid Pending intent mutation acknowledgement');
    }
    return SessionPendingActionSetResultV1Schema.parse({ didUpdate: Reflect.get(data, 'didUpdate'), requestedAction: Reflect.get(data, 'requestedAction') });
}
/** Restore the existing discarded input, using the same Pending owner as UI restore. */
export async function restoreDiscardedPendingMessage(params: Readonly<{
    token: string; sessionId: string; localId: string; targetExecutionRunId?: string; signal?: AbortSignal;
    resolveAuthorizationHeaders: (request: Readonly<{ method: 'POST'; path: string; body: Readonly<Record<string, never>> }>) => Readonly<Record<string, string>> | null;
}>): Promise<void> {
    const path = `${pendingMessageHttpPath(params)}/restore`;
    const body = {};
    const authorization = params.resolveAuthorizationHeaders({ method: 'POST', path, body });
    if (!authorization) throw Object.assign(new Error('admission_unavailable'), { code: 'admission_unavailable' });
    const response = await axios.post<unknown>(`${resolveServerHttpBaseUrl()}${path}`, body, {
        headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...authorization },
        ...(params.signal ? { signal: params.signal } : {}),
    });
    if (!response.data || typeof response.data !== 'object' || Reflect.get(response.data, 'ok') !== true) {
        throw new Error('Invalid Pending restore acknowledgement');
    }
}

/** Semantic withdrawal reuses ordinary pending deletion, including its delivery fence. */
export async function withdrawPendingQueueV2Message(params: Readonly<{
    token: string; sessionId: string; localId: string; targetExecutionRunId?: string; signal?: AbortSignal;
    reason?: SessionPendingWithdrawReasonV1;
    resolveAuthorizationHeaders: (request: Readonly<{ method: string; path: string; body: Readonly<{ reason?: SessionPendingWithdrawReasonV1 }> }>) => Readonly<Record<string, string>> | null;
}>) {
    const requestPath = `${pendingMessageHttpPath(params)}/withdraw`;
    const body = params.reason ? { reason: params.reason } : {};
    const authorization = params.resolveAuthorizationHeaders({ method: 'POST', path: requestPath, body });
    if (!authorization) throw Object.assign(new Error('admission_unavailable'), { code: 'admission_unavailable' });
    const response = await axios.post<unknown>(`${resolveServerHttpBaseUrl()}${requestPath}`, body, {
        headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...authorization },
        ...(params.signal ? { signal: params.signal } : {}),
    });
    const outcome = response.data && typeof response.data === 'object' ? Reflect.get(response.data, 'outcome') : undefined;
    const parsed = PendingMessageWithdrawOutcomeV1Schema.safeParse(outcome);
    return { outcome: parsed.success ? parsed.data : 'delivery_unknown' as const };
}
export type PendingClaimForegroundState = 'ready' | 'active_steerable' | 'active_unsteerable';
export type { PendingProviderAction } from '@happier-dev/protocol';

export type PendingMaterializationProviderDeliveryState = Readonly<{
    mode: 'provider';
    unresolved: boolean;
}>;

export type PendingMaterializationDeliveryState = PendingMaterializationProviderDeliveryState;

export type PendingQueueMaterializedMessage = {
    id: string | null;
    seq: number | null;
    localId: string | null;
    messageRole: SessionMessageRole | null;
    content: SessionMessageContent | null;
    createdAt: number | null;
    updatedAt: number | null;
    requestedAction: ReturnType<typeof normalizePendingRequestedActionV1>;
    providerAction: PendingProviderAction | null;
    inputAdmissionReceipt: SessionInputAdmissionReceiptV1 | null;
    /** Home's own fact: this message was refused, and a person sent it again. */
    sentAgainAfterRefusal?: true;
    deliveryState?: PendingMaterializationDeliveryState | null;
    deliveryStateMalformed?: boolean;
};

export type PendingQueueMaterializeNextResult = {
    didMaterialize: boolean;
    localId: string | null;
    didWrite: boolean;
    pendingQueueState: KnownPendingQueueState | null;
    message: PendingQueueMaterializedMessage | null;
    deliveryState?: PendingMaterializationDeliveryState | null;
    deferredReason?: 'waiting_for_foreground_turn' | 'waiting_for_runtime_activity' | 'runtime_activity_unknown' | 'waiting_for_predecessor' | 'waiting_for_quota_reset' | 'steering_unavailable';
    /** Delivery statuses of the claim's `custodyLocalIds` (queued or visible discarded rows; absent = no row). */
    custodyDeliveryStatuses?: readonly PendingCustodyDeliveryStatus[];
};

export type PendingCustodyDeliveryStatus = Readonly<{ localId: string; deliveryStatus: PendingDeliveryStatusV1 }>;

export type PendingQueueMaterializationTransportClassification =
    | 'server_rejected'
    | 'server_retryable'
    | 'socket_disconnected'
    | 'ack_timeout'
    | 'malformed_ack'
    | 'transport_failure';

export type PendingQueueMaterializationTransportDiagnosticCode =
    | 'pending_queue_materialization_server_rejected'
    | 'pending_queue_materialization_server_retryable'
    | 'pending_queue_materialization_socket_disconnected'
    | 'pending_queue_materialization_ack_timeout'
    | 'pending_queue_materialization_ack_malformed'
    | 'pending_queue_materialization_transport_failure';

export type PendingQueueMaterializationTransportDiagnostic = Readonly<{
    classification: PendingQueueMaterializationTransportClassification;
    diagnosticCode: PendingQueueMaterializationTransportDiagnosticCode;
    serverError?: string;
    retryAfterMs?: number;
}>;

const PENDING_QUEUE_MATERIALIZATION_TRANSPORT_DIAGNOSTIC_CODES = {
    server_rejected: 'pending_queue_materialization_server_rejected',
    server_retryable: 'pending_queue_materialization_server_retryable',
    socket_disconnected: 'pending_queue_materialization_socket_disconnected',
    ack_timeout: 'pending_queue_materialization_ack_timeout',
    malformed_ack: 'pending_queue_materialization_ack_malformed',
    transport_failure: 'pending_queue_materialization_transport_failure',
} as const satisfies Record<
    PendingQueueMaterializationTransportClassification,
    PendingQueueMaterializationTransportDiagnosticCode
>;

function readErrorCode(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
}

function rethrowPendingSessionAccessContinuation(error: unknown): never {
    const response = error && typeof error === 'object'
        ? (error as { response?: unknown }).response
        : null;
    const responseRecord = response && typeof response === 'object' && !Array.isArray(response)
        ? response as { status?: unknown; data?: unknown }
        : null;
    const data = responseRecord?.data && typeof responseRecord.data === 'object' && !Array.isArray(responseRecord.data)
        ? responseRecord.data as { error?: unknown }
        : null;
    const parsed = SessionAccessErrorCodeV1Schema.safeParse(data?.error);
    if (parsed.success && (
        parsed.data === 'session_access_authentication_required'
        || parsed.data === 'session_access_authentication_unavailable'
    )) {
        const status = typeof responseRecord?.status === 'number' ? responseRecord.status : undefined;
        throw Object.assign(
            new Error(
                parsed.data === 'session_access_authentication_required'
                    ? 'Team authentication required'
                    : 'Team authentication is unavailable',
                { cause: error },
            ),
            {
                code: parsed.data,
                ...(status === undefined ? {} : { status }),
                retryable: parsed.data === 'session_access_authentication_unavailable',
            },
        );
    }
    throw error;
}

function classifyPendingQueueMaterializationTransportError(
    error: unknown,
): PendingQueueMaterializationTransportClassification {
    const code = readErrorCode(error);
    if (code === 'socket_ack_timeout') return 'ack_timeout';
    if (code === 'socket_not_connected') return 'socket_disconnected';
    return 'transport_failure';
}

function addPendingQueueMaterializationTransportDiagnostic(
    error: unknown,
    classification: PendingQueueMaterializationTransportClassification = classifyPendingQueueMaterializationTransportError(error),
    serverError?: string,
    retryAfterMs?: number,
): Error & PendingQueueMaterializationTransportDiagnostic {
    const target = error instanceof Error
        ? error
        : new Error('Connected pending queue materialization transport failed', { cause: error });
    Object.defineProperties(target, {
        classification: { value: classification, enumerable: true, configurable: true },
        diagnosticCode: {
            value: PENDING_QUEUE_MATERIALIZATION_TRANSPORT_DIAGNOSTIC_CODES[classification],
            enumerable: true,
            configurable: true,
        },
        ...(serverError === undefined
            ? {}
            : { serverError: { value: serverError, enumerable: true, configurable: true } }),
        ...(retryAfterMs === undefined
            ? {}
            : { retryAfterMs: { value: retryAfterMs, enumerable: true, configurable: true } }),
    });
    return target as Error & PendingQueueMaterializationTransportDiagnostic;
}

export function readPendingQueueMaterializationTransportDiagnostic(
    error: unknown,
): PendingQueueMaterializationTransportDiagnostic | null {
    if (!error || typeof error !== 'object') return null;
    const record = error as Record<string, unknown>;
    const classification = record.classification;
    if (
        (classification !== 'server_rejected'
            && classification !== 'server_retryable'
            && classification !== 'socket_disconnected'
            && classification !== 'ack_timeout'
            && classification !== 'malformed_ack'
            && classification !== 'transport_failure')
    ) return null;
    const diagnosticCode = PENDING_QUEUE_MATERIALIZATION_TRANSPORT_DIAGNOSTIC_CODES[classification];
    if (record.diagnosticCode !== diagnosticCode) return null;
    const serverError = readSafePendingMaterializeServerError(record.serverError) ?? undefined;
    const retryAfterMs = typeof record.retryAfterMs === 'number'
        && Number.isSafeInteger(record.retryAfterMs)
        && record.retryAfterMs >= 0
        ? record.retryAfterMs
        : undefined;
    return {
        classification,
        diagnosticCode,
        ...(serverError ? { serverError } : {}),
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    };
}

export type ReleasedServerPendingQueueMaterializeResult =
    | Readonly<{
        type: 'materialized';
        didWrite: boolean;
        message: Readonly<{ id: string; seq: number; localId: string }>;
    }>
    | Readonly<{ type: 'no_pending' }>
    | Readonly<{ type: 'error'; error: string }>;

export type PendingQueueWriteBody = Readonly<(
    | { localId: string; ciphertext: string; messageRole?: SessionMessageRole; requestedAction: ReturnType<typeof normalizePendingRequestedActionV1> }
    | { localId: string; content: { t: 'plain'; v: unknown }; messageRole?: SessionMessageRole; requestedAction: ReturnType<typeof normalizePendingRequestedActionV1> }
) & Readonly<{
    usageTimingV1?: UsageTimingBoundsV1 | null;
    targetMachineId?: string;
    /** The person asks for a stopped Session to start for this input. */
    resumeWhenAvailable?: true;
    /** After an interruption: the queued message goes first. `queued_user_input_only` starts that one and stores nothing itself. */
    deliveryMode?: 'continuation_if_no_queued_user_input' | 'queued_user_input_only';
    /** Host-derived only. Account/plugin authors never receive this value. */
    requestEqualityEvidenceV1?: SessionInputRequestEqualityEvidenceV1;
    followSources?: SessionPendingEnqueueByMachineRequestV1['followSources'];
    followRelations?: SessionPendingEnqueueByMachineRequestV1['followRelations'];
    followDeliveryV1?: SessionPendingEnqueueByMachineRequestV1['followDeliveryV1'];
    nextTurnNote?: SessionPendingEnqueueByMachineRequestV1['nextTurnNote'];
}>>;

type PendingQueueSocketMaterializeResult = (
    | { ok: true; didMaterialize: true; localId: string | null; didWrite: boolean; pendingQueueState: KnownPendingQueueState | null; message: PendingQueueMaterializedMessage | null }
    | { ok: true; didMaterialize: false; pendingQueueState: KnownPendingQueueState | null; deliveryState: PendingMaterializationDeliveryState | null; localId: string | null; deferredReason?: PendingQueueMaterializeNextResult['deferredReason'] }
) & { custodyDeliveryStatuses?: readonly PendingCustodyDeliveryStatus[] };

type PendingQueueHttpMaterializeResult =
    | { ok: true; didMaterialize: true; localId: string | null; didWrite: boolean; pendingQueueState: KnownPendingQueueState | null; message: PendingQueueMaterializedMessage | null }
    | { ok: true; didMaterialize: false; pendingQueueState: KnownPendingQueueState | null; deliveryState: PendingMaterializationDeliveryState | null; localId: string | null; deferredReason?: PendingQueueMaterializeNextResult['deferredReason'] };

type AckSocket = Parameters<typeof emitSocketWithAck>[0]['socket'];

type PendingMaterializePayload = Readonly<{
    sid: string;
    pendingVersion?: number;
    deliveryState?: 'provider';
    deliveryTiming?: PendingMaterializationDeliveryTiming;
    foregroundState?: PendingClaimForegroundState;
    expectedRuntimeActivityRevision?: number;
    retainedContext?: RetainedPendingContextV1;
}> & PendingClaimCustody;

export type PendingQueueDeliveryBlockedReason = PendingDeliveryBlockedReason;

export type AcceptedPendingQueueV2DeliveryRetryDirective = Readonly<{
    retryAfterMs: number;
    correlationId?: string;
}>;

export class PendingQueueAcceptedSettlementError extends Error {
    readonly code = 'pending_queue_accepted_settlement_failed' as const;

    constructor(
        readonly settlementError: string,
        readonly retryAfterMs?: number,
        readonly correlationId?: string,
    ) {
        super(`Pending delivery accepted settlement failed: ${settlementError}`);
        this.name = 'PendingQueueAcceptedSettlementError';
    }
}

export function readAcceptedPendingQueueV2DeliveryRetryDirective(
    error: unknown,
): AcceptedPendingQueueV2DeliveryRetryDirective | null {
    if (
        error instanceof PendingQueueAcceptedSettlementError
        && error.settlementError === 'transaction-unavailable'
        && typeof error.retryAfterMs === 'number'
        && Number.isSafeInteger(error.retryAfterMs)
        && error.retryAfterMs >= 0
    ) {
        return {
            retryAfterMs: error.retryAfterMs,
            ...(error.correlationId ? { correlationId: error.correlationId } : {}),
        };
    }
    return null;
}

export function isAcceptedPendingQueueV2DeliveryAckResponseLoss(error: unknown): boolean {
    return Boolean(
        error
        && typeof error === 'object'
        && 'code' in error
        && (error as { code?: unknown }).code === 'socket_ack_timeout'
        && 'retryable' in error
        && (error as { retryable?: unknown }).retryable === true,
    );
}

function readResolvedLocalIds(value: unknown): string[] {
    if (!value || typeof value !== 'object') return [];
    const rawLocalIds = (value as Record<string, unknown>).resolvedLocalIds;
    if (!Array.isArray(rawLocalIds)) return [];
    const resolvedLocalIds: string[] = [];
    for (const rawLocalId of rawLocalIds) {
        const localId = readPendingLocalId(rawLocalId);
        if (!localId || resolvedLocalIds.includes(localId)) continue;
        resolvedLocalIds.push(localId);
    }
    return resolvedLocalIds;
}

function readPendingDeliveryStatusFromRecord(record: Record<string, unknown>) {
    return parsePendingDeliveryStatusV1(record.deliveryStatus)
        ?? normalizePendingDeliveryStatusV1({
            status: record.status,
            deliveryState: record.deliveryState,
            deliveryBlockedReason: record.deliveryBlockedReason,
            discardedReason: record.discardedReason,
        });
}

function readPendingMaterializePayload(payload: unknown): PendingMaterializePayload {
    if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid pending queue materialize payload');
    }
    const record = payload as Record<string, unknown>;
    if (record.retainedContext !== undefined) return RetainedContextPendingMaterializeRequestV5Schema.parse(record);
    // Incumbent revisions 2–4 sent no retained-context authority. Keep their
    // established field projection; unfamiliar fields confer no proof meaning.
    if (typeof record.sid !== 'string') {
        throw new Error('Invalid pending queue materialize session id');
    }
    const pendingVersion = record.pendingVersion;
    const custody = PendingClaimCustodySchema.safeParse(record);
    return {
        sid: record.sid,
        ...(typeof pendingVersion === 'number' && Number.isSafeInteger(pendingVersion) && pendingVersion >= 0
            ? { pendingVersion }
            : {}),
        ...(record.deliveryState === 'provider' ? { deliveryState: 'provider' } : {}),
        ...(record.deliveryTiming === 'after_runtime_idle' || record.deliveryTiming === 'after_foreground_ready'
            ? { deliveryTiming: record.deliveryTiming }
            : {}),
        ...(record.foregroundState === 'ready' || record.foregroundState === 'active_steerable' || record.foregroundState === 'active_unsteerable'
            ? { foregroundState: record.foregroundState }
            : {}),
        ...(custody.success ? custody.data : {}),
    };
}

/** The claim reply's statuses for the host's held localIds; malformed entries carry no status. */
function readPendingCustodyDeliveryStatuses(value: unknown): readonly PendingCustodyDeliveryStatus[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const statuses: PendingCustodyDeliveryStatus[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const record = entry as Record<string, unknown>;
        const localId = readPendingLocalId(record.localId);
        const deliveryStatus = parsePendingDeliveryStatusV1(record.deliveryStatus);
        if (localId && deliveryStatus) statuses.push({ localId, deliveryStatus });
    }
    return statuses;
}

function createPendingMaterializeAckSocket(socket: Socket<ServerToClientEvents, ClientToServerEvents>): AckSocket {
    const build = (target: Socket<ServerToClientEvents, ClientToServerEvents>): AckSocket => ({
        get connected() { return target.connected; },
        emitWithAck: async (event, payload) => {
            if (event !== 'pending-materialize-next') {
                throw new Error(`Unexpected pending queue socket ACK event: ${event}`);
            }
            return await target.emitWithAck('pending-materialize-next', readPendingMaterializePayload(payload));
        },
        timeout: (ms) => build(target.timeout(ms)),
    });
    return build(socket);
}

function createAcceptedPendingSettlementAckSocket(
    socket: Socket<ServerToClientEvents, ClientToServerEvents>,
): AckSocket {
    const build = (target: Socket<ServerToClientEvents, ClientToServerEvents>): AckSocket => ({
        get connected() { return target.connected; },
        emitWithAck: async (event, payload) => {
            if (event !== ACCEPTED_PENDING_SETTLEMENT_EVENT_V1) {
                throw new Error(`Unexpected accepted pending settlement socket ACK event: ${event}`);
            }
            return await target.emitWithAck(
                ACCEPTED_PENDING_SETTLEMENT_EVENT_V1,
                AcceptedPendingSettlementRequestV1Schema.parse(payload),
            );
        },
        timeout: (ms) => build(target.timeout(ms)),
    });
    return build(socket);
}

function createPendingAdmissionSettlementAckSocket(
    socket: Socket<ServerToClientEvents, ClientToServerEvents>,
): AckSocket {
    const build = (target: Socket<ServerToClientEvents, ClientToServerEvents>): AckSocket => ({
        get connected() { return target.connected; },
        emitWithAck: async (event, payload) => {
            if (event !== SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1) {
                throw new Error(`Unexpected Session input settlement socket ACK event: ${event}`);
            }
            return await target.emitWithAck(
                SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1,
                SessionPendingAdmissionSettlementRequestV1Schema.parse(payload),
            );
        },
        timeout: (ms) => build(target.timeout(ms)),
    });
    return build(socket);
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
    const actual = Object.keys(record);
    return actual.length === keys.length && keys.every((key) => Object.hasOwn(record, key));
}

function readSafePendingMaterializeServerError(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const error = value.trim();
    return /^[A-Za-z0-9_.:-]{1,160}$/u.test(error) ? error : null;
}

const RELEASED_SERVER_MATERIALIZE_ERRORS = new Set([
    'invalid-params',
    'session-not-found',
    'forbidden',
    'internal',
]);

function parseReleasedServerPendingQueueMaterializeAck(rawAck: unknown): ReleasedServerPendingQueueMaterializeResult {
    if (!rawAck || typeof rawAck !== 'object' || Array.isArray(rawAck)) {
        return { type: 'error', error: 'malformed_ack' };
    }
    const ack = rawAck as Record<string, unknown>;
    if (
        hasExactKeys(ack, ['ok', 'didMaterialize'])
        && ack.ok === true
        && ack.didMaterialize === false
    ) {
        return { type: 'no_pending' };
    }
    if (
        hasExactKeys(ack, ['ok', 'error'])
        && ack.ok === false
        && typeof ack.error === 'string'
        && RELEASED_SERVER_MATERIALIZE_ERRORS.has(ack.error)
    ) {
        return { type: 'error', error: ack.error };
    }
    if (
        !hasExactKeys(ack, ['ok', 'didMaterialize', 'didWrite', 'message'])
        || ack.ok !== true
        || ack.didMaterialize !== true
        || typeof ack.didWrite !== 'boolean'
        || !ack.message
        || typeof ack.message !== 'object'
        || Array.isArray(ack.message)
    ) {
        return { type: 'error', error: 'malformed_ack' };
    }
    const message = ack.message as Record<string, unknown>;
    if (
        !hasExactKeys(message, ['id', 'seq', 'localId'])
        || readNonBlankOpaqueIdentifier(message.id) === null
        || readPendingLocalId(message.localId) === null
        || typeof message.seq !== 'number'
        || !Number.isSafeInteger(message.seq)
        || message.seq < 0
    ) {
        return { type: 'error', error: 'malformed_ack' };
    }
    return {
        type: 'materialized',
        didWrite: ack.didWrite,
        message: { id: message.id as string, seq: message.seq, localId: message.localId as string },
    };
}

export async function materializeNextPendingQueueV2MessageViaReleasedServerSocket(params: Readonly<{
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    sessionId: string;
    signal?: AbortSignal;
}>): Promise<ReleasedServerPendingQueueMaterializeResult> {
    const rawAck = await emitSocketWithAck<unknown>({
        socket: params.socket as AckSocket,
        event: 'pending-materialize-next',
        timeoutMs: null,
        signal: params.signal,
        payload: { sid: params.sessionId },
    });
    return parseReleasedServerPendingQueueMaterializeAck(rawAck);
}

function parseMaterializedMessageTimestamp(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        return value;
    }
    if (typeof value === 'string' && value.length > 0) {
        const parsed = Date.parse(value);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    }
    return null;
}

function parseDeliveryState(value: unknown): {
    deliveryState: PendingMaterializationDeliveryState | null;
    malformed: boolean;
} {
    if (value === null || value === undefined) {
        return { deliveryState: null, malformed: false };
    }
    if (!value || typeof value !== 'object') {
        return { deliveryState: null, malformed: true };
    }
    const record = value as Record<string, unknown>;
    if (record.mode !== 'provider' || typeof record.unresolved !== 'boolean') {
        return { deliveryState: null, malformed: true };
    }
    return {
        deliveryState: {
            mode: 'provider',
            unresolved: record.unresolved,
        },
        malformed: false,
    };
}

function parseMaterializedMessage(value: unknown): PendingQueueMaterializedMessage | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    const seq = record.seq === null
        ? null
        : typeof record.seq === 'number' && Number.isSafeInteger(record.seq) && record.seq >= 0
            ? record.seq
            : undefined;
    if (seq === undefined) return null;
    const id = typeof record.id === 'string' && record.id.length > 0 ? record.id : null;
    const localId = readPendingLocalId(record.localId);
    const parsedRole = nullable(SessionMessageRoleSchema).safeParse(record.messageRole ?? null);
    const parsedContent = SessionMessageContentSchema.safeParse(record.content);
    const parsedInputAdmissionReceipt = SessionInputAdmissionReceiptV1Schema.safeParse(
        record.inputAdmissionReceipt,
    );
    const deliveryState = parseDeliveryState(record.deliveryState);
    const parsedProviderAction = PendingProviderActionSchema.safeParse(record.providerAction);
    return {
        id,
        seq,
        localId,
        messageRole: parsedRole.success ? parsedRole.data : null,
        content: parsedContent.success ? parsedContent.data : null,
        createdAt: parseMaterializedMessageTimestamp(record.createdAt),
        updatedAt: parseMaterializedMessageTimestamp(record.updatedAt),
        requestedAction: normalizePendingRequestedActionV1(record.requestedAction),
        providerAction: parsedProviderAction.success ? parsedProviderAction.data : null,
        inputAdmissionReceipt: parsedInputAdmissionReceipt.success
            ? parsedInputAdmissionReceipt.data
            : null,
        ...(record.sentAgainAfterRefusal === true ? { sentAgainAfterRefusal: true as const } : {}),
        deliveryState: deliveryState.deliveryState,
        ...(deliveryState.malformed ? { deliveryStateMalformed: true } : {}),
    };
}

function readMaterializedMessageFromAck(value: unknown): PendingQueueMaterializedMessage | null {
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    const parsedMessage = parseMaterializedMessage(record.message);
    const topLevelDeliveryState = parseDeliveryState(record.deliveryState);
    if (parsedMessage) {
        return {
            ...parsedMessage,
            deliveryState: parsedMessage.deliveryState ?? topLevelDeliveryState.deliveryState,
            ...(parsedMessage.deliveryStateMalformed || topLevelDeliveryState.malformed
                ? { deliveryStateMalformed: true }
                : {}),
        };
    }
    return parseMaterializedMessage(record);
}

function readMaterializedLocalIdFromAck(value: unknown, message: PendingQueueMaterializedMessage | null): string | null {
    if (message?.localId) return message.localId;
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    const localId = readPendingLocalId(record.localId);
    if (localId !== null) return localId;
    const nested = record.message;
    if (!nested || typeof nested !== 'object') return null;
    const nestedLocalId = (nested as Record<string, unknown>).localId;
    return readPendingLocalId(nestedLocalId);
}

function readPendingMaterializeDeferredReason(value: unknown): PendingQueueMaterializeNextResult['deferredReason'] {
    return value === 'waiting_for_foreground_turn'
        || value === 'waiting_for_runtime_activity'
        || value === 'runtime_activity_unknown'
        || value === 'waiting_for_predecessor'
        || value === 'waiting_for_quota_reset'
        || value === 'steering_unavailable'
        ? value
        : undefined;
}

export class PendingProviderDeliveryMaterializationContractError extends Error {
    readonly localId: string | null;

    constructor(localId: string | null) {
        super('Invalid pending provider delivery materialize response');
        this.name = 'PendingProviderDeliveryMaterializationContractError';
        this.localId = localId;
    }
}

function readProviderClaimLocalId(message: PendingQueueMaterializedMessage | null, fallbackLocalId: string | null): string | null {
    return readPendingLocalId(message?.localId) ?? readPendingLocalId(fallbackLocalId);
}

function assertProviderDeliveryClaimMaterialization(params: {
    didWrite: boolean;
    message: PendingQueueMaterializedMessage | null;
    localId: string | null;
}): void {
    const message = params.message;
    const localId = readProviderClaimLocalId(message, params.localId);
    if (
        params.didWrite === true
        && message
        && typeof message.id === 'string'
        && message.id.length > 0
        && typeof message.seq === 'number'
        && Number.isSafeInteger(message.seq)
        && message.seq >= 0
        && localId !== null
        && message.deliveryStateMalformed !== true
        && message.deliveryState?.mode === 'provider'
        && message.deliveryState.unresolved === true
        && message.providerAction !== null
    ) {
        return;
    }
    if (
        params.didWrite === false
        && message
        && typeof message.id === 'string'
        && message.id.length > 0
        && typeof message.seq === 'number'
        && Number.isSafeInteger(message.seq)
        && message.seq >= 0
        && localId !== null
        && message.deliveryStateMalformed !== true
        && message.deliveryState?.mode === 'provider'
        && message.deliveryState.unresolved === true
        && message.providerAction !== null
    ) {
        return;
    }
    if (
        params.didWrite === false
        && message
        && message.seq === null
        && localId !== null
        && message.deliveryStateMalformed === true
        && message.providerAction !== null
    ) {
        return;
    }
    if (
        params.didWrite === false
        && message
        && message.seq === null
        && localId !== null
        && message.deliveryStateMalformed !== true
        && message.providerAction !== null
        && (
            !message.deliveryState
            || message.deliveryState.mode === 'provider'
        )
    ) {
        return;
    }
    throw new PendingProviderDeliveryMaterializationContractError(localId);
}

type InFlightPendingReadEntry = {
    promise: Promise<unknown>;
    controller: AbortController;
    waiters: number;
};

const inFlightPendingQueueReads = new Map<string, InFlightPendingReadEntry>();

function awaitPendingReadWithSignal(entry: InFlightPendingReadEntry, signal?: AbortSignal): Promise<unknown> {
    if (!signal) {
        entry.waiters += 1;
        return entry.promise.finally(() => {
            entry.waiters = Math.max(0, entry.waiters - 1);
        });
    }
    if (signal.aborted) {
        return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    entry.waiters += 1;
    return new Promise<unknown>((resolve, reject) => {
        let settled = false;
        const finish = () => {
            if (settled) return false;
            settled = true;
            signal.removeEventListener('abort', onAbort);
            entry.waiters = Math.max(0, entry.waiters - 1);
            return true;
        };
        const onAbort = () => {
            if (!finish()) return;
            if (entry.waiters === 0) entry.controller.abort(signal.reason);
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        entry.promise.then(
            value => { if (finish()) resolve(value); },
            error => { if (finish()) reject(error); },
        );
    });
}

/** Joins strictly concurrent identical GET /v2/sessions/:id/pending reads without caching across sequential calls. */
function fetchPendingQueueSnapshotCoalesced(params: Readonly<{
    serverUrl: string;
    token: string;
    sessionId: string;
    signal?: AbortSignal;
    /** Join discarded-inclusive custody reads only when both ask about the same observation. */
    custodyPendingVersion?: number;
    projection?: 'localIds';
}>): Promise<unknown> {
    params.signal?.throwIfAborted();
    const projection = params.projection ?? '';
    const key = `${params.serverUrl}\0${params.token}\0${params.sessionId}\0${params.custodyPendingVersion ?? ''}\0${projection}`;
    let entry = inFlightPendingQueueReads.get(key);
    if (!entry) {
        const controller = new AbortController();
        const searchParams = new URLSearchParams();
        if (params.custodyPendingVersion !== undefined) searchParams.set('includeDiscarded', 'true');
        if (params.projection === 'localIds') searchParams.set('projection', 'localIds');
        const query = searchParams.toString();
        const url = `${params.serverUrl}/v2/sessions/${encodeURIComponent(params.sessionId)}/pending${query ? `?${query}` : ''}`;
        const promise = axios.get<unknown>(url, {
            headers: {
                ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                Authorization: `Bearer ${params.token}`,
            },
            timeout: 10_000,
            signal: controller.signal,
        }).then(response => response?.data).finally(() => {
            if (inFlightPendingQueueReads.get(key) === entry) {
                inFlightPendingQueueReads.delete(key);
            }
        });
        entry = { promise, controller, waiters: 0 };
        inFlightPendingQueueReads.set(key, entry);
    }
    return awaitPendingReadWithSignal(entry, params.signal);
}

function readPendingHttpErrorStatusAndCode(error: unknown): Readonly<{ status?: unknown; code?: unknown }> {
    if (!error || typeof error !== 'object') return {};
    const response = (error as { response?: { status?: unknown; data?: { error?: unknown } } }).response;
    return {
        status: response?.status,
        code: response?.data?.error,
    };
}

export async function listPendingQueueV2LocalIdsFromServer(params: {
    token: string;
    sessionId: string;
}): Promise<string[]> {
    try {
        const serverUrl = resolveServerHttpBaseUrl();
        let data: { pending?: unknown } | null | undefined;
        try {
            data = await fetchPendingQueueSnapshotCoalesced({
                serverUrl,
                token: params.token,
                sessionId: params.sessionId,
                projection: 'localIds',
            }) as { pending?: unknown } | null | undefined;
        } catch (error) {
            const { status, code } = readPendingHttpErrorStatusAndCode(error);
            if (
                status !== 400
                || code === 'session_access_authentication_required'
                || code === 'session_access_authentication_unavailable'
            ) {
                throw error;
            }
            data = await fetchPendingQueueSnapshotCoalesced({
                serverUrl,
                token: params.token,
                sessionId: params.sessionId,
            }) as { pending?: unknown } | null | undefined;
        }
        const pending = Array.isArray(data?.pending) ? data.pending : [];
        return pending
            .map((row: unknown) => {
                if (!row || typeof row !== 'object') return null;
                const localId = (row as Record<string, unknown>).localId;
                return typeof localId === 'string' ? localId : null;
            })
            .filter((value: string | null): value is string => typeof value === 'string' && value.length > 0);
    } catch (error) {
        const { code: responseError } = readPendingHttpErrorStatusAndCode(error);
        if (responseError === 'session_access_authentication_required'
            || responseError === 'session_access_authentication_unavailable') {
            rethrowPendingSessionAccessContinuation(error);
        }
        if (isAuthenticationError(error)) {
            throw error;
        }
        throw error;
    }
}

/** Reads the incumbent durable queue; claimed, withdrawn and ordinary inputs are not reset demand. */
export async function listPendingQueueV2ResetStartDemands(params: Readonly<{
    token: string; sessionId: string; signal?: AbortSignal;
}>): Promise<readonly Readonly<{ localId: string; reset: PendingResetStartBindingV1 }>[]> {
    const data = await fetchPendingQueueSnapshotCoalesced({
        serverUrl: resolveServerHttpBaseUrl(),
        token: params.token,
        sessionId: params.sessionId,
        signal: params.signal,
    });
    if (!data || typeof data !== 'object' || !Array.isArray(Reflect.get(data, 'pending'))) {
        throw new Error('Invalid Pending snapshot');
    }
    return (Reflect.get(data, 'pending') as unknown[]).flatMap(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
        if (Reflect.get(row, 'status') !== 'queued' || Reflect.get(row, 'deliveryState') != null
            || Reflect.get(row, 'recipient') != null) return [];
        const localId = readPendingLocalId(Reflect.get(row, 'localId'));
        const action = PendingRequestedActionV1Schema.safeParse(Reflect.get(row, 'requestedAction'));
        return localId && action.success && action.data.kind === 'reset_start' ? [{ localId, reset: action.data.reset }] : [];
    });
}

/**
 * `claimed`: the exact user row is already in a consumer's custody (delivering or handed off), so
 * no runtime start is needed for it. Only a row no consumer can take (`ineligible`) settles failure.
 */
export type PendingQueueV2ActivationEligibility = 'eligible' | 'claimed' | 'missing' | 'ineligible';

type PendingActivationCandidate =
    | Readonly<{ status: 'eligible'; authorAccountId: string | null; content: SessionMessageContent | null;
        requestedAction: PendingRequestedActionV1; /** The Session's owner asked for this start, whoever wrote the message. */ startAskedByOwner: boolean;
        personMessageAt?: number;
        /** An Embed's visitor, or a token with its own models or permission modes, wrote it through the owner's Account. */ sentWithLimitedAccess: boolean }>
    | Readonly<{ status: Exclude<PendingQueueV2ActivationEligibility, 'eligible'> }>;

function readPendingPersonMessageAt(record: Record<string, unknown>): number | undefined {
    const { personMessageAt } = record;
    return typeof personMessageAt === 'number' && Number.isSafeInteger(personMessageAt)
        && personMessageAt >= 0 ? personMessageAt : undefined;
}

export async function readPendingQueueV2ActivationCandidateFromServer(params: {
    token: string;
    sessionId: string;
    requestId: string;
}): Promise<PendingActivationCandidate> {
    const serverUrl = resolveServerHttpBaseUrl();
    const data = await fetchPendingQueueSnapshotCoalesced({
        serverUrl,
        token: params.token,
        sessionId: params.sessionId,
    }) as { pending?: unknown } | null | undefined;
    const pending = Array.isArray(data?.pending) ? data.pending : [];
    for (const row of pending) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        if (readPendingLocalId(record.localId) !== params.requestId) continue;
        const messageRole = SessionMessageRoleSchema.safeParse(record.messageRole);
        const requestedAction = normalizePendingRequestedActionV1(record.requestedAction);
        const deliveryStatus = readPendingDeliveryStatusFromRecord(record);
        if (!messageRole.success || messageRole.data !== 'user') return { status: 'ineligible' };
        if (deliveryStatus.status === 'queued') {
            return { status: 'eligible', authorAccountId: readNonBlankOpaqueIdentifier(record.authorAccountId), requestedAction,
                startAskedByOwner: record.startAskedByOwner === true, sentWithLimitedAccess: record.sentWithLimitedAccess === true,
                personMessageAt: readPendingPersonMessageAt(record),
                content: SessionMessageContentSchema.safeParse(record.content).data ?? null };
        }
        return { status: deliveryStatus.status === 'delivering' || deliveryStatus.status === 'external_handoff'
            ? 'claimed' : 'ineligible' };
    }
    return { status: 'missing' };
}

export async function readPendingQueueV2ActivationEligibilityFromServer(
    params: Parameters<typeof readPendingQueueV2ActivationCandidateFromServer>[0],
): Promise<PendingQueueV2ActivationEligibility> {
    return (await readPendingQueueV2ActivationCandidateFromServer(params)).status;
}

/** Reads the exact stored message already held by one pending local identity. */
export async function readPendingQueueV2MessageByLocalIdFromServer(params: {
    token: string;
    sessionId: string;
    localId: string;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<Readonly<{ content: SessionMessageContent; personMessageAt?: number }> | null> {
    const localId = readPendingLocalId(params.localId);
    if (localId === null) throw new Error('Invalid pending local id');
    const serverUrl = resolveServerHttpBaseUrl();
    const path = `/v2/sessions/${encodeURIComponent(params.sessionId)}/pending`;
    const authorizationHeaders = params.resolveAuthorizationHeaders?.({ method: 'GET', path })
        ?? (params.resolveAuthorizationHeaders ? null : { Authorization: `Bearer ${params.token}` });
    if (!authorizationHeaders) throw createExternalActionHeaderRefusalError();
    const response = await axios.get(
        `${serverUrl}${path}`,
        {
            headers: {
                ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                ...authorizationHeaders,
            },
            timeout: 10_000,
            ...(params.signal ? { signal: params.signal } : {}),
        },
    );
    const data = response?.data;
    if (!data || typeof data !== 'object' || !Array.isArray((data as { pending?: unknown }).pending)) {
        throw new Error('Malformed pending queue response');
    }
    let found: Readonly<{ content: SessionMessageContent; personMessageAt?: number }> | null = null;
    for (const row of (data as { pending: unknown[] }).pending) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
        const record = row as Record<string, unknown>;
        if (readPendingLocalId(record.localId) !== localId) continue;
        if (found !== null) throw new Error('Duplicate pending local id');
        const content = SessionMessageContentSchema.safeParse(record.content);
        if (!content.success) throw new Error('Malformed pending message content');
        found = { content: content.data, personMessageAt: readPendingPersonMessageAt(record) };
    }
    return found;
}

export async function readPendingQueueV2MessageContentByLocalIdFromServer(
    params: Parameters<typeof readPendingQueueV2MessageByLocalIdFromServer>[0],
): Promise<SessionMessageContent | null> {
    return (await readPendingQueueV2MessageByLocalIdFromServer(params))?.content ?? null;
}

export type PendingQueueV2DeliveryStatusEntry = Readonly<{
    localId: string;
    status: PendingDeliveryStatusV1['status'];
    deliveryStatus: PendingDeliveryStatusV1;
    activationHoldReason?: PendingActivationHoldReasonV1;
    /** Exact persisted intent; only a declared recovery action can resume a Run. */
    requestedAction?: PendingRequestedActionV1;
    /** When Home accepted the message, on Home's clock. */
    createdAt?: number;
    /** Home permits a copy of this uncertain message under a new identity. */
    canSendAsNew?: true;
}>;

type ResolvePendingQueueAuthorizationHeaders = (request: Readonly<{
    method: 'GET' | 'POST';
    path: string;
    body?: unknown;
}>) => Readonly<Record<string, string>> | null;

/**
 * Projects the server-owned delivery status for each current pending row. A canonical local claim
 * whose id is absent from this projection has reached a terminal outcome and must be retired.
 *
 * `includeDiscarded` keeps archived rows in the projection so a caller that must distinguish
 * "resolved by the provider" from "discarded before any effect" can read the difference instead
 * of inferring it from absence.
 */
export async function listPendingQueueV2DeliveryStatusesFromServer(params: {
    token: string;
    sessionId: string;
    includeDiscarded?: boolean;
    recipient?: Readonly<{ kind: 'execution_run'; runId: string }>;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
    /** Known Pending observation that permits a discarded-inclusive main-route read to share the same request. */
    custodyPendingVersion?: number;
    /** Receives the Pending version the listed main-route statuses are current through (when Home reports it). */
    observePendingVersion?: (pendingVersion: number) => void;
}): Promise<PendingQueueV2DeliveryStatusEntry[]> {
    const serverUrl = resolveServerHttpBaseUrl();
    const recipient = params.recipient === undefined
        ? undefined
        : ParticipantExecutionRunRecipientRoutingIdentityV1Schema.parse(params.recipient);
    const basePath = recipient
        ? `/v2/sessions/${encodeURIComponent(params.sessionId)}/execution-runs/${encodeURIComponent(recipient.runId)}/pending`
        : `/v2/sessions/${encodeURIComponent(params.sessionId)}/pending`;
    const path = params.includeDiscarded === true ? `${basePath}?includeDiscarded=true` : basePath;
    const authorizationHeaders = params.resolveAuthorizationHeaders?.({ method: 'GET', path })
        ?? (params.resolveAuthorizationHeaders ? null : { Authorization: `Bearer ${params.token}` });
    if (!authorizationHeaders) throw createExternalActionHeaderRefusalError();
    const custodyPendingVersion = params.includeDiscarded === true ? params.custodyPendingVersion : undefined;
    const canCoalesce = !recipient && !params.resolveAuthorizationHeaders
        && (params.includeDiscarded !== true || custodyPendingVersion !== undefined);
    const data = (canCoalesce
        ? await fetchPendingQueueSnapshotCoalesced({
            serverUrl,
            token: params.token,
            sessionId: params.sessionId,
            signal: params.signal,
            custodyPendingVersion,
        })
        : (await axios.get(`${serverUrl}${path}`, {
            headers: { ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(), ...authorizationHeaders },
            timeout: 10_000,
            ...(params.signal ? { signal: params.signal } : {}),
        }))?.data) as { pending?: unknown; recipient?: unknown } | null | undefined;
    if (recipient) {
        const echoedRecipient = ParticipantExecutionRunRecipientRoutingIdentityV1Schema.safeParse(data?.recipient);
        if (!echoedRecipient.success || echoedRecipient.data.runId !== recipient.runId) {
            throw new Error('Target pending status recipient mismatch');
        }
    }
    const pending = Array.isArray(data?.pending) ? data.pending : [];
    const listedVersion = (data as { pendingVersion?: unknown } | null | undefined)?.pendingVersion;
    if (!recipient && typeof listedVersion === 'number' && Number.isSafeInteger(listedVersion) && listedVersion >= 0) {
        params.observePendingVersion?.(listedVersion);
    }
    const seen = new Set<string>();
    const entries: PendingQueueV2DeliveryStatusEntry[] = [];
    for (const row of pending) {
        if (!row || typeof row !== 'object') continue;
        const record = row as Record<string, unknown>;
        const localId = readPendingLocalId(record.localId);
        if (!localId || seen.has(localId)) continue;
        seen.add(localId);
        const deliveryStatus = readPendingDeliveryStatusFromRecord(record);
        const requestedAction = PendingRequestedActionV1Schema.safeParse(record.requestedAction);
        const activationHoldReason = record.activationHoldReason === undefined
            ? undefined
            : PendingActivationHoldReasonV1Schema.safeParse(record.activationHoldReason).data;
        entries.push({ localId, status: deliveryStatus.status, deliveryStatus,
            ...(activationHoldReason ? { activationHoldReason } : {}),
            ...(requestedAction.success ? { requestedAction: requestedAction.data } : {}),
            ...(typeof record.createdAt === 'number' ? { createdAt: record.createdAt } : {}),
            ...(PendingDeliveryRecoveryV1Schema.safeParse(record.recovery).data?.canSendAsNew ? { canSendAsNew: true as const } : {}) });
    }
    return entries;
}

export async function listPendingQueueV2ProviderDeliveryLocalIdsFromServer(params: {
    token: string;
    sessionId: string;
}): Promise<string[]> {
    try {
        const serverUrl = resolveServerHttpBaseUrl();
        const data = await fetchPendingQueueSnapshotCoalesced({
            serverUrl,
            token: params.token,
            sessionId: params.sessionId,
        }) as { pending?: unknown } | null | undefined;
        const pending = Array.isArray(data?.pending) ? data.pending : [];
        const seen = new Set<string>();
        const localIds: string[] = [];
        for (const row of pending) {
            if (!row || typeof row !== 'object') continue;
            const record = row as Record<string, unknown>;
            const localId = readPendingLocalId(record.localId);
            const deliveryStatus = readPendingDeliveryStatusFromRecord(record);
            if (
                localId === null
                || seen.has(localId)
                || record.status === 'discarded'
                || deliveryStatus.status !== 'delivering'
            ) {
                continue;
            }
            seen.add(localId);
            localIds.push(localId);
        }
        return localIds;
    } catch (error) {
        if (isAuthenticationError(error)) {
            throw error;
        }
        throw error;
    }
}

export async function readPendingQueueV2DeliveryEntryByLocalIdFromServer(params: {
    token: string;
    sessionId: string;
    localId: string;
    recipient?: Readonly<{ kind: 'execution_run'; runId: string }>;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<PendingQueueV2DeliveryStatusEntry | null> {
    const entries = await listPendingQueueV2DeliveryStatusesFromServer({ ...params, includeDiscarded: true });
    return entries.find(row => row.localId === params.localId) ?? null;
}

export async function readPendingQueueV2DeliveryStatusByLocalIdFromServer(
    params: Parameters<typeof readPendingQueueV2DeliveryEntryByLocalIdFromServer>[0],
): Promise<PendingDeliveryStatusV1 | null> {
    return (await readPendingQueueV2DeliveryEntryByLocalIdFromServer(params))?.deliveryStatus ?? null;
}

async function settleAllOrThrowFirst<T>(promises: ReadonlyArray<Promise<T>>): Promise<T[]> {
    const settled = await Promise.allSettled(promises);
    const values: T[] = [];
    let firstRejection: { reason: unknown } | undefined;
    for (const result of settled) {
        if (result.status === 'rejected') {
            if (!firstRejection) firstRejection = { reason: result.reason };
        } else if (!firstRejection) {
            values.push(result.value);
        }
    }
    if (firstRejection) throw firstRejection.reason;
    return values;
}

export async function discardPendingQueueV2Messages(params: {
    token: string;
    sessionId: string;
    localIds: string[];
    reason: 'switch_to_local' | 'manual' | 'session_input_cancelled' | 'resume_failed';
    errorDetail?: PendingDeliveryFailureV1['errorDetail'];
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<number> {
    if (params.localIds.length === 0) return 0;
    const serverUrl = resolveServerHttpBaseUrl();
    const compatHeaders = buildCurrentAccountStoredContentCompatibilityHttpHeaders();
    const body = { reason: params.reason, ...(params.errorDetail ? { errorDetail: params.errorDetail } : {}) };
    const requests = params.localIds.map((localId) => {
        const path = `/v2/sessions/${params.sessionId}/pending/${encodeURIComponent(localId)}/discard`;
        const authorization = params.resolveAuthorizationHeaders?.({ method: 'POST', path, body });
        if (params.resolveAuthorizationHeaders && !authorization) {
            throw new Error('Session input settlement authorization unavailable');
        }
        return {
            url: `${serverUrl}${path}`,
            headers: { ...compatHeaders, ...(authorization ?? { Authorization: `Bearer ${params.token}` }) },
        };
    });
    await settleAllOrThrowFirst(requests.map(async ({ url, headers }) => {
        try {
            await axios.post(
                url,
                body,
                { headers, timeout: 10_000, ...(params.signal ? { signal: params.signal } : {}) },
            );
        } catch (error) {
            const responseError = error && typeof error === 'object'
                ? (error as { response?: { data?: { error?: unknown } } }).response?.data?.error
                : undefined;
            if (responseError === 'session_access_authentication_required'
                || responseError === 'session_access_authentication_unavailable') {
                rethrowPendingSessionAccessContinuation(error);
            }
            if (isAuthenticationError(error)) {
                throw error;
            }
            throw error;
        }
    }));
    return requests.length;
}

type PendingQueueEnqueueHttpResult = Readonly<{
    didWrite: boolean | null;
    terminal: boolean;
    suppressed: boolean;
    acceptedLocalId?: string;
    managedActivationLocalId?: string;
    pendingActivationLocalId?: string;
}>;

export async function enqueuePendingQueueV2MessageViaHttp(params: {
    token: string;
    sessionId: string;
    body: PendingQueueWriteBody;
    executionAuthority?: ActionRequiredAuthority;
    timeoutMs?: number;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<PendingQueueEnqueueHttpResult> {
    return postPendingQueueMessageViaHttp({
        ...params,
        path: `/v2/sessions/${encodeURIComponent(params.sessionId)}/pending`,
    });
}

export async function enqueuePendingExecutionRunMessageViaHttp(params: {
    token: string;
    sessionId: string;
    recipient: SessionPendingExecutionRunMaterializeNextRequestV2['recipient'];
    body: SessionExecutionRunPendingEnqueueRequestV1;
    executionAuthority?: ActionRequiredAuthority;
    timeoutMs?: number;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<PendingQueueEnqueueHttpResult> {
    const recipient = ParticipantExecutionRunRecipientRoutingIdentityV1Schema.parse(params.recipient);
    return postPendingQueueMessageViaHttp({
        ...params,
        path: `/v2/sessions/${encodeURIComponent(params.sessionId)}/execution-runs/${encodeURIComponent(recipient.runId)}/pending`,
        body: SessionExecutionRunPendingEnqueueRequestV1Schema.parse(params.body),
    });
}

async function postPendingQueueMessageViaHttp(params: {
    token: string;
    path: string;
    body: PendingQueueWriteBody | SessionExecutionRunPendingEnqueueRequestV1;
    executionAuthority?: ActionRequiredAuthority;
    timeoutMs?: number;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
}): Promise<PendingQueueEnqueueHttpResult> {
    const serverUrl = resolveServerHttpBaseUrl();
    // This marker only suppresses present-person attribution at the Home.
    const body = params.executionAuthority === 'present_user'
        ? params.body : { ...params.body, automatedInput: true };
    const authorizationHeaders = params.resolveAuthorizationHeaders?.({
        method: 'POST', path: params.path, body,
    }) ?? (params.resolveAuthorizationHeaders ? null : { Authorization: `Bearer ${params.token}` });
    if (!authorizationHeaders) throw createExternalActionHeaderRefusalError();
    const response = await (async () => {
        try {
            return await axios.post(
                `${serverUrl}${params.path}`,
                body,
                {
                    headers: {
                        ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                        ...authorizationHeaders,
                        'Content-Type': 'application/json',
                    },
                    // Pending custody uses its containing admission budget;
                    // this HTTP phase must not impose an earlier cutoff.
                    timeout: params.timeoutMs ?? resolveSessionMessageAdmissionTimeoutMs(),
                    ...(params.signal ? { signal: params.signal } : {}),
                },
            );
        } catch (error) {
            rethrowPendingSessionAccessContinuation(error);
        }
    })();
    const data = response?.data;
    const acceptedLocalId = data && typeof data === 'object' && 'message' in data
        && data.message && typeof data.message === 'object' && 'localId' in data.message
        ? readPendingLocalId(data.message.localId) : null;
    const managedActivationLocalId = data && typeof data === 'object' && 'managedActivationLocalId' in data
        ? readPendingLocalId(data.managedActivationLocalId) : null;
    const pendingActivation = PendingActivationAuthorizationV1Schema.safeParse(
        data && typeof data === 'object' && 'pendingActivationAuthorization' in data ? data.pendingActivationAuthorization : undefined,
    );
    const terminal = data !== null && typeof data === 'object' && 'terminal' in data && data.terminal === true;
    const suppressed = data !== null && typeof data === 'object' && 'suppressed' in data && data.suppressed === true;
    return {
        didWrite: data && typeof data === 'object' && typeof (data as { didWrite?: unknown }).didWrite === 'boolean'
            ? (data as { didWrite: boolean }).didWrite
            : null,
        terminal,
        suppressed,
        ...(acceptedLocalId ? { acceptedLocalId } : {}),
        ...(!terminal && !suppressed && managedActivationLocalId === params.body.localId ? { managedActivationLocalId } : {}),
        ...(!terminal && !suppressed && pendingActivation.success && pendingActivation.data.status === 'waiting'
            && pendingActivation.data.requestId === params.body.localId ? { pendingActivationLocalId: pendingActivation.data.requestId } : {}),
    };
}

export async function resolveAcceptedPendingQueueV2Delivery(params: {
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    sessionId: string;
    localId: string;
    acceptedDelivery?: SessionMessageAcceptedDeliveryContentV1;
    usageTimingV1?: UsageTimingBoundsV1 | null;
    acceptedTurn?: { kind: 'newTurn' | 'followUp' | 'steer'; turnId: string };
    signal?: AbortSignal;
}): Promise<{ didResolve: boolean; pendingQueueState?: KnownPendingQueueState; message?: PendingQueueMaterializedMessage | null }> {
    const localId = readPendingLocalId(params.localId);
    if (localId === null) throw new Error('Invalid pending delivery accepted local id');
    const raw = await emitSocketWithAck<Record<string, unknown>>({
        socket: createAcceptedPendingSettlementAckSocket(params.socket),
        event: ACCEPTED_PENDING_SETTLEMENT_EVENT_V1,
        // Publisher/receive admission queues have no fixed deadline. The server
        // transaction owns settlement; a control ACK timer cannot shorten it.
        timeoutMs: null,
        signal: params.signal,
        payload: AcceptedPendingSettlementRequestV1Schema.parse({
            v: 1, sessionId: params.sessionId, localId,
            ...(params.acceptedDelivery === undefined ? {} : { acceptedDelivery: params.acceptedDelivery }),
            ...(params.usageTimingV1 === undefined ? {} : { usageTimingV1: params.usageTimingV1 }),
            ...(params.acceptedTurn === undefined ? {} : { acceptedTurn: params.acceptedTurn }),
        }),
    });
    const parsed = AcceptedPendingSettlementResponseV1Schema.safeParse(raw);
    if (!parsed.success) throw new Error('Invalid pending delivery accepted settlement acknowledgement');
    return readAcceptedPendingSettlementResult(parsed.data, localId);
}

function readAcceptedPendingSettlementResult(result: AcceptedPendingSettlementResponseV1, localId: string): {
    didResolve: boolean;
    pendingQueueState?: KnownPendingQueueState;
    message?: PendingQueueMaterializedMessage | null;
} {
    if (!result.ok) {
        throw new PendingQueueAcceptedSettlementError(
            result.error,
            result.error === 'transaction-unavailable' ? result.retryAfterMs : undefined,
            result.error === 'transaction-unavailable' ? result.correlationId : undefined,
        );
    }
    const pendingQueueState = readKnownPendingQueueState(result);
    const message = 'message' in result ? readMaterializedMessageFromAck(result) : null;
    if ('message' in result && message?.localId !== localId) {
        throw new Error('Invalid pending delivery accepted settlement acknowledgement');
    }
    return {
        didResolve: result.didResolve === true,
        ...(pendingQueueState ? { pendingQueueState } : {}),
        ...('message' in result ? { message } : { message: null }),
    };
}

/** Target requests never share the permissive main event or HTTP fallback. */
export async function materializeNextPendingExecutionRunMessage(params: Omit<SessionPendingExecutionRunMaterializeNextRequestV2, 'v'> & {
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    signal?: AbortSignal;
}): Promise<PendingQueueMaterializeNextResult & {
    recipient: SessionPendingExecutionRunMaterializeNextRequestV2['recipient'];
    sidechainId: string;
    authorAccountId: string | null;
}> {
    const { socket, signal, ...input } = params;
    const request = SessionPendingExecutionRunMaterializeNextRequestV2Schema.parse({ v: 2, ...input });
    try {
        const raw = await emitSocketWithAck({
            socket, event: SESSION_PENDING_EXECUTION_RUN_MATERIALIZE_NEXT_EVENT_V2, payload: request,
            timeoutMs: null, signal,
        });
        const parsed = SessionPendingExecutionRunMaterializeNextResponseV2Schema.safeParse(raw);
        if (!parsed.success) {
            throw addPendingQueueMaterializationTransportDiagnostic(new Error('Invalid target pending acknowledgement'), 'malformed_ack');
        }
        const result = parsed.data;
        if (!result.ok) {
            const retryAfterMs = result.error === 'transaction-unavailable' ? result.retryAfterMs : undefined;
            throw addPendingQueueMaterializationTransportDiagnostic(
                new Error(`Target pending materialization failed: ${result.error}`),
                retryAfterMs === undefined ? 'server_rejected' : 'server_retryable', result.error, retryAfterMs,
            );
        }
        if (result.recipient.runId !== request.recipient.runId || result.sidechainId !== request.sidechainId) {
            throw addPendingQueueMaterializationTransportDiagnostic(new Error('Target pending identity mismatch'), 'malformed_ack');
        }
        const message = result.didMaterialize ? readMaterializedMessageFromAck(result) : null;
        if (result.didMaterialize && (!message?.localId || !message.content || !message.providerAction)) {
            throw addPendingQueueMaterializationTransportDiagnostic(new Error('Invalid target pending input'), 'malformed_ack');
        }
        return {
            recipient: result.recipient, sidechainId: result.sidechainId, authorAccountId: result.authorAccountId,
            didMaterialize: result.didMaterialize,
            didWrite: result.didMaterialize ? result.didWrite : false,
            localId: result.didMaterialize ? result.message.localId : result.localId ?? null,
            message, deliveryState: result.deliveryState,
            pendingQueueState: readKnownPendingQueueState(result),
            ...(!result.didMaterialize && result.deferredReason ? { deferredReason: result.deferredReason } : {}),
        };
    } catch (error) {
        if (isAuthenticationError(error)) throw error;
        throw readPendingQueueMaterializationTransportDiagnostic(error)
            ? error : addPendingQueueMaterializationTransportDiagnostic(error);
    }
}

export async function resolveAcceptedPendingExecutionRunDelivery(params: Omit<SessionPendingExecutionRunAcceptedRequestV2, 'v'> & {
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    signal?: AbortSignal;
}): Promise<ReturnType<typeof readAcceptedPendingSettlementResult>> {
    const { socket, signal, ...input } = params;
    const request = SessionPendingExecutionRunAcceptedRequestV2Schema.parse({ v: 2, ...input });
    const raw = await emitSocketWithAck({ socket, event: SESSION_PENDING_EXECUTION_RUN_ACCEPTED_EVENT_V2,
        payload: request, timeoutMs: null, signal });
    const response = SessionPendingExecutionRunAcceptedResponseV2Schema.parse(raw);
    if (response.recipient.runId !== request.recipient.runId || response.sidechainId !== request.sidechainId) {
        throw new Error('Target pending settlement identity mismatch');
    }
    return readAcceptedPendingSettlementResult(response.result, request.localId);
}

export async function blockPendingExecutionRunDelivery(params: Omit<SessionPendingExecutionRunBlockRequestV2, 'v'> & {
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    signal?: AbortSignal;
}): Promise<{ didUpdate: boolean; pendingQueueState: KnownPendingQueueState | null }> {
    const { socket, signal, ...input } = params;
    const request = SessionPendingExecutionRunBlockRequestV2Schema.parse({ v: 2, ...input });
    const raw = await emitSocketWithAck({ socket, event: SESSION_PENDING_EXECUTION_RUN_BLOCK_EVENT_V2,
        payload: request, timeoutMs: null, signal });
    const response = SessionPendingExecutionRunBlockResponseV2Schema.parse(raw);
    if (response.recipient.runId !== request.recipient.runId || response.localId !== request.localId) {
        throw new Error('Target pending block identity mismatch');
    }
    if (!response.result.ok) throw new Error(`Target pending block failed: ${response.result.error}`);
    return { didUpdate: response.result.didUpdate, pendingQueueState: readKnownPendingQueueState(response.result) };
}

export async function settlePendingQueueV2Admission(params: Readonly<{
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    sessionId: string;
    localId: string;
    decision: SessionPendingAdmissionSettlementRequestV1['decision'];
    signal?: AbortSignal;
}>): Promise<import('@happier-dev/protocol').SessionInputAdmissionResultV1> {
    const request = SessionPendingAdmissionSettlementRequestV1Schema.parse({
        v: 1,
        sessionId: params.sessionId,
        localId: params.localId,
        decision: params.decision,
    });
    const raw = await emitSocketWithAck<Record<string, unknown>>({
        socket: createPendingAdmissionSettlementAckSocket(params.socket),
        event: SESSION_PENDING_ADMISSION_SETTLEMENT_EVENT_V1,
        timeoutMs: null,
        signal: params.signal,
        payload: request,
    });
    return SessionPendingAdmissionSettlementResponseV1Schema.parse(raw).result;
}

export async function blockPendingQueueV2Delivery(params: {
    token: string;
    sessionId: string;
    localId: string;
    reason: PendingQueueDeliveryBlockedReason;
    runtimeIssueV1?: SessionRuntimeIssueV1;
    signal?: AbortSignal;
}): Promise<{
    pendingQueueState?: KnownPendingQueueState;
    usedLegacySteeringUnavailableFallback?: true;
}> {
    try {
        return await postPendingQueueV2DeliveryAction({
            ...params,
            action: 'block',
            body: { reason: params.reason, ...(params.runtimeIssueV1 ? { runtimeIssueV1: params.runtimeIssueV1 } : {}) },
        });
    } catch (error) {
        if (
            params.reason !== 'conditional_steer_unavailable'
            || !axios.isAxiosError(error)
            || error.response?.status !== 400
        ) {
            throw error;
        }
        const fallback = await postPendingQueueV2DeliveryAction({
            ...params,
            action: 'block',
            body: { reason: 'steering_unavailable' },
        });
        return { ...fallback, usedLegacySteeringUnavailableFallback: true };
    }
}

type PendingDeliveryActionTransport = Readonly<{
    token: string;
    sessionId: string;
    localId: string;
    signal?: AbortSignal;
    resolveAuthorizationHeaders?: (request: Readonly<{ method: 'POST'; path: string; body: Record<string, unknown> }>) => Readonly<Record<string, string>> | null;
}>;

export async function settlePendingQueueV2ResumeFailure(params: Readonly<{
    token: string;
    sessionId: string;
    localId: string;
    signal?: AbortSignal;
}> & (
    | Readonly<{
        reason: 'resume_failed';
        errorDetail?: PendingDeliveryFailureV1['errorDetail'];
        resolveAuthorizationHeaders?: ResolvePendingQueueAuthorizationHeaders;
    }>
    | Readonly<{ reason: 'session_input_target_unavailable' }>
)): Promise<void> {
    const { localId, ...request } = params;
    try {
        if (request.reason === 'resume_failed') {
            await discardPendingQueueV2Messages({ ...request, localIds: [localId] });
        } else {
            await blockPendingQueueV2Delivery({ ...request, localId });
        }
    } catch (error) {
        // Home can refuse this mutation after custody has changed or the row has left Pending.
        // Either response leaves the original resume result and admission receipt authoritative.
        const status = readHttpStatus(error);
        const code = readAxiosResponseErrorCode(error);
        if ((status === 409 && code === 'delivery-settlement-conflict') || (status === 404 && code === 'not-found')) return;
        throw error;
    }
}

export async function markPendingQueueV2DeliveryHandled(params: PendingDeliveryActionTransport): Promise<{ pendingQueueState?: KnownPendingQueueState }> {
    return postPendingQueueV2DeliveryAction({
        ...params,
        action: 'handled',
        body: {},
    });
}

export async function dismissPendingQueueV2Delivery(params: PendingDeliveryActionTransport & Readonly<{ targetExecutionRunId?: string }>): Promise<{ pendingQueueState?: KnownPendingQueueState }> {
    return postPendingQueueV2DeliveryAction({ ...params, action: 'dismiss', body: {} });
}

export async function sendPendingQueueV2DeliveryAsNew(params: PendingDeliveryActionTransport & Readonly<{ targetExecutionRunId?: string }>): Promise<{ newLocalId: string; pendingQueueState?: KnownPendingQueueState }> {
    const result = await postPendingQueueV2DeliveryAction({ ...params, action: 'send-as-new', body: {} });
    const newLocalId = readPendingLocalId(result.newLocalId);
    if (!newLocalId) throw new Error('Send-as-new response is missing the server-owned replacement identity');
    return { ...result, newLocalId };
}

async function postPendingQueueV2DeliveryAction(params: PendingDeliveryActionTransport & {
    targetExecutionRunId?: string;
    action: 'block' | 'handled' | 'dismiss' | 'send-as-new';
    body: Record<string, unknown>;
}): Promise<{ pendingQueueState?: KnownPendingQueueState; newLocalId?: unknown }> {
    const serverUrl = resolveServerHttpBaseUrl();
    const path = `${pendingMessageHttpPath(params)}/delivery/${params.action}`;
    const authorization = params.resolveAuthorizationHeaders
        ? params.resolveAuthorizationHeaders({ method: 'POST', path, body: params.body })
        : { Authorization: `Bearer ${params.token}` };
    if (!authorization) throw Object.assign(new Error('admission_unavailable'), { code: 'admission_unavailable' });
    const response = await axios.post(
        `${serverUrl}${path}`,
        params.body,
        {
            headers: {
                ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                ...authorization,
                'Content-Type': 'application/json',
            },
            timeout: 10_000,
            ...(params.signal ? { signal: params.signal } : {}),
        },
    );
    const data = response?.data;
    if (!data || typeof data !== 'object') {
        throw new Error(`Invalid pending delivery ${params.action} response`);
    }
    if ((data as Record<string, unknown>).ok !== true) {
        const error = (data as Record<string, unknown>).error;
        throw new Error(`Pending delivery ${params.action} failed: ${typeof error === 'string' ? error : 'unknown'}`);
    }
    const pendingQueueState = readKnownPendingQueueState(data);
    return {
        ...(pendingQueueState ? { pendingQueueState } : {}),
        ...(params.action === 'send-as-new' ? { newLocalId: Reflect.get(data, 'newLocalId') } : {}),
    };
}

async function tryMaterializeNextViaSocket(params: {
    signal?: AbortSignal;
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    sessionId: string;
    knownPendingVersion?: number;
    deliveryStateOptIn?: boolean;
    deliveryTiming?: PendingMaterializationDeliveryTiming;
    foregroundState?: PendingClaimForegroundState;
    expectedRuntimeActivityRevision?: number;
    retainedContext?: RetainedPendingContextV1;
} & PendingClaimCustody): Promise<PendingQueueSocketMaterializeResult> {
    try {
        const rawAck = await emitSocketWithAck<Record<string, unknown>>({
            socket: createPendingMaterializeAckSocket(params.socket),
            event: 'pending-materialize-next',
            timeoutMs: null,
            signal: params.signal,
            payload: {
                sid: params.sessionId,
                ...(typeof params.knownPendingVersion === 'number' ? { pendingVersion: params.knownPendingVersion } : {}),
                ...(params.deliveryStateOptIn === true ? { deliveryState: 'provider' } : {}),
                ...(params.deliveryTiming ? { deliveryTiming: params.deliveryTiming } : {}),
                ...(params.foregroundState ? { foregroundState: params.foregroundState } : {}),
                ...(params.retainedContext ? { retainedContext: params.retainedContext } : {}),
                ...(params.custodyLocalIds?.length ? { custodyLocalIds: params.custodyLocalIds } : {}),
                ...(params.acceptedCustodyLocalIds?.length ? { acceptedCustodyLocalIds: params.acceptedCustodyLocalIds } : {}),
                ...(typeof params.expectedRuntimeActivityRevision === 'number'
                    ? { expectedRuntimeActivityRevision: params.expectedRuntimeActivityRevision }
                    : {}),
            },
        });
        if (!rawAck || typeof rawAck !== 'object') {
            throw addPendingQueueMaterializationTransportDiagnostic(
                new Error('Invalid pending queue socket materialize response'),
                'malformed_ack',
            );
        }
        if (rawAck.ok === false) {
            const serverError = readSafePendingMaterializeServerError(rawAck.error);
            if (serverError) {
                const retryAfterMs = serverError === 'transaction-unavailable'
                    && typeof rawAck.retryAfterMs === 'number'
                    && Number.isSafeInteger(rawAck.retryAfterMs)
                    && rawAck.retryAfterMs >= 0
                    ? rawAck.retryAfterMs
                    : undefined;
                throw addPendingQueueMaterializationTransportDiagnostic(
                    new Error(`Pending queue socket materialize failed: ${serverError}`),
                    retryAfterMs === undefined ? 'server_rejected' : 'server_retryable',
                    serverError,
                    retryAfterMs,
                );
            }
        }
        if (rawAck.ok !== true) {
            throw addPendingQueueMaterializationTransportDiagnostic(
                new Error('Pending queue socket materialize failed: unknown'),
                'malformed_ack',
            );
        }
        const pendingQueueState = readKnownPendingQueueState(rawAck);
        const custodyDeliveryStatuses = params.custodyLocalIds?.length
            ? readPendingCustodyDeliveryStatuses(rawAck.custodyDeliveryStatuses) : undefined;
        const custody = custodyDeliveryStatuses ? { custodyDeliveryStatuses } : {};
        if (rawAck.didMaterialize !== true) {
            const deferredReason = readPendingMaterializeDeferredReason(rawAck.deferredReason);
            return {
                ok: true,
                didMaterialize: false,
                pendingQueueState,
                deliveryState: parseDeliveryState(rawAck.deliveryState).deliveryState,
                localId: deferredReason ? readPendingLocalId(rawAck.localId) : null,
                ...(deferredReason ? { deferredReason } : {}),
                ...custody,
            };
        }
        const parsedMessage = readMaterializedMessageFromAck(rawAck);
        const localId = readMaterializedLocalIdFromAck(rawAck, parsedMessage);
        const didWrite = rawAck.didWrite === true;
        if (params.deliveryStateOptIn === true) {
            assertProviderDeliveryClaimMaterialization({ didWrite, message: parsedMessage, localId });
        }
        return { ok: true, didMaterialize: true, localId, didWrite, pendingQueueState, message: parsedMessage, ...custody };
    } catch (error) {
        if (isAuthenticationError(error)) throw error;
        throw readPendingQueueMaterializationTransportDiagnostic(error)
            ? error
            : addPendingQueueMaterializationTransportDiagnostic(error);
    }
}

async function tryMaterializeNextViaHttp(params: {
    token: string;
    sessionId: string;
    deliveryStateOptIn?: boolean;
    deliveryTiming?: PendingMaterializationDeliveryTiming;
    foregroundState?: PendingClaimForegroundState;
    expectedRuntimeActivityRevision?: number;
}): Promise<PendingQueueHttpMaterializeResult> {
    const serverUrl = resolveServerHttpBaseUrl();
    const body = {
        ...(params.deliveryStateOptIn === true ? { deliveryState: 'provider' } : {}),
        ...(params.deliveryTiming ? { deliveryTiming: params.deliveryTiming } : {}),
        ...(params.foregroundState ? { foregroundState: params.foregroundState } : {}),
    };
    const response = await axios.post(
        `${serverUrl}/v2/sessions/${encodeURIComponent(params.sessionId)}/pending/materialize-next`,
        body,
        {
            headers: {
                ...buildCurrentAccountStoredContentCompatibilityHttpHeaders(),
                Authorization: `Bearer ${params.token}`,
                'Content-Type': 'application/json',
            },
            timeout: 10_000,
        },
    );
    const data = response?.data;
    if (!data || typeof data !== 'object') {
        throw new Error('Invalid pending queue materialize response');
    }
    if (data.ok !== true) {
        throw new Error(`Pending queue materialize failed: ${typeof data.error === 'string' ? data.error : 'unknown'}`);
    }
    const pendingQueueState = readKnownPendingQueueState(data);
    if (data.didMaterialize !== true) {
        const deferredReason = readPendingMaterializeDeferredReason(data.deferredReason);
        return {
            ok: true,
            didMaterialize: false,
            pendingQueueState,
            deliveryState: parseDeliveryState(data.deliveryState).deliveryState,
            localId: deferredReason ? readPendingLocalId(data.localId) : null,
            ...(deferredReason ? { deferredReason } : {}),
        };
    }
    const message = readMaterializedMessageFromAck(data);
    const localId = readMaterializedLocalIdFromAck(data, message);
    const didWrite = data.didWrite === true || data.didWriteMessage === true;
    if (params.deliveryStateOptIn === true) {
        assertProviderDeliveryClaimMaterialization({ didWrite, message, localId });
    }
    return { ok: true, didMaterialize: true, localId, didWrite, pendingQueueState, message };
}

export async function materializeNextPendingQueueV2MessageViaHttp(params: {
    token: string;
    sessionId: string;
    deliveryStateOptIn?: boolean;
    deliveryTiming?: PendingMaterializationDeliveryTiming;
    foregroundState?: PendingClaimForegroundState;
}): Promise<PendingQueueMaterializeNextResult> {
    const res = await tryMaterializeNextViaHttp({
        ...params,
        deliveryStateOptIn: params.deliveryStateOptIn === true,
    });
    if (!res.didMaterialize) {
        return {
            didMaterialize: false,
            localId: null,
            didWrite: false,
            pendingQueueState: res.pendingQueueState,
            message: null,
            deliveryState: res.deliveryState,
            ...(res.deferredReason ? { deferredReason: res.deferredReason } : {}),
            ...(res.localId ? { localId: res.localId } : {}),
        };
    }
    return {
        didMaterialize: true,
        localId: res.localId,
        didWrite: res.didWrite,
        pendingQueueState: res.pendingQueueState,
        message: res.message,
    };
}

export async function materializeNextPendingQueueV2Message(params: {
    signal?: AbortSignal;
    token: string;
    sessionId: string;
    socket: Socket<ServerToClientEvents, ClientToServerEvents>;
    knownPendingVersion?: number;
    deliveryStateOptIn?: boolean;
    deliveryTiming?: PendingMaterializationDeliveryTiming;
    foregroundState?: PendingClaimForegroundState;
    expectedRuntimeActivityRevision?: number;
    retainedContext?: RetainedPendingContextV1;
} & PendingClaimCustody): Promise<PendingQueueMaterializeNextResult> {
    const requiresBoundSessionSocket = Boolean(params.deliveryStateOptIn);
    const socketRes = params.socket.connected
        ? await tryMaterializeNextViaSocket({
            signal: params.signal,
            socket: params.socket,
            sessionId: params.sessionId,
            knownPendingVersion: params.knownPendingVersion,
            deliveryStateOptIn: params.deliveryStateOptIn === true,
            deliveryTiming: params.deliveryTiming,
            foregroundState: params.foregroundState,
            expectedRuntimeActivityRevision: params.expectedRuntimeActivityRevision,
            retainedContext: params.retainedContext,
            custodyLocalIds: params.custodyLocalIds,
            acceptedCustodyLocalIds: params.acceptedCustodyLocalIds,
        })
        : null;
    let res: PendingQueueSocketMaterializeResult | PendingQueueHttpMaterializeResult;
    if (socketRes) {
        res = socketRes;
    } else if (requiresBoundSessionSocket) {
        throw addPendingQueueMaterializationTransportDiagnostic(
            new Error('Provider pending materialization requires the bound session socket'),
            'socket_disconnected',
        );
    } else {
        res = await tryMaterializeNextViaHttp({
            token: params.token,
            sessionId: params.sessionId,
            deliveryStateOptIn: params.deliveryStateOptIn === true,
            deliveryTiming: params.deliveryTiming,
            foregroundState: params.foregroundState,
        });
    }
    const custody = 'custodyDeliveryStatuses' in res ? res.custodyDeliveryStatuses : undefined;
    if (!res.didMaterialize) {
        return {
            didMaterialize: false,
            localId: null,
            didWrite: false,
            pendingQueueState: res.pendingQueueState,
            message: null,
            deliveryState: res.deliveryState,
            ...(res.deferredReason ? { deferredReason: res.deferredReason } : {}),
            ...(res.localId ? { localId: res.localId } : {}),
            ...(custody ? { custodyDeliveryStatuses: custody } : {}),
        };
    }
    return {
        didMaterialize: true,
        localId: res.localId,
        didWrite: res.didWrite,
        pendingQueueState: res.pendingQueueState,
        message: res.message,
        ...(custody ? { custodyDeliveryStatuses: custody } : {}),
    };
}
