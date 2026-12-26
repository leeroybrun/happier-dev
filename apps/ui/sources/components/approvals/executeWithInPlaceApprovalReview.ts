import { APPROVAL_REQUEST_DECIDE_ACTION_ID_V1, type ActionId } from '@happier-dev/protocol/actions/actionIds';
import { ActionApprovalRequestCreatedResultSchema, isActionApprovalDeclinedErrorCode, type ActionExecuteResult } from '@happier-dev/protocol/actions/actionExecutionResult';

import { Modal } from '@/modal';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { captureLazyActionAccountContext } from '@/sync/ops/actions/actionAccountContext';
import { createFrontDoorActionExecute } from '@/sync/ops/actions/frontDoorRuntimeActionExecutor';
import { decideApprovalHere } from '@/sync/domains/artifacts/approvalsDecidingHere';
import { publishHomeAccountChange } from '@/sync/runtime/orchestration/homeAccountChange';
import { requireActionSuccess } from '@/sync/ops/actions/actionResult';
import { mergeAbortSignals } from '@/utils/runtime/abortSignals';

import { showApprovalReview } from './ApprovalReviewInPlace';
import { waitForDeferredActionResult } from './observeActionApprovalContinuation';

export type DeferredActionReview = Readonly<{
    artifactId: string;
    serverId: string;
    cancel(): Promise<boolean>;
}>;

/** Retain the exact approval returned to a native press and consume its recorded result. */
export async function reviewDeferredActionInPlace(input: Readonly<{
    result: ActionExecuteResult;
    actionId: ActionId;
    lifetime: ServerAccountScopeLifetime;
    signal?: AbortSignal;
    onPending(review: DeferredActionReview): void;
}>): Promise<ActionExecuteResult> {
    if (!input.result.ok) return input.result;
    const pending = ActionApprovalRequestCreatedResultSchema.safeParse(input.result.result);
    if (!pending.success) return input.result;
    if (pending.data.actionId !== input.actionId) {
        return { ok: false, errorCode: 'approval_binding_mismatch', error: 'approval_binding_mismatch' };
    }
    const { scope } = input.lifetime;
    const { artifactId } = pending.data;
    if (input.lifetime.isCurrent() && !input.signal?.aborted) {
        input.onPending({
            artifactId, serverId: scope.serverId,
            cancel: () => decideApprovalHere(artifactId, 'cancel', async () => {
                if (!input.lifetime.isCurrent()) return false;
                const result = await createFrontDoorActionExecute()(APPROVAL_REQUEST_DECIDE_ACTION_ID_V1,
                    { artifactId, decision: 'cancel' },
                    { surface: 'ui', serverId: scope.serverId, expectedAccountId: scope.accountId });
                requireActionSuccess(result);
                publishHomeAccountChange(scope.serverId, [artifactId], { changeKinds: ['artifact'] });
                return true;
            }),
        });
    }
    return await waitForDeferredActionResult({
        ...input,
        fetchArtifact: async (id, signal) => {
            const account = await captureLazyActionAccountContext(scope.serverId, signal, undefined, scope);
            try { return await account.fetchArtifact(id, { signal, prepareRecipientKeys: false }); }
            finally { account.dispose(); }
        },
    });
}

/** A runtime-owned UI invocation uses the same review as mounted Action controls. */
export async function executeWithInPlaceApprovalReview<TResult>(input: Readonly<{
    actionId: ActionId;
    signal?: AbortSignal;
    /** Declining or closing the review withdraws preparation through its normal Stop owner. */
    onDismissed(): void;
    execute(executor: NonNullable<Parameters<typeof createFrontDoorActionExecute>[0]>, signal: AbortSignal): Promise<TResult>;
}>): Promise<TResult> {
    const dismissal = new AbortController();
    const cancellation = mergeAbortSignals([input.signal, dismissal.signal]);
    let modalId: string | null = null;
    const close = () => {
        if (modalId === null) return;
        Modal.hide(modalId);
        modalId = null;
    };
    cancellation.signal.addEventListener('abort', close, { once: true });
    const execute = createFrontDoorActionExecute(undefined, {
        hostActionApprovalLifetime: { actionId: input.actionId, signal: cancellation.signal, surface: 'ui' },
        onBlockingApprovalPending: ({ artifactId, scope }) => {
            if (cancellation.signal.aborted) return;
            close();
            let answered = false;
            modalId = showApprovalReview({ artifactId, serverId: scope.serverId,
                onDecisionRecorded: () => { answered = true; },
                onDismissed: () => {
                    close();
                    if (answered || cancellation.signal.aborted) return;
                    // Stop fences the runtime before withdrawing its retained Action.
                    try { input.onDismissed(); } finally { dismissal.abort(); }
                },
            });
        },
    });
    try {
        return await input.execute({ execute: async (...args) => {
            const result = await execute(...args);
            // The coordinator settles before the review's recorded-decision callback.
            // Stop here so a person's refusal never becomes the runtime's failure.
            if (!cancellation.signal.aborted && !result.ok && isActionApprovalDeclinedErrorCode(result.errorCode)) input.onDismissed();
            return result;
        } }, cancellation.signal);
    } finally {
        cancellation.signal.removeEventListener('abort', close);
        cancellation.dispose();
        close();
    }
}
