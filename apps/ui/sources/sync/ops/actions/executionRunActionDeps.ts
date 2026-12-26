import { isReviewRunStartActionIdV1, REVIEW_NEW_ROUND_ACTION_ID_V1, SIDE_QUESTION_PROMOTE_ACTION_ID } from '@happier-dev/protocol/actions/actionIds';
import { bringsPersonSignInToFullMachineV1 } from '@happier-dev/protocol/actions/actionSpecs';
import { isPresentUserHostInvocation } from '@happier-dev/protocol/actions/invocationAuthority';
import { describeExecutionRunTransportNextStep, startsSessionRunOnPersonsAccountV1 } from '@happier-dev/protocol/execution/runs/runPrimitives';
import { ExecutionRunGetRequestSchema, ExecutionRunGetResponseSchema, withExecutionRunStartFailureDetails, type ExecutionRunGetResponse } from '@happier-dev/protocol/execution/runs/responseSchemas';
import { ActionExecuteFailureSchema } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import type { ActionExecutorDeps } from '@happier-dev/protocol/actions/executor/types';
import { RPC_METHODS, SESSION_RPC_METHODS } from '@happier-dev/protocol/rpc';
import { readRecord } from '@happier-dev/protocol/inputs/inputRecords';

import { machineCapabilitiesDescribe } from '@/sync/ops/capabilities';
import { readExecutionRunProtocolV2Support } from '@happier-dev/protocol/execution/runs/protocolSupport';
import { readMachineControlTargetForSession } from '@/sync/ops/sessionMachineTarget';
import {
    isSessionRunHostAbsentFailure,
    sessionExecutionRunAction,
    sessionExecutionRunCancelTurn,
    sessionExecutionRunEnsure,
    sessionExecutionRunGet,
    sessionExecutionRunList,
    sessionExecutionRunSend,
    sessionExecutionRunStart,
    sessionExecutionRunStop,
    sessionExecutionRunWait,
} from '@/sync/ops/sessionExecutionRuns';
import { machineRpcWithServerScope } from '@/sync/runtime/orchestration/serverScopedRpc/serverScopedMachineRpc';
import type { ServerAccountScope } from '@/sync/domains/scope/serverAccountScope';
import { executeOriginalAccountMachineAction } from '@/sync/api/externalActionAccountTransport';
import { withActionAccountRequestSignal, type LazyActionAccountContext } from './actionAccountContext';
import { createUiAccountActionTransport } from './accountActionTransport';
import { isUiAccountActionForeignMachine } from './accountActionDeps';
import { resolveMachineForActiveServerFromState } from '@/sync/store/domains/machines/resolveMachinesForActiveServerFromState';
import { storage } from '@/sync/domains/state/storage';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';

type UiExecutionRunActionDeps = Required<Pick<
    ActionExecutorDeps,
    | 'executionRunCheckProtocolV2'
    | 'executionRunStart'
    | 'executionRunList'
    | 'executionRunGet'
    | 'detachedExecutionRunSend'
    | 'detachedSessionDelete'
    | 'executionRunStop'
    | 'executionRunCancelTurn'
    | 'executionRunEnsure'
    | 'executionRunAction'
    | 'executionRunPermissionRespond'
    | 'executionRunWait'
>>;

type ExecutionRunOptions = Parameters<NonNullable<UiExecutionRunActionDeps['executionRunStart']>>[2];

function normalizeId(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function executionRunFailure(code: string, error = code): Readonly<{
    ok: false;
    errorCode: string;
    error: string;
    details?: Readonly<{ nextStep: string }>;
}> {
    // In the details: that is what reaches Voice, and the app never shows them to a person as its own words.
    const nextStep = describeExecutionRunTransportNextStep(code);
    return { ok: false, errorCode: code, error, ...(nextStep ? { details: { nextStep } } : {}) };
}

function resolveExactExecutionRunMachineId(
    sessionId: string | null,
    opts: ExecutionRunOptions,
): string | null {
    const exactMachineId = normalizeId(opts?.exactMachineId);
    if (exactMachineId) return exactMachineId;

    const hostStampedMachineId = normalizeId(opts?.targetMachineId);
    if (hostStampedMachineId) return hostStampedMachineId;

    const contextualSessionId = normalizeId(opts?.originSessionId) ?? sessionId;
    const serverId = normalizeId(opts?.serverId);
    return contextualSessionId
        ? normalizeId(readMachineControlTargetForSession(
            serverId
                ? { serverId, sessionId: contextualSessionId }
                : contextualSessionId,
        )?.machineId)
        : null;
}

async function callDetachedExecutionRunRpc(
    method: string,
    request: unknown,
    opts: ExecutionRunOptions,
): Promise<unknown> {
    const machineId = resolveExactExecutionRunMachineId(null, opts);
    if (!machineId) return executionRunFailure('execution_run_target_not_selected');
    try {
        const getRequest = method === SESSION_RPC_METHODS.EXECUTION_RUN_GET
            ? ExecutionRunGetRequestSchema.safeParse(request)
            : null;
        return await machineRpcWithServerScope<unknown, unknown>({
            machineId,
            method,
            payload: request,
            serverId: opts?.serverId,
            ...(getRequest?.success && (getRequest.data.waitForInputId || getRequest.data.waitForOutput)
                ? { operationTimeoutMs: null } : {}),
            ...(opts?.signal ? { signal: opts.signal } : {}),
            ...(opts?.onTransportIssued ? { onIssued: opts.onTransportIssued } : {}),
        });
    } catch (error) {
        return {
            ok: false,
            ...normalizeActionExecutorThrownError(error, 'execution.run.rpc', 'execution_run_target_unavailable'),
        };
    }
}

/**
 * A Run start whose request never left this app created nothing. Its refusal
 * keeps its typed code and says so, instead of reading as an unknown outcome.
 */
function markRunStartNotIssued<T>(result: T) {
    const failure = ActionExecuteFailureSchema.safeParse(result);
    return failure.success
        ? { ...failure.data, details: withExecutionRunStartFailureDetails(failure.data.details, 'noRunCreated') }
        : result;
}

/**
 * UI transport adapter for the one shared execution.run Action family. Session
 * reads stay on session RPC. Requester-scoped launches and detached mutations
 * use the signed Account front door and its exact selected Machine.
 */
export function createUiExecutionRunActionDeps(
    scope?: ServerAccountScope,
    account?: LazyActionAccountContext,
    /** Starts a Session whose process is gone. Nothing comes back once it answers. */
    startSession?: (sessionId: string, opts: NonNullable<ExecutionRunOptions>) => Promise<Readonly<{ ok: false; errorCode: string; error: string }> | null>,
): UiExecutionRunActionDeps {
    const withRunRequestSignal = <T>(opts: ExecutionRunOptions, run: (opts: NonNullable<ExecutionRunOptions>) => Promise<T>) =>
        withActionAccountRequestSignal(account, opts?.signal, signal => run({ ...opts, signal }));
    /** Resuming a Run or starting a Review's next one starts the named Session when its process is gone, as a message does. */
    const inStartedSession = async <T extends object>(sessionId: string | null, opts: NonNullable<ExecutionRunOptions>, call: () => Promise<T>) => {
        const result = await call();
        if (!sessionId || !startSession || !('ok' in result) || result.ok !== false
            || !isSessionRunHostAbsentFailure('errorCode' in result ? normalizeId(result.errorCode) ?? undefined : undefined)) return result;
        return await startSession(sessionId, opts) ?? await call();
    };
    const readOptions = (opts: NonNullable<ExecutionRunOptions>) => ({ serverId: opts.serverId,
        ...(opts.signal ? { signal: opts.signal } : {}),
        ...(account ? { account, scope: account.accountLifetime.scope, context: { ...opts,
            serverId: opts.serverId ?? undefined, callerPermissionMode: opts.effectiveCallerPermissionMode } } : {}),
    });
    const createRequesterAction = (runResumeReceipt?: ExecutionRunGetResponse['startEnvironmentReceipt']) =>
        account ? createUiAccountActionTransport({ account, resolveFallbackMachineId: () => null,
        transport: async request => await executeOriginalAccountMachineAction({ account, actionId: request.actionId,
            machineId: request.machineId, machineTarget: request.target, input: request.payload,
            requestId: request.requestId, authority: request.invocation.authority, invocation: request.invocation,
            ...(request.reviewDiscussionId ? { reviewDiscussionId: request.reviewDiscussionId } : {}),
            ...(runResumeReceipt ? { runResumeReceipt } : {}),
            ...(request.onTransportIssued ? { onTransportIssued: request.onTransportIssued } : {}),
            ...(request.signal ? { signal: request.signal } : {}) }),
    }) : null;
    /** Only this road can carry the Discussion's key to somebody else's computer, whose Session holds no Account key. */
    const bringsReviewKey = async (sessionId: string | null, opts: NonNullable<ExecutionRunOptions>) => {
        const machineId = account && resolveExactExecutionRunMachineId(sessionId, opts);
        return Boolean(account && machineId && isUiAccountActionForeignMachine(account, machineId)
            && await account.resolveAccountMode(opts.signal) === 'e2ee');
    };
    /** Nor can it open this person's accounts. Where one may not go along, the Session answers what to choose. */
    const bringsAccount = async (sessionId: string, request: object, opts: NonNullable<ExecutionRunOptions>) => {
        const actionId = 'execution.run.start';
        const input = { ...request, sessionId };
        const machineId = startsSessionRunOnPersonsAccountV1(actionId, input) && account && resolveExactExecutionRunMachineId(sessionId, opts);
        return Boolean(account && machineId && bringsPersonSignInToFullMachineV1({ actionId, input,
            accessClass: resolveMachineForActiveServerFromState(storage.getState(), machineId, account)?.accessClass,
            credential: account.credentialAuthorityKind, authority: opts.authority, caller: opts.actionCaller, surface: opts.surface }))
            && await bringsReviewKey(sessionId, opts);
    };
    const requesterRunAction = async (
        actionId: 'execution.run.start' | 'execution.run.send' | 'execution.run.ensure' | 'execution.run.stop' | 'execution.run.action',
        input: unknown,
        opts: NonNullable<ExecutionRunOptions>,
        runResumeReceipt?: ExecutionRunGetResponse['startEnvironmentReceipt'],
    ) => {
        const requesterAction = createRequesterAction(runResumeReceipt);
        const refuse = (code: string) => actionId === 'execution.run.start'
            ? { ...executionRunFailure(code), details: withExecutionRunStartFailureDetails(undefined, 'noRunCreated') }
            : executionRunFailure(code);
        const sessionId = input && typeof input === 'object' && 'sessionId' in input ? normalizeId(input.sessionId) : null;
        const machineId = resolveExactExecutionRunMachineId(sessionId, opts);
        if (!machineId) return refuse('execution_run_target_not_selected');
        if (!requesterAction || !account) return refuse('admission_unavailable');
        if (opts.serverId && !areServerProfileIdentifiersEquivalent(opts.serverId, account.serverId)
            || opts.runtimeAccountId && opts.runtimeAccountId !== account.accountId) return refuse('content_unavailable');
        if (opts.externalActionTarget && (opts.externalActionTarget.kind !== 'machine'
            || opts.externalActionTarget.machineId !== machineId)) return refuse('target_not_local');
        let issued = false;
        const result = await requesterAction({ actionId, input,
            context: { serverId: account.serverId, runtimeAccountId: account.accountId,
                surface: opts.surface, authority: opts.authority, actionCaller: opts.actionCaller,
                actionRequestId: opts.actionRequestId, externalActionTarget: opts.externalActionTarget ?? { kind: 'machine', machineId },
                onTransportIssued: () => { issued = true; opts.onTransportIssued?.(); },
                ...(opts.externalActionCredential ? { externalActionCredential: opts.externalActionCredential } : {}),
                ...(opts.effectiveCallerPermissionMode !== undefined ? { callerPermissionMode: opts.effectiveCallerPermissionMode } : {}),
                ...(opts.callerInputConstraints ? { callerInputConstraints: opts.callerInputConstraints } : {}),
                ...(opts.workspaceWrites ? { workspaceWrites: opts.workspaceWrites } : {}),
                ...(opts.originSessionId ?? sessionId ? { defaultSessionId: opts.originSessionId ?? sessionId ?? undefined } : {}),
                ...(opts.signal ? { signal: opts.signal } : {}),
            } });
        if (actionId === 'execution.run.start' && !issued) return markRunStartNotIssued(result);
        return result && typeof result === 'object' && 'ok' in result && result.ok === true && 'result' in result
            ? result.result : result;
    };
    return {
        detachedSessionDelete: ({ input, context }) => withActionAccountRequestSignal(account, context.signal,
            signal => machineRpcWithServerScope({
                machineId: input.machineId, method: SESSION_RPC_METHODS.SESSION_DELETE, payload: input,
                serverId: context.serverId, accountId: context.runtimeAccountId, preferScoped: true,
                signal, onIssued: context.onTransportIssued,
            })),
        executionRunCheckProtocolV2: (sessionId, requirement, options) => withRunRequestSignal(options, async opts => {
            if (
                !requirement.detachedScope
                && !requirement.startAndWait
                && !requirement.exactInputResults
                && !requirement.runScopedAgentBindings
                && !requirement.secretReferenceOverlay
            ) {
                return { ok: true as const };
            }
            const machineId = resolveExactExecutionRunMachineId(sessionId, opts);
            if (!machineId) return executionRunFailure('execution_run_target_not_selected');
            const capability = await machineCapabilitiesDescribe(
                machineId,
                {
                    serverId: opts?.serverId,
                    ...(scope ? { accountId: scope.accountId } : {}),
                    ...(opts?.signal ? { signal: opts.signal } : {}),
                },
            );
            const support = readExecutionRunProtocolV2Support(capability, requirement, opts?.signal);
            if (!support.ok) return support;
            return { ok: true as const, exactMachineId: machineId };
        }),
        executionRunStart: (sessionId, request, options) => withRunRequestSignal(options, async opts => {
            if (sessionId === null || request.intent === 'side_question' || opts.surface === 'voice' && request.intent === 'voice_agent'
                || request.intent === 'review' && await bringsReviewKey(sessionId, opts)
                || await bringsAccount(sessionId, request, opts)) {
                const { launchOrigin, ...input } = request;
                return await requesterRunAction('execution.run.start', { ...input, sessionId,
                    ...(launchOrigin?.kind === 'session' && launchOrigin.sessionId === sessionId && launchOrigin.draftCorrelationId
                        ? { launchOrigin } : {}),
                }, opts);
            }
            let issued = false;
            const result = await sessionExecutionRunStart(sessionId, request, {
                serverId: opts?.serverId,
                ...(scope ? { scope } : {}),
                ...(opts?.signal ? { signal: opts.signal } : {}),
                onIssued: () => { issued = true; opts?.onTransportIssued?.(); },
                ...(opts?.onStartMachine ? { onStartMachine: opts.onStartMachine } : {}),
                ...(normalizeId(opts?.exactMachineId) ?? normalizeId(opts?.targetMachineId)
                    ? { expectedMachineId: normalizeId(opts?.exactMachineId) ?? normalizeId(opts?.targetMachineId) }
                    : {}),
            });
            return issued ? result : markRunStartNotIssued(result);
        }),
        executionRunList: (sessionId, request, options) => withRunRequestSignal(options, async opts => sessionId === null
            ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_LIST, request, opts)
            : await sessionExecutionRunList(sessionId, request, readOptions(opts))),
        executionRunGet: (sessionId, request, options) => withRunRequestSignal(options, async opts => sessionId === null
            ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_GET, request, opts)
            : await sessionExecutionRunGet(sessionId, request, readOptions(opts))),
        detachedExecutionRunSend: (sessionId, request, options) => withRunRequestSignal(options, async opts => {
            if (request.resume === true && opts.workDepth === undefined && isPresentUserHostInvocation(opts)
                && await bringsReviewKey(sessionId, opts)) {
                const read = { runId: request.runId, includeLatestToolResult: false };
                const result = sessionId === null
                    ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_GET, read, opts)
                    : await sessionExecutionRunGet(sessionId, read, readOptions(opts));
                const receipt = ExecutionRunGetResponseSchema.safeParse(result).data?.startEnvironmentReceipt;
                if (receipt) return await requesterRunAction('execution.run.send', { ...request, sessionId }, opts, receipt);
            }
            return sessionId === null
                ? await requesterRunAction('execution.run.send', { ...request, sessionId }, opts)
                : await sessionExecutionRunSend(sessionId, request, { serverId: opts.serverId, scope, signal: opts.signal });
        }),
        executionRunStop: (sessionId, request, options) => withRunRequestSignal(options, async opts => request.sideQuestion === true
            ? await requesterRunAction('execution.run.stop', { ...request, sessionId }, opts)
            : sessionId === null
                ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_STOP, request, opts)
                : await sessionExecutionRunStop(sessionId, request, { serverId: opts?.serverId, ...(scope ? { scope } : {}),
                ...(opts?.onTransportIssued ? { onIssued: opts.onTransportIssued } : {}),
                ...(opts?.signal ? { signal: opts.signal } : {}) })),
        executionRunCancelTurn: (sessionId, request, options) => withRunRequestSignal(options, async opts => sessionId === null
            ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_CANCEL_TURN_V1, request, opts)
            : await sessionExecutionRunCancelTurn(sessionId, request, { serverId: opts?.serverId, ...(scope ? { scope } : {}),
                ...(opts?.signal ? { signal: opts.signal } : {}) })),
        executionRunEnsure: (sessionId, request, options) => withRunRequestSignal(options, async opts => sessionId === null || opts.surface === 'voice'
            ? await requesterRunAction('execution.run.ensure', { ...request, sessionId }, opts)
            : await inStartedSession(request.resume === true ? sessionId : null, opts, () => sessionExecutionRunEnsure(sessionId, request, {
                serverId: opts?.serverId, ...(scope ? { scope } : {}), ...(opts?.signal ? { signal: opts.signal } : {}) }))),
        executionRunAction: (sessionId, original, options) => withRunRequestSignal(options, async opts => {
            const newRound = original.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1;
            if (original.actionId === SIDE_QUESTION_PROMOTE_ACTION_ID || (sessionId === null && isReviewRunStartActionIdV1(original.actionId))
                || (newRound && sessionId !== null && await bringsReviewKey(sessionId, opts))) {
                return await requesterRunAction('execution.run.action', { ...original, sessionId }, opts);
            }
            // Only the signed road above reads which Review the person pressed.
            const { continuedReviewId: _continuedReviewId, ...roundInput } = newRound ? readRecord(original.input) : {};
            const request = newRound ? { ...original, input: roundInput } : original;
            return sessionId === null
                ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_ACTION, request, opts)
                : await inStartedSession(isReviewRunStartActionIdV1(original.actionId) ? sessionId : null, opts,
                    () => sessionExecutionRunAction(sessionId, request, { serverId: opts?.serverId, ...(scope ? { scope } : {}),
                        ...(opts?.signal ? { signal: opts.signal } : {}) }));
        }),
        executionRunPermissionRespond: async (request, context) => {
            const machineId = resolveExactExecutionRunMachineId(null, {
                targetMachineId: context.executionRunTargetMachineId,
                originSessionId: context.defaultSessionId,
                serverId: context.serverId,
            });
            if (!machineId) return executionRunFailure('execution_run_target_not_selected');
            return await withActionAccountRequestSignal(account, context.signal, signal => machineRpcWithServerScope({
                machineId,
                method: RPC_METHODS.DAEMON_EXECUTION_RUN_PERMISSION_RESPOND,
                payload: request,
                serverId: context.serverId,
                accountId: context.runtimeAccountId,
                preferScoped: true,
                signal,
                onIssued: context.onTransportIssued,
            }));
        },
        executionRunWait: (sessionId, request, options) => withRunRequestSignal(options, async opts => sessionId === null
            ? await callDetachedExecutionRunRpc(SESSION_RPC_METHODS.EXECUTION_RUN_WAIT, request, opts)
            : await sessionExecutionRunWait(sessionId, request, readOptions(opts))),
    };
}
