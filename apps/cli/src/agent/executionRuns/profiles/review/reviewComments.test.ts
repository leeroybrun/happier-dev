import { DEFAULT_AGENT_ID } from '@happier-dev/protocol/agents/defaultAgent';
import { admitAccountWritePolicy } from '@happier-dev/protocol/crypto/accountScopedCipher';
import { readCapturedField } from '@/testkit/http/capturedRequest';
import { runWithScmAccountScope } from '@/scm/accountScope';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import axios from 'axios';
import tweetnacl from 'tweetnacl';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  REVIEW_COMMENT_PRINCIPAL_HEADER_V1,
  readBackendTargetRefV2,
  buildBackendTargetKeyV2,
  ReviewCommentCreateRequestV1Schema,
  ReviewCommentPrincipalHeaderV1Schema,
  ReviewCommentTransitionRequestV1Schema,
  ReviewCommentActionInputSchemasV1,
  ReviewCommentV1Schema,
  ReviewCommentPrepareMutationRequestV1Schema,
  ReviewCommentCommitMutationRequestV1Schema,
  deriveReviewCommentStructuralMutationV1,
  splitReviewCommentV1,
  sealReviewCommentSensitiveEnvelopeV1,
  type ReviewCommentCreateRequestV1,
  type ReviewCommentPreparedRecordV1,
  createReviewCommentPrincipalSigningInputV1,
  createActionExecutor,
  ScmComparisonSchema,
  ScmDiffSummaryGenerateOutputSchema,
  type ActionExecutorDeps,
  type ReviewCommentV1,
} from '@happier-dev/protocol';
import { type ReviewCommentActionExecutor, createCliReviewCommentActionExecutorFromCredentials } from '@/agent/reviews/comments/executor';
import { createExecutionRunRpcApprovalDeps } from '@/rpc/handlers/executionRuns/createExecutionRunRpcApprovalDeps';
import { updateMachineRegistration } from '@/daemon/machineIdentity/machineRegistrationStore';
import { gcExecutionRunMarkers, readRetainedExecutionRunRecord } from '@/daemon/executionRunRegistry';
import { writeExecutionRunActivityMarker } from '@/agent/runtime/bridges/executionRun/activityMarkers';
import { configuration } from '@/configuration';
import { pluginReloadController } from '@/plugins/runtime/reload/singleton';
import { createAdmittedPluginRuntimeFixture } from '@/plugins/testkit/admittedRuntime';
import { stopExecutionRun } from '@/agent/runtime/bridges/executionRun/executionRunStop';
import { finishExecutionRun } from '@/agent/runtime/bridges/executionRun/finishExecutionRun';
import { readExecutionRunErrorMessage } from '@/agent/runtime/bridges/executionRun/errors';
import { publishExecutionRunTurn } from '@/agent/runtime/bridges/executionRun/publishExecutionRunTurn';
import type { ExecutionRunBackendController } from '@/agent/executionRuns/controllers/types';
import { projectExecutionRunPublicState, projectExecutionRunSessionUpdateState } from '@/agent/runtime/bridges/executionRun/publicState';
import { applyExecutionRunAction } from '@/agent/runtime/bridges/executionRun/executionRunApplyAction';
import { ExecutionRunHostBridge } from '@/agent/runtime/bridges/executionRun/ExecutionRunHostBridge';
import type { ExecutionRunManagerStartParams, ExecutionRunState } from '@/agent/runtime/bridges/executionRun/executionRunTypes';
import { bindRequesterReviewRunPorts, createReviewRunCommentService, projectReviewRunTriage } from './reviewComments';
import { createActionToolExecutorBridge } from '@/agent/tools/happierTools/createActionToolExecutorBridge';
import { createCliActionDeps } from '@/session/actions/createCliActionDeps';
import { scmDiffSummaryResultStore } from '@/agent/executionRuns/tasks/scmDiffSummary/results/resultStore';
import { createExecutionRunRpcActionDeps } from '@/rpc/handlers/executionRuns/dispatchExecutionRunRpcAction';
import { registerTranscriptSecret, TRANSCRIPT_SECRET_REDACTED } from '@/api/session/client/transport/transcriptSecretRedaction';
import { captureScmComparison, readCapturedScmComparison, readCapturedScmComparisonPage } from '@/scm/comparisons/captureScmComparison';
import { createLocalScmRepositoryFixture, runScmExecutable } from '@/testkit/scm/scmBackendContractFixtures';
import { createReviewRecordPortV1, type ReviewArtifactTransportV1 } from '@happier-dev/protocol/reviews/reviewArtifactV1';
import { buildReviewFindingsV2Payload } from '@/agent/reviews/normalize/buildReviewFindingsV2Payload';
import { ReviewProfile } from './ReviewProfile';
import { buildExecutionRunProfileCatalog } from '../intentRegistry';
import { prepareReviewRoundV1 } from '@happier-dev/protocol/reviews/prepareReviewRoundV1';
import { ReviewStartInputSchema, reviewReviewerIdsForStartV1 } from '@happier-dev/protocol/reviews/reviewStart';
import type { ReadPullRequestComparisonPage } from '@/scm/comparisons/readPullRequestComparisonPage';
import { createActionExecuteFailureError } from '@happier-dev/protocol/actions/actionExecutionResult';
import { createInMemoryReviewRecordPortV1 } from '../../../../../../../packages/protocol/src/reviews/reviewArtifactV1.testkit';
import { runWithRealGitScmRuntime } from '../../../../../../../packages/plugins/scm-git/src/testkit/scmRuntime.test-support';
import { createPlainAccountArtifactHttpBoundary } from '@/api/artifacts/accountArtifactStore.testkit';
import { createAccountArtifactStore, createAcknowledgedAccountArtifactTransport } from '@/api/artifacts/accountArtifactStore';

// Only HTTP and environment configuration are substituted. Snapshot, protocol,
// signing, event envelopes, triage mapping, and terminalization remain real.
vi.mock('axios', async importOriginal => {
  const actual = await importOriginal<typeof import('axios')>();
  return { ...actual, default: { ...actual.default, post: vi.fn(), get: vi.fn(), patch: vi.fn() } };
});
// Count content acquisition at the filesystem boundary; snapshot policy stays real.
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});
const environment = vi.hoisted(() => ({ homeDir: '' }));
vi.mock('@/configuration', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/configuration')>();
  return { ...actual, configuration: { ...actual.configuration,
    get happyHomeDir() { return environment.homeDir; },
    get serversDir() { return join(environment.homeDir, 'servers'); },
    get settingsFile() { return join(environment.homeDir, 'settings.json'); },
    get installationIdentityFile() { return join(environment.homeDir, 'installation-identity.json'); },
  } };
});

let root = '';
const terminalWrites = new Map<string, Promise<void>>();
const repositories: string[] = [];
const signingKeys = tweetnacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(7));
const workspace = { machineId: 'machine-1', path: '/repo' };
const findings = [
  { id: 'file-finding', title: 'Validate input', severity: 'high' as const, category: 'correctness' as const, filePath: 'a.ts', startLine: 1, summary: 'Reject invalid input.' },
  { id: 'global-finding', title: 'Missing rollback', severity: 'medium' as const, category: 'testing' as const, summary: 'Exercise rollback.' },
];

function run(): ExecutionRunState {
  return {
    runId: 'review-run', callId: 'review-call', sidechainId: 'review-sidechain', sessionId: 'session-1', depth: 0,
    intent: 'review', backendId: 'claude', backendTarget: { kind: 'builtInAgent', agentId: 'claude' },
    instructions: 'Review.', permissionMode: 'read_only', retentionPolicy: 'ephemeral', runClass: 'bounded',
    ioMode: 'request_response', status: 'running', startedAtMs: 1,
    intentInput: { reviewedFingerprint: 'launch-fingerprint', reviewReviewerId: 'claude' }, display: { groupId: 'panel-1' },
  };
}

function commentForCreate(body: unknown, state: ReviewCommentV1['state'] = 'proposed'): ReviewCommentV1 {
  const input = ReviewCommentCreateRequestV1Schema.parse(body);
  const { eventEnvelope, authorIntent, clientMutationId, appearance, ...fields } = input;
  return ReviewCommentV1Schema.parse({
    ...fields,
    v: 1, id: `comment-${input.findingId}`, threadId: `comment-${input.findingId}`, accountId: 'account-1',
    bodyVersion: 1, author: { kind: 'agent', agentId: 'claude', sessionId: 'session-1' },
    state, flags: {}, dispositions: {}, edits: [], transitions: [], createdAt: 1, updatedAt: 1, serverRevision: 3,
  });
}

/** Individual HTTP fixtures retain their existing wire boundary; batch acceptance uses the real executor below. */
function individualHttpFixture(execute: ReviewCommentActionExecutor): ReviewCommentActionExecutor {
  execute.createBatch = async items => {
    const results = [];
    for (const { input, principal } of items) {
      try {
        const output = await execute('reviews.comments.create', input, { principal });
        const parsed = output as { comment: ReviewCommentV1; replayed: boolean };
        results.push({ ok: true as const, ...parsed });
      } catch (error) {
        results.push({ ok: false as const, errorCode: error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code : 'review_comment_request_failed' });
      }
    }
    return results;
  };
  return execute;
}

function transport(batch = false, mode: 'plain' | 'e2ee' = 'plain') {
  const material = mode === 'plain' ? null : { type: 'legacy' as const, secret: new Uint8Array(32).fill(5) };
  const execute = createCliReviewCommentActionExecutorFromCredentials({
    credentials: { token: 'token-1', encryption: material },
    resolveAccountId: () => 'account-1',
    // Account mode and installation signing key are genuine server/OS boundaries.
    resolveAccountStorage: async () => ({ mode, material, admittedWritePolicy: admitAccountWritePolicy({ mode, accountScopedWriteV2At: null }) }),
    resolvePrincipalSigningContext: async () => ({
      machineId: workspace.machineId, installationId: 'installation-1',
      privateKeyBase64Url: Buffer.from(signingKeys.secretKey).toString('base64url'),
    }),
  });
  return batch ? execute : individualHttpFixture(execute);
}

async function prepareReviewArtifact(reviewId = 'review-1') {
  const boundary = createPlainAccountArtifactHttpBoundary();
  const artifacts = createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' });
  const records = createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(artifacts));
  await records.start({ reviewId, title: 'Review', subjectKind: 'comparison', sourceKind: 'direct',
    reviewerIds: ['claude', 'reviewer-model-selection-2'], startedAt: 1 });
  vi.mocked(axios.post).mockClear();
}

function plainStoredComment(comment: ReviewCommentV1) {
  const split = splitReviewCommentV1(comment);
  return { v: 1, structural: split.structural, sensitiveEnvelope: sealReviewCommentSensitiveEnvelopeV1({ ...split, mode: 'plain' }) };
}

function service() {
  return createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), resolveTriageActor: () => ({ kind: 'agent', agentId: 'claude', sessionId: 'session-1' }) });
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.mocked(readFile).mockImplementation((await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')).readFile);
  root = await realpath(await mkdtemp(join(tmpdir(), 'happier-review-comments-')));
  environment.homeDir = root;
  await writeFile(join(root, 'a.ts'), 'input();\n', 'utf8');
});
afterEach(async () => {
  await Promise.all(terminalWrites.values());
  await rm(root, { recursive: true, force: true });
  await Promise.all(repositories.splice(0).map(path => rm(path, { recursive: true, force: true })));
});

describe('canonical review Run comments', () => {
  it('publishes the saved location without attaching current workspace contents', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200,
      data: { comment: commentForCreate(body), replayed: false } }));
    const savedRun = { ...run(), intentInput: { reviewReviewerId: 'claude', savedReviewDocument: '{"findings":[]}' } };

    await expect(service().materialize({ run: savedRun, reviewedFingerprint: null, findings: [findings[0]] }))
      .resolves.toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding'] });
    expect(vi.mocked(axios.post).mock.calls.at(-1)?.[1]).toMatchObject({
      anchor: { kind: 'finding', findingId: 'file-finding' },
      snapshot: { kind: 'none' },
      finding: { filePath: 'a.ts', startLine: 1 },
    });
  });

  it('reads each working-tree file once per materialization while preserving distinct finding windows', async () => {
    await writeFile(join(root, 'a.ts'), 'first\nsecond\n');
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200,
      data: { comment: commentForCreate(body), replayed: false } }));
    vi.mocked(readFile).mockClear();
    const result = await service().materialize({ run: run(), reviewedFingerprint: null,
      findings: [findings[0], { ...findings[0], id: 'second', startLine: 2 }] });
    expect(result).toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding', 'comment-second'] });
    expect(vi.mocked(readFile).mock.calls.filter(([path]) => String(path) === join(root, 'a.ts'))).toHaveLength(1);
    expect(vi.mocked(axios.post).mock.calls.map(([, body]) => (body as { snapshot: unknown }).snapshot))
      .toMatchObject([{ selectedLines: ['first'] }, { selectedLines: ['second'] }]);
    await writeFile(join(root, 'a.ts'), 'next operation\n');
    await service().materialize({ run: run(), reviewedFingerprint: null, findings: [findings[0]] });
    expect(vi.mocked(readFile).mock.calls.filter(([path]) => String(path) === join(root, 'a.ts'))).toHaveLength(2);
    expect(vi.mocked(axios.post).mock.calls.at(-1)?.[1]).toMatchObject({ snapshot: { selectedLines: ['next operation'] } });
  });

  it('starts independent snapshot reads together and keeps findings ordered when one read fails', async () => {
    await writeFile(join(root, 'b.ts'), 'second file\n');
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const acquired = new Set<string>();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(readFile).mockImplementation(async (...args: Parameters<typeof actual.readFile>) => {
      const path = String(args[0]);
      if (path === join(root, 'a.ts') || path === join(root, 'b.ts')) {
        acquired.add(path);
        await held;
        if (path === join(root, 'a.ts')) throw Object.assign(new Error('File disappeared'), { code: 'ENOENT' });
      }
      return actual.readFile(...args);
    });
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200,
      data: { comment: commentForCreate(body), replayed: false } }));
    const materialization = service().materialize({ run: run(), reviewedFingerprint: null,
      findings: [findings[0], { ...findings[0], id: 'second', filePath: 'b.ts' }] });
    try {
      await vi.waitFor(() => expect(acquired.size).toBe(2));
    } finally {
      release();
    }
    expect(await materialization).toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding', 'comment-second'] });
    expect(vi.mocked(axios.post).mock.calls.map(([, body]) => body)).toMatchObject([
      { anchor: { kind: 'finding', findingId: 'file-finding' }, snapshot: { kind: 'none' } },
      { anchor: { kind: 'line', filePath: 'b.ts' }, snapshot: { kind: 'text', selectedLines: ['second file'] } },
    ]);
    vi.mocked(readFile).mockImplementation(actual.readFile);
  });

  it('triages uniform findings with one targeted read and one bulk mutation, retaining per-comment CAS', async () => {
    const comments = [0, 1, 2].map(index => ({ ...commentForCreate({ workspace, sessionId: 'session-1',
      runId: 'review-run', findingId: `finding-${index}`, anchor: { kind: 'finding', runId: 'review-run', findingId: `finding-${index}` },
      snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: `fixture-${index}` }), serverRevision: index + 3 }));
    vi.mocked(axios.get).mockImplementation(async (_url, config) => {
      expect(config?.params).toMatchObject({ commentIds: JSON.stringify(comments.map(comment => comment.id)), includeHistory: true });
      return { status: 200, data: { items: comments.map(plainStoredComment), cursor: null } };
    });
    vi.mocked(axios.post).mockImplementation(async (url, body) => {
      expect(String(url)).toContain('/bulkTransition');
      expect(body).toMatchObject({ commentIds: comments.map(comment => comment.id), expectedState: 'proposed',
        toState: 'open', reviewTriageStatus: 'accept', expectedServerRevisions: Object.fromEntries(comments.map(comment => [comment.id, comment.serverRevision])) });
      return { status: 200, data: { bulkActionId: 'bulk-1', updated: comments.map(comment => ({ ...comment, state: 'open',
        reviewTriageStatus: 'accept', serverRevision: comment.serverRevision + 1 })), failed: [] } };
    });
    const result = await service().triage('review-run', { findings: comments.map((comment, index) => ({
      id: `finding-${index}`, commentId: comment.id, status: 'accept' })) });
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true, result: { commentIds: comments.map(comment => comment.id),
      triage: { findings: comments.map((_, index) => ({ id: `finding-${index}`, status: 'accept' })) } } });
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it.each(['updated', 'refused'] as const)('starts missing triage comment reads together and preserves their first result: %s', async outcome => {
    const comments = [0, 1].map(index => commentForCreate({ workspace, sessionId: 'session-1', runId: 'review-run',
      findingId: `finding-${index}`, anchor: { kind: 'finding', runId: 'review-run', findingId: `finding-${index}` },
      snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: `fixture-${index}` }));
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const started: string[] = [];
    vi.mocked(axios.get).mockImplementation(async url => {
      if (String(url).endsWith('/v1/reviews/comments')) return { status: 200, data: { items: [], cursor: null } };
      const id = String(url).split('/').at(-1)!;
      started.push(id);
      if (id === comments[0]!.id) await pending;
      if (outcome === 'refused') return { status: id === comments[0]!.id ? 403 : 404, data: { ok: false,
        errorCode: id === comments[0]!.id ? 'review_comment_permission_denied' : 'review_comment_not_found', error: id } };
      return { status: 200, data: { comment: plainStoredComment(comments.find(comment => comment.id === id)!) } };
    });
    vi.mocked(axios.post).mockResolvedValue({ status: 200, data: { bulkActionId: 'bulk-fallback', failed: [],
      updated: comments.toReversed().map(comment => ({ ...comment, state: 'open', reviewTriageStatus: 'accept', serverRevision: 4 })) } });
    const running = service().triage('review-run', { findings: comments.map((comment, index) => ({
      id: `finding-${index}`, commentId: comment.id, status: 'accept' })) });
    try { await vi.waitFor(() => expect(started).toEqual(comments.map(comment => comment.id))); }
    finally { release(); }
    expect(await running).toMatchObject(outcome === 'refused'
      ? { ok: false, errorCode: 'review_comment_permission_denied', error: comments[0]!.id }
      : { ok: true, result: { commentIds: comments.map(comment => comment.id), triage: { findings: [
        { id: 'finding-0', status: 'accept' }, { id: 'finding-1', status: 'accept' },
      ] } } });
    expect(axios.post).toHaveBeenCalledTimes(outcome === 'refused' ? 0 : 1);
  });

  it.each(['updated', 'conflict', 'permission-denied'] as const)('triages mixed decisions in parallel bulk groups with ordered CAS outcomes: %s', async outcome => {
    const comments = Array.from({ length: 6 }, (_, index) => ({ ...commentForCreate({ workspace, sessionId: 'session-1',
      runId: 'review-run', findingId: `finding-${index}`, anchor: { kind: 'finding', runId: 'review-run', findingId: `finding-${index}` },
      snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: `fixture-${index}` }), serverRevision: index + 3 }));
    const decisions = ['accept', 'reject', 'defer'] as const;
    vi.mocked(axios.get).mockResolvedValue({ status: 200, data: { items: comments.map(plainStoredComment), cursor: null } });
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const started: string[] = [];
    const refusal = { ok: false as const, errorCode: 'review_comment_permission_denied', error: 'Triage custody refused',
      requestId: 'triage-custody', failureCause: { phase: 'dispatch', errorClass: 'HttpStatusError',
        errorCode: 'review_comment_permission_denied', httpStatus: 403 } };
    vi.mocked(axios.post).mockImplementation(async (url, body) => {
      expect(String(url)).toContain('/bulkTransition');
      const request = ReviewCommentActionInputSchemasV1['reviews.comments.bulkTransition'].parse(body);
      started.push(request.reviewTriageStatus!);
      const group = comments.filter((_, index) => decisions[index % decisions.length] === request.reviewTriageStatus);
      expect(request.commentIds).toEqual(group.map(comment => comment.id));
      expect(request.expectedServerRevisions).toEqual(Object.fromEntries(group.map(comment => [comment.id, comment.serverRevision])));
      if (request.reviewTriageStatus === 'accept') await pending;
      if (outcome === 'permission-denied' && request.reviewTriageStatus === 'accept') return { status: 403, data: refusal };
      const failed = outcome === 'conflict' && request.reviewTriageStatus === 'accept'
        ? [{ commentId: group[0]!.id, errorCode: 'review_comment_conflict', error: 'First decision conflicted' }]
        : outcome === 'conflict' && request.reviewTriageStatus === 'reject'
          ? [{ commentId: group[0]!.id, errorCode: 'review_comment_permission_denied', error: 'Later decision refused' }] : [];
      return { status: 200, data: { bulkActionId: `bulk-${request.reviewTriageStatus}`, failed,
        updated: group.toReversed().filter(comment => !failed.some(failure => failure.commentId === comment.id)).map(comment => ({ ...comment,
          state: request.toState, reviewTriageStatus: request.reviewTriageStatus, serverRevision: comment.serverRevision + 1 })) } };
    });
    const running = service().triage('review-run', { findings: comments.map((comment, index) => ({
      id: `finding-${index}`, commentId: comment.id, status: decisions[index % decisions.length] })) });
    try { await vi.waitFor(() => expect(started).toEqual(['accept', 'reject', 'defer'])); }
    finally { release(); }
    expect(await running).toMatchObject(outcome === 'permission-denied' ? refusal : outcome === 'conflict'
      ? { ok: false, errorCode: 'review_comment_conflict', error: 'First decision conflicted' }
      : { ok: true, result: { commentIds: comments.map(comment => comment.id), triage: { findings: comments.map((_, index) => ({
        id: `finding-${index}`, status: decisions[index % decisions.length] })) } } });
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledTimes(3);
  });

  it('opens targeted ID-only pages through each Review resource once and still refuses foreign Account content', async () => runWithScmAccountScope('review-list-context', async () => {
    await prepareReviewArtifact();
    const artifactGet = vi.mocked(axios.get).getMockImplementation()!;
    const comments = [0, 1].map(index => ({ ...commentForCreate({ workspace, sessionId: 'session-1',
      runId: 'review-run', findingId: `bound-${index}`, anchor: { kind: 'finding', runId: 'review-run', findingId: `bound-${index}` },
      snapshot: { kind: 'none', capturedAt: 1 }, body: 'Bound finding', clientMutationId: `bound-${index}` }), reviewId: 'review-1' }));
    vi.mocked(axios.get).mockClear().mockImplementation(async (url, config) => {
      if (!String(url).endsWith('/v1/reviews/comments')) return artifactGet(url, config);
      const second = Boolean(readCapturedField(config?.params, 'cursor'));
      return { status: 200, data: { items: [plainStoredComment(comments[second ? 1 : 0]!)], cursor: second ? null : 'next' } };
    });
    const execute = transport();
    expect(await execute('reviews.comments.list', { commentIds: comments.map(comment => comment.id), includeHistory: true, allPages: true }))
      .toMatchObject({ items: comments, cursor: null });
    expect(vi.mocked(axios.get).mock.calls.filter(([url]) => String(url).includes('/v1/artifacts/review-1'))).toHaveLength(1);
    const foreign = { ...comments[0]!, reviewId: undefined, accountId: 'other-account' };
    vi.mocked(axios.get).mockResolvedValueOnce({ status: 200, data: { items: [plainStoredComment(foreign)], cursor: null } });
    await expect(execute('reviews.comments.list', { commentIds: [foreign.id], includeHistory: true }))
      .rejects.toMatchObject({ code: 'review_comment_content_binding_mismatch' });
  }));

  it('keeps distinct triage notes per comment and advances CAS when several findings share one comment', async () => {
    const initial = [0, 1].map(index => commentForCreate({ workspace, sessionId: 'session-1', runId: 'review-run',
      findingId: `finding-${index}`, anchor: { kind: 'finding', runId: 'review-run', findingId: `finding-${index}` },
      snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: `fixture-${index}` }));
    const current = new Map(initial.map(comment => [comment.id, comment]));
    vi.mocked(axios.get).mockImplementation(async url => ({ status: 200, data: String(url).endsWith('/v1/reviews/comments')
      ? { items: initial.map(plainStoredComment), cursor: null } : { comment: plainStoredComment(current.get(String(url).split('/').at(-1)!)!) } }));
    const notes: string[] = [];
    vi.mocked(axios.post).mockImplementation(async (url, body) => {
      const id = String(url).split('/').at(-2)!;
      const request = ReviewCommentTransitionRequestV1Schema.parse({ ...(body as object), commentId: id });
      const previous = current.get(id)!;
      expect(request).toMatchObject({ expectedState: previous.state, expectedServerRevision: previous.serverRevision });
      notes.push(request.reason!);
      const comment = { ...previous, state: request.toState, reviewTriageStatus: request.reviewTriageStatus,
        serverRevision: previous.serverRevision + 1 };
      current.set(id, comment);
      return { status: 200, data: { comment } };
    });
    expect(await service().triage('review-run', { findings: [
      { id: 'finding-0', commentId: initial[0]!.id, status: 'accept', comment: 'First note' },
      { id: 'finding-1', commentId: initial[1]!.id, status: 'accept', comment: 'Second note' },
      { id: 'same-comment', commentId: initial[0]!.id, status: 'reject', comment: 'Reconsidered' },
    ] })).toMatchObject({ ok: true, result: { triage: { findings: [
      { id: 'finding-0', status: 'accept' }, { id: 'finding-1', status: 'accept' }, { id: 'same-comment', status: 'reject' },
    ] } } });
    expect(notes).toEqual(['First note', 'Second note', 'Reconsidered']);
    expect(vi.mocked(axios.get).mock.calls.filter(([url]) => String(url).includes('/v1/reviews/comments'))).toHaveLength(1);
  });

  it('reads one immutable blob for several captured finding windows without falling back to changed working-tree bytes', async () => runWithScmAccountScope('snapshot-batch', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-snapshot-batch-' });
    repositories.push(fixture.rootPath);
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'captured first\ncaptured second\n');
    const { comparison } = await captureScmComparison({ cwd: fixture.rootPath, source: { kind: 'workingTree', area: 'both' } });
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'changed after capture\n');
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200,
      data: { comment: commentForCreate(body), replayed: false } }));
    vi.mocked(readFile).mockClear();
    const result = await service().materialize({ run: { ...run(), launch: { cwd: fixture.rootPath } }, comparison,
      reviewedFingerprint: null, findings: [1, 2].map(line => ({ ...findings[0], id: `captured-${line}`,
        filePath: fixture.trackedPath, startLine: line })) });
    expect(result).toMatchObject({ status: 'materialized', commentIds: ['comment-captured-1', 'comment-captured-2'] });
    expect(vi.mocked(readFile).mock.calls.filter(([path]) => String(path).includes('happier-review-blob-'))).toHaveLength(0);
    expect(vi.mocked(axios.post).mock.calls.map(([, body]) => (body as { snapshot: unknown }).snapshot))
      .toMatchObject([{ source: 'diffSide', selectedLines: ['captured first'] }, { source: 'diffSide', selectedLines: ['captured second'] }]);
  }));

  it('keeps a finding found again in other words when its reply or its reopening is refused, and says which words were lost', async () => {
    const saved = (id: string): ReviewCommentV1 => ({ ...commentForCreate({ workspace, runId: 'older-run', findingId: id, findingIdentity: id.repeat(64),
      finding: { id, title: `Earlier ${id}`, summary: 'As first written.', severity: 'high', category: 'correctness', filePath: 'a.ts', startLine: 1 },
      anchor: { kind: 'finding', runId: 'older-run', findingId: id }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'As first written.',
      clientMutationId: id }, 'resolved'), reviewId: 'review-1', transitions: [{ transitionId: `fixed-${id}`, fromState: 'open', toState: 'resolved',
        transitionedAt: 1, transitionedBy: { kind: 'agent', agentId: 'claude', sessionId: 'fixer' } }] });
    const earlier = [saved('a'), saved('b')];
    const refuse = (errorCode: string) => { throw createActionExecuteFailureError({ ok: false, errorCode, error: 'Refused' }); };
    // The Review Comment transport is the boundary: it answers what the server would.
    const execute: ReviewCommentActionExecutor = Object.assign(async (actionId: string, input: unknown) => {
      const { parentCommentId } = input as { parentCommentId?: string };
      if (actionId === 'reviews.comments.list') return { items: earlier, cursor: null };
      if (actionId !== 'reviews.comments.reply') return refuse('review_comment_conflict');
      if (parentCommentId === earlier[0]!.id) return refuse('review_comment_permission_denied');
      return { parent: earlier[1]!, comment: { ...earlier[1]!, id: 'reply', parentCommentId } };
    }, { createBatch: async (items: readonly { input: unknown }[]) => items.map(({ input }) => ({ ok: true as const, replayed: false,
      comment: earlier.find(comment => comment.findingIdentity === (input as { findingIdentity: string }).findingIdentity)! })) });
    const result = await createReviewRunCommentService({ cwd: root, scope: { workspace }, execute }).materialize({
      run: { ...run(), intentInput: { reviewReviewerId: 'claude' } }, reviewedFingerprint: null, review: { reviewId: 'review-1', roundOrdinal: 2 },
      findings: earlier.map(({ id }, index) => ({ ...findings[0]!, id: `again-${index}`, title: `Reworded ${index}`, earlierFindingId: id })) });
    expect(result.comments.map(({ comment }) => comment.id)).toEqual(earlier.map(({ id }) => id));
    expect(result).toMatchObject({ status: 'partial', failures: [{ findingId: 'again-0', errorCode: 'review_comment_permission_denied' }] });
  });

  it("adds no second reply when a later round finds a finding again in its last reply's words", async () => {
    const earlier: ReviewCommentV1 = { ...commentForCreate({ workspace, runId: 'older-run', findingId: 'a', findingIdentity: 'a'.repeat(64),
      finding: { id: 'a', title: 'Earlier', summary: 'As first written.', severity: 'high', category: 'correctness', filePath: 'a.ts', startLine: 1 },
      anchor: { kind: 'finding', runId: 'older-run', findingId: 'a' }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'As first written.',
      clientMutationId: 'a' }, 'open'), reviewId: 'review-1' };
    const replies: ReviewCommentV1[] = [];
    // The Review Comment transport is the boundary: it keeps each reply as the server would.
    const execute: ReviewCommentActionExecutor = Object.assign(async (actionId: string, input: unknown) => {
      if (actionId === 'reviews.comments.list') return { items: [earlier, ...replies], cursor: null };
      expect(actionId).toBe('reviews.comments.reply');
      const { parentCommentId, body, evidence } = input as Pick<ReviewCommentV1, 'parentCommentId' | 'body' | 'evidence'>;
      const { findingIdentity: _identity, finding: _finding, ...rest } = earlier;
      const reply: ReviewCommentV1 = { ...rest, id: `reply-${replies.length + 1}`, parentCommentId, body, evidence,
        createdAt: replies.length + 2, author: { kind: 'executionRun', agentId: 'claude', runId: 'later-run' } };
      replies.push(reply);
      return { parent: earlier, comment: reply };
    }, { createBatch: async (items: readonly unknown[]) => items.map(() => ({ ok: true as const, replayed: false, comment: earlier })) });
    const findAgain = async (roundOrdinal: number, title: string) => {
      await expect(createReviewRunCommentService({ cwd: root, scope: { workspace }, execute }).materialize({
        run: { ...run(), intentInput: { reviewReviewerId: 'claude' } }, reviewedFingerprint: null, review: { reviewId: 'review-1', roundOrdinal },
        findings: [{ ...findings[0]!, id: `again-${roundOrdinal}`, title, earlierFindingId: 'comment-a' }] }))
        .resolves.toMatchObject({ status: 'materialized' });
      return replies.length;
    };
    expect(await findAgain(2, 'Reworded')).toBe(1);
    expect(await findAgain(3, 'Reworded')).toBe(1);
    expect(await findAgain(4, 'Reworded once more')).toBe(2);
    expect(await findAgain(5, 'Reworded')).toBe(3);
  });

  it.each([
    { mode: 'plain' as const, attached: false }, { mode: 'e2ee' as const, attached: false },
    { mode: 'plain' as const, attached: true },
  ])('ingests fifteen $mode findings (attached: $attached) with two mutation requests and cold Artifact/Account-mode reads when attached', async ({ mode, attached }) => {
    return runWithScmAccountScope('account', async () => {
    if (attached) await prepareReviewArtifact();
    vi.mocked(axios.get).mockClear();
    const prepared = new Map<string, ReviewCommentPreparedRecordV1[]>();
    vi.mocked(axios.post).mockImplementation(async (url, body) => {
      if (String(url).endsWith('/v1/reviews/comments')) return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
      const items = (body as { items: { input: unknown; principalHeader: string }[] }).items;
      return { status: 200, data: { items: items.map(({ input, principalHeader }, index) => {
        const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(principalHeader, 'base64url').toString('utf8')));
        const { signatureBase64Url, ...proof } = principal.proof!;
        expect(proof.path).toBe(String(url).endsWith('/prepareBatch') ? '/v1/reviews/comments/mutations/prepare' : '/v1/reviews/comments/mutations/commit');
        expect(tweetnacl.sign.detached.verify(createReviewCommentPrincipalSigningInputV1({ actor: principal.actor,
          currentIntent: principal.currentIntent, proof }), Buffer.from(signatureBase64Url, 'base64url'), signingKeys.publicKey)).toBe(true);
        if (String(url).endsWith('/prepareBatch')) {
          if (index === 1) return { ok: false, errorCode: 'review_comment_permission_denied', error: 'Refused' };
          const request = ReviewCommentPrepareMutationRequestV1Schema.parse(input);
          expect(principal.currentIntent?.effectBodySha256Base64Url).toBe(request.contentCommitment);
          const records = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: 'account-1', actor: principal.actor,
            current: [], runtime: { now: () => 1, createId: prefix => `${prefix}-${index}` } }).records;
          prepared.set(`receipt-${index}`, records);
          return { ok: true, value: { v: 1, receipt: `receipt-${index}`, request, records, replayed: false, failed: [] } };
        }
        const request = ReviewCommentCommitMutationRequestV1Schema.parse(input);
        return { ok: true, value: { v: 1, comments: request.records.map(record => ({ v: 1,
          structural: prepared.get(request.receipt)!.find(item => item.structural.id === record.commentId)!.structural,
          sensitiveEnvelope: record.sensitiveEnvelope })), replayed: false, failed: [] } };
      }) } };
    });
    const scaled = Array.from({ length: 15 }, (_, index) => ({ ...findings[1], id: `finding-${index}`, title: `Finding ${index}` }));
    let execute = transport(true, mode);
    if (attached) {
      // Exercise the real RPC factory's credential and disk-identity path, including its batch port.
      await updateMachineRegistration(() => ({ machineId: workspace.machineId }));
      await writeFile(configuration.installationIdentityFile, JSON.stringify({ version: 1,
        installationId: 'installation-1', createdAt: 1,
        publicKey: Buffer.from(signingKeys.publicKey).toString('base64url'),
        privateKey: Buffer.from(signingKeys.secretKey).toString('base64url'),
      }));
      const credentials = { token: `header.${Buffer.from(JSON.stringify({ sub: 'account-1' })).toString('base64url')}.signature`, encryption: null };
      const action = createExecutionRunRpcApprovalDeps({ readCredentials: async () => credentials }).reviewCommentAction!;
      const forward: ReviewCommentActionExecutor = (actionId, input, options) => action({ actionId, input,
        ...(options?.principal ? { reviewCommentPrincipal: options.principal } : {}),
        ...(options?.signal ? { signal: options.signal } : {}) });
      execute = Object.assign(forward, { createBatch: action.createBatch });
    }
    const result = await createReviewRunCommentService({ cwd: root, scope: { workspace }, execute })
      .materialize({ run: run(), findings: scaled, reviewedFingerprint: null,
        ...(attached ? { review: { reviewId: 'review-1', roundOrdinal: 1 } } : {}) });
    expect(vi.mocked(axios.get).mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(attached
      ? ['/v1/artifacts/review-1', '/v1/account/encryption'] : []);
    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 'partial', failures: [{ findingId: 'finding-1', errorCode: 'review_comment_permission_denied' }] });
    expect(result.commentIds).toHaveLength(14);
    if (mode === 'e2ee') expect(JSON.stringify(vi.mocked(axios.post).mock.calls)).not.toContain(findings[1].summary);
    });
  });
  it('links every PR finding and snapshots reported lines from retained hosted patches without local blobs', async () => {
    const comparison = ScmComparisonSchema.parse({ id: 'hosted-pr',
      source: { kind: 'pullRequest', locator: { providerId: 'github', repository: 'hapier-qa/reviews-fixture-1125', number: 1 } },
      repository: { rootPath: root }, endpoints: { before: 'a'.repeat(40), after: 'b'.repeat(40) },
      inventory: { state: 'complete', reasons: [], files: [{ path: 'a.ts', changeKind: 'modified', binary: false,
        generated: false, lockfile: false, evidence: { state: 'available', unifiedDiff: '@@ -1 +1 @@\n-old input();\n+reviewed input();' }, occurrences: [] }] } });
    const url = 'https://github.com/hapier-qa/reviews-fixture-1125/pull/1';
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const result = await service().materialize({ run: run(), findings: [...findings, { ...findings[1], id: 'file-only', filePath: 'a.ts' }], reviewedFingerprint: null,
      comparison: { ...comparison, pullRequest: { baseOid: 'a'.repeat(40), url } } });
    expect(result).toMatchObject({ status: 'materialized', failures: [] });
    expect(requests).toMatchObject([
      { linkedRefs: expect.arrayContaining([{ kind: 'pullRequest', url }]),
        anchor: { kind: 'line', filePath: 'a.ts', line: 1, side: 'after' },
        snapshot: { kind: 'text', selectedLines: ['reviewed input();'], source: 'diffSide',
          diffContext: { baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40), side: 'after' } } },
      { linkedRefs: expect.arrayContaining([{ kind: 'pullRequest', url }]), anchor: { kind: 'finding' } },
      { linkedRefs: expect.arrayContaining([{ kind: 'pullRequest', url }]), anchor: { kind: 'file', filePath: 'a.ts' },
        snapshot: { kind: 'text', selectedLines: ['reviewed input();'], source: 'diffSide' } },
    ]);
  });

  it('keeps a PR finding on its line when the transported file index defers the hosted patch', async () => {
    // A Workflow Session reviewer receives the prepared round's file index: hosted patches are deferred and
    // there are no local blobs, but the captured hunk coordinates still place a reported line in the change.
    const comparison = ScmComparisonSchema.parse({ id: 'f'.repeat(64),
      source: { kind: 'pullRequest', locator: { providerId: 'github', repository: 'hapier-qa/reviews-fixture-1125', number: 1 } },
      repository: { rootPath: root }, endpoints: { before: 'a'.repeat(40), after: 'b'.repeat(40) },
      inventory: { state: 'complete', reasons: [], files: [{ path: 'a.ts', changeKind: 'modified', binary: false,
        generated: false, lockfile: false, evidence: { state: 'deferred', reason: 'Captured file evidence is fetched when opened.' },
        occurrences: [{ id: 'f'.repeat(64) + ':a.ts', alias: 'change-1', path: 'a.ts', position: 0, layer: 'combined',
          before: { startLine: 4, lineCount: 7 }, after: { startLine: 4, lineCount: 7 } }] }] } });
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const result = await service().materialize({ run: run(), reviewedFingerprint: null, comparison, findings: [
      { ...findings[0], id: 'in-change', startLine: 7 },
      { ...findings[0], id: 'outside-change', startLine: 40 },
    ] });
    expect(result).toMatchObject({ status: 'materialized', failures: [] });
    expect(requests).toMatchObject([
      { anchor: { kind: 'line', filePath: 'a.ts', line: 7, side: 'after' }, snapshot: { kind: 'none' } },
      { anchor: { kind: 'finding' }, snapshot: { kind: 'none' } },
    ]);
  });

  it('starts the next native round with the selected path beyond the first range index page', async () =>
    runWithScmAccountScope('native-range-restart', () => runWithRealGitScmRuntime(async () => {
      const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-native-range-' });
      const cwd = fixture.rootPath;
      repositories.push(cwd);
      const git = (...args: string[]) => runScmExecutable(cwd, 'git', args);
      const target = { kind: 'machine', machineId: 'native-range-machine' } as const;
      const sessionId = 'range-session';
      const selectedPath = 'z-selected.txt';
      const locator = { providerId: 'github', repository: 'owner/repo', number: 17 } as const;
      const url = 'https://github.com/owner/repo/pull/17';
      const source = { kind: 'pullRequest', locator: { ...locator,
        sourceAction: { action: { pluginId: 'happier.scm.forge.github', localId: 'triage/list-github-changed-files' }, input: {} },
      } } as const;

      // Real Git hunk coordinates make the index exceed its existing socket budget, even without the patch text.
      const bulkPaths = Array.from({ length: 28 }, (_, i) => `a-${String(i).padStart(2, '0')}-${'context-'.repeat(10)}.txt`);
      const content = (revision: string) => Array.from({ length: 1_000 }, (_, i) =>
        `${revision} ${i}\n${Array.from({ length: 8 }, (_, j) => `unchanged ${i}:${j}\n`).join('')}`).join('');
      const commit = async (revision: string) => {
        const body = content(revision);
        for (const path of bulkPaths) await writeFile(join(cwd, path), body);
        await writeFile(join(cwd, selectedPath), `${revision}\n`);
        git('add', '-A');
        git('commit', '-m', revision);
        return git('rev-parse', 'HEAD');
      };
      const a = await commit('first');
      let headOid = a;
      const readPullRequestComparisonPage: ReadPullRequestComparisonPage = async ({ projection }) => projection === 'head'
        ? { kind: 'pullRequestHead', locator, headOid }
        : { kind: 'changedFiles', rows: [{ path: selectedPath, status: 'added', diffAvailable: true,
          evidence: { state: 'available', patch: '@@ -0,0 +1 @@\n+first\n' } }],
          omittedRowCount: 0, projectionTruncated: false, comparison: { locator,
            url,
            beforeOid: fixture.headCommit, baseOid: fixture.headCommit, headOid, totalFileCount: 1, enumeratedFileCount: 1,
            freshness: 'current', inventory: 'complete', content: 'complete', reasons: [] },
        };
      const capture = { cwd, source, sessionId, readPullRequestComparisonPage };
      const { comparison } = await captureScmComparison(capture);
      const reviewInput = ReviewStartInputSchema.parse({ sessionId, comparisonId: comparison.id, instructions: 'Review the PR.',
        selectedPaths: [selectedPath], reviewers: [{ kind: 'engine', engineId: 'claude' }] });
      const boundary = createPlainAccountArtifactHttpBoundary('native-range-restart');
      const reviewRecords = createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
        createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' })));
      const reviewerIds = reviewReviewerIdsForStartV1(reviewInput);
      const initial = await prepareReviewRoundV1({ reviewInput, comparison, reviewStart: { reviewId: 'native-range-review',
        subjectKind: 'comparison', sourceKind: 'direct', reviewerIds, comparisonId: comparison.id,
        comparisonCapture: { input: { cwd, source, sessionId, comparisonId: comparison.id }, target },
      } }, { reviewRecords, startedAt: 1, captureComparison: async () => (await captureScmComparison(capture)).comparison });
      const admittedRun: ExecutionRunState = { ...run(), sessionId,
        launch: { cwd, connectedServicesSelection: null, reviewOutputSelection: null },
        requesterWorkAttributionV1: { serverId: 'home', accountId: 'native-range-restart', machineId: target.machineId,
          installationId: 'installation-1' },
        intentInput: { ...reviewInput, reviewRound: initial.reviewRound, reviewReviewerId: reviewerIds[0], reviewRoundSettlement: 'execution' },
      };
      const comments = createReviewRunCommentService({ cwd, scope: { workspace: { machineId: target.machineId, path: cwd } },
        execute: transport(), reviewRecords });
      // Complete the admitted reviewer through the real Run publication and settlement path.
      const runs = new Map([[admittedRun.runId, admittedRun]]);
      const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
      expect(await publishExecutionRunTurn({ runId: admittedRun.runId, turnId: 'first-review-turn', controller,
        controllers: new Map([[admittedRun.runId, controller]]), runs, rawText: JSON.stringify({
          reviewOutcome: 'complete', summary: 'Clean', overviewMarkdown: 'Clean', findings: [], questions: [], assumptions: [],
        }), finishedAtMs: 2, parentProvider: 'claude', reviewComments: comments, sendAcp: async () => {},
      })).toBe(true);
      const published = runs.get(admittedRun.runId)!;
      await finishExecutionRun({ runId: admittedRun.runId, next: { status: 'succeeded', finishedAtMs: 3 },
        toolResult: { output: published.latestToolResult }, structuredMeta: published.structuredMeta,
        runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
        enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: comments,
      });
      const prior = runs.get(admittedRun.runId)!;
      expect(prior.status).toBe('succeeded');
      expect((await reviewRecords.read(initial.reviewRound.reviewId))?.rounds[0]).toMatchObject({
        ordinal: 1, reviewedHead: a, state: 'completed', runs: [{ kind: 'execution', runId: prior.runId }],
      });
      const b = headOid = await commit('second');

      // Native restart reads Git history through the published daemon backend.
      const runtime = await createAdmittedPluginRuntimeFixture({
        happyHomeDir: configuration.happyHomeDir, controller: pluginReloadController,
        runtimeOptions: { pluginIds: ['happier.scm.backend.git'] },
      });
      onTestFinished(() => runtime.dispose());

      const starts: ExecutionRunManagerStartParams[] = [];
      const result = await runWithScmAccountScope('a-different-live-account', () => applyExecutionRunAction({ runId: prior.runId,
        params: { actionId: 'review.new_round', input: { scope: 'new_commits' } },
        runs: new Map([[prior.runId, prior]]), controllers: new Map(), parentProvider: 'claude',
        voiceAgentManager: {} as import('@/agent/voice/agent/VoiceAgentManager').VoiceAgentManager,
        reviewComments: comments, reviewRoundCapture: { readPullRequestComparisonPage },
        startRun: async input => { starts.push(input); return { runId: 'next-run', callId: 'next-call', sidechainId: 'next-sidechain' }; },
      }));
      expect(result.ok, JSON.stringify(result)).toBe(true);
      expect(result).toMatchObject({ ok: true, result: { runId: 'next-run', reviewRound: { reviewId: initial.reviewRound.reviewId, roundOrdinal: 2 } } });
      expect(starts).toHaveLength(1);
      expect(starts[0]?.preparedReviewScmScope).toMatchObject({ selectedPaths: [selectedPath] });
      const next = ScmComparisonSchema.parse((starts[0]?.intentInput as { comparison?: unknown }).comparison);
      const index = await readCapturedScmComparisonPage({ cwd, sessionId, comparisonId: next.id, projection: { kind: 'index' } });
      if (!index?.success || !index.page?.nextCursor) throw new Error('Expected the new range to span multiple index pages');
      const firstPaths = index.comparison.inventory.files.map(file => file.path);
      expect(firstPaths).not.toContain(selectedPath);
      expect(next.endpoints).toMatchObject({ before: a, after: b });
      expect(next.inventory.files, 'native Start receives the bounded index page').toHaveLength(firstPaths.length);
      expect(next.inventory.files.map(file => file.path)).toEqual(firstPaths);
      expect(next.inventory.files[0]?.evidence).toMatchObject({ state: 'deferred' });
      expect((await reviewRecords.read(initial.reviewRound.reviewId))?.rounds[1]).toMatchObject({
        ordinal: 2, reviewedHead: b, comparisonId: next.id,
      });

      // The new commits are compared as a range; the round's findings still belong to the Review's pull request.
      const postArtifact = boundary.writes.getMockImplementation()!;
      const save = async (changes: Partial<ExecutionRunState>) => {
        const envelopes: unknown[] = [];
        let prepared: ReviewCommentPreparedRecordV1[] = [];
        vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
          if (String(url).endsWith('/prepare')) {
            const request = ReviewCommentPrepareMutationRequestV1Schema.parse(body);
            if (request.mutation.actionId !== 'reviews.comments.create') throw new Error('Expected a new finding');
            prepared = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: 'account-1',
              actor: { kind: 'agent', agentId: 'claude', sessionId }, current: [],
              runtime: { now: () => 100, createId: kind => `${kind}-1` } }).records;
            return { status: 200, data: { v: 1, receipt: 'receipt', request, records: prepared, replayed: false, failed: [] } };
          }
          if (!String(url).endsWith('/commit')) return postArtifact(url, body, config);
          const request = ReviewCommentCommitMutationRequestV1Schema.parse(body);
          envelopes.push(...request.records.map(record => record.sensitiveEnvelope));
          return { status: 200, data: { v: 1, comments: request.records.map(record => ({ v: 1,
            structural: prepared.find(item => item.structural.id === record.commentId)!.structural,
            sensitiveEnvelope: record.sensitiveEnvelope })), replayed: false, failed: [] } };
        });
        const saved = await comments.materialize({ run: { ...prior, runId: 'next-run', callId: 'next-call',
          intentInput: starts[0]!.intentInput, ...changes }, findings: [findings[0]!], reviewedFingerprint: null });
        expect(saved).toMatchObject({ status: 'materialized', failures: [] });
        expect(envelopes).toMatchObject([{ t: 'plain', v: { content: { linkedRefs: expect.arrayContaining([{ kind: 'session', id: sessionId }]) } } }]);
        return (envelopes[0] as { v: { content: { linkedRefs: unknown[] } } }).v.content.linkedRefs;
      };
      const link = { kind: 'pullRequest', url };
      expect(await save({})).toContainEqual(link);
      // Another Review of the same commits never saw a pull request.
      const range = await reviewRecords.start({ reviewId: 'range-only-review', title: 'Range', subjectKind: 'comparison',
        sourceKind: 'direct', reviewerIds, startedAt: 4, comparisonId: next.id,
        comparisonCapture: { input: { cwd, sessionId, source: next.source, comparisonId: next.id }, target } });
      expect(await save({ intentInput: { ...starts[0]!.intentInput as object, reviewRound: range.reviewRound } })).not.toContainEqual(link);
      // Someone else's Run can't read this Account's saved comparisons; its finding is saved without the link.
      expect(await save({ requesterWorkAttributionV1: { ...prior.requesterWorkAttributionV1!, accountId: 'stranger' } }))
        .not.toContainEqual(link);
    })));

  it('links a new round to its Run in the requester\'s own review record', async () => runWithScmAccountScope('requester', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-requester-round-' });
    repositories.push(fixture.rootPath);
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'first round();\n');
    const first = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'session-1', source: { kind: 'workingTree' } });
    const { credentials } = createPlainAccountArtifactHttpBoundary('requester');
    const attribution = { serverId: 'home', accountId: 'requester', machineId: 'machine-1', installationId: 'installation-1' };
    const ports = bindRequesterReviewRunPorts({ bootstrap: { credentials, attribution, serverHttpBaseUrl: 'http://requester-home.test' } })!;
    const { reviewRound } = await ports.reviewRecords.start({ reviewId: 'requester-review', title: 'Review', subjectKind: 'comparison',
      sourceKind: 'direct', reviewerIds: ['claude'], comparisonId: first.comparison.id, startedAt: 1 });
    await ports.reviewRecords.settle({ ...reviewRound, outcome: 'completed', finishedAt: 2, runs: [] });
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'second round();\n');
    // The installed Account's own records differ from the requester's.
    const installedRecords = createInMemoryReviewRecordPortV1();
    const comments = createReviewRunCommentService({ cwd: fixture.rootPath,
      scope: { workspace: { machineId: 'machine-1', path: fixture.rootPath } }, execute: transport(), reviewRecords: installedRecords });
    const prepared = await comments.prepareNewRound({ ...run(), status: 'succeeded', requesterWorkAttributionV1: attribution,
      requesterReviewPorts: ports, launch: { cwd: fixture.rootPath, connectedServicesSelection: null, reviewOutputSelection: null },
      intentInput: { instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: 'claude' }], reviewRound,
        reviewReviewerId: 'claude', reviewRoundSettlement: 'execution', comparisonId: first.comparison.id } });
    await prepared.linkRun?.('next-run');
    expect((await ports.reviewRecords.read(reviewRound.reviewId))?.rounds[1]).toMatchObject({ ordinal: 2, state: 'running',
      runs: [{ kind: 'execution', runId: 'next-run', machineId: 'machine-1', sessionId: 'session-1' }] });
    expect(await installedRecords.read(reviewRound.reviewId)).toBeNull();
  }));

  it.each(['ephemeral', 'resumable', 'saved-work', 'fresh', 'launch-failed', 'launch-cleanup-failed', 'paid-unconfirmed', 'paid-consented', 'paid-alias-unconfirmed', 'paid-account-default', 'paid-account-override', 'paid-account-bounded'] as const)('starts a new native round from the retained requester and launch selection (%s)', async mode => runWithScmAccountScope('new-native-round', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-new-round-' });
    repositories.push(fixture.rootPath);
    const comparisonScope = mode === 'saved-work' ? {} : { sessionId: 'session-1' };
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'first round();\n');
    const first = await captureScmComparison({ cwd: fixture.rootPath, ...comparisonScope, source: { kind: 'workingTree' } });
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    let creates = 0;
    let revision = 1;
    let launchRefused = false;
    const records = createReviewRecordPortV1({ read: async () => row,
      create: async input => { creates++; row = { ...input, revision: { headerVersion: 1, bodyVersion: 1 } }; return row; },
      update: async input => {
        if (mode === 'launch-cleanup-failed' && launchRefused) throw new Error('Review store unavailable during cleanup');
        revision++; row = { ...input, revision: { headerVersion: revision, bodyVersion: revision } }; return { ok: true, revision: row.revision }; },
    });
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'stable-review', title: 'Review', subjectKind: 'comparison',
      sourceKind: 'direct', reviewerIds: ['step-1-reviewer-1'], comparisonId: first.comparison.id, startedAt: 1 });
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'second round();\n');
    // The Review already holds a finding; only the server's answer is substituted.
    await prepareReviewArtifact('stable-review');
    const artifactGet = vi.mocked(axios.get).getMockImplementation()!;
    const saved = { ...commentForCreate({ workspace, runId: 'older-run', findingId: 'retry', findingIdentity: 'a'.repeat(64),
      finding: { id: 'retry', title: 'The retry is skipped', summary: 'Keep it.', severity: 'high', category: 'correctness', filePath: 'a.ts', startLine: 4 },
      anchor: { kind: 'finding', runId: 'older-run', findingId: 'retry' }, snapshot: { kind: 'none', capturedAt: 1 },
      body: 'The retry is skipped', clientMutationId: 'saved' }), reviewId: 'stable-review' };
    vi.mocked(axios.get).mockImplementation(async (url, config) => String(url).endsWith('/v1/reviews/comments')
      ? { status: 200, data: { items: [plainStoredComment(saved)], cursor: null } } : artifactGet(url, config));
    const comments = createReviewRunCommentService({ cwd: fixture.rootPath,
      scope: { workspace: { machineId: 'machine-1', path: fixture.rootPath } }, execute: transport(), reviewRecords: records });
    const projectSourceRef = { serverId: 'home', sourceId: 'review-project-source' };
    const settledIntentInput = { instructions: 'Review.', reviewers: [{ kind: 'engine', engineId: 'claude' }],
      ...(mode === 'fresh' ? { reviewRetryFromRunId: 'older-review-run' } : {}),
      reviewRound, reviewReviewerId: 'step-1-reviewer-1', reviewRoundSettlement: 'execution', comparisonId: first.comparison.id };
    const settled: ExecutionRunState = { ...run(), status: mode === 'saved-work' ? 'cancelled' : 'succeeded',
      requesterWorkAttributionV1: { serverId: 'home', accountId: 'new-native-round', machineId: 'machine-1', installationId: 'installation-1' },
      retentionPolicy: mode === 'ephemeral' || mode === 'launch-failed' || mode === 'launch-cleanup-failed' || mode.startsWith('paid-') ? 'ephemeral' : 'resumable',
      ...(mode === 'saved-work' ? { sessionId: null, reviewWorkPreparedCwd: fixture.rootPath } : {}),
      ...(mode === 'resumable' ? { resumeHandle: { kind: 'provider_session.v1',
        backendTarget: readBackendTargetRefV2({ kind: 'builtInAgent', agentId: 'claude' }), providerSessionId: 'original-conversation' } } : {}),
      launch: { cwd: fixture.rootPath, modelId: 'selected-model', connectedServicesSelection: null, reviewOutputSelection: null,
        ...(mode === 'saved-work' ? { projectSourceRef } : {}),
        sessionConfigOptionOverrides: { v: 1, updatedAt: 1, overrides: { effort: { updatedAt: 1, value: 'high' } } } },
      ...(mode === 'fresh' ? {} : { structuredMeta: { kind: 'review_findings.v2', payload: {
        ...buildReviewFindingsV2Payload({ runId: 'review-run', callId: 'review-call', backendId: 'claude',
          summary: 'Prior round found missing validation.', findings, generatedAtMs: 2 }), reviewOutcome: 'partial' } } }),
      intentInput: settledIntentInput,
    };
    const paid = mode.startsWith('paid-');
    const explicitCostConsent = mode === 'paid-consented' ? true : mode === 'paid-account-override' ? false : undefined;
    const paidAutomaticWork = mode === 'paid-account-default' || mode === 'paid-account-override'
      ? { mode: 'unlimited' } as const
      : mode === 'paid-account-bounded' ? { mode: 'bounded', perRunUsd: 2 } as const : { mode: 'manual' } as const;
    const freshConsent = explicitCostConsent ?? (paidAutomaticWork.mode === 'unlimited');
    const reviewerEngineId = mode === 'paid-alias-unconfirmed'
      ? buildBackendTargetKeyV2(readBackendTargetRefV2(settled.backendTarget)) : 'claude';
    const profileCatalog = buildExecutionRunProfileCatalog(paid ? [{
      id: 'paid-review', intent: 'review', title: 'Paid reviewer', promptAsset: 'review-prompt', compatibleAgents: ['claude'],
      defaults: { retention: 'ephemeral', runClass: 'bounded', io: 'streaming' },
      metadata: { reviewCostConsentOption: 'acceptCharge' },
      optionsSchema: { type: 'object', properties: { acceptCharge: { type: 'boolean', title: 'Accept estimate' } } },
    }] : []);
    const initial: ExecutionRunState = paid ? { ...settled, profileId: 'paid-review',
      intentInput: { ...settledIntentInput, acceptCharge: true,
        engines: { claude: { acceptCharge: true, effort: 'high' }, [reviewerEngineId]: { acceptCharge: true, effort: 'high' } },
        reviewers: [{ kind: 'engine', engineId: reviewerEngineId, options: { acceptCharge: true, effort: 'high' } }] } } : settled;
    const started: ExecutionRunManagerStartParams[] = [];
    const result = await runWithScmAccountScope('different-live-account', () => applyExecutionRunAction({ runId: initial.runId,
      params: { actionId: 'review.new_round', input: mode === 'fresh' ? { fresh: true } : explicitCostConsent === undefined ? {} : { costConsent: explicitCostConsent } },
      runs: new Map([[initial.runId, initial]]), controllers: new Map(), parentProvider: 'claude',
      voiceAgentManager: {} as import('@/agent/voice/agent/VoiceAgentManager').VoiceAgentManager,
      profileCatalog, reviewComments: comments, readPaidAutomaticWork: async () => paidAutomaticWork, startRun: async input => { started.push(input);
        if (mode === 'launch-cleanup-failed') { launchRefused = true; throw Object.assign(new Error('Selected model cannot write structured output'), { code: 'model_structured_output_unsupported' }); }
        if (mode === 'launch-failed') throw Object.assign(new Error('Provider unavailable'), { code: 'execution_run_failed' });
        return { runId: 'next-run', callId: 'next-call', sidechainId: 'next-sidechain' }; },
    }));
    if (paid) {
      expect(result).toMatchObject({ ok: true });
      expect(started[0]).toMatchObject({ profileId: 'paid-review' });
      const profileSourceCustody = { kind: 'development', registeredRootId: '/private/review-plugin' } as const;
      const header = projectExecutionRunPublicState({ ...initial, profileSourceCustody });
      expect(header).toMatchObject({ profileId: 'paid-review', profileSourceCustody });
      const sessionUpdate = projectExecutionRunSessionUpdateState(header);
      expect(sessionUpdate).not.toHaveProperty('profileId');
      expect(sessionUpdate).not.toHaveProperty('profileSourceCustody');
      expect(JSON.stringify(sessionUpdate)).not.toContain(profileSourceCustody.registeredRootId);
      expect(started[0]?.intentInput).toMatchObject({ acceptCharge: freshConsent,
        engines: { claude: { acceptCharge: freshConsent, effort: 'high' }, [reviewerEngineId]: { acceptCharge: freshConsent, effort: 'high' } },
        reviewers: [{ options: { acceptCharge: freshConsent, effort: 'high' } }] });
    }
    if (mode === 'launch-cleanup-failed') {
      expect(result).toMatchObject({ ok: false, errorCode: 'model_structured_output_unsupported' });
      expect(started).toHaveLength(1);
      return;
    }
    if (mode === 'launch-failed') {
      expect(result).toMatchObject({ ok: false, errorCode: 'action_failed' });
      expect((await records.read('stable-review'))?.rounds[1]).toMatchObject({ state: 'failed', runs: [],
        reviewerOutcomes: [{ outcome: 'failed', reason: { errorCode: 'execution_run_failed', error: 'Provider unavailable' } }] });
      expect(started).toHaveLength(1);
      return;
    }
    expect(result).toMatchObject({ ok: true, result: { runId: 'next-run', reviewRound: { reviewId: 'stable-review', roundOrdinal: 2 } } });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ modelId: 'selected-model', connectedServices: null,
      sessionConfigOptionOverrides: { overrides: { effort: { value: 'high' } } }, parentRunId: initial.runId,
      intentInput: { reviewRound: { reviewId: 'stable-review', roundOrdinal: 2 }, reviewReviewerId: 'step-1-reviewer-1', reviewRoundSettlement: 'execution' } });
    expect(started[0]?.resumeHandle ?? null).toEqual(mode === 'resumable' ? initial.resumeHandle : null);
    if (mode === 'saved-work') {
      expect(started[0]?.intentInput).toMatchObject({ reviewRetryFromRunId: initial.runId });
      expect(started[0]).toHaveProperty('retainedProjectContext', { sourceRef: projectSourceRef });
      expect(started[0]?.projectContext).toBeUndefined();
      expect(started[0]?.requesterWorkAttributionV1).toEqual(initial.requesterWorkAttributionV1);
      const state = projectExecutionRunPublicState(initial);
      expect(state.reviewSavedWorkAvailable).toBe(true);
      expect(JSON.stringify(state)).not.toContain(fixture.rootPath);
    } else {
      expect(started[0]?.intentInput).not.toHaveProperty('reviewRetryFromRunId');
      expect(started[0]).not.toHaveProperty('retainedProjectContext');
    }
    const prompt = ReviewProfile.buildPrompt({ ...initial, intentInput: started[0]?.intentInput });
    expect(prompt).toContain('"reviewId":"stable-review"');
    expect(prompt).toContain('"roundOrdinal":1');
    // The next reviewer is shown the Review's own findings, with the ids to name them by.
    expect(prompt).toContain('- comment-retry: The retry is skipped (a.ts:4)');
    if (mode === 'fresh') expect(prompt).toContain('"reviewFindings":null');
    else {
      expect(prompt).toContain('"runId":"review-run"');
      expect(prompt).toContain('"reviewOutcome":"partial"');
      expect(prompt).toContain('Reject invalid input.');
    }
    const nextInput = started[0]?.intentInput as { comparisonId: string };
    expect(nextInput.comparisonId).not.toBe(first.comparison.id);
    const next = await readCapturedScmComparison({ cwd: fixture.rootPath, ...comparisonScope, comparisonId: nextInput.comparisonId });
    expect(JSON.stringify(next?.comparison.inventory)).toContain('second round();');
    expect(await records.read('stable-review')).toMatchObject({ rounds: [
      { ordinal: 1, comparisonId: first.comparison.id, runs: [] },
      { ordinal: 2, comparisonId: nextInput.comparisonId, state: 'running', runs: [{
        kind: 'execution', runId: 'next-run', machineId: 'machine-1', ...(initial.sessionId ? { sessionId: initial.sessionId } : {}),
      }],
        comparisonCapture: { target: { kind: 'machine', machineId: 'machine-1' }, input: {
          cwd: fixture.rootPath, ...comparisonScope, source: { kind: 'workingTree' }, comparisonId: nextInput.comparisonId,
        } } },
    ] });
    expect(creates).toBe(1);
  }));
  it.each([
    { reviewOutcome: 'complete', materialization: { kind: 'failed', errorCode: 'artifact_content_unavailable' }, expected: 'failed' },
    { reviewOutcome: 'partial', materialization: { kind: 'complete' }, expected: 'partial' },
  ] as const)('settles native $reviewOutcome output and $materialization.kind publication as $expected coverage', async ({ reviewOutcome, materialization, expected }) => {
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    const records = createReviewRecordPortV1({ read: async () => row,
      create: async input => { row = { ...input, revision: { headerVersion: 1, bodyVersion: 1 } }; return row; },
      update: async input => { row = { ...input, revision: { headerVersion: 2, bodyVersion: 2 } }; return { ok: true, revision: row.revision }; },
    });
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'incomplete-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['first'], startedAt: 1 });
    const comments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records });
    await comments.settleRound({ ...run(), status: 'succeeded', intentInput: {
      reviewRound, reviewRoundSettlement: 'execution', reviewReviewerId: 'first',
    }, latestToolResult: { reviewOutcome, materialization } });
    expect((await records.read(reviewRound.reviewId))?.rounds[0]?.state).toBe(expected);
  });
  it('reopens a failed Review whose Run supplied a blank error message', async () => {
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    const records = createReviewRecordPortV1({ read: async () => row,
      create: async input => { row = { ...input, revision: { headerVersion: 1, bodyVersion: 1 } }; return row; },
      update: async input => { row = { ...input, revision: { headerVersion: 2, bodyVersion: 2 } }; return { ok: true, revision: row.revision }; },
    });
    const { reviewRound } = await records.start({ reviewId: 'message-free-failure', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['first'], startedAt: 1 });
    const failureCause = { phase: 'dispatch', errorClass: 'Error', errorCode: 'credential_scope_denied', httpStatus: null } as const;
    const comments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records });
    await comments.settleRound({ ...run(), status: 'failed', intentInput: {
      reviewRound, reviewRoundSettlement: 'execution', reviewReviewerId: 'first',
    }, error: { code: 'plugin_managed_service_establishment_failed', message: '  ', failureCause } });
    const round = (await records.read(reviewRound.reviewId))?.rounds[0];
    expect(round).toMatchObject({ state: 'failed', reviewerOutcomes: [{ reason: {
      errorCode: 'plugin_managed_service_establishment_failed', failureCause,
    } }] });
    expect(round?.reviewerOutcomes?.[0]?.reason).not.toHaveProperty('error');
  });
  it('surfaces the Artifact content failure when a bound round cannot be published', async () => {
    const comments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport() });
    await expect(comments.settleRound({ ...run(), status: 'succeeded', intentInput: {
      reviewRound: { reviewId: 'review-without-transport', roundOrdinal: 1 }, reviewRoundSettlement: 'execution',
    } })).rejects.toMatchObject({ code: 'artifact_content_unavailable' });
  });
  it.each([
    { status: 'succeeded', summary: undefined, unchanged: true },
    { status: 'succeeded', summary: 'Updated terminal summary', unchanged: false },
    { status: 'failed', summary: undefined, unchanged: false },
    { status: 'cancelled', summary: undefined, unchanged: false },
  ] as const)('settles a retained clean Review once on unchanged close, and settles a changed $status outcome ($summary)', async ({ status, summary, unchanged }) => {
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    let writes = 0;
    let reads = 0;
    const records = createReviewRecordPortV1({ read: async () => { reads++; return row; },
      create: async input => { writes++; row = { ...input, revision: { headerVersion: 1, bodyVersion: 1 } }; return row; },
      update: async input => { writes++; row = { ...input, revision: { headerVersion: 2, bodyVersion: 2 } }; return { ok: true, revision: row.revision }; },
    });
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'retained-review', title: 'Review', subjectKind: 'repository',
      sourceKind: 'direct', reviewerIds: ['claude'], startedAt: 1 });
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      intentInput: { reviewRound, reviewRoundSettlement: 'execution', reviewReviewerId: 'claude' } };
    const runs = new Map([[initial.runId, initial]]);
    // Provider identity and output are the native runtime boundary.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    const comments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records });
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller,
      controllers: new Map([[initial.runId, controller]]), runs, rawText: JSON.stringify({
        reviewOutcome: 'complete', summary: 'Clean', overviewMarkdown: 'Clean', findings: [], questions: [], assumptions: [],
      }),
      finishedAtMs: 2, parentProvider: 'claude', reviewComments: comments, sendAcp: async () => {
        expect((await records.read(reviewRound.reviewId))?.rounds[0]?.state).toBe('completed');
      } });
    expect(runs.get(initial.runId)?.status).toBe('running');
    expect(writes).toBe(2);
    const beforeClose = reads;
    const published = runs.get(initial.runId)!;
    await finishExecutionRun({ runId: initial.runId, next: { status, finishedAtMs: 3, ...(summary ? { summary } : {}) },
      toolResult: { output: published.latestToolResult }, structuredMeta: published.structuredMeta,
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: comments });
    if (unchanged) expect(reads - beforeClose).toBe(0);
    else expect(reads - beforeClose).toBeGreaterThan(0);
  });
  it.each(['succeeded', 'failed', 'cancelled'] as const)('settles a durable zero-finding Review on the real %s terminal path', async status => {
    let row: Awaited<ReturnType<ReviewArtifactTransportV1['read']>> = null;
    const records = createReviewRecordPortV1({ read: async () => row,
      create: async input => { row = { ...input, revision: { headerVersion: 1, bodyVersion: 1 } }; return row; },
      update: async input => { row = { ...input, revision: { headerVersion: 2, bodyVersion: 2 } }; return { ok: true, revision: row.revision }; },
    });
    const { reviewRound: reviewRound } = await records.start({ reviewId: 'review-record', title: 'Review', subjectKind: 'comparison',
      sourceKind: 'direct', reviewerIds: ['claude'], startedAt: 1 });
    const initial = { ...run(), intentInput: { reviewRound, reviewRoundSettlement: 'execution', reviewReviewerId: 'claude' } };
    const runs = new Map([[initial.runId, initial]]);
    const comments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records });
    await finishExecutionRun({ runId: initial.runId, next: { status, finishedAtMs: 2 }, toolResult: { output: { findings: [] } },
      ...(status === 'succeeded' ? { structuredMeta: { kind: 'review_findings.v2', payload: {
        runRef: { runId: initial.runId, callId: initial.callId, backendId: initial.backendId }, summary: 'Clean',
        overviewMarkdown: 'Clean', findings: [], questions: [{ id: 'q', text: 'Boundary?', status: 'open' }], assumptions: [{ id: 'a', text: 'Single writer' }], generatedAtMs: 2 } } } : {}),
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: comments });
    expect((await records.read(reviewRound.reviewId))?.rounds[0]).toMatchObject({
      state: status === 'succeeded' ? 'completed' : status,
      reviewerQuestionSummaries: status === 'succeeded' ? [{ reviewerId: 'claude',
        runRef: { runId: initial.runId, callId: initial.callId, backendId: initial.backendId },
        questions: [{ id: 'q', text: 'Boundary?', status: 'open' }], assumptions: [{ id: 'a', text: 'Single writer' }] }] : [],
      runs: [{ kind: 'execution', runId: initial.runId, machineId: workspace.machineId, sessionId: initial.sessionId }],
    });
  });
  it.each(['moved', 'changed', 'deleted'] as const)('publishes a finding against its captured comparison after the file is %s', async (change) => {
    return runWithScmAccountScope('account', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-historical-' });
    repositories.push(fixture.rootPath);
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'historical input();\n');
    const captured = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'session-1', source: { kind: 'workingTree' } });
    if (change === 'moved') await rename(join(fixture.rootPath, fixture.trackedPath), join(fixture.rootPath, 'moved.ts'));
    else if (change === 'deleted') await rm(join(fixture.rootPath, fixture.trackedPath));
    else await writeFile(join(fixture.rootPath, fixture.trackedPath), 'different live input();\n');
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      launch: { cwd: fixture.rootPath },
      intentInput: { cwd: fixture.rootPath, comparisonId: captured.comparison.id, comparison: captured.comparison } };
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    const runs = new Map([[initial.runId, initial]]);
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'historical-review', controller,
      controllers: new Map([[initial.runId, controller]]), runs,
      rawText: JSON.stringify({ summary: 'Findings', findings: [{ ...findings[0], filePath: fixture.trackedPath }] }),
      finishedAtMs: 2, parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {} });
    expect(requests).toMatchObject([{ anchor: { kind: 'line', filePath: fixture.trackedPath, line: 1, side: 'after' },
      snapshot: { kind: 'text', source: 'diffSide', selectedLines: ['historical input();'],
        diffContext: { side: 'after', baseSha: captured.comparison.endpoints.before, headSha: captured.comparison.endpoints.after } } }]);
    expect(runs.get(initial.runId)?.latestToolResult).toMatchObject({ materialization: { kind: 'complete' },
      findings: [{ comment: { id: 'comment-file-finding' } }] });
    expect(runs.get(initial.runId)?.error).toBeUndefined();
    });
  });

  it('stores no Project secret the review Agent echoed once its launch registration is released', async () => {
    return runWithScmAccountScope('account', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-secret-' });
    repositories.push(fixture.rootPath);
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'reviewed input();\n');
    const captured = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'session-1', source: { kind: 'workingTree' } });
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const secret = 'synthetic-review-project-value';
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      launch: { cwd: fixture.rootPath },
      intentInput: { cwd: fixture.rootPath, comparisonId: captured.comparison.id, comparison: captured.comparison } };
    const manager = new ExecutionRunHostBridge({ cwd: root, parentProvider: 'claude', sendAcp: async () => {} });
    const host = manager as unknown as { runs: Map<string, ExecutionRunState>; controllers: Map<string, ExecutionRunBackendController> };
    // Provider output is the native boundary; profile, findings, comment transport and Run reads are real.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false, backend: { readPendingPermissionRequestIds: () => [] } } as unknown as ExecutionRunBackendController;
    host.runs.set(initial.runId, initial);
    host.controllers.set(initial.runId, controller);
    // The runner registers the launch's Project secret while the Agent process lives.
    const releaseLaunch = registerTranscriptSecret(secret);
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'secret-review', controller,
      controllers: host.controllers, runs: host.runs,
      rawText: JSON.stringify({ summary: `Saw ${secret} control-summary`,
        findings: [{ ...findings[0], filePath: fixture.trackedPath, summary: `Token ${secret} control-finding` }] }),
      finishedAtMs: 2, parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {} });
    releaseLaunch();
    // The Workflow step captures its result through this same execution.run.get read.
    const rpc = createExecutionRunRpcActionDeps({ manager, context: { sessionId: 'session-1', cwd: root }, isExecutionRunsEnabled: () => true,
      policy: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null,
        allowIoModes: new Set(['streaming', 'request_response']) } });
    const read = JSON.stringify(await rpc.executionRunGet!('session-1', { runId: initial.runId, includeStructured: true }));
    expect(read).not.toContain(secret);
    expect(read).toContain('control-summary');
    expect(JSON.stringify(requests)).not.toContain(secret);
    expect(JSON.stringify(requests)).toContain('control-finding');
    });
  });

  it('stores no Project secret in a terminal Run result once its launch registration is released', async () => {
    const secret = 'synthetic-terminal-project-value';
    const initial = run();
    const manager = new ExecutionRunHostBridge({ cwd: root, parentProvider: 'claude', sendAcp: async () => {} });
    const host = manager as unknown as { runs: Map<string, ExecutionRunState> };
    host.runs.set(initial.runId, initial);
    const releaseLaunch = registerTranscriptSecret(secret);
    // Run error messages reach the terminal writer through the one error message reader.
    const error = { code: 'execution_run_failed', message: readExecutionRunErrorMessage(new Error(`Provider said ${secret} control-error`)) };
    await finishExecutionRun({ runId: initial.runId,
      next: { status: 'failed', finishedAtMs: 2, summary: `Summary ${secret} control-summary`, error },
      // A host-composed terminal envelope; Agent output inside it is masked by the profile that decoded it.
      toolResult: { output: { status: 'failed', summary: `Answer ${secret} control-answer`, error } },
      runs: host.runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites });
    releaseLaunch();
    const rpc = createExecutionRunRpcActionDeps({ manager, context: { sessionId: 'session-1', cwd: root }, isExecutionRunsEnabled: () => true,
      policy: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null,
        allowIoModes: new Set(['streaming', 'request_response']) } });
    const read = JSON.stringify(await rpc.executionRunGet!('session-1', { runId: initial.runId, includeStructured: true }));
    expect(read).not.toContain(secret);
    expect(read).toContain('control-answer');
    expect(read).toContain('control-error');
  });

  it('keeps Review references exact and masks only prose when short secrets are registered', async () => {
    return runWithScmAccountScope('account', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-short-' });
    repositories.push(fixture.rootPath);
    const path = 'packages/postgres/a.ts';
    await mkdir(join(fixture.rootPath, 'packages/postgres'), { recursive: true });
    await writeFile(join(fixture.rootPath, path), Array.from({ length: 15 }, (_, line) => `line${line}();`).join('\n') + '\n');
    execFileSync('git', ['add', path], { cwd: fixture.rootPath });
    const captured = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'session-1', source: { kind: 'workingTree' } });
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      launch: { cwd: fixture.rootPath },
      intentInput: { cwd: fixture.rootPath, comparisonId: captured.comparison.id, comparison: captured.comparison } };
    const manager = new ExecutionRunHostBridge({ cwd: root, parentProvider: 'claude', sendAcp: async () => {} });
    const host = manager as unknown as { runs: Map<string, ExecutionRunState>; controllers: Map<string, ExecutionRunBackendController> };
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false, backend: { readPendingPermissionRequestIds: () => [] } } as unknown as ExecutionRunBackendController;
    host.runs.set(initial.runId, initial);
    host.controllers.set(initial.runId, controller);
    const releases = ['native', 'postgres', '1', 'secret', 'true'].map(registerTranscriptSecret);
    try {
      await publishExecutionRunTurn({ runId: initial.runId, turnId: 'short-secret-review', controller,
        controllers: host.controllers, runs: host.runs,
        rawText: JSON.stringify({ summary: 'The native driver logs the secret', findings: [{ id: 'f1', title: 'Leaks secret',
          severity: 'high', category: 'correctness', filePath: path, startLine: 12, endLine: 12, summary: 'postgres password is printed' }] }),
        finishedAtMs: 2, parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {} });
    } finally {
      releases.forEach(release => release());
    }
    const stored = host.runs.get(initial.runId)!;
    expect(stored.error).toBeUndefined();
    const payload = stored.structuredMeta?.payload as { summary: string; findings: Array<Record<string, unknown>> };
    expect(payload.summary).toBe(`The ${TRANSCRIPT_SECRET_REDACTED} driver logs the ${TRANSCRIPT_SECRET_REDACTED}`);
    expect(payload.findings[0]).toMatchObject({ id: 'f1', severity: 'high', category: 'correctness', filePath: path,
      startLine: 12, endLine: 12, title: `Leaks ${TRANSCRIPT_SECRET_REDACTED}`, summary: `${TRANSCRIPT_SECRET_REDACTED} password is printed` });
    expect(JSON.stringify(requests)).toContain(path);
    expect(JSON.stringify(requests)).not.toContain('postgres password');
    });
  });

  it('keeps a Run error code and terminal output identity exact while masking its message', async () => {
    const initial = { ...run(), runId: 'run-1', callId: 'call-1', sidechainId: 'sidechain-1' };
    const runs = new Map([[initial.runId, initial]]);
    const releases = ['native', 'postgres', '1', 'secret', 'true'].map(registerTranscriptSecret);
    try {
      const error = { code: 'connected_service_secret_unavailable', message: readExecutionRunErrorMessage(new Error('the secret was refused')) };
      await finishExecutionRun({ runId: initial.runId,
        next: { status: 'failed', finishedAtMs: 2, summary: 'native secret refused', error },
        toolResult: { output: { status: 'failed', summary: 'native secret refused', runId: 'run-1', callId: 'call-1',
          sidechainId: 'sidechain-1', error } },
        runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
        enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites });
    } finally {
      releases.forEach(release => release());
    }
    const stored = runs.get(initial.runId)!;
    expect(stored.error).toEqual({ code: 'connected_service_secret_unavailable', message: `the ${TRANSCRIPT_SECRET_REDACTED} was refused` });
    expect(stored.summary).toBe(`${TRANSCRIPT_SECRET_REDACTED} ${TRANSCRIPT_SECRET_REDACTED} refused`);
    expect(stored.latestToolResult).toMatchObject({ status: 'failed', summary: `${TRANSCRIPT_SECRET_REDACTED} ${TRANSCRIPT_SECRET_REDACTED} refused`,
      runId: 'run-1', callId: 'call-1', sidechainId: 'sidechain-1',
      error: { code: 'connected_service_secret_unavailable', message: `the ${TRANSCRIPT_SECRET_REDACTED} was refused` } });
  });

  it('uses the prepared comparison for a Session finding after the live file is deleted', async () => {
    return runWithScmAccountScope('account', async () => {
      const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-session-historical-' });
      repositories.push(fixture.rootPath);
      await writeFile(join(fixture.rootPath, fixture.trackedPath), 'historical Session input();\n');
      const captured = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'source-session', source: { kind: 'workingTree' } });
      await rm(join(fixture.rootPath, fixture.trackedPath));
      const requests: unknown[] = [];
      vi.mocked(axios.post).mockImplementation(async (_url, body) => {
        requests.push(body);
        return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
      });
      const result = await service().materialize({ session: { sessionId: 'reviewer-session', localInputId: 'input',
        workflowRunId: 'workflow', stepId: 'review', invocationId: 'invocation', agentId: 'claude', reviewerId: 'selection', cwd: fixture.rootPath },
        comparison: captured.comparison, findings: [{ ...findings[0], filePath: fixture.trackedPath }], reviewedFingerprint: null });
      expect(result).toMatchObject({ status: 'materialized' });
      expect(requests).toMatchObject([{ anchor: { kind: 'line', filePath: fixture.trackedPath, side: 'after' },
        snapshot: { kind: 'text', source: 'diffSide', selectedLines: ['historical Session input();'] } }]);
    });
  });

  it.each([{ change: 'deleted', fileOnly: false }, { change: 'renamed', fileOnly: false },
    { change: 'renamed', fileOnly: true }] as const)('uses the before side when the comparison path was %j', async ({ change, fileOnly }) => {
    return runWithScmAccountScope('account', async () => {
    const fixture = createLocalScmRepositoryFixture({ executable: 'git', repoMode: '.git', prefix: 'review-before-' });
    repositories.push(fixture.rootPath);
    const original = await readFile(join(fixture.rootPath, fixture.trackedPath), 'utf8');
    if (change === 'renamed') await rename(join(fixture.rootPath, fixture.trackedPath), join(fixture.rootPath, 'renamed.txt'));
    else await rm(join(fixture.rootPath, fixture.trackedPath));
    const captured = await captureScmComparison({ cwd: fixture.rootPath, sessionId: 'session-1', source: { kind: 'workingTree' } });
    await writeFile(join(fixture.rootPath, fixture.trackedPath), 'unrelated replacement\n');
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const result = await service().materialize({ run: { ...run(), launch: { cwd: fixture.rootPath },
      intentInput: { comparisonId: captured.comparison.id } }, findings: [{ ...findings[0], filePath: fixture.trackedPath,
        ...(fileOnly ? { startLine: undefined } : {}) }], reviewedFingerprint: null });
    expect(result).toMatchObject({ status: 'materialized', failures: [] });
    expect(requests).toMatchObject([{ anchor: fileOnly ? { kind: 'file', filePath: fixture.trackedPath }
      : { kind: 'line', filePath: fixture.trackedPath, line: 1, side: 'before' },
      snapshot: { kind: 'text', source: 'diffSide', selectedLines: [original.split(/\r?\n/)[0]], diffContext: { side: 'before' } } }]);
    });
  });

  it('never substitutes current bytes when the selected comparison is unavailable', async () => {
    return runWithScmAccountScope('account', async () => {
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const result = await service().materialize({ run: { ...run(), intentInput: { comparisonId: 'f'.repeat(64) } },
      findings: [findings[0]], reviewedFingerprint: null });
    expect(result).toMatchObject({ status: 'materialized', failures: [] });
    expect(requests).toMatchObject([{ anchor: { kind: 'finding', runId: 'review-run', findingId: 'file-finding' }, snapshot: { kind: 'none' } }]);
    });
  });

  it.each(['bounded', 'retained'] as const)('preserves admitted target invocation scope and the existing decision through %s materialization', async (mode) => {
    return runWithScmAccountScope('account', async () => {
    const workflowScope = { actionRequestId: 'workflow-1/invocation-1/0', invocationId: 'invocation-1',
      sessions: [{ serverId: 'home', sessionId: 'target-B' }] };
    const initial = { ...run(), sessionId: 'target-B',
      // Authored input cannot replace the host-admitted Session or scope.
      intentInput: { reviewedFingerprint: 'launch-fingerprint', workflowScope: { sessions: [{ sessionId: 'target-C' }] } },
      ...(mode === 'retained' ? { runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const } : {}) };
    let stored: ReviewCommentV1 | undefined;
    const admitted: string[] = [];
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(
        String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal.actor).toEqual({ kind: 'workflow', runId: 'workflow-1' });
      expect(principal.workflowScope).toEqual(workflowScope);
      const { signatureBase64Url, ...proof } = principal.proof!;
      expect(tweetnacl.sign.detached.verify(createReviewCommentPrincipalSigningInputV1({
        actor: principal.actor, currentIntent: principal.currentIntent, workflowScope: principal.workflowScope, proof,
      }), Buffer.from(signatureBase64Url, 'base64url'), signingKeys.publicKey)).toBe(true);
      expect(String(url)).not.toContain('/transition');
      admitted.push('create');
      expect(principal.currentIntent).toMatchObject({ sessionId: 'target-B', workflowRunId: 'workflow-1' });
      expect(body).toMatchObject({ sessionId: 'target-B' });
      stored = { ...commentForCreate(body, 'dismissed'), author: principal.actor };
      return { status: 200, data: { comment: stored, replayed: true } };
    });
    // Native provider lifetime is the boundary; controller, materializer, signer and strict schema are real.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false, backend: {}, workflowRunId: 'workflow-1', workflowScope } as ExecutionRunBackendController;
    const runs = new Map([[initial.runId, initial]]);
    const controllers = new Map([[initial.runId, controller]]);
    if (mode === 'retained') {
      await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller, controllers, runs,
        rawText: JSON.stringify({ summary: 'Findings', findings: [findings[1]] }), finishedAtMs: 2,
        parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {} });
    } else {
      await finishExecutionRun({ runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2 }, runs, controllers,
        toolResult: { output: { findings: [findings[1]] } }, budgetRegistry: null,
        structuredMeta: { kind: 'review_findings.v2', payload: { runRef: { runId: initial.runId, callId: initial.callId, backendId: initial.backendId },
          summary: 'Findings', overviewMarkdown: 'Findings', findings: [findings[1]], questions: [], assumptions: [], generatedAtMs: 2 } },
        parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {},
        enqueueMarkerWrite: async (_id, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites });
    }
    expect(admitted).toEqual(['create']);
    expect(runs.get(initial.runId)?.latestToolResult).toMatchObject({ materialization: { kind: 'complete' },
      findings: [{ comment: { sessionId: 'target-B', state: 'dismissed' } }] });
    });
  });

  it('does not manufacture missing invocation scope from authored review input', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, _body, config) => {
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(
        String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal).not.toHaveProperty('workflowScope');
      return { status: 403, data: { error: 'review_comment_permission_denied' } };
    });
    const result = await service().materialize({ run: { ...run(), sessionId: 'target-B',
      intentInput: { workflowScope: { actionRequestId: 'workflow-1/invocation-1/0', invocationId: 'invocation-1',
        sessions: [{ serverId: 'home', sessionId: 'target-B' }] } } },
      findings: [findings[1]], reviewedFingerprint: null, workflowRunId: 'workflow-1' });
    expect(result).toMatchObject({ status: 'failed', commentIds: [], failures: [{ errorCode: 'review_comment_permission_denied' }] });
    });
  });

  it('exposes saved publication refusal through public Run/get without replacing the manual output, then clears only superseded operation errors', async () => {
    return runWithScmAccountScope('account', async () => {
    const comparison = ScmComparisonSchema.parse({ id: 'comparison', source: { kind: 'workingTree' },
      repository: { rootPath: root }, endpoints: {}, inventory: { state: 'complete', reasons: [], files: [] } });
    const output = ScmDiffSummaryGenerateOutputSchema.parse({ success: true, sourceKey: comparison.id, comparison,
      metadata: { source: comparison.source, sourceKey: comparison.id }, requestedOutputs: ['summary'],
      summaryMarkdown: 'Original', outputs: { summary: { state: 'complete', value: { summaryMarkdown: 'Original' } } },
      analysis: { suppliedChangeRefs: [], analysedChangeRefs: [], remainingChangeRefs: [] } });
    const saved = await scmDiffSummaryResultStore.create({ cwd: root, sessionId: 'session-1', output });
    const scope = { cwd: root, sessionId: 'session-1', resultId: saved.resultId };
    const initial = { ...run(), intent: 'scm_diff_summary' as const, runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      intentInput: { cwd: root, comparison, source: comparison.source, sourceKey: comparison.id,
        metadata: output.metadata, resultId: saved.resultId, outputs: ['summary'] } };
    const manager = new ExecutionRunHostBridge({ cwd: root, parentProvider: 'claude', sendAcp: async () => {} });
    const host = manager as unknown as { runs: Map<string, ExecutionRunState>; controllers: Map<string, ExecutionRunBackendController> };
    // Provider identity/permission ports are the boundary; profile, saved CAS and public RPC projection are real.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false, backend: { readPendingPermissionRequestIds: () => [] } } as unknown as ExecutionRunBackendController;
    host.runs.set(initial.runId, initial);
    host.controllers.set(initial.runId, controller);
    const rpc = createExecutionRunRpcActionDeps({ manager, context: { sessionId: 'session-1', cwd: root }, isExecutionRunsEnabled: () => true,
      policy: { boundedTimeoutMs: null, reviewBoundedTimeoutMs: null, maxTurns: null,
        allowIoModes: new Set(['streaming', 'request_response']) } });
    await scmDiffSummaryResultStore.beginInput({ ...scope, inputId: 'stale-input', expectedRevision: saved.revision });
    const edited = await scmDiffSummaryResultStore.edit({ ...scope, expectedRevision: saved.revision,
      edit: { kind: 'replaceSummary', value: { summaryMarkdown: 'Manual draft' } } });
    if (!edited.success) throw new Error(edited.error);
    const publish = (inputId: string, summaryMarkdown: string) => publishExecutionRunTurn({ runId: initial.runId, turnId: inputId, inputIds: [inputId],
      rawText: JSON.stringify({ summaryMarkdown }), finishedAtMs: 2, controller, controllers: host.controllers, runs: host.runs,
      parentProvider: 'claude', sendAcp: async () => {} });
    await publish('stale-input', 'Agent overwrite');
    expect(await rpc.executionRunGet!('session-1', { runId: initial.runId, includeStructured: true })).toMatchObject({
      run: { status: 'running', error: { code: 'revision_conflict' } }, latestToolResult: { summaryMarkdown: 'Manual draft' },
      structuredMeta: { payload: { summaryMarkdown: 'Manual draft' } },
    });
    await publishExecutionRunTurn({ runId: initial.runId, turnId: '', rawText: '', started: true, finishedAtMs: 2,
      controller, controllers: host.controllers, runs: host.runs, parentProvider: 'claude', sendAcp: async () => {} });
    expect(manager.get(initial.runId)?.error?.code).toBe('revision_conflict');
    const publishCurrent = async (inputId: string) => {
      const current = await scmDiffSummaryResultStore.read(scope);
      if (!current.success) throw new Error(current.error);
      await scmDiffSummaryResultStore.beginInput({ ...scope, inputId, expectedRevision: current.result.revision });
      await publish(inputId, `Reconciled ${inputId}`);
    };
    await publishCurrent('current-input');
    expect(manager.get(initial.runId)).not.toHaveProperty('error');
    expect(manager.getLatestToolResult(initial.runId)).toMatchObject({ summaryMarkdown: 'Reconciled current-input' });
    for (const code of ['execution_run_send_outcome_unknown', 'review_comment_materialization_failed']) {
      host.runs.set(initial.runId, { ...host.runs.get(initial.runId)!, error: { code, message: 'Previous operation' } });
      await publishCurrent(code);
      expect(manager.get(initial.runId)?.error?.code).toBe(code === 'execution_run_send_outcome_unknown' ? undefined : code);
    }
    });
  });
  it('persists retained review findings before transcript publication through the same signed comment owner', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200, data: { comment: commentForCreate(body), replayed: false } }));
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const };
    const runs = new Map([[initial.runId, initial]]);
    // The provider controller is an external runtime boundary; its identity scopes publication.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    const published: unknown[] = [];
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller, controllers: new Map([[initial.runId, controller]]), runs,
      rawText: JSON.stringify({ summary: 'Findings', findings }), finishedAtMs: 2, parentProvider: 'claude', reviewComments: service(),
      sendAcp: async (_provider, _message, options) => { published.push(options?.meta?.happier); },
    });
    expect(published).toMatchObject([{ kind: 'review_findings.v2', payload: {
      reviewedFingerprint: 'launch-fingerprint', commentIds: ['comment-file-finding', 'comment-global-finding'], materialization: { kind: 'complete' },
      findings: [{ comment: { id: 'comment-file-finding' } }, { comment: { id: 'comment-global-finding' } }],
    } }]);
    expect(runs.get(initial.runId)).toMatchObject({ status: 'running', latestToolResult: { materialization: { kind: 'complete' } } });
    });
  });
  it('carries persisted findings and partial materialization into the same retained narration input', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      const input = ReviewCommentCreateRequestV1Schema.parse(body);
      return input.findingId === 'global-finding'
        ? { status: 409, data: { error: 'review_comment_conflict' } }
        : { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const comparison = ScmComparisonSchema.parse({ id: 'comparison', source: { kind: 'workingTree' }, repository: { rootPath: root },
      endpoints: {}, inventory: { state: 'complete', reasons: [], files: [] } });
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      intentInput: { cwd: root, reviewedFingerprint: 'launch-fingerprint', source: comparison.source, comparison,
        sourceKey: comparison.id, metadata: { source: comparison.source, sourceKey: comparison.id }, outputs: ['walkthrough'] } };
    const runs = new Map([[initial.runId, initial]]);
    // Identity only: provider controller behavior remains outside this publisher boundary.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller, controllers: new Map([[initial.runId, controller]]), runs,
      rawText: JSON.stringify({ summary: 'Findings', findings: [findings[0], { ...findings[1], filePath: 'missing.ts' }] }),
      finishedAtMs: 2, parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {},
      admitNextInput: async () => ({ status: 'accepted' }),
    });
    expect(runs.get(initial.runId)).toMatchObject({ status: 'running', intentInput: { reviewNarration: {
      reviewStatus: 'failed',
      reviewFindings: [{ reviewOutcome: 'partial', commentIds: ['comment-file-finding'], materialization: { kind: 'partial' },
        findings: [{ comment: { id: 'comment-file-finding' } }, { id: 'global-finding' }] }],
      provenance: { reviewedRuns: [{ runId: initial.runId, status: 'failed', hasOutput: true, reviewOutcome: 'partial' }] },
    } } });
    expect(runs.get(initial.runId)?.intentInput).not.toHaveProperty('reviewStatus');
    });
  });
  it('admits review narration without an admission publication and retains the original review receipts', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200, data: { comment: commentForCreate(body), replayed: false } }));
    const comparison = ScmComparisonSchema.parse({ id: 'receipt-comparison', source: { kind: 'workingTree' },
      repository: { rootPath: root }, endpoints: {}, inventory: { state: 'complete', reasons: [], files: [] } });
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const,
      intentInput: { cwd: root, reviewedFingerprint: 'launch-fingerprint', comparison, comparisonId: comparison.id,
        source: comparison.source, sourceKey: comparison.id, metadata: { source: comparison.source, sourceKey: comparison.id }, outputs: ['walkthrough'] } };
    const runs = new Map([[initial.runId, initial]]);
    // The native controller and HTTP service are genuine external boundaries; both profiles and publishers remain real.
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    const controllers = new Map([[initial.runId, controller]]);
    let nextLocalId = '';
    const publications: unknown[] = [];
    await expect(publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller, controllers, runs,
      rawText: JSON.stringify({ summary: 'Findings', findings }), finishedAtMs: 2, parentProvider: 'claude',
      reviewComments: service(), sendAcp: async (_provider, message) => { publications.push(message); },
      admitNextInput: async (input) => { nextLocalId = input.localId; return { status: 'accepted' }; },
    })).resolves.toBe(true);
    expect(nextLocalId).not.toBe('');
    expect(publications).toHaveLength(1);
    expect(runs.get(initial.runId)?.latestToolResult).toMatchObject({ commentIds: ['comment-file-finding', 'comment-global-finding'] });
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'walkthrough-turn', inputIds: [nextLocalId],
      controller, controllers, runs, rawText: JSON.stringify({ walkthrough: { title: 'Reading', intro: '', stops: [], otherChangeRefs: [] } }),
      finishedAtMs: 3, parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {},
    });
    expect(runs.get(initial.runId)?.latestToolResult).toMatchObject({ producer: { kind: 'review', reviewedRuns: [{
      runId: initial.runId, reviewedFingerprint: 'launch-fingerprint',
      commentIds: ['comment-file-finding', 'comment-global-finding'], materialization: { kind: 'complete' },
    }] } });
    });
  });
  it('persists valid findings from a failed retained review without claiming a complete review', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200, data: { comment: commentForCreate(body), replayed: false } }));
    const initial = { ...run(), runClass: 'long_lived' as const, retentionPolicy: 'resumable' as const };
    const runs = new Map([[initial.runId, initial]]);
    const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
    await publishExecutionRunTurn({ runId: initial.runId, turnId: 'failed-review', controller, controllers: new Map([[initial.runId, controller]]), runs,
      rawText: JSON.stringify({ status: 'failed', summary: 'Incomplete review', findings }), finishedAtMs: 2,
      parentProvider: 'claude', reviewComments: service(), sendAcp: async () => {},
    });
    expect(runs.get(initial.runId)).toMatchObject({ status: 'running', structuredMeta: { payload: {
      reviewOutcome: 'failed', materialization: { kind: 'complete' }, commentIds: ['comment-file-finding', 'comment-global-finding'],
      perEngineOutcome: [{ key: initial.backendId, runId: initial.runId, outcome: 'failed' }],
    } }, latestToolResult: { status: 'failed', perEngineOutcome: [{ key: initial.backendId, runId: initial.runId, outcome: 'failed' }] } });
    });
  });
  it('keeps an admitted Workflow identity in private exact-daemon transport context, not request JSON', async () => {
    return runWithScmAccountScope('account', async () => {
    let observed = false;
    const token = `fixture.${Buffer.from(JSON.stringify({ sub: 'account' })).toString('base64url')}.signature`;
    const deps = createCliActionDeps({
      sessionId: 'cli-global', token, credentials: { token, encryption: null }, mode: 'plain', ctx: null,
      // The direct daemon invocation is the process transport boundary.
      machineActionDirectTargetTransport: { machineId: 'machine-1', invoke: async (_method, request, options) => {
        observed = true;
        expect(request).not.toHaveProperty('workflowRunId');
        expect(options).toMatchObject({ executionRunWorkflowRunId: 'workflow-1', executionRunWorkflowScope: workflowScope,
          localActionContext: { executionRunWorkflowScope: workflowScope } });
        return { ok: true, runId: 'review-run' };
      } },
    });
    const workflowScope = { actionRequestId: 'workflow-1/invocation-1/0', invocationId: 'invocation-1',
      sessions: [{ serverId: 'home', sessionId: 'target-B' }] };
    await deps.executionRunStart(null, { intent: 'review' }, { exactMachineId: 'machine-1', workflowRunId: 'workflow-1', workflowScope });
    expect(observed).toBe(true);
    });
  });
  it('does not infer user acceptance from an automatically opened comment', () => {
    return runWithScmAccountScope('account', () => {
    const comment = commentForCreate({ workspace, sessionId: 'session-1', runId: 'review-run', findingId: 'file-finding', anchor: { kind: 'finding', runId: 'review-run', findingId: 'file-finding' }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: 'fixture' }, 'open');
    expect(projectReviewRunTriage([comment])).toEqual({ findings: [] });
    });
  });

  it.each([{ filePath: 'missing.ts' }, { filePath: 'a.ts', startLine: 999 }])('keeps an unanchorable finding reachable without claiming exact code: %j', async (location) => {
    return runWithScmAccountScope('account', async () => {
    const requests: unknown[] = [];
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      requests.push(body);
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const result = await service().materialize({ run: run(), findings: [{ ...findings[0], ...location }], reviewedFingerprint: null });
    expect(result).toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding'], failures: [] });
    expect(requests).toMatchObject([{ anchor: { kind: 'finding', runId: 'review-run', findingId: 'file-finding' }, snapshot: { kind: 'none' } }]);
    });
  });
  it('records a live run\'s triage only in ReviewComment and never rewrites or re-publishes the review result', async () => {
    return runWithScmAccountScope('account', async () => {
    const created = commentForCreate({ workspace, sessionId: 'session-1', runId: 'review-run', engineId: 'claude', findingId: 'file-finding', anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'Reject invalid input.', clientMutationId: 'fixture' }, 'proposed');
    vi.mocked(axios.get).mockImplementation(async url => ({ status: 200, data: String(url).endsWith('/v1/reviews/comments')
      ? { items: [plainStoredComment(created)], cursor: null } : { comment: plainStoredComment(created) } }));
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      const request = ReviewCommentTransitionRequestV1Schema.parse({ ...(body as object), commentId: created.id });
      expect(request).toMatchObject({ expectedState: 'proposed', toState: 'open', reviewTriageStatus: 'accept' });
      return { status: 200, data: { comment: { ...created, state: 'open', reviewTriageStatus: 'accept', serverRevision: 4 } } };
    });
    const payload = { runRef: { runId: 'review-run', callId: 'review-call', backendId: 'claude' }, summary: 'Findings', overviewMarkdown: 'Findings', findings: [{ ...findings[0], comment: { id: created.id, state: 'proposed' as const, serverRevision: 3, workspace } }], questions: [], assumptions: [], generatedAtMs: 2 };
    const live = { ...run(), status: 'succeeded' as const, structuredMeta: { kind: 'review_findings.v2' as const, payload } };
    const runs = new Map([[live.runId, live]]);
    const committed: unknown[] = [];
    const result = await applyExecutionRunAction({
      runId: live.runId, params: { actionId: 'review.triage', input: { findings: [{ id: 'file-finding', status: 'accept' }] } },
      runs, controllers: new Map(), voiceAgentManager: {} as never, startRun: async () => { throw new Error('not started'); },
      enqueueCommittedAcp: async (_provider, body) => { committed.push(body); return { persisted: true, delivered: true }; },
      parentProvider: 'claude', reviewComments: service(),
    });
    expect(result).toMatchObject({ ok: true, result: { triage: { findings: [{ id: 'file-finding', status: 'accept' }] }, commentIds: [created.id] } });
    expect(runs.get(live.runId)?.structuredMeta).toEqual(live.structuredMeta);
    expect((runs.get(live.runId)?.structuredMeta?.payload as { triage?: unknown }).triage).toBeUndefined();
    expect(committed).toEqual([]);
    });
  });
  it('uses the live host Agent principal through real tool dispatch and signed HTTP, never input identity', async () => {
    return runWithScmAccountScope('account', async () => {
    const execute = transport();
    // Unreached network/RPC ports are omitted from this boundary fixture.
    const executor = createActionExecutor({ reviewCommentAction: async (args) => execute(args.actionId, args.input, {
      ...(args.reviewCommentPrincipal ? { principal: args.reviewCommentPrincipal } : {}),
    }) } as ActionExecutorDeps);
    vi.mocked(axios.get).mockImplementation(async (_url, config) => {
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal.actor).toEqual({ kind: 'agent', agentId: 'claude', sessionId: 'session-1' });
      expect(config?.params).toMatchObject({ sessionId: 'session-1' });
      return { status: 200, data: { items: [], cursor: null } };
    });
    const bridge = createActionToolExecutorBridge({ executor, surface: 'agent', resolveReviewCommentActor: () => ({ kind: 'agent', agentId: 'claude', sessionId: 'session-1' }) });
    expect(await bridge.executeActionByToolName('action_execute', { actionId: 'reviews.comments.list', input: { runId: 'review-run' }, agentId: 'forged' }, 'session-1')).toMatchObject({ ok: true });
    const unbound = createActionToolExecutorBridge({ executor, surface: 'agent' });
    expect(await unbound.executeActionByToolName('action_execute', { actionId: 'reviews.comments.list', input: {} }, 'session-1')).toMatchObject({ ok: false, errorCode: 'review_comment_permission_denied' });
    });
  });
  it.each(['execution', 'session'] as const)('materializes every finding with actual engine identity, launch fingerprint, snapshots and a signed host intent (%s)', async source => {
    return runWithScmAccountScope('account', async () => {
    await prepareReviewArtifact();
    const posted: unknown[] = [];
    let prepared: ReviewCommentPreparedRecordV1[] = [];
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      posted.push(body);
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal.currentIntent).toMatchObject({ kind: 'review_findings_materialization', sessionId: 'session-1',
        runId: source === 'execution' ? 'review-run' : 'workflow-1', agentId: 'claude', workspace });
      const proof = principal.proof!;
      const { signatureBase64Url, ...unsignedProof } = proof;
      expect(tweetnacl.sign.detached.verify(
        createReviewCommentPrincipalSigningInputV1({ actor: principal.actor, currentIntent: principal.currentIntent, proof: unsignedProof }),
        Buffer.from(signatureBase64Url, 'base64url'), signingKeys.publicKey,
      )).toBe(true);
      if (String(url).endsWith('/prepare')) {
        const request = ReviewCommentPrepareMutationRequestV1Schema.parse(body);
        prepared = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: 'account-1',
          actor: principal.actor, current: [], runtime: { now: () => 100,
            createId: kind => kind === 'review-comment' ? `comment-${request.mutation.actionId === 'reviews.comments.create' ? request.mutation.input.findingId : ''}` : `${kind}-1` } }).records;
        return { status: 200, data: { v: 1, receipt: 'receipt', request, records: prepared, replayed: false, failed: [] } };
      }
      const request = ReviewCommentCommitMutationRequestV1Schema.parse(body);
      return { status: 200, data: { v: 1, comments: request.records.map(record => ({ v: 1,
        structural: prepared.find(item => item.structural.id === record.commentId)!.structural,
        sensitiveEnvelope: record.sensitiveEnvelope })), replayed: false, failed: [] } };
    });

    const extensions = { 'acme.reviewer': { evidence: 'Plugin finding evidence' } };
    const result = await service().materialize({ ...(source === 'execution'
      ? { run: { ...run(), intentInput: { reviewReviewerId: 'reviewer-model-selection-2' } } }
      : { session: { sessionId: 'session-1', localInputId: 'actual-input', workflowRunId: 'workflow-1',
        stepId: 'review-step', invocationId: 'physical-invocation', agentId: 'claude', reviewerId: 'reviewer-model-selection-2' },
        workflowRunId: 'workflow-1' }), findings: findings.map(finding => ({ ...finding,
      scopeAttribution: 'pre_existing' as const, extensions, patch: '- input();\n+ validate(input);' })), review: { reviewId: 'review-1', roundOrdinal: 1 }, reviewedFingerprint: 'launch-fingerprint' });

    expect(result.failures).toEqual([]);
    expect(result).toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding', 'comment-global-finding'], engineId: 'claude' });
    expect(posted[0]).toMatchObject({ mutation: { input: { engineId: 'claude', reviewedFingerprint: 'launch-fingerprint', reviewId: 'review-1', appearance: { roundOrdinal: 1, reviewerId: 'reviewer-model-selection-2',
      runId: source === 'execution' ? 'review-run' : 'workflow-1', machineId: workspace.machineId, sessionId: 'session-1' } } } });
    if (source === 'session') expect(posted[1]).toMatchObject({ records: [{ sensitiveEnvelope: { t: 'plain', v: { content: { linkedRefs: [{ kind: 'session', id: 'session-1' }] } } } }] });
    expect(posted[0]).not.toHaveProperty('mutation.input.scopeAttribution');
    expect(posted[0]).not.toHaveProperty('mutation.input.extensions');
    expect(posted[0]).not.toHaveProperty('mutation.input.finding');
    expect(posted[1]).toMatchObject({ records: [{ sensitiveEnvelope: { t: 'plain', v: { content: { finding: {
      ...findings[0], scopeAttribution: 'pre_existing', extensions, patch: '- input();\n+ validate(input);',
    } } } } }] });
    expect(posted[1]).toMatchObject({ records: [{ sensitiveEnvelope: { t: 'plain', v: { content: { snapshot: { kind: 'text', selectedLines: ['input();'] }, scopeAttribution: 'pre_existing', extensions } } } }] });
    expect(posted[2]).toMatchObject({ mutation: { input: { findingIdentity: expect.stringMatching(/^[a-f0-9]{64}$/) } } });
    });
  });

  it('materializes automatic E2EE findings through signed authorized structure without disclosing sensitive bytes', async () => {
    return runWithScmAccountScope('account', async () => {
    const posted: unknown[] = [];
    let prepared: ReviewCommentPreparedRecordV1[] = [];
    let commitment = '';
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      posted.push(body);
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      const { signatureBase64Url, ...proof } = principal.proof!;
      expect(tweetnacl.sign.detached.verify(createReviewCommentPrincipalSigningInputV1({ actor: principal.actor,
        currentIntent: principal.currentIntent, proof }), Buffer.from(signatureBase64Url, 'base64url'), signingKeys.publicKey)).toBe(true);
      if (String(url).endsWith('/mutations/prepare')) {
        const request = ReviewCommentPrepareMutationRequestV1Schema.parse(body);
        commitment = request.contentCommitment;
        prepared = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: 'account-1',
          actor: principal.actor, current: [], runtime: { now: () => 100,
            createId: (kind) => kind === 'review-comment' ? 'comment-file-finding' : `${kind}-1` } }).records;
        expect(principal.currentIntent).toMatchObject({ kind: 'review_findings_materialization', effectBodySha256Base64Url: commitment });
        return { status: 200, data: { v: 1, receipt: 'receipt-1', request, records: prepared, replayed: false, failed: [] } };
      }
      const request = ReviewCommentCommitMutationRequestV1Schema.parse(body);
      expect(principal.currentIntent?.effectBodySha256Base64Url).toBe(commitment);
      return { status: 200, data: { v: 1, comments: request.records.map((record) => ({ v: 1,
        structural: prepared.find((item) => item.structural.id === record.commentId)!.structural,
        sensitiveEnvelope: record.sensitiveEnvelope })), replayed: false, failed: [] } };
    });
    const execute = createCliReviewCommentActionExecutorFromCredentials({
      credentials: { token: 'token-1', encryption: { type: 'legacy', secret: new Uint8Array(32).fill(5) } },
      resolveAccountId: () => 'account-1',
      resolveAccountStorage: async () => ({ mode: 'e2ee', material: { type: 'legacy', secret: new Uint8Array(32).fill(5) },
        admittedWritePolicy: admitAccountWritePolicy({ mode: 'e2ee', accountScopedWriteV2At: null }) }),
      resolvePrincipalSigningContext: async () => ({
        machineId: workspace.machineId, installationId: 'installation-1',
        privateKeyBase64Url: Buffer.from(signingKeys.secretKey).toString('base64url'),
      }),
    });
    const result = await createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: individualHttpFixture(execute) })
      .materialize({ run: run(), findings: [findings[0]], reviewedFingerprint: null });
    const wire = JSON.stringify(posted);
    expect(wire).not.toContain(findings[0].summary);
    expect(wire).not.toContain('input();');
    expect(posted).toHaveLength(2);
    expect(result).toMatchObject({ status: 'materialized', commentIds: ['comment-file-finding'] });
    });
  });

  it('keeps a deduplicated ignored finding unchanged while attaching the new round at create', async () => {
    return runWithScmAccountScope('account', async () => {
      await prepareReviewArtifact();
      let roundOrdinal = 2;
      const mutationIds: string[] = [];
      const existing = { ...commentForCreate({ workspace: { machineId: 'older-machine', path: '/other-worktree' }, sessionId: 'older-session', runId: 'older-run', engineId: 'codex', findingId: 'file-finding',
        anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'Finding', clientMutationId: 'older' }, 'dismissed'),
        reviewId: 'review-1', reviewTriageStatus: 'reject' as const };
      vi.mocked(axios.post).mockImplementation(async (url, body) => {
        expect(String(url)).not.toContain('/transition');
        if (String(url).endsWith('/prepare')) {
          const request = ReviewCommentPrepareMutationRequestV1Schema.parse(body);
          expect(request).toMatchObject({ mutation: { input: { reviewId: 'review-1', appearance: { roundOrdinal, reviewerId: 'claude', machineId: workspace.machineId, sessionId: 'session-1' } } } });
          mutationIds.push(request.mutation.input.clientMutationId);
          return { status: 200, data: { v: 1, receipt: 'receipt', request, records: [{ structural: splitReviewCommentV1(existing).structural, previous: { structural: splitReviewCommentV1(existing).structural, source: { v: 1, layout: 'canonical_v1', envelope: plainStoredComment(existing).sensitiveEnvelope } } }], replayed: true, failed: [] } };
        }
        return { status: 200, data: { v: 1, comments: [plainStoredComment(existing)], replayed: true, failed: [] } };
      });
      const result = await service().materialize({ run: run(), review: { reviewId: 'review-1', roundOrdinal: 2 }, findings: [findings[0]], reviewedFingerprint: null });
      expect(result).toMatchObject({ status: 'materialized', commentIds: [existing.id], comments: [{ comment: { state: 'dismissed', serverRevision: 3 } }] });
      expect(axios.post).toHaveBeenCalledTimes(2);
      expect(vi.mocked(axios.get).mock.calls.filter(([url]) => String(url).includes('/v1/reviews/comments'))).toEqual([]);
      roundOrdinal = 3;
      expect(await service().materialize({ run: run(), review: { reviewId: 'review-1', roundOrdinal }, findings: [findings[0]], reviewedFingerprint: null })).toMatchObject({ status: 'materialized', commentIds: [existing.id] });
      expect(new Set(mutationIds).size).toBe(2);
    });
  });

  it('materializes a detached workflow review with only its admitted Workflow identity, without synthesizing a Session', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body, config) => {
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal.actor).toEqual({ kind: 'workflow', runId: 'workflow-1' });
      expect(principal.currentIntent).toMatchObject({ kind: 'review_findings_materialization', workflowRunId: 'workflow-1' });
      expect(principal.currentIntent).not.toHaveProperty('sessionId');
      expect(body).not.toHaveProperty('sessionId');
      return { status: 200, data: { comment: { ...commentForCreate(body), author: principal.actor }, replayed: false } };
    });
    expect(await service().materialize({ run: { ...run(), sessionId: null }, findings: [findings[1]], reviewedFingerprint: null, workflowRunId: 'workflow-1' })).toMatchObject({ status: 'materialized', commentIds: ['comment-global-finding'] });
    });
  });

  it('preserves defer under same-state CAS after the run is evicted, and propagates a real HTTP CAS conflict', async () => {
    return runWithScmAccountScope('account', async () => {
    // A fresh host has no in-memory Run; durable references must remain usable.
    const bridge = new ExecutionRunHostBridge({ parentProvider: 'claude', cwd: root, sendAcp: async () => {}, reviewComments: service() });
    const created = commentForCreate({ workspace, sessionId: 'session-1', runId: 'review-run', engineId: 'claude', findingId: 'file-finding', anchor: { kind: 'file', filePath: 'a.ts' }, snapshot: { kind: 'none', capturedAt: 1 }, body: 'Reject invalid input.', clientMutationId: 'fixture' }, 'open');
    vi.mocked(axios.get).mockImplementation(async url => ({ status: 200, data: String(url).endsWith('/v1/reviews/comments')
      ? { items: [plainStoredComment(created)], cursor: null } : { comment: plainStoredComment(created) } }));
    vi.mocked(axios.post).mockImplementation(async (_url, body, config) => {
      if (!body || typeof body !== 'object') throw new Error('Missing transition body');
      const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(String(config?.headers?.[REVIEW_COMMENT_PRINCIPAL_HEADER_V1]), 'base64url').toString('utf8')));
      expect(principal.actor).toEqual({ kind: 'agent', agentId: 'claude', sessionId: 'session-1' });
      const request = ReviewCommentTransitionRequestV1Schema.parse({ ...body, commentId: created.id });
      expect(request).toMatchObject({ expectedState: 'open', expectedServerRevision: 3, toState: 'open', reviewTriageStatus: 'defer' });
      return { status: 200, data: { comment: { ...created, reviewTriageStatus: 'defer', serverRevision: 4 } } };
    });
    expect(await bridge.applyAction('review-run', { actionId: 'review.triage', input: { findings: [{ id: 'file-finding', commentId: created.id, status: 'defer' }] } })).toMatchObject({ ok: true, result: { triage: { findings: [{ id: 'file-finding', status: 'defer' }] } } });
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      if (!body || typeof body !== 'object') throw new Error('Missing transition body');
      expect(ReviewCommentTransitionRequestV1Schema.parse({ ...body, commentId: created.id })).toMatchObject({ toState: 'dismissed', expectedServerRevision: 3, reviewTriageStatus: 'reject', reason: 'Not reachable.' });
      return { status: 409, data: { ok: false, errorCode: 'review_comment_conflict', error: 'The finding changed before triage could be saved.',
        requestId: 'triage-conflict-request', failureCause: { phase: 'review.comments.transition', errorClass: 'HttpStatusError', errorCode: 'review_comment_conflict', httpStatus: 409 } } };
    });
    expect(await bridge.applyAction('review-run', { actionId: 'review.triage', input: { findings: [{ id: 'file-finding', commentId: created.id, status: 'reject', comment: 'Not reachable.' }] } })).toMatchObject({ ok: false, errorCode: 'review_comment_conflict',
      error: 'The finding changed before triage could be saved.', requestId: 'triage-conflict-request',
      failureCause: { phase: 'review.comments.transition', errorCode: 'review_comment_conflict', httpStatus: 409 } });
    });
  });

  it('keeps terminal success unobservable until canonical materialization completes', async () => {
    return runWithScmAccountScope('account', async () => {
    let release!: () => void;
    let observedRequest!: () => void;
    const requested = new Promise<void>((resolve) => { observedRequest = resolve; });
    const pending = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(axios.post).mockImplementation(async (_url, body) => {
      observedRequest();
      await pending;
      return { status: 200, data: { comment: commentForCreate(body), replayed: false } };
    });
    const initial = run();
    const runs = new Map([[initial.runId, initial]]);
    const comments = service();
    const published: unknown[] = [];
    const finished = finishExecutionRun({
      runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2 }, toolResult: { output: { findings } },
      structuredMeta: { kind: 'review_findings.v2', payload: { runRef: { runId: initial.runId, callId: initial.callId, backendId: 'claude' }, summary: 'Findings', overviewMarkdown: 'Findings', findings, questions: [], assumptions: [], generatedAtMs: 2 } },
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude',
      sendAcp: async (_provider, message) => { published.push(message); },
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites,
      reviewComments: comments,
    });
    await requested;
    expect(runs.get(initial.runId)?.status).toBe('running');
    expect(published).toEqual([]);
    release();
    await finished;
    expect(runs.get(initial.runId)).toMatchObject({ status: 'succeeded', latestToolResult: { commentIds: ['comment-file-finding', 'comment-global-finding'], reviewedFingerprint: 'launch-fingerprint', materialization: { kind: 'complete' } } });
    expect(runs.get(initial.runId)?.structuredMeta?.payload).toMatchObject({ findings: [{ comment: { id: 'comment-file-finding', state: 'proposed', serverRevision: 3 } }, { comment: { id: 'comment-global-finding' } }] });
    expect(published).toEqual([expect.objectContaining({ type: 'tool-result', output: expect.objectContaining({ reviewedFingerprint: 'launch-fingerprint', commentIds: ['comment-file-finding', 'comment-global-finding'] }) })]);
    });
  });

  it.each(['launch-fingerprint', null])('retains launch fingerprint %s when invalid findings prevent review success', async (reviewedFingerprint) => {
    return runWithScmAccountScope('account', async () => {
    const initial = { ...run(), intentInput: { reviewedFingerprint } };
    const runs = new Map([[initial.runId, initial]]);
    await finishExecutionRun({
      runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2 }, toolResult: { output: 'Not structured' },
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: service(),
    });
    expect(runs.get(initial.runId)).toMatchObject({ status: 'failed', error: { code: 'review_comment_materialization_failed' }, latestToolResult: { reviewedFingerprint, commentIds: [] } });
    expect(axios.post).not.toHaveBeenCalled();
    });
  });
  it('rejects finding attribution to a different Run before persisting comments', async () => {
    return runWithScmAccountScope('account', async () => {
    vi.mocked(axios.post).mockImplementation(async (_url, body) => ({ status: 200, data: { comment: commentForCreate(body), replayed: false } }));
    const initial = run();
    const runs = new Map([[initial.runId, initial]]);
    await finishExecutionRun({ runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2 }, toolResult: { output: { findings } },
      structuredMeta: { kind: 'review_findings.v2', payload: { runRef: { runId: 'foreign-run', callId: initial.callId, backendId: initial.backendId },
        summary: 'Findings', overviewMarkdown: 'Findings', findings, questions: [], assumptions: [], generatedAtMs: 2 } },
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: service() });
    expect(runs.get(initial.runId)).toMatchObject({ status: 'failed', latestToolResult: { materialization: { errorCode: 'review_findings_invalid' } } });
    expect(axios.post).not.toHaveBeenCalled();
    });
  });
  it('retains a strict walkthrough envelope when a review narrator is terminalized', async () => {
    return runWithScmAccountScope('account', async () => {
    const initial = run();
    const comparison = ScmComparisonSchema.parse({ id: 'comparison', source: { kind: 'workingTree' },
      repository: { rootPath: root }, endpoints: {}, inventory: { state: 'complete', reasons: [], files: [] } });
    const output = ScmDiffSummaryGenerateOutputSchema.parse({ success: true, sourceKey: comparison.id, comparison,
      metadata: { source: comparison.source, sourceKey: comparison.id }, requestedOutputs: ['walkthrough'],
      analysis: { suppliedChangeRefs: [], analysedChangeRefs: [], remainingChangeRefs: [] },
      outputs: { walkthrough: { state: 'complete', value: { title: 'Explanation', intro: '', stops: [], otherChangeRefs: [] } } } });
    const runs = new Map([[initial.runId, initial]]);
    await finishExecutionRun({ runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2 },
      toolResult: { output }, structuredMeta: { kind: 'scm_diff_summary.v1', payload: output }, runs, controllers: new Map(),
      budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: service() });
    expect(runs.get(initial.runId)).toMatchObject({ status: 'succeeded', latestToolResult: output });
    expect(ScmDiffSummaryGenerateOutputSchema.safeParse(runs.get(initial.runId)?.latestToolResult).success).toBe(true);
    expect(axios.post).not.toHaveBeenCalled();
    });
  });

  it.each([
    { delivery: 'attached retained turn', attached: true, settlementFails: false },
    { delivery: 'detached bounded completion', attached: false, settlementFails: false },
    { delivery: 'detached bounded completion with a refused Review settlement', attached: false, settlementFails: true },
  ])(
    'preserves saved findings and the typed failure after a partial publication on the $delivery',
    async ({ attached, settlementFails }) => {
    return runWithScmAccountScope('account', async () => {
    const boundary = createPlainAccountArtifactHttpBoundary();
    const createRecords = () => createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
      createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' }),
    ));
    const records = createRecords();
    const { reviewRound } = await records.start({ reviewId: 'partial-publication-review', title: 'Review',
      subjectKind: 'comparison', sourceKind: 'direct', reviewerIds: ['claude'], startedAt: 1 });
    const postArtifact = boundary.writes.getMockImplementation();
    if (!postArtifact) throw new Error('Artifact HTTP fixture must acknowledge writes');
    const prepared = new Map<string, ReviewCommentPreparedRecordV1[]>();
    vi.mocked(axios.post).mockImplementation(async (url, body, config) => {
      const path = new URL(url).pathname;
      if (path === `/v1/artifacts/${reviewRound.reviewId}` && settlementFails) {
        return { status: 403, data: { error: 'Forbidden' } };
      }
      if (path === '/v1/artifacts' || path === `/v1/artifacts/${reviewRound.reviewId}`) return postArtifact(url, body, config);
      if (path !== '/v1/reviews/comments/mutations/prepareBatch' && path !== '/v1/reviews/comments/mutations/commitBatch') {
        throw new Error('Unexpected finding publication request: ' + path);
      }
      const items = (body as { items: { input: unknown; principalHeader: string }[] }).items;
      return { status: 200, data: { items: items.map(({ input, principalHeader }) => {
        if (path === '/v1/reviews/comments/mutations/prepareBatch') {
          const request = ReviewCommentPrepareMutationRequestV1Schema.parse(input);
          if (request.mutation.actionId !== 'reviews.comments.create') throw new Error('Expected a create mutation');
          if (request.mutation.input.findingId === 'global-finding') return { ok: false, errorCode: 'review_comment_conflict',
            error: 'The finding changed before it could be saved.', requestId: 'materialization-conflict-request',
            failureCause: { phase: 'review.comments.create', errorClass: 'HttpStatusError', errorCode: 'review_comment_conflict', httpStatus: 409 } };
          const principal = ReviewCommentPrincipalHeaderV1Schema.parse(JSON.parse(Buffer.from(principalHeader, 'base64url').toString('utf8')));
          const records = deriveReviewCommentStructuralMutationV1({ mutation: request.mutation, accountId: 'account-1', actor: principal.actor,
            current: [], runtime: { now: () => 1, createId: () => 'comment-file-finding' } }).records;
          prepared.set('materialization-receipt', records);
          return { ok: true, value: { v: 1, receipt: 'materialization-receipt', request, records, replayed: false, failed: [] } };
        }
        const request = ReviewCommentCommitMutationRequestV1Schema.parse(input);
        return { ok: true, value: { v: 1, comments: request.records.map(record => ({ v: 1,
          structural: prepared.get(request.receipt)!.find(item => item.structural.id === record.commentId)!.structural,
          sensitiveEnvelope: record.sensitiveEnvelope })), replayed: false, failed: [] } };
      }) } };
    });
    const initial: ExecutionRunState = { ...run(), sessionId: attached ? 'session-1' : null,
      runClass: attached ? 'long_lived' : 'bounded', retentionPolicy: attached ? 'resumable' : 'ephemeral',
      intentInput: { reviewedFingerprint: 'launch-fingerprint', reviewReviewerId: 'claude', reviewRound, reviewRoundSettlement: 'execution' },
    };
    const runs = new Map([[initial.runId, initial]]);
    const reviewComments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(true), reviewRecords: records });
    const output = { reviewOutcome: 'complete' as const, summary: 'Findings', overviewMarkdown: 'Findings',
      findings, questions: [], assumptions: [] };
    if (attached) {
      // Only the native provider is substituted. The retained publisher receives its real output.
      const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
      await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller,
        controllers: new Map([[initial.runId, controller]]), runs, rawText: JSON.stringify(output),
        finishedAtMs: 2, parentProvider: 'claude', reviewComments, sendAcp: async () => {} });
    } else {
      const completion = finishExecutionRun({
        runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2, summary: output.summary }, toolResult: { output },
        structuredMeta: { kind: 'review_findings.v2', payload: { ...output,
          runRef: { runId: initial.runId, callId: initial.callId, backendId: 'claude' }, generatedAtMs: 2 } },
        runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
        enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments,
      });
      if (settlementFails) await expect(completion).rejects.toMatchObject({ code: 'update_failed' });
      else await completion;
    }
    expect(runs.get(initial.runId)).toMatchObject({
      status: attached ? 'running' : 'failed', error: { code: 'review_comment_materialization_failed' }, latestToolResult: {
      reviewedFingerprint: 'launch-fingerprint', commentIds: ['comment-file-finding'],
      materialization: { kind: 'partial' }, materializationFailures: [{ findingId: 'global-finding', errorCode: 'review_comment_conflict',
        error: 'The finding changed before it could be saved.', requestId: 'materialization-conflict-request',
        failureCause: { phase: 'review.comments.create', errorCode: 'review_comment_conflict', httpStatus: 409 } }],
    } });

    if (settlementFails) {
      expect((await readRetainedExecutionRunRecord(initial.runId))?.state).toMatchObject({
        status: 'failed', summary: output.summary, error: { code: 'review_comment_materialization_failed' },
        latestToolResult: { commentIds: ['comment-file-finding'], materialization: { kind: 'partial' } },
      });
      return;
    }
    // A new reader opens the saved Artifact instead of using the writer's in-memory Run.
    expect((await createRecords().read(reviewRound.reviewId))?.rounds[0]).toMatchObject({
      state: 'failed',
      reviewerOutcomes: [{ reviewerId: 'claude', runId: initial.runId, outcome: 'failed',
        reason: { run: 'failed', materialization: 'partial' } }],
    });
    });
  });

  it.each([503, 403])('settles an ended direct Review only if its opening failure (HTTP %s) is transient', async status => {
    await runWithScmAccountScope('account', async () => {
      const boundary = createPlainAccountArtifactHttpBoundary();
      const openRecords = () => createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
        createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' }),
      ));
      const records = openRecords();
      const reviewId = 'direct-review-finish';
      const reviewerId = 'reviewer-1';
      const { reviewRound, updateHandle } = await records.start({ reviewId, title: 'Review',
        subjectKind: 'comparison', sourceKind: 'direct', reviewerIds: [reviewerId], startedAt: 1 });
      const initial: ExecutionRunState = { ...run(), sessionId: null,
        intentInput: { reviewReviewerId: reviewerId, reviewRound, reviewRoundSettlement: 'execution' },
      };
      await records.linkExecutionRun({ ...reviewRound, updateHandle,
        run: { kind: 'execution', runId: initial.runId, machineId: workspace.machineId } });

      const get = vi.mocked(axios.get).getMockImplementation()!;
      let interrupted = false;
      vi.mocked(axios.get).mockImplementation(async (url, config) => {
        if (!interrupted && url.endsWith(`/v1/artifacts/${reviewId}`)) {
          interrupted = true;
          return { status, data: {} };
        }
        return get(url, config);
      });

      const reviewComments = createReviewRunCommentService({
        cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records,
      });
      const output = { reviewOutcome: 'complete' as const, summary: 'Nothing to change.', overviewMarkdown: 'Nothing to change.',
        findings: [], questions: [], assumptions: [] };
      await finishExecutionRun({
        runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2, summary: output.summary }, toolResult: { output },
        structuredMeta: { kind: 'review_findings.v2', payload: { ...output,
          runRef: { runId: initial.runId, callId: initial.callId, backendId: initial.backendId }, generatedAtMs: 2 } },
        runs: new Map([[initial.runId, initial]]), controllers: new Map(), budgetRegistry: null, parentProvider: DEFAULT_AGENT_ID,
        sendAcp: async () => {}, enqueueMarkerWrite: async (_runId, write) => { await write(); },
        terminalMarkerWritePromises: terminalWrites, reviewComments,
      });

      expect(interrupted).toBe(true);
      expect((await readRetainedExecutionRunRecord(initial.runId))?.state.status).toBe('succeeded');
      const expectedState = status === 503 ? 'completed' : 'running';
      expect((await openRecords().read(reviewId))?.rounds[0]?.state).toBe(expectedState);
      expect(boundary.rows.get(reviewId)?.reviewMetadata).toMatchObject({ state: expectedState });
    });
  });

  it.each<Readonly<{ name: string; state: 'failed' | 'running'; run: Partial<ExecutionRunState>; settledBy?: 'workflow' }>>([
    { name: 'its own', state: 'failed', run: { admittedAccountId: 'account' } },
    { name: 'another person\'s', state: 'running', run: { admittedAccountId: 'other-account' } },
    { name: 'a refused', state: 'running', run: { admittedAccountId: 'account', installedReviewCustody: 'refused' } },
    { name: 'a Workflow\'s', state: 'running', run: { admittedAccountId: 'account' }, settledBy: 'workflow' },
  ])('ends $name Review round as $state after the computer lost its reviewer', async ({ state, run: identity, settledBy }) => {
    await runWithScmAccountScope('account', async () => {
      const boundary = createPlainAccountArtifactHttpBoundary();
      const records = createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
        createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' }),
      ));
      const reviewId = 'lost-host-review';
      const { reviewRound, updateHandle } = await records.start({ reviewId, title: 'Review',
        subjectKind: 'comparison', sourceKind: 'direct', reviewerIds: ['reviewer-1'], startedAt: 1 });
      const initial: ExecutionRunState = { ...run(), runId: 'lost-host-run', sessionId: null, ...identity,
        intentInput: { reviewReviewerId: 'reviewer-1', reviewRound, ...(settledBy ? {} : { reviewRoundSettlement: 'execution' }) } };
      await records.linkExecutionRun({ ...reviewRound, updateHandle,
        run: { kind: 'execution', runId: initial.runId, machineId: workspace.machineId } });
      await writeExecutionRunActivityMarker({
        runId: initial.runId, nowMs: 10, opts: { force: true }, runs: new Map([[initial.runId, initial]]), controllers: new Map(),
        enqueueMarkerWrite: async (_id, write) => { await write(); },
      });
      // The daemon's own sweep can record the loss before anything asks for the Run.
      await gcExecutionRunMarkers({ nowMs: 20, terminalTtlMs: 100, isPidAlive: () => false, isPidSafeHappyProcess: () => false });

      const settled: string[] = [];
      const reviewComments = createReviewRunCommentService({
        cwd: root, scope: { workspace }, execute: transport(),
        reviewRecords: { ...records, settle: async input => { settled.push(input.reviewId); return await records.settle(input); } },
      });
      const restarted = new ExecutionRunHostBridge({ parentProvider: DEFAULT_AGENT_ID, cwd: root, sendAcp: async () => {},
        runtimeAccountId: 'account', reviewComments });
      onTestFinished(async () => { await restarted.dispose(); });
      await restarted.recoverRetainedRuns();
      await restarted.recoverRetainedRuns();
      expect(restarted.getPublic(initial.runId)).toMatchObject({ status: 'failed', error: { code: 'execution_run_host_lost' } });
      expect(settled).toEqual(state === 'failed' ? [reviewId] : []);
      await vi.waitFor(() => expect(boundary.rows.get(reviewId)?.reviewMetadata).toMatchObject({ state }));
    });
  });

  it.each([{ found: 'before its findings were saved', savedBefore: false }, { found: 'after its findings were saved and the file changed', savedBefore: true }])(
    'stores the findings and ends the round of a Review whose computer was lost $found', async ({ savedBefore }) => {
    await runWithScmAccountScope('account', async () => {
      const places: ReviewCommentCreateRequestV1[] = [];
      // Home's comment store is the network boundary.
      const execute: ReviewCommentActionExecutor = Object.assign(async (actionId: string) => {
        if (actionId !== 'reviews.comments.list') throw new Error('Only the batch and the list are used');
        return { items: places.map(input => commentForCreate(input)), cursor: null };
      }, {
        createBatch: async (items: Parameters<NonNullable<ReviewCommentActionExecutor['createBatch']>>[0]) =>
          items.map(({ input }) => {
            places.push(input);
            return savedBefore ? { ok: false as const, errorCode: 'review_comment_idempotency_conflict' }
              : { ok: true as const, comment: commentForCreate(input), replayed: false };
          }) });
      const records = createInMemoryReviewRecordPortV1();
      const reviewId = 'answered-host-review';
      const { reviewRound, updateHandle } = await records.start({ reviewId, title: 'Review',
        subjectKind: 'comparison', sourceKind: 'direct', reviewerIds: ['reviewer-1'], startedAt: 1 });
      const initial: ExecutionRunState = { ...run(), runId: 'answered-host-run', admittedAccountId: 'account',
        intentInput: { reviewReviewerId: 'reviewer-1', reviewRound, reviewRoundSettlement: 'execution' } };
      await records.linkExecutionRun({ ...reviewRound, updateHandle,
        run: { kind: 'execution', runId: initial.runId, machineId: workspace.machineId, sessionId: initial.sessionId! } });
      const answer = buildReviewFindingsV2Payload({ runId: initial.runId, callId: initial.callId, backendId: initial.backendId,
        summary: 'Two things to change.', findings, generatedAtMs: 2 });
      const answered: ExecutionRunState = { ...initial, finishedAtMs: 2, summary: answer.summary, launch: { cwd: root },
        structuredMeta: { kind: 'review_findings.v2', payload: answer }, latestToolResult: { status: 'succeeded', summary: answer.summary } };
      await writeExecutionRunActivityMarker({
        runId: initial.runId, nowMs: 10, opts: { force: true }, runs: new Map([[initial.runId, answered]]), controllers: new Map(),
        enqueueMarkerWrite: async (_id, write) => { await write(); },
      });
      await gcExecutionRunMarkers({ nowMs: 20, terminalTtlMs: 100, isPidAlive: () => false, isPidSafeHappyProcess: () => false });

      const recover = async () => {
        const reviewComments = createReviewRunCommentService({ cwd: tmpdir(), scope: { workspace }, execute, reviewRecords: records });
        const materialize = vi.spyOn(reviewComments, 'materialize');
        const restarted = new ExecutionRunHostBridge({ parentProvider: DEFAULT_AGENT_ID, cwd: tmpdir(), sendAcp: async () => {},
          runtimeAccountId: 'account', reviewComments });
        onTestFinished(async () => { await restarted.dispose(); });
        await restarted.recoverRetainedRuns();
        return { restarted, materialize };
      };
      const first = await recover();
      await vi.waitFor(async () => expect((await readRetainedExecutionRunRecord(initial.runId))?.state).toMatchObject({
        status: 'succeeded', summary: 'Two things to change.',
        structuredMeta: { payload: { materialization: { kind: 'complete' }, findings: findings.map(() => ({ comment: { reviewId } })) } } }));
      expect(first.restarted.getPublic(initial.runId)).toMatchObject({ status: 'succeeded' });
      expect((await records.read(reviewId))?.rounds[0]).toMatchObject({ state: 'completed', summary: 'Two things to change.',
        reviewerOutcomes: [{ runId: initial.runId, outcome: 'completed' }] });
      // The place is read in the reviewer's folder, not in that of the host that found the answer.
      expect(places[0]).toMatchObject({ workspace: { path: root }, anchor: { kind: 'line', filePath: 'a.ts', line: 1 }, snapshot: { selectedLines: ['input();'] } });
      // The next start of the computer finds them stored.
      const second = await recover();
      expect(second.restarted.getPublic(initial.runId)).toMatchObject({ status: 'succeeded' });
      expect(second.materialize).not.toHaveBeenCalled();
    });
  });

  it.each([{ kind: 'kept', attached: true }, { kind: 'one-task', attached: false }])(
    'keeps the finished answer of a $kind review whose Review record is refused', async ({ attached }) => {
    return runWithScmAccountScope('account', async () => {
    const boundary = createPlainAccountArtifactHttpBoundary();
    const records = createReviewRecordPortV1(createAcknowledgedAccountArtifactTransport(
      createAccountArtifactStore({ credentials: boundary.credentials, getAccountEncryptionMode: async () => 'plain' }),
    ));
    const { reviewRound } = await records.start({ reviewId: 'refused-record-review', title: 'Review',
      subjectKind: 'comparison', sourceKind: 'direct', reviewerIds: ['claude'], startedAt: 1 });
    vi.mocked(axios.post).mockImplementation(async () => ({ status: 403, data: { error: 'Forbidden' } }));
    const initial: ExecutionRunState = { ...run(), sessionId: attached ? 'session-1' : null,
      runClass: attached ? 'long_lived' : 'bounded', retentionPolicy: attached ? 'resumable' : 'ephemeral',
      intentInput: { reviewReviewerId: 'claude', reviewRound, reviewRoundSettlement: 'execution' },
    };
    const runs = new Map([[initial.runId, initial]]);
    const reviewComments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute: transport(), reviewRecords: records });
    const output = { reviewOutcome: 'complete' as const, summary: 'Nothing to change.', overviewMarkdown: 'Nothing to change.',
      findings: [], questions: [], assumptions: [] };
    const written: string[] = [];
    const sendAcp: Parameters<typeof finishExecutionRun>[0]['sendAcp'] = async (_provider, body) => { written.push(body.type); };
    if (attached) {
      const controller = { kind: 'backend', controllerOccurrenceId: 'review-occurrence', cancelled: false } as ExecutionRunBackendController;
      await publishExecutionRunTurn({ runId: initial.runId, turnId: 'review-turn', controller,
        controllers: new Map([[initial.runId, controller]]), runs, rawText: JSON.stringify(output),
        finishedAtMs: 2, parentProvider: 'claude', reviewComments, sendAcp });
    } else {
      await finishExecutionRun({
        runId: initial.runId, next: { status: 'succeeded', finishedAtMs: 2, summary: output.summary }, toolResult: { output },
        structuredMeta: { kind: 'review_findings.v2', payload: { ...output,
          runRef: { runId: initial.runId, callId: initial.callId, backendId: 'claude' }, generatedAtMs: 2 } },
        runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp,
        enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments,
      });
    }
    expect(runs.get(initial.runId)).toMatchObject({ status: attached ? 'running' : 'succeeded', summary: output.summary,
      latestToolResult: { summary: output.summary }, error: { code: 'update_failed' } });
    // The answer still reaches the conversation.
    if (attached) expect(written).toEqual(['message']);
    });
  });

  it.each(['failed', 'cancelled', 'timeout'] as const)('retains the launch fingerprint on a %s review without claiming materialization', async (status) => {
    return runWithScmAccountScope('account', async () => {
    const initial = run();
    const runs = new Map([[initial.runId, initial]]);
    await finishExecutionRun({
      runId: initial.runId, next: { status, finishedAtMs: 2 }, toolResult: { output: { status, reviewedFingerprint: 'untrusted-output-fingerprint', error: { code: 'invalid_output' } } },
      runs, controllers: new Map(), budgetRegistry: null, parentProvider: 'claude', sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, write) => { await write(); }, terminalMarkerWritePromises: terminalWrites, reviewComments: service(),
    });
    expect(runs.get(initial.runId)).toMatchObject({ status, latestToolResult: { reviewedFingerprint: 'launch-fingerprint', error: { code: 'invalid_output' } } });
    expect(axios.post).not.toHaveBeenCalled();
    });
  });
});

it.each([
  { name: 'streamed CodeRabbit findings', engine: 'coderabbit', coverage: 'partial' },
  { name: 'a complete Agent document', engine: 'agent', coverage: 'complete' },
  { name: 'an incomplete document', engine: 'agent', coverage: undefined },
  { name: 'streamed findings with a refused write', engine: 'coderabbit', coverage: 'failed' },
] as const)('stops a Review with $name', async ({ engine, coverage }) => runWithScmAccountScope('account', async () => {
  const records = createInMemoryReviewRecordPortV1();
  const { reviewRound } = await records.start({ reviewId: 'stopped-review', title: 'Review', subjectKind: 'repository',
    sourceKind: 'direct', reviewerIds: [engine], startedAt: 1 });
  const initial = { ...run(), backendId: engine, intentInput: {
    reviewRound, reviewRoundSettlement: 'execution', reviewReviewerId: engine,
  } };
  const runs = new Map([[initial.runId, initial]]);
  const buffer = engine === 'coderabbit' ? '{"findings":[' + JSON.stringify(findings[0])
    : coverage ? JSON.stringify({ reviewOutcome: 'complete', summary: 'Finding available', findings: findings.slice(0, 1) })
    : '{"findings":[{"title":"incomplete';
  // The backend buffer is what the host received before the person pressed Stop.
  const controller = { kind: 'backend', controllerOccurrenceId: 'stopped-review', cancelled: false,
    buffer, admittedLiveInterventions: [], resolveTerminal() {}, backend: { dispose: async () => {} },
  } as unknown as ExecutionRunBackendController;
  const controllers = new Map([[initial.runId, controller]]);
  const execute: ReviewCommentActionExecutor = async () => ({ comments: [], nextCursor: null });
  const write = vi.fn<NonNullable<ReviewCommentActionExecutor['createBatch']>>(async items => items.map(({ input }) => {
    if (coverage === 'failed') return { ok: false, errorCode: 'review_comment_permission_denied' };
    return { ok: true, comment: commentForCreate(input), replayed: false };
  }));
  execute.createBatch = write;
  const reviewComments = createReviewRunCommentService({ cwd: root, scope: { workspace }, execute, reviewRecords: records });
  await expect(stopExecutionRun({ runId: initial.runId, runs, controllers, voiceAgentManager: null as never, getNowMs: () => 2,
    finishRun: async (runId, next, toolResult) => { await finishExecutionRun({
      runId, next, toolResult, runs, controllers, parentProvider: DEFAULT_AGENT_ID, budgetRegistry: null, sendAcp: async () => {},
      enqueueMarkerWrite: async (_runId, persist) => { await persist(); }, terminalMarkerWritePromises: terminalWrites, reviewComments,
    }); },
  })).resolves.toMatchObject({ ok: true, status: 'cancelled' });
  const stopped = runs.get(initial.runId)!;
  expect(stopped).toMatchObject({ status: 'cancelled', latestToolResult: { status: 'cancelled', summary: 'Cancelled' } });
  expect(stopped.error).toBeUndefined();
  expect((await records.read(reviewRound.reviewId))?.rounds[0]).toMatchObject({
    state: 'cancelled', reviewerOutcomes: [{ outcome: 'cancelled',
      ...(coverage && coverage !== 'complete' ? { reason: { reviewOutcome: coverage } } : {}) }],
  });
  if (!coverage) {
    expect(write).not.toHaveBeenCalled();
    expect(stopped.structuredMeta).toBeUndefined();
    return;
  }
  expect(write).toHaveBeenCalledWith([expect.objectContaining({ input: expect.objectContaining({ findingId: 'file-finding' }) })]);
  expect(stopped.structuredMeta).toMatchObject({ payload: {
    reviewOutcome: coverage, findings: [{ id: 'file-finding' }],
    commentIds: coverage === 'failed' ? [] : ['comment-file-finding'],
  } });
  if (coverage === 'failed') expect(stopped.latestToolResult).toMatchObject({
    materialization: { kind: 'failed' },
    materializationFailures: [{ findingId: 'file-finding', errorCode: 'review_comment_permission_denied' }],
  });
}));
