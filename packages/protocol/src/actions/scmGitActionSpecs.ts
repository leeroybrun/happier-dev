import { lazyActionSpecArray } from './lazyActionSpecValue.js';
import { ScmRepositoryDiscoverRequestSchema, ScmRepositoryDiscoverResponseSchema } from '../scm/repositoryDiscovery.js';

import {
  ScmPullRequestCheckoutRequestSchema,
  ScmPullRequestCheckoutResponseSchema,
  ScmPullRequestGetRequestSchema,
  ScmPullRequestGetResponseSchema,
  ScmPullRequestListRequestSchema,
  ScmPullRequestListResponseSchema,
  ScmPullRequestOpenComposeRequestSchema,
  ScmPullRequestOpenComposeResponseSchema,
  ScmPullRequestOpenOrReuseRequestSchema,
  ScmPullRequestOpenOrReuseResponseSchema,
  ScmPullRequestPrepareWorktreeRequestSchema,
  ScmPullRequestPrepareWorktreeResponseSchema,
  ScmPullRequestRunStackedRequestSchema,
  ScmPullRequestRunStackedResponseSchema,
} from '../scm/pullRequests.js';
import {
  ScmReviewWorkspaceMaterializePreparedRequestSchema,
  ScmReviewWorkspaceMaterializePreparedResponseSchema,
} from '../scm/reviewWorkspace.js';
import {
  ScmHostingRepositoryDescribePublishTargetsRequestSchema,
  ScmHostingRepositoryDescribePublishTargetsResponseSchema,
  ScmHostingRepositoryPublishRequestSchema,
  ScmHostingRepositoryPublishResponseSchema,
  ScmRepositoryInitRequestSchema,
  ScmRepositoryInitResponseSchema,
  ScmRepositoryRemoveIndexLockRequestSchema,
  ScmRepositoryRemoveIndexLockResponseSchema,
} from '../scm/repositoryProvisioning.js';
import {
  ScmDiffSummaryGenerateInputSchema,
  ScmDiffSummaryGenerateOutputSchema,
  createScmComparisonCaptureActionInputSchema,
  ScmComparisonCaptureActionOutputSchema,
} from '../scm/diffSummary.js';
import {
  ScmRepositoryCloneInputSchema,
  ScmRepositoryCloneOutputSchema,
  ScmHostingRepositoryResolveAddressRequestV1Schema,
  ScmHostingRepositoryResolveAddressResponseV1Schema,
  ScmHostingRepositoryGetRequestV1Schema,
  ScmHostingRepositoryGetResponseV1Schema,
  SourceControlCloneProtocolSchema,
  type SourceControlCloneProtocol,
} from '../scm/repositoryClone.js';
import {
  ScmDiffSummaryResultReadInputSchema, ScmDiffSummaryResultRevisionInputSchema,
  ScmDiffSummaryResultEditInputSchema, ScmDiffSummaryRefineInputSchema,
  ScmDiffSummaryAddOutputsInputSchema, ScmDiffSummaryDiscussInputSchema,
  ScmDiffSummaryResultResponseSchema, ScmDiffSummaryResultDeleteResponseSchema,
  ScmDiffSummaryResultListInputSchema, ScmDiffSummaryResultListResponseSchema,
  ScmDiffSummaryResultClearInputSchema, ScmDiffSummaryResultClearResponseSchema,
} from '../scm/diffSummaryResult.js';
import { ScmReviewedMarkInputSchema, ScmReviewedUnmarkInputSchema, ScmReviewedMarkResponseSchema } from '../scm/reviewedMarks.js';
import { ScmCommitPlanAcceptInputSchema, ScmCommitPlanControlInputSchema, ScmCommitPlanIncludeHookChangesInputSchema } from '../scm/diffSummaryCommitPlan.js';
import { RPC_METHODS, SESSION_RPC_METHODS } from '../rpc/methods.js';
import * as scm from '../scm/index.js';
import { ScmNativeOperationRefusalSchema } from '../scm/operationError.js';
import * as branches from '../scm/branches.js';
import * as stash from '../scm/stash.js';
import * as worktrees from '../scm/worktrees.js';
import { z } from '../zodRuntimePolicy.js';
import { lazyZodSchema } from '../lazyZodSchema.js';
import { SessionTargetV1Schema } from './sessionTargetV1.js';
import { ManagedWorkspaceAddressV2Schema } from '../workspaces/workspaceRefV1.js';
import { ScmHistoryEntriesInputV1Schema, ScmHistoryEntriesResponseSchema } from '../scm/entriesHistoryV1.js';
import type { ActionId } from './actionIds.js';
import { SCM_HOSTING_REPOSITORY_RESOLVE_ADDRESS_ACTION_ID_V1 } from './scmActionIdsV1.js';
import type { PreNormalizedActionSpec } from './actionSpecs.js';
import {
  describeScmBranchMergeApprovalSummary,
  describeScmBranchOperationAbortApprovalSummary,
  describeScmBranchOperationSkipApprovalSummary,
  describeScmBranchRebaseApprovalSummary,
  describeScmChangeDiscardApprovalSummary,
  describeScmCommitBackoutApprovalSummary,
  describeScmCommitCreateApprovalSummary,
  describeScmCommitUndoLastApprovalSummary,
  describeScmRemotePublishApprovalSummary,
  describeScmRemotePullApprovalSummary,
  describeScmRemotePushApprovalSummary,
  isScmRemoteForcePush,
  describeScmStashDropApprovalSummary,
  describeScmWorktreePruneApprovalSummary,
  describeScmWorktreeRemoveApprovalSummary,
} from './specs/scmApprovalPresentation.js';

/** Machine-wide SCM reads have no repository scope and cannot inherit a Session target. */
export function requiresExplicitScmMachineTarget(actionId: string): boolean {
  return actionId === 'scm.diffSummary.result.list' || actionId === 'scm.diffSummary.result.clear'
    || actionId === 'scm.repository.discover'
    || actionId === SCM_HOSTING_REPOSITORY_RESOLVE_ADDRESS_ACTION_ID_V1 || actionId === 'scm.hostingRepository.get';
}

/** These SCM operations admit or continue an Agent Run using the original requester's custody. */
export function isScmDiffSummaryRunAction(actionId: string): actionId is 'scm.diffSummary.generate' | 'scm.diffSummary.draftPullRequest'
  | 'scm.diffSummary.refine' | 'scm.diffSummary.addOutputs' | 'scm.diffSummary.discuss' {
  return actionId === 'scm.diffSummary.generate' || actionId === 'scm.diffSummary.draftPullRequest'
    || actionId === 'scm.diffSummary.refine' || actionId === 'scm.diffSummary.addOutputs'
    || actionId === 'scm.diffSummary.discuss';
}

/** Named metadata keeps declaration emission bounded without widening the wire schemas. */
export type ScmActionSpecDefinition<
  TId extends ActionId,
  TInput extends z.ZodMiniType,
  TOutput extends z.ZodMiniType,
> = Omit<PreNormalizedActionSpec, 'id' | 'inputSchema' | 'outputSchema'> & Readonly<{
  id: TId;
  inputSchema: TInput;
  outputSchema: TOutput | z.ZodMiniUnion<[typeof ScmNativeOperationRefusalSchema, TOutput]>;
  /**
   * Works only on the local repository at the input's folder, with Git alone, so it can run as the OS user who
   * owns that folder. `read` (status, history, diffs, file content) may also run as a requesting person with Can
   * use. `write` (stage, commit, branch, stash, remotes) needs Manage unless it is a `memberFolderWrite`, or a
   * `hostingCredentials` method run with the person's own accounts (fetch, pull, push, publish). Never set on forge,
   * hosting, saved-result or Agent-starting methods.
   */
  localRepository?: 'read' | 'write';
  /**
   * A `localRepository: 'write'` whose whole effect stays in the repository at the input's folder (index, working
   * tree, branches, merges and rebases, stash, worktree records, local remote configuration): no network, no
   * credential, no other folder, no host Project lifecycle. A Can use person runs it as their member user in their
   * own member folder, with their own Git identity and hooks, as their own Agent already can there (owner,
   * 2026-11-23: "On Machines with isolation on, Use works inside isolation"; 2026-11-26: all Git options work for
   * a guest with their own identity).
   */
  memberFolderWrite?: true;
  /**
   * Authenticates to a hosting provider (fetch, pull, push, publish, clone, pull requests, hosting repositories).
   * Whose credential: the Machine's owner uses this Machine's logins and connected accounts; anyone else uses only
   * their own connected accounts (owner ruling 2026-11-26). Where the Machine keeps people in separate OS users,
   * it runs for a person only in their own member folder, in their member process; in a member folder it is
   * refused `credential_scope_denied` for anyone but that folder's member.
   */
  hostingCredentials?: true;
}>;

/**
 * Present-user UI admission (2026-10-15 owner ruling: the Action policy is the one confirmation owner;
 * confirm once, and only irreversible effects). `approvalPolicy.uiConfirmation: 'direct'` marks a write
 * that is reversible or recoverable; it changes only the present user's UI default (Agent, MCP, CLI and
 * automation callers keep the danger approval, and an explicit Ask-first setting still wins). Irreversible
 * writes keep the single in-place confirmation, each with a plain title and an `approvalPresentation`
 * summary: discard, merge, rebase, skipping a step, aborting a merge or rebase (the resolution so far is
 * thrown away), stash drop, worktree removal and pruning. UI callers never add a dialog in front of
 * either kind. Remote pull and push are direct by default and become the UI-confirmed default through
 * the person's `scmRemoteConfirmPolicy` preference, which the UI host's approval hook reads
 * (`sync/domains/settings/actionsSettings.ts`); a force push with lease is always confirmed. Index-lock
 * recovery is an offer the app makes after a failure, so it is not confirmed here.
 */
function defineScmActionSpec<
  const TId extends ActionId,
  TInput extends z.ZodMiniType,
  TOutput extends z.ZodMiniType,
>(spec: Omit<ScmActionSpecDefinition<TId, TInput, TOutput>, 'outputSchema'> & { outputSchema: TOutput }): ScmActionSpecDefinition<TId, TInput, TOutput> {
  return { executionPlacement: 'machine', ...spec,
    ...(spec.sideEffectClass !== 'read' ? { approvalPresentation: {
      ...spec.approvalPresentation,
      technicalInputPaths: [
        ...(spec.approvalPresentation?.technicalInputPaths ?? []),
        'backendPreference',
        'outcomeVersion',
      ],
    } } : {}),
    // `surfaces.voice` alone decides. A call finds these by search; commit, push and discard are said so often that they have their own tool.
    ...(spec.surfaces.voice && !spec.bindings?.voiceClientToolName ? { bindings: { ...spec.bindings, voiceActionById: 'mounted_client' as const } } : {}),
    // The native owner may refuse before Git runs: operation-specific result fields
    // (publication evidence, per-file results) do not exist at that boundary.
    outputSchema: spec.localRepository || spec.hostingCredentials
      ? lazyZodSchema(() => z.union([ScmNativeOperationRefusalSchema, spec.outputSchema]))
      : spec.outputSchema,
    // A call without a Session of its own names the one that is meant. The host then runs Git in that Session's folder.
    ...(spec.surfaces.voice && !spec.sessionTarget && (spec.bindings?.voiceActionById || !spec.bindings?.voiceClientToolName) ? { surfaceBindings: { ...spec.surfaceBindings, voice: {
      inputSchema: lazyZodSchema(() => z.safeExtend(spec.inputSchema as unknown as z.ZodMiniObject, { sessionId: VoiceGitSessionIdSchema })),
    } } } : {}),
  };
}

const VoiceGitSessionIdSchema = lazyZodSchema(() => z.optional(z.string().check(z.trim(), z.minLength(1),
  z.describe('The Session whose folder is meant. Give it when the answer was session_not_selected: for "this", the openSession it names. Leave it out otherwise.'))));

const ScmCommitCreateActionInputSchema = lazyZodSchema(() => z.safeExtend(scm.ScmCommitCreateRequestSchema, {
  workspace: z.optional(ManagedWorkspaceAddressV2Schema),
}));
export type ScmCommitCreateActionInput = z.infer<typeof ScmCommitCreateActionInputSchema>;

/** Where every list and write of files counts from, also for a Session in a folder inside the repository. */
const PATHS_COUNT_FROM_REPOSITORY = "Paths count from the repository's own folder, as scm.status.snapshot lists them, not from the Session's folder.";

/** Files by name, or everything pending. `listPendingScmDiscard` turns the latter into names before anybody is asked. */
const ScmChangeDiscardActionInputSchema = lazyZodSchema(() => z.extend(scm.ScmChangeDiscardRequestSchema, {
  entries: z.optional(z.array(scm.ScmChangeDiscardEntrySchema).check(z.minLength(1))),
  scope: z.optional(z.strictObject({ kind: z.literal('all-pending') })),
}).check(z.refine(input => (input.entries === undefined) !== (input.scope === undefined), 'Name the files in entries, or use scope all-pending')));

const ScmRemotePushActionInputSchema = lazyZodSchema(() => z.safeExtend(scm.ScmRemoteRequestSchema, {
  workspace: z.optional(ManagedWorkspaceAddressV2Schema),
}));
export type ScmRemotePushActionInput = z.infer<typeof ScmRemotePushActionInputSchema>;

const worktreeRemoveInputFields = [
  { path: 'cwd', title: 'cwd', widget: 'text' },
  { path: 'worktreePath', title: 'worktree Path', widget: 'text' },
  { path: 'confirmed', title: 'confirmed', widget: 'boolean' },
  { path: 'authorizationToken', title: 'authorization Token', widget: 'text' },
  { path: 'skipCleanup', title: 'Remove without cleanup', widget: 'boolean' },
  { path: 'discardUncommittedChanges', title: 'Uncommitted changes that may be lost', widget: 'text' },
] as const;

const SessionScmStatusInputSchema = lazyZodSchema(() => z.extend(scm.ScmStatusSnapshotRequestSchema, {
  sessionId: z.optional(SessionTargetV1Schema),
}));
const SessionScmComparisonCaptureInputSchema = lazyZodSchema(() => createScmComparisonCaptureActionInputSchema(SessionTargetV1Schema));
const SessionScmPullInputSchema = lazyZodSchema(() => z.extend(scm.ScmRemoteRequestSchema, {
  sessionId: z.optional(SessionTargetV1Schema),
}));
const SessionScmPullRequestGetInputSchema = lazyZodSchema(() => z.extend(ScmPullRequestGetRequestSchema, {
  sessionId: z.optional(SessionTargetV1Schema),
}));
/** Explicit Session operands use the incumbent Session placement; omitted operands keep Machine callers. */
function sessionScmExecutionPlacement(input: unknown): 'session' | 'machine' {
  return input !== null && typeof input === 'object' && 'sessionId' in input && input.sessionId !== undefined
    ? 'session' : 'machine';
}

/** Core repository Actions reuse the backend's canonical request and result schemas. */
const SCM_GIT_ACTION_SPECS_PREFIX: readonly [
  ScmActionSpecDefinition<'scm.suggestion.apply', typeof scm.ScmSuggestionApplyRequestSchema, typeof scm.ScmSuggestionApplyResponseSchema>,
  ScmActionSpecDefinition<'scm.backend.describe', typeof scm.ScmBackendDescribeRequestSchema, typeof scm.ScmBackendDescribeResponseSchema>,
  ScmActionSpecDefinition<'scm.status.snapshot', typeof SessionScmStatusInputSchema, typeof scm.ScmStatusSnapshotResponseSchema>,
  ScmActionSpecDefinition<'scm.worktrees.enrichment', typeof scm.ScmWorktreesEnrichmentRequestSchema, typeof scm.ScmWorktreesEnrichmentResponseSchema>,
  ScmActionSpecDefinition<'scm.diff.file', typeof scm.ScmDiffFileActionRequestSchema, typeof scm.ScmDiffFileResponseSchema>,
  ScmActionSpecDefinition<'scm.file.read', typeof scm.ScmFileAtRevisionRequestSchema, typeof scm.ScmFileReadResponseSchema>,
  ScmActionSpecDefinition<'scm.blame.get', typeof scm.ScmBlameFileRequestSchema, typeof scm.ScmBlameFileResponseSchema>,
  ScmActionSpecDefinition<'scm.diff.commit', typeof scm.ScmDiffCommitRequestSchema, typeof scm.ScmDiffCommitResponseSchema>,
  ScmActionSpecDefinition<'scm.change.include', typeof scm.ScmChangeApplyRequestSchema, typeof scm.ScmChangeApplyResponseSchema>,
  ScmActionSpecDefinition<'scm.change.exclude', typeof scm.ScmChangeApplyRequestSchema, typeof scm.ScmChangeApplyResponseSchema>,
  ScmActionSpecDefinition<'scm.change.discard', typeof ScmChangeDiscardActionInputSchema, typeof scm.ScmChangeDiscardResponseSchema>,
  ScmActionSpecDefinition<'scm.commit.create', typeof ScmCommitCreateActionInputSchema, typeof scm.ScmCommitCreateResponseSchema>,
  ScmActionSpecDefinition<'scm.commit.resolveOutcome', typeof scm.ScmCommitResolveOutcomeRequestSchema, typeof scm.ScmCommitResolveOutcomeResponseSchema>,
  ScmActionSpecDefinition<'scm.commit.undoLast', typeof scm.ScmCommitUndoLastRequestSchema, typeof scm.ScmCommitUndoLastResponseSchema>,
  ScmActionSpecDefinition<'scm.commit.backout', typeof scm.ScmCommitBackoutRequestSchema, typeof scm.ScmCommitBackoutResponseSchema>,
  ScmActionSpecDefinition<'scm.history.entries', ReturnType<typeof z.lazy<typeof ScmHistoryEntriesInputV1Schema>>, ReturnType<typeof z.lazy<typeof ScmHistoryEntriesResponseSchema>>>,
  ScmActionSpecDefinition<'scm.log.list', typeof scm.ScmLogListRequestSchema, typeof scm.ScmLogListResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.list', typeof branches.ScmBranchListRequestSchema, typeof branches.ScmBranchListResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.create', typeof branches.ScmBranchCreateRequestSchema, typeof branches.ScmBranchCreateResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.checkout', typeof branches.ScmBranchCheckoutRequestSchema, typeof branches.ScmBranchCheckoutResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.merge', typeof scm.ScmBranchIntegrationRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.rebase', typeof scm.ScmBranchIntegrationRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.operation.continue', typeof scm.ScmBranchOperationControlRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.operation.skip', typeof scm.ScmBranchOperationControlRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.branch.operation.abort', typeof scm.ScmBranchOperationControlRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.conflict.acceptSide', typeof scm.ScmConflictAcceptSideRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.conflict.markResolved', typeof scm.ScmConflictMarkResolvedRequestSchema, typeof scm.ScmBranchIntegrationResponseSchema>,
  ScmActionSpecDefinition<'scm.worktree.create', typeof worktrees.ScmWorktreeCreateRequestSchema, typeof worktrees.ScmWorktreeCreateResponseSchema>,
  ScmActionSpecDefinition<'scm.worktree.remove', typeof worktrees.ScmWorktreeRemoveRequestSchema, typeof worktrees.ScmWorktreeRemoveResponseSchema>,
  ScmActionSpecDefinition<'scm.worktree.prune', typeof worktrees.ScmWorktreePruneRequestSchema, typeof worktrees.ScmWorktreePruneResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.add', typeof scm.ScmRemoteAddRequestSchema, typeof scm.ScmRemoteManagementResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.setUrl', typeof scm.ScmRemoteSetUrlRequestSchema, typeof scm.ScmRemoteManagementResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.remove', typeof scm.ScmRemoteRemoveRequestSchema, typeof scm.ScmRemoteManagementResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.fetch', typeof scm.ScmRemoteRequestSchema, typeof scm.ScmRemoteResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.pull', typeof SessionScmPullInputSchema, typeof scm.ScmRemoteResponseSchema>,
] = lazyActionSpecArray(() => [
  defineScmActionSpec({
    id: 'scm.suggestion.apply',
    title: 'Apply review suggestions',
    description: 'Apply commit-bound suggestions to the selected Session checkout without committing.',
    inputHints: { description: 'Apply selected review suggestions to the Session’s checkout without creating a commit.', fields: [], },
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    executionPlacement: 'session',
    workspaceWrite: true,
    safety: 'danger',
    approval: { result: 'required' },
    approvalPolicy: { uiConfirmation: 'direct' },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    placements: [],
    bindings: { rpcMethod: 'scm.suggestion.apply' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: scm.ScmSuggestionApplyRequestSchema,
    outputSchema: scm.ScmSuggestionApplyResponseSchema,
  }),
  defineScmActionSpec({
    id: 'scm.backend.describe', approval: {result: 'required'},
    title: 'Backend describe',
    description: 'Backend describe in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.backend.describe' },
    surfaces: { ui: false, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmBackendDescribeRequestSchema,
    outputSchema: scm.ScmBackendDescribeResponseSchema,
    inputHints: {
      description: 'See which source-control system is in use and what operations it supports.',
      title: 'Backend describe',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.status.snapshot', returnsContent: 'none', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"detail":"summary"}' } },
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    executionPlacementForInput: sessionScmExecutionPlacement,
    title: 'Status snapshot',
    description: 'Status snapshot in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.status.snapshot' },
    surfaces: { ui: false, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: SessionScmStatusInputSchema,
    outputSchema: scm.ScmStatusSnapshotResponseSchema,
    inputHints: {
      description: 'See the current branch and working changes in the selected checkout.',
      title: 'Status snapshot',
      fields: [
        { path: 'sessionId', title: 'Session', widget: 'text' },
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'includeWorktreeStatus', title: 'include Worktree Status', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.worktrees.enrichment', approval: {result: 'required'},
    title: 'Worktrees enrichment',
    description: 'Worktrees enrichment in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.worktrees.enrichment' },
    surfaces: { ui: false, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmWorktreesEnrichmentRequestSchema,
    outputSchema: scm.ScmWorktreesEnrichmentResponseSchema,
    inputHints: {
      description: 'Get current information about the repository’s linked worktrees.',
      title: 'Worktrees enrichment',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'worktreePaths', title: 'worktree Paths', widget: 'text_list', listSeparator: 'newline' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.diff.file', returnsContent: 'files', approval: {result: 'required'},
    title: 'Diff file',
    description: "Diff a file in the explicitly selected source-control repository. Set area:'both' to discover reviewUnits for selected working-tree discard; copy selected reviewUnits[].key values unchanged into scm.change.discard entries[].changeKeys. Keys are opaque; do not reconstruct them from diff text.",
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.diff.file' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmDiffFileActionRequestSchema,
    outputSchema: scm.ScmDiffFileResponseSchema,
    inputHints: {
      description: 'Compare changes to the selected file across the relevant revisions or working areas.',
      title: 'Diff file',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'path', title: 'path', widget: 'text', description: PATHS_COUNT_FROM_REPOSITORY },
        { path: 'area', title: 'area', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.file.read', returnsContent: 'files', approval: { result: 'required' },
    title: 'Read file at revision',
    description: 'Read the exact bytes of a comparison blob, a committed file or the before side of a source-control file.',
    safety: 'safe', placements: [],
    bindings: { rpcMethod: 'scm.file.read' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmFileAtRevisionRequestSchema,
    outputSchema: scm.ScmFileReadResponseSchema,
    inputHints: { description: 'Read a file at a selected revision or from either side of a source-control comparison.', title: 'Read file at revision', fields: [
      { path: 'cwd', title: 'cwd', widget: 'text' },
      { path: 'path', title: 'path', widget: 'text' },
      { path: 'selector.blobId', title: 'Blob ID', widget: 'text' },
      { path: 'selector.commit', title: 'Commit', widget: 'text' },
      { path: 'selector.side', title: 'Side', widget: 'text' },
      { path: 'selector.area', title: 'Area', widget: 'text' },
      { path: 'maxBytes', title: 'Preview byte budget', widget: 'number' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.blame.get', returnsContent: 'files', approval: { result: 'required' },
    title: 'Blame file',
    description: 'Read committed and uncommitted line ranges in the selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: RPC_METHODS.SCM_BLAME_FILE },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmBlameFileRequestSchema,
    outputSchema: scm.ScmBlameFileResponseSchema,
    inputHints: {
      description: 'See which commits last changed each line and which lines are still uncommitted.',
      title: 'Blame file',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'path', title: 'path', widget: 'text' },
        { path: 'expectedHash', title: 'Expected file hash', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.diff.commit', returnsContent: 'files', approval: {result: 'required'},
    title: 'Diff commit',
    description: 'Diff commit in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.diff.commit' },
    surfaces: { ui: false, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmDiffCommitRequestSchema,
    outputSchema: scm.ScmDiffCommitResponseSchema,
    inputHints: {
      description: 'See the changes introduced by a selected commit.',
      title: 'Diff commit',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'commit', title: 'commit', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.change.include', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"paths":["src/app.ts"]}' } },
    workspaceWrite: true,
    title: 'Change include',
    description: 'Change include in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.change.include' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmChangeApplyRequestSchema,
    outputSchema: scm.ScmChangeApplyResponseSchema,
    inputHints: {
      description: 'Include selected changes in the next commit.',
      title: 'Change include',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'paths', title: 'paths', widget: 'text_list', listSeparator: 'newline', description: PATHS_COUNT_FROM_REPOSITORY },
        { path: 'patch', title: 'patch', widget: 'textarea' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.change.exclude', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"paths":["src/app.ts"]}' } },
    workspaceWrite: true,
    title: 'Change exclude',
    description: 'Change exclude in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.change.exclude' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmChangeApplyRequestSchema,
    outputSchema: scm.ScmChangeApplyResponseSchema,
    inputHints: {
      description: 'Remove selected changes from the next commit and keep them in the working tree.',
      title: 'Change exclude',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'paths', title: 'paths', widget: 'text_list', listSeparator: 'newline', description: PATHS_COUNT_FROM_REPOSITORY },
        { path: 'patch', title: 'patch', widget: 'textarea' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.change.discard', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct', uiConfirmationForInput: input => {
      const parsed = scm.ScmChangeDiscardRequestSchema.safeParse(input);
      return !parsed.success || parsed.data.entries.some(entry => entry.kind !== 'comparison');
    } },
    examples: { voice: { argsExample: '{"scope":{"kind":"all-pending"}}' } },
    workspaceWrite: true,
    titleKey: "common.discardChanges",
    title: 'Discard changes',
    description: "Discard changes in the selected source-control repository. Use scope {kind:'all-pending'} for everything that is not committed, new files included, or name files in entries, with paths as scm.status.snapshot lists them. In Voice this is what \"discard my changes\" means; \"tell it to discard\" is a message to the Session instead. For selected working-tree changes, read scm.diff.file with the same path and area:'both', then copy selected reviewUnits[].key values unchanged into entries[].changeKeys with kind:'comparison' and against.source:{kind:'workingTree'}. Captured occurrence ids belong in changeRefs with against.comparisonId, not changeKeys. Omitting both selectors on a comparison entry restores the whole file. Agent/MCP calls requiring approval wait for the decision before executing.",
    prompting: { voiceHotPath: true },
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.change.discard', voiceClientToolName: 'discardChanges', voiceActionById: 'mounted_client' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'danger', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    approvalPresentation: { summary: describeScmChangeDiscardApprovalSummary, scmRepository: 'named', technicalInputPaths: ['unchangedSince'] },
    inputSchema: ScmChangeDiscardActionInputSchema,
    outputSchema: scm.ScmChangeDiscardResponseSchema,
    inputHints: {
      description: 'Remove selected working-tree changes and restore the corresponding source-control content.',
      title: 'Discard changes',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'entries', title: 'entries', widget: 'json', description: PATHS_COUNT_FROM_REPOSITORY },
        { path: 'scope', title: 'scope', widget: 'json' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.commit.create', approval: {result: 'required'},
    approvalPresentation: { summary: describeScmCommitCreateApprovalSummary, scmRepository: 'commits', technicalInputPaths: ['scope'] },
    examples: { voice: { argsExample: '{"message":"Fix the login button","scope":{"kind":"all-pending"}}' } },
    workspaceWrite: true,
    title: 'Commit create',
    description: 'Commit changes in the selected source-control repository. In Voice this is what "commit" means: use scope {"kind":"all-pending"} unless the person chooses files, and write a short message yourself when they give none. "Tell it to commit" is a message to the Session instead.',
    prompting: { voiceHotPath: true },
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.commit.create', voiceClientToolName: 'commitChanges', voiceActionById: 'mounted_client' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: ScmCommitCreateActionInputSchema,
    outputSchema: scm.ScmCommitCreateResponseSchema,
    inputHints: {
      description: 'Create a commit from the selected changes with the chosen message.',
      title: 'Commit create',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'message', title: 'message', widget: 'textarea' },
        { path: 'mode', title: 'Commit mode', widget: 'select', options: [{ value: 'commit', label: 'Create commit' }, { value: 'amend', label: 'Amend HEAD' }] },
        { path: 'signOff', title: 'Add sign-off', widget: 'boolean' },
        { path: 'allowPublishedAmend', title: 'Acknowledge published HEAD rewrite', widget: 'boolean' },
        { path: 'scope', title: 'scope', widget: 'json', description: PATHS_COUNT_FROM_REPOSITORY },
        { path: 'patches', title: 'patches', widget: 'json', description: PATHS_COUNT_FROM_REPOSITORY },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.commit.resolveOutcome', approval: {result: 'required'},
    title: 'Resolve commit outcome',
    description: 'Inspect a known candidate commit and its expected target history without publishing or retrying it.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: RPC_METHODS.SCM_COMMIT_RESOLVE_OUTCOME, mcpToolName: 'scm_commit_resolve_outcome' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    cli: { commands: [{ path: ['scm', 'commit', 'resolve-outcome'], visibility: 'canonical' }] },
    inputSchema: scm.ScmCommitResolveOutcomeRequestSchema,
    outputSchema: scm.ScmCommitResolveOutcomeResponseSchema,
    inputHints: { description: 'Check whether the known candidate reached its target history without trying the commit again.', title: 'Resolve commit outcome', fields: [
      { path: 'cwd', title: 'cwd', widget: 'text' },
      { path: 'candidateOid', title: 'Known candidate commit', widget: 'text' },
      { path: 'expectedHeadOid', title: 'Expected parent', widget: 'text' },
      { path: 'expectedRef', title: 'Expected target ref', widget: 'text' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.commit.undoLast', approval: {result: 'required'},
    approvalPresentation: { summary: describeScmCommitUndoLastApprovalSummary, scmRepository: 'named', technicalInputPaths: ['expectedHeadOid'] },
    approvalPolicy: { uiConfirmation: 'direct' },
    examples: { voice: { argsExample: '{"expectedHeadOid":"1111111111111111111111111111111111111111"}' } },
    workspaceWrite: true,
    title: 'Undo last commit',
    description: 'Undo the observed unpushed HEAD commit and keep all changes staged.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.commit.undoLast' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmCommitUndoLastRequestSchema,
    outputSchema: scm.ScmCommitUndoLastResponseSchema,
    inputHints: {
      description: 'Undo the latest unpushed commit and keep its changes staged.',
      title: 'Undo last commit',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'expectedHeadOid', title: 'Observed HEAD commit', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.commit.backout', approval: {result: 'required'},
    approvalPresentation: { summary: describeScmCommitBackoutApprovalSummary, scmRepository: 'named', technicalInputPaths: ['commit'] },
    examples: { voice: { argsExample: '{"commit":"1111111111111111111111111111111111111111"}' } },
    workspaceWrite: true,
    title: 'Commit backout',
    description: 'Commit backout in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.commit.backout' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmCommitBackoutRequestSchema,
    outputSchema: scm.ScmCommitBackoutResponseSchema,
    inputHints: {
      description: 'Create a new commit that reverses the selected commit’s changes.',
      title: 'Commit backout',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'commit', title: 'commit', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.history.entries', returnsContent: 'none', approval: {result: 'required'},
    title: 'Entry history',
    description: 'Read actual last-touch commits for demanded entries in the explicitly selected repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: RPC_METHODS.SCM_HISTORY_ENTRIES },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    // The catalog needs classic Zod composition; parsing stays at the one Mini owner.
    inputSchema: z.lazy(() => ScmHistoryEntriesInputV1Schema),
    outputSchema: z.lazy(() => ScmHistoryEntriesResponseSchema),
    inputHints: { description: 'See the last commit that touched each selected repository entry.', title: 'Entry history', fields: [
      { path: 'cwd', title: 'Working directory', widget: 'text' },
      { path: 'folder', title: 'Folder', widget: 'text' },
      { path: 'paths', title: 'Entries', widget: 'text_list', listSeparator: 'newline' },
      { path: 'headOid', title: 'Observed HEAD', widget: 'text' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.log.list', returnsContent: 'none', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"limit":5}' } },
    title: 'Log list',
    description: 'Log list in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.log.list' },
    surfaces: { ui: false, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: scm.ScmLogListRequestSchema,
    outputSchema: scm.ScmLogListResponseSchema,
    inputHints: {
      description: 'Read commit history for the selected repository.',
      title: 'Log list',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'limit', title: 'limit', widget: 'text' },
        { path: 'skip', title: 'skip', widget: 'text' },
        { path: 'query', title: 'query', widget: 'text' },
        { path: 'range', title: 'range', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.list', approval: {result: 'required'},
    examples: { voice: { argsExample: '{}' } },
    title: 'Branch list',
    description: 'Branch list in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.list' },
    surfaces: { ui: false, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: branches.ScmBranchListRequestSchema,
    outputSchema: branches.ScmBranchListResponseSchema,
    inputHints: {
      description: 'See the branches available in the selected repository.',
      title: 'Branch list',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'includeRemotes', title: 'include Remotes', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.create', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"name":"feature/example"}' } },
    workspaceWrite: true,
    title: 'Branch create',
    description: 'Branch create in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.branch.create' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: branches.ScmBranchCreateRequestSchema,
    outputSchema: branches.ScmBranchCreateResponseSchema,
    inputHints: {
      description: 'Create a branch from the selected starting point.',
      title: 'Branch create',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'name', title: 'name', widget: 'text' },
        { path: 'checkout', title: 'checkout', widget: 'boolean' },
        { path: 'startPoint', title: 'start Point', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.checkout', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"name":"feature/example","strategy":"bring_changes"}' } },
    workspaceWrite: true,
    title: 'Branch checkout',
    description: 'Branch checkout in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.branch.checkout' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: branches.ScmBranchCheckoutRequestSchema,
    outputSchema: branches.ScmBranchCheckoutResponseSchema,
    inputHints: {
      description: 'Switch the selected worktree to another branch or revision.',
      title: 'Branch checkout',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'name', title: 'name', widget: 'text' },
        { path: 'strategy', title: 'strategy', widget: 'text' },
        { path: 'overwriteCurrentBranchStash', title: 'overwrite Current Branch Stash', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.merge', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"sourceRef":"feature/example"}' } },
    workspaceWrite: true,
    title: 'Merge branch',
    description: 'Branch merge in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.merge' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    approvalPresentation: { summary: describeScmBranchMergeApprovalSummary },
    inputSchema: scm.ScmBranchIntegrationRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Merge changes from the selected branch into the current branch.',
      title: 'Merge branch',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'sourceRef', title: 'source Ref', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.rebase', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"sourceRef":"feature/example"}' } },
    workspaceWrite: true,
    title: 'Rebase branch',
    description: 'Branch rebase in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.rebase' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    approvalPresentation: { summary: describeScmBranchRebaseApprovalSummary },
    inputSchema: scm.ScmBranchIntegrationRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Replay the current branch’s commits on top of the selected base.',
      title: 'Rebase branch',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'sourceRef', title: 'source Ref', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.operation.continue', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct' },
    examples: { voice: { argsExample: '{"operation":"rebase"}' } },
    workspaceWrite: true,
    title: 'Branch operation continue',
    description: 'Branch operation continue in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.operation.continue' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmBranchOperationControlRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Resume the paused merge, rebase or other branch operation.',
      title: 'Branch operation continue',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'operation', title: 'operation', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.operation.skip', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"operation":"rebase"}' } },
    workspaceWrite: true,
    title: 'Skip this step',
    description: 'Branch operation skip in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.operation.skip' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    approvalPresentation: { summary: describeScmBranchOperationSkipApprovalSummary },
    inputSchema: scm.ScmBranchOperationControlRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Skip the current step of the paused operation and proceed to the next.',
      title: 'Skip this step',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'operation', title: 'operation', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.branch.operation.abort', approval: {result: 'required'},
    approvalPresentation: { summary: describeScmBranchOperationAbortApprovalSummary },
    examples: { voice: { argsExample: '{"operation":"rebase"}' } },
    workspaceWrite: true,
    title: 'Abort in-progress operation',
    description: 'Branch operation abort in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.branch.operation.abort' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmBranchOperationControlRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Abort the in-progress branch operation and return it to its starting state where supported.',
      title: 'Abort in-progress operation',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'operation', title: 'operation', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.conflict.acceptSide', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"path":"src/app.ts","side":"ours"}' } },
    workspaceWrite: true,
    title: 'Conflict accept Side',
    description: 'Conflict accept Side in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.conflict.acceptSide' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmConflictAcceptSideRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Use the selected side to resolve a conflict in this file.',
      title: 'Conflict accept Side',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'path', title: 'path', widget: 'text' },
        { path: 'side', title: 'side', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.conflict.markResolved', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"paths":["src/app.ts"]}' } },
    workspaceWrite: true,
    title: 'Conflict mark Resolved',
    description: 'Conflict mark Resolved in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.conflict.markResolved' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmConflictMarkResolvedRequestSchema,
    outputSchema: scm.ScmBranchIntegrationResponseSchema,
    inputHints: {
      description: 'Mark the edited file resolved so the current branch operation can continue.',
      title: 'Conflict mark Resolved',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'paths', title: 'paths', widget: 'text_list', listSeparator: 'newline' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.worktree.create', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Worktree create',
    description: 'Worktree create in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.worktree.create' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write',
    inputSchema: worktrees.ScmWorktreeCreateRequestSchema,
    outputSchema: worktrees.ScmWorktreeCreateResponseSchema,
    inputHints: {
      description: 'Create a separate checkout for the selected repository branch or revision.',
      title: 'Worktree create',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'displayName', title: 'display Name', widget: 'text' },
        { path: 'baseRef', title: 'base Ref', widget: 'text' },
        { path: 'branchMode', title: 'branch Mode', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.worktree.remove', approval: {result: 'required'},
    operation: { version: 1, visibility: 'activity', progress: 'reported', presentation: { onStart: 'current' } },
    irreversible: true,
    approvalPresentation: {
      summary: describeScmWorktreeRemoveApprovalSummary,
      inputHints: { fields: worktreeRemoveInputFields.filter(field => field.path !== 'confirmed' && field.path !== 'authorizationToken') },
    },
    workspaceWrite: true,
    titleKey: "files.branchMenu.worktrees.removeTitle",
    title: 'Remove worktree',
    description: 'Worktree remove in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.worktree.remove' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'danger', changesAccount: false, localRepository: 'write',
    inputSchema: worktrees.ScmWorktreeRemoveRequestSchema,
    outputSchema: worktrees.ScmWorktreeRemoveResponseSchema,
    inputHints: {
      description: 'Remove the selected linked worktree. One with uncommitted changes is kept unless discardUncommittedChanges accepts their number.',
      title: 'Remove worktree',
      fields: worktreeRemoveInputFields,
    },
  }),
  defineScmActionSpec({
    id: 'scm.worktree.prune', approval: {result: 'required'},
    workspaceWrite: true,
    title: 'Prune worktrees',
    description: 'Worktree prune in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.worktree.prune' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'danger', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    approvalPresentation: { summary: describeScmWorktreePruneApprovalSummary },
    inputSchema: worktrees.ScmWorktreePruneRequestSchema,
    outputSchema: worktrees.ScmWorktreePruneResponseSchema,
    inputHints: {
      description: 'Remove stale source-control records for worktrees that are gone.',
      title: 'Prune worktrees',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.add', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Remote add',
    description: 'Remote add in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.remote.add' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmRemoteAddRequestSchema,
    outputSchema: scm.ScmRemoteManagementResponseSchema,
    inputHints: {
      description: 'Add a named remote address to the repository.',
      title: 'Remote add',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'name', title: 'name', widget: 'text' },
        { path: 'fetchUrl', title: 'fetch Url', widget: 'text' },
        { path: 'pushUrl', title: 'push Url', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.setUrl', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Remote set Url',
    description: 'Remote set Url in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.remote.setUrl' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmRemoteSetUrlRequestSchema,
    outputSchema: scm.ScmRemoteManagementResponseSchema,
    inputHints: {
      description: 'Change where the selected remote points.',
      title: 'Remote set Url',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'name', title: 'name', widget: 'text' },
        { path: 'fetchUrl', title: 'fetch Url', widget: 'text' },
        { path: 'pushUrl', title: 'push Url', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.remove', approval: {result: 'required'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Remote remove',
    description: 'Remote remove in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.remote.remove' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: scm.ScmRemoteRemoveRequestSchema,
    outputSchema: scm.ScmRemoteManagementResponseSchema,
    inputHints: {
      description: 'Remove the named remote from this repository’s configuration.',
      title: 'Remote remove',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'name', title: 'name', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.fetch', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"remote":"origin"}' } },
    workspaceWrite: true,
    title: 'Remote fetch',
    description: 'Remote fetch in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.remote.fetch' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true, localRepository: 'write',
    inputSchema: scm.ScmRemoteRequestSchema,
    outputSchema: scm.ScmRemoteResponseSchema,
    inputHints: {
      description: 'Download current refs and commits from the selected remote.',
      title: 'Remote fetch',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'remote', title: 'remote', widget: 'text' },
        { path: 'branch', title: 'branch', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.pull', approval: {result: 'required'},
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    executionPlacementForInput: sessionScmExecutionPlacement,
    examples: { voice: { argsExample: '{}' } },
    workspaceWrite: true,
    title: 'Pull changes',
    description: 'Remote pull in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    approvalPresentation: { summary: describeScmRemotePullApprovalSummary },
    placements: [],
    bindings: { rpcMethod: 'scm.remote.pull' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true, localRepository: 'write',
    inputSchema: SessionScmPullInputSchema,
    outputSchema: scm.ScmRemoteResponseSchema,
    inputHints: {
      description: 'Fetch changes from the upstream remote and integrate them into the current branch.',
      title: 'Remote pull',
      fields: [
        { path: 'sessionId', title: 'Session', widget: 'text' },
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'remote', title: 'remote', widget: 'text' },
        { path: 'branch', title: 'branch', widget: 'text' },
        { path: 'dirtyPolicy', title: 'dirty Policy', widget: 'text' },
        { path: 'reconcile', title: 'reconcile', widget: 'text' },
      ],
    },
  }),
] as const);

const SCM_GIT_ACTION_SPECS_REMOTE_AND_REVIEW: readonly [
  ScmActionSpecDefinition<'scm.remote.push', typeof ScmRemotePushActionInputSchema, typeof scm.ScmRemoteResponseSchema>,
  ScmActionSpecDefinition<'scm.remote.publish', typeof branches.ScmRemotePublishRequestSchema, typeof branches.ScmRemotePublishResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.list', typeof stash.ScmStashListRequestSchema, typeof stash.ScmStashListResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.show', typeof stash.ScmStashShowRequestSchema, typeof stash.ScmStashShowResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.create', typeof stash.ScmStashCreateRequestSchema, typeof stash.ScmStashCreateResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.apply', typeof stash.ScmStashApplyRequestSchema, typeof stash.ScmStashApplyResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.pop', typeof stash.ScmStashPopRequestSchema, typeof stash.ScmStashPopResponseSchema>,
  ScmActionSpecDefinition<'scm.stash.drop', typeof stash.ScmStashDropRequestSchema, typeof stash.ScmStashDropResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.list', typeof ScmPullRequestListRequestSchema, typeof ScmPullRequestListResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.get', typeof SessionScmPullRequestGetInputSchema, typeof ScmPullRequestGetResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.openOrReuse', typeof ScmPullRequestOpenOrReuseRequestSchema, typeof ScmPullRequestOpenOrReuseResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.openCompose', typeof ScmPullRequestOpenComposeRequestSchema, typeof ScmPullRequestOpenComposeResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.checkout', typeof ScmPullRequestCheckoutRequestSchema, typeof ScmPullRequestCheckoutResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.prepareWorktree', typeof ScmPullRequestPrepareWorktreeRequestSchema, typeof ScmPullRequestPrepareWorktreeResponseSchema>,
  ScmActionSpecDefinition<'scm.reviewWorkspace.materializePrepared', typeof ScmReviewWorkspaceMaterializePreparedRequestSchema, typeof ScmReviewWorkspaceMaterializePreparedResponseSchema>,
  ScmActionSpecDefinition<'scm.pullRequest.runStacked', typeof ScmPullRequestRunStackedRequestSchema, typeof ScmPullRequestRunStackedResponseSchema>,
] = lazyActionSpecArray(() => [
  defineScmActionSpec({
    id: 'scm.remote.push', approval: {result: 'required'},
    examples: { voice: { argsExample: '{}' } },
    workspaceWrite: true,
    title: 'Push commits',
    description: 'Push the commits of the selected source-control repository to its remote. In Voice this is what "push" means: give no remote or branch unless the person names one. "Ask it to push" is a message to the Session instead.',
    prompting: { voiceHotPath: true },
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct', uiConfirmationForInput: isScmRemoteForcePush },
    approvalPresentation: { summary: describeScmRemotePushApprovalSummary, scmRepository: 'pushes', technicalInputPaths: ['pushMode', 'expectedRemoteOid'] },
    placements: [],
    bindings: { rpcMethod: 'scm.remote.push', voiceClientToolName: 'pushCommits', voiceActionById: 'mounted_client' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true, localRepository: 'write',
    inputSchema: ScmRemotePushActionInputSchema,
    outputSchema: scm.ScmRemoteResponseSchema,
    inputHints: {
      description: 'Send local commits to the selected remote branch.',
      title: 'Remote push',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'remote', title: 'remote', widget: 'text' },
        { path: 'branch', title: 'branch', widget: 'text' },
        { path: 'pushMode', title: 'push Mode', widget: 'text' },
        { path: 'expectedRemoteOid', title: 'expected Remote Oid', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.remote.publish', approval: {result: 'required'},
    approvalPresentation: { summary: describeScmRemotePublishApprovalSummary, scmRepository: 'publishes' },
    examples: { voice: { argsExample: '{}' } },
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Remote publish',
    description: 'Remote publish in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.remote.publish' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true, localRepository: 'write',
    inputSchema: branches.ScmRemotePublishRequestSchema,
    outputSchema: branches.ScmRemotePublishResponseSchema,
    inputHints: {
      description: 'Publish the current branch to a remote and set its upstream.',
      title: 'Remote publish',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'remote', title: 'remote', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.list', approval: {result: 'required'},
    examples: { voice: { argsExample: '{}' } },
    title: 'Stash list',
    description: 'Stash list in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.stash.list' },
    surfaces: { ui: false, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: stash.ScmStashListRequestSchema,
    outputSchema: stash.ScmStashListResponseSchema,
    inputHints: {
      description: 'See the saved stashes in the selected repository.',
      title: 'Stash list',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'includeAll', title: 'include All', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.show', returnsContent: 'files', approval: {result: 'required'},
    title: 'Stash show',
    description: 'Stash show in the explicitly selected source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: { rpcMethod: 'scm.stash.show' },
    surfaces: { ui: false, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'read', localRepository: 'read',
    inputSchema: stash.ScmStashShowRequestSchema,
    outputSchema: stash.ScmStashShowResponseSchema,
    inputHints: {
      description: 'See the file changes stored in the selected stash.',
      title: 'Stash show',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'stashRef', title: 'stash Ref', widget: 'text' },
        { path: 'maxBytes', title: 'max Bytes', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.create', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"message":"Half-done login"}' } },
    workspaceWrite: true,
    title: 'Stash create',
    description: 'Stash create in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.stash.create' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: stash.ScmStashCreateRequestSchema,
    outputSchema: stash.ScmStashCreateResponseSchema,
    inputHints: {
      description: 'Set aside the selected working changes in a stash.',
      title: 'Stash create',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'message', title: 'message', widget: 'textarea' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.apply', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"stashRef":"stash@{0}"}' } },
    workspaceWrite: true,
    title: 'Stash apply',
    description: 'Stash apply in the explicitly selected source-control repository.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: { rpcMethod: 'scm.stash.apply' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: stash.ScmStashApplyRequestSchema,
    outputSchema: stash.ScmStashApplyResponseSchema,
    inputHints: {
      description: 'Reapply the selected stash and keep it available for later.',
      title: 'Stash apply',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'stashRef', title: 'stash Ref', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.pop', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"stashRef":"stash@{0}"}' } },
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Stash pop',
    description: 'Stash pop in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.stash.pop' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: stash.ScmStashPopRequestSchema,
    outputSchema: stash.ScmStashPopResponseSchema,
    inputHints: {
      description: 'Reapply the selected stash and remove it from the stash list if applying succeeds.',
      title: 'Stash pop',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'stashRef', title: 'stash Ref', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.stash.drop', irreversible: true, approval: {result: 'required'},
    examples: { voice: { argsExample: '{"stashRef":"stash@{0}"}' } },
    approvalPresentation: { summary: describeScmStashDropApprovalSummary },
    workspaceWrite: true,
    title: 'Delete stash',
    description: 'Stash drop in the explicitly selected source-control repository.',
    safety: 'danger',
    placements: [],
    bindings: { rpcMethod: 'scm.stash.drop' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'danger', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    inputSchema: stash.ScmStashDropRequestSchema,
    outputSchema: stash.ScmStashDropResponseSchema,
    inputHints: {
      description: 'Delete the selected saved stash.',
      title: 'Delete stash',
      fields: [
        { path: 'cwd', title: 'cwd', widget: 'text' },
        { path: 'stashRef', title: 'stash Ref', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.list', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"state":"open"}' } },
    title: 'List pull requests',
    description: 'List pull requests for the current source-control repository.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.list',
      sdkMethod: 'scm.pullRequest.list',
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'read', hostingCredentials: true,
    outputSchema: ScmPullRequestListResponseSchema,
    inputSchema: ScmPullRequestListRequestSchema,
    inputHints: {
      description: 'See pull requests for the current repository.',
      title: 'List pull requests',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'providerId', title: 'Provider id', widget: 'text' },
        { path: 'base', title: 'Base branch', widget: 'text' },
        { path: 'head', title: 'Head branch', widget: 'text' },
        {
          path: 'state',
          title: 'State',
          widget: 'select',
          options: [
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Closed' },
            { value: 'merged', label: 'Merged' },
            { value: 'draft', label: 'Draft' },
            { value: 'unknown', label: 'Unknown' },
          ],
        },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.get', approval: {result: 'required'},
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    executionPlacementForInput: sessionScmExecutionPlacement,
    examples: { voice: { argsExample: '{"prReference":{"number":42}}' } },
    title: 'Get pull request',
    description: 'Read one pull request by number, URL, or head branch.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.get',
      sdkMethod: 'scm.pullRequest.get',
    },
    surfaces: {
      ui: false,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'read', hostingCredentials: true,
    outputSchema: ScmPullRequestGetResponseSchema,
    inputSchema: SessionScmPullRequestGetInputSchema,
    inputHints: {
      description: 'Read a pull request by number, URL or the branch it proposes to merge.',
      title: 'Get pull request',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'prReference.number', title: 'Pull request number', widget: 'text' },
        { path: 'prReference.url', title: 'Pull request URL', widget: 'text' },
        { path: 'prReference.headBranch', title: 'Head branch', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.openOrReuse', approval: {result: 'optional',flow: 'deferred'},
    approvalPolicy: { uiConfirmation: 'direct' },
    examples: { voice: { argsExample: '{"base":"main","head":"feature/example","title":"Example change"}' } },
    title: 'Open or reuse pull request',
    description: 'Create a pull request or return an existing one for the current branch.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.openOrReuse',
      sdkMethod: 'scm.pullRequest.openOrReuse',
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true,
    outputSchema: ScmPullRequestOpenOrReuseResponseSchema,
    inputSchema: ScmPullRequestOpenOrReuseRequestSchema,
    inputHints: {
      description: 'Open a pull request for the current branch or reuse the one that already exists.',
      title: 'Open or reuse pull request',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'providerId', title: 'Provider id', widget: 'text' },
        { path: 'base', title: 'Base branch', widget: 'text', required: true },
        { path: 'head', title: 'Head branch', widget: 'text' },
        { path: 'title', title: 'Title', widget: 'text' },
        { path: 'body', title: 'Body', widget: 'textarea' },
        { path: 'draft', title: 'Draft', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.openCompose', approval: {result: 'required'},
    title: 'Open pull-request compose URL',
    description: 'Build a provider-approved compose URL for the current branch.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.openCompose',
      sdkMethod: 'scm.pullRequest.openCompose',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'read', hostingCredentials: true,
    outputSchema: ScmPullRequestOpenComposeResponseSchema,
    inputSchema: ScmPullRequestOpenComposeRequestSchema,
    inputHints: {
      description: 'Prepare a link to the hosting provider’s pull-request form for this branch.',
      title: 'Open pull-request compose URL',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'providerId', title: 'Provider id', widget: 'text' },
        { path: 'base', title: 'Base branch', widget: 'text', required: true },
        { path: 'head', title: 'Head branch', widget: 'text', required: true },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.checkout', approval: {result: 'optional',flow: 'deferred'},
    examples: { voice: { argsExample: '{"prReference":{"number":42}}' } },
    workspaceWrite: true,
    titleKey: "files.branchMenu.pullRequests.checkoutLocalTitle",
    title: 'Check out pull request',
    description: 'Check out a pull request reference in the current repository.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.checkout',
      sdkMethod: 'scm.pullRequest.checkout',
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'write', changesAccount: false, hostingCredentials: true,
    outputSchema: ScmPullRequestCheckoutResponseSchema,
    inputSchema: ScmPullRequestCheckoutRequestSchema,
    inputHints: {
      description: 'Check out the selected pull request in the current repository.',
      title: 'Check out pull request',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'prReference.number', title: 'Pull request number', widget: 'text' },
        { path: 'prReference.url', title: 'Pull request URL', widget: 'text' },
        { path: 'prReference.headBranch', title: 'Head branch', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.prepareWorktree', approval: {result: 'optional',flow: 'deferred'},
    workspaceWrite: true,
    title: 'Prepare pull-request worktree',
    description: 'Prepare a local worktree for a pull request reference.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.prepareWorktree',
      sdkMethod: 'scm.pullRequest.prepareWorktree',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'write', changesAccount: false,
    outputSchema: ScmPullRequestPrepareWorktreeResponseSchema,
    inputSchema: ScmPullRequestPrepareWorktreeRequestSchema,
    inputHints: {
      description: 'Prepare a separate local worktree for the selected pull request.',
      title: 'Prepare pull-request worktree',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        { path: 'sourcePath', title: 'Source path', widget: 'text', required: true },
        { path: 'prReference.number', title: 'Pull request number', widget: 'text' },
        { path: 'prReference.url', title: 'Pull request URL', widget: 'text' },
        { path: 'prReference.headBranch', title: 'Head branch', widget: 'text' },
        {
          path: 'mode',
          title: 'Mode',
          widget: 'select',
          options: [
            { value: 'local', label: 'Local checkout' },
            { value: 'worktree', label: 'Worktree' },
          ],
        },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.reviewWorkspace.materializePrepared', approval: {result: 'optional',flow: 'deferred'},
    workspaceWrite: true,
    title: 'Materialize or verify prepared review workspace',
    description: 'Materialize prepared checkout facts or read the local HEAD of an already-prepared path in one exact selected workspace.',
    safety: 'danger',
    safetyForInput: (input) => {
      const parsed = ScmReviewWorkspaceMaterializePreparedRequestSchema.safeParse(input);
      return parsed.success && parsed.data.verification !== undefined ? 'safe' : 'danger';
    },
    placements: [],
    bindings: {
      sdkMethod: 'scm.reviewWorkspace.materializePrepared',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: false,
      mcp: false,
      cli: false,
      rpc: false,
    },
    sideEffectClass: 'write', changesAccount: false,
    outputSchema: ScmReviewWorkspaceMaterializePreparedResponseSchema,
    inputSchema: ScmReviewWorkspaceMaterializePreparedRequestSchema,
    inputHints: {
      title: 'Materialize prepared review workspace',
      fields: [
        { path: 'cwd', title: 'Selected workspace root', widget: 'text', required: true },
        { path: 'displayName', title: 'Workspace label', widget: 'text', required: true },
        { path: 'sourceTip', title: 'Provider-authorized source tip', widget: 'json', required: true },
        { path: 'verification', title: 'Already-prepared path verification', widget: 'json' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.pullRequest.runStacked', approval: {result: 'optional',flow: 'deferred'},
    workspaceWrite: true,
    title: 'Run stacked pull-request workflow',
    description: 'Run a structured branch, commit, push, and pull-request workflow.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.pullRequest.runStacked',
      sdkMethod: 'scm.pullRequest.runStacked',
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'danger', changesAccount: false,
    outputSchema: ScmPullRequestRunStackedResponseSchema,
    inputSchema: ScmPullRequestRunStackedRequestSchema,
    inputHints: {
      description: 'Run the reviewed branch, commit and push steps for a stack of pull requests.',
      title: 'Run stacked pull-request workflow',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text' },
        {
          path: 'action',
          title: 'Action',
          widget: 'select',
          required: true,
          options: [
            { value: 'commit', label: 'Commit' },
            { value: 'push', label: 'Push' },
            { value: 'openOrReuse', label: 'Open or reuse pull request' },
            { value: 'commitAndPush', label: 'Commit and push' },
            { value: 'pushAndOpenOrReuse', label: 'Push and open or reuse pull request' },
            { value: 'commitPushAndOpenOrReuse', label: 'Commit, push, and open or reuse pull request' },
          ],
        },
        { path: 'commitMessage', title: 'Commit message', widget: 'textarea' },
        { path: 'featureBranch', title: 'Feature branch', widget: 'text' },
        { path: 'filePaths', title: 'File paths', widget: 'text_list', listSeparator: 'newline' },
        { path: 'base', title: 'Base branch', widget: 'text' },
        { path: 'head', title: 'Head branch', widget: 'text' },
        { path: 'title', title: 'Pull request title', widget: 'text' },
        { path: 'body', title: 'Pull request body', widget: 'textarea' },
        {
          path: 'defaultBranchPushPolicy',
          title: 'Default-branch push policy',
          widget: 'select',
          options: [
            { value: 'allow', label: 'Allow' },
            { value: 'requires-feature-branch', label: 'Require feature branch' },
            { value: 'deny', label: 'Deny' },
          ],
        },
      ],
    },
  }),
] as const);

const SCM_GIT_ACTION_SPECS_REPOSITORY: readonly [
  ScmActionSpecDefinition<'scm.repository.discover', typeof ScmRepositoryDiscoverRequestSchema, typeof ScmRepositoryDiscoverResponseSchema>,
  ScmActionSpecDefinition<'scm.repository.clone', typeof ScmRepositoryCloneInputSchema, typeof ScmRepositoryCloneOutputSchema>,
  ScmActionSpecDefinition<'scm.repository.init', typeof ScmRepositoryInitRequestSchema, typeof ScmRepositoryInitResponseSchema>,
  ScmActionSpecDefinition<'scm.repository.removeIndexLock', typeof ScmRepositoryRemoveIndexLockRequestSchema, typeof ScmRepositoryRemoveIndexLockResponseSchema>,
  ScmActionSpecDefinition<'scm.hostingRepository.resolveAddress', typeof ScmHostingRepositoryResolveAddressRequestV1Schema, typeof ScmHostingRepositoryResolveAddressResponseV1Schema>,
  ScmActionSpecDefinition<'scm.hostingRepository.get', typeof ScmHostingRepositoryGetRequestV1Schema, typeof ScmHostingRepositoryGetResponseV1Schema>,
  ScmActionSpecDefinition<'scm.hostingRepository.describePublishTargets', typeof ScmHostingRepositoryDescribePublishTargetsRequestSchema, typeof ScmHostingRepositoryDescribePublishTargetsResponseSchema>,
  ScmActionSpecDefinition<'scm.hostingRepository.publish', typeof ScmHostingRepositoryPublishRequestSchema, typeof ScmHostingRepositoryPublishResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.capture', typeof SessionScmComparisonCaptureInputSchema, typeof ScmComparisonCaptureActionOutputSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.draftPullRequest', typeof ScmDiffSummaryGenerateInputSchema, typeof ScmDiffSummaryGenerateOutputSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.generate', typeof ScmDiffSummaryGenerateInputSchema, typeof ScmDiffSummaryGenerateOutputSchema>,
] = lazyActionSpecArray(() => [
  defineScmActionSpec({
    id: 'scm.repository.discover', approval: { result: 'required' },
    localRepository: 'read',
    title: 'Find existing clones',
    description: 'Find matching repository origins in the immediate child folders of a selected directory.',
    safety: 'safe', placements: [], sideEffectClass: 'read',
    bindings: { rpcMethod: 'scm.repository.discover', sdkMethod: 'scm.repository.discover' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmRepositoryDiscoverRequestSchema,
    outputSchema: ScmRepositoryDiscoverResponseSchema,
    inputHints: { description: 'Look in the selected directory for existing clones that match a repository origin.', title: 'Find existing clones', fields: [
      { path: 'cwd', title: 'Folder to search', widget: 'text', required: true },
      { path: 'repositories', title: 'Repository identities', widget: 'json', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.repository.clone', approval: {result: 'optional',flow: 'deferred'},
    workspaceWrite: true,
    title: 'Clone source-control repository',
    description: 'Clone a hosting-provider repository into an explicitly selected local destination.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.repository.clone',
      sdkMethod: 'scm.repository.clone',
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true,
    outputSchema: ScmRepositoryCloneOutputSchema,
    inputSchema: ScmRepositoryCloneInputSchema,
    inputHints: {
      description: 'Clone the selected repository into a local destination.',
      title: 'Clone source-control repository',
      fields: [
        { path: 'provider', title: 'Hosting provider (json)', widget: 'textarea', required: true },
        { path: 'repository', title: 'Repository (json)', widget: 'textarea', required: true },
        { path: 'destinationParentPath', title: 'Destination parent directory', widget: 'text', required: true },
        { path: 'destinationDirectoryName', title: 'Destination directory name', widget: 'text', required: true },
        {
          path: 'protocol',
          title: 'Clone protocol',
          widget: 'select',
          required: true,
          options: SourceControlCloneProtocolSchema.options.map((value: SourceControlCloneProtocol) => ({
            value,
            label: value.toUpperCase(),
          })),
        },
        { path: 'confirmed', title: 'Confirm repository clone', widget: 'boolean', required: true },
        { path: 'authorizationToken', title: 'Authorization token', widget: 'text', required: true },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.repository.init', approval: {result: 'optional',flow: 'deferred'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Initialize source-control repository',
    description: 'Initialize source control for a directory through the SCM provisioning route.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.repository.init',
      sdkMethod: 'scm.repository.init',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'write', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    outputSchema: ScmRepositoryInitResponseSchema,
    inputSchema: ScmRepositoryInitRequestSchema,
    inputHints: {
      description: 'Initialize source control in the selected directory.',
      title: 'Initialize source-control repository',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
        { path: 'initialBranch', title: 'Initial branch', widget: 'text' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.repository.removeIndexLock', approval: {result: 'optional',flow: 'deferred'},
    workspaceWrite: true,
    title: 'Remove stale source-control index lock',
    description: 'Remove a confirmed stale Git index lock using backend-owned path resolution.',
    safety: 'danger',
    approvalPolicy: { uiConfirmation: 'direct' },
    placements: [],
    bindings: {
      rpcMethod: 'scm.repository.removeIndexLock',
      sdkMethod: 'scm.repository.removeIndexLock',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'danger', changesAccount: false, localRepository: 'write', memberFolderWrite: true,
    outputSchema: ScmRepositoryRemoveIndexLockResponseSchema,
    inputSchema: ScmRepositoryRemoveIndexLockRequestSchema,
    inputHints: {
      description: 'Remove the selected repository’s index lock after confirming it is stale.',
      title: 'Remove stale source-control index lock',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
        { path: 'confirmed', title: 'Confirm stale index-lock removal', widget: 'boolean', required: true },
        { path: 'confirmationToken', title: 'Confirmation token', widget: 'text', required: true },
      ],
    },
  }),
  defineScmActionSpec({
    id: SCM_HOSTING_REPOSITORY_RESOLVE_ADDRESS_ACTION_ID_V1, approval: {result: 'required'},
    title: 'Resolve repository address',
    description: 'Resolve a credential-free repository address through the App’s GitHub contribution or the selected Machine’s SCM hosting providers.',
    safety: 'safe', placements: [], sideEffectClass: 'read',
    executionPlacements: ['machine', 'client'],
    bindings: { rpcMethod: RPC_METHODS.SCM_HOSTING_REPOSITORY_RESOLVE_ADDRESS, sdkMethod: 'scm.hostingRepository.resolveAddress',
      mcpToolName: 'scm_hosting_repository_resolve_address', voiceClientToolName: 'resolveScmRepositoryAddress' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    cli: { commands: [{ path: ['scm', 'hosting-repository', 'resolve-address'], visibility: 'canonical' }] },
    inputSchema: ScmHostingRepositoryResolveAddressRequestV1Schema,
    outputSchema: ScmHostingRepositoryResolveAddressResponseV1Schema,
    inputHints: { description: 'Identify the hosting provider and repository from an address without embedded credentials.', title: 'Resolve repository address', fields: [{ path: 'address', title: 'Repository address', widget: 'text', required: true }] },
  }),
  defineScmActionSpec({
    id: 'scm.hostingRepository.get', approval: {result: 'required'},
    title: 'Read hosting repository',
    description: 'Read authoritative public repository metadata through the selected Machine’s SCM hosting provider.',
    safety: 'safe', placements: [], sideEffectClass: 'read', hostingCredentials: true,
    bindings: { rpcMethod: RPC_METHODS.SCM_HOSTING_REPOSITORY_GET, sdkMethod: 'scm.hostingRepository.get' },
    surfaces: { ui: true, voice: false, agent: true, mcp: true, cli: true, rpc: true },
    cli: { commands: [{ path: ['scm', 'hosting-repository', 'get'], visibility: 'canonical' }] },
    inputSchema: ScmHostingRepositoryGetRequestV1Schema,
    outputSchema: ScmHostingRepositoryGetResponseV1Schema,
    inputHints: { description: 'Read the repository’s public details from its hosting provider.', title: 'Read hosting repository', fields: [{ path: 'selector', title: 'Repository selector', widget: 'json', required: true }] },
  }),
  defineScmActionSpec({
    id: 'scm.hostingRepository.describePublishTargets', approval: {result: 'required'},
    title: 'Describe hosting repository publish targets',
    description: 'Describe authenticated hosting-provider targets that can receive a repository publish.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: 'scm.hostingRepository.describePublishTargets',
      sdkMethod: 'scm.hostingRepository.describePublishTargets',
    },
    surfaces: {
      ui: false,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'read', hostingCredentials: true,
    outputSchema: ScmHostingRepositoryDescribePublishTargetsResponseSchema,
    inputSchema: ScmHostingRepositoryDescribePublishTargetsRequestSchema,
    inputHints: {
      description: 'See which destinations your hosting Account can publish a repository to.',
      title: 'Describe hosting repository publish targets',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
        {
          path: 'providerKind',
          title: 'Hosting provider',
          widget: 'select',
          options: [
            { value: 'github', label: 'GitHub' },
            { value: 'gitlab', label: 'GitLab' },
            { value: 'bitbucket', label: 'Bitbucket' },
            { value: 'custom', label: 'Custom' },
            { value: 'unknown', label: 'Unknown' },
          ],
        },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.hostingRepository.publish', approval: {result: 'optional',flow: 'deferred'},
    approvalPolicy: { uiConfirmation: 'direct' },
    workspaceWrite: true,
    title: 'Publish repository to hosting provider',
    description: 'Create or bind a hosting repository and publish the active source-control state.',
    safety: 'danger',
    placements: [],
    bindings: {
      rpcMethod: 'scm.hostingRepository.publish',
      sdkMethod: 'scm.hostingRepository.publish',
    },
    surfaces: {
      ui: true,
      voice: false,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'external', changesAccount: false, hostingCredentials: true,
    outputSchema: ScmHostingRepositoryPublishResponseSchema,
    inputSchema: ScmHostingRepositoryPublishRequestSchema,
    inputHints: {
      description: 'Create or link a hosted repository and publish the selected source-control state.',
      title: 'Publish repository to hosting provider',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
        {
          path: 'providerKind',
          title: 'Hosting provider',
          widget: 'select',
          required: true,
          options: [
            { value: 'github', label: 'GitHub' },
            { value: 'gitlab', label: 'GitLab' },
            { value: 'bitbucket', label: 'Bitbucket' },
            { value: 'custom', label: 'Custom' },
            { value: 'unknown', label: 'Unknown' },
          ],
        },
        { path: 'owner', title: 'Owner', widget: 'text', required: true },
        {
          path: 'ownerKind',
          title: 'Owner kind',
          widget: 'select',
          options: [
            { value: 'user', label: 'User' },
            { value: 'org', label: 'Organization' },
          ],
        },
        { path: 'repositoryName', title: 'Repository name', widget: 'text', required: true },
        {
          path: 'visibility',
          title: 'Visibility',
          widget: 'select',
          required: true,
          options: [
            { value: 'private', label: 'Private' },
            { value: 'public', label: 'Public' },
            { value: 'internal', label: 'Internal' },
          ],
        },
        { path: 'description', title: 'Description', widget: 'textarea' },
        { path: 'remoteName', title: 'Remote name', widget: 'text' },
        {
          path: 'remoteUrlKind',
          title: 'Remote URL kind',
          widget: 'select',
          options: [
            { value: 'https', label: 'HTTPS' },
            { value: 'ssh', label: 'SSH' },
          ],
        },
        {
          path: 'remoteConflictStrategy',
          title: 'Remote conflict strategy',
          widget: 'select',
          options: [
            { value: 'fail', label: 'Fail' },
            { value: 'set-url', label: 'Set URL' },
          ],
        },
        { path: 'pushCurrentBranch', title: 'Push current branch', widget: 'boolean' },
      ],
    },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.capture', returnsContent: 'files', approval: {result: 'required'},
    sessionTarget: { field: 'sessionId', cardinality: 'one' },
    executionPlacementForInput: sessionScmExecutionPlacement,
    examples: { voice: { argsExample: '{"cwd":"/repo","source":{"kind":"workingTree"}}' } },
    title: 'Capture source-control comparison',
    description: 'Read comparison inventory and evidence without starting model analysis.',
    safety: 'safe', placements: [],
    bindings: { rpcMethod: RPC_METHODS.SCM_DIFF_SUMMARY_CAPTURE, sdkMethod: 'scm.diffSummary.capture', mcpToolName: 'scm_diff_summary_capture', voiceClientToolName: 'captureScmComparison' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'capture'], visibility: 'canonical' }] },
    sideEffectClass: 'read',
    inputSchema: SessionScmComparisonCaptureInputSchema,
    outputSchema: ScmComparisonCaptureActionOutputSchema,
    inputHints: { description: 'Capture the changes and supporting evidence for a comparison.', title: 'Capture comparison', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' },
      { path: 'source.kind', title: 'Comparison source', widget: 'text' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.draftPullRequest', approval: { result: 'required' },
    title: 'Draft pull request description',
    description: 'Draft an editable repository-template description from captured changes and recorded Session command outcomes. Does not publish a pull request.',
    safety: 'safe', placements: [],
    bindings: { rpcMethod: RPC_METHODS.SCM_DIFF_SUMMARY_DRAFT_PULL_REQUEST,
      sdkMethod: 'scm.diffSummary.draftPullRequest', mcpToolName: 'scm_diff_summary_draft_pull_request',
      voiceClientToolName: 'draftScmPullRequestDescription' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    sideEffectClass: 'external', changesAccount: false,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'draft-pull-request'], visibility: 'canonical' }] },
    inputSchema: ScmDiffSummaryGenerateInputSchema,
    outputSchema: ScmDiffSummaryGenerateOutputSchema,
    inputHints: { description: 'Draft an editable pull-request description from the captured comparison and repository template.', title: 'Draft pull request description', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'sessionId', title: 'Testing context Session', widget: 'text' },
      { path: 'source.kind', title: 'Comparison source', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.generate', approval: {result: 'required'},
    examples: { voice: { argsExample: '{"cwd":"/repo","source":{"kind":"workingTree"},"outputs":["summary"]}' } },
    title: 'Generate source-control diff summary',
    description: 'Capture comparison evidence and start retained summary, walkthrough, or commit-plan analysis.',
    safety: 'safe',
    placements: [],
    bindings: {
      rpcMethod: RPC_METHODS.SCM_DIFF_SUMMARY_GENERATE,
      sdkMethod: 'scm.diffSummary.generate',
      mcpToolName: 'scm_diff_summary_generate',
      voiceClientToolName: 'generateScmDiffSummary',
    },
    surfaces: {
      ui: true,
      voice: true,
      agent: true,
      mcp: true,
      cli: true,
      rpc: true,
    },
    sideEffectClass: 'external', changesAccount: false,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'generate'], visibility: 'canonical' }] },
    outputSchema: ScmDiffSummaryGenerateOutputSchema,
    inputSchema: ScmDiffSummaryGenerateInputSchema,
    inputHints: {
      title: 'Generate diff summary',
      description: 'Read captured changes immediately while the selected session analyses them. Turn and session evidence is resolved by the host.',
      fields: [
        { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
        { path: 'sessionId', title: 'Session id', prompt: 'Which session?', widget: 'text' },
        {
          path: 'source.kind',
          title: 'Summary source',
          widget: 'select',
          required: true,
          options: [
            { value: 'turnCheckpoint', label: 'Turn checkpoint' },
            { value: 'workingTree', label: 'Working tree' },
            { value: 'session', label: 'This session' },
            { value: 'branch', label: 'Branch versus base' },
            { value: 'commit', label: 'Commit' },
            { value: 'pullRequest', label: 'Pull request' },
          ],
        },
        { path: 'turnId', title: 'Turn id', widget: 'text' },
        { path: 'checkpointReceiptId', title: 'Checkpoint receipt id', widget: 'text' },
        { path: 'modelSelector.profileId', title: 'Model profile id', widget: 'text' },
        { path: 'modelSelector.modelId', title: 'Model id', widget: 'text' },
        { path: 'modelSelector.backendTargetKey', title: 'Backend target key', widget: 'text' },
        { path: 'investigateSurroundingFiles', title: 'Read surrounding files at captured endpoints', widget: 'boolean' },
      ],
    },
  }),
] as const);

const SCM_DIFF_SUMMARY_RESULT_ACTION_SPECS: readonly [
  ScmActionSpecDefinition<'scm.diffSummary.result.list', typeof ScmDiffSummaryResultListInputSchema, typeof ScmDiffSummaryResultListResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.result.clear', typeof ScmDiffSummaryResultClearInputSchema, typeof ScmDiffSummaryResultClearResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.commitPlan.accept', typeof ScmCommitPlanAcceptInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.commitPlan.stop', typeof ScmCommitPlanControlInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.commitPlan.includeHookChanges', typeof ScmCommitPlanIncludeHookChangesInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.commitPlan.cancel', typeof ScmCommitPlanControlInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.commitPlan.recover', typeof ScmCommitPlanControlInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.reviewed.mark', typeof ScmReviewedMarkInputSchema, typeof ScmReviewedMarkResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.reviewed.unmark', typeof ScmReviewedUnmarkInputSchema, typeof ScmReviewedMarkResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.result.read', typeof ScmDiffSummaryResultReadInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.result.edit', typeof ScmDiffSummaryResultEditInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.result.undo', typeof ScmDiffSummaryResultRevisionInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.result.delete', typeof ScmDiffSummaryResultRevisionInputSchema, typeof ScmDiffSummaryResultDeleteResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.refine', typeof ScmDiffSummaryRefineInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.addOutputs', typeof ScmDiffSummaryAddOutputsInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
  ScmActionSpecDefinition<'scm.diffSummary.discuss', typeof ScmDiffSummaryDiscussInputSchema, typeof ScmDiffSummaryResultResponseSchema>,
] = lazyActionSpecArray(() => [
  defineScmActionSpec({
    id: 'scm.diffSummary.result.list', returnsContent: 'none', approval: {result: 'required'}, title: 'List saved change explanations',
    description: 'Read permitted saved results, storage usage and available seven-day cost records from the selected machine.',
    safety: 'safe', placements: [], sideEffectClass: 'read',
    bindings: { rpcMethod: 'scm.diffSummary.result.list', sdkMethod: 'scm.diffSummary.result.list', mcpToolName: 'scm_diff_summary_result_list', voiceClientToolName: 'listScmDiffSummaryResults' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultListInputSchema, outputSchema: ScmDiffSummaryResultListResponseSchema,
    examples: { voice: { argsExample: '{}' } },
    inputHints: { description: 'See saved change explanations, how much storage they use and recent analysis costs when known.', title: 'List saved change explanations', fields: [] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.result.clear', approval: {result: 'required'}, title: 'Clear selected saved change explanations',
    irreversible: true,
    description: 'Delete only explicitly listed saved revisions and their manual edits on the selected machine, then reset personal reviewed marks only for comparison scopes with no surviving saved result on that machine. Cleanup failures retain deletion receipts and provide a marks-only Reset retry.',
    safety: 'danger', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.result.clear', sdkMethod: 'scm.diffSummary.result.clear', mcpToolName: 'scm_diff_summary_result_clear', voiceClientToolName: 'clearScmDiffSummaryResults' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultClearInputSchema, outputSchema: ScmDiffSummaryResultClearResponseSchema,
    examples: { voice: { argsExample: '{"results":[{"cwd":"/repo","resultId":"saved-result","expectedRevision":1,"comparisonId":"saved-comparison"}]}' } },
    inputHints: { description: 'Delete the chosen explanations and their edits. Reviewed marks clear only when no saved result remains for that comparison.', title: 'Clear selected saved change explanations', fields: [
      { path: 'results', title: 'Exact saved result revisions', widget: 'json', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.commitPlan.accept', approval: {result: 'required'}, title: 'Accept and apply commit proposals',
    description: 'Apply the exact ordered pending proposal bound to the checkout and current saved revision.',
    safety: 'danger', workspaceWrite: true, placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.commitPlan.accept', sdkMethod: 'scm.diffSummary.commitPlan.accept', mcpToolName: 'scm_diff_summary_commit_plan_accept', voiceClientToolName: 'acceptScmCommitPlan' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmCommitPlanAcceptInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'commit-plan', 'accept'], visibility: 'canonical' }] },
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"saved-result","expectedRevision":0,"acceptance":{"comparisonId":"pending-comparison","repositoryRootPath":"/repo","expectedHeadOid":null,"expectedRef":"refs/heads/main","groups":[{"id":"first","message":"fix: selected changes","rationale":"Related correction","changeRefs":["change-1"]}],"leftOutChangeRefs":[]}}' } },
    inputHints: { description: 'Accept the displayed proposal and apply its commits in order to the reviewed checkout.', title: 'Accept commit proposals', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'acceptance', title: 'Exact acceptance binding', widget: 'json', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.commitPlan.stop', approval: {result: 'required'}, title: 'Stop after the current commit',
    description: 'Let the active atomic writer finish, then admit no next commit group.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.commitPlan.stop', sdkMethod: 'scm.diffSummary.commitPlan.stop', mcpToolName: 'scm_diff_summary_commit_plan_stop', voiceClientToolName: 'stopScmCommitPlan' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmCommitPlanControlInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'commit-plan', 'stop'], visibility: 'canonical' }] },
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"saved-result","expectedRevision":1}' } },
    inputHints: { description: 'Let the current commit finish before stopping the remaining commit groups.', title: 'Stop commit proposals', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.commitPlan.includeHookChanges', approval: {result: 'required'}, title: 'Include displayed hook changes and commit',
    description: 'Explicitly accept only the displayed hook tree at the current paused revision.',
    safety: 'danger', workspaceWrite: true, placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.commitPlan.includeHookChanges', sdkMethod: 'scm.diffSummary.commitPlan.includeHookChanges', mcpToolName: 'scm_diff_summary_commit_plan_include_hook_changes', voiceClientToolName: 'includeScmCommitPlanHookChanges' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmCommitPlanIncludeHookChangesInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'commit-plan', 'include-hook-changes'], visibility: 'canonical' }] },
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"saved-result","expectedRevision":2,"groupId":"first","beforeTreeOid":"1111111111111111111111111111111111111111","afterTreeOid":"2222222222222222222222222222222222222222"}' } },
    inputHints: { description: 'Include the displayed hook changes in the paused commit and continue.', title: 'Include hook changes', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'groupId', title: 'Paused commit', widget: 'text', required: true },
      { path: 'beforeTreeOid', title: 'Displayed original tree', widget: 'text', required: true },
      { path: 'afterTreeOid', title: 'Displayed hook tree', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.commitPlan.cancel', approval: {result: 'required'}, title: 'Cancel remaining commit proposals',
    description: 'Cancel remaining steps without resetting commits or worktree changes.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.commitPlan.cancel', sdkMethod: 'scm.diffSummary.commitPlan.cancel', mcpToolName: 'scm_diff_summary_commit_plan_cancel', voiceClientToolName: 'cancelScmCommitPlan' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmCommitPlanControlInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'commit-plan', 'cancel'], visibility: 'canonical' }] },
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"saved-result","expectedRevision":1}' } },
    inputHints: { description: 'Cancel the remaining proposals while keeping completed commits and working changes.', title: 'Cancel commit proposals', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.commitPlan.recover', approval: {result: 'required'}, title: 'Reconcile an uncertain commit outcome',
    description: 'Resolve recorded Git publication without retrying or rolling back.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.commitPlan.recover', sdkMethod: 'scm.diffSummary.commitPlan.recover', mcpToolName: 'scm_diff_summary_commit_plan_recover', voiceClientToolName: 'recoverScmCommitPlan' },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmCommitPlanControlInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    cli: { commands: [{ path: ['scm', 'diff-summary', 'commit-plan', 'recover'], visibility: 'canonical' }] },
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"saved-result","expectedRevision":1}' } },
    inputHints: { description: 'Check the recorded publication outcome of a commit without retrying it.', title: 'Reconcile commit outcome', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.reviewed.mark', approval: {result: 'required'}, title: 'Mark changes reviewed',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","changeRefs":["change-main"]}' } },
    description: 'Explicitly mark exact changes reviewed in the authenticated personal Account.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: RPC_METHODS.SCM_DIFF_SUMMARY_REVIEWED_MARK, sdkMethod: 'scm.diffSummary.reviewed.mark', mcpToolName: 'scm_diff_summary_reviewed_mark', voiceClientToolName: 'markScmChangesReviewed' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'reviewed', 'mark'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmReviewedMarkInputSchema, outputSchema: ScmReviewedMarkResponseSchema,
    inputHints: { description: 'Mark the selected changes reviewed in your personal Account.', title: 'Mark changes reviewed', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'v', title: 'Selector version', widget: 'integer' },
      { path: 'resultId', title: 'Saved result', widget: 'text' },
      { path: 'comparisonId', title: 'Captured comparison', widget: 'text' },
      { path: 'source', title: 'Comparison source', widget: 'json' },
      { path: 'sessionId', title: 'Session namespace', widget: 'text' },
      { path: 'changeRefs', title: 'Exact change references', widget: 'text_list', listSeparator: 'newline' },
      { path: 'changeKeys', title: 'Exact content keys', widget: 'text_list', listSeparator: 'newline' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.reviewed.unmark', approval: {result: 'required'}, title: 'Unmark reviewed changes',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","changeRefs":["change-main"]}' } },
    description: 'Explicitly remove personal reviewed marks for exact comparison changes.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: RPC_METHODS.SCM_DIFF_SUMMARY_REVIEWED_UNMARK, sdkMethod: 'scm.diffSummary.reviewed.unmark', mcpToolName: 'scm_diff_summary_reviewed_unmark', voiceClientToolName: 'unmarkScmChangesReviewed' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'reviewed', 'unmark'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmReviewedUnmarkInputSchema, outputSchema: ScmReviewedMarkResponseSchema,
    inputHints: { description: 'Remove your reviewed marks from the selected changes.', title: 'Unmark reviewed changes', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'v', title: 'Selector version', widget: 'integer' },
      { path: 'resultId', title: 'Saved result', widget: 'text' },
      { path: 'comparisonId', title: 'Captured comparison', widget: 'text' },
      { path: 'source', title: 'Comparison source', widget: 'json' },
      { path: 'sessionId', title: 'Session namespace', widget: 'text' },
      { path: 'changeRefs', title: 'Exact change references', widget: 'text_list', listSeparator: 'newline' },
      { path: 'changeKeys', title: 'Exact content keys', widget: 'text_list', listSeparator: 'newline' },
      { path: 'reset', title: 'Reset the review scope', widget: 'boolean' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.result.read', returnsContent: 'files', approval: {result: 'required'}, title: 'Read saved change explanation',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main"}' } },
    description: 'Read the current saved result and revision from its owning machine.',
    safety: 'safe', placements: [], sideEffectClass: 'read',
    bindings: { rpcMethod: 'scm.diffSummary.result.read', sdkMethod: 'scm.diffSummary.result.read', mcpToolName: 'scm_diff_summary_result_read', voiceClientToolName: 'readScmDiffSummaryResult' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'result', 'read'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultReadInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Open the saved explanation of the selected changes from the Machine that holds it.', title: 'Read saved change explanation', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.result.edit', approval: {result: 'required'}, title: 'Edit saved change explanation',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1,"edit":{"kind":"renameWalkthrough","title":"Changes"}}' } },
    description: 'Apply a structured edit to the expected result revision.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.result.edit', sdkMethod: 'scm.diffSummary.result.edit', mcpToolName: 'scm_diff_summary_result_edit', voiceClientToolName: 'editScmDiffSummaryResult' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'result', 'edit'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultEditInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Edit the selected saved change explanation.', title: 'Edit saved change explanation', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'edit', title: 'Structured edit', widget: 'json', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.result.undo', approval: {result: 'required'}, title: 'Undo change explanation edit',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1}' } },
    description: 'Restore the immediate previous output at the expected result revision.',
    safety: 'safe', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.result.undo', sdkMethod: 'scm.diffSummary.result.undo', mcpToolName: 'scm_diff_summary_result_undo', voiceClientToolName: 'undoScmDiffSummaryResult' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'result', 'undo'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultRevisionInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Restore the previous revision of the saved change explanation.', title: 'Undo change explanation edit', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.result.delete', approval: {result: 'required'}, title: 'Delete saved change explanation',
    irreversible: true,
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1}' } },
    description: 'Delete a saved result and its manual edits at the expected revision.',
    safety: 'danger', placements: [], sideEffectClass: 'write', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.result.delete', sdkMethod: 'scm.diffSummary.result.delete', mcpToolName: 'scm_diff_summary_result_delete', voiceClientToolName: 'deleteScmDiffSummaryResult' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'result', 'delete'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryResultRevisionInputSchema, outputSchema: ScmDiffSummaryResultDeleteResponseSchema,
    inputHints: { description: 'Delete the saved change explanation and its edits.', title: 'Delete saved change explanation', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.refine', approval: {result: 'required'}, title: 'Refine change explanation',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1,"output":"summary","instructions":"Explain the user-visible changes."}' } },
    description: 'Request targeted structured refinement without overwriting newer edits.',
    safety: 'safe', placements: [], sideEffectClass: 'external', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.refine', sdkMethod: 'scm.diffSummary.refine', mcpToolName: 'scm_diff_summary_refine', voiceClientToolName: 'refineScmDiffSummary' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'refine'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryRefineInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Ask for a focused revision to a saved explanation while preserving newer edits.', title: 'Refine change explanation', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'output', title: 'Requested output', widget: 'text', required: true },
      { path: 'instructions', title: 'Refinement instructions', widget: 'textarea', required: true },
      { path: 'stopIds', title: 'Selected stops', widget: 'text_list', listSeparator: 'newline' },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.addOutputs', approval: {result: 'required'}, title: 'Add change explanation outputs',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1,"outputs":["walkthrough"]}' } },
    description: 'Continue the saved comparison analysis with additional requested outputs.',
    safety: 'safe', placements: [], sideEffectClass: 'external', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.addOutputs', sdkMethod: 'scm.diffSummary.addOutputs', mcpToolName: 'scm_diff_summary_add_outputs', voiceClientToolName: 'addScmDiffSummaryOutputs' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'add-outputs'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryAddOutputsInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Generate more outputs from the saved comparison, such as a requested explanation or draft.', title: 'Add change explanation outputs', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'outputs', title: 'Requested outputs', widget: 'text_list', listSeparator: 'newline', required: true },
    ] },
  }),
  defineScmActionSpec({
    id: 'scm.diffSummary.discuss', approval: {result: 'required'}, title: 'Discuss change explanation',
    examples: { voice: { argsExample: '{"cwd":"/repo","resultId":"result-main","expectedRevision":1,"message":"What should I review first?"}' } },
    description: 'Send a follow-up to the actual retained generator or explicitly start a seeded conversation.',
    safety: 'safe', placements: [], sideEffectClass: 'external', changesAccount: false,
    bindings: { rpcMethod: 'scm.diffSummary.discuss', sdkMethod: 'scm.diffSummary.discuss', mcpToolName: 'scm_diff_summary_discuss', voiceClientToolName: 'discussScmDiffSummary' },
    cli: { commands: [{ path: ['scm', 'diff-summary', 'discuss'], visibility: 'canonical' }] },
    surfaces: { ui: true, voice: true, agent: true, mcp: true, cli: true, rpc: true },
    inputSchema: ScmDiffSummaryDiscussInputSchema, outputSchema: ScmDiffSummaryResultResponseSchema,
    inputHints: { description: 'Ask a follow-up about a saved explanation in its original conversation or a new conversation with that context.', title: 'Discuss change explanation', fields: [
      { path: 'cwd', title: 'Repository directory', widget: 'text', required: true },
      { path: 'resultId', title: 'Saved result', widget: 'text', required: true },
      { path: 'expectedRevision', title: 'Expected revision', widget: 'text', required: true },
      { path: 'message', title: 'Message', widget: 'textarea', required: true },
      { path: 'stopIds', title: 'Selected stops', widget: 'text_list', listSeparator: 'newline' },
      { path: 'startNew', title: 'Start a seeded conversation', widget: 'boolean' },
    ] },
  }),

] as const);

// Preserve exact Action/schema correlations without serializing one oversized tuple.
export const SCM_GIT_ACTION_SPECS: readonly (
  | (typeof SCM_GIT_ACTION_SPECS_PREFIX)[number]
  | (typeof SCM_GIT_ACTION_SPECS_REMOTE_AND_REVIEW)[number]
  | (typeof SCM_GIT_ACTION_SPECS_REPOSITORY)[number]
  | (typeof SCM_DIFF_SUMMARY_RESULT_ACTION_SPECS)[number]
)[] = lazyActionSpecArray(() => [...SCM_GIT_ACTION_SPECS_PREFIX, ...SCM_GIT_ACTION_SPECS_REMOTE_AND_REVIEW,
  ...SCM_GIT_ACTION_SPECS_REPOSITORY, ...SCM_DIFF_SUMMARY_RESULT_ACTION_SPECS]);

/** A projection of the declaration owner, not a separate operation taxonomy. */
export function getScmRpcSideEffectClass(method: string) {
  return findScmRpcSpec(method)?.sideEffectClass;
}

function readScmLocalRepositoryAccess(method: string) {
  return method === RPC_METHODS.SCM_WORKSPACE_WATCH ? 'read' : findScmRpcSpec(method)?.localRepository;
}

/** Local repository reads a Can use person may run, including internal observation. */
export function isScmLocalRepositoryReadRpcMethod(method: string): boolean {
  return readScmLocalRepositoryAccess(method) === 'read';
}

/** Local repository work a Can use person runs as their member user, only in their own member folder. */
export function isScmMemberFolderRpcMethod(method: string): boolean {
  return isScmLocalRepositoryReadRpcMethod(method) || findScmRpcSpec(method)?.memberFolderWrite === true;
}

/** The managed workspace carries its exact placement through these RPCs. */
export function supportsManagedWorkspaceScmRpcMethod(method: string): boolean {
  return method === RPC_METHODS.SCM_COMMIT_CREATE || method === RPC_METHODS.SCM_REMOTE_PUSH
    || findScmRpcSpec(method)?.localRepository === 'read';
}

/** A projection of `localRepository` on the declaration owner: any read or write that runs as the folder's owner. */
export function isScmLocalRepositoryRpcMethod(method: string): boolean {
  return readScmLocalRepositoryAccess(method) !== undefined;
}

/** A projection of `hostingCredentials` on the declaration owner. */
export function isScmHostingCredentialRpcMethod(method: string): boolean {
  return findScmRpcSpec(method)?.hostingCredentials === true;
}

function findScmRpcSpec(method: string) {
  return SCM_GIT_ACTION_SPECS.find((spec) => spec.bindings && 'rpcMethod' in spec.bindings && spec.bindings.rpcMethod === method);
}
