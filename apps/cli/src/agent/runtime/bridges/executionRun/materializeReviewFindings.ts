import { EXECUTION_RUN_KIND_BY_INTENT } from '@happier-dev/protocol/execution/runs/startRequest';
import { ReviewFindingsV1Schema } from '@happier-dev/protocol/messages/structured/reviewFindingsV1';
import { ReviewFindingsV2Schema } from '@happier-dev/protocol/messages/structured/reviewFindingsV2';
import type { ReviewCommentPrincipalHeaderV1 } from '@happier-dev/protocol';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import type { ExecutionRunStructuredMeta } from '@/agent/executionRuns/profiles/ExecutionRunIntentProfile';
import type { ReviewRunCommentService, ReviewRunMaterialization } from '@/agent/executionRuns/profiles/review/reviewComments';
import { buildReviewFindingsV2Payload } from '@/agent/reviews/normalize/buildReviewFindingsV2Payload';
import type { ExecutionRunState } from './executionRunTypes';
import { isInstalledAccountExecutionRun } from './requesterScope';

type ReviewToolResult = Readonly<{ output: unknown; isError?: boolean; meta?: Record<string, unknown> }>;
type MaterializedReviewFindings = Readonly<{
  toolResult: ReviewToolResult;
  structuredMeta?: ExecutionRunStructuredMeta;
  materialization?: ReviewRunMaterialization;
}>;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function readExecutionRunWorkflowReviewContext(controller?: ExecutionRunBackendController) {
  const workflowRunId = controller?.workflowRunId ?? controller?.workflowObservation?.workflowRunId;
  return {
    workflowRunId,
    workflowScope: controller?.workflowScope,
  };
}

export function readReviewFindingsMaterializationError(
  materialization: ReviewRunMaterialization | undefined,
): ExecutionRunState['error'] {
  if (!materialization || materialization.status === 'materialized') return undefined;
  return { code: 'review_comment_materialization_failed', message: 'Review findings could not all be persisted' };
}

/**
 * Some review tools give one paragraph and no title, so a finding arrives with that whole text as both. Its first
 * sentence then names it and the rest explains it, as for a finding a reviewer titled.
 */
function titleFindingByFirstSentence<T extends Readonly<{ title: string; summary: string }>>(finding: T): T {
  if (!finding.summary.startsWith(finding.title)) return finding;
  const [, sentence, rest] = /^([^\n]+?)[.!?]\s+(?=[\p{Lu}`'"(])([\s\S]+)$/u.exec(finding.summary) ?? [];
  if (sentence && rest && sentence.length < finding.title.length) return { ...finding, title: sentence, summary: rest };
  // The title stands on its own line over the text: the text need not repeat it.
  const below = /^\s*\n\s*(\S[\s\S]*)$/u.exec(finding.summary.slice(finding.title.length))?.[1];
  const title = /^\*\*([^*]+)\*\*$/u.exec(finding.title)?.[1] ?? finding.title;
  return below ? { ...finding, title, summary: below } : finding;
}

/**
 * A Review that writes its own findings and round with this computer's Account, so whoever finds its finished answer
 * after a lost host can still write them. A Workflow writes for its own steps; another requester's
 * access, and a Discussion's key, end with the host.
 */
export function writesOwnReviewResult(run: ExecutionRunState, installedAccountId: string | undefined): boolean {
  return run.intent === 'review' && record(run.intentInput)?.reviewRoundSettlement === 'execution'
    && run.installedReviewCustody !== 'refused' && !run.requesterReviewPorts?.holdsReviewKey
    && isInstalledAccountExecutionRun({ run, installedAccountId });
}

/** The answer was kept when the reviewer finished, and the host was lost before the findings were stored as comments. */
export function hasUnstoredReviewFindings(run: Pick<ExecutionRunState, 'status' | 'structuredMeta'>): boolean {
  return run.status === 'succeeded' && run.structuredMeta?.kind === 'review_findings.v2'
    && record(run.structuredMeta.payload)?.materialization === undefined;
}

/** Both bounded completion and retained turns persist through the incumbent ReviewComment owner. */
export async function materializeReviewFindings(args: Readonly<{
  run: ExecutionRunState;
  toolResult: ReviewToolResult;
  structuredMeta?: ExecutionRunStructuredMeta;
  expectFindings: boolean;
  reviewComments?: ReviewRunCommentService;
  workflowRunId?: string;
  workflowScope?: NonNullable<ReviewCommentPrincipalHeaderV1['workflowScope']>;
}>): Promise<MaterializedReviewFindings> {
  if (args.run.intent !== 'review' || args.structuredMeta?.kind === EXECUTION_RUN_KIND_BY_INTENT.scm_diff_summary
    || args.structuredMeta?.kind === 'review_follow_up.v1') {
    return { toolResult: args.toolResult, structuredMeta: args.structuredMeta };
  }
  const input = record(args.run.intentInput);
  const reviewedFingerprint = typeof input?.reviewedFingerprint === 'string' ? input.reviewedFingerprint : null;
  const output = record(args.toolResult.output) ?? { result: args.toolResult.output };
  const toolResult = { ...args.toolResult, output: { ...output, reviewedFingerprint } };
  if (!args.expectFindings) return { toolResult, structuredMeta: args.structuredMeta };
  const parsed = args.structuredMeta?.kind === 'review_findings.v2'
    ? ReviewFindingsV2Schema.safeParse(args.structuredMeta.payload)
    : ReviewFindingsV1Schema.safeParse(args.structuredMeta?.payload);
  if (!parsed.success || parsed.data.runRef.runId !== args.run.runId
    || parsed.data.runRef.callId !== args.run.callId || parsed.data.runRef.backendId !== args.run.backendId) {
    const meta = { ...toolResult.meta };
    delete meta.happier;
    return {
      materialization: { engineId: args.run.backendId, status: 'failed', commentIds: [], comments: [],
        failures: [{ findingId: args.run.runId, errorCode: 'review_findings_invalid' }] },
      toolResult: { ...toolResult, meta, isError: true, output: {
        result: args.toolResult.output, engineId: args.run.backendId, reviewedFingerprint, commentIds: [],
        materialization: { kind: 'failed', errorCode: 'review_findings_invalid' },
        perEngineOutcome: [{ key: args.run.backendId, runId: args.run.runId, outcome: 'failed' }],
      } },
    };
  }
  const reported = parsed.data.findings.map(titleFindingByFirstSentence);
  const materialization: ReviewRunMaterialization = args.reviewComments
    ? await args.reviewComments.materialize({ run: args.run, findings: reported, reviewedFingerprint,
      ...(args.workflowRunId ? { workflowRunId: args.workflowRunId } : {}),
      ...(args.workflowScope ? { workflowScope: args.workflowScope } : {}) })
    : { engineId: args.run.backendId, status: reported.length ? 'failed' : 'materialized',
      commentIds: [], comments: [], failures: reported.map((finding) => ({ findingId: finding.id,
        errorCode: 'review_comment_materialization_unavailable' })) };
  const reviewOutcome = materialization.status === 'failed' || ('reviewOutcome' in parsed.data && parsed.data.reviewOutcome === 'failed')
      ? 'failed' as const : materialization.status === 'partial' || ('reviewOutcome' in parsed.data && parsed.data.reviewOutcome === 'partial')
        ? 'partial' as const : 'complete' as const;
  const projection = {
    engineId: args.run.backendId, reviewedFingerprint, commentIds: materialization.commentIds, reviewOutcome,
    ...('quality' in parsed.data && parsed.data.quality ? { quality: parsed.data.quality } : {}),
    materialization: materialization.status === 'materialized' ? { kind: 'complete' as const }
      : { kind: materialization.status, errorCode: 'review_comment_materialization_failed' },
    ...(materialization.failures.length ? { materializationFailures: materialization.failures } : {}),
    perEngineOutcome: [{ key: args.run.backendId, runId: args.run.runId,
      outcome: materialization.status === 'materialized' && reviewOutcome !== 'failed' ? 'completed' : 'failed' }],
  };
  const commentsByFinding = new Map(materialization.comments.map((entry) => [entry.findingId, entry.comment]));
  const findings = reported.map((finding) => {
    const comment = commentsByFinding.get(finding.id);
    return comment ? { ...finding, comment } : finding;
  });
  const payload = args.structuredMeta?.kind === 'review_findings.v2' ? parsed.data : buildReviewFindingsV2Payload({
    ...parsed.data.runRef, summary: parsed.data.summary, findings, triage: parsed.data.triage,
    limits: parsed.data.limits, generatedAtMs: parsed.data.generatedAtMs,
  });
  const structuredMeta = { kind: 'review_findings.v2', payload: { ...payload, ...projection, findings } };
  return {
    materialization, structuredMeta,
    toolResult: { ...toolResult, output: { ...output, ...projection, findings },
      meta: { ...toolResult.meta, happier: structuredMeta } },
  };
}
