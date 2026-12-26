import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { directSourceEditsReach, isDirectSourceRuntimeMode, prepareDirectSourceServerDatabase, resolveDirectSourceRuntimeLaunch } from './directSourceRuntime.mjs';
import { resolveCliRuntimeLaunchSpec } from './resolveCliRuntimeLaunchSpec.mjs';
import { resolveServerRuntimeLaunchSpec } from './resolveServerRuntimeLaunchSpec.mjs';
import { resolveStackRuntimeLaunchContext } from './resolveStackRuntimeLaunchContext.mjs';
import { createHappyCliReloadExecutor, prepareDevDaemonSourceRuntime } from '../../utils/dev/daemon.mjs';
import { createDevServerReloadExecutor, preflightDevServerRestart } from '../../utils/dev/server.mjs';
import { resolveDaemonCommandSpec } from '../../daemon.mjs';
import { createTempFixture } from '../../testkit/core/temp_fixture.mjs';
import { resolveSourceRevisionCliRuntimeFlags } from '../../../../../packages/cli-common/sourceRuntimeDependencies.mjs';

const repoDir = '/work/checkout';
const loaderArgs = ['--conditions=happier-source', '--import',
  pathToFileURL(join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs')).href];

/** A committed checkout whose source loader is a no-op, so plain .mjs files load as written. */
async function createCheckout(t, prefix) {
  const fixture = await createTempFixture(t, { prefix });
  for (const dir of ['packages/cli-common', 'packages/shared/src', 'apps/cli/src', 'apps/server/sources/app']) {
    await mkdir(fixture.path(dir), { recursive: true });
  }
  await writeFile(fixture.path('packages/cli-common/registerSourceRuntime.mjs'), '');
  await writeFile(fixture.path('packages/shared/src/committed.mjs'), 'export const committed = 1;\n');
  const git = (...args) => execFileSync('git', ['-C', fixture.root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  return fixture;
}

test('only HAPPIER_STACK_RUNTIME_MODE=direct selects direct checkout source', () => {
  assert.equal(isDirectSourceRuntimeMode({ HAPPIER_STACK_RUNTIME_MODE: 'direct' }), true);
  for (const mode of [undefined, 'source', 'live', 'committed', 'source-snapshot']) {
    assert.equal(isDirectSourceRuntimeMode({ HAPPIER_STACK_RUNTIME_MODE: mode }), false, String(mode));
  }
});

test('a direct daemon runs the checkout CLI entry through the source loader', async t => {
  const fixture = await createTempFixture(t, { prefix: 'hstack-direct-cli-' });
  await mkdir(fixture.path('packages/cli-common'), { recursive: true });
  await mkdir(fixture.path('apps/cli/src'), { recursive: true });
  await writeFile(fixture.path('packages/cli-common/registerSourceRuntime.mjs'), '');
  await writeFile(fixture.path('apps/cli/src/index.ts'), '');
  const { launch } = resolveDirectSourceRuntimeLaunch({ repoDir: fixture.root, component: 'daemon' });
  const spec = await resolveCliRuntimeLaunchSpec({ sourceRuntimeLaunch: launch });
  assert.equal(spec.command, process.execPath);
  const fixtureLoaderArgs = ['--conditions=happier-source', '--import',
    pathToFileURL(fixture.path('packages/cli-common/registerSourceRuntime.mjs')).href];
  assert.deepEqual(spec.args, [...fixtureLoaderArgs, fixture.path('apps/cli/src/index.ts')]);
  assert.equal(spec.cliDir, fixture.path('apps/cli'));
  // The CLI's own detached relaunch reads the same flags owner.
  assert.deepEqual(resolveSourceRevisionCliRuntimeFlags(fixture.path('apps/cli/src/index.ts')), fixtureLoaderArgs);
  assert.deepEqual(resolveSourceRevisionCliRuntimeFlags(join(repoDir, 'apps/cli/src/index.ts')), [],
    'without a checkout loader there is nothing to preload');
});

test('stack daemon commands that carry only the CLI entry still preload the checkout source loader', async t => {
  const fixture = await createTempFixture(t, { prefix: 'hstack-direct-cli-command-' });
  await mkdir(fixture.path('packages/cli-common'), { recursive: true });
  await mkdir(fixture.path('apps/cli/src'), { recursive: true });
  await writeFile(fixture.path('packages/cli-common/registerSourceRuntime.mjs'), '');
  const entry = fixture.path('apps/cli/src/index.ts');
  await writeFile(entry, '');
  const loader = ['--conditions=happier-source', '--import',
    pathToFileURL(fixture.path('packages/cli-common/registerSourceRuntime.mjs')).href];
  for (const launch of [{ cliEntrypoint: entry }, { cliNodeEntrypoint: entry }]) {
    const spec = resolveDaemonCommandSpec({ cliBin: fixture.path('apps/cli/bin/happier.mjs'), ...launch,
      env: {} });
    assert.deepEqual(spec.argsPrefix.slice(-4), [...loader, entry], JSON.stringify(launch));
  }
});

test('a direct Home runs the checkout server entry through the source loader with a retained transform cache', async t => {
  const stackBaseDir = (await createTempFixture(t, { prefix: 'hstack-direct-server-' })).root;
  const { launch } = resolveDirectSourceRuntimeLaunch({ repoDir, component: 'server', stackBaseDir,
    serverComponent: 'happier-server-light', dbProvider: 'sqlite' });
  const spec = resolveServerRuntimeLaunchSpec({ sourceRuntimeLaunch: launch, env: {} });
  assert.equal(spec.command, process.execPath);
  assert.deepEqual(spec.args, [...loaderArgs, join(repoDir, 'apps/server/sources/main.light.ts')]);
  assert.equal(spec.serverDir, join(repoDir, 'apps/server'));
  assert.deepEqual(spec.migration, { mode: 'in-process' });
  assert.equal(spec.env.HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR, join(stackBaseDir, 'cache', 'direct-source-tsx'));
  const full = resolveDirectSourceRuntimeLaunch({ repoDir, component: 'server', stackBaseDir,
    serverComponent: 'happier-server', dbProvider: 'postgres' });
  assert.equal(full.launch.entrypoint, join(repoDir, 'apps/server/sources/main.ts'));
});

test('direct mode prepares the dev daemon without building a source bundle', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-dev-daemon-');
  const prepared = await prepareDevDaemonSourceRuntime({ sourceRuntimeOptions: { repoDir: fixture.root, stackBaseDir: fixture.path('stack') },
    env: { HAPPIER_STACK_RUNTIME_MODE: 'direct' } }, {
    buildSourceRuntimeBundleImpl: async () => assert.fail('direct mode must not build a bundle'),
    logger: { log() {} },
  });
  assert.equal(prepared.launch.entrypoint, join(fixture.root, 'apps/cli/src/index.ts'));
});

test('direct mode prepares a Home restart from the checkout without building a source bundle', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-home-');
  // The database preparation has its own test below; this one covers the launch.
  const serverEnv = { HAPPIER_STACK_RUNTIME_MODE: 'direct', HAPPIER_DB_PROVIDER: 'sqlite', RUN_MIGRATIONS: '0' };
  const prepared = await preflightDevServerRestart({ serverDir: join(fixture.root, 'apps/server'),
    serverComponentName: 'happier-server-light', serverEnv,
    sourceRuntimeOptions: { repoDir: fixture.root, stackBaseDir: fixture.path('stack'), logger: { log() {} } } });
  assert.equal(prepared.sourceRuntimeLaunchSpec.entrypoint, join(fixture.root, 'apps/server/sources/main.light.ts'));
  assert.equal(prepared.sourceRuntimeLaunchSpec.args.at(-1), join(fixture.root, 'apps/server/sources/main.light.ts'));
  assert.notEqual(prepared.sourceRuntimeLaunchSpec.identity,
    (await preflightDevServerRestart({ serverDir: join(fixture.root, 'apps/server'), serverComponentName: 'happier-server-light',
      serverEnv: { ...serverEnv }, sourceRuntimeOptions: { repoDir: fixture.root, stackBaseDir: fixture.path('stack'),
        logger: { log() {} } } })).sourceRuntimeLaunchSpec.identity,
    'each preparation is a new generation, so the reload owner never skips a changed checkout');
});

test('stack daemon start in direct mode launches the checkout CLI instead of a selected or rebuilt bundle', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-daemon-start-');
  const env = { HAPPIER_STACK_STACK: 'direct-live', HAPPIER_STACK_STORAGE_DIR: fixture.path('stacks'),
    HAPPIER_STACK_REPO_DIR: fixture.root, HAPPIER_STACK_RUNTIME_MODE: 'direct' };
  // A Stack that previously ran bundles keeps its loaded-identity record; the declaration still wins.
  const activeRuntimeState = { sourceRuntimeIdentities: { daemon: { selected: 'old-bundle', loaded: 'old-bundle' } } };
  const context = await resolveStackRuntimeLaunchContext({ env, purpose: 'daemon-start', activeRuntimeState });
  assert.equal(context.cliLaunchSpec.entrypoint, join(fixture.root, 'apps/cli/src/index.ts'));
  assert.equal(context.sourceRuntimeLaunchUpdate.launch.entrypoint, join(fixture.root, 'apps/cli/src/index.ts'));
  const loadedFiles = context.cliLaunchSpec.env.HAPPIER_SOURCE_RUNTIME_LOADED_FILES;
  assert.ok(loadedFiles, 'a direct Stack computer must record the files it loads for seat refresh');
  assert.equal(loadedFiles, context.sourceRuntimeLaunchUpdate.launch.loadedSource.path);
});

test('a direct daemon prepares missing and stale native custody before launch', { skip: process.platform !== 'linux' }, async t => {
  const fixture = await createCheckout(t, 'hstack-direct-daemon-native-');
  const goSource = fixture.path('apps/cli/native/processcustody/main.go');
  const rustSource = fixture.path('packages/iroh-native/rust/happier-session-holder/src/main.rs');
  for (const dir of ['bin', 'apps/cli/native/processcustody', 'packages/iroh-native/rust/happier-session-holder/src']) {
    await mkdir(fixture.path(dir), { recursive: true });
  }
  await writeFile(fixture.path('apps/cli/native/processcustody/go.mod'), 'module fixture\n');
  await writeFile(goSource, 'go-v1');
  await writeFile(rustSource, 'rust-v1');
  await writeFile(fixture.path('bin/go'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === 'env') console.log('{}');
else fs.copyFileSync('main.go', args[args.indexOf('-o') + 1]);
`, { mode: 0o755 });
  await writeFile(fixture.path('bin/cargo'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
if (process.env.FAKE_CARGO_FAIL) {
  console.error('fixture compiler refused source');
  process.exit(1);
}
const output = path.join(process.env.CARGO_TARGET_DIR, args[args.indexOf('--target') + 1], 'release');
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync('rust/happier-session-holder/src/main.rs', path.join(output, 'happier-session-holder'));
`, { mode: 0o755 });
  const env = { ...process.env, PATH: [fixture.path('bin'), process.env.PATH].join(delimiter),
    HAPPIER_STACK_STACK: 'direct-native', HAPPIER_STACK_STORAGE_DIR: fixture.path('stacks'),
    HAPPIER_STACK_REPO_DIR: fixture.root, HAPPIER_STACK_RUNTIME_MODE: 'direct' };
  const prepare = overrides => resolveStackRuntimeLaunchContext({ env: { ...env, ...overrides }, purpose: 'daemon-start' });
  const custody = fixture.path('apps/cli/tools/unpacked/happier-process-custody');
  const holder = fixture.path(`packages/iroh-native/native/happier-session-holder.linux-${process.arch}`);

  await prepare();
  assert.equal(await readFile(custody, 'utf8'), 'go-v1');
  assert.equal(await readFile(holder, 'utf8'), 'rust-v1');
  const initial = await stat(holder);
  await prepare({ FAKE_CARGO_FAIL: '1' });
  assert.equal((await stat(holder)).ino, initial.ino, 'current parts are not republished');
  await writeFile(goSource, 'go-v2');
  await writeFile(rustSource, 'rust-v2');
  await assert.rejects(prepare({ FAKE_CARGO_FAIL: '1' }), /session-holder.*fixture compiler refused source/i);
  assert.equal(await readFile(holder, 'utf8'), 'rust-v1', 'a compiler failure preserves the previous executable');
  await prepare();
  assert.equal(await readFile(custody, 'utf8'), 'go-v2');
  assert.equal(await readFile(holder, 'utf8'), 'rust-v2');
  assert.notEqual((await stat(holder)).ino, initial.ino, 'publication replaces the old inode');
});

test('direct commands select the checkout even when the previous daemon came from a retained selection', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-previous-selection-');
  const stackBaseDir = fixture.path('stacks/direct-live');
  const entrypoint = join(stackBaseDir, 'source-runtime/old/index.mjs');
  await mkdir(join(stackBaseDir, 'source-runtime/old'), { recursive: true });
  await writeFile(entrypoint, 'export {}');
  await writeFile(join(stackBaseDir, 'source-runtime/selected-daemon.json'), JSON.stringify({ entrypoint }));
  const env = { HAPPIER_STACK_STACK: 'direct-live', HAPPIER_STACK_STORAGE_DIR: fixture.path('stacks'),
    HAPPIER_STACK_REPO_DIR: fixture.root, HAPPIER_STACK_RUNTIME_MODE: 'direct' };
  const activeRuntimeState = { sourceRuntimeLaunch: { entrypoint, cliDir: join(stackBaseDir, 'source-runtime/old') },
    sourceRuntimeIdentities: { daemon: { loaded: 'old', selected: 'old' } } };
  const expected = fixture.path('apps/cli/src/index.ts');
  for (const purpose of ['cli', 'sign-in', 'status', 'stop', 'daemon-start']) {
    assert.equal((await resolveStackRuntimeLaunchContext({ env, activeRuntimeState, purpose })).cliLaunchSpec?.entrypoint,
      expected, purpose);
  }
  assert.equal((await resolveStackRuntimeLaunchContext({ argv: ['--runtime'], env, activeRuntimeState,
    purpose: 'daemon-start' })).cliLaunchSpec?.entrypoint, expected, 'bare runtime follows direct');
});

test('a direct Home start deploys committed SQLite migrations and refreshes the Prisma clients when they change', async t => {
  // Observed 2026-12-24 on main-live: direct mode never deployed 20261223220000_pool_preset_members,
  // and Pools answered 500 until the migration and the client were applied by hand.
  const fixture = await createCheckout(t, 'hstack-direct-db-');
  const catalog = 'apps/server/prisma/sqlite/migrations';
  await mkdir(fixture.path(`${catalog}/20260101000000_base`), { recursive: true });
  await writeFile(fixture.path(`${catalog}/20260101000000_base/migration.sql`), 'CREATE TABLE "A" ("id" TEXT);\n');
  await writeFile(fixture.path(`${catalog}/migration_lock.toml`), 'provider = "sqlite"\n');
  await writeFile(fixture.path('apps/server/prisma/schema.prisma'), 'model A { id String @id }\n');
  const git = (...args) => execFileSync('git', ['-C', fixture.root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('add', '-A');
  git('commit', '-qm', 'migrations');
  // Another lane's unfinished migration must not reach the retained database.
  await mkdir(fixture.path(`${catalog}/20260102000000_unfinished`), { recursive: true });
  await writeFile(fixture.path(`${catalog}/20260102000000_unfinished/migration.sql`), 'CREATE TABLE "B" ("id" TEXT);\n');

  const deployed = [];
  const generated = [];
  const order = [];
  const boundaries = {
    async deployMigrations({ serverDir, env }) {
      assert.equal(serverDir, fixture.path('apps/server'));
      order.push('migrations');
      const { readdir } = await import('node:fs/promises');
      deployed.push((await readdir(env.HAPPIER_SQLITE_MIGRATIONS_DIR)).sort());
    },
    async generateClients(serverDir) { order.push('clients'); generated.push(serverDir); },
  };
  const prepare = () => prepareDirectSourceServerDatabase({ repoDir: fixture.root, serverDir: fixture.path('apps/server'),
    dbProvider: 'sqlite', env: {} }, boundaries);

  await prepare();
  assert.deepEqual(deployed, [['20260101000000_base', 'migration_lock.toml']], 'an empty database needs the lock file too');
  assert.deepEqual(generated, [fixture.path('apps/server')]);
  assert.deepEqual(order, ['clients', 'migrations'], 'the deploy of a fresh checkout runs with the generated client');

  await prepare();
  assert.equal(deployed.length, 1, 'an unchanged migration set and schema need no deploy on restart');
  assert.equal(generated.length, 1);

  await mkdir(fixture.path(`${catalog}/20260103000000_pools`), { recursive: true });
  await writeFile(fixture.path(`${catalog}/20260103000000_pools/migration.sql`), 'CREATE TABLE "C" ("id" TEXT);\n');
  await writeFile(fixture.path('apps/server/prisma/schema.prisma'), 'model A { id String @id }\nmodel C { id String @id }\n');
  git('add', `${catalog}/20260103000000_pools`, 'apps/server/prisma/schema.prisma');
  git('commit', '-qm', 'pools');
  await prepare();
  assert.deepEqual(deployed.at(-1), ['20260101000000_base', '20260103000000_pools', 'migration_lock.toml']);
  assert.equal(generated.length, 2);
});

test('only an edit to a file the running process loaded, or to a file no loader names, reaches it', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-loaded-');
  const { launch } = resolveDirectSourceRuntimeLaunch({ repoDir: fixture.root, component: 'server',
    stackBaseDir: fixture.path('stack'), serverComponent: 'happier-server-light', dbProvider: 'sqlite' });
  const loaded = fixture.path('packages/shared/src/committed.mjs');
  const other = fixture.path('packages/shared/src/daemonOnly.ts');
  const reaches = (...changed) => directSourceEditsReach(launch, async since => {
    assert.equal(since, launch.loadedSource.preparedAtMs);
    return changed;
  });
  assert.equal(await reaches(other), true, 'a process that has not reported its files is restarted');
  await writeFile(launch.env.HAPPIER_SOURCE_RUNTIME_LOADED_FILES, `${loaded}\n`);
  assert.equal(await reaches(other), false);
  assert.equal(await reaches(other, loaded), true);
  assert.equal(await reaches(fixture.path('packages/shared/manifest.json')), true, 'read through the file system, so not in the list');
  assert.equal(await directSourceEditsReach(launch, async () => null), true, 'unknown changes restart');
});

test('a direct reload leaves the Home and the daemon alone when neither runs the edited file', async t => {
  const fixture = await createCheckout(t, 'hstack-direct-skip-');
  const sourceRuntimeOptions = { repoDir: fixture.root, stackBaseDir: fixture.path('stack'), logger: { log() {} } };
  const edited = fixture.path('packages/shared/src/committed.mjs');
  const other = fixture.path('packages/shared/src/other.ts');
  const server = resolveDirectSourceRuntimeLaunch({ repoDir: fixture.root, component: 'server',
    stackBaseDir: fixture.path('stack'), serverComponent: 'happier-server-light', dbProvider: 'sqlite' }).launch;
  await writeFile(server.env.HAPPIER_SOURCE_RUNTIME_LOADED_FILES, `${edited}\n`);
  const serverProcRef = { current: { pid: process.pid, exitCode: null } };
  const preflights = [];
  const home = createDevServerReloadExecutor({ enabled: true, stackMode: true, serverComponentName: 'happier-server-light',
    serverDir: fixture.path('apps/server'), serverPort: 4101, serverEnv: {}, stackName: 'direct', children: [],
    serverProcRef, isShuttingDown: () => false, sourceRuntimeOptions, sourceRuntimeLaunchSpec: server }, {
    preflightDevServerRestartImpl: async () => { preflights.push(1); return {}; }, logger: { log() {}, error() {} } });
  const context = (changed, more = {}) => ({ generation: 1, changedDescriptors: ['shared:shared'],
    readChangedFiles: async () => changed, ...more });
  assert.equal((await home.build(context([other]))).reason, 'server-does-not-run-changed-source');
  assert.equal(preflights.length, 0);
  for (const wanted of [context([edited]), context([other], { forced: true }),
    context([other], { changedDescriptors: ['server:prisma'] })]) {
    assert.notEqual((await home.build(wanted)).skipped, true);
  }
  serverProcRef.current = { pid: process.pid, exitCode: 1 };
  assert.notEqual((await home.build(context([other]))).skipped, true, 'a stopped Home always starts again');

  let ping = { ok: true };
  const launches = [];
  const daemon = createHappyCliReloadExecutor({ startDaemon: true, cliBin: 'happier', cliHomeDir: fixture.path('cli-home'),
    internalServerUrl: 'http://127.0.0.1:4101', publicServerUrl: 'http://localhost:4101', stackName: 'direct',
    isShuttingDown: () => false, env: { HAPPIER_STACK_RUNTIME_MODE: 'direct' }, sourceRuntimeOptions }, {
    pingDaemonImpl: async () => ping, startLocalDaemonWithAuthImpl: async args => { launches.push(args); },
    logger: { log() {}, warn() {} } });
  assert.notEqual((await daemon.build(context([other]))).skipped, true, 'the files of a daemon started elsewhere are unknown');
  await daemon.restart();
  const list = launches[0].sourceRuntimeLaunchUpdate.launch.env.HAPPIER_SOURCE_RUNTIME_LOADED_FILES;
  await writeFile(list, `${edited}\n`);
  assert.equal((await daemon.build(context([other]))).reason, 'daemon-does-not-run-changed-source');
  assert.notEqual((await daemon.build(context([edited]))).skipped, true);
  ping = { ok: false, reason: 'daemon_not_running' };
  assert.notEqual((await daemon.build(context([other]))).skipped, true, 'an absent daemon is started');
});
