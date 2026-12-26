/**
 * How a source-control approval or confirmation reads to the person deciding it: the exact files
 * affected and, for irreversible effects, that they cannot be restored. The Action specs keep their
 * technical descriptions for agents and forms. Without a summary the confirmation would repeat the
 * Action title as its own body.
 */
import { describeWorkspaceRelativePath } from './filesystemApprovalPresentation.js';
import { ScmChangeDiscardRequestSchema, type ScmCommitCreateRequest } from '../../scm/index.js';
import { readRecord } from '../../inputs/inputRecords.js';
import type { ApprovalPresentationContext } from './definition.js';
import { joinApprovalSentences, phrase } from './approvalPhrase.js';

const NAMED_FILE_LIMIT = 3;

function readDiscardPaths(input: unknown): string[] {
  const entries = input && typeof input === 'object' ? (input as { entries?: unknown }).entries : null;
  if (!Array.isArray(entries)) return [];
  const paths: string[] = [];
  for (const entry of entries) {
    const path = entry && typeof entry === 'object' ? (entry as { path?: unknown }).path : null;
    const named = typeof path === 'string' ? describeWorkspaceRelativePath(null, path) : null;
    if (named) paths.push(named);
  }
  return paths;
}

/** "Discard your changes to a.ts on main in field-guide." and how many files are deleted because they are new; then, on its own line, "This can’t be undone." For many files, the first three are named. */
export function describeScmChangeDiscardApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const paths = readDiscardPaths(input);
  if (!paths.length) return null;
  const parsed = ScmChangeDiscardRequestSchema.safeParse(input);
  const entries = parsed.success ? parsed.data.entries : [];
  if (entries.length && entries.every(entry => entry.kind === 'comparison')) {
    return entries.map((entry, index) => {
      if (entry.kind !== 'comparison') return '';
      const count = Array.isArray(entry.changeKeys) ? entry.changeKeys.length : Array.isArray(entry.changeRefs) ? entry.changeRefs.length : null;
      const file = nameFiles([paths[index]!], context);
      if (count !== null) return count === 1
        ? phrase(context, 'Revert {count} change in {file}.', { count, file })
        : phrase(context, 'Revert {count} changes in {file}.', { count, file });
      const source = entry.against?.source;
      return source?.kind === 'turnCheckpoint' && source.turnId
        ? phrase(context, 'Restore {file} to before turn {turnId}.', { file, turnId: source.turnId })
        : phrase(context, 'Restore {file} to its comparison before state.', { file });
    }).join('\n');
  }
  const created = entries.filter(entry => entry.kind === 'untracked' || entry.kind === 'added' || entry.kind === 'copied').length;
  const removed = !created ? '' : paths.length === 1 ? phrase(context, 'It is new and will be deleted.')
    : created === paths.length ? phrase(context, 'All of them are new and will be deleted.')
      : created === 1 ? phrase(context, '{count} of them is new and will be deleted.', { count: created })
        : phrase(context, '{count} of them are new and will be deleted.', { count: created });
  const files = nameFiles(paths, context);
  const { name: repository, branch } = context?.scmRepository ?? {};
  const discard = branch ? repository
    ? phrase(context, 'Discard your changes to {files} on {branch} in {repository}.', { files, branch, repository })
    : phrase(context, 'Discard your changes to {files} on {branch}.', { files, branch })
    : repository ? phrase(context, 'Discard your changes to {files} in {repository}.', { files, repository })
      : phrase(context, 'Discard your changes to {files}.', { files });
  return `${removed ? joinApprovalSentences(context, discard, removed) : discard}\n${phrase(context, 'This can’t be undone.')}`;
}

const countFiles = (context: ApprovalPresentationContext | undefined, count: number): string => count === 1
  ? phrase(context, '{count} file', { count }) : phrase(context, '{count} files', { count });

/** "a.ts", "a.ts and b.ts", or for many files their number and the first three. */
function nameFiles(paths: readonly string[], context: ApprovalPresentationContext | undefined): string {
  if (context?.withoutFileNames) return countFiles(context, paths.length);
  const [first, second, third] = paths as readonly [string, string, string];
  if (paths.length === 1) return first;
  if (paths.length === 2) return phrase(context, '{first} and {second}', { first, second });
  if (paths.length === NAMED_FILE_LIMIT) return phrase(context, '{first}, {second} and {third}', { first, second, third });
  return phrase(context, '{count} files: {first}, {second}, {third} and {more} more',
    { count: paths.length, first, second, third, more: paths.length - NAMED_FILE_LIMIT });
}

/** "Commit all your changes in 3 files to main in field-guide." The message is a field of its own. */
export function describeScmCommitCreateApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string {
  const { mode, scope, patches } = readRecord(input) as Partial<ScmCommitCreateRequest>;
  const { name: repository, branch, changedFiles } = context?.scmRepository ?? {};
  if (mode === 'amend') return branch ? repository
    ? phrase(context, 'Replace the last commit on {branch} in {repository}.', { branch, repository })
    : phrase(context, 'Replace the last commit on {branch}.', { branch })
    : repository ? phrase(context, 'Replace the last commit in {repository}.', { repository })
      : phrase(context, 'Replace the last commit.');
  const what = scope?.kind === 'all-pending' ? phrase(context, 'all your changes')
    : scope ? phrase(context, 'your changes in {files}', { files: nameFiles(scope.include.map(path => describeWorkspaceRelativePath(null, path) ?? path), context) })
      : patches ? phrase(context, 'the selected changes') : phrase(context, 'the staged changes');
  const changes = changedFiles === undefined ? what : phrase(context, '{changes} in {files}', { changes: what, files: countFiles(context, changedFiles) });
  return branch ? repository
    ? phrase(context, 'Commit {changes} to {branch} in {repository}.', { changes, branch, repository })
    : phrase(context, 'Commit {changes} to {branch}.', { changes, branch })
    : repository ? phrase(context, 'Commit {changes} in {repository}.', { changes, repository })
      : phrase(context, 'Commit {changes}.', { changes });
}

/** "Undo the last commit on main in field-guide." then, on its own line, that nothing written is lost. */
export function describeScmCommitUndoLastApprovalSummary(_input: unknown, context?: ApprovalPresentationContext): string {
  const { name: repository, branch } = context?.scmRepository ?? {};
  const undo = branch ? repository
    ? phrase(context, 'Undo the last commit on {branch} in {repository}.', { branch, repository })
    : phrase(context, 'Undo the last commit on {branch}.', { branch })
    : repository ? phrase(context, 'Undo the last commit in {repository}.', { repository })
      : phrase(context, 'Undo the last commit.');
  return `${undo}\n${phrase(context, 'Its changes stay staged.')}`;
}

/** "Add a commit that reverses 1a2b3c4 on main in field-guide." */
export function describeScmCommitBackoutApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const oid = readNonEmptyString(input, 'commit');
  if (!oid) return null;
  const commit = /^[a-f0-9]{40,64}$/iu.test(oid) ? oid.slice(0, 7) : oid;
  const { name: repository, branch } = context?.scmRepository ?? {};
  return branch ? repository
    ? phrase(context, 'Add a commit that reverses {commit} on {branch} in {repository}.', { commit, branch, repository })
    : phrase(context, 'Add a commit that reverses {commit} on {branch}.', { commit, branch })
    : repository ? phrase(context, 'Add a commit that reverses {commit} in {repository}.', { commit, repository })
      : phrase(context, 'Add a commit that reverses {commit}.', { commit });
}

/** "Publish main in field-guide to origin." */
export function describeScmRemotePublishApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string {
  const remote = readNonEmptyString(input, 'remote');
  const { name: repository, branch: currentBranch } = context?.scmRepository ?? {};
  const branch = currentBranch ?? phrase(context, 'your current branch');
  return repository ? remote
    ? phrase(context, 'Publish {branch} in {repository} to {remote}.', { branch, repository, remote })
    : phrase(context, 'Publish {branch} in {repository}.', { branch, repository })
    : remote ? phrase(context, 'Publish {branch} to {remote}.', { branch, remote })
      : phrase(context, 'Publish {branch}.', { branch });
}

function readNonEmptyString(input: unknown, key: string): string | null {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

const OPERATION_LABELS: Readonly<Record<string, string>> = {
  merge: 'merge', rebase: 'rebase', revert: 'revert', cherry_pick: 'cherry-pick',
};

/** "Merge topic into your current branch." */
export function describeScmBranchMergeApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const source = readNonEmptyString(input, 'sourceRef');
  return source ? phrase(context, 'Merge {source} into your current branch.', { source }) : null;
}

/** "Rebase your current branch onto topic." then, on its own line, that its commits are rewritten. */
export function describeScmBranchRebaseApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const source = readNonEmptyString(input, 'sourceRef');
  return source ? `${phrase(context, 'Rebase your current branch onto {source}.', { source })}\n${phrase(context, 'This rewrites the commits on this branch.')}` : null;
}

/** "Skip this step of the rebase in progress." then, on its own line, what is left out. */
export function describeScmBranchOperationSkipApprovalSummary(input: unknown): string | null {
  const operation = readNonEmptyString(input, 'operation');
  const label = operation ? OPERATION_LABELS[operation] : undefined;
  return label ? `Skip this step of the ${label} in progress.\nThe changes it was applying are left out.` : null;
}

export function describeScmWorktreePruneApprovalSummary(): string {
  return 'Forget worktrees whose folders no longer exist.\nWorktrees that are still there are left alone.';
}

/** "Remove the worktree at <folder>." then, on its own line, that its folder is deleted for good. */
export function describeScmWorktreeRemoveApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const path = readNonEmptyString(input, 'worktreePath');
  if (!path) return null;
  const accepted = input && typeof input === 'object' && 'discardUncommittedChanges' in input ? input.discardUncommittedChanges : undefined;
  const loss = accepted === 'all' ? phrase(context, 'All its uncommitted changes are lost.')
    : typeof accepted === 'number' ? phrase(context, 'Uncommitted changes that are lost: {count}.', { count: String(accepted) }) : null;
  return [phrase(context, 'Remove the worktree at {path}.', { path }), ...(loss ? [loss] : []),
    phrase(context, 'Its folder is deleted and this can’t be undone.')].join('\n');
}

/** "Abort the merge in progress." then, on its own line, that the resolution so far is thrown away. */
export function describeScmBranchOperationAbortApprovalSummary(input: unknown): string | null {
  const operation = readNonEmptyString(input, 'operation');
  const label = operation ? OPERATION_LABELS[operation] : undefined;
  return label ? `Abort the ${label} in progress.\nThe resolution so far is thrown away and this can’t be undone.` : null;
}

/** "Delete stash@{0}." then, on its own line, that the stashed changes are lost. */
export function describeScmStashDropApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string | null {
  const ref = readNonEmptyString(input, 'stashRef');
  return ref ? `${phrase(context, 'Delete {ref}.', { ref })}\n${phrase(context, 'The changes saved in it are lost and this can’t be undone.')}` : null;
}

function describeRemoteTarget(input: unknown): string | null {
  const remote = readNonEmptyString(input, 'remote');
  const branch = readNonEmptyString(input, 'branch');
  return remote && branch ? `${remote}/${branch}` : remote;
}

/** "Pull origin/main into your current branch." */
export function describeScmRemotePullApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string {
  const target = describeRemoteTarget(input);
  return target ? phrase(context, 'Pull {target} into your current branch.', { target })
    : phrase(context, 'Pull the latest changes into your current branch.');
}

/**
 * "Push your commits in field-guide to origin/main." For a force push with lease, the commits other people pushed
 * since the observed remote position can be replaced, so it reads as the replacement it is.
 */
export function describeScmRemotePushApprovalSummary(input: unknown, context?: ApprovalPresentationContext): string {
  const target = describeRemoteTarget(input);
  if (readNonEmptyString(input, 'pushMode') === 'force_with_lease') {
    const shortOid = readNonEmptyString(input, 'expectedRemoteOid')?.slice(0, 7);
    const branch = target ?? phrase(context, 'the remote branch');
    const replace = shortOid
      ? phrase(context, 'Replace {branch} with your local history only if it still points to {shortOid}.', { branch, shortOid })
      : phrase(context, 'Replace {branch} with your local history.', { branch });
    const warning = joinApprovalSentences(context,
      phrase(context, 'Other people’s commits may be removed from that branch.'),
      phrase(context, 'If it has changed, Git refuses the push.'));
    return `${replace}\n${warning}`;
  }
  const repository = context?.scmRepository?.name;
  const destination = target ?? phrase(context, 'the remote');
  return repository ? phrase(context, 'Push your commits in {repository} to {destination}.', { repository, destination })
    : phrase(context, 'Push your commits to {destination}.', { destination });
}

/** A force push with lease replaces remote history, so it is confirmed whatever the person's remote-confirmation preference. */
export function isScmRemoteForcePush(input: unknown): boolean {
  return readNonEmptyString(input, 'pushMode') === 'force_with_lease';
}
