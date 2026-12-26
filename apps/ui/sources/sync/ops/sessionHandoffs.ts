import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import { type ActionExecuteFailure, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { projectExternalActionRequesterInvocationV1, type ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { sameStrictJsonValue } from '@happier-dev/protocol/json/strictJsonValue';
import { SessionHandoffStartResponseSchema, SessionHandoffActionResultV1Schema, SessionHandoffStatusSchema, type SessionHandoffStartResponse, type SessionHandoffActionResultV1 } from '@happier-dev/protocol/sessions/control/handoff/handoffSchemas';
import { HandoffTargetReplacementPreflightResultV1Schema, SessionHandoffWorkspaceEndpointsHandbackV1Schema, type HandoffWorkspaceActionV1, type SessionHandoffWorkspaceEndpointsSettledV1 } from '@happier-dev/protocol/sessions/control/handoff/workspaceSyncSchemas';
import type { SessionHandoffStatus } from '@happier-dev/protocol/sessions/control/handoff/handoffStatus';
import type { SessionHandoffStorageMode } from '@happier-dev/protocol/sessions/control/handoff/handoffTypes';
import { resolveSessionHandoffSourceMachine } from '@happier-dev/protocol/sessions/control/handoff/resolveSourceMachine';
import { HandoffTargetReplacementApprovalV1Schema, sameHandoffTargetReplacementApproval, type HandoffTargetReplacementApprovalV1 } from '@happier-dev/protocol/sessions/control/handoff/handoffTargetReplacementApprovalV1';
import type { ActionExecutorContext, ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { projectExternalActionHandoffAdmissionV1 } from '@happier-dev/protocol/actions/externalActionApi';
import { RPC_METHODS } from '@happier-dev/protocol/rpc';
import { isRpcMethodNotAvailableError, isRpcMethodNotFoundError, readRpcErrorCode } from '@happier-dev/protocol/rpcErrors';
import { v4 as uuidv4 } from 'uuid';

import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import { createRpcCallError } from '@/sync/runtime/rpcErrors';
import { storage } from '@/sync/domains/state/storage';
import {
    readSessionTargetOwnerMetadataFromState,
    resolveMachineControlTargetForSessionFromState,
} from '@/sync/domains/session/resolveMachineTargetForSessionFromState';
import { captureLazyActionAccountContext } from './actions/actionAccountContext';
import { readCarriedReview } from './actions/executeMachineActionAtDaemon';
import { bindPresentUserActionConfirmation } from './actions/presentUserConfirmation';
import { executeOriginalAccountMachineAction } from '@/sync/api/externalActionAccountTransport';
import { getActiveServerSnapshot } from '@/sync/domains/server/serverProfiles';

/** UI-side request/status adapter. The daemon owns all handoff phases, retries and recovery. */
type HandoffErrorResult = Readonly<Omit<ActionExecuteFailure, 'error'> & { errorMessage: string; handoffId?: string; status?: SessionHandoffStatus; recovery?: unknown }>;

/**
 * Source transcript storage is deliberately absent: the source daemon derives it
 * from the owner metadata it loads, before it stops or exports anything, so the
 * client neither proves nor stamps that authority on the request.
 */
export type StartSessionHandoffOptions = Readonly<{
    sessionId: string; sourceMachineId?: string | null; targetMachineId: string; targetPath?: string; serverId?: string | null;
    targetSessionStorageMode?: SessionHandoffStorageMode;
    stateTransfer?: 'transfer' | 'existing';
    workspaceAction?: HandoffWorkspaceActionV1;
    actionRequestId?: string | null;
    handoffTargetReplacementApproval?: HandoffTargetReplacementApprovalV1 | null;
    handoffTargetReplacementApprovalReceiptId?: string | null;
    handoffTargetReplacementApprovalActionInput?: unknown;
    signal?: AbortSignal;
}>;
export type StartSessionHandoffResult = Readonly<{ ok: true; result: SessionHandoffActionResultV1 }> | HandoffErrorResult;

export type PreflightWorkspaceDestinationReplacementOptions = Readonly<{
    targetMachineId: string;
    targetPath: string;
    serverId: string;
    operationId: string;
    workspaceAction: HandoffWorkspaceActionV1;
    /** Explicit for callers whose mode is not expressed as a handoff workspace action. */
    activatesExactMirror?: boolean;
    /** Present for direct Project linking, which has no Session and no handoff workspace action. */
    destinationIntent?: 'use_existing' | 'materialize_from_source_workspace';
    replaceRelationshipId?: string;
    signal?: AbortSignal;
}>;

type SessionHandoffTargetReplacementApprovalPreflightResult = Awaited<ReturnType<NonNullable<
    ActionExecutorDeps['sessionHandoffTargetReplacementApprovalPreflight']
>>>;

function normalizeId(value: unknown): string { return typeof value === 'string' ? value.trim() : String(value ?? '').trim(); }

function readError(raw: unknown): HandoffErrorResult | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    if (!(raw instanceof Error && readRpcErrorCode(raw)) && record.ok !== false && typeof record.error !== 'string') return null;
    const status = SessionHandoffStatusSchema.safeParse(record.status);
    const handoffId = normalizeId(record.handoffId) || (status.success ? status.data.handoffId : '');
    const errorCode = (raw instanceof Error ? readRpcErrorCode(raw) : null) || normalizeId(record.errorCode)
        || normalizeId(record.code)
        || (normalizeId(record.error).includes('workspace_sync_update_required') ? 'workspace_sync_update_required' : '')
        || 'UNEXPECTED';
    const { error, ...failure } = readActionFailureEnvelope({ ...record, ok: false, errorCode,
        error: raw instanceof Error ? raw.message : normalizeId(record.error) || normalizeId(record.errorMessage) || errorCode })!;
    return { ...failure, errorMessage: error, ...(handoffId ? { handoffId } : {}), ...(status.success ? { status: status.data } : {}), ...(record.recovery !== undefined ? { recovery: record.recovery } : {}) };
}

function unwrap(raw: unknown): unknown {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const record = raw as Record<string, unknown>;
    return record.ok === true && 'result' in record ? record.result : raw;
}

/**
 * Another person's computer asks again before it replaces files in the target folder. The person has just answered
 * exactly that question here, so the App repeats the answer. Returns the review it answers, or null for any other
 * question: another folder, a folder that was replaced by a new one, another request, or one thing more.
 */
function readAlreadyConfirmedReplacementReview(result: ActionExecuteResult, input: unknown,
    confirmed: HandoffTargetReplacementApprovalV1 | null | undefined): string | null {
    if (result.ok || result.errorCode !== 'action_interactive_review_required' || !confirmed) return null;
    const review = readCarriedReview(result);
    if (!review) return null;
    const { actionId, actionArgs, summary: _summary, handoffTargetReplacementApproval, ...anythingElse } = review.preview as Record<string, unknown>;
    const asked = HandoffTargetReplacementApprovalV1Schema.safeParse(handoffTargetReplacementApproval);
    return asked.success && sameHandoffTargetReplacementApproval(asked.data, confirmed)
        && actionId === 'session.handoff' && Object.keys(anythingElse).length === 0
        && sameStrictJsonValue(actionArgs, input) && sameStrictJsonValue(review.actionArgs, input)
        ? review.reviewDigest : null;
}

async function requestCoordinator(options: StartSessionHandoffOptions): Promise<unknown> {
    const serverId = normalizeId(options.serverId);
    const target = serverId ? { sessionId: options.sessionId, serverId } : options.sessionId;
    const state = storage.getState();
    const source = resolveSessionHandoffSourceMachine(readSessionTargetOwnerMetadataFromState(state, target), () =>
        normalizeId(options.sourceMachineId) || resolveMachineControlTargetForSessionFromState(state, target)?.machineId || null);
    if (!source.ok) return { ok: false, errorCode: source.error, error: `${source.error}:${source.reason}` };
    const machineId = source.sourceMachineId;
    if (!machineId) return { ok: false, errorCode: 'machine_not_found', error: 'No reachable source machine target found for session handoff' };
    const requestId = normalizeId(options.actionRequestId) || uuidv4();
    try {
        const payload = {
            sessionId: options.sessionId,
            targetMachineId: normalizeId(options.targetMachineId),
            ...(options.targetPath ? { targetPath: options.targetPath } : {}),
            ...(options.targetSessionStorageMode ? { targetSessionStorageMode: options.targetSessionStorageMode } : {}),
            ...(options.stateTransfer ? { stateTransfer: options.stateTransfer } : {}),
            ...(options.workspaceAction ? { workspaceAction: options.workspaceAction } : {}),
            ...(normalizeId(options.actionRequestId) ? { actionRequestId: normalizeId(options.actionRequestId) } : {}),
            ...(options.handoffTargetReplacementApproval
                ? {
                    handoffTargetReplacementApproval: options.handoffTargetReplacementApproval,
                    ...(options.handoffTargetReplacementApprovalActionInput !== undefined
                        ? { handoffTargetReplacementApprovalActionInput: options.handoffTargetReplacementApprovalActionInput } : {}),
                }
                : {}),
            ...(normalizeId(options.handoffTargetReplacementApprovalReceiptId) ? {
                handoffTargetReplacementApprovalReceiptId: normalizeId(options.handoffTargetReplacementApprovalReceiptId),
            } : {}),
            ...(normalizeId(options.serverId) ? { accountServerId: normalizeId(options.serverId) } : {}),
        };
        const account = await captureLazyActionAccountContext(normalizeId(options.serverId) || getActiveServerSnapshot().serverId, options.signal);
        try {
            const send = (invocation?: ExternalActionRequesterInvocationV1) => executeOriginalAccountMachineAction({ account,
                actionId: 'session.handoff', machineId, requestId,
                input: payload, handoffAdmission: projectExternalActionHandoffAdmissionV1({
                    actionId: 'session.handoff', input: payload, sourceMachineId: machineId }),
                foreignTargetOnly: true, ...(invocation ? { invocation } : {}), ...(options.signal ? { signal: options.signal } : {}),
            });
            const requesterResult = await send();
            if (requesterResult) {
                const input = getActionSpec('session.handoff').inputSchema.safeParse(payload);
                const reviewDigest = input.success
                    ? readAlreadyConfirmedReplacementReview(requesterResult, input.data, options.handoffTargetReplacementApproval) : null;
                if (!reviewDigest) return requesterResult;
                const context: ActionExecutorContext = { surface: 'ui', authority: 'present_user', actionCaller: { kind: 'host' },
                    runtimeAccountId: account.accountId, serverId: account.serverId, serverIdentityId: account.serverIdentityId,
                    actionRequestId: requestId, externalActionTarget: { kind: 'machine', machineId } };
                const invocation = projectExternalActionRequesterInvocationV1({ actionId: 'session.handoff', account,
                    target: { kind: 'machine', machineId },
                    context: bindPresentUserActionConfirmation('session.handoff', input.data, context, reviewDigest) });
                return invocation ? await send(invocation) ?? requesterResult : requesterResult;
            }
            return await machineRpcWithServerScope<unknown, unknown>({
                machineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_START_V3, payload, requestId,
                serverId: normalizeId(options.serverId) || null,
                ...(options.signal ? { signal: options.signal } : {}),
                // Only an authored kept-synced copy returns here once after its target capture; this App
                // writes the pair to its own Account and the same operation continues. A one-time copy
                // or plain Handoff carries no continuation, so its ordinary issued-method retry is unchanged.
                ...(options.workspaceAction?.kind === 'create_relationship' ? { onContinuation: async (value: unknown) => {
                    const handback = SessionHandoffWorkspaceEndpointsHandbackV1Schema.parse(value);
                    // Write only the pair this App asked for: the Machine it called and the target it named.
                    if (handback.sourceMachineId !== machineId || handback.targetMachineId !== payload.targetMachineId) {
                        throw createRpcCallError({ error: 'The App settled a different workspace pair', errorCode: 'workspace_ref_not_ready' });
                    }
                    const { createUiProjectAccountRowsClient } = await import('@/sync/api/projects/projectAccountRowsClient');
                    const { source, target } = await createUiProjectAccountRowsClient(account).commitHandoffWorkspaceEndpoints({
                        serverId: handback.serverId, sourceMachineId: handback.sourceMachineId, sourceRootPath: handback.sourceRootPath,
                        sourceWorkspaceRefId: handback.sourceWorkspaceRefId, targetMachineId: handback.targetMachineId,
                        targetRootPath: handback.targetRootPath, targetWorkspaceRefId: handback.targetWorkspaceRefId,
                    }, options.signal);
                    return { sourceWorkspaceRefId: source.id, targetWorkspaceRefId: target.id } satisfies SessionHandoffWorkspaceEndpointsSettledV1;
                } } : {}),
            });
        } finally { account.dispose(); }
    } catch (error) {
        if (options.stateTransfer === 'existing'
            && (isRpcMethodNotAvailableError(error) || isRpcMethodNotFoundError(error))) {
            return {
                ok: false,
                errorCode: 'handoff_existing_state_update_required',
                error: 'Existing-state handoff requires a newer daemon',
            };
        }
        if (options.workspaceAction && options.workspaceAction.kind !== 'none'
            && (isRpcMethodNotAvailableError(error) || isRpcMethodNotFoundError(error))) {
            return {
                ok: false,
                errorCode: 'workspace_sync_update_required',
                error: 'Workspace sync requires a newer daemon',
            };
        }
        throw error;
    }
}

export function normalizeSessionHandoffStartResponse(raw: unknown): unknown { return unwrap(raw); }
export function normalizePrepareTargetResponseCandidate(raw: unknown): Record<string, unknown> | null { return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null; }

/**
 * Target-daemon inspection used by the Action approval corridor before a
 * destination-choosing operation starts. Handoff expresses its destination
 * through a workspace action; direct Project linking has no Session and states
 * its destination intent and mode explicitly.
 */
export async function preflightWorkspaceDestinationReplacement(
    options: PreflightWorkspaceDestinationReplacementOptions,
): Promise<SessionHandoffTargetReplacementApprovalPreflightResult> {
    const handoffChoosesDestination = options.workspaceAction.kind === 'copy_once'
        || options.workspaceAction.kind === 'create_relationship';
    if (!handoffChoosesDestination && options.destinationIntent === undefined) {
        return { type: 'not_required' };
    }
    const machineId = normalizeId(options.targetMachineId);
    const targetPath = normalizeId(options.targetPath);
    const serverId = normalizeId(options.serverId);
    const operationId = normalizeId(options.operationId);
    if (!machineId || !targetPath || !serverId || !operationId) {
        return { type: 'error', result: { ok: false, errorCode: 'invalid_input', error: 'invalid_input' } };
    }
    try {
        const raw = await machineRpcWithServerScope({
            machineId,
            serverId,
            method: RPC_METHODS.DAEMON_WORKSPACE_SYNC_TARGET_REPLACEMENT_PREFLIGHT,
            payload: {
                v: 1,
                serverId,
                machineId,
                operationId,
                targetPath,
                ...((options.activatesExactMirror
                    ?? (options.workspaceAction.kind === 'create_relationship'
                        && options.workspaceAction.mode === 'mirror_exactly'))
                    ? { activatesExactMirror: true }
                    : {}),
                ...(options.destinationIntent ? { destinationIntent: options.destinationIntent } : {}),
                ...(options.replaceRelationshipId ? { replaceRelationshipId: options.replaceRelationshipId } : {}),
            },
            ...(options.signal ? { signal: options.signal } : {}),
        });
        const refusal = readError(raw);
        if (refusal) return { type: 'error', result: { ok: false, errorCode: refusal.errorCode, error: refusal.errorMessage,
            ...(refusal.failureCause === undefined ? {} : { failureCause: refusal.failureCause }),
            ...(refusal.requestId === undefined ? {} : { requestId: refusal.requestId }),
            ...(refusal.effectAttempted === undefined ? {} : { effectAttempted: refusal.effectAttempted }) } };
        const parsed = HandoffTargetReplacementPreflightResultV1Schema.safeParse(raw);
        return parsed.success ? parsed.data : { type: 'error', result: { ok: false,
            errorCode: 'invalid_response', error: 'Workspace target returned an invalid preflight response' } };
    } catch (error) {
        if (options.signal?.aborted) return { type: 'error', result: { ok: false, errorCode: 'cancelled', error: 'cancelled' } };
        if (isRpcMethodNotAvailableError(error) || isRpcMethodNotFoundError(error)) {
            return { type: 'error', result: { ok: false, errorCode: 'workspace_sync_update_required',
                error: 'Workspace target preflight requires a newer daemon' } };
        }
        const refusal = readError(error);
        const errorCode = refusal?.errorCode ?? readRpcErrorCode(error) ?? 'target_unavailable';
        return { type: 'error', result: { ok: false, errorCode, error: refusal?.errorMessage ?? (error instanceof Error ? error.message : errorCode),
            ...(refusal?.failureCause === undefined ? {} : { failureCause: refusal.failureCause }),
            ...(refusal?.requestId === undefined ? {} : { requestId: refusal.requestId }),
            ...(refusal?.effectAttempted === undefined ? {} : { effectAttempted: refusal.effectAttempted }) } };
    }
}

export async function startSessionHandoff(options: StartSessionHandoffOptions): Promise<StartSessionHandoffResult> {
    let response: unknown;
    try {
        response = await requestCoordinator(options);
    } catch (error) {
        return readError(error) ?? { ok: false, errorCode: 'UNEXPECTED', errorMessage: error instanceof Error ? error.message : 'Failed to start session handoff' };
    }
    const raw = unwrap(response);
    const error = readError(raw); if (error) return error;
    const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
    const status = SessionHandoffStatusSchema.safeParse(record?.status);
    const handoffId = normalizeId(record?.handoffId) || (status.success ? status.data.handoffId : '');
    const terminalResult = SessionHandoffActionResultV1Schema.safeParse({
        handoffId,
        ...(status.success ? { status: status.data } : {}),
        ...(record && Object.prototype.hasOwnProperty.call(record, 'workspace') ? { workspace: record.workspace } : {}),
        ...(record && Object.prototype.hasOwnProperty.call(record, 'warning') ? { warning: record.warning } : {}),
    });
    if (terminalResult.success) return { ok: true, result: terminalResult.data };

    // Retain parsing of the richer start response only to distinguish a
    // genuinely valid predecessor response from malformed daemon output.
    const legacyStart = SessionHandoffStartResponseSchema.safeParse(raw);
    if (legacyStart.success) {
        if (options.workspaceAction && options.workspaceAction.kind !== 'none') {
            return {
                ok: false,
                errorCode: 'workspace_sync_update_required',
                errorMessage: 'Workspace sync requires a newer daemon',
            };
        }
        return {
            ok: true,
            result: {
                handoffId: legacyStart.data.handoffId,
                status: legacyStart.data.status,
                workspace: { kind: 'none' },
            },
        };
    }
    return { ok: false, errorCode: 'UNEXPECTED', errorMessage: 'Unsupported session handoff response from daemon' };
}

export async function getSessionHandoffStatus(params: Readonly<{ machineId: string; handoffId: string; serverId?: string | null }>): Promise<Readonly<{ ok: true; status: SessionHandoffStatus }> | HandoffErrorResult> {
    try {
        const raw = await machineRpcWithServerScope<unknown, unknown>({ machineId: params.machineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_STATUS_GET_V3, payload: { handoffId: params.handoffId }, serverId: normalizeId(params.serverId) || null });
        const error = readError(raw); if (error) return error;
        const status = SessionHandoffStatusSchema.safeParse((raw as Record<string, unknown> | null)?.status ?? raw);
        return status.success ? { ok: true, status: status.data } : { ok: false, errorCode: 'UNEXPECTED', errorMessage: 'Unsupported session handoff status from daemon' };
    } catch (error) { return readError(error) ?? { ok: false, errorCode: 'UNEXPECTED', errorMessage: error instanceof Error ? error.message : 'Failed to read session handoff status' }; }
}

export async function cancelSessionHandoff(params: Readonly<{ machineId: string; handoffId: string; reason?: string; serverId?: string | null }>): Promise<Readonly<{ ok: true; status?: SessionHandoffStatus }> | HandoffErrorResult> {
    try {
        const raw = await machineRpcWithServerScope<unknown, unknown>({ machineId: params.machineId, method: RPC_METHODS.DAEMON_SESSION_HANDOFF_ABORT_V3, payload: { handoffId: params.handoffId, reason: params.reason ?? 'user_cancelled' }, serverId: normalizeId(params.serverId) || null });
        const error = readError(raw); if (error) return error;
        const status = SessionHandoffStatusSchema.safeParse((raw as Record<string, unknown> | null)?.status);
        return { ok: true, ...(status.success ? { status: status.data } : {}) };
    } catch (error) { return readError(error) ?? { ok: false, errorCode: 'UNEXPECTED', errorMessage: error instanceof Error ? error.message : 'Failed to cancel session handoff' }; }
}
