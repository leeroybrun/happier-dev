import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { access, chmod, copyFile, cp, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { captureBuildInputFiles, readBuildInputDependencies } from '../../../../scripts/workspaces/buildInputConvergence.mjs';
import { readSourceComponentBuildInputs, readSourceUiVendoredPublicInputs } from '../utils/fs/workspaceBuildInputs.mjs';
import { readCliPrivateSourceEntries, readWorkspacePackages } from '../../../../packages/cli-common/sourceRuntimeEntries.mjs';
import { SOURCE_REVISION_TREE_MARKER as TREE_MARKER } from '../../../../packages/cli-common/sourceRuntimeDependencies.mjs';
import { withWorkspaceBundleLock } from '../../../../packages/cli-common/workspaceBundleLock.mjs';
import { isPidAlive } from '../utils/proc/pids.mjs';
import { isJsonOwnerFileLockActive, JSON_OWNER_FILE_LOCK_BUSY_ERROR_CODE, withJsonOwnerFileLock } from '../utils/proc/jsonOwnerFileLock.mjs';
import { assertSourceBundleWriteBudget, setBundleReadOnly } from './build_source_runtime.mjs';
import { observeSourceRuntimePaths, readSourceRuntimeProcessCommands } from './source_runtime_processes.mjs';
import { removeOwnedDirectory } from '../utils/fs/remove_owned_directory.mjs';
import { shareRevisionPayload } from './source_immutable_payload.mjs';
import { readSourceGuestPayloadTargets, sourceGuestPayloadEnvironment, sourceGuestPayloadRetainedRoot } from './source_guest_payload.mjs';
import { SOURCE_GUEST_PACKAGE_ENV, SOURCE_GUEST_PACKAGE_WORKER, sourceGuestPackageWorkerArgs } from './source_guest_package.mjs';
import { isHistoricalTreeReferenced } from '../utils/dev_targets/historical_temp_roots.mjs';
import { run, runCapture } from '../utils/proc/proc.mjs';
import { resolveProcessCustodySupportExecutable } from '@happier-dev/cli-common/process';
import { inspectDependencyInputs, publishDependencyRefreshMarker, resolveDependencyInstallRoot, resolveDependencyRefreshLockPath, resolveDependencyRefreshMarkerPath } from '../utils/proc/dependency_refresh.mjs';
import { cloneTree, extractRevision, isRevisionDependencyInput, mountRevisionWorkspaceDependencies, pinExistingRevisionInstall, prepareRevisionInstall, readRevisionInstallWorkspaceLinks, revisionInstallDir, revisionReclaimableBytes, sourceRevisionTreesRoot, releaseRevisionInstallPins, retirePublishedRevision, sweepUnreferencedInstalls, withBaseLock } from './source_revision_install.mjs';
import { sourceBuildNodeArgs } from '../utils/proc/sourceBuildNodeArgs.mjs';
import { readSourceSelectionPaths, readSourceSelectionRollbackPaths } from '../runtime/shared/source_selection_rollback.mjs';
import { pendingSourceSelectionAwaitsActivation } from '../runtime/shared/pending_source_start.mjs';
import { BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH } from '../../../../packages/cli-common/bundledPluginPublicationPolicy.mjs';
import { deriveOverlayServerClients, deriveRevisionGeneratedInputs, isRevisionGeneratorInput, isRevisionKeptUntrackedPath, readDeclaredShippedPaths, readSourceRevisionDescriptor, readSourceRevisionOverlayBytes, resolveSourceRevisionIdentity, sourceRevisionIdentity, sourceRevisionKey, sourceRevisionTargetDescriptor, writeSourceRevisionDescriptor } from './source_revision.mjs';

/**
 * Stacks that opt into authored execution use a shared revision tree and apply
 * their declared overlay at runtime.
 *
 * - One base tree per revision per host: the whole tracked tree at that revision,
 *   the ignored generated inputs the runtime consumes (derived from that revision), and an
 *   installation of that revision's own dependency inputs mounted so workspace imports
 *   resolve inside the tree (prepareRevisionInstall). It is
 *   built once under a lock, published by rename and kept read-only.
 * - Each Stack runs a hardlink clone of it with only its declared overlay files
 *   replaced by the selected bytes carried in their revision description. The native guest
 *   compiler reads those authored inputs directly from the selected tree.
 *   Daemon Plugin UI graphs use the canonical source compiler once per base or
 *   changed input.
 * - A reload at commit X runs the newest base B on the same history, plus the
 *   committed file changes from B to X. Changes to installed dependencies or the base's
 *   generation/preparation contract need a new base.
 * Other lanes' uncommitted and untracked edits never enter either tree.
 */
const BASE_MARKER = '.happier-revision-tree.json';
const DESCRIBED_SUFFIX = '.described';
const GUEST_PACKAGE_METADATA_ENV = 'HAPPIER_FIRST_PARTY_REMOTE_CLI_PAYLOAD_METADATA';
/** Products built from a base: the server and daemon trees and the web export. */
const BASE_COMPONENTS = ['server', 'daemon', 'expo'];
const runGit = promisify(execFile);

async function git(repoDir, args) {
  return (await runGit('git', ['-C', repoDir, ...args], { maxBuffer: 1 << 30 })).stdout;
}

/** Paths that change what a base mounts or prepares; they cannot be overlaid. */
function shapesBase(path) {
  return isRevisionDependencyInput(path)
    // The base executes this preparer's result contract before commit overlays.
    || path === 'apps/cli/scripts/prepareSourcePluginUiArtifacts.mjs'
    // The base publishes the generated plugin projections before commit overlays.
    || path === 'apps/cli/scripts/build-owned/generateBundledPluginEntries.ts'
    || path === 'apps/stack/scripts/build/source_revision_tree.mjs'
    // The base schema check consumes the tracked enum output before commit overlays.
    || path === 'apps/server/sources/storage/enums.generated.ts'
    || isRevisionGeneratorInput(path);
}

/** Bases this controller built, or that a reload's preparation built on any host, newest first. */
async function readKnownBases(treesRoot, { publishedOnly = false } = {}) {
  const entries = await readdir(treesRoot, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  const resolved = await Promise.all(entries.map(async entry => {
    let revision = null;
    if (entry.isDirectory() && /^[a-f0-9]{40,64}$/.test(entry.name)) {
      const hasMarker = await lstat(join(treesRoot, entry.name, BASE_MARKER)).then(() => true, () => false);
      if (hasMarker) revision = entry.name;
    } else if (!publishedOnly && entry.isFile() && entry.name.endsWith(DESCRIBED_SUFFIX)) {
      const candidate = entry.name.slice(0, -DESCRIBED_SUFFIX.length);
      if (/^[a-f0-9]{40,64}$/.test(candidate)) revision = candidate;
    }
    if (!revision) return null;
    return { revision, at: (await lstat(join(treesRoot, entry.name))).mtimeMs };
  }));
  const known = resolved.filter(Boolean);
  return [...new Map(known.sort((a, b) => a.at - b.at).map(base => [base.revision, base])).values()].sort((a, b) => b.at - a.at);
}

export async function newestPublishedRevisionDir(treesRoot) {
  if (process.platform === 'win32') return;
  const [base] = await readKnownBases(treesRoot, { publishedOnly: true });
  return base && join(treesRoot, base.revision);
}

/**
 * Describe `rev` (+ declared overlay) as the newest compatible base plus a commit
 * overlay. Runs on the controller (Git); the descriptor travels to execution hosts.
 * @returns {Promise<{ revision: string, base: string, key: string, descriptorPath: string, commitPaths: number }>}
 */
export async function resolveSourceTreeRevision({ repoDir, treesRoot, rev = 'HEAD', overlay = [], outputDir }) {
  const [targetOut, knownBases] = await Promise.all([
    git(repoDir, ['rev-parse', '--verify', '--end-of-options', `${rev}^{commit}`]),
    readKnownBases(treesRoot),
  ]);
  const target = targetOut.trim();
  const { base, paths } = await selectCompatibleBase(repoDir, target, knownBases);
  // The base is recorded as reusable only once a preparation builds it (recordSourceTreeBases).
  const identity = await resolveSourceRevisionIdentity({ repoDir, rev: base, overlay });
  const descriptorPath = await writeSourceRevisionDescriptor({ repoDir, identity, outputDir, fullTree: true,
    ...(base === target ? {} : { commit: { revision: target, paths } }) });
  return { revision: target, base, key: sourceRevisionKey({ revision: target, overlayDigest: identity.overlayDigest }),
    descriptorPath, commitPaths: paths.length };
}

async function selectCompatibleBase(repoDir, target, candidates) {
  const isAncestor = (from, to) => runGit('git', ['-C', repoDir, 'merge-base', '--is-ancestor', from, to])
    .then(() => true, () => false);
  for (const { revision } of candidates) {
    if (revision === target) return { base: target, paths: [] };
    if (!await isAncestor(revision, target) && !await isAncestor(target, revision)) continue;
    const paths = (await git(repoDir, ['diff', '--name-only', '-z', '--no-renames', revision, target, '--'])).split('\0').filter(Boolean);
    if (!paths.some(shapesBase)) return { base: revision, paths };
  }
  return { base: target, paths: [] };
}

/** A preparation built (or reused) these bases: later revisions may describe themselves on them.
 * Recorded only after a preparation succeeds, never when a revision is merely described, so a revision no
 * host could build never becomes every later reload's base (P03-QUEUE-2, TREE-GENERATED live 1-3). */
export async function recordSourceTreeBases({ treesRoot, bases }) {
  await mkdir(treesRoot, { recursive: true });
  const validBases = [...new Set(bases)].filter(base => typeof base === 'string' && /^[a-f0-9]{40,64}$/.test(base));
  await Promise.all(validBases.map(base => writeFile(join(treesRoot, `${base}${DESCRIBED_SUFFIX}`), '')));
}

async function writeTreeEntry(target, mode, bytes) {
  await rm(target, { force: true, recursive: true });
  await mkdir(dirname(target), { recursive: true });
  if (mode === '120000') await symlink(bytes.toString(), target);
  else await writeFile(target, bytes, { mode: mode === '100755' ? 0o755 : 0o644 });
}

/** Reads the revision description once; the descriptor must describe the full tree. */
async function readTreeDescriptor(descriptorPath) {
  const descriptor = await readSourceRevisionDescriptor(descriptorPath);
  if (!descriptor.fullTree) throw new Error('[source-tree] revision descriptor does not describe the full tree; describe it with fullTree');
  return descriptor;
}

export { writeSourceRevisionArchive } from '../utils/dev_targets/source_revision_archive_transport.mjs';

async function measureTreePhase(reportTiming, phase, run) {
  const started = performance.now();
  try { return await run(); }
  finally { reportTiming?.(phase, performance.now() - started); }
}

async function stageRevisionBase({ repoDir, baseDir, staging, descriptor, marker, installPins, env, signal, requestBaseArchive, reportTiming }) {
  // A later role can reuse the sealed revision's generated clients and mounts.
  // Pin the installation across marker replacement just as for a cold build.
  if (marker?.revision === descriptor.revision && marker.installIdentity && marker.components?.includes('server')) {
    const { installIdentity } = await inspectDependencyInputs({ installDir: baseDir });
    const dir = revisionInstallDir(dirname(baseDir), installIdentity);
    if (installIdentity === marker.installIdentity && await pinExistingRevisionInstall(dir, installIdentity, { pins: installPins, signal })) {
      // Links resolve at the final path. Only publish the new marker after
      // the missing products are ready, without writing through old inodes.
      await measureTreePhase(reportTiming, 'base-upgrade-copy',
        () => cloneTree(baseDir, staging, { base: baseDir, clone: baseDir, skip: [BASE_MARKER], signal }));
      return { installIdentity, components: marker.components };
    }
  }
  await mkdir(staging, { recursive: true });
  // Tracked bytes never come from a working tree: other lanes edit the shared
  // checkout (and its mirrors) while a base builds. A mirror can carry a `.git`
  // entry without the revision's objects; only one that resolves the commit uses it.
  const hasRevision = await runGit('git', ['-C', repoDir, 'cat-file', '-e', `${descriptor.revision}^{commit}`]).then(() => true, () => false);
  let archivePath;
  try {
    if (!hasRevision) {
      if (typeof requestBaseArchive !== 'function') {
        throw new Error(`[source-tree] this host has no Git objects for ${descriptor.revision} and no revision archive source; prepare it through the controller's reload`);
      }
      archivePath = `${baseDir}.archive-${randomUUID()}.tar.gz`;
      await measureTreePhase(reportTiming, 'revision-archive-request',
        () => requestBaseArchive({ revision: descriptor.revision, path: archivePath, signal }));
    }
    await measureTreePhase(reportTiming, 'revision-extract',
      () => extractRevision({ repoDir, revision: descriptor.revision, outputDir: staging, archivePath }));
  } finally {
    if (archivePath) await rm(archivePath, { force: true });
  }
  // Descriptors inventory the selected manifests on the Git controller.
  // A full-tree descriptor has no component inventories;
  // inventory its extracted tree rather than consulting the moving checkout.
  const inputs = await Promise.all(BASE_COMPONENTS.map(component => descriptor.inputsByComponent?.[component]
    ?? readSourceComponentBuildInputs({ repoDir: staging, component })));
  // Only the declared generated inputs the runtime consumes come from the checkout
  // (never stray ignored files); a Stack's new (untracked) overlay file is its own,
  // never the shared base's.
  // Authored untracked files (the controller's --exclude-standard list) are other
  // lanes' uncommitted work, even under a package's shipped `files` dirs; only
  // ignored generated outputs survive there (the revision capture's rule).
  const shipped = await readDeclaredShippedPaths(staging, [...new Set(inputs.flatMap(input => input.workspaceDirs))]);
  const untracked = new Set(descriptor.untracked ?? []);
  await captureBuildInputFiles({ sourceDir: repoDir, captureDir: staging, readPaths: async () => [
    ...inputs.flatMap(input => input.files), ...readSourceUiVendoredPublicInputs(repoDir),
  ]
    .filter(path => !Object.hasOwn(descriptor.tree, path) && !Object.hasOwn(descriptor.overlay, path)
      && !untracked.has(path) && isRevisionKeptUntrackedPath(path, shipped)) });
  const workspaces = await readWorkspacePackages(staging);
  const workspaceDirs = [...workspaces.values()].map(workspace => relative(staging, workspace.root)).filter(Boolean);
  // The base mounts a pinned installation of its own revision's dependency
  // inputs, so neither a later refresh nor uncommitted dependency edits in the
  // shared checkout change (or refuse) a running tree.
  // Keep the existing install pinned even during an upgrade, while the
  // replacement has no published base marker.
  const install = await measureTreePhase(reportTiming, 'revision-install',
    () => prepareRevisionInstall({ pins: installPins, repoDir, baseDir: staging, treesRoot: dirname(baseDir), workspaceDirs, env, signal }));
  const workspaceLinks = await readRevisionInstallWorkspaceLinks(install.dir);
  // Executable links can point at ignored outputs shipped by their workspace.
  // Capture those outputs under the same pinned-source rules as other inputs.
  const workspaceOutputs = [...new Set(Object.values(workspaceLinks))].map(path => path.replaceAll('\\', '/'))
    .filter(path => !existsSync(join(staging, path)) && !Object.hasOwn(descriptor.tree, path)
      && !Object.hasOwn(descriptor.overlay, path) && !untracked.has(path));
  let unbuiltOutputs = new Set();
  if (workspaceOutputs.length) {
    const shippedOutputs = await readDeclaredShippedPaths(staging, workspaceDirs);
    await captureBuildInputFiles({ sourceDir: repoDir, captureDir: staging,
      readPaths: async () => workspaceOutputs.filter(path => isRevisionKeptUntrackedPath(path, shippedOutputs)) });
    // An output no checkout built (a tool no runtime component runs) stays unbuilt.
    unbuiltOutputs = new Set(workspaceOutputs.filter(path => !existsSync(join(staging, path))));
  }
  // Those generated inputs follow the revision's sources and its own tools
  // (its Prisma), never the checkout's.
  await measureTreePhase(reportTiming, 'generated-inputs',
    () => deriveRevisionGeneratedInputs({ captureDir: staging, sourceDir: install.dir, env, signal }));
  return { installIdentity: install.identity, mount: {
    sourceDir: install.dir, captureDir: baseDir, workspaceDirs, workspaceLinks, unbuiltOutputs,
  } };
}

async function buildRevisionBase({ repoDir, baseDir, descriptor, components, preparePluginUi, marker, env = process.env, signal, requestBaseArchive, reportTiming, admitted }) {
  const installPins = [];
  const staging = `${baseDir}.tmp-${randomUUID()}`;
  try {
    let staged;
    try {
      staged = await stageRevisionBase({ repoDir, baseDir, staging, descriptor, marker, installPins, env, signal, requestBaseArchive, reportTiming });
      if (existsSync(baseDir)) await retirePublishedRevision(baseDir);
      await rename(staging, baseDir);
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    }
    const { installIdentity, mount } = staged;
    // Workspace links are absolute (junctions on Windows). Even an existing
    // mount can predate the refresh marker that prevents a checkout install.
    if (mount) await mountRevisionWorkspaceDependencies(mount);
    await publishDependencyRefreshMarker({ installDir: baseDir, identity: installIdentity });
    // A plain server needs no daemon manifests. A later guest, web export or
    // daemon upgrades the base under the same lock before cloning it.
    if (components.includes('daemon') && !staged.components?.includes('daemon')) {
      await measureTreePhase(reportTiming, 'base-plugin-projections', () => deriveDaemonPluginPublication({ treeDir: baseDir, env, signal }));
    }
    const pluginUiPrepared = preparePluginUi && await measureTreePhase(reportTiming, 'base-plugin-ui',
      () => prepareDaemonPluginUi({ treeDir: baseDir, treesRoot: dirname(baseDir), env, signal, admitted,
        cacheOnly: !admitted }));
    const donor = mount && await newestPublishedRevisionDir(dirname(baseDir));
    if (donor) await measureTreePhase(reportTiming, 'base-payload-sharing',
      () => shareRevisionPayload({ source: donor, outputDir: baseDir, signal }));
    // Clones share inodes with the base; a write-in-place would leak into every Stack.
    await setBundleReadOnly(baseDir, true);
    // The marker publishes the base; until it exists the next builder starts over.
    await chmod(baseDir, 0o755);
    await writeFile(join(baseDir, BASE_MARKER), JSON.stringify({ revision: descriptor.revision, installIdentity,
      components, pluginUiPrepared, builtAt: new Date().toISOString() }));
    await chmod(baseDir, 0o555);
    return { installIdentity, pluginUiPrepared };
  } finally {
    await releaseRevisionInstallPins(installPins);
  }
}

const PROJECTIONS = '.source-daemon-projections';
const CLI_PLUGIN_MANIFEST_ASSETS = 'apps/cli/assets/bundled-plugin-manifests';
const CLI_PLUGIN_PROJECTION_MODULES = 'apps/cli/src/plugins/projection/registry/sources';
const DAEMON_PLUGIN_UI_LOCATORS = `${CLI_PLUGIN_PROJECTION_MODULES}/generatedBundledPluginManifests.ts`;
const DAEMON_PLUGIN_GENERATOR = 'apps/cli/scripts/build-owned/generateBundledPluginEntries.ts';
const SUPPORT_STORE = 'daemon-support-store';

/** Source locators read package-local graphs, just like the source CLI. Keep
 * compilation, retained-input reuse and publication failures with that owner. */
async function prepareDaemonPluginUi({ treeDir, treesRoot, env, signal, admitted = false, cacheOnly = false }) {
  const locators = join(treeDir, DAEMON_PLUGIN_UI_LOCATORS);
  if (!existsSync(locators)) return true;
  const cacheMissExit = 3;
  const code = `const { withSourcePluginUiInputCache } = await import(${JSON.stringify(new URL('./source_revision_install.mjs', import.meta.url).href)});
const compiler = await import(${JSON.stringify(pathToFileURL(join(treeDir, 'apps/cli/scripts/prepareSourcePluginUiArtifacts.mjs')).href)});
const { BUNDLED_FIRST_PARTY_PLUGIN_PACKAGE_NAMES } = await import(${JSON.stringify(pathToFileURL(locators).href)});
const reuseOnly = process.argv[1] === 'reuse';
const prepare = reuseOnly ? compiler.tryReuseSourceCliPluginUiArtifacts : compiler.prepareSourceCliPluginUiArtifacts;
const reused = prepare && await withSourcePluginUiInputCache(${JSON.stringify(treesRoot)}, inputCacheDir =>
  prepare({ repoRoot: ${JSON.stringify(treeDir)},
  workspaceNames: BUNDLED_FIRST_PARTY_PLUGIN_PACKAGE_NAMES.map(name => name.slice('@happier-dev/'.length)),
  inputCacheDir }));
if (reuseOnly && !reused) process.exitCode = ${cacheMissExit};`;
  const buildEnv = process.platform === 'linux' ? env : {
    // The compiler used 1.9 cores on average over 54 runs (2026-11-21).
    ...env, GOMAXPROCS: '3',
  };
  const args = sourceBuildNodeArgs({ repoDir: treeDir, scriptPath: '--input-type=module', args: ['-e', code] });
  const runCompiler = args => run(process.execPath, args, { cwd: treeDir, env: buildEnv, signal,
    stdio: ['ignore', 'inherit', 'inherit'], captureFailureDiagnostic: true, terminateGroupOnExit: true });
  if (admitted) {
    await runCompiler(args);
    return true;
  }
  try {
    await runCompiler([...args, 'reuse']);
    return true;
  } catch (error) {
    if (error.code !== 'EEXIT' || error.exitCode !== cacheMissExit || error.signal) throw error;
  }
  if (cacheOnly) return false;
  await runCompiler(args);
  return true;
}

function supportStoreDir(treesRoot) {
  return join(resolve(treesRoot), SUPPORT_STORE);
}

/**
 * Native runtime support (packaged Provider runtime binaries, the process-custody
 * helpers, the Iroh addon and Session holders) comes from the daemon support owner,
 * built from the Stack tree's own sources (revision + commit diff + overlay) once
 * per support identity per host, and hardlinked where the tree's source runtime
 * resolves it: the CLI runtime root's `tools/unpacked` and the Iroh package's
 * `native/`. Resolvers require the real path inside the runtime root, so these
 * are hardlinks, never symlinks. An unchanged identity only links.
 * @returns {Promise<string>} the support identity this tree consumed
 */
async function stageTreeNativeSupport({ treeDir, treesRoot, dependencyRootDir, env, signal }) {
  const storeDir = supportStoreDir(treesRoot);
  // The tree's own owner, loaded through the tree's source runtime.
  const code = `const { pathToFileURL } = await import('node:url');
const { join } = await import('node:path');
const [baseDir, storeDir, dependencyRootDir] = JSON.parse(process.argv[1]);
const owner = await import(pathToFileURL(join(baseDir, 'apps/stack/scripts/build/build_daemon_artifact.mjs')).href);
if (typeof owner.ensureDaemonSupportArtifact !== 'function') throw new Error('[source-tree] this revision predates source-tree native support; reload at a newer --rev');
const support = await owner.ensureDaemonSupportArtifact({ stackBaseDir: storeDir, repoDir: baseDir, dependencyRootDir, env: process.env });
process.stdout.write('HSTACK_DAEMON_SUPPORT ' + JSON.stringify(support) + '\\n');`;
  const output = await runCapture(process.execPath, ['--conditions=happier-source',
    '--import', pathToFileURL(join(treeDir, 'packages/cli-common/registerSourceRuntime.mjs')).href,
    '--input-type=module', '-e', code, JSON.stringify([treeDir, storeDir, dependencyRootDir])], {
    cwd: treeDir, signal,
    // Rust intermediates are shared per host, never inside a published base.
    env: { ...env, CARGO_TARGET_DIR: join(storeDir, 'cargo-target') } });
  const line = String(output).split(/\r?\n/u).find(entry => entry.startsWith('HSTACK_DAEMON_SUPPORT '));
  if (!line) throw new Error('[source-tree] daemon support preparation returned no artifact');
  const { fingerprint, payloadDir } = JSON.parse(line.slice('HSTACK_DAEMON_SUPPORT '.length));
  for (const [from, to] of [['tools/unpacked', 'apps/cli/tools/unpacked'],
    ['node_modules/@happier-dev/iroh-native/native', 'packages/iroh-native/native']]) {
    if (!existsSync(join(payloadDir, from))) continue;
    // The clone's directories are its own; unlink, never write through a base inode.
    await rm(join(treeDir, to), { recursive: true, force: true });
    await cloneTree(join(payloadDir, from), join(treeDir, to));
  }
  return fingerprint;
}

/**
 * Delete support artifacts no live Stack tree names. The newest is kept, so a tree
 * still linking one it just prepared never loses it. Runs with the base sweep.
 */
async function sweepUnreferencedSupport({ treesRoot }) {
  const supportDir = join(supportStoreDir(treesRoot), 'artifacts', 'daemon-support');
  const entries = (await readdir(supportDir, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error)))
    .filter(entry => entry.isDirectory() && /^[a-f0-9]{16,128}$/.test(entry.name));
  if (entries.length < 2) return [];
  const keep = new Set();
  for (const refs of (await readdir(treesRoot)).filter(name => name.endsWith('.refs'))) {
    for (const name of await readdir(join(treesRoot, refs)).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))) {
      const reference = await readJson(join(treesRoot, refs, name));
      const marker = reference?.treeDir ? await readJson(join(reference.treeDir, TREE_MARKER)) : null;
      if (marker?.supportFingerprint) keep.add(marker.supportFingerprint);
    }
  }
  const dated = await Promise.all(entries.map(async entry => ({ name: entry.name, at: (await lstat(join(supportDir, entry.name))).mtimeMs })));
  keep.add(dated.sort((a, b) => b.at - a.at)[0].name);
  const deleted = [];
  for (const { name } of dated) {
    if (keep.has(name)) continue;
    // The support owner's own artifact lock: never delete one it is publishing.
    await withWorkspaceBundleLock(async () => {
      await retirePublishedRevision(join(supportDir, name), join(treesRoot, name));
    }, { lockPath: `${join(supportDir, name)}.lock`, errorLabel: 'daemon support artifact build lock' });
    deleted.push(name);
  }
  return deleted;
}

/**
 * The daemon's bundled-plugin publication evidence comes from its canonical
 * generator (the same derivation a bundle runs). Publish in the clone when
 * its plugin inputs change, otherwise inherit the base's publication.
 * `derived` is another tree's output for the same source key: install it instead
 * of running the generator again. Returns the output directory it installed.
 */
async function deriveDaemonPluginPublication({ treeDir, env, signal, derived = null }) {
  const generator = join(treeDir, DAEMON_PLUGIN_GENERATOR);
  if (!existsSync(generator)) return null;
  const output = derived ?? join(treeDir, PROJECTIONS);
  if (!derived) {
    await rm(output, { recursive: true, force: true });
    await run(process.execPath, sourceBuildNodeArgs({ repoDir: treeDir, scriptPath: generator,
      args: ['--daemon-projections', '--daemon-output-root', output] }), {
      cwd: treeDir, env, signal, stdio: ['ignore', 'ignore', 'inherit'], captureFailureDiagnostic: true, terminateGroupOnExit: true });
  }
  const target = join(treeDir, 'apps/cli', BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH);
  await mkdir(dirname(target), { recursive: true });
  await rm(target, { force: true });
  await writeFile(target, await readFile(join(output, 'apps/cli', BUNDLED_PLUGIN_PUBLICATION_FAILURES_RELATIVE_PATH)));
  // The source launcher resolves projections at the CLI's usual paths. Replace
  // the whole declaration set so the package membership matches the captured source.
  const assets = join(output, CLI_PLUGIN_MANIFEST_ASSETS);
  if (existsSync(assets)) {
    const destination = join(treeDir, CLI_PLUGIN_MANIFEST_ASSETS);
    await mkdir(dirname(destination), { recursive: true });
    await rm(destination, { recursive: true, force: true });
    // Copy, not move: a later tree of the same switch installs this output too.
    await cp(assets, destination, { recursive: true });
  }
  const modules = join(output, CLI_PLUGIN_PROJECTION_MODULES);
  if (existsSync(modules)) {
    const destination = join(treeDir, CLI_PLUGIN_PROJECTION_MODULES);
    await mkdir(destination, { recursive: true });
    for (const name of await readdir(destination)) {
      // The full CLI generator owns generatedBundledPlugins.ts. The daemon
      // generator owns the other generated bundled projection modules here.
      if (name.startsWith('generatedBundled') && name.endsWith('.ts') && name !== 'generatedBundledPlugins.ts') {
        await rm(join(destination, name), { force: true });
      }
    }
    // Unlinking above also avoids writing through to the base's inodes.
    for (const name of await readdir(modules)) {
      // Unlink first: a clone's file is its base's inode.
      await rm(join(destination, name), { force: true });
      await copyFile(join(modules, name), join(destination, name));
    }
  }
  // Serialized package manifests are ignored generated files: a revision archive
  // has only the tracked ones. Plugin UI preparation reads every package's.
  const manifests = join(output, 'packages/plugins');
  for (const id of await readdir(manifests).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))) {
    const bytes = await readFile(join(manifests, id, PLUGIN_MANIFEST));
    const path = join(treeDir, 'packages/plugins', id, PLUGIN_MANIFEST);
    if ((await readFile(path).catch(() => null))?.equals(bytes)) continue;
    // Unlink first: a clone's file is its base's inode.
    await rm(path, { force: true });
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  return output;
}

const PLUGIN_MANIFEST = '.happier-plugin/plugin.json';

function touchesPluginInputs(paths) {
  return paths.some(path => path.startsWith('packages/plugins/') || path.startsWith('apps/cli/src/plugins/')
    || path.startsWith('apps/cli/scripts/build-owned/') || path.startsWith(`${CLI_PLUGIN_MANIFEST_ASSETS}/`));
}

function referencePath(baseDir, treeDir) {
  return join(`${baseDir}.refs`, `${createHash('sha256').update(treeDir).digest('hex').slice(0, 24)}.json`);
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8').catch(error => error.code === 'ENOENT' ? 'null' : Promise.reject(error)));
}

/**
 * One base per revision on this host; concurrent requests for it build it once.
 * The requesting Stack's reference is registered under the same lock, so a
 * concurrent sweep can never delete a base a clone is about to read.
 */
export async function prepareSourceRevisionBase({ repoDir, treesRoot, descriptor, treeDir, preparePluginUi = false,
  preparePluginPublication = true, env = process.env, signal, requestBaseArchive, cloneInto, reportTiming }) {
  const components = preparePluginPublication || preparePluginUi ? BASE_COMPONENTS : ['server'];
  const baseDir = join(resolve(treesRoot), descriptor.revision);
  await mkdir(treesRoot, { recursive: true });
  const prepare = (buildEnv, buildSignal, admitted) => {
    const queuedAt = performance.now();
    return withBaseLock(baseDir, buildSignal, async () => {
      reportTiming?.('base-lock-wait', performance.now() - queuedAt);
      const marker = await readJson(join(baseDir, BASE_MARKER));
      // Upgrade legacy installations, missing component inputs and pre-compiler bases.
      // Existing clones retain their own files and pinned installation.
      const built = !marker?.installIdentity || !components.every(component => marker.components?.includes(component))
        || (preparePluginUi && !marker.pluginUiPrepared);
      if (!built && existsSync(join(baseDir, 'node_modules'))
        && (await readJson(resolveDependencyRefreshMarkerPath(baseDir)))?.identity !== marker.installIdentity) {
        // A base published before it carried its installation's marker: publish it in
        // place (by rename, so clones keep their own copy) before the next clone.
        const modules = join(baseDir, 'node_modules');
        await chmod(modules, 0o755);
        try {
          await publishDependencyRefreshMarker({ installDir: baseDir, identity: marker.installIdentity });
          await chmod(resolveDependencyRefreshMarkerPath(baseDir), 0o444);
        } finally { await chmod(modules, 0o555); }
      }
      let installIdentity = marker?.installIdentity;
      if (built) {
        await assertSourceBundleWriteBudget(baseDir, buildEnv);
        const publication = await buildRevisionBase({ repoDir: resolve(repoDir), baseDir, descriptor, components,
          preparePluginUi, marker, env: buildEnv, signal: buildSignal, requestBaseArchive, reportTiming, admitted });
        // A server can clone the prepared base while a daemon waits for
        // admission. The admitted pass rechecks the marker under this lock.
        if (preparePluginUi && !publication.pluginUiPrepared) return null;
        installIdentity = publication.installIdentity;
      }
      // Another preparation can upgrade this base in place. Complete the clone
      // under the same lock, before the old directory can be replaced.
      if (cloneInto) await measureTreePhase(reportTiming, 'tree-copy',
        () => cloneTree(baseDir, cloneInto, { base: baseDir, clone: treeDir }));
      if (treeDir) {
        await mkdir(`${baseDir}.refs`, { recursive: true });
        await writeFile(referencePath(baseDir, treeDir), JSON.stringify({ treeDir, pid: process.pid, installIdentity }));
      }
      return { baseDir, built, installIdentity };
    });
  };
  const existing = await prepare(env, signal, false);
  if (existing) return existing;
  return await prepare(env, signal, true);
}

/** The payload's readers: a Home, or its clone's CLI unless that runs an agent
 * Session (a Session host, or an Agent the daemon started). */
function guestPayloadConsumer(args, tree) {
  if (/^tree-server(?:-|$)/.test(basename(tree))) return true;
  const entry = args.findIndex(arg => arg.startsWith(tree + sep) && /[\\/]apps[\\/]cli[\\/]src[\\/]index\.[cm]?[jt]s$/.test(arg));
  if (entry === -1) return false;
  if (args[entry + 1] === 'session-host') return false;
  return !args.some((arg, index) => arg === '--started-by' && args[index + 1] === 'daemon');
}

function revisionCloneStack(stacksRoot, treeDir) {
  const [stack, source, name, extra] = relative(stacksRoot, treeDir).split(sep);
  if (!stack || stack === '..' || stack === '.' || stack === 'repo-remote-dev' || stack.startsWith('repo-remote-dev-')
    || source !== 'source-runtime' || extra !== undefined || !/^tree-(?:server|daemon)(?:-[a-f0-9]{8})?$/.test(name)) return null;
  return join(stacksRoot, stack);
}

// app-seat-worker.sh makes this marker terminal for the seat.
export function isStoppedAppSeatStack(stack) {
  const stacksRoot = dirname(stack);
  const name = basename(stack);
  return basename(stacksRoot) === 'stack-state' && name.startsWith('app-seat-') && name !== 'app-seat-'
    && existsSync(join(dirname(stacksRoot), 'app-seats', name.slice('app-seat-'.length), 'stopped'));
}

/**
 * Retain HEAD, the newest and previous base, and bases still referenced by Stack trees.
 * Runs on new-base creation, on Stack release and when a worker is short of space
 * (`satisfied` then ends it at the free-space target, oldest first); there is no timer.
 * @returns {Promise<string[]>} deleted base directories
 */
export async function sweepSourceRevisionBases({ treesRoot, repoDir, signal, dryRun = false, references = [], liveCommands, processReferences, retiredBundles = [],
  result = { bases: [], bytes: 0 }, stackCloneIsStopped, guestPayloadRoot, satisfied = () => false }) {
  treesRoot = resolve(treesRoot);
  const stacksRoot = dirname(treesRoot);
  let head;
  if (repoDir) {
    const env = { ...process.env };
    for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
    head = await runGit('git', ['-C', repoDir, 'rev-parse', '--verify', 'HEAD^{commit}'], { env })
      .then(({ stdout }) => stdout.trim()).catch(error => {
        // Worker mirrors may have source files without a Git object store.
        if (error.code === 128) return null;
        throw error;
      });
  }
  let headBase = head;
  const retainedRevision = revision => revision === head || revision === headBase;
  liveCommands ??= await readSourceRuntimeProcessCommands();
  if (liveCommands === null) return [];
  const pinned = dir => liveCommands.includes(dir + sep)
    || references.some(path => path === dir || path.startsWith(dir + sep));
  const clonePinned = tree => pinned(tree) || liveCommands.includes(tree + '\0') || liveCommands.includes(JSON.stringify(tree));
  const basePinned = baseDir => clonePinned(baseDir) || clonePinned(sourceGuestPayloadRetainedRoot(baseDir));
  const readRetirableClones = async (baseDir, { pruneStale = false } = {}) => {
    const clones = new Map();
    const refs = `${baseDir}.refs`;
    for (const name of await readdir(refs).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))) {
      const path = join(refs, name);
      const ref = await readJson(path);
      const tree = ref?.treeDir;
      const marker = tree && await readJson(join(tree, TREE_MARKER));
      if (marker?.baseDir === baseDir) {
        const stack = stackCloneIsStopped && revisionCloneStack(stacksRoot, tree);
        if (!stack || retainedRevision(marker.revision) || clonePinned(tree)) return null;
        const canonical = await realpath(tree).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
        if (canonical !== join(await realpath(stacksRoot), relative(stacksRoot, tree))
          || clonePinned(canonical)
          || isJsonOwnerFileLockActive(join(stack, 'source-runtime', 'start.pending.json.lock'), { staleAfterMs: Infinity })
          || !await stackCloneIsStopped(stack)) return null;
        clones.set(tree, stack);
      } else if (tree && !marker && Number.isInteger(ref.pid) && isPidAlive(ref.pid)) return null;
      else if (pruneStale && !dryRun) await rm(path, { force: true });
    }
    return clones;
  };
  const retire = async (dir, clones = new Map(), payloadDir, guestOnly = false) => {
    const clonePaths = [...clones.keys()];
    const paths = payloadDir && existsSync(payloadDir) ? [...clonePaths, payloadDir] : clonePaths;
    if (processReferences === undefined) processReferences = await observeSourceRuntimePaths();
    if (!processReferences) return false;
    let bytes;
    try {
      for (const candidate of [dir, ...paths]) {
        if (isHistoricalTreeReferenced(await realpath(candidate), processReferences)) return false;
      }
      bytes = await revisionReclaimableBytes(dir, paths);
    }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    if (!dryRun) {
      const stacks = [...new Set(clones.values())].sort();
      const removeUnderStartLocks = async index => {
        if (index < stacks.length) {
          // A terminal stop can call us while holding its own pending-start lock.
          // Skip busy stacks so the base sweep cannot wait on a Stack start or stop.
          const lockPath = join(stacks[index], 'source-runtime', 'start.pending.json.lock');
          return await withJsonOwnerFileLock(() => removeUnderStartLocks(index + 1), { lockPath, signal, wait: false });
        }
        for (const stack of stacks) if (!await stackCloneIsStopped(stack)) return false;
        for (const [tree, stack] of clones) {
          if ((await readJson(join(tree, TREE_MARKER)))?.baseDir !== dir) return false;
          if (isStoppedAppSeatStack(stack)) continue;
          for (const path of [...readSourceSelectionPaths(stack), ...readSourceSelectionRollbackPaths(stack)]) {
            const canonical = await realpath(path).catch(error => error.code === 'ENOENT' ? null : Promise.reject(error));
            if (canonical === tree || canonical?.startsWith(tree + sep)) return false;
          }
        }
        for (const path of paths) if (existsSync(path)) await retirePublishedRevision(path, dir);
        if (dir.includes('.tmp-')) await removeOwnedDirectory(dir);
        else await retirePublishedRevision(dir, dir.replace(/\.guest-payload$/, ''));
        return true;
      };
      try { if (!await removeUnderStartLocks(0)) return false; }
      catch (error) { if (error.code === JSON_OWNER_FILE_LOCK_BUSY_ERROR_CODE) return false; throw error; }
    }
    result.bytes += bytes;
    if (payloadDir && paths.includes(payloadDir)) (result.guestPayloads ??= []).push(payloadDir);
    if (guestOnly) (result.guestPayloads ??= []).push(dir);
    else result.bases.push(dir);
    if (clonePaths.length) (result.clones ??= []).push(...clonePaths);
    return true;
  };
  const entries = await readdir(treesRoot, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  const bases = [];
  const unpublished = [];
  const guestPayloads = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const guest = /^([a-f0-9]{40,64})\.guest-payload$/.exec(entry.name);
    if (guest) {
      guestPayloads.push({ dir: join(treesRoot, entry.name), baseDir: join(treesRoot, guest[1]) });
      continue;
    }
    // A builder's staging directory (`<rev>.tmp-<uuid>`) belongs to its base lock.
    const staging = /^([a-f0-9]{40,64})\.tmp-[0-9a-f-]{36}$/.exec(entry.name);
    if (staging) { unpublished.push({ dir: join(treesRoot, entry.name), baseDir: join(treesRoot, staging[1]) }); continue; }
    if (!/^[a-f0-9]{40,64}$/.test(entry.name)) continue;
    const marker = await readJson(join(treesRoot, entry.name, BASE_MARKER));
    if (marker) bases.push({ baseDir: join(treesRoot, entry.name), builtAt: Date.parse(marker.builtAt) || 0 });
    else unpublished.push({ dir: join(treesRoot, entry.name), baseDir: join(treesRoot, entry.name) });
  }
  bases.sort((a, b) => b.builtAt - a.builtAt);
  if (head) {
    const published = new Set(bases.map(({ baseDir }) => basename(baseDir)));
    if (published.size && !published.has(head)) {
      const candidates = (await readKnownBases(treesRoot)).filter(({ revision }) => published.has(revision));
      ({ base: headBase } = await selectCompatibleBase(repoDir, head, candidates));
    }
  }
  const currentBase = bases.find(({ baseDir }) => basename(baseDir) === headBase) ?? bases[0];
  const previousBase = bases.find(base => base !== currentBase);
  const deleted = [];
  for (const { dir, baseDir } of guestPayloads) {
    if (satisfied()) break;
    if (guestPayloadRoot && dir !== guestPayloadRoot) continue;
    if (existsSync(baseDir) || retainedRevision(basename(baseDir)) || basePinned(baseDir)
      || isJsonOwnerFileLockActive(`${baseDir}.lock`, { staleAfterMs: Infinity })) continue;
    const inspect = async () => {
      if (existsSync(baseDir)) return;
      const clones = await readRetirableClones(baseDir);
      if (!clones || clones.size) return;
      const lockRoot = join(treesRoot, 'guest-payload-input-locks');
      const products = await readdir(dir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
      if (products.some(name => isJsonOwnerFileLockActive(join(lockRoot, name.replace(/\.building$/, '') + '.lock'),
        { staleAfterMs: Infinity }))) return;
      await retire(dir, undefined, undefined, true);
    };
    if (dryRun) await inspect();
    else {
      try { await withBaseLock(baseDir, signal, inspect, { wait: false }); }
      catch (error) { if (error.code !== JSON_OWNER_FILE_LOCK_BUSY_ERROR_CODE) throw error; }
    }
  }
  if (guestPayloadRoot) return deleted;
  // A builder holds the base lock until its marker publishes the base. Without a
  // live holder, a markerless base or staging directory is a failed or killed build.
  for (const { dir, baseDir } of unpublished) {
    if (satisfied()) break;
    if ((dir === baseDir ? basePinned(baseDir) : clonePinned(dir))
      || isJsonOwnerFileLockActive(`${baseDir}.lock`, { staleAfterMs: Infinity })) continue;
    const inspect = async () => {
      if (dir === baseDir && await readJson(join(baseDir, BASE_MARKER))) return;
      // Clones taken before a failed rebuild can still use the base.
      const clones = dir === baseDir ? await readRetirableClones(baseDir) : undefined;
      if (clones === null || !await retire(dir, clones, dir === baseDir ? sourceGuestPayloadRetainedRoot(baseDir) : undefined)) return;
      if (!dryRun && dir === baseDir) {
        await rm(`${baseDir}.refs`, { recursive: true, force: true });
      }
      deleted.push(dir);
    };
    if (dryRun) await inspect();
    else await withBaseLock(baseDir, signal, inspect);
  }
  for (const base of bases.toReversed()) {
    if (satisfied()) break;
    const { baseDir } = base;
    if (base === currentBase || base === previousBase || retainedRevision(basename(baseDir)) || basePinned(baseDir)
      || isJsonOwnerFileLockActive(`${baseDir}.lock`, { staleAfterMs: Infinity })) continue;
    const inspect = async () => {
      const clones = await readRetirableClones(baseDir, { pruneStale: true });
      if (clones === null || !await retire(baseDir, clones, sourceGuestPayloadRetainedRoot(baseDir))) return;
      if (!dryRun) {
        await rm(`${baseDir}.refs`, { recursive: true, force: true });
        await rm(`${baseDir}${DESCRIBED_SUFFIX}`, { force: true });
      }
      deleted.push(baseDir);
    };
    if (dryRun) await inspect();
    else await withBaseLock(baseDir, signal, inspect);
  }
  // A base an agent session still runs stays, but its guest payload serves only
  // a Home or the clone's CLI outside a session (SYSTEMIC ruling 2026-12-24).
  // Maintenance alone sees every Stack's selections and rollbacks in references.
  if (stackCloneIsStopped) for (const base of bases) {
    if (satisfied()) break;
    const { baseDir } = base;
    const payloadDir = sourceGuestPayloadRetainedRoot(baseDir);
    if (deleted.includes(baseDir) || !existsSync(payloadDir) || base === currentBase || base === previousBase
      || retainedRevision(basename(baseDir)) || clonePinned(payloadDir)
      || isJsonOwnerFileLockActive(`${baseDir}.lock`, { staleAfterMs: Infinity })) continue;
    const inspect = async () => {
      // Re-read processes immediately before the decision and the removal.
      const commands = dryRun ? liveCommands : await readSourceRuntimeProcessCommands();
      if (commands === null || !await guestPayloadUnconsumed(baseDir, commands)) return;
      const lockRoot = join(treesRoot, 'guest-payload-input-locks');
      const products = await readdir(payloadDir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
      if (products.some(name => isJsonOwnerFileLockActive(join(lockRoot, name.replace(/\.building$/, '') + '.lock'),
        { staleAfterMs: Infinity }))) return;
      if (!dryRun) processReferences = undefined;
      await retire(payloadDir, undefined, undefined, true);
    };
    if (dryRun) await inspect();
    else {
      try { await withBaseLock(baseDir, signal, inspect, { wait: false }); }
      catch (error) { if (error.code !== JSON_OWNER_FILE_LOCK_BUSY_ERROR_CODE) throw error; }
    }
  }
  async function guestPayloadUnconsumed(baseDir, commands) {
    for (const name of await readdir(`${baseDir}.refs`).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))) {
      const ref = await readJson(join(`${baseDir}.refs`, name));
      const tree = ref?.treeDir;
      if (!tree) { if (Number.isInteger(ref?.pid) && isPidAlive(ref.pid)) return false; continue; }
      const spellings = [tree, await realpath(tree).catch(error => error.code === 'ENOENT' ? tree : Promise.reject(error))];
      // Selected or rolled back to by a Stack.
      if (spellings.some(path => references.some(reference => reference === path || reference.startsWith(path + sep)))) return false;
      for (const command of commands.split('\n')) {
        const spelling = spellings.find(path => command.includes(path + sep));
        if (spelling && guestPayloadConsumer(command.split('\0'), spelling)) return false;
      }
    }
    return true;
  }
  const installs = new Set();
  for (const { baseDir } of bases) {
    if (deleted.includes(baseDir)) continue;
    const marker = await readJson(join(baseDir, BASE_MARKER));
    if (marker?.installIdentity) installs.add(marker.installIdentity);
  }
  result.installs = await sweepUnreferencedInstalls({ treesRoot, keep: installs, dryRun, signal, references, liveCommands, retiredBundles, retiredBases: dryRun ? deleted : [], satisfied });
  if (!dryRun) {
    await sweepUnreferencedSupport({ treesRoot });
    if (result.bases.length || result.guestPayloads?.length) console.error(`[source-revision] reclaimed bases=${result.bases.length} guestPayloads=${result.guestPayloads?.length ?? 0} bytesFreed=${result.bytes}`);
  }
  return deleted;
}

/** Stack stop: retain live users, otherwise remove the tree and its base reference.
 * @returns {Promise<string[] | null>} deleted bases, or null when the tree is retained
 */
export async function releaseStackSourceRevisionTree({ treesRoot, repoDir, treeDir, signal, liveCommands }) {
  liveCommands = liveCommands === undefined ? await readSourceRuntimeProcessCommands() : liveCommands;
  if (liveCommands === null || !await removeUnusedSourceTree(resolve(treeDir), liveCommands)) return null;
  return await sweepSourceRevisionBases({ treesRoot, repoDir, signal });
}

async function removeUnusedSourceTree(treeDir, liveCommands) {
  const canonicalTreeDir = await realpath(treeDir).catch(error => error.code === 'ENOENT' ? treeDir : Promise.reject(error));
  if (liveCommands.includes(treeDir + sep) || liveCommands.includes(canonicalTreeDir + sep)) return false;
  const marker = await readJson(join(treeDir, TREE_MARKER));
  await rm(treeDir, { recursive: true, force: true });
  if (marker?.baseDir) await rm(referencePath(marker.baseDir, treeDir), { force: true });
  return true;
}

/**
 * The Stack's runtime tree: a clone of the revision base plus its declared overlay.
 * The base is never written.
 * @returns {Promise<{ baseDir: string, treeDir: string, baseBuilt: boolean, overlaid: number, revision: string, key: string }>}
 */
export async function prepareStackSourceRevisionTree({ repoDir, treesRoot, treeDir, descriptorPath, preparePluginUi = false,
  preparePluginPublication = true, derivedPluginPublication = null, env = process.env, signal, requestBaseArchive, reportTiming }) {
  repoDir = resolve(repoDir);
  treeDir = resolve(treeDir);
  let descriptor = await readTreeDescriptor(descriptorPath);
  const identity = sourceRevisionIdentity(descriptor);
  const staging = `${treeDir}.tmp-${randomUUID()}`;
  const prepareBase = async () => {
    // Decide again on direct-revision fallback, where only declared overlays remain.
    // Shared imports outside plugin directories can change the compiler's inputs.
    const changedPaths = [...Object.keys(descriptor.commit?.paths ?? {}), ...Object.keys(descriptor.overlay)];
    const publishInClone = preparePluginPublication && touchesPluginInputs(changedPaths);
    const compileInClone = preparePluginUi && changedPaths.length > 0;
    // Only request products the clone will inherit. The existing base marker
    // leaves any deferred work for the first consumer of the original inputs.
    const base = await prepareSourceRevisionBase({ repoDir, treesRoot, descriptor, treeDir,
      preparePluginUi: preparePluginUi && !compileInClone,
      preparePluginPublication: preparePluginPublication && !publishInClone,
      env, signal, requestBaseArchive, cloneInto: staging, reportTiming });
    return { ...base, publishInClone, compileInClone };
  };
  let base;
  let overlaid = 0;
  try {
    try {
      base = await prepareBase();
    } catch (error) {
      // A described base is only a cache candidate: it may be an intermediate
      // commit whose generation or import graph the requested revision repairs.
      if (!descriptor.commit || signal?.aborted) throw error;
      console.error(`[source-tree] base=${descriptor.revision} preparation failed; preparing requested revision=${descriptor.commit.revision} directly`);
      await rm(staging, { recursive: true, force: true });
      descriptor = sourceRevisionTargetDescriptor(descriptor);
      base = await prepareBase();
    }
    await rm(join(staging, BASE_MARKER), { force: true });
    await writeFile(join(staging, TREE_MARKER), JSON.stringify({ baseDir: base.baseDir, revision: identity.revision }));
    // The file changes from the base to the served commit, from Git objects.
    for (const [path, entry] of Object.entries(descriptor.commit?.paths ?? {})) {
      if (!entry) await rm(join(staging, path), { force: true, recursive: true });
      else await writeTreeEntry(join(staging, path), entry[0], descriptor.blobs[`commit:${path}`]);
      overlaid += 1;
    }
    for (const path of Object.keys(descriptor.overlay)) {
      const target = join(staging, path);
      // Unlink first: the clone's file is the base's inode.
      await rm(target, { force: true, recursive: true });
      const bytes = await readSourceRevisionOverlayBytes({ descriptor, path, sourceDir: repoDir });
      if (bytes !== null) {
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes);
      }
      overlaid += 1;
    }
    // A previous clone's directories are its own; never chmod its files (they are the base's inodes).
    await rm(treeDir, { recursive: true, force: true });
    await mkdir(dirname(treeDir), { recursive: true });
    await rename(staging, treeDir);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    // The previous tree (if any) keeps its own reference; this attempt's goes.
    if (!existsSync(join(treeDir, TREE_MARKER))) {
      await rm(referencePath(join(resolve(treesRoot), descriptor.revision), treeDir), { force: true });
    }
    throw error;
  }
  // Run where the tree's links resolve. Derivation replaces generated files
  // before the tree is selected for launch.
  await measureTreePhase(reportTiming, 'overlay-generated-inputs',
    () => deriveOverlayServerClients({ captureDir: treeDir, overlay: descriptor.overlay, env, signal }));
  let pluginPublication = null;
  if (base.publishInClone) await measureTreePhase(reportTiming, 'overlay-plugin-projections', async () => {
    const derived = derivedPluginPublication?.key === identity.key ? derivedPluginPublication.outputDir : null;
    const outputDir = await deriveDaemonPluginPublication({ treeDir, env, signal, derived });
    if (outputDir) pluginPublication = { key: identity.key, outputDir };
  });
  if (base.compileInClone) await measureTreePhase(reportTiming, 'overlay-plugin-ui',
    () => prepareDaemonPluginUi({ treeDir, treesRoot, env, signal }));
  const { installIdentity } = base;
  const supportFingerprint = await measureTreePhase(reportTiming, 'native-support',
    () => stageTreeNativeSupport({ treeDir, treesRoot,
      dependencyRootDir: revisionInstallDir(treesRoot, installIdentity), env, signal }));
  await writeOwnFile(join(treeDir, TREE_MARKER), JSON.stringify({ baseDir: base.baseDir,
    revision: identity.revision, supportFingerprint }));
  // A new base, or a Stack that moved to another base, can leave an unreferenced one.
  await measureTreePhase(reportTiming, 'tree-retention', () => sweepSourceRevisionBases({ treesRoot, repoDir, signal }).catch(error => {
    signal?.throwIfAborted();
    console.error(`[source-revision] cleanup failed, the next one tries again: ${error.stack}`);
  }));
  return { baseDir: base.baseDir, treeDir, baseBuilt: base.built, overlaid, ...identity, base: descriptor.revision, pluginPublication,
    installIdentity, supportFingerprint };
}

/** Restore write permission before deleting a tree (bases are kept read-only). */
export async function setSourceRevisionTreeWritable(directory) {
  await setBundleReadOnly(directory, false);
}

export function selectsSourceTreeReload({ env = process.env, revisionPinned = false } = {}) {
  const selection = String(env.HAPPIER_STACK_SOURCE_TREES ?? '').trim();
  return selection ? selection === '1'
    : revisionPinned || env.HAPPIER_STACK_RUNTIME_MODE === 'source-snapshot' || Boolean(env.HAPPIER_STACK_QA_DAEMON_TARGETS?.trim());
}

export { sourceRevisionTreesRoot } from './source_revision_install.mjs';

/** Files a Stack writes into its clone are its own: unlink first, never write through a base inode. */
async function writeOwnFile(path, contents) {
  await rm(path, { force: true });
  await writeFile(path, contents);
}

/** A source launcher at the path a bundle keeps its entry, so every bundle-record
 * consumer (selection, launch specs, probes, subprocess spawning) is unchanged. */
function sourceLauncher(treeDir, entry) {
  return `// Generated by source_revision_tree.mjs: run this tree's source through the canonical source runtime.
await import(${JSON.stringify(pathToFileURL(join(treeDir, 'packages/cli-common/registerSourceRuntime.mjs')).href)});
${entry}
`;
}

/**
 * Prepare each requested component as its own Stack tree (server and daemon can
 * run on different hosts) and publish a bundle-shaped record for it, so the
 * existing reload admission, selection and launch owners consume it unchanged.
 * @returns {Promise<Record<string, object>>} component records keyed by component
 */
export async function prepareSourceTreeRuntimeComponents({ repoDir, stackBaseDir, descriptorPath, components, env = process.env, signal, logger = console,
  requestBaseArchive, warmServerTransforms = false }) {
  const setupStarted = performance.now();
  const treesRoot = sourceRevisionTreesRoot(stackBaseDir);
  // The tree mounts the checkout's installation: bind it as a bundle does, so
  // launches refuse after a dependency change until the Stack reloads.
  const installRoot = resolveDependencyInstallRoot(repoDir);
  const dependencyPublication = { ...await readBuildInputDependencies({ sourceDir: repoDir, env }),
    markerPath: resolveDependencyRefreshMarkerPath(installRoot),
    generationPath: `${resolveDependencyRefreshLockPath(installRoot, env)}.generation` };
  // Earlier preparations this Stack never selected (refused, cancelled or killed
  // reloads) hold a tree and pin its base; release them before writing a new one.
  await releaseStackSourceTrees({ stackBaseDir, repoDir, components: components.map(({ component }) => component), signal, preparing: true });
  logger.error(`[source-tree] phase=shared-setup elapsedMs=${Math.round(performance.now() - setupStarted)}`);
  const prepared = {};
  // The daemon's derived plugin projections serve every later tree of this source key.
  let pluginPublication = null;
  // Prepare the daemon first so the server can reuse any base products it needs.
  const preparationOrder = [...components].sort((left, right) => Number(right.component === 'daemon') - Number(left.component === 'daemon'));
  for (const { component, serverComponent = 'happier-server-light', dbProvider, requiresManagedGuest = false, requiresWebExport = false } of preparationOrder) {
    const started = performance.now();
    let phaseStarted = started;
    const finishPhase = phase => {
      const now = performance.now();
      logger.error(`[source-tree] phase=${phase} component=${component} elapsedMs=${Math.round(now - phaseStarted)}`);
      phaseStarted = now;
    };
    // Each preparation gets its own tree: the incumbent keeps running from its tree
    // until the restart retires it, and stop then releases every tree but the selected one.
    const tree = await prepareStackSourceRevisionTree({ repoDir, treesRoot, signal, descriptorPath, env, requestBaseArchive, preparePluginUi: component === 'daemon',
      reportTiming: (phase, elapsedMs) => logger.error(`[source-tree] phase=${phase} component=${component} elapsedMs=${Math.round(elapsedMs)}`),
      // Only a guest CLI or web export consumes daemon projections from a server clone.
      preparePluginPublication: component === 'daemon' || requiresManagedGuest || requiresWebExport,
      derivedPluginPublication: pluginPublication,
      treeDir: join(resolve(stackBaseDir), 'source-runtime', `tree-${component}-${randomUUID().slice(0, 8)}`) });
    finishPhase('revision-tree');
    pluginPublication = tree.pluginPublication ?? pluginPublication;
    const t = tree.treeDir;
    if (component === 'daemon' && process.platform === 'linux') {
      const executable = resolveProcessCustodySupportExecutable('linux', (...segments) => join(t, ...segments));
      const usable = executable && await access(executable, constants.X_OK).then(() => true, () => false);
      if (!usable) {
        throw Object.assign(new Error('[source-tree] daemon source tree is missing its process custody executable'), {
          code: 'source_tree_native_support_incomplete', component,
          nextAction: 'Repair the revision’s native support publication and retry the Stack reload',
        });
      }
    }
    const dependencyInstallDir = revisionInstallDir(treesRoot, tree.installIdentity);
    const identity = createHash('sha256').update(JSON.stringify([tree.key, component, serverComponent, dbProvider ?? null])).digest('hex').slice(0, 16);
    // The shared capture record shape: 64-hex input identity, full overlay digest.
    const sourceCapture = { revision: tree.revision, ...(tree.overlayDigest ? { overlayDigest: tree.overlayDigest } : {}),
      base: tree.base, capturedAt: new Date().toISOString(), inputIdentity: createHash('sha256').update(tree.key).digest('hex') };
    const targets = requiresManagedGuest ? readSourceGuestPayloadTargets(env) : null;
    let guestPayload;
    let guestPackageRequest;
    if (targets) {
      // The selected clone already owns these authored bytes and its pinned install.
      // Keep mutable build outputs in the payload and Rust intermediates in the host store.
      const selectedRepoDir = await realpath(t);
      const args = sourceBuildNodeArgs({ repoDir: selectedRepoDir, scriptPath: SOURCE_GUEST_PACKAGE_WORKER,
        args: sourceGuestPackageWorkerArgs({ repoDir: selectedRepoDir, sourceRepoDir: repoDir,
          dependencyRootDir: dependencyInstallDir, outputDir: t, targets, sourceCapture,
          commit: { revision: tree.revision, overlayPaths: Object.keys((await readSourceRevisionDescriptor(descriptorPath)).overlay) },
          retention: { baseDir: tree.baseDir, supportFingerprint: tree.supportFingerprint, installIdentity: tree.installIdentity } }) });
      const buildEnv = { CARGO_TARGET_DIR: join(supportStoreDir(treesRoot), 'cargo-target') };
      if (component === 'server') {
        // The Home builds its package after it starts serving. Its launch hides
        // operator metadata until then, and the build gets that metadata back.
        const withheld = [GUEST_PACKAGE_METADATA_ENV, 'HAPPIER_SOURCE_RUNTIME_ONE_SHOT', 'HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR'];
        guestPackageRequest = { args, cwd: selectedRepoDir,
          env: { ...buildEnv, ...Object.fromEntries(withheld.map(name => [name, env[name] ?? null])) } };
      } else {
        const output = await runCapture(process.execPath, args, { cwd: selectedRepoDir, env: { ...env, ...buildEnv }, signal });
        const line = String(output).split(/\r?\n/u).find(line => line.startsWith('HSTACK_GUEST_PAYLOAD '));
        if (!line) throw new Error('[source-tree] guest payload preparation returned no artifact');
        const { payload, timings } = JSON.parse(line.slice('HSTACK_GUEST_PAYLOAD '.length));
        guestPayload = payload;
        finishPhase('guest-payload-worker');
        for (const { phase, target, elapsedMs } of timings) {
          logger.error(`[source-tree] phase=${phase} component=${component} target=${target} elapsedMs=${elapsedMs}`);
        }
      }
    }
    let record;
    if (component === 'daemon') {
      const cliDir = join(t, 'apps/cli');
      const entrypoint = join(cliDir, 'src/index.mjs');
      await writeOwnFile(entrypoint, sourceLauncher(t, `await import(${JSON.stringify(pathToFileURL(join(cliDir, 'src/index.ts')).href)});`));
      // File-URL consumers use the same declared private entry paths as bundles.
      // They execute this tree's source under its already-registered source loader.
      const manifestPath = join(cliDir, 'package.json');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      for (const [output, source] of Object.entries(readCliPrivateSourceEntries({
        projectDir: cliDir, manifest, publicPrefix: 'apps/cli/package-dist',
      }))) {
        const target = join(t, `${output}.mjs`);
        await mkdir(dirname(target), { recursive: true });
        await writeOwnFile(target, sourceLauncher(t, `export * from ${JSON.stringify(pathToFileURL(source).href)};`));
      }
      record = { identity, entrypoint, runtimeCommand: entrypoint, args: [], runtimeDir: cliDir, nodeEntrypoint: entrypoint, cliDir,
        env: { HAPPIER_STACK_CLI_ROOT_DIR: cliDir, HAPPIER_CLI_SUBPROCESS_ENTRYPOINT: entrypoint,
          HAPPIER_CLI_SUBPROCESS_PREFER_TSX: '0', HAPPIER_CLI_SUBPROCESS_ALLOW_TSX_FALLBACK: '0' } };
    } else {
      const serverDir = join(t, 'apps/server');
      // The public renderers are build outputs omitted from the revision capture.
      // Derive them from this server's selected source, including its overlay.
      const rendererPrep = join(serverDir, 'scripts/preparePublicRendererAssets.mjs');
      if (existsSync(rendererPrep)) {
        await run(process.execPath, sourceBuildNodeArgs({ repoDir: t, scriptPath: rendererPrep }), {
          cwd: serverDir, env, signal, stdio: ['ignore', 'ignore', 'inherit'], captureFailureDiagnostic: true });
        finishPhase('public-renderer-assets');
      }
      const entrypoint = join(serverDir, 'sources/main.mjs');
      const homeEnvModule = join(serverDir, 'sources/app/home/settings/startupHomeEnv.ts');
      // A missing or failing package never stops the Home from starting.
      const publishGuestPackage = guestPackageRequest ? `await import(${JSON.stringify(pathToFileURL(SOURCE_GUEST_PACKAGE_WORKER).href)})
  .then(owner => owner.publishSourceGuestPackage(${JSON.stringify({ homeEnvModule: existsSync(homeEnvModule) ? pathToFileURL(homeEnvModule).href : null })}))
  .catch(error => console.error('[guest-package] failed to start: ' + error.message));
` : '';
      await writeOwnFile(entrypoint, sourceLauncher(t, `${publishGuestPackage}await import(${JSON.stringify(pathToFileURL(join(serverDir, 'sources',
        serverComponent === 'happier-server-light' ? 'main.light.ts' : 'main.ts')).href)});`));
      const provider = dbProvider ?? (serverComponent === 'happier-server-light' ? 'sqlite' : 'postgres');
      const migrate = join(serverDir, 'scripts/migrate.mjs');
      const deployScript = script => pathToFileURL(join(serverDir, `scripts/migrate.${script}.deploy.ts`)).href;
      // The PostgreSQL and MySQL deploy scripts run only as the process entry
      // (a bundle rewrites their import.meta.url); a launcher calls their export.
      await writeOwnFile(migrate, sourceLauncher(t, {
        postgres: `await (await import(${JSON.stringify(deployScript('full'))})).runPostgresMigrationDeploy();`,
        mysql: `await (await import(${JSON.stringify(deployScript('mysql'))})).runMysqlMigrationDeployMain();`,
        pglite: `await import(${JSON.stringify(deployScript('light'))});`,
      }[provider] ?? `const { runSqliteMigrationDeploy } = await import(${JSON.stringify(deployScript('sqlite'))});
await runSqliteMigrationDeploy({ serverRoot: ${JSON.stringify(serverDir)}, runSchemaSync: async () => {} });`));
      record = { identity, entrypoint, runtimeCommand: entrypoint, args: [], runtimeDir: serverDir, serverDir, serverComponent, dbProvider: provider,
        env: { HAPPIER_DB_PROVIDER: provider, ...(provider === 'sqlite' ? { HAPPIER_SQLITE_MIGRATIONS_DIR: join(serverDir, 'prisma/sqlite/migrations') } : {}) },
        migration: { mode: 'external', command: migrate, args: [], cwd: serverDir } };
    }
    if (component === 'server' && warmServerTransforms && record.dbProvider !== 'mysql') {
      // The scratch boot and the real Server use the same path and own its
      // transforms until this clone is retired with the rest of the revision.
      const transformDir = join(t, '.happier-tsx-cache');
      await mkdir(transformDir, { mode: 0o700 });
      Object.assign(record.env, { HAPPIER_SOURCE_RUNTIME_ONE_SHOT: '1',
        HAPPIER_SOURCE_RUNTIME_TRANSFORM_DIR: transformDir });
    }
    finishPhase('role-launchers');
    if (guestPayload) {
      record.guestPayload = guestPayload;
      Object.assign(record.env, sourceGuestPayloadEnvironment(guestPayload));
    }
    if (guestPackageRequest) Object.assign(record.env, { [GUEST_PACKAGE_METADATA_ENV]: 'null',
      [SOURCE_GUEST_PACKAGE_ENV]: JSON.stringify(guestPackageRequest) });
    // The tree runs its base's pinned installation snapshot: launches never consult
    // the moving checkout's dependency publication (the captured-closure contract).
    const runtimeDependencyClosure = tree.installIdentity ? { captured: true, identity: tree.installIdentity, imports: [] } : null;
    Object.assign(record, { sourceCapture, dependencyPublication, inputIdentity: sourceCapture.inputIdentity,
      ...(runtimeDependencyClosure ? { runtimeDependencyClosure } : {}),
      sourceTree: { dir: t, dependencyInstallDir, base: tree.base, baseBuilt: tree.baseBuilt, overlaid: tree.overlaid } });
    await writeOwnFile(join(t, 'source-bundle.json'), JSON.stringify(record, null, 2));
    finishPhase('role-record');
    logger.error(`[source-tree] prepared component=${component} rev=${tree.revision} base=${tree.base} baseBuilt=${tree.baseBuilt} overlaid=${tree.overlaid} nativeSupport=${tree.supportFingerprint} elapsedMs=${Math.round(performance.now() - started)}`);
    prepared[component] = record;
  }
  return prepared;
}

/** Committed dev has no working-copy overlay or externally supplied descriptor. */
export async function prepareCommittedSourceRuntimeComponents({ repoDir, stackBaseDir, sourceRevision, components,
  env = process.env, signal, logger = console }) {
  const outputDir = await mkdtemp(join(tmpdir(), 'hstack-committed-source-'));
  try {
    const treesRoot = sourceRevisionTreesRoot(stackBaseDir);
    const { descriptorPath } = await resolveSourceTreeRevision({ repoDir, treesRoot, rev: sourceRevision?.rev, outputDir });
    const prepared = await prepareSourceTreeRuntimeComponents({ repoDir, stackBaseDir, descriptorPath, env, signal, logger,
      warmServerTransforms: true, components: components.map(role => ({ ...role,
        // The daemon installs the archive its exporting Home serves.
        requiresManagedGuest: role.component === 'server' && env.HAPPIER_DEV_GUEST_CLI_EXPORT === '1' })) });
    await recordSourceTreeBases({ treesRoot, bases: Object.values(prepared).map(role => role.sourceTree.base) });
    return prepared;
  } finally {
    await rm(outputDir, { recursive: true, force: true }).catch(error => {
      logger.error(`[source-tree] revision descriptor cleanup failed (${error.code ?? error.name})`);
    });
  }
}

/** Release finished component trees after Stop or a ready replacement. An
 * in-flight selection keeps its trees until the replacement starts serving. */
export async function releaseStackSourceTrees({ stackBaseDir, repoDir, components = ['server', 'daemon'], signal, preparing = false, readyOwnerPid }) {
  const sourceRoot = join(resolve(stackBaseDir), 'source-runtime');
  if (!preparing) {
    const pending = await readJson(join(sourceRoot, 'start.pending.json'));
    if (pendingSourceSelectionAwaitsActivation(pending)) return [];
    if (isPidAlive(pending?.pid) && (pending.activation !== true || pending.pid !== readyOwnerPid)) return [];
  }
  const entries = await readdir(sourceRoot, { withFileTypes: true }).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error));
  const stacksRoot = dirname(resolve(stackBaseDir));
  if (!entries.some(entry => entry.isDirectory() && entry.name.startsWith('tree-'))) return [];
  // A selection or rollback on this host may refer to this stack's trees
  // through a different spelling of the storage path.
  const stacks = await readdir(stacksRoot, { withFileTypes: true });
  const references = (await Promise.all(stacks.filter(entry => entry.isDirectory() || entry.isSymbolicLink()).map(async entry => {
    const base = join(stacksRoot, entry.name);
    if (entry.isSymbolicLink() && !(await stat(base).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }))?.isDirectory()) return [];
    return [...readSourceSelectionPaths(base), ...readSourceSelectionRollbackPaths(base)];
  }))).flat();
  const retained = await Promise.all(references.map(path => realpath(path).catch(error =>
    error.code === 'ENOENT' ? resolve(path) : Promise.reject(error))));
  const released = [];
  let liveCommands;
  let releaseError;
  try {
    for (const component of components) {
      // Finished trees only: `tree-<component>[-<id>]`, never a preparation's staging directory.
      const pattern = new RegExp(`^tree-${component}(?:-[a-f0-9]{8})?$`);
      for (const entry of entries) {
        if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
        const treeDir = join(sourceRoot, entry.name);
        const canonicalTree = await realpath(treeDir).catch(error =>
          error.code === 'ENOENT' ? null : Promise.reject(error));
        if (canonicalTree === null || retained.some(path => path === canonicalTree || path.startsWith(canonicalTree + sep))) continue;
        // A superseded preparation may still be writing its tree; its marker comes last.
        if (preparing && !existsSync(join(treeDir, TREE_MARKER))) continue;
        liveCommands ??= await readSourceRuntimeProcessCommands();
        if (liveCommands === null) return released;
        if (await removeUnusedSourceTree(treeDir, liveCommands)) released.push(treeDir);
      }
    }
  } catch (error) {
    releaseError = error;
  }
  // Sweep once with fresh process evidence, even if a later tree failed to release.
  if (released.length) {
    await sweepSourceRevisionBases({ treesRoot: sourceRevisionTreesRoot(stackBaseDir), repoDir, signal }).catch(error => {
      if (!releaseError) throw error;
      console.error('[source-tree] base cleanup also failed', error);
    });
  }
  if (releaseError) throw releaseError;
  return released;
}
