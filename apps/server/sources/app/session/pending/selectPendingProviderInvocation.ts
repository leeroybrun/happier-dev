import {
    normalizePendingRequestedActionV1,
    resolvePendingPriorityInvocation,
    type PendingForegroundState,
    type PendingRequestedActionV1,
} from '@happier-dev/protocol/sessions/pending/pendingRequestedActionV1';
import type { PendingProviderAction } from '@happier-dev/protocol/sessions/pending/pendingProviderAction';
import { isPersonMustActStartRefusal } from '@happier-dev/protocol/sessions/control/runtimeIssueV1';
import { PendingDeliveryFailureV1Schema } from '@happier-dev/protocol/sessions/messages/pendingDeliveryStatusV1';
import { isPreDispatchInputRejectionCodeV1 } from '@happier-dev/protocol/sessions/messages/sessionInputAdmissionRejectionV1';
import { isDirectAutonomousExchangeRootReceipt } from '@/app/session/messages/readAutonomousExchangeSourceRoot';
import { readStoredSessionInputAdmissionReceipt } from '@/app/session/messages/sessionInputAdmission';

export type PendingClaimForegroundState = PendingForegroundState;
export type PendingClaimDeliveryTiming = 'after_foreground_ready' | 'after_runtime_idle';
export type { PendingProviderAction } from '@happier-dev/protocol/sessions/pending/pendingProviderAction';

/** A definitive pre-claim Run refusal stays visible without fencing fresh input after recovery. */
export function isUnclaimedUnavailableExecutionRunInput(targetExecutionRunId: string | null, row: Readonly<{
    deliveryState: string | null;
    deliveryBlockedReason: string | null;
    providerAction: string | null;
}>): boolean {
    return targetExecutionRunId !== null
        && row.deliveryState === 'blocked'
        && row.deliveryBlockedReason === 'session_input_target_unavailable'
        && row.providerAction === null;
}

/**
 * Refused before the Agent took it: the mode, the Agent's setup or its Account didn't allow this message.
 * Under "Not sent" the refusal stands in the reason, or in the cause of the failed start.
 */
export function isRefusedPendingInput(row: Readonly<{
    status: string; deliveryState: string | null; deliveryBlockedReason: string | null;
    discardedReason: string | null; deliveryFailure: unknown;
}>): boolean {
    if (row.status === 'discarded') {
        if (row.discardedReason !== 'resume_failed') return isPreDispatchInputRejectionCodeV1(row.discardedReason);
        const cause = PendingDeliveryFailureV1Schema.safeParse(row.deliveryFailure).data?.errorDetail;
        return cause?.kind === 'launch_error' && isPersonMustActStartRefusal(cause.code);
    }
    return row.deliveryState === 'blocked'
        && (row.deliveryBlockedReason === 'provider_rejected_before_acceptance' || row.deliveryBlockedReason === 'runtime_config_blocked');
}

/** Stored beside the requested action: a person sent this refused message again, so it goes with the Session's current permission mode. */
export function wasRefusedInputSentAgain(storedRequestedAction: unknown): boolean {
    return typeof storedRequestedAction === 'object' && storedRequestedAction !== null
        && 'sentAgainAfterRefusal' in storedRequestedAction && storedRequestedAction.sentAgainAfterRefusal === true;
}

/** The host refused this input for a Run before its Agent saw it: the refusal is final and stays visible. */
function isRunInputRefusedBeforeDispatch(row: Readonly<{
    deliveryState: string | null; deliveryBlockedReason: string | null; deliveryFailure: unknown;
}>): boolean {
    const failure = row.deliveryFailure;
    return row.deliveryState === 'blocked' && row.deliveryBlockedReason === 'provider_rejected_before_acceptance'
        && typeof failure === 'object' && failure !== null && 'code' in failure && isPreDispatchInputRejectionCodeV1(failure.code);
}

/**
 * Blocked input no person wrote (a Follow notice, or input an agent caused) keeps its reason without
 * fencing later input. A person's own blocked message holds the queue until they resend or dismiss it;
 * a check-in hold has its own release in `selectFifoCandidate`.
 */
export function isUnavailablePendingProviderPredecessor(targetExecutionRunId: string | null, row: Readonly<{
    deliveryState: string | null;
    deliveryBlockedReason: string | null;
    providerAction: string | null;
    inputAdmissionReceipt: unknown;
    autonomousExchangeCause: string | null;
    deliveryFailure: unknown;
}>): boolean {
    if (targetExecutionRunId !== null) return isUnclaimedUnavailableExecutionRunInput(targetExecutionRunId, row)
        || isRunInputRefusedBeforeDispatch(row);
    if (row.deliveryState !== 'blocked') return false;
    if (row.deliveryBlockedReason === 'author_must_resend') return true;
    if (row.deliveryBlockedReason === 'autonomous_check_in') return false;
    return row.autonomousExchangeCause !== null
        || readStoredSessionInputAdmissionReceipt(row.inputAdmissionReceipt)?.followDeliveryV1 !== undefined;
}

type PendingInvocationCandidate = Readonly<{
    localId: string;
    position: number;
    requestedAction: PendingRequestedActionV1 | unknown;
    messageRole?: string | null;
    inputAdmissionReceipt?: unknown;
    deliveryState?: string | null;
    deliveryBlockedReason?: string | null;
    providerAction?: string | null;
}>;

export type PendingProviderInvocationSelection =
    | Readonly<{ localId: string; providerAction: PendingProviderAction }>
    | Readonly<{
        deferredReason:
            | 'no_pending'
            | 'waiting_for_foreground_turn'
            | 'waiting_for_runtime_activity'
            | 'runtime_activity_unknown'
            | 'waiting_for_quota_reset'
            | 'waiting_for_predecessor';
      }>;

function compareRows(left: PendingInvocationCandidate, right: PendingInvocationCandidate): number {
    return left.position - right.position || left.localId.localeCompare(right.localId);
}

function isAutonomousCheckInHold(row: PendingInvocationCandidate): boolean {
    return row.deliveryState === 'blocked' && row.deliveryBlockedReason === 'autonomous_check_in';
}

function orderedPendingCandidates(rows: readonly PendingInvocationCandidate[]): PendingInvocationCandidate[] {
    // A final Team refusal stays visible for the original input without fencing fresh input after regrant.
    return rows.filter(row => row.deliveryState !== 'blocked'
        || row.deliveryBlockedReason !== 'team_access_removed').sort(compareRows);
}

export function pendingFifoNeedsSuccessors(rows: readonly PendingInvocationCandidate[]): boolean {
    const [head] = orderedPendingCandidates(rows);
    return !head || isAutonomousCheckInHold(head);
}

function selectFifoCandidate(ordered: readonly PendingInvocationCandidate[]): PendingInvocationCandidate {
    const head = ordered[0]!;
    if (!isAutonomousCheckInHold(head)) return head;

    // Person intervention can start a fresh exchange while the previous
    // autonomous original stays under its own check-in controls.
    for (const row of ordered) {
        if (isAutonomousCheckInHold(row)) continue;
        if (row.deliveryState != null) break;
        if (row.messageRole !== 'user') continue;
        const receipt = readStoredSessionInputAdmissionReceipt(row.inputAdmissionReceipt);
        if (receipt?.issuer === 'authenticatedAccount' && isDirectAutonomousExchangeRootReceipt(receipt, row.localId)) return row;
    }
    return head;
}

const explicitPriorityActions = [
    { v: 1, kind: 'send_now' }, { v: 1, kind: 'steer_now' },
] as const satisfies readonly PendingRequestedActionV1[];
const steeringPolicyAction = { v: 1, kind: 'steer_if_active' } as const satisfies PendingRequestedActionV1;
export const RETURNED_CONDITIONAL_STEER_REASON = 'conditional_steer_unavailable';
const priorityActions = [
    ...explicitPriorityActions, steeringPolicyAction, { v: 2, kind: 'recover_execution_run' },
] as const satisfies readonly PendingRequestedActionV1[];

export function readExactPendingProviderActions(foregroundState: PendingClaimForegroundState, explicitActionsOnly = false) {
    const actions = (explicitActionsOnly ? explicitPriorityActions : priorityActions).flatMap(action => {
        const providerAction = resolvePendingPriorityInvocation(action.kind, foregroundState, false);
        return providerAction ? [{ action, providerAction }] : [];
    });
    return !explicitActionsOnly && foregroundState === 'ready'
        ? [...actions, { action: steeringPolicyAction, providerAction: 'send' as const, returnedSteer: true as const }]
        : actions;
}

export function readBackgroundSteeringInvocation(
    foregroundState: PendingClaimForegroundState,
    deliveryTiming: PendingClaimDeliveryTiming,
    readRuntimeActivity: () => 'idle' | 'active' | 'unknown',
) {
    if (foregroundState !== 'ready' || deliveryTiming !== 'after_runtime_idle') return null;
    const providerAction = resolvePendingPriorityInvocation(
        steeringPolicyAction.kind, foregroundState, readRuntimeActivity() === 'active',
    );
    return providerAction ? { action: steeringPolicyAction, providerAction } : null;
}

function selectExactAction(row: PendingInvocationCandidate, actions: ReturnType<typeof readExactPendingProviderActions>) {
    if (row.deliveryState !== null && row.deliveryState !== undefined) return null;
    let action: PendingRequestedActionV1;
    try {
        action = normalizePendingRequestedActionV1(row.requestedAction, 'stored');
    } catch {
        return null;
    }
    const exact = actions.find(candidate => candidate.action.kind === action.kind
        && (!('returnedSteer' in candidate) || row.deliveryBlockedReason === RETURNED_CONDITIONAL_STEER_REASON));
    return exact ? { localId: row.localId, providerAction: exact.providerAction } : null;
}

/** A steer can pipeline only behind delivering steers whose claims the current runner holds. */
export function readPendingSteerCustody(
    rows: readonly Readonly<{ localId: string; deliveryState?: string | null; providerAction?: string | null }>[],
    foregroundState: PendingClaimForegroundState,
    custodyLocalIds: readonly string[],
): Readonly<{ steerPipelineOpen: boolean; heldSteerLocalIds: readonly string[] }> {
    if (foregroundState !== 'active_steerable' || custodyLocalIds.length === 0) {
        return { steerPipelineOpen: false, heldSteerLocalIds: [] };
    }
    const custody = new Set(custodyLocalIds);
    const unresolved = rows.filter(row => row.deliveryState === 'delivering');
    const heldSteerLocalIds = unresolved.filter(row => row.providerAction === 'steer' && custody.has(row.localId))
        .map(row => row.localId);
    return { steerPipelineOpen: heldSteerLocalIds.length > 0 && heldSteerLocalIds.length === unresolved.length, heldSteerLocalIds };
}

export type PendingExplicitActionsOnlyReason = 'waiting_for_quota_reset' | 'waiting_for_predecessor';

export function selectPendingProviderInvocation(params: Readonly<{
    rows: readonly PendingInvocationCandidate[];
    foregroundState: PendingClaimForegroundState;
    deliveryTiming: PendingClaimDeliveryTiming;
    readRuntimeActivity: () => 'idle' | 'active' | 'unknown';
    steerPipelineOpen?: boolean;
    /** Set while only what a person or a reset sends now goes to the Agent: why the rest waits. */
    explicitActionsOnly?: PendingExplicitActionsOnlyReason;
    allowBackgroundSteering?: boolean;
}>): PendingProviderInvocationSelection {
    const ordered = orderedPendingCandidates(params.rows);
    if (ordered.length === 0) {
        return { deferredReason: params.explicitActionsOnly ?? 'no_pending' };
    }
    const steerPipelineOpen = params.steerPipelineOpen === true;
    if (ordered[0]!.deliveryState === 'delivering' && !steerPipelineOpen) {
        return { deferredReason: 'waiting_for_predecessor' };
    }

    // Automatic claims remain FIFO. An explicit action instead targets its exact localId and may
    // bypass ordinary or blocked predecessors; any unresolved delivering claim is rejoined before
    // this selector and remains a hard predecessor above, except for the steer pipeline.
    let actions = readExactPendingProviderActions(params.foregroundState, params.explicitActionsOnly !== undefined);
    let waitingForReturnedSteer = false;
    for (const row of ordered) {
        const exactAction = selectExactAction(row, actions);
        if (!exactAction) continue;
        if (steerPipelineOpen && exactAction.providerAction !== 'steer') break;
        // The Agent already refused this steer before taking it. Wait for the next turn
        // boundary and keep later conditional steers behind it.
        if (exactAction.providerAction === 'steer' && row.deliveryBlockedReason === RETURNED_CONDITIONAL_STEER_REASON) {
            waitingForReturnedSteer = true;
            actions = readExactPendingProviderActions(params.foregroundState, true);
            continue;
        }
        return exactAction;
    }
    if (params.explicitActionsOnly) return { deferredReason: params.explicitActionsOnly };
    if (waitingForReturnedSteer) return { deferredReason: 'waiting_for_foreground_turn' };
    if (steerPipelineOpen) return { deferredReason: 'waiting_for_predecessor' };

    let activity: 'idle' | 'active' | 'unknown' | undefined;
    const readRuntimeActivity = () => activity ??= params.readRuntimeActivity();
    const backgroundSteering = params.allowBackgroundSteering !== false
        ? readBackgroundSteeringInvocation(params.foregroundState, params.deliveryTiming, readRuntimeActivity)
        : null;
    if (backgroundSteering) {
        for (const row of ordered) {
            const exactAction = selectExactAction(row, [backgroundSteering]);
            if (exactAction) return exactAction;
        }
    }

    const candidate = selectFifoCandidate(ordered);
    if (candidate.deliveryState !== null && candidate.deliveryState !== undefined) {
        return { deferredReason: 'waiting_for_predecessor' };
    }
    const action = normalizePendingRequestedActionV1(candidate.requestedAction, 'stored');
    if (action.kind === 'reset_start') return { deferredReason: 'waiting_for_quota_reset' };

    if (params.foregroundState !== 'ready') {
        return { deferredReason: 'waiting_for_foreground_turn' };
    }
    const runtimeActivity = params.deliveryTiming === 'after_runtime_idle'
        ? readRuntimeActivity()
        : 'idle';
    if (runtimeActivity !== 'idle') {
        return {
            deferredReason: runtimeActivity === 'active'
                ? 'waiting_for_runtime_activity'
                : 'runtime_activity_unknown',
        };
    }
    return { localId: candidate.localId, providerAction: 'send' };
}
