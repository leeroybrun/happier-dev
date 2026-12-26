import type { ReviewEngineInventory, ReviewEngineListItem, ReviewEngineProfileSelection, ReviewEngineScope } from '@happier-dev/protocol/reviews/reviewEngines';
import { ReviewWalkthroughResponseSchema, type ReviewFindingIdentity } from '@happier-dev/protocol/reviews/reviewNarration';
import type { ActionExecuteFailure, ActionExecuteResult} from '@happier-dev/protocol/actions/actionExecutionResult';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';
import type { ActionExecutorContext } from '@happier-dev/protocol/actions/executor/types';
import { readReviewStartActionResultV1 } from '@happier-dev/protocol/actions/specs/executionRunCompletion';
import { ReviewStartInputSchema } from '@happier-dev/protocol/reviews/reviewStart';

import { createDefaultActionExecutor } from '@/sync/ops/actions/defaultActionExecutor';
import { readActionExecutionFailureRecord, resolveActionExecutionFailureMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { captureScmComparisonForSession } from '@/sync/ops/scmDiffSummary/generate';
import { scmComparisonSourceOf, scmReviewComparisonOfCaptured, type ScmReviewComparisonSelector } from '@/sync/domains/scm/diffSummary/selection';
import {
    buildReviewStartWithWalkthroughInput,
    type ReviewWalkthroughEngine,
    type ReviewWalkthroughPlan,
} from '@/sync/domains/reviews/reviewWalkthroughPlan';

/**
 * The Session operations behind a review that explains itself (Walkthrough lab WT5): list the engines
 * that can review, start one review of a captured comparison, ask a finished review for its walkthrough,
 * and explicitly ask for an explanation of chosen findings. Each goes through the canonical Action front
 * door (`review.engines.list`, `review.start`, `review.walkthrough`, `review.explain_findings`), so UI,
 * voice and agents share one validation and permission path. Nothing here calls a model directly.
 */
type Failure = Readonly<Pick<ActionExecuteFailure, 'ok' | 'error'> & Partial<Omit<ActionExecuteFailure, 'ok' | 'error'>>>;

function failure(result: unknown, fallback: string): Failure {
    const envelope = readActionFailureEnvelope(result, { treatReturnedErrorEnvelopeAsFailure: true });
    if (envelope) return envelope;
    const record = result && typeof result === 'object' ? result as { errorCode?: unknown } : {};
    return {
        ok: false,
        error: resolveActionExecutionFailureMessage(result, fallback) ?? fallback,
        ...(typeof record.errorCode === 'string' ? { errorCode: record.errorCode } : {}),
    };
}

function executorFor(serverId: string | null) {
    return createDefaultActionExecutor({ resolveServerIdForSessionId: () => serverId });
}

type ReviewNarrationTarget = Readonly<{ sessionId: string; machineId?: never } | { sessionId: null; machineId: string }>;
function narrationTarget(params: ReviewNarrationTarget & Readonly<{ serverId: string | null; cwd: string; accountId?: string }>) {
    const context: ActionExecutorContext = {
        ...(params.serverId ? { serverId: params.serverId } : {}),
        ...(params.accountId ? { expectedAccountId: params.accountId } : {}),
        ...(params.sessionId !== null ? { defaultSessionId: params.sessionId } : {
            externalActionTarget: { kind: 'machine', machineId: params.machineId,
                project: { machineId: params.machineId, directory: params.cwd } },
            executionRunTargetMachineId: params.machineId,
        }),
    };
    return { input: params.sessionId !== null ? { sessionId: params.sessionId } : { target: { kind: 'detached' as const } }, context };
}

/** Exact-target discovery uses the same daemon projection as REST, CLI and voice. */
export async function listReviewEngines(params: Readonly<{
    sessionId: string | null;
    machineId?: string;
    serverId: string | null;
    expectedAccountId?: string;
    includeDisabled?: boolean;
    scope?: ReviewEngineScope;
    profileSelections?: readonly ReviewEngineProfileSelection[];
    signal?: AbortSignal;
}>): Promise<Readonly<{ ok: true; inventory: ReviewEngineInventory }> | Failure> {
    const result = await executorFor(params.serverId).execute(
        'review.engines.list',
        { sessionId: params.sessionId, ...(!params.sessionId && params.machineId ? { machineId: params.machineId } : {}),
            ...(params.scope ? { scope: params.scope } : {}),
            ...(params.includeDisabled !== undefined ? { includeDisabled: params.includeDisabled } : {}),
            ...(params.profileSelections?.length ? { profileSelections: params.profileSelections } : {}) },
        { ...(params.sessionId ? { defaultSessionId: params.sessionId } : {}), ...(params.serverId ? { serverId: params.serverId } : {}),
            ...(params.expectedAccountId ? { expectedAccountId: params.expectedAccountId } : {}),
            ...(params.signal ? { signal: params.signal } : {}),
            ...(!params.sessionId && params.machineId ? { externalActionTarget: { kind: 'machine' as const, machineId: params.machineId },
                executionRunTargetMachineId: params.machineId } : {}) },
    );
    if (!result.ok) return failure(result, 'review_engines_unavailable');
    // The shared Action adapter validates ReviewEngineInventorySchema at the transport boundary.
    return { ok: true, inventory: result.result as ReviewEngineInventory };
}

/** The narration controls use the same engine row as the launcher. */
export function projectReviewWalkthroughEngine(item: ReviewEngineListItem): ReviewWalkthroughEngine {
    return { ...item, structuredNarration: item.capabilities.structuredNarration };
}

export function projectReviewWalkthroughEngines(inventory: ReviewEngineInventory): readonly ReviewWalkthroughEngine[] {
    return inventory.items.map(projectReviewWalkthroughEngine);
}

async function resolveComparisonId(params: Readonly<{
    sessionId: string | null;
    machineId?: string;
    serverId: string | null;
    cwd: string;
    comparison: ScmReviewComparisonSelector;
    comparisonId?: string | null;
}>): Promise<Readonly<{ ok: true; comparisonId: string }> | Failure> {
    const existing = params.comparisonId ?? params.comparison.comparisonId;
    if (existing) return { ok: true, comparisonId: existing };
    if (!params.sessionId && (!params.machineId || params.comparison.kind === 'session' || params.comparison.kind === 'turnCheckpoint')) {
        return { ok: false, error: 'review_comparison_unavailable', errorCode: 'review_comparison_unavailable' };
    }
    const captured = await captureScmComparisonForSession({
        ...(params.sessionId ? { sessionId: params.sessionId } : { machineId: params.machineId! }),
        serverId: params.serverId,
        input: { cwd: params.cwd, source: scmComparisonSourceOf(params.comparison, params.sessionId ?? '') },
    });
    if (!captured.success) {
        const { success: _success, ...failure } = captured;
        return { ...failure, ok: false };
    }
    return { ok: true, comparisonId: captured.comparison.id };
}

export type ReviewOfComparisonStarted = Readonly<{
    ok: true;
    comparisonId: string;
    reviewRunIds: readonly string[];
    /** Engines whose review did not start; said out loud, not dropped. */
    notStartedEngineIds: readonly string[];
    /** The walkthrough could not be admitted although the review started; the findings still arrive. */
    narrationError: string | null;
}>;

/** One review of the exact comparison on screen; the comparison is captured first and named by its id. */
export async function startReviewOfComparison(params: Readonly<{
    sessionId: string | null;
    machineId?: string;
    serverId: string | null;
    cwd: string;
    comparison: ScmReviewComparisonSelector;
    comparisonId?: string | null;
    plan: ReviewWalkthroughPlan;
    instructions: string;
    launchInput?: Record<string, unknown>;
    /** The launcher owns exact-target admission, Session resume and Action dispatch. */
    start: (input: Record<string, unknown>) => Promise<ActionExecuteResult>;
}>): Promise<ReviewOfComparisonStarted | Failure> {
    if (params.sessionId === null && !params.machineId) {
        return { ok: false, error: 'review_comparison_unavailable', errorCode: 'review_comparison_unavailable' };
    }
    const captured = await resolveComparisonId(params);
    if (!captured.ok) return captured;
    const walkthroughInput = buildReviewStartWithWalkthroughInput({
        ...(params.sessionId !== null ? { sessionId: params.sessionId }
            : { sessionId: null, machineId: params.machineId!, cwd: params.cwd }),
        plan: params.plan, instructions: params.instructions, comparisonId: captured.comparisonId,
        pending: params.comparison.kind === 'workingTree',
    });
    const input = {
        ...params.launchInput,
        ...walkthroughInput,
        reviewers: params.launchInput?.reviewers ?? walkthroughInput.reviewers,
    };
    const result = await params.start(input);
    if (!result.ok) return failure(result, 'review_start_failed');
    const selection = ReviewStartInputSchema.safeParse(input);
    const reviewStart = selection.success ? readReviewStartActionResultV1(result, selection.data) : null;
    if (!reviewStart || reviewStart.kind === 'outcome_unknown') return failure(result, 'review_start_failed');
    // Workflow admission identifies the accepted Review; executable leaf outcomes arrive later.
    if (reviewStart.kind === 'workflow') return { ok: true,
        comparisonId: captured.comparisonId, reviewRunIds: [], notStartedEngineIds: [], narrationError: null };
    if (reviewStart.startRefusal) return reviewStart.startRefusal;
    const output = (result.result ?? {}) as {
        narration?: { state?: unknown; error?: unknown } | null;
    };
    const reviewRunIds = reviewStart.runs.map(run => run.runId);
    // The canonical binding also identifies accepted human-only Reviews, which create no agent Runs.
    if (reviewRunIds.length === 0 && (!reviewStart.reviewRound || reviewStart.failed.length > 0)) {
        return failure(readActionExecutionFailureRecord(result) ?? result, 'review_start_failed');
    }
    return {
        ok: true,
        comparisonId: captured.comparisonId,
        reviewRunIds,
        notStartedEngineIds: reviewStart.failed.map(reviewer => reviewer.key),
        narrationError: output.narration?.state === 'failed'
            ? (typeof output.narration.error === 'string' ? output.narration.error : 'review_narration_failed')
            : null,
    };
}

/**
 * "Walk me through this" on a finished review. The host decides whether the reviewer's own Run can
 * continue (no review again) or one narrator writes from the findings and the captured comparison.
 */
export async function requestFinishedReviewWalkthrough(params: ReviewNarrationTarget & Readonly<{
    serverId: string | null;
    accountId?: string;
    cwd: string;
    runId: string;
    reviewRunIds: readonly string[];
    comparisonId: string | null;
    /** The comparison captured when the review carried none; pending changes, the default review scope. */
    fallbackComparison: ScmReviewComparisonSelector;
}>): Promise<Readonly<{ ok: true; comparisonId: string; comparison: ScmReviewComparisonSelector }> | Failure> {
    const captured = await resolveComparisonId({ ...params, comparison: params.fallbackComparison });
    if (!captured.ok) return captured;
    const target = narrationTarget(params);
    const result = await executorFor(params.serverId).execute(
        'review.walkthrough',
        { ...target.input, runId: params.runId, reviewRunIds: [...params.reviewRunIds], comparisonId: captured.comparisonId },
        target.context,
    );
    if (!result.ok) return failure(result, 'review_walkthrough_failed');
    const response = ReviewWalkthroughResponseSchema.safeParse(result.result);
    if (!response.success || response.data.comparisonId !== captured.comparisonId) {
        return { ok: false, error: 'review_comparison_unavailable', errorCode: 'review_comparison_unavailable' };
    }
    const comparison = scmReviewComparisonOfCaptured(response.data.comparison);
    if (!comparison) return { ok: false, error: 'review_comparison_unavailable', errorCode: 'review_comparison_unavailable' };
    return { ok: true, comparisonId: captured.comparisonId, comparison };
}

/** The explicit request: explain these findings in the walkthrough (a scoped refinement, never automatic). */
export async function requestExplainReviewFindings(params: ReviewNarrationTarget & Readonly<{
    serverId: string | null;
    accountId?: string;
    cwd: string;
    runId: string;
    reviewRunIds: readonly string[];
    resultId: string;
    expectedRevision: number;
    findingIds: readonly ReviewFindingIdentity[];
}>): Promise<Readonly<{ ok: true }> | Failure> {
    const target = narrationTarget(params);
    const result = await executorFor(params.serverId).execute(
        'review.explain_findings',
        {
            ...target.input, runId: params.runId, reviewRunIds: [...params.reviewRunIds], cwd: params.cwd,
            resultId: params.resultId, expectedRevision: params.expectedRevision, findingIds: params.findingIds.map((id) => ({ ...id })),
        },
        target.context,
    );
    if (!result.ok) return failure(result, 'review_explain_failed');
    const response = result.result as { success?: unknown };
    return response?.success === false ? failure(response, 'review_explain_failed') : { ok: true };
}
