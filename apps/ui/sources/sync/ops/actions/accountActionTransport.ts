import { REVIEW_NEW_ROUND_ACTION_ID_V1, REVIEW_START_ACTION_ID_V1, WORKFLOW_RUN_START_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { actionTargetUnavailable, type ActionExecuteFailure } from '@happier-dev/protocol/actions/actionExecutionResult';
import { type ActionExecutorContext, type ActionId } from '@happier-dev/protocol/actions';
import { readHostReviewedChildOperationV1 } from '@happier-dev/protocol/actions/actionExecutor';
import { WorkflowRunStartRequestV1Schema } from '@happier-dev/protocol/workflows/actionsV1';
import { ReviewNewRoundInputV1Schema } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { ReviewRoundBindingV1Schema, takeNamedReviewV1 } from '@happier-dev/protocol/reviews/reviewRoundBindingV1';
import { getActionSpec } from '@happier-dev/protocol/actions/actionSpecs';
import { projectReviewNewRoundRunInvocationV1 } from '@happier-dev/protocol/actions/executor/executionRuns';
import { projectExternalActionRequesterInvocationV1, type ExternalActionRequesterInvocationV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { randomUUID } from '@/platform/randomUUID';
import type { LazyActionAccountContext } from './actionAccountContext';

export type AccountActionTransport = (input: Readonly<{
    serverId: string;
    accountId: string;
    machineId: string;
    target: Extract<NonNullable<ActionExecutorContext['externalActionTarget']>, { kind: 'machine' }>;
    method: string;
    payload: unknown;
    signal?: AbortSignal;
    /** Connection setup stays bounded; the caller owns admission cancellation. */
    operationTimeoutMs?: null;
    actionId: ActionId;
    requestId: string;
    invocation: ExternalActionRequesterInvocationV1;
    /** The requester disclosure the person confirmed for this foreign Workflow start. */
    workflowRequesterDisclosure?: NonNullable<NonNullable<ActionExecutorContext['presentUserConfirmation']>['requesterDisclosure']>;
    /** The Workflow files the person agreed to for this start, by path. */
    agreedWorkflowFiles?: Readonly<Record<string, string>>;
    /** The existing Review this admitted start or new round uses. */
    reviewDiscussionId?: string;
    onTransportIssued?: () => void;
}>) => Promise<unknown>;

export type UiAccountActionExecute = (args: Readonly<{
    actionId: ActionId;
    input: unknown;
    context: ActionExecutorContext;
    signal?: AbortSignal;
}>) => Promise<unknown>;

/** Shared Account-to-daemon relay; reachability does not create a resource target. */
function withoutRequesterDisclosure(context: ActionExecutorContext): ActionExecutorContext {
    if (!context.presentUserConfirmation) return context;
    const { requesterDisclosure: _sentOnTheMint, agreedWorkflowFiles: _sentWithTheFolders, ...presentUserConfirmation } = context.presentUserConfirmation;
    return { ...context, presentUserConfirmation };
}

export function createUiAccountActionTransport(params: Readonly<{
    account: Pick<LazyActionAccountContext, 'serverId' | 'accountId' | 'assertCurrent' | 'assertResultCurrent'>
        & Partial<Pick<LazyActionAccountContext, 'serverIdentityId'>>;
    resolveFallbackMachineId: (args: Parameters<UiAccountActionExecute>[0]) => string | null | ActionExecuteFailure | Promise<string | null | ActionExecuteFailure>;
    transport: AccountActionTransport;
}>): UiAccountActionExecute {
    return async (args) => {
        const reviewRun = projectReviewNewRoundRunInvocationV1(args.actionId, args.input, args.context);
        if (reviewRun) args = { ...args, ...reviewRun };
        const { input, reviewDiscussionId: existingReview } = takeNamedReviewV1(args.actionId, args.input);
        let reviewDiscussionId = existingReview;
        if (args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && args.context.presentUserConfirmation?.requesterDisclosure) {
            const parent = readHostReviewedChildOperationV1(args.context, args.actionId, input)?.parent;
            if (parent?.actionId === REVIEW_START_ACTION_ID_V1) {
                const start = WorkflowRunStartRequestV1Schema.safeParse(input);
                const round = ReviewRoundBindingV1Schema.safeParse(start.success ? start.data.inputs?.reviewRound : undefined);
                if (!round.success) return { ok: false, errorCode: 'review_record_unavailable', error: 'review_record_unavailable', effectAttempted: false };
                reviewDiscussionId = round.data.reviewId;
            } else if (parent?.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1) {
                const round = ReviewNewRoundInputV1Schema.safeParse(parent.input);
                if (round.success && 'continuedReviewId' in round.data) reviewDiscussionId = round.data.continuedReviewId;
            }
        }
        args = { ...args, input };
        try {
            params.account.assertCurrent();
        } catch {
            return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
        }
        // Composition resolves equivalent Home ids before this exact boundary.
        if (args.context.serverId !== params.account.serverId
            || args.context.runtimeAccountId !== params.account.accountId) {
            return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
        }
        const target = args.context.externalActionTarget;
        const machineId = target?.kind === 'machine' && target.machineId.trim()
            ? target.machineId.trim()
            : await params.resolveFallbackMachineId(args);
        if (typeof machineId === 'object' && machineId !== null) return machineId;
        if (!machineId) return actionTargetUnavailable('own_reachable_machine_absent');
        const relayTarget = target?.kind === 'machine' ? { ...target, machineId } : { kind: 'machine' as const, machineId };
        // The confirmed requester disclosure goes only on the mint (workflowRequesterConfirmation). The strict
        // private invocation keeps the rest of the confirmation, reviewDigest included, for the receiving review.
        const { requesterDisclosure, agreedWorkflowFiles } = args.context.presentUserConfirmation ?? {};
        const provenance = projectExternalActionRequesterInvocationV1({ ...args, account: params.account, target: relayTarget,
            ...(requesterDisclosure ? { context: withoutRequesterDisclosure(args.context) } : {}) });
        if (!provenance) return { ok: false, errorCode: 'admission_unavailable', error: 'admission_unavailable' };
        if (target && target.kind !== 'machine') return { ok: false, errorCode: 'target_not_local', error: 'target_not_local' };
        if (args.actionId === 'session.agent.transition' && (target?.kind !== 'machine' || !target.machineId.trim())) {
            return actionTargetUnavailable('explicit_machine_target_absent');
        }
        const spec = getActionSpec(args.actionId);
        const method = spec.bindings?.rpcMethod;
        const signal = args.signal ?? args.context.signal;
        const result = await params.transport({
            serverId: params.account.serverId,
            accountId: params.account.accountId,
            machineId,
            target: relayTarget,
            method: method ?? '',
            payload: args.input,
            actionId: args.actionId, requestId: args.context.actionRequestId ?? randomUUID(), invocation: provenance,
            ...(args.actionId === WORKFLOW_RUN_START_ACTION_ID_V1 && requesterDisclosure ? { workflowRequesterDisclosure: requesterDisclosure } : {}),
            ...(agreedWorkflowFiles ? { agreedWorkflowFiles } : {}),
            ...(reviewDiscussionId ? { reviewDiscussionId } : {}),
            ...(args.context.onTransportIssued ? { onTransportIssued: args.context.onTransportIssued } : {}),
            ...(signal ? { signal } : {}),
            // Admission may finish after connection/key hydration consumed the
            // ordinary RPC budget. Keep its authoritative result rather than
            // abandoning a late refusal to missing-Run reconciliation.
            ...(args.actionId === 'workflow.run.start' ? { operationTimeoutMs: null } : {}),
        });
        try {
            // The Account owner distinguishes read disclosure from an issued
            // effect's receipt; presentation cancellation cannot rewrite it.
            params.account.assertResultCurrent(spec.sideEffectClass, signal);
        } catch {
            return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
        }
        return result;
    };
}
