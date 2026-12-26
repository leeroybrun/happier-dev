import * as React from 'react';
import { isPersonOnlyReviewRoundV1, type ReviewArtifactV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { ReviewNewRoundRefusalV1Schema, type ReviewNewRoundRefusalV1, type ReviewNewRoundScopeV1 } from '@happier-dev/protocol/reviews/reviewNewRoundScopeV1';
import type { WorkflowInvocationDetailV1 } from '@happier-dev/protocol/workflows/workflowProgressV1';
import { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import { describeKnownWorkflowRunFailure } from '@/components/workflows/presentation/workflowProblemPresentation';
import { useWorkflowInlineRunInvocations } from '@/components/workflows/run/useWorkflowInlineRunControls';
import { scmReviewComparisonOfSource } from '@/sync/domains/scm/diffSummary/selection';
import type { ServerAccountScope, ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';
import { Modal } from '@/modal';
import { resolveFilesComparisonLabel } from '@/components/sessions/files/comparison/filesComparison';
import { reviewRosterOf, type ReviewRoundReviewer } from '../reviewRoundReviewers';
import type { ReviewNewRoundPullRequest, ReviewNewRoundReviewer } from './ReviewNewRoundDialog';

type Round = ReviewArtifactV1['rounds'][number];
type NativeRef = Extract<Round['runs'][number], { kind: 'execution' }>;
/** A reviewer being retried, using the same identity the opened Review names. */
export type ReviewRetriedReviewer = Pick<ReviewRoundReviewer, 'reviewerId' | 'name' | 'agentId'>;

/** A pull request round, with the checkout it was started from, whose Git state can say what isn't pushed yet. */
function readPullRequest(round: Round | undefined, scope: ServerAccountScope | null): ReviewNewRoundPullRequest | undefined {
    const capture = round?.comparisonCapture;
    if (!scope || capture?.input.source.kind !== 'pullRequest') return undefined;
    const { serverId } = scope;
    const { source, sessionId, cwd } = capture.input;
    return { serverId, number: source.locator.number, reviewedHead: round?.reviewedHead, ...(sessionId ? { sessionId }
        : capture.target.kind === 'machine' ? { folder: { serverId, machineId: capture.target.machineId, rootPath: cwd } } : {}) };
}

type RoundStartResult = Readonly<{ refusal: ReviewNewRoundRefusalV1 | null; failure?: string }>;

/** The preparation stopped and nothing more follows on its own; waiting for approval is not one of these. */
const STOPPED_PREPARE_LIFECYCLES: ReadonlySet<string> = new Set(['failed', 'needs_attention', 'outcome_uncertain']);

/** The round is recorded once its Workflow has prepared it; until then only the Run can say why it did not start. */
export function projectReviewNewRoundWorkflowResult(invocations: readonly WorkflowInvocationDetailV1[]): RoundStartResult | null {
    const prepare = invocations.find(({ progress }) => progress.invocationPath.blockId === 'prepare'
        && progress.invocationPath.scope.length === 0);
    const failed = prepare && STOPPED_PREPARE_LIFECYCLES.has(prepare.index.lifecycle) ? prepare
        : invocations.find(({ index }) => index.parentRecordId === null && index.lifecycle === 'failed');
    if (failed && prepare?.index.lifecycle !== 'completed') {
        const reason = failed.progress.reason;
        const refusal = ReviewNewRoundRefusalV1Schema.safeParse(reason?.failureCause?.errorCode ?? reason?.code);
        if (refusal.success) return { refusal: refusal.data };
        const errorCode = reason?.failureCause?.errorCode ?? reason?.code;
        return { refusal: null, failure: resolveActionExecutionErrorMessage({ errorCode, error: reason?.message, details: reason?.details },
            reason?.message ?? (errorCode ? describeKnownWorkflowRunFailure(errorCode)?.message : undefined) ?? t('common.error')) };
    }
    if (prepare?.index.lifecycle === 'completed' || prepare?.index.lifecycle === 'cancelled'
        || invocations.some(({ index }) => index.parentRecordId === null && index.lifecycle === 'cancelled')) {
        return { refusal: null };
    }
    return null;
}

function ReviewNewRoundWorkflowResult(props: Readonly<{
    runId: string;
    lifetime: ServerAccountScopeLifetime;
    onSettled: (result: RoundStartResult) => void;
}>) {
    const { runId, lifetime, onSettled } = props;
    const { byRunId } = useWorkflowInlineRunInvocations({ runIds: [runId], accountLifetime: lifetime, enabled: true });
    const invocations = byRunId.get(runId);
    React.useEffect(() => {
        const result = invocations && projectReviewNewRoundWorkflowResult(invocations);
        if (result && lifetime.isCurrent()) onSettled(result);
    }, [invocations, lifetime, onSettled]);
    return null;
}

/** Repeat the opened Review through its public Action, retaining mounted approval and Account custody. */
export function useReviewNewRound(input: Readonly<{
    scope: ServerAccountScope | null;
    record: ReviewArtifactV1 | null;
    canEdit: boolean;
    people: readonly ReviewNewRoundReviewer[];
}>) {
    const execution = useMountedActionExecution(input.canEdit ? input.scope : null);
    const previous = input.canEdit ? input.record?.rounds.at(-1) : undefined;
    const personOnly = previous !== undefined && isPersonOnlyReviewRoundV1(previous);
    // A round whose start was refused has no Run; the next one repeats the last Run there was.
    const runs = personOnly || !input.canEdit ? undefined : input.record?.rounds.filter(round => round.runs.length > 0).at(-1)?.runs;
    const native = runs?.find((run): run is NativeRef => run.kind === 'execution');
    const workflow = runs?.find(run => run.kind === 'workflow');
    const available = input.canEdit && execution.ready && previous?.state !== 'running' && (personOnly || Boolean(native || workflow));
    // A started round appears only once it is prepared: until then its Run is followed here, so the page can say it is
    // starting or why it could not start.
    const [startAttempt, setStartAttempt] = React.useState<Readonly<{
        lifetime: ServerAccountScopeLifetime;
        reviewId: string;
        roundOrdinal: number;
        outcome: { runId: string } | { refusal: ReviewNewRoundRefusalV1 } | { failedRunId: string; message: string };
    }> | null>(null);
    const activeStart = startAttempt && startAttempt.lifetime === execution.binding
        && startAttempt.reviewId === input.record?.reviewId && startAttempt.roundOrdinal === previous?.ordinal ? startAttempt : null;
    const open = React.useCallback(async (scope?: ReviewNewRoundScopeV1) => {
        if (!available || !input.record || !previous || activeStart && 'runId' in activeStart.outcome) return;
        const rangeOption = scope === undefined ? {} : { scope };
        const pullRequest = readPullRequest(previous, input.scope);
        const attempt = execution.binding
            ? { lifetime: execution.binding, reviewId: input.record.reviewId, roundOrdinal: previous.ordinal } : undefined;
        const onRangeRefusal = attempt && scope === 'new_commits'
            ? (refusal: ReviewNewRoundRefusalV1) => setStartAttempt({ ...attempt, outcome: { refusal } }) : undefined;
        if (workflow && execution.binding) {
            const { WorkflowReviewNewRoundDialog } = await import('./ReviewNewRoundDialogs');
            Modal.show({ component: WorkflowReviewNewRoundDialog, props: { previousRound: previous.ordinal,
                roster: reviewRosterOf(input.record.rounds), ...rangeOption, onRangeRefusal, pullRequest,
                onWorkflowStarted: attempt ? runId => setStartAttempt({ ...attempt, outcome: { runId } }) : undefined,
                reviewId: input.record.reviewId, runId: workflow.runId, lifetime: execution.binding, execute: execution.execute } });
            return;
        }
        if (native && execution.binding) {
            const { NativeReviewNewRoundDialog } = await import('./ReviewNewRoundDialogs');
            Modal.show({ component: NativeReviewNewRoundDialog, props: { previousRound: previous.ordinal,
                ...rangeOption, onRangeRefusal, pullRequest,
                reviewId: input.record.reviewId, reference: native, lifetime: execution.binding, execute: execution.execute, people: input.people } });
            return;
        }
        const { projectReviewNewRoundStart, showReviewNewRoundDialog } = await import('./ReviewNewRoundDialog');
        showReviewNewRoundDialog({ previousRound: previous.ordinal, reviewers: input.people, pullRequest,
            onStart: async () => {
                const result = await execution.execute('review.new_round', { reviewId: input.record!.reviewId, ...rangeOption });
                return projectReviewNewRoundStart(result, onRangeRefusal);
            } });
    }, [activeStart, available, execution.binding, execution.execute, input.people, input.record, input.scope, native, previous, workflow]);
    // Retrying reviewers that didn't finish starts a new round of the same Workflow with only them (`review.new_round
    // { runId, reviewerIds }`); a round its Workflow did not run has no per-reviewer retry.
    const retryAvailable = available && Boolean(workflow);
    const retry = React.useCallback(async (reviewers: readonly ReviewRetriedReviewer[]) => {
        if (!retryAvailable || !input.record || !previous || !workflow || !execution.binding || reviewers.length === 0) return;
        const attempt = { lifetime: execution.binding, reviewId: input.record.reviewId, roundOrdinal: previous.ordinal };
        const { WorkflowReviewNewRoundDialog } = await import('./ReviewNewRoundDialogs');
        Modal.show({ component: WorkflowReviewNewRoundDialog, props: { previousRound: previous.ordinal, reviewId: input.record.reviewId, runId: workflow.runId,
            roster: reviewRosterOf(input.record.rounds),
            lifetime: execution.binding, execute: execution.execute, retried: reviewers,
            onWorkflowStarted: runId => setStartAttempt({ ...attempt, outcome: { runId } }),
            retriedEveryone: previous.reviewerIds.every(id => reviewers.some(reviewer => reviewer.reviewerId === id)) } });
    }, [execution.binding, execution.execute, input.record, previous, retryAvailable, workflow]);
    // A Review whose rounds never got a Run has nothing to repeat: it starts again in the start form, which captures
    // the same comparison anew and says itself when that is no longer possible.
    const neverRan = previous?.state === 'failed' && !personOnly && !runs ? previous.comparisonCapture : undefined;
    const comparisonAgain = neverRan ? scmReviewComparisonOfSource(neverRan.input.source) : null;
    const startAgain = async () => {
        const lifetime = execution.binding;
        if (!neverRan || !comparisonAgain || !lifetime) return;
        const { presentReviewExecutionRunLaunchSelection } = await import('@/components/sessions/runs/launcher/reviewExecutionRunLaunchSelection');
        if (!lifetime.isCurrent()) return;
        const { sessionId, cwd } = neverRan.input;
        const modal = presentReviewExecutionRunLaunchSelection({ sessionId: sessionId ?? null, serverId: lifetime.scope.serverId,
            ...(sessionId ? {} : { workspace: { machineId: neverRan.target.machineId, cwd } }), draft: {}, isCurrent: lifetime.isCurrent,
            comparisonReview: { cwd, comparison: comparisonAgain, scopeLabel: resolveFilesComparisonLabel(comparisonAgain, null),
                defaultWalkthrough: Boolean(sessionId) } });
        const retirement = lifetime.onRetire(modal.close);
        void modal.result.finally(() => retirement.dispose());
    };
    const baselineHead = previous?.state === 'completed' || previous?.state === 'partial' ? previous.reviewedHead : undefined;
    const outcome = activeStart?.outcome;
    const startingRunId = outcome && 'runId' in outcome ? outcome.runId : null;
    const startResult = startingRunId && activeStart ? <ReviewNewRoundWorkflowResult key={startingRunId}
        runId={startingRunId} lifetime={activeStart.lifetime} onSettled={({ refusal, failure }) => {
            setStartAttempt(attempt => attempt !== activeStart ? attempt : refusal ? { ...attempt, outcome: { refusal } }
                : failure !== undefined ? { ...attempt, outcome: { failedRunId: startingRunId, message: failure } } : null);
        }} /> : null;
    return { available, open, baselineHead, rangeRefusal: outcome && 'refusal' in outcome ? outcome.refusal : null,
        startResult, starting: startingRunId !== null,
        startFailure: outcome && 'failedRunId' in outcome && previous
            ? { roundOrdinal: previous.ordinal + 1, runId: outcome.failedRunId, message: outcome.message } : null,
        retry: retryAvailable ? retry : null,
        startAgain: comparisonAgain && execution.ready ? startAgain : null,
        // The dialog where a stopped reviewer gets another Agent or model: its own retry, or a directly started Run's New round.
        changeEngine: retryAvailable ? retry
            : available && native ? () => open() : null, approval: execution.approval };
}
