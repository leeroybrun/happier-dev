import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  IROH_NATIVE_ROOT, PROCESS_CUSTODY_ROOT, isDaemonNativeBuildInput, sourceRuntimeCargoTarget, sourceRuntimeIrohInputDigest,
} from '../../build/sourceRuntimeNativeInputs.mjs';

export { isDirectSourceRuntimeMode } from '../shared/runtime_mode.mjs';

const SOURCE_FILE = /\.(?:[cm]?ts|tsx|[cm]?js)$/u;
let directGeneration = 0;

/** Where the source loader (cli-common registerSourceRuntime) lists the checkout files one
 * generation loads. A replacement overlaps its predecessor, so the last few lists stay. */
function prepareLoadedSource({ stackBaseDir, component, identity }) {
  const directory = join(stackBaseDir, 'cache', 'direct-source-loaded', component);
  mkdirSync(directory, { recursive: true });
  const retired = readdirSync(directory).filter(name => name !== `${identity}.txt`).sort().slice(0, -3);
  for (const name of retired) rmSync(join(directory, name), { force: true });
  return { path: join(directory, `${identity}.txt`), preparedAtMs: Date.now() };
}

/** Whether an edit since `launch` was prepared can change what its process runs. The process
 * loads a module only through the source loader, so a module it never listed (a test, a file of
 * types, another component's code) cannot. Other files can be read without the loader. */
export async function directSourceEditsReach(launch, readChangedFiles, daemonRepoDir) {
  if (!launch?.loadedSource || !readChangedFiles) return true;
  const [changed, loaded] = await Promise.all([readChangedFiles(launch.loadedSource.preparedAtMs),
    readFile(launch.loadedSource.path, 'utf8').catch(() => null)]);
  if (!changed || !loaded) return true;
  const files = new Set(loaded.split('\n'));
  return changed.some(path => {
    if (!SOURCE_FILE.test(path) || (daemonRepoDir && isDaemonNativeBuildInput(relative(daemonRepoDir, path).replaceAll('\\', '/')))) return true;
    try { return files.has(realpathSync(path)); } catch { return files.has(path); }
  });
}

/** The launch record a bundled source runtime would supply, pointing at the checkout. Each
 * preparation is a new generation: the reload owner must restart for every admitted change. */
export function resolveDirectSourceRuntimeLaunch({ repoDir, component, stackBaseDir, serverComponent, dbProvider }) {
  const nodeArgs = ['--conditions=happier-source', '--import',
    pathToFileURL(join(repoDir, 'packages/cli-common/registerSourceRuntime.mjs')).href];
  const identity = `direct-${Date.now().toString(36)}-${(directGeneration += 1)}`;
  const loadedSource = stackBaseDir ? prepareLoadedSource({ stackBaseDir, component, identity }) : undefined;
  const loadedSourceEnv = loadedSource ? { HAPPIER_SOURCE_RUNTIME_LOADED_FILES: loadedSource.path } : {};
  if (component === 'daemon') {
    // resolveSourceRevisionCliRuntimeFlags (cli-common) owns the CLI loader flags for every
    // launcher, including the CLI's own detached daemon relaunch.
    return { identity, launch: { entrypoint: join(repoDir, 'apps/cli/src/index.ts'), cliDir: join(repoDir, 'apps/cli'),
      env: loadedSourceEnv, ...(loadedSource ? { loadedSource } : {}) } };
  }
  if (component !== 'server') throw new Error(`[direct-source] unsupported component: ${component}`);
  const serverDir = join(repoDir, 'apps/server');
  return { identity, launch: { identity, serverComponent, dbProvider, serverDir, nodeArgs,
    entrypoint: join(serverDir, 'sources', serverComponent === 'happier-server' ? 'main.ts' : 'main.light.ts'),
    // The loader's existing retained-transform contract (as for revision-tree Homes):
    // a restart re-transforms only the files that changed.
    ...(loadedSource ? { loadedSource } : {}),
    // Only the light entry waits for its activation (apps/server flavors/light/activation.ts).
    loadsBeforeActivation: serverComponent !== 'happier-server',
    env: { ...loadedSourceEnv, HAPPIER_SOURCE_RUNTIME_ONE_SHOT: '1',
      HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR: join(stackBaseDir, 'cache', 'direct-source-tsx') } } };
}

/** Build the required host Session executables before a launch can replace a running daemon. */
export async function prepareDirectSourceDaemonLaunch({ repoDir, stackBaseDir, env = process.env, signal }) {
  // Source-runtime fixtures can omit the entire native source closure.
  if (existsSync(join(repoDir, PROCESS_CUSTODY_ROOT)) || existsSync(join(repoDir, IROH_NATIVE_ROOT, 'rust'))) {
    const { prepareNativeCustody } = await import('../../../../cli/scripts/prepareNativeCustody.ts');
    const { runCapture, redactFailureDiagnostic } = await import('../../utils/proc/proc.mjs');
    try {
      await prepareNativeCustody(join(repoDir, 'apps/cli'),
        (command, args, options) => runCapture(command, args, { ...options, signal }), {
          env,
          sessionTargets: false,
          log: line => { if (line.includes(' rebuilt ')) console.error(line); },
          resolveCargoTargetDir: async () => {
            const { readSourceRuntimeIrohInputDigests } = await import('../../utils/fs/workspaceBuildInputs.mjs');
            return sourceRuntimeCargoTarget(join(dirname(stackBaseDir), 'source-bundles'),
              sourceRuntimeIrohInputDigest(readSourceRuntimeIrohInputDigests(repoDir)));
          },
        });
    } catch (error) {
      const stderr = error.cause?.err ?? error.cause?.stderr;
      const reason = typeof stderr === 'string' && stderr.trim()
        ? `${error.message.split('\n')[0]}: ${stderr.trim().split(/\r?\n/u).join(' ')}`
        : error.message.split('\n')[0];
      throw new Error(redactFailureDiagnostic(reason, env), { cause: error });
    }
  }
  return resolveDirectSourceRuntimeLaunch({ repoDir, stackBaseDir, component: 'daemon' });
}

const SQLITE_MIGRATIONS = 'apps/server/prisma/sqlite/migrations/';
const preparedDatabaseKeys = new Map();

/** Direct mode builds no bundle, so nothing else deploys migrations or regenerates the Prisma
 * clients before the Home starts (the Node light server does not migrate itself). Deploy the
 * committed SQLite migrations through the canonical deploy and let the server's generator owner
 * refresh its clients: on the first start of this process, then only when the committed migrations
 * or the Prisma schema change. Uncommitted migration folders stay out, as in captured source. */
export async function prepareDirectSourceServerDatabase({ repoDir, serverDir, dbProvider, env, signal }, {
  deployMigrations = async options => (await import('../../utils/server/infra/happy_server_infra.mjs'))
    .applyHappyServerMigrations(options),
  generateClients = async (...args) => (await import('../../utils/proc/pm.mjs'))
    .ensureServerGeneratedProviderOutputs(...args),
} = {}) {
  if (dbProvider !== 'sqlite') {
    throw Object.assign(new Error(`[direct-source] a direct Home needs SQLite; ${dbProvider} migrations are not deployed here`),
      { code: 'direct_source_database_unsupported' });
  }
  const { readCommittedMigrationSelection } = await import('../../build/committed_migrations.mjs');
  const selection = await readCommittedMigrationSelection({ repoDir });
  const hash = createHash('sha256').update(await readFile(join(repoDir, 'apps/server/prisma/schema.prisma')));
  for (const [path, { id }] of Object.entries(selection.tree).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (path.startsWith(SQLITE_MIGRATIONS)) hash.update(`${path}\0${id}\0`);
  }
  const key = hash.digest('hex');
  if (preparedDatabaseKeys.get(repoDir) === key) return false;
  // First the clients: in a fresh checkout the deploy itself has none to load.
  await generateClients(serverDir, repoDir, { env, signal, quiet: true });
  const staged = await mkdtemp(join(tmpdir(), 'hstack-direct-migrations-'));
  try {
    await Promise.all(selection.allowedFolders.filter(folder => folder.startsWith(SQLITE_MIGRATIONS))
      .map(folder => cp(join(repoDir, folder), join(staged, basename(folder)), { recursive: true })));
    // The deploy of an empty database stages this catalog again and needs its provider lock.
    await cp(join(repoDir, SQLITE_MIGRATIONS, 'migration_lock.toml'), join(staged, 'migration_lock.toml'));
    await deployMigrations({ serverDir, dbProvider, env: { ...env, HAPPIER_SQLITE_MIGRATIONS_DIR: staged } });
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
  preparedDatabaseKeys.set(repoDir, key);
  return true;
}
