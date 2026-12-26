import test from 'node:test';
import assert from 'node:assert/strict';
import { access, chmod, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildGitIdentityEnv } from '../../testkit/core/env_scope.mjs';
import { run, runCapture } from '../proc/proc.mjs';
import { reclaimRegisteredScratch } from '../dev_targets/registered_scratch.mjs';
import { withDetachedWorktree } from './detached_worktree.mjs';

test('withDetachedWorktree can be called repeatedly without directory collisions', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'happy-review-wt-'));
  const env = buildGitIdentityEnv();

  try {
    await run('git', ['init', '-q'], { cwd: repo, env });
    await run('git', ['checkout', '-q', '-b', 'main'], { cwd: repo, env });
    await mkdir(join(repo, 'x'), { recursive: true });
    await writeFile(join(repo, 'x', 'a.txt'), 'a\n', 'utf-8');
    await run('git', ['add', '.'], { cwd: repo, env });
    await run('git', ['commit', '-q', '-m', 'base'], { cwd: repo, env });

    const head = (await runCapture('git', ['rev-parse', 'HEAD'], { cwd: repo, env })).trim();

    const seen = [];
    await withDetachedWorktree({ repoDir: repo, headCommit: head, label: 'test', env, nonce: 'one' }, async (dir) => {
      seen.push(dir);
      assert.equal((await runCapture('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir, env })).trim(), 'true');
    });
    await withDetachedWorktree({ repoDir: repo, headCommit: head, label: 'test', env, nonce: 'two' }, async (dir) => {
      seen.push(dir);
      assert.equal((await runCapture('git', ['rev-parse', '--is-inside-work-tree'], { cwd: dir, env })).trim(), 'true');
    });

    assert.equal(seen.length, 2);
    assert.notEqual(seen[0], seen[1]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});


test('pressure only removes worktrees expressly retired by their disposable producer', { skip: process.platform !== 'linux' }, async () => {
  const repo = await mkdtemp(join(tmpdir(), 'happy-review-wt-'));
  const env = buildGitIdentityEnv();
  const git = (args, cwd = repo) => runCapture('git', args, { cwd, env });
  try {
    await git(['init', '-q']);
    await git(['commit', '-q', '--allow-empty', '-m', 'base']);
    const parent = join(repo, 'worktrees');
    const procRoot = join(repo, 'proc');
    await mkdir(parent);
    await mkdir(procRoot);
    const other = join(parent, 'unretired');
    await git(['worktree', 'add', '--detach', other, 'HEAD']);
    await chmod(other, 0o700);
    const retired = await withDetachedWorktree({ repoDir: repo, headCommit: 'HEAD', worktreesRoot: parent, env }, async dir => {
      // A refused teardown leaves the explicit retirement for a later producer.
      await git(['worktree', 'lock', dir]);
      return dir;
    });
    await git(['worktree', 'unlock', retired]);
    const observe = () => ({ availableBytes: 0 });
    const options = { procRoot, observe, worktreeRepo: repo };
    await writeFile(join(retired, 'unsaved-evidence.txt'), 'keep');
    await reclaimRegisteredScratch(parent, options);
    await access(join(retired, 'unsaved-evidence.txt'));
    await rm(join(retired, 'unsaved-evidence.txt'));
    await reclaimRegisteredScratch(parent, options);
    await assert.rejects(access(retired), { code: 'ENOENT' });
    await access(other);
    assert.equal((await git(['worktree', 'list', '--porcelain'])).includes(retired), false);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});
