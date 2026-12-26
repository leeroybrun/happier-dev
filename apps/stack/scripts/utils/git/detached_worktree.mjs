import { join } from 'node:path';
import { chmodSync, existsSync } from 'node:fs';
import { clearDisposableReviewRetirement, reclaimScratchBeforeAllocation, retireDisposableReviewWorktree } from '../dev_targets/registered_scratch.mjs';
import { ensureDir } from '../fs/ops.mjs';
import { runCapture } from '../proc/proc.mjs';

function sanitizeLabel(raw) {
  return String(raw ?? 'worktree')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function defaultNonce() {
  const rand = Math.random().toString(16).slice(2, 10);
  return `${process.pid}-${Date.now()}-${rand}`;
}

export function computeDetachedWorktreeDir({ repoRootDir, worktreesRoot, label, headCommit, nonce } = {}) {
  const root = String(repoRootDir ?? '').trim();
  if (!root) throw new Error('[review] computeDetachedWorktreeDir: missing repoRootDir');

  const safeLabel = sanitizeLabel(label);
  const short = String(headCommit ?? '').slice(0, 12);
  const n = String(nonce ?? defaultNonce()).trim();
  return join(worktreesRoot ?? join(root, '.project', 'review-worktrees'), `${safeLabel}-${short}-${n}`);
}

/**
 * Create a detached git worktree for `headCommit`, run `fn(worktreeDir)`, then clean up.
 *
 * Notes:
 * - The worktree directory name includes a nonce to avoid collisions when a prior run crashed
 *   and left behind a directory, or when multiple review runs happen in parallel.
 * - We do best-effort cleanup even if `fn` throws.
 */
export async function withDetachedWorktree({ repoDir, headCommit, label, env, nonce, worktreesRoot: parentDir }, fn) {
  const root = (await runCapture('git', ['rev-parse', '--show-toplevel'], { cwd: repoDir, env })).toString().trim();
  if (!root) throw new Error('[review] failed to resolve git toplevel');

  const worktreesRoot = parentDir ?? join(root, '.project', 'review-worktrees');
  await ensureDir(worktreesRoot);
  await reclaimScratchBeforeAllocation(worktreesRoot, { worktreeRepo: root });
  const dir = computeDetachedWorktreeDir({ repoRootDir: root, worktreesRoot, label, headCommit, nonce });

  // Extremely defensive: should not happen with nonced dirs, but avoid surprising errors.
  if (existsSync(dir)) {
    throw new Error(`[review] detached worktree dir already exists: ${dir}`);
  }

  await runCapture('git', ['worktree', 'add', '--detach', dir, headCommit], { cwd: repoDir, env });
  let revision;
  try {
    if (process.platform === 'linux') {
      chmodSync(dir, 0o700);
      revision = (await runCapture('git', ['rev-parse', 'HEAD'], { cwd: dir, env })).trim();
    }
    return await fn(dir);
  } finally {
    if (revision) {
      try { retireDisposableReviewWorktree(root, dir, revision); }
      catch (error) { console.error(`[review] could not record worktree retirement for ${dir}: ${error.message}`); }
    }
    try {
      await runCapture('git', ['worktree', 'remove', '--force', dir], { cwd: repoDir, env });
      if (revision) clearDisposableReviewRetirement(dir);
      await runCapture('git', ['worktree', 'prune'], { cwd: repoDir, env });
    } catch (error) {
      console.error(`[review] worktree teardown incomplete for ${dir}: ${error.message}`);
    }
  }
}

