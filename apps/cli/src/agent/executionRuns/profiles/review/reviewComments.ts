import { createHash, randomUUID } from 'node:crypto';

import type { ReviewRunKeyV1 } from '@happier-dev/protocol/sessions/creation/sessionRequesterBootstrapV1';
import { createReviewRecordPortV1, ReviewRoundBindingV1Schema, type ReviewRoundBindingV1, type ReviewRecordPortV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { prepareReviewRoundV1, projectPreparedReviewComparisonV1, readReviewPullRequestCaptureV1 } from '@happier-dev/protocol/reviews/prepareReviewRoundV1';
import { ReviewStartInputSchema } from '@happier-dev/protocol/reviews/reviewStart';
import type { ReviewNewRoundScopeV1 } from '@happier-dev/protocol/reviews/reviewRoundActionsV1';
import { ScmComparisonSourceSchema, type ScmComparison } from '@happier-dev/protocol/scm/comparison';
import { ScmLogListResponseSchema } from '@happier-dev/protocol/scm';
import type { ScmComparisonCaptureInput } from '@happier-dev/protocol/scm/diffSummary';
import { projectReviewQuestionSummaryV1, ReviewPublicationEvidenceSchema } from '@happier-dev/protocol/reviews/reviewPublicationEvidence';
import { buildReviewTriageTransitionRequestV1 } from '@happier-dev/protocol/reviews/comments/triageTransition';
import { createReviewFindingIdentityV1, createReviewFindingMessageHashV1, normalizeReviewFindingPathV1,
  readReviewFindingFoundAgainReasonV1, reviewFindingFoundAgainEvidenceV1, reviewFindingFoundAgainReasonV1 } from '@happier-dev/protocol/reviews/comments/findingIdentity';
import { ReviewCommentV1Schema } from '@happier-dev/protocol/reviews/comments/v1';
import { ReviewTriageOverlaySchema } from '@happier-dev/protocol/messages/structured/reviewFindingsV1';
import { parseReviewFollowUpV1 } from '@happier-dev/protocol/messages/structured/reviewFollowUpV1';
import { ReviewFindingContentSchema, ReviewFindingSeveritySchema, reviewFindingFallsBelowThreshold } from '@happier-dev/protocol/reviews/ReviewFinding';
import { ReviewCommentActionOutputSchemasV1, ReviewCommentBulkTransitionResponseV1Schema, stringifyReviewCommentPrincipalCanonicalJsonV1 } from '@happier-dev/protocol/reviews/comments/actions';
import type { ActionExecuteFailure, ReviewCommentAnchorV1, ReviewCommentCreateRequestV1, ReviewCommentFingerprintV1, ReviewCommentScopeV1, ReviewCommentV1, ReviewCommentPrincipalHeaderV1, ReviewFinding, ReviewTriageOverlay, ReviewTriageStatus } from '@happier-dev/protocol';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { normalizeActionExecutorThrownError } from '@happier-dev/protocol/actions/executor/resultProjection';
import { RpcError } from '@happier-dev/protocol/rpcErrors';
import { redactTranscriptSecrets } from '@/api/session/client/transport/transcriptSecretRedaction';
import { logger } from '@/ui/logger';

import { createCliReviewCommentActionExecutorFromCredentials, resolveCliReviewCommentPrincipalSigningContext, type ReviewCommentActionExecutor, type ReviewCommentCreateBatchItem } from '@/agent/reviews/comments/executor';
import { createAcknowledgedAccountArtifactTransport, createCredentialedAccountArtifactStore, projectRequesterReviewArtifactKey } from '@/api/artifacts/accountArtifactStore';
import { runWithServerHttpBaseUrl } from '@/api/client/serverHttpBaseUrl';
import { readRequesterAccountActionTransportContext } from '@/daemon/sessionEncryption/requesterAccountActionContext';
import type { HeldReviewRunKey } from '@/daemon/sessionEncryption/reviewRunKeyHandover';
import type { AdmittedRequesterSessionBootstrap } from '@/daemon/sessionEncryption/requesterSessionCredentials';
import type { ExternalActionExecutionAuthorizationV1 } from '@happier-dev/protocol/actions/externalActionApi';
import type { StoredCredentials } from '@/persistence';
import { createReviewCommentSnapshotResolver, resolveDeferredHostedPatchSide } from '@/agent/reviews/comments/snapshots';
import type { ExecutionRunActionResult, ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import { captureScmComparison, readCapturedScmComparison, readCapturedScmComparisonPage } from '@/scm/comparisons/captureScmComparison';
import { projectCapturedComparison } from '@/scm/comparisons/projectCapturedComparison';
import { readPullRequestComparisonHead, type ReadPullRequestComparisonPage } from '@/scm/comparisons/readPullRequestComparisonPage';
import { executeScmActionOperation } from '@/scm/actions/executeScmActionOperation';
import { runWithScmExecutionRunAccountScope } from '@/agent/runtime/bridges/executionRun/profileStart';
import { ReviewFollowUpIntentInputSchema } from '@/agent/reviews/followUp/reviewFollowUpIntentInput';
import { readSavedReviewDocument } from './savedReviewDocument';

type CreateBatchResults = Awaited<ReturnType<NonNullable<ReviewCommentActionExecutor['createBatch']>>>;

export type ReviewRunMaterialization = Readonly<{
  engineId: string;
  status: 'materialized' | 'partial' | 'failed';
  commentIds: readonly string[];
  comments: readonly Readonly<{ findingId: string; comment: Pick<ReviewCommentV1, 'id' | 'state' | 'serverRevision' | 'reviewId' | 'projectId' | 'workspace' | 'sessionId' | 'runId'> }>[];
  failures: readonly Readonly<{ findingId: string; errorCode: string } & Partial<Omit<ActionExecuteFailure, 'ok'>>>[];
}>;

export type ReviewRunCommentService = ReturnType<typeof createReviewRunCommentService>;

export type RequesterReviewRunPorts = Readonly<{
  execute: ReviewCommentActionExecutor;
  reviewRecords: Pick<ReviewRecordPortV1, 'read' | 'start' | 'settle' | 'linkExecutionRun'>;
  /** These ports hold a Discussion's key, so they end with their round. */
  holdsReviewKey?: true;
}>;

function createRequesterReviewRunPorts(requester: Readonly<{
  credentials: StoredCredentials;
  serverHttpBaseUrl: string;
  machineId: string;
  reviewRunKey?: ReviewRunKeyV1;
}>): RequesterReviewRunPorts {
  const { credentials, serverHttpBaseUrl, machineId, reviewRunKey } = requester;
  const reviewKey = projectRequesterReviewArtifactKey(reviewRunKey ?? credentials.heldWorkflowRun?.birth.reviewKey);
  const comments = createCliReviewCommentActionExecutorFromCredentials({
    credentials,
    ...(reviewKey ? { reviewKey } : {}),
    resolvePrincipalSigningContext: () => resolveCliReviewCommentPrincipalSigningContext(machineId),
  });
  const invoke = <T>(operation: () => T): T => runWithServerHttpBaseUrl(serverHttpBaseUrl, operation);
  const records = invoke(() => createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
    createCredentialedAccountArtifactStore(credentials, reviewKey ? { reviewKey } : {}),
  )));
  return {
    ...(reviewKey ? { holdsReviewKey: true as const } : {}),
    execute: Object.assign((...args: Parameters<ReviewCommentActionExecutor>) => invoke(() => comments(...args)), {
      createBatch: (...args: Parameters<NonNullable<ReviewCommentActionExecutor['createBatch']>>) =>
        invoke(() => comments.createBatch!(...args)),
    }),
    reviewRecords: {
      read: (...args) => invoke(() => records.read(...args)),
      start: input => invoke(() => records.start(input)),
      settle: input => invoke(() => records.settle(input)),
      linkExecutionRun: input => invoke(() => records.linkExecutionRun(input)),
    },
  };
}

export function bindRequesterReviewRunPorts(input: Readonly<{
  authorization?: ExternalActionExecutionAuthorizationV1;
  bootstrap?: Pick<AdmittedRequesterSessionBootstrap, 'credentials' | 'serverHttpBaseUrl' | 'attribution'>;
  /** What this Session's daemon left for exactly this request; the Session's own sign-in writes with it. */
  held?: HeldReviewRunKey | null;
}>): RequesterReviewRunPorts | undefined {
  if (input.held) return createRequesterReviewRunPorts(input.held);
  const requester = readRequesterAccountActionTransportContext(input.authorization);
  const binding = requester?.authorization.binding;
  if (requester && binding && 'machineId' in binding && typeof binding.machineId === 'string') {
    return createRequesterReviewRunPorts({ ...requester, machineId: binding.machineId });
  }
  if (input.bootstrap) {
    return createRequesterReviewRunPorts({ ...input.bootstrap, machineId: input.bootstrap.attribution.machineId });
  }
  return undefined;
}

export function createReviewRunCustodyRefusal() {
  return new RpcError('Review custody was not admitted for this Run', 'review_comment_permission_denied');
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>> : null;
}

function resultComment(value: unknown): ReviewCommentV1 {
  return ReviewCommentV1Schema.parse(record(value)?.comment);
}

function findingAnchor(finding: ReviewFinding, runId: string): ReviewCommentAnchorV1 {
  if (!finding.filePath) return { kind: 'finding', runId, findingId: finding.id };
  if (!finding.startLine) return { kind: 'file', filePath: finding.filePath };
  return finding.endLine && finding.endLine !== finding.startLine
    ? { kind: 'range', filePath: finding.filePath, startLine: finding.startLine, endLine: finding.endLine }
    : { kind: 'line', filePath: finding.filePath, line: finding.startLine };
}

function findingExplanation(finding: ReviewFinding): string {
  return [finding.summary === finding.title ? undefined : finding.summary, finding.whyItMatters, finding.evidence, finding.suggestion].filter(Boolean).join('\n\n');
}

/** The finding its own words name: the same place, title and explanation as before, or a new one. */
function exactFindingIdentity(finding: ReviewFinding) {
  return createReviewFindingIdentityV1({ path: finding.filePath, title: finding.title,
    fingerprint: { normalizedMessageHash: createReviewFindingMessageHashV1(finding.summary) } });
}

function storedTriageStatus(comment: ReviewCommentV1): ReviewTriageStatus | null {
  if (comment.reviewTriageStatus) return comment.reviewTriageStatus;
  return null;
}

export function projectReviewRunTriage(comments: readonly ReviewCommentV1[]): ReviewTriageOverlay {
  return { findings: comments.flatMap((comment) => {
    const status = storedTriageStatus(comment);
    if (!comment.findingId || !status) return [];
    const latest = comment.transitions.at(-1);
    return [{ id: comment.findingId, status, ...(latest?.reason ? { comment: latest.reason } : {}) }];
  }) };
}

type FoundAgain = Readonly<{ identity: string; lastReply?: ReviewCommentV1 }>;

type ReadCapturedComparisonPage = (input: Parameters<typeof readCapturedScmComparisonPage>[0])
  => Promise<Awaited<ReturnType<typeof readCapturedScmComparisonPage>> | null>;

/** Uses only the incumbent signed/encrypted ReviewComment transport and CAS owner. */
export function createReviewRunCommentService(deps: Readonly<{
  cwd: string;
  scope: ReviewCommentScopeV1;
  execute: ReviewCommentActionExecutor;
  reviewRecords?: Pick<ReviewRecordPortV1, 'start' | 'settle' | 'linkExecutionRun'> & Partial<Pick<ReviewRecordPortV1, 'read'>>;
  /** Host-bound live Session Agent; absence never falls back to Account user authority. */
  resolveTriageActor?: () => Extract<ReviewCommentPrincipalHeaderV1['actor'], { kind: 'agent' }> | null;
}>) {
  // These ports spend the installed Account; a Run consumes its start admission.
  const readPorts = (run?: Pick<ExecutionRunState, 'requesterReviewPorts' | 'installedReviewCustody'>) => {
    if (run?.requesterReviewPorts) return run.requesterReviewPorts;
    if (run?.installedReviewCustody === 'refused') throw createReviewRunCustodyRefusal();
    return deps;
  };
  /** A "new commits" round compares a range; its pull request is the one an earlier round of the same Review saved. */
  const readRangePullRequestUrl = async (run: ExecutionRunState | undefined, reviewId: string,
    readSessionPage: ReadCapturedComparisonPage | undefined): Promise<string | undefined> => {
    const capture = readReviewPullRequestCaptureV1(await readPorts(run).reviewRecords?.read?.(reviewId));
    if (!capture?.comparisonId) return undefined;
    const { cwd, sessionId, comparisonId } = capture;
    const request = { cwd, comparisonId, ...(sessionId ? { sessionId } : {}), projection: { kind: 'index' as const, limit: 1 } };
    const page = run ? await runWithScmExecutionRunAccountScope(run, () => readCapturedScmComparisonPage(request))
      : await readSessionPage?.(request);
    return page?.success ? page.comparison.pullRequest?.url : undefined;
  };
  /** A reviewer's answer about a finding stays with that finding, under the Run that reported it. */
  const saveFollowUpAnswer = async (run: ExecutionRunState): Promise<void> => {
    const answer = parseReviewFollowUpV1(run.structuredMeta?.payload);
    // An answer to the reviewer's own question belongs to that question, not to a finding.
    if (!answer?.findingIds?.length || answer.replyToQuestionId) return;
    const { execute } = readPorts(run);
    const asked = ReviewFollowUpIntentInputSchema.parse(run.intentInput).findings
      .flatMap(finding => finding.comment?.reviewId && answer.findingIds?.includes(finding.id)
        ? [{ reviewId: finding.comment.reviewId, commentId: finding.comment.id }] : []);
    const actor = { kind: 'executionRun' as const, agentId: run.backendId, runId: answer.parentRunRef.runId };
    await Promise.all(asked.map(async reference => {
      const parent = resultComment(await execute('reviews.comments.get', reference));
      // The App keeps a person's question with the finding; any other question stands above its answer.
      const question = answer.requestMarkdown;
      const replies = await execute('reviews.comments.list', { reviewId: reference.reviewId, authorKind: 'user', includeHistory: true, allPages: true })
        .then(value => ReviewCommentActionOutputSchemasV1['reviews.comments.list'].parse(value).items, () => []);
      const kept = replies.some(({ parentCommentId, body }) => parentCommentId === parent.id && body === question);
      await execute('reviews.comments.reply', { reviewId: reference.reviewId, parentCommentId: parent.id,
        ...(parent.projectId ? { projectId: parent.projectId } : {}), ...(parent.workspace ? { workspace: parent.workspace } : {}),
        expectedParentServerRevision: parent.serverRevision, body: kept ? answer.answerMarkdown : `${question.replace(/^/gm, '> ')}\n\n${answer.answerMarkdown}`,
        clientMutationId: `review-answer:${run.runId}:${parent.id}` }, { principal: { actor } });
    }));
  };
  /**
   * The findings a reviewer says it found again, by the comment that holds each one. Its own exact words win over a name.
   * Only this Review's own findings in the same file count, each for one reported finding; everything else is new.
   */
  const readFoundAgain = async (execute: ReviewCommentActionExecutor, reviewId: string,
    findings: readonly ReviewFinding[]): Promise<ReadonlyMap<ReviewFinding, FoundAgain>> => {
    const foundAgain = new Map<ReviewFinding, FoundAgain>();
    if (!findings.some(finding => finding.earlierFindingId)) return foundAgain;
    // A list that can't be read never costs the findings.
    const listed = await execute('reviews.comments.list', { reviewId, includeHistory: true, allPages: true })
      .then(value => ReviewCommentActionOutputSchemasV1['reviews.comments.list'].parse(value).items, () => []);
    const exact = new Map(findings.map(finding => [finding, exactFindingIdentity(finding)]));
    const reported = new Set(exact.values());
    const known = new Set(listed.flatMap(({ findingIdentity }) => findingIdentity && reported.has(findingIdentity) ? [findingIdentity] : []));
    const earlier = new Map(listed.map(comment => [comment.id, comment]));
    for (const finding of findings) {
      const comment = finding.earlierFindingId ? earlier.get(finding.earlierFindingId) : undefined;
      if (!comment?.findingIdentity || comment.parentCommentId || comment.tombstone || known.has(comment.findingIdentity)
        || known.has(exact.get(finding)!)
        || normalizeReviewFindingPathV1(comment.finding?.filePath) !== normalizeReviewFindingPathV1(finding.filePath)) continue;
      const lastReply = listed.filter(reply => reply.parentCommentId === comment.id && readReviewFindingFoundAgainReasonV1(reply))
        .reduce<ReviewCommentV1 | undefined>((last, reply) => last && last.createdAt > reply.createdAt ? last : reply, undefined);
      foundAgain.set(finding, { identity: comment.findingIdentity, ...(lastReply ? { lastReply } : {}) });
      earlier.delete(comment.id);
    }
    return foundAgain;
  };
  /**
   * A host lost after its findings were saved leaves them to the next one. The mutation id names the Run and the finding,
   * so when the reviewed file changed in between, the refused repeat is the finding that is already there.
   */
  const keepSavedBefore = async (execute: ReviewCommentActionExecutor, review: ReviewRoundBindingV1 | undefined, items: readonly ReviewCommentCreateBatchItem[],
    results: CreateBatchResults): Promise<CreateBatchResults> => {
    if (!review || !results.some(result => !result.ok && result.errorCode === 'review_comment_idempotency_conflict')) return results;
    const saved = await execute('reviews.comments.list', { reviewId: review.reviewId, includeHistory: true, allPages: true })
      .then(value => ReviewCommentActionOutputSchemasV1['reviews.comments.list'].parse(value).items, () => []);
    return results.map((result, index) => {
      if (result.ok || result.errorCode !== 'review_comment_idempotency_conflict') return result;
      const comment = saved.find(({ parentCommentId, findingIdentity }) => !parentCommentId && findingIdentity === items[index]!.input.findingIdentity);
      return comment ? { ok: true, comment, replayed: true } : result;
    });
  };
  /**
   * What a round adds to a finding it found again: the reviewer's own words when they differ from the finding's and from
   * the last round's that did, so a wrongly named finding can't hide another problem, and open work again when an Agent had recorded the fix. A person's own Fixed stays.
   */
  const keepFoundAgain = async (execute: ReviewCommentActionExecutor, roundOrdinal: number, reporter: Readonly<{ agentId: string; runId: string }>, mutation: string,
    principal: ReviewCommentCreateBatchItem['principal'], saved: ReviewCommentV1, reworded: ReviewFinding | undefined, lastReply: ReviewCommentV1 | undefined): Promise<ReviewCommentV1> => {
    const { id, reviewId, projectId, workspace } = saved;
    const scope = { ...(reviewId ? { reviewId } : {}), ...(projectId ? { projectId } : {}), ...(workspace ? { workspace } : {}) };
    const options = { principal: { actor: principal!.actor, ...(principal?.workflowScope ? { workflowScope: principal.workflowScope } : {}) } };
    let comment = saved;
    if (reworded) {
      const place = reworded.filePath ? `\`${reworded.filePath}${reworded.startLine ? `:${reworded.startLine}` : ''}\`` : '';
      const reason = reviewFindingFoundAgainReasonV1(roundOrdinal);
      const body = [`**${reworded.title}**`, [`${reason}, ${reworded.severity}`, place].filter(Boolean).join(', '),
        findingExplanation(reworded)].join('\n\n');
      const lastReason = lastReply && readReviewFindingFoundAgainReasonV1(lastReply);
      const repeated = lastReason && typeof lastReply?.body === 'string' && lastReply.body.replace(lastReason, reason) === body;
      if (!repeated) comment = ReviewCommentActionOutputSchemasV1['reviews.comments.reply'].parse(await execute('reviews.comments.reply', {
        ...scope, parentCommentId: id, expectedParentServerRevision: comment.serverRevision,
        body, evidence: [reviewFindingFoundAgainEvidenceV1(roundOrdinal)], clientMutationId: `review-found-again-words:${mutation}:${id}`,
        // The Run that reported the finding speaks about it, as it does when it is asked.
      }, { principal: { actor: { kind: 'executionRun', ...reporter } } })).parent;
    }
    const fixedBy = comment.state === 'resolved'
      ? comment.transitions.filter(({ toState }) => toState === 'resolved').at(-1)?.transitionedBy : undefined;
    if (!fixedBy || fixedBy.kind === 'user') return comment;
    try {
      return resultComment(await execute('reviews.comments.transition', { ...scope, commentId: id, toState: 'open', expectedState: 'resolved',
        expectedServerRevision: comment.serverRevision, reason: reviewFindingFoundAgainReasonV1(roundOrdinal),
        clientMutationId: `review-found-again:${mutation}:${id}` }, options));
    } catch (error) {
      // Another reviewer of the round may have opened it first; the finding itself is saved either way.
      logger.warn('[EXECUTION RUN] A finding found again could not be opened again', { commentId: id,
        code: normalizeActionExecutorThrownError(error, 'review.comments.materialize').errorCode });
      return comment;
    }
  };
  return {
    async prepareNewRound(run: ExecutionRunState, captureOptions?: Readonly<{
      readPullRequestComparisonPage: ReadPullRequestComparisonPage;
      signal?: AbortSignal;
    }>, scope?: ReviewNewRoundScopeV1) {
      const { reviewRecords } = readPorts(run);
      if (!reviewRecords) throw Object.assign(new Error('Review records are unavailable'), { code: 'review_record_unavailable' });
      const reviewInput = ReviewStartInputSchema.parse(run.intentInput);
      const reviewRound = ReviewRoundBindingV1Schema.parse(reviewInput.reviewRound);
      const cwd = run.launch?.cwd ?? deps.cwd;
      const prepare = async () => {
        const captured = reviewInput.comparisonId ? await readCapturedScmComparison({ cwd,
          comparisonId: reviewInput.comparisonId, ...(run.sessionId ? { sessionId: run.sessionId } : {}) }) : null;
        const source = ScmComparisonSourceSchema.safeParse(reviewInput.source ?? captured?.comparison.source);
        const captureComparison = (input: ScmComparisonCaptureInput) => captureScmComparison({ ...input,
          source: input.source!, // Round preparation supplies the retained selector for fresh capture.
          ...captureOptions,
          ...(run.sessionId ? { sessionId: run.sessionId } : {}),
        });
        const prepared = await prepareReviewRoundV1({ reviewInput, reviewRound,
          ...(captured ? { comparison: captured.comparison } : {}),
          ...(source.success ? { comparisonCapture: { cwd, source: source.data,
            ...(run.sessionId ? { sessionId: run.sessionId } : {}) } } : {}),
          previousRoundContext: { ...(scope === undefined ? {} : { scope }) },
        }, { reviewRecords, cwd, sourceKind: 'direct', startedAt: Date.now(), signal: captureOptions?.signal,
          ...(deps.scope.workspace ? { comparisonTarget: { kind: 'machine', machineId: deps.scope.workspace.machineId } } : {}),
          captureComparison: async input => (await captureComparison(input)).comparison,
          captureRange: async input => {
            const captured = await captureComparison(input);
            const page = projectCapturedComparison(captured, { kind: 'index' });
            if (!page.success) {
              throw createActionExecuteFailureError({ ...page, ok: false });
            }
            return { comparison: projectPreparedReviewComparisonV1(page), scopeInventory: captured.comparison.inventory };
          },
          readPullRequestHead: async ({ source }) => (await readPullRequestComparisonHead({ source,
            readPage: captureOptions?.readPullRequestComparisonPage }))?.headOid ?? null,
          readHistory: async input => ScmLogListResponseSchema.parse(await executeScmActionOperation({
            actionId: 'scm.log.list', input, workingDirectory: cwd, signal: captureOptions?.signal,
          })),
          listComments: input => readPorts(run).execute('reviews.comments.list', input),
        });
        const { updateHandle, ...launch } = prepared;
        const machineId = deps.scope.workspace?.machineId;
        const linkRun = updateHandle && machineId ? (runId: string) => reviewRecords.linkExecutionRun({
          ...launch.reviewRound, updateHandle, signal: captureOptions?.signal,
          run: { kind: 'execution', runId, machineId, ...(run.sessionId ? { sessionId: run.sessionId } : {}) },
        }) : undefined;
        return { ...launch, reviewInput, linkRun };
      };
      return await runWithScmExecutionRunAccountScope(run, prepare);
    },
    async failUnstartedRound(reviewRound: ReviewRoundBindingV1, run: ExecutionRunState,
      reason: Readonly<{ errorCode: string; error?: string }>): Promise<void> {
      const { reviewRecords } = readPorts(run);
      if (!reviewRecords) throw Object.assign(new Error('Review records are unavailable'), { code: 'review_record_unavailable' });
      const reviewerId = record(run.intentInput)?.reviewReviewerId;
      await reviewRecords.settle({ ...reviewRound, outcome: 'failed', finishedAt: Date.now(), runs: [],
        ...(typeof reviewerId === 'string' ? { reviewerOutcomes: [{ key: reviewerId, outcome: 'launch_failed', ...reason }] } : {}) });
    },
    async settleRound(run: ExecutionRunState): Promise<void> {
      if (run.structuredMeta?.kind === 'review_follow_up.v1') return saveFollowUpAnswer(run);
      const input = record(run.intentInput);
      if (run.intent !== 'review' || input?.reviewRoundSettlement !== 'execution') return;
      const { reviewRecords } = readPorts(run);
      const binding = ReviewRoundBindingV1Schema.safeParse(input.reviewRound);
      if (!binding.success) return;
      if (!reviewRecords || !deps.scope.workspace) {
        throw Object.assign(new Error('Artifact content is unavailable'), { code: 'artifact_content_unavailable' });
      }
      const evidence = ReviewPublicationEvidenceSchema.parse(record(run.structuredMeta?.payload) ?? record(run.latestToolResult) ?? {});
      const questionSummary = projectReviewQuestionSummaryV1(run.structuredMeta?.payload ?? run.latestToolResult);
      const outcome = run.status === 'cancelled' ? 'cancelled'
        : run.status === 'failed' || run.status === 'timeout' ? 'failed' : 'completed';
      const failure = outcome === 'failed' ? run.error : undefined;
      const settlement = { ...binding.data,
        outcome,
        reviewerOutcomes: typeof input.reviewReviewerId === 'string' ? [{ key: input.reviewReviewerId, runId: run.runId,
          outcome,
          ...(failure ? { errorCode: failure.code, ...(failure.message?.trim() ? { error: failure.message } : {}),
            failureCause: failure.failureCause, runtimeIssueV1: failure.runtimeIssueV1 } : {}),
          ...(questionSummary ? { questionSummary } : {}), reviewOutcome: evidence.reviewOutcome, quality: evidence.quality, materialization: evidence.materialization,
          startedAt: run.startedAtMs, ...(run.finishedAtMs === undefined ? {} : { finishedAt: run.finishedAtMs }) }] : [],
        finishedAt: run.finishedAtMs ?? Date.now(), summary: run.summary,
        runs: [{ kind: 'execution', runId: run.runId, machineId: deps.scope.workspace.machineId,
          ...(run.sessionId ? { sessionId: run.sessionId } : {}) }],
      } satisfies Parameters<ReviewRecordPortV1['settle']>[0];
      await reviewRecords.settle(settlement);
    },
    async materialize(params: Readonly<{
      findings: readonly ReviewFinding[];
      reviewedFingerprint: string | null;
      comparison?: ScmComparison;
      readCapturedFile?: Parameters<ReturnType<typeof createReviewCommentSnapshotResolver>>[0]['readCapturedFile'];
      /** Reads a saved comparison with a reviewer Session's own access; a Run reads with its Account's. */
      readCapturedComparisonPage?: ReadCapturedComparisonPage;
      review?: ReviewRoundBindingV1;
      workflowRunId?: string;
      workflowScope?: NonNullable<ReviewCommentPrincipalHeaderV1['workflowScope']>;
    }> & (Readonly<{ run: ExecutionRunState; session?: never }> | Readonly<{ run?: never; session: Readonly<{
      sessionId: string; localInputId: string; workflowRunId: string; stepId: string; invocationId: string;
      agentId: string; reviewerId: string; cwd?: string; intentInput?: unknown;
    }> }>)): Promise<ReviewRunMaterialization> {
      const engineId = params.run ? params.run.backendId : params.session.agentId;
      let execute: ReviewCommentActionExecutor;
      try {
        ({ execute } = readPorts(params.run));
      } catch (error) {
        const failure = normalizeActionExecutorThrownError(error, 'review.comments.materialize');
        return { engineId, status: 'failed', commentIds: [], comments: [],
          failures: params.findings.map(finding => ({ findingId: finding.id, errorCode: failure.errorCode })) };
      }
      const producingRunId = params.run ? params.run.runId : params.session.workflowRunId;
      const producingCallId = params.run ? params.run.callId : params.session.localInputId;
      const producingSessionId = params.run ? params.run.sessionId : params.session.sessionId;
      const workflowRunId = params.run ? params.workflowRunId : params.session.workflowRunId;
      const intentInput = params.run ? params.run.intentInput : params.session.intentInput;
      const launchCwd = params.run ? params.run.launch?.cwd : params.session.cwd;
      const runReview = ReviewRoundBindingV1Schema.safeParse(record(intentInput)?.reviewRound);
      const review = params.review ?? (runReview.success ? runReview.data : undefined);
      const comments: Array<ReviewRunMaterialization['comments'][number]> = [];
      const pending: Array<ReviewCommentCreateBatchItem & { findingId: string; reworded?: ReviewFinding; lastReply?: ReviewCommentV1 }> = [];
      const failures: Array<ReviewRunMaterialization['failures'][number]> = [];
      const input = record(intentInput);
      const savedImport = readSavedReviewDocument(input) !== undefined;
      const inlineThreshold = ReviewFindingSeveritySchema.safeParse(input?.inlineThreshold);
      const reviewerId = params.session?.reviewerId ?? (typeof input?.reviewReviewerId === 'string' ? input.reviewReviewerId : review ? null : engineId);
      const cwd = launchCwd ?? deps.cwd;
      const comparison = params.comparison ?? (typeof input?.comparisonId === 'string'
        ? await readCapturedScmComparison({ cwd, comparisonId: input.comparisonId,
          ...(producingSessionId ? { sessionId: producingSessionId } : {}) }).then(captured => captured.comparison, () => null)
        : undefined);
      const pullRequestUrl = comparison?.source.kind === 'pullRequest' ? comparison.pullRequest?.url
        : comparison?.source.kind === 'revisionRange' && review && params.findings.length > 0
          // A missing link never costs the finding.
          ? await readRangePullRequestUrl(params.run, review.reviewId, params.readCapturedComparisonPage).catch(() => undefined) : undefined;
      const resolveSnapshot = createReviewCommentSnapshotResolver();
      const foundAgain = review ? await readFoundAgain(execute, review.reviewId, params.findings) : undefined;
      const prepared = await Promise.all(params.findings.map(async finding => {
        try {
          if (!reviewerId) throw createActionExecuteFailureError({ ok: false, error: 'Review reviewer provenance is unavailable', errorCode: 'review_comment_invalid_request' });
          if (!review && !producingSessionId && !workflowRunId) throw createActionExecuteFailureError({ ok: false, error: 'Review scope is unavailable', errorCode: 'review_comment_session_unavailable' });
          const scope = deps.scope.workspace && launchCwd
            ? { ...deps.scope, workspace: { ...deps.scope.workspace, path: launchCwd } }
            : deps.scope;
          let anchor: ReviewCommentAnchorV1 = savedImport
            ? { kind: 'finding', runId: producingRunId, findingId: finding.id } : findingAnchor(finding, producingRunId);
          const resolvedSnapshot = savedImport ? null : await resolveSnapshot({
            cwd, anchor, comparison, readCapturedFile: params.readCapturedFile,
          });
          // Preserve the finding and its original location in the Review payload,
          // without inventing a code location when its evidence cannot be verified.
          if (!resolvedSnapshot && 'filePath' in anchor) {
            const deferredSide = resolveDeferredHostedPatchSide({ comparison, anchor });
            anchor = deferredSide && (anchor.kind === 'line' || anchor.kind === 'range') ? { ...anchor, side: deferredSide }
              : { kind: 'finding', runId: producingRunId, findingId: finding.id };
          } else if (resolvedSnapshot?.kind === 'text' && resolvedSnapshot.diffContext
            && (anchor.kind === 'line' || anchor.kind === 'range')) anchor = { ...anchor, side: resolvedSnapshot.diffContext.side };
          const snapshot = resolvedSnapshot ?? { kind: 'none' as const, capturedAt: Date.now() };
          const fingerprint: ReviewCommentFingerprintV1 = {
            normalizedMessageHash: createReviewFindingMessageHashV1(finding.summary), engineId,
            ...(finding.startLine ? { lineRange: { startLine: finding.startLine, endLine: finding.endLine ?? finding.startLine } } : {}),
          };
          const again = foundAgain?.get(finding);
          const findingIdentity = again?.identity ?? exactFindingIdentity(finding);
          const mutationSource = review
            ? JSON.stringify([review.reviewId, review.roundOrdinal, producingRunId, reviewerId,
              scope.workspace?.machineId ?? null, producingSessionId ?? null,
              ...(params.session ? [params.session.stepId, params.session.invocationId, params.session.localInputId] : []), findingIdentity])
            : `${producingRunId}\0${findingIdentity}`;
          const input: ReviewCommentCreateRequestV1 = {
            ...scope, ...(producingSessionId ? { sessionId: producingSessionId } : {}), runId: producingRunId, engineId, findingId: finding.id,
            findingIdentity, findingSeverity: finding.severity, reviewedFingerprint: params.reviewedFingerprint,
            ...(finding.scopeAttribution === undefined ? {} : { scopeAttribution: finding.scopeAttribution }),
            ...(finding.extensions === undefined ? {} : { extensions: finding.extensions }),
            finding: ReviewFindingContentSchema.parse({ ...finding,
              publicationPlacement: inlineThreshold.success && reviewFindingFallsBelowThreshold(finding.severity, inlineThreshold.data)
                ? 'summary' : undefined,
            }),
            ...(review ? { reviewId: review.reviewId, appearance: { roundOrdinal: review.roundOrdinal,
              runId: producingRunId, reviewerId,
              ...(scope.workspace ? { machineId: scope.workspace.machineId } : {}),
              ...(producingSessionId ? { sessionId: producingSessionId } : {}) } } : {}),
            anchor, snapshot, body: [finding.title, findingExplanation(finding)].filter(Boolean).join('\n\n'),
            authorIntent: record(intentInput)?.reviewCommentAuthorIntent === 'open' ? 'open' : 'propose', fingerprint,
            linkedRefs: [...(pullRequestUrl ? [{ kind: 'pullRequest' as const, url: pullRequestUrl }] : []), ...(params.run ? [{ kind: 'executionRun' as const, id: producingRunId }] : []), ...(producingSessionId ? [{ kind: 'session' as const, id: producingSessionId }] : [])],
            clientMutationId: `review-finding:${createHash('sha256').update(mutationSource).digest('hex')}`,
          };
          return { pending: { findingId: finding.id, ...(again ? { reworded: finding, lastReply: again.lastReply } : {}), input,
            principal: {
              ...(params.workflowScope ? { workflowScope: params.workflowScope } : {}),
              actor: workflowRunId
                ? { kind: 'workflow', runId: workflowRunId }
                : producingSessionId ? { kind: 'agent', agentId: engineId, sessionId: producingSessionId }
                  : { kind: 'executionRun', agentId: engineId, runId: producingRunId },
              currentIntent: {
                v: 1, kind: 'review_findings_materialization', actionId: 'reviews.comments.create',
                ...scope, ...(producingSessionId ? { sessionId: producingSessionId } : {}),
                ...(workflowRunId ? { workflowRunId: workflowRunId } : {}),
                runId: producingRunId, callId: producingCallId, agentId: engineId,
                effectBodySha256Base64Url: createHash('sha256').update(stringifyReviewCommentPrincipalCanonicalJsonV1(input)).digest('base64url'),
              },
            },
          } satisfies ReviewCommentCreateBatchItem & { findingId: string; reworded?: ReviewFinding; lastReply?: ReviewCommentV1 } };
        } catch (error) {
          const failure = normalizeActionExecutorThrownError(error, 'review.comments.materialize');
          return { failure: { findingId: finding.id, ...failure, error: redactTranscriptSecrets(failure.error) } };
        }
      }));
      for (const item of prepared) {
        if (item.pending) pending.push(item.pending);
        else if (item.failure) failures.push(item.failure);
      }
      if (pending.length) {
        try {
          if (!execute.createBatch) throw createActionExecuteFailureError({ ok: false, error: 'Review Comment batch transport is unavailable', errorCode: 'review_comment_request_failed' });
          const results = await keepSavedBefore(execute, review, pending, await execute.createBatch(pending));
          const kept = await Promise.allSettled(results.map(async (result, index) => result.ok && review
            ? keepFoundAgain(execute, review.roundOrdinal, { agentId: engineId, runId: producingRunId }, `${producingRunId}:${producingCallId}`, pending[index]!.principal,
              result.comment, pending[index]!.reworded, pending[index]!.lastReply) : null));
          for (const [index, result] of results.entries()) {
            const finding = pending[index]!;
            if (!result.ok) {
              const { ok: _ok, ...failure } = result;
              failures.push({ findingId: finding.findingId, ...failure });
              continue;
            }
            const again = kept[index]!;
            if (again.status === 'rejected') {
              // The finding is saved, the reviewer's new words are not: say so instead of losing them silently.
              const failure = normalizeActionExecutorThrownError(again.reason, 'review.comments.materialize');
              failures.push({ findingId: finding.findingId, ...failure, error: redactTranscriptSecrets(failure.error) });
            }
            const comment = (again.status === 'fulfilled' ? again.value : null) ?? result.comment;
            const { id, state, serverRevision, reviewId, projectId, workspace, sessionId, runId } = comment;
            comments.push({ findingId: finding.findingId, comment: { id, state, serverRevision, ...(reviewId ? { reviewId } : {}), ...(projectId ? { projectId } : {}), ...(workspace ? { workspace } : {}), ...(sessionId ? { sessionId } : {}), ...(runId ? { runId } : {}) } });
          }
        } catch (error) {
          const failure = normalizeActionExecutorThrownError(error, 'review.comments.materialize');
          failures.push(...pending.map(finding => ({ findingId: finding.findingId, ...failure, error: redactTranscriptSecrets(failure.error) })));
        }
      }
      return {
        engineId, status: failures.length === 0 ? 'materialized' : comments.length > 0 ? 'partial' : 'failed',
        commentIds: [...new Set(comments.map((entry) => entry.comment.id))], comments, failures,
      };
    },
    async triage(_runId: string, input: unknown, retainedFindings?: readonly ReviewFinding[]): Promise<ExecutionRunActionResult> {
      const parsed = ReviewTriageOverlaySchema.safeParse(input);
      if (!parsed.success) return { ok: false, errorCode: 'execution_run_invalid_action_input', error: 'Invalid triage overlay' };
      try {
        const actor = deps.resolveTriageActor?.();
        if (!actor) return { ok: false, errorCode: 'review_comment_principal_unavailable', error: 'The Session review principal is unavailable' };
        const options = { principal: { actor } };
        const comments: ReviewCommentV1[] = [];
        const targets = parsed.data.findings.map(finding => {
          const retained = retainedFindings?.find((entry) => entry.id === finding.id);
          const retainedComment = record(retained?.comment);
          const commentId = typeof finding.commentId === 'string' ? finding.commentId
            : typeof retainedComment?.id === 'string' ? retainedComment.id : null;
          return { finding, commentId };
        });
        if (targets.some(target => !target.commentId)) return { ok: false, errorCode: 'review_comment_reference_unavailable', error: 'The finding has no persisted comment reference' };
        if (!targets.length) return { ok: true, result: { triage: projectReviewRunTriage([]), commentIds: [] } };
        const listed = await deps.execute('reviews.comments.list', { commentIds: [...new Set(targets.map(target => target.commentId!))], includeHistory: true, allPages: true }, options);
        const currentById = new Map(ReviewCommentActionOutputSchemasV1['reviews.comments.list'].parse(listed).items.map(comment => [comment.id, comment]));
        const missingIds = [...new Set(targets.map(target => target.commentId!))].filter(id => !currentById.has(id));
        const missing = await Promise.allSettled(missingIds.map(async commentId =>
          resultComment(await deps.execute('reviews.comments.get', { commentId, includeHistory: true }, options))));
        for (const result of missing) {
          if (result.status === 'rejected') throw result.reason;
          currentById.set(result.value.id, result.value);
        }
        const requests: ReturnType<typeof buildReviewTriageTransitionRequestV1>[] = [];
        for (const { finding, commentId } of targets) {
          const current = currentById.get(commentId!)!;
          requests.push(buildReviewTriageTransitionRequestV1({ comment: current, decision: finding.status,
            ...(finding.comment ? { note: finding.comment } : {}), clientMutationId: `review-triage:${randomUUID()}` }));
        }
        const commonFields = ({ commentId: _id, expectedServerRevision: _revision, clientMutationId: _mutation, ...fields }: typeof requests[number]) => fields;
        if (requests.length > 1 && new Set(requests.map(request => request.commentId)).size === requests.length) {
          const groups = new Map<string, typeof requests>();
          for (const request of requests) {
            const key = stringifyReviewCommentPrincipalCanonicalJsonV1(commonFields(request));
            const group = groups.get(key);
            if (group) group.push(request);
            else groups.set(key, [request]);
          }
          const results = await Promise.allSettled([...groups.values()].map(async group =>
            ReviewCommentBulkTransitionResponseV1Schema.parse(await deps.execute('reviews.comments.bulkTransition', {
              ...commonFields(group[0]!), commentIds: group.map(request => request.commentId),
              expectedServerRevisions: Object.fromEntries(group.map(request => [request.commentId, request.expectedServerRevision])),
              clientMutationId: `review-triage:${randomUUID()}`,
            }, options))));
          const updatedById = new Map<string, ReviewCommentV1>();
          for (const settled of results) {
            if (settled.status === 'rejected') throw settled.reason;
            const result = settled.value;
            if (result.failed.length) throw createActionExecuteFailureError({ ok: false, ...result.failed[0]! });
            for (const comment of result.updated) updatedById.set(comment.id, comment);
          }
          for (const { finding, commentId } of targets) comments.push({ ...ReviewCommentV1Schema.parse(updatedById.get(commentId!)), findingId: finding.id });
        } else for (const { finding, commentId } of targets) {
          const current = currentById.get(commentId!)!;
          const updated = resultComment(await deps.execute('reviews.comments.transition', buildReviewTriageTransitionRequestV1({
            comment: current, decision: finding.status, ...(finding.comment ? { note: finding.comment } : {}),
            clientMutationId: `review-triage:${randomUUID()}`,
          }), options));
          comments.push({ ...updated, findingId: finding.id });
          currentById.set(updated.id, updated);
        }
        return { ok: true, result: { triage: projectReviewRunTriage(comments), commentIds: comments.map((comment) => comment.id) } };
      } catch (error) {
        const failure = normalizeActionExecutorThrownError(error, 'review.comments.triage');
        return { ok: false, ...failure, error: redactTranscriptSecrets(failure.error) };
      }
    },
  };
}
