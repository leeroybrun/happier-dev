import { formatScmPullRequestRepository, ScmComparisonSourceSchema, ScmRevisionRangeV1Schema, type ScmComparison, type ScmComparisonSource } from '../scm/comparison.js';
import type { ScmLogListRequest, ScmLogListResponse } from '../scm/index.js';
import type { ScmComparisonCaptureInput, ScmComparisonCaptureOutput } from '../scm/diffSummary.js';
import { RpcError } from '../rpc/errors.js';
import { isPersonOnlyReviewRoundV1, readReviewRoundRangeV1, type ReviewArtifactV1, type ReviewRecordPortV1, type ReviewRecordStartResultV1,
  type ReviewRoundComparisonCaptureV1, type ReviewRoundStartV1, type ReviewSourceKindV1 } from './reviewArtifactV1.js';
import type { ReviewEarlierFindingV1, ReviewPrepareRoundInputV1, ReviewPreparedRoundV1 } from './reviewRoundActionsV1.js';
import { ReviewCommentListActionRequestV1Schema, ReviewCommentListResponseV1Schema, type ReviewCommentListActionRequestV1 } from './comments/actions.js';
import type { ReviewNewRoundRefusalV1, ReviewNewRoundScopeV1 } from './reviewNewRoundScopeV1.js';
import { reviewReviewerIdentitiesForStartV1, reviewReviewerIdsForStartV1, type ReviewBase, type ReviewStartInput } from './reviewStart.js';
import { readRecord } from '../inputs/inputRecords.js';
import type { ScmWorkingSnapshot } from '../scm/workingSnapshot.js';
import { resolveCapturedReviewScmScopeV1, type ReviewScmScopeBaseRefV1 } from './scope.js';

/** Review base inference is shared by Action capture and direct Run preparation. */
export function resolveReviewBaseRefV1(base: ReviewBase,
  snapshot?: Pick<ScmWorkingSnapshot, 'branch' | 'repo'>): ReviewScmScopeBaseRefV1 {
  if (base.kind === 'branch') return { source: 'explicit', ref: base.baseBranch };
  if (base.kind === 'commit') return { source: 'explicit', ref: base.baseCommit };
  const upstream = snapshot?.branch.upstream?.trim();
  if (upstream) return { source: 'branch_upstream', ref: upstream };
  const defaultBranch = snapshot?.repo.defaultRef?.trim() || snapshot?.repo.defaultBranch?.trim();
  if (defaultBranch) return { source: 'default_branch', ref: defaultBranch };
  return { source: 'unavailable', ref: null };
}

/** Explicit comparisons retain their selector; committed Review captures branch history. */
export async function resolveReviewComparisonSourceV1(input: Pick<ReviewStartInput, 'changeType' | 'base'>
  & Partial<Pick<ReviewStartInput, 'scope' | 'comparisonId' | 'scmPullRequestReviewScope' | 'source' | 'headRef'>>,
  readSnapshot?: () => Promise<Pick<ScmWorkingSnapshot, 'branch' | 'repo'> | undefined>): Promise<ScmComparisonSource | undefined> {
  if (input.scope === 'repository') return undefined;
  if (input.source !== undefined) return ScmComparisonSourceSchema.parse(input.source);
  if (input.comparisonId || input.scmPullRequestReviewScope) return undefined;
  if (input.changeType === 'committed') {
    const explicit = resolveReviewBaseRefV1(input.base);
    const base = explicit.ref ? explicit : resolveReviewBaseRefV1(input.base, await readSnapshot?.());
    if (!base.ref) throw new RpcError('Select a base for the committed Review; the repository has no upstream or default branch.', 'invalid_parameters');
    return { kind: 'branch', head: input.headRef ?? 'HEAD', base: base.ref };
  }
  // Everything not committed yet, staged or not: the tools that read the checkout can't leave staged changes out.
  return { kind: 'workingTree', area: 'both' };
}

function readReviewedHead(comparison: ScmComparison | undefined): string | undefined {
  return comparison && (comparison.source.kind === 'pullRequest' || comparison.source.kind === 'revisionRange')
    ? comparison.endpoints.after : undefined;
}

type PullRequestSource = Extract<ScmComparisonSource, { kind: 'pullRequest' }>;
type ReadRoundPullRequestHead = (input: ScmComparisonCaptureInput & { source: PullRequestSource }) => Promise<string | null>;
type ReadRoundHistory = (input: ScmLogListRequest) => Promise<ScmLogListResponse>;
type CaptureRoundComparison = (input: ScmComparisonCaptureInput) => Promise<ScmComparison>;
type RangeCapture = Readonly<{ comparison: ScmComparison; scopeInventory: ScmComparison['inventory'] }>;
type CaptureRoundRange = (input: ScmComparisonCaptureInput & {
  source: Extract<ScmComparisonSource, { kind: 'revisionRange' }>;
}) => Promise<RangeCapture>;

/** The saved comparison of the Review's latest round that compared its whole pull request. */
export function readReviewPullRequestCaptureV1(review: ReviewArtifactV1 | null | undefined) {
  for (let index = (review?.rounds.length ?? 0) - 1; index >= 0; index--) {
    const input = review?.rounds[index]?.comparisonCapture?.input;
    if (input?.source?.kind === 'pullRequest') return { ...input, source: input.source };
  }
}

function livePullRequestSource(source: PullRequestSource): PullRequestSource {
  const { baseOid: _base, headOid: _head, ...locator } = source.locator;
  return { kind: 'pullRequest', locator };
}

function refuseNewCommits(code: ReviewNewRoundRefusalV1): never {
  throw new RpcError(code, code);
}

/** Review admission carries a bounded index; file bodies stay pinned at the capture owner. */
export function projectPreparedReviewComparisonV1(
  captured: Pick<Extract<ScmComparisonCaptureOutput, { success: true }>, 'comparison' | 'page'>,
): ScmComparison {
  const { comparison, page } = captured;
  if (!page || page.nextCursor === null) return comparison;
  return { ...comparison, inventory: { ...comparison.inventory,
    state: comparison.inventory.state === 'complete' ? 'incomplete' : comparison.inventory.state,
    reasons: [...comparison.inventory.reasons,
      `Review index includes ${comparison.inventory.files.length} of ${page.totalFiles} captured files; remaining files are readable from the retained comparison.`] } };
}

/** Use the complete inventory only to determine scope. Reviewers retain the ordinary comparison projection. */
async function readRoundRange(
  input: Parameters<CaptureRoundRange>[0],
  deps: Readonly<{ captureComparison: CaptureRoundComparison; captureRange?: CaptureRoundRange }>,
): Promise<RangeCapture> {
  const capture = deps.captureRange ?? (async (request: Parameters<CaptureRoundRange>[0]) => {
    const comparison = await deps.captureComparison(request);
    return { comparison, scopeInventory: comparison.inventory };
  });
  const { comparison, scopeInventory } = await capture(input);
  if (comparison.source.kind !== 'revisionRange' || comparison.endpoints.before !== input.source.baseOid
    || comparison.endpoints.after !== input.source.headOid || (input.comparisonId && comparison.id !== input.comparisonId)
    || !(scopeInventory.enumerationComplete ?? (scopeInventory.state === 'complete'))) {
    refuseNewCommits('baseline_unavailable');
  }
  return { comparison, scopeInventory };
}

async function captureNewReviewCommits(input: Readonly<{
  previous: ReviewArtifactV1['rounds'][number] | undefined;
  pullRequest: Extract<ScmComparisonSource, { kind: 'pullRequest' }> | undefined;
  captureInput: ScmComparisonCaptureInput;
  captureComparison: CaptureRoundComparison;
  captureRange?: CaptureRoundRange;
  readPullRequestHead?: ReadRoundPullRequestHead;
  readHistory?: ReadRoundHistory;
}>): Promise<RangeCapture> {
  const { previous, pullRequest, captureInput, readPullRequestHead, readHistory } = input;
  if (!previous?.reviewedHead || (previous.state !== 'completed' && previous.state !== 'partial')
    || !pullRequest || !readHistory || !readPullRequestHead) refuseNewCommits('baseline_unavailable');
  const headOid = await readPullRequestHead({ ...captureInput, source: livePullRequestSource(pullRequest) });
  const range = ScmRevisionRangeV1Schema.safeParse({ kind: 'revisionRange', baseOid: previous.reviewedHead, headOid });
  if (!range.success) refuseNewCommits('baseline_unavailable');
  if (range.data.baseOid === range.data.headOid) refuseNewCommits('no_new_commits');
  const history = await readHistory({ cwd: captureInput.cwd, limit: 1, revisionRange: range.data });
  const evidence = history.revisionRange;
  if (!history.success || !evidence?.historyComplete || evidence.baseOid !== range.data.baseOid
    || evidence.headOid !== range.data.headOid) refuseNewCommits('baseline_unavailable');
  if (evidence.graphRelation === 'diverged') refuseNewCommits('baseline_not_ancestor');
  if (evidence.graphRelation !== 'forward') refuseNewCommits('baseline_unavailable');
  return readRoundRange({ ...captureInput, source: range.data }, input);
}

/** A person-only Review repeats its record and evidence without inventing execution. */
export async function prepareReviewHumanRoundV1(review: ReviewArtifactV1, deps: Readonly<{
  reviewRecords: Pick<ReviewRecordPortV1, 'start'>;
  workflowRunId?: string;
  captureComparison: (input: ScmComparisonCaptureInput, target: ReviewRoundComparisonCaptureV1['target']) => Promise<ScmComparison>;
  captureRange?: (input: Parameters<CaptureRoundRange>[0], target: ReviewRoundComparisonCaptureV1['target']) => Promise<RangeCapture>;
  readPullRequestHead?: (input: Parameters<ReadRoundPullRequestHead>[0], target: ReviewRoundComparisonCaptureV1['target']) => Promise<string | null>;
  readHistory?: (input: ScmLogListRequest, target: ReviewRoundComparisonCaptureV1['target']) => Promise<ScmLogListResponse>;
  scope?: ReviewNewRoundScopeV1;
  startedAt: number;
  signal?: AbortSignal;
}>): Promise<ReviewPreparedRoundV1> {
  const previous = review.rounds.at(-1);
  if (!previous) throw new RpcError('invalid_parameters', 'invalid_parameters');
  if (!isPersonOnlyReviewRoundV1(previous)) {
    throw new RpcError('Agents took part in this Review. Continue it by its Run: pass runId, and sessionId if the Run belongs to a Session.', 'invalid_parameters');
  }
  const retained = previous.comparisonCapture;
  const pullRequest = readReviewPullRequestCaptureV1(review)?.source;
  const newCommits = deps.scope === 'new_commits';
  if (newCommits && !retained) refuseNewCommits('baseline_unavailable');
  if (previous.comparisonId && !retained) throw new RpcError('invalid_parameters', 'invalid_parameters');
  let comparison: ScmComparison | undefined;
  if (retained) {
    const { comparisonId: _priorId, ...input } = retained.input;
    const captureComparison: CaptureRoundComparison = request => deps.captureComparison(request, retained.target);
    if (newCommits) {
      const { captureRange, readPullRequestHead, readHistory } = deps;
      const captured = await captureNewReviewCommits({ previous, pullRequest, captureInput: input, captureComparison,
        captureRange: captureRange && (request => captureRange(request, retained.target)),
        readPullRequestHead: readPullRequestHead && (request => readPullRequestHead(request, retained.target)),
        readHistory: readHistory && (request => readHistory(request, retained.target)),
      });
      if (!captured.scopeInventory.files.length) refuseNewCommits('no_changes_in_scope');
      comparison = captured.comparison;
    } else {
      comparison = await captureComparison(pullRequest ? { ...input, source: livePullRequestSource(pullRequest) } : input);
    }
  }
  const { reviewRound } = await deps.reviewRecords.start({ reviewId: review.reviewId, title: review.title,
    ...(deps.workflowRunId ? { workflowRunId: deps.workflowRunId } : {}),
    subjectKind: (newCommits || comparison?.source.kind === 'pullRequest') ? 'pull_request' : comparison ? 'comparison' : 'repository',
    sourceKind: 'direct', reviewerIds: [], reviewedHead: readReviewedHead(comparison),
    ...(comparison && retained ? { comparisonId: comparison.id, comparisonCapture: { ...retained,
      input: { ...retained.input, source: comparison.source, comparisonId: comparison.id } } } : {}),
    startedAt: deps.startedAt, initialState: 'completed', newRound: true, signal: deps.signal });
  return { reviewRound, ...(comparison ? { comparisonId: comparison.id, comparison } : {}) };
}

/** A retry of chosen reviewers narrows the next round to those admitted roster slots. */
function readRetriedReviewerIds(previousRoundContext: unknown, roster: readonly string[]): string[] | undefined {
  const requested = readRecord(previousRoundContext).reviewerIds;
  if (requested === undefined) return undefined;
  if (!Array.isArray(requested) || requested.length === 0
    || requested.some(id => typeof id !== 'string' || !roster.includes(id))) {
    throw new RpcError('Retry names a reviewer outside this Review', 'invalid_parameters');
  }
  return roster.filter(id => requested.includes(id));
}

type ReviewRoundPreparationInputV1 = Omit<ReviewPrepareRoundInputV1, 'reviewRound'> & (
  | Pick<ReviewPrepareRoundInputV1, 'reviewRound'>
  | Readonly<{ reviewStart: Omit<ReviewRoundStartV1, 'title' | 'startedAt' | 'signal'> }>
);

const FULL_OID = /^[0-9a-f]{40,64}$/i;
/** "HEAD", "@" and their ancestors ("HEAD~1", "@^") name no branch: only the resolved commit tells them apart. */
const HEAD_RELATIVE_REF = /^(?:HEAD|@)(?:[~^]\d*)*$/;

/** A full commit id reads as its short form, as the Review subject fact shows it. */
function shortReviewRefV1(ref: string): string {
  return FULL_OID.test(ref) ? ref.slice(0, 7) : ref;
}

/** A working folder is named by its own folder name; an absolute local path never becomes a title. */
function reviewFolderNameV1(path: string | undefined): string | undefined {
  return path?.split(/[\\/]+/).filter(Boolean).at(-1);
}

/**
 * The admitted comparison names a new Review; later rounds retain its stored title. Titles are shown to other
 * people (Team shared Reviews), so they carry names and short commit ids, never local paths. A list cuts a long
 * title's end, so what tells one Review from the next leads (a pull request's number and title, a branch, a folder)
 * and what its neighbours share follows.
 */
export function preparedReviewTitleV1(input: ReviewStartInput, comparison?: ScmComparison, captureSource?: ScmComparisonSource,
  admittedCwd?: string): string {
  const pullRequest = input.scmPullRequestReviewScope?.pullRequest;
  const knownTitle = readRecord(pullRequest).title;
  const explicitTitle = typeof knownTitle === 'string' ? knownTitle.trim() : '';
  const source = comparison?.source ?? captureSource;
  if (source?.kind === 'pullRequest') {
    const title = explicitTitle || comparison?.pullRequest?.title?.trim();
    return `#${source.locator.number}${title ? ` ${title}` : ''} · ${formatScmPullRequestRepository(source.locator)}`;
  }
  if (explicitTitle) return explicitTitle;
  // A change without a pull request is named within its project: "4173af4" alone doesn't say where it is.
  const folder = reviewFolderNameV1(input.cwd ?? comparison?.repository.rootPath ?? admittedCwd);
  // A worktree's folder often carries its branch's name, which then already leads.
  const inProject = (title: string) => folder && title.split(' · ')[0] !== folder ? `${title} · ${folder}` : title;
  // Every one of these is of the same kind of change, so the branch (or else the folder) tells them apart.
  const branch = comparison?.commitTarget?.ref?.replace(/^refs\/heads\//, '');
  const ofKind = (kind: string) => branch ? inProject(`${branch} · ${kind}`) : folder ? `${folder} · ${kind}` : kind;
  // A symbolic ref ("HEAD", "main") names the commit the capture resolved, so commit Reviews stay distinguishable.
  const resolved = comparison?.endpoints.after;
  switch (source?.kind) {
    case 'branch': return inProject(resolved && HEAD_RELATIVE_REF.test(source.head) ? shortReviewRefV1(resolved) : shortReviewRefV1(source.head));
    case 'commit': return inProject(!resolved || FULL_OID.test(source.commit) ? shortReviewRefV1(source.commit)
      : HEAD_RELATIVE_REF.test(source.commit) || resolved.toLowerCase().startsWith(source.commit.toLowerCase())
        ? shortReviewRefV1(resolved) : `${source.commit} @ ${shortReviewRefV1(resolved)}`);
    case 'revisionRange': return inProject(`${shortReviewRefV1(source.baseOid)} → ${shortReviewRefV1(source.headOid)}`);
    case 'workingTree': return ofKind('Working tree changes');
    case 'session': return ofKind('Session changes');
    case 'turnCheckpoint': return ofKind('Turn changes');
  }
  const reference = readRecord(pullRequest);
  if (typeof reference.number === 'number') return `Pull request #${reference.number}`;
  if (typeof reference.headBranch === 'string') return reference.headBranch;
  if (input.headRef) return shortReviewRefV1(input.headRef);
  return folder ?? (input.scope === 'repository' ? 'Whole repository' : 'Changes');
}

/** A list that can't be read never stops the round: its findings are then matched by their exact words only. */
async function readEarlierFindings(reviewId: string,
  listComments: (input: ReviewCommentListActionRequestV1) => Promise<unknown>): Promise<ReviewEarlierFindingV1[]> {
  try {
    const { items } = ReviewCommentListResponseV1Schema.parse(await listComments(
      ReviewCommentListActionRequestV1Schema.parse({ reviewId, includeHistory: true, allPages: true })));
    return items.flatMap(({ id, finding, findingIdentity, parentCommentId, tombstone }) => finding && findingIdentity && !parentCommentId && !tombstone
      ? [{ id, title: finding.title, ...(finding.filePath ? { filePath: finding.filePath } : {}),
        ...(finding.startLine ? { startLine: finding.startLine } : {}) }] : []);
  } catch { return []; }
}

/** One initial admission and round/comparison preparation owner for every reviewer path. */
export async function prepareReviewRoundV1(input: ReviewRoundPreparationInputV1, deps: Readonly<{
  reviewRecords: Pick<ReviewRecordPortV1, 'start'> & Partial<Pick<ReviewRecordPortV1, 'read'>>;
  captureComparison: CaptureRoundComparison;
  readPullRequestHead?: ReadRoundPullRequestHead;
  readHistory?: ReadRoundHistory;
  captureRange?: CaptureRoundRange;
  listComments?: (input: ReviewCommentListActionRequestV1) => Promise<unknown>;
  /** The names a later round shows; without it the round keeps the names admitted before. */
  readReviewerIdentities?: (input: ReviewStartInput) => Promise<ReturnType<typeof reviewReviewerIdentitiesForStartV1>>;
  cwd?: string;
  comparisonTarget?: ReviewRoundComparisonCaptureV1['target'];
  previousReview?: ReviewArtifactV1;
  sourceKind?: ReviewSourceKindV1;
  startedAt: number;
  workflowRunId?: string;
  signal?: AbortSignal;
}>): Promise<ReviewPreparedRoundV1 & Readonly<{ updateHandle?: ReviewRecordStartResultV1['updateHandle'] }>> {
  let comparison = input.comparison;
  let comparisonCapture = input.comparisonCapture;
  const isInitialAdmission = 'reviewStart' in input;
  const isNewRound = !isInitialAdmission && input.previousRoundContext !== undefined && input.previousRoundContext !== null;
  const newCommits = isNewRound && readRecord(input.previousRoundContext).scope === 'new_commits';
  if (newCommits && (input.reviewInput.scope === 'repository' || !deps.comparisonTarget)) refuseNewCommits('baseline_unavailable');
  let pinnedRound: ReviewArtifactV1['rounds'][number] | undefined;
  let scopeInventory: RangeCapture['scopeInventory'] | undefined;
  if ((!isInitialAdmission && !comparison && input.reviewInput.comparisonId) || (isNewRound && input.reviewInput.scope !== 'repository')) {
    let source = input.comparisonCapture?.source ?? comparison?.source ?? await resolveReviewComparisonSourceV1(input.reviewInput);
    const { comparisonId: retainedCaptureId, ...captureOptions } = input.comparisonCapture ?? {};
    let comparisonId = isNewRound ? undefined : input.reviewInput.comparisonId ?? retainedCaptureId;
    const review = isNewRound && (newCommits || !source || source.kind === 'revisionRange')
      ? deps.previousReview ?? await deps.reviewRecords.read?.(input.reviewRound.reviewId, deps.signal) : undefined;
    const previous = review?.rounds.at(-1);
    const cwd = input.comparisonCapture?.cwd ?? input.reviewInput.cwd ?? comparison?.repository.rootPath
      ?? deps.cwd ?? previous?.comparisonCapture?.input.cwd;
    if (!cwd && newCommits) refuseNewCommits('baseline_unavailable');
    if (!cwd) throw new RpcError('workspace_unavailable', 'workspace_unavailable');
    const boundSource = ScmComparisonSourceSchema.safeParse(input.reviewInput.source);
    const boundPullRequest = boundSource.success && boundSource.data.kind === 'pullRequest' ? boundSource.data : undefined;
    const pullRequest = readReviewPullRequestCaptureV1(review)?.source ?? (source?.kind === 'pullRequest' ? source : boundPullRequest);
    if (newCommits && deps.workflowRunId) {
      pinnedRound = review?.rounds.find(round => readReviewRoundRangeV1(round) && round.runs
        .some(run => run.kind === 'workflow' && run.runId === deps.workflowRunId));
      if (pinnedRound) {
        source = readReviewRoundRangeV1(pinnedRound)!;
        comparisonId = pinnedRound.comparisonCapture?.input.comparisonId;
        if (!comparisonId) refuseNewCommits('baseline_unavailable');
      }
    } else if (isNewRound && !newCommits && pullRequest) source = livePullRequestSource(pullRequest);
    source ??= pullRequest;
    if (!source && newCommits) refuseNewCommits('baseline_unavailable');
    if (!source) throw new RpcError('Review comparison capture requires the original source selector', 'invalid_parameters');
    comparisonCapture = { ...captureOptions, cwd, source,
      ...(comparisonId ? { comparisonId } : {}),
    };
    if (newCommits) {
      const range = pinnedRound && readReviewRoundRangeV1(pinnedRound);
      const captured = range
        ? await readRoundRange({ ...comparisonCapture, source: range }, deps)
        : await captureNewReviewCommits({ ...deps, previous, pullRequest, captureInput: comparisonCapture });
      ({ comparison, scopeInventory } = captured);
    } else {
      comparison = await deps.captureComparison(comparisonCapture);
    }
  }
  const scmReviewScope = comparison
    ? resolveCapturedReviewScmScopeV1(scopeInventory ? { ...comparison, inventory: scopeInventory } : comparison,
      input.reviewInput, newCommits ? 'stored_filter' : 'explicit')
    : undefined;
  if (scmReviewScope?.status === 'unsupported') {
    const diagnostic = scmReviewScope.diagnostics[0];
    throw new RpcError(diagnostic?.message ?? 'The selected review scope is unavailable.', diagnostic?.code ?? 'scm_status_unavailable');
  }
  if (newCommits && !scmReviewScope?.selectedPaths.length) refuseNewCommits('no_changes_in_scope');
  const { projection: _projection, ...retainedCaptureInput } = comparisonCapture ?? {};
  const roster = reviewReviewerIdsForStartV1(input.reviewInput);
  const retried = isNewRound ? readRetriedReviewerIds(input.previousRoundContext, roster) : undefined;
  const retryWorkflowRunId = retried ? readRecord(input.previousRoundContext).runId : undefined;
  const title = preparedReviewTitleV1(input.reviewInput, comparison, comparisonCapture?.source, comparisonCapture?.cwd ?? deps.cwd);
  const started = 'reviewStart' in input ? await deps.reviewRecords.start({ ...input.reviewStart,
    title,
    subjectKind: comparison?.source.kind === 'pullRequest' ? 'pull_request' : input.reviewStart.subjectKind,
    reviewedHead: readReviewedHead(comparison),
    startedAt: deps.startedAt, signal: deps.signal,
  }) : pinnedRound ? { reviewRound: { reviewId: input.reviewRound.reviewId, roundOrdinal: pinnedRound.ordinal },
    updateHandle: undefined, retryFromRuns: undefined } : isNewRound ? await deps.reviewRecords.start({
    reviewId: input.reviewRound.reviewId, title,
    subjectKind: (newCommits || comparison?.source.kind === 'pullRequest') ? 'pull_request' : comparison ? 'comparison' : 'repository',
    sourceKind: deps.sourceKind ?? 'workflow', reviewedHead: readReviewedHead(comparison),
    ...(deps.workflowRunId ? { workflowRunId: deps.workflowRunId } : {}),
    reviewerIds: retried ?? roster,
    ...(typeof retryWorkflowRunId === 'string' ? { retryWorkflowRunId } : {}),
    ...(await deps.readReviewerIdentities?.(input.reviewInput) ?? reviewReviewerIdentitiesForStartV1(input.reviewInput)),
    ...(comparison ? { comparisonId: comparison.id } : {}),
    ...(comparison && comparisonCapture && deps.comparisonTarget ? { comparisonCapture: {
      target: deps.comparisonTarget, input: { ...retainedCaptureInput,
        cwd: comparisonCapture.cwd, source: comparison.source, comparisonId: comparison.id },
    } } : {}),
    startedAt: deps.startedAt, newRound: true, signal: deps.signal,
  }) : { reviewRound: input.reviewRound, updateHandle: undefined, retryFromRuns: undefined };
  const reviewRound = started.reviewRound;
  const earlierFindings = isNewRound && deps.listComments ? await readEarlierFindings(reviewRound.reviewId, deps.listComments) : [];
  const skipped = retried ? roster.filter(id => !retried.includes(id)) : [];
  return { reviewRound, ...((isInitialAdmission || (isNewRound && deps.sourceKind === 'direct'))
    ? { updateHandle: started.updateHandle } : {}),
    ...(scmReviewScope ? { scmReviewScope } : {}), newRoundCostConsent: isNewRound ? readRecord(input.previousRoundContext).costConsent === true : null,
    ...(earlierFindings.length ? { earlierFindings } : {}),
    ...(skipped.length ? { skippedReviewers: Object.fromEntries(skipped.map(id => [id, true as const])) } : {}),
    retryFromRuns: Object.fromEntries(roster.map(id => [id, started.retryFromRuns?.[id] ?? null])),
    ...(comparison ? { comparisonId: comparison.id, comparison } : {}),
    ...(input.reviewInput.inlineThreshold === undefined ? {} : { inlineThreshold: input.reviewInput.inlineThreshold }) };
}
