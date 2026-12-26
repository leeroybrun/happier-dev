import * as React from 'react';
import { ReviewEngineInventorySchema, selectReviewEngineProfileRowV1, type ReviewEngineInventory, type ReviewEngineListItem } from '@happier-dev/protocol/reviews/reviewEngines';
import type { ReviewReviewerSelectionV1 } from '@happier-dev/protocol/reviews/reviewStart';
import type { ReviewArtifactV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { resolveReviewRunContinuityV1, type ReviewNewRoundRefusalV1, type ReviewNewRoundScopeV1 } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { prepareWorkflowRunStartV1, type WorkflowReviewNewRoundReviewerV1 } from '@happier-dev/protocol/workflows/workflowStartPreparationV1';
import { parseWorkflowRunStartActionResultReferenceV1 } from '@happier-dev/protocol/workflows/actionsV1';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { readAuthoredSessionModelSelection } from '@happier-dev/protocol/teams/credentials/sessionBindingIntentV1';
import { readActionFailureEnvelope } from '@happier-dev/protocol/actions/executor/actionFailureEnvelope';

import type { useMountedActionExecution } from '@/components/approvals/useMountedActionExecution';
import type { ServerAccountScopeLifetime } from '@/sync/domains/scope/serverAccountScope';
import { resolveActionExecutionErrorMessage } from '@/sync/ops/actions/resolveActionExecutionFailureMessage';
import { t } from '@/text';
import type { CustomModalInjectedProps } from '@/modal/types';
import { useExecutionRunHeaders } from '@/hooks/session/useExecutionRunHeaders';
import { SESSION_EXECUTION_RUN_LAUNCH_UNAVAILABLE_KEYS, useSessionExecutionRunLaunchability } from '@/hooks/session/useSessionExecutionRunLaunchability';
import { useSession } from '@/sync/domains/state/storage';
import type { ExecutionRunHeaderReference } from '@/sync/runtime/executionRuns/executionRunHeaderReads';
import { resolveExecutionRunBackendLabel, resolveExecutionRunAgentMarkId } from '@/components/sessions/runs/resolveExecutionRunBackendLabel';
import { ExecutionRunAgentMark } from '@/components/sessions/runs/ExecutionRunAgentMark';
import { resolveExecutionRunTitle } from '@/components/sessions/runs/resolveExecutionRunTitle';
import { useUnistyles } from 'react-native-unistyles';
import { createWorkflowRunDetailActions } from '@/sync/domains/workflows/workflowRunDetailActions';
import { useExecutableParticipantLabels } from '@/components/sessions/authoring/useExecutableParticipantLabel';
import { useSharePrincipalNames } from '@/components/sharing/sharePrincipalNames';
import { presentSharePrincipal, sharePrincipalKey } from '@/components/sharing/sharePrincipalPresentation';
import { Avatar } from '@/components/ui/avatar/Avatar';
import { resolveBundledAgentIdFromContributionIdentity } from '@/agents/catalog/catalog';

import { projectReviewNewRoundStart, ReviewNewRoundDialog, type ReviewNewRoundPullRequest, type ReviewNewRoundReviewer, type ReviewNewRoundStart } from './ReviewNewRoundDialog';

type Round = ReviewArtifactV1['rounds'][number];
type CostConsent = ReviewNewRoundReviewer['costConsent'];
type PricedWorkflowReviewer = Omit<WorkflowReviewNewRoundReviewerV1, 'continuity'>
    & Readonly<{ continuity: WorkflowReviewNewRoundReviewerV1['continuity'] | 'unavailable'; costConsent: CostConsent }>;
const NO_PREVIEW_ROWS: readonly PricedWorkflowReviewer[] = Object.freeze([]);
type NativeRef = Extract<Round['runs'][number], { kind: 'execution' }>;
type Execution = ReturnType<typeof useMountedActionExecution>;
type RoundScopeChoice = Readonly<{
    pullRequest?: ReviewNewRoundPullRequest;
    scope?: ReviewNewRoundScopeV1;
    onRangeRefusal?: (refusal: ReviewNewRoundRefusalV1) => void;
}>;
import { reviewRoundReviewerIdentity, type reviewRosterOf } from '../reviewRoundReviewers';
import { readReviewerRoleEngine, useReviewerEngineChanges } from './reviewerEngineChange';
import type { ReviewRetriedReviewer } from './useReviewNewRound';
type PreviewFailure = Readonly<{ message: string; code?: string }>;
type WorkflowPreview = Readonly<{ kind: 'loading' } | { kind: 'failed'; failure: PreviewFailure }
    | { kind: 'ready'; machineId: string; directory: string | null; reviewers: readonly PricedWorkflowReviewer[];
        /** Why no reviewer can run as it is; picking another Agent or model for one still can. */
        refusal?: PreviewFailure }>;

function previewFailure(error: unknown): PreviewFailure {
    return {
        message: resolveActionExecutionErrorMessage(error, t('common.error')),
        code: readActionFailureEnvelope(error)?.errorCode,
    };
}

async function readNewRoundInventory(execute: Execution['execute'], machineId: string,
    reviewers: readonly ReviewReviewerSelectionV1[]): Promise<ReviewEngineInventory> {
    if (!reviewers.some(reviewer => reviewer.kind === 'engine')) return { items: [] };
    const profileSelections = reviewers.flatMap(reviewer => reviewer.kind === 'engine' && reviewer.profileId
        ? [{ engineId: reviewer.engineId, profileId: reviewer.profileId,
            ...(reviewer.profileSourceCustody ? { profileSourceCustody: reviewer.profileSourceCustody } : {}) }] : []);
    const result = await execute('review.engines.list', { sessionId: null, machineId, includeDisabled: false,
        engineIds: [...new Set(reviewers.flatMap(reviewer => reviewer.kind === 'engine' ? [reviewer.engineId] : []))],
        ...(profileSelections.length ? { profileSelections } : {}) }, { executionRunTargetMachineId: machineId });
    if (!result.ok) throw createActionExecuteFailureError(result);
    return ReviewEngineInventorySchema.parse(result.result);
}

function costForReviewer(inventory: ReviewEngineInventory, reviewer: ReviewReviewerSelectionV1) {
    if (reviewer.kind !== 'engine') return undefined;
    const matchesEngine = (item: ReviewEngineListItem) => item.engineId === reviewer.engineId || item.value === reviewer.engineId;
    const item = reviewer.profileId
        ? selectReviewEngineProfileRowV1(inventory.selectionItems ?? inventory.items,
            { profileId: reviewer.profileId, profileSourceCustody: reviewer.profileSourceCustody }, matchesEngine)
        : inventory.items.find(matchesEngine);
    if (!item?.enabled) {
        const errorCode = item?.unavailableCode;
        if (errorCode) throw createActionExecuteFailureError({ ok: false, errorCode, error: errorCode });
        throw new Error(t('common.unavailable'));
    }
    return item.costConsent;
}

/** Each reviewer starts on its own, so one that is not available never keeps the others from running. */
export function priceWorkflowReviewers(inventory: ReviewEngineInventory,
    roster: readonly WorkflowReviewNewRoundReviewerV1[]): readonly PricedWorkflowReviewer[] {
    let refusal: unknown;
    const priced = roster.map((row): PricedWorkflowReviewer => {
        try {
            return { ...row, costConsent: costForReviewer(inventory, row.reviewer) };
        } catch (error) {
            refusal ??= error;
            return { ...row, continuity: 'unavailable', costConsent: undefined };
        }
    });
    if (refusal !== undefined && !priced.some(row => row.reviewer.kind !== 'person' && row.continuity !== 'unavailable')) throw refusal;
    return priced;
}

/** The rows stay when none of their engines can run: picking another Agent or model there is the way on. */
function previewWorkflowReviewers(inventory: ReviewEngineInventory, roster: readonly WorkflowReviewNewRoundReviewerV1[]) {
    try {
        return { reviewers: priceWorkflowReviewers(inventory, roster) };
    } catch (error) {
        return { refusal: previewFailure(error), reviewers: roster.map((row): PricedWorkflowReviewer => ({ ...row, costConsent: undefined,
            ...(row.reviewer.kind === 'person' ? {} : { continuity: 'unavailable' as const }) })) };
    }
}

/** What a reviewer that starts an Agent runs on today; an open Session's model is its own and isn't in the round. */
function readWorkflowReviewerEngine(reviewer: ReviewReviewerSelectionV1, agentId: string | null) {
    if (reviewer.kind === 'engine') return readReviewerRoleEngine(reviewer.runnerAgentTarget ?? reviewer.engineId,
        reviewer.modelSelection ?? reviewer.teamCredentialModel?.modelId ?? reviewer.modelId);
    return reviewer.kind === 'model' ? readReviewerRoleEngine(reviewer.launch.agentTarget,
        readAuthoredSessionModelSelection(reviewer.launch)?.ref) : agentId ? readReviewerRoleEngine(agentId) : undefined;
}

/** The accepted Workflow owns the repeat roster and a single replay, including every executable leaf. */
export function WorkflowReviewNewRoundDialog(props: CustomModalInjectedProps & RoundScopeChoice & Readonly<{
    previousRound: number; reviewId: string; runId: string; lifetime: ServerAccountScopeLifetime; execute: Execution['execute'];
    onWorkflowStarted?: (runId: string) => void;
    /** The Review's reviewers as its record names them, so they have the same names here as on its page. */
    roster: ReturnType<typeof reviewRosterOf>;
    /** Retry only these reviewers of the round (they did not finish); absent repeats the whole roster. */
    retried?: readonly ReviewRetriedReviewer[];
    /** The retried reviewers are the round's whole roster. */
    retriedEveryone?: boolean;
}>) {
    const [preview, setPreview] = React.useState<WorkflowPreview>({ kind: 'loading' });
    // A Review started before reviewer retry existed refuses it; the same dialog then offers the ordinary New round.
    const [retryRefused, setRetryRefused] = React.useState(false);
    const retriedReviewers = retryRefused ? undefined : props.retried;
    const retried = React.useMemo(() => retriedReviewers?.map(reviewer => reviewer.reviewerId), [retriedReviewers]);
    const retriedKey = retried?.join('\u0000') ?? null;
    const [attempt, retry] = React.useReducer(value => value + 1, 0);
    React.useEffect(() => {
        const controller = new AbortController();
        setPreview({ kind: 'loading' });
        void createWorkflowRunDetailActions({ accountLifetime: props.lifetime }).getRun(props.runId, controller.signal, { includeUsage: false })
            .then(async opened => {
                const prepared = prepareWorkflowRunStartV1({ definition: opened.authoredDefinition,
                    acceptedContext: opened.acceptedContext, replay: { runId: props.runId, intent: 'another_round' } });
                if (controller.signal.aborted) return;
                // A retry reads and prices only the reviewers it runs again; another reviewer's engine never blocks it.
                const roster = prepared.reviewReviewers && retried
                    ? prepared.reviewReviewers.filter(row => retried.includes(row.id)) : prepared.reviewReviewers;
                const { machineId } = opened.run;
                if (!machineId || !roster?.length) {
                    setPreview({ kind: 'failed', failure: { message: t('common.unavailable') } });
                    return;
                }
                const inventory = await readNewRoundInventory(props.execute, machineId, roster.map(row => row.reviewer));
                if (!controller.signal.aborted) setPreview({ kind: 'ready', machineId,
                    directory: opened.acceptedContext.workspaceTarget?.project.directory ?? null, ...previewWorkflowReviewers(inventory, roster) });
            }).catch(error => {
                if (!controller.signal.aborted) setPreview({ kind: 'failed', failure: previewFailure(error) });
            });
        return () => controller.abort();
        // The retried reviewers are part of what the preview reads (a refused retry reloads the whole roster).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attempt, props.execute, props.lifetime, props.runId, retriedKey]);
    const rows = preview.kind === 'ready' ? preview.reviewers : NO_PREVIEW_ROWS;
    const selected = React.useMemo(() => rows.map(row => row.reviewer), [rows]);
    const engines = useReviewerEngineChanges({ serverId: props.lifetime.scope.serverId,
        machineId: preview.kind === 'ready' ? preview.machineId : null, directory: preview.kind === 'ready' ? preview.directory : null });
    const labels = useExecutableParticipantLabels(selected, props.lifetime.scope.serverId);
    const principals = React.useMemo(() => selected.flatMap(reviewer => reviewer.kind === 'person' ? [reviewer.principal] : []), [selected]);
    const { names } = useSharePrincipalNames(principals.length > 0 ? principals : null, props.lifetime.scope.serverId);
    // A retried reviewer keeps its row and the page's name while the preview loads or its Machine doesn't answer; the
    // dialog's reason line says why it can't start, so the row adds no second "Unavailable".
    const reviewers = preview.kind !== 'ready' ? (retriedReviewers ?? []).map((reviewer): ReviewNewRoundReviewer => ({
        id: reviewer.reviewerId, label: reviewer.name, continuity: null,
        mark: reviewer.agentId ? <ExecutionRunAgentMark size={18} agentId={reviewer.agentId} /> : null,
    })) : rows.map((row, index): ReviewNewRoundReviewer => {
        const reviewer = row.reviewer;
        if (reviewer.kind === 'person') {
            const presented = presentSharePrincipal({ ref: reviewer.principal,
                name: names?.get(sharePrincipalKey(reviewer.principal)) ?? null, viewerAccountId: props.lifetime.scope.accountId });
            return { id: row.id, label: reviewer.principal.kind === 'account' && reviewer.principal.accountId === props.lifetime.scope.accountId
                ? t('reviewWalkthrough.detail.you') : presented.displayName,
                mark: presented.avatar ? <Avatar id={presented.avatar.id} imageUrl={presented.avatar.imageUrl ?? null} size={18} /> : null,
                continuity: row.continuity, required: reviewer.required };
        }
        const recorded = reviewRoundReviewerIdentity(props.roster, row.id);
        const presented: ReviewNewRoundReviewer = { id: row.id, label: (recorded.named ? recorded.name : null) ?? labels[index] ?? (reviewer.kind === 'engine' ? reviewer.engineId : t('runPage.intentTitles.review')),
            // The identity mark the row had while loading stays once the preview lands (U8 R6).
            mark: reviewer.kind === 'model' ? <ExecutionRunAgentMark size={18}
                agentId={resolveBundledAgentIdFromContributionIdentity(reviewer.launch.agentTarget.identity)} />
                : recorded.agentId ? <ExecutionRunAgentMark size={18} agentId={recorded.agentId} /> : null,
            continuity: row.continuity, costConsent: row.costConsent };
        return engines.present(presented, readWorkflowReviewerEngine(reviewer, recorded.agentId));
    });
    // Nothing could run as it was; a reviewer given another Agent or model can.
    const refusal = preview.kind === 'failed' ? preview.failure
        : preview.kind === 'ready' && engines.changed.size === 0 ? preview.refusal : undefined;
    return <ReviewNewRoundDialog {...props} reviewers={reviewers} retrying={retriedReviewers?.map(reviewer => reviewer.name)}
        retryingEveryone={Boolean(retriedReviewers && props.retriedEveryone)} ready={preview.kind === 'ready' && !refusal} loading={preview.kind === 'loading'}
        reason={refusal?.message ?? null} reasonCode={refusal?.code}
        onRetry={refusal ? retry : undefined}
        onStart={async costConsent => {
            if (preview.kind !== 'ready') return { ok: false, message: t('common.unavailable') };
            const result = await props.execute('review.new_round', { runId: props.runId, continuedReviewId: props.reviewId,
                ...(props.scope === undefined ? {} : { scope: props.scope }),
                ...(retried ? { reviewerIds: [...retried] } : {}),
                ...(engines.changed.size > 0 ? { reviewers: Object.fromEntries(engines.changed) } : {}), ...(costConsent ? { costConsent: true } : {}) }, {
                externalActionTarget: { kind: 'machine', machineId: preview.machineId } });
            if (!result.ok && retried && result.errorCode === 'review_reviewer_retry_unavailable') {
                setRetryRefused(true);
                return { ok: false, message: t('reviewWalkthrough.detail.retryReviewerUnavailable') };
            }
            if (result.ok && props.onWorkflowStarted && props.lifetime.isCurrent()) {
                const started = parseWorkflowRunStartActionResultReferenceV1(result);
                if (started) props.onWorkflowStarted(started.runId);
            }
            return projectReviewNewRoundStart(result, props.onRangeRefusal);
        }} />;
}

/** The sealed native reference demands only its own header, and only while confirmation is open. */
export function NativeReviewNewRoundDialog(props: CustomModalInjectedProps & RoundScopeChoice & Readonly<{
    previousRound: number; reviewId: string; reference: NativeRef; lifetime: ServerAccountScopeLifetime;
    execute: Execution['execute']; people: readonly ReviewNewRoundReviewer[];
}>) {
    const { theme } = useUnistyles();
    const [refresh, retry] = React.useReducer(value => value + 1, 0);
    const source = React.useMemo(() => props.reference.sessionId
        ? { kind: 'execution_run' as const, sessionId: props.reference.sessionId, runId: props.reference.runId }
        : { kind: 'execution_run' as const, machineId: props.reference.machineId, runId: props.reference.runId }, [props.reference]);
    const references = React.useMemo((): readonly ExecutionRunHeaderReference[] => [{ source, demanded: true,
        refreshKey: String(refresh) }], [refresh, source]);
    const headers = useExecutionRunHeaders(props.lifetime, references);
    const snapshot = headers.owner?.read(source);
    const run = snapshot?.run;
    const [costs, setCosts] = React.useState<Readonly<{ ready: boolean; costConsent?: CostConsent; failure?: PreviewFailure }>>({ ready: false });
    const profileSourceCustodyKey = JSON.stringify(run?.profileSourceCustody ?? null);
    const nativeSelection = React.useMemo((): ReviewReviewerSelectionV1 | null => run?.backendTarget.kind === 'builtInAgent'
        ? { kind: 'engine', engineId: run.backendTarget.agentId, ...(run.profileId ? { profileId: run.profileId } : {}),
            ...(run.profileSourceCustody ? { profileSourceCustody: run.profileSourceCustody } : {}) } : null,
        // Header publications reparse custody; the selected facts own the inventory request.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [run?.backendTarget.kind, run?.backendTarget.kind === 'builtInAgent' ? run.backendTarget.agentId : null, run?.profileId, profileSourceCustodyKey]);
    React.useEffect(() => {
        let active = true;
        if (!nativeSelection) { setCosts({ ready: Boolean(run) }); return; }
        setCosts({ ready: false });
        void readNewRoundInventory(props.execute, props.reference.machineId, [nativeSelection])
            .then(inventory => {
                if (active) setCosts({ ready: true, costConsent: costForReviewer(inventory, nativeSelection) });
            })
            .catch(error => { if (active) setCosts({ ready: false, failure: previewFailure(error) }); });
        return () => { active = false; };
    }, [nativeSelection, props.execute, props.reference.machineId, refresh, Boolean(run)]);
    const continuity = run ? resolveReviewRunContinuityV1(run, { kind: 'new_round' }) : null;
    const engines = useReviewerEngineChanges({ serverId: props.lifetime.scope.serverId, machineId: props.reference.machineId });
    const changed = run ? engines.changed.get(run.runId) : undefined;
    const ready = Boolean(run && (costs.ready || changed) && !snapshot?.loading && !snapshot?.failed && !snapshot?.unavailable);
    const reviewer = run ? engines.present({ id: run.runId,
        label: resolveExecutionRunBackendLabel(run.backendTarget) ?? resolveExecutionRunTitle(run),
        mark: <ExecutionRunAgentMark agentId={resolveExecutionRunAgentMarkId(run.backendTarget, theme)} size={18} />,
        // A finite engine resuming its interrupted scan says so; the Run owner decides it (reviewSavedWorkAvailable).
        continuity: !continuity?.ok ? 'unavailable' : continuity.savedWork ? 'continues_saved_work' : continuity.continuity,
        ...(costs.costConsent ? { costConsent: costs.costConsent } : {}) }, readReviewerRoleEngine(run.backendTarget,
        run.resolvedSelection?.modelSelection ?? run.resolvedSelection?.teamCredentialModel?.modelId ?? run.resolvedSelection?.modelId,
        run.requestedConfiguration?.reasoningEffort)) : null;
    // Another Agent or model never asks what the one it replaces costs, or whether that one can run.
    const costFailure = changed ? undefined : costs.failure;
    const onStart: ReviewNewRoundStart = async costConsent => {
        const result = await props.execute('review.new_round', { runId: props.reference.runId, continuedReviewId: props.reviewId,
            ...(props.scope === undefined ? {} : { scope: props.scope }),
            ...(props.reference.sessionId ? { sessionId: props.reference.sessionId } : { target: { kind: 'detached' } }),
            ...(changed ? { reviewer: changed } : {}), ...(costConsent ? { costConsent: true } : {}) }, props.reference.sessionId ? undefined : {
            executionRunTargetMachineId: props.reference.machineId });
        return projectReviewNewRoundStart(result, props.onRangeRefusal);
    };
    const failed = snapshot?.failed || snapshot?.unavailable;
    // A stopped Session can't show its Run or start one. Its launcher owns that sentence, so the Review form says the same.
    const sessionId = failed ? props.reference.sessionId ?? '' : '';
    const { serverId } = props.lifetime.scope;
    const blocked = useSessionExecutionRunLaunchability(sessionId, useSession(sessionId, serverId), serverId).launchUnavailableReason;
    const failedReason = !sessionId || !blocked ? t('common.unavailable') : blocked === 'machineOffline'
        ? t('sessionAgentActivity.roster.unavailable.machineOfflineUnnamed') : t(SESSION_EXECUTION_RUN_LAUNCH_UNAVAILABLE_KEYS[blocked]);
    return <ReviewNewRoundDialog {...props} reviewers={reviewer ? [reviewer, ...props.people] : props.people}
        ready={ready} loading={(snapshot?.loading ?? true) || Boolean(run && !changed && !costs.ready && !costs.failure)} onStart={onStart}
        reason={costFailure?.message ?? (failed ? failedReason : null)}
        reasonCode={costFailure?.code} onRetry={failed || costFailure ? retry : undefined} />;
}
