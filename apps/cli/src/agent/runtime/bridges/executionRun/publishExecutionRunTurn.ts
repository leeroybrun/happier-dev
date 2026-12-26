import { EXECUTION_RUN_KIND_BY_INTENT } from '@happier-dev/protocol/execution/runs/startRequest';
import {
  resolveExecutionRunIntentProfile,
  resolveExecutionRunIntentProfileFromCatalog,
  type ExecutionRunProfileContributionCatalog,
} from '@/agent/executionRuns/profiles/intentRegistry';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import type { ACPProvider } from '@/api/session/sessionMessageTypes';
import type { ExecutionRunProfileResultContract } from '@happier-dev/protocol/execution/runs/resultContract';
import type { ExecutionRunState } from './executionRunTypes';
import type { ExecutionRunTranscriptPublisher } from './executionRunTranscriptPublisher';
import type { ReviewRunCommentService } from '@/agent/executionRuns/profiles/review/reviewComments';
import { materializeReviewFindings, readExecutionRunWorkflowReviewContext, readReviewFindingsMaterializationError } from './materializeReviewFindings';
import { ReviewFindingsV2Schema } from '@happier-dev/protocol/messages/structured/reviewFindingsV2';
import { ReviewPublicationEvidenceSchema } from '@happier-dev/protocol/reviews/reviewPublicationEvidence';
import { ScmDiffSummaryResultErrorCodeSchema, ScmDiffSummaryPublicationReceiptSchema } from '@happier-dev/protocol/scm/diffSummaryResult';
import { readReviewNarration } from '@/agent/executionRuns/profiles/review/reviewWalkthroughTurn';
import { readScmDiffSummaryIntent } from './kinds/scmDiffSummary/readScmDiffSummaryIntent';
import { buildExecutionRunProfileStartParams } from './profileStart';
import { readExecutionRunInputOccurrenceId } from './runOccurrenceWitness';
import type { AgentRuntimeDiagnosticDataV1 } from '@happier-dev/protocol/runtime/agentRuntimeDiagnosticV1';
import { createExecutionRunDiagnosticError, projectExecutionRunError, readExecutionRunErrorMessage } from './errors';
import { logger } from '@/ui/logger';

/** One host publisher for retained structured turns, independent of input transport. */
export async function publishExecutionRunTurn(args: Readonly<{
  runId: string;
  turnId: string;
  inputIds?: readonly string[];
  rawText: string;
  resultContract?: ExecutionRunProfileResultContract;
  finishedAtMs: number;
  diagnostic?: AgentRuntimeDiagnosticDataV1 | Readonly<{ code: string; message?: string }>;
  started?: boolean;
  controller: ExecutionRunBackendController;
  controllers: ReadonlyMap<string, unknown>;
  runs: Map<string, ExecutionRunState>;
  profileCatalog?: ExecutionRunProfileContributionCatalog;
  sendAcp: ExecutionRunTranscriptPublisher;
  parentProvider: ACPProvider;
  reviewComments?: ReviewRunCommentService;
  onPublicStateUpdated?: (runId: string) => void;
  admitNextInput?: (input: Readonly<{ instructions: string; localId: string }>) => Promise<Readonly<{
    status: 'accepted' | 'rejected' | 'outcomeUnknown'; code?: string; message?: string;
  }>>;
}>): Promise<boolean> {
  const run = args.runs.get(args.runId);
  const current = () => args.controllers.get(args.runId) === args.controller && !args.controller.cancelled;
  if (!run || run.status !== 'running' || !current()) return false;
  // The profile can persist its failure reason to saved output and the transcript.
  const rawText = args.rawText;
  const source = args.diagnostic;
  const failure = source && 'severity' in source
    ? projectExecutionRunError(createExecutionRunDiagnosticError(source, args.finishedAtMs, run.backendId)) : undefined;
  // Saved with the result, so it takes the published line. The Run's own error carries the Agent's reason.
  const diagnostic = source && { code: source.code, message: failure
    ? failure.runtimeIssueV1?.sanitizedPreview ?? failure.message : readExecutionRunErrorMessage(source, source.code) };
  const profile = args.profileCatalog
    ? resolveExecutionRunIntentProfileFromCatalog(args.profileCatalog, run.intent, run.profileId, run.profileSourceCustody)
    : resolveExecutionRunIntentProfile(run.intent);
  const params = {
    start: { ...run, ...buildExecutionRunProfileStartParams(run), resultContract: args.resultContract },
    turnId: args.turnId,
    rawText,
    finishedAtMs: args.finishedAtMs,
    inputIds: args.inputIds ?? [args.controller.currentInputTurn, args.controller.lastInputTurn]
      .find((turn) => turn?.turnId === args.turnId)?.inputIds,
    ...(run.structuredMeta ? { previousStructuredMeta: run.structuredMeta } : {}),
  };
  let completion = args.started ? await profile.onStarted?.(params) : diagnostic
    ? await profile.onTurnFailed?.({ ...params, diagnostic })
    : await profile.onTurnComplete?.(params);
  if (!completion || !current()) return false;
  const reviewContext = readExecutionRunWorkflowReviewContext(args.controller);
  const projected = await materializeReviewFindings({ run,
    toolResult: { output: completion.toolResultOutput, meta: completion.toolResultMeta },
    structuredMeta: completion.structuredMeta, expectFindings: !args.started && (completion.status === 'succeeded'
      || completion.structuredMeta?.kind === 'review_findings.v2' || completion.structuredMeta?.kind === 'review_findings.v1'),
    reviewComments: args.reviewComments,
    ...reviewContext,
  });
  if (!current()) return false;
  const materializationError = readReviewFindingsMaterializationError(projected.materialization);
  completion = { ...completion, toolResultOutput: projected.toolResult.output,
    toolResultMeta: projected.toolResult.meta, structuredMeta: projected.structuredMeta };
  let turnError = materializationError;
  if (!args.started && (completion.status === 'succeeded' || completion.status === 'failed')) {
    try {
      await args.reviewComments?.settleRound({ ...run,
        status: materializationError ? 'failed' : completion.status, finishedAtMs: args.finishedAtMs,
        ...(materializationError ? { error: materializationError } : {}),
        summary: completion.summary, latestToolResult: completion.toolResultOutput,
        ...(completion.structuredMeta ? { structuredMeta: completion.structuredMeta } : {}) });
    } catch (error) {
      // The turn's answer stands; its Review record is reported beside it.
      logger.warn('[ExecutionRun] The Review record of a finished turn could not be stored', { runId: args.runId });
      turnError ??= projectExecutionRunError(error, { runId: args.runId });
    }
  }
  if (completion.nextInput && projected.structuredMeta?.kind === 'review_findings.v2') {
    const payload = ReviewFindingsV2Schema.safeParse(projected.structuredMeta.payload);
    const narration = readReviewNarration(completion.nextInput.intentInput);
    if (payload.success && narration) {
      const failed = materializationError !== undefined;
      const receipts = ReviewPublicationEvidenceSchema.parse(payload.data);
      const provenance = { ...narration.provenance, reviewedRuns: narration.provenance.reviewedRuns.map((reviewed) =>
        reviewed.runId === run.runId && reviewed.callId === run.callId && reviewed.backendId === run.backendId
          ? { ...reviewed, ...receipts, status: failed ? 'failed' as const : reviewed.status,
            reviewOutcome: payload.data.reviewOutcome ?? reviewed.reviewOutcome } : reviewed) };
      const input = readScmDiffSummaryIntent(completion.nextInput.intentInput);
      const privateReview = readScmDiffSummaryIntent(input.reviewNarration);
      completion = { ...completion,
        toolResultMeta: { ...completion.toolResultMeta, reviewNarration: { phase: 'writing', provenance } },
        nextInput: { ...completion.nextInput, intentInput: { ...input, reviewNarration: {
          ...privateReview, reviewStatus: failed ? 'failed' : privateReview.reviewStatus, provenance, reviewFindings: [payload.data],
        } } },
      };
    }
  }
  const completedTurn = [args.controller.currentInputTurn, args.controller.lastInputTurn]
    .find(turn => turn?.turnId === args.turnId);
  // The answer that grew in the transcript is this same text.
  const answerAlreadyCommitted = profile.transcriptMaterialization === 'completion'
    && (completedTurn?.committedResultLocalId !== undefined
      || (args.controller.streamWriter !== null && args.controller.sidechainStreamBuffer.trim().length > 0));
  if (profile.transcriptMaterialization !== 'none' && completion.transcriptMaterialization !== 'none' && !answerAlreadyCommitted) {
    await args.sendAcp(args.parentProvider, {
      type: 'message', message: completion.summary, sidechainId: run.sidechainId,
    }, { meta: {
      ...(!args.started ? { runtimeTurnId: args.turnId } : {}),
      ...(completion.toolResultMeta ?? {}),
      ...(completion.structuredMeta ? { happier: completion.structuredMeta } : {}),
    } });
  }
  const latest = args.runs.get(args.runId);
  if (!latest || latest.status !== 'running' || !current()) return false;
  const hasPublicationNotice = completion.toolResultMeta?.scmResultUpdate !== undefined
    && !ScmDiffSummaryPublicationReceiptSchema.safeParse(completion.toolResultMeta.scmResultUpdate).success;
  const publicationRefusal = ScmDiffSummaryResultErrorCodeSchema.safeParse(
    completion.structuredMeta?.kind === EXECUTION_RUN_KIND_BY_INTENT.scm_diff_summary
      ? readScmDiffSummaryIntent(completion.toolResultMeta?.scmResultUpdate).status : undefined,
  );
  const successfulCurrentPublication = !args.started
    && completion.structuredMeta !== undefined && !hasPublicationNotice
    && !turnError;
  const clearPreviousOperationError = successfulCurrentPublication && (latest.error?.code === 'execution_run_send_outcome_unknown'
    || (completion.status === 'succeeded' && completion.structuredMeta?.kind === EXECUTION_RUN_KIND_BY_INTENT.scm_diff_summary
      && !diagnostic && ScmDiffSummaryResultErrorCodeSchema.safeParse(latest.error?.code).success));
  const updated = {
    ...latest,
    summary: completion.summary,
    latestToolResult: completion.toolResultOutput,
    publishedTurn: args.started ? undefined : {
      occurrenceId: readExecutionRunInputOccurrenceId(args.controller),
      turnId: args.turnId,
      status: completion.status,
    },
    ...(publicationRefusal.success ? { error: { code: publicationRefusal.data, message: completion.summary } } : {}),
    ...(turnError ? { error: turnError } : {}),
    ...(completion.structuredMeta ? { structuredMeta: completion.structuredMeta } : {}),
    ...(completion.updatedIntentInput !== undefined ? { intentInput: completion.updatedIntentInput } :
      completion.nextInput ? { intentInput: completion.nextInput.intentInput } : {}),
  };
  // A published failed model result settles uncertain native admission, but it
  // cannot erase a confirmed refusal or other failed saved-result operation.
  // Cached startup, refused publication and unrelated errors do not resolve it.
  if (clearPreviousOperationError) delete updated.error;
  args.runs.set(args.runId, updated);
  args.onPublicStateUpdated?.(args.runId);
  if (completion.nextInput && current()) {
    // This is already admitted analysis work. Keep the existing activity owner
    // busy across asynchronous preparation, Pending admission and collection.
    args.controller.pendingHostInput = completion.nextInput.localId;
    args.onPublicStateUpdated?.(args.runId);
    let admission: Readonly<{ status: 'accepted' | 'rejected' | 'outcomeUnknown'; code?: string; message?: string }> | undefined;
    try {
      // The host-authored continuation binds its revision before Pending can
      // reject it. Native delivery reuses this same input basis, never a newer one.
      const continuationStart = args.runs.get(args.runId);
      if (!continuationStart || !current()) return true;
      await profile.onBeforeRetainedInput?.({ start: continuationStart, localId: completion.nextInput.localId });
    } catch (error) {
      admission = { status: 'rejected', code: 'execution_run_input_preparation_unavailable',
        message: error instanceof Error ? error.message : 'Continuation preparation failed before admission' };
    }
    if (!current()) return true;
    if (!admission) try {
      admission = args.admitNextInput ? await args.admitNextInput({ instructions: completion.nextInput.instructions,
        localId: completion.nextInput.localId }) : { status: 'rejected', code: 'execution_run_not_allowed',
        message: 'Canonical retained continuation admission is unavailable' };
    } catch {
      // A transport exception cannot prove that Pending/native admission did not happen.
      admission = { status: 'outcomeUnknown' };
    }
    if (admission.status !== 'accepted' && current()) {
      const code = admission.status === 'outcomeUnknown' ? 'execution_run_send_outcome_unknown'
        : admission.code ?? 'execution_run_not_allowed';
      const message = admission.message ?? `Analysis part admission ${admission.status}: ${admission.code ?? code}`;
      if (admission.status === 'rejected') {
        if (args.controller.pendingHostInput === completion.nextInput.localId) args.controller.pendingHostInput = undefined;
        await publishExecutionRunTurn({ ...args, started: false, rawText: '', resultContract: undefined,
          inputIds: [completion.nextInput.localId], diagnostic: { code, message } });
      }
      const latest = args.runs.get(args.runId);
      if (latest && current()) args.runs.set(args.runId, { ...latest, error: { code, message } });
      args.onPublicStateUpdated?.(args.runId);
    }
  }
  return true;
}
