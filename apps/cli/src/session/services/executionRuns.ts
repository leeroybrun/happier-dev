import { readExecutionRunMissingMethodRefusal } from '@happier-dev/protocol/execution/runs/protocolSupport';
import { ExecutionRunListRequestSchema, ExecutionRunGetRequestSchema, ExecutionRunGetResponseSchema, ExecutionRunListResponseSchema, ExecutionRunPublicStateSchema, ExecutionRunWaitResultSchema, readExecutionRunStartRunCreation, withExecutionRunStartFailureDetails } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { executionRunAttentionWaitEndsAtTerminal, normalizeExecutionRunWaitTimeoutMs, isExecutionRunTerminalStatus } from '@happier-dev/protocol/execution/runs/waitForTerminal';
import type { ExecutionRunListRequest, ExecutionRunPublicState, ExecutionRunStartFailureDetailsV1, ExecutionRunStartRunCreation, ExecutionRunTerminalStatus as ProtocolExecutionRunTerminalStatus, ExecutionRunWaitLoopResult, ExecutionRunWaitCondition, ExecutionRunGetRequest, ExecutionRunGetResponse } from '@happier-dev/protocol';
import { SIDE_QUESTION_PROMOTE_ACTION_ID } from '@happier-dev/protocol/actions/actionIds';
import { refuseExecutionRunSendV1 } from '@happier-dev/protocol/actions/actionRefusalDiagnostic';
import { ActionFailureCauseV1Schema, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readConfirmedRpcForbiddenFailure } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';
import { SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc/methods';
import { readRpcErrorCode, RPC_ERROR_CODES } from '@happier-dev/protocol/rpcErrors';

import { readAccountIdFromToken } from '@/cloud/decodeJwtPayload';
import { configuration } from '@/configuration';
import { listExecutionRunMarkers, readExecutionRunMarker, reconcileRetainedExecutionRunRecord, reconcileRetainedExecutionRunRecords } from '@/daemon/executionRunRegistry';
import { projectExecutionRunGetResponse, projectExecutionRunPublicState } from '@/agent/runtime/bridges/executionRun/publicState';
import { readEffectiveReviewFindings } from '@/agent/reviews/normalize/readEffectiveReviewFindings';
import { readRetainedReviewFindings } from '@/agent/reviews/normalize/readRetainedReviewFindings';
import { isExecutionRunInRequesterAccountScope } from '@/agent/runtime/bridges/executionRun/requesterScope';
import type { RetainedExecutionRunRecord } from '@/agent/runtime/bridges/executionRun/retainedState';
import type {
    SessionStoredContentCryptoContext,
} from '@/session/transport/encryption/sessionEncryptionContext';
import { callSessionRpc, type DeferredSessionRpcEncryption } from '@/session/transport/rpc/sessionRpc';
import { callExactMachineRpc } from '@/session/transport/rpc/machineRpc';
import { readRpcObservation } from '@/session/transport/rpc/withUserScopedRpcSocket';
import type { StoredCredentials } from '@/persistence';
import { readRpcRequestDisposition } from '@happier-dev/sync-client';
import { applyExecutionRunListRequest } from './applyExecutionRunListRequest';
import {
    findExecutionRunPublicStateInHistoryRows,
    listExecutionRunPublicStatesFromHistoryRows,
} from './executionRunPublicStatesFromHistory';
import { readRawSessionHistoryRows } from './getSessionHistory';
import { normalizeExecutionRunPublicStateBackendTarget } from './executionRunPublicStateBackendTarget';
import { normalizeExecutionRunFeatureBlockerDetails, type ExecutionRunFeatureBlockerDetails } from './executionRunFeatureBlockerDetails';
export { normalizeExecutionRunFeatureBlockerDetails, type ExecutionRunFeatureBlockerDetails };

type ExecutionRunRpcContext = Readonly<{
    token: string;
    sessionId: string;
    /** Admitted signed requester. Local fallbacks return only this Account's Runs. */
    requesterAccountId?: string;
    signal?: AbortSignal;
    authorityCeiling?: 'account_automation';
    externalAction?: Parameters<typeof callSessionRpc>[0]['externalAction'];
    localActionContext?: Parameters<typeof callSessionRpc>[0]['localActionContext'];
}> & SessionStoredContentCryptoContext;

/** A start or a next turn says who it works for: the admitted context, or undefined when the Home's own admission names them. */
type ExecutionRunTurnRpcContext = ExecutionRunRpcContext & Readonly<{ localActionContext: ExecutionRunRpcContext['localActionContext'] }>;
/** A Session whose key isn't here is started only through its own process on this computer. */
type ExecutionRunStartRpcContext = ExecutionRunTurnRpcContext
    | Omit<ExecutionRunTurnRpcContext, 'mode' | 'ctx'> & DeferredSessionRpcEncryption & Readonly<{ localActionContext: object }>;

export type ExecutionRunTerminalStatus = ProtocolExecutionRunTerminalStatus;
type ExecutionRunServiceFailure = Readonly<Pick<ActionExecuteFailure, 'requestId' | 'failureCause' | 'effectAttempted'> & {
    ok: false;
    code: string;
    message?: string;
    details?: ExecutionRunFeatureBlockerDetails | ExecutionRunStartFailureDetailsV1;
}>;
export type ExecutionRunServiceResult<T> =
    | Readonly<{ ok: true; data: T }>
    | ExecutionRunServiceFailure;

export type WaitForExecutionRunResult = ExecutionRunWaitLoopResult<unknown, ExecutionRunServiceFailure>;

type ExecutionRunMarkerRecord = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isExecutionRunStartResponseTimeout(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return message.toLowerCase().includes('rpc call timeout');
}


type ExecutionRunFallbackExhaustedCode =
    | 'execution_run_protocol_unsupported'
    | 'execution_run_target_unavailable';

function classifyExecutionRunFailure(code: string | undefined, message: string): ExecutionRunFallbackExhaustedCode | null {
    if (readExecutionRunMissingMethodRefusal({ errorCode: code, error: message })) return 'execution_run_protocol_unsupported';
    if (
        code === RPC_ERROR_CODES.METHOD_NOT_AVAILABLE
        || code === RPC_ERROR_CODES.CLIENT_NOT_AVAILABLE
        || code === RPC_ERROR_CODES.TRANSPORT_UNAVAILABLE
        || code === 'target_unavailable'
        || code === 'execution_run_target_unavailable'
    ) {
        return 'execution_run_target_unavailable';
    }
    // An explicit producer refusal takes precedence over legacy error prose.
    if (code) return null;
    const normalizedMessage = message.toLowerCase();
    if (
        message === 'RPC method not available'
        || normalizedMessage.includes('connect_error')
        || normalizedMessage.includes('socket connect timeout')
        || normalizedMessage.includes('rpc call timeout')
    ) {
        return 'execution_run_target_unavailable';
    }
    return null;
}

function classifyExecutionRunRpcFallback(error: unknown): ExecutionRunFallbackExhaustedCode | null {
    return classifyExecutionRunFailure(
        readRpcErrorCode(error),
        error instanceof Error ? error.message : String(error ?? ''),
    );
}

function isFallbackSafeExecutionRunRpcError(error: unknown): boolean {
    return classifyExecutionRunRpcFallback(error) !== null;
}

function classifyExecutionRunServiceFallback(
    result: Readonly<{ code: string; message?: string }>,
): ExecutionRunFallbackExhaustedCode | null {
    return classifyExecutionRunFailure(
        result.code === 'execution_run_failed' ? undefined : result.code,
        result.message ?? '',
    );
}

function isFallbackSafeExecutionRunServiceError(result: Readonly<{ code: string; message?: string }>): boolean {
    if (result.code === 'execution_run_not_found') {
        return true;
    }

    return classifyExecutionRunServiceFallback(result) !== null;
}

function executionRunNotFound(): ExecutionRunServiceFailure {
    return {
        ok: false,
        code: 'execution_run_not_found',
        message: 'Execution run not found',
    };
}

function executionRunControlUnavailable(): ExecutionRunServiceResult<unknown> {
    return {
        ok: false,
        code: 'execution_run_not_allowed',
        message: 'Execution run control unavailable',
    };
}

function executionRunStartUnavailable(
    runCreation: ExecutionRunStartRunCreation,
    code: ExecutionRunFallbackExhaustedCode | 'execution_run_not_allowed' = 'execution_run_not_allowed',
): ExecutionRunServiceResult<unknown> {
    return {
        ok: false,
        code,
        message: 'Execution run start unavailable',
        details: withExecutionRunStartFailureDetails(undefined, runCreation),
    };
}

function readExecutionRunRequestRunId(request: unknown): string | null {
    if (!isRecord(request)) return null;
    const runId = typeof request.runId === 'string' ? request.runId.trim() : '';
    return runId.length > 0 ? runId : null;
}

function toExecutionRunPublicState(marker: ExecutionRunMarkerRecord): ExecutionRunPublicState | null {
    const permissionMode =
        typeof marker.permissionMode === 'string' && marker.permissionMode.trim().length > 0
            ? marker.permissionMode
            : null;
    if (!permissionMode) {
        return null;
    }
    const backendTarget = normalizeExecutionRunPublicStateBackendTarget(marker.backendTarget);
    if (!backendTarget) {
        return null;
    }

    const payload: Record<string, unknown> = {
        runId: marker.runId,
        callId: marker.callId,
        sidechainId: marker.sidechainId,
        intent: marker.intent,
        backendTarget,
        ...(marker.display !== undefined ? { display: marker.display } : {}),
        ...(marker.launchOrigin !== undefined ? { launchOrigin: marker.launchOrigin } : {}),
        ...(marker.requestedConfiguration !== undefined
            ? { requestedConfiguration: marker.requestedConfiguration }
            : {}),
        permissionMode,
        retentionPolicy: marker.retentionPolicy,
        runClass: marker.runClass,
        ioMode: marker.ioMode,
        status: marker.status,
        ...(marker.resumeHandle && marker.resumeHandle !== null ? { resumeHandle: marker.resumeHandle } : {}),
        startedAtMs: marker.startedAtMs,
        ...(typeof marker.finishedAtMs === 'number' ? { finishedAtMs: marker.finishedAtMs } : {}),
    };

    const errorCode =
        typeof marker.errorCode === 'string' && marker.errorCode.trim().length > 0 ? marker.errorCode : null;
    if (errorCode) {
        payload.error = { code: errorCode };
    }

    const parsed = ExecutionRunPublicStateSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
}

async function listMarkerBackedExecutionRuns(params: Readonly<{ sessionId: string; requesterAccountId?: string }>): Promise<ExecutionRunPublicState[]> {
    const markers = await listExecutionRunMarkers(requesterMarkerScope(params.requesterAccountId));
    const runs = markers
        .filter((marker) => marker.happySessionId === params.sessionId)
        .map((marker) => toExecutionRunPublicState(marker as ExecutionRunMarkerRecord))
        .filter((run): run is ExecutionRunPublicState => run !== null);
    runs.sort((left, right) => left.startedAtMs - right.startedAtMs);
    return runs;
}

/** A signed requester sees only its own retained Runs; unsigned local callers keep the Session scope. */
function isRetainedRunInRequesterScope(record: RetainedExecutionRunRecord, requesterAccountId: string | undefined): boolean {
    return requesterAccountId === undefined
        || isExecutionRunInRequesterAccountScope(record, requesterAccountId, record.state.personStarterAccountId);
}

/** A signed requester reads only its own markers; unsigned local callers keep the Session scope. */
function requesterMarkerScope(requesterAccountId: string | undefined) {
    return requesterAccountId === undefined ? undefined : { requesterAccountId };
}

async function listRetainedExecutionRuns(sessionId: string, requesterAccountId?: string): Promise<readonly ExecutionRunPublicState[]> {
    return (await reconcileRetainedExecutionRunRecords({ nowMs: Date.now() }))
        .filter((record) => record.state.sessionId === sessionId && record.state.status !== 'running'
            && isRetainedRunInRequesterScope(record, requesterAccountId))
        .map((record) => projectExecutionRunPublicState(record.state));
}

type RetainedExecutionRunRequest = Pick<ExecutionRunGetRequest, 'runId' | 'includeStructured' | 'includeLatestToolResult'>;

async function getRetainedExecutionRun(
    params: Readonly<{ sessionId: string; request: RetainedExecutionRunRequest; requesterAccountId?: string }>,
): Promise<ExecutionRunServiceResult<ExecutionRunGetResponse>> {
    const record = await reconcileRetainedExecutionRunRecord(params.request.runId, { nowMs: Date.now() });
    if (record === 'unavailable') return { ok: false, code: 'execution_run_target_unavailable' };
    if (!record || record.state.sessionId !== params.sessionId) return executionRunNotFound();
    if (!isRetainedRunInRequesterScope(record, params.requesterAccountId)) return executionRunNotFound();
    if (record.state.status === 'running') return { ok: false, code: 'execution_run_target_unavailable' };
    const data = await projectExecutionRunGetResponse(record.state, params.request, {
        projectPublicState: projectExecutionRunPublicState,
        // Later follow-up Runs of the same Session settle findings, as they do while it runs.
        projectReviewFindings: async (run) => {
            const original = readRetainedReviewFindings(run);
            if (!original) return null;
            const records = await reconcileRetainedExecutionRunRecords({ nowMs: Date.now() });
            return readEffectiveReviewFindings(run, new Map(records
                .filter((candidate) => isRetainedRunInRequesterScope(candidate, params.requesterAccountId))
                .map((candidate) => [candidate.state.runId, candidate.state])), original);
        },
    });
    return { ok: true, data: ExecutionRunGetResponseSchema.parse(data) };
}

/** The installed Action can inspect retained state for its admitted requester. */
export async function readRetainedAttachedExecutionRun(params: Readonly<{
    sessionId: string;
    request: RetainedExecutionRunRequest;
    requesterAccountId: string;
    signal?: AbortSignal;
}>): Promise<ExecutionRunServiceResult<ExecutionRunGetResponse>> {
    params.signal?.throwIfAborted();
    const retained = await getRetainedExecutionRun(params);
    params.signal?.throwIfAborted();
    return retained;
}

async function getMarkerBackedExecutionRun(params: Readonly<{ sessionId: string; runId: string; requesterAccountId?: string }>): Promise<ExecutionRunPublicState | null> {
    const marker = params.requesterAccountId === undefined
        ? await readExecutionRunMarker(params.runId)
        : (await listExecutionRunMarkers(requesterMarkerScope(params.requesterAccountId))).find(candidate => candidate.runId === params.runId);
    if (!marker || marker.happySessionId !== params.sessionId) return null;
    return toExecutionRunPublicState(marker as ExecutionRunMarkerRecord);
}

function mergeExecutionRunLists(params: Readonly<{
    primaryRuns: readonly ExecutionRunPublicState[];
    markerRuns: readonly ExecutionRunPublicState[];
}>): readonly ExecutionRunPublicState[] {
    const byRunId = new Map<string, ExecutionRunPublicState>();
    for (const run of params.primaryRuns) {
        byRunId.set(run.runId, run);
    }
    for (const run of params.markerRuns) {
        if (!byRunId.has(run.runId)) {
            byRunId.set(run.runId, run);
        }
    }
    return Array.from(byRunId.values()).sort((left, right) => left.startedAtMs - right.startedAtMs);
}

function toExecutionRunFallbackExhaustedError(
    error: unknown,
    code: ExecutionRunFallbackExhaustedCode,
): ExecutionRunServiceResult<unknown> {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return {
        ok: false,
        code,
        ...(message.trim().length > 0 ? { message } : {}),
    };
}

/** The conversation names no requester, so for a signed one its Runs belong to the installed Account. */
function isTranscriptInRequesterScope(params: Readonly<{ token: string; requesterAccountId?: string }>): boolean {
    return params.requesterAccountId === undefined
        || isExecutionRunInRequesterAccountScope({}, params.requesterAccountId, readAccountIdFromToken(params.token) ?? undefined);
}

async function listTranscriptBackedExecutionRuns(
    params: ExecutionRunRpcContext,
): Promise<readonly ExecutionRunPublicState[]> {
    if (!isTranscriptInRequesterScope(params)) return [];
    const rows = await readRawSessionHistoryRows({
        ...params,
        limit: configuration.memoryMaxTranscriptWindowMessages,
    });
    return listExecutionRunPublicStatesFromHistoryRows(rows);
}

async function getTranscriptBackedExecutionRun(
    params: ExecutionRunRpcContext & Readonly<{ runId: string }>,
): Promise<ExecutionRunPublicState | null> {
    if (!isTranscriptInRequesterScope(params)) return null;
    const rows = await readRawSessionHistoryRows({
        ...params,
        limit: configuration.memoryMaxTranscriptWindowMessages,
    });
    return findExecutionRunPublicStateInHistoryRows(rows, params.runId);
}

async function tryListTranscriptBackedExecutionRuns(
    params: ExecutionRunRpcContext,
): Promise<Readonly<{ ok: true; runs: readonly ExecutionRunPublicState[] }> | Readonly<{ ok: false }>> {
    try {
        return {
            ok: true,
            runs: await listTranscriptBackedExecutionRuns(params),
        };
    } catch {
        return { ok: false };
    }
}

async function buildExecutionRunListFallbackRuns(
    params: ExecutionRunRpcContext & Readonly<{ request: ExecutionRunListRequest }>,
): Promise<Readonly<{ runs: readonly ExecutionRunPublicState[] }>> {
    const [markerOutcome, transcriptOutcome, retainedOutcome] = await Promise.allSettled([
        listMarkerBackedExecutionRuns(params),
        tryListTranscriptBackedExecutionRuns(params),
        listRetainedExecutionRuns(params.sessionId, params.requesterAccountId),
    ]);
    if (markerOutcome.status === 'rejected') throw markerOutcome.reason;
    if (retainedOutcome.status === 'rejected') throw retainedOutcome.reason;
    const markerRuns = markerOutcome.value;
    const transcriptResult = transcriptOutcome.status === 'fulfilled' ? transcriptOutcome.value : { ok: false as const };
    const transcriptRuns = transcriptResult.ok ? transcriptResult.runs : null;
    const combinedRuns =
        transcriptRuns && transcriptRuns.length > 0
            ? mergeExecutionRunLists({
                primaryRuns: transcriptRuns,
                markerRuns,
            })
            : markerRuns;
    const retainedRuns = retainedOutcome.value;

    return {
        runs: applyExecutionRunListRequest(mergeExecutionRunLists({ primaryRuns: retainedRuns, markerRuns: combinedRuns }), params.request),
    };
}

async function buildExecutionRunGetFallback(
    context: ExecutionRunRpcContext & Readonly<{ request: RetainedExecutionRunRequest }>,
): Promise<Readonly<{ ok: true; data: ExecutionRunGetResponse | null }> | Readonly<{ ok: false }>> {
    const retained = await getRetainedExecutionRun(context);
    if (retained.ok) return { ok: true, data: retained.data };
    const params = { ...context, runId: context.request.runId };
    let transcriptLookupOk = true;
    try {
        const transcriptRun = await getTranscriptBackedExecutionRun(params);
        if (transcriptRun) {
            return { ok: true, data: { run: transcriptRun } };
        }
    } catch {
        transcriptLookupOk = false;
    }

    try {
        const markerRun = await getMarkerBackedExecutionRun(params);
        if (markerRun) {
            return { ok: true, data: { run: markerRun } };
        }

        return transcriptLookupOk ? { ok: true, data: null } : { ok: false };
    } catch {
        return { ok: false };
    }
}

function normalizeExecutionRunStartFailureDetails(
    value: unknown,
): ExecutionRunStartFailureDetailsV1 {
    return withExecutionRunStartFailureDetails(
        value,
        readExecutionRunStartRunCreation(value),
    );
}

function normalizeExecutionRunFailureDetails(
    value: unknown,
    isStart: boolean,
): ExecutionRunServiceFailure['details'] {
    return isStart || (isRecord(value) && value.executionRunStart !== undefined)
        ? normalizeExecutionRunStartFailureDetails(value)
        : normalizeExecutionRunFeatureBlockerDetails(value);
}

function projectExecutionRunStartRpcRefusal(failure: ActionExecuteFailure): ExecutionRunServiceFailure {
    const { errorCode: code, error: message, details, requestId, failureCause, effectAttempted } = failure;
    return {
        ok: false,
        code,
        message,
        details: withExecutionRunStartFailureDetails(details, 'noRunCreated'),
        ...(requestId !== undefined ? { requestId } : {}),
        ...(failureCause !== undefined ? { failureCause } : {}),
        effectAttempted,
    };
}

export function normalizeExecutionRunRpcPayload<T>(
    payload: unknown,
    options: Readonly<{ executionRunStart?: boolean }> = {},
): ExecutionRunServiceResult<T> {
    if (!isRecord(payload)) {
        return {
            ok: true,
            data: payload as T,
        };
    }

    if (options.executionRunStart === true) {
        const refusal = readConfirmedRpcForbiddenFailure(payload, 'handlerReply');
        if (refusal) return projectExecutionRunStartRpcRefusal(refusal);
    }

    if (typeof payload.ok !== 'boolean') {
        const topLevelError =
            typeof payload.error === 'string' && payload.error.trim().length > 0
                ? payload.error
                : typeof payload.message === 'string' && payload.message.trim().length > 0
                  ? payload.message
                  : null;
        const topLevelErrorCode =
            typeof payload.errorCode === 'string' && payload.errorCode.trim().length > 0
                ? payload.errorCode
                : typeof payload.code === 'string' && payload.code.trim().length > 0
                  ? payload.code
                  : null;

        // A computer that refuses at its door names the reason only in the cause, without an `ok`.
        if (topLevelError || topLevelErrorCode) return normalizeExecutionRunRpcPayload({ ...payload, ok: false,
            errorCode: topLevelErrorCode ?? readRecord(payload.failureCause).errorCode }, options);

        return {
            ok: true,
            data: payload as T,
        };
    }

    if (payload.ok === false) {
        const details = normalizeExecutionRunFailureDetails(payload.details, options.executionRunStart === true);
        // The runner's typed refusal passes through unchanged, as a confirmed forbidden reply does above.
        const failureCause = ActionFailureCauseV1Schema.safeParse(payload.failureCause);
        return {
            ok: false,
            code:
                typeof payload.errorCode === 'string' && payload.errorCode.trim().length > 0
                    ? payload.errorCode
                    : typeof payload.code === 'string' && payload.code.trim().length > 0
                      ? payload.code
                      : 'execution_run_failed',
            ...(typeof payload.error === 'string' && payload.error.trim().length > 0
                ? { message: payload.error }
                : typeof payload.message === 'string' && payload.message.trim().length > 0
                  ? { message: payload.message }
                  : {}),
            ...(details ? { details } : {}),
            ...(typeof payload.requestId === 'string' ? { requestId: payload.requestId } : {}),
            ...(failureCause.success ? { failureCause: failureCause.data } : {}),
            ...(typeof payload.effectAttempted === 'boolean' ? { effectAttempted: payload.effectAttempted } : {}),
        };
    }

    if (Object.prototype.hasOwnProperty.call(payload, 'data')) {
        return {
            ok: true,
            data: (payload as { data: T }).data,
        };
    }

    const { ok: _ok, ...rest } = payload;
    return {
        ok: true,
        data: rest as T,
    };
}

async function callExecutionRunRpc(
    params: (ExecutionRunRpcContext | ExecutionRunStartRpcContext) & Readonly<{
        methodSuffix: string;
        request: unknown;
        executionRunStart?: boolean;
        transportTimeoutMs?: number | null;
    }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    const {
        methodSuffix,
        executionRunStart,
        transportTimeoutMs,
        ...rpcContext
    } = params;
    const payload = await callSessionRpc({
        ...rpcContext,
        method: `${params.sessionId}:${methodSuffix}`,
        request: params.request,
        ...(transportTimeoutMs !== undefined ? { timeoutMs: transportTimeoutMs } : {}),
    });
    return normalizeExecutionRunRpcPayload(payload, {
        ...(executionRunStart === true ? { executionRunStart: true } : {}),
    });
}

async function fallbackForUnavailableExecutionRunControl(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    params.signal?.throwIfAborted();
    const runId = readExecutionRunRequestRunId(params.request);
    if (!runId) {
        return executionRunControlUnavailable();
    }

    const fallback = await buildExecutionRunGetFallback({
        ...params,
        request: { runId },
    });
    if (!fallback.ok) {
        return executionRunControlUnavailable();
    }
    return fallback.data ? executionRunControlUnavailable() : executionRunNotFound();
}

/** The Session host decided this start and named its reason; no fallback replaces it. */
function carriesTypedStartRefusal(result: ExecutionRunServiceFailure): boolean {
    return !!result.details && 'executionRunStart' in result.details && result.details.executionRunStart.refusal !== undefined;
}

async function callExecutionRunControlRpc(
    params: (ExecutionRunRpcContext | ExecutionRunStartRpcContext) & Readonly<{
        methodSuffix: string;
        request: unknown;
        executionRunStart?: boolean;
        transportTimeoutMs?: number | null;
    }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    try {
        const result = await callExecutionRunRpc(params);
        if (result.ok || !isFallbackSafeExecutionRunServiceError(result)) {
            return result;
        }
        if (carriesTypedStartRefusal(result)) return result;
        const code = classifyExecutionRunServiceFallback(result);
        return code ? toExecutionRunFallbackExhaustedError(result.message, code)
            : params.mode === 'deferred' ? executionRunControlUnavailable() : await fallbackForUnavailableExecutionRunControl(params);
    } catch (error) {
        if (!isFallbackSafeExecutionRunRpcError(error)) {
            throw error;
        }
        return toExecutionRunFallbackExhaustedError(error, classifyExecutionRunRpcFallback(error)!);
    }
}

export { isExecutionRunTerminalStatus } from '@happier-dev/protocol/execution/runs/waitForTerminal';

export async function startExecutionRun(
    params: ExecutionRunStartRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    try {
        const result = await callExecutionRunRpc({
            ...params,
            methodSuffix: params.externalAction && readRecord(params.request).intent === 'side_question'
                ? SESSION_RPC_METHODS.SIDE_QUESTION_START_V1 : SESSION_RPC_METHODS.EXECUTION_RUN_START,
            executionRunStart: true,
            transportTimeoutMs: null,
        });
        // A typed refusal from the exact receiver already settled this Start.
        if (result.ok || result.failureCause || carriesTypedStartRefusal(result)
            || !isFallbackSafeExecutionRunServiceError(result)) return result;
        return executionRunStartUnavailable(
            readExecutionRunStartRunCreation(result.details),
            classifyExecutionRunServiceFallback(result) ?? 'execution_run_not_allowed',
        );
    } catch (error) {
        const disposition = readRpcRequestDisposition(error);
        if (disposition === 'notSent') {
            const refusal = readConfirmedRpcForbiddenFailure(error, disposition);
            if (refusal) return projectExecutionRunStartRpcRefusal(refusal);
        }
        const runCreation = disposition === 'notSent'
            ? 'noRunCreated'
            : 'outcomeUnknown';
        if (runCreation === 'outcomeUnknown' && isExecutionRunStartResponseTimeout(error)) {
            // A run marker is diagnostic evidence, never a durable receipt: a lost
            // start response stays ambiguous and the caller owns any fresh attempt.
            return {
                ok: false,
                code: 'execution_run_start_ambiguous',
                message: 'Execution run start response timed out; accepted outcome is unknown',
                details: withExecutionRunStartFailureDetails(undefined, 'outcomeUnknown'),
            };
        }
        if (!isFallbackSafeExecutionRunRpcError(error)) {
            if ((typeof error === 'object' && error !== null) || typeof error === 'function') {
                let detailsAttached = false;
                try {
                    Object.defineProperty(error, 'details', {
                        configurable: true,
                        value: withExecutionRunStartFailureDetails(
                            (error as { details?: unknown }).details,
                            runCreation,
                        ),
                    });
                    detailsAttached = true;
                } catch {
                    // Fall through to a preserving wrapper for frozen/non-extensible values.
                }
                if (detailsAttached) throw error;
            }
            throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), {
                cause: error,
                details: withExecutionRunStartFailureDetails(undefined, runCreation),
            });
        }
        return executionRunStartUnavailable(runCreation, classifyExecutionRunRpcFallback(error) ?? 'execution_run_not_allowed');
    }
}

export async function listExecutionRuns(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown; skipLiveRpc?: boolean }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    params.signal?.throwIfAborted();
    const request = ExecutionRunListRequestSchema.parse(params.request);

    if (params.skipLiveRpc === true) {
        const fallback = await buildExecutionRunListFallbackRuns({ ...params, request });
        if (fallback.runs.length > 0) {
            return {
                ok: true,
                data: { runs: fallback.runs },
            };
        }

        return {
            ok: false,
            code: 'execution_run_target_unavailable',
            message: 'Execution run list unavailable',
        };
    }

    try {
        const result = await callExecutionRunRpc({
            ...params,
            methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_LIST,
            request,
        });
        if (!result.ok) {
            if (!isFallbackSafeExecutionRunServiceError(result)) {
                return result;
            }

            const fallback = await buildExecutionRunListFallbackRuns({ ...params, request });
            if (fallback.runs.length > 0) {
                return {
                    ok: true,
                    data: { runs: fallback.runs },
                };
            }

            const fallbackExhaustedCode = classifyExecutionRunServiceFallback(result);
            return fallbackExhaustedCode
                ? toExecutionRunFallbackExhaustedError(result.message, fallbackExhaustedCode)
                : result;
        }

        const parsed = ExecutionRunListResponseSchema.safeParse(result.data);
        if (!parsed.success) {
            return {
                ok: false,
                code: 'execution_run_invalid_response',
                message: 'Invalid execution run list response',
            };
        }

        // The Session runner owns this Session's Runs (live and retained) and
        // writes their markers; markers answer only when that owner cannot.
        return {
            ok: true,
            data: {
                ...parsed.data,
                runs: applyExecutionRunListRequest(parsed.data.runs, request),
            },
        };
    } catch (error) {
        if (!isFallbackSafeExecutionRunRpcError(error)) {
            throw error;
        }

        const fallback = await buildExecutionRunListFallbackRuns({ ...params, request });
        if (fallback.runs.length > 0) {
            return {
                ok: true,
                data: { runs: fallback.runs },
            };
        }

        return toExecutionRunFallbackExhaustedError(
            error,
            classifyExecutionRunRpcFallback(error) ?? 'execution_run_target_unavailable',
        );
    }
}

export async function getExecutionRun(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    params.signal?.throwIfAborted();
    const request = ExecutionRunGetRequestSchema.parse(params.request);

    try {
        const result = await callExecutionRunRpc({
            ...params,
            methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_GET,
            ...(request.waitForOutput || request.waitForInputId ? { transportTimeoutMs: null } : {}),
        });
        if (result.ok) {
            const parsed = ExecutionRunGetResponseSchema.safeParse(result.data);
            if (!parsed.success) {
                return {
                    ok: false,
                    code: 'execution_run_invalid_response',
                    message: 'Invalid execution run get response',
                };
            }
            return {
                ok: true,
                data: parsed.data,
            };
        }
        if (!isFallbackSafeExecutionRunServiceError(result)) {
            return result;
        }

        const fallback = await buildExecutionRunGetFallback({ ...params, request });
        if (!fallback.ok) {
            return result;
        }
        if (!fallback.data) {
            const fallbackExhaustedCode = classifyExecutionRunServiceFallback(result);
            return fallbackExhaustedCode
                ? toExecutionRunFallbackExhaustedError(result.message, fallbackExhaustedCode)
                : executionRunNotFound();
        }

        return {
            ok: true,
            data: ExecutionRunGetResponseSchema.parse(fallback.data),
        };
    } catch (error) {
        if (!isFallbackSafeExecutionRunRpcError(error)) {
            throw error;
        }

        const fallback = await buildExecutionRunGetFallback({ ...params, request });
        if (!fallback.ok) {
            return toExecutionRunFallbackExhaustedError(
                error,
                classifyExecutionRunRpcFallback(error) ?? 'execution_run_target_unavailable',
            );
        }
        if (!fallback.data) {
            return toExecutionRunFallbackExhaustedError(
                error,
                classifyExecutionRunRpcFallback(error) ?? 'execution_run_target_unavailable',
            );
        }

        return {
            ok: true,
            data: ExecutionRunGetResponseSchema.parse(fallback.data),
        };
    }
}

export async function sendExecutionRunMessage(
    params: ExecutionRunStartRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    if (params.request && typeof params.request === 'object'
        && 'sessionId' in params.request && params.request.sessionId === params.sessionId
        && 'resume' in params.request && params.request.resume === true) {
        return await callExecutionRunControlRpc({
            ...params,
            methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_SEND,
            transportTimeoutMs: null,
        });
    }
    const refusal = refuseExecutionRunSendV1('not_continuing');
    return { ok: false, code: refusal.errorCode, message: refusal.error };
}

export async function stopExecutionRun(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: params.externalAction && readRecord(params.request).sideQuestion === true
            ? SESSION_RPC_METHODS.SIDE_QUESTION_STOP_V1 : SESSION_RPC_METHODS.EXECUTION_RUN_STOP,
        transportTimeoutMs: null,
    });
}

export async function executeExecutionRunAction(
    params: ExecutionRunStartRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: params.externalAction && readRecord(params.request).actionId === SIDE_QUESTION_PROMOTE_ACTION_ID
            ? SESSION_RPC_METHODS.SIDE_QUESTION_PROMOTE_V1 : SESSION_RPC_METHODS.EXECUTION_RUN_ACTION,
        transportTimeoutMs: null,
    });
}

export async function ensureExecutionRun(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE,
        transportTimeoutMs: null,
    });
}

export async function ensureOrStartExecutionRun(
    params: ExecutionRunTurnRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_ENSURE_OR_START,
        executionRunStart: readExecutionRunRequestRunId(params.request) === null,
        transportTimeoutMs: null,
    });
}

export async function startExecutionRunStream(
    params: ExecutionRunTurnRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_START,
        transportTimeoutMs: null,
    });
}

export async function readExecutionRunStream(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_READ,
        ...(isRecord(params.request) && params.request.waitForEvents === true ? { transportTimeoutMs: null } : {}),
    });
}

export async function cancelExecutionRunStream(
    params: ExecutionRunRpcContext & Readonly<{ request: unknown }>,
): Promise<ExecutionRunServiceResult<unknown>> {
    return await callExecutionRunControlRpc({
        ...params,
        methodSuffix: SESSION_RPC_METHODS.EXECUTION_RUN_STREAM_CANCEL,
        transportTimeoutMs: null,
    });
}

type ExecutionRunWaitRequest = Readonly<{
    runId: string;
    timeoutMs: number | null;
    signal?: AbortSignal;
    condition?: ExecutionRunWaitCondition;
    after?: ExecutionRunGetResponse;
    onSnapshot?: (snapshot: ExecutionRunGetResponse) => void | Promise<void>;
}>;

type ExecutionRunWaitContext = (ExecutionRunRpcContext | Readonly<{
    credentials: StoredCredentials;
    machineId: string;
    serverUrl?: string;
    authorityCeiling?: 'account_automation';
}>) & Readonly<{
    /** Existing local Session or same-Machine transport for the exact Run scope. */
    invokeWait?: (request: unknown, signal?: AbortSignal) => Promise<unknown>;
}>;

export function projectTerminalExecutionRunWaitResult(data: unknown): WaitForExecutionRunResult | null {
    if (!isRecord(data) || !isRecord(data.run) || !isExecutionRunTerminalStatus(data.run.status)) {
        return null;
    }
    return {
        ok: true,
        status: data.run.status,
        result: data,
    };
}

async function readExecutionRunWaitCompatibilitySnapshot(
    params: ExecutionRunRpcContext & ExecutionRunWaitRequest,
): Promise<WaitForExecutionRunResult | null> {
    const snapshot = await getExecutionRun({
        ...params,
        request: ExecutionRunGetRequestSchema.parse({
            runId: params.runId,
            includeStructured: true,
        }),
    });
    return snapshot.ok ? projectTerminalExecutionRunWaitResult(snapshot.data) : snapshot;
}

export async function waitForExecutionRun(
    params: ExecutionRunWaitContext & ExecutionRunWaitRequest,
): Promise<WaitForExecutionRunResult> {
    const observationTimeoutMs = normalizeExecutionRunWaitTimeoutMs(
        params.timeoutMs === null ? null : params.timeoutMs / 1_000,
    );
    const request = {
        runId: params.runId,
        ...(params.onSnapshot ? { condition: 'change' as const } : params.condition ? { condition: params.condition } : {}),
        ...(observationTimeoutMs === null
            ? {}
            : { timeoutSeconds: Math.max(1, Math.ceil(observationTimeoutMs / 1_000)) }),
    };
    const deadlineAtMs = observationTimeoutMs === null ? null : Date.now() + observationTimeoutMs;
    const deadlineAbort = deadlineAtMs === null ? null : new AbortController();
    const signal = deadlineAbort
        ? params.signal ? AbortSignal.any([params.signal, deadlineAbort.signal]) : deadlineAbort.signal
        : params.signal;
    const observedParams = { ...params, signal };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const armDeadline = () => {
        if (deadlineAtMs === null) return;
        // The authored observation budget includes offline time and output
        // backpressure. Chunk only at Node's timer boundary, never cap it.
        timer = setTimeout(() => {
            if (Date.now() < deadlineAtMs) { armDeadline(); return; }
            deadlineAbort?.abort(new DOMException('Execution-run observation deadline reached', 'TimeoutError'));
        }, Math.min(2_147_483_647, Math.max(0, deadlineAtMs - Date.now())));
    };
    let after = params.after;
    let snapshotDelivery: Promise<void> = Promise.resolve();
    const readRequest = async () => {
        // A reconnect must not bypass output backpressure from the previous
        // connection's accepted snapshot.
        await snapshotDelivery;
        signal?.throwIfAborted();
        const current = { ...request, ...(after ? { after } : {}) };
        if (deadlineAtMs === null) return current;
        const remainingMs = deadlineAtMs - Date.now();
        // The remaining budget never grants a reconnect a fresh lifetime.
        // The wire retains its one-second quantum; the caller signal carries
        // the precise containing deadline, including a fractional second.
        return { ...current, timeoutSeconds: Math.max(1, Math.ceil(remainingMs / 1_000)) };
    };
    try {
        armDeadline();
        let waitedPayload: unknown;
        try {
            const reattachOnReconnect = { readRequest, ...(params.onSnapshot ? {
                    onResult: async (raw: unknown) => {
                        signal?.throwIfAborted();
                        const parsed = ExecutionRunWaitResultSchema.safeParse(raw);
                        if (!parsed.success || !parsed.data.ok || !('disposition' in parsed.data) || parsed.data.disposition !== 'snapshot') return true;
                        // State snapshots are refreshable; reconnect recovers current state,
                        // not every transient event missed while disconnected.
                        after = parsed.data.result;
                        snapshotDelivery = Promise.resolve(params.onSnapshot!(after));
                        await snapshotDelivery;
                        return false;
                    },
                } : {}) };
            // Both transports consume the same observer and reconnect/output
            // budget. Detached reads stay on the admitted exact Machine.
            waitedPayload = observedParams.invokeWait
                ? await readRpcObservation({ request, signal, observation: reattachOnReconnect,
                    read: request => observedParams.invokeWait!(request, signal) })
                : 'machineId' in observedParams
                ? await callExactMachineRpc({ ...observedParams,
                    method: SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, request, timeoutMs: null, reattachOnReconnect })
                : await callSessionRpc({ ...observedParams,
                    method: `${observedParams.sessionId}:${SESSION_RPC_METHODS.EXECUTION_RUN_WAIT}`,
                    request, timeoutMs: null, reattachOnReconnect });
        } catch (error) {
            signal?.throwIfAborted();
            const fallbackCode = classifyExecutionRunRpcFallback(error);
            if (!fallbackCode) throw error;
            if (params.condition || params.onSnapshot) return { ok: false, code: fallbackCode };
            if ('machineId' in observedParams || observedParams.invokeWait) return { ok: false, code: fallbackCode };
            const fallback = await readExecutionRunWaitCompatibilitySnapshot(observedParams);
            return fallback ?? {
                ok: false,
                code: fallbackCode,
                message: error instanceof Error ? error.message : String(error),
            };
        }
        const waited = ExecutionRunWaitResultSchema.safeParse(waitedPayload);
        if (waited.success) {
            const value = waited.data;
            if (value.ok) {
                const condition = params.onSnapshot ? 'change' : params.condition ?? 'terminal';
                const disposition = 'disposition' in value ? value.disposition : 'terminal';
                const matchesRequest = disposition === 'observation_timeout'
                    || condition === disposition
                    || condition === 'change' && disposition === 'snapshot'
                    || condition === 'needs_attention' && !('disposition' in value)
                        && executionRunAttentionWaitEndsAtTerminal(value.result, observationTimeoutMs)
                    || condition === 'terminal_or_needs_attention' && (disposition === 'terminal' || disposition === 'needs_attention');
                if (!matchesRequest) return { ok: false, code: 'execution_run_wait_result_invalid',
                    message: 'Execution run wait response does not match the requested condition' };
            }
            return waited.data;
        }
        const normalized = normalizeExecutionRunRpcPayload(waitedPayload);
        if (!normalized.ok) {
            // RPC admission/Action failures are transport envelopes, not wait
            // observations. Preserve their canonical service error just as the
            // other execution-run reads do; only successes use the strict wait schema.
            const fallbackCode = classifyExecutionRunServiceFallback(normalized);
            const failure = fallbackCode ? { ...normalized, code: fallbackCode } : normalized;
            if (!('machineId' in observedParams) && !observedParams.invokeWait
                && !params.condition && !params.onSnapshot && isFallbackSafeExecutionRunServiceError(normalized)) {
                return await readExecutionRunWaitCompatibilitySnapshot(observedParams) ?? failure;
            }
            return failure;
        }
        return {
            ok: false,
            code: 'execution_run_wait_result_invalid',
            message: 'Execution run wait returned an invalid result',
        };
    } catch (error) {
        params.signal?.throwIfAborted();
        if (deadlineAbort?.signal.aborted) {
            // No current readable owner fact is available. Do not invent a Run
            // status or reconnect/get after this observation has ended.
            return { ok: false, code: 'observation_timeout', message: 'Execution-run observation deadline reached' };
        }
        throw error;
    } finally { if (timer !== undefined) clearTimeout(timer); }
}

/** Passive snapshots from the same supervised execution wait RPC; cancellation ends observation only. */
export async function watchExecutionRun(params: ExecutionRunWaitContext & ExecutionRunWaitRequest & Readonly<{
    onSnapshot: (snapshot: ExecutionRunGetResponse) => void | Promise<void>;
}>): Promise<WaitForExecutionRunResult> {
    return await waitForExecutionRun(params);
}
