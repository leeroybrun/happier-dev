import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { ACTION_OPTIONS_RESOLVE_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { WorkflowActionFailureV1Schema } from '@happier-dev/protocol/workflows/workflowProgressV1';
import type { AutomationTriggerId } from '@happier-dev/protocol/automations/automationTriggerIdentity';
import { log } from '@/log';
import { randomUUID } from '@/platform/randomUUID';

import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { captureActiveServerAccountScopeLifetime } from '@/sync/domains/scope/activeServerAccountScope';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { areServerProfileIdentifiersEquivalent } from '@/sync/domains/server/serverProfiles';

import { WorkflowActionError } from './workflowActionError';
import type { DeferredActionReview } from '@/components/approvals/executeWithInPlaceApprovalReview';
import type { WorkflowTriggerArmingPreset } from './triggerArmingCustody';

/**
 * The one dispatch seam for every workflow Action caller.
 *
 * Definitions, Run now, the Run list and Run detail all reach the server the
 * same way: through the canonical Action front door, with the failure envelope
 * raised as {@link WorkflowActionError} so a caller can branch on the closed
 * Protocol code instead of matching prose. Keeping this in one place is what
 * stops four callers from drifting into four slightly different error
 * contracts.
 *
 * `createFrontDoorActionExecute` rather than the collapsed UI adapter: the
 * collapsed adapter discards `errorCode`, which is exactly the field a
 * currentness conflict or an access denial has to survive on. It is the same
 * single front door, so surface enablement, approval routing and provenance
 * remain owned there.
 */

/** Progress and cancellation owned by an in-process Workflow operation. */
export type WorkflowActionOperation = Pick<ActionExecutorContext, 'signal' | 'operationProgress'>;

export type WorkflowActionExecute = ReturnType<typeof createFrontDoorActionExecute>;
type WorkflowChildActionExecute = (...args: Parameters<WorkflowActionExecute>) => ReturnType<WorkflowActionExecute>;
/** Caller facts retained across a mounted operation's child Actions, without parent consent. */
export type WorkflowActionCallerContext = Pick<ActionExecutorContext,
    'surface' | 'authority' | 'serverId' | 'serverIdentityId' | 'runtimeAccountId' | 'expectedAccountId'
    | 'actionCaller' | 'defaultSessionId' | 'defaultSessionMachineId' | 'runtimeRunId' | 'runtimeRunOccurrenceId'
    | 'workspaceWrites' | 'sessionListAccess' | 'callerPermissionMode' | 'sessionAgentSpawnPolicyV1'
    | 'causalPermissionAuthority' | 'sessionInputSource' | 'agentStartContext' | 'sessionRoleConfiguration'
    | 'requesterWorkAttributionV1' | 'actionsSettings' | 'approvalOrigin' | 'externalActionCredential'
    | 'externalActionTarget' | 'rpcSessionAuthorization' | 'requiredContributedActionDangerLevel'
    | 'expectedContributedActionOccurrenceId' | 'signal' | 'onTransportIssued'> & Readonly<{
    /** In-process continuation of the admitted executor; never part of wire context or consent. */
    executeChildAction?: WorkflowChildActionExecute;
}>;

let sharedExecute: WorkflowActionExecute | null = null;

function resolveExecute(): WorkflowActionExecute {
    // Resolved lazily and reused, so mounting a surface never eagerly builds the
    // executor dependency graph.
    sharedExecute ??= createFrontDoorActionExecute();
    return sharedExecute;
}

export async function callWorkflowAction<TResult>(params: Readonly<{
    actionId: ActionId;
    input: unknown;
    /** The canonical result schema's parse, so a malformed reply fails closed. */
    parseResult: (value: unknown) => TResult;
    /** Host-owned target facts; never merged into caller-authored Action input. */
    context?: Omit<ActionExecutorContext, 'signal'> & Pick<WorkflowActionCallerContext, 'executeChildAction'>;
    workflowTriggerArmingPreset?: WorkflowTriggerArmingPreset;
    newWorkflowTriggerId?: AutomationTriggerId;
    /** Routed fields use their captured Home binding; undefined preserves incumbent workflow scope. */
    accountLifetime?: ServerAccountScopeLifetime | null;
    /** Supplied by tests and by callers that own their executor lifetime. */
    execute?: WorkflowActionExecute;
    /** A designed confirmation approved this exact input. */
    confirmed?: true;
    /** Expose the exact deferred approval while this native invocation awaits its result. */
    reviewDeferredApproval?: (review: DeferredActionReview) => void;
    /** Used only for the fallback message when the owner returned none. */
    fallbackMessage?: string;
}> & WorkflowActionOperation): Promise<TResult> {
    const activeLifetime = params.accountLifetime === undefined
        ? params.execute ? null : captureActiveServerAccountScopeLifetime() : params.accountLifetime;
    if (params.accountLifetime !== undefined && !activeLifetime?.isCurrent()) {
        throw new WorkflowActionError({ message: 'action_account_scope_changed', rawCode: 'action_account_scope_changed' });
    }
    if (activeLifetime && ((params.context?.serverId && !areServerProfileIdentifiersEquivalent(params.context.serverId, activeLifetime.scope.serverId))
        || (params.context?.runtimeAccountId && params.context.runtimeAccountId !== activeLifetime.scope.accountId))) {
        throw new WorkflowActionError({ message: 'action_account_scope_changed', rawCode: 'action_account_scope_changed' });
    }
    const { executeChildAction, ...context } = params.context ?? {};
    const execute = params.confirmed ? (params.execute ?? resolveExecute()).confirmed
        : params.execute ?? executeChildAction ?? resolveExecute();
    const surface = params.context && 'surface' in params.context ? params.context.surface : 'ui';
    const resolvesOptions = params.actionId === ACTION_OPTIONS_RESOLVE_ACTION_ID_V1;
    // A child Action owns its request identity. An options read retains that
    // identity across executors whose failure envelope does not include it.
    const actionRequestId = params.context && 'surface' in params.context ? randomUUID()
        : resolvesOptions ? context.actionRequestId ?? randomUUID() : context.actionRequestId;
    const dispatched = await execute(params.actionId, params.input, {
        ...context,
        ...(activeLifetime ? {
            serverId: activeLifetime.scope.serverId,
            runtimeAccountId: activeLifetime.scope.accountId,
        } : {}),
        // Admitted callers retain their attribution; native callers default to UI.
        surface,
        ...(params.workflowTriggerArmingPreset ? { workflowTriggerArmingPreset: params.workflowTriggerArmingPreset } : {}),
        ...(params.newWorkflowTriggerId ? { newWorkflowTriggerId: params.newWorkflowTriggerId } : {}),
        ...(actionRequestId === undefined ? {} : { actionRequestId }),
        ...(params.signal === undefined ? {} : { signal: params.signal }),
        ...(params.operationProgress === undefined ? {} : { operationProgress: params.operationProgress }),
    });
    const result = params.reviewDeferredApproval && surface === 'ui' && activeLifetime && dispatched.ok
        ? await (await import('@/components/approvals/executeWithInPlaceApprovalReview')).reviewDeferredActionInPlace({
            result: dispatched, actionId: params.actionId, lifetime: activeLifetime, signal: params.signal,
            onPending: params.reviewDeferredApproval,
        })
        : dispatched;
    if (activeLifetime && !activeLifetime.isCurrent()) {
        throw new WorkflowActionError({ message: 'action_account_scope_changed', rawCode: 'action_account_scope_changed' });
    }
    if (!result.ok) {
        const failure = WorkflowActionFailureV1Schema.safeParse(result);
        const requestId = result.requestId ?? actionRequestId ?? undefined;
        if (resolvesOptions && requestId !== undefined) {
            const stage = result.failureCause?.phase ?? 'input_options';
            log.log(`[Plugin Action] refusal ${JSON.stringify({ requestId, code: result.errorCode, stage })}`);
        }
        throw new WorkflowActionError({
            message: result.error || params.fallbackMessage || 'Workflow request failed',
            rawCode: result.errorCode || null,
            actionFailure: (() => { const { requestId: _rawRequestId, ...rest } = result; return { ...rest, ...(requestId === undefined ? {} : { requestId }) }; })(),
            ...(failure.success ? { failure: failure.data } : {}),
            ...(result.details === undefined ? {} : { rawDetails: result.details }),
        });
    }
    return params.parseResult(result.result);
}
