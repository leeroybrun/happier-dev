import { describe, expect, it, vi } from 'vitest';

import { createActionExecutor } from './actionExecutor.js';
import { createReviewRecordPortV1, type ReviewArtifactTransportV1 } from '../reviews/reviewArtifactV1.js';
import { prepareReviewRoundV1 } from '../reviews/prepareReviewRoundV1.js';
import { ReviewNativeNewRoundInputV1Schema, ReviewPrepareRoundInputV1Schema } from '../reviews/reviewRoundActionsV1.js';
import { createInMemoryReviewRecordPortV1 } from '../reviews/reviewArtifactV1.testkit.js';
import { ReviewCommentActionInputSchemasV1 } from '../reviews/comments/actions.js';
import { matchesReviewCommentListFilters } from '../reviews/comments/queries.js';
import { ReviewCommentV1Schema } from '../reviews/comments/v1.js';
import { WorkflowRunStartRequestV1Schema } from '../workflows/actionsV1.js';
import { evaluateWorkflowCondition, resolveWorkflowActionFieldBinding, resolveWorkflowValueReference } from '../../../../apps/cli/src/daemon/workflows/input.js';
import { ScmComparisonCaptureInputSchema } from '../scm/diffSummary.js';
import { createScmCapabilities } from '../scm/index.js';
import { buildReviewStepsWorkflowV1 } from '../workflows/builtins/reviewAndConverge.js';
import { ReviewStartInputSchema } from '../reviews/reviewStart.js';
import { BUILT_IN_ROLES_V1 } from '../prompts/roles/builtInRolesV1.js';
import { StrictJsonValueSchema } from '../json/strictJsonValue.js';
import { readWorkflowActionFieldTextEncodingV1 } from '../workflows/workflowActionTextV1.js';
import { resolveActionCurrentSessionScopeFailure } from './executor/sessionListAccess.js';
import { AutomationActionRunEvidenceV1Schema } from '../automations/automationActionOccurrenceV1.js';
import type { ActionExecutorContext, ActionExecutorDeps } from './executor/types.js';

describe('committed Review source admission', () => {
  it('replays the accepted comparison placement without reopening the requester’s Session', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const source = { kind: 'workingTree', area: 'both' } as const;
    const target = { kind: 'machine', machineId: 'original-computer' } as const;
    const capture = { cwd: '/guest/worktree', source, sessionId: 'guest-session' };
    const previousId = 'a'.repeat(64);
    const nextId = 'b'.repeat(64);
    const { reviewRound } = await records.start({
      reviewId: 'guest-round', title: 'Guest Review', sourceKind: 'workflow', subjectKind: 'comparison',
      sourceSessionId: capture.sessionId, workflowRunId: 'first-run', reviewerIds: ['step-1-reviewer-1'],
      comparisonId: previousId, comparisonCapture: { target, input: { ...capture, comparisonId: previousId } },
      startedAt: 1, initialState: 'completed',
    });
    const executor = createActionExecutor({
      reviewRecords: () => records,
      sessionStatusGet: async () => ({ ok: false, code: 'requester_session_custody_unavailable' }),
      scmActionExecute: async ({ input, context }) => {
        expect(input).toMatchObject(capture);
        expect(context.externalActionTarget).toEqual(target);
        return { success: true, comparison: { id: nextId, source, repository: { rootPath: capture.cwd },
          endpoints: { before: 'HEAD', after: 'worktree' }, inventory: { state: 'complete', files: [], reasons: [] } },
          metadata: { source, sourceKey: nextId } };
      },
    });
    const reviewInput = { sessionId: capture.sessionId, instructions: 'Review again.',
      reviewers: [{ kind: 'engine', engineId: 'codex' }] };
    const result = await executor.execute('review.prepare_round', {
      reviewRound, reviewInput, comparisonCapture: capture, previousRoundContext: { runId: 'first-run' },
    }, { surface: 'agent', actionCaller: { kind: 'workflowRun', runId: 'next-run',
      authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } },
    });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { comparisonId: nextId } });
    expect((await records.read('guest-round'))?.rounds[1]?.comparisonCapture?.target).toEqual(target);
  });

  it('links each prepared round to the Workflow that admitted it', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const executor = createActionExecutor({ reviewRecords: () => records });
    const reviewInput = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Find defects.',
      reviewers: [{ kind: 'engine', engineId: 'codex' }] });
    const context = (runId: string) => ({ surface: 'agent' as const, actionCaller: { kind: 'workflowRun' as const, runId,
      authorization: { principal: { kind: 'host' as const }, admittedPermissionCeiling: 'default' as const } } });
    const { reviewRound } = await records.start({ reviewId: 'workflow-link', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', workflowRunId: 'first-run', reviewerIds: ['step-1-reviewer-1'], startedAt: 1 });
    await records.settle({ ...reviewRound, outcome: 'completed', finishedAt: 2, runs: [], reviewerOutcomes: [
      { key: 'step-1-reviewer-1', outcome: 'completed', reviewOutcome: 'complete', materialization: { kind: 'complete' } },
    ] });
    await expect(executor.execute('review.prepare_round', { reviewRound, reviewInput,
      previousRoundContext: { runId: 'first-run', state: 'succeeded', outcomes: [] } }, context('replay-run')))
      .resolves.toMatchObject({ ok: true, result: { reviewRound: { reviewId: 'workflow-link', roundOrdinal: 2 } } });
    expect((await records.read('workflow-link'))?.rounds.map(round => round.runs)).toEqual([
      [{ kind: 'workflow', runId: 'first-run' }], [{ kind: 'workflow', runId: 'replay-run' }],
    ]);
  });

  it('links person-only rounds invoked by a Workflow and leaves later direct rounds unlinked', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const executor = createActionExecutor({ reviewRecords: () => records });
    await records.start({ reviewId: 'person-round-link', title: 'Review', subjectKind: 'repository', sourceKind: 'direct',
      reviewerIds: [], startedAt: 1, initialState: 'completed' });
    await expect(executor.execute('review.new_round', { reviewId: 'person-round-link' }, {
      surface: 'agent', actionCaller: { kind: 'workflowRun', runId: 'assigned-workflow',
        authorization: { principal: { kind: 'host' }, admittedPermissionCeiling: 'default' } },
    })).resolves.toMatchObject({ ok: true, result: { reviewRound: { reviewId: 'person-round-link', roundOrdinal: 2 } } });
    expect((await records.read('person-round-link'))?.rounds[1]?.runs).toEqual([{ kind: 'workflow', runId: 'assigned-workflow' }]);
    await expect(executor.execute('review.new_round', { reviewId: 'person-round-link' }, { surface: 'ui' }))
      .resolves.toMatchObject({ ok: true, result: { reviewRound: { reviewId: 'person-round-link', roundOrdinal: 3 } } });
    expect((await records.read('person-round-link'))?.rounds[2]?.runs).toEqual([]);
  });

  it.each([false, true])('delivers captured PR identity and head privately to After observers (retained capture: %s)', async retained => {
    const records = createInMemoryReviewRecordPortV1();
    const observer = Promise.withResolvers<void>();
    const observeActionExecution = vi.fn<NonNullable<ActionExecutorDeps['observeActionExecution']>>(
      ({ actionId }) => actionId === 'review.start' ? observer.promise : undefined,
    );
    const source = { kind: 'pullRequest' as const, locator: { providerId: 'github', repository: 'acme/reviews', number: 42 } };
    const comparisonId = 'a'.repeat(64);
    const pullRequestUrl = 'https://github.com/acme/reviews/pull/42';
    const executor = createActionExecutor({ reviewRecords: () => records,
      observeActionExecution,
      resolveApiTokenGrantSessionMachineId: async () => 'review-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId, input }) => {
        expect(actionId).toBe('scm.diffSummary.capture');
        expect(ScmComparisonCaptureInputSchema.parse(input)).toMatchObject({ source,
          ...(retained ? { comparisonId } : {}) });
        return { success: true, comparison: { id: comparisonId, source,
          repository: { rootPath: '/review-repo' }, endpoints: { before: 'base', after: 'captured-head' },
          pullRequest: { baseOid: 'base', url: pullRequestUrl },
          inventory: { state: 'complete', files: [], reasons: [] } }, metadata: { source, sourceKey: 'selected-pr' } };
      },
      executionRunStart: async () => ({ runId: 'reviewer-run', callId: 'reviewer-call', sidechainId: 'reviewer-call' }),
    });
    const execution = executor.execute('review.start', { sessionId: 'review-session', cwd: '/review-repo', source,
      ...(retained ? { comparisonId } : {}), instructions: 'Review this PR.', reviewers: [{ kind: 'engine', engineId: 'codex' }],
    }, { surface: 'ui' });
    let started: Awaited<typeof execution> | undefined;
    void execution.then(result => { started = result; });
    try {
      await vi.waitFor(() => expect(started).toMatchObject({ ok: true }));
    } finally {
      observer.resolve();
      await execution;
    }
    const reviewObservations = observeActionExecution.mock.calls.filter(([event]) => event.actionId === 'review.start');
    expect(reviewObservations).toHaveLength(1);
    const after = reviewObservations[0]?.[0];
    expect(after).toMatchObject({ result: { ok: true, result: {
      reviewTarget: { locator: source.locator, headOid: 'captured-head', url: pullRequestUrl },
      reviewRound: { reviewId: expect.any(String), roundOrdinal: 1 },
    } } });
    // Public evidence is deliberately closed: a private hook result cannot enter it.
    const evidence = AutomationActionRunEvidenceV1Schema.parse({ actionId: 'review.start', requestId: 'request',
      phase: 'after', status: 'succeeded', outcome: 'succeeded' });
    expect(AutomationActionRunEvidenceV1Schema.safeParse({ ...evidence, output: after?.result }).success).toBe(false);
  });
  it.each(['explicit', 'upstream', 'default'] as const)('retains selected branch commits with %s base across Review admission', async baseSelection => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const capturedId = '9'.repeat(64);
    let snapshotReads = 0;
    const source = { kind: 'branch' as const, head: 'review-topic', base: baseSelection === 'explicit' ? 'review-base' : 'origin/review-base' };
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'review-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId, input }) => {
        if (actionId === 'scm.status.snapshot') { snapshotReads += 1; return { success: true, snapshot: {
          projectKey: 'review-branch', fetchedAt: 1, repo: { isRepo: true, rootPath: '/review-repo', backendId: 'git', mode: '.git',
            defaultBranch: 'review-base', defaultRef: 'origin/review-base' }, capabilities: createScmCapabilities(),
          branch: { head: 'other-checkout', upstream: baseSelection === 'upstream' ? 'origin/review-base' : null,
            ahead: 0, behind: 0, detached: false }, hasConflicts: false, entries: [],
          totals: { includedFiles: 0, pendingFiles: 0, untrackedFiles: 0, includedAdded: 0, includedRemoved: 0,
            pendingAdded: 0, pendingRemoved: 0 } } }; }
        if (actionId !== 'scm.diffSummary.capture') throw new Error(`Unexpected SCM boundary: ${actionId}`);
        expect(ScmComparisonCaptureInputSchema.parse(input)).toMatchObject({ cwd: '/review-repo', source });
        return { success: true, comparison: { id: capturedId, source, repository: { rootPath: '/review-repo' },
          endpoints: { before: 'base-oid', after: 'head-oid' }, inventory: { state: 'complete', files: [], reasons: [] } },
          metadata: { source, sourceKey: capturedId } };
      },
      executionRunStart: async (_session, input) => {
        expect(input.intentInput).toMatchObject({ comparisonId: capturedId, source, headRef: 'review-topic' });
        return { runId: 'branch-run', callId: 'branch-call', sidechainId: 'branch-call' };
      },
    });
    const result = await executor.execute('review.start', { sessionId: 'review-session', cwd: '/review-repo',
      instructions: 'Review selected branch commits.', reviewers: [{ kind: 'engine', engineId: 'codex' }],
      changeType: 'committed', headRef: 'review-topic',
      base: baseSelection === 'explicit' ? { kind: 'branch', baseBranch: 'review-base' } : { kind: 'none' },
    }, { surface: 'ui' });
    expect(result).toMatchObject({ ok: true });
    expect(snapshotReads).toBe(baseSelection === 'explicit' ? 0 : 1);
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected admitted Review');
    expect((await records.read(admitted.reviewId))?.title).toBe('review-topic · review-repo');
    expect((await records.read(admitted.reviewId))?.rounds[0]).toMatchObject({ comparisonId: capturedId,
      comparisonCapture: { input: { source } } });
  });
});

describe('Review round preparation', () => {
  it.each([false, true])('keeps repository admission and preparation free of changed-file scope (source: %s)', async explicitSource => {
    const records = createInMemoryReviewRecordPortV1();
    let request: ReturnType<typeof WorkflowRunStartRequestV1Schema.parse> | undefined;
    let captures = 0;
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'review-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async () => {
        captures++;
        const source = { kind: 'branch' as const, head: 'topic', base: 'main' };
        return { success: true, comparison: { id: 'c'.repeat(64), source, repository: { rootPath: '/review-repo' },
          endpoints: { before: 'base', after: 'head' }, inventory: { state: 'complete', files: [], reasons: [] } },
          metadata: { source, sourceKey: 'repository-neighbor' } };
      },
      workflowAction: async invocation => {
        request = WorkflowRunStartRequestV1Schema.parse(invocation.input);
        return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
      },
    });
    expect(await executor.execute('review.start', { sessionId: 'review-session', cwd: '/review-repo', scope: 'repository',
      ...(explicitSource ? { source: { kind: 'branch', head: 'topic', base: 'main' } } : {}),
      instructions: 'Review the whole repository, including unchanged files.',
      reviewers: [{ kind: 'engine', engineId: 'codex' }, { kind: 'engine', engineId: 'codex' }],
    }, { surface: 'ui' })).toMatchObject({ ok: false, errorCode: 'content_unavailable' });
    expect(captures).toBe(0);
    if (!request || request.source.kind !== 'inline') throw new Error('Expected actual admitted Review Workflow');
    const admitted = request;
    // Titles reach other people (Team shared Reviews): the folder name, never the absolute local path.
    expect(admitted.metadata?.title).toBe('review-repo');
    const prepare = admitted.source.definition.blocks.find(block => block.kind === 'action' && block.id === 'prepare');
    if (prepare?.kind !== 'action') throw new Error('Expected round preparation');
    const prepareInput = Object.fromEntries(await Promise.all(Object.entries(prepare.input ?? {}).map(async ([key, binding]) =>
      [key, await resolveWorkflowActionFieldBinding(binding, { inputs: admitted.inputs ?? {},
        resolveResult: async () => { throw new Error('No earlier result'); },
        resolveWorkspace: async () => { throw new Error('No workspace reference'); } })])));
    const prepared = await executor.execute('review.prepare_round', prepareInput, { surface: 'ui' });
    expect(prepared, JSON.stringify(prepared)).toMatchObject({ ok: true });
    if (!prepared.ok) throw new Error('Expected whole-repository preparation');
    expect(prepared.result).not.toHaveProperty('comparison');
    expect(prepared.result).not.toHaveProperty('scmReviewScope');
  });
  it.each(['selectedPaths', 'selectedFiles'] as const)('retains admitted %s in actual Session and model reviewer inputs', async selector => {
    const records = createInMemoryReviewRecordPortV1();
    const comparison = { id: 'b'.repeat(64), source: { kind: 'workingTree' as const, area: 'pending' as const },
      repository: { rootPath: '/review-repo' }, endpoints: {}, inventory: { state: 'complete' as const, reasons: [],
        files: ['billing.ts', 'README.md'].map(path => ({ path, changeKind: 'modified' as const, binary: false,
          generated: false, lockfile: false, evidence: { state: 'deferred' as const, reason: 'Open the retained file evidence.' }, occurrences: [] })) } };
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'selected-review', title: 'Review', subjectKind: 'comparison',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1', 'step-1-reviewer-2'], comparisonId: comparison.id, startedAt: 1 });
    const reviewInput = ReviewStartInputSchema.parse({ cwd: '/review-repo', comparisonId: comparison.id,
      instructions: 'Find defects in the selected change.', [selector]: ['./billing.ts'],
      reviewers: [{ kind: 'session', session: { serverId: 'home', sessionId: 'existing-reviewer' } },
        { kind: 'model', launch: { executionTarget: { serverId: 'home', machineId: 'machine' },
          directory: { kind: 'path', path: '/review-repo' },
          agentTarget: { kind: 'agent', identity: { pluginId: 'acme.agent', localId: 'default' } } } }] });
    const built = buildReviewStepsWorkflowV1(reviewInput, reviewRound, comparison);
    const prepare = built.definition.blocks.find(block => block.kind === 'action' && block.id === 'prepare');
    if (prepare?.kind !== 'action') throw new Error('Expected Review preparation');
    const runtime = { inputs: built.inputs, resolveResult: async () => { throw new Error('No earlier result'); },
      resolveWorkspace: async () => { throw new Error('No workspace reference'); } };
    const prepareInput = Object.fromEntries(await Promise.all(Object.entries(prepare.input ?? {}).map(async ([key, binding]) =>
      [key, await resolveWorkflowActionFieldBinding(binding, runtime)])));
    const executor = createActionExecutor({ reviewRecords: () => records });
    const result = await executor.execute('review.prepare_round', prepareInput, { surface: 'ui' });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    if (!result.ok) throw new Error('Expected prepared Review');
    const stage = built.definition.blocks.find(block => block.kind === 'parallel');
    if (stage?.kind !== 'parallel') throw new Error('Expected Session/model reviewer stage');
    for (const branch of stage.branches) {
      const leaf = branch.blocks[0];
      if (leaf?.kind !== 'step') throw new Error('Expected ordinary participant review');
      const inputs = await Promise.all((leaf.input ?? []).map(reference => resolveWorkflowValueReference(reference,
        { ...runtime, resolveResult: async () => StrictJsonValueSchema.parse(result.result) })));
      expect(inputs[0]).toMatchObject({ scmReviewScope: { status: 'supported', selectedPaths: ['billing.ts'],
        changedPaths: [{ path: 'billing.ts' }] },
        // Broader captured evidence stays available for justified supporting context.
        comparison: { inventory: { files: [{ path: 'billing.ts' }, { path: 'README.md' }] } } });
    }
    const denied = await executor.execute('review.prepare_round', { ...prepareInput,
      reviewInput: { ...reviewInput, [selector]: ['missing.ts'] } }, { surface: 'ui' });
    expect(denied).toMatchObject({ ok: false, errorCode: 'invalid_path' });
  });
  it.each([
    { mode: 'native', knownTitle: 'Keep selected changes separate', expectedTitle: '#42 Keep selected changes separate · acme/reviews' },
    { mode: 'workflow', knownTitle: 'Show retained reviewer outcomes', expectedTitle: '#42 Show retained reviewer outcomes · acme/reviews' },
    { mode: 'native', knownTitle: undefined, expectedTitle: '#42 · acme/reviews' },
    { mode: 'workflow', knownTitle: undefined, expectedTitle: '#42 · acme/reviews' },
  ] as const)('stamps the admitted PR subject on a $mode Review ($expectedTitle)', async ({ mode, knownTitle, expectedTitle }) => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const source = { kind: 'pullRequest' as const, locator: { providerId: 'github', repository: 'acme/reviews', number: 42 } };
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'review-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId }) => {
        expect(actionId).toBe('scm.diffSummary.capture');
        return { success: true, comparison: { id: 'a'.repeat(64), source,
          repository: { rootPath: '/review-repo' }, endpoints: { before: 'base', after: 'head' },
          inventory: { state: 'complete', files: [], reasons: [] } }, metadata: { source, sourceKey: 'selected-pr' } };
      },
      executionRunStart: async () => ({ runId: 'reviewer-run', callId: 'reviewer-call', sidechainId: 'reviewer-call' }),
      workflowAction: async () => ({ ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' }),
    });
    const result = await executor.execute('review.start', { sessionId: 'review-session', cwd: '/review-repo', source,
      instructions: 'Review the selected PR.',
      reviewers: Array.from({ length: mode === 'native' ? 1 : 2 }, () => ({ kind: 'engine', engineId: 'codex' })),
      scmPullRequestReviewScope: { kind: 'scm_pull_request_review_scope.v1',
        account: { service: { pluginId: 'happier.scm-github', localId: 'github' }, accountId: 'review-account' },
        pullRequest: { number: 42, ...(knownTitle ? { title: knownTitle } : {}) },
        observed: { baseSha: '1'.repeat(40), headSha: '2'.repeat(40), nativeRevision: 'pr-42', observedAtMs: 1 },
      },
    }, { surface: 'ui' });
    expect(result).toMatchObject(mode === 'native' ? { ok: true } : { ok: false, errorCode: 'content_unavailable' });
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.title).toBe(expectedTitle);
  });

  it.each(['report', 'fix'] as const)('reads the settled Review only when consumed by %s', then => {
    const reviewInput = ReviewStartInputSchema.parse({ sessionId: 'selected-session', scope: 'repository',
      instructions: 'Review.', then, reviewers: [{ kind: 'engine', engineId: 'codex' }] });
    const built = buildReviewStepsWorkflowV1(reviewInput, { reviewId: 'review', roundOrdinal: 1 });
    expect(built.definition.blocks.filter(block => block.kind === 'action' && block.actionId === 'review.get'))
      .toHaveLength(then === 'fix' ? 1 : 0);
    expect(built.definition.finalOutput).toMatchObject({ kind: 'result',
      producer: { blockId: then === 'fix' ? 'review-result' : 'settle' } });
  });

  it('admits a detached native reviewer without claiming the source Session as its execution target', async () => {
    const reviewInput = ReviewStartInputSchema.parse({ sessionId: 'selected-session', scope: 'repository',
      instructions: 'Review the selected repository.', then: 'fix', reviewers: [{ kind: 'engine', engineId: 'codex' }] });
    const reviewRound = { reviewId: 'existing-review', roundOrdinal: 1 };
    const built = buildReviewStepsWorkflowV1(reviewInput, reviewRound);
    const stage = built.definition.blocks.find(block => block.kind === 'parallel');
    const leaf = stage?.kind === 'parallel' ? stage.branches[0]?.blocks[0] : undefined;
    if (leaf?.kind !== 'action') throw new Error('Expected the native reviewer Action');
    const input = Object.fromEntries(await Promise.all(Object.entries(leaf.input ?? {}).map(async ([key, binding]) =>
      [key, await resolveWorkflowActionFieldBinding(binding, { inputs: built.inputs,
        resolveResult: async () => ({ reviewRound, newRoundCostConsent: false, retryFromRuns: { 'step-1-reviewer-1': null } }),
        resolveWorkspace: async () => { throw new Error('No workspace reference'); },
      }, undefined, readWorkflowActionFieldTextEncodingV1(null, key))])));
    // Workflow custody supplies an admitted repository and Review round, not a
    // new Session target. This is the same empty Session corpus as READY296.
    await expect(resolveActionCurrentSessionScopeFailure('review.start', input,
      { surface: 'agent', actionCaller: { kind: 'workflowRun', runId: 'review-workflow',
        authorization: { admittedPermissionCeiling: 'read-only', principal: { kind: 'host' } } } },
      { sessionId: 'current_session' }, {}, undefined, undefined,
      { actionRequestId: 'review-workflow/reviewer/0', invocationId: 'reviewer', sessions: [] },
    )).resolves.toBeNull();
    expect(input.reviewRound).toEqual(reviewRound);
    expect(built.inputs.reviewInput).toMatchObject({ sessionId: 'selected-session' });
    expect(built.definition.blocks.find(block => block.id === 'fix')).toMatchObject({
      input: { sessionId: { kind: 'literal', value: 'selected-session' } },
    });
  });
  it.each([null, false, true, 'retained-graph'] as const)('uses fresh paid consent at the actual Workflow engine leaf (%s)', async choice => {
    const records = createInMemoryReviewRecordPortV1();
    const { reviewRound: firstRound } = await records.start({ reviewId: 'paid-workflow', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1'], startedAt: 1 });
    if (choice !== null) await records.settle({ ...firstRound, outcome: 'completed', finishedAt: 2, runs: [] });
    const reviewInput = ReviewStartInputSchema.parse({ sessionId: 'target-session', scope: 'repository',
      instructions: 'Find defects.', profileId: 'paid-profile',
      profileSourceCustody: { kind: 'development', registeredRootId: 'paid-root' }, acceptCharge: true,
      engines: { codex: { acceptCharge: true, effort: 'high' } },
      reviewers: [{ kind: 'engine', engineId: 'codex', options: { acceptCharge: true, effort: 'high' } }] });
    const built = buildReviewStepsWorkflowV1(reviewInput, firstRound);
    const inputs = { ...built.inputs, previousRoundContext: choice === null ? null
      : { runId: 'previous-run', state: 'succeeded', outcomes: [], costConsent: choice === true } };
    const prepare = built.definition.blocks.find(block => block.kind === 'action' && block.id === 'prepare');
    const stage = built.definition.blocks.find(block => block.kind === 'parallel');
    const leaf = stage?.kind === 'parallel' ? stage.branches[0]?.blocks[0] : undefined;
    if (prepare?.kind !== 'action' || leaf?.kind !== 'action') throw new Error('Expected the actual Review engine graph');
    const runtime = { inputs, resolveResult: async () => { throw new Error('No earlier result'); },
      resolveWorkspace: async () => { throw new Error('No workspace reference'); } };
    const preparedInput = Object.fromEntries(await Promise.all(Object.entries(prepare.input ?? {}).map(async ([key, binding]) =>
      [key, await resolveWorkflowActionFieldBinding(binding, runtime)])));
    const prepared = await prepareReviewRoundV1(ReviewPrepareRoundInputV1Schema.parse(preparedInput), {
      reviewRecords: records, startedAt: 3, captureComparison: async () => { throw new Error('Repository review'); },
    });
    const leafInput = Object.fromEntries(await Promise.all(Object.entries(leaf.input ?? {})
      .filter(([key]) => choice !== 'retained-graph' || key !== 'newRoundCostConsent')
      .map(async ([key, binding]) => [key, await resolveWorkflowActionFieldBinding(binding, {
        ...runtime, resolveResult: async () => StrictJsonValueSchema.parse(prepared),
      }, undefined, readWorkflowActionFieldTextEncodingV1(null, key))])));
    let inventoryReads = 0;
    const starts: unknown[] = [];
    const executor = createActionExecutor({
      // The generated reviewer uses the daemon's detached Run protocol.
      executionRunCheckProtocolV2: async () => ({ ok: true, exactMachineId: 'review-machine' }),
      reviewEnginesList: async input => {
        inventoryReads++;
        expect(input.engineIds).toEqual(['codex']);
        expect(input.profileSelections).toEqual([{ engineId: 'codex', profileId: 'paid-profile',
          profileSourceCustody: { kind: 'development', registeredRootId: 'paid-root' } }]);
        return { items: [], selectionItems: [{ engineId: 'codex', value: 'codex', label: 'Paid reviewer', enabled: true,
          profileId: 'paid-profile', capabilities: { structuredNarration: false },
          costConsent: { optionKey: 'acceptCharge', title: 'Approve paid review' } }] };
      },
      executionRunStart: async (_sessionId, input) => {
        starts.push(input);
        return { runId: 'engine-run', callId: 'call', sidechainId: 'sidechain' };
      },
    });
    const result = await executor.execute('review.start', leafInput, { surface: 'ui',
      externalActionTarget: { kind: 'machine', machineId: 'review-machine',
        project: { machineId: 'review-machine', directory: '/review-repo' } } });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ profileId: 'paid-profile', intentInput: {
      acceptCharge: choice === null || choice === true,
      engines: { codex: { acceptCharge: choice === null || choice === true, effort: 'high' } },
    } });
    expect(inventoryReads).toBe(1);
  });
  it('consumes the initially admitted comparison without resolving its Machine again', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const comparison = { id: 'f'.repeat(64), source: { kind: 'workingTree' as const, area: 'pending' as const },
      repository: { rootPath: '/host/repository' }, endpoints: {}, inventory: { state: 'complete' as const, files: [], reasons: [] } };
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'admitted-review', title: 'Review', subjectKind: 'comparison',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1'], comparisonId: comparison.id, startedAt: 1 });
    const executor = createActionExecutor({ reviewRecords: () => records,
      sessionStatusGet: async () => { throw new Error('Initial preparation already has its admitted comparison'); },
    });
    expect(await executor.execute('review.prepare_round', { reviewRound, comparison,
      comparisonCapture: { cwd: '/host/repository', sessionId: 'selected-session', source: comparison.source, comparisonId: comparison.id },
      reviewInput: { sessionId: 'selected-session', comparisonId: comparison.id, source: comparison.source,
        reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Review admitted evidence.' },
      previousRoundContext: null,
    }, { surface: 'ui', defaultSessionId: 'caller-session', defaultSessionMachineId: 'caller-machine' }))
      .toMatchObject({ ok: true, result: { reviewRound, comparisonId: comparison.id, comparison } });
    expect((await records.read(reviewRound.reviewId))?.rounds).toHaveLength(1);
  });
  it.each(['native', 'workflow'] as const)('seals the original source of a comparisonId-only %s start', async mode => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const captured = { id: 'e'.repeat(64), source: { kind: 'branch' as const, head: 'topic', base: 'main' },
      repository: { rootPath: '/retained/repository' }, endpoints: { before: 'original-base', after: 'original-head' },
      inventory: { state: 'complete' as const, files: [], reasons: [] } };
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'capture-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId, input }) => {
        expect(actionId).toBe('scm.diffSummary.capture');
        expect(ScmComparisonCaptureInputSchema.parse(input)).toMatchObject({ cwd: '/retained/repository', comparisonId: captured.id });
        expect(input).not.toHaveProperty('source');
        return { success: true, comparison: captured, metadata: { source: captured.source, sourceKey: captured.id } };
      },
      executionRunStart: async (_session, input) => {
        expect(input.intentInput).toMatchObject({ comparisonId: captured.id, source: captured.source });
        return { runId: 'native-run', callId: 'call', sidechainId: 'sidechain' };
      },
      workflowAction: async invocation => {
        const request = WorkflowRunStartRequestV1Schema.parse(invocation.input);
        expect(request.inputs).toMatchObject({ reviewInput: { comparisonId: captured.id, source: captured.source }, comparison: captured });
        return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
      },
    });
    expect(await executor.execute('review.start', { sessionId: 'capture-session', cwd: '/retained/repository',
      comparisonId: captured.id, instructions: 'Review retained changes.',
      reviewers: Array.from({ length: mode === 'native' ? 1 : 2 }, () => ({ kind: 'engine', engineId: 'codex' })),
    }, { surface: 'ui' })).toMatchObject(mode === 'native' ? { ok: true } : { ok: false, errorCode: 'content_unavailable' });
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.rounds[0]).toMatchObject({ comparisonId: captured.id,
      comparisonCapture: { input: { source: captured.source, comparisonId: captured.id } } });
  });
  it('seals the reviewed head from an explicitly selected retained revision range', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const source = { kind: 'revisionRange' as const, baseOid: '1'.repeat(40), headOid: '2'.repeat(40) };
    const captured = {
      id: 'e'.repeat(64), source, repository: { rootPath: '/retained/repository' },
      endpoints: { before: source.baseOid, after: source.headOid },
      inventory: { state: 'complete' as const, files: [], reasons: [] },
    };
    const capture = vi.fn(async () => ({
      success: true, comparison: captured, metadata: { source, sourceKey: captured.id },
    }));
    const executor = createActionExecutor({
      reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'capture-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: capture,
      workflowAction: async () => ({ ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' }),
    });

    await executor.execute('review.start', {
      sessionId: 'capture-session', cwd: '/retained/repository', comparisonId: captured.id, source,
      instructions: 'Review the retained revision range.',
      reviewers: [{ kind: 'engine', engineId: 'codex' }, { kind: 'engine', engineId: 'codex' }],
    }, { surface: 'ui' });

    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.rounds[0]).toMatchObject({
      reviewedHead: source.headOid, comparisonId: captured.id,
    });
    expect(capture).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      actionId: 'scm.diffSummary.capture',
      input: expect.objectContaining({ source, comparisonId: captured.id, sessionId: 'capture-session' }),
    }));
  });

  it('captures the selected Session host repository root when no directory was supplied', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const captured = { id: 'd'.repeat(64), source: { kind: 'workingTree' as const, area: 'both' as const },
      repository: { rootPath: '/host/repository' }, endpoints: {}, inventory: { state: 'complete' as const, files: [], reasons: [] } };
    const executor = createActionExecutor({ reviewRecords: () => records,
      sessionStatusGet: async () => ({ session: { id: 'selected-session', createdAt: 1, updatedAt: 1,
        active: true, activeAt: 1, encryption: null, path: '/agent/project', machineId: 'selected-machine' } }),
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId, input }) => {
        if (actionId === 'scm.status.snapshot') {
          expect(input).toMatchObject({ sessionId: 'selected-session', detail: 'facts' });
          return { success: true, snapshot: { projectKey: 'selected-project', fetchedAt: 1, detail: 'facts',
            repo: { isRepo: true, rootPath: '/host/repository', backendId: 'git', mode: '.git' },
            capabilities: createScmCapabilities(),
            branch: { head: 'main', upstream: null, ahead: 0, behind: 0, detached: false },
            hasConflicts: false, entries: [], totals: { includedFiles: 0, pendingFiles: 0, untrackedFiles: 0,
              includedAdded: 0, includedRemoved: 0, pendingAdded: 0, pendingRemoved: 0 } } };
        }
        expect(actionId).toBe('scm.diffSummary.capture');
        expect(ScmComparisonCaptureInputSchema.parse(input)).toMatchObject({ cwd: '/host/repository',
          sessionId: 'selected-session', source: captured.source });
        return { success: true, comparison: captured, metadata: { source: captured.source, sourceKey: captured.id } };
      },
      executionRunStart: async () => ({ runId: 'native-run', callId: 'call', sidechainId: 'sidechain' }),
    });
    expect(await executor.execute('review.start', { sessionId: 'selected-session',
      reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Review pending changes.' },
    { surface: 'ui' })).toMatchObject({ ok: true });
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.rounds[0]).toMatchObject({ comparisonId: captured.id,
      comparisonCapture: { target: { kind: 'machine', machineId: 'selected-machine' },
        input: { cwd: '/host/repository', sessionId: 'selected-session', source: captured.source, comparisonId: captured.id } } });
  });
  it.each(['available', 'missing', 'malformed'] as const)('uses the selected Session Machine instead of caller placement when status is %s', async state => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => null,
      sessionStatusGet: async ({ sessionId }) => {
        expect(sessionId).toBe('selected-session');
        return state === 'malformed' ? { session: null } : { session: {
          id: sessionId, createdAt: 1, updatedAt: 1, active: true, activeAt: 1, encryption: null,
          path: '/agent/project', ...(state === 'available' ? { machineId: 'selected-machine' } : {}),
        } };
      },
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      executionRunStart: async () => ({ runId: 'native-run', callId: 'call', sidechainId: 'sidechain' }),
    });
    const result = await executor.execute('review.start', { sessionId: 'selected-session', cwd: '/host/project',
      comparisonId: 'a'.repeat(64), source: { kind: 'workingTree' },
      reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Review the selected Session.' },
    { surface: 'ui', defaultSessionId: 'caller-session', defaultSessionMachineId: 'caller-machine',
      executionRunTargetMachineId: 'caller-machine' });
    if (state !== 'available') {
      expect(result).toMatchObject({ ok: false, errorCode: state === 'malformed' ? 'invalid_action_output' : 'workspace_unavailable' });
      expect(starts.mock.calls).toEqual([]);
      return;
    }
    expect(result).toMatchObject({ ok: true });
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.rounds[0]?.comparisonCapture?.target)
      .toEqual({ kind: 'machine', machineId: 'selected-machine' });
  });
  it.each([
    { mode: 'native', sameSession: false }, { mode: 'workflow', sameSession: false },
    { mode: 'native', sameSession: true },
  ] as const)('retains captured pending evidence for an ordinary initial $mode round (current Session: $sameSession)', async ({ mode, sameSession }) => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    const captured = { id: 'c'.repeat(64), source: { kind: 'workingTree' as const, area: 'both' as const },
      repository: { rootPath: '/original/worktree' }, endpoints: { before: 'HEAD', after: 'worktree' },
      inventory: { state: 'complete' as const, files: [], reasons: [] } };
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async () => 'capture-machine',
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      scmActionExecute: async ({ actionId, input, context }) => {
        expect(actionId).toBe('scm.diffSummary.capture');
        expect(context.defaultSessionId).toBe('capture-session');
        expect(context.defaultSessionMachineId).toBe(sameSession ? 'capture-machine' : undefined);
        expect(context.executionRunTargetMachineId).toBeUndefined();
        expect(context.externalActionTarget).toBeUndefined();
        expect(ScmComparisonCaptureInputSchema.parse(input)).toMatchObject({ cwd: '/original/worktree', source: captured.source });
        return { success: true, comparison: captured, metadata: { source: captured.source, sourceKey: captured.id } };
      },
      executionRunStart: async (_session, input) => {
        expect(input.intentInput).toMatchObject({ comparisonId: captured.id, source: captured.source });
        return { runId: 'native-run', callId: 'call', sidechainId: 'sidechain' };
      },
      workflowAction: async invocation => {
        const request = WorkflowRunStartRequestV1Schema.parse(invocation.input);
        expect(request.inputs).toMatchObject({ reviewInput: { comparisonId: captured.id, source: captured.source } });
        return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
      },
    });
    const result = await executor.execute('review.start', { sessionId: 'capture-session', cwd: '/original/worktree',
      reviewers: Array.from({ length: mode === 'native' ? 1 : 2 }, () => ({ kind: 'engine', engineId: 'codex' })),
      instructions: 'Inspect only pending changes.' }, { surface: 'ui', defaultSessionId: sameSession ? 'capture-session' : 'caller-session',
      defaultSessionMachineId: sameSession ? 'capture-machine' : 'caller-machine', executionRunTargetMachineId: 'caller-machine',
      externalActionTarget: { kind: 'machine', machineId: 'caller-machine' } });
    expect(result).toMatchObject(mode === 'native' ? { ok: true } : { ok: false, errorCode: 'content_unavailable' });
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    const artifact = await records.read(admitted.reviewId);
    expect(artifact?.rounds[0]).toMatchObject({ comparisonId: captured.id, comparisonCapture: {
      target: { kind: 'machine', machineId: 'capture-machine' }, input: {
        cwd: '/original/worktree', sessionId: 'capture-session', source: captured.source, comparisonId: captured.id,
      },
    } });
  });
  it.each([
    ['uncommitted', { kind: 'workingTree', area: 'both' }],
    ['committed', { kind: 'branch', base: 'review-base', head: 'review-head' }],
    ['all', { kind: 'workingTree', area: 'both' }],
  ] as const)('captures the original %s scope for an ordinary change review on the next round', async (changeType, source) => {
    const records = createInMemoryReviewRecordPortV1();
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'ordinary-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['step-1-reviewer-1'], startedAt: 1 });
    const prepared = await prepareReviewRoundV1(ReviewPrepareRoundInputV1Schema.parse({ reviewRound,
      reviewInput: { reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Review the current changes.', changeType,
        ...(changeType === 'committed' ? { base: { kind: 'branch', baseBranch: 'review-base' }, headRef: 'review-head' } : {}) },
      previousRoundContext: {},
    }), { reviewRecords: records, startedAt: 2, cwd: '/workspace',
      comparisonTarget: { kind: 'machine', machineId: 'original-machine' },
      captureComparison: async input => {
        expect(input).toEqual({ cwd: '/workspace', source });
        return { id: 'b'.repeat(64), source, repository: { rootPath: '/workspace' },
          endpoints: {}, inventory: { state: 'complete', files: [], reasons: [] } };
      },
    });
    expect(prepared).toMatchObject({ reviewRound: { reviewId: 'ordinary-review', roundOrdinal: 2 }, comparisonId: 'b'.repeat(64) });
    expect((await records.read('ordinary-review'))?.rounds).toHaveLength(2);
  });

  it.each(['native', 'workflow'] as const)('seals the selected comparison address at %s admission', async mode => {
    const records = createInMemoryReviewRecordPortV1();
    const starts = vi.spyOn(records, 'start');
    let preparedComparisonId: string | undefined;
    const executor = createActionExecutor({ reviewRecords: () => records,
      resolveApiTokenGrantSessionMachineId: async ({ actionId, sessionId, context }) =>
        actionId === 'review.start' && sessionId === 'capture-session' && context.surface === 'ui' ? 'capture-machine' : null,
      reviewEnginesList: async () => ({ items: [{ value: 'codex', label: 'Codex' }] }),
      executionRunStart: async () => ({ runId: 'native-run', callId: 'call', sidechainId: 'sidechain' }),
      workflowAction: async invocation => {
        const request = WorkflowRunStartRequestV1Schema.parse(invocation.input);
        if (request.source.kind !== 'inline') throw new Error('Expected the actual inline Review graph');
        const block = request.source.definition.blocks.find(block => block.kind === 'action' && block.id === 'prepare');
        if (!block || block.kind !== 'action') throw new Error('Expected the first Review preparation Action');
        const input = Object.fromEntries(await Promise.all(Object.entries(block.input ?? {}).map(async ([key, binding]) =>
          [key, await resolveWorkflowActionFieldBinding(binding, { inputs: request.inputs ?? {},
            resolveResult: async () => { throw new Error('Initial preparation has no earlier result'); },
            resolveWorkspace: async () => { throw new Error('Preparation retains the original workspace'); },
          })])));
        const prepared = await prepareReviewRoundV1(ReviewPrepareRoundInputV1Schema.parse(input), {
          reviewRecords: records, startedAt: 2,
          captureComparison: async capture => {
            expect(capture.comparisonId).toBe('a'.repeat(64));
            return { id: 'a'.repeat(64), source: capture.source,
              repository: { rootPath: capture.cwd }, endpoints: {}, inventory: { state: 'complete', files: [], reasons: [] } };
          },
        });
        preparedComparisonId = prepared.comparisonId;
        return { ok: false, errorCode: 'content_unavailable', error: 'content_unavailable' };
      },
    });
    const result = await executor.execute('review.start', { sessionId: 'capture-session', cwd: '/original/worktree',
      reviewers: Array.from({ length: mode === 'native' ? 1 : 2 }, () => ({ kind: 'engine', engineId: 'codex' })),
      instructions: 'Inspect the selected comparison.', source: { kind: 'workingTree' }, comparisonId: 'a'.repeat(64),
    }, { surface: 'ui' });
    expect(result).toMatchObject(mode === 'native' ? { ok: true } : { ok: false, errorCode: 'content_unavailable' });
    if (mode === 'workflow') expect(preparedComparisonId).toBe('a'.repeat(64));
    const admitted = starts.mock.calls[0]?.[0];
    if (!admitted) throw new Error('Expected the durable Review admission');
    expect((await records.read(admitted.reviewId))?.rounds[0]).toMatchObject({ comparisonCapture: {
      target: { kind: 'machine', machineId: 'capture-machine' }, input: {
        cwd: '/original/worktree', sessionId: 'capture-session', source: { kind: 'workingTree' }, comparisonId: 'a'.repeat(64),
      },
    } });
  });

  it.each(['review.new_round', 'execution.run.action'] as const)('routes an explicit native New round through its retained Session action owner (%s)', async actionId => {
    const receipt = { runId: 'next-native-run', callId: 'next-call', sidechainId: 'next-sidechain',
      reviewRound: { reviewId: 'same-review', roundOrdinal: 2 }, comparisonId: 'new-comparison' };
    const executor = createActionExecutor({
      resolveSessionReference: async ({ sessionId }) => ({ kind: 'unique', address: { serverId: 'home', sessionId: sessionId! } }),
      executionRunAction: async (sessionId, request) => {
        expect(sessionId).toBe('actual-session');
        expect(request).toEqual({ runId: 'previous-native-run', actionId: 'review.new_round', input: { fresh: true } });
        return { ok: true, result: receipt };
      },
    });
    const input = actionId === 'review.new_round'
      ? { runId: 'previous-native-run', sessionId: 'actual-session', fresh: true }
      : { runId: 'previous-native-run', sessionId: 'actual-session', actionId: 'review.new_round', input: { fresh: true } };
    await expect(executor.execute(actionId, input,
      { surface: 'ui', serverId: 'home' })).resolves.toEqual({ ok: true, result: receipt });
  });

  it("sends the person's own choice about paid work with a new round, where the Review runs may not know it", async () => {
    const consents: unknown[] = [];
    const executor = createActionExecutor({
      resolveSessionReference: async ({ sessionId }) => ({ kind: 'unique', address: { serverId: 'home', sessionId: sessionId! } }),
      executionRunAction: async (_sessionId, request) => {
        consents.push(ReviewNativeNewRoundInputV1Schema.parse(request.input).costConsent);
        return { ok: true, result: { runId: 'next-run', callId: 'next-call', sidechainId: 'next-sidechain',
          reviewRound: { reviewId: 'same-review', roundOrdinal: 2 } } };
      },
    });
    const start = (paidAutomaticWorkV1: ActionExecutorContext['paidAutomaticWorkV1'], input: object = {},
      authority: ActionExecutorContext['authority'] = 'present_user') => executor.execute('review.new_round',
      { runId: 'previous-native-run', sessionId: 'actual-session', ...input }, { surface: 'cli', authority, serverId: 'home', paidAutomaticWorkV1 });
    const unlimited = { mode: 'unlimited' } as const;
    await expect(start(unlimited)).resolves.toMatchObject({ ok: true });
    await expect(start(unlimited, { costConsent: false })).resolves.toMatchObject({ ok: true });
    await expect(start({ mode: 'ask' })).resolves.toMatchObject({ ok: true });
    await expect(start(undefined)).resolves.toMatchObject({ ok: true });
    // Work nobody asked for in person keeps being decided where the Review runs.
    await expect(start(unlimited, {}, 'account_automation')).resolves.toMatchObject({ ok: true });
    expect(consents).toEqual([true, false, undefined, undefined, undefined]);
  });

  it('carries another Agent and model for a reviewer to the owner of its next round', async () => {
    const requests: unknown[] = [];
    const executor = createActionExecutor({
      resolveSessionReference: async ({ sessionId }) => ({ kind: 'unique', address: { serverId: 'home', sessionId: sessionId! } }),
      executionRunAction: async (_sessionId, request) => {
        requests.push(request);
        return { ok: true, result: { runId: 'next-run', callId: 'next-call', sidechainId: 'next-sidechain',
          reviewRound: { reviewId: 'same-review', roundOrdinal: 2 } } };
      },
    });
    const reviewer = { kind: 'engine', engineId: 'opencode', modelId: 'second-model' };
    const start = (input: object) => executor.execute('review.new_round',
      { runId: 'previous-native-run', sessionId: 'actual-session', ...input }, { surface: 'ui', serverId: 'home' });
    await expect(start({ reviewer })).resolves.toMatchObject({ ok: true });
    expect(requests).toEqual([expect.objectContaining({ input: expect.objectContaining({ reviewer }) })]);
    // Sharing a Session with a Team is its own decision, never a side effect of another round.
    await expect(start({ reviewer: { ...reviewer, teamCredentialSessionBindingConsent: true } })).resolves.toMatchObject({ ok: false });
    await expect(start({ reviewer: { kind: 'person', accountId: 'someone' } })).resolves.toMatchObject({ ok: false });
    expect(requests).toHaveLength(1);
  });

  it('retries only the selected reviewers in a new round; the other reviewer leaves are skipped', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const reviewInput = ReviewStartInputSchema.parse({ scope: 'repository', instructions: 'Find defects.',
      reviewers: [{ kind: 'engine', engineId: 'codex' }, { kind: 'engine', engineId: 'claude' }] });
    const { reviewRound: firstRound } = await records.start({ reviewId: 'retry-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1', 'step-1-reviewer-2'], startedAt: 1 });
    await records.settle({ ...firstRound, outcome: 'completed', finishedAt: 2,
      runs: [{ kind: 'workflow', runId: 'partial-run' }], reviewerOutcomes: [
      { key: 'step-1-reviewer-1', outcome: 'completed', reviewOutcome: 'complete', materialization: { kind: 'complete' } },
      { key: 'step-1-reviewer-2', outcome: 'failed', runId: 'stopped-reviewer-run' }] });
    const built = buildReviewStepsWorkflowV1(reviewInput, firstRound);
    const prepare = (reviewerIds: string[]) => prepareReviewRoundV1(ReviewPrepareRoundInputV1Schema.parse({ reviewRound: firstRound,
      reviewInput, previousRoundContext: { runId: 'partial-run', state: 'succeeded', outcomes: [], reviewerIds } }), {
      reviewRecords: records, startedAt: 3, captureComparison: async () => { throw new Error('Repository review'); } });
    await expect(prepare(['step-1-reviewer-9'])).rejects.toMatchObject({ rpcErrorCode: 'invalid_parameters' });
    const prepared = await prepare(['step-1-reviewer-2']);
    expect(prepared).toMatchObject({ retryFromRuns: { 'step-1-reviewer-2': 'stopped-reviewer-run' } });
    expect((await records.read('retry-review'))?.rounds.map(round => [round.ordinal, round.state, round.reviewerIds])).toEqual([
      [1, 'partial', ['step-1-reviewer-1', 'step-1-reviewer-2']], [2, 'running', ['step-1-reviewer-2']]]);
    const stage = built.definition.blocks.find(block => block.kind === 'parallel');
    if (stage?.kind !== 'parallel') throw new Error('Expected the reviewer stage');
    const retriedLeaf = stage.branches[1]?.blocks[0];
    if (retriedLeaf?.kind !== 'action') throw new Error('Expected the selected reviewer Action');
    await expect(resolveWorkflowActionFieldBinding(retriedLeaf.input.reviewRetryFromRunId, {
      inputs: built.inputs, resolveResult: async () => StrictJsonValueSchema.parse(prepared),
      resolveWorkspace: async () => { throw new Error('No workspace reference'); },
    })).resolves.toBe('stopped-reviewer-run');
    const runs = await Promise.all(stage.branches.map(async branch => {
      const leaf = branch.blocks[0];
      if (!leaf || !('onlyWhen' in leaf) || !leaf.onlyWhen) return [branch.id, 'always'];
      return [branch.id, await evaluateWorkflowCondition(leaf.onlyWhen, { inputs: built.inputs,
        resolveResult: async () => StrictJsonValueSchema.parse(prepared),
        resolveWorkspace: async () => { throw new Error('No workspace reference'); } })];
    }));
    expect(runs).toEqual([['branch-step-1-reviewer-1', false], ['branch-step-1-reviewer-2', true]]);
  });

  it('names a reviewer by its Role in a new round, also when the round before had no name for it', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const { reviewRound } = await records.start({ reviewId: 'role-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1'], reviewerEngineIds: { 'step-1-reviewer-1': 'claude' }, startedAt: 1 });
    await records.settle({ ...reviewRound, outcome: 'completed', finishedAt: 2, runs: [],
      reviewerOutcomes: [{ key: 'step-1-reviewer-1', outcome: 'completed', reviewOutcome: 'complete', materialization: { kind: 'complete' } }] });
    const executor = createActionExecutor({ reviewRecords: () => records,
      roleActionExecute: async () => ({ roleId: 'inspector', role: { ...BUILT_IN_ROLES_V1.builder, name: 'Release inspector' },
        shared: false, viewOnly: false, migratedFromV0_2: false }) });
    await expect(executor.execute('review.prepare_round', { reviewRound, previousRoundContext: { runId: 'previous-workflow', state: 'succeeded', outcomes: [] },
      reviewInput: { reviewers: [{ kind: 'engine', engineId: 'opencode', roleId: 'inspector' }], instructions: 'Find bugs.', scope: 'repository' } },
    { surface: 'ui' })).resolves.toMatchObject({ ok: true });
    expect((await records.read(reviewRound.reviewId))?.rounds[1]?.reviewerDisplayNames).toEqual({ 'step-1-reviewer-1': 'Release inspector' });
  });

  it('consumes initial admission and captures current evidence for later rounds of the same Review', async () => {
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    let writes = 0;
    const records = createReviewRecordPortV1({
      read: async () => row,
      create: async input => {
        writes++;
        row = { ...input, revision: { headerVersion: writes, bodyVersion: writes } };
        return row;
      },
      update: async input => {
        writes++;
        row = { ...input, revision: { headerVersion: writes, bodyVersion: writes } };
        return { ok: true, revision: row.revision };
      },
    });
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'one-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1'], startedAt: 1 });
    const reviewInput = { reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Find bugs.', scope: 'repository' };
    const executor = createActionExecutor({ reviewRecords: () => records });
    const initial = await executor.execute('review.prepare_round', { reviewRound, reviewInput, previousRoundContext: null }, { surface: 'ui' });
    expect(initial).toMatchObject({ ok: true, result: { reviewRound } });
    expect(writes).toBe(1);
    await records.settle({ ...reviewRound, outcome: 'completed', finishedAt: 2, runs: [],
      reviewerOutcomes: [{ key: 'step-1-reviewer-1', outcome: 'completed', reviewOutcome: 'complete', materialization: { kind: 'complete' } }] });
    const replay = await executor.execute('review.prepare_round', { reviewRound, reviewInput,
      previousRoundContext: { runId: 'previous-workflow', state: 'succeeded', outcomes: [] } }, { surface: 'ui' });
    expect(replay).toMatchObject({ ok: true, result: { reviewRound: { reviewId: reviewRound.reviewId, roundOrdinal: 2 } } });
    expect((await records.read(reviewRound.reviewId))?.rounds).toMatchObject([
      { ordinal: 1, state: 'completed' }, { ordinal: 2, state: 'running', reviewerIds: ['step-1-reviewer-1'] },
    ]);
    expect(writes).toBe(3);
    const pinnedComparisonId = 'a'.repeat(64);
    const currentComparisonId = 'b'.repeat(64);
    const current = await prepareReviewRoundV1(ReviewPrepareRoundInputV1Schema.parse({ reviewRound,
      reviewInput: { ...reviewInput, scope: 'changes', comparisonId: pinnedComparisonId },
      comparisonCapture: { cwd: '/workspace', source: { kind: 'workingTree' }, comparisonId: pinnedComparisonId },
      previousRoundContext: { runId: 'second-workflow' },
    }), { reviewRecords: records, startedAt: 3, comparisonTarget: { kind: 'machine', machineId: 'original-machine' },
      // The host SCM boundary reads a pinned capture, or captures the current tree without a pin.
      captureComparison: async capture => ({ id: capture.comparisonId ?? currentComparisonId, source: capture.source,
        repository: { rootPath: '/workspace' }, endpoints: {}, inventory: { state: 'complete', files: [], reasons: [] } }),
    });
    expect(current).toMatchObject({ reviewRound: { reviewId: reviewRound.reviewId, roundOrdinal: 3 }, comparisonId: currentComparisonId });
    expect((await records.read(reviewRound.reviewId))?.title).toBe('Review');
    expect((await records.read(reviewRound.reviewId))?.rounds[2]).toMatchObject({ comparisonCapture: {
      target: { kind: 'machine', machineId: 'original-machine' },
      input: { cwd: '/workspace', source: { kind: 'workingTree' }, comparisonId: currentComparisonId },
    } });
  });

  it('gives a later round the findings of its Review, and starts it without them when they can’t be read', async () => {
    const records = createInMemoryReviewRecordPortV1();
    const { reviewRound } = await records.start({ reviewId: 'review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'workflow', reviewerIds: ['step-1-reviewer-1'], startedAt: 1, initialState: 'completed' });
    const ignored = ReviewCommentV1Schema.parse({ v: 1, id: 'ignored', threadId: 'ignored', accountId: 'account', reviewId: 'review',
      finding: { id: 'finding', title: 'The retry is skipped', summary: 'Keep the retry.', severity: 'high', category: 'correctness', filePath: 'retry.ts', startLine: 4 },
      findingIdentity: 'a'.repeat(64), body: 'Keep the retry.', bodyVersion: 1, edits: [], flags: {}, dispositions: {}, transitions: [],
      anchor: { kind: 'file', filePath: 'retry.ts' }, snapshot: { kind: 'none', capturedAt: 1 }, author: { kind: 'user', userId: 'person' },
      state: 'dismissed', reviewTriageStatus: 'reject', serverRevision: 2, createdAt: 1, updatedAt: 1 });
    const { finding: _finding, findingIdentity: _identity, ...plain } = ignored;
    const answer = { ...plain, id: 'answer', parentCommentId: 'ignored', state: 'open' as const };
    const prepare = (reviewCommentAction: ActionExecutorDeps['reviewCommentAction']) =>
      createActionExecutor({ reviewRecords: () => records, reviewCommentAction }).execute('review.prepare_round', { reviewRound,
        reviewInput: { reviewers: [{ kind: 'engine', engineId: 'codex' }], instructions: 'Find bugs.', scope: 'repository' },
        previousRoundContext: { runId: 'previous-workflow' } }, { surface: 'ui' });
    // The Home leaves decided findings out unless they are asked for.
    const listed = await prepare(async ({ input }) => {
      const request = ReviewCommentActionInputSchemasV1['reviews.comments.list'].parse(input);
      return { items: [ignored, answer].filter(comment => matchesReviewCommentListFilters(comment, request)), cursor: null };
    });
    expect(listed).toMatchObject({ ok: true, result: { reviewRound: { roundOrdinal: 2 },
      earlierFindings: [{ id: 'ignored', title: 'The retry is skipped', filePath: 'retry.ts', startLine: 4 }] } });
    const unread = await prepare(async () => { throw new Error('offline'); });
    expect(unread).toMatchObject({ ok: true, result: { reviewRound: { roundOrdinal: 3 } } });
    expect(unread).not.toHaveProperty('result.earlierFindings');
  });
});
