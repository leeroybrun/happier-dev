import { lazyZodSchema } from '../lazyZodSchema.js';
import { z } from '../zodRuntimePolicy.js';
import { StrictJsonValueSchema } from '../json/strictJsonValue.js';
import { ScmComparisonSchema } from '../scm/comparison.js';
import { ScmComparisonCaptureInputSchema } from '../scm/diffSummary.js';
import { ReviewRoundBindingV1Schema } from './reviewArtifactV1.js';
import { ReviewScmScopeV1Schema } from './scope.js';
import { ReviewReviewerChangeV1Schema, ReviewStartInputSchema } from './reviewStart.js';
import { ReviewFindingSeveritySchema } from './reviewFindingClassification.js';
import { ReviewFindingSchema } from './ReviewFinding.js';
import { ExecutionRunStartResponseSchema, type ExecutionRunPublicState } from '../execution/runs/responseSchemas.js';
import { WorkflowRunStartResultV1Schema } from '../workflows/actionsV1.js';
import { ExecutionRunActionResponseSchema } from '../execution/runs/index.js';
import { ReviewNewRoundScopeV1Schema } from './reviewNewRoundScopeV1.js';
export { ReviewNewRoundRefusalV1Schema, type ReviewNewRoundRefusalV1, type ReviewNewRoundScopeV1 } from './reviewNewRoundScopeV1.js';

/** The first workflow stage consumes initial admission or prepares the next pass. */
export const ReviewPrepareRoundInputV1Schema: z.ZodMiniObject<{
    reviewRound: typeof ReviewRoundBindingV1Schema;
    reviewInput: typeof ReviewStartInputSchema;
    comparison: z.ZodMiniOptional<typeof ScmComparisonSchema>;
    comparisonCapture: z.ZodMiniOptional<typeof ScmComparisonCaptureInputSchema>;
    previousRoundContext: z.ZodMiniOptional<typeof StrictJsonValueSchema>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  reviewRound: ReviewRoundBindingV1Schema,
  reviewInput: ReviewStartInputSchema,
  comparison: z.optional(ScmComparisonSchema),
  comparisonCapture: z.optional(ScmComparisonCaptureInputSchema),
  previousRoundContext: z.optional(StrictJsonValueSchema),
}));
export type ReviewPrepareRoundInputV1 = z.infer<typeof ReviewPrepareRoundInputV1Schema>;

/** One finding of an earlier round: the id its Review keeps it under, and enough to recognize it. */
export const ReviewEarlierFindingV1Schema = lazyZodSchema(() => z.strictObject({
  id: z.string().check(z.minLength(1)),
  ...z.pick(ReviewFindingSchema, { title: true, filePath: true, startLine: true }).shape,
}));
export type ReviewEarlierFindingV1 = z.infer<typeof ReviewEarlierFindingV1Schema>;

/** Actual admitted binding and captured evidence, shared by every leaf in this pass. */
export const ReviewPreparedRoundV1Schema: z.ZodMiniObject<{
    reviewRound: typeof ReviewRoundBindingV1Schema;
    newRoundCostConsent: z.ZodMiniOptional<z.ZodMiniNullable<z.ZodMiniBoolean<boolean>>>;
    inlineThreshold: z.ZodMiniOptional<typeof ReviewFindingSeveritySchema>;
    comparisonId: z.ZodMiniOptional<z.ZodMiniString<string>>;
    comparison: z.ZodMiniOptional<typeof ScmComparisonSchema>;
    scmReviewScope: z.ZodMiniOptional<typeof ReviewScmScopeV1Schema>;
    earlierFindings: z.ZodMiniOptional<z.ZodMiniArray<typeof ReviewEarlierFindingV1Schema>>;
    skippedReviewers: z.ZodMiniOptional<z.ZodMiniRecord<z.ZodMiniString<string>, z.ZodMiniLiteral<true>>>;
    retryFromRuns: z.ZodMiniOptional<z.ZodMiniRecord<z.ZodMiniString<string>, z.ZodMiniNullable<z.ZodMiniString<string>>>>;
}, z.core.$strict> = lazyZodSchema(() => z.strictObject({
  reviewRound: ReviewRoundBindingV1Schema,
  newRoundCostConsent: z.optional(z.nullable(z.boolean())),
  inlineThreshold: z.optional(ReviewFindingSeveritySchema),
  comparisonId: z.optional(z.string().check(z.minLength(1))),
  comparison: z.optional(ScmComparisonSchema),
  scmReviewScope: z.optional(ReviewScmScopeV1Schema),
  /** What this Review's earlier rounds reported, for a reviewer to name when it finds the same problem again. */
  earlierFindings: z.optional(z.array(ReviewEarlierFindingV1Schema)),
  /** Roster slots a single-reviewer retry leaves out of this round; their leaves do not run. */
  skippedReviewers: z.optional(z.record(z.string().check(z.minLength(1)), z.literal(true))),
  retryFromRuns: z.optional(z.record(z.string().check(z.minLength(1)), z.nullable(z.string().check(z.minLength(1))))),
}));
export type ReviewPreparedRoundV1 = z.infer<typeof ReviewPreparedRoundV1Schema>;

/** Paired with the prepared-round value in a Session leaf's retained input. */
export const ReviewSessionInputV1Schema = lazyZodSchema(() => z.strictObject({
  kind: z.literal('review_session.v1'),
  reviewerId: z.string().check(z.minLength(1)),
}));

export const ReviewSettleRoundInputV1Schema = lazyZodSchema(() => z.strictObject({
  reviewRound: ReviewRoundBindingV1Schema,
  reviewerResults: z.array(StrictJsonValueSchema),
}));
export type ReviewSettleRoundInputV1 = z.infer<typeof ReviewSettleRoundInputV1Schema>;

export type ReviewRunContinuityV1 =
  | Readonly<{ ok: true; continuity: 'continues'; savedWork?: true }>
  | Readonly<{ ok: true; continuity: 'fresh'; savedWork?: never }>
  | Readonly<{ ok: false; errorCode: 'review_follow_up_ended' | 'review_follow_up_not_resumable'
    | 'review_follow_up_resume_unavailable'; error: string }>;

/**
 * Continuity from exact host facts; ordinary active-run admission remains with the Run owner.
 * A new round starts a reviewer that cannot continue fresh; a follow-up question needs the reviewer that was asked.
 */
export function resolveReviewRunContinuityV1(
  run: Pick<ExecutionRunPublicState, 'status' | 'retentionPolicy' | 'lifecycle' | 'reviewSavedWorkAvailable'>,
  input: Readonly<{ kind: 'new_round'; fresh?: boolean } | { kind: 'follow_up' }>,
): ReviewRunContinuityV1 {
  if (input.kind === 'new_round') {
    if (input.fresh) return { ok: true, continuity: 'fresh' };
    if (run.reviewSavedWorkAvailable) return { ok: true, continuity: 'continues', savedWork: true };
    const retained = resolveReviewRunContinuityV1(run, { kind: 'follow_up' });
    return retained.ok ? retained : { ok: true, continuity: 'fresh' };
  }
  if (run.status === 'cancelled' || run.status === 'failed' || run.status === 'timeout') {
    return { ok: false, errorCode: 'review_follow_up_ended', error: 'The review ended without a resumable result' };
  }
  if (run.retentionPolicy !== 'resumable') {
    return { ok: false, errorCode: 'review_follow_up_not_resumable', error: 'The review was not retained for follow-up' };
  }
  const state = run.lifecycle?.state;
  if (state !== 'current' && state !== 'recoverable' && state !== 'recoverable_with_input') {
    return { ok: false, errorCode: 'review_follow_up_resume_unavailable', error: 'The retained reviewer session is unavailable' };
  }
  return { ok: true, continuity: 'continues' };
}

/** `fresh` asks for a new reviewer although the previous one could continue; one that cannot starts fresh anyway. */
export const ReviewNativeNewRoundInputV1Schema = lazyZodSchema(() => z.strictObject({
  fresh: z.optional(z.boolean()),
  /** Another Agent or model reads this round, starting fresh. Omission repeats the Run's own reviewer. */
  reviewer: z.optional(ReviewReviewerChangeV1Schema),
  scope: z.optional(ReviewNewRoundScopeV1Schema),
  /** Fresh acknowledgement of the paid reviewers displayed for this launch. */
  costConsent: z.optional(z.boolean()),
  /** The Review the person continues. Only the device that sends the request reads it, to pick that Discussion's key. */
  continuedReviewId: z.optional(z.string().check(z.minLength(1))),
}));

/** Person-only records and explicit native routing share the existing Workflow replay Action. */
export const ReviewNewRoundInputV1Schema = lazyZodSchema(() => z.union([
  z.strictObject({ reviewId: z.string().check(z.minLength(1)), scope: z.optional(ReviewNewRoundScopeV1Schema) }),
  z.strictObject({ runId: z.string().check(z.minLength(1)), costConsent: z.optional(z.boolean()),
    continuedReviewId: ReviewNativeNewRoundInputV1Schema.shape.continuedReviewId,
    scope: z.optional(ReviewNewRoundScopeV1Schema),
    /** Retry only these admitted reviewers in a new round; earlier findings carry over by identity. */
    reviewerIds: z.optional(z.array(z.string().check(z.minLength(1))).check(z.minLength(1))),
    /** Another Agent or model per reviewer id; the others run as before. */
    reviewers: z.optional(z.record(z.string().check(z.minLength(1)), ReviewReviewerChangeV1Schema)) })
    .check(z.refine(input => input.scope !== 'new_commits' || input.reviewerIds === undefined)),
  z.strictObject({ runId: z.string().check(z.minLength(1)), sessionId: z.string().check(z.minLength(1)),
    ...ReviewNativeNewRoundInputV1Schema.shape }),
  z.strictObject({ runId: z.string().check(z.minLength(1)), target: z.strictObject({ kind: z.literal('detached') }),
    ...ReviewNativeNewRoundInputV1Schema.shape }),
]));

export const ReviewNativeNewRoundResultV1Schema = lazyZodSchema(() => z.looseObject({
  ...ExecutionRunStartResponseSchema.shape,
  reviewRound: ReviewRoundBindingV1Schema,
  comparisonId: z.optional(z.string().check(z.minLength(1))),
  narration: z.optional(ExecutionRunActionResponseSchema),
}));

export const ReviewNewRoundResultV1Schema: z.ZodMiniUnion<readonly [
    typeof ReviewPreparedRoundV1Schema,
    typeof WorkflowRunStartResultV1Schema,
    typeof ReviewNativeNewRoundResultV1Schema,
]> = lazyZodSchema(() => z.union([
  ReviewPreparedRoundV1Schema,
  WorkflowRunStartResultV1Schema,
  ReviewNativeNewRoundResultV1Schema,
]));
