import { PluginError, type JsonValue } from '@happier-dev/plugin-sdk';
import { createActionExecutor } from '@happier-dev/protocol';
import { createActionExecutorBoundaryFixture } from '../../../tests/src/testkit/actionExecutorBoundary.js';
import { REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1 } from '@happier-dev/protocol/actions/actionIds';
import { ReviewCommentActionInputSchemasV1 } from '@happier-dev/protocol/reviews/comments/actions';
import { ReviewCommentV1Schema, type ReviewCommentV1 } from '@happier-dev/protocol/reviews/comments/v1';
import {
  createReviewRecordPortV1, REVIEW_ARTIFACT_KIND_V1, ReviewArtifactBodyV1Schema, ReviewArtifactHeaderV1Schema, type ReviewArtifactBodyV1,
} from '@happier-dev/protocol/reviews/reviewArtifactV1';
import {
  ScmDiffSummaryResultListResponseSchema, ScmDiffSummaryResultResponseSchema, ScmDiffSummaryResultSchema,
} from '@happier-dev/protocol/scm/diffSummaryResult';
import type { ReviewPublicationCommentV1 } from '@happier-dev/protocol/reviews/reviewPublicationPreviewV1';
import type { ScmComparisonSource } from '@happier-dev/protocol/scm/comparison';

type Round = ReviewArtifactBodyV1['rounds'][number];

/** A canonical Review comment row: the fixture's own fields completed with the required ones and parsed by the real schema. */
export function completeReviewComment(row: Readonly<Record<string, unknown> & { id: string }>): ReviewCommentV1 {
  return ReviewCommentV1Schema.parse({
    v: 1, accountId: 'account', threadId: row.id, bodyVersion: 1, edits: [], flags: {}, dispositions: {}, transitions: [],
    state: 'proposed', createdAt: 1, updatedAt: 1, author: { kind: 'user', userId: 'person' }, ...row,
  });
}

export function completeReviewPublicationComment(
  row: Readonly<Record<string, unknown> & { id: string }>,
): ReviewPublicationCommentV1 {
  const comment = completeReviewComment(row);
  const { body, snapshot } = comment;
  if (typeof body !== 'string' || !('kind' in snapshot)) throw new Error('Expected readable Review comment content');
  return { ...comment, body, snapshot };
}

export type ReviewPublicationFixtureRound = Readonly<{
  ordinal: number;
  reviewedHead: string;
  /** A range round proves only the comment verdict; its source is the captured comparison. */
  range?: Readonly<{ baseOid: string; headOid: string }>;
  reviewerQuality?: readonly Readonly<{ displayName?: string; score: number }>[];
  /** Saved Walkthrough stops the Machine holds for this round's captured comparison. */
  walkthrough?: readonly Readonly<{ id: string; title: string; explanationMarkdown: string }>[];
}>;

const CWD = '/repo';
const MACHINE_ID = 'fixture-machine';
const SAVED_RESULT_ID = 'saved-walkthrough';

function roundRecord(round: ReviewPublicationFixtureRound): Round {
  const source = round.range ? { kind: 'revisionRange' as const, ...round.range } : { kind: 'workingTree' as const };
  return {
    ordinal: round.ordinal, reviewedHead: round.reviewedHead, state: 'completed', startedAt: round.ordinal, finishedAt: round.ordinal,
    reviewerIds: [], runs: [{ kind: 'workflow', runId: `run-${round.ordinal}` }],
    comparisonCapture: { target: { kind: 'machine', machineId: MACHINE_ID },
      input: { cwd: CWD, source, comparisonId: `${round.ordinal}`.repeat(64) } },
    ...(round.reviewerQuality ? { reviewerQuality: round.reviewerQuality.map(({ displayName, score }, index) => ({
      reviewerId: `reviewer-${index}`, ...(displayName ? { displayName } : {}), score, rationale: 'Fixture assessment' })) } : {}),
  };
}

function savedWalkthrough(round: Round, stops: NonNullable<ReviewPublicationFixtureRound['walkthrough']>) {
  const capture = round.comparisonCapture!.input;
  const source = capture.source as ScmComparisonSource;
  return ScmDiffSummaryResultSchema.parse({ resultId: SAVED_RESULT_ID, revision: 1, canUndo: false,
    output: { success: true, resultId: SAVED_RESULT_ID, revision: 1, sourceKey: capture.comparisonId,
      metadata: { sourceKey: capture.comparisonId, source },
      analysis: { suppliedChangeRefs: [], analysedChangeRefs: [], remainingChangeRefs: [] },
      comparison: { id: capture.comparisonId, source, repository: { rootPath: CWD },
        endpoints: source.kind === 'revisionRange' ? { before: source.baseOid, after: source.headOid } : {},
        inventory: { state: 'complete', files: [], reasons: [] } },
      requestedOutputs: ['walkthrough'],
      outputs: { walkthrough: { state: 'complete', value: { title: 'Walkthrough', intro: 'Fixture walkthrough', otherChangeRefs: [],
        stops: stops.map(stop => ({ ...stop, changeRefs: [] })) } } },
    } });
}

/**
 * Answers `review.publication.preview` by running the real Protocol preview owner over the fixture's own
 * Review rounds and canonical comments. Only the persisted Review row, the Account comment list, the
 * Account setting and the Machine's saved results are substituted boundaries.
 */
export function createReviewPublicationPreviewFixture(options: Readonly<{
  reviewId: string;
  rounds: readonly ReviewPublicationFixtureRound[];
  comments: readonly unknown[];
  /** The Account's `sourceControl.reviewQualityAggregation`; unset reads as the product default. */
  qualityAggregation?: 'median' | 'lowest';
}>) {
  const comments = options.comments.map(row => ReviewCommentV1Schema.parse(row));
  const rounds = options.rounds.map(roundRecord);
  const row = {
    artifactId: options.reviewId, revision: { headerVersion: 1, bodyVersion: 1 },
    header: ReviewArtifactHeaderV1Schema.parse({ kind: REVIEW_ARTIFACT_KIND_V1, v: 1, reviewId: options.reviewId, title: 'Review' }),
    body: JSON.stringify(ReviewArtifactBodyV1Schema.parse({ v: 1, rounds })),
  };
  const records = createReviewRecordPortV1({
    read: async () => row,
    create: async () => { throw new Error('The preview only reads the Review record.'); },
    update: async () => { throw new Error('The preview only reads the Review record.'); },
  });
  const saved = options.rounds.flatMap((round, index) => round.walkthrough ? [savedWalkthrough(rounds[index]!, round.walkthrough)] : []);
  const executor = createActionExecutor(createActionExecutorBoundaryFixture({
    reviewRecords: () => records,
    reviewCommentAction: async ({ input }) => {
      const request = ReviewCommentActionInputSchemasV1['reviews.comments.list'].parse(input);
      return { cursor: null, items: comments.filter(comment => comment.reviewId === request.reviewId
        && (!request.commentIds || request.commentIds.includes(comment.id))
        && (!request.states || request.states.includes(comment.state))) };
    },
    settingsDeclarationAction: async ({ input }) => {
      const { anchor } = input as { anchor: string };
      return options.qualityAggregation ? { anchor, value: options.qualityAggregation } : { anchor, unset: true };
    },
    scmActionExecute: async ({ actionId }) => {
      if (actionId === 'scm.diffSummary.result.list') {
        return ScmDiffSummaryResultListResponseSchema.parse({ success: true, count: saved.length, bytes: 0,
          results: saved.map(({ output }) => ({ cwd: CWD, resultId: output.resultId, revision: output.revision,
            comparisonId: output.comparison!.id, source: output.comparison!.source, bytes: 0, updatedAtMs: 1 })) });
      }
      return ScmDiffSummaryResultResponseSchema.parse({ success: true, result: saved[0] });
    },
  }));
  return {
    comments,
    /** The host's Action answer: the executor's result, or its typed refusal as a PluginError. */
    async preview(input: unknown): Promise<JsonValue> {
      const outcome = await executor.execute(REVIEW_PUBLICATION_PREVIEW_ACTION_ID_V1,
        input, { surface: 'cli', serverId: 'home', authority: 'present_user' });
      if (!outcome.ok) throw new PluginError({ code: outcome.errorCode ?? 'action_failed', message: outcome.error ?? 'The preview was refused.' });
      return outcome.result as JsonValue;
    },
  };
}
