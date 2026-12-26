// @happier-test-preparation source-condition
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, link, lstat, mkdir, open, readdir, readFile, readlink, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { resolvePnpmCommandInvocation } from '../../../../scripts/workspaces/execPnpmCommand.mjs';
import { createTempFixture } from '../testkit/core/temp_fixture.mjs';
import { inspectDependencyInputs, inspectDependencyRefresh, resolveDependencyRefreshMarkerPath, withDependencyRefreshLock } from '../utils/proc/dependency_refresh.mjs';
import { createDependencyGeneration, moveInPlaceInstallationIntoGeneration } from '../utils/proc/dependency_generations.mjs';
import { mountRevisionWorkspaceDependencies, prepareRevisionInstall, readRevisionInstallWorkspaceLinks, releaseRevisionInstallPins, resolveRevisionDependencyRoot, revisionInstallDir, revisionReclaimableBytes } from './source_revision_install.mjs';
import { INSTALL_MARKER } from './source_revision_install_disk.mjs';
import { resolveExpoBin } from '../utils/expo/command.mjs';

test('a source revision reuses a published installation, and fetches its base again for other or incomplete ones',
  { skip: process.platform !== 'linux' }, async t => {
    const fixture = await createTempFixture(t);
    const treesRoot = fixture.path('storage/source-revision-trees');
    const repoDir = fixture.path('mirror');
    await mkdir(repoDir);
    const blobs = {
      'package.json': Buffer.from('{"name":"fixture","packageManager":"pnpm@12.14.0"}'),
      'pnpm-workspace.yaml': Buffer.from("packages:\n  - apps/*/plugins/*\npatchedDependencies:\n  sample@1.0.0: patches/sample.patch\n"),
      'pnpm-lock.yaml': Buffer.from("lockfileVersion: '9.0'\n"),
      'apps/web/plugins/sample/package.json': Buffer.from('{"name":"sample","version":"1.0.0"}'),
      'patches/sample.patch': Buffer.from('published patch'),
    };
    const descriptor = { revision: '0'.repeat(40), tree: blobs, overlay: {}, blobs };
    let fetches = 0;
    const options = { repoDir, descriptor, treesRoot, env: { ...process.env, HAPPIER_STACK_SOURCE_MIRROR: '1' },
      requestBaseArchive: async () => { fetches += 1; throw new Error('base requested'); },
    };
    await assert.rejects(resolveRevisionDependencyRoot(options), /base requested/);

    const publishedSource = fixture.path('published-source');
    for (const [path, bytes] of Object.entries(blobs)) {
      const file = join(publishedSource, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes);
    }
    // A prior producer left the install on this host. Compute its publication
    // identity from the mounted dependency inputs, as that producer did.
    const { installIdentity } = await inspectDependencyInputs({ installDir: publishedSource });
    const installed = revisionInstallDir(treesRoot, installIdentity);
    await mkdir(join(installed, 'node_modules'), { recursive: true });
    await writeFile(join(installed, INSTALL_MARKER), JSON.stringify({ installIdentity, binPaths: [] }));

    fetches = 0;
    const pins = [];
    try {
      assert.equal(await resolveRevisionDependencyRoot({ ...options, pins }), installed);
      assert.equal(fetches, 0);
      assert.equal((await readdir(`${installed}.refs`)).length, 1, 'the consumer pins the reused installation');
    } finally { await releaseRevisionInstallPins(pins); }
    assert.deepEqual(await readdir(`${installed}.refs`), []);

    const path = 'patches/sample.patch';
    const next = { ...descriptor, overlay: { [path]: 'changed' }, blobs: { ...blobs, [path]: Buffer.from('changed patch') } };
    await assert.rejects(resolveRevisionDependencyRoot({ ...options, descriptor: next }), /base requested/);

    await writeFile(join(installed, INSTALL_MARKER), JSON.stringify({ installIdentity, binPaths: ['node_modules/.bin/sample'] }));
    await assert.rejects(resolveRevisionDependencyRoot(options), /base requested/);
  });

const workspaceDirs = [join('apps', 'docs')];

test('install accounting yields by directory and counts only the last removed link to shared data', async t => {
  const fixture = await createTempFixture(t);
  const install = fixture.path('install');
  const clone = fixture.path('clone');
  const file = join(install, 'package');
  await mkdir(install);
  await mkdir(clone);
  await writeFile(file, 'package contents');
  await link(file, join(clone, 'package'));
  const allocated = async path => {
    const info = await lstat(path);
    return info.blocks === undefined ? info.size : info.blocks * 512;
  };
  // Count actual filesystem submissions without replacing the filesystem.
  const { createHook } = await import('node:async_hooks');
  async function measure() {
    let requests = 0;
    const hook = createHook({ init(_id, type) {
      if (type === 'FSREQPROMISE' || type === 'FSREQCALLBACK') requests++;
    } });
    hook.enable();
    try { return { bytes: await revisionReclaimableBytes(install), requests }; }
    finally { hook.disable(); }
  }
  const single = await measure();
  assert.equal(single.bytes, await allocated(install));
  for (const name of ['second', 'third', 'fourth']) await link(file, join(install, name));
  const shared = await measure();
  assert.equal(shared.bytes, await allocated(install), 'the clone still owns a link');
  assert.equal(await revisionReclaimableBytes(install, [clone]),
    shared.bytes + await allocated(clone) + await allocated(file));
  assert.equal(shared.requests, single.requests, 'additional files must not add event-loop round trips');
});

test('frozen installs keep held dependency trees outside replica source and restore the original trees', async t => {
  const { fixture, repoDir, env } = await createWorkspace(t);
  const baseDir = fixture.path('held-base');
  await cp(repoDir, baseDir, { recursive: true, filter: source => !relative(repoDir, source).split(sep).includes('node_modules') });
  const modules = ['', ...workspaceDirs].map(dir => join(baseDir, dir, 'node_modules'));
  for (const directory of modules) {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'original-generated-client'), directory);
  }
  const { DEV_TARGET_MUTAGEN_IGNORE_PATHS } = await import('../utils/dev_targets/mutagen_ignore_paths.mjs');
  const ignores = fixture.path('replica-ignores');
  await writeFile(ignores, DEV_TARGET_MUTAGEN_IGNORE_PATHS.join('\n') + '\n');
  const gitDir = fixture.path('empty.git');
  execFileSync('git', ['init', '--bare', '--quiet', gitDir]);
  const { default: filesystem } = await import('node:fs/promises');
  const { syncBuiltinESMExports } = await import('node:module');
  const rename = filesystem.rename;
  const observed = [];
  // Observe the actual OS rename. The matcher is the same Git-style
  // --exclude-from projection used by replica_source_bytes and Mutagen.
  t.mock.method(filesystem, 'rename', async (from, to) => {
    await rename(from, to);
    if (!modules.includes(from)) return;
    const sourcePaths = execFileSync('git', [`--git-dir=${gitDir}`, `--work-tree=${baseDir}`,
      '-c', 'core.fsmonitor=false', 'ls-files', '--others', '-z', `--exclude-from=${ignores}`],
    { cwd: baseDir, env: { ...env, GIT_INDEX_FILE: fixture.path('empty-index') }, encoding: 'utf8' }).split('\0');
    observed.push({ held: relative(baseDir, to).split(sep).join('/'), sourcePaths });
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  await prepareRevisionInstall({ baseDir, treesRoot: fixture.path('held-store'), workspaceDirs, env });
  assert.equal(observed.length, modules.length, 'both physical dependency trees were lent');
  for (const directory of modules) {
    assert.equal(await readFile(join(directory, 'original-generated-client'), 'utf8'), directory, 'the original tree is restored');
  }
  for (const { held, sourcePaths } of observed) {
    assert.ok(sourcePaths.includes('package.json'), 'the replica matcher still enumerates authored source');
    assert.equal(sourcePaths.some(path => path.startsWith(`${held}/`)), false,
      `held dependency bytes must match the existing replica ignores: ${held}`);
    assert.equal(existsSync(join(baseDir, held)), false, 'restoration leaves no held tree');
  }
});

test('a completed install reclaims obsolete installs while preserving readers and the newest two', async t => {
  const { fixture, repoDir, env } = await createWorkspace(t);
  env.HAPPIER_STACK_STORAGE_DIR = fixture.path('stacks');
  const treesRoot = join(env.HAPPIER_STACK_STORAGE_DIR, 'source-revision-trees');
  const old = [];
  for (const [index, name] of ['obsolete', 'reader', 'previous'].entries()) {
    const dir = join(treesRoot, 'installs', name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '.happier-revision-tree.json'), JSON.stringify({ installIdentity: name }));
    await writeFile(join(dir, 'payload'), name);
    await utimes(dir, index + 1, index + 1);
    old.push(dir);
  }
  await mkdir(`${old[1]}.refs`);
  await writeFile(join(`${old[1]}.refs`, 'reader.json'), JSON.stringify({ pid: process.pid }));
  const { dir: installed } = await prepareRevisionInstall({ baseDir: repoDir, treesRoot, workspaceDirs, env });
  assert.equal(existsSync(old[0]), false, 'successful installation triggers existing keep-two retention');
  for (const dir of [old[1], old[2], installed]) assert.equal(existsSync(dir), true, dir);
});

test('worker revision install publication retains only the two newest unreferenced generations', async t => {
  const { fixture, repoDir, env } = await createWorkspace(t);
  const treesRoot = fixture.path('worker-stack-state/source-revision-trees');
  const generations = [];
  const lockPath = join(repoDir, 'pnpm-lock.yaml');
  const lockfile = await readFile(lockPath, 'utf8');
  for (const generation of [1, 2, 3]) {
    await writeFile(lockPath, lockfile + `\n# fixture generation ${generation}\n`);
    const { dir } = await prepareRevisionInstall({ baseDir: repoDir, treesRoot, workspaceDirs, env });
    generations.push(dir);
  }
  assert.equal(new Set(generations).size, 3);
  assert.equal(existsSync(generations[0]), false);
  assert.equal(existsSync(generations[1]), true);
  assert.equal(existsSync(generations[2]), true);
});

test('maintenance preserves an authored rollback tree and qualifies a guest payload whose base is gone', {
  skip: process.platform === 'win32',
}, async t => {
  const fixture = await createTempFixture(t, { prefix: 'revision-retention-rollback-' });
  const stacksRoot = fixture.path('stacks');
  const treesRoot = join(stacksRoot, 'source-revision-trees');
  const stack = join(stacksRoot, 'agent-qa-rollback');
  const tree = join(stack, 'source-runtime', 'tree-server-01234567');
  const previous = join(treesRoot, 'a'.repeat(40));
  const orphan = join(treesRoot, 'b'.repeat(40) + '.guest-payload');
  const secondOrphan = join(treesRoot, 'e'.repeat(40) + '.guest-payload');
  for (const [base, builtAt] of [[previous, '2026-01-01'],
    [join(treesRoot, 'c'.repeat(40)), '2026-01-02'], [join(treesRoot, 'd'.repeat(40)), '2026-01-03']]) {
    await mkdir(base, { recursive: true });
    await writeFile(join(base, '.happier-revision-tree.json'), JSON.stringify({ builtAt }));
  }
  await mkdir(tree, { recursive: true });
  await mkdir(`${previous}.refs`);
  const entrypoint = join(tree, 'server.mjs');
  await writeFile(entrypoint, '');
  await writeFile(join(tree, '.happier-revision-tree-ref.json'), JSON.stringify({ baseDir: previous, revision: 'a'.repeat(40) }));
  await writeFile(join(`${previous}.refs`, 'clone.json'), JSON.stringify({ treeDir: tree }));
  await writeFile(join(stack, 'source-runtime', 'rollback.json'), JSON.stringify({ selections: { server: { entrypoint } } }));
  await mkdir(orphan);
  await mkdir(secondOrphan);
  await writeFile(join(orphan, 'payload'), 'guest');
  const { reclaimSourceBundles } = await import('./build_source_runtime.mjs');
  const preview = await reclaimSourceBundles({ stacksRoot });
  assert.deepEqual(preview.revisions.bases, []);
  assert.deepEqual(preview.revisions.guestPayloads.toSorted(), [orphan, secondOrphan]);
  assert.equal(existsSync(orphan), true);
  const applied = await reclaimSourceBundles({ stacksRoot, guestPayloadRoot: orphan, dryRun: false });
  assert.deepEqual(applied.revisions.guestPayloads, [orphan]);
  assert.deepEqual(applied.revisions.bases, []);
  assert.equal(existsSync(entrypoint), true);
  assert.equal(existsSync(orphan), false);
  assert.equal(existsSync(secondOrphan), true);
});

test('maintenance releases terminal seat revisions and guest payloads without releasing live readers', {
  skip: process.platform !== 'linux',
}, async t => {
  const fixture = await createTempFixture(t, { prefix: 'revision-retention-session-payload-' });
  const stacksRoot = fixture.path('stack-state');
  const treesRoot = join(stacksRoot, 'source-revision-trees');
  const base = name => join(treesRoot, name.repeat(40));
  // The last two bases are fallbacks. Each older base has a recorded clone.
  for (const [name, builtAt] of [['a', '2026-01-01'], ['b', '2026-01-02'], ['c', '2026-01-03'], ['d', '2026-01-04'], ['e', '2026-01-05'], ['f', '2026-01-06'], ['0', '2026-01-07']]) {
    await mkdir(base(name), { recursive: true });
    await writeFile(join(base(name), '.happier-revision-tree.json'), JSON.stringify({ builtAt }));
  }
  const clone = async (name, stack, component) => {
    const tree = join(stacksRoot, stack, 'source-runtime', `tree-${component}-0123abcd`);
    await mkdir(join(tree, 'apps/cli/src'), { recursive: true });
    await writeFile(join(tree, 'apps/cli/src/index.mjs'), '');
    await writeFile(join(tree, '.happier-revision-tree-ref.json'), JSON.stringify({ baseDir: base(name), revision: name.repeat(40) }));
    await mkdir(`${base(name)}.refs`, { recursive: true });
    await writeFile(join(`${base(name)}.refs`, 'clone.json'), JSON.stringify({ treeDir: tree }));
    const payload = `${base(name)}.guest-payload`;
    await mkdir(join(payload, 'f'.repeat(64)), { recursive: true });
    await writeFile(join(payload, 'f'.repeat(64), 'payload.json'), '{}');
    return { tree, payload };
  };
  const sessionOnly = await clone('a', 'repo-dev-x', 'daemon');
  const daemonRuns = await clone('b', 'repo-dev-y', 'daemon');
  const selected = await clone('c', 'agent-qa-stopped', 'daemon');
  await writeFile(join(stacksRoot, 'agent-qa-stopped', 'source-runtime', 'selected-daemon.json'),
    JSON.stringify({ entrypoint: join(selected.tree, 'apps/cli/src/index.mjs') }));
  for (const [revision, label] of [['d', 'stopped'], ['e', 'held']]) {
    const { tree } = await clone(revision, `app-seat-${label}`, 'daemon');
    const entrypoint = join(tree, 'apps/cli/src/index.mjs');
    await writeFile(join(dirname(tree), 'selected-daemon.json'), JSON.stringify({ entrypoint }));
    await writeFile(join(dirname(tree), 'rollback.json'), JSON.stringify({ selections: { daemon: { entrypoint } } }));
    const seat = fixture.path('app-seats', label);
    await mkdir(seat, { recursive: true });
    await writeFile(join(seat, 'stopped'), '');
    if (label === 'held') {
      const file = await open(entrypoint);
      t.after(() => file.close());
    }
  }
  // Real processes whose command lines run each clone's CLI: an agent session and a daemon.
  const run = (tree, ...args) => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e6)', join(tree, 'apps/cli/src/index.mjs'), ...args],
      { stdio: 'ignore' });
    t.after(() => child.kill());
    return child;
  };
  run(sessionOnly.tree, 'session-host');
  run(sessionOnly.tree, 'opencode', '--started-by', 'daemon');
  run(daemonRuns.tree, 'daemon', 'start-sync');
  await new Promise(resolve => setTimeout(resolve, 200));
  const { reclaimSourceBundles } = await import('./build_source_runtime.mjs');
  const preview = await reclaimSourceBundles({ stacksRoot });
  assert.deepEqual(preview.revisions.bases, [base('d')]);
  assert.equal(existsSync(base('d')), true, 'preview does not remove a retired seat revision');
  assert.deepEqual(new Set(preview.revisions.guestPayloads), new Set([
    sessionOnly.payload, `${base('d')}.guest-payload`, `${base('e')}.guest-payload`,
  ]));
  assert.equal(existsSync(sessionOnly.payload), true);
  const applied = await reclaimSourceBundles({ stacksRoot, dryRun: false });
  assert.deepEqual(applied.revisions.bases, [base('d')]);
  assert.deepEqual(applied.revisions.guestPayloads, preview.revisions.guestPayloads);
  assert.equal(existsSync(base('d')), false);
  assert.equal(existsSync(base('e')), true, 'a descriptor still pins a stopped seat revision');
  assert.equal(existsSync(sessionOnly.payload), false);
  // The base and the session's clone stay; the daemon's and the selected payloads stay.
  assert.equal(existsSync(base('a')), true);
  assert.equal(existsSync(sessionOnly.tree), true);
  assert.equal(existsSync(daemonRuns.payload), true);
  assert.equal(existsSync(selected.payload), true);
});

test('source-bundle maintenance protects HEAD over a newer unrelated revision base', {
  skip: process.platform === 'win32',
}, async t => {
  const { default: filesystem } = await import('node:fs');
  const { syncBuiltinESMExports } = await import('node:module');
  const readFileSync = filesystem.readFileSync;
  t.mock.method(filesystem, 'readFileSync', (path, ...args) => /^\/proc\/\d+\/environ$/.test(String(path)) ? '' : readFileSync(path, ...args));
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const fixture = await createTempFixture(t, { prefix: 'revision-retention-head-' });
  const repoDir = fixture.path('repo');
  const stacksRoot = fixture.path('stacks');
  const treesRoot = join(stacksRoot, 'source-revision-trees');
  await mkdir(repoDir);
  const git = (...args) => execFileSync('git', ['-C', repoDir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('-c', 'user.name=Retention Test', '-c', 'user.email=retention@example.invalid',
    'commit', '-qm', 'HEAD', '--allow-empty');
  const head = git('rev-parse', 'HEAD');
  const unrelated = 'b'.repeat(40);
  const previous = 'c'.repeat(40);
  for (const [index, revision] of [head, unrelated, previous].entries()) {
    const base = join(treesRoot, revision);
    await mkdir(base, { recursive: true });
    await writeFile(join(base, '.happier-revision-tree.json'), JSON.stringify({ builtAt: new Date(index * 1000).toISOString() }));
  }
  const abandonedHeadStaging = join(treesRoot, `${head}.tmp-c1664d30-9d6f-4f07-9fd8-5831bfa076fb`);
  await mkdir(abandonedHeadStaging);
  const { reclaimSourceBundles } = await import('./build_source_runtime.mjs');
  const preview = await reclaimSourceBundles({ stacksRoot, repoDir });
  assert.deepEqual(preview.revisions.bases, [abandonedHeadStaging, join(treesRoot, unrelated)]);
  assert.equal(existsSync(join(treesRoot, unrelated)), true, 'preview does not delete');
  await reclaimSourceBundles({ stacksRoot, repoDir, dryRun: false });
  assert.equal(existsSync(join(treesRoot, unrelated)), false);
  assert.equal(existsSync(abandonedHeadStaging), false);
  assert.equal(existsSync(join(treesRoot, head)), true);
  git('-c', 'user.name=Retention Test', '-c', 'user.email=retention@example.invalid',
    'commit', '-qm', 'next HEAD', '--allow-empty');
  await reclaimSourceBundles({ stacksRoot, repoDir, dryRun: false });
  assert.equal(existsSync(join(treesRoot, head)), true, 'the compatible base still serves the successor to HEAD');
});

async function createWorkspace(t, { dependencyBin = false, uiPostinstall = false, uiLoadsDependency = false } = {}) {
  const fixture = await createTempFixture(t, { prefix: 'hstack-revision-install-links-' });
  // Exercise an aliased checkout on every host, as with /var on macOS.
  const parent = fixture.path('physical');
  const alias = fixture.path('alias');
  await mkdir(parent);
  await symlink(parent, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const repoDir = join(alias, 'checkout');
  const env = { ...process.env, HAPPIER_STACK_HOME_DIR: fixture.path('home') };
  await mkdir(join(repoDir, ...workspaceDirs), { recursive: true });
  await writeFile(join(repoDir, 'package.json'), JSON.stringify({ name: 'fixture', private: true,
    devDependencies: { docs: 'workspace:*' }, scripts: { postinstall: 'node ./link-workspace-bin.cjs' } }));
  // Reproduce the pnpm layout where binaries are symlinks, including on hosts
  // whose default pnpm configuration uses shell shims.
  await writeFile(join(repoDir, 'link-workspace-bin.cjs'), [
    "const fs = require('node:fs'); const path = require('node:path');",
    "const bin = path.resolve('node_modules/.bin');",
    "fs.mkdirSync(bin, { recursive: true });",
    "fs.rmSync(path.join(bin, 'docs'), { force: true });",
    "fs.symlinkSync(path.relative(bin, path.resolve('apps/docs/tool.cjs')), path.join(bin, 'docs'), 'file');",
  ].join('\n'));
  await writeFile(join(repoDir, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\nnodeLinker: hoisted\n');
  let dependencies;
  if (dependencyBin) {
    const tool = fixture.path('tool/package');
    await mkdir(tool, { recursive: true });
    const toolName = uiLoadsDependency ? 'typescript' : uiPostinstall ? '@fixture/tool' : 'fixture-tool';
    await writeFile(join(tool, 'package.json'), JSON.stringify({ name: toolName, version: '1.0.0', main: 'tool.cjs', bin: { expo: 'tool.cjs' } }));
    await writeFile(join(tool, 'tool.cjs'), '#!/usr/bin/env node\nconsole.log("workspace-bin-ready");\n', { mode: 0o755 });
    const archive = join(repoDir, 'vendor', 'tool.tgz');
    await mkdir(dirname(archive), { recursive: true });
    execFileSync('tar', ['-czf', archive, '-C', dirname(tool), 'package']);
    dependencies = { [toolName]: 'file:../../vendor/tool.tgz' };
  }
  await writeFile(join(repoDir, ...workspaceDirs, 'package.json'), JSON.stringify({ name: 'docs', version: '1.0.0', dependencies }));
  await writeFile(join(repoDir, ...workspaceDirs, 'tool.cjs'), 'module.exports = 42;\n');
  if (uiPostinstall) {
    const uiDir = join(repoDir, 'apps/ui');
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, 'package.json'), JSON.stringify({ name: '@happier-dev/app', version: '1.0.0',
      scripts: { 'postinstall:real': 'node ./prepare.cjs' } }));
    await writeFile(join(uiDir, 'prepare.cjs'), [
      "const fs = require('node:fs');",
      "const output = '../../node_modules/react-native-enriched-markdown/lib/module/web';",
      "fs.mkdirSync(output, { recursive: true }); fs.writeFileSync(output + '/streamingReveal.js', 'ready');",
    ].join('\n'));
  }
  if (uiLoadsDependency) {
    const tools = join(repoDir, 'apps', 'ui', 'tools', 'postinstall');
    await mkdir(tools, { recursive: true });
    await writeFile(join(tools, 'verifyReactNativeEnrichedMarkdownWebStreamingPatch.mjs'), `
      import { createRequire } from 'node:module';
      import { existsSync } from 'node:fs';
      const require = createRequire(import.meta.url);
      export function verifyUiPatchedDependencies({ uiPackageDir }) {
        if (!existsSync(require.resolve('typescript'))) throw new Error('TypeScript could not be resolved');
      }
    `);
  }
  const pnpm = resolvePnpmCommandInvocation(['install', '--offline'], { preferPath: true });
  execFileSync(pnpm.command, pnpm.args, { cwd: repoDir, env, windowsVerbatimArguments: pnpm.windowsVerbatimArguments });
  const { installIdentity } = await inspectDependencyRefresh({ installDir: repoDir, env });
  const publish = identity => writeFile(resolveDependencyRefreshMarkerPath(repoDir), JSON.stringify({ version: 7, identity }));
  await publish(installIdentity);
  const prepare = async (name, identity = installIdentity) => {
    const baseDir = fixture.path(`${name}/tree/base`);
    const treesRoot = fixture.path(`${name}/store`);
    await cp(repoDir, baseDir, { recursive: true, filter: source => !relative(repoDir, source).split(sep).includes('node_modules') });
    await publish(identity);
    const { dir } = await prepareRevisionInstall({ repoDir, baseDir, treesRoot, workspaceDirs, env });
    const workspaceLinks = await readRevisionInstallWorkspaceLinks(dir);
    return { dir, baseDir, workspaceLinks, mount: () => mountRevisionWorkspaceDependencies({ sourceDir: dir, captureDir: baseDir,
      workspaceDirs, workspaceLinks }) };
  };
  return { fixture, repoDir, env, installIdentity, prepare };
}

test('a frozen dependency generation takes its own publication lock while its basis is locked', async t => {
  const fixture = await createTempFixture(t, { prefix: 'hstack-revision-install-lock-' });
  const base = fixture.path('base');
  const genRoot = fixture.path('staging');
  for (const app of ['ui', 'cli', 'server']) {
    await mkdir(join(base, 'apps', app), { recursive: true });
    await writeFile(join(base, 'apps', app, 'package.json'), JSON.stringify({ name: app }));
  }
  await writeFile(join(base, 'package.json'), '{"private":true}');
  await writeFile(join(base, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n');
  await mkdir(join(base, '.project', 'tmp'), { recursive: true });
  await writeFile(join(base, '.project', 'policy.txt'), 'tracked input');

  await withDependencyRefreshLock({ installDir: base, signal: t.signal }, async basis => {
    await createDependencyGeneration(base, { genRoot });
    assert.equal(await readFile(join(genRoot, '.project', 'policy.txt'), 'utf8'), 'tracked input');
    await withDependencyRefreshLock({ installDir: genRoot, wait: false, signal: t.signal }, async staging => {
      assert.notEqual(await realpath(staging.lockPath), await realpath(basis.lockPath));
    });
    assert.equal(existsSync(basis.lockPath), true, 'staging releases only its own lock');
  });
});

test('frozen revision UI preparation writes its owned installation before publication', async t => {
  const { prepare } = await createWorkspace(t, { uiPostinstall: true, dependencyBin: true });
  const { dir, baseDir } = await prepare('ui-install', 'different-checkout-install');
  assert.equal(await readFile(join(dir, 'node_modules/react-native-enriched-markdown/lib/module/web/streamingReveal.js'), 'utf8'), 'ready');
  assert.equal(existsSync(join(baseDir, 'node_modules')), false, 'temporary lending is removed');
});

test('a cold revision can load tools from the published install after UI preparation', async t => {
  const { fixture, prepare } = await createWorkspace(t, {
    uiPostinstall: true, dependencyBin: true, uiLoadsDependency: true,
  });
  const name = 'cold-ui';
  assert.equal(existsSync(fixture.path(name, 'store', 'installs')), false);
  const { dir, baseDir, mount } = await prepare(name, 'different-checkout-install');
  await mount();
  const require = createRequire(join(baseDir, 'apps', 'ui', 'tools', 'postinstall',
    'verifyReactNativeEnrichedMarkdownWebStreamingPatch.mjs'));
  assert.equal(await realpath(require.resolve('typescript')), join(await realpath(dir), 'node_modules', 'typescript', 'tool.cjs'));
});

test('hoisted revision installs resolve app tools and rebuild incomplete publications', async t => {
  const { repoDir, prepare } = await createWorkspace(t, { dependencyBin: true });
  const bin = join('node_modules', '.bin', 'expo');
  assert.equal(existsSync(join(repoDir, 'apps/docs/node_modules/.bin/expo')), false);
  assert.equal(existsSync(join(repoDir, bin)), true);
  for (const identity of [undefined, 'different-checkout-install']) {
    const name = identity ? 'frozen-bin' : 'snapshot-bin';
    const first = await prepare(name, identity);
    assert.equal(existsSync(join(first.dir, 'apps/docs/node_modules/.bin/expo')), false);
    assert.equal(existsSync(join(first.dir, bin)), true, `${name} has the root bin`);
    const resolved = await resolveExpoBin(join(first.dir, 'apps/docs'), { dependencyRootDir: first.dir });
    assert.match(execFileSync(resolved, { encoding: 'utf8' }), /workspace-bin-ready/);
    const retained = join(first.dir, 'retained-install');
    await writeFile(retained, 'complete');
    await prepare(name, identity);
    assert.equal(existsSync(retained), true, 'complete publications are reused');
    await rm(join(first.dir, bin));
    const repaired = await prepare(name, identity);
    assert.equal(existsSync(join(repaired.dir, bin)), true, 'missing published bins are rebuilt');
    assert.equal(existsSync(retained), false);
    await rm(join(first.dir, '.happier-revision-tree.json'));
    await writeFile(join(first.dir, 'interrupted-install'), 'partial');
    const restarted = await prepare(name, identity);
    assert.equal(existsSync(join(restarted.dir, 'interrupted-install')), false);
    assert.equal(existsSync(join(restarted.dir, bin)), true);
  }
});

test('snapshot and frozen install mount the same workspace links for the same cut', async t => {
  const { prepare } = await createWorkspace(t);
  const resolved = async ({ baseDir, workspaceLinks, mount }) => {
    await mount();
    const root = await realpath(baseDir);
    return Object.fromEntries(await Promise.all(Object.keys(workspaceLinks)
      .map(async link => [link, relative(root, await realpath(join(root, link)))])));
  };
  const snapshot = await resolved(await prepare('snapshot'));
  const frozen = await resolved(await prepare('frozen', 'different-checkout-install'));
  assert.deepEqual(snapshot, {
    [join('node_modules', 'docs')]: workspaceDirs[0],
    [join('node_modules', '.bin', 'docs')]: join(...workspaceDirs, 'tool.cjs'),
  });
  assert.deepEqual(frozen, snapshot);
});

test('generation snapshots remount workspace binaries at the selected depth and refuse missing targets',
  { skip: process.platform === 'win32' }, async t => {
    const { repoDir, prepare } = await createWorkspace(t);
    const { genRoot } = await moveInPlaceInstallationIntoGeneration(repoDir);
    const bin = join('node_modules', '.bin', 'docs');
    const stagedBin = join(genRoot, bin);
    const executable = join(...workspaceDirs, 'tool.cjs');
    await rm(stagedBin);
    await symlink(relative(dirname(stagedBin), join(repoDir, executable)), stagedBin);
    const first = await prepare('snapshot');
    const entries = await readdir(first.dir, { withFileTypes: true, recursive: true });
    assert.deepEqual(entries.filter(entry => entry.isSymbolicLink() && !existsSync(join(entry.parentPath, entry.name)))
      .map(entry => entry.name), []);
    await first.mount();
    assert.equal(await realpath(join(first.baseDir, bin)), join(await realpath(first.baseDir), executable));

    const second = await prepare('new/depth');
    await rm(join(second.baseDir, executable));
    await assert.rejects(second.mount(), error => error.message.includes(join(second.baseDir, executable)));
  });

test('a finite source view links an unbuilt workspace bin into its own replica', async t => {
  const fixture = await createTempFixture(t, { prefix: 'hstack-revision-unbuilt-bin-' });
  const sourceDir = fixture.path('install');
  const captureDir = fixture.path('basis');
  const modulesViewDir = fixture.path('views');
  const owner = join('packages', 'tools');
  const bin = join('node_modules', '.bin', 'workspace-tool');
  const output = join(owner, 'dist', 'tool.js');
  const workspaceLinks = { [bin]: output };
  const installedBin = join(sourceDir, 'node_modules', '.bin');
  const installedTool = join(sourceDir, 'node_modules', 'installed-tool');
  await mkdir(installedBin, { recursive: true });
  await mkdir(join(installedTool, 'dist'), { recursive: true });
  await writeFile(join(installedTool, 'entry.mjs'), "import './dist/cli.mjs';");
  await writeFile(join(installedTool, 'dist', 'cli.mjs'), "console.log('installed tool ran');");
  await symlink('../installed-tool/entry.mjs', join(installedBin, 'installed-tool'), 'file');
  await mkdir(join(captureDir, owner), { recursive: true });
  await writeFile(join(captureDir, owner, 'package.json'), '{}');
  const options = { sourceDir, captureDir, modulesViewDir, workspaceDirs: [owner], workspaceLinks };

  // A published revision base passes the build outputs its revision lacks: a workspace
  // bin no runtime component builds stays bound, so one unbuilt tool cannot refuse every reload.
  await assert.rejects(mountRevisionWorkspaceDependencies(options), /revision workspace link target is unresolved/);
  const baseView = fixture.path('base-view');
  await mountRevisionWorkspaceDependencies({ ...options, modulesViewDir: baseView, unbuiltOutputs: new Set([output.replaceAll('\\', '/')]) });
  assert.equal(await readlink(join(baseView, bin)), join(captureDir, output));
  await mountRevisionWorkspaceDependencies({ ...options, capturedOnly: true });

  await mkdir(dirname(join(captureDir, output)));
  await writeFile(join(captureDir, output), 'built by this replica');
  assert.equal(await readFile(join(modulesViewDir, bin), 'utf8'), 'built by this replica');
  assert.equal(execFileSync(process.execPath, [join(modulesViewDir, 'node_modules', '.bin', 'installed-tool')],
    { encoding: 'utf8' }).trim(), 'installed tool ran');
});

test('a broken retained dependency prevents publication of the revision install', async t => {
  const { fixture, repoDir, env, installIdentity } = await createWorkspace(t);
  await symlink('./missing-dependency', join(repoDir, 'node_modules', 'broken-dependency'));
  const treesRoot = fixture.path('store');
  await assert.rejects(prepareRevisionInstall({ repoDir, baseDir: repoDir, treesRoot, workspaceDirs, env }), /broken-dependency/);
  assert.equal(existsSync(join(treesRoot, 'installs', installIdentity, '.happier-revision-tree.json')), false);
});

test('shared maintenance reclaims revision installs and bases with dry-run parity and live build pins',
  { skip: process.platform !== 'linux' }, async t => {
    const fixture = await createTempFixture(t, { prefix: 'hstack-revision-retention-' });
    const stacksRoot = fixture.path('stacks');
    const treesRoot = join(stacksRoot, 'source-revision-trees');
    const install = async (name, date) => {
      const dir = join(treesRoot, 'installs', name);
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, '.happier-revision-tree.json'), JSON.stringify({ installIdentity: name }));
      await writeFile(join(dir, 'payload'), 'installed bytes');
      await utimes(dir, date, date);
      return dir;
    };
    const obsolete = await install('obsolete', 100);
    const bundled = await install('bundled', 200);
    const retiredBundleInstall = await install('retired-bundle', 180);
    const based = await install('based', 150);
    const building = await install('building', 300);
    const newest = await install('newest', 400);
    const oldBase = join(treesRoot, 'a'.repeat(40));
    const newBase = join(treesRoot, 'b'.repeat(40));
    for (const [dir, at] of [[oldBase, 100], [newBase, 200]]) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, '.happier-revision-tree.json'), JSON.stringify({ builtAt: new Date(at * 1000).toISOString() }));
    }
    const pinnedBase = join(treesRoot, 'c'.repeat(40));
    const treeDir = fixture.path('stacks/consumer/source-runtime/tree');
    await mkdir(pinnedBase, { recursive: true });
    await writeFile(join(pinnedBase, '.happier-revision-tree.json'), JSON.stringify({ builtAt: new Date(150 * 1000).toISOString(), installIdentity: 'based' }));
    await mkdir(`${pinnedBase}.refs`, { recursive: true });
    await writeFile(join(`${pinnedBase}.refs`, 'reader.json'), JSON.stringify({ treeDir, pid: process.pid }));
    await mkdir(treeDir, { recursive: true });
    await writeFile(join(treeDir, '.happier-revision-tree-ref.json'), JSON.stringify({ baseDir: pinnedBase }));
    const bundle = { directory: join(stacksRoot, 'source-bundles', 'runtime-newest') };
    await mkdir(bundle.directory, { recursive: true });
    await writeFile(join(bundle.directory, 'source-bundle.json'), JSON.stringify({ component: 'server' }));
    const recordPath = join(bundle.directory, 'source-bundle.json');
    const record = JSON.parse(await readFile(recordPath, 'utf8'));
    await writeFile(recordPath, JSON.stringify({ ...record, dependencyRootDir: bundled }));
    const previousBundle = join(stacksRoot, 'source-bundles', 'runtime-previous');
    await mkdir(previousBundle);
    await writeFile(join(previousBundle, 'source-bundle.json'), JSON.stringify({ component: 'server' }));
    await utimes(join(previousBundle, 'source-bundle.json'), 2, 2);
    const retiredBundle = join(stacksRoot, 'source-bundles', 'runtime-obsolete');
    await mkdir(retiredBundle, { recursive: true });
    await writeFile(join(retiredBundle, 'source-bundle.json'), JSON.stringify({ component: 'server', dependencyRootDir: retiredBundleInstall }));
    await utimes(join(retiredBundle, 'source-bundle.json'), 1, 1);
    const { withBaseLock } = await import('./source_revision_install.mjs');
    const { reclaimSourceBundles } = await import('./build_source_runtime.mjs');
    await withBaseLock(building, undefined, async () => {
      const preview = await reclaimSourceBundles({ stacksRoot });
      assert.equal(existsSync(obsolete), true, 'preview does not delete');
      assert.deepEqual(preview.revisions.installs.roots.sort(), [obsolete, retiredBundleInstall].sort());
      for (const dir of [obsolete, oldBase]) {
        assert.equal(existsSync(`${dir}.lock`), false, 'preview never acquires retirement locks');
        assert.equal(existsSync(`${dir}.lock.waiters`), false, 'preview never creates waiter records');
      }
      assert.ok(preview.revisions.installs.bytes > 0);
      assert.deepEqual(preview.revisions.bases, [oldBase]);
      const result = await reclaimSourceBundles({ stacksRoot, dryRun: false });
      assert.deepEqual(result.revisions.installs.roots.sort(), preview.revisions.installs.roots.sort());
      assert.equal(existsSync(obsolete), false);
      assert.equal(existsSync(oldBase), false);
      assert.equal(existsSync(retiredBundleInstall), false);
      for (const dir of [bundled, based, building, newest, newBase, pinnedBase]) assert.equal(existsSync(dir), true, dir);
    });
  });

test('maintenance retires an abandoned install staging directory but keeps a locked builder',
  { skip: process.platform !== 'linux' }, async t => {
    const fixture = await createTempFixture(t, { prefix: 'hstack-abandoned-install-' });
    const treesRoot = fixture.path('source-revision-trees');
    const staging = async digit => {
      const identity = digit.repeat(64);
      const dir = join(treesRoot, 'installs', identity);
      const temporary = dir + '.tmp-01234567-89ab-cdef-0123-456789abcdef';
      await mkdir(temporary, { recursive: true });
      await writeFile(join(temporary, 'payload'), 'partial install');
      return { dir, temporary };
    };
    const abandoned = await staging('a');
    const busy = await staging('b');
    const { sweepUnreferencedInstalls, withBaseLock } = await import('./source_revision_install.mjs');
    await withBaseLock(busy.dir, undefined, async () => {
      const preview = await sweepUnreferencedInstalls({ treesRoot, dryRun: true });
      assert.deepEqual(preview.roots, [abandoned.temporary]);
      assert.equal(existsSync(abandoned.temporary), true);
      const applied = await sweepUnreferencedInstalls({ treesRoot });
      assert.deepEqual(applied.roots, preview.roots);
      assert.equal(existsSync(abandoned.temporary), false);
      assert.equal(existsSync(busy.temporary), true);
    });
  });

test('queued revision consumption pins an existing install until the consumer releases it', async t => {
  const { fixture, repoDir, env, prepare } = await createWorkspace(t);
  const first = await prepare('queued');
  const treesRoot = dirname(dirname(first.dir));
  const pins = [];
  const pinPath = fixture.path('capture');
  await prepareRevisionInstall({ repoDir, baseDir: first.baseDir, treesRoot, workspaceDirs, env, pins, pinPath });
  for (const name of ['previous', 'newest']) {
    const installed = join(treesRoot, 'installs', name);
    await mkdir(installed, { recursive: true });
    await writeFile(join(installed, '.happier-revision-tree.json'), '{}');
  }
  await utimes(first.dir, 100, 100);
  const { sweepUnreferencedInstalls } = await import('./source_revision_install.mjs');
  await sweepUnreferencedInstalls({ treesRoot, keep: new Set() });
  assert.equal(existsSync(first.dir), true, 'queued consumer survives before a build lock exists');
  await mkdir(pinPath);
  await Promise.all(pins.map(release => release()));
  await sweepUnreferencedInstalls({ treesRoot });
  assert.equal(existsSync(first.dir), true, 'the returned capture still mounts its installation');
  await rm(pinPath, { recursive: true });
  await sweepUnreferencedInstalls({ treesRoot, keep: new Set() });
  assert.equal(existsSync(first.dir), false, 'settled consumers do not keep old installs pinned');
});

test('successful publication retains the newest two unmounted revision installations', async t => {
  const fixture = await createTempFixture(t, { prefix: 'hstack-publication-install-retention-' });
  const stacksRoot = fixture.path('stacks');
  const root = join(stacksRoot, 'source-revision-trees', 'installs');
  for (const [name, at] of [['old', 1], ['previous', 2], ['new', 3]]) {
    const dir = join(root, name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, '.happier-revision-tree.json'), '{}');
    await utimes(dir, at, at);
  }
  const outputDir = join(stacksRoot, 'source-bundles', 'runtime-published');
  await mkdir(outputDir, { recursive: true });
  const { withSourceBundlePublication } = await import('./build_source_runtime.mjs');
  const result = await withSourceBundlePublication({ stackBaseDir: join(stacksRoot, 'producer'), outputDir,
    record: { component: 'server' } }, async () => 'published');
  assert.equal(result, 'published');
  assert.equal(existsSync(join(root, 'old')), false);
  assert.equal(existsSync(join(root, 'previous')), true);
  assert.equal(existsSync(join(root, 'new')), true);
});
