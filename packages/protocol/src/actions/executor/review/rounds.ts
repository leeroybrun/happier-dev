import { ReviewPrepareRoundInputV1Schema, ReviewNewRoundInputV1Schema, type ReviewPrepareRoundInputV1 } from '../../../reviews/reviewRoundActionsV1.js';
import { prepareReviewRoundV1, prepareReviewHumanRoundV1, projectPreparedReviewComparisonV1 } from '../../../reviews/prepareReviewRoundV1.js';
import { ScmComparisonCaptureActionOutputSchema, type ScmComparisonCaptureActionInput, type ScmComparisonCaptureInput } from '../../../scm/diffSummary.js';
import type { ScmComparison } from '../../../scm/comparison.js';
import { ScmLogListResponseSchema, type ScmLogListRequest, type ScmLogListResponse } from '../../../scm/index.js';
import { REVIEW_PREPARE_ROUND_ACTION_ID_V1, REVIEW_NEW_ROUND_ACTION_ID_V1, type ActionId } from '../../actionIds.js';
import type { ActionExecuteResult, ActionExecutorContext, ActionExecutorDeps } from '../types.js';
import { resolveDetachedRunTargetMachineId, resolveSessionIdFromInput } from '../sessionScope.js';
import { readReviewRunActionPayload } from '../executionRuns.js';
import { readActionFailureEnvelope } from '../actionFailureEnvelope.js';
import type { ReviewRoundComparisonCaptureV1, ReviewRoundStartV1 } from '../../../reviews/reviewArtifactV1.js';
import type { ReviewCommentListActionRequestV1 } from '../../../reviews/comments/actions.js';
import { PROJECT_SOURCE_READ_ACTION_ID_V1 } from '../../specs/projectSourcesActionIdsV1.js';
import { ProjectSourcesReadOutputV1Schema } from '../../../projects/sources/projectSourceV1.js';
import { SessionStatusResultSchema, type SessionStatusResult } from '../../../sessions/control/contract.js';
import { MAX_AUTOMATION_MATERIALIZED_INPUT_UTF8_BYTES } from '../../../automations/automationStoredContentEnvelopeV1.js';
import { utf8ByteLength } from '../../../bugs/reports/utf8.js';
import { RpcError } from '../../../rpc/errors.js';
import { invokeHostReviewedChildV1 } from '../deploymentRoleChild.js';
import { resolveReviewCostConsentDefaultV1 } from '../../../reviews/reviewEngines.js';
import { reviewReviewerIdentitiesForStartV1 } from '../../../reviews/reviewStart.js';
import { readReviewReviewerIdentitiesV1 } from './readReviewerIdentities.js';
import { StrictJsonValueSchema, type JsonObject } from '../../../json/strictJsonValue.js';
import { readRecord } from '../../../inputs/inputRecords.js';
import { createActionExecuteFailureError, parseActionExecuteFailure, projectActionFailureCauseV1 } from '../../actionExecutionResult.js';
import { WorkspaceRefV1Schema } from '../../../workspaces/workspaceRefV1.js';
import { resolveSessionProjectKeyV1 } from '../../../workspaces/workspaceRefResolutionV1.js';
import { resolveSessionProjectContextSourceV1, type ProjectContextSourceResolutionV1 } from '../../../projects/projectListProjectionV1.js';

/** Initial Review consumers share the Session's Machine and accepted Project snapshot. */
export async function readReviewSessionStatusV1(ctx: ActionExecutorContext, sessionId: string,
  executeHostChild: RoundActionInvocation['executeHostChild'], includeAcceptedWorkspace = false): Promise<SessionStatusResult> {
  const response = await executeHostChild('session.status.get', { sessionId, live: false,
    ...(includeAcceptedWorkspace ? { includeAcceptedWorkspace: true } : {}) }, ctx);
  if (!response.ok) throw createActionExecuteFailureError(response);
  const status = SessionStatusResultSchema.safeParse(response.result);
  if (!status.success || status.data.session.id !== sessionId) throw new RpcError('invalid_action_output', 'invalid_action_output');
  return status.data;
}

/** Initial Review creation consumes the same admitted Project association in native and Workflow paths. */
export async function resolveReviewProjectSourceV1(deps: ActionExecutorDeps, ctx: ActionExecutorContext,
  sessionId: string | undefined, serverId: string | undefined, cwd: string | undefined,
  executeHostChild: RoundActionInvocation['executeHostChild'], sessionStatus?: SessionStatusResult): Promise<Pick<ReviewRoundStartV1, 'projectSourceId' | 'projectOwner'>> {
  // A scoped Review carries its own data key, not custody of the requester's Project rows.
  if (ctx.externalActionExecutionAuthorization?.binding.restrictedReviewStartCodec) return {};
  let source: ProjectContextSourceResolutionV1 | undefined;
  if (sessionId && deps.sessionStatusGet) {
    const status = sessionStatus ?? await readReviewSessionStatusV1(ctx, sessionId, executeHostChild, true);
    source = status.projectContextSource;
  } else if (!sessionId && deps.projectWorkspaceRefs) {
    const project = ctx.workflowStartProject ?? (ctx.externalActionTarget?.kind === 'machine' ? ctx.externalActionTarget.project : undefined);
    const machineId = project?.machineId ?? resolveDetachedRunTargetMachineId(ctx) ?? ctx.agentStartContext?.baseline.machineId;
    const rows = await deps.projectWorkspaceRefs({ serverId, includeUsageProjects: true, actionId: 'review.start' }, ctx);
    if ('ok' in rows && rows.ok === false) throw createActionExecuteFailureError(rows);
    if (!('workspaceRefs' in rows)) throw new RpcError('invalid_action_output', 'invalid_action_output');
    const refs = rows.workspaceRefs.map(ref => WorkspaceRefV1Schema.parse(ref));
    const normalizeServerId = deps.resolveServerProfileScopeId;
    source = resolveSessionProjectContextSourceV1({ workspaceRefs: refs,
      resolution: resolveSessionProjectKeyV1({ machineId, path: project?.directory ?? cwd,
        ...(project && 'workspaceRefId' in project ? { workspaceId: project.workspaceRefId } : {}) }, ctx.serverIdentityId ?? serverId ?? '', refs,
        normalizeServerId ? { normalizeServerId: id => normalizeServerId(id) ?? '' } : {}) });
  }
  if (source?.kind === 'unavailable') throw createActionExecuteFailureError({ ok: false,
    errorCode: 'project_association_unavailable', error: 'project_association_unavailable',
    ...(source.failureCause ? { failureCause: source.failureCause } : {}) });
  if (source?.kind !== 'source') return {};
  const { sourceId } = source;
  // Whose Project it is decides who gets an encrypted Review's key. A failed read never stops the Review, but a Team
  // then can't open it until its author shares it, so the host's log says why.
  const input = { serverId: serverId ?? ctx.serverIdentityId ?? '', sourceId };
  try {
    const read = await (deps.projectSourcesRead?.(input, ctx)
      ?? deps.homeDomainAction?.({ actionId: PROJECT_SOURCE_READ_ACTION_ID_V1, input, context: ctx, ...(ctx.signal ? { signal: ctx.signal } : {}) }));
    const project = ProjectSourcesReadOutputV1Schema.safeParse(read).data;
    if (project?.ok) return { projectSourceId: sourceId, projectOwner: project.source.owner };
    throw createActionExecuteFailureError(parseActionExecuteFailure(read)
      ?? { ok: false, errorCode: project?.error ?? 'invalid_action_output', error: project?.error ?? 'invalid_action_output' });
  } catch (error) {
    try {
      deps.recordActionOutputDiagnostic?.({ source: 'action.review.project_owner', phase: 'action.review.project_owner', issues: [],
        failureCause: projectActionFailureCauseV1(error, 'action.review.project_owner', { allowUnknownErrorCode: false }) });
    } catch { /* Diagnostics cannot replace the Review start. */ }
    return { projectSourceId: sourceId };
  }
}

/** Retain the same Machine authority the Review's SCM operation uses. */
export async function resolveReviewComparisonTargetV1(deps: ActionExecutorDeps, ctx: ActionExecutorContext,
  sessionId: string | null, actionId: ActionId,
  executeHostChild: RoundActionInvocation['executeHostChild'], sessionStatus?: SessionStatusResult): Promise<ReviewRoundComparisonCaptureV1['target'] | undefined> {
  if (sessionId) {
    const knownMachineId = (sessionId === ctx.defaultSessionId ? ctx.defaultSessionMachineId : undefined)
      ?? await deps.resolveApiTokenGrantSessionMachineId?.({ actionId, sessionId, context: ctx });
    if (knownMachineId) return { kind: 'machine', machineId: knownMachineId };
    const status = sessionStatus ?? await readReviewSessionStatusV1(ctx, sessionId, executeHostChild);
    if (!status.session.machineId) throw new RpcError('workspace_unavailable', 'workspace_unavailable');
    return { kind: 'machine', machineId: status.session.machineId };
  }
  if (ctx.externalActionTarget?.kind === 'machine') return ctx.externalActionTarget;
  const machineId = ctx.executionRunTargetMachineId ?? ctx.agentStartContext?.baseline.machineId ?? ctx.defaultSessionMachineId;
  return machineId ? { kind: 'machine', machineId } : undefined;
}

const acceptedReviewReplayPlacement = Symbol('acceptedReviewReplayPlacement');
type ReviewReplayPlacementContext = ActionExecutorContext & {
  [acceptedReviewReplayPlacement]?: ReviewRoundComparisonCaptureV1;
};

export function readAcceptedReviewReplayScmTargetV1(
  context: ReviewReplayPlacementContext, sessionId: string, cwd: unknown,
): ReviewRoundComparisonCaptureV1['target'] | undefined {
  const capture = context[acceptedReviewReplayPlacement];
  return capture && capture.input.sessionId === sessionId && capture.input.cwd === cwd
    ? capture.target : undefined;
}

type RoundActionInvocation = Readonly<{
  actionId: ActionId;
  deps: ActionExecutorDeps;
  ctx: ActionExecutorContext;
  data: unknown;
  executeHostChild: (actionId: ActionId, input: unknown, context: ActionExecutorContext) => Promise<ActionExecuteResult>;
}>;

async function readReviewCapture(inv: Pick<RoundActionInvocation, 'executeHostChild'>, request: ScmComparisonCaptureActionInput,
  context: ActionExecutorContext) {
  // A saved comparison is found through the caller's Session or computer. A command typed outside both means the Review's Session.
  const target = request.sessionId && !context.defaultSessionId && !context.externalActionTarget
    ? { ...context, defaultSessionId: request.sessionId } : context;
  const response = await inv.executeHostChild('scm.diffSummary.capture', request, target);
  if (!response.ok) throw createActionExecuteFailureError(response);
  const parsed = ScmComparisonCaptureActionOutputSchema.safeParse(response.result);
  if (!parsed.success) throw createActionExecuteFailureError({ ok: false, errorCode: 'invalid_action_output', error: 'invalid_action_output' });
  const captured = parsed.data;
  if (!captured.success) throw createActionExecuteFailureError(readActionFailureEnvelope({ ...captured, ok: false })!);
  return captured;
}

async function readReviewComparisonPage(inv: Pick<RoundActionInvocation, 'executeHostChild'>, request: ScmComparisonCaptureInput,
  context: ActionExecutorContext) {
  const captured = await readReviewCapture(inv, request, context);
  if ('observation' in captured) throw new RpcError('invalid_action_output', 'invalid_action_output');
  return captured;
}

async function readReviewPullRequestHead(inv: Pick<RoundActionInvocation, 'executeHostChild'>, request: ScmComparisonCaptureInput,
  context: ActionExecutorContext): Promise<string | null> {
  const captured = await readReviewCapture(inv, { ...request, projection: { kind: 'pullRequestHead' } }, context);
  return 'observation' in captured ? captured.observation?.headOid ?? null : null;
}

export async function captureReviewComparisonV1(inv: Pick<RoundActionInvocation, 'ctx' | 'executeHostChild'>,
  request: ScmComparisonCaptureInput, context = inv.ctx): Promise<ScmComparison> {
  return projectPreparedReviewComparisonV1(await readReviewComparisonPage(inv, { ...request, projection: { kind: 'index' } }, context));
}

async function captureReviewRange(inv: Pick<RoundActionInvocation, 'executeHostChild'>, request: ScmComparisonCaptureInput,
  context: ActionExecutorContext) {
  const captured = await readReviewComparisonPage(inv, { ...request, projection: { kind: 'index' } }, context);
  const { comparison, page: firstPage } = captured;
  if (!firstPage) return { comparison, scopeInventory: comparison.inventory };
  const { totalFiles } = firstPage;
  const files = [...comparison.inventory.files];
  let cursor = firstPage.nextCursor;
  while (cursor !== null) {
    if (cursor === 0 || cursor !== files.length || cursor >= totalFiles) throw new RpcError('baseline_unavailable', 'baseline_unavailable');
    const page = await readReviewComparisonPage(inv, { cwd: request.cwd, sessionId: request.sessionId,
      comparisonId: comparison.id, projection: { kind: 'index', cursor } }, context);
    if (page.comparison.id !== comparison.id || page.page?.totalFiles !== totalFiles || !page.comparison.inventory.files.length) {
      throw new RpcError('baseline_unavailable', 'baseline_unavailable');
    }
    files.push(...page.comparison.inventory.files);
    cursor = page.page.nextCursor;
  }
  if (files.length !== totalFiles) throw new RpcError('baseline_unavailable', 'baseline_unavailable');
  return { comparison: projectPreparedReviewComparisonV1(captured), scopeInventory: { ...comparison.inventory, files } };
}

/**
 * Reviewers receive the changed lines with the round: an Agent without a shell has no other way to
 * see them. The capture is already stored, so this is one read for all files. Whatever doesn't fit a
 * reviewer's input stays deferred, and a failed read leaves the index as it was.
 */
async function includeReviewChanges(inv: RoundActionInvocation, comparison: ScmComparison, selectedPaths: readonly string[],
  input: ReviewPrepareRoundInputV1, replay?: ReviewRoundComparisonCaptureV1): Promise<ScmComparison> {
  const sessionId = replay?.input.sessionId ?? input.comparisonCapture?.sessionId ?? input.reviewInput.sessionId;
  const response = await inv.executeHostChild('scm.diffSummary.capture', { cwd: replay?.input.cwd ?? comparison.repository.rootPath,
    source: comparison.source, comparisonId: comparison.id, ...(sessionId ? { sessionId } : {}) }, inv.ctx);
  const captured = response.ok ? ScmComparisonCaptureActionOutputSchema.safeParse(response.result) : null;
  if (!captured?.success || !captured.data.success || 'observation' in captured.data
    || captured.data.comparison.id !== comparison.id) return comparison;
  const selected = new Set(selectedPaths);
  const evidence = new Map(captured.data.comparison.inventory.files.map(file => [file.path, file.evidence]));
  let remaining = MAX_AUTOMATION_MATERIALIZED_INPUT_UTF8_BYTES;
  return { ...comparison, inventory: { ...comparison.inventory, files: comparison.inventory.files.map(file => {
    const change = evidence.get(file.path);
    if (!change?.unifiedDiff || (selected.size > 0 && !selected.has(file.path))) return file;
    const bytes = utf8ByteLength(change.unifiedDiff);
    if (bytes > remaining) return file;
    remaining -= bytes;
    return { ...file, evidence: change };
  }) } };
}

async function listReviewComments(inv: RoundActionInvocation, input: ReviewCommentListActionRequestV1): Promise<unknown> {
  const response = await inv.executeHostChild('reviews.comments.list', input, inv.ctx);
  if (!response.ok) throw createActionExecuteFailureError(response);
  return response.result;
}

async function readRoundHistory(inv: RoundActionInvocation, input: ScmLogListRequest,
  context = inv.ctx): Promise<ScmLogListResponse> {
  const response = await inv.executeHostChild('scm.log.list', input, context);
  if (!response.ok) throw createActionExecuteFailureError(response);
  return ScmLogListResponseSchema.parse(response.result);
}

export async function dispatchReviewRoundAction(inv: RoundActionInvocation): Promise<ActionExecuteResult | null> {
  if (inv.actionId === REVIEW_PREPARE_ROUND_ACTION_ID_V1) {
    const input = ReviewPrepareRoundInputV1Schema.parse(inv.data);
    const records = inv.deps.reviewRecords?.(inv.ctx);
    if (!records) return { ok: false, errorCode: 'review_record_unavailable', error: 'review_record_unavailable' };
    const sourceSessionId = resolveSessionIdFromInput(input.reviewInput, inv.ctx);
    const previousRunId = readRecord(input.previousRoundContext).runId;
    const replaysComparison = typeof previousRunId === 'string' && input.reviewInput.scope !== 'repository';
    const previousReview = replaysComparison ? await records.read?.(input.reviewRound.reviewId, inv.ctx.signal) : undefined;
    // The accepted Review already knows which computer captured its Session's comparison.
    const previousCapture = previousReview?.rounds.find(round => round.runs
      .some(run => run.kind === 'workflow' && run.runId === previousRunId))?.comparisonCapture;
    const replay = (previousCapture?.input.sessionId ?? null) === sourceSessionId ? previousCapture : undefined;
    const comparisonTarget = input.previousRoundContext && input.reviewInput.scope !== 'repository'
      ? replay?.target ?? await resolveReviewComparisonTargetV1(inv.deps, inv.ctx, sourceSessionId, inv.actionId, inv.executeHostChild)
      : undefined;
    const historyContext = comparisonTarget ? { ...inv.ctx, externalActionTarget: comparisonTarget } : inv.ctx;
    const captureContext: ReviewReplayPlacementContext = replay
      ? { ...historyContext, [acceptedReviewReplayPlacement]: replay } : inv.ctx;
    const replayInput = replay ? { ...input, comparisonCapture: { ...replay.input, ...input.comparisonCapture,
      cwd: replay.input.cwd, sessionId: replay.input.sessionId } } : input;
    const prepared = await prepareReviewRoundV1(replayInput, {
      reviewRecords: records, cwd: inv.ctx.agentStartContext?.baseline.directory,
      workflowRunId: inv.ctx.actionCaller?.kind === 'workflowRun' ? inv.ctx.actionCaller.runId : undefined,
      comparisonTarget,
      ...(previousReview ? { previousReview } : {}),
      startedAt: Date.now(), signal: inv.ctx.signal,
      // Names are copy: a Session that can't be read any more never stops a round.
      readReviewerIdentities: reviewInput => readReviewReviewerIdentitiesV1(reviewInput, inv.ctx, inv.executeHostChild)
        .catch(() => reviewReviewerIdentitiesForStartV1(reviewInput)),
      captureComparison: request => captureReviewComparisonV1(inv, request, captureContext),
      captureRange: request => captureReviewRange(inv, request, captureContext),
      readPullRequestHead: request => readReviewPullRequestHead(inv, request, captureContext),
      readHistory: request => readRoundHistory(inv, replay ? { ...request, cwd: replay.input.cwd } : request, historyContext),
      listComments: request => listReviewComments(inv, request),
    });
    return { ok: true, result: prepared.comparison ? { ...prepared, comparison: await includeReviewChanges({ ...inv, ctx: captureContext }, prepared.comparison,
      prepared.scmReviewScope?.selectedPaths ?? [], input, replay) } : prepared };
  }
  if (inv.actionId === REVIEW_NEW_ROUND_ACTION_ID_V1) {
    const input = ReviewNewRoundInputV1Schema.parse(inv.data);
    if ('reviewId' in input) {
      const records = inv.deps.reviewRecords?.(inv.ctx);
      if (!records) return { ok: false, errorCode: 'review_record_unavailable', error: 'review_record_unavailable' };
      const review = await records.read(input.reviewId, inv.ctx.signal);
      if (!review) return { ok: false, errorCode: 'invalid_parameters', error: 'invalid_parameters' };
      return { ok: true, result: await prepareReviewHumanRoundV1(review, {
        reviewRecords: records, startedAt: Date.now(), signal: inv.ctx.signal, scope: input.scope,
        workflowRunId: inv.ctx.actionCaller?.kind === 'workflowRun' ? inv.ctx.actionCaller.runId : undefined,
        captureComparison: (request, target) => captureReviewComparisonV1(inv, request, { ...inv.ctx, externalActionTarget: target }),
        captureRange: (request, target) => captureReviewRange(inv, request, { ...inv.ctx, externalActionTarget: target }),
        readPullRequestHead: (request, target) => readReviewPullRequestHead(inv, request, { ...inv.ctx, externalActionTarget: target }),
        readHistory: (request, target) => readRoundHistory(inv, request, { ...inv.ctx, externalActionTarget: target }),
      }) };
    }
    if ('sessionId' in input || 'target' in input) {
      const detached = 'target' in input;
      const sessionId = detached ? null : resolveSessionIdFromInput(input, inv.ctx);
      if (!detached && !sessionId) return { ok: false, errorCode: 'session_not_selected', error: 'session_not_selected' };
      const context = detached ? { ...inv.ctx, executionRunTargetMachineId: resolveDetachedRunTargetMachineId(inv.ctx) } : inv.ctx;
      // The person's choice about paid work goes along: the computer the Review runs on may not know it.
      const costConsent = input.costConsent
        ?? (inv.ctx.authority === 'present_user' && resolveReviewCostConsentDefaultV1(undefined, inv.ctx.paidAutomaticWorkV1) ? true : undefined);
      const response = await inv.executeHostChild('execution.run.action', { sessionId, runId: input.runId,
        actionId: REVIEW_NEW_ROUND_ACTION_ID_V1, input: { ...(input.fresh === undefined ? {} : { fresh: input.fresh }),
          ...(input.reviewer === undefined ? {} : { reviewer: input.reviewer }),
          ...(costConsent === undefined ? {} : { costConsent }),
          ...(input.scope === undefined ? {} : { scope: input.scope }),
          ...(input.continuedReviewId === undefined ? {} : { continuedReviewId: input.continuedReviewId }) } }, context);
      if (!response.ok) return response;
      const result = readReviewRunActionPayload(response.result);
      return readActionFailureEnvelope(result) ?? { ok: true, result };
    }
    const workflowInput = {
      runId: globalThis.crypto.randomUUID(),
      // Replay admission opens the accepted program and inputs once at their owner.
      source: { kind: 'inline', definition: { blocks: ['replay'] }, replay: { runId: input.runId, intent: 'another_round',
        ...(input.costConsent === undefined ? {} : { costConsent: input.costConsent }),
        ...(input.scope === undefined ? {} : { scope: input.scope }),
        ...(input.reviewerIds ? { reviewerIds: input.reviewerIds } : {}),
        ...(input.reviewers ? { reviewers: input.reviewers } : {}) } },
    };
    return await invokeHostReviewedChildV1({
      parent: { actionId: inv.actionId, input: StrictJsonValueSchema.parse(input) as JsonObject }, context: inv.ctx,
      // Prepared Workflow values are JSON; the existing issuer owns normalization.
      child: { action: 'workflow.run.start', role: 'workflow.run.start', input: workflowInput as JsonObject },
      execute: (childInput, context, childId) => inv.executeHostChild(childId, childInput, context),
    });
  }
  return null;
}
